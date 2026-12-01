-- ============================================================================
-- แผนผลิต (Gantt) เฟส 2: ลำดับคิวรายแผนก + วันเริ่มไม่ก่อน + ด่วน / ล็อก พร้อมประวัติการแก้ · เวลามาตรฐาน RB สำหรับทุกคนที่อ่าน BOM
-- เจ้าของตัดสิน 2026-12-01 (gantt-phase2-contract)
--   1) แก้ได้แค่ลำดับคิว และ "เริ่มไม่ก่อนวันที่" ต่องาน · วันเสร็จคำนวณเสมอ (หน้าเว็บคำนวณ ไม่มีอะไรเก็บ)
--   2) ด่วน: ฝ่ายวางแผน (private.bom_can_plan_orders) ตั้งได้คนเดียว · ล็อก: งานที่เริ่มแล้วล็อกเอง · ฝ่ายวางแผนล็อกตำแหน่งในคิวได้
--      หัวหน้าแผนก (private.bom_gr_is_head) ย้ายงานที่ฝ่ายวางแผนล็อกไม่ได้ และแก้วันเริ่มไม่ก่อนของงานนั้นไม่ได้
--   3) งานที่พัก (bom_jobs.status = 'hold') ออกจากคิวจนกว่าจะทำต่อ · ทุกการแก้ต้องมีเหตุผล · ทุกคนที่อ่านแผนได้อ่านประวัติ
--   4) ทุกคนที่อ่าน BOM (private.bom_can_read) ได้นาทีต่อ kg ของคอมปาวด์ (ไม่ได้สูตร น้ำหนัก ราคา หรืออัตราค่าแรง)
--   สิทธิ์: ฝ่ายวางแผนแก้คิวทุกแผนก (RB GR PT BG PK) · หัวหน้าแผนกแก้เฉพาะแผนกตัวเอง · คนอื่นอ่านอย่างเดียว
--   ยังเป็นโหมดทดสอบเท่านั้น: ไม่แตะ private.bom_real_open() (false) และ private.bom_actor() (นอกโหมดทดสอบ = BOM_TEST_MODE_ONLY)
--
-- งาน "รอคิว" (pending) ของแผนก = งานของแผนก (โหมดเดียวกับผู้เรียก) ที่ไม่ done / hold และยังไม่เริ่ม ของใบที่ released / in_progress
--   "เริ่มแล้ว" = เงื่อนไขต่องานของ private.bom_started_jobs (20261130010000) ยกเว้นรายงาน: status <> 'queued' หรือ qty_done > 0 หรือ qty_reject > 0
--   หรือมีรายงานที่ไม่ใช่การพักงาน (kind ว่าง / ไม่ใช่ 'hold' · รายงานพักงานอย่างเดียวไม่นับ) หรือผูก WO ที่เลย released แล้ว / หา WO ไม่พบ
--   (private.gantt_job_started · ไม่แก้ bom_started_jobs ซึ่งยังนับทุกรายงาน)
--   รหัสงานที่ client เห็น = bom_jobs.job_no · รหัสใบ = bom_orders.pi_no (เหมือน private.bom_records)
-- คิวที่รอทำ (private.gantt_queue) = งานรอคิวเรียงตามลำดับที่ใช้จริง: ฐานข้อมูลเป็นที่เดียวที่ตัดสิน · app_gantt_plan ส่งให้ทุกคนที่อ่าน (queues) · app_gantt_save ตรวจกับคิวนี้
--   หน้าเว็บวาดตามคิวนี้และสร้าง p_order จากคิวนี้ (ไม่สร้างจากรายการงานในหน้า) · ไม่ต้องโหลด WO ของ RubberFlow ในหน้าเพื่อรู้ว่างาน RB ไหนรอทำ
--   ลำดับ "ลำดับที่รอทำ" ในประวัติ = ตำแหน่งในบรรดางานที่ยังไม่เริ่ม (1..n) เลขเดียวกับที่หน้าต่างแก้แสดง
--
-- สิ่งที่แตะ
--   ใหม่: public.bom_job_plans (แผนต่องาน: ลำดับ วันเริ่มไม่ก่อน ด่วน ล็อก) · public.bom_plan_queues (รุ่นของคิวต่อแผนก × โหมด)
--         public.bom_plan_changes (ประวัติ เพิ่มอย่างเดียว) · ทั้งสามตาราง: is_test + trigger private.sandbox_row_scope · revoke anon / authenticated ·
--         RLS + policy ปิดทั้งหมด · lab_only_guard_table · อยู่ใน private.sandbox_unguarded_tables() และ public.app_sandbox_purge_bom() (ลบก่อน bom_jobs)
--   ใหม่: private.gantt_queue_depts() · private.gantt_job_started(public.bom_jobs) · private.gantt_pending(text, boolean) · private.gantt_queue(text, boolean)
--         public.app_gantt_plan() · public.app_gantt_rb_rates() · public.app_gantt_save(text, bigint, text[], text, jsonb, text)
--   แก้ในที่ (อ่านนิยามที่ใช้อยู่แล้วแทนข้อความ ไม่คัดลอกทั้งฟังก์ชัน):
--         private.sandbox_unguarded_tables() + 'bom_job_plans', 'bom_plan_queues', 'bom_plan_changes' ต่อจาก 'bom_order_requests'
--         public.app_sandbox_purge_bom() + ลบสามตารางนี้ของโหมดทดสอบก่อน bom_order_requests
--   ไม่แตะ: bom_jobs / bom_orders / app_bom_save_master / private.bom_started_jobs / private.bom_real_open / การมองเห็น BOM
--
-- app_gantt_rb_rates ตรงกับ modules/cost-rules.js + modules/production-schedule.js (recipeFacts) ทุกข้อ:
--   สูตร = currentRevision (approved revision สูงสุด ไม่มีก็ draft สูงสุด ไม่มีก็ revision สูงสุด) ของ rf_recipes.recipe_code = bom_compounds.recipe_id
--   น้ำหนักต่อชุดผสม = formulaCost().batchKg (สูตรแบบน้ำหนัก = ผลรวม kg ของบรรทัด ไม่ติดลบ · แบบ PHR = batch_kg) ปัด 9 ตำแหน่ง
--   เวลามาตรฐาน = standardAt (รหัสสินค้าของสูตร · effective_from ไม่เกินวันนี้ตามเวลาไทย มากสุด ซ้ำวันใช้ created_at ล่าสุด)
--   นาที = standardMinutes (ผลรวมนาทีของ 7 ขั้นใน private.rf_standard_steps() ไม่ติดลบ) ปัด 6 ตำแหน่ง · minutesPerKg = นาที ÷ น้ำหนักต่อชุดผสม
--   ขาด: ไม่มีสูตร = no-recipe · ไม่มีเวลามาตรฐาน / นาทีรวม 0 = no-standard · น้ำหนักต่อชุดผสม 0 = no-weight
--
-- ลำดับ deploy: apply migration นี้ก่อน merge หน้าเว็บที่เรียก app_gantt_plan / app_gantt_rb_rates / app_gantt_save
--   migration รุ่นหลังที่ replace private.sandbox_unguarded_tables() / public.app_sandbox_purge_bom() ต้องคง bom_job_plans bom_plan_queues bom_plan_changes ไว้
--   (ไฟล์นี้แก้ในนิยามที่ใช้อยู่ จึงไม่มีนิยามเต็มของสองตัวนั้นในไฟล์นี้ให้คัดลอก · ถ้าข้อความที่ต้องแทนไม่อยู่ในนิยามที่ใช้อยู่ migration หยุดพร้อมข้อความ)
--
-- Rollback (ยังเป็นข้อมูลทดสอบทั้งหมด): drop function public.app_gantt_save(text, bigint, text[], text, jsonb, text), public.app_gantt_rb_rates(),
--   public.app_gantt_plan(), private.gantt_queue(text, boolean), private.gantt_pending(text, boolean), private.gantt_job_started(public.bom_jobs), private.gantt_queue_depts() ·
--   เอาสามชื่อตารางออกจาก private.sandbox_unguarded_tables() และ public.app_sandbox_purge_bom() ·
--   drop table public.bom_plan_changes, public.bom_job_plans, public.bom_plan_queues
-- ============================================================================

