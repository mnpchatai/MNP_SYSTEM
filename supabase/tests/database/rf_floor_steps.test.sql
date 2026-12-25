-- RubberFlow หน้างาน RB บันทึกทีละขั้น (20270309010000_rf_floor_steps.sql · docs/specs/rubberflow-floor.md)
-- ตรวจทั้งอนุญาตและปฏิเสธ: เวลาตากต่อขั้นของสูตร · ล็อตที่ยังไม่ครบขั้น · ตากไม่ครบ / ข้ามขั้น / บันทึกซ้ำ · ใบเบิก consumed เมื่อครบทุกขั้น
-- · ข้ามเวลาตาก · หยิบจากล็อตโดยตรง · ใบส่งมอบใหม่ปิด ใบเดิมยังใช้ได้ · เส้นทางอบ Oven ต่อด้วย HCM · บันทึกหลายล็อตในคำสั่งเดียว · แก้ / ยกเลิก
-- (authenticated อ่านตาราง rf_* ตรงไม่ได้ จึงอ่านตารางและแก้ข้อมูลตั้งต้นด้วย reset role เสมอ)
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ ------------------------------------------------------------------------------------------------------
select col_not_null('public', 'rf_lots', 'in_progress', 'rf_lots.in_progress is not null');
select col_default_is('public', 'rf_lots', 'in_progress', 'false', 'and false by default');
select ok((select relrowsecurity from pg_class where oid = 'public.rf_lots'::regclass), 'rf_lots keeps RLS');
select ok(not has_table_privilege('authenticated', 'public.rf_lots', 'select') and not has_table_privilege('authenticated', 'public.rf_lots', 'update')
      and not has_table_privilege('anon', 'public.rf_lots', 'select'), 'and clients still have no direct access to it');
