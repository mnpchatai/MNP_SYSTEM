-- ============================================================================
-- MNP LAB · รายงานทดสอบ MDR: สัญญาณแนวโน้ม (SPC run rules) ต่อสูตร
-- เจ้าของงานยืนยัน 2026-12-04 (lab-mdr-trend-contract)
--   หนึ่งจุด = ค่าเฉลี่ยของหนึ่งวันทดสอบ ต่อ สูตร × ชุดทดสอบ (F1/F2) × เงื่อนไข (set_minutes, temperature_c) × ค่า (ml, mh, ts2_s, t90_s)
--     ค่าต่อครั้งเหมือน app_lab_mdr_out_of_range (20270207010000): ค่าที่ไม่มี = ไม่นับ · F2 ยางไม่พองตัว = ไม่นับ t90 · วันที่ไม่มีค่า = ไม่มีจุด
--   ตัดสินที่จุดล่าสุดเท่านั้น ทั้งสามกติกา (ต้องมีจุดอ้างอิงอย่างน้อย 6 วันก่อนช่วงที่ตรวจ):
--     shift = 7 จุดล่าสุดอยู่เหนือ / ใต้ ค่าเฉลี่ยของจุดก่อนหน้าทั้งหมด (เท่ากับค่าเฉลี่ย = ไม่นับ) · ≥ 13 จุด
--     trend = 5 จุดล่าสุดสูงขึ้น / ต่ำลงทุกจุด · ≥ 11 จุด
--     edge  = 2 ใน 3 จุดล่าสุดเกิน AVG + 2SD / ต่ำกว่า AVG − 2SD ของจุดก่อนหน้าทั้งหมด (SD ตัวอย่าง n−1 > 0) · ≥ 9 จุด
--   เลขตรงทุกหลักกับหน้าเว็บ (modules/lab-mdr-model.js trendDays / trendSignals ใช้ BigInt): ค่าต่อครั้ง ×1,000,000 ปัดเป็นจำนวนเต็ม
--     ค่าเฉลี่ยรายวัน = div(2·ผลรวม + n, 2n) (ปัดครึ่งขึ้น) แล้วเทียบด้วยจำนวนเต็มล้วน (ไม่หาร ไม่ถอดราก) ผลจึงไม่ต่างกันที่ค่าบนเส้นพอดี
--
-- วงจร (private.lab_mdr_trend_refresh · Supabase จำลองใช้ model.trendApply ที่ทำเหมือนกัน)
--   คำนวณใหม่ทุกครั้งที่เพิ่มผลทดสอบ: trigger แบบ statement หลัง insert บน lab_mdr_tests (ต่อ สูตร + ชุด ที่ถูกเพิ่ม) · ล้มอย่างไร = warning (อัปโหลดไม่ล้ม)
--   กุญแจ = สูตร ชุด เงื่อนไข ค่า กติกา (ทิศเป็นคุณสมบัติ) · ใหม่ = แถวใหม่ + แจ้ง · ยังเป็นอยู่ทางเดิม = ขยายช่วง (last_date, points) ·
--   กลับทิศ = ปิดแถวเดิม เปิดแถวใหม่ · หายไป = active false, resolved_at · ปิดไม่ถึง 12 ชม. แล้วกลับมาทางเดิม = เปิดแถวเดิมเงียบ ๆ (คงการรับทราบ ไม่แจ้งซ้ำ)
--   แจ้งเตือนตอน commit (constraint trigger แบบ deferred): อัปโหลดหนึ่งครั้งเพิ่มผลทีละไฟล์ ผลครั้งแรกของวันอาจทำให้เกิดสัญญาณชั่วคราว
--     จึงแจ้งเฉพาะแถวที่ยังเป็นอยู่เมื่อคำขออัปโหลดนั้น (หนึ่ง transaction) บันทึกแล้ว (needs_notify) · หน้าเว็บจัดชุดไม่ให้ผลของสูตรและวันเดียวกันแยกคำขอ · แถวที่ปิดก่อน commit ไม่แจ้ง (ถ้ากลับมาภายหลังจึงแจ้ง)
--   ผู้รับ: หัวหน้าแผนก RB (department_manager / assistant_department_manager) ที่ active ไม่ถูกลบ ไม่ใช่บัญชีทดสอบ ผูกบัญชีล็อกอินแล้ว ไม่ใช่บัญชี lab-only
--     กระดิ่ง + push (email_status 'skipped' · push_status 'pending' · kind 'event') · ไม่ส่งในโหมดทดสอบของ admin · แถวหนึ่งล้ม = warning
--     ลิงก์ action_url '/lab/mdr/<F1|F2>/<สูตร>' → #/lab?module=mdr&part=<ชุด>&formula=<สูตร>
--     (app.js notificationHref · notify-email linkFor · notify-push pushUrlFor ต้องตรงกัน)
--   ย้อนหลังตอน apply: คำนวณสัญญาณปัจจุบันของทุกสูตรเก็บไว้เงียบ ๆ (ไม่แจ้งเตือน)
--
-- สิทธิ์
--   private.can_access_lab() (นิยามล่าสุดจาก 20261219010000_lab_access_extra_ids.sql) + หัวหน้าแผนก RB (private.is_rb_head_employee)
--     หัวหน้าแผนก RB จึงเปิด MNP LAB ได้แบบอ่านอย่างเดียว (เมนูจาก app_lab_access) เพื่อเปิดหน้าสูตรจากแจ้งเตือน
--     private.can_write_lab() ไม่เปลี่ยน: อัปโหลด แนบกราฟ ตั้งล็อต และรับทราบสัญญาณ ยังเป็นของ admin และบัญชี lab-only เท่านั้น
--   public.app_lab_mdr_trend(p_part, p_formula) อ่าน (private.can_access_lab) · public.app_lab_mdr_trend_ack(p_id, p_note) เขียน (private.can_write_lab, ไม่ใช่โหมดทดสอบ)
--   ตาราง public.lab_mdr_trend_alerts: RLS ไม่มี policy ให้ใคร · revoke anon / authenticated · lab_only_guard_table · sandbox_guard_table
--
-- ลำดับ deploy: apply migration นี้ที่ production (เมื่อผู้ใช้อนุมัติ) ก่อน merge หน้าเว็บ · หน้าเว็บใหม่กับฐานเก่า (PGRST202) ซ่อนคอลัมน์ "แนวโน้ม" และแถบสัญญาณเอง
--   ก่อน apply ตรวจว่า private.can_access_lab() บน production ยังเป็นนิยามของ 20261219010000 (md5(pg_get_functiondef) เทียบกับ local)
--   Edge Functions notify-email / notify-push ต้อง deploy ใหม่เพื่อให้ลิงก์ของ push เปิดหน้าสูตร (ก่อน deploy = หน้าการแจ้งเตือน ซึ่งรายการในกระดิ่งพาไปหน้าสูตรได้)
--
-- Rollback (ข้อมูลผลทดสอบไม่ถูกแก้):
--   drop trigger lab_mdr_tests_trend on public.lab_mdr_tests;
--   drop function public.app_lab_mdr_trend_ack(bigint, text), public.app_lab_mdr_trend(text, text);
--   นำ private.can_access_lab() กลับเป็นนิยามของ 20261219010000_lab_access_extra_ids.sql;
--   drop table public.lab_mdr_trend_alerts;  (สัญญาณและประวัติการรับทราบหาย · แถวแจ้งเตือนที่ส่งไปแล้วคงอยู่ในกระดิ่ง)
--   drop function private.lab_mdr_trend_on_insert(), private.lab_mdr_trend_flush(), private.lab_mdr_trend_refresh(text, text, boolean),
--     private.lab_mdr_trend_notify(bigint), private.lab_mdr_trend_recipients(), private.lab_mdr_trend_message(public.lab_mdr_trend_alerts),
--     private.lab_mdr_trend_text(text, text, text, integer), private.lab_mdr_trend_range(date, date), private.lab_mdr_trend_date(date), private.lab_mdr_trend_signals(numeric[], date[]),
--     private.lab_mdr_trend_days(text, text), private.is_rb_head_employee(uuid);
-- ============================================================================

