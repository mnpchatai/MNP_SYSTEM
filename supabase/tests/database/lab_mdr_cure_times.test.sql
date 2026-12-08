-- ทดสอบ 20270214010000_lab_mdr_cure_times.sql: คอลัมน์ "เงื่อนไขทดสอบ · t90 · นาทีที่กราฟนิ่ง" ของรายการสูตร MDR
--   private.lab_mdr_plateau_s และ app_lab_mdr_cure_times ต้องตรงกับกติกาของหน้าเว็บ (model.plateauOf / cureTimes)
--   บนชุดข้อมูลเดียวกับ scripts/tests/mdr-cure-fixture.mjs (CURE_VECTORS · CURE_ROWS · CURE_EXPECTED) — แก้ที่หนึ่งต้องแก้อีกที่
--   สิทธิ์: anon เรียกไม่ได้ · ผู้ไม่มีสิทธิ์ LAB ถูกปฏิเสธ · บัญชีดูอย่างเดียว (GODGAZ) อ่านได้ · security definer, search_path ว่าง, stable
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ของฟังก์ชัน -----------------------------------------------------
select ok(not has_function_privilege('anon', 'public.app_lab_mdr_cure_times(text)', 'execute'), 'anon cannot call the cure-time summary');
select ok(not has_function_privilege('public', 'public.app_lab_mdr_cure_times(text)', 'execute'), 'PUBLIC has no execute grant');
select ok(has_function_privilege('authenticated', 'public.app_lab_mdr_cure_times(text)', 'execute'),
  'signed-in users reach the RPC (it checks LAB access itself)');
select ok((select prosecdef from pg_proc where oid = 'public.app_lab_mdr_cure_times(text)'::regprocedure), 'the summary is security definer');
select ok((select proconfig @> array['search_path=""'] from pg_proc where oid = 'public.app_lab_mdr_cure_times(text)'::regprocedure),
  'the summary pins an empty search_path');
select ok((select provolatile = 's' from pg_proc where oid = 'public.app_lab_mdr_cure_times(text)'::regprocedure), 'the summary is stable (read only)');
select ok(not has_function_privilege('anon', 'private.lab_mdr_plateau_s(real[])', 'execute')
  and not has_function_privilege('authenticated', 'private.lab_mdr_plateau_s(real[])', 'execute')
  and not has_function_privilege('public', 'private.lab_mdr_plateau_s(real[])', 'execute'), 'the plateau helper is not callable by API roles');
select ok((select not prosecdef and provolatile = 'i' and proconfig @> array['search_path=""'] from pg_proc where oid = 'private.lab_mdr_plateau_s(real[])'::regprocedure),
  'the plateau helper is immutable, not security definer, with an empty search_path');

-- 2. กราฟของชุดทดสอบ (สูตรเดียวกับ cureCurve ใน mdr-cure-fixture.mjs) -------------------------------
-- s = วินาที (ตำแหน่งในอาร์เรย์ − 1) · 20 วินาทีแรกลดจาก 30 ลงสู่จุดต่ำสุด 5 ที่วินาทีที่ 20 แล้วขึ้นวินาทีละ 1 จนถึง top + 5
create function pg_temp.cure_curve(p_kind text, p_points integer, p_top integer default 400)
returns real[] language sql immutable as $$
  select array_agg((case
      when p_kind = 'flat' then 7
      when p_kind = 'spike' and s = 0 then 9999
      when s < 20 then 30 - s
      when p_kind = 'creep' then s - 15
      when p_kind = 'tenth' then least(50 + (s - 20), 450)::numeric / 10
      when p_kind = 'revert' and s > p_top + 20 then p_top + 5 - (s - p_top - 20) / 10
      else least(s - 15, p_top + 5)
    end)::real order by s)
  from generate_series(0, p_points - 1) s
$$;

