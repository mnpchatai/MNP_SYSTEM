-- RubberFlow ผสมยางตามจริง: หนึ่งบันทึกการผสมต่อหนึ่งชุดผสม (20270307010000_rf_batch_mixing.sql)
-- ตรวจทั้งอนุญาตและปฏิเสธ: โครงสร้างและสิทธิ์ · ค่ามาตรฐานของสูตร 2-4 แถว · batchNo (ไม่ส่ง / เศษ / นอกช่วง / ถูกถือแล้ว / ชนในคำสั่งเดียว / RF_STALE)
-- · ส่วนบังคับและไม่บังคับ · กัก Dump temp · ยอดต่อชุด · ใบเบิก issued จนครบชุด · แก้ / ยกเลิกล็อตรายชุดและล็อตเดิม · ยกเลิกใบเบิก
-- · เพดานรับเคมีคืนของ WO ที่ยกเลิก · รับคืนของ WO ที่ปิดแล้ว (เฉพาะใบของคลัง RB) · ยกเลิกล็อตผสมหลังคืนเคมี · ข้อมูลต้นทุนต่อชุด
-- (authenticated อ่านตาราง rf_* ตรงไม่ได้ จึงอ่านตารางและแก้ข้อมูลตั้งต้นด้วย reset role เสมอ)
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ ------------------------------------------------------------------------------------------------------
select ok(pg_get_constraintdef((select c.oid from pg_constraint c where c.conrelid = 'public.rf_recipes'::regclass and c.conname = 'rf_recipes_stages_check'))
          like '%jsonb_array_length(stages) >= 2%jsonb_array_length(stages) <= 4%',
  'a recipe revision holds 2 to 4 standard rows');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
           where p.oid in ('private.rf_mixing_lots(public.rf_requisitions)'::regprocedure,
                           'private.rf_save_recipes(uuid,boolean,jsonb,bigint,bigint)'::regprocedure,
                           'private.rf_lot_values(text,jsonb,numeric,numeric,numeric,public.rf_requisitions,public.rf_orders,boolean)'::regprocedure,
                           'private.rf_save_lots(public.employees,text,boolean,boolean,text,jsonb,bigint,bigint)'::regprocedure,
                           'private.rf_correct_lot(public.employees,text,text,jsonb,bigint,bigint)'::regprocedure,
                           'private.rf_cancel_requisition(public.employees,text,jsonb,bigint,bigint)'::regprocedure,
                           'private.rf_return_requisitions(public.employees,text,jsonb,bigint,bigint)'::regprocedure,
                           'public.app_rf_cost_data()'::regprocedure)),
  'the new helper and the replaced functions are security definer with an empty search_path');
select ok(not exists (
    select 1 from pg_proc p
    where p.pronamespace = 'private'::regnamespace
      and p.proname in ('rf_mixing_lots', 'rf_save_recipes', 'rf_lot_values', 'rf_save_lots', 'rf_correct_lot', 'rf_cancel_requisition', 'rf_return_requisitions')
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))),
  'neither anon nor authenticated may execute the helper or the replaced private functions');
select ok(has_function_privilege('authenticated', 'public.app_rf_cost_data()', 'execute')
      and not has_function_privilege('anon', 'public.app_rf_cost_data()', 'execute'),
  'the cost reader keeps its grants');
set local role authenticated;
select throws_ok($$ select * from private.rf_mixing_lots(null::public.rf_requisitions) $$, '42501', null, 'a signed-in client cannot call the helper');
set local role anon;
select throws_ok($$ select * from private.rf_mixing_lots(null::public.rf_requisitions) $$, '42501', null, 'nor can an anonymous one');
reset role;

-- 2. บัญชีทดสอบและตัวช่วย ----------------------------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values ('8f170000-0000-0000-0000-000000000001', 'rfmix-admin@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8f170000-0000-0000-0000-000000000101', 'RFMIX-ADMIN', 'Rfmix', 'Admin', 'rfmix-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8f170000-0000-0000-0000-000000000001');
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select set_config('test.now_ms', (extract(epoch from now()) * 1000)::bigint::text, true);

create schema bm_t;
grant usage on schema bm_t to authenticated;
create function bm_t.rver() returns bigint language sql stable as $$ select (public.app_rf_master() ->> 'version')::bigint $$;
create function bm_t.rf(p_changes jsonb, p_action text, p_base bigint default null) returns jsonb language sql volatile as $$
  select public.app_rf_save(p_changes, coalesce(p_base, bm_t.rver()), p_action)
$$;
create function bm_t.rec(p_list text, p_id text) returns jsonb language sql stable as $$
  select x from jsonb_array_elements(public.app_rf_master() -> p_list) x where x ->> 'id' = p_id
$$;
create function bm_t.lot(p_id text) returns jsonb language sql stable as $$ select bm_t.rec('lots', p_id) $$;
create function bm_t.req(p_id text) returns jsonb language sql stable as $$ select bm_t.rec('requisitions', p_id) $$;
-- 'สถานะ/ล็อตที่ครบ' ของใบเบิก
create function bm_t.req_state(p_id text) returns text language sql stable as $$
  select (bm_t.req(p_id) ->> 'status') || '/' || coalesce(bm_t.req(p_id) ->> 'consumedBy', '-')
$$;
create function bm_t.mlot(p_no text) returns jsonb language sql stable as $$
  select x from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = p_no
$$;
-- ค่ามาตรฐาน / ค่าที่บันทึกของแต่ละส่วน
create function bm_t.s0(p_min numeric default 12) returns jsonb language sql immutable as $$ select jsonb_build_object('stage', 0, 'mixMin', p_min) $$;
create function bm_t.s1(p_dump numeric default 115) returns jsonb language sql immutable as $$
  select jsonb_build_object('stage', 1, 'mixerTemp', 80, 'dumpTemp', p_dump, 'mixMin', 3) $$;
create function bm_t.s2(p_dump numeric default 140) returns jsonb language sql immutable as $$
  select jsonb_build_object('stage', 2, 'mixerTemp', 90, 'dumpTemp', p_dump, 'mixMin', 2) $$;
create function bm_t.s3(p_dump numeric default 95) returns jsonb language sql immutable as $$
  select jsonb_build_object('stage', 3, 'mixerTemp', 60, 'dumpTemp', p_dump, 'mixMin', 2) $$;
