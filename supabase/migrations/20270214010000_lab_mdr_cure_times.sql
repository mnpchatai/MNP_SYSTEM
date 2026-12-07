-- MNP LAB · รายงานทดสอบ MDR: คอลัมน์ t90 และ "นาทีที่กราฟนิ่ง" ของรายการสูตร คำนวณในฐานข้อมูลครั้งเดียวต่อชุดทดสอบ
-- เหตุผล: เจ้าของงานต้องการลดเวลาทดสอบ (ทุกครั้งตั้ง 30 นาที แต่ t90 ส่วนใหญ่ 1–8 นาที) จึงต้องเห็น t90 และนาทีที่กราฟนิ่งของทุกสูตรเทียบกับเวลาทดสอบในหน้าเดียว
-- หน้าเว็บคำนวณเองไม่ได้: ต้องอ่านฟีดและกราฟทุกเส้นของทุกสูตร (ราว 1 MB วันนี้ และโตตามจำนวนผล)
--
-- private.lab_mdr_plateau_s(real[]) → วินาทีที่กราฟนิ่งของหนึ่งกราฟ (เจ้าของงานยืนยันนิยาม 2026-12-07 หลังดูกราฟจริง):
--   วินาทีแรก นับจากจุด ML ที่แรงบิด ≥ ML + 99% ของ (MH − ML)
--   ML = แรงบิดต่ำสุดของกราฟ (ครั้งแรกที่พบ) · MH = แรงบิดสูงสุดตั้งแต่จุดนั้น (ไม่นับยอดตอนปิดแม่พิมพ์ที่วินาที 0 เหมือน app_lab_mdr_attach_curves)
--   MH ไม่สูงกว่า ML หรือกราฟว่าง = null · ค่าในกราฟ (real) ขยายเป็น double precision แล้วเทียบ 100 × (v − ML) ≥ 99 × (MH − ML)
--   ตรงกับ modules/lab-mdr-model.js plateauOf ทุกบิต: หน้าเว็บปัดค่าเป็น float32 ก่อน (Math.fround = ค่าที่คอลัมน์ real เก็บ) แล้วคิดเลข double แบบเดียวกัน
--   กราฟที่ขึ้นถึงสูงสุดแล้วลดลง (reversion) ได้จุดก่อนถึงยอด · immutable: ผลขึ้นกับกราฟอย่างเดียว
--   lo / hi เป็น CTE แบบ materialized และอ่านผ่าน scalar subquery (InitPlan) โดยตั้งใจ: เขียนเป็น join แล้ว planner เคยเลือกแผนที่คิด MH ซ้ำทุกจุด
--   (20 กราฟใช้ 25 วินาทีบนข้อมูลจริง) แบบนี้แต่ละ CTE คิดครั้งเดียวต่อกราฟเสมอ
--
-- public.app_lab_mdr_cure_times(p_part) อ่านอย่างเดียว คืน jsonb อาร์เรย์ หนึ่งแถวต่อ สูตร × เงื่อนไข (เวลาทดสอบ, อุณหภูมิ) ไม่รวมเงื่อนไขเข้าด้วยกัน:
--   { formula, set_minutes, temperature_c, tests, last_date,
--     t90_n, t90_avg, t90_max            — วินาที จากครั้งที่มี t90 (ค่าเฉลี่ยปัดเป็นวินาทีเต็ม)
--     plateau_n, plateau_avg, plateau_max — วินาที จากครั้งที่กราฟนิ่ง
--     not_flat  — ครั้งที่จุด 99% อยู่ใน 5 นาทีสุดท้ายของกราฟ (เกิน วินาทีสุดท้าย − 300) = ยังไม่นิ่งภายในเวลาทดสอบ ไม่นับใน plateau_*
--     no_swell  — F2 ยางไม่พองตัว (กติกาเดียวกับ app_lab_mdr_out_of_range: ML > 0 และ MH − ML < 1% ของ ML หรือ t90 ≥ เวลาทดสอบ × 60 − 10) ไม่นับทั้ง t90 และกราฟนิ่ง
--     no_curve  — ครั้งที่ยังไม่มีกราฟ (F2 ที่ยังไม่ได้อัปโหลดไฟล์กราฟ) }
--   เรียงตามสูตร แล้วเงื่อนไขที่ทดสอบล่าสุดก่อน (วันเดียวกัน = ผลมากกว่าก่อน) — แถวแรกของสูตร = เงื่อนไขที่รายการสูตรแสดง
--   ตรงกับ modules/lab-mdr-model.js cureTimes (Supabase จำลองของ harness ใช้ฟังก์ชันนั้น)
--
-- ค่าใช้จ่าย: อ่านกราฟทุกเส้นของชุด (ทดสอบกับข้อมูลจริง 2026-12-07: F1 192 เส้น ราว 0.4 วินาที ≈ 2 ms ต่อเส้น) หน้าเว็บเรียกหลังวาดรายการแล้ว ไม่กั้นการแสดงผล
--   ถ้าผลถึงหลักพันเส้นแล้วช้า: เก็บค่าต่อครั้งเป็นคอลัมน์ (private.lab_mdr_plateau_s เป็น immutable ใช้เป็น generated column ได้) โดยไม่ต้องเปลี่ยนคำตอบของ RPC
--
-- สิทธิ์: ตรวจเหมือน app_lab_mdr_feed / app_lab_mdr_out_of_range ตามลำดับ auth.uid(), private.can_access_lab(), ชุดทดสอบ
--   บัญชีดูอย่างเดียว (private.lab_access_employee_nos) และหัวหน้าแผนก RB อ่านได้เหมือนฟีด · security definer เพราะ lab_mdr_tests ไม่ให้ authenticated อ่านตรง
--   ไม่มีตารางใหม่ จึงไม่มี lab-only / sandbox guard เพิ่ม (ตัวตรวจอยู่ที่ can_access_lab เหมือน RPC อ่านอื่นของโมดูล)
--
-- ลำดับการ deploy: apply migration นี้ก่อน merge หน้าเว็บ · หน้าเว็บที่ฐานข้อมูลยังไม่มีฟังก์ชันนี้ (PGRST202) ไม่แสดงสามคอลัมน์ใหม่ ส่วนอื่นทำงานตามเดิม
-- ย้อนกลับ: drop function public.app_lab_mdr_cure_times(text); drop function private.lab_mdr_plateau_s(real[]); — ไม่มีตารางหรือข้อมูลเปลี่ยน

