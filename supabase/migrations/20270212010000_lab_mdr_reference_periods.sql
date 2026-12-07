-- ============================================================================
-- MNP LAB · รายงานทดสอบ MDR: ช่วงอ้างอิง (Reference range) ของกราฟแนวโน้ม ตาราง และคอลัมน์ "นอกช่วงอ้างอิง (30 วัน)"
-- เจ้าของงานยืนยัน 2026-12-07 (lab-mdr-reference-contract)
--   เดิม (20270207010000) ช่วงปกติ = AVG ± 2SD ของทุกผลของสูตร ผลที่เลื่อนไปแล้วจึงดึงช่วงตามไปด้วยและไม่เคยนอกช่วง
--   ใหม่: ช่วงอ้างอิง = AVG ± 2SD ของผลช่วงอ้างอิงเท่านั้น (ไม่ใช่สเปก) ต่อ สูตร × ชุด × เงื่อนไข (set_minutes, temperature_c) × ค่า
--     ตั้งเอง: ผู้เขียนของ LAB เลือกช่วงวันที่ (ref_from–ref_to รวมสองวันนั้น) ต่อ สูตร × ชุด × เงื่อนไข เก็บใน public.lab_mdr_reference_periods
--     อัตโนมัติ (ไม่มีช่วงที่ตั้งไว้): วันทดสอบที่ i (เริ่ม 1 เรียงเก่าไปใหม่ นับเฉพาะวันที่มีค่าของค่านั้น) อยู่ในช่วงอ้างอิงเมื่อ
--       i ≤ 2 หรือจำนวนค่าของวันก่อนหน้ายังไม่ถึง 10 (= วันแรก ๆ ทั้งวันจนครบ 2 วันและ 10 ผล)
--     มีช่วง = ผลช่วงอ้างอิง ≥ 10 และ ≥ 2 วันทดสอบ และค่าไม่เท่ากันทุกค่า (max > min) และ SD > 0 · ขอบล่างไม่ต่ำกว่า 0
--     ทุกผลของกลุ่ม (รวมวันในช่วงอ้างอิง) เทียบกับช่วงนี้ · ค่าอื่นเหมือนเดิม: MH−ML, ts2, t90 · F2 ยางไม่พองตัว = ไม่นับ t90 (ทั้งเลือกวันและเทียบ)
--   กติกาเดียวกันสี่ที่: modules/lab-mdr-model.js referenceBand (กราฟ ▲▼ ในตาราง และ views.outOfRangeRuns) · app_lab_mdr_out_of_range (ไฟล์นี้)
--     · Supabase จำลอง (scripts/pilot-harness-mock.mjs) · ข้อมูลทดสอบชุดเดียวกัน scripts/tests/mdr-out-of-range-fixture.mjs = supabase/tests/database/lab_mdr_out_of_range.test.sql
--   สัญญาณแนวโน้ม (20270211010000) ไม่เปลี่ยน: ใช้ค่าเฉลี่ยรายวันก่อนช่วงที่ตรวจของตัวเอง ไม่ใช้ช่วงอ้างอิงนี้
--
-- สิทธิ์
--   ตาราง public.lab_mdr_reference_periods: RLS ไม่มี policy ให้ใคร · revoke anon / authenticated · lab_only_guard_table · sandbox_guard_table
--   public.app_lab_mdr_reference(p_part, p_formula) อ่าน (private.can_access_lab: รวมบัญชีดูอย่างเดียวและหัวหน้าแผนก RB)
--   public.app_lab_mdr_reference_set(...) เขียน (private.can_write_lab: admin และบัญชี lab-only · ไม่ใช่โหมดทดสอบ) · บันทึก audit_logs
--   public.app_lab_mdr_out_of_range(p_part) แทนที่นิยามของ 20270207010000 (สิทธิ์ ผลลัพธ์ และ grant เดิม)
--
-- ลำดับ deploy: apply migration นี้ที่ production (เมื่อผู้ใช้อนุมัติ) ก่อน merge หน้าเว็บ
--   หน้าเว็บใหม่กับฐานเก่า: ไม่มี app_lab_mdr_reference (PGRST202) = ช่วงอ้างอิงอัตโนมัติ และไม่มีปุ่ม "ตั้งช่วงอ้างอิง"
--   แต่คอลัมน์ "นอกช่วงอ้างอิง (30 วัน)" จาก app_lab_mdr_out_of_range เดิมยังเป็นกติกาเก่า (ทุกผล) จนกว่าจะ apply
--   ก่อน apply ตรวจว่า public.app_lab_mdr_out_of_range(text) บน production ยังเป็นนิยามของ 20270207010000 (md5(pg_get_functiondef) เทียบกับ local)
--
-- Rollback (ผลทดสอบไม่ถูกแก้):
--   drop function public.app_lab_mdr_reference_set(text, text, numeric, numeric, date, date, text), public.app_lab_mdr_reference(text, text);
--   นำ public.app_lab_mdr_out_of_range(text) กลับเป็นนิยามของ 20270207010000_lab_mdr_out_of_range.sql;
--   drop table public.lab_mdr_reference_periods;  (ช่วงที่ตั้งไว้และประวัติหาย · แถว audit_logs คงอยู่)
-- ============================================================================