create function bm_t.all4() returns jsonb language sql stable as $$ select jsonb_build_array(bm_t.s0(), bm_t.s1(), bm_t.s2(), bm_t.s3()) $$;
create function bm_t.two() returns jsonb language sql stable as $$ select jsonb_build_array(bm_t.s1(), bm_t.s2()) $$;
-- ขั้นผสมที่บันทึกตั้งแต่ 20270309010000 มี at by machine shift (auto) ที่เซิร์ฟเวอร์ประทับ: ตัดออกเพื่อเทียบเฉพาะค่าที่บันทึก
create function bm_t.plain(p_stages jsonb) returns jsonb language sql immutable as $$
  select jsonb_agg(t.e - array['at', 'by', 'machine', 'shift', 'auto'] order by t.ord) from jsonb_array_elements(p_stages) with ordinality as t(e, ord)
$$;
create function bm_t.params(p_id text) returns jsonb language sql stable as $$
  select (bm_t.lot(p_id) -> 'params') || jsonb_build_object('stages', bm_t.plain(bm_t.lot(p_id) -> 'params' -> 'stages'))
$$;
-- แถวล็อตผสมที่ client ส่ง
create function bm_t.row(p_id text, p_req text, p_params jsonb, p_good numeric default 48, p_scrap numeric default 0) returns jsonb language sql stable as $$
  select jsonb_build_object('id', p_id, 'stage', 'mixing', 'uom', 'kg', 'machine', 'KN-01', 'shift', 'D',
    'sources', jsonb_build_array(jsonb_build_object('type', 'requisition', 'id', p_req)),
    'params', p_params, 'goodQty', p_good, 'scrapQty', p_scrap, 'scrapReason', '', 'qc', 'pass')
$$;
create function bm_t.batch(p_no jsonb, p_stages jsonb) returns jsonb language sql immutable as $$
  select jsonb_build_object('batchNo', p_no, 'std', null, 'stages', p_stages)
$$;
create function bm_t.lots(p_rows jsonb, p_base bigint default null) returns jsonb language sql volatile as $$
  select bm_t.rf(jsonb_build_object('lots', jsonb_build_object('upsert', p_rows)), 'recordMixing', p_base)
$$;
create function bm_t.mix(p_id text, p_req text, p_no integer, p_stages jsonb, p_good numeric default 48, p_scrap numeric default 0, p_base bigint default null)
returns jsonb language sql volatile as $$
  select bm_t.lots(jsonb_build_array(bm_t.row(p_id, p_req, bm_t.batch(to_jsonb(p_no), p_stages), p_good, p_scrap)), p_base)
$$;
-- พารามิเตอร์ดิบ (ใช้ทดสอบการปฏิเสธ)
create function bm_t.try(p_req text, p_params jsonb, p_good numeric default 48, p_scrap numeric default 0) returns jsonb language sql volatile as $$
  select bm_t.lots(jsonb_build_array(bm_t.row('MX-TRY', p_req, p_params, p_good, p_scrap)))
$$;
-- แถวที่มีเครื่องหมาย
create function bm_t.fix(p_list text, p_id text, p_patch jsonb, p_action text, p_reason text default 'ทดสอบแก้ไข') returns jsonb language sql volatile as $$
  select bm_t.rf(jsonb_build_object(p_list, jsonb_build_object('upsert', jsonb_build_array(
    bm_t.rec(p_list, p_id) || p_patch
    || jsonb_build_object(case when p_action like 'cancel%' then 'cancel' else 'correction' end, jsonb_build_object('reason', p_reason))))), p_action)
$$;
create function bm_t.fix_stages(p_id text, p_stages jsonb, p_extra jsonb default '{}'::jsonb) returns jsonb language sql volatile as $$
  select bm_t.fix('lots', p_id, jsonb_build_object('params', (bm_t.lot(p_id) -> 'params') || jsonb_build_object('stages', p_stages)) || p_extra, 'correctLot')
$$;
create function bm_t.changes(p_id text) returns jsonb language sql stable as $$ select bm_t.lot(p_id) -> 'corrections' -> -1 -> 'changes' $$;
-- รับเคมีคืน: p_a = MAT-A · p_b = MAT-B (บรรทัดของใบเรียง MAT-A แล้ว MAT-B)
create function bm_t.ret(p_id text, p_a numeric, p_b numeric, p_note text default '') returns jsonb language sql volatile as $$
  select bm_t.rf(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(
    bm_t.req(p_id) || jsonb_build_object('returnNote', p_note, 'lines', jsonb_build_array(
      (bm_t.req(p_id) -> 'lines' -> 0) || jsonb_build_object('returnedKg', p_a),
      (bm_t.req(p_id) -> 'lines' -> 1) || jsonb_build_object('returnedKg', p_b)))))), 'returnRequisition')
$$;
create function bm_t.recipe(p_id text, p_stages jsonb, p_rev integer default 1) returns jsonb language sql volatile as $$
  select bm_t.rf(jsonb_build_object('recipes', jsonb_build_object('upsert', jsonb_build_array(jsonb_build_object(
    'id', p_id, 'revision', p_rev, 'productCode', 'P-M', 'uom', 'm', 'batchKg', 50, 'stages', p_stages, 'dumpTol', 6, 'restHours', 4, 'yieldPerKg', 6.1,
    'items', '[{"materialCode":"MAT-A","phr":100,"stage":1},{"materialCode":"MAT-B","phr":50,"stage":1}]'::jsonb, 'status', 'draft')))), 'createRecipe')
$$;
create function bm_t.recipe_stages(p_id text, p_rev integer default 1) returns jsonb language sql stable as $$
  select r -> 'stages' from jsonb_array_elements(public.app_rf_master() -> 'recipes') r where r ->> 'id' = p_id and (r ->> 'revision')::integer = p_rev
$$;
create function bm_t.cost(p_lot text) returns jsonb language sql stable as $$
  select l from jsonb_array_elements(current_setting('test.cost')::jsonb -> 'lots') l where l ->> 'lotNo' = p_lot
$$;

-- 3. ค่ามาตรฐานของสูตร ------------------------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"8f170000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select ok(bm_t.rf(jsonb_build_object('materials', jsonb_build_object('upsert', jsonb_build_array(
  '{"code":"MAT-A","name":"ยาง","category":"วัตถุดิบ","storage":"A-1","uom":"kg","active":true}'::jsonb,
  '{"code":"MAT-B","name":"เขม่าดำ","category":"วัตถุดิบ","storage":"A-1","uom":"kg","active":true}'::jsonb))), 'saveMaterial') is not null,
  'the planner adds the materials');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);

