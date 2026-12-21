-- ============================================================================
-- แปรรูปยาง GR: หัวหน้ามอบหมายงานให้พนักงาน (ต่อ งาน x ขั้น x คน) + แจ้งแผนกจากผังสายการผลิต (โรงงาน ส่วน A และ C)
--
-- คำตอบเจ้าของโรงงาน 2026-12-21
--   1) หัวหน้า GR (private.bom_gr_is_head) หรือฝ่ายวางแผน (private.bom_can_plan_orders) มอบหมาย: ชิ้นงาน -> ขั้น -> พนักงาน GR หนึ่งคนขึ้นไป (คนละกี่ชั่วโมง กี่ชิ้น)
--      ผู้จัดการแผนกอื่น (กลุ่ม private.bom_can_edit ที่ไม่ใช่ฝ่ายวางแผน) มอบหมายงาน GR ไม่ได้
--   2) ยอดที่มอบรวมทุกคนต้องไม่เกินที่ยังไม่ได้มอบของขั้นนั้น = ต้องทำของขั้นในแผนของงาน - (ดี + เสีย) ที่บันทึกแล้ว - ส่วนที่มอบไว้ยังไม่ทำ
--   3) มอบหมายค้างข้ามวัน: เปิดอยู่จนกว่าผู้ทำรายงานถึงยอดที่มอบ หรือหัวหน้ายกเลิก · ยอดที่ทำแล้ว (done) แบ่งให้มอบหมายของผู้ทำคนเดียวกันงาน x ขั้นเดียวกัน
--      ตามลำดับเก่าก่อน (assigned_date, created_at, id): done ของแถว = clamp(ดี + เสียรวม - qty ของแถวก่อนหน้า, 0, qty) · ไม่นับแถวที่ยกเลิก
--      ผลที่นับ = ผลที่ใช้อยู่ที่วันที่ทำงาน >= วันที่มอบของแถวแรก และบันทึกหลังแถวแรกถูกสร้าง (ผลที่หัวหน้าบันทึกไว้ก่อนมอบไม่ถูกนับ)
--      ยกเลิกได้เฉพาะแถวที่ done = 0
--   4) พนักงาน GR (ไม่ใช่หัวหน้า ไม่ใช่กลุ่มวางแผน) เพิ่มผลรายวันได้เฉพาะงาน x ขั้นที่มีมอบหมายเปิดอยู่ให้ตัวเอง (assigned_date <= วันที่ทำงาน) = BOM_GR_NOT_ASSIGNED
--      หัวหน้าและฝ่ายวางแผนบันทึกแทนทุกคนได้ตามเดิม · PT / BG / PK ไม่เปลี่ยน (กติกาใช้กับงานของ GR เท่านั้น)
--   5) พนักงานรายงานเกินยอดที่มอบได้ (ไม่มีเพดานตามขั้นก่อนหน้า) · ไม่ส่งแจ้งเตือนเข้ากระดิ่งตอนมอบหมาย
--   6) ผังสายการผลิตของ ผู้จัดการ / ฝ่ายขาย / หัวหน้าแผนก มีปุ่มแจ้งผู้รับผิดชอบของแผนกในใบ: public.app_gantt_notify_dept(order, dept)
--
-- สิ่งที่เพิ่ม
--   ตาราง public.bom_gr_assignments (มอบหมาย) · public.bom_factory_notifies (กันแจ้งซ้ำต่อ ใบ x แผนก x วันตามเวลาไทย)
--     ทั้งสองตาราง: is_test + trigger private.sandbox_row_scope · revoke anon / authenticated · RLS + policy ปิดทั้งหมด · lab_only_guard_table
--     อ่านผ่าน private.bom_records (ชุด grAssignments) เขียนผ่าน public.app_bom_save_master เท่านั้น (ตัวนับ changed_version ประทับโดย private.bom_stamp_version)
--     อยู่ใน private.sandbox_unguarded_tables() และ public.app_sandbox_purge_bom()
--   action ใหม่ assignGrWork (หลายแถวต่อคำสั่ง: งาน x ขั้นเดียวกัน คนละแถว) / cancelGrAssignment (แถวเดียว + เหตุผล 3-200) ส่วน grAssignments
--     ตัวเขียนใหม่ private.bom_gr_save_assignment · ตัวช่วย private.bom_gr_assigned_done / bom_gr_step_open_remaining
--   public.app_gantt_notify_dept(text, text) -> { ok, duplicate } security definer · execute ให้ authenticated เท่านั้น
--     ผู้เรียก: admin / ผู้จัดการทั่วไป / ผู้จัดการโรงงาน / ผู้ช่วย / แผนก PP / ผู้จัดการและผู้ช่วยผู้จัดการแผนกของแผนกใดก็ได้ / พนักงานแผนก SA และ EX
--     ผู้รับ = หัวหน้าแผนกที่เลือก + แผนก PP (ไม่ส่งถึงผู้กดเอง) · โหมดทดสอบ = รายการใน public.bom_plan_alerts (kind ใหม่ factory_notify) ที่หน้าแผนผลิตแสดง
--     ทางจริงใช้ private.gantt_alert_send เดิม (ทำงานเมื่อ private.bom_real_open() เป็น true เท่านั้น) · ไม่มี push / อีเมลในโหมดทดสอบ
--
-- นิยามที่แก้ในที่ด้วย replace จากนิยามที่ใช้อยู่ (ต้องพบข้อความเดิมพอดีหนึ่งที่ ไม่เช่นนั้น migration ล้ม): ลายเซ็น / security definer / search_path / สิทธิ์ เหมือนเดิม
--   private.bom_client_actions() (ล่าสุด 20261226010000) · private.bom_staff_actions() (ล่าสุด 20261224010000): + assignGrWork cancelGrAssignment
--   private.bom_gr_section(text) (20261224010000): + สอง action -> grAssignments
--   private.bom_gr_save(...) (20261216010000): + สาขา grAssignments
--   private.bom_gr_save_record(...) (20261224010000): พนักงาน GR ต้องมีมอบหมาย (BOM_GR_NOT_ASSIGNED)
--   public.app_bom_save_master(...) (20261227010000): + ส่วน grAssignments ในรายชื่อส่วนและด่านของ action GR
--   private.bom_records(bigint) (20261227010000 + 20270110010000 + 20270222010000 + 20270301010000): + ชุด grAssignments
--   private.bom_delta(bigint) (20270226010000): + grAssignments ในรายชื่อชุดของส่วนต่าง
--   private.sandbox_unguarded_tables() · public.app_sandbox_purge_bom(): + สองตารางใหม่ (ก่อน bom_gr_records)
--   public.bom_plan_alerts: check ของ kind + factory_notify
--   ไม่แตะ: private.bom_real_open() · bom_actor / bom_reader (ด่านโหมดทดสอบ / ใช้งานจริงเดิมของ app_bom_save_master ครอบคลุมการมอบหมายด้วย) · REAL_STAFF_OPEN
--
-- รหัสข้อผิดพลาดใหม่ (ฝั่ง Pilot มีข้อความไทย): BOM_GR_NOT_ASSIGNED · BOM_GR_ASSIGN_EXCEEDS (ยอดมอบเกินที่ยังไม่ได้มอบ) · BOM_GR_ASSIGN_STARTED (ยกเลิกไม่ได้เพราะผู้ทำมีผลแล้ว)
--
-- ลำดับ deploy: Pilot Web ใน PR เดียวกับไฟล์นี้ใช้ action / ชุด grAssignments / app_gantt_notify_dept และกติกา "พนักงาน GR บันทึกได้เฉพาะงานที่ได้รับมอบ"
--   จึงต้อง apply ไฟล์นี้ที่ production (ด้วยการอนุมัติของผู้ใช้ ครั้งนี้เท่านั้น) ก่อน merge ตาม "Deployment order" ใน AGENTS.md
--   ก่อน apply: เทียบ md5(pg_get_functiondef(oid)) ของนิยามที่แก้ในที่ทุกตัวกับ local stack ที่ผ่าน db:test แล้ว apply "ไฟล์ที่อยู่บน branch" ตรง ๆ
--   Pilot ใหม่ + ฐานข้อมูลเก่า: ไม่มีมอบหมายให้เห็น หัวหน้ากดมอบหมายแล้วฐานข้อมูลปฏิเสธ (BOM_INVALID_ACTION) พนักงาน GR บันทึกผลไม่ได้ จึงห้าม merge ก่อน apply
--   Pilot เก่า + ฐานข้อมูลใหม่: พนักงาน GR บันทึกผลผ่านฟอร์มเก่าได้เฉพาะงาน x ขั้นที่ได้รับมอบ (ที่เหลือ BOM_GR_NOT_ASSIGNED)
--
-- Rollback (ข้อมูลทดสอบเท่านั้น): create or replace ฟังก์ชันที่แก้ในที่กลับด้วยนิยามต้นทางข้างบน (md5 ก่อนแก้ดูจาก production) แล้ว
--   drop function public.app_gantt_notify_dept(text, text), private.bom_gr_save_assignment(public.employees, text, boolean, text, jsonb, bigint, bigint),
--   private.bom_gr_assigned_done(uuid), private.bom_gr_step_open_remaining(uuid, text, numeric) · drop table public.bom_gr_assignments, public.bom_factory_notifies
--   · เอาสองตารางออกจาก private.sandbox_unguarded_tables() / public.app_sandbox_purge_bom() · คืน check ของ bom_plan_alerts.kind (ลบแถว factory_notify ก่อน)
-- ============================================================================