-- 0. ตรวจฐานที่ migration นี้ต่อยอด ---------------------------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('private.bom_actor()') is null or to_regprocedure('private.bom_test_mode()') is null
     or to_regprocedure('private.bom_can_read(public.employees)') is null or to_regprocedure('private.bom_can_plan_orders(public.employees)') is null
     or to_regprocedure('private.bom_gr_is_head(public.employees,text)') is null or to_regprocedure('private.bom_started_jobs(uuid)') is null
     or to_regprocedure('private.bom_ms(timestamptz)') is null then
    raise exception 'ไม่พบตัวช่วยของ BOM (bom_actor / bom_test_mode / bom_can_read / bom_can_plan_orders / bom_gr_is_head / bom_started_jobs / bom_ms)';
  end if;
  if to_regclass('public.rf_station_standards') is null or to_regprocedure('private.rf_standard_steps()') is null
     or to_regprocedure('private.rf_items_by_weight(jsonb)') is null then
    raise exception 'ไม่พบเวลามาตรฐานของ RB กรุณา apply 20270109010000 / 20270110010000 ก่อน';
  end if;
  if not (array['bom_order_requests', 'rf_part_categories'] <@ private.sandbox_unguarded_tables()) then
    raise exception 'private.sandbox_unguarded_tables() ไม่มี bom_order_requests / rf_part_categories (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