select lives_ok($$ select bm_t.recipe('RM-2', bm_t.two()) $$, 'two rows (mix 1 and 2) are accepted');
select is(bm_t.recipe_stages('RM-2'), bm_t.two(), 'and stored as before');
select lives_ok($$ select bm_t.recipe('RM-3', jsonb_build_array(bm_t.s3(), bm_t.s2(), bm_t.s1())) $$, 'three rows with mix 3 are accepted');
select is(bm_t.recipe_stages('RM-3'), jsonb_build_array(bm_t.s1(), bm_t.s2(), bm_t.s3()), 'stored sorted by stage');
select lives_ok($$ select bm_t.recipe('RM-P', jsonb_build_array(bm_t.s1(), bm_t.s2(), bm_t.s0(1440) || '{"mixerTemp":5000,"dumpTemp":"x"}'::jsonb)) $$,
  'three rows with a preparation row are accepted');
select is(bm_t.recipe_stages('RM-P'), jsonb_build_array(bm_t.s0(1440), bm_t.s1(), bm_t.s2()), 'the preparation row keeps only its minutes and comes first');
select lives_ok($$ select bm_t.recipe('RM-4', jsonb_build_array(bm_t.s3(), bm_t.s0(), bm_t.s2(), bm_t.s1())) $$, 'four rows are accepted');
select is(bm_t.recipe_stages('RM-4'), bm_t.all4(), 'stored in the order 0, 1, 2, 3');

select throws_ok($$ select bm_t.recipe('RM-X', jsonb_build_array(bm_t.s1())) $$, 'RF_INVALID_RECIPE', 'one row is refused');
select throws_ok($$ select bm_t.recipe('RM-X', bm_t.all4() || bm_t.s3()) $$, 'RF_INVALID_RECIPE', 'five rows are refused');
select throws_ok($$ select bm_t.recipe('RM-X', jsonb_build_array(bm_t.s0(), bm_t.s2())) $$, 'RF_INVALID_RECIPE', 'mix 1 is required');
select throws_ok($$ select bm_t.recipe('RM-X', jsonb_build_array(bm_t.s1(), bm_t.s3())) $$, 'RF_INVALID_RECIPE', 'mix 2 is required');
select throws_ok($$ select bm_t.recipe('RM-X', jsonb_build_array(bm_t.s1(), bm_t.s2(), bm_t.s2())) $$, 'RF_INVALID_RECIPE', 'a repeated stage is refused');
select throws_ok($$ select bm_t.recipe('RM-X', jsonb_build_array(bm_t.s1(), bm_t.s2(), bm_t.s3() || '{"stage":4}'::jsonb)) $$, 'RF_INVALID_RECIPE', 'stage 4 is refused');
select throws_ok($$ select bm_t.recipe('RM-X', jsonb_build_array(bm_t.s1(), bm_t.s2(), bm_t.s3() - 'stage')) $$, 'RF_INVALID_RECIPE', 'a row without a stage is refused');
select throws_ok($$ select bm_t.recipe('RM-X', jsonb_build_array(bm_t.s1(), bm_t.s2(), 3)) $$, 'RF_INVALID_RECIPE', 'a row that is not an object is refused');
select throws_ok($$ select bm_t.recipe('RM-X', jsonb_build_array(bm_t.s1(), bm_t.s2(), bm_t.s0(0))) $$, 'RF_INVALID_RECIPE', 'zero preparation minutes are refused');
select throws_ok($$ select bm_t.recipe('RM-X', jsonb_build_array(bm_t.s1(), bm_t.s2(), bm_t.s0(1441))) $$, 'RF_INVALID_RECIPE', 'preparation over 1440 minutes is refused');
select throws_ok($$ select bm_t.recipe('RM-X', jsonb_build_array(bm_t.s1(), bm_t.s2(), bm_t.s0() - 'mixMin')) $$, 'RF_INVALID_RECIPE', 'preparation needs its minutes');
select throws_ok($$ select bm_t.recipe('RM-X', jsonb_build_array(bm_t.s1(), bm_t.s2(), bm_t.s3(1001))) $$, 'RF_INVALID_RECIPE', 'mix 3 keeps the temperature range');
select throws_ok($$ select bm_t.recipe('RM-X', jsonb_build_array(bm_t.s1(), bm_t.s2(), bm_t.s3() - 'dumpTemp')) $$, 'RF_INVALID_RECIPE', 'mix 3 needs all three values');
reset role;
select is((select count(*)::integer from public.rf_recipes where is_test and recipe_code = 'RM-X'), 0, 'no refused recipe was stored');
select throws_ok($$ update public.rf_recipes set stages = jsonb_build_array(bm_t.s1()) where is_test and recipe_code = 'RM-2' $$, '23514', null, 'the table refuses one row');
select throws_ok($$ update public.rf_recipes set stages = bm_t.all4() || bm_t.s3() where is_test and recipe_code = 'RM-2' $$, '23514', null, 'and five rows');
set local role authenticated;

select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select ok(bm_t.rf(jsonb_build_object('recipes', jsonb_build_object('upsert',
  (select jsonb_agg(r || '{"status":"approved"}'::jsonb) from jsonb_array_elements(public.app_rf_master() -> 'recipes') r where r ->> 'id' in ('RM-2', 'RM-4')))), 'approveRecipe') is not null,
  'the RB head approves the two-row and the four-row recipe');
select throws_ok($$ select bm_t.rf(jsonb_build_object('recipes', jsonb_build_object('upsert',
  (select jsonb_agg(r || jsonb_build_object('stages', (r -> 'stages') || bm_t.s3())) from jsonb_array_elements(public.app_rf_master() -> 'recipes') r where r ->> 'id' = 'RM-2'))), 'saveRecipe') $$,
  'RF_REVISION_IMMUTABLE', 'an approved revision does not gain mix 3');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select lives_ok($$ select bm_t.recipe('RM-2', jsonb_build_array(bm_t.s0(), bm_t.s1(), bm_t.s2(), bm_t.s3()), 2) $$, 'it is added through a new revision');
select is(bm_t.recipe_stages('RM-2', 1), bm_t.two(), 'the approved two-row revision is not rewritten');

-- 4. ข้อมูลตั้งต้น: คลังเคมีของ RB · ใบสั่งผลิต · ใบเบิก ------------------------------------------------------------------------------
reset role;
insert into public.rf_material_lots (is_test, lot_no, material_code, qty_kg, rb_kg, initial_kg, expiry) values
  (true, 'RML-A', 'MAT-A', 0, 2000, 3000, current_setting('test.now_ms')::bigint + 864000000),
  (true, 'RML-B', 'MAT-B', 0, 1000, 3000, current_setting('test.now_ms')::bigint + 864000000);
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select set_config('test.wo', '{"customer":"ACME","customerPo":"PI-M","recipeId":"RM-4","recipeRevision":1,"color":"ดำ","targetQty":1000,"targetKg":150,"producedQty":0,"startDate":1762387200000,"dueDate":1765065600000,"priority":"normal","note":"","status":"planned"}', true);
select ok(bm_t.rf(jsonb_build_object('orders', jsonb_build_object('upsert', (
  select jsonb_agg(current_setting('test.wo')::jsonb || jsonb_build_object('id', w.id, 'recipeId', w.recipe, 'targetKg', w.kg))
  from (values ('WO-A', 'RM-4', 150), ('WO-B', 'RM-2', 100), ('WO-C', 'RM-4', 150), ('WO-C2', 'RM-4', 150), ('WO-D', 'RM-4', 150),
               ('WO-O', 'RM-2', 100), ('WO-R', 'RM-4', 50), ('WO-E', 'RM-4', 150), ('WO-E2', 'RM-4', 150), ('WO-F', 'RM-4', 150)) as w(id, recipe, kg)))), 'createOrder') is not null,
  'the planner opens the work orders');
