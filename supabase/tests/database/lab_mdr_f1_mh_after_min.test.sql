-- ทดสอบ 20270215010000_lab_mdr_f1_mh_after_min.sql
--   อัปโหลด: F1 ที่ค่าสูงสุดอยู่ที่วินาที 0 (ปิดแม่พิมพ์) รับ MH = ค่าสูงสุดตั้งแต่จุดต่ำสุด ปฏิเสธ MH = ค่าสูงสุดของทั้งกราฟ
--   แก้ข้อมูล: private.lab_mdr_f1_recompute_mh แก้เฉพาะแถวที่ MH เดิมมาจากยอดก่อนจุดต่ำสุด ค่าตรงกับ model.cureFromCurve ของหน้าเว็บ
--     (กราฟชุดเดียวกับ scripts/tests/lab-mdr-model.test.mjs) บันทึก audit_logs · รันซ้ำไม่เปลี่ยนอะไร · ไม่แตะ F2 และแถวที่ถูกอยู่แล้ว
--   ยางไม่สุก (F1 MH − ML < 1 dNm): ไม่นับ t90 ใน app_lab_mdr_out_of_range, private.lab_mdr_trend_days, app_lab_mdr_cure_times (นับ not_cured)
--     MH − ML 1 พอดี (เทียบแบบ numeric) และ F2 ไม่เข้ากติกานี้
--   สิทธิ์: ฟังก์ชันแก้ข้อมูลเรียกผ่าน API ไม่ได้ · RPC ที่ถูกแทนที่ยังเป็น security definer, search_path ว่าง, grant เดิม
--   ข้อมูลทั้งหมดเป็นข้อมูลสมมติ (สูตร X…)
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ -------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'private.lab_mdr_f1_recompute_mh()', 'execute')
          and not has_function_privilege('authenticated', 'private.lab_mdr_f1_recompute_mh()', 'execute')
          and not has_function_privilege('public', 'private.lab_mdr_f1_recompute_mh()', 'execute'),
  'the data-fix function is not callable by API roles');
select ok((select not prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = 'private.lab_mdr_f1_recompute_mh()'::regprocedure),
  'the data-fix function is not security definer and pins an empty search_path');
select ok((select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
           where oid in ('public.app_lab_mdr_upload(jsonb)'::regprocedure, 'public.app_lab_mdr_out_of_range(text)'::regprocedure,
                         'public.app_lab_mdr_cure_times(text)'::regprocedure, 'private.lab_mdr_trend_days(text,text)'::regprocedure)),
  'the replaced functions stay security definer with an empty search_path');
select ok(not has_function_privilege('anon', 'public.app_lab_mdr_upload(jsonb)', 'execute')
          and not has_function_privilege('public', 'public.app_lab_mdr_upload(jsonb)', 'execute')
          and has_function_privilege('authenticated', 'public.app_lab_mdr_upload(jsonb)', 'execute')
          and not has_function_privilege('anon', 'public.app_lab_mdr_cure_times(text)', 'execute')
          and has_function_privilege('authenticated', 'public.app_lab_mdr_cure_times(text)', 'execute')
          and not has_function_privilege('anon', 'public.app_lab_mdr_out_of_range(text)', 'execute')
          and has_function_privilege('authenticated', 'public.app_lab_mdr_out_of_range(text)', 'execute')
          and not has_function_privilege('authenticated', 'private.lab_mdr_trend_days(text,text)', 'execute'),
  'grants are unchanged: signed-in users reach the RPCs, anon and PUBLIC do not, the private helper stays private');

-- 2. ผู้ใช้ทดสอบ และกราฟ --------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('88200000-0000-0000-0000-000000000001', 'lab-mh-admin@mnp.local', '{}'::jsonb),
  ('88200000-0000-0000-0000-000000000002', 'lab-mh-staff@mnp.local', '{}'::jsonb);
update public.employees set auth_user_id = '88200000-0000-0000-0000-000000000001' where id = '50000000-0000-0000-0000-000000000001';
update public.employees set auth_user_id = '88200000-0000-0000-0000-000000000002' where id = '50000000-0000-0000-0000-000000000003';

-- กราฟ A (60 วินาที): ปิดแม่พิมพ์ที่วินาที 0 = 12 (สูงสุดของทั้งกราฟ) ลดลงถึงต่ำสุด 2 ที่วินาที 5 แล้วขึ้นวินาทีละ 0.25 จนคงที่ 8.5
--   model.cureFromCurve: ML 2 · MH 8.5 · ts1 9 · ts2 13 · t50 18 · t90 29 (กติกาเดิม MH 12 · t50 25 · t90 ไม่มีค่า)
create function pg_temp.curve_a() returns real[] language sql immutable as $$
  select array_agg((case when s < 5 then 12 - 2 * s else least(2 + (s - 5) * 0.25, 8.5) end)::real order by s) from generate_series(0, 59) s