-- 0. ตรวจฐานที่ migration นี้ต่อยอด ---------------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.lab_mdr_tests') is null or to_regprocedure('public.app_lab_mdr_out_of_range(text)') is null then
    raise exception 'ไม่พบ lab_mdr_tests / app_lab_mdr_out_of_range กรุณา apply 20270207010000_lab_mdr_out_of_range.sql ก่อน';
  end if;
  if to_regprocedure('private.can_write_lab()') is null or to_regprocedure('private.is_lab_access_employee(uuid)') is null
     or to_regprocedure('private.is_lab_only_employee(uuid)') is null or to_regprocedure('private.is_admin_employee(uuid)') is null
     or to_regprocedure('private.current_employee_id()') is null or to_regprocedure('private.lab_only_employee_nos()') is null
     or to_regprocedure('private.bom_gr_is_head(public.employees,text)') is null or to_regprocedure('private.sandbox_persona()') is null
     or to_regprocedure('private.lab_only_guard_table(regclass)') is null or to_regprocedure('private.sandbox_guard_table(regclass)') is null then
    raise exception 'ไม่พบตัวช่วยสิทธิ์ของ LAB / BOM / โหมดทดสอบ (can_write_lab / is_lab_access_employee / bom_gr_is_head / sandbox_persona / *_guard_table)';
  end if;
  if (select count(*) from information_schema.columns
      where table_schema = 'public' and table_name = 'notifications' and column_name in ('kind', 'email_status', 'push_status', 'action_url')) <> 4 then
    raise exception 'public.notifications ไม่มีคอลัมน์ kind / email_status / push_status / action_url (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if to_regclass('public.lab_mdr_trend_alerts') is not null then
    raise exception 'public.lab_mdr_trend_alerts มีอยู่แล้ว (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  -- private.can_access_lab() ต้องยังเป็นนิยามของ 20261219010000 (admin / lab-only / รายชื่อดูอย่างเดียว) ไม่เช่นนั้นการแทนที่ด้านล่างจะทับงานอื่น
  if pg_get_functiondef('private.can_access_lab()'::regprocedure) !~ 'private\.is_lab_access_employee\(private\.current_employee_id\(\)\)'
     or pg_get_functiondef('private.can_access_lab()'::regprocedure) ~ 'is_rb_head_employee' then
    raise exception 'private.can_access_lab() ไม่ใช่นิยามของ 20261219010000_lab_access_extra_ids.sql (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
end $$;