end $$;

-- 1. ตาราง (แยกโหมดด้วย is_test) ----------------------------------------------------------------------------------------------
-- รุ่นของคิวต่อแผนก × โหมด: app_gantt_save ล็อกแถวนี้ (for update) แล้วเทียบรุ่นที่ client ถือ · สร้างเมื่อบันทึกครั้งแรก (ไม่มีแถว = รุ่น 0)
create table public.bom_plan_queues (
  dept text not null check (dept in ('RB', 'GR', 'PT', 'BG', 'PK')),
  is_test boolean not null default false,
  version bigint not null default 0 check (version >= 0),
  updated_at timestamptz not null default now(),
  primary key (dept, is_test)
);
comment on table public.bom_plan_queues is 'รุ่นของคิวแผนผลิตต่อแผนก (RB GR PT BG PK) × โหมด · +1 ทุกครั้งที่ app_gantt_save บันทึก · อ่าน / เขียนผ่าน app_gantt_plan / app_gantt_save เท่านั้น';

-- แผนต่องาน: queue_rank = ลำดับในคิวของแผนก (1..n ของงานรอคิว ณ ตอนบันทึก · งานที่ออกจากคิวคงค่าเดิม) · วันเริ่มไม่ก่อน · ด่วน / ล็อก (ฝ่ายวางแผนตั้ง)
create table public.bom_job_plans (
  id uuid primary key default gen_random_uuid(),
  is_test boolean not null default false,
  job_pk uuid not null,
  dept text not null check (dept in ('RB', 'GR', 'PT', 'BG', 'PK')),
  queue_rank integer check (queue_rank is null or queue_rank between 1 and 100000),
  start_not_before date check (start_not_before is null or start_not_before >= date '2000-01-01'),
  urgent boolean not null default false,
  locked boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.employees(id) on delete set null,
  foreign key (job_pk, is_test) references public.bom_jobs(id, is_test) on delete cascade,
  unique (job_pk, is_test)
);
create index bom_job_plans_dept_idx on public.bom_job_plans (is_test, dept);
comment on table public.bom_job_plans is 'แผนผลิตต่องานรายแผนก: ลำดับคิว วันเริ่มไม่ก่อน ด่วน ล็อก · วันเสร็จไม่เก็บ (หน้าเว็บคำนวณ) · เขียนผ่าน app_gantt_save เท่านั้น';

-- ประวัติการแก้ (เพิ่มอย่างเดียว · ไม่มี RPC ใดแก้หรือลบ ยกเว้นการล้างข้อมูลทดสอบ) · seq = ลำดับที่เขียน (แถวของการบันทึกเดียวกันมี created_at เดียวกัน)
--   ใหม่สุดก่อน = created_at desc แล้ว seq desc
create table public.bom_plan_changes (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  is_test boolean not null default false,
  created_at timestamptz not null default now(),
  actor uuid references public.employees(id) on delete set null,
  actor_name text not null default '' check (char_length(actor_name) <= 200),
  dept text not null check (dept in ('RB', 'GR', 'PT', 'BG', 'PK')),
  job_pk uuid,
  job_no text not null check (char_length(job_no) between 1 and 40),
  order_no text not null check (char_length(order_no) between 1 and 40),
  field text not null check (field in ('order', 'start_not_before', 'urgent', 'locked')),
  old_value text check (old_value is null or char_length(old_value) <= 40),
  new_value text check (new_value is null or char_length(new_value) <= 40),
  reason text not null check (char_length(reason) between 3 and 500),
  -- งานถูกลบ (เปิดใบกลับ / ยกเลิกใบ) = ประวัติยังอยู่ job_pk เป็น null (รหัสงานและใบเก็บเป็นข้อความแล้ว)
  foreign key (job_pk, is_test) references public.bom_jobs(id, is_test) on delete set null (job_pk)
);
create index bom_plan_changes_recent_idx on public.bom_plan_changes (is_test, created_at desc, seq desc);
create index bom_plan_changes_job_idx on public.bom_plan_changes (job_pk, is_test);
comment on table public.bom_plan_changes is 'ประวัติการแก้แผนผลิต (field: order / start_not_before / urgent / locked · ค่าเดิม → ค่าใหม่ · เหตุผล) · เพิ่มอย่างเดียว · อ่านผ่าน app_gantt_plan';

create trigger bom_plan_queues_sandbox_scope before insert or update or delete on public.bom_plan_queues
  for each row execute function private.sandbox_row_scope();
