-- ============================================================================
-- แผนผลิต (Gantt) เฟส 4 ขั้น M2: แผนตั้งต้น (baseline) ต่องาน
-- เจ้าของตัดสิน 2026-12-02/03 (gantt-phase4-m2-contract ข้อ 4)
--   ฝ่ายวางแผน (สิทธิ์จัดคิวทุกแผนก = private.bom_can_plan_orders · เท่ากับ app_gantt_plan().rights.pp) กด "เก็บแผนตั้งต้น":
--     หน้าเว็บส่งวันเริ่ม / เสร็จตามแผนที่คำนวณในหน้า ของงานที่ยังไม่มีแผนตั้งต้น · หนึ่งแผนตั้งต้นต่องาน (ของเดิมไม่ถูกทับ)
--   เก็บทับแผนตั้งต้นเดิมได้ (หน้าเว็บส่งทีละใบ · ฐานข้อมูลไม่บังคับว่าเป็นใบเดียว ผู้เรียกเป็นฝ่ายวางแผนอยู่แล้ว) เมื่อมีเหตุผล 3–500 ตัวอักษร · หนึ่งแถวประวัติต่องานที่ค่าเปลี่ยน (bom_plan_changes.field = 'baseline')
--   ทุกคนที่อ่านแผนได้ (ผู้อ่าน BOM) เห็นแผนตั้งต้นใน app_gantt_plan().baselines · ฝ่ายขายอย่างเดียวได้ [] (เหมือน changes)
--   งานของแผนกที่มีคิว (RB GR PT BG PK) เท่านั้น: ประวัติของแผนผลิตเก็บแผนกในชุดนี้ (bom_plan_changes.dept) · งาน ST (เบิกของซื้อ 1 วัน) ไม่มีแผนตั้งต้น
--   ยังเป็นโหมดทดสอบเท่านั้น: ไม่แตะ private.bom_real_open() (false) และ private.bom_actor() (นอกโหมดทดสอบ = BOM_TEST_MODE_ONLY)
--
-- สิ่งที่แตะ
--   ใหม่: public.bom_plan_baselines (is_test + FK ไป bom_jobs(id, is_test) on delete cascade · หนึ่งแถวต่องาน)
--         trigger private.sandbox_row_scope · revoke anon / authenticated · RLS + policy ปิดทั้งหมด · lab_only_guard_table
--         อยู่ใน private.sandbox_unguarded_tables() (ต่อจาก 'bom_group_overtime') และ public.app_sandbox_purge_bom() (ก่อน bom_plan_changes)
--   ใหม่: public.app_gantt_baseline_save(jsonb, text) security definer · search_path '' · execute ให้ authenticated เท่านั้น
--   ขยาย public.bom_plan_changes.field + 'baseline' (ค่าเดิม / ใหม่ = "YYYY-MM-DD HH24:MI/YYYY-MM-DD HH24:MI" เวลาไทย 33 ตัวอักษร)
--   replace public.app_gantt_plan() จาก 20270127010000_gantt_phase4_m1.sql: + baselines · + rights.baseline (= rights.pp) · นอกนั้นคงเดิม
--   ไม่แตะ: app_gantt_save / app_gantt_capacity / app_gantt_capacity_save / app_gantt_rb_rates / private.gantt_* / bom_jobs / bom_orders
--
-- ลำดับ deploy: apply migration นี้ที่ production (เมื่อผู้ใช้อนุมัติ) ก่อน merge หน้าเว็บที่มีปุ่ม "เก็บแผนตั้งต้น"
--   หน้าเว็บใหม่กับฐานเก่า: app_gantt_plan ไม่ส่ง baselines / rights.baseline → ไม่มีปุ่ม ไม่มีชิป ไม่มีบรรทัดแผนตั้งต้น (โหมดลองจัดแผนและการส่งออกใช้ได้)
--   ก่อน apply ที่ production: เทียบ md5(pg_get_functiondef('public.app_gantt_plan()'::regprocedure)) กับ stack ที่ apply ถึง 20270128010000
--   (ส่วนที่ 0 ตรวจข้อความสำคัญของนิยามเดิมอีกชั้น) · migration รุ่นหลังที่ replace app_gantt_plan ต้องเริ่มจากนิยามของไฟล์นี้
--
-- Rollback (ยังเป็นข้อมูลทดสอบทั้งหมด): create or replace public.app_gantt_plan() กลับเป็นนิยามของ 20270127010000 ·
--   drop function public.app_gantt_baseline_save(jsonb, text) · delete from public.bom_plan_changes where field = 'baseline' แล้วคืน check เดิมของ field ·
--   เอา 'bom_plan_baselines' ออกจาก private.sandbox_unguarded_tables() และ public.app_sandbox_purge_bom() (แทนข้อความกลับในนิยามที่ใช้อยู่) ·
--   drop table public.bom_plan_baselines
-- ============================================================================