-- 1. ตาราง ------------------------------------------------------------------------------------------------------------
-- หนึ่งแถวต่อหนึ่งช่วงของสัญญาณ (กุญแจ + ทิศ) · แถวที่ปิดแล้วคงไว้ (ประวัติการรับทราบ และกันแจ้งซ้ำภายใน 12 ชม.)
--   first_date / last_date = วันของจุดแรกของช่วงตอนพบ (ขยายเมื่อยังเป็นอยู่) ถึงจุดล่าสุด · points = จำนวนจุดในช่วงนั้น
--   ref_mean / ref_sd / ref_days = ค่าเฉลี่ย SD และจำนวนจุดอ้างอิงของการตัดสินครั้งล่าสุด (หน่วยของค่า ปัด 6 ตำแหน่ง ใช้แสดงเท่านั้น)
--   needs_notify = รอแจ้งตอน commit (แถวใหม่) · notified_at = แจ้งแล้วเมื่อ · การรับทราบ: ผู้รับทราบ เวลา สาเหตุ (ครั้งเดียวต่อแถว)
create table public.lab_mdr_trend_alerts (
  id bigint generated always as identity primary key,
  formula text not null check (formula ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,38}$'),
  part text not null check (part in ('F1', 'F2')),
  set_minutes numeric not null,
  temperature_c numeric not null,
  metric text not null check (metric in ('ml', 'mh', 'ts2_s', 't90_s')),
  rule text not null check (rule in ('shift', 'trend', 'edge')),
  direction text not null check (direction in ('up', 'down')),
  first_date date not null,
  last_date date not null,
  points integer not null check (points >= 1),
  ref_mean numeric,
  ref_sd numeric,
  ref_days integer not null check (ref_days >= 0),
  active boolean not null default true,
  detected_at timestamptz not null default now(),
  resolved_at timestamptz,
  needs_notify boolean not null default false,
  notified_at timestamptz,
  acknowledged_by uuid references public.employees(id) on delete set null,
  acknowledged_at timestamptz,
  ack_note text check (ack_note is null or char_length(ack_note) between 3 and 500),
  updated_at timestamptz not null default now(),
  constraint lab_mdr_trend_alerts_dates check (last_date >= first_date),
  constraint lab_mdr_trend_alerts_resolved check (active = (resolved_at is null)),
  constraint lab_mdr_trend_alerts_ack check ((acknowledged_at is null) = (ack_note is null))
);
create unique index lab_mdr_trend_alerts_active_key on public.lab_mdr_trend_alerts (formula, part, set_minutes, temperature_c, metric, rule) where active;
create index lab_mdr_trend_alerts_key_idx on public.lab_mdr_trend_alerts (part, formula, metric, rule, resolved_at desc);
comment on table public.lab_mdr_trend_alerts is
  'สัญญาณแนวโน้ม (SPC run rules) ของรายงานทดสอบ MDR ต่อ สูตร × ชุด × เงื่อนไข × ค่า × กติกา · เขียนโดย trigger ของ lab_mdr_tests และ app_lab_mdr_trend_ack เท่านั้น · อ่านผ่าน app_lab_mdr_trend';

alter table public.lab_mdr_trend_alerts enable row level security;
revoke all on public.lab_mdr_trend_alerts from public, anon, authenticated;
select private.lab_only_guard_table('public.lab_mdr_trend_alerts');
-- โหมดทดสอบของ admin เขียนไม่ได้ (เหมือน lab_mdr_tests ซึ่งเป็นต้นทางของแถวเหล่านี้): อัปโหลดถูกปฏิเสธก่อนถึง trigger และ app_lab_mdr_trend_ack ปฏิเสธเองก่อน
select private.sandbox_guard_table('public.lab_mdr_trend_alerts');

-- 2. หัวหน้าแผนก RB (ผู้รับแจ้งเตือน และผู้ดู MNP LAB แบบอ่านอย่างเดียว) ----------------------------------------------------
-- ผู้จัดการแผนก / ผู้ช่วยผู้จัดการแผนก ของแผนก RB (private.bom_gr_is_head) ที่ active ไม่ถูกลบ และไม่ใช่บัญชีทดสอบ
create or replace function private.is_rb_head_employee(p_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.employees e
    where e.id = p_employee_id
      and e.is_active
      and e.deleted_at is null
      and not e.is_test
      and coalesce(private.bom_gr_is_head(e, 'RB'), false)
  )
$$;
revoke all on function private.is_rb_head_employee(uuid) from public, anon, authenticated;

-- จุดตัดสินเดียวของโมดูล: นิยามล่าสุดของ 20261219010000_lab_access_extra_ids.sql + เงื่อนไขที่สี่ (หัวหน้าแผนก RB)
-- private.can_write_lab() ไม่เปลี่ยน: หัวหน้าแผนก RB อ่านได้อย่างเดียว (ทุก RPC ที่เขียนของ LAB ตรวจ can_write_lab)
create or replace function private.can_access_lab()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.is_admin_employee(private.current_employee_id()), false)
      or coalesce(private.is_lab_only_employee(private.current_employee_id()), false)
      or coalesce(private.is_lab_access_employee(private.current_employee_id()), false)
      or coalesce(private.is_rb_head_employee(private.current_employee_id()), false)
$$;
revoke all on function private.can_access_lab() from public, anon, authenticated;