select ok(bm_t.rf(jsonb_build_object('orders', jsonb_build_object('upsert',
  (select jsonb_agg(w || '{"status":"released"}'::jsonb) from jsonb_array_elements(public.app_rf_master() -> 'orders') w where w ->> 'id' like 'WO-%'))), 'setOrderStatus') is not null,
  'and releases them');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select lives_ok($$ select bm_t.rf(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(
    jsonb_build_object('id', 'REQ-' || x.s, 'orderId', 'WO-' || x.s, 'batches', x.b, 'note', '')))), 'createRequisition')
  from (values ('A', 3), ('B', 2), ('C', 3), ('C2', 3), ('D', 3), ('O', 2), ('R', 1), ('E', 3), ('E2', 3), ('F', 3)) as x(s, b) $$,
  'RB draws every requisition');
select is((select string_agg((l ->> 'materialCode') || ':' || (l ->> 'actualKg'), ',') from jsonb_array_elements(bm_t.req('REQ-A') -> 'lines') l),
  'MAT-A:100,MAT-B:50', 'REQ-A holds 100 kg of MAT-A and 50 kg of MAT-B for three batches');

-- 5. บันทึกการผสมรายชุด: ปฏิเสธ -------------------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select throws_ok($$ select bm_t.mix('MX-A1', 'REQ-A', 1, bm_t.all4()) $$, 'RF_FORBIDDEN', 'ST staff cannot record a batch');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select bm_t.mix('MX-A1', 'REQ-A', 1, bm_t.all4()) $$, 'RF_FORBIDDEN', 'nor can QA staff');
select public.app_sandbox_enter(current_setting('test.p_sbx_sr_staff')::uuid);
select throws_ok($$ select bm_t.mix('MX-A1', 'REQ-A', 1, bm_t.all4()) $$, 'RF_FORBIDDEN', 'nor SR staff');
select public.app_sandbox_enter(current_setting('test.p_sbx_wh_staff')::uuid);
select throws_ok($$ select bm_t.mix('MX-A1', 'REQ-A', 1, bm_t.all4()) $$, 'RF_FORBIDDEN', 'nor WH staff');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);

select throws_ok($$ select bm_t.try('REQ-A', jsonb_build_object('std', null, 'stages', bm_t.all4())) $$, 'RF_INVALID_LOT', 'batchNo is required');
select throws_ok($$ select bm_t.try('REQ-A', jsonb_build_object('stages', bm_t.two(), 'batches', 3)) $$, 'RF_INVALID_LOT',
  'the old whole-requisition shape creates no lot any more');
select throws_ok($$ select bm_t.try('REQ-A', bm_t.batch('null', bm_t.all4())) $$, 'RF_INVALID_LOT', 'a null batchNo is refused');
select throws_ok($$ select bm_t.try('REQ-A', bm_t.batch('"1"', bm_t.all4())) $$, 'RF_INVALID_LOT', 'a text batchNo is refused');
select throws_ok($$ select bm_t.try('REQ-A', bm_t.batch('1.5', bm_t.all4())) $$, 'RF_INVALID_LOT', 'a fraction is refused');
select throws_ok($$ select bm_t.try('REQ-A', bm_t.batch('0', bm_t.all4())) $$, 'RF_INVALID_LOT', 'batch 0 is refused');
select throws_ok($$ select bm_t.try('REQ-A', bm_t.batch('4', bm_t.all4())) $$, 'RF_INVALID_LOT', 'a batch beyond the requisition is refused');

select throws_ok($$ select bm_t.try('REQ-A', bm_t.batch('1', jsonb_build_array(bm_t.s1(), bm_t.s2(), bm_t.s3()))) $$, 'RF_INVALID_LOT',
  'preparation is required when the recipe has its standard');
select throws_ok($$ select bm_t.try('REQ-A', bm_t.batch('1', jsonb_build_array(bm_t.s0(), bm_t.s1(), bm_t.s2()))) $$, 'RF_INVALID_LOT',
  'mix 3 is required when the recipe has its standard');
select throws_ok($$ select bm_t.try('REQ-A', bm_t.batch('1', jsonb_build_array(bm_t.s0(), bm_t.s1(), bm_t.s3()))) $$, 'RF_INVALID_LOT', 'mix 2 is always required');
select throws_ok($$ select bm_t.try('REQ-A', bm_t.batch('1', bm_t.all4() || bm_t.s3())) $$, 'RF_INVALID_LOT', 'a repeated part is refused');
select throws_ok($$ select bm_t.try('REQ-A', bm_t.batch('1', bm_t.all4() || jsonb_build_object('stage', 4, 'mixMin', 1))) $$, 'RF_INVALID_LOT', 'an unknown part is refused');
select throws_ok($$ select bm_t.try('REQ-A', bm_t.batch('1', bm_t.all4() || '[7]'::jsonb)) $$, 'RF_INVALID_LOT', 'a row that is not an object is refused');
select throws_ok($$ select bm_t.try('REQ-A', jsonb_build_object('batchNo', 1, 'std', null, 'stages', 'x')) $$, 'RF_INVALID_LOT', 'the parts must be a list');
select throws_ok($$ select bm_t.try('REQ-A', bm_t.batch('1', jsonb_build_array(bm_t.s0(0), bm_t.s1(), bm_t.s2(), bm_t.s3()))) $$, 'RF_INVALID_LOT', 'zero preparation minutes are refused');
select throws_ok($$ select bm_t.try('REQ-A', bm_t.batch('1', jsonb_build_array(bm_t.s0(), bm_t.s1(), bm_t.s2(), bm_t.s3() - 'mixerTemp'))) $$, 'RF_INVALID_LOT', 'mix 3 needs all three values');
select throws_ok($$ select bm_t.try('REQ-A', bm_t.batch('1', jsonb_build_array(bm_t.s0(), bm_t.s1(), bm_t.s2(), bm_t.s3(1001)))) $$, 'RF_INVALID_LOT', 'and keeps the temperature range');
select throws_ok($$ select bm_t.try('REQ-A', bm_t.batch('1', bm_t.all4()), 50, 0.6) $$, 'RF_INVALID_LOT',
  'good + scrap may not exceed one batch (150 / 3 = 50 kg) plus 0.5');
