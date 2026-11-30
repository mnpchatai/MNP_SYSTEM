-- ต้นทุนการผลิต เฟส 4: ต้นทุนรวมต่อชิ้น (#/cost?item= · หน้าเว็บอย่างเดียว ไม่มี migration)
--   หน้าเว็บคิดยอดจาก RPC ที่มีอยู่แล้วเท่านั้น: app_rf_cost_data (ราคา สูตร ล็อตผสม) · app_rf_labour (อัตราค่าแรง + เวลามาตรฐาน) · app_bom_master (ชิ้นงาน BOM ผลรายวัน)
--   ตรวจว่าตัวเลขต้นทุนยังออกเฉพาะผู้เห็นต้นทุน (ผู้จัดการทั่วไป · ผู้จัดการโรงงาน · admin · แผนก PP) และถูกปฏิเสธ / ซ่อนสำหรับคนอื่น
--   (ผู้ช่วยผู้จัดการโรงงานนอก PP · หัวหน้าแผนก GR · แผนก ST · พนักงานทั่วไป · แผนก RB เห็นเวลามาตรฐานแต่ไม่เห็นอัตรา) · ข้อมูลทดสอบสมมติทั้งหมด
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. บัญชีทดสอบและตัวช่วย ---------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values ('8f400000-0000-0000-0000-000000000001', 'rollup-admin@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8f400000-0000-0000-0000-000000000101', 'ROLLUP-ADMIN', 'Rollup', 'Admin', 'rollup-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8f400000-0000-0000-0000-000000000001');
insert into public.employees (employee_no, first_name, last_name, email, job_title, department_id, role_id, is_active, is_test)
select v.no, 'ทดสอบ', v.last_name, lower(v.no) || '@sandbox.local', v.last_name || ' (ทดสอบ)', d.id, r.id, false, true
from (values ('SBX-ADMIN-R', 'ผู้ดูแลระบบ', 'MGT', 'admin'),
             ('SBX-FT-AFM-R', 'ผู้ช่วย ผจก.โรงงาน', 'FT', 'assistant_factory_manager')) v(no, last_name, dept, role)
join public.departments d on d.code = v.dept
join public.roles r on r.code = v.role;
select is((select count(*)::integer from public.employees where employee_no in ('SBX-ADMIN-R', 'SBX-FT-AFM-R')), 2, 'the two extra test personas exist');
select is((select count(*)::integer from public.employees where is_test and employee_no in
            ('SBX-PP-STAFF', 'SBX-RB-STAFF', 'SBX-ST-STAFF', 'SBX-WH-STAFF', 'SBX-FT-FM', 'SBX-MGT-GM', 'SBX-GR-AMGR')), 7,
  'the seeded personas this test needs exist');
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select set_config('test.today', to_char((now() at time zone 'Asia/Bangkok')::date, 'YYYY-MM-DD'), true);

create schema rollup_t;
grant usage on schema rollup_t to authenticated;
create function rollup_t.bver() returns bigint language sql stable as $$ select (public.app_bom_master() ->> 'version')::bigint $$;
create function rollup_t.item(p_code text) returns jsonb language sql stable as $$
  select i from jsonb_array_elements(public.app_bom_master() -> 'items') i where i ->> 'code' = p_code
$$;
grant execute on all functions in schema rollup_t to authenticated;

-- 2. ข้อมูลตั้งต้นของโหมดทดสอบ: อัตราค่าแรงหนึ่งแถว · ของซื้อที่มีต้นทุนต่อหน่วย ------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"8f400000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select public.app_sandbox_enter(current_setting('test.p_sbx_mgt_gm')::uuid);
select lives_ok($$ select public.app_rf_labour_rate_save('GR', 50, current_setting('test.today')::date) $$, 'the general manager enters a GR labour rate');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select lives_ok($$ select public.app_bom_save_master(jsonb_build_object('items', jsonb_build_object('upsert', jsonb_build_array(
    '{"code":"P-R-BOX","kind":"PURCHASED","name":"กล่องสมมติ","ownerDept":"ST","uom":"box","weightG":0,"rubber":null,"legacyCodes":[],"active":true,"group":"TOY","unitCost":4.5}'::jsonb))),
    rollup_t.bver(), 'saveItem') $$, 'PP staff save a purchased item with a unit cost');

-- 3. ผู้เห็นต้นทุน: ได้ข้อมูลต้นทุน อัตราค่าแรง และต้นทุนต่อหน่วย ------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select ok(public.app_rf_cost_data() ?& array['prices', 'materials', 'recipes', 'lots'], 'PP staff get the cost data (prices, materials, recipes, mixing lots)');
select is((public.app_rf_labour() -> 'rates' -> 0 ->> 'departmentCode'), 'GR', 'PP staff get the labour rates');
select is((rollup_t.item('P-R-BOX') ->> 'unitCost')::numeric, 4.5::numeric, 'PP staff read the unit cost');
select public.app_sandbox_enter(current_setting('test.p_sbx_mgt_gm')::uuid);
select ok(public.app_rf_cost_data() ?& array['prices', 'materials', 'recipes', 'lots'], 'the general manager gets the cost data');
select is(jsonb_array_length(public.app_rf_labour() -> 'rates'), 1, 'and the labour rates');
select is((rollup_t.item('P-R-BOX') ->> 'unitCost')::numeric, 4.5::numeric, 'and the unit cost');
select public.app_sandbox_enter(current_setting('test.p_sbx_ft_fm')::uuid);
select ok(public.app_rf_cost_data() ?& array['prices', 'materials', 'recipes', 'lots'], 'the factory manager gets the cost data');
select is(jsonb_array_length(public.app_rf_labour() -> 'rates'), 1, 'and the labour rates');
select is((rollup_t.item('P-R-BOX') ->> 'unitCost')::numeric, 4.5::numeric, 'and the unit cost');
select public.app_sandbox_enter(current_setting('test.p_sbx_admin_r')::uuid);
select ok(public.app_rf_cost_data() ?& array['prices', 'materials', 'recipes', 'lots'], 'the admin gets the cost data');
select is(public.app_rf_labour() -> 'canSeeRates', 'true'::jsonb, 'and is told the rates are visible');
select is(jsonb_array_length(public.app_rf_labour() -> 'rates'), 1, 'and gets them');
select is((rollup_t.item('P-R-BOX') ->> 'unitCost')::numeric, 4.5::numeric, 'and the unit cost');

-- 4. คนอื่น: ไม่ได้ข้อมูลต้นทุน ไม่ได้อัตราค่าแรง ไม่ได้ต้นทุนต่อหน่วย ---------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_ft_afm_r')::uuid);
select throws_ok($$ select public.app_rf_cost_data() $$, 'RF_FORBIDDEN', 'the assistant factory manager outside PP gets no cost data');
select throws_ok($$ select public.app_rf_labour() $$, 'RF_FORBIDDEN', 'nor labour data');
select ok(rollup_t.item('P-R-BOX') is not null and not (rollup_t.item('P-R-BOX') ? 'unitCost'), 'and reads the item without its unit cost');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select throws_ok($$ select public.app_rf_cost_data() $$, 'RF_FORBIDDEN', 'a GR department head gets no cost data');
select throws_ok($$ select public.app_rf_labour() $$, 'RF_FORBIDDEN', 'nor labour data');
select ok(rollup_t.item('P-R-BOX') is not null and not (rollup_t.item('P-R-BOX') ? 'unitCost'), 'and reads the item without its unit cost');
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select throws_ok($$ select public.app_rf_cost_data() $$, 'RF_FORBIDDEN', 'ST staff get no cost data (they see raw-material prices only)');
select throws_ok($$ select public.app_rf_labour() $$, 'RF_FORBIDDEN', 'nor labour data');
select ok(rollup_t.item('P-R-BOX') is not null and not (rollup_t.item('P-R-BOX') ? 'unitCost'), 'and read the item without its unit cost');
select public.app_sandbox_enter(current_setting('test.p_sbx_wh_staff')::uuid);
select throws_ok($$ select public.app_rf_cost_data() $$, 'RF_FORBIDDEN', 'an ordinary employee (WH staff) gets no cost data');
select throws_ok($$ select public.app_rf_labour() $$, 'RF_FORBIDDEN', 'nor labour data');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_cost_data() $$, 'RF_FORBIDDEN', 'RB staff get no cost data');
select is(public.app_rf_labour() -> 'rates', '[]'::jsonb, 'RB staff read the time standards but no labour rate');
select is(public.app_rf_labour() -> 'canSeeRates', 'false'::jsonb, 'and are told the rates are hidden');
select ok(rollup_t.item('P-R-BOX') is not null and not (rollup_t.item('P-R-BOX') ? 'unitCost'), 'and read the item without its unit cost');

-- 5. นอกโหมดทดสอบ / ไม่มี session --------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_admin_r')::uuid);
select lives_ok('select public.app_sandbox_exit()', 'the admin leaves test mode');
select throws_ok($$ select public.app_rf_cost_data() $$, 'RF_TEST_MODE_ONLY', 'outside test mode the cost data is closed');
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select public.app_rf_cost_data() $$, 'AUTH_REQUIRED', 'no session, no cost data');
select throws_ok($$ select public.app_rf_labour() $$, 'AUTH_REQUIRED', 'no session, no labour data');

select * from finish();
rollback;