do $$
begin
  if to_regclass('public.lab_mdr_tests') is null or to_regprocedure('private.can_access_lab()') is null then
    raise exception 'ไม่พบ lab_mdr_tests / private.can_access_lab กรุณา apply migration ของ LAB MDR ก่อน';
  end if;
  if (select format_type(a.atttypid, a.atttypmod) from pg_attribute a
       where a.attrelid = 'public.lab_mdr_tests'::regclass and a.attname = 'curve' and not a.attisdropped) is distinct from 'real[]' then
    raise exception 'lab_mdr_tests.curve ต้องเป็น real[]';
  end if;
end;
$$;

create or replace function private.lab_mdr_plateau_s(p_curve real[])
returns integer
language sql
immutable
parallel safe
set search_path = ''
as $$
  with p as materialized (
    select u.v::double precision as v, (u.i - 1)::integer as s
    from unnest(p_curve) with ordinality as u(v, i)
    where u.v is not null and u.v < 'Infinity'::real and u.v > '-Infinity'::real
  ),
  lo as materialized (select p.s, p.v from p order by p.v, p.s limit 1),
  hi as materialized (select max(p.v) as v from p where p.s >= (select lo.s from lo))
  select min(p.s)::integer
  from p
  where p.s >= (select lo.s from lo)
    and (select hi.v from hi) > (select lo.v from lo)
    and 100 * (p.v - (select lo.v from lo)) >= 99 * ((select hi.v from hi) - (select lo.v from lo))
$$;

revoke all on function private.lab_mdr_plateau_s(real[]) from public, anon, authenticated;

create or replace function public.app_lab_mdr_cure_times(p_part text)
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
    with measured as (
      select t.formula, t.set_minutes, t.temperature_c, t.test_date, f.no_swell,
             case when f.no_swell then null else t.t90_s end as t90_s,
             t.curve is not null as has_curve,
             array_length(t.curve, 1) - 1 - 300 as hold_s,
             case when f.no_swell or t.curve is null then null else private.lab_mdr_plateau_s(t.curve) end as reach_s
      from public.lab_mdr_tests t
      cross join lateral (
        select coalesce(p_part = 'F2' and (
                 (t.ml::double precision > 0 and t.mh::double precision - t.ml::double precision < 0.01 * t.ml::double precision)
                 or (t.t90_s is not null and t.t90_s >= t.set_minutes * 60 - 10)), false) as no_swell
      ) f
      where t.part = p_part
    ),
    grouped as (
      select m.formula, m.set_minutes, m.temperature_c,
             count(*)::integer as tests, max(m.test_date) as last_date,
             count(m.t90_s)::integer as t90_n, round(avg(m.t90_s))::integer as t90_avg, max(m.t90_s) as t90_max,
             (count(*) filter (where m.reach_s <= m.hold_s))::integer as plateau_n,
             round(avg(m.reach_s) filter (where m.reach_s <= m.hold_s))::integer as plateau_avg,
             max(m.reach_s) filter (where m.reach_s <= m.hold_s) as plateau_max,
             (count(*) filter (where m.reach_s > m.hold_s))::integer as not_flat,
             (count(*) filter (where m.no_swell))::integer as no_swell,
             (count(*) filter (where not m.no_swell and not m.has_curve))::integer as no_curve
      from measured m
      group by m.formula, m.set_minutes, m.temperature_c
    )
    select jsonb_agg(jsonb_build_object(
             'formula', g.formula, 'set_minutes', g.set_minutes, 'temperature_c', g.temperature_c,
             'tests', g.tests, 'last_date', g.last_date,
             't90_n', g.t90_n, 't90_avg', g.t90_avg, 't90_max', g.t90_max,
             'plateau_n', g.plateau_n, 'plateau_avg', g.plateau_avg, 'plateau_max', g.plateau_max,
             'not_flat', g.not_flat, 'no_swell', g.no_swell, 'no_curve', g.no_curve)
           order by g.formula, g.last_date desc, g.tests desc, g.set_minutes nulls last, g.temperature_c nulls last)
    from grouped g
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.app_lab_mdr_cure_times(text) from public, anon;
grant execute on function public.app_lab_mdr_cure_times(text) to authenticated;