-- 3. จุดรายวัน --------------------------------------------------------------------------------------------------------
-- ชุดหนึ่ง (และสูตรหนึ่ง หรือทุกสูตรเมื่อ p_formula เป็น null) → หนึ่งแถวต่อ สูตร × เงื่อนไข × ค่า × วันทดสอบ · k = ค่าเฉลี่ยของวันเป็นหน่วยล้านส่วน (จำนวนเต็ม)
-- ค่าต่อครั้งปัดด้วย round(numeric) (ครึ่งปัดออกจากศูนย์ = ปัดครึ่งขึ้นเพราะค่าไม่ติดลบ) · ค่าเฉลี่ย = div(2·ผลรวม + n, 2n) ตรงกับ model.trendDays
create or replace function private.lab_mdr_trend_days(p_part text, p_formula text default null)
returns table (formula text, set_minutes numeric, temperature_c numeric, metric text, test_date date, k numeric)
language sql
stable
security definer
set search_path = ''
as $$
  with base as (
    select t.formula, t.set_minutes, t.temperature_c, t.test_date, t.ml, t.mh, t.ts2_s::numeric as ts2,
           case when p_part = 'F2' and (
                  (t.ml::double precision > 0 and t.mh::double precision - t.ml::double precision < 0.01 * t.ml::double precision)
                  or (t.t90_s is not null and t.t90_s >= t.set_minutes * 60 - 10))
                then null else t.t90_s::numeric end as t90
    from public.lab_mdr_tests t
    where t.part = p_part and (p_formula is null or t.formula = p_formula)
  ),
  vals as (
    select b.formula, b.set_minutes, b.temperature_c, b.test_date, m.metric, round(m.value * 1000000) as micro
    from base b
    cross join lateral (values ('ml', b.ml), ('mh', b.mh), ('ts2_s', b.ts2), ('t90_s', b.t90)) as m(metric, value)
    where m.value is not null and m.value >= 0
  )
  select v.formula, v.set_minutes, v.temperature_c, v.metric, v.test_date,
         div(2 * sum(v.micro) + count(*), 2 * count(*)) as k
  from vals v
  group by v.formula, v.set_minutes, v.temperature_c, v.metric, v.test_date
$$;
revoke all on function private.lab_mdr_trend_days(text, text) from public, anon, authenticated;

-- 4. กติกา ------------------------------------------------------------------------------------------------------------
-- จุดของหนึ่งกลุ่ม (k และวัน เรียงตามวัน ยาวเท่ากัน) → สัญญาณ ณ จุดล่าสุด ไม่เกินกติกาละหนึ่งแถว ลำดับ shift trend edge (ตรงกับ model.trendSignals)
-- first_date = วันของจุดแรกของช่วง (จุดแรกของ 7 / 5 / 3) · ref_* = ค่าเฉลี่ย SD (n−1) และจำนวนจุดอ้างอิง ปัด 6 ตำแหน่ง (แสดงเท่านั้น)
--   shift: k > ค่าเฉลี่ย ⟺ k·r > Σk · edge: k − AVG > 2SD ⟺ d > 0 และ d²(r−1) > 4r(rΣk² − (Σk)²) โดย d = r·k − Σk
create or replace function private.lab_mdr_trend_signals(p_k numeric[], p_dates date[])
returns table (rule text, direction text, first_date date, last_date date, points integer, ref_mean numeric, ref_sd numeric, ref_days integer)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_n integer := coalesce(cardinality(p_k), 0);
  v_r integer;
  v_sum numeric;
  v_sq numeric;
  v_spread numeric;
  v_d numeric;
  v_up boolean;
  v_down boolean;
  v_hi integer;
  v_lo integer;
  v_i integer;
begin
  if v_n <> coalesce(cardinality(p_dates), 0) then
    raise exception 'lab_mdr_trend_signals: k and dates differ in length';
  end if;

  -- shift: 6 วันอ้างอิงขึ้นไป + 7 จุดล่าสุด
  if v_n >= 13 then
    v_r := v_n - 7;
    select sum(x), sum(x * x) into v_sum, v_sq from unnest(p_k[1:v_r]) as x;
    v_up := true;
    v_down := true;
    for v_i in v_r + 1 .. v_n loop
      if p_k[v_i] * v_r <= v_sum then v_up := false; end if;
      if p_k[v_i] * v_r >= v_sum then v_down := false; end if;
    end loop;
    if v_up or v_down then
      rule := 'shift';
      direction := case when v_up then 'up' else 'down' end;
      first_date := p_dates[v_r + 1];
      last_date := p_dates[v_n];
      points := 7;
      ref_days := v_r;
      ref_mean := round(round(v_sum / v_r) / 1000000, 6);
      ref_sd := case when v_r > 1 then round(round(sqrt(greatest(v_r * v_sq - v_sum * v_sum, 0) / (v_r * (v_r - 1)))) / 1000000, 6) end;
      return next;
    end if;
  end if;

  -- trend: 6 วันอ้างอิงขึ้นไป + 5 จุดล่าสุดที่สูงขึ้น / ต่ำลงทุกจุด
  if v_n >= 11 then
    v_up := true;
    v_down := true;
    for v_i in v_n - 3 .. v_n loop
      if p_k[v_i] <= p_k[v_i - 1] then v_up := false; end if;
      if p_k[v_i] >= p_k[v_i - 1] then v_down := false; end if;
    end loop;
    if v_up or v_down then
      v_r := v_n - 5;
      select sum(x), sum(x * x) into v_sum, v_sq from unnest(p_k[1:v_r]) as x;
      rule := 'trend';
      direction := case when v_up then 'up' else 'down' end;
      first_date := p_dates[v_n - 4];
      last_date := p_dates[v_n];
      points := 5;
      ref_days := v_r;
      ref_mean := round(round(v_sum / v_r) / 1000000, 6);
      ref_sd := case when v_r > 1 then round(round(sqrt(greatest(v_r * v_sq - v_sum * v_sum, 0) / (v_r * (v_r - 1)))) / 1000000, 6) end;
      return next;
    end if;
  end if;

  -- edge: 6 วันอ้างอิงขึ้นไป + 2 ใน 3 จุดล่าสุดเกินขอบ ±2SD ด้านเดียวกัน (SD > 0)
  if v_n >= 9 then
    v_r := v_n - 3;
    select sum(x), sum(x * x) into v_sum, v_sq from unnest(p_k[1:v_r]) as x;
    v_spread := v_r * v_sq - v_sum * v_sum;
    if v_spread > 0 then
      v_hi := 0;
      v_lo := 0;
      for v_i in v_n - 2 .. v_n loop
        v_d := v_r * p_k[v_i] - v_sum;
        if v_d * v_d * (v_r - 1) > 4 * v_r * v_spread then
          if v_d > 0 then v_hi := v_hi + 1; else v_lo := v_lo + 1; end if;
        end if;
      end loop;
      if v_hi >= 2 or v_lo >= 2 then
        rule := 'edge';
        direction := case when v_hi >= 2 then 'up' else 'down' end;
        first_date := p_dates[v_n - 2];
        last_date := p_dates[v_n];
        points := 3;
        ref_days := v_r;
        ref_mean := round(round(v_sum / v_r) / 1000000, 6);
        ref_sd := round(round(sqrt(v_spread / (v_r * (v_r - 1)))) / 1000000, 6);
        return next;
      end if;
    end if;
  end if;
  return;