-- 0. ตรวจฐานที่ migration นี้ต่อยอด ---------------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.lab_mdr_tests') is null or to_regprocedure('public.app_lab_mdr_out_of_range(text)') is null then
    raise exception 'ไม่พบ lab_mdr_tests / app_lab_mdr_out_of_range กรุณา apply 20270207010000_lab_mdr_out_of_range.sql ก่อน';
  end if;
  if to_regclass('public.lab_mdr_trend_alerts') is null then
    raise exception 'ไม่พบ lab_mdr_trend_alerts กรุณา apply 20270211010000_lab_mdr_trend_alerts.sql ก่อน';
  end if;
  if to_regprocedure('private.can_access_lab()') is null or to_regprocedure('private.can_write_lab()') is null
     or to_regprocedure('private.current_employee_id()') is null or to_regprocedure('private.sandbox_persona()') is null
     or to_regprocedure('private.lab_only_guard_table(regclass)') is null or to_regprocedure('private.sandbox_guard_table(regclass)') is null then
    raise exception 'ไม่พบตัวช่วยสิทธิ์ของ LAB / โหมดทดสอบ (can_access_lab / can_write_lab / current_employee_id / sandbox_persona / *_guard_table)';
  end if;
  if to_regclass('public.lab_mdr_reference_periods') is not null then
    raise exception 'public.lab_mdr_reference_periods มีอยู่แล้ว (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  -- app_lab_mdr_out_of_range ต้องยังเป็นนิยามของ 20270207010000 (ช่วงจากทุกผล) ไม่เช่นนั้นการแทนที่ด้านล่างจะทับงานอื่น
  if pg_get_functiondef('public.app_lab_mdr_out_of_range(text)'::regprocedure) !~ 'dense_rank\(\) over \(partition by t\.formula order by t\.test_date desc\)'
     or pg_get_functiondef('public.app_lab_mdr_out_of_range(text)'::regprocedure) ~ 'lab_mdr_reference_periods' then
    raise exception 'public.app_lab_mdr_out_of_range(text) ไม่ใช่นิยามของ 20270207010000_lab_mdr_out_of_range.sql (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
end $$;

-- 1. ตาราง ------------------------------------------------------------------------------------------------------------
-- หนึ่งแถวต่อการตั้งหนึ่งครั้ง · ใช้อยู่ได้ไม่เกินหนึ่งแถวต่อ สูตร × ชุด × เงื่อนไข (unique index เฉพาะแถว active)
--   ตั้งใหม่ = แถวเดิมเลิกใช้ (ended_at, ended_by · end_note ว่าง) · กลับไปใช้อัตโนมัติ = แถวเดิมเลิกใช้พร้อมเหตุผล (end_note)
--   แถวที่เลิกใช้คงไว้เป็นประวัติ (อ่านผ่าน app_lab_mdr_reference)
create table public.lab_mdr_reference_periods (
  id bigint generated always as identity primary key,
  formula text not null check (formula ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,38}$'),
  part text not null check (part in ('F1', 'F2')),
  set_minutes numeric not null,
  temperature_c numeric not null,
  ref_from date not null,
  ref_to date not null,
  note text not null check (char_length(note) between 3 and 500),
  set_by uuid references public.employees(id) on delete set null,
  set_at timestamptz not null default now(),
  active boolean not null default true,
  ended_at timestamptz,
  ended_by uuid references public.employees(id) on delete set null,
  end_note text check (end_note is null or char_length(end_note) between 3 and 500),
  constraint lab_mdr_reference_periods_dates check (ref_to >= ref_from),
  constraint lab_mdr_reference_periods_ended check (active = (ended_at is null)),
  constraint lab_mdr_reference_periods_end_note check (end_note is null or not active)
);
create unique index lab_mdr_reference_periods_active_key on public.lab_mdr_reference_periods (part, formula, set_minutes, temperature_c) where active;
create index lab_mdr_reference_periods_formula_idx on public.lab_mdr_reference_periods (part, formula, id desc);
comment on table public.lab_mdr_reference_periods is
  'ช่วงอ้างอิง (Reference range) ที่ผู้เขียนของ LAB ตั้งต่อ สูตร × ชุด × เงื่อนไข ของรายงานทดสอบ MDR · เขียนผ่าน app_lab_mdr_reference_set เท่านั้น · อ่านผ่าน app_lab_mdr_reference';