select is((select count(*)::integer from pg_proc p
           where p.pronamespace = 'private'::regnamespace
             and p.proname in ('rf_stage_rest', 'rf_auto_keys', 'rf_merge_step', 'rf_cure_step', 'rf_cure_shots', 'rf_cure_usage', 'rf_mix_steps', 'rf_add_step',
                               'rf_save_recipes', 'rf_lot_values', 'rf_save_lots', 'rf_correct_lot', 'rf_save_transfers', 'rf_save_qc', 'rf_records')
             and p.prosecdef and p.proconfig @> array['search_path=""']
             and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')), 15,
  'the new helpers and the replaced functions are security definer, have an empty search_path and are closed to clients');
select ok(has_function_privilege('authenticated', 'public.app_rf_cost_data()', 'execute') and not has_function_privilege('anon', 'public.app_rf_cost_data()', 'execute'),
  'the cost reader keeps its grants');
select is(private.bom_real_open(), false, 'the module stays in test mode');

-- 2. บัญชีทดสอบและตัวช่วย ----------------------------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values ('8f190000-0000-0000-0000-000000000001', 'rffloor-admin@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8f190000-0000-0000-0000-000000000101', 'RFFLOOR-ADMIN', 'Rffloor', 'Admin', 'rffloor-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8f190000-0000-0000-0000-000000000001');
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select set_config('test.now_ms', (extract(epoch from now()) * 1000)::bigint::text, true);

create schema fl_t;
grant usage on schema fl_t to authenticated;
create function fl_t.rver() returns bigint language sql stable as $$ select (public.app_rf_master() ->> 'version')::bigint $$;
create function fl_t.rf(p_list text, p_rows jsonb, p_action text, p_base bigint default null) returns jsonb language sql volatile as $$
  select public.app_rf_save(jsonb_build_object(p_list, jsonb_build_object('upsert', p_rows)), coalesce(p_base, fl_t.rver()), p_action)
$$;
create function fl_t.rec(p_list text, p_id text) returns jsonb language sql stable as $$
  select x from jsonb_array_elements(public.app_rf_master() -> p_list) x where x ->> 'id' = p_id
$$;
create function fl_t.lot(p_id text) returns jsonb language sql stable as $$ select fl_t.rec('lots', p_id) $$;
create function fl_t.req_state(p_id text) returns text language sql stable as $$
  select (fl_t.rec('requisitions', p_id) ->> 'status') || '/' || coalesce(fl_t.rec('requisitions', p_id) ->> 'consumedBy', '-')
$$;
-- 'กำลังทำ|qc|ดี|เสีย|ใช้ไป'
create function fl_t.state(p_id text) returns text language sql stable as $$
  select concat_ws('|', coalesce(l ->> 'inProgress', 'false'), coalesce(l ->> 'qc', '-'), l ->> 'goodQty', l ->> 'scrapQty', coalesce(l ->> 'transferredQty', '0')) from fl_t.lot(p_id) l
$$;
-- ชั่วโมงตากที่เหลือ (เวลาในธุรกรรมคงที่)
create function fl_t.rest(p_id text) returns numeric language sql stable as $$
  select round(((fl_t.lot(p_id) ->> 'readyAt')::numeric - current_setting('test.now_ms')::numeric) / 3600000, 2)
$$;
create function fl_t.stage(p_no integer, p_dump numeric default null, p_auto jsonb default null) returns jsonb language sql immutable as $$
  select case p_no when 0 then '{"stage":0,"mixMin":12}'::jsonb
      when 1 then '{"stage":1,"mixerTemp":80,"dumpTemp":115,"mixMin":3}'::jsonb
      when 2 then '{"stage":2,"mixerTemp":90,"dumpTemp":140,"mixMin":2}'::jsonb
      else '{"stage":3,"mixerTemp":60,"dumpTemp":95,"mixMin":2}'::jsonb end
    || case when p_dump is null then '{}'::jsonb else jsonb_build_object('dumpTemp', p_dump) end
    || case when p_auto is null then '{}'::jsonb else jsonb_build_object('auto', p_auto) end
$$;
create function fl_t.mrow(p_id text, p_req text, p_no integer, p_stages jsonb, p_good numeric default 0, p_scrap numeric default 0, p_machine text default 'KN-01') returns jsonb language sql stable as $$
  select jsonb_build_object('id', p_id, 'stage', 'mixing', 'uom', 'kg', 'machine', p_machine, 'shift', 'D', 'sources', jsonb_build_array(jsonb_build_object('type', 'requisition', 'id', p_req)),
    'params', jsonb_build_object('batchNo', p_no, 'stages', p_stages), 'goodQty', p_good, 'scrapQty', p_scrap, 'scrapReason', '')
$$;
create function fl_t.mix(p_id text, p_req text, p_no integer, p_stages jsonb, p_good numeric default 0, p_scrap numeric default 0, p_base bigint default null, p_machine text default 'KN-01')
returns jsonb language sql volatile as $$
  select fl_t.rf('lots', jsonb_build_array(fl_t.mrow(p_id, p_req, p_no, p_stages, p_good, p_scrap, p_machine)), 'recordMixing', p_base)
$$;
-- แถวของสถานีอื่น · p_src = {type, id, qty}
create function fl_t.src(p_id text, p_qty numeric, p_type text default 'lot') returns jsonb language sql immutable as $$
  select jsonb_build_array(jsonb_build_object('type', p_type, 'id', p_id, 'qty', p_qty))
$$;
create function fl_t.exrow(p_id text, p_src jsonb, p_good numeric, p_scrap numeric default 0, p_thick numeric default 2.5) returns jsonb language sql immutable as $$
  select jsonb_build_object('id', p_id, 'stage', 'extrusion', 'uom', 'm', 'machine', 'EX-11', 'shift', 'D', 'dieId', 'DIE-T', 'sources', p_src,
    'params', jsonb_build_object('reworkKg', 0, 'thickness', p_thick), 'goodQty', p_good, 'scrapQty', p_scrap, 'scrapReason', case when p_scrap > 0 then 'ฟองอากาศ' else '' end)
$$;
create function fl_t.ex(p_id text, p_src jsonb, p_good numeric, p_scrap numeric default 0, p_thick numeric default 2.5, p_base bigint default null) returns jsonb language sql volatile as $$
  select fl_t.rf('lots', jsonb_build_array(fl_t.exrow(p_id, p_src, p_good, p_scrap, p_thick)), 'recordExtrusion', p_base)
$$;
-- ใบมาตรฐานของ P-R3 (สินค้าของ WO-1) ใส่ตรงในตาราง: สิทธิ์และการอนุมัติตรวจใน rf_standards.test.sql · ใบเดิมที่ใช้งานเป็น retired
create function fl_t.sheet(p_rev integer, p_hcm boolean) returns void language sql volatile security definer as $$
  update public.rf_standards set status = 'retired', retired_at = now() where is_test and item_code = 'P-R3' and status = 'approved';
  insert into public.rf_standards (is_test, std_no, item_code, rev, status, approved_at, content) values (true, 'STD-FL' || p_rev, 'P-R3', p_rev, 'approved', now(),
    '{"oven":{"temp":{"target":160,"tol":5},"min":{"target":240,"tol":10}}}'::jsonb
    || case when p_hcm then '{"hcm":{"cabinets":[{"temp":{"target":200,"tol":6},"speed":2},{"temp":{"target":200,"tol":6},"speed":2},{"temp":{"target":200,"tol":6},"speed":2},{"temp":{"target":200,"tol":6},"speed":2}]}}'::jsonb else '{}'::jsonb end);
  update public.rf_master_state set version = version + 1 where is_test;
$$;
-- ใบที่ผู้บันทึกเห็นบนจอ {id, rev} · ไม่มีใบ (หรือขั้น HCM ของใบที่ไม่มี HCM) = JSON null
create function fl_t.sheet_ref(p_part text default 'oven') returns jsonb language sql stable security definer as $$
  select coalesce((select jsonb_build_object('id', s.std_no, 'rev', s.rev) from public.rf_standards s
    where s.is_test and s.item_code = 'P-R3' and s.status = 'approved' and (p_part <> 'hcm' or s.content ? 'hcm')), 'null'::jsonb)
$$;
create function fl_t.oven(p_temp numeric default 160, p_auto jsonb default null) returns jsonb language sql stable as $$
  select jsonb_build_object('method', 'oven', 'temp', p_temp, 'time', 240, 'std', fl_t.sheet_ref()) || case when p_auto is null then '{}'::jsonb else jsonb_build_object('auto', p_auto) end
$$;
create function fl_t.hcm(p_temp numeric default 200) returns jsonb language sql stable as $$
  select jsonb_build_object('method', 'hcm', 'cabinets', (select jsonb_agg(jsonb_build_object('temp', p_temp, 'speed', 2)) from generate_series(1, 4)), 'std', fl_t.sheet_ref('hcm'))
$$;
create function fl_t.steps(variadic p_steps jsonb[]) returns jsonb language sql immutable as $$ select jsonb_build_object('steps', to_jsonb(p_steps)) $$;
create function fl_t.curow(p_id text, p_src jsonb, p_params jsonb, p_good numeric default 0, p_scrap numeric default 0, p_mold text default 'OV-T') returns jsonb language sql immutable as $$
  select jsonb_build_object('id', p_id, 'stage', 'curing', 'uom', 'm', 'shift', 'D', 'moldId', p_mold, 'sources', p_src, 'params', p_params,
    'goodQty', p_good, 'scrapQty', p_scrap, 'scrapReason', '')
$$;
create function fl_t.cu(p_id text, p_src jsonb, p_params jsonb, p_good numeric default 0, p_scrap numeric default 0, p_mold text default 'OV-T', p_base bigint default null) returns jsonb language sql volatile as $$
  select fl_t.rf('lots', jsonb_build_array(fl_t.curow(p_id, p_src, p_params, p_good, p_scrap, p_mold)), 'recordCuring', p_base)
$$;
create function fl_t.fin(p_id text, p_src jsonb, p_good numeric) returns jsonb language sql volatile as $$
  select fl_t.rf('lots', jsonb_build_array(jsonb_build_object('id', p_id, 'stage', 'finishing', 'uom', 'm', 'shift', 'D', 'grade', 'A', 'sources', p_src,
    'params', '{"perBox":100}'::jsonb, 'goodQty', p_good, 'scrapQty', 0, 'scrapReason', '', 'qc', 'pass')), 'recordFinishing')
$$;
create function fl_t.skip(p_id text, p_reason text default 'ลูกค้าเร่ง ยางเย็นแล้ว') returns jsonb language sql volatile as $$
  select fl_t.rf('lots', jsonb_build_array(jsonb_set(fl_t.lot(p_id), '{params,skipRest}', jsonb_build_object('reason', p_reason)) || jsonb_build_object('readyAt', current_setting('test.now_ms')::bigint)), 'endRest')
$$;
create function fl_t.fix(p_list text, p_id text, p_patch jsonb, p_action text) returns jsonb language sql volatile as $$
  select fl_t.rf(p_list, jsonb_build_array(fl_t.rec(p_list, p_id) || p_patch
    || jsonb_build_object(case when p_action like 'cancel%' then 'cancel' else 'correction' end, jsonb_build_object('reason', 'ทดสอบแก้ไข'))), p_action)
$$;
create function fl_t.changes(p_id text) returns jsonb language sql stable as $$ select fl_t.lot(p_id) -> 'corrections' -> -1 -> 'changes' $$;
-- เวลาตากครบ (ย้อน ready_at ของล็อต) · รอบใช้งานแม่พิมพ์ · จำนวนล็อต: อ่าน / แก้ข้ามสิทธิ์ ใช้ในไฟล์นี้เท่านั้น
create function fl_t.cooled(p_id text) returns void language sql volatile security definer as $$
  update public.rf_lots set ready_at = now() - interval '1 minute' where is_test and lot_no = p_id;
$$;
create function fl_t.usage(p_mold text) returns numeric language sql stable security definer as $$ select total_usage from public.rf_molds where is_test and mold_no = p_mold $$;
create function fl_t.lots() returns integer language sql stable security definer as $$ select count(*)::integer from public.rf_lots where is_test $$;
create function fl_t.recipe(p_id text, p_stages jsonb, p_action text default 'createRecipe') returns jsonb language sql volatile as $$
  select fl_t.rf('recipes', jsonb_build_array(jsonb_build_object('id', p_id, 'revision', 1, 'productCode', 'P-' || p_id, 'uom', 'm', 'batchKg', 50, 'stages', p_stages, 'dumpTol', 6,
    'restHours', 4, 'yieldPerKg', 6, 'extrusionSpec', '{"thickness":{"target":2.5,"tol":0.1}}'::jsonb, 'items', '[{"materialCode":"MAT-A","phr":100,"stage":1}]'::jsonb, 'status', 'draft')), p_action)
$$;
create function fl_t.std(p_no integer, p_hours numeric) returns jsonb language sql immutable as $$ select fl_t.stage(p_no) || jsonb_build_object('restHours', p_hours) $$;

-- 3. สูตร: เวลาตากหลังแต่ละขั้น --------------------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"8f190000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select ok(fl_t.rf('materials', '[{"code":"MAT-A","name":"ยาง","category":"วัตถุดิบ","storage":"A-1","uom":"kg","active":true}]', 'saveMaterial') is not null, 'the planner adds the material');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select lives_ok($$ select fl_t.recipe('R3', jsonb_build_array(fl_t.std(1, 4), fl_t.std(2, 4), fl_t.std(3, 0))) $$, 'a rest time per step is accepted (JBP-07: 4, 4, 0)');
select is((select jsonb_agg(s -> 'restHours') from jsonb_array_elements(fl_t.rec('recipes', 'R3') -> 'stages') s), '[4,4,0]'::jsonb, 'and stored with each step');
select is(fl_t.rec('recipes', 'R3') ->> 'restHours', '0', 'the recipe rest is the one after the last step (the sent 4 is ignored)');
select lives_ok($$ select fl_t.recipe('RP', jsonb_build_array(fl_t.std(0, 1.5), fl_t.std(1, 0), fl_t.std(2, 2))) $$, 'preparation may have a rest too');
select lives_ok($$ select fl_t.recipe('R2', jsonb_build_array(fl_t.stage(1), fl_t.stage(2))) $$, 'the old form with one rest time is still accepted');
select is(fl_t.rec('recipes', 'R2') -> 'stages', jsonb_build_array(fl_t.stage(1), fl_t.stage(2)), 'and stored without step rests');
select is(fl_t.rec('recipes', 'R2') ->> 'restHours', '4', 'with its single rest');
select throws_ok($$ select fl_t.recipe('RX', jsonb_build_array(fl_t.std(1, 4), fl_t.stage(2))) $$, 'RF_INVALID_RECIPE', 'a rest on some steps only is refused');
select throws_ok($$ select fl_t.recipe('RX', jsonb_build_array(fl_t.std(1, 4), fl_t.std(2, 1001))) $$, 'RF_INVALID_RECIPE', 'over 1000 hours is refused');
select throws_ok($$ select fl_t.recipe('RX', jsonb_build_array(fl_t.std(1, -1), fl_t.std(2, 0))) $$, 'RF_INVALID_RECIPE', 'a negative rest is refused');
select throws_ok($$ select fl_t.recipe('RX', jsonb_build_array(fl_t.std(1, 4), fl_t.stage(2) || '{"restHours":"4"}')) $$, 'RF_INVALID_RECIPE', 'a text is refused');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select ok(fl_t.rf('recipes', (select jsonb_agg(r || '{"status":"approved"}'::jsonb) from jsonb_array_elements(public.app_rf_master() -> 'recipes') r), 'approveRecipe') is not null,
  'the RB head approves the recipes');
select throws_ok($$ select fl_t.rf('recipes', jsonb_build_array(fl_t.rec('recipes', 'R3') || jsonb_build_object('stages', jsonb_build_array(fl_t.std(1, 1), fl_t.std(2, 4), fl_t.std(3, 0)))), 'saveRecipe') $$,
  'RF_REVISION_IMMUTABLE', 'an approved rest time does not change under recorded lots');

-- 4. ข้อมูลตั้งต้น -----------------------------------------------------------------------------------------------------------------
reset role;
insert into public.rf_material_lots (is_test, lot_no, material_code, qty_kg, rb_kg, initial_kg, expiry) values
  (true, 'RML-A', 'MAT-A', 0, 3000, 3000, current_setting('test.now_ms')::bigint + 864000000);
insert into public.rf_molds (is_test, mold_no, name, kind, unit, per_cycle, clean_every) values
  (true, 'DIE-T', 'หัวดาย', 'die', 'm', 1, 100000), (true, 'OV-T', 'ตู้อบ 1', 'mold', 'm', 10, 100000), (true, 'HC-T', 'HCM 1', 'mold', 'm', 10, 100000);
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select ok(fl_t.rf('orders', (select jsonb_agg(jsonb_build_object('id', w.id, 'customer', 'ACME', 'customerPo', 'PI-F', 'recipeId', w.recipe, 'recipeRevision', 1, 'color', 'ดำ',
    'targetQty', 1000, 'targetKg', 100, 'producedQty', 0, 'startDate', 1762387200000, 'dueDate', 1765065600000, 'priority', 'normal', 'note', '', 'status', 'planned'))
  from (values ('WO-1', 'R3'), ('WO-2', 'R2'), ('WO-3', 'RP'), ('WO-4', 'R2')) as w(id, recipe)), 'createOrder') is not null, 'the planner opens four work orders');
select ok(fl_t.rf('orders', (select jsonb_agg(w || '{"status":"released"}'::jsonb) from jsonb_array_elements(public.app_rf_master() -> 'orders') w), 'setOrderStatus') is not null, 'and releases them');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select lives_ok($$ select fl_t.rf('requisitions', jsonb_build_array(jsonb_build_object('id', 'REQ-' || x.s, 'orderId', 'WO-' || x.s, 'batches', 2, 'note', '')), 'createRequisition')
  from generate_series(1, 4) as x(s) $$, 'RB draws two batches (100 kg) for each');

-- 5. ผสมทีละขั้น (JBP-07) -------------------------------------------------------------------------------------------------------
select throws_ok($$ select fl_t.mix('MX-1', 'REQ-1', 1, jsonb_build_array(fl_t.stage(2))) $$, 'RF_INVALID_LOT', 'the first record cannot start at step 2');
select throws_ok($$ select fl_t.mix('MX-1', 'REQ-1', 1, '[]') $$, 'RF_INVALID_LOT', 'nor have no step');
select throws_ok($$ select fl_t.mix('MX-1', 'REQ-1', 1, jsonb_build_array(fl_t.stage(1)), 48) $$, 'RF_INVALID_LOT', 'nor report good kilos before the last step');
select throws_ok($$ select fl_t.mix('MX-1', 'REQ-1', 1, jsonb_build_array(fl_t.stage(1), fl_t.stage(2))) $$, 'RF_RESTING', 'nor record two steps with a rest between them');
select throws_ok($$ select fl_t.mix('MX-1', 'REQ-1', 1, jsonb_build_array(fl_t.stage(1), fl_t.stage(2), fl_t.stage(3)), 48) $$, 'RF_RESTING', 'nor the whole batch at once');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select fl_t.mix('MX-1', 'REQ-1', 1, jsonb_build_array(fl_t.stage(1))) $$, 'RF_FORBIDDEN', 'QA does not record a step');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select is(fl_t.lots(), 0, 'nothing was stored');
select set_config('test.v0', fl_t.rver()::text, true);
select lives_ok($$ select fl_t.mix('MX-1', 'REQ-1', 1, jsonb_build_array(fl_t.stage(1, 118, '["mixerTemp","dumpTemp","mixMin","x"]') || '{"at":1,"by":"ปลอม"}')) $$, 'RB staff record step 1');
select is(fl_t.state('MX-1'), 'true|-|0|0|0', 'the lot is in progress: no result, no quantity');
select is(fl_t.rest('MX-1'), 4.00, 'and rests 4 hours after step 1');
select is((fl_t.lot('MX-1') #> '{params,stages,0}') - 'by', jsonb_build_object('stage', 1, 'mixerTemp', 80, 'dumpTemp', 118, 'mixMin', 3, 'machine', 'KN-01', 'shift', 'D',
  'auto', '["mixerTemp","mixMin"]'::jsonb, 'at', current_setting('test.now_ms')::bigint), 'the step keeps the server time and only the auto fields that still hold the standard value');