create trigger bom_job_plans_sandbox_scope before insert or update or delete on public.bom_job_plans
  for each row execute function private.sandbox_row_scope();
create trigger bom_plan_changes_sandbox_scope before insert or update or delete on public.bom_plan_changes
  for each row execute function private.sandbox_row_scope();
revoke all on public.bom_plan_queues, public.bom_job_plans, public.bom_plan_changes from anon, authenticated;
do $$
begin
  execute format('revoke all on sequence %s from anon, authenticated', pg_get_serial_sequence('public.bom_plan_changes', 'seq'));
end $$;
alter table public.bom_plan_queues enable row level security;
alter table public.bom_job_plans enable row level security;
alter table public.bom_plan_changes enable row level security;
create policy bom_plan_queues_no_direct_access on public.bom_plan_queues for all to authenticated using (false) with check (false);
create policy bom_job_plans_no_direct_access on public.bom_job_plans for all to authenticated using (false) with check (false);
create policy bom_plan_changes_no_direct_access on public.bom_plan_changes for all to authenticated using (false) with check (false);

select private.lab_only_guard_table('public.bom_plan_queues');
select private.lab_only_guard_table('public.bom_job_plans');
select private.lab_only_guard_table('public.bom_plan_changes');

-- 2. ตารางใหม่รู้จักโหมดทดสอบ + ล้างข้อมูลทดสอบ: แทรกชื่อในนิยามที่ใช้อยู่ ------------------------------------------------------
do $$
declare
  v_def text;
  v_new text;