alter table public.lab_mdr_reference_periods enable row level security;
revoke all on public.lab_mdr_reference_periods from public, anon, authenticated;
select private.lab_only_guard_table('public.lab_mdr_reference_periods');
-- โหมดทดสอบของ admin เขียนไม่ได้ (app_lab_mdr_reference_set ปฏิเสธเองก่อน)
select private.sandbox_guard_table('public.lab_mdr_reference_periods');

-- 2. RPC อ่าน ---------------------------------------------------------------------------------------------------------
-- { active: [...], history: [...] } · แถว = id, formula, set_minutes, temperature_c, ref_from, ref_to, note, set_by_name, set_at, active,
--   ended_at, ended_by_name, end_note
-- p_formula ว่าง = active ของทุกสูตรในชุด (คอลัมน์ "นอกช่วงอ้างอิง" แบบอ่านทีละสูตร) history ว่าง · มีสูตร = active ของสูตร + ประวัติ 50 แถวล่าสุด (ใหม่ก่อน)
create or replace function public.app_lab_mdr_reference(p_part text, p_formula text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_formula text := nullif(btrim(p_formula), '');
  v_active jsonb;
  v_history jsonb;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if not private.can_access_lab() then raise exception 'NOT_AUTHORIZED'; end if;
  if p_part is null or p_part not in ('F1', 'F2') then raise exception 'LAB_MDR_INVALID_PART'; end if;
  if v_formula is not null and char_length(v_formula) > 40 then raise exception 'LAB_MDR_INVALID_FORMULA'; end if;
  select coalesce(jsonb_agg(x.item order by x.formula, x.set_minutes, x.temperature_c, x.id), '[]'::jsonb) into v_active
  from (
    select r.id, r.formula, r.set_minutes, r.temperature_c,
           jsonb_build_object(
             'id', r.id, 'formula', r.formula, 'set_minutes', r.set_minutes, 'temperature_c', r.temperature_c,
             'ref_from', r.ref_from, 'ref_to', r.ref_to, 'note', r.note,
             'set_by_name', case when s.id is null then null else btrim(concat_ws(' ', s.first_name, s.last_name)) end,
             'set_at', r.set_at, 'active', r.active, 'ended_at', r.ended_at, 'ended_by_name', null, 'end_note', r.end_note) as item
    from public.lab_mdr_reference_periods r
    left join public.employees s on s.id = r.set_by
    where r.active and r.part = p_part and (v_formula is null or r.formula = v_formula)
  ) x;
  if v_formula is null then
    v_history := '[]'::jsonb;
  else
    select coalesce(jsonb_agg(x.item order by x.id desc), '[]'::jsonb) into v_history
    from (
      select r.id,
             jsonb_build_object(
               'id', r.id, 'formula', r.formula, 'set_minutes', r.set_minutes, 'temperature_c', r.temperature_c,
               'ref_from', r.ref_from, 'ref_to', r.ref_to, 'note', r.note,
               'set_by_name', case when s.id is null then null else btrim(concat_ws(' ', s.first_name, s.last_name)) end,
               'set_at', r.set_at, 'active', r.active, 'ended_at', r.ended_at,
               'ended_by_name', case when e.id is null then null else btrim(concat_ws(' ', e.first_name, e.last_name)) end,
               'end_note', r.end_note) as item
      from public.lab_mdr_reference_periods r
      left join public.employees s on s.id = r.set_by
      left join public.employees e on e.id = r.ended_by
      where r.part = p_part and r.formula = v_formula
      order by r.id desc
      limit 50
    ) x;
  end if;
  return jsonb_build_object('active', v_active, 'history', v_history);
end;
$$;
revoke all on function public.app_lab_mdr_reference(text, text) from public, anon;
grant execute on function public.app_lab_mdr_reference(text, text) to authenticated;

-- 3. RPC ตั้งช่วงอ้างอิง -----------------------------------------------------------------------------------------------
-- ผู้เขียนของ LAB (private.can_write_lab) · ไม่ใช่โหมดทดสอบ · เหตุผล 3–500 ตัวอักษรหลังตัดช่องว่าง
-- p_from และ p_to: ทั้งสองมีค่า = ตั้งช่วง (วันเริ่มไม่หลังวันสุดท้าย ไม่ก่อน 2000-01-01 ไม่เลยพรุ่งนี้ตามเวลาไทย)
--   ช่วงต้องมีผลของเงื่อนไขนั้นอย่างน้อย 10 ครั้งใน 2 วันทดสอบ (LAB_MDR_REF_TOO_FEW) · ช่วงเดิมที่ใช้อยู่ถูกเลิกใช้ในคำสั่งเดียวกัน
--   ทั้งสองว่าง = กลับไปใช้อัตโนมัติ (ต้องมีช่วงที่ใช้อยู่ ไม่เช่นนั้น LAB_MDR_REF_NOT_ACTIVE) เหตุผลเก็บเป็น end_note
-- ทีละ สูตร + ชุด (advisory lock) และล็อกแถวที่ใช้อยู่ สองคนตั้งพร้อมกันจึงไม่ได้สองแถว active · บันทึก audit_logs
create or replace function public.app_lab_mdr_reference_set(
  p_part text, p_formula text, p_set_minutes numeric, p_temperature_c numeric, p_from date, p_to date, p_note text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_formula text := nullif(btrim(p_formula), '');
  v_note text := btrim(coalesce(p_note, ''));
  v_employee uuid;
  v_current public.lab_mdr_reference_periods%rowtype;
  v_has_current boolean;
  v_tests integer;
  v_days integer;
  v_id bigint;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if not private.can_access_lab() then raise exception 'NOT_AUTHORIZED'; end if;
  -- ดูอย่างเดียว (รายชื่อ private.lab_access_employee_nos และหัวหน้าแผนก RB) ตั้งไม่ได้
  if not private.can_write_lab() then raise exception 'NOT_AUTHORIZED'; end if;
  if (private.sandbox_persona()).id is not null then raise exception 'SANDBOX_MODULE_UNSUPPORTED'; end if;
  if p_part is null or p_part not in ('F1', 'F2') then raise exception 'LAB_MDR_INVALID_PART'; end if;
  if v_formula is null or char_length(v_formula) > 40 then raise exception 'LAB_MDR_INVALID_FORMULA'; end if;
  if char_length(v_note) < 3 or char_length(v_note) > 500 then raise exception 'LAB_MDR_REF_INVALID_NOTE'; end if;
  if (p_from is null) <> (p_to is null) then raise exception 'LAB_MDR_REF_INVALID_RANGE'; end if;
  if p_from is not null and (p_from > p_to or p_from < date '2000-01-01' or p_to > (now() at time zone 'Asia/Bangkok')::date + 1) then
    raise exception 'LAB_MDR_REF_INVALID_RANGE';
  end if;
  if p_set_minutes is null or p_temperature_c is null or not exists (
    select 1 from public.lab_mdr_tests t
    where t.part = p_part and t.formula = v_formula and t.set_minutes = p_set_minutes and t.temperature_c = p_temperature_c
  ) then
    raise exception 'LAB_MDR_REF_NO_TESTS';
  end if;
  v_employee := private.current_employee_id();

  perform pg_advisory_xact_lock(hashtext('lab_mdr_reference'), hashtext(p_part || '|' || v_formula));
  select r.* into v_current
  from public.lab_mdr_reference_periods r
  where r.active and r.part = p_part and r.formula = v_formula and r.set_minutes = p_set_minutes and r.temperature_c = p_temperature_c
  for update;
  v_has_current := found;

  -- กลับไปใช้อัตโนมัติ
  if p_from is null then
    if not v_has_current then raise exception 'LAB_MDR_REF_NOT_ACTIVE'; end if;
    update public.lab_mdr_reference_periods r
    set active = false, ended_at = now(), ended_by = v_employee, end_note = v_note
    where r.id = v_current.id;
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
    values (v_employee, 'LAB_MDR_REFERENCE_AUTO', 'lab_mdr_reference_periods', v_current.id::text,
            jsonb_build_object('formula', v_formula, 'part', p_part, 'set_minutes', p_set_minutes, 'temperature_c', p_temperature_c,
                               'ref_from', v_current.ref_from, 'ref_to', v_current.ref_to));
    return jsonb_build_object('id', v_current.id, 'active', false);
  end if;

  -- ตั้งช่วงใหม่: ผลของเงื่อนไขในช่วงต้องพอ (ครั้งทดสอบ ทุกครั้งมี MH−ML เสมอ)
  select count(*), count(distinct t.test_date) into v_tests, v_days
  from public.lab_mdr_tests t
  where t.part = p_part and t.formula = v_formula and t.set_minutes = p_set_minutes and t.temperature_c = p_temperature_c
    and t.test_date between p_from and p_to;
  if v_tests < 10 or v_days < 2 then raise exception 'LAB_MDR_REF_TOO_FEW'; end if;

  if v_has_current then
    update public.lab_mdr_reference_periods r
    set active = false, ended_at = now(), ended_by = v_employee
    where r.id = v_current.id;
  end if;
  insert into public.lab_mdr_reference_periods (formula, part, set_minutes, temperature_c, ref_from, ref_to, note, set_by)
  values (v_formula, p_part, p_set_minutes, p_temperature_c, p_from, p_to, v_note, v_employee)
  returning id into v_id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (v_employee, 'LAB_MDR_REFERENCE_SET', 'lab_mdr_reference_periods', v_id::text,
          jsonb_build_object('formula', v_formula, 'part', p_part, 'set_minutes', p_set_minutes, 'temperature_c', p_temperature_c,
                             'ref_from', p_from, 'ref_to', p_to, 'tests', v_tests, 'days', v_days,
                             'replaced_id', case when v_has_current then v_current.id end));
  return jsonb_build_object('id', v_id, 'active', true);
end;
$$;
revoke all on function public.app_lab_mdr_reference_set(text, text, numeric, numeric, date, date, text) from public, anon;
grant execute on function public.app_lab_mdr_reference_set(text, text, numeric, numeric, date, date, text) to authenticated;

-- 4. คอลัมน์ "นอกช่วงอ้างอิง (30 วัน)" ----------------------------------------------------------------------------------------
-- แทนที่ 20270207010000: [{ formula, count }] ทุกสูตรของชุด เรียงตามสูตร (ผลลัพธ์ สิทธิ์ และ grant เดิม)
--   count = จำนวนครั้งทดสอบใน 30 วันล่าสุด (30 วันที่ (test_date) ล่าสุดที่สูตรมีผล ไม่ใช่วันปฏิทิน) ที่ค่าใดค่าหนึ่งอยู่นอกช่วงอ้างอิง (นับหนึ่งครั้งต่อครั้งทดสอบ)
--   count = null เมื่อไม่มีครั้งไหนใน 30 วันนั้นที่มีช่วงอ้างอิงให้เทียบ
-- MH−ML ลบแบบ numeric (ตรงทุกหลัก) แล้วจึงแปลงเป็น double precision · หน้าเว็บปัด MH−ML ที่ทศนิยม 6 ตำแหน่ง (model.metricValue) จึงได้ double ตัวเดียวกัน
-- AVG/SD ของ Postgres ปัดเศษต่างจากหน้าเว็บในหลักท้าย ๆ ผลจึงต่างได้เฉพาะค่าที่อยู่บนขอบช่วงพอดีในระดับทศนิยมหลักที่ 12 ขึ้นไป
create or replace function public.app_lab_mdr_out_of_range(p_part text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if not private.can_access_lab() then raise exception 'NOT_AUTHORIZED'; end if;
  if p_part is null or p_part not in ('F1', 'F2') then raise exception 'LAB_MDR_INVALID_PART'; end if;
  return coalesce((
    with base as (
      select t.id, t.formula, t.set_minutes, t.temperature_c, t.test_date,
             dense_rank() over (partition by t.formula order by t.test_date desc) as day_rank,
             (t.mh - t.ml)::double precision as delta,
             t.ts2_s::double precision as ts2,
             case when p_part = 'F2' and (
                    (t.ml::double precision > 0 and t.mh::double precision - t.ml::double precision < 0.01 * t.ml::double precision)
                    or (t.t90_s is not null and t.t90_s >= t.set_minutes * 60 - 10))
                  then null else t.t90_s::double precision end as t90
      from public.lab_mdr_tests t
      where t.part = p_part
    ),
    vals as (
      select b.id, b.formula, b.set_minutes, b.temperature_c, b.test_date, b.day_rank, m.metric, m.value
      from base b
      cross join lateral (values ('delta', b.delta), ('ts2', b.ts2), ('t90', b.t90)) as m(metric, value)
      where m.value is not null
    ),
    -- วันทดสอบของแต่ละกลุ่ม (เฉพาะวันที่มีค่าของค่านั้น): ลำดับวัน และจำนวนค่าของวันก่อนหน้า
    daily as (
      select v.formula, v.set_minutes, v.temperature_c, v.metric, v.test_date, count(*) as n
      from vals v
      group by v.formula, v.set_minutes, v.temperature_c, v.metric, v.test_date
    ),
    ranked as (
      select d.formula, d.set_minutes, d.temperature_c, d.metric, d.test_date,
             row_number() over w as day_no,
             coalesce(sum(d.n) over (w rows between unbounded preceding and 1 preceding), 0) as before_n
      from daily d
      window w as (partition by d.formula, d.set_minutes, d.temperature_c, d.metric order by d.test_date)
    ),
    settings as (
      select r.formula, r.set_minutes, r.temperature_c, r.ref_from, r.ref_to
      from public.lab_mdr_reference_periods r
      where r.active and r.part = p_part
    ),
    -- วันของช่วงอ้างอิง: ช่วงที่ตั้งไว้ของเงื่อนไขนั้น ไม่มี = อัตโนมัติ (วันที่ ≤ 2 หรือผลก่อนหน้า < 10)
    ref_days as (
      select k.formula, k.set_minutes, k.temperature_c, k.metric, k.test_date
      from ranked k
      left join settings s on s.formula = k.formula and s.set_minutes = k.set_minutes and s.temperature_c = k.temperature_c
      where (case when s.formula is not null then k.test_date between s.ref_from and s.ref_to
                  else k.day_no <= 2 or k.before_n < 10 end)
    ),
    bands as (
      select v.formula, v.set_minutes, v.temperature_c, v.metric,
             count(*) >= 10 and count(distinct v.test_date) >= 2 and max(v.value) > min(v.value)
               and coalesce(stddev_samp(v.value), 0) > 0 as has_band,
             greatest(0, avg(v.value) - 2 * coalesce(stddev_samp(v.value), 0)) as low,
             avg(v.value) + 2 * coalesce(stddev_samp(v.value), 0) as high
      from vals v
      join ref_days d on d.formula = v.formula and d.set_minutes = v.set_minutes and d.temperature_c = v.temperature_c
                     and d.metric = v.metric and d.test_date = v.test_date
      group by v.formula, v.set_minutes, v.temperature_c, v.metric
    ),
    judged as (
      select v.formula, v.id, (v.value < b.low or v.value > b.high) as is_out
      from vals v
      join bands b on b.formula = v.formula and b.set_minutes = v.set_minutes
                  and b.temperature_c = v.temperature_c and b.metric = v.metric
      where v.day_rank <= 30 and b.has_band
    ),
    per_formula as (
      select f.formula,
             case when count(j.id) > 0 then count(distinct j.id) filter (where j.is_out) end as out_count
      from (select distinct b.formula from base b) f
      left join judged j on j.formula = f.formula
      group by f.formula
    )
    select jsonb_agg(jsonb_build_object('formula', p.formula, 'count', p.out_count) order by p.formula)
    from per_formula p
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.app_lab_mdr_out_of_range(text) from public, anon;
grant execute on function public.app_lab_mdr_out_of_range(text) to authenticated;