$$;
-- กราฟ D (ยางไม่สุก): เริ่ม 10.6 ลดถึง 9.0 ที่วินาที 5 แล้วขึ้นเล็กน้อยถึง 9.7 · cureFromCurve: ML 9 · MH 9.7 · ts1/ts2 ไม่มี · t50 8 · t90 10
create function pg_temp.curve_d() returns real[] language sql immutable as $$
  select '{10.6,9.8,9.3,9.1,9.05,9.0,9.1,9.3,9.5,9.6,9.65,9.7,9.7}'::real[] || array_fill(9.7::real, array[47])
$$;
-- กราฟ B (ปกติ): ลดจาก 3 ถึงต่ำสุด 2 ที่วินาที 5 แล้วขึ้นถึง 8.5 · ค่าสูงสุดอยู่หลังจุดต่ำสุด (ผลเหมือนกติกาเดิม)
create function pg_temp.curve_b() returns real[] language sql immutable as $$
  select array_agg((case when s < 5 then 3 - 0.2 * s else least(2 + (s - 5) * 0.25, 8.5) end)::real order by s) from generate_series(0, 59) s
$$;
create function pg_temp.upload_item(p_machine text, p_mh numeric, p_t50 integer, p_t90 integer) returns jsonb language sql as $$
  select jsonb_build_object('name', 'XMHUPF1', 'machine_id', p_machine, 'test_date', '2026-11-02', 'test_time', '08:00',
    'temperature_c', 155, 'set_minutes', 1, 'ml', 2, 'mh', p_mh, 'ts1_s', 9, 'ts2_s', 13, 't50_s', p_t50, 't90_s', p_t90,
    'vc1', null, 'vc2', null, 'result', 'OK', 'header', '{}'::jsonb,
    'curve', (select jsonb_agg(case when s < 5 then 12 - 2 * s else least(2 + (s - 5) * 0.25, 8.5) end order by s) from generate_series(0, 59) s))
$$;
grant execute on function pg_temp.upload_item(text, numeric, integer, integer) to authenticated;

-- 3. อัปโหลด: MH = ค่าสูงสุดตั้งแต่จุดต่ำสุด --------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"88200000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is((public.app_lab_mdr_upload(jsonb_build_array(pg_temp.upload_item('1', 8.5, 18, 29)))->>'inserted')::integer, 1,
  'a curve that starts high at second 0: MH = the highest torque after the lowest point is accepted');
select throws_ok($$ select public.app_lab_mdr_upload(jsonb_build_array(pg_temp.upload_item('2', 12, 25, null))) $$,
  'LAB_MDR_INVALID_TEST', 'MH = the die-closing peak at second 0 (the old rule) is refused');
select throws_ok($$ select public.app_lab_mdr_upload(jsonb_build_array(pg_temp.upload_item('3', 8.4, 18, 29))) $$,
  'LAB_MDR_INVALID_TEST', 'MH below the highest torque after the lowest point is still refused');
select throws_ok($$ select public.app_lab_mdr_upload(jsonb_build_array(jsonb_set(pg_temp.upload_item('4', 8.5, 18, 29), '{ml}', '2.5'))) $$,
  'LAB_MDR_INVALID_TEST', 'ML must still be the lowest torque of the curve');
-- staff ที่ไม่มีสิทธิ์ LAB ยังถูกปฏิเสธ
select set_config('request.jwt.claims', '{"sub":"88200000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_upload(jsonb_build_array(pg_temp.upload_item('5', 8.5, 18, 29))) $$,
  'NOT_AUTHORIZED', 'staff without LAB access still cannot upload');
select throws_ok($$ select private.lab_mdr_f1_recompute_mh() $$, '42501', null, 'signed-in users cannot run the data fix');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select jsonb_build_array(mh, t50_s, t90_s) from public.lab_mdr_tests where test_name = 'XMHUPF1'), '[8.5, 18, 29]'::jsonb,
  'the accepted upload is stored as sent');