begin
  if not ('bom_job_plans' = any (private.sandbox_unguarded_tables())) then
    v_def := pg_get_functiondef('private.sandbox_unguarded_tables()'::regprocedure);
    v_new := replace(v_def, '''bom_order_requests'',', '''bom_order_requests'',''bom_job_plans'',''bom_plan_queues'',''bom_plan_changes'',');
    if v_new = v_def then
      raise exception 'แทรกตารางแผนผลิตใน private.sandbox_unguarded_tables() ไม่ได้ (ไม่พบ ''bom_order_requests'', ในนิยาม)';
    end if;
    execute v_new;
  end if;
  if not (array['bom_job_plans', 'bom_plan_queues', 'bom_plan_changes', 'bom_order_requests', 'rf_part_categories', 'rf_station_standards', 'itar_requests']
          <@ private.sandbox_unguarded_tables()) then
    raise exception 'private.sandbox_unguarded_tables() หลังแก้ไม่ครบ';
  end if;

  -- ลบก่อน bom_order_requests (ต้นรายการ) ซึ่งอยู่ก่อน bom_jobs: แถวแผนอ้างงาน
  v_def := pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure);
  if position('bom_plan_changes' in v_def) = 0 then
    v_new := replace(v_def, '''bom_order_requests'', ''bom_gr_records'',',
      '''bom_plan_changes'', ''bom_job_plans'', ''bom_plan_queues'', ''bom_order_requests'', ''bom_gr_records'',');
    if v_new = v_def then
      raise exception 'แทรกตารางแผนผลิตใน public.app_sandbox_purge_bom() ไม่ได้ (ไม่พบรายชื่อตารางที่ขึ้นต้นด้วย bom_order_requests, bom_gr_records)';
    end if;
    execute v_new;
  end if;
end $$;
revoke all on function private.sandbox_unguarded_tables() from public, anon, authenticated;
revoke all on function public.app_sandbox_purge_bom() from public, anon;
grant execute on function public.app_sandbox_purge_bom() to authenticated;

-- 3. ตัวช่วย -----------------------------------------------------------------------------------------------------------------------
-- แผนกที่มีคิวในแผนผลิต (ตามลำดับที่หน้าเว็บแสดง)
create or replace function private.gantt_queue_depts()
returns text[]
language sql
immutable
set search_path = ''
as $$ select array['RB', 'GR', 'PT', 'BG', 'PK'] $$;
revoke all on function private.gantt_queue_depts() from public, anon, authenticated;

-- งานนี้เริ่มแล้วหรือยัง: เงื่อนไขต่องานของ private.bom_started_jobs (นิยามล่าสุด 20261130010000) ยกเว้นรายงานพักงาน (kind 'hold') ไม่นับว่าเริ่ม
--   (bom_started_jobs ใช้โหมดของผู้เรียกกับ rf_orders · งานที่ส่งเข้ามาอยู่ในโหมดนั้นแล้ว จึงใช้ is_test ของงานแทนได้)
create or replace function private.gantt_job_started(p_job public.bom_jobs)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_job.status <> 'queued' or p_job.qty_done > 0 or p_job.qty_reject > 0
      -- รายงานที่ไม่ใช่การพักงาน (kind ว่าง หรือไม่ใช่ 'hold') · รายงานพักงานอย่างเดียวไม่นับว่าเริ่ม (คำตัดสิน 2026-12-01: งานที่พักก่อนลงมือแล้วกลับมารอคิว คืนที่เดิมและย้ายได้)
      or exists (select 1 from jsonb_array_elements(p_job.reports) as r(report)
                 where r.report ->> 'kind' is null or r.report ->> 'kind' <> 'hold')
      -- ผูก WO: นับว่าเริ่มแล้วต่อเมื่อ WO เลย released ไปแล้ว หรือหา WO ไม่พบ (WO planned / released / cancelled ไม่นับ)
      or (p_job.external_ref is not null and not exists (
            select 1 from public.rf_orders o
            where o.is_test = p_job.is_test and o.wo_no = (p_job.external_ref ->> 'woId') and o.source_job_no = p_job.job_no
              and o.status in ('planned', 'released', 'cancelled')))
$$;
revoke all on function private.gantt_job_started(public.bom_jobs) from public, anon, authenticated;

-- งานรอคิวของแผนก p_dept ในโหมด p_test พร้อมแผนเดิม (ไม่มีแถวแผน = rank null ไม่ด่วน ไม่ล็อก)
create or replace function private.gantt_pending(p_dept text, p_test boolean)
returns table (job_pk uuid, job_no text, order_no text, queue_rank integer, start_not_before date, urgent boolean, locked boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select j.id, j.job_no, o.pi_no, p.queue_rank, p.start_not_before, coalesce(p.urgent, false), coalesce(p.locked, false)
  from public.bom_jobs j
  join public.bom_orders o on o.id = j.order_pk and o.is_test = j.is_test
  left join public.bom_job_plans p on p.job_pk = j.id and p.is_test = j.is_test
  where j.is_test = p_test and j.dept = p_dept
    and j.status not in ('done', 'hold')
    and o.status in ('released', 'in_progress')
    and not private.gantt_job_started(j)
$$;
revoke all on function private.gantt_pending(text, boolean) from public, anon, authenticated;

-- คิวที่รอทำของแผนก p_dept ในโหมด p_test = งานของ private.gantt_pending เรียงตามลำดับที่ใช้จริง (pos 1..n) · ที่เดียวที่ตัดสินลำดับ
--   งานด่วนทั้งหมดก่อน แล้วงานอื่น · ในแต่ละกลุ่ม: งานที่มีลำดับ (queue_rank แล้วคีย์ตั้งต้น) รวมกับงานที่ยังไม่มีลำดับ (คีย์ตั้งต้น) แบบรวมสองรายการที่เรียงแล้ว:
--   หยิบงานที่ยังไม่มีลำดับเมื่อคีย์ตั้งต้นของมันน้อยกว่าของงานที่มีลำดับตัวถัดไปอย่างเดียว (เท่ากันไม่ได้ · คีย์ไม่ซ้ำเพราะ job_no ไม่ซ้ำในโหมด)
--   คีย์ตั้งต้น = wh_due ของใบ → ordered_at ของใบ → pi_no (collate "C") → เวลาสร้างงานเป็น ms (private.bom_ms แบบที่ client เห็น) → job_no (collate "C") · น้อยก่อน null ท้าย
--   ต้องเท่ากับทางสำรองของ modules/production-schedule.js (defaultCompare + mergeRanked) และ ganttQueue ของ scripts/pilot-harness-mock.mjs ทุกข้อ รวมการตัดสินเมื่อเท่ากัน
create or replace function private.gantt_queue(p_dept text, p_test boolean)
returns table (pos integer, job_pk uuid, job_no text, order_no text, queue_rank integer, start_not_before date, urgent boolean, locked boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_pk uuid[];
  v_no text[];
  v_order_no text[];
  v_rank integer[];
  v_snb date[];
  v_urgent boolean[];
  v_locked boolean[];
  v_ranked integer[];
  v_loose integer[];
  v_out integer[] := '{}'::integer[];
  v_group boolean;
  v_i integer;
  v_j integer;
begin
  -- งานรอคิวเรียงตามคีย์ตั้งต้น: ดัชนีในอาร์เรย์ (1..n) = อันดับของคีย์ตั้งต้น
  select array_agg(k.job_pk order by k.dk), array_agg(k.job_no order by k.dk), array_agg(k.order_no order by k.dk), array_agg(k.queue_rank order by k.dk),
         array_agg(k.start_not_before order by k.dk), array_agg(k.urgent order by k.dk), array_agg(k.locked order by k.dk)
    into v_pk, v_no, v_order_no, v_rank, v_snb, v_urgent, v_locked
  from (
    select g.job_pk, g.job_no, g.order_no, g.queue_rank, g.start_not_before, g.urgent, g.locked,
           row_number() over (order by o.wh_due, o.ordered_at, o.pi_no collate "C", private.bom_ms(jb.created_at), jb.job_no collate "C") as dk
    from private.gantt_pending(p_dept, p_test) g
    join public.bom_jobs jb on jb.id = g.job_pk and jb.is_test = p_test
    join public.bom_orders o on o.id = jb.order_pk and o.is_test = jb.is_test) k;
  if v_no is null then
    return;
  end if;

  -- งานด่วนก่อน แล้วงานอื่น · แต่ละกลุ่มรวมสองรายการที่เรียงแล้ว (อ้างงานด้วยอันดับคีย์ตั้งต้น)
  foreach v_group in array array[true, false] loop
    select coalesce(array_agg(u.d::integer order by u.r, u.d) filter (where u.r is not null), '{}'::integer[]),
           coalesce(array_agg(u.d::integer order by u.d) filter (where u.r is null), '{}'::integer[])
      into v_ranked, v_loose
    from unnest(v_rank, v_urgent) with ordinality as u(r, urg, d)
    where u.urg = v_group;
    v_i := 1;
    v_j := 1;
    while v_i <= cardinality(v_ranked) or v_j <= cardinality(v_loose) loop
      if v_j > cardinality(v_loose) then
        v_out := v_out || v_ranked[v_i];
        v_i := v_i + 1;
      elsif v_i > cardinality(v_ranked) or v_loose[v_j] < v_ranked[v_i] then
        v_out := v_out || v_loose[v_j];
        v_j := v_j + 1;
      else
        v_out := v_out || v_ranked[v_i];
        v_i := v_i + 1;
      end if;
    end loop;
  end loop;

  return query
    select s.n::integer, v_pk[s.d], v_no[s.d], v_order_no[s.d], v_rank[s.d], v_snb[s.d], v_urgent[s.d], v_locked[s.d]
    from unnest(v_out) with ordinality as s(d, n)
    order by s.n;
end;
$$;
revoke all on function private.gantt_queue(text, boolean) from public, anon, authenticated;

-- 4. RPC ---------------------------------------------------------------------------------------------------------------------------
-- อ่านแผน: { versions {RB..PK: รุ่น}, queues {RB..PK: [job_no ของงานที่รอทำตามลำดับ (private.gantt_queue)]}, plans [...], changes [...] ใหม่สุดก่อน 500 รายการ, rights {pp, depts} }
--   ผู้อ่าน BOM เท่านั้น · queues เป็นคิวเดียวกับที่ app_gantt_save ตรวจ (หน้าเว็บวาดและสร้าง p_order จากรายการนี้)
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
  v_pp boolean;
begin
  perform private.lab_only_block();
  v_actor := private.bom_actor();
  if not coalesce(private.bom_can_read(v_actor), false) then raise exception 'BOM_FORBIDDEN'; end if;
  v_test := private.bom_test_mode();
  v_pp := coalesce(private.bom_can_plan_orders(v_actor), false);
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
          'urgent', p.urgent, 'locked', p.locked)
        order by j.dept collate "C", p.queue_rank nulls last, j.job_no collate "C")
      from public.bom_job_plans p
      join public.bom_jobs j on j.id = p.job_pk and j.is_test = p.is_test
      where p.is_test = v_test), '[]'::jsonb),
    'changes', coalesce((
      select jsonb_agg(jsonb_build_object(
          'at', to_char(c.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'by', c.actor_name, 'dept', c.dept,
          'jobId', c.job_no, 'orderId', c.order_no, 'field', c.field, 'from', c.old_value, 'to', c.new_value, 'reason', c.reason)
        order by c.created_at desc, c.seq desc)
      from (select * from public.bom_plan_changes h where h.is_test = v_test order by h.created_at desc, h.seq desc limit 500) c), '[]'::jsonb),
    'rights', jsonb_build_object(
      'pp', v_pp,
      'depts', coalesce((
        select jsonb_agg(u.dept order by u.n)
        from unnest(private.gantt_queue_depts()) with ordinality as u(dept, n)
        where v_pp or coalesce(private.bom_gr_is_head(v_actor, u.dept), false)), '[]'::jsonb)));