-- 3. private.lab_mdr_plateau_s: วินาทีแรกหลังจุดต่ำสุดที่ถึง 99% ของช่วงต่ำสุด–สูงสุด (CURE_VECTORS) ----------------
select is(private.lab_mdr_plateau_s(pg_temp.cure_curve('plateau', 1801, 400)), 416, 'plateau: 99% of a rise of 400 is reached at second 416');
select is(private.lab_mdr_plateau_s(pg_temp.cure_curve('plateau', 1801, 300)), 317, 'plateau with a rise of 300');
select is(private.lab_mdr_plateau_s(pg_temp.cure_curve('plateau', 1801, 600)), 614, 'plateau with a rise of 600');
select is(private.lab_mdr_plateau_s(pg_temp.cure_curve('revert', 1801, 400)), 416, 'a curve that peaks then falls counts from its peak');
select is(private.lab_mdr_plateau_s(pg_temp.cure_curve('spike', 1801, 400)), 416, 'the die-closing spike at second 0 (before the lowest point) is not the peak');
select is(private.lab_mdr_plateau_s(pg_temp.cure_curve('creep', 1801)), 1783, 'a curve still rising reaches 99% only at the very end');
select is(private.lab_mdr_plateau_s(pg_temp.cure_curve('plateau', 241, 100)), 119, 'a 4-minute test');
select is(private.lab_mdr_plateau_s(pg_temp.cure_curve('plateau', 1801, 1494)), 1500, 'edge: exactly 5 minutes before the end');
select is(private.lab_mdr_plateau_s(pg_temp.cure_curve('plateau', 1801, 1495)), 1501, 'edge: one second inside the last 5 minutes');
select is(private.lab_mdr_plateau_s(pg_temp.cure_curve('tenth', 1801)), 417,
  'one-decimal values compare as stored (real): 44.6 is stored just under 99%, so second 417 as in the page');
select is(private.lab_mdr_plateau_s(pg_temp.cure_curve('flat', 1801)), null, 'a curve that never rises has no plateau');
select is(private.lab_mdr_plateau_s(null), null, 'no curve');
select is(private.lab_mdr_plateau_s('{}'::real[]), null, 'an empty curve');
select is(private.lab_mdr_plateau_s(array[null, 'NaN', 'Infinity', '-Infinity']::real[]), null, 'no usable point');
-- จุดที่อ่านไม่ได้ถูกข้าม ตำแหน่ง (วินาที) ของจุดอื่นไม่เลื่อน
select is(private.lab_mdr_plateau_s((
    select array_agg(case when i - 1 = 416 then null when i - 1 = 100 then 'NaN'::real else v end order by i)
    from unnest(pg_temp.cure_curve('plateau', 1801, 400)) with ordinality as u(v, i))), 417,
  'unusable points are skipped without shifting the seconds of the others');

-- 4. ผู้ใช้ทดสอบ ------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('88100000-0000-0000-0000-000000000001', 'lab-cure-admin@mnp.local', '{}'::jsonb),
  ('88100000-0000-0000-0000-000000000002', 'lab-cure-staff@mnp.local', '{}'::jsonb),
  ('88100000-0000-0000-0000-000000000003', 'lab-cure-godgaz@pilot.mnp.local', '{}'::jsonb);
update public.employees set auth_user_id = '88100000-0000-0000-0000-000000000001' where id = '50000000-0000-0000-0000-000000000001';
update public.employees set auth_user_id = '88100000-0000-0000-0000-000000000002' where id = '50000000-0000-0000-0000-000000000003';
-- GODGAZ = staff ที่อยู่ในรายชื่อดูอย่างเดียวของ LAB (private.lab_access_employee_nos)
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('88100000-0000-0000-0000-000000000011', 'GODGAZ', 'ก็อด', 'แก๊ส', 'lab-cure-godgaz@pilot.mnp.local', 'QA',
   '10000000-0000-0000-0000-000000000007', '20000000-0000-0000-0000-000000000001', '88100000-0000-0000-0000-000000000003');

