-- ทดสอบ 20270216010000_ncr_lab_lots.sql: public.app_ncr_lab_lots (NCR ↔ ผล Lab MDR ตามล็อตยาง · รอบ 1 เฉพาะ admin)
--   1) โครงสร้างและ grant: security definer · search_path ว่าง · stable · ด่าน lab-only · anon / PUBLIC เรียกไม่ได้
--   2) อนุญาต: admin ได้ผลสามระดับ match / near (โม่-เส้น, สูตรใกล้เคียง) / none ตามกติกา และค่าเฉลี่ยไม่นับ t90 ของยางไม่สุก/ไม่พองตัว
--   3) ปฏิเสธ: พนักงาน QA · ผจก.โรงงาน · บัญชี lab-only · ผู้ไม่มี sub · anon · admin ในโหมดทดสอบ · NCR ที่ไม่มี
--   4) ตรวจ p_lots เข้ม: รูปแบบผิด ค่านอกช่วง หรือสูตรที่ NCR ใบนั้นไม่ได้เขียนถึง = NCR_LAB_LOTS_INVALID
-- สูตรของชุดทดสอบขึ้นต้นด้วย NLT (ไม่ชนข้อมูลอื่น)
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ของฟังก์ชัน -----------------------------------------------------
select ok(not has_function_privilege('anon', 'public.app_ncr_lab_lots(uuid, jsonb)', 'execute'), 'anon cannot call the lot lookup');
select ok(not has_function_privilege('public', 'public.app_ncr_lab_lots(uuid, jsonb)', 'execute'), 'PUBLIC has no execute grant');
select ok(has_function_privilege('authenticated', 'public.app_ncr_lab_lots(uuid, jsonb)', 'execute'),
  'signed-in users reach the RPC (it checks admin itself)');
select ok((select p.prosecdef and p.proconfig = array['search_path=""'] and p.provolatile = 's'
             and position('perform private.lab_only_block();' in p.prosrc) > 0
           from pg_proc p where p.oid = 'public.app_ncr_lab_lots(uuid, jsonb)'::regprocedure),
  'security definer, empty search_path, stable (read only), with the lab-only gate');
select ok(not has_table_privilege('authenticated', 'public.lab_mdr_tests', 'select'),
  'the Lab results table itself stays closed to signed-in users');

-- 2. ผู้ใช้ทดสอบ ------------------------------------------------------------------------
-- 1 admin · 2 พนักงาน QA (ผู้ออก NCR) · 3 ผจก.โรงงาน · 4 บัญชี lab-only (MNPLAB001) · 5 พนักงาน RB
insert into auth.users (id, email, raw_user_meta_data) values
  ('8a200000-0000-0000-0000-000000000001', 'nlt-admin@mnp.local', '{}'::jsonb),
  ('8a200000-0000-0000-0000-000000000002', 'nlt-qa@mnp.local', '{}'::jsonb),
  ('8a200000-0000-0000-0000-000000000003', 'nlt-fm@mnp.local', '{}'::jsonb),
  ('8a200000-0000-0000-0000-000000000004', 'mnplab001-nlt@pilot.mnp.local', '{}'::jsonb),
  ('8a200000-0000-0000-0000-000000000005', 'nlt-rb@mnp.local', '{}'::jsonb);