reset role;
select is((select count(*)::integer from public.rf_lots where is_test and stage = 'mixing'), 0, 'no refused record was stored');
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);

-- 6. บันทึกการผสมรายชุด: อนุญาต ------------------------------------------------------------------------------------------------
select set_config('test.v0', bm_t.rver()::text, true);
select lives_ok($$ select bm_t.mix('MX-A1', 'REQ-A', 1, jsonb_build_array(bm_t.s3(), bm_t.s2(), bm_t.s1(), bm_t.s0(999)), 50, 0.5) $$,
  'RB records batch 1 (exactly one batch plus 0.5 kg)');
select is(bm_t.params('MX-A1'), jsonb_build_object('batchNo', 1, 'batches', 1, 'std', null, 'stages', jsonb_build_array(bm_t.s0(999), bm_t.s1(), bm_t.s2(), bm_t.s3())),
  'the lot stores its batch number, one batch and the parts in order');
select ok((select count(*) = 4 and bool_and(coalesce(jsonb_typeof(s.e -> 'at') = 'number' and s.e ->> 'by' = bm_t.lot('MX-A1') ->> 'operator'
                                                     and s.e ->> 'machine' = 'KN-01' and s.e ->> 'shift' = 'D' and not (s.e ? 'auto'), false))
           from jsonb_array_elements(bm_t.lot('MX-A1') -> 'params' -> 'stages') as s(e)),
  'each part is stamped by the server with its time, recorder, machine and shift (nothing was marked as filled in by the system)');
select is(bm_t.lot('MX-A1') ->> 'qc' || ' ' || (bm_t.lot('MX-A1') ->> 'holdReasons'), 'pass []', 'preparation far from its standard never holds');
select is(bm_t.req_state('REQ-A'), 'issued/-', 'the requisition stays issued with batches waiting');
reset role;
select is((select q.changed_version from public.rf_requisitions q where q.is_test and q.req_no = 'REQ-A'),
          (select version from public.rf_master_state where is_test), 'and its version moved with this record');
-- เวลาบ่มแยกรายล็อต: ย้อน ready_at ของล็อตแรก แล้วบันทึกชุดต่อไป
update public.rf_lots set ready_at = now() - interval '1 hour' where is_test and lot_no = 'MX-A1';
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select bm_t.mix('MX-A9', 'REQ-A', 1, bm_t.all4()) $$, 'RF_INVALID_LOT', 'a recorded batch cannot be recorded again');
select throws_ok($$ select bm_t.mix('MX-A9', 'REQ-A', 1, bm_t.all4(), 48, 0, current_setting('test.v0')::bigint) $$, 'RF_STALE',
  'a client that has not seen the first record is told it is stale');
select throws_ok($$ select bm_t.lots(jsonb_build_array(
    bm_t.row('MX-A2', 'REQ-A', bm_t.batch('2', bm_t.all4())), bm_t.row('MX-A9', 'REQ-A', bm_t.batch('2', bm_t.all4())))) $$,
  'RF_INVALID_LOT', 'two rows of one call cannot take the same batch');
reset role;
select is((select string_agg(lot_no, ',') from public.rf_lots where is_test and stage = 'mixing'), 'MX-A1', 'and neither row was stored');
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select lives_ok($$ select bm_t.mix('MX-A2', 'REQ-A', 2, jsonb_build_array(bm_t.s0(), bm_t.s1(), bm_t.s2(), bm_t.s3(105))) $$, 'RB records batch 2');
select is(bm_t.lot('MX-A2') ->> 'qc', 'hold', 'mix 3 out of tolerance holds that batch');
select is(bm_t.lot('MX-A2') -> 'holdReasons', '["Dump temp ขั้น 3 105°C นอกช่วง 95±6"]'::jsonb, 'with the usual reason text');
select is((bm_t.lot('MX-A2') ->> 'readyAt')::bigint - (bm_t.lot('MX-A1') ->> 'readyAt')::bigint, 18000000::bigint,
  'batch 2 rests 4 hours from its own record; batch 1 keeps its own time');
select is(bm_t.req_state('REQ-A'), 'issued/-', 'still one batch to go');
select lives_ok($$ select bm_t.mix('MX-A3', 'REQ-A', 3, bm_t.all4()) $$, 'RB records batch 3');
select is(bm_t.req_state('REQ-A'), 'consumed/MX-A3', 'the last batch consumes the requisition');
select throws_ok($$ select bm_t.mix('MX-A9', 'REQ-A', 1, bm_t.all4()) $$, 'RF_INVALID_TRANSITION', 'a consumed requisition takes no more records');

-- ส่วนที่สูตรไม่มีค่ามาตรฐาน: ไม่บังคับและไม่กัก
select lives_ok($$ select bm_t.mix('MX-B1', 'REQ-B', 1, bm_t.two()) $$, 'mix 1 and 2 are enough on a two-row recipe');
select is(bm_t.plain(bm_t.lot('MX-B1') -> 'params' -> 'stages'), bm_t.two(), 'a part not done has no row');
select lives_ok($$ select bm_t.mix('MX-B2', 'REQ-B', 2, jsonb_build_array(bm_t.s0(5), bm_t.s1(), bm_t.s2(), bm_t.s3(500))) $$,
  'optional parts may be recorded without a standard');
select is(bm_t.lot('MX-B2') ->> 'qc' || ' ' || jsonb_array_length(bm_t.lot('MX-B2') -> 'params' -> 'stages'), 'pass 4',
  'and a part without a standard never holds');
select is(bm_t.req_state('REQ-B'), 'consumed/MX-B2', 'both batches mixed');

-- สูตรที่ไม่มีค่ามาตรฐานของผสม 1 / 2 (ข้อมูลผิดรูป) บันทึกไม่ได้
reset role;
select set_config('test.st4', (select stages::text from public.rf_recipes where is_test and recipe_code = 'RM-4' and revision = 1), true);
update public.rf_recipes set stages = jsonb_build_array(bm_t.s0(), bm_t.s3()) where is_test and recipe_code = 'RM-4' and revision = 1;
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select bm_t.mix('MX-R1', 'REQ-R', 1, bm_t.all4()) $$, 'RF_INVALID_RECIPE', 'a recipe without mix 1 and 2 standards records nothing');
reset role;
update public.rf_recipes set stages = current_setting('test.st4')::jsonb where is_test and recipe_code = 'RM-4' and revision = 1;
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);

