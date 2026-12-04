-- MNP LAB · รายงานทดสอบ MDR: คอลัมน์ "นอกช่วง (30 วัน)" ของรายการสูตรคำนวณในฐานข้อมูลครั้งเดียวต่อชุดทดสอบ
-- เดิม (PR #501) หน้าเว็บอ่าน app_lab_mdr_feed ทีละสูตรแล้วคำนวณเอง จำนวนคำขอโตตามจำนวนสูตร
--
-- app_lab_mdr_out_of_range(p_part) อ่านอย่างเดียว คืน jsonb อาร์เรย์ [{ formula, count }] เรียงตามสูตร ทุกสูตรของชุดนั้น
--   count = จำนวนครั้งทดสอบใน 30 วันล่าสุดที่มีผลทดสอบของสูตร ที่ค่าใดค่าหนึ่งอยู่นอกช่วงปกติ (นับหนึ่งครั้งต่อหนึ่งครั้งทดสอบ)
--   count = null เมื่อไม่มีครั้งไหนใน 30 วันนั้นที่มีช่วงปกติให้เทียบ (หน้าเว็บแสดง "–" ยังไม่มีช่วงปกติ)
-- กติกาเดียวกับหน้าเว็บ (modules/lab-mdr-views.js outOfRangeRuns + modules/lab-mdr-model.js normalBand, applyDisplayRules) ทุกข้อ:
--   ค่า = MH−ML, ts2, t90 (ค่าที่ไม่มี = ไม่นับ · F2 ไม่มี ts2 จึงไม่นับเอง)
--   ช่วงปกติ = AVG ± 2SD (SD ของตัวอย่าง n−1) ต่อ สูตร × ค่า × เงื่อนไข (เวลาทดสอบ, อุณหภูมิ) จากทุกครั้งของสูตร ไม่ขึ้นกับช่วงวัน
--   มีช่วงเมื่อ n ≥ 10, ค่าไม่เท่ากันทุกค่า (max > min เทียบตรงทุกหลัก) และ SD > 0 · ขอบล่างไม่ต่ำกว่า 0 · นอกช่วง = น้อยกว่าขอบล่าง หรือมากกว่าขอบบน
--   (stddev_samp ของค่าทศนิยมที่เท่ากันหมด เช่น MH−ML 14.42 ×12 อาจไม่ใช่ 0 พอดีจากการปัดเศษ จึงต้องตรวจ max > min ก่อน)
--   F2 ยางไม่พองตัว (ML > 0 และ MH − ML < 1% ของ ML หรือ t90 ≥ เวลาทดสอบ × 60 − 10 วินาที) = ไม่นับ t90 ทั้งในช่วงปกติและการเทียบ (ML/MH ยังนับ)
--   30 วันล่าสุด = 30 วันที่ (test_date) ล่าสุดที่สูตรนั้นมีผล ไม่ใช่วันปฏิทิน
-- MH−ML ลบแบบ numeric (ตรงทุกหลัก) แล้วจึงแปลงเป็น double precision · หน้าเว็บปัด MH−ML ที่ทศนิยม 6 ตำแหน่ง (model.metricValue) จึงได้ double ตัวเดียวกัน
-- AVG/SD ของ Postgres ปัดเศษต่างจากหน้าเว็บในหลักท้าย ๆ ผลจึงต่างได้เฉพาะค่าที่อยู่บนขอบช่วงพอดีในระดับทศนิยมหลักที่ 12 ขึ้นไป
-- (ค่าที่เท่ากันหมดเป็น double ตัวเดียวกันทั้งสองฝั่ง ตรวจด้วย max > min จึงไม่ต่าง)
--
-- สิทธิ์: ตรวจเหมือน app_lab_mdr_feed (20270205010000_lab_mdr_batch_lot.sql) ตามลำดับ auth.uid(), private.can_access_lab(), ชุดทดสอบ
-- บัญชีดูอย่างเดียว (private.lab_access_employee_nos) อ่านได้เหมือนฟีด · security definer เพราะตาราง lab_mdr_tests ไม่ให้ authenticated อ่านตรง
--
-- ย้อนกลับ: drop function public.app_lab_mdr_out_of_range(text); — ไม่มีตารางหรือข้อมูลเปลี่ยน
-- หน้าเว็บที่ยังไม่มีฟังก์ชันนี้ในฐานข้อมูล (PGRST202) กลับไปอ่านทีละสูตรแบบเดิม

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
      select t.id, t.formula, t.set_minutes, t.temperature_c,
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
      select b.id, b.formula, b.set_minutes, b.temperature_c, b.day_rank, m.metric, m.value
      from base b
      cross join lateral (values ('delta', b.delta), ('ts2', b.ts2), ('t90', b.t90)) as m(metric, value)
      where m.value is not null
    ),
    bands as (
      select v.formula, v.set_minutes, v.temperature_c, v.metric,
             count(*) >= 10 and max(v.value) > min(v.value) and coalesce(stddev_samp(v.value), 0) > 0 as has_band,
             greatest(0, avg(v.value) - 2 * coalesce(stddev_samp(v.value), 0)) as low,
             avg(v.value) + 2 * coalesce(stddev_samp(v.value), 0) as high
      from vals v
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