insert into public.employees (id, employee_no, first_name, last_name, email, department_id, role_id, auth_user_id) values
  ('8a200000-0000-0000-0000-000000000101', 'NLT-ADMIN', 'ทดสอบ', 'แอดมิน', 'nlt-admin@mnp.local',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8a200000-0000-0000-0000-000000000001'),
  ('8a200000-0000-0000-0000-000000000102', 'NLT-QA', 'ทดสอบ', 'พนักงาน QA', 'nlt-qa@mnp.local',
   (select id from public.departments where code = 'QA'), (select id from public.roles where code = 'staff'), '8a200000-0000-0000-0000-000000000002'),
  ('8a200000-0000-0000-0000-000000000103', 'NLT-FM', 'ทดสอบ', 'ผจก.โรงงาน', 'nlt-fm@mnp.local',
   (select id from public.departments where code = 'FT'), (select id from public.roles where code = 'factory_manager'), '8a200000-0000-0000-0000-000000000003'),
  ('8a200000-0000-0000-0000-000000000104', 'MNPLAB001', 'แล็บ', 'หนึ่ง', 'mnplab001-nlt@pilot.mnp.local',
   (select id from public.departments where code = 'QA'), (select id from public.roles where code = 'admin'), '8a200000-0000-0000-0000-000000000004'),
  ('8a200000-0000-0000-0000-000000000105', 'NLT-RB', 'ทดสอบ', 'พนักงาน RB', 'nlt-rb@mnp.local',
   (select id from public.departments where code = 'RB'), (select id from public.roles where code = 'staff'), '8a200000-0000-0000-0000-000000000005');

create function pg_temp.act(p_n integer) returns void language sql as $$
  select set_config('request.jwt.claims',
    '{"sub":"8a200000-0000-0000-0000-' || lpad(p_n::text, 12, '0') || '","role":"authenticated"}', true)
$$;
create function pg_temp.lot(p_formula text, p_date text, p_mill integer default null, p_strand integer default null)
returns jsonb language sql immutable as $$
  select jsonb_build_object('formula', p_formula, 'production_date', p_date, 'mill', p_mill, 'strand', p_strand)
$$;

-- bad(p_lots) = ข้อความที่ RPC ปฏิเสธ หรือ 'accepted'
create function pg_temp.bad(p_lots jsonb) returns text language plpgsql as $$
begin
  perform public.app_ncr_lab_lots(current_setting('test.nlt_ncr')::uuid, p_lots);
  return 'accepted';
exception when others then
  return sqlerrm;
end;
$$;
grant execute on function pg_temp.act(integer), pg_temp.lot(text, text, integer, integer), pg_temp.bad(jsonb) to authenticated;
select set_config('test.nlt_persona', (select id::text from public.employees where employee_no = 'SBX-RB-STAFF'), true);

-- 3. ผล Lab ของชุดทดสอบ -----------------------------------------------------------------
-- NLT0005 ผลิต 2026-11-19: โม่ 1 เส้น 2 = F1 สามครั้ง (หนึ่งครั้งยางไม่สุก) + F2 สองครั้ง (หนึ่งครั้งยางไม่พองตัว)
--   · โม่ 2 เส้น 1 = F1 หนึ่งครั้ง · หนึ่งครั้งมีวันผลิตแต่ไม่มีโม่-เส้น · ผลิต 2026-11-20 = หนึ่งครั้ง ไม่มีโม่-เส้น
-- NLT0007 มีผลของวันอื่นเท่านั้น
insert into public.lab_mdr_tests
  (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, t90_s, curve,
   production_date, lot_mill, lot_strand, lot_specimen, lot_report_id, lot_source_file, lot_set_at) values
  ('NLT0005F1', 'NLT0005', 'F1', '121', date '2026-11-21', '08:00', 155, 30, 1, 9, 100, array_fill(1::real, array[10]), date '2026-11-19', 1, 2, 1, '121', 'NLT0005F1 19-11-26.xls', now()),
  ('NLT0005F1', 'NLT0005', 'F1', '122', date '2026-11-21', '08:10', 155, 30, 2, 11, 130, array_fill(1::real, array[10]), date '2026-11-19', 1, 2, 2, '122', 'NLT0005F1 19-11-26.xls', now()),
  ('NLT0005F1', 'NLT0005', 'F1', '123', date '2026-11-21', '08:20', 155, 30, 1, 1.5, 250, array_fill(1::real, array[10]), date '2026-11-19', 1, 2, 3, '123', 'NLT0005F1 19-11-26.xls', now()),
  ('NLT0005F1', 'NLT0005', 'F1', '211', date '2026-11-21', '08:30', 155, 30, 1, 6, 200, array_fill(1::real, array[10]), date '2026-11-19', 2, 1, 1, '211', 'NLT0005F1 19-11-26.xls', now()),
  ('NLT0005F1', 'NLT0005', 'F1', '900', date '2026-11-21', '08:40', 155, 30, 3, 8, 300, array_fill(1::real, array[10]), date '2026-11-19', null, null, null, '900', 'NLT0005F1 19-11-26.xls', now()),
  ('NLT0005F1', 'NLT0005', 'F1', '901', date '2026-11-22', '08:00', 155, 30, 1, 6, 210, array_fill(1::real, array[10]), date '2026-11-20', null, null, null, '901', 'NLT0005F1 20-11-26.xls', now()),
  ('NLT0005F2', 'NLT0005', 'F2', '121', date '2026-11-21', '09:00', 155, 30, 1000, 2500, 600, null, date '2026-11-19', 1, 2, 1, '121', 'NLT0005F2 19-11-26.xls', now()),
  ('NLT0005F2', 'NLT0005', 'F2', '122', date '2026-11-21', '09:10', 155, 30, 1000, 1005, 500, null, date '2026-11-19', 1, 2, 2, '122', 'NLT0005F2 19-11-26.xls', now()),
  ('NLT0007F1', 'NLT0007', 'F1', '111', date '2026-11-12', '08:00', 155, 30, 1, 6, 200, array_fill(1::real, array[10]), date '2026-11-10', 1, 1, 1, '111', 'NLT0007F1 10-11-26.xls', now());
-- ผลที่ยังไม่มีวันผลิต (ยังไม่มีไฟล์รายงาน) ไม่เข้าเกณฑ์ใด
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, t90_s, curve) values
  ('NLT0005F1', 'NLT0005', 'F1', '999', date '2026-11-19', '08:00', 155, 30, 1, 6, 200, array_fill(1::real, array[10]));

