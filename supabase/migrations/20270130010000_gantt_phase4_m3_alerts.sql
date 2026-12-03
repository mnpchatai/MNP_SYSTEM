-- ============================================================================
-- แผนผลิต (Gantt) เฟส 4 ขั้น M3: แจ้งเตือนของแผนผลิต
-- เจ้าของตัดสิน 2026-12-03 (gantt-phase4-m3-contract)
--   เหตุการณ์ (ก) ใบสั่งผลิตจะเสร็จช้ากว่ากำหนดส่งคลัง และเมื่อกลับมาทันกำหนด · (ข) วัตถุดิบไม่พอของงานที่ยังไม่เริ่มซึ่งเริ่มตามแผนภายใน 3 วันทำงาน
--     (ค) ย้ายคิว / ตั้งหรือยกเลิกงานด่วน · (ง) กลุ่มเครื่องภาระเกิน 100% ในสัปดาห์ใดของ 4 สัปดาห์ข้างหน้า (นิยามภาระเดียวกับมุมมองกำลังการผลิต)
--   ผู้รับ: เลยกำหนด / กลับมาทัน = ฝ่ายวางแผน (แผนก PP) + ฝ่ายขาย (private.bom_can_sell) + หัวหน้าแผนกที่ทำให้ช้า (private.bom_gr_is_head)
--          วัตถุดิบไม่พอ = ฝ่ายวางแผน + หัวหน้าแผนก ST + หัวหน้าแผนกของงาน · เกินกำลัง = หัวหน้าแผนกของกลุ่มเครื่อง + ฝ่ายวางแผน
--          ย้ายคิว / งานด่วน = หัวหน้าแผนกของงาน (ไม่รวมผู้ที่กดเอง)
--          ผู้จัดการโรงงาน / ผู้ช่วยผู้จัดการโรงงาน / ผู้จัดการทั่วไป = สรุป 08:30 อย่างเดียว · ไม่ส่งถึงบัญชีที่ไม่ active / บัญชีทดสอบ (นอกโหมดทดสอบ)
--   ช่องทาง: กระดิ่ง + push ทันที (แถว notifications ที่ email_status = 'skipped' ตั้งแต่ตอนเขียน notify-email จึงไม่หยิบไปส่ง)
--            อีเมลเฉพาะสรุป 08:30 จันทร์–เสาร์ เวลาไทย ไม่รวมวันหยุดบริษัท (แถวสรุป email_status = 'pending' · push_status = 'skipped')
--   การตรวจพบ: เครื่องคำนวณอยู่ในเบราว์เซอร์ · หน้าแผนผลิตส่งชุดสถานะปัจจุบันทั้งชุดของชนิดที่คำนวณได้ครบมาที่ public.app_gantt_alerts_sync
--     ฐานข้อมูลเก็บสถานะต่อกุญแจ (ชนิด + ใบ / งาน+แหล่งวัตถุดิบ / กลุ่มเครื่อง) และแจ้งเฉพาะเมื่อสถานะเปลี่ยน (ใหม่ = แจ้ง · หายไป = ล้าง ·
--     ใบที่เลยกำหนดกลับมาทัน = แจ้ง "กลับมาทันกำหนด") · ข้อความแจ้งเตือนประกอบที่ฐานข้อมูลจากข้อมูลของฐานข้อมูลเอง (ไม่เก็บข้อความอิสระของหน้าเว็บ)
--     กันแจ้งซ้ำเมื่อสถานะกระพริบ: กุญแจเดิมที่กลับมาเป็นปัญหาภายใน 12 ชั่วโมงหลังแจ้งครั้งก่อน = เปิดสถานะเงียบ ๆ (ไม่แจ้งซ้ำ และไม่แจ้งกลับมาทันของรอบนั้น)
--     ข้อจำกัดที่เจ้าของรับแล้ว: สถานะสดเท่ากับครั้งล่าสุดที่มีคนเปิดหรือบันทึกแผนผลิต · ผู้อ่าน BOM ทุกคนเป็นผู้ส่งสถานะได้ (ฐานข้อมูลตรวจกุญแจและรูป ไม่คำนวณแผนซ้ำ)
--   ย้ายคิว / งานด่วน: trigger หลังเพิ่มแถวประวัติ public.bom_plan_changes (field 'order' / 'urgent' ที่ app_gantt_save เขียนในธุรกรรมเดียวกัน)
--     ฐานข้อมูลรู้เองว่าใครย้ายอะไร ไม่เชื่อคำบอกของหน้าเว็บ · ไม่ต้อง replace app_gantt_save · แจ้งไม่สำเร็จไม่ทำให้การบันทึกแผนล้ม
--   โหมดทดสอบ (BOM ยังเป็นโหมดทดสอบเท่านั้น · private.bom_real_open() = false): แจ้งเตือนลงตาราง public.bom_plan_alerts (is_test เท่านั้น)
--     หน้าแผนผลิตแสดงรายการของบัญชีทดสอบที่สวมอยู่ (public.app_gantt_alerts) · ไม่เขียน public.notifications ไม่มีอีเมล / push ถึงพนักงานจริง
--     ทางจริง (public.notifications) อยู่ใน private.gantt_alert_send แต่ทำงานเมื่อ private.bom_real_open() เป็น true เท่านั้น (ยังไปไม่ถึงจนเปิดใช้จริง)
--   ลิงก์: action_url '/pp/gantt' → #/pp?p=gantt (app.js notificationHref · notify-email linkFor · notify-push pushUrlFor ต้องตรงกัน)
--
-- สิ่งที่แตะ
--   ใหม่: public.bom_plan_alert_states (สถานะต่อกุญแจ) · public.bom_plan_alerts (รายการแจ้งเตือนของโหมดทดสอบ · check is_test)
--         ทั้งสองตาราง: trigger private.sandbox_row_scope · revoke anon / authenticated · RLS + policy ปิดทั้งหมด · lab_only_guard_table
--         อยู่ใน private.sandbox_unguarded_tables() (ต่อจาก 'bom_plan_baselines') และ public.app_sandbox_purge_bom() (ก่อน bom_plan_baselines)
--   ใหม่: public.app_gantt_alerts_sync(jsonb) · public.app_gantt_alerts() security definer · search_path '' · execute ให้ authenticated เท่านั้น
--   ใหม่: private.gantt_alert_people / gantt_alert_recipients / gantt_alert_message / gantt_alert_send / gantt_alert_feed / gantt_alert_on_change / gantt_alert_summary
--         security definer · search_path '' · revoke public / anon / authenticated
--   ใหม่: trigger bom_plan_changes_alert (after insert · field order / urgent) · งาน pg_cron 'gantt-alert-summary' 01:30 UTC = 08:30 เวลาไทย จันทร์–เสาร์
--   ไม่แตะ: app_gantt_save / app_gantt_plan / app_gantt_capacity / app_gantt_baseline_save / public.notifications (โครงสร้าง) / private.office_notify
--
-- ลำดับ deploy: apply migration นี้ที่ production (เมื่อผู้ใช้อนุมัติ) ก่อน merge หน้าเว็บที่เรียก app_gantt_alerts_sync / app_gantt_alerts
--   หน้าเว็บใหม่กับฐานเก่า: RPC ไม่มี = หน้าไม่ส่งสถานะ ไม่มีรายการแจ้งเตือน (ส่วนอื่นของแผนผลิตใช้ได้เหมือนเดิม)
--   Edge Functions notify-email (linkFor) และ notify-push (pushUrlFor) ต้อง deploy ใหม่เพื่อให้ลิงก์ของแจ้งเตือนจริงเปิดแผนผลิต (ก่อน deploy = หน้าการแจ้งเตือน)
--     แจ้งเตือนจริงยังไม่เกิดจนกว่า BOM เปิดใช้จริง จึง deploy หลัง merge ได้
--
-- Rollback (ยังเป็นข้อมูลทดสอบทั้งหมด): select cron.unschedule('gantt-alert-summary') · drop trigger bom_plan_changes_alert on public.bom_plan_changes ·
--   drop function public.app_gantt_alerts_sync(jsonb), public.app_gantt_alerts(), private.gantt_alert_summary(timestamptz), private.gantt_alert_on_change(),
--   private.gantt_alert_feed(uuid), private.gantt_alert_send(boolean, uuid[], text, text, text, uuid, timestamptz),
--   private.gantt_alert_message(public.bom_plan_alert_states, text), private.gantt_alert_recipients(public.bom_plan_alert_states),
--   private.gantt_alert_people(boolean, text, text) · เอา 'bom_plan_alert_states', 'bom_plan_alerts' ออกจาก private.sandbox_unguarded_tables()
--   และ public.app_sandbox_purge_bom() (แทนข้อความกลับในนิยามที่ใช้อยู่) · drop table public.bom_plan_alerts, public.bom_plan_alert_states
--   (แถว notifications ที่สร้างไปแล้วคงอยู่ในกระดิ่ง ไม่ลบ)
-- ============================================================================