-- 7. ข้อมูลต้นทุนต่อชุด (ฝ่ายวางแผน) ---------------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select set_config('test.cost', public.app_rf_cost_data()::text, true);
select is(bm_t.cost('MX-A1') ->> 'batches', '1', 'a batch lot counts one batch');
select is((select jsonb_agg(jsonb_build_array(x -> 'targetKg', x -> 'actualKg')) from jsonb_array_elements(bm_t.cost('MX-A1') -> 'requisitions' -> 0 -> 'lines') x),
  '[[33.3333,33.3333],[16.6667,16.6667]]'::jsonb, 'its lines are one third of the requisition, to four decimals');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_cost_data() $$, 'RF_FORBIDDEN', 'RB staff still cannot read the cost data');

-- 8. แก้ไขล็อตรายชุด ------------------------------------------------------------------------------------------------------------
select throws_ok($$ select bm_t.fix_stages('MX-B1', jsonb_build_array(bm_t.s1(116), bm_t.s2())) $$, 'RF_FORBIDDEN', 'RB staff cannot correct a batch');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
-- เพิ่ม / แก้ / ตัดส่วนไม่บังคับ (MX-B1 ของสูตรสองแถว)
select lives_ok($$ select bm_t.fix_stages('MX-B1', jsonb_build_array(bm_t.s0(8), bm_t.s1(), bm_t.s2(), bm_t.s3(70))) $$, 'the RB head adds the optional parts');
select is(bm_t.changes('MX-B1'),
  '{"stage0.mixMin":[null,8],"stage3.mixerTemp":[null,60],"stage3.dumpTemp":[null,70],"stage3.mixMin":[null,2]}'::jsonb, 'added values go from null');
select lives_ok($$ select bm_t.fix_stages('MX-B1', jsonb_build_array(bm_t.s0(9), bm_t.s1(), bm_t.s2(), bm_t.s3(72))) $$, 'changes them');
select is(bm_t.changes('MX-B1'), '{"stage0.mixMin":[8,9],"stage3.dumpTemp":[70,72]}'::jsonb, 'each changed value by part');
select lives_ok($$ select bm_t.fix_stages('MX-B1', bm_t.two()) $$, 'and removes them by leaving the rows out');
select is(bm_t.changes('MX-B1'),
  '{"stage0.mixMin":[9,null],"stage3.mixerTemp":[60,null],"stage3.dumpTemp":[72,null],"stage3.mixMin":[2,null]}'::jsonb, 'removed values go to null');
select is(bm_t.params('MX-B1'), jsonb_build_object('batchNo', 1, 'batches', 1, 'std', null, 'stages', bm_t.two()), 'the lot keeps its batch number');
-- batchNo แก้ไม่ได้ · กติกาเดียวกับตอนสร้าง
select throws_ok($$ select bm_t.fix('lots', 'MX-B1', jsonb_build_object('params', (bm_t.lot('MX-B1') -> 'params') || '{"batchNo":2}'::jsonb), 'correctLot') $$,
  'RF_INVALID_CORRECTION', 'the batch number is not editable: nothing changed');
select lives_ok($$ select bm_t.fix('lots', 'MX-B1', jsonb_build_object('params', (bm_t.lot('MX-B1') -> 'params') - 'batchNo', 'goodQty', 47), 'correctLot') $$,
  'a correction without batchNo uses the stored one');
select is(bm_t.lot('MX-B1') -> 'params' ->> 'batchNo', '1', 'the batch number stays');
select throws_ok($$ select bm_t.fix('lots', 'MX-B1', '{"goodQty":50.6}'::jsonb, 'correctLot') $$, 'RF_INVALID_LOT', 'the per-batch limit applies to a correction');
select throws_ok($$ select bm_t.fix_stages('MX-A1', jsonb_build_array(bm_t.s1(), bm_t.s2(), bm_t.s3())) $$, 'RF_INVALID_LOT', 'a required part cannot be removed');
select lives_ok($$ select bm_t.fix_stages('MX-A1', jsonb_build_array(bm_t.s0(15), bm_t.s1(), bm_t.s2(), bm_t.s3(110)),
  jsonb_build_object('params', bm_t.batch('3', jsonb_build_array(bm_t.s0(15), bm_t.s1(), bm_t.s2(), bm_t.s3(110))))) $$,
  'the RB head corrects preparation and mix 3 (a client batchNo of 3 is ignored)');
select is(bm_t.changes('MX-A1'), '{"stage0.mixMin":[999,15],"stage3.dumpTemp":[95,110]}'::jsonb, 'the changes are named by part');
select is(bm_t.lot('MX-A1') ->> 'qc' || ' ' || (bm_t.lot('MX-A1') -> 'params' ->> 'batchNo'), 'hold 1', 'the batch is held and keeps number 1');
select is(bm_t.lot('MX-A1') -> 'holdReasons', '["Dump temp ขั้น 3 110°C นอกช่วง 95±6"]'::jsonb, 'by mix 3');

-- 9. ยกเลิกล็อตรายชุดและใบเบิก ------------------------------------------------------------------------------------------------
select throws_ok($$ select bm_t.fix('requisitions', 'REQ-A', '{}'::jsonb, 'cancelRequisition') $$, 'RF_USED_DOWNSTREAM lot:MX-A1',
  'a consumed requisition names its first mixing lot');
select lives_ok($$ select bm_t.fix('lots', 'MX-A1', '{}'::jsonb, 'cancelLot') $$, 'the RB head cancels batch 1, not the lot that consumed the requisition');
select is(bm_t.req_state('REQ-A'), 'issued/-', 'the requisition is issued again');
select throws_ok($$ select bm_t.fix('requisitions', 'REQ-A', '{}'::jsonb, 'cancelRequisition') $$, 'RF_USED_DOWNSTREAM lot:MX-A2',
  'a partly mixed requisition cannot be cancelled and names the first lot left');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select bm_t.mix('MX-A4', 'REQ-A', 2, bm_t.all4()) $$, 'RF_INVALID_LOT', 'only the cancelled batch is free');
