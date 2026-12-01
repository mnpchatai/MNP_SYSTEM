-- ============================================================================
-- แผนผลิต (Gantt) เฟส 3: กลุ่มเครื่องต่อแผนก + ค่าตั้งต้นกลุ่มเครื่องของชิ้นงาน + กลุ่มเครื่องรายงาน + OT ต่อกลุ่มต่อวัน
-- เจ้าของตัดสิน 2026-12-01 (gantt-phase3-contract: "ตามที่แนะนำทั้งหมด")
--   1) หน่วยกำลังการผลิต = กลุ่มเครื่อง ต่อแผนกที่มีคิว (RB GR PT BG PK): ชื่อ + จำนวนเครื่องที่เหมือนกัน N เครื่อง
--      เลือกเครื่องจากทะเบียนเครื่องจักรของ MT (public.machines: ใช้งานอยู่ ไม่ใช่แถว "สร้างใหม่" / "ไม่มี" แผนกเดียวกัน) · จำนวน = จำนวนเครื่องที่เลือก
--      ไม่เลือกเครื่อง = พิมพ์จำนวนเอง 1-200 · หัวหน้าแผนก (private.bom_gr_is_head ของแผนกตัวเอง) หรือฝ่ายวางแผน (private.bom_can_plan_orders) ดูแล
--      ปิดใช้กลุ่มได้ (ไม่มี RPC ลบ)
--   2) แผนกที่ไม่มีกลุ่มที่ใช้งานอยู่ = เหมือนเฟส 2 (หน้าเว็บคำนวณ)
--   3) งาน → กลุ่ม: ค่าของงาน (bom_job_plans.machine_group_id) → ค่าตั้งต้นของชิ้น (bom_item_machine_groups) → ไม่มี (หน้าเว็บตัดสิน)
--      ฝ่ายวางแผน หรือหัวหน้าแผนก (แผนกตัวเอง) ตั้ง / ล้างค่าของงานผ่าน app_gantt_save (คีย์ machineGroup) · ต้องมีเหตุผล · มีประวัติ
--   5) OT = ชั่วโมงเพิ่มของกลุ่มในวันหนึ่ง (ทุกเครื่องของกลุ่ม) · หัวหน้าแผนก (แผนกตัวเอง) หรือฝ่ายวางแผน · มีเหตุผล · มีผลทันที ไม่มีขั้นอนุมัติ
--      วันทำงาน (จันทร์-เสาร์ ไม่ใช่ company_holidays) 0.5-6 ชม. · วันอาทิตย์ / วันหยุด 0.5-8 ชม. · ทีละ 0.5 · 0 = ลบ
--   ยังเป็นโหมดทดสอบเท่านั้น: ไม่แตะ private.bom_real_open() (false) และ private.bom_actor() (นอกโหมดทดสอบ = BOM_TEST_MODE_ONLY)
--
-- สิ่งที่แตะ
--   ใหม่: public.bom_machine_groups (กลุ่มเครื่อง) · public.bom_item_machine_groups (ค่าตั้งต้นของชิ้นต่อแผนก) · public.bom_group_overtime (OT ต่อกลุ่มต่อวัน)
--         ทั้งสามตาราง: is_test + trigger private.sandbox_row_scope · revoke anon / authenticated · RLS + policy ปิดทั้งหมด · lab_only_guard_table ·
--         อยู่ใน private.sandbox_unguarded_tables() และ public.app_sandbox_purge_bom()
--   คอลัมน์ใหม่: public.bom_job_plans.machine_group_id (null = ตามค่าตั้งต้นของชิ้น) · FK (machine_group_id, is_test, dept) → กลุ่มของโหมดและแผนกเดียวกัน
--                ลบกลุ่ม = ค่าของงานเป็น null
--                public.bom_plan_changes.subject (ชื่อกลุ่ม / รหัสชิ้น / "ชื่อกลุ่ม · วันที่" ของแถวที่ไม่ใช่งาน · แถวของงาน = null)
--   ขยาย public.bom_plan_changes: field + 'machine_group' (ค่าของงาน) 'group' (สร้าง / แก้กลุ่ม) 'item_group' (ค่าตั้งต้นของชิ้น) 'overtime'
--         job_no / order_no ว่างได้ ('') เฉพาะแถวที่ไม่ใช่งาน (group / item_group / overtime) ซึ่งต้องมี subject · แถวของงานยังต้องมีรหัสงานและใบ
--   ใหม่: private.gantt_json_uuid(jsonb) · public.app_gantt_capacity() · public.app_gantt_capacity_save(text, jsonb, text)
--   replace (เริ่มจากนิยามของ 20270114010000_gantt_plan_edits.sql):
--         public.app_gantt_plan(): + machineGroupId ในแถว plans · + subject ในแถว changes · นอกนั้นคงเดิม
--         public.app_gantt_save(text, bigint, text[], text, jsonb, text): + คีย์ machineGroup ใน p_patch (uuid ของกลุ่ม | null)
--           กลุ่มต้องใช้งานอยู่ โหมดเดียวกัน แผนกเดียวกับงาน ไม่งั้น GANTT_INVALID · หัวหน้าแผนกตั้งได้ (ไม่ใช่ช่องของฝ่ายวางแผนอย่างเดียว)
--           งานที่ฝ่ายวางแผนล็อก: หัวหน้าแผนกเปลี่ยนกลุ่มไม่ได้ (GANTT_LOCKED เหมือนวันเริ่มไม่ก่อน) · เฉพาะงานใน Q (งานที่เริ่มแล้ว = GANTT_STARTED)
--           ประวัติ field 'machine_group' จาก / เป็น = ชื่อกลุ่ม (ตัด 40 ตัวอักษร · ไม่มี = null) · นอกนั้นคงเดิมทุกข้อ
--   แก้ในที่ (อ่านนิยามที่ใช้อยู่แล้วแทนข้อความ ไม่คัดลอกทั้งฟังก์ชัน):
--         private.sandbox_unguarded_tables() + 'bom_machine_groups', 'bom_item_machine_groups', 'bom_group_overtime' ต่อจาก 'bom_plan_changes'
--         public.app_sandbox_purge_bom() + ลบ bom_group_overtime bom_item_machine_groups (ก่อน bom_job_plans) และ bom_machine_groups (หลัง bom_job_plans)
--   ไม่แตะ: private.gantt_queue / private.gantt_pending / private.gantt_job_started / app_gantt_rb_rates / bom_jobs / bom_orders / public.machines
--
-- ลำดับ deploy: apply migration นี้ก่อน merge หน้าเว็บที่เรียก app_gantt_capacity / app_gantt_capacity_save หรือส่ง machineGroup
--   หน้าเว็บต้องใช้ได้กับฐานเก่า: ไม่มี RPC = สถานะ unavailable (ซ่อนการตั้งค่ากำลังการผลิต · คำนวณแบบเฟส 2)
--   ก่อน apply ที่ production: เทียบ md5(pg_get_functiondef(...)) ของ public.app_gantt_plan() และ public.app_gantt_save(text, bigint, text[], text, jsonb, text)
--   กับ stack ที่ apply ถึง 20270114010000_gantt_plan_edits.sql (ต้องยังเป็นนิยามของไฟล์นั้น)
--   migration รุ่นหลังที่ replace private.sandbox_unguarded_tables() / public.app_sandbox_purge_bom() ต้องคงตารางของเฟส 2 และสามตารางนี้ไว้ ·
--   ที่ replace app_gantt_plan / app_gantt_save ต้องเริ่มจากนิยามของไฟล์นี้
--
-- Rollback (ยังเป็นข้อมูลทดสอบทั้งหมด): drop function public.app_gantt_capacity_save(text, jsonb, text), public.app_gantt_capacity(), private.gantt_json_uuid(jsonb) ·
--   create or replace public.app_gantt_plan() / public.app_gantt_save(...) กลับเป็นนิยามของ 20270114010000 (พร้อม revoke / grant เดิม) ·
--   delete from public.bom_plan_changes where field in ('machine_group', 'group', 'item_group', 'overtime') แล้วคืน check เดิมของ field / job_no / order_no ·
--   alter table public.bom_plan_changes drop column subject · alter table public.bom_job_plans drop column machine_group_id ·
--   เอาสามชื่อตารางออกจาก private.sandbox_unguarded_tables() และ public.app_sandbox_purge_bom() (แทนข้อความกลับในนิยามที่ใช้อยู่) ·
--   drop table public.bom_group_overtime, public.bom_item_machine_groups, public.bom_machine_groups
-- ============================================================================