end;
$$;
revoke all on function private.lab_mdr_trend_signals(numeric[], date[]) from public, anon, authenticated;

-- 5. ข้อความ ----------------------------------------------------------------------------------------------------------
-- วันที่ไทยแบบย่อ (พ.ศ.) เหมือนหน้า LAB (model.formatDate): 2026-11-02 → 2 พ.ย. 2569
create or replace function private.lab_mdr_trend_date(p_date date)
returns text
language sql
immutable
set search_path = ''
as $$
  select extract(day from p_date)::integer::text || ' '
         || (array['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'])[extract(month from p_date)::integer]
         || ' ' || (extract(year from p_date)::integer + 543)::text
$$;
revoke all on function private.lab_mdr_trend_date(date) from public, anon, authenticated;

-- ช่วงวันแบบสั้น (model.formatDateRange): 7–13 ต.ค. 2569 · 28 ต.ค.–3 พ.ย. 2569 · 28 ธ.ค. 2568–3 ม.ค. 2569 · วันเดียว = 13 ต.ค. 2569
create or replace function private.lab_mdr_trend_range(p_from date, p_to date)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_to <= p_from then private.lab_mdr_trend_date(p_from)
    when extract(year from p_from) <> extract(year from p_to) then private.lab_mdr_trend_date(p_from) || '–' || private.lab_mdr_trend_date(p_to)
    when extract(month from p_from) <> extract(month from p_to) then
      extract(day from p_from)::integer::text || ' '
      || (array['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'])[extract(month from p_from)::integer]
      || '–' || private.lab_mdr_trend_date(p_to)
    else extract(day from p_from)::integer::text || '–' || private.lab_mdr_trend_date(p_to)
  end
$$;
revoke all on function private.lab_mdr_trend_range(date, date) from public, anon, authenticated;

-- ข้อความของกติกา (ตรงกับ model.trendAlertText ของหน้าเว็บ ทุกตัวอักษร)
create or replace function private.lab_mdr_trend_text(p_metric text, p_rule text, p_direction text, p_points integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select (case p_metric when 'ml' then 'ML' when 'mh' then 'MH' when 'ts2_s' then 'ts2' when 't90_s' then 't90' else p_metric end) || ' '
         || case p_rule
              when 'shift' then (case when p_direction = 'up' then 'สูงกว่า' else 'ต่ำกว่า' end) || 'ค่าอ้างอิง ' || p_points::text || ' วันทดสอบติดกัน'
              when 'trend' then (case when p_direction = 'up' then 'สูงขึ้น' else 'ต่ำลง' end) || 'ต่อเนื่อง ' || p_points::text || ' วันทดสอบ'
              else (case when p_direction = 'up' then 'เกินขอบบน' else 'ต่ำกว่าขอบล่าง' end) || ' 2 ใน 3 วันทดสอบล่าสุด'
            end
$$;
revoke all on function private.lab_mdr_trend_text(text, text, text, integer) from public, anon, authenticated;

-- {หัวข้อ, เนื้อความ} ของแจ้งเตือน ประกอบจากแถวของฐานข้อมูลเอง
--   หัวข้อ: แนวโน้ม MDR สูตร A2004 (F1): ML สูงขึ้น · เนื้อความ: ข้อความของกติกา · ช่วงวัน · เงื่อนไข
create or replace function private.lab_mdr_trend_message(p_alert public.lab_mdr_trend_alerts)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'แนวโน้ม MDR สูตร ' || p_alert.formula || ' (' || p_alert.part || '): '
      || (case p_alert.metric when 'ml' then 'ML' when 'mh' then 'MH' when 'ts2_s' then 'ts2' when 't90_s' then 't90' else p_alert.metric end)
      || (case when p_alert.direction = 'up' then ' สูงขึ้น' else ' ต่ำลง' end),
    private.lab_mdr_trend_text(p_alert.metric, p_alert.rule, p_alert.direction, p_alert.points)
      || ' · ' || private.lab_mdr_trend_range(p_alert.first_date, p_alert.last_date)
      || ' · ' || trim_scale(p_alert.set_minutes)::text || ' นาที · ' || trim_scale(p_alert.temperature_c)::text || ' °C'
  ]