select lives_ok($$ select bm_t.mix('MX-A4', 'REQ-A', 1, bm_t.all4()) $$, 'batch 1 is recorded again');
select is(bm_t.req_state('REQ-A'), 'consumed/MX-A4', 'and the requisition is consumed by the lot that completed it');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select lives_ok($$ select bm_t.fix('lots', 'MX-A2', '{}'::jsonb, 'cancelLot') $$, 'the RB head cancels batch 2');
reset role;
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select set_config('test.v1', bm_t.rver()::text, true);
select lives_ok($$ select bm_t.fix('lots', 'MX-A3', '{}'::jsonb, 'cancelLot') $$, 'and batch 3 while the requisition is already issued');
reset role;
select ok((select q.changed_version > current_setting('test.v1')::bigint from public.rf_requisitions q where q.is_test and q.req_no = 'REQ-A'),
  'the requisition is touched even when its status does not change');
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select bm_t.fix('requisitions', 'REQ-A', '{}'::jsonb, 'cancelRequisition') $$, 'RF_USED_DOWNSTREAM lot:MX-A4', 'one live batch still blocks it');
select lives_ok($$ select bm_t.fix('lots', 'MX-A4', '{}'::jsonb, 'cancelLot') $$, 'the last batch is cancelled');
select lives_ok($$ select bm_t.fix('requisitions', 'REQ-A', '{}'::jsonb, 'cancelRequisition') $$, 'now the requisition can be cancelled');
select is(bm_t.req('REQ-A') ->> 'status', 'cancelled', 'it is cancelled');

-- 10. เคมีของ WO ที่ยกเลิก: คืนได้เฉพาะชุดที่ยังไม่ผสม ----------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select lives_ok($$ select bm_t.mix('MX-C2', 'REQ-C', 2, bm_t.all4()) $$, 'one batch of REQ-C is mixed');
select lives_ok($$ select bm_t.mix('MX-D1', 'REQ-C2', 1, bm_t.all4()) $$, 'two batches of REQ-C2');
select lives_ok($$ select bm_t.mix('MX-D2', 'REQ-C2', 3, bm_t.all4()) $$, 'are mixed');
reset role;
update public.rf_orders set status = 'cancelled' where is_test and wo_no in ('WO-C', 'WO-C2', 'WO-D');
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select bm_t.mix('MX-C3', 'REQ-C', 1, bm_t.all4()) $$, 'RF_INVALID_TRANSITION', 'a cancelled work order mixes no further batch');
select set_config('test.a0', bm_t.mlot('RML-A') ->> 'rbKg', true);
select set_config('test.b0', bm_t.mlot('RML-B') ->> 'rbKg', true);
-- 1 ใน 3 ชุดผสมแล้ว: เพดาน 66.6667 / 33.3333
select throws_ok($$ select bm_t.ret('REQ-C', 100, 50, 'คืนทั้งหมด') $$, 'RF_INVALID_REQUISITION', 'the whole issue can no longer be returned');
select throws_ok($$ select bm_t.ret('REQ-C', 66.6668, 33.3333, 'เกินเพดาน') $$, 'RF_INVALID_REQUISITION', 'nor anything above the unmixed share');
select throws_ok($$ select bm_t.ret('REQ-C', 66.6667, 33.3334, 'เกินเพดาน') $$, 'RF_INVALID_REQUISITION', 'on any line');
select throws_ok($$ select bm_t.ret('REQ-C', 66, 33.3333) $$, 'RF_INVALID_REQUISITION', 'less than the unmixed share needs a note');
-- ค่าทศนิยมแบบ float ของ client ที่ต่างจากเพดานน้อยมากนับว่าเท่ากัน
select lives_ok($$ select bm_t.ret('REQ-C', 66.66670000000001, 33.3333) $$, 'the unmixed share itself needs no note');
select is((bm_t.mlot('RML-A') ->> 'rbKg')::numeric - current_setting('test.a0')::numeric, 66.66670000000001::numeric, 'MAT-A goes back to the RB store');
select is((bm_t.mlot('RML-B') ->> 'rbKg')::numeric - current_setting('test.b0')::numeric, 33.3333::numeric, 'and MAT-B');
-- 2 ใน 3 ชุด: เพดาน 33.3333 / 16.6667
select throws_ok($$ select bm_t.ret('REQ-C2', 33.3334, 16.6667, 'เกินเพดาน') $$, 'RF_INVALID_REQUISITION', 'two batches mixed leave one third');
select throws_ok($$ select bm_t.ret('REQ-C2', 30, 16.6667) $$, 'RF_INVALID_REQUISITION', 'a short return needs a note');
select lives_ok($$ select bm_t.ret('REQ-C2', 30, 16.6667, 'หกบางส่วน') $$, 'and is accepted with one');
select is(bm_t.req('REQ-C2') -> 'lines' -> 0 ->> 'returnedKg', '30', 'the returned weight is recorded');
-- ยังไม่ผสมเลย: เพดาน = ยอดจ่ายจริงพอดี
select throws_ok($$ select bm_t.ret('REQ-D', 100.0001, 50, 'เกิน') $$, 'RF_INVALID_REQUISITION', 'with nothing mixed the ceiling is the issue');
select throws_ok($$ select bm_t.ret('REQ-D', 99.9999, 50) $$, 'RF_INVALID_REQUISITION', 'short of it needs a note');
select lives_ok($$ select bm_t.ret('REQ-D', 100, 50) $$, 'the whole issue returns without a note');

-- 10.1 ยกเลิกล็อตผสมของใบเบิกที่คืนเคมีไปแล้วไม่ได้ (คืนได้ครั้งเดียวต่อใบ เคมีของชุดนั้นจะหายจากยอดคลัง) · แก้ไขล็อตยังทำได้
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select bm_t.fix('lots', 'MX-C2', '{}'::jsonb, 'cancelLot') $$, 'RF_INVALID_TRANSITION', 'a batch cannot be cancelled once the requisition was returned');
select ok(bm_t.lot('MX-C2') ->> 'cancelledAt' is null, 'it stays recorded');
select lives_ok($$ select bm_t.fix('lots', 'MX-C2', '{"goodQty":47}'::jsonb, 'correctLot') $$, 'but it can still be corrected');

-- 10.2 WO ที่ปิดแล้ว (completed) ทั้งที่ยังมีชุดไม่ได้ผสม: ใบของคลัง RB คืนเข้าคลัง RB ได้ ใบเดิมของคลัง ST ไม่ได้ ---------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select lives_ok($$ select bm_t.mix('MX-E1', 'REQ-E', 1, bm_t.all4()) $$, 'one batch of REQ-E is mixed');
select throws_ok($$ select bm_t.ret('REQ-E', 66.6667, 33.3333) $$, 'RF_INVALID_TRANSITION', 'nothing is returned while the order is open');
reset role;
-- ใบเบิกของระบบจริงที่บังเอิญใช้เลขเดียวกันไม่เห็นล็อตของโหมดทดสอบ
select is((select array[(select count(*) from private.rf_mixing_lots(q)),
                        (select count(*) from private.rf_mixing_lots(jsonb_populate_record(q, '{"is_test":false}')))]
           from public.rf_requisitions q where q.is_test and q.req_no = 'REQ-E'), array[1, 0]::bigint[],
  'mixed batches are counted within the same side (test or real) only');