-- 0. ตรวจฐานที่ migration นี้ต่อยอด -------------------------------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.bom_gr_records') is null or to_regclass('public.bom_gr_job_plans') is null or to_regclass('public.bom_jobs') is null
     or to_regclass('public.bom_orders') is null or to_regclass('public.bom_plan_alerts') is null then
    raise exception 'ไม่พบตาราง GR / แผนผลิต (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if to_regprocedure('private.bom_gr_save_record(public.employees,text,boolean,text,jsonb,bigint,bigint)') is null
     or to_regprocedure('private.bom_gr_save(public.employees,text,boolean,text,jsonb,bigint,bigint)') is null
     or to_regprocedure('private.bom_gr_section(text)') is null or to_regprocedure('private.bom_gr_is_head(public.employees,text)') is null
     or to_regprocedure('private.bom_can_plan_orders(public.employees)') is null or to_regprocedure('private.bom_gr_today()') is null
     or to_regprocedure('private.bom_client_actions()') is null or to_regprocedure('private.bom_staff_actions()') is null
     or to_regprocedure('private.bom_records(bigint)') is null or to_regprocedure('private.bom_delta(bigint)') is null
     or to_regprocedure('public.app_bom_save_master(jsonb,bigint,text,jsonb,text)') is null
     or to_regprocedure('private.gantt_alert_people(boolean,text,text)') is null
     or to_regprocedure('private.gantt_alert_send(boolean,uuid[],text,text,text,uuid,timestamptz,text)') is null
     or to_regprocedure('private.bom_stamp_version()') is null or to_regprocedure('private.sandbox_row_scope()') is null
     or to_regprocedure('private.lab_only_block()') is null or to_regprocedure('private.lab_only_guard_table(regclass)') is null
     or to_regprocedure('private.bom_reader()') is null or to_regprocedure('private.employee_role_code(uuid)') is null
     or to_regprocedure('private.bom_dept_of(public.employees)') is null or to_regprocedure('private.bom_person(uuid)') is null then
    raise exception 'ไม่พบฟังก์ชันของ BOM / GR / แผนผลิตที่ migration นี้ต่อยอด (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if to_regclass('public.bom_gr_assignments') is not null or to_regclass('public.bom_factory_notifies') is not null then
    raise exception 'ตารางมอบหมายงาน GR มีอยู่แล้ว (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