-- 0. ตรวจฐานที่ migration นี้ต่อยอด ---------------------------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.bom_plan_baselines') is null or to_regprocedure('public.app_gantt_baseline_save(jsonb,text)') is null
     or to_regclass('public.bom_plan_changes') is null or to_regclass('public.bom_machine_groups') is null
     or to_regclass('public.bom_jobs') is null or to_regclass('public.bom_orders') is null
     or to_regprocedure('private.gantt_json_uuid(jsonb)') is null then
    raise exception 'ไม่พบแผนผลิตเฟส 4 M2 กรุณา apply 20270129010000_gantt_phase4_m2_baseline.sql ก่อน';
  end if;
  if to_regprocedure('private.bom_actor()') is null or to_regprocedure('private.bom_test_mode()') is null or to_regprocedure('private.bom_real_open()') is null
     or to_regprocedure('private.bom_can_read(public.employees)') is null or to_regprocedure('private.bom_can_sell(public.employees)') is null
     or to_regprocedure('private.bom_dept_of(public.employees)') is null or to_regprocedure('private.bom_gr_is_head(public.employees,text)') is null
     or to_regprocedure('private.employee_role_code(uuid)') is null or to_regprocedure('private.sandbox_persona()') is null
     or to_regprocedure('private.lab_only_block()') is null or to_regprocedure('private.lab_only_guard_table(regclass)') is null
     or to_regprocedure('private.lab_only_employee_nos()') is null then
    raise exception 'ไม่พบตัวช่วยของ BOM (bom_actor / bom_test_mode / bom_real_open / bom_can_read / bom_can_sell / bom_dept_of / bom_gr_is_head / employee_role_code / sandbox_persona / lab_only_*)';
  end if;
  if to_regprocedure('private.office_clip(text,integer)') is null or to_regprocedure('private.office_format_date(date)') is null
     or to_regprocedure('private.is_reminder_day(date)') is null or to_regprocedure('private.dispatch_pending_notification_emails()') is null then
    raise exception 'ไม่พบตัวช่วยของการแจ้งเตือน (office_clip / office_format_date / is_reminder_day / dispatch_pending_notification_emails)';
  end if;
  if (select count(*) from information_schema.columns
      where table_schema = 'public' and table_name = 'notifications' and column_name in ('kind', 'email_status', 'push_status', 'action_url')) <> 4 then
    raise exception 'public.notifications ไม่มีคอลัมน์ kind / email_status / push_status / action_url (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if to_regnamespace('cron') is null then
    raise exception 'ไม่พบ pg_cron (schema cron)';
  end if;
  if to_regclass('public.bom_plan_alert_states') is not null or to_regclass('public.bom_plan_alerts') is not null then
    raise exception 'ตารางแจ้งเตือนของแผนผลิตมีอยู่แล้ว (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if not ('bom_plan_baselines' = any (private.sandbox_unguarded_tables())) then
    raise exception 'private.sandbox_unguarded_tables() ไม่มี bom_plan_baselines (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if position('''bom_plan_baselines'', ''bom_plan_changes'',' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)) = 0 then
    raise exception 'public.app_sandbox_purge_bom() ไม่มีรายชื่อ bom_plan_baselines, bom_plan_changes (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
end $$;

-- 1. ตาราง ---------------------------------------------------------------------------------------------------------------------------
-- สถานะปัจจุบันต่อกุญแจ (หนึ่งแถวต่อ โหมด × ชนิด × subject · แถวที่หายไปแล้วคงไว้ active = false เพื่อกันแจ้งซ้ำเมื่อสถานะกระพริบ)
--   late: subject = เลขใบ (pi_no) · order_pk · depts = แผนกที่ทำให้ช้า (ที่หน้าเว็บบอก ตรวจว่าเป็นแผนกของงานในใบ) · detail {daysLate}
--   shortage: subject = job_no || '|' || source · job_pk · source part (ชิ้นส่วนซื้อ) / chemical (สารเคมี) · depts = {แผนกของงาน} · detail {plannedStart, codes}
--   overload: subject = id ของกลุ่มเครื่อง · group_pk · depts = {แผนกของกลุ่ม} · detail {week, pct, weeks}
--   notified = แจ้งตอนเริ่มสถานะรอบนี้หรือไม่ · last_notified_at = ครั้งล่าสุดที่แจ้ง (กันแจ้งซ้ำภายใน 12 ชม.)
create table public.bom_plan_alert_states (
  id uuid primary key default gen_random_uuid(),
  is_test boolean not null default false,
  kind text not null check (kind in ('late', 'shortage', 'overload')),
  subject text not null check (char_length(subject) between 1 and 80),
  source text check (source is null or source in ('part', 'chemical')),
  order_pk uuid,
  job_pk uuid,
  group_pk uuid,
  depts text[] not null default '{}'::text[] check (cardinality(depts) <= 6 and depts <@ array['ST', 'RB', 'GR', 'PT', 'BG', 'PK']::text[]),
  detail jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object'),
  active boolean not null default true,
  notified boolean not null default false,
  since timestamptz not null default now(),
  last_notified_at timestamptz,
  resolved_at timestamptz,
  updated_at timestamptz not null default now(),
  check ((kind = 'late') = (order_pk is not null) and (kind = 'shortage') = (job_pk is not null) and (kind = 'overload') = (group_pk is not null)),
  check ((kind = 'shortage') = (source is not null)),
  foreign key (order_pk, is_test) references public.bom_orders(id, is_test) on delete cascade,
  foreign key (job_pk, is_test) references public.bom_jobs(id, is_test) on delete cascade,
  foreign key (group_pk, is_test) references public.bom_machine_groups(id, is_test) on delete cascade,
  unique (is_test, kind, subject)
);
create index bom_plan_alert_states_active_idx on public.bom_plan_alert_states (is_test, kind) where active;
comment on table public.bom_plan_alert_states is 'สถานะแจ้งเตือนของแผนผลิต (ใบเลยกำหนด / วัตถุดิบไม่พอ / กลุ่มเครื่องเกินกำลัง) ต่อกุญแจ · เขียนผ่าน app_gantt_alerts_sync เท่านั้น · สรุป 08:30 อ่านจากตารางนี้';