$$;
revoke all on function private.lab_mdr_trend_message(public.lab_mdr_trend_alerts) from public, anon, authenticated;

-- 6. ผู้รับและการส่ง --------------------------------------------------------------------------------------------------
create or replace function private.lab_mdr_trend_recipients()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(e.id order by e.id), '{}'::uuid[])
  from public.employees e
  where e.auth_user_id is not null
    and upper(e.employee_no) <> all (private.lab_only_employee_nos())
    and private.is_rb_head_employee(e.id)
$$;
revoke all on function private.lab_mdr_trend_recipients() from public, anon, authenticated;

-- แจ้งหนึ่งแถว (ถ้ายังเป็นอยู่และรอแจ้ง) แล้วปิดสถานะรอแจ้ง · คืนจำนวนแถว notifications ที่เขียน
-- โหมดทดสอบของ admin = ไม่ส่ง (คงสถานะรอแจ้งไว้) · แถวหนึ่งล้ม = warning (ส่งคนอื่นต่อ)
create or replace function private.lab_mdr_trend_notify(p_alert_id bigint)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_alert public.lab_mdr_trend_alerts%rowtype;
  v_msg text[];
  v_id uuid;
  v_n integer := 0;
begin
  if (private.sandbox_persona()).id is not null then
    return 0;
  end if;
  select a.* into v_alert from public.lab_mdr_trend_alerts a where a.id = p_alert_id for update;
  if not found or not v_alert.active or not v_alert.needs_notify then
    return 0;
  end if;
  v_msg := private.lab_mdr_trend_message(v_alert);
  foreach v_id in array private.lab_mdr_trend_recipients() loop
    begin
      insert into public.notifications (recipient_id, title, body, action_url, kind, email_status, push_status)
      values (v_id, left(v_msg[1], 200), left(v_msg[2], 1500), '/lab/mdr/' || v_alert.part || '/' || v_alert.formula, 'event', 'skipped', 'pending');
      v_n := v_n + 1;
    exception when others then
      raise warning 'lab_mdr_trend_notify: ส่งแจ้งเตือนถึง % ไม่สำเร็จ: % [%]', v_id, sqlerrm, sqlstate;
    end;
  end loop;
  update public.lab_mdr_trend_alerts a set needs_notify = false, notified_at = now() where a.id = p_alert_id;
  return v_n;
end;
$$;
revoke all on function private.lab_mdr_trend_notify(bigint) from public, anon, authenticated;

-- 7. คำนวณใหม่ของหนึ่งสูตร + ชุด ------------------------------------------------------------------------------------------
-- p_notify = true (trigger ของการเพิ่มผล): แถวที่เปิดใหม่รอแจ้งตอน commit · false (ย้อนหลังตอน apply): เก็บเงียบ ๆ
-- คืนจำนวนแถวที่เปิดใหม่ · ทีละสูตร + ชุด (advisory lock) สองการอัปโหลดพร้อมกันจึงไม่สร้างแถวซ้ำ
create or replace function private.lab_mdr_trend_refresh(p_formula text, p_part text, p_notify boolean)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_group record;
  v_sig record;
  v_row public.lab_mdr_trend_alerts%rowtype;
  v_found boolean;
  v_first date;
  v_id bigint;
  v_seen bigint[] := '{}'::bigint[];
  v_opened integer := 0;
