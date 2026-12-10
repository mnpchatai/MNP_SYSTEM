-- ============================================================================
-- แผนผลิต (Gantt): จำนวนวันทำงานที่ตั้งเองต่องาน (ลากปลายแท่ง)
-- เจ้าของตัดสิน 2026-12-10 (gantt-drag-days-contract)
--   1) ลากปลายแท่งของงาน = ตั้งจำนวนวันทำงาน N ของงานนั้นงานเดียว (bom_job_plans.manual_days 1–120) แทนเวลามาตรฐาน / วันสำรองของงานนั้น
--      ล้างได้ (null) = กลับไปใช้ความยาวที่คำนวณ · ค่าที่ตั้งอยู่จนกว่าจะล้าง แม้ภายหลังจะมีเวลามาตรฐาน
--   2) ผู้ตั้ง = ผู้จัดคิวเดิม (app_gantt_plan().rights.depts): ฝ่ายวางแผน (private.bom_can_plan_orders) ทุกแผนก · หัวหน้าแผนก (private.bom_gr_is_head) แผนกตัวเอง
--      เฉพาะงานที่ยังไม่เริ่ม (อยู่ใน private.gantt_queue) · งานที่ฝ่ายวางแผนล็อก: หัวหน้าแผนกแก้วันไม่ได้ (GANTT_LOCKED) ฝ่ายวางแผนแก้ได้ (เหมือนวันเริ่มไม่ก่อน)
--      ต้องมีเหตุผล · ประวัติ field 'days' (ค่าเดิม / ใหม่ = จำนวนวันเป็นข้อความ · ไม่มี = null)
--   ยังเป็นโหมดทดสอบเท่านั้น: ไม่แตะ private.bom_real_open() (false) และ private.bom_actor() · ไม่มีตารางใหม่ ไม่แตะรายการตารางของโหมดทดสอบ
--
-- สิ่งที่แตะ
--   public.bom_job_plans + คอลัมน์ manual_days integer (null หรือ 1–120)
--   ขยาย public.bom_plan_changes.field + 'days' (drop / add check แบบ 20270129010000)
--   replace public.app_gantt_plan() จาก 20270129010000_gantt_phase4_m2_baseline.sql: plans[] + manualDays (จำนวนเต็ม | null) · + manualDays: true ระดับบนสุด
--     (ธงบอกหน้าเว็บว่าฐานรู้จักวันที่ตั้งเอง: หน้าเว็บเปิดการลาก / ช่องจำนวนวันเมื่อเป็น true เท่านั้น) · นอกนั้นคงเดิม
--   replace public.app_gantt_save(text, bigint, text[], text, jsonb, text) จาก 20270126010000_gantt_machine_rights.sql: คีย์ days ใน patch
--     (จำนวนเต็ม 1–120 | null = ล้าง) · หัวหน้าแผนกแก้วันของงานที่ล็อกไม่ได้ (ข้อ 9) · นับในการตรวจ GANTT_NO_CHANGE · ประวัติ 'days' · ลำดับตรวจเดิมคงเดิมทุกข้อ
--   owner / grant คงเดิม: security definer · search_path '' · private.lab_only_block() · execute ให้ authenticated เท่านั้น
--   ไม่แตะ: app_gantt_capacity / app_gantt_capacity_save / app_gantt_baseline_save / app_gantt_rb_rates / private.gantt_* / bom_jobs / bom_orders
--
-- ลำดับ deploy: apply migration นี้ที่ production (เมื่อผู้ใช้อนุมัติ) ก่อน merge หน้าเว็บที่ลากปลายแท่ง
--   หน้าเว็บใหม่กับฐานเก่า: app_gantt_plan ไม่ส่ง manualDays = ไม่มีที่จับปลายแท่ง ไม่มีช่องจำนวนวัน (โหมดลองจัดแผนยังลากได้ ไม่บันทึก)
--   หน้าเว็บเก่ากับฐานใหม่: plans มีคีย์ manualDays เพิ่ม (หน้าเว็บเก่าไม่อ่าน) · หน้าเว็บเก่าไม่ส่งคีย์ days
--   ก่อน apply ที่ production: เทียบ md5(pg_get_functiondef(...)) ของ app_gantt_plan() และ app_gantt_save(...) กับ stack ที่ apply ถึง 20270220010000
--   (ส่วนที่ 0 ตรวจข้อความสำคัญของนิยามเดิมอีกชั้น) · migration รุ่นหลังที่ replace สองฟังก์ชันนี้ต้องเริ่มจากนิยามของไฟล์นี้
--
-- Rollback (ยังเป็นข้อมูลทดสอบทั้งหมด): create or replace public.app_gantt_plan() กลับเป็นนิยามของ 20270129010000 และ
--   public.app_gantt_save(text, bigint, text[], text, jsonb, text) กลับเป็นนิยามของ 20270126010000 (พร้อม revoke / grant เดิม) ·
--   delete from public.bom_plan_changes where field = 'days' แล้วคืน check เดิมของ field (ไม่มี 'days') ·
--   alter table public.bom_job_plans drop column manual_days
-- ============================================================================