-- รายการแจ้งเตือนของโหมดทดสอบ (สิ่งที่บัญชีทดสอบแต่ละบัญชีจะได้รับ) · โหมดจริงใช้ public.notifications ตารางนี้จึงรับเฉพาะแถวทดสอบ
create table public.bom_plan_alerts (
  id uuid primary key default gen_random_uuid(),
  is_test boolean not null default true check (is_test),
  recipient_id uuid not null references public.employees(id) on delete cascade,
  kind text not null check (kind in ('late', 'on_time', 'shortage', 'overload', 'queue', 'urgent', 'summary')),
  title text not null check (char_length(title) between 1 and 200),
  body text not null default '' check (char_length(body) <= 2000),
  created_at timestamptz not null default now()
);
create index bom_plan_alerts_recipient_idx on public.bom_plan_alerts (recipient_id, created_at desc);
comment on table public.bom_plan_alerts is 'แจ้งเตือนของแผนผลิตในโหมดทดสอบ (ไม่เข้ากระดิ่ง อีเมล push ของพนักงานจริง) · อ่านผ่าน app_gantt_alerts · ล้างด้วย app_sandbox_purge_bom';

create trigger bom_plan_alert_states_sandbox_scope before insert or update or delete on public.bom_plan_alert_states
  for each row execute function private.sandbox_row_scope();
create trigger bom_plan_alerts_sandbox_scope before insert or update or delete on public.bom_plan_alerts
  for each row execute function private.sandbox_row_scope();
revoke all on public.bom_plan_alert_states from anon, authenticated;
revoke all on public.bom_plan_alerts from anon, authenticated;
alter table public.bom_plan_alert_states enable row level security;
alter table public.bom_plan_alerts enable row level security;
create policy bom_plan_alert_states_no_direct_access on public.bom_plan_alert_states for all to authenticated using (false) with check (false);
create policy bom_plan_alerts_no_direct_access on public.bom_plan_alerts for all to authenticated using (false) with check (false);
select private.lab_only_guard_table('public.bom_plan_alert_states');
select private.lab_only_guard_table('public.bom_plan_alerts');

-- 2. ตารางใหม่รู้จักโหมดทดสอบ + ล้างข้อมูลทดสอบ: แทรกชื่อในนิยามที่ใช้อยู่ ------------------------------------------------------
do $$
declare
  v_def text;
  v_new text;
begin
  if not ('bom_plan_alerts' = any (private.sandbox_unguarded_tables())) then
    v_def := pg_get_functiondef('private.sandbox_unguarded_tables()'::regprocedure);
    v_new := replace(v_def, '''bom_plan_baselines'',', '''bom_plan_baselines'',''bom_plan_alert_states'',''bom_plan_alerts'',');
    if v_new = v_def then
      raise exception 'แทรกตารางแจ้งเตือนใน private.sandbox_unguarded_tables() ไม่ได้ (ไม่พบ ''bom_plan_baselines'', ในนิยาม)';
    end if;
    execute v_new;
  end if;
  if not (array['bom_plan_alert_states', 'bom_plan_alerts', 'bom_plan_baselines', 'bom_group_overtime', 'bom_job_plans', 'bom_plan_queues', 'bom_plan_changes',
                'bom_order_requests', 'itar_requests', 'ncr_edit_history'] <@ private.sandbox_unguarded_tables()) then
    raise exception 'private.sandbox_unguarded_tables() หลังแก้ไม่ครบ';
  end if;

  -- ลบก่อน bom_plan_baselines (และก่อน bom_jobs / bom_orders / bom_machine_groups): แถวสถานะอ้างใบ งาน และกลุ่มเครื่อง
  v_def := pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure);
  if position('bom_plan_alerts' in v_def) = 0 then
    v_new := replace(v_def, '''bom_plan_baselines'', ''bom_plan_changes'',', '''bom_plan_alerts'', ''bom_plan_alert_states'', ''bom_plan_baselines'', ''bom_plan_changes'',');
    if v_new = v_def then
      raise exception 'แทรกตารางแจ้งเตือนใน public.app_sandbox_purge_bom() ไม่ได้ (ไม่พบรายชื่อ bom_plan_baselines, bom_plan_changes)';
    end if;
    execute v_new;
  end if;
end $$;
revoke all on function private.sandbox_unguarded_tables() from public, anon, authenticated;
revoke all on function public.app_sandbox_purge_bom() from public, anon;
grant execute on function public.app_sandbox_purge_bom() to authenticated;

-- 3. ผู้รับ -------------------------------------------------------------------------------------------------------------------------------
-- p_group: pp = แผนก PP (ทุกบทบาท · ไม่ใช่ผู้จัดการโรงงาน / ผู้จัดการทั่วไปทุกคน) · sa = ฝ่ายขาย (private.bom_can_sell)
--          head = หัวหน้าแผนก p_dept (private.bom_gr_is_head: ผู้จัดการแผนก / ผู้ช่วยผู้จัดการแผนก) · top = ผู้จัดการโรงงาน / ผู้ช่วย / ผู้จัดการทั่วไป (สรุป 08:30 เท่านั้น)
-- p_test = true: บัญชีทดสอบ (persona · is_test ที่ไม่ถูกลบ · persona เป็น inactive อยู่แล้ว) · false: พนักงานจริงที่ active ไม่ถูกลบ ไม่ใช่บัญชีทดสอบ
--   ผูกบัญชีล็อกอินแล้ว และไม่ใช่บัญชี lab-only (เท่ากับที่ private.office_notify ตรวจ)
create or replace function private.gantt_alert_people(p_test boolean, p_group text, p_dept text default null)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(e.id order by e.id), '{}'::uuid[])
  from public.employees e
  where e.deleted_at is null
    and case when p_test then e.is_test
             else e.is_active and not e.is_test and e.auth_user_id is not null
                  and upper(e.employee_no) <> all (private.lab_only_employee_nos()) end
    and case p_group
          when 'pp' then coalesce(private.bom_dept_of(e) = 'PP', false)
          when 'sa' then coalesce(private.bom_can_sell(e), false)
          when 'head' then coalesce(private.bom_gr_is_head(e, p_dept), false)
          when 'top' then coalesce(private.employee_role_code(e.id) in ('factory_manager', 'assistant_factory_manager', 'general_manager'), false)
          else false end
$$;
revoke all on function private.gantt_alert_people(boolean, text, text) from public, anon, authenticated;

-- ผู้รับแจ้งเตือนทันทีของสถานะหนึ่งแถว (กติกาเจ้าของข้อ 2 · ไม่ซ้ำ)
create or replace function private.gantt_alert_recipients(p_state public.bom_plan_alert_states)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct u.id), '{}'::uuid[])
  from (
    select unnest(private.gantt_alert_people(p_state.is_test, 'pp')) as id
    union all
    select unnest(private.gantt_alert_people(p_state.is_test, 'sa')) where p_state.kind = 'late'
    union all
    select unnest(private.gantt_alert_people(p_state.is_test, 'head', 'ST')) where p_state.kind = 'shortage'
    union all
    select unnest(private.gantt_alert_people(p_state.is_test, 'head', d.dept)) from unnest(p_state.depts) as d(dept)
  ) u
  where u.id is not null
$$;
revoke all on function private.gantt_alert_recipients(public.bom_plan_alert_states) from public, anon, authenticated;