begin
  if p_formula is null or p_part is null or p_part not in ('F1', 'F2') then
    return 0;
  end if;
  perform pg_advisory_xact_lock(hashtext('lab_mdr_trend'), hashtext(p_part || '|' || p_formula));

  for v_group in
    select d.set_minutes, d.temperature_c, d.metric,
           array_agg(d.k order by d.test_date) as ks, array_agg(d.test_date order by d.test_date) as dates
    from private.lab_mdr_trend_days(p_part, p_formula) d
    group by d.set_minutes, d.temperature_c, d.metric
    order by d.set_minutes, d.temperature_c, d.metric
  loop
    for v_sig in select s.* from private.lab_mdr_trend_signals(v_group.ks, v_group.dates) s loop
      -- แถวที่เปิดอยู่ของกุญแจนี้ (มีได้แถวเดียว: unique index แบบ partial)
      select a.* into v_row
      from public.lab_mdr_trend_alerts a
      where a.active and a.formula = p_formula and a.part = p_part and a.set_minutes = v_group.set_minutes
        and a.temperature_c = v_group.temperature_c and a.metric = v_group.metric and a.rule = v_sig.rule
      for update;
      v_found := found;

      -- ยังเป็นอยู่ทางเดิม: ขยายช่วง (ไม่แจ้งซ้ำ)
      if v_found and v_row.direction = v_sig.direction then
        v_first := least(v_row.first_date, v_sig.first_date);
        update public.lab_mdr_trend_alerts a
        set first_date = v_first, last_date = v_sig.last_date,
            points = (select count(*)::integer from unnest(v_group.dates) as x where x between v_first and v_sig.last_date),
            ref_mean = v_sig.ref_mean, ref_sd = v_sig.ref_sd, ref_days = v_sig.ref_days, updated_at = now()
        where a.id = v_row.id;
        v_seen := v_seen || v_row.id;
        continue;
      end if;

      -- กลับทิศ: ปิดแถวเดิม แล้วเปิดของทิศใหม่
      if v_found then
        update public.lab_mdr_trend_alerts a set active = false, resolved_at = now(), updated_at = now() where a.id = v_row.id;
      end if;

      -- ปิดไม่ถึง 12 ชม. ทางเดียวกัน: เปิดแถวเดิมเงียบ ๆ (คงการรับทราบ · สถานะรอแจ้งคงตามเดิม)
      select a.* into v_row
      from public.lab_mdr_trend_alerts a
      where not a.active and a.formula = p_formula and a.part = p_part and a.set_minutes = v_group.set_minutes
        and a.temperature_c = v_group.temperature_c and a.metric = v_group.metric and a.rule = v_sig.rule
        and a.direction = v_sig.direction and a.resolved_at > now() - interval '12 hours'
      order by a.resolved_at desc, a.id desc
      limit 1
      for update;
      if found then
        v_first := least(v_row.first_date, v_sig.first_date);
        update public.lab_mdr_trend_alerts a
        set active = true, resolved_at = null, first_date = v_first, last_date = v_sig.last_date,
            points = (select count(*)::integer from unnest(v_group.dates) as x where x between v_first and v_sig.last_date),
            ref_mean = v_sig.ref_mean, ref_sd = v_sig.ref_sd, ref_days = v_sig.ref_days, updated_at = now()
        where a.id = v_row.id;
        v_seen := v_seen || v_row.id;
        continue;
      end if;

      -- สัญญาณใหม่
      insert into public.lab_mdr_trend_alerts (formula, part, set_minutes, temperature_c, metric, rule, direction,
                                               first_date, last_date, points, ref_mean, ref_sd, ref_days, needs_notify)
      values (p_formula, p_part, v_group.set_minutes, v_group.temperature_c, v_group.metric, v_sig.rule, v_sig.direction,
              v_sig.first_date, v_sig.last_date, v_sig.points, v_sig.ref_mean, v_sig.ref_sd, v_sig.ref_days, p_notify)
      returning id into v_id;
      v_seen := v_seen || v_id;
      v_opened := v_opened + 1;
    end loop;
  end loop;

  -- สัญญาณที่หายไป
  update public.lab_mdr_trend_alerts a
  set active = false, resolved_at = now(), updated_at = now()
  where a.active and a.formula = p_formula and a.part = p_part and not (a.id = any (v_seen));
  return v_opened;
end;
$$;
revoke all on function private.lab_mdr_trend_refresh(text, text, boolean) from public, anon, authenticated;

-- 8. trigger ---------------------------------------------------------------------------------------------------------
-- หลังเพิ่มผลทดสอบ (หนึ่งครั้งต่อคำสั่ง): คำนวณใหม่ทุก สูตร + ชุด ที่ถูกเพิ่ม · ล้ม = warning (การอัปโหลดต้องไม่ล้มเพราะสัญญาณแนวโน้ม)
create or replace function private.lab_mdr_trend_on_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pair record;
begin
  for v_pair in select distinct i.part, i.formula from inserted i order by i.part, i.formula loop
    begin
      perform private.lab_mdr_trend_refresh(v_pair.formula, v_pair.part, true);
    exception when others then
      raise warning 'lab_mdr_trend_on_insert: คำนวณสัญญาณแนวโน้มของ % % ไม่สำเร็จ: % [%]', v_pair.formula, v_pair.part, sqlerrm, sqlstate;
    end;
  end loop;
  return null;
end;
$$;
revoke all on function private.lab_mdr_trend_on_insert() from public, anon, authenticated;

create trigger lab_mdr_tests_trend
  after insert on public.lab_mdr_tests
  referencing new table as inserted
  for each statement execute function private.lab_mdr_trend_on_insert();

-- ตอน commit: แจ้งแถวที่รอแจ้งซึ่งยังเป็นอยู่ (อ่านสถานะล่าสุดใหม่ทุกครั้ง หลายเหตุการณ์ของแถวเดียวกันจึงแจ้งครั้งเดียว) · ล้ม = warning (commit ไม่ล้ม)
create or replace function private.lab_mdr_trend_flush()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform private.lab_mdr_trend_notify(new.id);
  exception when others then
    raise warning 'lab_mdr_trend_flush: แจ้งสัญญาณแนวโน้ม % ไม่สำเร็จ: % [%]', new.id, sqlerrm, sqlstate;
  end;
  return null;
end;
$$;
revoke all on function private.lab_mdr_trend_flush() from public, anon, authenticated;

create constraint trigger lab_mdr_trend_alerts_notify
  after insert or update on public.lab_mdr_trend_alerts
  deferrable initially deferred
  for each row
  when (new.needs_notify and new.active)
  execute function private.lab_mdr_trend_flush();