-- 0. ตรวจฐานที่ migration นี้ต่อยอด ---------------------------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.bom_job_plans') is null or to_regclass('public.bom_plan_changes') is null or to_regclass('public.bom_plan_queues') is null
     or to_regprocedure('public.app_gantt_plan()') is null or to_regprocedure('public.app_gantt_save(text,bigint,text[],text,jsonb,text)') is null
     or to_regprocedure('private.gantt_queue_depts()') is null or to_regprocedure('private.gantt_pending(text,boolean)') is null
     or to_regprocedure('private.gantt_queue(text,boolean)') is null then
    raise exception 'ไม่พบแผนผลิตเฟส 2 กรุณา apply 20270114010000_gantt_plan_edits.sql ก่อน';
  end if;
  if to_regprocedure('private.bom_actor()') is null or to_regprocedure('private.bom_test_mode()') is null
     or to_regprocedure('private.bom_can_read(public.employees)') is null or to_regprocedure('private.bom_can_plan_orders(public.employees)') is null
     or to_regprocedure('private.bom_gr_is_head(public.employees,text)') is null or to_regprocedure('private.lab_only_block()') is null then
    raise exception 'ไม่พบตัวช่วยของ BOM (bom_actor / bom_test_mode / bom_can_read / bom_can_plan_orders / bom_gr_is_head / lab_only_block)';
  end if;
  if not (array['bom_plan_changes', 'bom_job_plans', 'bom_plan_queues', 'bom_order_requests'] <@ private.sandbox_unguarded_tables()) then
    raise exception 'private.sandbox_unguarded_tables() ไม่มีตารางของแผนผลิตเฟส 2 (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if (select count(*) from pg_constraint c
      where c.conrelid = to_regclass('public.bom_plan_changes') and c.contype = 'c'
        and c.conname in ('bom_plan_changes_field_check', 'bom_plan_changes_job_no_check', 'bom_plan_changes_order_no_check')) <> 3 then
    raise exception 'ไม่พบ check ของ bom_plan_changes (field / job_no / order_no) ตามชื่อที่คาดไว้';
  end if;
  if exists (select 1 from information_schema.columns c
             where c.table_schema = 'public' and ((c.table_name = 'bom_job_plans' and c.column_name = 'machine_group_id')
                                               or (c.table_name = 'bom_plan_changes' and c.column_name = 'subject'))) then
    raise exception 'bom_job_plans.machine_group_id / bom_plan_changes.subject มีอยู่แล้ว (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if to_regclass('public.machines') is null or to_regclass('public.company_holidays') is null
     or (select count(*) from information_schema.columns c
         where c.table_schema = 'public' and c.table_name = 'machines'
           and c.column_name in ('id', 'code', 'name', 'department_id', 'is_placeholder', 'is_active', 'sort_order')) <> 7 then
    raise exception 'ไม่พบทะเบียนเครื่องจักร (public.machines) หรือวันหยุดบริษัท (public.company_holidays) ตามที่คาดไว้';
  end if;
end $$;