select isnt(fl_t.lot('MX-1') #>> '{params,stages,0,by}', 'ปลอม', 'and the name of the real recorder');
select is(fl_t.req_state('REQ-1'), 'issued/-', 'the requisition is not consumed');
-- บันทึกซ้ำของคำสั่งเดิม · ชุดเดียวกันคนละล็อต
select throws_ok($$ select fl_t.mix('MX-1B', 'REQ-1', 1, jsonb_build_array(fl_t.stage(1))) $$, 'RF_INVALID_LOT', 'a started batch cannot be started again');
select throws_ok($$ select fl_t.mix('MX-1B', 'REQ-1', 1, jsonb_build_array(fl_t.stage(1)), 0, 0, current_setting('test.v0')::bigint) $$, 'RF_STALE', 'a client that has not seen it is told so');
select throws_ok($$ select fl_t.mix('MX-1', 'REQ-1', 1, jsonb_build_array(fl_t.stage(1)), 0, 0, current_setting('test.v0')::bigint) $$, 'RF_STALE',
  'the same call sent twice (lost reply) makes no second lot');
select is(fl_t.lots(), 1, 'there is still one lot');
-- ตากยังไม่ครบ · ข้ามขั้น · ค่าของขั้นเดิมไม่ถูกเขียนทับ
select throws_ok($$ select fl_t.mix('MX-1', 'REQ-1', 1, jsonb_build_array(fl_t.stage(1), fl_t.stage(2))) $$, 'RF_RESTING', 'step 2 waits for the rest');
select fl_t.cooled('MX-1');
select throws_ok($$ select fl_t.mix('MX-1', 'REQ-1', 1, jsonb_build_array(fl_t.stage(1), fl_t.stage(3))) $$, 'RF_INVALID_LOT', 'step 3 cannot jump over step 2');
select throws_ok($$ select fl_t.mix('MX-1', 'REQ-1', 1, jsonb_build_array(fl_t.stage(1), fl_t.stage(2) - 'dumpTemp')) $$, 'RF_INVALID_LOT', 'every value of a step is required');
select throws_ok($$ select fl_t.mix('MX-1', 'REQ-1', 1, jsonb_build_array(fl_t.stage(1), fl_t.stage(2)), 48) $$, 'RF_INVALID_LOT', 'no quantity before the last step');
select set_config('test.v1', fl_t.rver()::text, true);
select lives_ok($$ select fl_t.mix('MX-1', 'REQ-1', 1, jsonb_build_array(fl_t.stage(1, 1), fl_t.stage(2, 150)), 0, 0, null, 'BM-02') $$, 'step 2 is recorded on another machine, out of tolerance');
select is(fl_t.lot('MX-1') #>> '{params,stages,0,dumpTemp}', '118', 'the recorded step 1 is not rewritten by the copy that came along');
select is(fl_t.lot('MX-1') #>> '{params,stages,0,machine}' || ' ' || (fl_t.lot('MX-1') #>> '{params,stages,1,machine}') || ' ' || (fl_t.lot('MX-1') ->> 'machine'), 'KN-01 BM-02 BM-02',
  'each step keeps its machine; the lot shows the last one');
select is(fl_t.state('MX-1'), 'true|-|0|0|0', 'out of tolerance half way does not stop the lot');
select is(fl_t.lot('MX-1') -> 'holdReasons', '["Dump temp ขั้น 2 150°C นอกช่วง 140±6"]'::jsonb, 'but the reason is kept');
select is(fl_t.rest('MX-1'), 4.00, 'and it rests again');
select throws_ok($$ select fl_t.mix('MX-1', 'REQ-1', 1, jsonb_build_array(fl_t.stage(1), fl_t.stage(2)), 0, 0, current_setting('test.v1')::bigint) $$, 'RF_STALE',
  'two people recording the same step: the second is told');
select lives_ok($$ select fl_t.mix('MX-1', 'REQ-1', 1, jsonb_build_array(fl_t.stage(1), fl_t.stage(2))) $$, 'a copy with no new step');
select is(jsonb_array_length(fl_t.lot('MX-1') #> '{params,stages}'), 2, 'writes nothing');

-- ข้ามเวลาตาก
select throws_ok($$ select fl_t.skip('MX-1') $$, 'RF_FORBIDDEN', 'RB staff cannot skip a rest');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select fl_t.skip('MX-1', '') $$, 'RF_INVALID_LOT', 'the head needs a reason');
select lives_ok($$ select fl_t.skip('MX-1') $$, 'the RB head skips the rest after step 2');
select is(fl_t.lot('MX-1') #>> '{params,stages,1,skipRest,reason}', 'ลูกค้าเร่ง ยางเย็นแล้ว', 'the reason stays with that step');
select ok(fl_t.lot('MX-1') #> '{params,stages,0,skipRest}' is null and fl_t.lot('MX-1') #> '{params,skipRest}' is null, 'and only there');
select cmp_ok(fl_t.rest('MX-1'), '<=', 0.00, 'the lot is ready');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);

-- สิ่งที่ต้องไม่เห็นล็อตที่ยังไม่ครบขั้นเป็นล็อตที่เสร็จ
select throws_ok($$ select fl_t.ex('EX-1', fl_t.src('MX-1', 10), 60) $$, 'RF_INVALID_TRANSITION', 'extrusion cannot take a lot that is still in progress');
select throws_ok($$ select fl_t.fix('requisitions', 'REQ-1', '{}', 'cancelRequisition') $$, 'RF_FORBIDDEN', 'staff cannot cancel the requisition');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_like($$ select fl_t.fix('requisitions', 'REQ-1', '{}', 'cancelRequisition') $$, 'RF_USED_DOWNSTREAM%', 'nor can the head while a batch of it is started');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select fl_t.rf('qcRecords', jsonb_build_array('{"id":"QC-X","lotId":"MX-1","result":"pass","note":"","tests":[{"key":"hardness","value":65}]}'::jsonb), 'addQcRecord') $$, 'RF_INVALID_TRANSITION',
  'QA cannot decide a lot in progress');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select is((select count(*)::integer from jsonb_array_elements(public.app_rf_cost_data() -> 'lots') l where l ->> 'lotNo' = 'MX-1'), 0, 'the cost data leaves it out');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);

-- ขั้นสุดท้าย
select throws_ok($$ select fl_t.mix('MX-1', 'REQ-1', 1, jsonb_build_array(fl_t.stage(1), fl_t.stage(2), fl_t.stage(3)), 50, 0.6) $$, 'RF_INVALID_LOT', 'good + scrap stay within one batch (50 kg + 0.5)');
select throws_ok($$ select fl_t.mix('MX-1', 'REQ-1', 1, jsonb_build_array(fl_t.stage(1), fl_t.stage(2), fl_t.stage(3)), null) $$, 'RF_INVALID_LOT', 'the last step needs the good kilos');
select lives_ok($$ select fl_t.mix('MX-1', 'REQ-1', 1, jsonb_build_array(fl_t.stage(1), fl_t.stage(2), fl_t.stage(3)), 48, 1) $$, 'step 3 is recorded ');
select is(fl_t.state('MX-1'), 'false|hold|48|1|0', 'the finished lot is held for the step that was out of tolerance');
select is(jsonb_array_length(fl_t.lot('MX-1') #> '{params,stages}'), 3, 'with all three steps');
select cmp_ok(fl_t.rest('MX-1'), '<=', 0.00, 'and no rest: extrusion may follow at once');
select ok(not (fl_t.lot('MX-1') ? 'inProgress'), 'a finished lot has no inProgress field');
select is(fl_t.req_state('REQ-1'), 'issued/-', 'one finished batch of two does not consume the requisition');
select throws_ok($$ select fl_t.mix('MX-1', 'REQ-1', 1, jsonb_build_array(fl_t.stage(1), fl_t.stage(2), fl_t.stage(3), fl_t.stage(0)), 48) $$, 'RF_INVALID_TRANSITION', 'a finished lot takes no more steps');
select throws_ok($$ select fl_t.ex('EX-1', fl_t.src('MX-1', 10), 60) $$, 'RF_INVALID_LOT', 'a held lot does not go to extrusion');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select is((select count(*)::integer from jsonb_array_elements(public.app_rf_cost_data() -> 'lots') l where l ->> 'lotNo' = 'MX-1'), 1, 'the cost data now has it');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_mgr')::uuid);
select lives_ok($$ select fl_t.rf('qcRecords', jsonb_build_array('{"id":"QC-1","lotId":"MX-1","result":"pass","note":"ใช้ได้","tests":[{"key":"hardness","value":65}]}'::jsonb), 'addQcRecord') $$, 'the QA head releases the lot');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);

-- ชุดที่ 2: ตารางของหัวหน้า หลายล็อตในคำสั่งเดียว ทั้งหมดหรือไม่เลย
select throws_ok($$ select fl_t.rf('lots', jsonb_build_array(fl_t.mrow('MX-2', 'REQ-1', 2, jsonb_build_array(fl_t.stage(1))),
    fl_t.mrow('MX-T1', 'REQ-2', 1, jsonb_build_array(fl_t.stage(1) - 'mixMin'))), 'recordMixing') $$, 'RF_INVALID_LOT', 'one bad row refuses the whole table');
select is(fl_t.lots(), 1, 'and stores none of it');
select lives_ok($$ select fl_t.rf('lots', jsonb_build_array(fl_t.mrow('MX-2', 'REQ-1', 2, jsonb_build_array(fl_t.stage(1))),
    fl_t.mrow('MX-T1', 'REQ-2', 1, jsonb_build_array(fl_t.stage(1))), fl_t.mrow('MX-T2', 'REQ-2', 2, jsonb_build_array(fl_t.stage(1)))), 'recordMixing') $$, 'three good rows are stored together');
select is((select count(distinct l ->> 'createdAt')::integer from jsonb_array_elements(public.app_rf_master() -> 'lots') l where l ->> 'id' in ('MX-2', 'MX-T1', 'MX-T2')), 1, 'in one save');
select fl_t.cooled('MX-2');
select lives_ok($$ select fl_t.mix('MX-2', 'REQ-1', 2, jsonb_build_array(fl_t.stage(1), fl_t.stage(2))) $$, 'batch 2, step 2');
select is(fl_t.req_state('REQ-1'), 'issued/-', 'both batches exist but one is not finished: still issued');
select fl_t.cooled('MX-2');
select lives_ok($$ select fl_t.mix('MX-2', 'REQ-1', 2, jsonb_build_array(fl_t.stage(1), fl_t.stage(2), fl_t.stage(3)), 49) $$, 'batch 2, step 3');
select is(fl_t.req_state('REQ-1'), 'consumed/MX-2', 'the last finished batch consumes the requisition');
select is(fl_t.state('MX-2'), 'false|pass|49|0|0', 'and passes');

-- สูตรเดิม (เวลาตากเดียว): ระหว่างขั้นไม่ตาก ตากหลังขั้นสุดท้าย · ฟอร์มเดิมที่ส่งครบทุกขั้นยังใช้ได้
select cmp_ok(fl_t.rest('MX-T1'), '<=', 0.00, 'an old recipe does not rest between its steps');
select lives_ok($$ select fl_t.rf('lots', jsonb_build_array(fl_t.mrow('MX-T1', 'REQ-2', 1, jsonb_build_array(fl_t.stage(1), fl_t.stage(2)), 48), fl_t.mrow('MX-T2', 'REQ-2', 2, jsonb_build_array(fl_t.stage(1), fl_t.stage(2)), 47)), 'recordMixing') $$,
  'the last step of two lots in one save');
select is(fl_t.rest('MX-T1'), 4.00, 'rests 4 hours after the last step');
select is(fl_t.req_state('REQ-2'), 'consumed/MX-T2', 'and the requisition is consumed');
select throws_ok($$ select fl_t.ex('EX-1', fl_t.src('MX-T1', 10), 60) $$, 'RF_RESTING', 'a resting lot does not go to extrusion');
select lives_ok($$ select fl_t.mix('MX-W1', 'REQ-4', 1, jsonb_build_array(fl_t.stage(1), fl_t.stage(2)), 48) $$, 'the old whole-batch form still records an old recipe');
select is(fl_t.state('MX-W1') || ' ' || fl_t.rest('MX-W1'), 'false|pass|48|0|0 4.00', 'as one finished lot');
select throws_ok($$ select fl_t.mix('MX-P1', 'REQ-3', 1, jsonb_build_array(fl_t.stage(1))) $$, 'RF_INVALID_LOT', 'a recipe with preparation starts with preparation');
select lives_ok($$ select fl_t.mix('MX-P1', 'REQ-3', 1, jsonb_build_array(fl_t.stage(0))) $$, 'preparation is a step of its own');
select is(fl_t.rest('MX-P1'), 1.50, 'with its own rest');
select fl_t.cooled('MX-P1');
select lives_ok($$ select fl_t.mix('MX-P1', 'REQ-3', 1, jsonb_build_array(fl_t.stage(0), fl_t.stage(1), fl_t.stage(2)), 48) $$, 'two steps without a rest between them may come together');

-- 6. หยิบจากล็อตโดยตรง ---------------------------------------------------------------------------------------------------------
select throws_ok($$ select fl_t.ex('EX-1', fl_t.src('MX-9', 10), 60) $$, 'RF_INVALID_LOT', 'an unknown lot is refused');
select throws_ok($$ select fl_t.ex('EX-1', fl_t.src('MX-1', 48.1), 60) $$, 'RF_INVALID_LOT', 'more than the lot has is refused');
select throws_ok($$ select fl_t.ex('EX-1', fl_t.src('MX-1', 0), 60) $$, 'RF_INVALID_LOT', 'zero is refused');
select throws_ok($$ select fl_t.ex('EX-1', fl_t.src('MX-1', 10) || fl_t.src('MX-2', 10), 60) $$, 'RF_INVALID_LOT', 'one lot has one source');
select throws_ok($$ select fl_t.cu('CU-0', fl_t.src('MX-1', 10), fl_t.oven(), 10) $$, 'RF_INVALID_LOT', 'curing cannot take from mixing');
select set_config('test.v2', fl_t.rver()::text, true);
select lives_ok($$ select fl_t.ex('EX-1', fl_t.src('MX-1', 40), 240, 2) $$, 'extrusion takes 40 of 48 kg straight from the lot, without a transfer note');
select is(fl_t.lot('EX-1') -> 'sources', '[{"id":"MX-1","qty":40,"type":"lot","lotId":"MX-1"}]'::jsonb, 'the source is that lot');
select is(fl_t.state('MX-1'), 'false|pass|48|1|40', 'which now has 8 kg left');
select throws_ok($$ select fl_t.ex('EX-2', fl_t.src('MX-1', 40), 240, 0, 2.5, current_setting('test.v2')::bigint) $$, 'RF_STALE', 'the second person taking the same rubber is told');
select throws_ok($$ select fl_t.ex('EX-2', fl_t.src('MX-1', 8.5), 50) $$, 'RF_INVALID_LOT', 'and cannot take more than is left');
select throws_ok($$ select fl_t.rf('lots', jsonb_build_array(fl_t.exrow('EX-2', fl_t.src('MX-2', 30), 180), fl_t.exrow('EX-3', fl_t.src('MX-2', 30), 180)), 'recordExtrusion') $$, 'RF_INVALID_LOT',
  'two rows of one table cannot share more than the lot has');
select is(fl_t.state('MX-2'), 'false|pass|49|0|0', 'and nothing of it is taken');
select lives_ok($$ select fl_t.ex('EX-2', fl_t.src('MX-1', 8), 45, 0, 2.7) $$, 'the last 8 kg, outside the recipe spec');
select is(jsonb_build_array(fl_t.lot('EX-2') -> 'qc', fl_t.lot('EX-2') -> 'holdReasons', fl_t.lot('EX-2') -> 'params' -> 'std'), '["pass",[],null]'::jsonb,
  'a new lot does not read the recipe spec: without a standard sheet nothing holds it');

-- ใบส่งมอบ: ใบใหม่ปิดทุกคน · ใบเดิมที่ยังเหลือใช้ต่อได้
select throws_ok($$ select fl_t.rf('transfers', '[{"id":"TR-N","lotId":"MX-2","toStage":"extrusion","qtySent":10,"status":"in_transit"}]', 'createTransfer') $$, 'RF_TRANSFER_CLOSED', 'RB staff make no new transfer note');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select fl_t.rf('transfers', '[{"id":"TR-N","lotId":"MX-2","toStage":"extrusion","qtySent":10,"status":"in_transit"}]', 'createTransfer') $$, 'RF_TRANSFER_CLOSED', 'nor does the RB head');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select throws_ok($$ select fl_t.rf('transfers', '[{"id":"TR-N","lotId":"MX-2","toStage":"extrusion","qtySent":10,"status":"in_transit"}]', 'createTransfer') $$, 'RF_TRANSFER_CLOSED', 'nor planning');
reset role;
update public.rf_lots set transferred_qty = 19 where is_test and lot_no = 'MX-2';
insert into public.rf_transfers (is_test, transfer_no, lot_no, order_no, from_stage, to_stage, qty_sent, qty_received, uom, status, remaining) values
  (true, 'TR-OLD', 'MX-2', 'WO-1', 'mixing', 'extrusion', 19, 19, 'kg', 'received', 19);
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select lives_ok($$ select fl_t.ex('EX-3', fl_t.src('TR-OLD', 15, 'transfer'), 90) $$, 'an old received note is still usable');
select is((fl_t.rec('transfers', 'TR-OLD') ->> 'remaining') || ' ' || fl_t.state('MX-2'), '4 false|pass|49|0|19', 'and is taken from the note, not twice from the lot');
select throws_ok($$ select fl_t.ex('EX-4', fl_t.src('MX-2', 31), 180) $$, 'RF_INVALID_LOT', 'what the note holds is not on the lot any more');

-- 7. เส้นทางอบ --------------------------------------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
-- ยังไม่มีใบ: ผู้บันทึกเลือกวิธีเอง
select lives_ok($$ select fl_t.cu('CU-0', fl_t.src('EX-1', 20), fl_t.oven(300), 20) $$, 'without a sheet the worker picks the method and nothing is held');
select is(fl_t.state('CU-0'), 'false|pass|20|0|0', 'one method finishes the lot');
select throws_ok($$ select fl_t.cu('CU-X', fl_t.src('EX-1', 20), fl_t.steps(fl_t.hcm())) $$, 'RF_INVALID_LOT', 'two steps start with Oven, with or without a sheet');
select set_config('test.v3', fl_t.rver()::text, true);
select fl_t.sheet(1, true);
select is(fl_t.sheet_ref('hcm'), '{"id":"STD-FL1","rev":1}'::jsonb, 'the item now has an approved sheet with Oven and HCM');
select throws_ok($$ select fl_t.cu('CU-1', fl_t.src('EX-1', 100), fl_t.oven(), 98) $$, 'RF_INVALID_LOT', 'the item needs both steps');
select throws_ok($$ select fl_t.cu('CU-1', fl_t.src('EX-1', 100), fl_t.oven() - 'std', 98, 0, 'OV-T', current_setting('test.v3')::bigint) $$, 'RF_STALE', 'a client that has not seen the sheet is told so');
select throws_ok($$ select fl_t.cu('CU-1', fl_t.src('EX-1', 100), fl_t.steps(fl_t.hcm())) $$, 'RF_INVALID_LOT', 'HCM does not come first');
select throws_ok($$ select fl_t.cu('CU-1', fl_t.src('EX-1', 100), fl_t.steps(fl_t.oven(), fl_t.hcm()), 98) $$, 'RF_INVALID_LOT', 'the two steps are not recorded together');
select throws_ok($$ select fl_t.cu('CU-1', fl_t.src('EX-1', 100), fl_t.steps(fl_t.oven()), 98) $$, 'RF_INVALID_LOT', 'no quantity after Oven');
select set_config('test.ov', fl_t.usage('OV-T')::text, true);
select lives_ok($$ select fl_t.cu('CU-1', fl_t.src('EX-1', 100), fl_t.steps(fl_t.oven(166, '["temp","time"]'))) $$, 'Oven is recorded for 100 m');
select is(fl_t.state('CU-1') || ' ' || (fl_t.lot('CU-1') ->> 'holdReasons'), 'true|-|0|0|0 ["Oven อุณหภูมิอบ 166 °C นอกสเปก 160±5"]', 'out of spec, still in progress');
select is(fl_t.lot('CU-1') #>> '{params,steps,0,std,id}', 'STD-FL1', 'the step keeps the sheet it was judged by');
select is((fl_t.lot('CU-1') #> '{params,steps,0}') - 'by' - 'std', jsonb_build_object('method', 'oven', 'temp', 166, 'time', 240, 'moldId', 'OV-T', 'shift', 'D', 'auto', '["time"]'::jsonb,
  'at', current_setting('test.now_ms')::bigint), 'the step keeps its oven, time and the auto field');
select is(fl_t.state('EX-1'), 'false|pass|240|2|120', 'the rubber is taken from the extrusion lot at Oven');
select is(fl_t.usage('OV-T') - current_setting('test.ov')::numeric, 10::numeric, 'the oven counts 100 / 10 cycles');
select throws_ok($$ select fl_t.fin('FN-0', fl_t.src('CU-1', 10), 10) $$, 'RF_INVALID_TRANSITION', 'finishing cannot take it yet');
select throws_ok($$ select fl_t.cu('CU-1', fl_t.src('EX-1', 100), fl_t.steps(fl_t.oven(), fl_t.oven()), 98, 0, 'HC-T') $$, 'RF_INVALID_LOT', 'the second step is HCM');
select throws_ok($$ select fl_t.cu('CU-1', fl_t.src('EX-1', 100), fl_t.steps(fl_t.oven(), fl_t.hcm()), 98, 3, 'HC-T') $$, 'RF_INVALID_LOT', 'good + scrap cannot exceed what went in');
select throws_ok($$ select fl_t.cu('CU-1', fl_t.src('EX-1', 100), fl_t.steps(fl_t.oven(), fl_t.hcm()), 98, 0, 'NONE') $$, 'RF_INVALID_LOT', 'HCM needs a known line');
-- ใบ Rev. ใหม่ที่ไม่มี HCM ไม่กระทบล็อตที่เริ่มแล้ว
select fl_t.sheet(2, false);
select throws_ok($$ select fl_t.cu('CU-2', fl_t.src('EX-1', 10), fl_t.hcm() || jsonb_build_object('std', fl_t.sheet_ref()), 10, 0, 'HC-T') $$, 'RF_INVALID_LOT', 'a new lot follows the new sheet');
select throws_ok($$ select fl_t.cu('CU-2', fl_t.src('EX-1', 10), fl_t.steps(fl_t.oven())) $$, 'RF_INVALID_LOT', 'two steps need HCM values on the sheet');
select lives_ok($$ select fl_t.cu('CU-1', fl_t.src('EX-1', 100), fl_t.steps(fl_t.oven(1), fl_t.hcm()), 98, 2, 'HC-T') $$, 'the started lot is finished with HCM');
select is(fl_t.state('CU-1') || ' ' || (fl_t.lot('CU-1') #>> '{params,steps,0,temp}') || ' ' || (fl_t.lot('CU-1') ->> 'moldId'), 'false|hold|98|2|0 166 HC-T', 'held for the Oven step, whose value is kept');
select is(fl_t.usage('HC-T'), 10::numeric, 'the HCM line counts (98 + 2) / 10 cycles');
select throws_ok($$ select fl_t.cu('CU-1', fl_t.src('EX-1', 100), fl_t.steps(fl_t.oven(), fl_t.hcm(), fl_t.hcm()), 98, 2, 'HC-T') $$, 'RF_INVALID_TRANSITION', 'and takes no more steps');
select lives_ok($$ select fl_t.cu('CU-2', fl_t.src('EX-1', 10), fl_t.oven(160, '["temp"]'), 10) $$, 'a one-step route');
select is((fl_t.lot('CU-2') -> 'params') - 'std', '{"method":"oven","temp":160,"time":240,"auto":["temp"]}'::jsonb, 'keeps the plain shape');
select is(fl_t.lot('CU-2') #>> '{params,std,id}', 'STD-FL2', 'with the sheet in use when it was recorded');
select is((select x ->> 'status' from (select fl_t.fin('FN-1', fl_t.src('CU-2', 10), 10)) s, lateral (select fl_t.rec('orders', 'WO-1') x) o), 'in_progress', 'finishing takes straight from the curing lot');
select is(fl_t.state('CU-2') || ' ' || (fl_t.lot('FN-1') ->> 'qc'), 'false|pass|10|0|10 pass', 'and the whole flow ran without a transfer note');

-- 8. แก้ไขและยกเลิก ---------------------------------------------------------------------------------------------------------------
select throws_ok($$ select fl_t.fix('lots', 'CU-1', '{"goodQty":97}', 'correctLot') $$, 'RF_FORBIDDEN', 'staff cannot correct');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select fl_t.fix('lots', 'EX-1', '{}', 'cancelLot') $$, 'RF_USED_DOWNSTREAM lot:CU-0', 'a lot used by the next station cannot be cancelled');
select throws_ok($$ select fl_t.fix('lots', 'CU-2', '{"goodQty":9}', 'correctLot') $$, 'RF_BELOW_USED', 'nor corrected below what was taken');
select lives_ok($$ select fl_t.fix('lots', 'CU-1', jsonb_build_object('params', jsonb_set(jsonb_set(fl_t.lot('CU-1') -> 'params', '{steps,0,temp}', '161'), '{steps,0,time}', '241'), 'goodQty', 90), 'correctLot') $$, 'the head corrects a two-step lot');
select is(fl_t.changes('CU-1'), '{"goodQty":[98,90],"oven.temp":[166,161],"oven.time":[240,241]}'::jsonb, 'the changes name the step');
select is(fl_t.state('CU-1') || ' ' || (fl_t.lot('CU-1') ->> 'holdReasons'), 'false|pass|90|2|0 []', 'and the result is worked out again');
select ok(not (fl_t.lot('CU-1') #> '{params,steps,0}' ? 'auto') and fl_t.lot('CU-1') #> '{params,steps,0}' ? 'by', 'a corrected field is no longer an auto field; who recorded it stays');
select is(fl_t.usage('HC-T'), 10::numeric, '(90 + 2) / 10 is still 10 cycles');
select lives_ok($$ select fl_t.fix('lots', 'CU-1', '{}', 'cancelLot') $$, 'the head cancels it');
select is(fl_t.state('EX-1') || ' ' || fl_t.usage('HC-T'), 'false|pass|240|2|30 0', 'the rubber and the cycles go back');
select lives_ok($$ select fl_t.fix('lots', 'EX-2', jsonb_build_object('sources', fl_t.src('MX-1', 5)), 'correctLot') $$, 'the head lowers the kilos used');
select is(fl_t.state('MX-1'), 'false|pass|48|1|45', 'and the lot gets them back');
select throws_ok($$ select fl_t.fix('lots', 'EX-2', jsonb_build_object('sources', fl_t.src('MX-1', 8.5)), 'correctLot') $$, 'RF_INVALID_LOT', 'but not more than the lot has');
-- ล็อตที่ยังไม่ครบขั้น: แก้ได้เฉพาะขั้นที่บันทึกแล้ว · ยกเลิกแล้วชุดกลับมาให้เริ่มใหม่
select lives_ok($$ select fl_t.mix('MX-P2', 'REQ-3', 2, jsonb_build_array(fl_t.stage(0))) $$, 'the head records preparation of batch 2');
select throws_ok($$ select fl_t.fix('lots', 'MX-P2', '{"goodQty":10}', 'correctLot') $$, 'RF_INVALID_LOT', 'a correction cannot give it a quantity');
select throws_ok($$ select fl_t.fix('lots', 'MX-P2', jsonb_build_object('params', jsonb_build_object('stages', jsonb_build_array(fl_t.stage(0), fl_t.stage(1)))), 'correctLot') $$, 'RF_INVALID_LOT',
  'nor add a step');
select lives_ok($$ select fl_t.fix('lots', 'MX-P2', jsonb_build_object('params', jsonb_build_object('stages', jsonb_build_array('{"stage":0,"mixMin":15}'::jsonb))), 'correctLot') $$, 'it corrects a recorded value');
select is(fl_t.changes('MX-P2')::text || fl_t.state('MX-P2'), '{"stage0.mixMin": [12, 15]}true|-|0|0|0', 'the lot is still in progress');
select ok(fl_t.lot('MX-P2') #> '{params,stages,0}' ? 'at' and fl_t.rest('MX-P2') = 1.50, 'with its time and rest');
select lives_ok($$ select fl_t.fix('lots', 'MX-P2', '{}', 'cancelLot') $$, 'the head cancels a lot in progress');
select throws_ok($$ select fl_t.mix('MX-P2', 'REQ-3', 2, jsonb_build_array(fl_t.stage(0), fl_t.stage(1))) $$, 'RF_INVALID_TRANSITION', 'a cancelled lot takes no more steps');
select lives_ok($$ select fl_t.mix('MX-P3', 'REQ-3', 2, jsonb_build_array(fl_t.stage(0))) $$, 'and the batch can be started again');
-- NCR ที่เปิดระหว่างทาง: ล็อตที่เสร็จต้องกัก
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select lives_ok($$ select fl_t.rf('ncrs', '[{"id":"NCR-F","title":"พบสิ่งปนเปื้อน","stage":"mixing","lotId":"MX-P3","severity":"major","defectQty":0,"whys":[],"containment":"","corrective":"","preventive":"","owner":"","status":"open"}]', 'createNcr') $$, 'QA opens an NCR on it');
select is(fl_t.state('MX-P3'), 'true|-|0|0|0', 'which leaves it in progress');
select fl_t.cooled('MX-P3');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select lives_ok($$ select fl_t.mix('MX-P3', 'REQ-3', 2, jsonb_build_array(fl_t.stage(0), fl_t.stage(1), fl_t.stage(2)), 48) $$, 'the batch is finished');
select is(fl_t.lot('MX-P3') ->> 'qc' || ' ' || (fl_t.lot('MX-P3') ->> 'holdReasons'), 'hold ["เปิด NCR-F"]', 'and held for the open NCR');
-- Oven แล้วรอ HCM: แก้ปริมาณที่ใช้และยกเลิกได้ ยางกลับล็อตฉีด
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select lives_ok($$ select fl_t.sheet(3, true) $$, 'a newer sheet has HCM again');
select set_config('test.ov', fl_t.usage('OV-T')::text, true);
select lives_ok($$ select fl_t.cu('CU-3', fl_t.src('EX-1', 100), fl_t.steps(fl_t.oven())) $$, 'Oven of 100 m');
select lives_ok($$ select fl_t.fix('lots', 'CU-3', jsonb_build_object('sources', fl_t.src('EX-1', 60)), 'correctLot') $$, 'the head lowers it to 60 m');
select is(fl_t.state('EX-1') || ' ' || (fl_t.usage('OV-T') - current_setting('test.ov')::numeric), 'false|pass|240|2|90 6', 'rubber and oven cycles follow');
select lives_ok($$ select fl_t.fix('lots', 'CU-3', '{}', 'cancelLot') $$, 'and cancels it');
select is(fl_t.state('EX-1') || ' ' || (fl_t.usage('OV-T') - current_setting('test.ov')::numeric), 'false|pass|240|2|30 0', 'everything goes back');

-- 9. ล็อตอบที่บันทึกก่อนมีใบมาตรฐาน (ไม่มีคีย์ std): อ่านและแก้ด้วยกติกาเดิม (rf_cure_specs) ------------------------------------
-- สเปกเดิมเขียนผ่าน RPC ไม่ได้แล้ว และล็อตใหม่ไม่เป็นรูปเดิม จึงใส่ทั้งสองอย่างตรงในตาราง (HCM เดิม = อุณหภูมิ เวลา ความดัน)
reset role;
insert into public.rf_cure_specs (is_test, item_code, cure) values (true, 'P-R3',
  '{"route":"oven_hcm","oven":{"temp":{"target":160,"tol":5},"time":{"target":240,"tol":10}},"hcm":{"temp":{"target":200,"tol":6},"pressure":{"target":150,"tol":15}}}');
update public.rf_master_state set version = version + 1 where is_test;
create function fl_t.as_old(p_id text, p_steps jsonb, p_reasons jsonb default '[]') returns void language sql volatile security definer as $$
  update public.rf_lots set params = jsonb_build_object('route', 'oven_hcm', 'steps', p_steps), hold_reasons = p_reasons where is_test and lot_no = p_id;
  update public.rf_master_state set version = version + 1 where is_test;
$$;
create function fl_t.verdict(p_id text) returns jsonb language sql stable as $$
  select jsonb_build_array(fl_t.lot(p_id) -> 'qc', fl_t.lot(p_id) -> 'holdReasons')
$$;
-- แก้ค่าของขั้นหนึ่ง (p_path ใต้ params)
create function fl_t.fixat(p_id text, p_path text[], p_value jsonb) returns jsonb language sql volatile as $$
  select fl_t.fix('lots', p_id, jsonb_build_object('params', jsonb_set(fl_t.lot(p_id) -> 'params', p_path, p_value)), 'correctLot')
$$;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select lives_ok($$ select fl_t.cu('CU-4', fl_t.src('EX-1', 20), fl_t.steps(fl_t.oven())) $$, 'a two-step lot, Oven');
select lives_ok($$ select fl_t.cu('CU-4', fl_t.src('EX-1', 20), fl_t.steps(fl_t.oven(), fl_t.hcm()), 20, 0, 'HC-T') $$, 'and HCM');
select fl_t.as_old('CU-4', '[{"method":"oven","temp":160,"time":240,"moldId":"OV-T"},{"method":"hcm","temp":200,"time":150,"pressure":150,"moldId":"HC-T"}]');
select is(fl_t.lot('CU-4') #>> '{params,steps,1,pressure}', '150', 'an old two-step lot is still read with its pressure');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select fl_t.fix('lots', 'CU-4', jsonb_build_object('params', (fl_t.lot('CU-4') -> 'params') #- '{steps,1,pressure}'), 'correctLot') $$, 'RF_INVALID_LOT',
  'an old HCM step still needs its pressure');
select lives_ok($$ select fl_t.fixat('CU-4', '{steps,0,temp}', '170') $$, 'the head corrects the Oven temperature of the old lot');
select is(fl_t.verdict('CU-4'), '["hold",["Oven อุณหภูมิอบ 170 °C นอกสเปก 160±5"]]'::jsonb, 'judged by the old cure spec of the item');
select lives_ok($$ select fl_t.fixat('CU-4', '{steps,1,pressure}', '170') $$, 'and the HCM pressure');
select is(fl_t.verdict('CU-4'), '["hold",["Oven อุณหภูมิอบ 170 °C นอกสเปก 160±5","HCM ความดัน 170 bar นอกสเปก 150±15"]]'::jsonb, 'with the old HCM rule');
select is(fl_t.changes('CU-4'), '{"hcm.pressure":[150,170]}'::jsonb, 'the change names the step');
select ok(not (fl_t.lot('CU-4') #> '{params,steps,0}' ? 'std') and not (fl_t.lot('CU-4') #> '{params,steps,1}' ? 'std'), 'an old lot gets no sheet key');
-- ล็อตเดิมที่ค้างหลัง Oven: ต่อด้วย HCM แบบใหม่ (4 ตู้ เทียบใบที่ใช้งานตอนบันทึก) ขั้น Oven ยังเป็นกติกาเดิม
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select lives_ok($$ select fl_t.cu('CU-5', fl_t.src('EX-1', 20), fl_t.steps(fl_t.oven())) $$, 'another lot, Oven only');
select fl_t.as_old('CU-5', '[{"method":"oven","temp":168,"time":240,"moldId":"OV-T"}]', '["Oven อุณหภูมิอบ 168 °C นอกสเปก 160±5"]');
select throws_ok($$ select fl_t.cu('CU-5', fl_t.src('EX-1', 20), fl_t.steps(fl_t.oven(), '{"method":"hcm","temp":200,"time":150,"pressure":150}'::jsonb || jsonb_build_object('std', fl_t.sheet_ref('hcm'))), 20, 0, 'HC-T') $$, 'RF_INVALID_LOT',
  'its HCM step cannot be recorded in the old shape any more (four cabinets are required)');
select lives_ok($$ select fl_t.cu('CU-5', fl_t.src('EX-1', 20), fl_t.steps(fl_t.oven(), jsonb_set(fl_t.hcm(), '{cabinets,2,temp}', '207')), 20, 0, 'HC-T') $$,
  'the old lot in progress is finished with the four cabinets');
select is(fl_t.verdict('CU-5'), '["hold",["Oven อุณหภูมิอบ 168 °C นอกสเปก 160±5","HCM ตู้ 3 207 °C นอกสเปก 200±6"]]'::jsonb, 'held for the old Oven step and the new HCM step');
select ok(not (fl_t.lot('CU-5') #> '{params,steps,0}' ? 'std') and fl_t.lot('CU-5') #>> '{params,steps,1,std,id}' = 'STD-FL3', 'only the new step has a sheet');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select lives_ok($$ select fl_t.fixat('CU-5', '{steps,1,cabinets,2,temp}', '200') $$, 'the head corrects cabinet 3');
select is(fl_t.verdict('CU-5'), '["hold",["Oven อุณหภูมิอบ 168 °C นอกสเปก 160±5"]]'::jsonb, 'the Oven step is still judged by the old cure spec');
select is(fl_t.changes('CU-5'), '{"hcm.c3.temp":[207,200]}'::jsonb, 'the change names the cabinet');
select lives_ok($$ select fl_t.fixat('CU-5', '{steps,0,temp}', '161') $$, 'and the Oven temperature');
select is(fl_t.verdict('CU-5'), '["pass",[]]'::jsonb, 'now it passes');

reset role;
select throws_ok($$ update public.rf_lots set in_progress = true where is_test and lot_no = 'EX-1' $$, '23514', null, 'the table itself refuses an in-progress extrusion lot');
select throws_ok($$ update public.rf_lots set in_progress = true where is_test and lot_no = 'MX-W1' $$, '23514', null, 'and an in-progress lot with a result');

select * from finish();
rollback;