-- 4. ข้อความ (ประกอบจากข้อมูลของฐานข้อมูล: เลขใบ กำหนดส่ง รหัสงาน ชื่อกลุ่มเครื่อง · ตัวเลขใน detail ตรวจรูปแล้วตอนรับ) ---------------
-- p_event: late / on_time / shortage / overload · คืน {หัวข้อ, เนื้อความ}
create or replace function private.gantt_alert_message(p_state public.bom_plan_alert_states, p_event text)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_pi text;
  v_due text;
  v_job_no text;
  v_dept text;
  v_name text;
  v_start timestamptz := case when p_state.detail ? 'plannedStart' then (p_state.detail ->> 'plannedStart')::timestamptz end;
  v_depts text := array_to_string(p_state.depts, ', ');
begin
  if p_event in ('late', 'on_time') then
    select o.pi_no, private.office_format_date((to_timestamp(o.wh_due / 1000.0) at time zone 'Asia/Bangkok')::date)
      into v_pi, v_due
    from public.bom_orders o where o.id = p_state.order_pk and o.is_test = p_state.is_test;
    v_pi := coalesce(v_pi, p_state.subject);
    if p_event = 'late' then
      return array[
        'ใบสั่งผลิต ' || v_pi || ' จะเสร็จช้ากว่ากำหนดส่งคลัง',
        'คาดว่าเสร็จช้ากว่ากำหนดส่งคลัง (' || coalesce(v_due, '—') || ') ' || coalesce(p_state.detail ->> 'daysLate', '—') || ' วัน'
          || case when v_depts <> '' then ' · แผนกที่ทำให้ช้า: ' || v_depts else '' end];
    end if;
    return array['ใบสั่งผลิต ' || v_pi || ' กลับมาทันกำหนดส่งคลัง', 'แผนล่าสุดคาดว่าเสร็จทันกำหนดส่งคลัง (' || coalesce(v_due, '—') || ')'];
  end if;
  if p_event = 'shortage' then
    select j.job_no, j.dept, o.pi_no into v_job_no, v_dept, v_pi
    from public.bom_jobs j join public.bom_orders o on o.id = j.order_pk and o.is_test = j.is_test
    where j.id = p_state.job_pk and j.is_test = p_state.is_test;
    return array[
      'วัตถุดิบไม่พอสำหรับงาน ' || coalesce(v_job_no, split_part(p_state.subject, '|', 1)) || ' (' || coalesce(v_dept, v_depts) || ')',
      case p_state.source when 'part' then 'ชิ้นส่วนซื้อ' else 'สารเคมี' end || ' ไม่พอ ' || coalesce(p_state.detail ->> 'codes', '—') || ' รายการ'
        || ' · ใบสั่งผลิต ' || coalesce(v_pi, '—')
        || coalesce(' · เริ่มตามแผน ' || private.office_format_date((v_start at time zone 'Asia/Bangkok')::date)
                    || to_char(v_start at time zone 'Asia/Bangkok', ' HH24:MI') || ' น.', '')];
  end if;
  if p_event = 'overload' then
    select g.name, g.dept into v_name, v_dept from public.bom_machine_groups g where g.id = p_state.group_pk and g.is_test = p_state.is_test;
    return array[
      'กลุ่มเครื่อง ' || coalesce(v_name, '—') || ' (' || coalesce(v_dept, v_depts) || ') ภาระเกินกำลัง',
      'ภาระสูงสุด ' || coalesce(p_state.detail ->> 'pct', '—') || '% ในสัปดาห์ที่เริ่ม '
        || coalesce(private.office_format_date((p_state.detail ->> 'week')::date), '—')
        || ' · เกิน 100% ' || coalesce(p_state.detail ->> 'weeks', '—') || ' จาก 4 สัปดาห์ข้างหน้า'];
  end if;
  return null;
end;
$$;
revoke all on function private.gantt_alert_message(public.bom_plan_alert_states, text) from public, anon, authenticated;

-- 5. ส่ง: โหมดทดสอบ = public.bom_plan_alerts · โหมดจริง = public.notifications (เมื่อ BOM เปิดใช้จริงเท่านั้น) · คืนจำนวนแถวที่เขียน ------------
-- p_kind: late / on_time / shortage / overload / queue / urgent = ทันที (กระดิ่ง + push · email_status 'skipped' notify-email จึงไม่ส่ง)
--         summary = สรุป 08:30 (กระดิ่ง + อีเมล · push_status 'skipped')
-- ไม่ส่งถึง p_exclude (ผู้ที่กดเอง) · ผู้รับซ้ำในชุดเดียวได้แถวเดียว · แถวจริงหนึ่งแถวล้มไม่ทำให้ธุรกรรมของผู้เรียกล้ม (แบบ private.office_notify)
create or replace function private.gantt_alert_send(p_test boolean, p_recipients uuid[], p_kind text, p_title text, p_body text,
                                                    p_exclude uuid default null, p_at timestamptz default now())
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_n integer := 0;
  v_title text := left(btrim(coalesce(p_title, '')), 200);
  v_body text := left(btrim(coalesce(p_body, '')), 1500);
  v_summary boolean := p_kind = 'summary';
begin
  if v_title = '' then return 0; end if;
  if v_body = '' then v_body := v_title; end if;
  for v_id in select distinct u.id from unnest(coalesce(p_recipients, '{}'::uuid[])) as u(id) where u.id is not null and u.id is distinct from p_exclude loop
    if p_test then
      -- โหมดทดสอบ: รายการในหน้าแผนผลิตของบัญชีทดสอบเท่านั้น
      insert into public.bom_plan_alerts (is_test, recipient_id, kind, title, body, created_at) values (true, v_id, p_kind, v_title, v_body, p_at);
      v_n := v_n + 1;
    elsif private.bom_real_open() and (auth.uid() is null or (private.sandbox_persona()).id is null) then
      -- โหมดจริง (หลังเปิดใช้ BOM จริง): คิวกลางของการแจ้งเตือน · ลิงก์ /pp/gantt = หน้าแผนผลิต
      begin
        insert into public.notifications (recipient_id, title, body, action_url, kind, email_status, push_status, created_at)
        values (v_id, v_title, v_body, '/pp/gantt', 'event',
                case when v_summary then 'pending' else 'skipped' end, case when v_summary then 'skipped' else 'pending' end, p_at);
        v_n := v_n + 1;
      exception when others then
        raise warning 'gantt_alert_send: ส่งแจ้งเตือนถึง % ไม่สำเร็จ: % [%]', v_id, sqlerrm, sqlstate;
      end;
    end if;
    -- นอกจากนี้ (โหมดจริงก่อนเปิดใช้): ไม่ส่งอะไรเลย
  end loop;
  return v_n;
end;
$$;
revoke all on function private.gantt_alert_send(boolean, uuid[], text, text, text, uuid, timestamptz) from public, anon, authenticated;

-- รายการของผู้รับหนึ่งคน (โหมดทดสอบ): ใหม่สุดก่อน 30 รายการ · [{at (ISO UTC), kind, title, body}]
create or replace function private.gantt_alert_feed(p_recipient uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'at', to_char(a.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'kind', a.kind, 'title', a.title, 'body', a.body)
    order by a.created_at desc, a.id), '[]'::jsonb)
  from (select * from public.bom_plan_alerts b where b.is_test and b.recipient_id = p_recipient order by b.created_at desc, b.id limit 30) a
$$;
revoke all on function private.gantt_alert_feed(uuid) from public, anon, authenticated;