-- 4. NCR ของชุดทดสอบ (ออกโดยพนักงาน QA) -------------------------------------------------
set local role authenticated;
select pg_temp.act(2);
select set_config('test.nlt_ncr', (public.app_ncr_issue('ยางท่อนทดสอบ NLT', 100, 10, 'ท่อน', 'in_process', 'DIM',
  'ยางแข็งกว่าปกติ พบที่ NLT005-19-11-26 1-1 และ NLT0005-20-11-26 2-2, NLT0007-27-11-26-1(1-1), NLT0009-01-11-26',
  'P-100', 'ลูกค้า ก', 'C-1', 'PO-1', 'nlt0005-19-11-26 1-2,3-1', 20, 2) ->> 'id'), true);
select set_config('test.nlt_other', (public.app_ncr_issue('ชิ้นงานอื่น', 100, 10, 'ชิ้น', 'in_process', 'DIM',
  'ขนาดไม่ได้ตามแบบ วัดได้ 11.2 มม. สเปค 10±0.5 มม.', 'P-200', 'ลูกค้า ข', 'C-2', 'PO-2', '1297 ,1298', 20, 2) ->> 'id'), true);

-- 5. admin ได้ผลตามกติกา ----------------------------------------------------------------
select pg_temp.act(1);
select is(public.app_ncr_lab_lots(current_setting('test.nlt_ncr')::uuid, '[]'::jsonb), '[]'::jsonb, 'no lots asked = empty answer');

select is(public.app_ncr_lab_lots(current_setting('test.nlt_ncr')::uuid, jsonb_build_array(pg_temp.lot('NLT0005', '2026-11-19', 1, 2))),
  '[{"formula":"NLT0005","production_date":"2026-11-19","mill":1,"strand":2,"level":"match","lab_formula":"NLT0005","near":null,
     "parts":[{"part":"F1","tests":3,"ml":1.3333,"mh":7.1667,"t90_s":115.0,"t90_n":2,"not_cured":1,"no_swell":0},
              {"part":"F2","tests":2,"ml":1000,"mh":1752.5,"t90_s":600,"t90_n":1,"not_cured":0,"no_swell":1}]}]'::jsonb,
  'match: formula + production date + mill-strand; not-cured and did-not-swell tests are counted but their t90 is not averaged');