end $$;

-- ตัวช่วยของ migration นี้เท่านั้น (อยู่ใน schema ชั่วคราว หายเมื่อจบการเชื่อมต่อ): แก้นิยามฟังก์ชันที่ใช้อยู่ด้วย replace ข้อความเดียว
-- ต้องพบข้อความเดิมพอดีหนึ่งที่ ไม่เช่นนั้นล้ม (นิยามของ production ไม่ตรงกับที่ migration นี้เขียนจาก)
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

-- 1. ตาราง ------------------------------------------------------------------------------------------------------------------------
-- มอบหมายงาน GR: หนึ่งแถว = หนึ่งคน x งาน x ขั้น x วันที่มอบ · id มาจาก client (ส่งซ้ำไม่นับซ้ำ) · ไม่ลบ ยกเลิกเป็น cancelled พร้อมเหตุผล
-- "เสร็จ" ไม่เก็บ: คิดจากผลรายวัน (public.bom_gr_records) ของผู้ทำคนเดียวกัน งาน x ขั้นเดียวกัน แบ่งให้มอบหมายตามลำดับเก่าก่อน (private.bom_gr_assigned_done) · สถานะ open ค้างได้แม้ครบยอดแล้ว
create table public.bom_gr_assignments (
  id uuid primary key,
  is_test boolean not null default false,
  changed_version bigint not null default 0 check (changed_version >= 0),
  job_id uuid not null,
  step_code text not null check (char_length(step_code) between 1 and 20),
  worker_id uuid not null references public.employees(id),
  assigned_date date not null,
  hours numeric(5, 2) not null check (hours > 0 and hours <= 24),
  qty integer not null check (qty between 1 and 10000000),
  status text not null default 'open' check (status in ('open', 'cancelled')),
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) between 3 and 200),
  created_by uuid references public.employees(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  updated_by uuid references public.employees(id) on delete set null,
  updated_at timestamptz,
  foreign key (job_id, is_test) references public.bom_jobs(id, is_test) on delete cascade,
  unique (id, is_test),
  constraint bom_gr_assignments_state_check check ((status = 'cancelled') = (cancel_reason is not null))
);
comment on table public.bom_gr_assignments is 'งานที่หัวหน้า GR / ฝ่ายวางแผนมอบให้พนักงาน GR (คน x งาน x ขั้น x วัน · ชั่วโมงและชิ้นที่มอบ) · เปิดอยู่จนผู้ทำรายงานครบยอดหรือหัวหน้ายกเลิก · เขียนผ่าน app_bom_save_master (assignGrWork / cancelGrAssignment) เท่านั้น';
create index bom_gr_assignments_changed_idx on public.bom_gr_assignments (is_test, changed_version);
create index bom_gr_assignments_job_idx on public.bom_gr_assignments (job_id, step_code, worker_id);
create index bom_gr_assignments_worker_idx on public.bom_gr_assignments (worker_id, status);