-- 4. แก้ข้อมูลที่เก็บด้วยกติกาเดิม (ใส่ตรงเหมือนแถวที่ migration พบ · ไม่มีผู้ใช้ = เหมือนตอน migration) --------------------------
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, ts1_s, ts2_s, t50_s, t90_s, curve) values
  -- A: MH เดิม = ยอดตอนปิดแม่พิมพ์
  ('XFIXAF1', 'XFIXA', 'F1', '1', date '2026-11-03', '08:00', 155, 1, 2, 12, 9, 13, 25, null, pg_temp.curve_a()),
  -- D: ยางไม่สุก MH เดิม 10.6 · t50/t90 ไม่มีค่า
  ('XFIXDF1', 'XFIXD', 'F1', '1', date '2026-11-03', '08:00', 155, 1, 9, 10.6, null, null, null, null, pg_temp.curve_d()),
  -- B: ปกติ (ค่าสูงสุดหลังจุดต่ำสุด) · C: กราฟ A ที่ MH ถูกอยู่แล้ว (อัปโหลดด้วยกติกาใหม่) · E: F2 ไม่อยู่ในกติกานี้
  ('XFIXBF1', 'XFIXB', 'F1', '1', date '2026-11-03', '08:00', 155, 1, 2, 8.5, 9, 13, 18, 29, pg_temp.curve_b()),
  ('XFIXCF1', 'XFIXC', 'F1', '1', date '2026-11-03', '08:00', 155, 1, 2, 8.5, 9, 13, 18, 29, pg_temp.curve_a()),
  ('XFIXEF2', 'XFIXE', 'F2', '1', date '2026-11-03', '08:00', 155, 1, 2, 12, null, null, 25, null, pg_temp.curve_a());

select is(private.lab_mdr_f1_recompute_mh(), 2, 'two F1 results had MH from the peak before the lowest point');
select is((select jsonb_build_array(ml, mh, ts1_s, ts2_s, t50_s, t90_s) from public.lab_mdr_tests where test_name = 'XFIXAF1'),
  '[2, 8.5, 9, 13, 18, 29]'::jsonb, 'A: MH, ts and t recomputed like model.cureFromCurve, ML unchanged');
select is((select jsonb_build_array(ml, mh, ts1_s, ts2_s, t50_s, t90_s) from public.lab_mdr_tests where test_name = 'XFIXDF1'),
  '[9, 9.7, null, null, 8, 10]'::jsonb, 'D (not cured): MH 9.7 not 10.6, t50/t90 now exist, ts1/ts2 never reached');
select is((select jsonb_agg(jsonb_build_array(test_name, mh, t50_s, t90_s) order by test_name) from public.lab_mdr_tests where test_name in ('XFIXBF1', 'XFIXCF1', 'XFIXEF2', 'XMHUPF1')),
  '[["XFIXBF1", 8.5, 18, 29], ["XFIXCF1", 8.5, 18, 29], ["XFIXEF2", 12, 25, null], ["XMHUPF1", 8.5, 18, 29]]'::jsonb,
  'normal curves, rows already right and F2 are not touched');
select is((select metadata->'old' from public.audit_logs where action = 'LAB_MDR_RECOMPUTE_MH' and entity_id = (select id::text from public.lab_mdr_tests where test_name = 'XFIXAF1')),
  '{"mh": 12, "ts1_s": 9, "ts2_s": 13, "t50_s": 25, "t90_s": null}'::jsonb, 'the old values are kept in audit_logs');
select is((select metadata->'new' from public.audit_logs where action = 'LAB_MDR_RECOMPUTE_MH' and entity_id = (select id::text from public.lab_mdr_tests where test_name = 'XFIXAF1')),
  '{"mh": 8.5, "ts1_s": 9, "ts2_s": 13, "t50_s": 18, "t90_s": 29}'::jsonb, 'and the new values');
select is((select count(*) from public.audit_logs where action = 'LAB_MDR_RECOMPUTE_MH' and entity_type = 'lab_mdr_tests' and actor_id is null), 2::bigint,
  'one audit row per fixed result, no actor (migration)');
select is(private.lab_mdr_f1_recompute_mh(), 0, 'running again changes nothing');
select is((select count(*) from public.audit_logs where action = 'LAB_MDR_RECOMPUTE_MH'), 2::bigint, 'and writes no audit row');
select is((select jsonb_build_array(mh, t50_s, t90_s) from public.lab_mdr_tests where test_name = 'XFIXAF1'), '[8.5, 18, 29]'::jsonb, 'values stay after the second run');

-- 5. ยางไม่สุก (F1 MH − ML < 1) ----------------------------------------------------------------------
-- XNC2: ทุกครั้ง MH − ML 0.5 / 0.6 · XNC3: เหมือนกันแต่ MH − ML 1.5 / 1.6 · 13 วัน t90 100 / 104 สลับกัน วันที่ 13 = 900
--   ช่วงอ้างอิงอัตโนมัติ = วันที่ 1–10 · ถ้านับ t90 วันที่ 13 นอกช่วง (XNC3 = 1) · ยางไม่สุกไม่นับ t90 และ MH−ML ของวันที่ 13 อยู่ในช่วง (XNC2 = 0)
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, t90_s, curve)
select f.name || 'F1', f.name, 'F1', g::text, date '2026-10-01' + (g - 1), '08:00', 155, 5, 1,
       f.base + case when g % 2 = 1 then 0.5 else 0.6 end, case when g = 13 then 900 when g % 2 = 1 then 100 else 104 end, array_fill(1::real, array[10])