-- 0. ตรวจฐานที่ migration นี้ต่อยอด ---------------------------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.app_gantt_plan()') is null or to_regprocedure('private.gantt_queue_depts()') is null
     or to_regprocedure('private.gantt_queue(text,boolean)') is null or to_regprocedure('private.gantt_machine_writer(public.employees,text)') is null
     or to_regclass('public.bom_plan_changes') is null or to_regclass('public.bom_jobs') is null or to_regclass('public.bom_orders') is null then
    raise exception 'ไม่พบแผนผลิตเฟส 4 M1 กรุณา apply 20270127010000_gantt_phase4_m1.sql ก่อน';
  end if;
  if to_regprocedure('private.bom_actor()') is null or to_regprocedure('private.bom_test_mode()') is null
     or to_regprocedure('private.bom_can_read(public.employees)') is null or to_regprocedure('private.bom_can_sell(public.employees)') is null
     or to_regprocedure('private.bom_can_plan_orders(public.employees)') is null or to_regprocedure('private.bom_gr_is_head(public.employees,text)') is null
     or to_regprocedure('private.lab_only_block()') is null or to_regprocedure('private.lab_only_guard_table(regclass)') is null then
    raise exception 'ไม่พบตัวช่วยของ BOM (bom_actor / bom_test_mode / bom_can_read / bom_can_sell / bom_can_plan_orders / bom_gr_is_head / lab_only_block / lab_only_guard_table)';
  end if;
  if to_regclass('public.bom_plan_baselines') is not null then
    raise exception 'public.bom_plan_baselines มีอยู่แล้ว (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  -- นิยามที่จะ replace ยังเป็นของ 20270127010000 (ข้อความสำคัญ) และยังไม่มีแผนตั้งต้น
  if position('''machineDepts''' in pg_get_functiondef('public.app_gantt_plan()'::regprocedure)) = 0
     or position('bom_can_sell' in pg_get_functiondef('public.app_gantt_plan()'::regprocedure)) = 0
     or position('''changes'', case when not v_reader then ''[]''::jsonb' in pg_get_functiondef('public.app_gantt_plan()'::regprocedure)) = 0
     or position('baselines' in pg_get_functiondef('public.app_gantt_plan()'::regprocedure)) > 0 then
    raise exception 'นิยามของ app_gantt_plan ไม่ใช่ของ 20270127010000 (มี migration อื่นแก้ไปแล้ว ต้องเริ่มจากนิยามล่าสุดแทน)';
  end if;
  if position('''overtime''' in coalesce((select pg_get_constraintdef(c.oid) from pg_constraint c
                                           where c.conrelid = to_regclass('public.bom_plan_changes') and c.conname = 'bom_plan_changes_field_check'), '')) = 0
     or position('''baseline''' in coalesce((select pg_get_constraintdef(c.oid) from pg_constraint c
                                            where c.conrelid = to_regclass('public.bom_plan_changes') and c.conname = 'bom_plan_changes_field_check'), '')) > 0 then
    raise exception 'ไม่พบ check ของ bom_plan_changes.field ฉบับเฟส 3 (bom_plan_changes_field_check)';
  end if;
  if not (array['bom_group_overtime', 'bom_plan_changes', 'bom_job_plans'] <@ private.sandbox_unguarded_tables()) then
    raise exception 'private.sandbox_unguarded_tables() ไม่มีตารางของแผนผลิตเฟส 3 (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if position('''bom_plan_changes'', ''bom_group_overtime'',' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)) = 0 then
    raise exception 'public.app_sandbox_purge_bom() ไม่มีรายชื่อ bom_plan_changes, bom_group_overtime (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
end $$;

-- 1. ตาราง ---------------------------------------------------------------------------------------------------------------------------
-- แผนตั้งต้นของงาน (หนึ่งแถวต่องาน × โหมด): วันเริ่ม / เสร็จตามแผนที่หน้าเว็บคำนวณตอนเก็บ · เก็บทับได้ผ่าน app_gantt_baseline_save พร้อมเหตุผลเท่านั้น
--   job_no / order_no = ข้อความรหัสงานและใบ ณ ตอนเก็บ (แบบ bom_plan_changes) · งานถูกลบ (เปิดใบกลับ / ยกเลิกใบ) = แผนตั้งต้นของงานนั้นถูกลบตาม
create table public.bom_plan_baselines (
  id uuid primary key default gen_random_uuid(),
  is_test boolean not null default false,
  job_pk uuid not null,
  dept text not null check (dept in ('RB', 'GR', 'PT', 'BG', 'PK')),
  job_no text not null check (char_length(job_no) between 1 and 40),
  order_no text not null check (char_length(order_no) between 1 and 40),
  planned_start timestamptz not null,
  planned_finish timestamptz not null,
  saved_at timestamptz not null default now(),
  saved_by uuid references public.employees(id) on delete set null,
  check (planned_finish >= planned_start),
  foreign key (job_pk, is_test) references public.bom_jobs(id, is_test) on delete cascade,
  unique (job_pk, is_test)
);
comment on table public.bom_plan_baselines is 'แผนตั้งต้นของงานในแผนผลิต (วันเริ่ม / เสร็จตามแผน ณ ตอนเก็บ) · หนึ่งแถวต่องาน · เขียนผ่าน app_gantt_baseline_save เท่านั้น · อ่านผ่าน app_gantt_plan';

create trigger bom_plan_baselines_sandbox_scope before insert or update or delete on public.bom_plan_baselines
  for each row execute function private.sandbox_row_scope();
revoke all on public.bom_plan_baselines from anon, authenticated;
alter table public.bom_plan_baselines enable row level security;
create policy bom_plan_baselines_no_direct_access on public.bom_plan_baselines for all to authenticated using (false) with check (false);
select private.lab_only_guard_table('public.bom_plan_baselines');

-- ประวัติ: field 'baseline' (แถวของงาน: มีรหัสงานและใบ ไม่มี subject · check bom_plan_changes_subject_kind_check เดิมครอบแล้ว)
alter table public.bom_plan_changes drop constraint bom_plan_changes_field_check;
alter table public.bom_plan_changes add constraint bom_plan_changes_field_check
  check (field in ('order', 'start_not_before', 'urgent', 'locked', 'machine_group', 'group', 'item_group', 'overtime', 'baseline'));
comment on table public.bom_plan_changes is 'ประวัติการแก้แผนผลิต (field: order / start_not_before / urgent / locked / machine_group / baseline ของงาน · group / item_group / overtime ของกำลังการผลิต · ค่าเดิม → ค่าใหม่ · เหตุผล) · เพิ่มอย่างเดียว · อ่านผ่าน app_gantt_plan';

-- 2. ตารางใหม่รู้จักโหมดทดสอบ + ล้างข้อมูลทดสอบ: แทรกชื่อในนิยามที่ใช้อยู่ ------------------------------------------------------
do $$
declare
  v_def text;
  v_new text;
begin
  if not ('bom_plan_baselines' = any (private.sandbox_unguarded_tables())) then
    v_def := pg_get_functiondef('private.sandbox_unguarded_tables()'::regprocedure);
    v_new := replace(v_def, '''bom_group_overtime'',', '''bom_group_overtime'',''bom_plan_baselines'',');
    if v_new = v_def then
      raise exception 'แทรกตารางแผนตั้งต้นใน private.sandbox_unguarded_tables() ไม่ได้ (ไม่พบ ''bom_group_overtime'', ในนิยาม)';
    end if;
    execute v_new;
  end if;
  if not (array['bom_plan_baselines', 'bom_group_overtime', 'bom_item_machine_groups', 'bom_machine_groups', 'bom_job_plans', 'bom_plan_queues', 'bom_plan_changes',
                'bom_order_requests', 'rf_part_categories', 'rf_station_standards', 'itar_requests', 'ncr_edit_history'] <@ private.sandbox_unguarded_tables()) then
    raise exception 'private.sandbox_unguarded_tables() หลังแก้ไม่ครบ';
  end if;

  -- ลบก่อน bom_plan_changes (และก่อน bom_jobs ที่อยู่ท้ายรายการ): แถวแผนตั้งต้นอ้างงาน
  v_def := pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure);
  if position('bom_plan_baselines' in v_def) = 0 then
    v_new := replace(v_def, '''bom_plan_changes'', ''bom_group_overtime'',', '''bom_plan_baselines'', ''bom_plan_changes'', ''bom_group_overtime'',');
    if v_new = v_def then
      raise exception 'แทรกตารางแผนตั้งต้นใน public.app_sandbox_purge_bom() ไม่ได้ (ไม่พบรายชื่อ bom_plan_changes, bom_group_overtime)';
    end if;
    execute v_new;
  end if;
end $$;
revoke all on function private.sandbox_unguarded_tables() from public, anon, authenticated;
revoke all on function public.app_sandbox_purge_bom() from public, anon;
grant execute on function public.app_sandbox_purge_bom() to authenticated;

-- 3. RPC เก็บแผนตั้งต้น ------------------------------------------------------------------------------------------------------------
-- p_jobs = [{ jobId (job_no), plannedStart, plannedFinish }] 1–5000 แถว · เวลาเป็นข้อความ ISO 8601 ที่มีเขตเวลา (เช่น 2026-12-03T01:00:00.000Z)
--   plannedFinish ≥ plannedStart · เริ่มไม่ก่อน 3 ปีที่แล้ว · เสร็จไม่เกิน 5 ปีข้างหน้า · รหัสงานไม่ซ้ำในชุด
--   งานต้องเป็นของโหมดผู้เรียก (is_test = private.bom_test_mode()) ของแผนกที่มีคิว ไม่ยกเลิก และใบยังปล่อยผลิต / กำลังผลิต
-- p_reason (ไม่บังคับ) = เหตุผลของการเก็บทับ 3–500 ตัวอักษรหลังตัดช่องว่าง (ว่าง = ไม่มี)
--   งานที่ยังไม่มีแผนตั้งต้น = เพิ่ม (ไม่มีประวัติ: การเก็บครั้งแรกไม่ใช่การแก้) · งานที่มีแล้ว = เก็บทับได้เมื่อมีเหตุผลเท่านั้น
--     ค่าเปลี่ยน = แก้แถว + ประวัติ 'baseline' หนึ่งแถวต่องาน (ค่าเดิม → ค่าใหม่ เวลาไทยถึงนาที) · ค่าเท่าเดิม = ข้าม
-- คืน { saved: จำนวนที่เพิ่ม, replaced: จำนวนที่เก็บทับ } · ไม่มีอะไรเพิ่มหรือเปลี่ยนเลย = GANTT_NO_CHANGE
-- ลำดับตรวจ: ผู้ทำ (BOM_TEST_MODE_ONLY) -> สิทธิ์ฝ่ายวางแผน (BOM_FORBIDDEN) -> รูปของ p_jobs (GANTT_INVALID) -> รูปของเหตุผล (GANTT_REASON_REQUIRED)
--   -> ทีละแถว: รูป / รหัสซ้ำ / เวลา (GANTT_INVALID) -> งานไม่พบ / ใบไม่เปิด (GANTT_STALE) -> แผนกที่ไม่มีคิว (GANTT_INVALID)
--   -> มีงานที่มีแผนตั้งต้นแล้วแต่ไม่มีเหตุผล (GANTT_REASON_REQUIRED) -> เขียน (มีคนเก็บพร้อมกัน = GANTT_STALE) -> ไม่มีอะไรเปลี่ยน (GANTT_NO_CHANGE)
-- ธุรกรรมเดียว: ข้อผิดพลาดใดก็ตาม = ไม่มีอะไรถูกเขียน
create or replace function public.app_gantt_baseline_save(p_jobs jsonb, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_test boolean;
  v_name text;
  v_item jsonb;
  v_no text;
  v_start_text text;
  v_finish_text text;
  v_start timestamptz;
  v_finish timestamptz;
  v_job record;
  v_old record;
  v_nos text[] := '{}'::text[];
  v_pks uuid[] := '{}'::uuid[];
  v_depts text[] := '{}'::text[];
  v_orders text[] := '{}'::text[];
  v_starts timestamptz[] := '{}'::timestamptz[];
  v_finishes timestamptz[] := '{}'::timestamptz[];
  v_k integer;
  v_rows integer;
  v_saved integer := 0;
  v_replaced integer := 0;
  v_iso constant text := '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,6})?)?(Z|[+-][0-9]{2}:[0-9]{2})$';
begin
  perform private.lab_only_block();
  v_actor := private.bom_actor();
  -- 1. สิทธิ์: ผู้อ่าน BOM ที่จัดคิวได้ทุกแผนก (ฝ่ายวางแผน · เท่ากับ app_gantt_plan().rights.pp)
  if not coalesce(private.bom_can_read(v_actor), false) or not coalesce(private.bom_can_plan_orders(v_actor), false) then
    raise exception 'BOM_FORBIDDEN';
  end if;
  -- 2. รูปของคำขอ
  if p_jobs is null or jsonb_typeof(p_jobs) <> 'array' or jsonb_array_length(p_jobs) < 1 or jsonb_array_length(p_jobs) > 5000 then
    raise exception 'GANTT_INVALID';
  end if;
  if v_reason is not null and (char_length(v_reason) < 3 or char_length(v_reason) > 500) then raise exception 'GANTT_REASON_REQUIRED'; end if;
  v_test := private.bom_test_mode();
  v_name := btrim(coalesce(v_actor.first_name, '') || ' ' || coalesce(v_actor.last_name, ''));

  -- 3. ตรวจทีละแถว (ยังไม่เขียนอะไร)
  for v_item in select e.value from jsonb_array_elements(p_jobs) as e(value) loop
    if jsonb_typeof(v_item) <> 'object' or jsonb_typeof(v_item -> 'jobId') is distinct from 'string'
       or jsonb_typeof(v_item -> 'plannedStart') is distinct from 'string' or jsonb_typeof(v_item -> 'plannedFinish') is distinct from 'string' then
      raise exception 'GANTT_INVALID';
    end if;
    v_no := btrim(v_item ->> 'jobId');
    v_start_text := v_item ->> 'plannedStart';
    v_finish_text := v_item ->> 'plannedFinish';
    if char_length(v_no) < 1 or char_length(v_no) > 40 or v_no = any (v_nos)
       or v_start_text !~ v_iso or v_finish_text !~ v_iso then
      raise exception 'GANTT_INVALID';
    end if;
    begin
      v_start := v_start_text::timestamptz;
      v_finish := v_finish_text::timestamptz;
    exception when others then
      raise exception 'GANTT_INVALID';
    end;
    if v_finish < v_start or v_start < now() - interval '3 years' or v_finish > now() + interval '5 years' then
      raise exception 'GANTT_INVALID';
    end if;
    select j.id, j.dept, j.job_no, o.pi_no into v_job
    from public.bom_jobs j
    join public.bom_orders o on o.id = j.order_pk and o.is_test = j.is_test
    where j.is_test = v_test and j.job_no = v_no and j.status <> 'cancelled' and o.status in ('released', 'in_progress');
    if not found then raise exception 'GANTT_STALE'; end if;
    if not (v_job.dept = any (private.gantt_queue_depts())) then raise exception 'GANTT_INVALID'; end if;
    v_nos := v_nos || v_no;
    v_pks := v_pks || v_job.id;
    v_depts := v_depts || v_job.dept;
    v_orders := v_orders || v_job.pi_no;
    v_starts := v_starts || v_start;
    v_finishes := v_finishes || v_finish;
  end loop;

  -- 4. งานที่มีแผนตั้งต้นแล้ว = เก็บทับ ต้องมีเหตุผล (ล็อกแถวเดิมไว้จนจบธุรกรรม)
  perform 1 from public.bom_plan_baselines b where b.is_test = v_test and b.job_pk = any (v_pks) for update;
  if v_reason is null and exists (select 1 from public.bom_plan_baselines b where b.is_test = v_test and b.job_pk = any (v_pks)) then
    raise exception 'GANTT_REASON_REQUIRED';
  end if;

  -- 5. เขียน: เพิ่มงานใหม่ · เก็บทับงานเดิมที่ค่าเปลี่ยน + ประวัติ
  for v_k in 1 .. cardinality(v_pks) loop
    select b.planned_start, b.planned_finish into v_old from public.bom_plan_baselines b where b.job_pk = v_pks[v_k] and b.is_test = v_test;
    if not found then
      insert into public.bom_plan_baselines (is_test, job_pk, dept, job_no, order_no, planned_start, planned_finish, saved_at, saved_by)
      values (v_test, v_pks[v_k], v_depts[v_k], v_nos[v_k], v_orders[v_k], v_starts[v_k], v_finishes[v_k], now(), v_actor.id)
      on conflict (job_pk, is_test) do nothing;
      get diagnostics v_rows = row_count;
      if v_rows = 0 then raise exception 'GANTT_STALE'; end if; -- มีคนเก็บงานนี้พร้อมกัน
      v_saved := v_saved + 1;
    elsif v_old.planned_start is distinct from v_starts[v_k] or v_old.planned_finish is distinct from v_finishes[v_k] then
      update public.bom_plan_baselines b
      set planned_start = v_starts[v_k], planned_finish = v_finishes[v_k], job_no = v_nos[v_k], order_no = v_orders[v_k], saved_at = now(), saved_by = v_actor.id
      where b.job_pk = v_pks[v_k] and b.is_test = v_test;
      insert into public.bom_plan_changes (is_test, actor, actor_name, dept, job_pk, job_no, order_no, field, old_value, new_value, reason)
      values (v_test, v_actor.id, v_name, v_depts[v_k], v_pks[v_k], v_nos[v_k], v_orders[v_k], 'baseline',
              to_char(v_old.planned_start at time zone 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI') || '/' || to_char(v_old.planned_finish at time zone 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI'),
              to_char(v_starts[v_k] at time zone 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI') || '/' || to_char(v_finishes[v_k] at time zone 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI'),
              v_reason);
      v_replaced := v_replaced + 1;
    end if;
  end loop;
  if v_saved = 0 and v_replaced = 0 then raise exception 'GANTT_NO_CHANGE'; end if;
  return jsonb_build_object('saved', v_saved, 'replaced', v_replaced);
end;
$$;
revoke all on function public.app_gantt_baseline_save(jsonb, text) from public, anon;
grant execute on function public.app_gantt_baseline_save(jsonb, text) to authenticated;

-- 4. RPC แผนผลิต (replace จาก 20270127010000 · + baselines · + rights.baseline) ---------------------------------------------------
-- อ่านแผน: { versions {RB..PK: รุ่น}, queues {RB..PK: [job_no ของงานที่รอทำตามลำดับ (private.gantt_queue)]}, plans [...], changes [...] ใหม่สุดก่อน 500 รายการ,
--            baselines [{jobId, plannedStart, plannedFinish, savedAt}] (เวลา ISO UTC), rights {pp, depts, machineDepts, baseline} }
--   ผู้อ่าน BOM (private.bom_can_read) หรือฝ่ายขาย (private.bom_can_sell · เฟส 4) · queues เป็นคิวเดียวกับที่ app_gantt_save ตรวจ (หน้าเว็บวาดและสร้าง p_order จากรายการนี้)
--   plans + machineGroupId (null = ตามค่าตั้งต้นของชิ้น) · changes + subject (แถวที่ไม่ใช่งาน: jobId / orderId = '')
--   rights: pp = private.bom_can_plan_orders (จัดคิว ตั้งด่วน ล็อกตำแหน่งได้ทุกแผนก) · depts = แผนกที่จัดคิวได้ (ฝ่ายวางแผน = ทุกแผนก · หัวหน้าแผนก = แผนกตัวเอง)
--     machineDepts (เฟส 3.1) = แผนกที่เปลี่ยนกลุ่มเครื่องของงานได้ (private.gantt_machine_writer) · baseline (เฟส 4 M2) = เก็บแผนตั้งต้นได้ (app_gantt_baseline_save · = pp)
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
          'urgent', p.urgent, 'locked', p.locked, 'machineGroupId', p.machine_group_id)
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
      'baseline', v_pp));
end;
$$;
revoke all on function public.app_gantt_plan() from public, anon;
grant execute on function public.app_gantt_plan() to authenticated;