end;
$$;
revoke all on function public.app_gantt_plan() from public, anon;
grant execute on function public.app_gantt_plan() to authenticated;

-- นาทีมาตรฐานของ RB ต่อ kg ต่อคอมปาวด์: { rates [{compound, minutesPerKg}], missing [{compound, reason}] } · ผู้อ่าน BOM เท่านั้น
--   ไม่ส่งสูตร น้ำหนักต่อชุดผสม นาทีรวม ราคา หรืออัตราค่าแรง · ชั่วโมง RB ของงาน = จำนวน × kg ต่อหน่วย × minutesPerKg ÷ 60 (หน้าเว็บ)
create or replace function public.app_gantt_rb_rates()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_test boolean;
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_out jsonb;
begin
  perform private.lab_only_block();
  v_actor := private.bom_actor();
  if not coalesce(private.bom_can_read(v_actor), false) then raise exception 'BOM_FORBIDDEN'; end if;
  v_test := private.bom_test_mode();

  with comp as (
    select c.code, btrim(c.recipe_id) as recipe_id
    from public.bom_compounds c
    where c.is_test = v_test and btrim(coalesce(c.recipe_id, '')) <> ''
  ),
  -- currentRevision: approved revision สูงสุด ไม่มีก็ draft สูงสุด ไม่มีก็ revision สูงสุด
  rec as (
    select cp.code, r.id as recipe_pk, r.product_code, r.items, r.batch_kg
    from comp cp
    left join lateral (
      select x.id, x.product_code, x.items, x.batch_kg
      from public.rf_recipes x
      where x.is_test = v_test and x.recipe_code = cp.recipe_id
      order by (x.status = 'approved') desc, (x.status = 'draft') desc, x.revision desc
      limit 1) r on true
  ),
  facts as (
    select rc.code, rc.recipe_pk,
      -- formulaCost().batchKg: แบบน้ำหนัก = ผลรวม kg ของบรรทัด (ติดลบนับ 0) · แบบ PHR = batch_kg · ปัด 9 ตำแหน่ง
      case when rc.recipe_pk is null then null
           when private.rf_items_by_weight(rc.items) then
             round((select coalesce(sum(greatest((e ->> 'kg')::numeric, 0)), 0) from jsonb_array_elements(rc.items) e), 9)
           else round(rc.batch_kg, 9) end as batch_kg,
      -- standardMinutes: ผลรวมนาทีของ 7 ขั้น (บรรทัดแรกของแต่ละขั้น · ไม่ใช่ตัวเลข / ติดลบนับ 0) ปัด 6 ตำแหน่ง · ไม่มีเวลามาตรฐาน = null
      case when st.steps is null then null
           else round((
             select coalesce(sum(m.minutes), 0)
             from unnest(private.rf_standard_steps()) as k(step)
             cross join lateral (
               select case when jsonb_typeof(s.e -> 'minutes') = 'number' then greatest((s.e ->> 'minutes')::numeric, 0) else 0 end as minutes
               from jsonb_array_elements(st.steps) with ordinality as s(e, n)
               where s.e ->> 'step' = k.step
               order by s.n
               limit 1) m), 6) end as minutes
    from rec rc
    -- standardAt: เวลามาตรฐานของรหัสสินค้าของสูตร ที่ effective_from ไม่เกินวันนี้ มากสุด ซ้ำวันใช้ created_at ล่าสุด
    left join lateral (
      select ss.steps
      from public.rf_station_standards ss
      where rc.recipe_pk is not null and rc.product_code <> '' and ss.is_test = v_test and ss.product_code = rc.product_code
        and ss.effective_from <= v_today and jsonb_typeof(ss.steps) = 'array'
      order by ss.effective_from desc, ss.created_at desc, ss.id desc
      limit 1) st on true
  ),
  judged as (
    select f.code, f.batch_kg, f.minutes,
      case when f.recipe_pk is null then 'no-recipe'
           when f.minutes is null or f.minutes <= 0 then 'no-standard'
           when f.batch_kg is null or f.batch_kg <= 0 then 'no-weight'
           else '' end as reason
    from facts f
  )
  select jsonb_build_object(
    'rates', coalesce(jsonb_agg(jsonb_build_object('compound', g.code, 'minutesPerKg', trim_scale(round(g.minutes / nullif(g.batch_kg, 0), 12)))
                                order by g.code collate "C") filter (where g.reason = ''), '[]'::jsonb),
    'missing', coalesce(jsonb_agg(jsonb_build_object('compound', g.code, 'reason', g.reason)
                                  order by g.code collate "C") filter (where g.reason <> ''), '[]'::jsonb))
  into v_out
  from judged g;
  return v_out;