from (values ('XNC2', 1), ('XNC3', 2)) as f(name, base), generate_series(1, 13) g;
-- XNC5: MH − ML = 1 พอดี (8.001 − 7.001 เป็น numeric) = สุก นับ t90
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, t90_s, curve)
values ('XNC5F1', 'XNC5', 'F1', '1', date '2026-10-01', '08:00', 155, 5, 7.001, 8.001, 120, array_fill(1::real, array[10]));
-- XNC4 (F2): MH − ML 0.6 แต่ไม่ต่ำกว่า 1% ของ ML (0.5) = ไม่ใช่ยางไม่พองตัว และกติกายางไม่สุกไม่ใช้กับ F2
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, t90_s)
values ('XNC4F2', 'XNC4', 'F2', '1', date '2026-10-01', '08:00', 155, 30, 50, 50.6, 300);

select is((select count(*) from private.lab_mdr_trend_days('F1', 'XNC2') where metric = 't90_s'), 0::bigint, 'trend: no t90 point for a formula that never cured');
select is((select count(*) from private.lab_mdr_trend_days('F1', 'XNC2') where metric = 'mh'), 13::bigint, 'trend: ML/MH of those tests still count');
select is((select count(*) from private.lab_mdr_trend_days('F1', 'XNC3') where metric = 't90_s'), 13::bigint, 'trend: t90 of cured tests counts');
select is((select k from private.lab_mdr_trend_days('F1', 'XNC5') where metric = 't90_s'), 120000000::numeric, 'trend: a rise of exactly 1 dNm is cured');
select is((select count(*) from private.lab_mdr_trend_days('F2', 'XNC4') where metric = 't90_s'), 1::bigint, 'trend: the cure rule is not applied to F2');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"88200000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is((select (item->>'count')::integer from jsonb_array_elements(public.app_lab_mdr_out_of_range('F1')) item where item->>'formula' = 'XNC2'), 0,
  'out of range: the t90 of a test that did not cure is not compared');
select is((select (item->>'count')::integer from jsonb_array_elements(public.app_lab_mdr_out_of_range('F1')) item where item->>'formula' = 'XNC3'), 1,
  'out of range: the same t90 of a cured test is outside the reference range');
select is((select jsonb_build_array(item->'not_cured', item->'t90_n', item->'tests', item->'no_curve')
           from jsonb_array_elements(public.app_lab_mdr_cure_times('F1')) item where item->>'formula' = 'XNC2'),
  '[13, 0, 13, 0]'::jsonb, 'cure times: every test of XNC2 is counted as not cured, none in t90');
select is((select jsonb_build_array(item->'not_cured', item->'t90_n') from jsonb_array_elements(public.app_lab_mdr_cure_times('F1')) item where item->>'formula' = 'XNC3'),
  '[0, 13]'::jsonb, 'cure times: cured tests keep their t90');
select is((select jsonb_build_array(item->'not_cured', item->'t90_n') from jsonb_array_elements(public.app_lab_mdr_cure_times('F1')) item where item->>'formula' = 'XNC5'),
  '[0, 1]'::jsonb, 'cure times: a rise of exactly 1 dNm is cured');
select is((select jsonb_build_array(item->'not_cured', item->'no_swell', item->'t90_n', item->'no_curve')
           from jsonb_array_elements(public.app_lab_mdr_cure_times('F2')) item where item->>'formula' = 'XNC4'),
  '[0, 0, 1, 1]'::jsonb, 'cure times: F2 always reports 0 not cured and keeps its own rule');
-- ผู้ไม่มีสิทธิ์ LAB ยังถูกปฏิเสธที่ RPC ที่ถูกแทนที่
select set_config('request.jwt.claims', '{"sub":"88200000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_out_of_range('F1') $$, 'NOT_AUTHORIZED', 'staff without LAB access cannot read out-of-range counts');
select throws_ok($$ select public.app_lab_mdr_cure_times('F1') $$, 'NOT_AUTHORIZED', 'staff without LAB access cannot read cure times');
reset role;

set local role anon;
select throws_ok($$ select public.app_lab_mdr_cure_times('F1') $$, '42501', null, 'anon is refused by the grant');
reset role;

select * from finish();
rollback;
