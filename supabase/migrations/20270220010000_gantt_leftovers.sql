-- ============================================================================
-- แผนผลิต (Gantt) งานค้าง A–E: วันพักยางต่อชิ้น · วันคงที่ / วันสำรองของแผนก · เวลาจริงของ SR / QA / RB · ข้อมูลคาดการณ์ของฝ่ายขาย
-- เจ้าของตัดสิน 2026-12-09 (gantt-leftovers-contract)
--   A) วันพักยางต่อชิ้น (rest days): หัวหน้า QA · หัวหน้า RB · ฝ่ายวางแผน (แผนก PP) · ผู้จัดการโรงงาน · ผู้ช่วยผู้จัดการโรงงาน · admin
--      แก้ในหน้าชิ้นงาน · ต้องมีเหตุผล · มีประวัติ · ไม่ได้ตั้ง = 4 วันปฏิทิน (defaultRestDays)
--   B) วันคงที่ของ ST / SR / QA / WH (ค่าตั้งต้น 1 วันทำงาน) และวันสำรองของ RB (4) GR / PT / BG / PK (2): ฝ่ายวางแผน (แผนก PP) · ผู้จัดการโรงงาน · admin
--      ต้องมีเหตุผล · มีประวัติ · หน้าเว็บคำนวณแผนใหม่ทันที (แผนคำนวณในเบราว์เซอร์เสมอ)
--   C) เวลาจริง: ผลรวมต่องาน RB ของล็อตยางเส้นยาวที่ SR รับ / วัด และหัวหน้า QA ตัดสิน (bom_rod_lots) คำนวณที่ฐานข้อมูล
--      (รับล็อตแรก / ล่าสุด · ยังมีล็อตที่ไม่รับ · เวลาปล่อยหลังพักยาง · ติดล็อตที่รอตัดสิน) ไม่ส่งข้อมูลรายล็อต ·
--      RB เริ่มจริง = ล็อตแรกของ RubberFlow (rf_lots.created_at) ของ WO ที่ผูกงาน (rf_orders.source_job_no = bom_jobs.job_no) · หน้าเว็บวางแผนตามกติกา C
--   E) ฝ่ายขาย (private.bom_can_sell) อ่านข้อมูลที่เครื่องคำนวณแผนผลิตต้องใช้ผ่าน RPC แคบ (app_gantt_forecast_inputs) ไม่ผ่าน app_bom_master
--      ไม่ส่งชื่อคอมปาวด์ kg น้ำหนัก สูตร บรรทัด BOM ราคา ต้นทุนต่อหน่วย รูป ชื่อผู้ทำ ล็อต / สต็อก · นาทีมาตรฐานของ RB (rbMinutes) คำนวณที่ฐานข้อมูล
--   ยังเป็นโหมดทดสอบเท่านั้น: ไม่แตะ private.bom_real_open() (false) · private.bom_actor() · private.bom_can_read() · private.bom_reader()
--
-- สิ่งที่แตะ
--   ใหม่: public.bom_item_rest_days (วันพักยางต่อชิ้น × โหมด) · public.bom_gantt_settings (หนึ่งแถวต่อโหมด id = 1) ·
--         public.bom_gantt_setting_changes (ประวัติของสองตารางนี้ · เพิ่มอย่างเดียว)
--         ทั้งสามตาราง: is_test + trigger private.sandbox_row_scope · revoke anon / authenticated · RLS + policy ปิดทั้งหมด · lab_only_guard_table
--         อยู่ใน private.sandbox_unguarded_tables() (ต่อจาก 'bom_plan_baselines') และ public.app_sandbox_purge_bom() (ก่อน bom_plan_alerts)
--   ใหม่: public.app_gantt_settings() · public.app_gantt_settings_save(jsonb, jsonb, text) · public.app_gantt_rest_days_save(text, integer, text) ·
--         public.app_gantt_actuals() · public.app_gantt_forecast_inputs()
--         security definer · search_path '' · private.lab_only_block() + private.bom_actor() · execute ให้ authenticated เท่านั้น
--   ใหม่: private.gantt_settings_writer / gantt_rest_days_writer / gantt_days_object / gantt_settings_now / gantt_settings_json
--         search_path '' · revoke public / anon / authenticated
--   แก้ในที่ (อ่านนิยามที่ใช้อยู่แล้วแทรกชื่อตาราง ไม่คัดลอกทั้งฟังก์ชัน แบบเดียวกับ 20270129010000 / 20270130010000):
--         private.sandbox_unguarded_tables() + 'bom_item_rest_days', 'bom_gantt_settings', 'bom_gantt_setting_changes' ต่อจาก 'bom_plan_baselines'
--         public.app_sandbox_purge_bom() + ลบสามตารางนี้ก่อน 'bom_plan_alerts' (ก่อน bom_items ที่อยู่ท้ายรายการ)
--   ไม่แตะ: app_gantt_plan / app_gantt_save / app_gantt_capacity / app_gantt_capacity_save / app_gantt_rb_rates (เรียกใช้เท่านั้น) / app_gantt_baseline_save /
--           app_gantt_alerts* / bom_can_read / bom_can_sell / bom_reader / bom_real_open / bom_actor / ตาราง BOM และ RubberFlow เดิม
--
-- ลำดับ deploy: apply migration นี้ที่ production (เมื่อผู้ใช้อนุมัติ) ก่อน merge หน้าเว็บที่เรียก RPC ทั้งห้าตัว
--   หน้าเว็บใหม่กับฐานเก่า: RPC ไม่มี (PGRST202 / 404) = หน้าเว็บใช้ค่าตั้งต้น (วันคงที่ 1 · วันสำรอง 4/2 · พักยาง 4) และการเดาเวลาจริงแบบเดิม · ฝ่ายขายใช้ทางเดิม
--   ก่อน apply ที่ production: เทียบ md5(pg_get_functiondef(...)) ของ private.sandbox_unguarded_tables() และ public.app_sandbox_purge_bom()
--   กับ stack ที่ apply ถึง 20270219010000 (ส่วนที่ 0 ตรวจข้อความที่ใช้แทรกอีกชั้น: ต้องพบครั้งเดียว)
--
-- Rollback (ยังเป็นข้อมูลทดสอบทั้งหมด): drop function public.app_gantt_forecast_inputs(), public.app_gantt_actuals(),
--   public.app_gantt_rest_days_save(text, integer, text), public.app_gantt_settings_save(jsonb, jsonb, text), public.app_gantt_settings(),
--   private.gantt_settings_json(public.employees, boolean), private.gantt_settings_now(boolean), private.gantt_days_object(jsonb, text[]),
--   private.gantt_rest_days_writer(public.employees), private.gantt_settings_writer(public.employees) ·
--   เอา 'bom_item_rest_days', 'bom_gantt_settings', 'bom_gantt_setting_changes' ออกจาก private.sandbox_unguarded_tables() และ public.app_sandbox_purge_bom()
--   (แทนข้อความกลับในนิยามที่ใช้อยู่) · drop table public.bom_gantt_setting_changes, public.bom_gantt_settings, public.bom_item_rest_days
-- ============================================================================

