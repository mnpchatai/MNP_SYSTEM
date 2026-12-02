-- MNP LAB: รายงานทดสอบ MDR แสดง "แรงบิดเริ่มต้น" ของแต่ละการทดสอบ
--
-- แรงบิดเริ่มต้น = แรงบิดที่วินาทีที่ 0 ของกราฟ = สมาชิกตัวแรกของคอลัมน์ lab_mdr_tests.curve
-- (ไฟล์ F2 เริ่มต้นด้วยแถวเช่น "0 0.000 0 775.500" = 775.5 N.m) ตารางผลบนหน้าสูตรต้องการค่านี้ทุกแถว
-- แต่ feed ส่งกราฟให้เฉพาะวันเดียว จึงเพิ่มค่าเดียวนี้ให้แต่ละรายการใน tests แทนการส่งกราฟทั้งเส้น
--
-- ฟังก์ชัน app_lab_mdr_feed ด้านล่าง = นิยามเดียวกับใน 20261215010000_lab_mdr_tests.sql (ไม่มี migration ใดแก้ภายหลัง)
-- เพิ่มเพียงหนึ่งคีย์ในแต่ละรายการของ tests: 'start_torque' (null เมื่อแถวนั้นยังไม่มีกราฟ เช่น F2 ที่ยังไม่แนบกราฟ)
-- ลายเซ็น stable security definer search_path ว่าง การตรวจสิทธิ์ และ grant เหมือนเดิมทุกอย่าง
--
-- ใช้ร่วมกันได้ทั้งสองทาง: หน้าเว็บเดิมไม่ใช้คีย์เพิ่ม · หน้าเว็บใหม่ถือว่าไม่มีคีย์ = ไม่มีค่า (แสดง "–")
-- จึงใช้งานได้ทั้งก่อนและหลังนำ migration นี้ไปใช้จริง
--
-- Rollback: create or replace public.app_lab_mdr_feed(text, text, date) ด้วยเนื้อฟังก์ชันจาก 20261215010000_lab_mdr_tests.sql
-- (ไม่มีตารางหรือข้อมูลที่เปลี่ยน)

create or replace function public.app_lab_mdr_feed(p_part text, p_formula text default null, p_date date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_formula text := nullif(btrim(p_formula), '');
  v_date date;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if not private.can_access_lab() then raise exception 'NOT_AUTHORIZED'; end if;
  if p_part is null or p_part not in ('F1', 'F2') then raise exception 'LAB_MDR_INVALID_PART'; end if;
  if v_formula is not null and char_length(v_formula) > 40 then raise exception 'LAB_MDR_INVALID_FORMULA'; end if;
  if v_formula is not null then
    select coalesce(
      (select t.test_date from public.lab_mdr_tests t
        where t.part = p_part and t.formula = v_formula and t.test_date = p_date limit 1),
      (select max(t.test_date) from public.lab_mdr_tests t where t.part = p_part and t.formula = v_formula)
    ) into v_date;
  end if;
  return jsonb_build_object(
    'formulas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'formula', f.formula, 'tests', f.tests, 'days', f.days,
               'first_date', f.first_date, 'last_date', f.last_date) order by f.formula)
      from (
        select t.formula, count(*)::integer as tests, count(distinct t.test_date)::integer as days,
               min(t.test_date) as first_date, max(t.test_date) as last_date
        from public.lab_mdr_tests t where t.part = p_part group by t.formula
      ) f
    ), '[]'::jsonb),
    'tests', case when v_formula is null then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', t.id, 'machine_id', t.machine_id, 'test_date', t.test_date,
               'test_time', to_char(t.test_time, 'HH24:MI'), 'temperature_c', t.temperature_c,
               'set_minutes', t.set_minutes, 'ml', t.ml, 'mh', t.mh, 'ts1_s', t.ts1_s, 'ts2_s', t.ts2_s,
               't50_s', t.t50_s, 't90_s', t.t90_s, 'vc1', t.vc1, 'vc2', t.vc2, 'result', t.result,
               'start_torque', t.curve[1])
             order by t.test_date desc, t.test_time, t.machine_id)
      from public.lab_mdr_tests t where t.part = p_part and t.formula = v_formula
    ), '[]'::jsonb) end,
    'curve_date', v_date,
    'curves', case when v_date is null then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'curve', to_jsonb(t.curve)) order by t.test_time, t.machine_id)
      from public.lab_mdr_tests t
      where t.part = p_part and t.formula = v_formula and t.test_date = v_date and t.curve is not null
    ), '[]'::jsonb) end
  );
end;
$$;
revoke all on function public.app_lab_mdr_feed(text, text, date) from public, anon;
grant execute on function public.app_lab_mdr_feed(text, text, date) to authenticated;