-- 6. RPC ส่งสถานะปัจจุบัน -------------------------------------------------------------------------------------------------------------
-- p_state = { late?, shortage?, overload? } · คีย์ที่ไม่ส่ง / null = ชนิดนั้นไม่ได้คำนวณ (ไม่แตะสถานะของชนิดนั้น) · คีย์อื่น = GANTT_INVALID · ไม่เกิน 1 MB
--   late = [{ order: เลขใบ, daysLate: จำนวนเต็ม 1–3650, depts?: [แผนกที่ทำให้ช้า ≤ 6 ไม่ซ้ำ] }] ≤ 2000 · ใบต้องปล่อยผลิต / กำลังผลิต ในโหมดผู้เรียก (GANTT_STALE)
--     แผนกต้องเป็นแผนกของงานที่ไม่ยกเลิกในใบนั้น (ST RB GR PT BG PK · GANTT_INVALID)
--   shortage = { sources: ['part' | 'chemical' ≥ 1 ไม่ซ้ำ], items: [{ job: job_no, source (หนึ่งใน sources), plannedStart: ISO มีเขตเวลา, codes: จำนวนเต็ม 1–500 }] ≤ 5000 }
--     งานต้องรอคิว (queued) ของใบที่ปล่อยผลิต / กำลังผลิต (GANTT_STALE) · plannedStart ภายใน 30 วันก่อน – 10 วันหลังตอนนี้ (GANTT_INVALID)
--     sources = แหล่งที่หน้าคำนวณได้ครบ: สถานะวัตถุดิบไม่พอของแหล่งอื่นไม่ถูกแตะ
--   overload = [{ group: uuid, week: 'YYYY-MM-DD' วันจันทร์ของสัปดาห์นี้ถึง +3 สัปดาห์ (เวลาไทย), pct: > 100 ถึง 100000, weeks: จำนวนเต็ม 1–4 }] ≤ 500
--     กลุ่มต้องใช้งานอยู่ ในโหมดผู้เรียก (GANTT_STALE)
--   กุญแจซ้ำในชุด = GANTT_INVALID · ตรวจทั้งชุดก่อนเขียน (ข้อผิดพลาดใด = ไม่มีอะไรถูกเขียน) · ทีละโหมด (advisory lock)
-- ผลต่อกุญแจ: ใหม่ = แจ้งผู้รับ (เว้นแจ้งไปแล้วภายใน 12 ชม.) · ยังเป็นอยู่ = แก้ detail เงียบ ๆ · หายไปจากชนิดที่ส่งมา = ล้าง
--   ใบที่เลยกำหนดแล้วหายไปขณะใบยังปล่อยผลิต / กำลังผลิต และรอบนั้นแจ้งไปแล้ว = แจ้ง "กลับมาทันกำหนด" ผู้รับชุดเดิม
-- ผู้เรียก: ผู้อ่าน BOM (private.bom_can_read) · ฝ่ายขายอย่างเดียวอ่านกำลังการผลิตไม่ได้ จึงคำนวณแผนครบไม่ได้ (BOM_FORBIDDEN)
-- คืน { notified: จำนวนแถวแจ้งเตือนที่เขียน, resolved: จำนวนสถานะที่ล้าง, alerts: รายการของผู้เรียก (โหมดทดสอบ) หรือ [] }
create or replace function public.app_gantt_alerts_sync(p_state jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_test boolean;
  v_kinds text[] := '{}'::text[];
  v_sources text[] := '{}'::text[];
  v_keys text[] := '{}'::text[];
  v_rows jsonb := '[]'::jsonb;
  v_item jsonb;
  v_part jsonb;
  v_subject text;
  v_num numeric;
  v_codes numeric;
  v_depts text[];
  v_allowed text[];
  v_pk uuid;
  v_dept text;
  v_status text;
  v_text text;
  v_at timestamptz;
  v_week date;
  v_monday date := (now() at time zone 'Asia/Bangkok')::date - (extract(isodow from (now() at time zone 'Asia/Bangkok')::date)::integer - 1);
  v_row public.bom_plan_alert_states%rowtype;
  v_found boolean;
  v_notify boolean;
  v_msg text[];
  v_notified integer := 0;
  v_resolved integer := 0;
  v_iso constant text := '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,6})?)?(Z|[+-][0-9]{2}:[0-9]{2})$';
  v_job_depts constant text[] := array['ST', 'RB', 'GR', 'PT', 'BG', 'PK'];
begin
  perform private.lab_only_block();
  v_actor := private.bom_actor();
  -- 1. ผู้เรียก: ผู้อ่าน BOM
  if not coalesce(private.bom_can_read(v_actor), false) then raise exception 'BOM_FORBIDDEN'; end if;
  -- 2. รูปของคำขอ
  if p_state is null or jsonb_typeof(p_state) <> 'object' or octet_length(p_state::text) > 1000000
     or exists (select 1 from jsonb_object_keys(p_state) as k(key) where k.key not in ('late', 'shortage', 'overload')) then
    raise exception 'GANTT_INVALID';
  end if;
  v_test := private.bom_test_mode();

  -- 3. ตรวจทั้งชุด (ยังไม่เขียนอะไร) → v_rows = แถวที่ปรับรูปแล้ว
  -- 3.1 ใบที่เลยกำหนด
  v_part := p_state -> 'late';
  if v_part is not null and jsonb_typeof(v_part) <> 'null' then
    if jsonb_typeof(v_part) <> 'array' or jsonb_array_length(v_part) > 2000 then raise exception 'GANTT_INVALID'; end if;
    v_kinds := v_kinds || 'late'::text;
    for v_item in select e.value from jsonb_array_elements(v_part) as e(value) loop
      if jsonb_typeof(v_item) <> 'object' or jsonb_typeof(v_item -> 'order') is distinct from 'string' or jsonb_typeof(v_item -> 'daysLate') is distinct from 'number'
         or (v_item ? 'depts' and jsonb_typeof(v_item -> 'depts') not in ('array', 'null')) then
        raise exception 'GANTT_INVALID';
      end if;
      v_subject := btrim(v_item ->> 'order');
      v_num := (v_item ->> 'daysLate')::numeric;
      if char_length(v_subject) < 1 or char_length(v_subject) > 40 or ('late|' || v_subject) = any (v_keys)
         or v_num <> trunc(v_num) or v_num < 1 or v_num > 3650 then
        raise exception 'GANTT_INVALID';
      end if;
      if exists (select 1 from jsonb_array_elements(coalesce(nullif(v_item -> 'depts', 'null'::jsonb), '[]'::jsonb)) as d(value) where jsonb_typeof(d.value) <> 'string') then
        raise exception 'GANTT_INVALID';
      end if;
      select coalesce(array_agg(d.value order by d.n), '{}'::text[]) into v_depts
      from jsonb_array_elements_text(coalesce(nullif(v_item -> 'depts', 'null'::jsonb), '[]'::jsonb)) with ordinality as d(value, n);
      if cardinality(v_depts) > 6 or cardinality(v_depts) <> (select count(distinct u.dept) from unnest(v_depts) as u(dept)) then raise exception 'GANTT_INVALID'; end if;
      select o.id into v_pk from public.bom_orders o
      where o.is_test = v_test and o.pi_no = v_subject and o.status in ('released', 'in_progress');
      if not found then raise exception 'GANTT_STALE'; end if;
      select coalesce(array_agg(distinct j.dept), '{}'::text[]) into v_allowed
      from public.bom_jobs j where j.order_pk = v_pk and j.is_test = v_test and j.status <> 'cancelled' and j.dept = any (v_job_depts);
      if not (v_depts <@ v_allowed) then raise exception 'GANTT_INVALID'; end if;
      v_keys := v_keys || ('late|' || v_subject);
      v_rows := v_rows || jsonb_build_array(jsonb_build_object('kind', 'late', 'subject', v_subject, 'order_pk', v_pk, 'depts', to_jsonb(v_depts),
                                                               'detail', jsonb_build_object('daysLate', v_num::integer)));
    end loop;
  end if;

  -- 3.2 วัตถุดิบไม่พอ
  v_part := p_state -> 'shortage';
  if v_part is not null and jsonb_typeof(v_part) <> 'null' then
    if jsonb_typeof(v_part) <> 'object' or jsonb_typeof(v_part -> 'sources') is distinct from 'array' or jsonb_typeof(v_part -> 'items') is distinct from 'array'
       or jsonb_array_length(v_part -> 'items') > 5000 or jsonb_array_length(v_part -> 'sources') < 1 or jsonb_array_length(v_part -> 'sources') > 2
       or exists (select 1 from jsonb_array_elements(v_part -> 'sources') as s(value)
                  where jsonb_typeof(s.value) <> 'string' or (s.value #>> '{}') not in ('part', 'chemical')) then
      raise exception 'GANTT_INVALID';
    end if;
    select array_agg(distinct s.value) into v_sources from jsonb_array_elements_text(v_part -> 'sources') as s(value);
    if cardinality(v_sources) <> jsonb_array_length(v_part -> 'sources') then raise exception 'GANTT_INVALID'; end if;
    v_kinds := v_kinds || 'shortage'::text;
    for v_item in select e.value from jsonb_array_elements(v_part -> 'items') as e(value) loop
      if jsonb_typeof(v_item) <> 'object' or jsonb_typeof(v_item -> 'job') is distinct from 'string' or jsonb_typeof(v_item -> 'source') is distinct from 'string'
         or jsonb_typeof(v_item -> 'plannedStart') is distinct from 'string' or jsonb_typeof(v_item -> 'codes') is distinct from 'number' then
        raise exception 'GANTT_INVALID';
      end if;
      v_text := v_item ->> 'source';
      v_subject := btrim(v_item ->> 'job');
      v_codes := (v_item ->> 'codes')::numeric;
      if not (v_text = any (v_sources)) or char_length(v_subject) < 1 or char_length(v_subject) > 40 or ('shortage|' || v_subject || '|' || v_text) = any (v_keys)
         or v_codes <> trunc(v_codes) or v_codes < 1 or v_codes > 500 or (v_item ->> 'plannedStart') !~ v_iso then
        raise exception 'GANTT_INVALID';
      end if;
      begin
        v_at := (v_item ->> 'plannedStart')::timestamptz;
      exception when others then
        raise exception 'GANTT_INVALID';
      end;
      if v_at < now() - interval '30 days' or v_at > now() + interval '10 days' then raise exception 'GANTT_INVALID'; end if;
      select j.id, j.dept, j.status into v_pk, v_dept, v_status
      from public.bom_jobs j join public.bom_orders o on o.id = j.order_pk and o.is_test = j.is_test
      where j.is_test = v_test and j.job_no = v_subject and o.status in ('released', 'in_progress');
      if not found or v_status <> 'queued' then raise exception 'GANTT_STALE'; end if;
      if not (v_dept = any (v_job_depts)) then raise exception 'GANTT_INVALID'; end if;
      v_keys := v_keys || ('shortage|' || v_subject || '|' || v_text);
      v_rows := v_rows || jsonb_build_array(jsonb_build_object('kind', 'shortage', 'subject', v_subject || '|' || v_text, 'source', v_text, 'job_pk', v_pk,
                                                               'depts', jsonb_build_array(v_dept),
                                                               'detail', jsonb_build_object('plannedStart', to_char(v_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                                                                                            'codes', v_codes::integer)));
    end loop;
  end if;

  -- 3.3 กลุ่มเครื่องเกินกำลัง
  v_part := p_state -> 'overload';
  if v_part is not null and jsonb_typeof(v_part) <> 'null' then
    if jsonb_typeof(v_part) <> 'array' or jsonb_array_length(v_part) > 500 then raise exception 'GANTT_INVALID'; end if;
    v_kinds := v_kinds || 'overload'::text;
    for v_item in select e.value from jsonb_array_elements(v_part) as e(value) loop
      if jsonb_typeof(v_item) <> 'object' or jsonb_typeof(v_item -> 'week') is distinct from 'string' or jsonb_typeof(v_item -> 'pct') is distinct from 'number'
         or jsonb_typeof(v_item -> 'weeks') is distinct from 'number' then
        raise exception 'GANTT_INVALID';
      end if;
      v_pk := private.gantt_json_uuid(v_item -> 'group');
      v_num := (v_item ->> 'pct')::numeric;
      v_codes := (v_item ->> 'weeks')::numeric;
      if v_pk is null or ('overload|' || v_pk::text) = any (v_keys) or (v_item ->> 'week') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
         or v_num <= 100 or v_num > 100000 or v_codes <> trunc(v_codes) or v_codes < 1 or v_codes > 4 then
        raise exception 'GANTT_INVALID';
      end if;
      begin
        v_week := (v_item ->> 'week')::date;
      exception when others then
        raise exception 'GANTT_INVALID';
      end;
      if extract(isodow from v_week) <> 1 or v_week < v_monday or v_week > v_monday + 21 then raise exception 'GANTT_INVALID'; end if;
      select g.dept into v_dept from public.bom_machine_groups g where g.id = v_pk and g.is_test = v_test and g.active;
      if not found then raise exception 'GANTT_STALE'; end if;
      v_keys := v_keys || ('overload|' || v_pk::text);
      v_rows := v_rows || jsonb_build_array(jsonb_build_object('kind', 'overload', 'subject', v_pk::text, 'group_pk', v_pk, 'depts', jsonb_build_array(v_dept),
                                                               'detail', jsonb_build_object('week', to_char(v_week, 'YYYY-MM-DD'), 'pct', round(v_num, 1),
                                                                                            'weeks', v_codes::integer)));
    end loop;
  end if;

  -- 4. เขียน: ทีละโหมด (สองหน้าที่ส่งพร้อมกันไม่แจ้งซ้ำ)
  perform pg_advisory_xact_lock(hashtext('public.app_gantt_alerts_sync'), case when v_test then 1 else 0 end);
  for v_item in select e.value from jsonb_array_elements(v_rows) as e(value) loop
    select * into v_row from public.bom_plan_alert_states s
    where s.is_test = v_test and s.kind = v_item ->> 'kind' and s.subject = v_item ->> 'subject' for update;
    v_found := found;
    select coalesce(array_agg(d.value), '{}'::text[]) into v_depts from jsonb_array_elements_text(v_item -> 'depts') as d(value);
    if v_found and v_row.active then
      -- ยังเป็นอยู่: ปรับรายละเอียดเงียบ ๆ (ค่าเดิม = ไม่เขียน)
      if v_row.depts is distinct from v_depts or v_row.detail is distinct from v_item -> 'detail' then
        update public.bom_plan_alert_states s
        set depts = v_depts, detail = v_item -> 'detail', updated_at = now()
        where s.id = v_row.id;
      end if;
      continue;
    end if;
    v_notify := not v_found or v_row.last_notified_at is null or v_row.last_notified_at < now() - interval '12 hours';
    if v_found then
      update public.bom_plan_alert_states s
      set active = true, notified = v_notify, since = now(), resolved_at = null, depts = v_depts, detail = v_item -> 'detail',
          last_notified_at = case when v_notify then now() else s.last_notified_at end, updated_at = now()
      where s.id = v_row.id
      returning * into v_row;
    else
      insert into public.bom_plan_alert_states (is_test, kind, subject, source, order_pk, job_pk, group_pk, depts, detail, active, notified, since, last_notified_at, updated_at)
      values (v_test, v_item ->> 'kind', v_item ->> 'subject', v_item ->> 'source', (v_item ->> 'order_pk')::uuid, (v_item ->> 'job_pk')::uuid, (v_item ->> 'group_pk')::uuid,
              v_depts, v_item -> 'detail', true, v_notify, now(), case when v_notify then now() end, now())
      returning * into v_row;
    end if;
    if v_notify then
      v_msg := private.gantt_alert_message(v_row, v_row.kind);
      v_notified := v_notified + private.gantt_alert_send(v_test, private.gantt_alert_recipients(v_row), v_row.kind, v_msg[1], v_msg[2]);
    end if;
  end loop;

  -- 5. ล้างสถานะของชนิดที่ส่งมาซึ่งไม่อยู่ในชุดแล้ว (วัตถุดิบไม่พอ: เฉพาะแหล่งที่ส่งมา)
  for v_row in
    select s.* from public.bom_plan_alert_states s
    where s.is_test = v_test and s.active and s.kind = any (v_kinds) and (s.kind <> 'shortage' or s.source = any (v_sources))
      and not ((s.kind || '|' || s.subject) = any (v_keys))
    order by s.kind, s.subject
    for update
  loop
    update public.bom_plan_alert_states s set active = false, resolved_at = now(), updated_at = now() where s.id = v_row.id;
    v_resolved := v_resolved + 1;
    -- กลับมาทันกำหนด: เฉพาะใบที่ยังปล่อยผลิต / กำลังผลิต (ใบที่ปิด / ยกเลิกแล้วไม่ใช่ "ทันกำหนด") และรอบนี้แจ้งเลยกำหนดไปแล้ว
    if v_row.kind = 'late' and v_row.notified
       and exists (select 1 from public.bom_orders o where o.id = v_row.order_pk and o.is_test = v_test and o.status in ('released', 'in_progress')) then
      v_msg := private.gantt_alert_message(v_row, 'on_time');
      v_notified := v_notified + private.gantt_alert_send(v_test, private.gantt_alert_recipients(v_row), 'on_time', v_msg[1], v_msg[2]);
      -- นับเป็นการแจ้งล่าสุด: ใบกลับไปเลยกำหนดภายใน 12 ชม. = เก็บสถานะเงียบ ๆ (ไม่สลับ เลยกำหนด / ทันกำหนด ไปมา)
      update public.bom_plan_alert_states s set last_notified_at = now() where s.id = v_row.id;
    end if;
  end loop;

  return jsonb_build_object('notified', v_notified, 'resolved', v_resolved,
                            'alerts', case when v_test then private.gantt_alert_feed(v_actor.id) else '[]'::jsonb end);
end;
$$;
revoke all on function public.app_gantt_alerts_sync(jsonb) from public, anon;
grant execute on function public.app_gantt_alerts_sync(jsonb) to authenticated;

-- 7. RPC อ่านรายการแจ้งเตือนของผู้เรียก -----------------------------------------------------------------------------------------------
-- { test: โหมดทดสอบหรือไม่, alerts: [{at, kind, title, body}] ใหม่สุดก่อน 30 รายการ } · โหมดจริง alerts = [] (แจ้งเตือนจริงอยู่ในกระดิ่ง)
-- ผู้อ่านแผน: ผู้อ่าน BOM หรือฝ่ายขาย (ฝ่ายขายเป็นผู้รับแจ้งเตือนใบเลยกำหนด)
create or replace function public.app_gantt_alerts()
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
  return jsonb_build_object('test', v_test, 'alerts', case when v_test then private.gantt_alert_feed(v_actor.id) else '[]'::jsonb end);
end;
$$;
revoke all on function public.app_gantt_alerts() from public, anon;
grant execute on function public.app_gantt_alerts() to authenticated;

-- 8. ย้ายคิว / งานด่วน: หลังเพิ่มแถวประวัติของ app_gantt_save ---------------------------------------------------------------------
-- 'order' = งานนี้ถูกย้ายในคิวที่รอทำ (ลำดับเดิม → ใหม่) · 'urgent' = ตั้ง / ยกเลิกงานด่วน (ฝ่ายวางแผนเท่านั้นตาม app_gantt_save)
-- ผู้รับ = หัวหน้าแผนกของงาน ยกเว้นผู้ที่กดเอง · ข้อความจากแถวประวัติที่ฐานข้อมูลเขียนเอง (ชื่อผู้ทำ ลำดับ เหตุผลย่อ 120 ตัวอักษร)
-- ล้มอย่างไร = warning เท่านั้น (การบันทึกแผนต้องไม่ล้มเพราะแจ้งเตือน)
create or replace function private.gantt_alert_on_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
  v_body text;
  v_who text := coalesce(nullif(btrim(new.actor_name), ''), 'ผู้วางแผน');
begin
  if new.field not in ('order', 'urgent') or new.job_no is null then return null; end if;
  -- แถวจริงมีได้เมื่อ BOM เปิดใช้จริงแล้วเท่านั้น (ตรวจซ้ำให้ชัด)
  if not new.is_test and not private.bom_real_open() then return null; end if;
  begin
    if new.field = 'order' then
      v_title := 'มีการย้ายคิวงาน ' || new.job_no || ' (' || new.dept || ')';
      v_body := v_who || ' ย้ายจากลำดับที่ ' || coalesce(new.old_value, '—') || ' เป็นลำดับที่ ' || coalesce(new.new_value, '—')
                || ' ของงานที่รอทำ · ใบสั่งผลิต ' || coalesce(new.order_no, '—');
    else
      v_title := 'งาน ' || new.job_no || ' (' || new.dept || ') ' || case when new.new_value = 'true' then 'ถูกตั้งเป็นงานด่วน' else 'ถูกยกเลิกงานด่วน' end;
      v_body := 'โดย ' || v_who || ' · ใบสั่งผลิต ' || coalesce(new.order_no, '—');
    end if;
    if nullif(btrim(coalesce(new.reason, '')), '') is not null then
      v_body := v_body || ' · เหตุผล: ' || private.office_clip(new.reason, 120);
    end if;
    perform private.gantt_alert_send(new.is_test, private.gantt_alert_people(new.is_test, 'head', new.dept),
                                     case when new.field = 'order' then 'queue' else 'urgent' end, v_title, v_body, new.actor);
  exception when others then
    raise warning 'gantt_alert_on_change: แจ้งเตือนการแก้แผนไม่สำเร็จ: % [%]', sqlerrm, sqlstate;
  end;
  return null;
end;
$$;
revoke all on function private.gantt_alert_on_change() from public, anon, authenticated;
create trigger bom_plan_changes_alert after insert on public.bom_plan_changes
  for each row when (new.field in ('order', 'urgent')) execute function private.gantt_alert_on_change();

-- 9. สรุป 08:30 (จันทร์–เสาร์ ไม่รวมวันหยุดบริษัท · หนึ่งฉบับต่อคนต่อวัน) จากสถานะที่เก็บไว้ ------------------------------------------
-- ผู้รับ: ฝ่ายวางแผน + ผู้จัดการโรงงาน / ผู้ช่วย / ผู้จัดการทั่วไป = ทุกสถานะ · ฝ่ายขาย = ใบเลยกำหนด
--   หัวหน้าแผนก D = ใบที่ D ทำให้ช้า · วัตถุดิบไม่พอของงานแผนก D (หัวหน้า ST = ทุกงาน) · กลุ่มเครื่องของแผนก D · ไม่มีอะไรค้าง = ไม่ส่ง
-- โหมดทดสอบ = แถว summary ใน public.bom_plan_alerts ของบัญชีทดสอบ (ไม่มีอีเมล) · โหมดจริง = public.notifications (อีเมล + กระดิ่ง) เมื่อ BOM เปิดใช้จริงเท่านั้น
-- p_now = เวลาของรอบ (pg_cron ใช้ now()) · คืนจำนวนสรุปที่ส่ง
create or replace function private.gantt_alert_summary(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := (p_now at time zone 'Asia/Bangkok')::date;
  v_from timestamptz := (v_day::timestamp) at time zone 'Asia/Bangkok';
  v_test boolean;
  v_person record;
  v_late integer;
  v_short integer;
  v_over integer;
  v_title text;
  v_body text;
  v_more integer;
  v_sent integer := 0;
  v_real integer := 0;
  v_n integer;
begin
  if not private.is_reminder_day(v_day) then return 0; end if;
  foreach v_test in array array[true, false] loop
    -- ช่องทางจริงเปิดเมื่อ BOM เปิดใช้จริงเท่านั้น
    if not v_test and not private.bom_real_open() then continue; end if;
    for v_person in
      with people as (
        select u.id, 'pp'::text as grp, null::text as dept from unnest(private.gantt_alert_people(v_test, 'pp')) as u(id)
        union all select u.id, 'sa', null from unnest(private.gantt_alert_people(v_test, 'sa')) as u(id)
        union all select u.id, 'top', null from unnest(private.gantt_alert_people(v_test, 'top')) as u(id)
        union all select u.id, 'head', d.dept from unnest(array['ST', 'RB', 'GR', 'PT', 'BG', 'PK']) as d(dept), unnest(private.gantt_alert_people(v_test, 'head', d.dept)) as u(id)
      )
      select p.id, array_agg(distinct p.grp) as grps, coalesce(array_agg(distinct p.dept) filter (where p.dept is not null), '{}'::text[]) as depts
      from people p group by p.id order by p.id
    loop
      if v_test and exists (select 1 from public.bom_plan_alerts a where a.recipient_id = v_person.id and a.kind = 'summary'
                            and a.created_at >= v_from and a.created_at < v_from + interval '1 day') then
        continue;
      end if;
      if not v_test and exists (select 1 from public.notifications n where n.recipient_id = v_person.id and n.action_url = '/pp/gantt'
                                and n.title like 'สรุปแผนผลิต%' and n.created_at >= v_from and n.created_at < v_from + interval '1 day') then
        continue;
      end if;
      with visible as (
        select s.* from public.bom_plan_alert_states s
        where s.is_test = v_test and s.active
          -- สถานะที่ยังเป็นจริงตอนนี้: ใบยังปล่อยผลิต / กำลังผลิต · งานยังรอคิวในใบที่เปิดอยู่ · กลุ่มเครื่องยังใช้งาน
          --   (หน้าแผนผลิตส่งสถานะเฉพาะตอนมีคนเปิด ใบที่ปิด / งานที่เริ่มหลังรอบส่งล่าสุดจึงยังค้าง active ได้)
          and case s.kind
                when 'late' then exists (select 1 from public.bom_orders o where o.id = s.order_pk and o.is_test = s.is_test and o.status in ('released', 'in_progress'))
                when 'shortage' then exists (select 1 from public.bom_jobs j join public.bom_orders o on o.id = j.order_pk and o.is_test = j.is_test
                                             where j.id = s.job_pk and j.is_test = s.is_test and j.status = 'queued' and o.status in ('released', 'in_progress'))
                else exists (select 1 from public.bom_machine_groups g where g.id = s.group_pk and g.is_test = s.is_test and g.active)
              end
          and ('pp' = any (v_person.grps) or 'top' = any (v_person.grps)
               or (s.kind = 'late' and ('sa' = any (v_person.grps) or s.depts && v_person.depts))
               or (s.kind = 'shortage' and ('ST' = any (v_person.depts) or s.depts && v_person.depts))
               or (s.kind = 'overload' and s.depts && v_person.depts))
      ), lines as (
        select v.kind, v.since,
               case v.kind
                 when 'late' then '• ใบ ' || coalesce(o.pi_no, v.subject) || ' เลยกำหนดส่งคลัง ' || coalesce(v.detail ->> 'daysLate', '—') || ' วัน'
                                  || case when cardinality(v.depts) > 0 then ' (' || array_to_string(v.depts, ', ') || ')' else '' end
                 when 'shortage' then '• งาน ' || coalesce(j.job_no, split_part(v.subject, '|', 1)) || ' (' || coalesce(j.dept, array_to_string(v.depts, ', ')) || ') '
                                  || case v.source when 'part' then 'ชิ้นส่วนซื้อ' else 'สารเคมี' end || 'ไม่พอ'
                 else '• กลุ่มเครื่อง ' || coalesce(g.name, '—') || ' (' || coalesce(g.dept, array_to_string(v.depts, ', ')) || ') ภาระสูงสุด '
                      || coalesce(v.detail ->> 'pct', '—') || '%'
               end as line
        from visible v
        left join public.bom_orders o on o.id = v.order_pk and o.is_test = v.is_test
        left join public.bom_jobs j on j.id = v.job_pk and j.is_test = v.is_test
        left join public.bom_machine_groups g on g.id = v.group_pk and g.is_test = v.is_test
      )
      select (select count(*) from visible where kind = 'late'), (select count(distinct job_pk) from visible where kind = 'shortage'),
             (select count(*) from visible where kind = 'overload'),
             (select string_agg(x.line, chr(10) order by x.rank, x.since, x.line) from (
                select l.line, l.since, case l.kind when 'late' then 1 when 'shortage' then 2 else 3 end as rank,
                       row_number() over (order by case l.kind when 'late' then 1 when 'shortage' then 2 else 3 end, l.since, l.line) as n
                from lines l) x where x.n <= 15),
             greatest((select count(*) from lines) - 15, 0)
        into v_late, v_short, v_over, v_body, v_more;
      if v_late + v_short + v_over = 0 then continue; end if;
      v_title := 'สรุปแผนผลิตเช้านี้: ' || concat_ws(' · ',
        case when v_late > 0 then 'ใบเลยกำหนด ' || v_late || ' ใบ' end,
        case when v_short > 0 then 'วัตถุดิบไม่พอ ' || v_short || ' งาน' end,
        case when v_over > 0 then 'เครื่องเกินกำลัง ' || v_over || ' กลุ่ม' end);
      if v_more > 0 then v_body := v_body || chr(10) || 'และอีก ' || v_more || ' รายการ (เปิดแผนผลิตเพื่อดูทั้งหมด)'; end if;
      v_n := private.gantt_alert_send(v_test, array[v_person.id], 'summary', v_title, v_body, null, p_now);
      v_sent := v_sent + v_n;
      if not v_test then v_real := v_real + v_n; end if;
    end loop;
  end loop;
  -- แถวจริงที่รออีเมล: ยิง notify-email ทันที (เหมือนสรุปงานค้าง) · ไม่ได้ตั้งค่า = รอรอบดึงคิวปกติ
  if v_real > 0 then perform private.dispatch_pending_notification_emails(); end if;
  return v_sent;
end;
$$;
revoke all on function private.gantt_alert_summary(timestamptz) from public, anon, authenticated;

-- 01:30 UTC = 08:30 เวลาไทย จันทร์–เสาร์ (ไทยไม่มี DST · วันหยุดบริษัทตรวจในฟังก์ชัน) · cron.schedule คีย์ด้วยชื่องาน รันซ้ำไม่สร้างงานซ้ำ
select cron.schedule('gantt-alert-summary', '30 1 * * 1-6', $cron$ select private.gantt_alert_summary(); $cron$);