-- 0. ตรวจฐานที่ migration นี้ต่อยอด ---------------------------------------------------------------------------------------------
do $$
declare
  v_def text;
begin
  if to_regclass('public.bom_items') is null or to_regclass('public.bom_jobs') is null or to_regclass('public.bom_orders') is null
     or to_regclass('public.bom_boms') is null or to_regclass('public.bom_bom_lines') is null or to_regclass('public.bom_rod_lots') is null
     or to_regclass('public.bom_gr_config') is null or to_regclass('public.bom_gr_job_plans') is null or to_regclass('public.bom_gr_records') is null
     or to_regclass('public.bom_gr_handovers') is null or to_regclass('public.rf_lots') is null or to_regclass('public.rf_orders') is null
     or to_regclass('public.bom_plan_baselines') is null or to_regclass('public.bom_plan_alerts') is null then
    raise exception 'ไม่พบตารางของ BOM / RubberFlow / แผนผลิตเฟส 4 (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if (select count(*) from information_schema.columns
      where table_schema = 'public' and ((table_name = 'rf_lots' and column_name = 'cancelled_at') or (table_name = 'bom_gr_config' and column_name = 'dept')
                                         or (table_name = 'bom_rod_lots' and column_name = 'source') or (table_name = 'rf_orders' and column_name = 'source_job_no'))) <> 4 then
    raise exception 'ไม่พบคอลัมน์ rf_lots.cancelled_at / bom_gr_config.dept / bom_rod_lots.source / rf_orders.source_job_no (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if to_regprocedure('private.bom_actor()') is null or to_regprocedure('private.bom_test_mode()') is null or to_regprocedure('private.bom_real_open()') is null
     or to_regprocedure('private.bom_can_read(public.employees)') is null or to_regprocedure('private.bom_can_sell(public.employees)') is null
     or to_regprocedure('private.bom_dept_of(public.employees)') is null or to_regprocedure('private.bom_gr_is_head(public.employees,text)') is null
     or to_regprocedure('private.employee_role_code(uuid)') is null or to_regprocedure('private.bom_ms(timestamptz)') is null
     or to_regprocedure('private.lab_only_block()') is null or to_regprocedure('private.lab_only_guard_table(regclass)') is null
     or to_regprocedure('public.app_gantt_rb_rates()') is null or to_regprocedure('public.app_sandbox_purge_bom()') is null
     or to_regprocedure('private.sandbox_unguarded_tables()') is null then
    raise exception 'ไม่พบตัวช่วยของ BOM / แผนผลิต (bom_actor / bom_test_mode / bom_can_read / bom_can_sell / bom_gr_is_head / bom_ms / lab_only_* / app_gantt_rb_rates / sandbox_*)';
  end if;
  if (select count(*) from public.roles r where r.code in ('factory_manager', 'assistant_factory_manager', 'admin', 'department_manager', 'assistant_department_manager')) <> 5
     or (select count(*) from public.departments d where d.code in ('PP', 'QA', 'RB')) <> 3 then
    raise exception 'ไม่พบบทบาท / แผนกที่สิทธิ์ของ migration นี้อ้าง (factory_manager / assistant_factory_manager / admin / department_manager / assistant_department_manager · PP / QA / RB)';
  end if;
  if to_regclass('public.bom_item_rest_days') is not null or to_regclass('public.bom_gantt_settings') is not null
     or to_regclass('public.bom_gantt_setting_changes') is not null then
    raise exception 'ตารางของงานค้างแผนผลิตมีอยู่แล้ว (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  -- ข้อความที่ใช้แทรกชื่อตารางต้องพบครั้งเดียว (ไม่ทับงานของคนอื่นที่แก้สองฟังก์ชันนี้)
  v_def := pg_get_functiondef('private.sandbox_unguarded_tables()'::regprocedure);
  if length(v_def) - length(replace(v_def, '''bom_plan_baselines'',', '')) <> length('''bom_plan_baselines'',') then
    raise exception 'private.sandbox_unguarded_tables(): ไม่พบหรือพบซ้ำ ''bom_plan_baselines'', ในนิยาม (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  v_def := pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure);
  if length(v_def) - length(replace(v_def, '''bom_plan_alerts'', ''bom_plan_alert_states'',', '')) <> length('''bom_plan_alerts'', ''bom_plan_alert_states'',') then
    raise exception 'public.app_sandbox_purge_bom(): ไม่พบหรือพบซ้ำรายชื่อ bom_plan_alerts, bom_plan_alert_states (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
end $$;

-- 1. ตาราง ---------------------------------------------------------------------------------------------------------------------------
-- วันพักยางต่อชิ้น (หนึ่งแถวต่อชิ้น × โหมด) · ไม่มีแถว = ค่าตั้งต้น 4 วันปฏิทิน · ชิ้นต้องมีใน bom_items ของโหมดเดียวกัน (ลบชิ้น = ลบค่านี้ตาม)
create table public.bom_item_rest_days (
  is_test boolean not null default false,
  item_code text not null check (char_length(item_code) between 1 and 60 and item_code = btrim(item_code)),
  rest_days integer not null check (rest_days between 0 and 30),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.employees(id) on delete set null,
  primary key (is_test, item_code),
  foreign key (item_code, is_test) references public.bom_items(code, is_test) on delete cascade
);
comment on table public.bom_item_rest_days is 'วันพักยางต่อชิ้นของแผนผลิต (วันปฏิทิน 0-30 · ไม่มีแถว = 4) · เขียนผ่าน app_gantt_rest_days_save เท่านั้น · อ่านผ่าน app_gantt_settings';

-- วันคงที่ (ST SR QA WH) และวันสำรอง (RB GR PT BG PK) ของแผนผลิต หนึ่งแถวต่อโหมด · ไม่มีแถว = ค่าตั้งต้น (1/1/1/1 · 4/2/2/2/2)
--   ค่า = วันทำงาน 0-30 ทีละ 0.5 (ตรวจใน app_gantt_settings_save · ตารางเก็บรูปที่ตรวจแล้ว)
create table public.bom_gantt_settings (
  id smallint not null default 1 check (id = 1),
  is_test boolean not null default false,
  fixed_days jsonb not null check (jsonb_typeof(fixed_days) = 'object'),
  fallback_days jsonb not null check (jsonb_typeof(fallback_days) = 'object'),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.employees(id) on delete set null,
  primary key (id, is_test)
);
comment on table public.bom_gantt_settings is 'วันคงที่ของ ST / SR / QA / WH และวันสำรองของ RB / GR / PT / BG / PK ในแผนผลิต (หนึ่งแถวต่อโหมด) · เขียนผ่าน app_gantt_settings_save เท่านั้น · อ่านผ่าน app_gantt_settings';

-- ประวัติ: rest_days = วันพักยางของชิ้น (ค่าเดิม / ใหม่ = ตัวเลข · null = ค่าตั้งต้น) · settings = {fixedDays, fallbackDays} ทั้งชุด (ค่าเดิม / ใหม่)
--   actor_name = ชื่อผู้ทำ ณ ตอนบันทึก (แบบ bom_plan_changes) · item_code เป็นข้อความ (ประวัติคงอยู่แม้ชิ้นถูกลบ)
create table public.bom_gantt_setting_changes (
  id bigint generated always as identity primary key,
  is_test boolean not null default false,
  kind text not null check (kind in ('rest_days', 'settings')),
  item_code text check (item_code is null or char_length(item_code) between 1 and 60),
  old_value jsonb,
  new_value jsonb,
  reason text not null check (char_length(reason) between 3 and 500),
  actor_id uuid references public.employees(id) on delete set null,
  actor_name text not null default '' check (char_length(actor_name) <= 200),
  created_at timestamptz not null default now(),
  check ((kind = 'rest_days') = (item_code is not null)),
  check (kind <> 'settings' or coalesce(jsonb_typeof(old_value) = 'object' and jsonb_typeof(new_value) = 'object', false)),
  check (kind <> 'rest_days' or ((old_value is null or jsonb_typeof(old_value) = 'number') and (new_value is null or jsonb_typeof(new_value) = 'number')))
);
create index bom_gantt_setting_changes_recent_idx on public.bom_gantt_setting_changes (is_test, created_at desc, id desc);
comment on table public.bom_gantt_setting_changes is 'ประวัติการแก้วันพักยางต่อชิ้นและวันคงที่ / วันสำรองของแผนผลิต (ค่าเดิม → ค่าใหม่ · เหตุผล · ผู้ทำ) · เพิ่มอย่างเดียว · อ่านผ่าน app_gantt_settings';

create trigger bom_item_rest_days_sandbox_scope before insert or update or delete on public.bom_item_rest_days
  for each row execute function private.sandbox_row_scope();
create trigger bom_gantt_settings_sandbox_scope before insert or update or delete on public.bom_gantt_settings
  for each row execute function private.sandbox_row_scope();
create trigger bom_gantt_setting_changes_sandbox_scope before insert or update or delete on public.bom_gantt_setting_changes
  for each row execute function private.sandbox_row_scope();
revoke all on public.bom_item_rest_days from anon, authenticated;
revoke all on public.bom_gantt_settings from anon, authenticated;
revoke all on public.bom_gantt_setting_changes from anon, authenticated;
revoke all on sequence public.bom_gantt_setting_changes_id_seq from anon, authenticated;
alter table public.bom_item_rest_days enable row level security;
alter table public.bom_gantt_settings enable row level security;
alter table public.bom_gantt_setting_changes enable row level security;
create policy bom_item_rest_days_no_direct_access on public.bom_item_rest_days for all to authenticated using (false) with check (false);
create policy bom_gantt_settings_no_direct_access on public.bom_gantt_settings for all to authenticated using (false) with check (false);
create policy bom_gantt_setting_changes_no_direct_access on public.bom_gantt_setting_changes for all to authenticated using (false) with check (false);
select private.lab_only_guard_table('public.bom_item_rest_days');
select private.lab_only_guard_table('public.bom_gantt_settings');
select private.lab_only_guard_table('public.bom_gantt_setting_changes');

-- 2. ตารางใหม่รู้จักโหมดทดสอบ + ล้างข้อมูลทดสอบ: แทรกชื่อในนิยามที่ใช้อยู่ ------------------------------------------------------
do $$
declare
  v_def text;
  v_new text;
begin
  if not ('bom_gantt_settings' = any (private.sandbox_unguarded_tables())) then
    v_def := pg_get_functiondef('private.sandbox_unguarded_tables()'::regprocedure);
    v_new := replace(v_def, '''bom_plan_baselines'',', '''bom_plan_baselines'',''bom_item_rest_days'',''bom_gantt_settings'',''bom_gantt_setting_changes'',');
    if v_new = v_def then
      raise exception 'แทรกตารางของงานค้างแผนผลิตใน private.sandbox_unguarded_tables() ไม่ได้ (ไม่พบ ''bom_plan_baselines'', ในนิยาม)';
    end if;
    execute v_new;
  end if;
  if not (array['bom_item_rest_days', 'bom_gantt_settings', 'bom_gantt_setting_changes', 'bom_plan_alert_states', 'bom_plan_alerts', 'bom_plan_baselines',
                'bom_group_overtime', 'bom_job_plans', 'bom_plan_queues', 'bom_plan_changes', 'bom_order_requests', 'itar_requests', 'ncr_edit_history']
          <@ private.sandbox_unguarded_tables()) then
    raise exception 'private.sandbox_unguarded_tables() หลังแก้ไม่ครบ';
  end if;

  -- ลบก่อน bom_plan_alerts (และก่อน bom_items ที่อยู่ท้ายรายการ): วันพักยางอ้างชิ้นงาน
  v_def := pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure);
  if position('bom_gantt_settings' in v_def) = 0 then
    v_new := replace(v_def, '''bom_plan_alerts'', ''bom_plan_alert_states'',',
      '''bom_gantt_setting_changes'', ''bom_gantt_settings'', ''bom_item_rest_days'', ''bom_plan_alerts'', ''bom_plan_alert_states'',');
    if v_new = v_def then
      raise exception 'แทรกตารางของงานค้างแผนผลิตใน public.app_sandbox_purge_bom() ไม่ได้ (ไม่พบรายชื่อ bom_plan_alerts, bom_plan_alert_states)';
    end if;
    execute v_new;
  end if;
end $$;
revoke all on function private.sandbox_unguarded_tables() from public, anon, authenticated;
revoke all on function public.app_sandbox_purge_bom() from public, anon;
grant execute on function public.app_sandbox_purge_bom() to authenticated;

-- 3. ตัวช่วย -------------------------------------------------------------------------------------------------------------------------
-- ผู้แก้วันคงที่ / วันสำรอง (B): แผนก PP ทุกบทบาท · ผู้จัดการโรงงาน · admin (ไม่รวมผู้ช่วยผู้จัดการโรงงาน / ผู้จัดการทั่วไป ตามคำตอบเจ้าของ)
create or replace function private.gantt_settings_writer(p_actor public.employees)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.bom_dept_of(p_actor) = 'PP', false)
      or coalesce(private.employee_role_code(p_actor.id) in ('factory_manager', 'admin'), false)
$$;
revoke all on function private.gantt_settings_writer(public.employees) from public, anon, authenticated;

-- ผู้แก้วันพักยางต่อชิ้น (A): หัวหน้า QA · หัวหน้า RB (department_manager / assistant_department_manager ของแผนก ผ่าน private.bom_gr_is_head) ·
--   แผนก PP ทุกบทบาท · ผู้จัดการโรงงาน · ผู้ช่วยผู้จัดการโรงงาน · admin (ไม่ใช้ private.qa_head เพราะรวมผู้จัดการทั่วไปซึ่งไม่อยู่ในรายชื่อของเจ้าของ)
create or replace function private.gantt_rest_days_writer(p_actor public.employees)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.bom_gr_is_head(p_actor, 'QA'), false)
      or coalesce(private.bom_gr_is_head(p_actor, 'RB'), false)
      or coalesce(private.bom_dept_of(p_actor) = 'PP', false)
      or coalesce(private.employee_role_code(p_actor.id) in ('factory_manager', 'assistant_factory_manager', 'admin'), false)
$$;
revoke all on function private.gantt_rest_days_writer(public.employees) from public, anon, authenticated;

-- ตรวจชุดวันของแผนก: วัตถุที่มีคีย์ครบตาม p_keys พอดี (ไม่ขาด ไม่เกิน) · ค่าเป็นตัวเลข 0-30 ทีละ 0.5 · คืนวัตถุที่ปรับรูปแล้ว (ไม่มีศูนย์ท้าย) · ผิด = null
create or replace function private.gantt_days_object(p_value jsonb, p_keys text[])
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_key text;
  v_num numeric;
  v_out jsonb := '{}'::jsonb;
begin
  if p_value is null or jsonb_typeof(p_value) <> 'object' then return null; end if;
  if (select count(*) from jsonb_object_keys(p_value)) <> cardinality(p_keys)
     or exists (select 1 from jsonb_object_keys(p_value) as k(akey) where not (k.akey = any (p_keys))) then
    return null;
  end if;
  foreach v_key in array p_keys loop
    if jsonb_typeof(p_value -> v_key) is distinct from 'number' then return null; end if;
    v_num := (p_value ->> v_key)::numeric;
    if v_num < 0 or v_num > 30 or v_num * 2 <> trunc(v_num * 2) then return null; end if;
    v_out := v_out || jsonb_build_object(v_key, trim_scale(v_num));
  end loop;
  return v_out;
end;
$$;
revoke all on function private.gantt_days_object(jsonb, text[]) from public, anon, authenticated;

-- ค่าที่ใช้อยู่ของโหมด: { fixedDays {ST, SR, QA, WH}, fallbackDays {RB, GR, PT, BG, PK} } · ไม่มีแถว = ค่าตั้งต้น
create or replace function private.gantt_settings_now(p_test boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'fixedDays', coalesce((select s.fixed_days from public.bom_gantt_settings s where s.id = 1 and s.is_test = p_test),
                          '{"ST":1,"SR":1,"QA":1,"WH":1}'::jsonb),
    'fallbackDays', coalesce((select s.fallback_days from public.bom_gantt_settings s where s.id = 1 and s.is_test = p_test),
                             '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":2}'::jsonb))
$$;
revoke all on function private.gantt_settings_now(boolean) from public, anon, authenticated;

-- คำตอบของ app_gantt_settings (และของสอง RPC บันทึก) สำหรับผู้เรียก p_actor ในโหมด p_test
--   { fixedDays, fallbackDays, restDays {"<itemCode>": n}, defaultRestDays: 4,
--     history [{at (ISO UTC), actorName, kind, itemCode, oldValue, newValue, reason}] ใหม่สุดก่อน 100 รายการ,
--     rights {settings, restDays} }
--   ผู้เรียกที่ไม่ใช่ผู้อ่าน BOM (ฝ่ายขายอย่างเดียว): history = [] (ไม่มีชื่อและเหตุผล เหมือน app_gantt_plan().changes) · rights ทุกช่องเป็น false
create or replace function private.gantt_settings_json(p_actor public.employees, p_test boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.gantt_settings_now(p_test) || jsonb_build_object(
    'restDays', coalesce((select jsonb_object_agg(r.item_code, r.rest_days) from public.bom_item_rest_days r where r.is_test = p_test), '{}'::jsonb),
    'defaultRestDays', 4,
    'history', case when not coalesce(private.bom_can_read(p_actor), false) then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object(
          'at', to_char(h.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'actorName', h.actor_name, 'kind', h.kind,
          'itemCode', h.item_code, 'oldValue', h.old_value, 'newValue', h.new_value, 'reason', h.reason)
        order by h.created_at desc, h.id desc)
      from (select c.* from public.bom_gantt_setting_changes c where c.is_test = p_test order by c.created_at desc, c.id desc limit 100) h), '[]'::jsonb) end,
    'rights', jsonb_build_object(
      'settings', coalesce(private.bom_can_read(p_actor), false) and private.gantt_settings_writer(p_actor),
      'restDays', coalesce(private.bom_can_read(p_actor), false) and private.gantt_rest_days_writer(p_actor)))
$$;
revoke all on function private.gantt_settings_json(public.employees, boolean) from public, anon, authenticated;

-- 4. RPC ค่าตั้งของแผนผลิต -----------------------------------------------------------------------------------------------------------
-- อ่าน: ผู้อ่าน BOM (private.bom_can_read) หรือฝ่ายขาย (private.bom_can_sell) · ข้อมูลของโหมดผู้เรียก · รูปคำตอบดู private.gantt_settings_json
create or replace function public.app_gantt_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.bom_actor();
  if not coalesce(private.bom_can_read(v_actor), false) and not coalesce(private.bom_can_sell(v_actor), false) then raise exception 'BOM_FORBIDDEN'; end if;
  return private.gantt_settings_json(v_actor, private.bom_test_mode());
end;
$$;
revoke all on function public.app_gantt_settings() from public, anon;
grant execute on function public.app_gantt_settings() to authenticated;

-- บันทึกวันคงที่ / วันสำรอง (B) ทั้งชุด
--   p_fixed_days = {ST, SR, QA, WH} · p_fallback_days = {RB, GR, PT, BG, PK} · คีย์ครบพอดี · ตัวเลข 0-30 ทีละ 0.5 · p_reason 3-500 ตัวอักษรหลังตัดช่องว่าง
--   ค่าเท่าค่าที่ใช้อยู่ทั้งชุด = GANTT_NO_CHANGE (ไม่มีแถวประวัติว่าง) · หนึ่งแถวประวัติ 'settings' ต่อการบันทึก (ค่าเดิม → ค่าใหม่ ทั้งชุด)
-- ลำดับตรวจ: ผู้ทำ (BOM_TEST_MODE_ONLY) -> สิทธิ์ (BOM_FORBIDDEN) -> รูปของค่า (GANTT_INVALID) -> เหตุผล (GANTT_REASON_REQUIRED)
--   -> ไม่มีอะไรเปลี่ยน (GANTT_NO_CHANGE) -> เขียน (มีคนบันทึกครั้งแรกพร้อมกัน = GANTT_STALE) · คืนรูปเดียวกับ app_gantt_settings
create or replace function public.app_gantt_settings_save(p_fixed_days jsonb, p_fallback_days jsonb, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_test boolean;
  v_name text;
  v_fixed jsonb;
  v_fallback jsonb;
  v_old jsonb;
  v_new jsonb;
  v_exists boolean;
  v_rows integer;
begin
  perform private.lab_only_block();
  v_actor := private.bom_actor();
  if not coalesce(private.bom_can_read(v_actor), false) or not private.gantt_settings_writer(v_actor) then raise exception 'BOM_FORBIDDEN'; end if;
  v_fixed := private.gantt_days_object(p_fixed_days, array['ST', 'SR', 'QA', 'WH']);
  v_fallback := private.gantt_days_object(p_fallback_days, array['RB', 'GR', 'PT', 'BG', 'PK']);
  if v_fixed is null or v_fallback is null then raise exception 'GANTT_INVALID'; end if;
  if char_length(v_reason) < 3 or char_length(v_reason) > 500 then raise exception 'GANTT_REASON_REQUIRED'; end if;
  v_test := private.bom_test_mode();
  v_name := btrim(coalesce(v_actor.first_name, '') || ' ' || coalesce(v_actor.last_name, ''));

  -- ล็อกแถวของโหมดไว้จนจบธุรกรรม แล้วเทียบกับค่าที่ใช้อยู่
  perform 1 from public.bom_gantt_settings s where s.id = 1 and s.is_test = v_test for update;
  v_exists := found;
  v_old := private.gantt_settings_now(v_test);
  v_new := jsonb_build_object('fixedDays', v_fixed, 'fallbackDays', v_fallback);
  if v_new = v_old then raise exception 'GANTT_NO_CHANGE'; end if;

  if v_exists then
    update public.bom_gantt_settings s
    set fixed_days = v_fixed, fallback_days = v_fallback, updated_at = now(), updated_by = v_actor.id
    where s.id = 1 and s.is_test = v_test;
  else
    insert into public.bom_gantt_settings (id, is_test, fixed_days, fallback_days, updated_at, updated_by)
    values (1, v_test, v_fixed, v_fallback, now(), v_actor.id)
    on conflict (id, is_test) do nothing;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then raise exception 'GANTT_STALE'; end if; -- มีคนบันทึกครั้งแรกพร้อมกัน (ค่าเดิมที่เทียบไว้ไม่ใช่ค่าล่าสุดแล้ว)
  end if;
  insert into public.bom_gantt_setting_changes (is_test, kind, item_code, old_value, new_value, reason, actor_id, actor_name)
  values (v_test, 'settings', null, v_old, v_new, v_reason, v_actor.id, v_name);
  return private.gantt_settings_json(v_actor, v_test);
end;
$$;
revoke all on function public.app_gantt_settings_save(jsonb, jsonb, text) from public, anon;
grant execute on function public.app_gantt_settings_save(jsonb, jsonb, text) to authenticated;

-- บันทึกวันพักยางของชิ้น (A)
--   p_item_code = รหัสชิ้นชนิด RB (เส้นยาง) ใน bom_items ของโหมดผู้เรียก (ตัดช่องว่าง 1-60 ตัวอักษร · ชิ้นชนิดอื่น = GANTT_INVALID) · p_rest_days = วันปฏิทิน 0-30 · null = ลบ (กลับเป็นค่าตั้งต้น 4)
--   p_reason 3-500 ตัวอักษร · ค่าเท่าเดิม (รวมลบค่าที่ไม่ได้ตั้ง) = GANTT_NO_CHANGE · หนึ่งแถวประวัติ 'rest_days' ต่อการบันทึก (ค่าเดิม → ค่าใหม่ · null = ค่าตั้งต้น)
-- ลำดับตรวจ: ผู้ทำ (BOM_TEST_MODE_ONLY) -> สิทธิ์ (BOM_FORBIDDEN) -> รหัส / จำนวนวัน (GANTT_INVALID) -> เหตุผล (GANTT_REASON_REQUIRED)
--   -> ชิ้นไม่พบในโหมดนี้ / ไม่ใช่ชนิด RB (GANTT_INVALID) -> ไม่มีอะไรเปลี่ยน (GANTT_NO_CHANGE) -> เขียน (มีคนตั้งครั้งแรกพร้อมกัน = GANTT_STALE) · คืนรูปเดียวกับ app_gantt_settings
create or replace function public.app_gantt_rest_days_save(p_item_code text, p_rest_days integer, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_item text := btrim(coalesce(p_item_code, ''));
  v_reason text := btrim(coalesce(p_reason, ''));
  v_test boolean;
  v_name text;
  v_old integer;
  v_exists boolean;
  v_rows integer;
begin
  perform private.lab_only_block();
  v_actor := private.bom_actor();
  if not coalesce(private.bom_can_read(v_actor), false) or not private.gantt_rest_days_writer(v_actor) then raise exception 'BOM_FORBIDDEN'; end if;
  if char_length(v_item) < 1 or char_length(v_item) > 60 or v_item ~ '[[:cntrl:]]' then raise exception 'GANTT_INVALID'; end if;
  if p_rest_days is not null and (p_rest_days < 0 or p_rest_days > 30) then raise exception 'GANTT_INVALID'; end if;
  if char_length(v_reason) < 3 or char_length(v_reason) > 500 then raise exception 'GANTT_REASON_REQUIRED'; end if;
  v_test := private.bom_test_mode();
  v_name := btrim(coalesce(v_actor.first_name, '') || ' ' || coalesce(v_actor.last_name, ''));

  -- ชิ้นต้องมีในโหมดนี้และเป็นเส้นยาง (kind RB · ชิ้นอื่นไม่ผ่านการพักยาง) (ล็อกไม่ให้ถูกลบระหว่างบันทึก) แล้วล็อกค่าที่ตั้งไว้
  perform 1 from public.bom_items i where i.code = v_item and i.is_test = v_test and i.kind = 'RB' for key share;
  if not found then raise exception 'GANTT_INVALID'; end if;
  select r.rest_days into v_old from public.bom_item_rest_days r where r.item_code = v_item and r.is_test = v_test for update;
  v_exists := found;
  if v_old is not distinct from p_rest_days then raise exception 'GANTT_NO_CHANGE'; end if;

  if p_rest_days is null then
    delete from public.bom_item_rest_days r where r.item_code = v_item and r.is_test = v_test;
  elsif v_exists then
    update public.bom_item_rest_days r set rest_days = p_rest_days, updated_at = now(), updated_by = v_actor.id
    where r.item_code = v_item and r.is_test = v_test;
  else
    insert into public.bom_item_rest_days (is_test, item_code, rest_days, updated_at, updated_by)
    values (v_test, v_item, p_rest_days, now(), v_actor.id)
    on conflict (is_test, item_code) do nothing;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then raise exception 'GANTT_STALE'; end if; -- มีคนตั้งชิ้นนี้ครั้งแรกพร้อมกัน
  end if;
  insert into public.bom_gantt_setting_changes (is_test, kind, item_code, old_value, new_value, reason, actor_id, actor_name)
  values (v_test, 'rest_days', v_item, to_jsonb(v_old), to_jsonb(p_rest_days), v_reason, v_actor.id, v_name);
  return private.gantt_settings_json(v_actor, v_test);
end;
$$;
revoke all on function public.app_gantt_rest_days_save(text, integer, text) from public, anon;
grant execute on function public.app_gantt_rest_days_save(text, integer, text) to authenticated;

-- 5. RPC เวลาจริงของ SR / QA / RB (C) -------------------------------------------------------------------------------------------------
-- { rbLotStarts {"<jobId>": "<ISO UTC>"}, rod {"<jobId>": {srFirstAt, srLastAt, srPending, qaReleaseAt, qaBlocked}} }
--   rbLotStarts = เวลาสร้างล็อตแรกของ RubberFlow (ทุกสถานี · ไม่นับล็อตที่ยกเลิก) ของ WO ที่ผูกงาน (rf_orders.source_job_no = bom_jobs.job_no · ไม่นับ WO ที่ยกเลิก)
--   rod = ผลรวมต่องานของล็อตยางเส้นยาวของใบสั่ง (source order) ที่เป็นของงานนั้น (job_no และใบเดียวกัน · ไม่นับล็อตที่ RB ยกเลิก) คำนวณที่ฐานข้อมูลทั้งหมด:
--     srFirstAt / srLastAt = เวลารับล็อตแรก / ล่าสุดของ SR (null = ยังไม่รับเลย) · srPending = ยังมีล็อตที่ SR ยังไม่รับ (pending)
--     ล็อตที่ยังใช้ได้ = รับแล้วและไม่ถูกคืน RB / ทิ้ง · เวลาปล่อยของล็อตที่ยังใช้ได้ (กติกาเจ้าของ 2026-12-09):
--       หัวหน้า QA ตัดสินรับ (accept) = decided_at · SR วัดผ่านและไม่ถูกกัก = received_at + วันพักยางของชิ้นของงาน (bom_item_rest_days · ไม่ตั้ง = 4 วันปฏิทิน)
--       กักไว้และยังไม่ตัดสิน = ยังปล่อยไม่ได้
--     qaBlocked = มีล็อตที่ยังใช้ได้ที่ยังปล่อยไม่ได้ หรือมีล็อตที่รับแล้วแต่ทุกล็อตถูกคืน / ทิ้ง
--     qaReleaseAt = เวลาปล่อยช้าสุดของล็อตที่ยังใช้ได้ เมื่อไม่ qaBlocked และมีล็อตที่ยังใช้ได้อย่างน้อยหนึ่งล็อต (อาจเป็นอนาคตระหว่างพักยาง) · อื่น ๆ = null
--     ไม่ส่งรายล็อต ผลวัด สถานะ คำตัดสิน เลขล็อต จำนวนล็อต / จำนวนที่รับ สเปก ตำแหน่ง ชื่อผู้รับ / ผู้ตัดสิน หรือหมายเหตุ · เวลาเป็น ISO UTC
--   ผู้อ่าน BOM หรือฝ่ายขาย · ข้อมูลของโหมดผู้เรียก
create or replace function public.app_gantt_actuals()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_test boolean;
begin
  perform private.lab_only_block();
  v_actor := private.bom_actor();
  if not coalesce(private.bom_can_read(v_actor), false) and not coalesce(private.bom_can_sell(v_actor), false) then raise exception 'BOM_FORBIDDEN'; end if;
  v_test := private.bom_test_mode();
  return jsonb_build_object(
    'rbLotStarts', coalesce((
      select jsonb_object_agg(s.job_no, to_char(s.started at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
      from (
        select j.job_no, min(l.created_at) as started
        from public.rf_lots l
        join public.rf_orders w on w.wo_no = l.order_no and w.is_test = v_test
        join public.bom_jobs j on j.job_no = w.source_job_no and j.is_test = v_test
        where l.is_test = v_test and l.cancelled_at is null and w.status <> 'cancelled'
        group by j.job_no) s), '{}'::jsonb),
    'rod', coalesce((
      select jsonb_object_agg(a.job_no, jsonb_build_object(
          'srFirstAt', to_char(a.sr_first at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
          'srLastAt', to_char(a.sr_last at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
          'srPending', a.sr_pending,
          'qaReleaseAt', case when not a.qa_blocked and a.live_received > 0
                              then to_char(a.release_max at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end,
          'qaBlocked', a.qa_blocked))
      from (
        select x.job_no,
               min(x.received_at) as sr_first,
               max(x.received_at) as sr_last,
               bool_or(x.status = 'pending') as sr_pending,
               count(*) filter (where x.live) as live_received,
               max(x.release_at) filter (where x.live) as release_max,
               (count(*) filter (where x.live and x.release_at is null) > 0
                or (count(*) filter (where x.received_at is not null) > 0 and count(*) filter (where x.live) = 0)) as qa_blocked
        from (
          select l.job_no, l.status, l.received_at,
                 -- ล็อตที่ยังใช้ได้: รับแล้ว ไม่ถูกคืน / ทิ้ง
                 (l.received_at is not null and l.status not in ('returned', 'scrapped')) as live,
                 case when l.received_at is null or l.status in ('returned', 'scrapped') then null
                      when l.decision = 'accept' then l.decided_at
                      when l.decision is null and l.status = 'stored' and l.qc ->> 'result' = 'pass'
                        then l.received_at + make_interval(days => coalesce(rd.rest_days, 4))
                 end as release_at
          from public.bom_rod_lots l
          join public.bom_jobs j on j.job_no = l.job_no and j.order_pk = l.order_pk and j.is_test = v_test
          left join public.bom_item_rest_days rd on rd.item_code = j.item_code and rd.is_test = v_test
          where l.is_test = v_test and l.source = 'order' and l.status <> 'cancelled') x
        group by x.job_no) a), '{}'::jsonb));
end;
$$;
revoke all on function public.app_gantt_actuals() from public, anon;
grant execute on function public.app_gantt_actuals() to authenticated;

-- 6. RPC ข้อมูลเข้าเครื่องคำนวณของฝ่ายขาย (E) ---------------------------------------------------------------------------------------
-- เฉพาะสิ่งที่ modules/production-schedule.js ใช้คำนวณวันเสร็จ · เวลาเป็นมิลลิวินาที (แบบ app_bom_master) · ผู้อ่าน BOM หรือฝ่ายขาย · ข้อมูลของโหมดผู้เรียก
--   orders [{id (pi_no), status, whDue, orderedAt, completedAt, customer}] = ใบที่ปล่อยผลิต / กำลังผลิต และใบที่ปิดภายใน 60 วันที่ผ่านมา (completed_at)
--     ของทุกที่มา (ฝ่ายขายและฝ่ายวางแผน · คิวใช้ร่วมกัน) · ใบที่ปิดนานกว่านั้นไม่ส่ง (ไม่กระทบคิว · ไม่ส่งประวัติทั้งหมดให้ฝ่ายขาย)
--   jobs [{id, orderId, dept, itemCode, qtyPlanned, qtyDone, qtyReject, status, doneAt, dueAt, createdAt, linked, reports [{at, kind}], rbMinutes}] = งานของใบเหล่านั้น
--     (grPlans / grRecords / grHandovers ก็เฉพาะงานของใบเหล่านั้น)
--     linked = งานผูก WO ของ RubberFlow แล้ว (ไม่ส่ง externalRef ที่มี kg) · reports ไม่มีชื่อผู้รายงาน ยอด หรือหมายเหตุ
--     rbMinutes (เฉพาะงาน RB) = นาทีมาตรฐานของ qtyPlanned = qtyPlanned × kg ต่อหน่วย × นาทีต่อ kg ของคอมปาวด์ (app_gantt_rb_rates) · ไม่รู้ส่วนใด = null · งานแผนกอื่น = null
--       kg ต่อหน่วยและคอมปาวด์ตามกติกาเดียวกับ modules/cost-rules.js (rbKgPerUnit / rbCompoundOf) ของ BOM ที่อนุมัติ revision สูงสุดของชิ้น
--   grConfig [{dept, steps [{code, name, kind, seq, active}], targets [{itemCode, stepCode, perHour}]}] = แถวที่บันทึกไว้ (ไม่มีแถว = หน้าเว็บใช้ค่าตั้งต้นของแผนก)
--   grPlans [{jobId, steps [{code, qtyTarget}]}] · grRecords [{jobId, workDate, createdAt, status}] = หนึ่งแถวต่อ งาน × วันที่ทำ × สถานะ (เวลาบันทึกแรก)
--   grHandovers [{jobId, sentAt, status}] = หนึ่งแถวต่อ งาน × สถานะ (เวลาส่งแรก) · ผลของเครื่องคำนวณเท่ากับการส่งทุกแถว (ใช้แค่เวลาแรกที่ไม่ยกเลิก)
--   ไม่ส่ง: ชื่อคอมปาวด์ kg น้ำหนัก สูตร บรรทัด BOM ราคา ต้นทุนต่อหน่วย รูป ชื่อพนักงาน ชั่วโมง / ยอดของผลรายวัน ล็อต สต็อก
create or replace function public.app_gantt_forecast_inputs()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_test boolean;
  v_rates jsonb;
  v_out jsonb;
begin
  perform private.lab_only_block();
  v_actor := private.bom_actor();
  if not coalesce(private.bom_can_read(v_actor), false) and not coalesce(private.bom_can_sell(v_actor), false) then raise exception 'BOM_FORBIDDEN'; end if;
  v_test := private.bom_test_mode();
  -- นาทีต่อ kg ต่อคอมปาวด์จากนิยามเดียวกับที่หน้าแผนผลิตใช้ (ไม่คัดลอกการคำนวณ) · ใช้ภายในเท่านั้น ไม่อยู่ในคำตอบ
  v_rates := coalesce(public.app_gantt_rb_rates() -> 'rates', '[]'::jsonb);

  with ord as (
    select o.id, o.pi_no, o.status, o.wh_due, o.ordered_at, o.completed_at, o.customer
    from public.bom_orders o
    where o.is_test = v_test
      and (o.status in ('released', 'in_progress') or (o.status = 'completed' and o.completed_at >= now() - interval '60 days'))
  ),
  job as (
    select j.id, j.job_no, od.pi_no, j.dept, j.item_code, j.qty_planned, j.qty_done, j.qty_reject, j.status, j.done_at, j.due_at, j.created_at,
           j.external_ref, j.reports
    from public.bom_jobs j
    join ord od on od.id = j.order_pk
    where j.is_test = v_test
  ),
  rate as (
    select r.value ->> 'compound' as compound, (r.value ->> 'minutesPerKg')::numeric as per_kg
    from jsonb_array_elements(v_rates) as r(value)
    where jsonb_typeof(r.value -> 'minutesPerKg') = 'number'
  ),
  rb as (
    select jb.id as job_pk,
      case when k.kg_per_unit > 0 and rt.per_kg > 0 then trim_scale(round(jb.qty_planned * k.kg_per_unit * rt.per_kg, 6)) end as minutes
    from job jb
    join public.bom_items i on i.code = jb.item_code and i.is_test = v_test
    -- BOM ที่อนุมัติของชิ้น (revision สูงสุด)
    left join lateral (
      select b.id
      from public.bom_boms b
      where b.item_code = i.code and b.is_test = v_test and b.status = 'approved'
      order by b.revision desc
      limit 1) bm on true
    -- คอมปาวด์: rubber.compound ของชิ้น หรือบรรทัดแรกของ BOM ที่ลูกเป็นชิ้นชนิด CP (rbCompoundOf)
    left join lateral (
      select coalesce(
        nullif(btrim(coalesce(i.rubber ->> 'compound', '')), ''),
        (select l.child_code
         from public.bom_bom_lines l
         join public.bom_items c on c.code = l.child_code and c.is_test = v_test and c.kind = 'CP'
         where l.bom_pk = bm.id and l.is_test = v_test
         order by l.line_no
         limit 1)) as compound) cp on true
    -- kg ต่อหน่วย (rbKgPerUnit · ไม่นับเผื่อเสีย): บรรทัดแรกของ BOM ที่เป็น kg / g → หน่วยของชิ้นเป็น kg → kgPerRoll → น้ำหนักกรัม · ไม่รู้ = null
    left join lateral (
      select coalesce(
        (select l.qty * (case when l.uom = 'kg' then 1 else 0.001 end)
         from public.bom_bom_lines l
         where l.bom_pk = bm.id and l.is_test = v_test and l.uom in ('kg', 'g') and l.qty > 0
         order by l.line_no
         limit 1),
        case when i.uom = 'kg' then 1::numeric
             when (case when jsonb_typeof(i.rubber -> 'kgPerRoll') = 'number' then (i.rubber ->> 'kgPerRoll')::numeric else 0 end) > 0
               then (i.rubber ->> 'kgPerRoll')::numeric
             when i.weight_g > 0 then i.weight_g / 1000
        end) as kg_per_unit) k on true
    left join rate rt on rt.compound = cp.compound
    where jb.dept = 'RB'
  )
  select jsonb_build_object(
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', od.pi_no, 'status', od.status, 'whDue', od.wh_due, 'orderedAt', od.ordered_at,
          'completedAt', private.bom_ms(od.completed_at), 'customer', od.customer)
        order by od.wh_due, od.ordered_at, od.pi_no collate "C")
      from ord od), '[]'::jsonb),
    'jobs', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', jb.job_no, 'orderId', jb.pi_no, 'dept', jb.dept, 'itemCode', jb.item_code,
          'qtyPlanned', jb.qty_planned, 'qtyDone', jb.qty_done, 'qtyReject', jb.qty_reject, 'status', jb.status,
          'doneAt', private.bom_ms(jb.done_at), 'dueAt', jb.due_at, 'createdAt', private.bom_ms(jb.created_at),
          'linked', jb.external_ref is not null,
          'reports', coalesce((
            select jsonb_agg(jsonb_build_object('at', e.value -> 'at', 'kind', e.value -> 'kind') order by e.n)
            from jsonb_array_elements(jb.reports) with ordinality as e(value, n)
            where jsonb_typeof(e.value) = 'object'), '[]'::jsonb),
          'rbMinutes', rb.minutes)
        order by jb.pi_no collate "C", jb.dept collate "C", jb.item_code collate "C", jb.job_no collate "C")
      from job jb
      left join rb on rb.job_pk = jb.id), '[]'::jsonb),
    'grConfig', coalesce((
      select jsonb_agg(jsonb_build_object(
          'dept', c.dept,
          'steps', coalesce((
            select jsonb_agg(jsonb_build_object('code', s.value -> 'code', 'name', s.value -> 'name', 'kind', s.value -> 'kind',
                                                'seq', s.value -> 'seq', 'active', s.value -> 'active') order by s.n)
            from jsonb_array_elements(c.steps) with ordinality as s(value, n)
            where jsonb_typeof(s.value) = 'object'), '[]'::jsonb),
          'targets', coalesce((
            select jsonb_agg(jsonb_build_object('itemCode', t.value -> 'itemCode', 'stepCode', t.value -> 'stepCode', 'perHour', t.value -> 'perHour') order by t.n)
            from jsonb_array_elements(c.targets) with ordinality as t(value, n)
            where jsonb_typeof(t.value) = 'object'), '[]'::jsonb))
        order by (c.dept <> 'GR'), c.dept collate "C")
      from public.bom_gr_config c
      where c.is_test = v_test), '[]'::jsonb),
    'grPlans', coalesce((
      select jsonb_agg(jsonb_build_object(
          'jobId', jb.job_no,
          'steps', coalesce((
            select jsonb_agg(jsonb_build_object('code', s.value -> 'code', 'qtyTarget', s.value -> 'qtyTarget') order by s.n)
            from jsonb_array_elements(p.steps) with ordinality as s(value, n)
            where jsonb_typeof(s.value) = 'object'), '[]'::jsonb))
        order by jb.job_no collate "C")
      from public.bom_gr_job_plans p
      join job jb on jb.id = p.job_id
      where p.is_test = v_test), '[]'::jsonb),
    'grRecords', coalesce((
      select jsonb_agg(jsonb_build_object(
          'jobId', x.job_no, 'workDate', to_char(x.work_date, 'YYYY-MM-DD'), 'createdAt', private.bom_ms(x.created_at), 'status', x.status)
        order by x.job_no collate "C", x.work_date, x.status)
      from (
        select jb.job_no, r.work_date, r.status, min(r.created_at) as created_at
        from public.bom_gr_records r
        join job jb on jb.id = r.job_id
        where r.is_test = v_test
        group by jb.job_no, r.work_date, r.status) x), '[]'::jsonb),
    'grHandovers', coalesce((
      select jsonb_agg(jsonb_build_object('jobId', x.job_no, 'sentAt', private.bom_ms(x.sent_at), 'status', x.status)
        order by x.job_no collate "C", x.sent_at, x.status)
      from (
        select jb.job_no, h.status, min(h.sent_at) as sent_at
        from public.bom_gr_handovers h
        join job jb on jb.id = h.job_id
        where h.is_test = v_test
        group by jb.job_no, h.status) x), '[]'::jsonb))
  into v_out;
  return v_out;
end;
$$;
revoke all on function public.app_gantt_forecast_inputs() from public, anon;
grant execute on function public.app_gantt_forecast_inputs() to authenticated;