-- 5. ข้อมูล (CURE_ROWS) · ทุกสูตรขึ้นต้นด้วย CURE ------------------------------------------------
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, t90_s, curve) values
  -- CURE1: สามเงื่อนไข · 30 นาที 155 °C (3 ครั้ง ล่าสุด) · 30 นาที 165 °C (วันเดียวกัน 1 ครั้ง) · 20 นาที 155 °C (เก่ากว่า)
  ('CURE1F1', 'CURE1', 'F1', '1', date '2026-11-10', '08:00', 155, 30, 1, 6, 200, pg_temp.cure_curve('plateau', 1801, 400)),
  ('CURE1F1', 'CURE1', 'F1', '2', date '2026-11-10', '08:00', 155, 30, 1, 6, 211, pg_temp.cure_curve('revert', 1801, 300)),
  ('CURE1F1', 'CURE1', 'F1', '3', date '2026-11-09', '08:00', 155, 30, 1, 6, null, pg_temp.cure_curve('spike', 1801, 600)),
  ('CURE1F1', 'CURE1', 'F1', '4', date '2026-11-10', '08:00', 165, 30, 1, 6, 180, pg_temp.cure_curve('plateau', 1801, 300)),
  ('CURE1F1', 'CURE1', 'F1', '5', date '2026-11-05', '08:00', 155, 20, 1, 6, 150, pg_temp.cure_curve('plateau', 1201, 400)),
  -- CURE2: ยังไม่นิ่ง 2 ครั้ง นิ่ง 1 ครั้ง
  ('CURE2F1', 'CURE2', 'F1', '1', date '2026-11-10', '08:00', 155, 30, 1, 6, 1200, pg_temp.cure_curve('creep', 1801)),
  ('CURE2F1', 'CURE2', 'F1', '2', date '2026-11-10', '08:00', 155, 30, 1, 6, 1210, pg_temp.cure_curve('creep', 1801)),
  ('CURE2F1', 'CURE2', 'F1', '3', date '2026-11-10', '08:00', 155, 30, 1, 6, 300, pg_temp.cure_curve('plateau', 1801, 400)),
  -- CURE4: แรงบิดไม่ขึ้น ไม่มี t90 · CURE5: ทดสอบ 4 นาที (สั้นกว่า 5 นาที = ยังไม่นิ่งเสมอ)
  ('CURE4F1', 'CURE4', 'F1', '1', date '2026-11-10', '08:00', 155, 30, 1, 6, null, pg_temp.cure_curve('flat', 1801)),
  ('CURE5F1', 'CURE5', 'F1', '1', date '2026-11-10', '08:00', 155, 4, 1, 6, 90, pg_temp.cure_curve('plateau', 241, 100)),
  -- CURE6: ยางไม่สุก (MH − ML 0.5 < 1 dNm) ไม่นับทั้ง t90 และกราฟนิ่ง · MH − ML 1 พอดี = สุก นับตามปกติ (20270215010000_lab_mdr_f1_mh_after_min.sql)
  ('CURE6F1', 'CURE6', 'F1', '1', date '2026-11-10', '08:00', 155, 30, 1, 1.5, 250, pg_temp.cure_curve('plateau', 1801, 400)),
  ('CURE6F1', 'CURE6', 'F1', '2', date '2026-11-10', '08:00', 155, 30, 1, 2, 300, pg_temp.cure_curve('plateau', 1801, 400)),
  -- CUREB1 (F2 · 30 นาที): ปกติมีกราฟ · ยางไม่พองตัวแบบ t90 ≥ 30 × 60 − 10 (มีกราฟ ไม่นับ)
  ('CUREB1F2', 'CUREB1', 'F2', '1', date '2026-11-10', '08:00', 155, 30, 1000, 2000, 600, pg_temp.cure_curve('plateau', 1801, 400)),
  ('CUREB1F2', 'CUREB1', 'F2', '2', date '2026-11-10', '08:00', 155, 30, 1000, 2000, 1790, pg_temp.cure_curve('plateau', 1801, 300));
-- ไม่มีไฟล์กราฟ: CUREB1 ไม่พองตัวแบบ MH − ML < 1% ของ ML และปกติที่ยังไม่แนบกราฟ
--   (F2 เท่านั้นที่ไม่มีกราฟได้: lab_mdr_tests_curve_f1 · CURE3 ของ CURE_ROWS จึงมีเฉพาะฝั่งหน้าเว็บ)
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, t90_s) values
  ('CUREB1F2', 'CUREB1', 'F2', '3', date '2026-11-10', '08:00', 155, 30, 1000, 1005, 500),
  ('CUREB1F2', 'CUREB1', 'F2', '4', date '2026-11-10', '08:00', 155, 30, 1000, 2000, 640);

-- 6. ผู้มีสิทธิ์ LAB ได้ผลตามกติกา ---------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"88100000-0000-0000-0000-000000000001","role":"authenticated"}', true);