-- 0. ตรวจฐานที่ migration นี้ต่อยอด ---------------------------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.app_gantt_plan()') is null or to_regprocedure('public.app_gantt_save(text,bigint,text[],text,jsonb,text)') is null
     or to_regprocedure('private.gantt_json_uuid(jsonb)') is null or to_regprocedure('private.gantt_queue_depts()') is null
     or to_regprocedure('private.gantt_pending(text,boolean)') is null or to_regprocedure('private.gantt_queue(text,boolean)') is null
     or to_regprocedure('private.gantt_machine_writer(public.employees,text)') is null
     or to_regclass('public.bom_job_plans') is null or to_regclass('public.bom_plan_changes') is null or to_regclass('public.bom_plan_queues') is null
     or to_regclass('public.bom_plan_baselines') is null or to_regclass('public.bom_jobs') is null or to_regclass('public.bom_orders') is null then
    raise exception 'ไม่พบแผนผลิตเฟส 4 M2 กรุณา apply 20270129010000_gantt_phase4_m2_baseline.sql ก่อน';
  end if;
  if to_regprocedure('private.bom_actor()') is null or to_regprocedure('private.bom_test_mode()') is null
     or to_regprocedure('private.bom_can_read(public.employees)') is null or to_regprocedure('private.bom_can_sell(public.employees)') is null
     or to_regprocedure('private.bom_can_plan_orders(public.employees)') is null or to_regprocedure('private.bom_gr_is_head(public.employees,text)') is null
     or to_regprocedure('private.lab_only_block()') is null then
    raise exception 'ไม่พบตัวช่วยของ BOM (bom_actor / bom_test_mode / bom_can_read / bom_can_sell / bom_can_plan_orders / bom_gr_is_head / lab_only_block)';
  end if;
  if exists (select 1 from information_schema.columns c
             where c.table_schema = 'public' and c.table_name = 'bom_job_plans' and c.column_name = 'manual_days') then
    raise exception 'bom_job_plans.manual_days มีอยู่แล้ว (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  -- check ของ field ยังเป็นของ 20270129010000 (มี 'baseline' ยังไม่มี 'days')
  if position('''baseline''' in coalesce((select pg_get_constraintdef(c.oid) from pg_constraint c
                                           where c.conrelid = to_regclass('public.bom_plan_changes') and c.conname = 'bom_plan_changes_field_check'), '')) = 0
     or position('''days''' in coalesce((select pg_get_constraintdef(c.oid) from pg_constraint c
                                        where c.conrelid = to_regclass('public.bom_plan_changes') and c.conname = 'bom_plan_changes_field_check'), '')) > 0 then
    raise exception 'ไม่พบ check ของ bom_plan_changes.field ฉบับเฟส 4 M2 (bom_plan_changes_field_check)';
  end if;
  -- นิยามที่จะ replace ยังเป็นของ 20270129010000 (app_gantt_plan) และ 20270126010000 (app_gantt_save) · ข้อความสำคัญ
  if position('''baseline'', v_pp' in pg_get_functiondef('public.app_gantt_plan()'::regprocedure)) = 0
     or position('''baselines'', case when not v_reader' in pg_get_functiondef('public.app_gantt_plan()'::regprocedure)) = 0
     or position('''machineGroupId'', p.machine_group_id)' in pg_get_functiondef('public.app_gantt_plan()'::regprocedure)) = 0
     or position('manualDays' in pg_get_functiondef('public.app_gantt_plan()'::regprocedure)) > 0 then
    raise exception 'นิยามของ app_gantt_plan ไม่ใช่ของ 20270129010000 (มี migration อื่นแก้ไปแล้ว ต้องเริ่มจากนิยามล่าสุดแทน)';
  end if;
  if position('if v_target.locked and (v_new_pos <> v_old_pos or v_has_snb) then raise exception ''GANTT_LOCKED''; end if;'
              in pg_get_functiondef('public.app_gantt_save(text,bigint,text[],text,jsonb,text)'::regprocedure)) = 0
     or position('v_patch ? ''machineGroup'' and not private.gantt_machine_writer(v_actor, v_dept)'
                 in pg_get_functiondef('public.app_gantt_save(text,bigint,text[],text,jsonb,text)'::regprocedure)) = 0
     or position('manual_days' in pg_get_functiondef('public.app_gantt_save(text,bigint,text[],text,jsonb,text)'::regprocedure)) > 0 then
    raise exception 'นิยามของ app_gantt_save ไม่ใช่ของ 20270126010000 (มี migration อื่นแก้ไปแล้ว ต้องเริ่มจากนิยามล่าสุดแทน)';
  end if;
end $$;

-- 1. ตาราง ---------------------------------------------------------------------------------------------------------------------------
alter table public.bom_job_plans add column manual_days integer check (manual_days is null or manual_days between 1 and 120);
comment on column public.bom_job_plans.manual_days is 'จำนวนวันทำงานที่ตั้งเองของงานนี้ (ลากปลายแท่ง · 1–120 · null = ตามเวลาที่คำนวณ) · อยู่จนกว่าจะล้าง · เขียนผ่าน app_gantt_save (คีย์ days) เท่านั้น';

-- ประวัติ: field 'days' (แถวของงาน: มีรหัสงานและใบ ไม่มี subject · check bom_plan_changes_subject_kind_check เดิมครอบแล้ว)
alter table public.bom_plan_changes drop constraint bom_plan_changes_field_check;
alter table public.bom_plan_changes add constraint bom_plan_changes_field_check
  check (field in ('order', 'start_not_before', 'urgent', 'locked', 'machine_group', 'group', 'item_group', 'overtime', 'baseline', 'days'));
comment on table public.bom_plan_changes is 'ประวัติการแก้แผนผลิต (field: order / start_not_before / urgent / locked / machine_group / baseline / days ของงาน · group / item_group / overtime ของกำลังการผลิต · ค่าเดิม → ค่าใหม่ · เหตุผล) · เพิ่มอย่างเดียว · อ่านผ่าน app_gantt_plan';

-- 2. RPC แผนผลิต (replace จาก 20270129010000 · + plans[].manualDays · + manualDays) -------------------------------------------------
-- อ่านแผน: { versions {RB..PK: รุ่น}, queues {RB..PK: [job_no ของงานที่รอทำตามลำดับ (private.gantt_queue)]}, plans [...], changes [...] ใหม่สุดก่อน 500 รายการ,
--            baselines [{jobId, plannedStart, plannedFinish, savedAt}] (เวลา ISO UTC), rights {pp, depts, machineDepts, baseline}, manualDays: true }
--   ผู้อ่าน BOM (private.bom_can_read) หรือฝ่ายขาย (private.bom_can_sell · เฟส 4) · queues เป็นคิวเดียวกับที่ app_gantt_save ตรวจ (หน้าเว็บวาดและสร้าง p_order จากรายการนี้)
--   plans + machineGroupId (null = ตามค่าตั้งต้นของชิ้น) + manualDays (จำนวนวันทำงานที่ตั้งเอง 1–120 · null = ตามเวลาที่คำนวณ)
--   changes + subject (แถวที่ไม่ใช่งาน: jobId / orderId = '')
--   rights: pp = private.bom_can_plan_orders (จัดคิว ตั้งด่วน ล็อกตำแหน่งได้ทุกแผนก) · depts = แผนกที่จัดคิว / ตั้งจำนวนวันได้ (ฝ่ายวางแผน = ทุกแผนก · หัวหน้าแผนก = แผนกตัวเอง)
--     machineDepts (เฟส 3.1) = แผนกที่เปลี่ยนกลุ่มเครื่องของงานได้ (private.gantt_machine_writer) · baseline (เฟส 4 M2) = เก็บแผนตั้งต้นได้ (app_gantt_baseline_save · = pp)
--   manualDays (ระดับบนสุด) = true เสมอ: ฐานรู้จักคีย์ days ของ app_gantt_save (ฐานเก่าไม่มีคีย์นี้ หน้าเว็บจึงปิดการลากปลายแท่ง)
--   ฝ่ายขายอย่างเดียว (ไม่ใช่ผู้อ่าน BOM): changes = [] · baselines = [] · rights = {pp: false, depts: [], machineDepts: [], baseline: false}
create or replace function public.app_gantt_plan()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_test boolean;
  v_reader boolean;
  v_pp boolean;
begin
  perform private.lab_only_block();
  v_actor := private.bom_actor();
  v_reader := coalesce(private.bom_can_read(v_actor), false);
  if not v_reader and not coalesce(private.bom_can_sell(v_actor), false) then raise exception 'BOM_FORBIDDEN'; end if;
  v_test := private.bom_test_mode();
  v_pp := v_reader and coalesce(private.bom_can_plan_orders(v_actor), false);
  return jsonb_build_object(
    'versions', (
      select jsonb_object_agg(u.dept, coalesce(q.version, 0))
      from unnest(private.gantt_queue_depts()) as u(dept)
      left join public.bom_plan_queues q on q.dept = u.dept and q.is_test = v_test),
    'queues', (
      select jsonb_object_agg(u.dept, coalesce((select jsonb_agg(g.job_no order by g.pos) from private.gantt_queue(u.dept, v_test) g), '[]'::jsonb))
      from unnest(private.gantt_queue_depts()) as u(dept)),
    'plans', coalesce((
      select jsonb_agg(jsonb_build_object(
          'jobId', j.job_no, 'dept', j.dept, 'rank', p.queue_rank, 'startNotBefore', to_char(p.start_not_before, 'YYYY-MM-DD'),
          'urgent', p.urgent, 'locked', p.locked, 'machineGroupId', p.machine_group_id, 'manualDays', p.manual_days)
        order by j.dept collate "C", p.queue_rank nulls last, j.job_no collate "C")
      from public.bom_job_plans p
      join public.bom_jobs j on j.id = p.job_pk and j.is_test = p.is_test
      where p.is_test = v_test), '[]'::jsonb),
    'changes', case when not v_reader then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object(
          'at', to_char(c.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'by', c.actor_name, 'dept', c.dept,
          'jobId', c.job_no, 'orderId', c.order_no, 'field', c.field, 'from', c.old_value, 'to', c.new_value, 'reason', c.reason,
          'subject', c.subject)
        order by c.created_at desc, c.seq desc)
      from (select * from public.bom_plan_changes h where h.is_test = v_test order by h.created_at desc, h.seq desc limit 500) c), '[]'::jsonb) end,
    'baselines', case when not v_reader then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object(
          'jobId', j.job_no,
          'plannedStart', to_char(b.planned_start at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
          'plannedFinish', to_char(b.planned_finish at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
          'savedAt', to_char(b.saved_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
        order by j.job_no collate "C")
      from public.bom_plan_baselines b
      join public.bom_jobs j on j.id = b.job_pk and j.is_test = b.is_test
      where b.is_test = v_test), '[]'::jsonb) end,
    'rights', jsonb_build_object(
      'pp', v_pp,
      'depts', coalesce((
        select jsonb_agg(u.dept order by u.n)
        from unnest(private.gantt_queue_depts()) with ordinality as u(dept, n)
        where v_reader and (v_pp or coalesce(private.bom_gr_is_head(v_actor, u.dept), false))), '[]'::jsonb),
      'machineDepts', coalesce((
        select jsonb_agg(u.dept order by u.n)
        from unnest(private.gantt_queue_depts()) with ordinality as u(dept, n)
        where v_reader and private.gantt_machine_writer(v_actor, u.dept)), '[]'::jsonb),
      'baseline', v_pp),
    'manualDays', true);
end;
$$;
revoke all on function public.app_gantt_plan() from public, anon;
grant execute on function public.app_gantt_plan() to authenticated;

-- 3. RPC บันทึกคิว (replace จาก 20270126010000 · + คีย์ days) ------------------------------------------------------------------------
-- บันทึกคิวของแผนก p_dept (ธุรกรรมเดียว) · คืน { version }
--   Q = private.gantt_queue(p_dept) ปัจจุบัน (คิวที่รอทำ · ส่งให้หน้าเว็บใน app_gantt_plan().queues)
--   p_order = รหัสงาน (job_no) ของ Q ทุกงานตามลำดับที่ต้องการ (ต้องตรงชุดพอดี) · p_job_id (บังคับ) = งานที่ผู้ใช้ย้ายหรือแก้ · ย้ายได้เฉพาะงานนี้ (งานอื่นต้องเรียงเหมือน Q)
--   p_patch = ค่าของงานนั้น (startNotBefore 'YYYY-MM-DD' | null · urgent bool · locked bool · machineGroup uuid ของกลุ่ม | null
--     · days จำนวนเต็ม 1–120 | null) · p_reason 3-500 ตัวอักษร (ตัดช่องว่างหัวท้าย)
--   ผู้บันทึก: ฝ่ายวางแผน (private.bom_can_plan_orders) ทุกแผนก หรือหัวหน้าแผนกของแผนกนั้น · urgent / locked = ฝ่ายวางแผนเท่านั้น
--   machineGroup (เฟส 3.1): ผู้แก้กลุ่มเครื่องของแผนกนี้เท่านั้น (private.gantt_machine_writer: หัวหน้าแผนก หรือผู้จัดการโรงงาน / ผู้ช่วย / admin)
--     มีคีย์นี้ใน patch โดยไม่ใช่ผู้แก้กลุ่มเครื่อง = BOM_FORBIDDEN (แม้ค่าเท่าเดิม · แบบเดียวกับ urgent / locked) · กลุ่มต้องใช้งานอยู่ โหมดเดียวกัน แผนกเดียวกับงาน
--     (ตรวจเมื่อค่าเปลี่ยน) · null = ตามค่าตั้งต้นของชิ้น · งานที่ฝ่ายวางแผนล็อก: หัวหน้าแผนกเปลี่ยนกลุ่มเครื่องได้ (ล็อกคุมตำแหน่งในคิวเท่านั้น)
--   days (ลากปลายแท่ง 2026-12-10): จำนวนวันทำงานที่ตั้งเอง = JSON number จำนวนเต็ม 1–120 · null = ล้าง (กลับไปตามเวลาที่คำนวณ) · นอกนั้น = GANTT_INVALID
--     ผู้บันทึกเดิม (ฝ่ายวางแผน / หัวหน้าแผนกของแผนกนั้น) · ค่าเดิม = bom_job_plans.manual_days (ไม่มีแถวแผน = null) · นับเมื่อค่าเปลี่ยนเท่านั้น
--     งานที่ฝ่ายวางแผนล็อก: หัวหน้าแผนกเปลี่ยนจำนวนวันไม่ได้ (GANTT_LOCKED) · ฝ่ายวางแผนเปลี่ยนได้ (เหมือนวันเริ่มไม่ก่อน)
--   หลังแก้: งานด่วนทุกงานต้องอยู่ก่อนงานไม่ด่วนทุกงานใน p_order · หัวหน้าแผนก: ย้ายงานที่ฝ่ายวางแผนล็อก / แก้วันเริ่ม / จำนวนวันของมันไม่ได้
--     และงานที่ล็อกอื่น ๆ ต้องอยู่ตำแหน่งเดิมใน p_order เท่ากับใน Q (ย้ายงานข้ามงานที่ล็อกจนมันเลื่อนไม่ได้ · รวมงานใหม่ที่ยังไม่มีลำดับ)
--   เขียน: queue_rank = ตำแหน่งใน p_order ของทุกงาน · ค่าใน patch · ประวัติ: แถว 'order' เดียวของ p_job_id เมื่อตำแหน่งเปลี่ยน
--     (จาก = ตำแหน่งใน Q · เป็น = ตำแหน่งใน p_order · นับในบรรดางานที่ยังไม่เริ่ม) + หนึ่งแถวต่อค่าที่ patch เปลี่ยนจริง · เลื่อนเลขอย่างเดียวไม่นับว่าเปลี่ยน
--     แถว 'machine_group': จาก / เป็น = ชื่อกลุ่ม (ตัด 40 ตัวอักษร · ไม่มี = null) · แถว 'days': จาก / เป็น = จำนวนวันเป็นข้อความ (ไม่มี = null)
--   ลำดับตรวจ: ผู้ทำ (BOM_TEST_MODE_ONLY) -> แผนก (GANTT_INVALID) -> สิทธิ์ (BOM_FORBIDDEN) -> เหตุผล (GANTT_REASON_REQUIRED) -> รุ่น (GANTT_STALE)
--     -> ชุดงานของ p_order เทียบ Q (GANTT_STALE) -> ไม่มีรหัสงาน / รูปของ patch (GANTT_INVALID) -> หัวหน้าแผนกตั้งด่วน / ล็อก (BOM_FORBIDDEN)
--     -> คีย์ machineGroup โดยผู้ที่ไม่ใช่ผู้แก้กลุ่มเครื่องของแผนก (BOM_FORBIDDEN)
--     -> งานที่แก้ไม่อยู่ใน Q (GANTT_STARTED / GANTT_INVALID) -> งานอื่นถูกย้าย (GANTT_INVALID) -> ค่าใน patch รวม days (GANTT_INVALID)
--     -> กลุ่มเครื่องที่ตั้งใหม่ไม่ใช้งาน / ต่างแผนก (GANTT_INVALID)
--     -> งานด่วนไม่อยู่หน้างานไม่ด่วน (GANTT_INVALID) -> หัวหน้าแผนก: งานที่ล็อก รวมจำนวนวัน (GANTT_LOCKED) -> ไม่มีอะไรเปลี่ยน (GANTT_NO_CHANGE)
create or replace function public.app_gantt_save(p_dept text, p_expected_version bigint, p_order text[], p_job_id text, p_patch jsonb, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_dept text := coalesce(p_dept, '');
  v_reason text := btrim(coalesce(p_reason, ''));
  v_order text[] := coalesce(p_order, '{}'::text[]);
  v_job_no text := nullif(btrim(coalesce(p_job_id, '')), '');
  v_patch jsonb := p_patch;
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_test boolean;
  v_pp boolean;
  v_name text;
  v_version bigint;
  v_q text[];
  v_q_urgent boolean[];
  v_q_locked boolean[];
  v_target record;
  v_old_pos integer;
  v_new_pos integer;
  v_key text;
  v_has_snb boolean := false;
  v_snb date;
  v_has_urgent boolean := false;
  v_urgent boolean;
  v_has_locked boolean := false;
  v_locked boolean;
  v_has_mg boolean := false;
  v_mg uuid;
  v_cur_mg uuid;
  v_mg_old_name text;
  v_mg_new_name text;
  v_has_days boolean := false;
  v_days integer;
  v_cur_days integer;
  v_flag boolean;
  v_seen_normal boolean := false;
  v_k integer;
begin
  perform private.lab_only_block();
  v_actor := private.bom_actor();
  -- 1. แผนกและสิทธิ์
  if not (v_dept = any (private.gantt_queue_depts())) then raise exception 'GANTT_INVALID'; end if;
  v_pp := coalesce(private.bom_can_plan_orders(v_actor), false);
  if not v_pp and not coalesce(private.bom_gr_is_head(v_actor, v_dept), false) then raise exception 'BOM_FORBIDDEN'; end if;
  -- 2. เหตุผล
  if char_length(v_reason) < 3 or char_length(v_reason) > 500 then raise exception 'GANTT_REASON_REQUIRED'; end if;
  v_test := private.bom_test_mode();
  v_name := btrim(coalesce(v_actor.first_name, '') || ' ' || coalesce(v_actor.last_name, ''));

  -- 3. ล็อกคิวของแผนก (สร้างเมื่อยังไม่มี) แล้วเทียบรุ่น
  insert into public.bom_plan_queues (dept, is_test) values (v_dept, v_test) on conflict (dept, is_test) do nothing;
  select q.version into v_version from public.bom_plan_queues q where q.dept = v_dept and q.is_test = v_test for update;
  if v_version is distinct from p_expected_version then raise exception 'GANTT_STALE'; end if;

  -- 4. Q = คิวที่รอทำปัจจุบัน · p_order ต้องเป็นงานของ Q ทุกงาน ไม่ซ้ำ ไม่ขาด ไม่เกิน (null / ซ้ำ = จำนวนไม่ตรง)
  select coalesce(array_agg(g.job_no order by g.pos), '{}'::text[]), coalesce(array_agg(g.urgent order by g.pos), '{}'::boolean[]),
         coalesce(array_agg(g.locked order by g.pos), '{}'::boolean[])
    into v_q, v_q_urgent, v_q_locked
  from private.gantt_queue(v_dept, v_test) g;
  if cardinality(v_order) <> cardinality(v_q)
     or cardinality(v_order) <> (select count(distinct u.job_no) from unnest(v_order) as u(job_no))
     or exists (select 1 from unnest(v_q) as w(job_no) where not (w.job_no = any (v_order))) then
    raise exception 'GANTT_STALE';
  end if;

  -- 5. รหัสงานบังคับ (งานที่ผู้ใช้ย้ายหรือแก้ · ชื่อในประวัติ) · รูปของ patch: null / {} = ไม่แก้ค่าของงาน · ต้องเป็น object
  if v_job_no is null then raise exception 'GANTT_INVALID'; end if;
  if v_patch is not null and jsonb_typeof(v_patch) = 'null' then v_patch := null; end if;
  if v_patch is not null and jsonb_typeof(v_patch) <> 'object' then raise exception 'GANTT_INVALID'; end if;
  if v_patch = '{}'::jsonb then v_patch := null; end if;
  -- หัวหน้าแผนก (ไม่ใช่ฝ่ายวางแผน) ตั้งด่วน / ล็อกไม่ได้
  if not v_pp and v_patch is not null and (v_patch ? 'urgent' or v_patch ? 'locked') then raise exception 'BOM_FORBIDDEN'; end if;
  -- กลุ่มเครื่องของงาน (มีคีย์ machineGroup แม้ค่าเท่าเดิม): ผู้แก้กลุ่มเครื่องของแผนกนี้เท่านั้น (private.gantt_machine_writer) · ฝ่ายวางแผน / ผู้จัดการทั่วไปไม่ได้
  if v_patch is not null and v_patch ? 'machineGroup' and not private.gantt_machine_writer(v_actor, v_dept) then raise exception 'BOM_FORBIDDEN'; end if;

  -- 6. งานที่แก้ต้องอยู่ใน Q · ย้ายได้เฉพาะงานนี้: p_order ที่ตัดงานนี้ออกต้องเท่ากับ Q ที่ตัดงานนี้ออก
  v_old_pos := array_position(v_q, v_job_no);
  if v_old_pos is null then
    if exists (select 1 from public.bom_jobs j where j.is_test = v_test and j.dept = v_dept and j.job_no = v_job_no) then
      raise exception 'GANTT_STARTED';
    end if;
    raise exception 'GANTT_INVALID';
  end if;
  select g.* into v_target from private.gantt_pending(v_dept, v_test) g where g.job_no = v_job_no;
  if not found then raise exception 'GANTT_STALE'; end if;
  v_new_pos := array_position(v_order, v_job_no);
  if array_remove(v_order, v_job_no) is distinct from array_remove(v_q, v_job_no) then raise exception 'GANTT_INVALID'; end if;

  -- 7. ค่าใน patch
  for v_key in select jsonb_object_keys(coalesce(v_patch, '{}'::jsonb)) loop
    if v_key = 'startNotBefore' then
      v_has_snb := true;
      if jsonb_typeof(v_patch -> v_key) = 'null' then
        v_snb := null;
      elsif jsonb_typeof(v_patch -> v_key) = 'string' and (v_patch ->> v_key) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
        begin
          v_snb := (v_patch ->> v_key)::date;
        exception when others then
          raise exception 'GANTT_INVALID';
        end;
        if v_snb < (v_today - interval '1 year')::date or v_snb > (v_today + interval '2 years')::date then
          raise exception 'GANTT_INVALID';
        end if;
      else
        raise exception 'GANTT_INVALID';
      end if;
    elsif v_key = 'urgent' then
      if jsonb_typeof(v_patch -> v_key) is distinct from 'boolean' then raise exception 'GANTT_INVALID'; end if;
      v_has_urgent := true;
      v_urgent := (v_patch ->> v_key)::boolean;
    elsif v_key = 'locked' then
      if jsonb_typeof(v_patch -> v_key) is distinct from 'boolean' then raise exception 'GANTT_INVALID'; end if;
      v_has_locked := true;
      v_locked := (v_patch ->> v_key)::boolean;
    elsif v_key = 'machineGroup' then
      v_has_mg := true;
      if jsonb_typeof(v_patch -> v_key) = 'null' then
        v_mg := null;
      else
        v_mg := private.gantt_json_uuid(v_patch -> v_key);
        if v_mg is null then raise exception 'GANTT_INVALID'; end if;
      end if;
    elsif v_key = 'days' then
      -- จำนวนวันทำงานที่ตั้งเอง: JSON number ที่เป็นเลขจำนวนเต็มล้วน (ไม่มีจุด / เครื่องหมาย / เลขชี้กำลัง · ไม่เกิน 3 หลักก่อนแปลง) 1–120 · null = ล้าง
      v_has_days := true;
      if jsonb_typeof(v_patch -> v_key) = 'null' then
        v_days := null;
      elsif jsonb_typeof(v_patch -> v_key) = 'number' and ((v_patch -> v_key)::text) ~ '^[0-9]{1,3}$' then
        v_days := ((v_patch -> v_key)::text)::integer;
        if v_days < 1 or v_days > 120 then raise exception 'GANTT_INVALID'; end if;
      else
        raise exception 'GANTT_INVALID';
      end if;
    else
      raise exception 'GANTT_INVALID';
    end if;
  end loop;
  -- เปลี่ยนจริงเท่านั้นที่นับ
  v_has_snb := v_has_snb and v_snb is distinct from v_target.start_not_before;
  v_has_urgent := v_has_urgent and v_urgent is distinct from v_target.urgent;
  v_has_locked := v_has_locked and v_locked is distinct from v_target.locked;
  -- กลุ่มเครื่องและจำนวนวันที่ตั้งเองของงาน (ไม่มีแถวแผน = null ทั้งคู่) · กลุ่มใหม่ต้องใช้งานอยู่ โหมดเดียวกัน แผนกเดียวกับงาน
  select p.machine_group_id, p.manual_days into v_cur_mg, v_cur_days from public.bom_job_plans p where p.job_pk = v_target.job_pk and p.is_test = v_test;
  v_has_mg := v_has_mg and v_mg is distinct from v_cur_mg;
  v_has_days := v_has_days and v_days is distinct from v_cur_days;
  if v_has_mg and v_mg is not null then
    perform 1 from public.bom_machine_groups g where g.id = v_mg and g.is_test = v_test and g.dept = v_dept and g.active for share;
    if not found then raise exception 'GANTT_INVALID'; end if;
  end if;

  -- 8. หลังแก้: งานด่วนทุกงานอยู่ก่อนงานไม่ด่วนทุกงานใน p_order
  for v_k in 1 .. cardinality(v_order) loop
    if v_order[v_k] = v_job_no and v_has_urgent then
      v_flag := v_urgent;
    else
      v_flag := v_q_urgent[array_position(v_q, v_order[v_k])];
    end if;
    if v_flag then
      if v_seen_normal then raise exception 'GANTT_INVALID'; end if;
    else
      v_seen_normal := true;
    end if;
  end loop;

  -- 9. หัวหน้าแผนก: งานที่ฝ่ายวางแผนล็อกย้าย / แก้วันเริ่ม / แก้จำนวนวันไม่ได้ (ล็อกคุมตำแหน่งในคิวเท่านั้น · กลุ่มเครื่องเปลี่ยนได้)
  --    งานที่ล็อกอื่นต้องอยู่ตำแหน่งเดิม (ย้ายงานข้ามจนมันเลื่อนไม่ได้)
  if not v_pp then
    if v_target.locked and (v_new_pos <> v_old_pos or v_has_snb or v_has_days) then raise exception 'GANTT_LOCKED'; end if;
    for v_k in 1 .. cardinality(v_q) loop
      if v_q_locked[v_k] and v_q[v_k] <> v_job_no and v_order[v_k] is distinct from v_q[v_k] then
        raise exception 'GANTT_LOCKED';
      end if;
    end loop;
  end if;

  -- 10. ต้องมีการเปลี่ยนจริง: ตำแหน่งของงานนี้ หรือค่าใน patch (เลื่อนเลขของงานอื่นอย่างเดียวไม่นับ)
  if v_new_pos = v_old_pos and not v_has_snb and not v_has_urgent and not v_has_locked and not v_has_mg and not v_has_days then
    raise exception 'GANTT_NO_CHANGE';
  end if;

  -- 11. เขียนลำดับ 1..n ตาม p_order ของงานที่เลขลำดับเปลี่ยน (หลังนี้ gantt_queue = p_order)
  insert into public.bom_job_plans (is_test, job_pk, dept, queue_rank, updated_at, updated_by)
  select v_test, g.job_pk, v_dept, u.ord::integer, now(), v_actor.id
  from private.gantt_pending(v_dept, v_test) g
  join unnest(v_order) with ordinality as u(job_no, ord) on u.job_no = g.job_no
  where g.queue_rank is distinct from u.ord::integer
  on conflict (job_pk, is_test) do update
    set queue_rank = excluded.queue_rank, updated_at = excluded.updated_at, updated_by = excluded.updated_by;

  -- 12. ประวัติ: แถว 'order' เดียวของงานนี้เมื่อตำแหน่งเปลี่ยน (ตำแหน่งในบรรดางานที่ยังไม่เริ่ม) แล้วหนึ่งแถวต่อค่าที่ patch เปลี่ยนจริง
  --     แถวแผนของงานนี้มีอยู่แล้วเสมอหลังข้อ 11
  if v_new_pos <> v_old_pos then
    insert into public.bom_plan_changes (is_test, actor, actor_name, dept, job_pk, job_no, order_no, field, old_value, new_value, reason)
    values (v_test, v_actor.id, v_name, v_dept, v_target.job_pk, v_target.job_no, v_target.order_no, 'order',
            v_old_pos::text, v_new_pos::text, v_reason);
  end if;
  if v_has_snb then
    insert into public.bom_plan_changes (is_test, actor, actor_name, dept, job_pk, job_no, order_no, field, old_value, new_value, reason)
    values (v_test, v_actor.id, v_name, v_dept, v_target.job_pk, v_target.job_no, v_target.order_no, 'start_not_before',
            to_char(v_target.start_not_before, 'YYYY-MM-DD'), to_char(v_snb, 'YYYY-MM-DD'), v_reason);
  end if;
  if v_has_urgent then
    insert into public.bom_plan_changes (is_test, actor, actor_name, dept, job_pk, job_no, order_no, field, old_value, new_value, reason)
    values (v_test, v_actor.id, v_name, v_dept, v_target.job_pk, v_target.job_no, v_target.order_no, 'urgent',
            v_target.urgent::text, v_urgent::text, v_reason);
  end if;
  if v_has_locked then
    insert into public.bom_plan_changes (is_test, actor, actor_name, dept, job_pk, job_no, order_no, field, old_value, new_value, reason)
    values (v_test, v_actor.id, v_name, v_dept, v_target.job_pk, v_target.job_no, v_target.order_no, 'locked',
            v_target.locked::text, v_locked::text, v_reason);
  end if;
  if v_has_mg then
    select left(g.name, 40) into v_mg_old_name from public.bom_machine_groups g where g.id = v_cur_mg and g.is_test = v_test;
    select left(g.name, 40) into v_mg_new_name from public.bom_machine_groups g where g.id = v_mg and g.is_test = v_test;
    insert into public.bom_plan_changes (is_test, actor, actor_name, dept, job_pk, job_no, order_no, field, old_value, new_value, reason)
    values (v_test, v_actor.id, v_name, v_dept, v_target.job_pk, v_target.job_no, v_target.order_no, 'machine_group',
            v_mg_old_name, v_mg_new_name, v_reason);
  end if;
  if v_has_days then
    insert into public.bom_plan_changes (is_test, actor, actor_name, dept, job_pk, job_no, order_no, field, old_value, new_value, reason)
    values (v_test, v_actor.id, v_name, v_dept, v_target.job_pk, v_target.job_no, v_target.order_no, 'days',
            v_cur_days::text, v_days::text, v_reason);
  end if;
  if v_has_snb or v_has_urgent or v_has_locked or v_has_mg or v_has_days then
    update public.bom_job_plans p
    set start_not_before = case when v_has_snb then v_snb else p.start_not_before end,
        urgent = case when v_has_urgent then v_urgent else p.urgent end,
        locked = case when v_has_locked then v_locked else p.locked end,
        machine_group_id = case when v_has_mg then v_mg else p.machine_group_id end,
        manual_days = case when v_has_days then v_days else p.manual_days end,
        updated_at = now(), updated_by = v_actor.id
    where p.job_pk = v_target.job_pk and p.is_test = v_test;
    if not found then raise exception 'GANTT_STALE'; end if;
  end if;

  -- 13. รุ่น + 1
  update public.bom_plan_queues q set version = q.version + 1, updated_at = now()
  where q.dept = v_dept and q.is_test = v_test
  returning q.version into v_version;
  return jsonb_build_object('version', v_version);
end;
$$;
revoke all on function public.app_gantt_save(text, bigint, text[], text, jsonb, text) from public, anon;
grant execute on function public.app_gantt_save(text, bigint, text[], text, jsonb, text) to authenticated;