-- แจ้งผู้รับผิดชอบของแผนกจากผังสายการผลิต: หนึ่งแถว = หนึ่งครั้งต่อ ใบ x แผนก x วัน (เวลาไทย) · กันแจ้งซ้ำ
create table public.bom_factory_notifies (
  id uuid primary key default gen_random_uuid(),
  is_test boolean not null default false,
  order_pk uuid not null,
  dept text not null check (dept in ('ST', 'RB', 'SR', 'QA', 'GR', 'PT', 'BG', 'PK', 'WH')),
  notify_date date not null,
  created_by uuid references public.employees(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (order_pk, is_test) references public.bom_orders(id, is_test) on delete cascade,
  unique (is_test, order_pk, dept, notify_date)
);
comment on table public.bom_factory_notifies is 'การแจ้งแผนกจากผังสายการผลิต (app_gantt_notify_dept) หนึ่งแถวต่อ ใบ x แผนก x วันตามเวลาไทย ใช้กันแจ้งซ้ำ';

do $$
declare
  v_table text;
begin
  foreach v_table in array array['bom_gr_assignments', 'bom_factory_notifies'] loop
    execute format('create trigger %I before insert or update or delete on public.%I for each row execute function private.sandbox_row_scope()', v_table || '_sandbox_scope', v_table);
    execute format('revoke all on public.%I from anon, authenticated', v_table);
    execute format('alter table public.%I enable row level security', v_table);
    execute format('create policy %I on public.%I for all to authenticated using (false) with check (false)', v_table || '_no_direct_access', v_table);
  end loop;
end $$;
create trigger bom_gr_assignments_stamp_version before insert or update on public.bom_gr_assignments
  for each row execute function private.bom_stamp_version();
select private.lab_only_guard_table('public.bom_gr_assignments');
select private.lab_only_guard_table('public.bom_factory_notifies');

-- ตารางใหม่รู้จักโหมดทดสอบและถูกล้างพร้อมข้อมูลทดสอบ: แทรกชื่อก่อน bom_gr_records ในนิยามที่ใช้อยู่
select pg_temp.patch_def('private.sandbox_unguarded_tables()'::regprocedure, '''bom_gr_records'',', '''bom_gr_assignments'',''bom_factory_notifies'',''bom_gr_records'',');
select pg_temp.patch_def('public.app_sandbox_purge_bom()'::regprocedure, '''bom_order_requests'', ''bom_gr_records'',', '''bom_order_requests'', ''bom_gr_assignments'', ''bom_factory_notifies'', ''bom_gr_records'',');
revoke all on function private.sandbox_unguarded_tables() from public, anon, authenticated;
revoke all on function public.app_sandbox_purge_bom() from public, anon;
grant execute on function public.app_sandbox_purge_bom() to authenticated;

-- แจ้งเตือนของโหมดทดสอบมี kind ใหม่ factory_notify (ไม่รู้ชื่อ constraint ที่ระบบตั้งให้ จึงหาจากนิยาม)
do $$
declare
  v_name text;
begin
  for v_name in select c.conname from pg_constraint c
                where c.conrelid = 'public.bom_plan_alerts'::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) like '%on_time%' loop
    execute format('alter table public.bom_plan_alerts drop constraint %I', v_name);
  end loop;
  alter table public.bom_plan_alerts add constraint bom_plan_alerts_kind_check
    check (kind in ('late', 'on_time', 'shortage', 'overload', 'queue', 'urgent', 'summary', 'factory_notify'));
end $$;

-- 2. action และส่วน ------------------------------------------------------------------------------------------------------------------
select pg_temp.patch_def('private.bom_client_actions()'::regprocedure, '''cancelGrHandover'',', '''cancelGrHandover'', ''assignGrWork'', ''cancelGrAssignment'',');
select pg_temp.patch_def('private.bom_staff_actions()'::regprocedure, '''cancelGrHandover'',', '''cancelGrHandover'', ''assignGrWork'', ''cancelGrAssignment'',');
select pg_temp.patch_def('private.bom_gr_section(text)'::regprocedure, $f$when 'cancelPkToWh' then 'grHandovers'$f$,
  $f$when 'cancelPkToWh' then 'grHandovers'
    when 'assignGrWork' then 'grAssignments'
    when 'cancelGrAssignment' then 'grAssignments'$f$);
select pg_temp.patch_def('private.bom_gr_save(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure, $f$  elsif v_section = 'rodRequests' then$f$,
  $f$  elsif v_section = 'grAssignments' then
    return private.bom_gr_save_assignment(p_actor, p_actor_name, p_planner, p_action, p_rows, p_base, p_cur);
  elsif v_section = 'rodRequests' then$f$);
revoke all on function private.bom_client_actions() from public, anon, authenticated;
revoke all on function private.bom_staff_actions() from public, anon, authenticated;
revoke all on function private.bom_gr_section(text) from public, anon, authenticated;
revoke all on function private.bom_gr_save(public.employees, text, boolean, text, jsonb, bigint, bigint) from public, anon, authenticated;

-- app_bom_save_master: ส่วน grAssignments ส่งได้เฉพาะสอง action ของมัน (ผิด = BOM_INVALID_GR) · ต้องมีคำขอในส่วนของตัวเอง (ด่านเดิมของ v_gr_section)
select pg_temp.patch_def('public.app_bom_save_master(jsonb,bigint,text,jsonb,text)'::regprocedure,
  $f$'grConfig', 'grPlans', 'grRecords', 'rodRequests', 'grHandovers', 'orderRequests'];$f$,
  $f$'grConfig', 'grPlans', 'grRecords', 'rodRequests', 'grHandovers', 'orderRequests', 'grAssignments'];$f$);
select pg_temp.patch_def('public.app_bom_save_master(jsonb,bigint,text,jsonb,text)'::regprocedure,
  $f$(v_key in ('grConfig', 'grPlans', 'grRecords', 'rodRequests', 'grHandovers') and v_gr_section is distinct from v_key)$f$,
  $f$(v_key in ('grConfig', 'grPlans', 'grRecords', 'rodRequests', 'grHandovers', 'grAssignments') and v_gr_section is distinct from v_key)$f$);
revoke all on function public.app_bom_save_master(jsonb, bigint, text, jsonb, text) from public, anon;
grant execute on function public.app_bom_save_master(jsonb, bigint, text, jsonb, text) to authenticated;

-- ชุดเรคอร์ด grAssignments (snapshot + ส่วนต่าง): เลขงาน / เลข PI แทน uuid ของแถว
select pg_temp.patch_def('private.bom_records(bigint)'::regprocedure, $f$    'rodRequests', coalesce(($f$,
  $f$    'grAssignments', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', a.id::text, 'jobId', j.job_no, 'orderId', o.pi_no, 'itemCode', j.item_code, 'stepCode', a.step_code,
          'workerId', a.worker_id::text, 'workerName', coalesce(private.bom_person(a.worker_id), ''),
          'assignedDate', to_char(a.assigned_date, 'YYYY-MM-DD'), 'hours', trim_scale(a.hours), 'qty', a.qty, 'status', a.status, 'cancelReason', a.cancel_reason,
          'createdBy', coalesce(private.bom_person(a.created_by), ''), 'createdById', a.created_by::text, 'createdAt', private.bom_ms(a.created_at),
          'updatedBy', case when a.updated_at is null then null else coalesce(private.bom_person(a.updated_by), '') end,
          'updatedAt', private.bom_ms(a.updated_at))
        order by a.created_at, a.id)
      from public.bom_gr_assignments a join public.bom_jobs j on j.id = a.job_id join public.bom_orders o on o.id = j.order_pk
      where a.is_test = (select private.bom_test_mode()) and a.changed_version > p_since), '[]'::jsonb),
    'rodRequests', coalesce(($f$);
select pg_temp.patch_def('private.bom_delta(bigint)'::regprocedure, $f$('grRecords'), ('rodRequests')$f$, $f$('grRecords'), ('grAssignments'), ('rodRequests')$f$);
revoke all on function private.bom_records(bigint) from public, anon, authenticated;
revoke all on function private.bom_delta(bigint) from public, anon, authenticated;

-- 3. ตัวช่วย ------------------------------------------------------------------------------------------------------------------------
-- ดี + เสียที่ผู้ทำรายงานแล้ว (ผลที่ใช้อยู่) ของงาน x ขั้น ตั้งแต่วันที่ p_since (วันที่ทำงาน >= วันที่มอบ)
create or replace function private.bom_gr_assigned_done(p_asg uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select a.job_id, a.step_code, a.worker_id from public.bom_gr_assignments a where a.id = p_asg and a.status = 'open'
  ), ord as (
    -- มอบหมายที่ไม่ยกเลิกของผู้ทำคนเดียวกัน x งาน x ขั้น เรียงเก่าก่อน · before = ผลรวม qty ของแถวก่อนหน้า
    select a.id, a.qty, a.assigned_date, a.created_at,
           sum(a.qty) over (order by a.assigned_date, a.created_at, a.id) - a.qty as before,
           row_number() over (order by a.assigned_date, a.created_at, a.id) as rn
    from public.bom_gr_assignments a, me
    where a.job_id = me.job_id and a.step_code = me.step_code and a.worker_id = me.worker_id and a.status = 'open'
  ), total as (
    select coalesce(sum(r.good + r.reject), 0) as t
    from public.bom_gr_records r, me, ord
    where ord.rn = 1 and r.job_id = me.job_id and r.step_code = me.step_code and r.worker_id = me.worker_id and r.status = 'active'
      and r.work_date >= ord.assigned_date and r.created_at >= ord.created_at
  )
  select coalesce((select least(o.qty, greatest(0, t.t - o.before)) from ord o, total t where o.id = p_asg), 0)::integer
$$;
revoke all on function private.bom_gr_assigned_done(uuid) from public, anon, authenticated;

-- ยอดของขั้นที่ยังไม่ได้มอบ = ต้องทำของขั้น (p_target) - (ดี + เสีย) ที่บันทึกแล้วของทุกคน - ส่วนที่มอบไว้ยังไม่ทำของมอบหมายที่เปิดอยู่ (ไม่ติดลบ)
-- มอบหมายที่เปิดอยู่ = status open ที่ผู้ทำยังรายงานไม่ถึงยอด (ทำเกินยอด = ส่วนที่ยังไม่ทำเป็น 0)
create or replace function private.bom_gr_step_open_remaining(p_job uuid, p_step text, p_target numeric)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(0, p_target
    - coalesce((select sum(r.good + r.reject) from public.bom_gr_records r where r.job_id = p_job and r.step_code = p_step and r.status = 'active'), 0)
    - coalesce((select sum(greatest(0, a.qty - private.bom_gr_assigned_done(a.id)))
                from public.bom_gr_assignments a where a.job_id = p_job and a.step_code = p_step and a.status = 'open'), 0))
$$;
revoke all on function private.bom_gr_step_open_remaining(uuid, text, numeric) from public, anon, authenticated;

-- 4. ตัวเขียน -----------------------------------------------------------------------------------------------------------------------
-- assignGrWork: แถวละคน (1-50 แถว) งานและขั้นเดียวกันทุกแถว · { id, jobId, stepCode, workerId, hours, qty } · วันที่มอบ = วันนี้ตามเวลาไทย (เซิร์ฟเวอร์กำหนด)
-- cancelGrAssignment: แถวเดียว { id, reason } · คืน { jobs, orders } = 0 (ไม่แตะยอดของงาน)
-- ลำดับตรวจ: รูปคำขอ -> สิทธิ์ (หัวหน้า GR / ฝ่ายวางแผนของใบสั่งผลิต) -> รูปแถว -> งาน / ใบ / ขั้น / ผู้ทำ -> ซ้ำ -> ยอดที่ยังไม่ได้มอบ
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
  v_total numeric := 0;
  v_norm jsonb := '[]'::jsonb;
  v_ids text[] := '{}';
  v_workers text[] := '{}';
  v_job public.bom_jobs%rowtype;
  v_ord public.bom_orders%rowtype;
  v_asg public.bom_gr_assignments%rowtype;
  v_target numeric;
  v_why text;
begin
  if p_action not in ('assignGrWork', 'cancelGrAssignment') then raise exception 'BOM_INVALID_GR'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then raise exception 'BOM_INVALID_GR'; end if;
  v_n := jsonb_array_length(p_rows);
  if v_n < 1 or v_n > 50 or (p_action = 'cancelGrAssignment' and v_n <> 1) then raise exception 'BOM_INVALID_GR'; end if;
  -- สิทธิ์: หัวหน้าแผนก GR หรือฝ่ายวางแผนของใบสั่งผลิต (ไม่ใช่ผู้จัดการแผนกอื่นในสายผลิต)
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
    v_hours := private.bom_num(v_row -> 'hours', 'BOM_INVALID_GR', 0, 24);
    if v_hours is null or v_hours <= 0 or v_hours <> round(v_hours, 2) then raise exception 'BOM_INVALID_GR'; end if;
    v_qty := private.bom_num(v_row -> 'qty', 'BOM_INVALID_GR', 1, 10000000);
    if v_qty is null or v_qty <> trunc(v_qty) then raise exception 'BOM_INVALID_GR'; end if;
    v_total := v_total + v_qty;
    v_norm := v_norm || jsonb_build_array(jsonb_build_object('id', v_id, 'worker', v_worker_text, 'hours', v_hours, 'qty', v_qty));
  end loop;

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
  -- ยอดที่มอบรวมไม่เกินที่ยังไม่ได้มอบ
  if v_total > private.bom_gr_step_open_remaining(v_job.id, v_step, v_target) then raise exception 'BOM_GR_ASSIGN_EXCEEDS'; end if;

  for v_row in select value from jsonb_array_elements(v_norm) loop
    insert into public.bom_gr_assignments (id, is_test, job_id, step_code, worker_id, assigned_date, hours, qty, created_by)
    values ((v_row ->> 'id')::uuid, v_test, v_job.id, v_step, (v_row ->> 'worker')::uuid, v_today, (v_row ->> 'hours')::numeric, (v_row ->> 'qty')::integer, p_actor.id);
  end loop;
  return jsonb_build_object('jobs', 0, 'orders', 0);
end;
$$;
revoke all on function private.bom_gr_save_assignment(public.employees, text, boolean, text, jsonb, bigint, bigint) from public, anon, authenticated;

-- พนักงาน GR (ไม่ใช่หัวหน้า ไม่ใช่กลุ่มวางแผน) เพิ่มผลได้เฉพาะงาน x ขั้นที่มีมอบหมายเปิดอยู่ให้ตัวเอง (วันที่มอบ <= วันที่ทำงาน · ยังรายงานไม่ถึงยอดที่มอบ)
-- วางหลังด่านสิทธิ์ สถานะงาน และการตรวจรูปแถว / ขั้นในแผน / ผู้ทำ / เหตุผล ทั้งหมด (ผิดแบบเดิม = รหัสเดิมก่อน) · PT / BG / PK ไม่เปลี่ยน
select pg_temp.patch_def('private.bom_gr_save_record(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
  $f$  if p_action <> 'addGrRecord' and jsonb_array_length(v_rec.edits) >= 100 then raise exception 'BOM_INVALID_GR'; end if;$f$,
  $f$  -- งานมอบหมาย (20270302010000): พนักงาน GR เพิ่มผลได้เฉพาะงาน x ขั้นที่ได้รับมอบ (เปิดอยู่ · assigned_date <= วันที่ทำงาน)
  if p_action = 'addGrRecord' and not v_lead and v_job.dept = 'GR' and not exists (
       select 1 from public.bom_gr_assignments a
       where a.is_test = (select private.bom_test_mode()) and a.job_id = v_job.id and a.step_code = v_step and a.worker_id = p_actor.id
         and a.status = 'open' and a.assigned_date <= v_date
         and private.bom_gr_assigned_done(a.id) < a.qty) then
    raise exception 'BOM_GR_NOT_ASSIGNED';
  end if;
  -- พนักงาน GR แก้ผลของตัวเองได้ แต่เปลี่ยนขั้นหรือวันที่ทำงานไม่ได้ (ไม่งั้นย้ายผลไปขั้นที่ไม่ได้รับมอบ) · ให้หัวหน้า / ฝ่ายวางแผนแก้แทน
  if p_action = 'editGrRecord' and not v_lead and v_job.dept = 'GR' and (v_step is distinct from v_rec.step_code or v_date is distinct from v_rec.work_date) then
    raise exception 'BOM_GR_NOT_ASSIGNED';
  end if;
  if p_action <> 'addGrRecord' and jsonb_array_length(v_rec.edits) >= 100 then raise exception 'BOM_INVALID_GR'; end if;$f$);
revoke all on function private.bom_gr_save_record(public.employees, text, boolean, text, jsonb, bigint, bigint) from public, anon, authenticated;

-- 5. แจ้งแผนกจากผังสายการผลิต ----------------------------------------------------------------------------------------------------------
-- ผู้เรียก (ด่านโหมดทดสอบ / ใช้งานจริงเดียวกับ app_bom_save_master ผ่าน private.bom_reader): admin / ผู้จัดการทั่วไป / ผู้จัดการโรงงาน / ผู้ช่วยผู้จัดการโรงงาน
--   · แผนก PP · ผู้จัดการ / ผู้ช่วยผู้จัดการแผนกของแผนกใดก็ได้ · พนักงานแผนก SA และ EX
-- ผู้รับ = หัวหน้าแผนก p_dept + แผนก PP (ไม่ส่งถึงผู้กดเอง) · ใบ x แผนก x วัน (เวลาไทย) ซ้ำ = { ok: true, duplicate: true } ไม่เขียนแถวใหม่
create or replace function public.app_gantt_notify_dept(p_order text, p_dept text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_test boolean;
  v_role text;
  v_dept text;
  v_pi text := upper(btrim(coalesce(p_order, '')));
  v_ord public.bom_orders%rowtype;
  v_new integer;
  v_people uuid[];
  v_name text;
begin
  perform private.lab_only_block();
  v_actor := private.bom_reader();
  v_test := (select private.bom_test_mode());
  v_role := private.employee_role_code(v_actor.id);
  v_dept := private.bom_dept_of(v_actor);
  if not (coalesce(v_role in ('admin', 'general_manager', 'factory_manager', 'assistant_factory_manager', 'department_manager', 'assistant_department_manager'), false)
          or coalesce(v_dept in ('PP', 'SA', 'EX'), false)) then
    raise exception 'BOM_FORBIDDEN';
  end if;
  if p_dept is null or not (p_dept = any (array['ST', 'RB', 'SR', 'QA', 'GR', 'PT', 'BG', 'PK', 'WH'])) or v_pi = '' or char_length(v_pi) > 40 then
    raise exception 'BOM_INVALID_PAYLOAD';
  end if;
  select * into v_ord from public.bom_orders o where o.is_test = v_test and o.pi_no = v_pi;
  if not found then raise exception 'BOM_NOT_FOUND'; end if;
  insert into public.bom_factory_notifies (is_test, order_pk, dept, notify_date, created_by)
  values (v_test, v_ord.id, p_dept, private.bom_gr_today(), v_actor.id)
  on conflict (is_test, order_pk, dept, notify_date) do nothing;
  get diagnostics v_new = row_count;
  if v_new = 0 then return jsonb_build_object('ok', true, 'duplicate', true); end if;
  v_name := coalesce(nullif(btrim(v_actor.first_name || ' ' || v_actor.last_name), ''), 'ผู้ใช้');
  v_people := private.gantt_alert_people(v_test, 'head', p_dept) || private.gantt_alert_people(v_test, 'pp');
  perform private.gantt_alert_send(v_test, v_people, 'factory_notify', 'ขอให้ติดตามงานแผนก ' || p_dept || ' ของใบสั่งผลิต ' || v_ord.pi_no,
    v_name || ' ขอให้ผู้รับผิดชอบแผนก ' || p_dept || ' ตรวจงานของใบสั่งผลิต ' || v_ord.pi_no, v_actor.id, now(), v_ord.pi_no);
  return jsonb_build_object('ok', true, 'duplicate', false);
end;
$$;
revoke all on function public.app_gantt_notify_dept(text, text) from public, anon;
grant execute on function public.app_gantt_notify_dept(text, text) to authenticated;