end;
$$;
revoke all on function public.app_gantt_rb_rates() from public, anon;
grant execute on function public.app_gantt_rb_rates() to authenticated;

-- บันทึกคิวของแผนก p_dept (ธุรกรรมเดียว) · คืน { version }
--   Q = private.gantt_queue(p_dept) ปัจจุบัน (คิวที่รอทำ · ส่งให้หน้าเว็บใน app_gantt_plan().queues)
--   p_order = รหัสงาน (job_no) ของ Q ทุกงานตามลำดับที่ต้องการ (ต้องตรงชุดพอดี) · p_job_id (บังคับ) = งานที่ผู้ใช้ย้ายหรือแก้ · ย้ายได้เฉพาะงานนี้ (งานอื่นต้องเรียงเหมือน Q)
--   p_patch = ค่าของงานนั้น (startNotBefore 'YYYY-MM-DD' | null · urgent bool · locked bool) · p_reason 3-500 ตัวอักษร (ตัดช่องว่างหัวท้าย)
--   หลังแก้: งานด่วนทุกงานต้องอยู่ก่อนงานไม่ด่วนทุกงานใน p_order · หัวหน้าแผนก: ย้ายงานที่ฝ่ายวางแผนล็อก / แก้วันเริ่มของมันไม่ได้
--     และงานที่ล็อกอื่น ๆ ต้องอยู่ตำแหน่งเดิมใน p_order เท่ากับใน Q (ย้ายงานข้ามงานที่ล็อกจนมันเลื่อนไม่ได้ · รวมงานใหม่ที่ยังไม่มีลำดับ)
--   เขียน: queue_rank = ตำแหน่งใน p_order ของทุกงาน · ค่าใน patch · ประวัติ: แถว 'order' เดียวของ p_job_id เมื่อตำแหน่งเปลี่ยน
--     (จาก = ตำแหน่งใน Q · เป็น = ตำแหน่งใน p_order · นับในบรรดางานที่ยังไม่เริ่ม) + หนึ่งแถวต่อค่าที่ patch เปลี่ยนจริง · เลื่อนเลขอย่างเดียวไม่นับว่าเปลี่ยน
--   ลำดับตรวจ: ผู้ทำ (BOM_TEST_MODE_ONLY) -> แผนก (GANTT_INVALID) -> สิทธิ์ (BOM_FORBIDDEN) -> เหตุผล (GANTT_REASON_REQUIRED) -> รุ่น (GANTT_STALE)
--     -> ชุดงานของ p_order เทียบ Q (GANTT_STALE) -> ไม่มีรหัสงาน / รูปของ patch (GANTT_INVALID) -> หัวหน้าแผนกตั้งด่วน / ล็อก (BOM_FORBIDDEN)
--     -> งานที่แก้ไม่อยู่ใน Q (GANTT_STARTED / GANTT_INVALID) -> งานอื่นถูกย้าย (GANTT_INVALID) -> ค่าใน patch (GANTT_INVALID)
--     -> งานด่วนไม่อยู่หน้างานไม่ด่วน (GANTT_INVALID) -> หัวหน้าแผนก: งานที่ล็อก (GANTT_LOCKED) -> ไม่มีอะไรเปลี่ยน (GANTT_NO_CHANGE)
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
    else
      raise exception 'GANTT_INVALID';
    end if;
  end loop;
  -- เปลี่ยนจริงเท่านั้นที่นับ
  v_has_snb := v_has_snb and v_snb is distinct from v_target.start_not_before;
  v_has_urgent := v_has_urgent and v_urgent is distinct from v_target.urgent;
  v_has_locked := v_has_locked and v_locked is distinct from v_target.locked;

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

  -- 9. หัวหน้าแผนก: งานที่ฝ่ายวางแผนล็อกย้าย / แก้วันเริ่มไม่ได้ · งานที่ล็อกอื่นต้องอยู่ตำแหน่งเดิม (ย้ายงานข้ามจนมันเลื่อนไม่ได้)
  if not v_pp then
    if v_target.locked and (v_new_pos <> v_old_pos or v_has_snb) then raise exception 'GANTT_LOCKED'; end if;
    for v_k in 1 .. cardinality(v_q) loop
      if v_q_locked[v_k] and v_q[v_k] <> v_job_no and v_order[v_k] is distinct from v_q[v_k] then
        raise exception 'GANTT_LOCKED';
      end if;
    end loop;
  end if;

  -- 10. ต้องมีการเปลี่ยนจริง: ตำแหน่งของงานนี้ หรือค่าใน patch (เลื่อนเลขของงานอื่นอย่างเดียวไม่นับ)
  if v_new_pos = v_old_pos and not v_has_snb and not v_has_urgent and not v_has_locked then raise exception 'GANTT_NO_CHANGE'; end if;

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
  if v_has_snb or v_has_urgent or v_has_locked then
    update public.bom_job_plans p
    set start_not_before = case when v_has_snb then v_snb else p.start_not_before end,
        urgent = case when v_has_urgent then v_urgent else p.urgent end,
        locked = case when v_has_locked then v_locked else p.locked end,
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