select is(public.app_ncr_lab_lots(current_setting('test.nlt_ncr')::uuid, jsonb_build_array(pg_temp.lot('NLT0005', '2026-11-19', 3, 1))),
  '[{"formula":"NLT0005","production_date":"2026-11-19","mill":3,"strand":1,"level":"near","lab_formula":"NLT0005","parts":[],
     "near":{"kind":"lots","tests":7,"lots":[{"mill":1,"strand":2},{"mill":2,"strand":1}]}}]'::jsonb,
  'near: the production day has results but not that mill-strand; the ones that exist are listed');

select is(public.app_ncr_lab_lots(current_setting('test.nlt_ncr')::uuid, jsonb_build_array(pg_temp.lot('NLT0005', '2026-11-19'))),
  '[{"formula":"NLT0005","production_date":"2026-11-19","mill":null,"strand":null,"level":"match","lab_formula":"NLT0005","near":null,
     "parts":[{"part":"F1","tests":5,"ml":1.6,"mh":7.1,"t90_s":182.5,"t90_n":4,"not_cured":1,"no_swell":0},
              {"part":"F2","tests":2,"ml":1000,"mh":1752.5,"t90_s":600,"t90_n":1,"not_cured":0,"no_swell":1}]}]'::jsonb,
  'a lot without mill-strand matches at formula + production date (every test of that day, none without a production date)');

select is(public.app_ncr_lab_lots(current_setting('test.nlt_ncr')::uuid, jsonb_build_array(pg_temp.lot('NLT0005', '2026-11-20', 2, 2))),
  '[{"formula":"NLT0005","production_date":"2026-11-20","mill":2,"strand":2,"level":"near","lab_formula":"NLT0005","parts":[],
     "near":{"kind":"lots","tests":1,"lots":[]}}]'::jsonb,
  'near: the day has results that carry no mill-strand');

select is(public.app_ncr_lab_lots(current_setting('test.nlt_ncr')::uuid, jsonb_build_array(pg_temp.lot('NLT005', '2026-11-19', 1, 1))),
  '[{"formula":"NLT005","production_date":"2026-11-19","mill":1,"strand":1,"level":"near","lab_formula":null,"parts":[],
     "near":{"kind":"formula","formulas":[{"formula":"NLT0005","tests":7}]}}]'::jsonb,
  'near: the typed formula does not exist, the one differing only by leading zeros is suggested (not applied)');

select is(public.app_ncr_lab_lots(current_setting('test.nlt_ncr')::uuid,
    jsonb_build_array(pg_temp.lot('NLT0007', '2026-11-27', 1, 1), pg_temp.lot('NLT0009', '2026-11-01'), pg_temp.lot('NLT0005', '2026-11-19', 2, 1))),
  '[{"formula":"NLT0007","production_date":"2026-11-27","mill":1,"strand":1,"level":"none","lab_formula":null,"parts":[],"near":null},
    {"formula":"NLT0009","production_date":"2026-11-01","mill":null,"strand":null,"level":"none","lab_formula":null,"parts":[],"near":null},
    {"formula":"NLT0005","production_date":"2026-11-19","mill":2,"strand":1,"level":"match","lab_formula":"NLT0005","near":null,
     "parts":[{"part":"F1","tests":1,"ml":1,"mh":6,"t90_s":200,"t90_n":1,"not_cured":0,"no_swell":0}]}]'::jsonb,
  'none: a known formula without results for that production date, and an unknown formula with nothing close; answers keep the order asked');