-- 1. ตาราง (แยกโหมดด้วย is_test) ----------------------------------------------------------------------------------------------
-- กลุ่มเครื่องของแผนก: units = จำนวนเครื่องที่ทำงานพร้อมกันได้ · machine_ids = เครื่องจาก public.machines ที่เลือก (ว่าง = พิมพ์จำนวนเอง)
--   เลือกเครื่อง = units เท่ากับจำนวนเครื่องที่เลือก · ชื่อไม่ซ้ำในบรรดากลุ่มที่ใช้งานอยู่ของแผนก × โหมด (ไม่สนตัวพิมพ์เล็ก / ใหญ่)
create table public.bom_machine_groups (
  id uuid primary key default gen_random_uuid(),
  is_test boolean not null default false,
  dept text not null check (dept in ('RB', 'GR', 'PT', 'BG', 'PK')),
  name text not null check (char_length(name) between 1 and 80 and name = btrim(name)),
  units integer not null check (units between 1 and 200),
  machine_ids uuid[] not null default '{}'::uuid[] check (cardinality(machine_ids) <= 200),
  active boolean not null default true,
  sort integer not null default 0 check (sort between 0 and 100000),
  created_at timestamptz not null default now(),
  created_by uuid references public.employees(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.employees(id) on delete set null,
  check (cardinality(machine_ids) = 0 or cardinality(machine_ids) = units),
  unique (id, is_test),
  unique (id, is_test, dept)
);
create unique index bom_machine_groups_active_name_idx on public.bom_machine_groups (is_test, dept, lower(name)) where active;
comment on table public.bom_machine_groups is 'กลุ่มเครื่องของแผนผลิตต่อแผนก (RB GR PT BG PK): ชื่อ + จำนวนเครื่อง (เลือกจาก machines หรือพิมพ์) · ปิดใช้ได้ · เขียนผ่าน app_gantt_capacity_save เท่านั้น';

-- ค่าตั้งต้นกลุ่มเครื่องของชิ้นงานในแผนก (งานที่ไม่ได้ตั้งกลุ่มเองใช้ค่านี้) · กลุ่มต้องเป็นของแผนกและโหมดเดียวกัน (FK)
create table public.bom_item_machine_groups (
  is_test boolean not null default false,
  dept text not null check (dept in ('RB', 'GR', 'PT', 'BG', 'PK')),
  item_code text not null check (char_length(item_code) between 1 and 60 and item_code = btrim(item_code)),
  group_id uuid not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.employees(id) on delete set null,
  primary key (is_test, dept, item_code),
  foreign key (group_id, is_test, dept) references public.bom_machine_groups(id, is_test, dept)
);
create index bom_item_machine_groups_group_idx on public.bom_item_machine_groups (group_id, is_test);
comment on table public.bom_item_machine_groups is 'ค่าตั้งต้นกลุ่มเครื่องของชิ้นงานต่อแผนก · เขียนผ่าน app_gantt_capacity_save เท่านั้น';

-- OT ของกลุ่มในวันหนึ่ง (ใช้กับทุกเครื่องของกลุ่ม) · วันทำงาน 17:00 + h (สูงสุด 6) · วันอาทิตย์ / วันหยุด 08:00-12:00 แล้ว 13:00- (สูงสุด 8) · หน้าเว็บคำนวณช่วงเวลา
create table public.bom_group_overtime (
  is_test boolean not null default false,
  group_id uuid not null,
  work_date date not null,
  hours numeric(3, 1) not null check (hours > 0 and hours <= 8 and hours * 2 = trunc(hours * 2)),
  reason text not null check (char_length(reason) between 3 and 500),
  created_by uuid references public.employees(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (is_test, group_id, work_date),
  foreign key (group_id, is_test) references public.bom_machine_groups(id, is_test) on delete cascade
);
create index bom_group_overtime_date_idx on public.bom_group_overtime (is_test, work_date);
comment on table public.bom_group_overtime is 'OT ต่อกลุ่มเครื่องต่อวัน (ชั่วโมง เหตุผล ผู้บันทึกล่าสุด) · เขียนผ่าน app_gantt_capacity_save เท่านั้น';

create trigger bom_machine_groups_sandbox_scope before insert or update or delete on public.bom_machine_groups
  for each row execute function private.sandbox_row_scope();
create trigger bom_item_machine_groups_sandbox_scope before insert or update or delete on public.bom_item_machine_groups
  for each row execute function private.sandbox_row_scope();
create trigger bom_group_overtime_sandbox_scope before insert or update or delete on public.bom_group_overtime
  for each row execute function private.sandbox_row_scope();
revoke all on public.bom_machine_groups, public.bom_item_machine_groups, public.bom_group_overtime from anon, authenticated;
alter table public.bom_machine_groups enable row level security;
alter table public.bom_item_machine_groups enable row level security;
alter table public.bom_group_overtime enable row level security;
create policy bom_machine_groups_no_direct_access on public.bom_machine_groups for all to authenticated using (false) with check (false);
create policy bom_item_machine_groups_no_direct_access on public.bom_item_machine_groups for all to authenticated using (false) with check (false);
create policy bom_group_overtime_no_direct_access on public.bom_group_overtime for all to authenticated using (false) with check (false);

select private.lab_only_guard_table('public.bom_machine_groups');
select private.lab_only_guard_table('public.bom_item_machine_groups');
select private.lab_only_guard_table('public.bom_group_overtime');

-- 2. คอลัมน์ของตารางเฟส 2 ------------------------------------------------------------------------------------------------------
-- กลุ่มเครื่องของงาน (null = ตามค่าตั้งต้นของชิ้น) · กลุ่มต้องเป็นของโหมดและแผนกเดียวกับแถวแผน · ลบกลุ่ม = null
alter table public.bom_job_plans add column machine_group_id uuid;
alter table public.bom_job_plans add constraint bom_job_plans_machine_group_fk
  foreign key (machine_group_id, is_test, dept) references public.bom_machine_groups(id, is_test, dept) on delete set null (machine_group_id);
create index bom_job_plans_machine_group_idx on public.bom_job_plans (machine_group_id, is_test) where machine_group_id is not null;
comment on column public.bom_job_plans.machine_group_id is 'กลุ่มเครื่องที่ตั้งให้งานนี้ (null = ตามค่าตั้งต้นของชิ้นใน bom_item_machine_groups) · แก้ผ่าน app_gantt_save (machineGroup)';

-- ประวัติ: field ใหม่ 4 ค่า · แถวที่ไม่ใช่งาน (group / item_group / overtime) มีรหัสงานและใบเป็น '' และมี subject
alter table public.bom_plan_changes add column subject text check (subject is null or char_length(subject) between 1 and 120);
alter table public.bom_plan_changes drop constraint bom_plan_changes_field_check;
alter table public.bom_plan_changes drop constraint bom_plan_changes_job_no_check;
alter table public.bom_plan_changes drop constraint bom_plan_changes_order_no_check;
alter table public.bom_plan_changes add constraint bom_plan_changes_field_check
  check (field in ('order', 'start_not_before', 'urgent', 'locked', 'machine_group', 'group', 'item_group', 'overtime'));
alter table public.bom_plan_changes add constraint bom_plan_changes_job_no_check check (char_length(job_no) <= 40);
alter table public.bom_plan_changes add constraint bom_plan_changes_order_no_check check (char_length(order_no) <= 40);
alter table public.bom_plan_changes add constraint bom_plan_changes_subject_kind_check check (
  (field in ('group', 'item_group', 'overtime') and job_no = '' and order_no = '' and job_pk is null and subject is not null)
  or (field not in ('group', 'item_group', 'overtime') and char_length(job_no) >= 1 and char_length(order_no) >= 1));
comment on column public.bom_plan_changes.subject is 'สิ่งที่แก้ของแถวที่ไม่ใช่งาน: ชื่อกลุ่ม (group) · รหัสชิ้น (item_group) · "ชื่อกลุ่ม · YYYY-MM-DD" (overtime) · แถวของงาน = null';
comment on table public.bom_plan_changes is 'ประวัติการแก้แผนผลิต (field: order / start_not_before / urgent / locked / machine_group ของงาน · group / item_group / overtime ของกำลังการผลิต · ค่าเดิม → ค่าใหม่ · เหตุผล) · เพิ่มอย่างเดียว · อ่านผ่าน app_gantt_plan';

-- 3. ตารางใหม่รู้จักโหมดทดสอบ + ล้างข้อมูลทดสอบ: แทรกชื่อในนิยามที่ใช้อยู่ ------------------------------------------------------
do $$
declare
  v_def text;
  v_new text;
begin
  if not ('bom_machine_groups' = any (private.sandbox_unguarded_tables())) then
    v_def := pg_get_functiondef('private.sandbox_unguarded_tables()'::regprocedure);
    v_new := replace(v_def, '''bom_plan_changes'',', '''bom_plan_changes'',''bom_machine_groups'',''bom_item_machine_groups'',''bom_group_overtime'',');
    if v_new = v_def then
      raise exception 'แทรกตารางกำลังการผลิตใน private.sandbox_unguarded_tables() ไม่ได้ (ไม่พบ ''bom_plan_changes'', ในนิยาม)';
    end if;
    execute v_new;
  end if;
  if not (array['bom_machine_groups', 'bom_item_machine_groups', 'bom_group_overtime', 'bom_job_plans', 'bom_plan_queues', 'bom_plan_changes',
                'bom_order_requests', 'rf_part_categories', 'rf_station_standards', 'itar_requests'] <@ private.sandbox_unguarded_tables()) then
    raise exception 'private.sandbox_unguarded_tables() หลังแก้ไม่ครบ';
  end if;

  -- OT และค่าตั้งต้นของชิ้นอ้างกลุ่ม (ลบก่อนกลุ่ม) · แถวแผนอ้างกลุ่ม (on delete set null แต่ลบก่อนเพื่อไม่ให้แก้แถวที่กำลังจะลบ)
  v_def := pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure);
  if position('bom_machine_groups' in v_def) = 0 then
    v_new := replace(v_def, '''bom_plan_changes'', ''bom_job_plans'', ''bom_plan_queues'',',
      '''bom_plan_changes'', ''bom_group_overtime'', ''bom_item_machine_groups'', ''bom_job_plans'', ''bom_machine_groups'', ''bom_plan_queues'',');
    if v_new = v_def then
      raise exception 'แทรกตารางกำลังการผลิตใน public.app_sandbox_purge_bom() ไม่ได้ (ไม่พบรายชื่อ bom_plan_changes, bom_job_plans, bom_plan_queues)';
    end if;
    execute v_new;
  end if;
end $$;
revoke all on function private.sandbox_unguarded_tables() from public, anon, authenticated;
revoke all on function public.app_sandbox_purge_bom() from public, anon;
grant execute on function public.app_sandbox_purge_bom() to authenticated;

-- 4. ตัวช่วย -----------------------------------------------------------------------------------------------------------------------
-- ค่า JSON ที่เป็นสตริง uuid → uuid · อื่น ๆ (null / ไม่ใช่สตริง / รูปผิด) = null (plpgsql ไม่ถูก inline จึงไม่ cast ค่าคงที่ตอนวางแผน)
create or replace function private.gantt_json_uuid(p_value jsonb)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  if jsonb_typeof(p_value) = 'string'
     and (p_value #>> '{}') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return (p_value #>> '{}')::uuid;
  end if;
  return null;
end;
$$;
revoke all on function private.gantt_json_uuid(jsonb) from public, anon, authenticated;

-- 5. RPC กำลังการผลิต -------------------------------------------------------------------------------------------------------------
-- อ่าน: { groups [{id, dept, name, units, machineIds, active, sort}] (รวมกลุ่มที่ปิดใช้) · items [{dept, itemCode, groupId}] ·
--        overtime [{groupId, date 'YYYY-MM-DD', hours, reason}] (work_date ตั้งแต่วันนี้ตามเวลาไทย - 35 วัน) ·
--        machines [{id, code, name, dept}] (เฉพาะแผนกที่ผู้เรียกแก้ได้ · ใช้งานอยู่ ไม่ใช่แถว placeholder · ไม่มีสิทธิ์แก้ = []) · rights {pp, depts} }
--   ผู้อ่าน BOM เท่านั้น · ข้อมูลของโหมดผู้เรียก · rights ตรงกับ app_gantt_plan().rights
create or replace function public.app_gantt_capacity()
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
  v_depts text[];
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
begin
  perform private.lab_only_block();
  v_actor := private.bom_actor();
  if not coalesce(private.bom_can_read(v_actor), false) then raise exception 'BOM_FORBIDDEN'; end if;
  v_test := private.bom_test_mode();
  v_pp := coalesce(private.bom_can_plan_orders(v_actor), false);
  select coalesce(array_agg(u.dept order by u.n), '{}'::text[]) into v_depts
  from unnest(private.gantt_queue_depts()) with ordinality as u(dept, n)
  where v_pp or coalesce(private.bom_gr_is_head(v_actor, u.dept), false);

  return jsonb_build_object(
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', g.id, 'dept', g.dept, 'name', g.name, 'units', g.units, 'machineIds', to_jsonb(g.machine_ids), 'active', g.active, 'sort', g.sort)
        order by array_position(private.gantt_queue_depts(), g.dept), g.sort, g.name collate "C", g.id)
      from public.bom_machine_groups g
      where g.is_test = v_test), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('dept', m.dept, 'itemCode', m.item_code, 'groupId', m.group_id)
        order by array_position(private.gantt_queue_depts(), m.dept), m.item_code collate "C")
      from public.bom_item_machine_groups m
      where m.is_test = v_test), '[]'::jsonb),
    'overtime', coalesce((
      select jsonb_agg(jsonb_build_object('groupId', o.group_id, 'date', to_char(o.work_date, 'YYYY-MM-DD'), 'hours', trim_scale(o.hours), 'reason', o.reason)
        order by o.work_date, o.group_id)
      from public.bom_group_overtime o
      where o.is_test = v_test and o.work_date >= v_today - 35), '[]'::jsonb),
    'machines', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'code', m.code, 'name', m.name, 'dept', d.code)
        order by array_position(v_depts, d.code), m.sort_order, m.code collate "C", m.id)
      from public.machines m
      join public.departments d on d.id = m.department_id
      where m.is_active and not m.is_placeholder and d.code = any (v_depts)), '[]'::jsonb),
    'rights', jsonb_build_object('pp', v_pp, 'depts', to_jsonb(v_depts)));