update public.rf_orders set status = 'on_hold' where is_test and wo_no = 'WO-E';
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select bm_t.ret('REQ-E', 66.6667, 33.3333) $$, 'RF_INVALID_TRANSITION', 'nor while it is on hold');
reset role;
update public.rf_orders set status = 'completed', completed_at = now() where is_test and wo_no in ('WO-E', 'WO-E2', 'WO-F');
update public.rf_requisitions set source_store = 'ST' where is_test and req_no = 'REQ-F';
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select bm_t.mix('MX-E2', 'REQ-E', 2, bm_t.all4()) $$, 'RF_INVALID_TRANSITION', 'a closed order takes no more batches');
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select throws_ok($$ select bm_t.ret('REQ-E', 66.6667, 33.3333) $$, 'RF_FORBIDDEN', 'ST staff cannot return an RB store requisition');
select throws_ok($$ select bm_t.ret('REQ-F', 100, 50) $$, 'RF_INVALID_TRANSITION', 'an old ST store requisition is returned for cancelled orders only');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select set_config('test.a0', bm_t.mlot('RML-A') ->> 'rbKg', true);
select set_config('test.b0', bm_t.mlot('RML-B') ->> 'rbKg', true);
select throws_ok($$ select bm_t.ret('REQ-E', 100, 50, 'คืนทั้งหมด') $$, 'RF_INVALID_REQUISITION', 'the mixed batch is not returned');
select lives_ok($$ select bm_t.ret('REQ-E', 66.6667, 33.3333) $$, 'the two unmixed batches of a closed order return to the RB store');
select is((bm_t.mlot('RML-A') ->> 'rbKg')::numeric - current_setting('test.a0')::numeric, 66.6667::numeric, 'MAT-A is back in the RB store');
select is((bm_t.mlot('RML-B') ->> 'rbKg')::numeric - current_setting('test.b0')::numeric, 33.3333::numeric, 'and MAT-B');
select throws_ok($$ select bm_t.ret('REQ-E', 60, 30, 'คืนซ้ำ') $$, 'RF_INVALID_TRANSITION', 'only once');
select lives_ok($$ select bm_t.ret('REQ-E2', 100, 50) $$, 'a closed order with nothing mixed returns the whole issue');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select bm_t.fix('lots', 'MX-E1', '{}'::jsonb, 'cancelLot') $$, 'RF_INVALID_TRANSITION', 'its mixed batch cannot be cancelled afterwards');

-- 11. ล็อตผสมเดิมทั้งใบเบิก (ไม่มี batchNo) ---------------------------------------------------------------------------------------
reset role;
insert into public.rf_lots (is_test, lot_no, stage, order_no, recipe_code, uom, good_qty, qc, sources, params, ready_at) values
  (true, 'MX-O1', 'mixing', 'WO-O', 'RM-2', 'kg', 98, 'pass', '[{"type":"requisition","id":"REQ-O"}]',
   jsonb_build_object('batches', 2, 'stages', bm_t.two()), now() + interval '4 hours');
-- สถานะ issued ทั้งที่มีล็อตเดิมอยู่ (ไม่เกิดจาก RPC): ล็อตเดิมยังถือทุกชุด
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select bm_t.mix('MX-O2', 'REQ-O', 1, bm_t.two()) $$, 'RF_INVALID_LOT', 'an old whole-requisition lot holds batch 1');
select throws_ok($$ select bm_t.mix('MX-O2', 'REQ-O', 2, bm_t.two()) $$, 'RF_INVALID_LOT', 'and batch 2');
reset role;
update public.rf_requisitions set status = 'consumed', consumed_by_lot = 'MX-O1' where is_test and req_no = 'REQ-O';
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select set_config('test.cost', public.app_rf_cost_data()::text, true);
select is(bm_t.cost('MX-O1') ->> 'batches', '2', 'an old lot still counts every batch');
select is((select jsonb_agg(x -> 'actualKg') from jsonb_array_elements(bm_t.cost('MX-O1') -> 'requisitions' -> 0 -> 'lines') x),
  '[66.6667,33.3333]'::jsonb, 'with the whole weighed amounts (not divided)');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select bm_t.fix_stages('MX-O1', jsonb_build_array(bm_t.s1(), bm_t.s2(), bm_t.s3())) $$, 'RF_INVALID_LOT', 'an old lot keeps exactly the two stages');
select throws_ok($$ select bm_t.fix('lots', 'MX-O1', '{"goodQty":101}'::jsonb, 'correctLot') $$, 'RF_INVALID_LOT', 'the whole-requisition limit (100 + 0.5) applies');
select throws_ok($$ select bm_t.fix('lots', 'MX-O1', jsonb_build_object('params', (bm_t.lot('MX-O1') -> 'params') || '{"batchNo":1}'::jsonb), 'correctLot') $$,
  'RF_INVALID_CORRECTION', 'a batchNo sent for an old lot changes nothing');
select lives_ok($$ select bm_t.fix('lots', 'MX-O1', jsonb_build_object('goodQty', 100,
    'params', jsonb_build_object('batchNo', 1, 'stages', jsonb_build_array(bm_t.s1(116), bm_t.s2()))), 'correctLot') $$,
  'the RB head corrects the old lot with the whole quantity');
select is(bm_t.lot('MX-O1') -> 'params', jsonb_build_object('batches', 2, 'stages', jsonb_build_array(bm_t.s1(116), bm_t.s2())), 'and no batchNo is stored');
select is(bm_t.changes('MX-O1'), '{"goodQty":[98,100],"stage1.dumpTemp":[115,116]}'::jsonb, 'with the same change names as before');
select throws_ok($$ select bm_t.fix('requisitions', 'REQ-O', '{}'::jsonb, 'cancelRequisition') $$, 'RF_USED_DOWNSTREAM lot:MX-O1', 'an old lot blocks cancelling too');
select lives_ok($$ select bm_t.fix('lots', 'MX-O1', '{}'::jsonb, 'cancelLot') $$, 'the old lot is cancelled');
select is(bm_t.req_state('REQ-O'), 'issued/-', 'its requisition is issued again');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select lives_ok($$ select bm_t.mix('MX-O2', 'REQ-O', 1, bm_t.two()) $$, 'and is now recorded batch by batch (the cancelled lot holds nothing)');
select is(bm_t.req_state('REQ-O'), 'issued/-', 'batch 2 is still waiting');

select * from finish();
rollback;