-- 6. ตรวจ p_lots ----------------------------------------------------------------------
select is(pg_temp.bad(null), 'NCR_LAB_LOTS_INVALID', 'missing lots refused');
select is(pg_temp.bad('{}'::jsonb), 'NCR_LAB_LOTS_INVALID', 'an object instead of an array refused');
select is(pg_temp.bad('"NLT0005"'::jsonb), 'NCR_LAB_LOTS_INVALID', 'a string instead of an array refused');
select is(pg_temp.bad((select jsonb_agg(pg_temp.lot('NLT0005', '2026-11-19', 1, 2)) from generate_series(1, 31))), 'NCR_LAB_LOTS_INVALID', '31 lots refused');
select is(pg_temp.bad((select jsonb_agg(pg_temp.lot('NLT0005', '2026-11-19', 1, 2)) from generate_series(1, 30))), 'accepted', '30 lots accepted');
select is(pg_temp.bad('["NLT0005"]'::jsonb), 'NCR_LAB_LOTS_INVALID', 'an item that is not an object refused');
select is(pg_temp.bad(jsonb_build_array(pg_temp.lot('NLT0005', '2026-11-19', 1, 2) || '{"part":"F1"}'::jsonb)), 'NCR_LAB_LOTS_INVALID', 'an extra key refused');
select is(pg_temp.bad(jsonb_build_array(pg_temp.lot('NLT0005', '2026-11-19', 1, 2) - 'strand')), 'NCR_LAB_LOTS_INVALID', 'a missing key refused');
select is(pg_temp.bad(jsonb_build_array(pg_temp.lot('nlt0005', '2026-11-19', 1, 2))), 'NCR_LAB_LOTS_INVALID', 'a lower-case formula refused');
select is(pg_temp.bad(jsonb_build_array(pg_temp.lot('NLT0005'' OR 1=1', '2026-11-19', 1, 2))), 'NCR_LAB_LOTS_INVALID', 'a formula with other characters refused');
select is(pg_temp.bad(jsonb_build_array(pg_temp.lot('NLT0005', '2026-11-19', 1, 2) || '{"formula":5}'::jsonb)), 'NCR_LAB_LOTS_INVALID', 'a formula that is not a string refused');
select is(pg_temp.bad(jsonb_build_array(pg_temp.lot('NLT0005', '19-11-26', 1, 2))), 'NCR_LAB_LOTS_INVALID', 'a date that is not YYYY-MM-DD refused');
select is(pg_temp.bad(jsonb_build_array(pg_temp.lot('NLT0005', '2026-02-30', 1, 2))), 'NCR_LAB_LOTS_INVALID', 'an impossible date refused, not a raw error');
select is(pg_temp.bad(jsonb_build_array(pg_temp.lot('NLT0005', '2026-13-01', 1, 2))), 'NCR_LAB_LOTS_INVALID', 'month 13 refused');
select is(pg_temp.bad(jsonb_build_array(pg_temp.lot('NLT0005', '1999-12-31', 1, 2))), 'NCR_LAB_LOTS_INVALID', 'a date before 2000 refused');
select is(pg_temp.bad(jsonb_build_array(pg_temp.lot('NLT0005', '2100-01-01', 1, 2))), 'NCR_LAB_LOTS_INVALID', 'a date after 2099 refused');
select is(pg_temp.bad(jsonb_build_array(pg_temp.lot('NLT0005', '2026-11-19', 0, 2))), 'NCR_LAB_LOTS_INVALID', 'mill 0 refused');
select is(pg_temp.bad(jsonb_build_array(pg_temp.lot('NLT0005', '2026-11-19', 1, 10))), 'NCR_LAB_LOTS_INVALID', 'strand 10 refused');
select is(pg_temp.bad(jsonb_build_array(pg_temp.lot('NLT0005', '2026-11-19', 1, null))), 'NCR_LAB_LOTS_INVALID', 'a mill without a strand refused');
select is(pg_temp.bad(jsonb_build_array(pg_temp.lot('NLT0005', '2026-11-19', null, 2))), 'NCR_LAB_LOTS_INVALID', 'a strand without a mill refused');
select is(pg_temp.bad('[{"formula":"NLT0005","production_date":"2026-11-19","mill":1.5,"strand":2}]'::jsonb), 'NCR_LAB_LOTS_INVALID', 'a fractional mill refused');
select is(pg_temp.bad('[{"formula":"NLT0005","production_date":"2026-11-19","mill":"1","strand":"2"}]'::jsonb), 'NCR_LAB_LOTS_INVALID', 'mill and strand as strings refused');
-- สูตรต้องอยู่ในข้อความของ NCR ใบนั้น: ใบที่ไม่ได้เขียนถึงสูตรขอผลของสูตรนั้นไม่ได้
select throws_ok(format($$ select public.app_ncr_lab_lots(%L::uuid, jsonb_build_array(pg_temp.lot('NLT0005', '2026-11-19', 1, 2))) $$, current_setting('test.nlt_other')),
  'NCR_LAB_LOTS_INVALID', 'a formula the NCR does not mention is refused');