end;
$$;
revoke all on function public.app_gantt_capacity() from public, anon;
grant execute on function public.app_gantt_capacity() to authenticated;

-- บันทึกกำลังการผลิต (ธุรกรรมเดียว) · คืน public.app_gantt_capacity() หลังบันทึก · ผู้บันทึกหลังสุดชนะ (ไม่มีรุ่น)
--   p_kind 'group': p_payload {id | null, dept, name, machineIds [], units, active, sort}
--     id = แก้กลุ่มเดิมของโหมดผู้เรียก (แผนกเปลี่ยนไม่ได้ · ส่ง dept ต่างจากของกลุ่ม = GANTT_INVALID) · ไม่มี id = สร้างใหม่ (ต้องมี dept)
--     name 1-80 ตัวอักษรหลังตัดช่องว่างหัวท้าย ไม่มีอักขระควบคุม · ชื่อซ้ำกับกลุ่มที่ใช้งานอยู่อื่นของแผนก (ไม่สนตัวพิมพ์) = GANTT_INVALID
--     machineIds = สตริง uuid ไม่ซ้ำ ไม่เกิน 200 · ทุกเครื่องต้องอยู่ใน public.machines ใช้งานอยู่ ไม่ใช่ placeholder และแผนก (departments.code) = dept ของกลุ่ม
--     มีเครื่อง = units เท่ากับจำนวนเครื่อง (ไม่อ่าน units ที่ส่งมา) · ไม่มีเครื่อง = units ต้องเป็นจำนวนเต็ม 1-200
--     active (ไม่ส่ง = กลุ่มใหม่เปิดใช้ / กลุ่มเดิมคงค่า) · sort จำนวนเต็ม 0-100000 (ไม่ส่ง = กลุ่มใหม่ต่อท้ายแผนก / กลุ่มเดิมคงค่า)
--     ประวัติ field 'group' · subject = ชื่อ (เปลี่ยนชื่อ = "ชื่อเดิม → ชื่อใหม่") · จาก / เป็น = "N เครื่อง" หรือ "ปิดใช้" (สร้างใหม่ จาก = null)
--   p_kind 'item_group': {dept, itemCode, groupId | null} · groupId = กลุ่มที่ใช้งานอยู่ของแผนกและโหมดเดียวกัน · null = ลบค่าตั้งต้น
--     ประวัติ field 'item_group' · subject = รหัสชิ้น · จาก / เป็น = ชื่อกลุ่ม (ตัด 40) หรือ null
--   p_kind 'overtime': {groupId, date 'YYYY-MM-DD', hours} · date ตั้งแต่วันนี้ - 7 ถึงวันนี้ + 366 (เวลาไทย)
--     hours ทีละ 0.5 · วันทำงาน ไม่เกิน 6 · วันอาทิตย์ / วันใน company_holidays ไม่เกิน 8 · 0 = ลบ · ตั้ง OT (มากกว่า 0) ได้เฉพาะกลุ่มที่ใช้งานอยู่
--     ประวัติ field 'overtime' · subject = "ชื่อกลุ่ม · YYYY-MM-DD" · จาก / เป็น = ชั่วโมง หรือ null
--   คีย์อื่นใน p_payload ไม่อ่าน · แถวประวัติของกำลังการผลิต: job_no = order_no = '' · job_pk = null
--   ลำดับตรวจ: ผู้ทำ (BOM_TEST_MODE_ONLY / AUTH_REQUIRED) -> ไม่มีสิทธิ์แก้แผนกใดเลย (BOM_FORBIDDEN) -> ชนิด / รูปของ payload / แผนก / กลุ่มที่อ้าง (GANTT_INVALID)
--     -> สิทธิ์ของแผนกนั้น (BOM_FORBIDDEN) -> เหตุผล 3-500 ตัวอักษรหลังตัดช่องว่าง (GANTT_REASON_REQUIRED) -> ค่า (GANTT_INVALID) -> ไม่มีอะไรเปลี่ยน (GANTT_NO_CHANGE)
--     (item_group / overtime: ค่าเท่าเดิม = GANTT_NO_CHANGE ก่อนตรวจว่ากลุ่มยังใช้งานอยู่)
create or replace function public.app_gantt_capacity_save(p_kind text, p_payload jsonb, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_kind text := coalesce(p_kind, '');
  v_p jsonb := p_payload;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_test boolean;
  v_pp boolean;
  v_name text;
  v_dept text;
  v_id uuid;
  v_group public.bom_machine_groups%rowtype;
  v_gname text;
  v_machines uuid[] := '{}'::uuid[];
  v_units integer;
  v_num numeric;
  v_active boolean;
  v_sort integer;
  v_old_summary text;
  v_new_summary text;
  v_subject text;
  v_item text;
  v_old_gid uuid;
  v_new_gid uuid;
  v_old_label text;
  v_new_label text;
  v_date date;
  v_hours numeric;
  v_old_hours numeric;
  v_cap numeric;
  v_off boolean;
begin
  perform private.lab_only_block();
  v_actor := private.bom_actor();
  -- 1. ต้องแก้ได้อย่างน้อยหนึ่งแผนก
  v_pp := coalesce(private.bom_can_plan_orders(v_actor), false);
  if not v_pp and not exists (select 1 from unnest(private.gantt_queue_depts()) as u(dept)
                              where coalesce(private.bom_gr_is_head(v_actor, u.dept), false)) then
    raise exception 'BOM_FORBIDDEN';
  end if;
  v_test := private.bom_test_mode();
  v_name := btrim(coalesce(v_actor.first_name, '') || ' ' || coalesce(v_actor.last_name, ''));

  -- 2. ชนิดและรูปของ payload แล้วหาแผนก (กลุ่มที่อ้างต้องเป็นของโหมดผู้เรียก)
  if v_kind not in ('group', 'item_group', 'overtime') then raise exception 'GANTT_INVALID'; end if;
  if v_p is null or jsonb_typeof(v_p) <> 'object' then raise exception 'GANTT_INVALID'; end if;
  if v_kind = 'group' then
    if coalesce(jsonb_typeof(v_p -> 'id'), 'null') <> 'null' then
      v_id := private.gantt_json_uuid(v_p -> 'id');
      if v_id is null then raise exception 'GANTT_INVALID'; end if;
      select g.* into v_group from public.bom_machine_groups g where g.id = v_id and g.is_test = v_test for update;
      if not found then raise exception 'GANTT_INVALID'; end if;
      v_dept := v_group.dept;
      if coalesce(jsonb_typeof(v_p -> 'dept'), 'null') <> 'null' and (v_p ->> 'dept') is distinct from v_dept then raise exception 'GANTT_INVALID'; end if;
    else
      if jsonb_typeof(v_p -> 'dept') is distinct from 'string' then raise exception 'GANTT_INVALID'; end if;
      v_dept := v_p ->> 'dept';
    end if;
  elsif v_kind = 'item_group' then
    if jsonb_typeof(v_p -> 'dept') is distinct from 'string' then raise exception 'GANTT_INVALID'; end if;
    v_dept := v_p ->> 'dept';
  else
    v_id := private.gantt_json_uuid(v_p -> 'groupId');
    if v_id is null then raise exception 'GANTT_INVALID'; end if;
    select g.* into v_group from public.bom_machine_groups g where g.id = v_id and g.is_test = v_test for share;
    if not found then raise exception 'GANTT_INVALID'; end if;
    v_dept := v_group.dept;
  end if;
  if not (v_dept = any (private.gantt_queue_depts())) then raise exception 'GANTT_INVALID'; end if;

  -- 3. สิทธิ์ของแผนกนั้น แล้วเหตุผล
  if not v_pp and not coalesce(private.bom_gr_is_head(v_actor, v_dept), false) then raise exception 'BOM_FORBIDDEN'; end if;
  if char_length(v_reason) < 3 or char_length(v_reason) > 500 then raise exception 'GANTT_REASON_REQUIRED'; end if;

  -- 4. ค่าและการเขียน
  if v_kind = 'group' then
    -- ชื่อ
    if jsonb_typeof(v_p -> 'name') is distinct from 'string' then raise exception 'GANTT_INVALID'; end if;
    v_gname := btrim(v_p ->> 'name');
    if char_length(v_gname) < 1 or char_length(v_gname) > 80 or v_gname ~ '[[:cntrl:]]' then raise exception 'GANTT_INVALID'; end if;
    -- เครื่องที่เลือก (ไม่ส่ง / null = ไม่เลือก)
    if coalesce(jsonb_typeof(v_p -> 'machineIds'), 'null') <> 'null' then
      if jsonb_typeof(v_p -> 'machineIds') <> 'array' then raise exception 'GANTT_INVALID'; end if;
      if jsonb_array_length(v_p -> 'machineIds') > 200 then raise exception 'GANTT_INVALID'; end if;
      if exists (select 1 from jsonb_array_elements(v_p -> 'machineIds') as e(value) where private.gantt_json_uuid(e.value) is null) then
        raise exception 'GANTT_INVALID';
      end if;
      select coalesce(array_agg(private.gantt_json_uuid(e.value) order by private.gantt_json_uuid(e.value)), '{}'::uuid[]) into v_machines
      from jsonb_array_elements(v_p -> 'machineIds') as e(value);
      if cardinality(v_machines) <> (select count(distinct u.mid) from unnest(v_machines) as u(mid)) then raise exception 'GANTT_INVALID'; end if;
      if exists (select 1 from unnest(v_machines) as u(mid)
                 where not exists (select 1 from public.machines m join public.departments d on d.id = m.department_id
                                   where m.id = u.mid and m.is_active and not m.is_placeholder and d.code = v_dept)) then
        raise exception 'GANTT_INVALID';
      end if;
    end if;
    -- จำนวนเครื่อง
    if cardinality(v_machines) > 0 then
      v_units := cardinality(v_machines);
    else
      if jsonb_typeof(v_p -> 'units') is distinct from 'number' then raise exception 'GANTT_INVALID'; end if;
      v_num := (v_p ->> 'units')::numeric;
      if v_num <> trunc(v_num) or v_num < 1 or v_num > 200 then raise exception 'GANTT_INVALID'; end if;
      v_units := v_num::integer;
    end if;
    -- ใช้งานอยู่ / ลำดับ
    if coalesce(jsonb_typeof(v_p -> 'active'), 'null') = 'null' then
      v_active := coalesce(v_group.active, true);
    elsif jsonb_typeof(v_p -> 'active') = 'boolean' then
      v_active := (v_p ->> 'active')::boolean;
    else
      raise exception 'GANTT_INVALID';
    end if;
    if coalesce(jsonb_typeof(v_p -> 'sort'), 'null') = 'null' then
      if v_id is null then
        select least(coalesce(max(g.sort), 0) + 1, 100000) into v_sort from public.bom_machine_groups g where g.is_test = v_test and g.dept = v_dept;
      else
        v_sort := v_group.sort;
      end if;
    elsif jsonb_typeof(v_p -> 'sort') = 'number' then
      v_num := (v_p ->> 'sort')::numeric;
      if v_num <> trunc(v_num) or v_num < 0 or v_num > 100000 then raise exception 'GANTT_INVALID'; end if;
      v_sort := v_num::integer;
    else
      raise exception 'GANTT_INVALID';
    end if;
    -- ชื่อไม่ซ้ำในบรรดากลุ่มที่ใช้งานอยู่ของแผนก
    if v_active and exists (select 1 from public.bom_machine_groups g
                            where g.is_test = v_test and g.dept = v_dept and g.active and lower(g.name) = lower(v_gname) and g.id is distinct from v_id) then
      raise exception 'GANTT_INVALID';
    end if;
    v_new_summary := case when v_active then v_units::text || ' เครื่อง' else 'ปิดใช้' end;

    if v_id is null then
      begin
        insert into public.bom_machine_groups (is_test, dept, name, units, machine_ids, active, sort, created_by, updated_by)
        values (v_test, v_dept, v_gname, v_units, v_machines, v_active, v_sort, v_actor.id, v_actor.id)
        returning id into v_id;
      exception when unique_violation then
        raise exception 'GANTT_INVALID';
      end;
      v_old_summary := null;
      v_subject := v_gname;
    else
      if v_group.name = v_gname and v_group.units = v_units and v_group.active = v_active and v_group.sort = v_sort
         and array(select u.mid from unnest(v_group.machine_ids) as u(mid) order by u.mid) = v_machines then
        raise exception 'GANTT_NO_CHANGE';
      end if;
      begin
        update public.bom_machine_groups g
        set name = v_gname, units = v_units, machine_ids = v_machines, active = v_active, sort = v_sort, updated_at = now(), updated_by = v_actor.id
        where g.id = v_id and g.is_test = v_test;
      exception when unique_violation then
        raise exception 'GANTT_INVALID';
      end;
      v_old_summary := case when v_group.active then v_group.units::text || ' เครื่อง' else 'ปิดใช้' end;
      v_subject := case when v_group.name = v_gname then v_gname else left(v_group.name, 58) || ' → ' || left(v_gname, 58) end;
    end if;
    insert into public.bom_plan_changes (is_test, actor, actor_name, dept, job_pk, job_no, order_no, field, old_value, new_value, reason, subject)
    values (v_test, v_actor.id, v_name, v_dept, null, '', '', 'group', v_old_summary, v_new_summary, v_reason, v_subject);

  elsif v_kind = 'item_group' then
    if jsonb_typeof(v_p -> 'itemCode') is distinct from 'string' then raise exception 'GANTT_INVALID'; end if;
    v_item := btrim(v_p ->> 'itemCode');
    if char_length(v_item) < 1 or char_length(v_item) > 60 or v_item ~ '[[:cntrl:]]' then raise exception 'GANTT_INVALID'; end if;
    if coalesce(jsonb_typeof(v_p -> 'groupId'), 'null') = 'null' then
      v_new_gid := null;
    else
      v_new_gid := private.gantt_json_uuid(v_p -> 'groupId');
      if v_new_gid is null then raise exception 'GANTT_INVALID'; end if;
    end if;
    select m.group_id into v_old_gid from public.bom_item_machine_groups m
    where m.is_test = v_test and m.dept = v_dept and m.item_code = v_item for update;
    if v_new_gid is not distinct from v_old_gid then raise exception 'GANTT_NO_CHANGE'; end if;
    if v_new_gid is not null then
      perform 1 from public.bom_machine_groups g where g.id = v_new_gid and g.is_test = v_test and g.dept = v_dept and g.active for share;
      if not found then raise exception 'GANTT_INVALID'; end if;
    end if;
    select left(g.name, 40) into v_old_label from public.bom_machine_groups g where g.id = v_old_gid and g.is_test = v_test;
    select left(g.name, 40) into v_new_label from public.bom_machine_groups g where g.id = v_new_gid and g.is_test = v_test;
    if v_new_gid is null then
      delete from public.bom_item_machine_groups m where m.is_test = v_test and m.dept = v_dept and m.item_code = v_item;
    else
      insert into public.bom_item_machine_groups (is_test, dept, item_code, group_id, updated_at, updated_by)
      values (v_test, v_dept, v_item, v_new_gid, now(), v_actor.id)
      on conflict (is_test, dept, item_code) do update
        set group_id = excluded.group_id, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
    end if;
    insert into public.bom_plan_changes (is_test, actor, actor_name, dept, job_pk, job_no, order_no, field, old_value, new_value, reason, subject)
    values (v_test, v_actor.id, v_name, v_dept, null, '', '', 'item_group', v_old_label, v_new_label, v_reason, v_item);

  else
    -- วันที่
    if jsonb_typeof(v_p -> 'date') is distinct from 'string' or (v_p ->> 'date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'GANTT_INVALID'; end if;
    begin
      v_date := (v_p ->> 'date')::date;
    exception when others then
      raise exception 'GANTT_INVALID';
    end;
    if v_date < v_today - 7 or v_date > v_today + 366 then raise exception 'GANTT_INVALID'; end if;
    -- ชั่วโมง: วันอาทิตย์ / วันหยุดบริษัท ไม่เกิน 8 · วันทำงาน ไม่เกิน 6 · ทีละ 0.5 · 0 = ลบ
    if jsonb_typeof(v_p -> 'hours') is distinct from 'number' then raise exception 'GANTT_INVALID'; end if;
    v_hours := (v_p ->> 'hours')::numeric;
    v_off := extract(isodow from v_date) = 7 or exists (select 1 from public.company_holidays h where h.holiday_date = v_date);
    v_cap := case when v_off then 8 else 6 end;
    if v_hours < 0 or v_hours > v_cap or v_hours * 2 <> trunc(v_hours * 2) then raise exception 'GANTT_INVALID'; end if;
    select o.hours into v_old_hours from public.bom_group_overtime o
    where o.is_test = v_test and o.group_id = v_id and o.work_date = v_date for update;
    if v_old_hours is null and v_hours = 0 then raise exception 'GANTT_NO_CHANGE'; end if;
    if v_old_hours is not null and v_old_hours = v_hours then raise exception 'GANTT_NO_CHANGE'; end if;
    if v_hours > 0 and not v_group.active then raise exception 'GANTT_INVALID'; end if;
    if v_hours = 0 then
      delete from public.bom_group_overtime o where o.is_test = v_test and o.group_id = v_id and o.work_date = v_date;
    else
      insert into public.bom_group_overtime (is_test, group_id, work_date, hours, reason, created_by, created_at)
      values (v_test, v_id, v_date, v_hours, v_reason, v_actor.id, now())
      on conflict (is_test, group_id, work_date) do update
        set hours = excluded.hours, reason = excluded.reason, created_by = excluded.created_by, created_at = excluded.created_at;
    end if;
    insert into public.bom_plan_changes (is_test, actor, actor_name, dept, job_pk, job_no, order_no, field, old_value, new_value, reason, subject)
    values (v_test, v_actor.id, v_name, v_dept, null, '', '', 'overtime',
            trim_scale(v_old_hours)::text, case when v_hours = 0 then null else trim_scale(v_hours)::text end, v_reason,
            left(v_group.name, 80) || ' · ' || to_char(v_date, 'YYYY-MM-DD'));
  end if;

  return public.app_gantt_capacity();
end;
$$;
revoke all on function public.app_gantt_capacity_save(text, jsonb, text) from public, anon;
grant execute on function public.app_gantt_capacity_save(text, jsonb, text) to authenticated;

-- 6. RPC แผนผลิตของเฟส 2 (replace จาก 20270114010000) ------------------------------------------------------------------------------
-- อ่านแผน: { versions {RB..PK: รุ่น}, queues {RB..PK: [job_no ของงานที่รอทำตามลำดับ (private.gantt_queue)]}, plans [...], changes [...] ใหม่สุดก่อน 500 รายการ, rights {pp, depts} }
--   ผู้อ่าน BOM เท่านั้น · queues เป็นคิวเดียวกับที่ app_gantt_save ตรวจ (หน้าเว็บวาดและสร้าง p_order จากรายการนี้)
--   เฟส 3: plans + machineGroupId (null = ตามค่าตั้งต้นของชิ้น) · changes + subject (แถวที่ไม่ใช่งาน: jobId / orderId = '')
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
          'urgent', p.urgent, 'locked', p.locked, 'machineGroupId', p.machine_group_id)
        order by j.dept collate "C", p.queue_rank nulls last, j.job_no collate "C")
      from public.bom_job_plans p
      join public.bom_jobs j on j.id = p.job_pk and j.is_test = p.is_test
      where p.is_test = v_test), '[]'::jsonb),
    'changes', coalesce((
      select jsonb_agg(jsonb_build_object(
          'at', to_char(c.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'by', c.actor_name, 'dept', c.dept,
          'jobId', c.job_no, 'orderId', c.order_no, 'field', c.field, 'from', c.old_value, 'to', c.new_value, 'reason', c.reason,
          'subject', c.subject)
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

-- บันทึกคิวของแผนก p_dept (ธุรกรรมเดียว) · คืน { version }
--   Q = private.gantt_queue(p_dept) ปัจจุบัน (คิวที่รอทำ · ส่งให้หน้าเว็บใน app_gantt_plan().queues)
--   p_order = รหัสงาน (job_no) ของ Q ทุกงานตามลำดับที่ต้องการ (ต้องตรงชุดพอดี) · p_job_id (บังคับ) = งานที่ผู้ใช้ย้ายหรือแก้ · ย้ายได้เฉพาะงานนี้ (งานอื่นต้องเรียงเหมือน Q)
--   p_patch = ค่าของงานนั้น (startNotBefore 'YYYY-MM-DD' | null · urgent bool · locked bool · machineGroup uuid ของกลุ่ม | null) · p_reason 3-500 ตัวอักษร (ตัดช่องว่างหัวท้าย)
--   machineGroup (เฟส 3): กลุ่มต้องใช้งานอยู่ โหมดเดียวกัน แผนกเดียวกับงาน (ตรวจเมื่อค่าเปลี่ยน) · null = ตามค่าตั้งต้นของชิ้น · หัวหน้าแผนกตั้งได้
--   หลังแก้: งานด่วนทุกงานต้องอยู่ก่อนงานไม่ด่วนทุกงานใน p_order · หัวหน้าแผนก: ย้ายงานที่ฝ่ายวางแผนล็อก / แก้วันเริ่ม / เปลี่ยนกลุ่มเครื่องของมันไม่ได้
--     และงานที่ล็อกอื่น ๆ ต้องอยู่ตำแหน่งเดิมใน p_order เท่ากับใน Q (ย้ายงานข้ามงานที่ล็อกจนมันเลื่อนไม่ได้ · รวมงานใหม่ที่ยังไม่มีลำดับ)
--   เขียน: queue_rank = ตำแหน่งใน p_order ของทุกงาน · ค่าใน patch · ประวัติ: แถว 'order' เดียวของ p_job_id เมื่อตำแหน่งเปลี่ยน
--     (จาก = ตำแหน่งใน Q · เป็น = ตำแหน่งใน p_order · นับในบรรดางานที่ยังไม่เริ่ม) + หนึ่งแถวต่อค่าที่ patch เปลี่ยนจริง · เลื่อนเลขอย่างเดียวไม่นับว่าเปลี่ยน
--     แถว 'machine_group': จาก / เป็น = ชื่อกลุ่ม (ตัด 40 ตัวอักษร · ไม่มี = null)
--   ลำดับตรวจ: ผู้ทำ (BOM_TEST_MODE_ONLY) -> แผนก (GANTT_INVALID) -> สิทธิ์ (BOM_FORBIDDEN) -> เหตุผล (GANTT_REASON_REQUIRED) -> รุ่น (GANTT_STALE)
--     -> ชุดงานของ p_order เทียบ Q (GANTT_STALE) -> ไม่มีรหัสงาน / รูปของ patch (GANTT_INVALID) -> หัวหน้าแผนกตั้งด่วน / ล็อก (BOM_FORBIDDEN)
--     -> งานที่แก้ไม่อยู่ใน Q (GANTT_STARTED / GANTT_INVALID) -> งานอื่นถูกย้าย (GANTT_INVALID) -> ค่าใน patch (GANTT_INVALID)
--     -> กลุ่มเครื่องที่ตั้งใหม่ไม่ใช้งาน / ต่างแผนก (GANTT_INVALID)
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
  v_has_mg boolean := false;
  v_mg uuid;
  v_cur_mg uuid;
  v_mg_old_name text;
  v_mg_new_name text;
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
    elsif v_key = 'machineGroup' then
      v_has_mg := true;
      if jsonb_typeof(v_patch -> v_key) = 'null' then
        v_mg := null;
      else
        v_mg := private.gantt_json_uuid(v_patch -> v_key);
        if v_mg is null then raise exception 'GANTT_INVALID'; end if;
      end if;
    else
      raise exception 'GANTT_INVALID';
    end if;
  end loop;
  -- เปลี่ยนจริงเท่านั้นที่นับ
  v_has_snb := v_has_snb and v_snb is distinct from v_target.start_not_before;
  v_has_urgent := v_has_urgent and v_urgent is distinct from v_target.urgent;
  v_has_locked := v_has_locked and v_locked is distinct from v_target.locked;
  -- กลุ่มเครื่องของงาน (ไม่มีแถวแผน = null) · กลุ่มใหม่ต้องใช้งานอยู่ โหมดเดียวกัน แผนกเดียวกับงาน
  select p.machine_group_id into v_cur_mg from public.bom_job_plans p where p.job_pk = v_target.job_pk and p.is_test = v_test;
  v_has_mg := v_has_mg and v_mg is distinct from v_cur_mg;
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

  -- 9. หัวหน้าแผนก: งานที่ฝ่ายวางแผนล็อกย้าย / แก้วันเริ่ม / เปลี่ยนกลุ่มเครื่องไม่ได้ · งานที่ล็อกอื่นต้องอยู่ตำแหน่งเดิม (ย้ายงานข้ามจนมันเลื่อนไม่ได้)
  if not v_pp then
    if v_target.locked and (v_new_pos <> v_old_pos or v_has_snb or v_has_mg) then raise exception 'GANTT_LOCKED'; end if;
    for v_k in 1 .. cardinality(v_q) loop
      if v_q_locked[v_k] and v_q[v_k] <> v_job_no and v_order[v_k] is distinct from v_q[v_k] then
        raise exception 'GANTT_LOCKED';
      end if;
    end loop;
  end if;

  -- 10. ต้องมีการเปลี่ยนจริง: ตำแหน่งของงานนี้ หรือค่าใน patch (เลื่อนเลขของงานอื่นอย่างเดียวไม่นับ)
  if v_new_pos = v_old_pos and not v_has_snb and not v_has_urgent and not v_has_locked and not v_has_mg then raise exception 'GANTT_NO_CHANGE'; end if;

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
  if v_has_snb or v_has_urgent or v_has_locked or v_has_mg then
    update public.bom_job_plans p
    set start_not_before = case when v_has_snb then v_snb else p.start_not_before end,
        urgent = case when v_has_urgent then v_urgent else p.urgent end,
        locked = case when v_has_locked then v_locked else p.locked end,
        machine_group_id = case when v_has_mg then v_mg else p.machine_group_id end,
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