-- 9. RPC อ่าน ---------------------------------------------------------------------------------------------------------
-- p_part = F1 | F2 · p_formula = สูตรเดียว (หน้าสูตร) หรือ null (รายการสูตร)
-- คืน { min_days: 9, formulas: [{ formula, days }] (days = จำนวนวันทดสอบมากที่สุดของกลุ่มใด ๆ), alerts: [สัญญาณที่เปิดอยู่] }
--   สัญญาณ: id, formula, set_minutes, temperature_c, metric, rule, direction, first_date, last_date, points, ref_mean, ref_sd, ref_days, detected_at,
--          acknowledged, acknowledged_at, acknowledged_by_name, ack_note · เรียงตาม สูตร ค่า กติกา เงื่อนไข
-- หน้าเว็บ: มีสัญญาณ = เครื่องหมายพร้อมจำนวน · ไม่มีและ days ≥ min_days = ปกติ · days < min_days = ข้อมูลยังไม่พอ
create or replace function public.app_lab_mdr_trend(p_part text, p_formula text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_formula text := nullif(btrim(p_formula), '');
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if not private.can_access_lab() then raise exception 'NOT_AUTHORIZED'; end if;
  if p_part is null or p_part not in ('F1', 'F2') then raise exception 'LAB_MDR_INVALID_PART'; end if;
  if v_formula is not null and char_length(v_formula) > 40 then raise exception 'LAB_MDR_INVALID_FORMULA'; end if;
  return jsonb_build_object(
    'min_days', 9,
    'formulas', coalesce((
      select jsonb_agg(jsonb_build_object('formula', f.formula, 'days', f.days) order by f.formula)
      from (
        select g.formula, max(g.n)::integer as days
        from (
          select d.formula, count(*) as n
          from private.lab_mdr_trend_days(p_part, v_formula) d
          group by d.formula, d.set_minutes, d.temperature_c, d.metric
        ) g
        group by g.formula
      ) f
    ), '[]'::jsonb),
    'alerts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', a.id, 'formula', a.formula, 'set_minutes', a.set_minutes, 'temperature_c', a.temperature_c,
               'metric', a.metric, 'rule', a.rule, 'direction', a.direction, 'first_date', a.first_date, 'last_date', a.last_date,
               'points', a.points, 'ref_mean', a.ref_mean, 'ref_sd', a.ref_sd, 'ref_days', a.ref_days, 'detected_at', a.detected_at,
               'acknowledged', a.acknowledged_at is not null, 'acknowledged_at', a.acknowledged_at,
               'acknowledged_by_name', case when e.id is null then null else btrim(concat_ws(' ', e.first_name, e.last_name)) end,
               'ack_note', a.ack_note)
             order by a.formula, a.metric, a.rule, a.set_minutes, a.temperature_c, a.id)
      from public.lab_mdr_trend_alerts a
      left join public.employees e on e.id = a.acknowledged_by
      where a.active and a.part = p_part and (v_formula is null or a.formula = v_formula)
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.app_lab_mdr_trend(text, text) from public, anon;
grant execute on function public.app_lab_mdr_trend(text, text) to authenticated;

-- 10. RPC รับทราบ ------------------------------------------------------------------------------------------------------
-- ผู้เขียนของ LAB (private.can_write_lab: admin หรือบัญชี lab-only) · ไม่ใช่โหมดทดสอบ · สาเหตุ 3–500 ตัวอักษรหลังตัดช่องว่าง
-- สัญญาณต้องยังเป็นอยู่และยังไม่มีใครรับทราบ (กดซ้ำ / สองคนพร้อมกัน = LAB_MDR_TREND_ALREADY_ACKNOWLEDGED) · บันทึก audit_logs
create or replace function public.app_lab_mdr_trend_ack(p_id bigint, p_note text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_note text := btrim(coalesce(p_note, ''));
  v_employee uuid;
  v_row public.lab_mdr_trend_alerts%rowtype;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if not private.can_access_lab() then raise exception 'NOT_AUTHORIZED'; end if;
  -- ดูอย่างเดียว (รายชื่อ private.lab_access_employee_nos และหัวหน้าแผนก RB) รับทราบไม่ได้
  if not private.can_write_lab() then raise exception 'NOT_AUTHORIZED'; end if;
  if (private.sandbox_persona()).id is not null then raise exception 'SANDBOX_MODULE_UNSUPPORTED'; end if;
  if char_length(v_note) < 3 or char_length(v_note) > 500 then raise exception 'LAB_MDR_TREND_INVALID_NOTE'; end if;
  v_employee := private.current_employee_id();
  select a.* into v_row from public.lab_mdr_trend_alerts a where a.id = p_id for update;
  if not found then raise exception 'LAB_MDR_TREND_NOT_FOUND'; end if;
  if not v_row.active then raise exception 'LAB_MDR_TREND_NOT_ACTIVE'; end if;
  if v_row.acknowledged_at is not null then raise exception 'LAB_MDR_TREND_ALREADY_ACKNOWLEDGED'; end if;
  update public.lab_mdr_trend_alerts a
  set acknowledged_by = v_employee, acknowledged_at = now(), ack_note = v_note, updated_at = now()
  where a.id = p_id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (v_employee, 'LAB_MDR_TREND_ACK', 'lab_mdr_trend_alerts', p_id::text,
          jsonb_build_object('formula', v_row.formula, 'part', v_row.part, 'metric', v_row.metric, 'rule', v_row.rule, 'direction', v_row.direction));
  return jsonb_build_object('id', p_id, 'acknowledged_at', now());
end;
$$;
revoke all on function public.app_lab_mdr_trend_ack(bigint, text) from public, anon;
grant execute on function public.app_lab_mdr_trend_ack(bigint, text) to authenticated;

-- 11. ย้อนหลัง: สัญญาณปัจจุบันของทุกสูตรที่มีผลอยู่แล้ว เก็บเงียบ ๆ (ไม่แจ้งเตือน) ------------------------------------------------
do $$
declare
  v_pair record;
  v_opened integer := 0;
begin
  for v_pair in select distinct t.part, t.formula from public.lab_mdr_tests t order by t.part, t.formula loop
    v_opened := v_opened + private.lab_mdr_trend_refresh(v_pair.formula, v_pair.part, false);
  end loop;
  raise notice 'lab_mdr_trend back-fill: % active alerts', v_opened;
end $$;