select is(pg_temp.bad(jsonb_build_array(pg_temp.lot('NLT0005', '2026-11-19', 1, 2), pg_temp.lot('NLT0001', '2026-11-19'))), 'NCR_LAB_LOTS_INVALID',
  'one bad item refuses the whole call (no partial answer)');
select throws_ok($$ select public.app_ncr_lab_lots('8a200000-0000-0000-0000-00000000ffff'::uuid, '[]'::jsonb) $$, 'NCR_NOT_FOUND', 'an unknown NCR is refused');
select throws_ok($$ select public.app_ncr_lab_lots(null, '[]'::jsonb) $$, 'NCR_NOT_FOUND', 'a missing NCR id is refused');

-- 7. ผู้ที่ไม่ใช่ admin ถูกปฏิเสธ (แม้เห็น NCR ใบนั้นได้) --------------------------------------
select pg_temp.act(2);
select throws_ok(format($$ select public.app_ncr_lab_lots(%L::uuid, '[]'::jsonb) $$, current_setting('test.nlt_ncr')),
  'NOT_AUTHORIZED', 'QA staff (the reporter, who can open the NCR) cannot read Lab results through it');
select pg_temp.act(3);
select throws_ok(format($$ select public.app_ncr_lab_lots(%L::uuid, jsonb_build_array(pg_temp.lot('NLT0005', '2026-11-19', 1, 2))) $$, current_setting('test.nlt_ncr')),
  'NOT_AUTHORIZED', 'the factory manager cannot');
select pg_temp.act(5);
select throws_ok(format($$ select public.app_ncr_lab_lots(%L::uuid, '[]'::jsonb) $$, current_setting('test.nlt_ncr')),
  'NOT_AUTHORIZED', 'RB staff cannot');
select pg_temp.act(4);
select throws_ok(format($$ select public.app_ncr_lab_lots(%L::uuid, '[]'::jsonb) $$, current_setting('test.nlt_ncr')),
  '42501', 'LAB_ONLY_ACCOUNT', 'a lab-only account is stopped by the lab-only gate even with the admin role');
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok(format($$ select public.app_ncr_lab_lots(%L::uuid, '[]'::jsonb) $$, current_setting('test.nlt_ncr')),
  'AUTH_REQUIRED', 'a call without a subject is refused');
reset role;
set local role anon;
select throws_ok(format($$ select public.app_ncr_lab_lots(%L::uuid, '[]'::jsonb) $$, current_setting('test.nlt_ncr')),
  '42501', null, 'anon is refused by the grant');
reset role;

-- 8. admin ในโหมดทดสอบ: ผล Lab เป็นข้อมูลจริง ไม่เปิดให้ ---------------------------------------
set local role authenticated;
select pg_temp.act(1);
select public.app_sandbox_enter(current_setting('test.nlt_persona')::uuid);
select throws_ok(format($$ select public.app_ncr_lab_lots(%L::uuid, '[]'::jsonb) $$, current_setting('test.nlt_ncr')),
  'SANDBOX_MODULE_UNSUPPORTED', 'an admin in test mode is refused');
select public.app_sandbox_exit();
select is(public.app_ncr_lab_lots(current_setting('test.nlt_ncr')::uuid, '[]'::jsonb), '[]'::jsonb, 'and allowed again after leaving test mode');
reset role;

-- 9. ไม่มีอะไรถูกเขียน ------------------------------------------------------------------
select is((select lot_no from public.ncr_reports where id = current_setting('test.nlt_ncr')::uuid), 'nlt0005-19-11-26 1-2,3-1',
  'the lot text of the NCR is kept exactly as typed');
select is((select count(*) from public.lab_mdr_tests where formula like 'NLT%'), 10::bigint, 'Lab results are untouched');

select * from finish();
rollback;