select is((select jsonb_agg(u.item order by u.at) from jsonb_array_elements(public.app_lab_mdr_cure_times('F1')) with ordinality as u(item, at) where u.item->>'formula' like 'CURE%'),
  '[{"formula":"CURE1","set_minutes":30,"temperature_c":155,"tests":3,"last_date":"2026-11-10","t90_n":2,"t90_avg":206,"t90_max":211,"plateau_n":3,"plateau_avg":449,"plateau_max":614,"not_flat":0,"no_swell":0,"not_cured":0,"no_curve":0},
    {"formula":"CURE1","set_minutes":30,"temperature_c":165,"tests":1,"last_date":"2026-11-10","t90_n":1,"t90_avg":180,"t90_max":180,"plateau_n":1,"plateau_avg":317,"plateau_max":317,"not_flat":0,"no_swell":0,"not_cured":0,"no_curve":0},
    {"formula":"CURE1","set_minutes":20,"temperature_c":155,"tests":1,"last_date":"2026-11-05","t90_n":1,"t90_avg":150,"t90_max":150,"plateau_n":1,"plateau_avg":416,"plateau_max":416,"not_flat":0,"no_swell":0,"not_cured":0,"no_curve":0},
    {"formula":"CURE2","set_minutes":30,"temperature_c":155,"tests":3,"last_date":"2026-11-10","t90_n":3,"t90_avg":903,"t90_max":1210,"plateau_n":1,"plateau_avg":416,"plateau_max":416,"not_flat":2,"no_swell":0,"not_cured":0,"no_curve":0},
    {"formula":"CURE4","set_minutes":30,"temperature_c":155,"tests":1,"last_date":"2026-11-10","t90_n":0,"t90_avg":null,"t90_max":null,"plateau_n":0,"plateau_avg":null,"plateau_max":null,"not_flat":0,"no_swell":0,"not_cured":0,"no_curve":0},
    {"formula":"CURE5","set_minutes":4,"temperature_c":155,"tests":1,"last_date":"2026-11-10","t90_n":1,"t90_avg":90,"t90_max":90,"plateau_n":0,"plateau_avg":null,"plateau_max":null,"not_flat":1,"no_swell":0,"not_cured":0,"no_curve":0},
    {"formula":"CURE6","set_minutes":30,"temperature_c":155,"tests":2,"last_date":"2026-11-10","t90_n":1,"t90_avg":300,"t90_max":300,"plateau_n":1,"plateau_avg":416,"plateau_max":416,"not_flat":0,"no_swell":0,"not_cured":1,"no_curve":0}]'::jsonb,
  'F1: one row per formula and condition, the latest condition first (same day: more runs first), conditions never mixed, still-rising runs counted apart, not-cured runs (MH − ML under 1) left out of t90 and the plateau');
select is((select jsonb_agg(u.item order by u.at) from jsonb_array_elements(public.app_lab_mdr_cure_times('F2')) with ordinality as u(item, at) where u.item->>'formula' like 'CURE%'),
  '[{"formula":"CUREB1","set_minutes":30,"temperature_c":155,"tests":4,"last_date":"2026-11-10","t90_n":2,"t90_avg":620,"t90_max":640,"plateau_n":1,"plateau_avg":416,"plateau_max":416,"not_flat":0,"no_swell":2,"not_cured":0,"no_curve":1}]'::jsonb,
  'F2: no-swell runs (both rules) give neither t90 nor a plateau even with a curve; a normal run without a curve file keeps its t90');
select is(jsonb_typeof(public.app_lab_mdr_cure_times('F1')), 'array', 'the result is a JSON array');
select ok(not exists (select 1 from jsonb_array_elements(public.app_lab_mdr_cure_times('F2')) item where item->>'formula' in ('CURE1', 'CURE2', 'CURE4', 'CURE5')),
  'one part never returns the formulas of the other part');
select throws_ok($$ insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh) values ('CURE3F1', 'CURE3', 'F1', '1', date '2026-11-10', '08:00', 155, 30, 1, 6) $$,
  '42501', null, 'signed-in users cannot write the table directly');
select throws_ok($$ select public.app_lab_mdr_cure_times('F3') $$, 'LAB_MDR_INVALID_PART', 'an unknown part is refused');
select throws_ok($$ select public.app_lab_mdr_cure_times(null) $$, 'LAB_MDR_INVALID_PART', 'a missing part is refused');
select throws_ok($$ select private.lab_mdr_plateau_s(array[1, 2]::real[]) $$, '42501', null, 'signed-in users cannot call the plateau helper directly');

-- บัญชีดูอย่างเดียวอ่านได้เหมือนฟีด
select set_config('request.jwt.claims', '{"sub":"88100000-0000-0000-0000-000000000003","role":"authenticated"}', true);
select lives_ok($$ select public.app_lab_mdr_cure_times('F1') $$, 'the view-only LAB account (GODGAZ) can read the summary');

-- 7. ผู้ไม่มีสิทธิ์ถูกปฏิเสธ -------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"88100000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_cure_times('F1') $$, 'NOT_AUTHORIZED', 'staff without LAB access cannot read');
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_cure_times('F1') $$, 'AUTH_REQUIRED', 'a call without a subject is refused');
reset role;

set local role anon;
select throws_ok($$ select public.app_lab_mdr_cure_times('F1') $$, '42501', null, 'anon is refused by the grant');
reset role;

-- 8. admin ที่ปิดใช้งานแล้วเสียสิทธิ์ทันที ------------------------------------------------------
update public.employees set is_active = false where id = '50000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"88100000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_cure_times('F1') $$, 'NOT_AUTHORIZED', 'an inactive admin immediately loses the right to read');
reset role;

select * from finish();
rollback;
