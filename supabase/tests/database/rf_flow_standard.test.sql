-- RubberFlow การกรอกตั้งแต่ผสมถึงอบตามใบมาตรฐาน (20270311010000_rf_flow_standard.sql · 20270312010000_rf_require_sheet_keys.sql · docs/specs/rubberflow-standards.md)
-- ตรวจทั้งอนุญาตและปฏิเสธ: สิทธิ์ของฟังก์ชัน · คีย์ใหม่ของใบ · กติกาของชุดผสม (ใบก่อน สูตรทีหลัง) · เกินค่าสูงสุด = กัก · เวลาตากจากใบ · ยืนยันสี · หลายสี
-- · ชุดที่เริ่มแล้วใช้ใบเดิมจนจบ · ขั้นที่ 3 พร้อมการฉีด · ไม่ถามหัวดาย แม่พิมพ์ / สายอบ · หน้าเว็บรุ่นก่อนที่ไม่ส่งคีย์ใหม่ถูกปฏิเสธ ชุดที่เริ่มไว้ก่อนทำต่อได้ · แก้ไขล็อต
-- ค่าทุกค่า รหัสยาง และสีเป็นของสมมติ
-- (authenticated อ่านตาราง rf_* ตรงไม่ได้ จึงอ่านตารางและแก้ข้อมูลตั้งต้นด้วย reset role หรือตัวช่วย security definer)
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. สิทธิ์ ---------------------------------------------------------------------------------------------------------------------
create temp table fs_funcs (fn regprocedure) on commit drop;
insert into fs_funcs select f::regprocedure from unnest(array[
  'private.rf_mix_target(jsonb,jsonb,numeric)', 'private.rf_mix_spec(jsonb,text,public.rf_recipes)', 'private.rf_mix_rest(jsonb,public.rf_recipes,integer,boolean)',
  'private.rf_step3_due(text,boolean)', 'private.rf_step3_values(jsonb,jsonb)', 'private.rf_parse_standard(jsonb)', 'private.rf_pair_out(numeric,jsonb)',
  'private.rf_std_spec(jsonb,text)', 'private.rf_lot_values(text,jsonb,numeric,numeric,numeric,public.rf_requisitions,public.rf_orders,boolean)',
  'private.rf_mix_steps(jsonb,jsonb,public.rf_requisitions,public.rf_recipes,numeric,numeric,text,text,text)',
  'private.rf_add_step(text,public.rf_lots,jsonb,bigint,bigint)', 'private.rf_save_lots(public.employees,text,boolean,boolean,text,jsonb,bigint,bigint)',
  'private.rf_correct_lot(public.employees,text,text,jsonb,bigint,bigint)']) f;
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from fs_funcs s join pg_proc p on p.oid = s.fn),
  'every new and replaced function is security definer with an empty search_path');
select is((select coalesce(array_agg(s.fn::text order by s.fn::text), '{}') from fs_funcs s
           where has_function_privilege('anon', s.fn, 'execute') or has_function_privilege('authenticated', s.fn, 'execute')), '{}'::text[],
  'neither anon nor authenticated may execute any of them');
set local role authenticated;
select throws_ok($$ select private.rf_step3_values('{"added":true,"method":"x"}', null) $$, '42501', null, 'a signed-in client cannot call the step 3 check');
select throws_ok($$ select private.rf_step3_due('MX-1', true) $$, '42501', null, 'nor ask whether a lot needs step 3');
reset role;
select is(private.bom_real_open(), false, 'the module stays in test mode');

-- 2. คีย์ใหม่ของใบ ----------------------------------------------------------------------------------------------------------------
select is(private.rf_parse_standard(x.v), x.v, 'kept as sent: ' || x.why)
from (values
  ('{"mix":{"stages":[{"stage":2,"mixerTemp":70,"mixerMax":92,"mixMin":5,"restHours":6}]}}'::jsonb, 'an upper limit and a rest on step 2'),
  ('{"mix":{"stages":[{"stage":2,"mixerMax":92}]}}', 'an upper limit alone'), ('{"mix":{"stages":[{"stage":2,"mixerTemp":92,"mixerMax":92}]}}', 'a target at the limit'),
  ('{"mix":{"stages":[{"stage":1,"restHours":0}]}}', 'no rest at all'), ('{"mix":{"noColor":true}}', 'no colour mixed')) x(v, why);
select is(private.rf_parse_standard(x.v), '{}'::jsonb, 'nothing to keep: ' || x.why)
from (values ('{"mix":{"noColor":false}}'::jsonb, 'noColor false'), ('{"mix":{"noColor":null}}', 'noColor null')) x(v, why);
select throws_ok(format('select private.rf_parse_standard(%L::jsonb)', x.v), 'RF_INVALID_STANDARD', 'refused values: ' || x.why)
from (values
  ('{"mix":{"noColor":"true"}}', 'noColor as text'), ('{"mix":{"noColor":1}}', 'noColor as a number'),
  ('{"mix":{"stages":[{"stage":1,"mixerMax":92}]}}', 'an upper limit on step 1'), ('{"mix":{"stages":[{"stage":2,"mixerTemp":93,"mixerMax":92}]}}', 'a target over the limit'),
  ('{"mix":{"stages":[{"stage":2,"mixerMax":0}]}}', 'a limit of zero'), ('{"mix":{"stages":[{"stage":2,"mixerMax":"92"}]}}', 'a limit as text'),
  ('{"mix":{"stages":[{"stage":1,"restHours":-1}]}}', 'a negative rest'), ('{"mix":{"stages":[{"stage":1,"restHours":1001}]}}', 'a rest over 1000 hours'),
  ('{"mix":{"stages":[{"stage":1,"restHours":"8"}]}}', 'a rest as text')) x(v, why);
select is(private.rf_pair_out(x.v, x.pair), x.want, 'the accepted range: ' || x.why)
from (values (92::numeric, '{"max":92}'::jsonb, null::text, 'on the limit'), (92.5, '{"max":92}', 'ไม่เกิน 92', 'over it'), (1, '{"target":70,"max":92}', null, 'far below is fine'),
             (93, '{"target":70,"max":92}', 'ไม่เกิน 92', 'over it with a target'), (151, '{"min":140,"max":150}', '140–150', 'a range still names both ends'),
             (99, '{"target":70}', null, 'a target alone never holds')) x(v, pair, want, why);

-- 3. บัญชีทดสอบและตัวช่วย ----------------------------------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values ('8f1a0000-0000-0000-0000-000000000001', 'rfflow-admin@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8f1a0000-0000-0000-0000-000000000101', 'RFFLOW-ADMIN', 'Rfflow', 'Admin', 'rfflow-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8f1a0000-0000-0000-0000-000000000001');
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select set_config('test.now_ms', (extract(epoch from now()) * 1000)::bigint::text, true);

create schema fs_t;
grant usage on schema fs_t to authenticated;
create function fs_t.rver() returns bigint language sql stable as $$ select (public.app_rf_master() ->> 'version')::bigint $$;
create function fs_t.rf(p_list text, p_rows jsonb, p_action text, p_base bigint default null) returns jsonb language sql volatile as $$
  select public.app_rf_save(jsonb_build_object(p_list, jsonb_build_object('upsert', p_rows)), coalesce(p_base, fs_t.rver()), p_action)
$$;
create function fs_t.rec(p_list text, p_id text) returns jsonb language sql stable as $$
  select x from jsonb_array_elements(public.app_rf_master() -> p_list) x where x ->> 'id' = p_id
$$;
create function fs_t.lot(p_id text) returns jsonb language sql stable as $$ select fs_t.rec('lots', p_id) $$;
-- 'กำลังทำ|qc|เหตุผลกัก'
create function fs_t.state(p_id text) returns text language sql stable as $$
  select concat_ws('|', coalesce(l ->> 'inProgress', 'false'), coalesce(l ->> 'qc', '-'), (select string_agg(r, ' + ') from jsonb_array_elements_text(l -> 'holdReasons') r)) from fs_t.lot(p_id) l
$$;
create function fs_t.rest(p_id text) returns numeric language sql stable as $$
  select round(((fs_t.lot(p_id) ->> 'readyAt')::numeric - current_setting('test.now_ms')::numeric) / 3600000, 2)
$$;
create function fs_t.cooled(p_id text) returns void language sql volatile security definer as $$
  update public.rf_lots set ready_at = now() - interval '1 minute' where is_test and lot_no = p_id;
$$;
create function fs_t.usage(p_mold text) returns numeric language sql stable security definer as $$ select total_usage from public.rf_molds where is_test and mold_no = p_mold $$;
create function fs_t.lots() returns integer language sql stable security definer as $$ select count(*)::integer from public.rf_lots where is_test $$;
create function fs_t.put(p_no text, p_item text, p_content jsonb, p_color text, p_rev integer default 1) returns void language sql volatile security definer as $$
  update public.rf_standards set status = 'retired', retired_at = now()
  where is_test and status = 'approved' and item_code = p_item and color_key = private.rf_std_key(p_color);
  insert into public.rf_standards (is_test, std_no, item_code, color, rev, status, content, approved_at) values (true, p_no, p_item, p_color, p_rev, 'approved', p_content, now());
  update public.rf_master_state set version = version + 1 where is_test;
$$;
create function fs_t.ref(p_no text) returns jsonb language sql stable security definer as $$
  select jsonb_build_object('id', s.std_no, 'rev', s.rev) from public.rf_standards s where s.is_test and s.std_no = p_no
$$;
create function fs_t.mixspec(p_no text, p_recipe text) returns jsonb language sql stable security definer as $$
  select private.rf_mix_spec(s.content, s.color, r) from public.rf_standards s, public.rf_recipes r
  where s.is_test and s.std_no = p_no and r.is_test and r.recipe_code = p_recipe
$$;
-- แถวล็อตผสม · p_std: ไม่ส่ง (null) = ไม่มีคีย์ std (หน้าเว็บรุ่นก่อน) · 'null' = ไม่มีใบ
create function fs_t.mix(p_id text, p_req text, p_no integer, p_std jsonb, p_stages jsonb, p_good numeric default 0, p_base bigint default null) returns jsonb language sql volatile as $$
  select fs_t.rf('lots', jsonb_build_array(jsonb_build_object('id', p_id, 'stage', 'mixing', 'uom', 'kg', 'machine', 'Auto', 'shift', 'D',
    'sources', jsonb_build_array(jsonb_build_object('type', 'requisition', 'id', p_req)),
    'params', jsonb_build_object('batchNo', p_no, 'stages', p_stages) || case when p_std is null then '{}'::jsonb else jsonb_build_object('std', p_std) end,
    'goodQty', p_good, 'scrapQty', 0, 'scrapReason', '')), 'recordMixing', p_base)
$$;
create function fs_t.src(p_id text, p_qty numeric) returns jsonb language sql immutable as $$ select jsonb_build_array(jsonb_build_object('type', 'lot', 'id', p_id, 'qty', p_qty)) $$;
create function fs_t.ex(p_id text, p_src text, p_params jsonb, p_extra jsonb default '{}', p_good numeric default 50) returns jsonb language sql volatile as $$
  select fs_t.rf('lots', jsonb_build_array(jsonb_build_object('id', p_id, 'stage', 'extrusion', 'uom', 'm', 'shift', 'D', 'sources', fs_t.src(p_src, 10),
    'params', '{"reworkKg":0}'::jsonb || p_params, 'goodQty', p_good, 'scrapQty', 0, 'scrapReason', '') || p_extra), 'recordExtrusion')
$$;
create function fs_t.cu(p_id text, p_src text, p_params jsonb, p_good numeric default 0, p_extra jsonb default '{}') returns jsonb language sql volatile as $$
  select fs_t.rf('lots', jsonb_build_array(jsonb_build_object('id', p_id, 'stage', 'curing', 'uom', 'm', 'shift', 'D', 'sources', fs_t.src(p_src, 10),
    'params', p_params, 'goodQty', p_good, 'scrapQty', 0, 'scrapReason', '') || p_extra), 'recordCuring')
$$;
create function fs_t.fix(p_id text, p_params jsonb) returns jsonb language sql volatile as $$
  select fs_t.rf('lots', jsonb_build_array(fs_t.lot(p_id) || jsonb_build_object('params', p_params, 'correction', jsonb_build_object('reason', 'ทดสอบแก้ไข'))), 'correctLot')
$$;
create function fs_t.changes(p_id text) returns jsonb language sql stable as $$ select fs_t.lot(p_id) -> 'corrections' -> -1 -> 'changes' $$;
create function fs_t.recipe(p_id text, p_stages jsonb, p_items jsonb) returns jsonb language sql volatile as $$
  select fs_t.rf('recipes', jsonb_build_array(jsonb_build_object('id', p_id, 'revision', 1, 'productCode', 'P-' || p_id, 'uom', 'm', 'batchKg', 50, 'stages', p_stages, 'dumpTol', 6,
    'restHours', 4, 'yieldPerKg', 6, 'items', p_items, 'status', 'draft')), 'createRecipe')
$$;

-- 4. ข้อมูลตั้งต้น -----------------------------------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"8f1a0000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select ok(fs_t.rf('materials', '[{"code":"MAT-A","name":"ยาง","category":"วัตถุดิบ","storage":"A-1","uom":"kg","active":true},
  {"code":"MAT-C","name":"เคมีขั้นที่ 3","category":"วัตถุดิบ","storage":"A-1","uom":"kg","active":true}]', 'saveMaterial') is not null, 'the planner adds the materials');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select set_config('test.s1', '{"stage":1,"mixerTemp":80,"dumpTemp":115,"mixMin":3}', true), set_config('test.s2', '{"stage":2,"mixerTemp":90,"dumpTemp":140,"mixMin":2}', true),
       set_config('test.s3', '{"stage":3,"mixerTemp":60,"dumpTemp":95,"mixMin":2}', true);
select set_config('test.s12', jsonb_build_array(current_setting('test.s1')::jsonb, current_setting('test.s2')::jsonb)::text, true);
select lives_ok($$ select fs_t.recipe('R2', current_setting('test.s12')::jsonb, '[{"materialCode":"MAT-A","phr":100,"stage":1}]') $$, 'a recipe with two steps and one rest');
select lives_ok($$ select fs_t.recipe('R3', current_setting('test.s12')::jsonb || current_setting('test.s3')::jsonb, '[{"materialCode":"MAT-A","phr":100,"stage":1}]') $$, 'one with a step 3 standard');
select lives_ok($$ select fs_t.recipe('RW', current_setting('test.s12')::jsonb, '[{"materialCode":"MAT-A","stage":1,"kg":49,"unit":"kg"},{"materialCode":"MAT-C","stage":3,"kg":1,"unit":"kg"}]') $$,
  'and a weighed one with step 3 chemicals but no step 3 standard');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select ok(fs_t.rf('recipes', (select jsonb_agg(r || '{"status":"approved"}'::jsonb) from jsonb_array_elements(public.app_rf_master() -> 'recipes') r), 'approveRecipe') is not null, 'the RB head approves them');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select ok(fs_t.rf('orders', (select jsonb_agg(jsonb_build_object('id', 'WO-' || w.s, 'customer', 'ACME', 'customerPo', 'PI-F', 'recipeId', w.recipe, 'recipeRevision', 1, 'color', 'ดำ',
    'targetQty', 1000, 'targetKg', 200, 'producedQty', 0, 'startDate', 1762387200000, 'dueDate', 1765065600000, 'priority', 'normal', 'note', '', 'status', 'planned'))
  from (values ('S', 'R3'), ('N', 'R2'), ('W', 'RW'), ('C', 'R2'), ('P', 'R2'), ('3', 'R3')) as w(s, recipe)), 'createOrder') is not null, 'the planner opens the work orders');
select ok(fs_t.rf('orders', (select jsonb_agg(w || '{"status":"released"}'::jsonb) from jsonb_array_elements(public.app_rf_master() -> 'orders') w), 'setOrderStatus') is not null, 'and releases them');
reset role;
insert into public.rf_material_lots (is_test, lot_no, material_code, qty_kg, rb_kg, initial_kg, expiry)
select true, 'RML-' || m, 'MAT-' || m, 0, 3000, 3000, current_setting('test.now_ms')::bigint + 864000000 from unnest(array['A', 'C']) m;
insert into public.rf_molds (is_test, mold_no, name, kind, unit, per_cycle, clean_every) values
  (true, 'DIE-T', 'หัวดาย', 'die', 'm', 1, 100000), (true, 'OV-T', 'ตู้อบ 1', 'mold', 'm', 10, 100000), (true, 'HC-T', 'HCM 1', 'mold', 'm', 10, 100000);
update public.rf_orders o set source_job_no = null, product_code = 'RB-DM2' || v.n || '-02-1000-10-20'
from (values ('S', 1), ('N', 2), ('W', 3), ('C', 4), ('P', 5), ('3', 6)) v(s, n) where o.is_test and o.wo_no = 'WO-' || v.s;
select set_config('test.sheet', '{"mix":{"stages":[{"stage":1,"mixerTemp":78,"dumpTemp":112,"mixMin":4,"restHours":8},{"stage":2,"mixerMax":92,"mixMin":5,"restHours":6}]},
  "step3":{"method":"2 ลูกกลิ้ง","temp":"55 °C","min":"6-8"},"extrusion":{"plate":"P","rpm":[10]},"raw":{"id":{"target":10,"tol":0.5},"od":{"target":20,"tol":0.5}},
  "oven":{"temp":{"target":155,"tol":5},"min":{"target":90,"tol":5}},
  "hcm":{"cabinets":[{"temp":{"target":200,"tol":6},"speed":2},{"temp":{"target":200,"tol":6},"speed":2},{"temp":{"target":200,"tol":6},"speed":2},{"temp":{"target":200,"tol":6},"speed":2}]}}', true);
select fs_t.put('STD-S', 'RB-DM21-02-1000-10-20', current_setting('test.sheet')::jsonb, 'BK01');
select fs_t.put('STD-CB', 'RB-DM24-02-1000-10-20', '{"mix":{"stages":[{"stage":1,"mixerTemp":70}]}}', 'BK01');
select fs_t.put('STD-CW', 'RB-DM24-02-1000-10-20', '{"mix":{"stages":[{"stage":1,"mixerTemp":60}]},"step3":{"method":"ผสมมือ"}}', 'WH01');
select fs_t.put('STD-P', 'RB-DM25-02-1000-10-20', '{"mix":{"noColor":true,"stages":[{"stage":2,"mixerTemp":70,"dumpTemp":120}]}}', 'BK01');
update public.rf_master_state set version = version + 1 where is_test;

-- 5. กติกาของชุดผสม: ใบก่อน ค่าที่ใบไม่ให้ใช้ของสูตร ----------------------------------------------------------------------------------
select is(fs_t.mixspec('STD-S', 'R3'), '{"stages":[{"stage":1,"mixerTemp":{"target":78},"dumpTemp":{"target":112,"tol":6},"mixMin":{"target":4},"restHours":8},
  {"stage":2,"mixerTemp":{"max":92},"mixMin":{"target":5},"restHours":6}],"color":"BK01","step3":true}'::jsonb,
  'the sheet wins; the recipe tolerance goes around its dump temperature; step 2 asks for no dump temperature; step 3 leaves the mixing');
select is(fs_t.mixspec('STD-CB', 'R3'), '{"stages":[{"stage":1,"mixerTemp":{"target":70},"dumpTemp":{"target":115,"tol":6},"mixMin":{"target":3},"restHours":0},
  {"stage":2,"mixerTemp":{"target":90},"dumpTemp":{"target":140,"tol":6},"mixMin":{"target":2},"restHours":0},
  {"stage":3,"mixerTemp":{"target":60},"dumpTemp":{"target":95,"tol":6},"mixMin":{"target":2},"restHours":4}],"color":"BK01"}'::jsonb,
  'what the sheet leaves out comes from the recipe, its step 3 and its single rest after the last step included');
select is(fs_t.mixspec('STD-CW', 'R3') -> 'stages' -> -1 -> 'restHours', '4'::jsonb, 'with step 3 at the extruder the recipe rest follows step 2');
select is(fs_t.mixspec('STD-P', 'R2') - 'stages', '{}'::jsonb, 'a sheet that mixes no colour names none');
select is(fs_t.mixspec('STD-P', 'R2') #> '{stages,1,dumpTemp}', '{"target":120,"tol":6}'::jsonb, 'a dump temperature on step 2 of the sheet is asked for');

set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select lives_ok($$ select fs_t.rf('requisitions', jsonb_build_array(jsonb_build_object('id', 'REQ-' || x.s, 'orderId', 'WO-' || x.s, 'batches', 4, 'note', '')), 'createRequisition')
  from unnest(array['S', 'N', 'W', 'C', 'P', '3']) as x(s) $$, 'RB draws four batches for each');

-- 6. ผสมตามใบ (WO-S) ------------------------------------------------------------------------------------------------------------
select set_config('test.m1', '{"stage":1,"mixerTemp":78,"dumpTemp":112,"mixMin":4}', true), set_config('test.m2', '{"stage":2,"mixerTemp":85,"mixMin":5,"color":"BK01"}', true);
select throws_ok(format($q$ select fs_t.mix('MX-X', 'REQ-S', 1, %L::jsonb, %L::jsonb) $q$, x.std, jsonb_build_array(x.row::jsonb)), 'RF_INVALID_LOT', 'refused step 1: ' || x.why)
from (values
  ('null', current_setting('test.m1'), 'no sheet named although there is one'), ('{"id":"STD-S","rev":2}', current_setting('test.m1'), 'a revision that does not exist'),
  ('{"id":"STD-P","rev":1}', current_setting('test.m1'), 'the sheet of another code'), ('"STD-S"', current_setting('test.m1'), 'the sheet as a text'),
  (fs_t.ref('STD-S')::text, '{"stage":1,"mixerTemp":78,"dumpTemp":112}', 'mixing time missing'), (fs_t.ref('STD-S')::text, '{"stage":1,"mixerTemp":78,"mixMin":4}', 'dump temperature missing'),
  (fs_t.ref('STD-S')::text, '{"stage":1,"mixerTemp":"78","dumpTemp":112,"mixMin":4}', 'a value as text'), (fs_t.ref('STD-S')::text, '{"stage":1,"mixerTemp":78,"dumpTemp":112,"mixMin":0}', 'no mixing time'),
  (fs_t.ref('STD-S')::text, '{"stage":3,"mixerTemp":60,"dumpTemp":95,"mixMin":2}', 'step 3, which belongs to the extruder')) x(std, row, why);
select throws_ok($$ select fs_t.mix('MX-X', 'REQ-S', 1, fs_t.ref('STD-S'), jsonb_build_array(current_setting('test.m1')::jsonb, current_setting('test.m2')::jsonb), 48) $$, 'RF_RESTING',
  'the rest of the sheet stands between the two steps, although the recipe has none there');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select fs_t.mix('MX-X', 'REQ-S', 1, fs_t.ref('STD-S'), jsonb_build_array(current_setting('test.m1')::jsonb)) $$, 'RF_FORBIDDEN', 'QA does not record a step');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select is(fs_t.lots(), 0, 'no refused lot was stored');
select lives_ok($$ select fs_t.mix('MX-1', 'REQ-S', 1, fs_t.ref('STD-S') || '{"spec":{"stages":[]}}', jsonb_build_array(current_setting('test.m1')::jsonb || '{"auto":["mixerTemp","dumpTemp","mixMin"]}')) $$,
  'step 1 by the sheet, from a client that sends its own spec');
select is(fs_t.lot('MX-1') #> '{params,std}', fs_t.ref('STD-S') || jsonb_build_object('spec', '{"stages":[{"stage":1,"mixerTemp":{"target":78},"dumpTemp":{"target":112,"tol":6},"mixMin":{"target":4},"restHours":8},
  {"stage":2,"mixerTemp":{"max":92},"mixMin":{"target":5},"restHours":6}],"color":"BK01","step3":true}'::jsonb), 'is ignored: the server stores its own');
select is(fs_t.lot('MX-1') #> '{params,stages,0,auto}', '["mixerTemp","dumpTemp","mixMin"]'::jsonb, 'the prefilled values are compared with the sheet, not the recipe');
select is(fs_t.rest('MX-1') || '|' || fs_t.state('MX-1'), '8.00|true|-', 'the batch rests as long as the sheet says');
select throws_ok($$ select fs_t.mix('MX-1', 'REQ-S', 1, fs_t.ref('STD-S'), jsonb_build_array(current_setting('test.m1')::jsonb, current_setting('test.m2')::jsonb), 48) $$, 'RF_RESTING', 'step 2 waits for it');
select fs_t.cooled('MX-1');
select throws_ok(format($q$ select fs_t.mix('MX-1', 'REQ-S', 1, fs_t.ref('STD-S'), jsonb_build_array(current_setting('test.m1')::jsonb, %L::jsonb), 48) $q$, x.row), 'RF_INVALID_LOT', 'refused step 2: ' || x.why)
from (values ((current_setting('test.m2')::jsonb - 'color')::text, 'the colour is not confirmed'), ((current_setting('test.m2')::jsonb || '{"color":"WH01"}')::text, 'another colour'),
             ((current_setting('test.m2')::jsonb || '{"color":true}')::text, 'the colour as a tick'), ((current_setting('test.m2')::jsonb - 'mixerTemp')::text, 'the limited temperature missing')) x(row, why);
-- ใบใหม่ระหว่างที่ชุดค้างอยู่: ชุดที่เริ่มแล้วใช้ใบเดิมจนจบ
select fs_t.put('STD-S2', 'RB-DM21-02-1000-10-20', jsonb_set(current_setting('test.sheet')::jsonb, '{mix,stages,1,mixerMax}', '83'), 'BK01', 2);
select lives_ok($$ select fs_t.mix('MX-1', 'REQ-S', 1, fs_t.ref('STD-S'), jsonb_build_array(current_setting('test.m1')::jsonb, current_setting('test.m2')::jsonb || '{"dumpTemp":999,"at":1}'), 48) $$,
  'step 2 at 85 °C, while a newer sheet allows only 83');
select is(fs_t.state('MX-1') || '|' || fs_t.rest('MX-1'), 'false|pass|6.00', 'is judged by the sheet it began with, below the limit is fine');
select is((fs_t.lot('MX-1') #> '{params,stages,1}') - array['at', 'by', 'machine', 'shift'], '{"stage":2,"mixerTemp":85,"mixMin":5,"color":"BK01"}'::jsonb,
  'the row keeps the confirmed colour and nothing the sheet does not ask for');
select is(fs_t.lot('MX-1') #> '{params,std,rev}', '1'::jsonb, 'and the lot its revision');
select throws_ok($$ select fs_t.mix('MX-2', 'REQ-S', 2, fs_t.ref('STD-S'), jsonb_build_array(current_setting('test.m1')::jsonb)) $$, 'RF_INVALID_LOT', 'a new batch must use the new sheet');
select lives_ok($$ select fs_t.mix('MX-2', 'REQ-S', 2, fs_t.ref('STD-S2'), jsonb_build_array(current_setting('test.m1')::jsonb || '{"dumpTemp":118.5}')) $$, 'and does; its dump temperature is out');
select fs_t.cooled('MX-2');
select lives_ok($$ select fs_t.mix('MX-2', 'REQ-S', 2, null, jsonb_build_array(current_setting('test.m1')::jsonb, current_setting('test.m2')::jsonb || '{"mixerTemp":83.5}'), 48) $$, 'step 2 over the new limit');
select is(fs_t.state('MX-2'), 'false|hold|Dump temp ขั้น 1 118.5°C นอกช่วง 112±6 + เครื่องผสมขั้น 2 83.5°C เกินที่กำหนด (ไม่เกิน 83)', 'both hold the lot, naming the range and the limit');
select is(fs_t.lot('MX-2') #> '{params,std,id}', '"STD-S2"'::jsonb, 'the next step cannot take the sheet of the batch away');

-- 7. ไม่มีใบ หน้าเว็บรุ่นก่อน (20270312010000) หลายสี ไม่ผสมสี ---------------------------------------------------------------------------------------------
select throws_ok($$ select fs_t.mix('MX-X', 'REQ-N', 1, fs_t.ref('STD-S2'), current_setting('test.s12')::jsonb, 48) $$, 'RF_INVALID_LOT', 'an order without a sheet refuses the sheet of another code');
select lives_ok($$ select fs_t.mix('MX-N1', 'REQ-N', 1, 'null', current_setting('test.s12')::jsonb, 48) $$, 'without a sheet both steps go in at once, as the recipe allows');
select is(fs_t.lot('MX-N1') #> '{params,std}', 'null'::jsonb, 'the lot remembers that there was none');
select is(fs_t.state('MX-N1') || '|' || fs_t.rest('MX-N1'), 'false|pass|4.00', 'and rests as the recipe says');
select lives_ok($$ select fs_t.mix('MX-N2', 'REQ-N', 2, 'null', jsonb_set(current_setting('test.s12')::jsonb, '{1,dumpTemp}', '150'), 48) $$, 'out of the recipe tolerance');
select is(fs_t.state('MX-N2'), 'false|hold|Dump temp ขั้น 2 150°C นอกช่วง 140±6', 'still holds');
-- หน้าเว็บรุ่นก่อนไม่ส่งคีย์ std: เริ่มชุดใหม่ไม่ได้ ไม่ว่ารหัสนั้นมีใบหรือไม่
select throws_ok(format($q$ select fs_t.mix('MX-X', %L, 3, null, jsonb_build_array(current_setting('test.s1')::jsonb)) $q$, x.req), 'RF_INVALID_LOT', 'a page from before the sheets cannot start a batch: ' || x.why)
from (values ('REQ-S', 'the code has a sheet'), ('REQ-N', 'the code has none')) x(req, why);
select is(fs_t.lot('MX-X'), null, 'and nothing of it is stored');
-- ชุดที่เริ่มไว้ก่อน 20270311010000 (ใส่ตรงแบบที่ตัวเขียนเดิมทำ ไม่มีคีย์ std): ทำต่อด้วยสูตรจนจบได้จากหน้ารุ่นก่อนและหน้าใหม่ แม้รหัสมีใบแล้ว
reset role;
insert into public.rf_lots (is_test, lot_no, stage, order_no, recipe_code, uom, good_qty, machine, shift, sources, params, ready_at, in_progress)
select true, 'MX-O1', 'mixing', 'WO-S', 'R3', 'kg', 0, 'Auto', 'D', '[{"type":"requisition","id":"REQ-S"}]',
  jsonb_build_object('batchNo', 3, 'batches', 1, 'stages', jsonb_build_array(current_setting('test.s1')::jsonb || '{"at":1,"by":"x","machine":"Auto","shift":"D"}')), now() - interval '1 minute', true;
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select is(fs_t.state('MX-O1') || '|' || ((fs_t.lot('MX-O1') -> 'params') ? 'std')::text, 'true|-|false', 'a batch begun before the sheets is read as it was stored');
select lives_ok($$ select fs_t.mix('MX-O1', 'REQ-S', 3, null, current_setting('test.s12')::jsonb) $$, 'its next step from a page that sends no sheet');
select is((fs_t.lot('MX-O1') -> 'params') ? 'std' or not (fs_t.lot('MX-O1') ->> 'inProgress')::boolean, false, 'it stays on the recipe, whose step 3 is still to come');
select fs_t.cooled('MX-O1');
select lives_ok($$ select fs_t.mix('MX-O1', 'REQ-S', 3, fs_t.ref('STD-S2'), current_setting('test.s12')::jsonb || current_setting('test.s3')::jsonb, 48) $$, 'the last step from the new page');
select is(fs_t.state('MX-O1') || '|' || ((fs_t.lot('MX-O1') -> 'params') ? 'std')::text, 'false|pass|false', 'finishes it by the recipe, without a sheet');
select throws_ok($$ select fs_t.mix('MX-X', 'REQ-C', 1, 'null', jsonb_build_array(current_setting('test.s1')::jsonb)) $$, 'RF_STD_COLOR_REQUIRED', 'a code with two colours: one must be chosen');
select lives_ok($$ select fs_t.mix('MX-C1', 'REQ-C', 1, fs_t.ref('STD-CW'), jsonb_build_array(current_setting('test.s1')::jsonb, current_setting('test.s2')::jsonb || '{"color":"WH01"}'), 48) $$, 'white is chosen and confirmed');
select is(fs_t.rec('orders', 'WO-C') ->> 'stdColor', 'WH01', 'and remembered on the work order');
select throws_ok($$ select fs_t.mix('MX-X', 'REQ-C', 2, 'null', jsonb_build_array(current_setting('test.s1')::jsonb)) $$, 'RF_INVALID_LOT', 'the next batch must hold the remembered sheet');
select lives_ok($$ select fs_t.mix('MX-P1', 'REQ-P', 1, fs_t.ref('STD-P'), jsonb_build_array(current_setting('test.s1')::jsonb, '{"stage":2,"mixerTemp":70,"dumpTemp":120,"mixMin":2,"color":"BK01"}'::jsonb), 48) $$,
  'a sheet that mixes no colour asks for no confirmation');
select is(fs_t.state('MX-P1') || '|' || ((fs_t.lot('MX-P1') #> '{params,stages,1}') ? 'color')::text, 'false|pass|false', 'and keeps none');

-- 8. ขั้นที่ 3 พร้อมการฉีด ไม่ถามหัวดาย ---------------------------------------------------------------------------------------------------
select fs_t.cooled(m) from unnest(array['MX-1', 'MX-N1', 'MX-C1', 'MX-P1']) m;
select set_config('test.x', jsonb_build_object('rpm', 10, 'innerDia', 10, 'outerDia', 20, 'std', fs_t.ref('STD-S2'))::text, true);
select set_config('test.k3', '{"added":true,"method":"2 ลูกกลิ้ง","temp":55,"min":6}', true);
select throws_ok(format($q$ select fs_t.ex('EX-X', 'MX-1', current_setting('test.x')::jsonb || jsonb_build_object('step3', %L::jsonb)) $q$, x.v), 'RF_INVALID_LOT', 'refused step 3: ' || x.why)
from (values ('null', 'not recorded'), ('{}', 'empty'), ('true', 'a tick alone'), ((current_setting('test.k3')::jsonb - 'added')::text, 'not confirmed'),
             ((current_setting('test.k3')::jsonb || '{"added":"true"}')::text, 'confirmed as text'), ((current_setting('test.k3')::jsonb || '{"method":" "}')::text, 'no method'),
             ((current_setting('test.k3')::jsonb || jsonb_build_object('method', repeat('ก', 61)))::text, 'a method over 60 characters'),
             ((current_setting('test.k3')::jsonb - 'temp')::text, 'the temperature the sheet has'), ((current_setting('test.k3')::jsonb - 'min')::text, 'the time the sheet has'),
             ((current_setting('test.k3')::jsonb || '{"temp":1001}')::text, 'a temperature over 1000'), ((current_setting('test.k3')::jsonb || '{"min":0}')::text, 'no time at all'),
             ((current_setting('test.k3')::jsonb || '{"min":"6"}')::text, 'the time as text')) x(v, why);
select throws_ok($$ select fs_t.ex('EX-X', 'MX-1', current_setting('test.x')::jsonb || jsonb_build_object('step3', current_setting('test.k3')::jsonb), '{"dieId":"DIE-NOPE"}') $$, 'RF_INVALID_LOT', 'a die that does not exist');
select lives_ok($$ select fs_t.ex('EX-1', 'MX-1', current_setting('test.x')::jsonb || jsonb_build_object('step3', current_setting('test.k3')::jsonb || '{"temp":99,"note":"x"}')) $$, 'step 3 and the extrusion in one save, without a die');
select is(fs_t.lot('EX-1') #> '{params,step3}', '{"added":true,"method":"2 ลูกกลิ้ง","temp":99,"min":6}'::jsonb, 'step 3 is stored with the lot, only its own fields');
select is(fs_t.state('EX-1') || '|' || (fs_t.lot('EX-1') ->> 'machine') || '|' || (fs_t.lot('EX-1') ? 'dieId')::text, 'false|pass|เครื่องฉีด|false', 'a step 3 value away from the sheet does not hold; the machine is named by the server');
select is(fs_t.lot('EX-1') #> '{params,std,spec,step3}', '{"method":"2 ลูกกลิ้ง","temp":"55 °C","min":"6-8"}'::jsonb, 'the sheet text is kept beside it');
select is(fs_t.usage('DIE-T'), 0::numeric, 'no die is counted');
-- หน้าเว็บรุ่นก่อนไม่ส่งคีย์ step3 (20270312010000): ไม่รับ ทั้งที่ถึงคราวและไม่ถึงคราว · หัวดายที่ส่งมาพร้อมคีย์ครบยังรับและนับรอบ
select throws_ok($$ select fs_t.ex('EX-X', 'MX-1', current_setting('test.x')::jsonb, '{"dieId":"DIE-T","machine":"EX-11"}') $$, 'RF_INVALID_LOT', 'a page from before step 3 cannot skip its confirmation');
select throws_ok($$ select fs_t.ex('EX-X', 'MX-N1', '{"std":null}') $$, 'RF_INVALID_LOT', 'nor save where step 3 is not due');
select is(fs_t.lot('EX-X') is null and fs_t.usage('DIE-T') = 0, true, 'nothing is stored or counted');
select lives_ok($$ select fs_t.ex('EX-2', 'MX-1', current_setting('test.x')::jsonb || jsonb_build_object('step3', current_setting('test.k3')::jsonb), '{"dieId":"DIE-T","machine":"EX-11"}') $$, 'a die sent along with step 3');
select is(fs_t.lot('EX-2') ->> 'dieId' || '|' || (fs_t.lot('EX-2') ->> 'machine') || '|' || fs_t.usage('DIE-T'), 'DIE-T|EX-11|50', 'is stored and counted as before');
select throws_ok($$ select fs_t.ex('EX-X', 'MX-N1', jsonb_build_object('std', null, 'step3', current_setting('test.k3')::jsonb)) $$, 'RF_INVALID_LOT', 'no step 3 anywhere: it cannot be recorded');
select lives_ok($$ select fs_t.ex('EX-N1', 'MX-N1', '{"std":null,"step3":null}', '{"dieId":""}') $$, 'and is not asked for');
select is(fs_t.usage('DIE-T'), 50::numeric, 'a lot without a die does not count on the die of the lot before it');
select throws_ok($$ select fs_t.ex('EX-X', 'MX-C1', jsonb_build_object('std', fs_t.ref('STD-CW'), 'step3', null)) $$, 'RF_INVALID_LOT', 'the sheet has a step 3 without numbers: it still must be confirmed');
select lives_ok($$ select fs_t.ex('EX-C1', 'MX-C1', jsonb_build_object('std', fs_t.ref('STD-CW'), 'step3', '{"added":true,"method":"ผสมมือ"}'::jsonb)) $$, 'with the method alone');
select fs_t.put('STD-CB2', 'RB-DM24-02-1000-10-20', '{"extrusion":{"plate":"P"}}', 'BK01', 2);
select throws_ok($$ select fs_t.ex('EX-X', 'MX-C1', jsonb_build_object('std', fs_t.ref('STD-CB2'), 'step3', null)) $$, 'RF_INVALID_LOT',
  'the sheet the batch was mixed by has a step 3: another sheet at the extruder does not make it disappear');
-- ใบเบิกจ่ายเคมีขั้น 3 แต่ไม่มีใบและไม่มีค่ามาตรฐาน · สูตรที่บันทึกขั้น 3 ตอนผสมแล้วไม่ถามซ้ำ
select lives_ok($$ select fs_t.mix('MX-W1', 'REQ-W', 1, 'null', current_setting('test.s12')::jsonb, 48) $$, 'step 3 chemicals were issued, the recipe has no step 3 standard');
select lives_ok($$ select fs_t.mix('MX-31', 'REQ-3', 1, 'null', current_setting('test.s12')::jsonb || current_setting('test.s3')::jsonb, 48) $$, 'a recipe with a step 3 standard and no sheet records it in the mixing');
select fs_t.cooled(m) from unnest(array['MX-W1', 'MX-31']) m;
select throws_ok($$ select fs_t.ex('EX-X', 'MX-W1', '{"std":null,"step3":null}') $$, 'RF_INVALID_LOT', 'issued step 3 chemicals must be confirmed at the extruder');
select lives_ok($$ select fs_t.ex('EX-W1', 'MX-W1', '{"std":null,"step3":{"added":true,"method":"บดเปิด"}}') $$, 'with the values the worker types');
select throws_ok($$ select fs_t.ex('EX-X', 'MX-31', jsonb_build_object('std', null, 'step3', current_setting('test.k3')::jsonb)) $$, 'RF_INVALID_LOT', 'a step 3 recorded in the mixing is not recorded twice');
select lives_ok($$ select fs_t.ex('EX-31', 'MX-31', '{"std":null,"step3":null}') $$, 'and not asked for again');

-- 9. อบ: ไม่ถามแม่พิมพ์ / สายอบ --------------------------------------------------------------------------------------------------------
select set_config('test.ov', jsonb_build_object('method', 'oven', 'temp', 155, 'time', 90, 'std', fs_t.ref('STD-S2'))::text, true);
select set_config('test.hc', jsonb_build_object('method', 'hcm', 'cabinets', (select jsonb_agg('{"temp":200,"speed":2}'::jsonb) from generate_series(1, 4)), 'std', fs_t.ref('STD-S2'))::text, true);
select throws_ok($$ select fs_t.cu('CU-X', 'EX-1', jsonb_build_object('steps', jsonb_build_array(current_setting('test.ov')::jsonb)), 0, '{"moldId":"OV-NOPE"}') $$, 'RF_INVALID_LOT', 'a mold that does not exist');
select lives_ok($$ select fs_t.cu('CU-1', 'EX-1', jsonb_build_object('steps', jsonb_build_array(current_setting('test.ov')::jsonb || '{"moldId":"OV-T"}'))) $$, 'Oven without a mold');
select is(fs_t.lot('CU-1') ->> 'machine' || '|' || (fs_t.lot('CU-1') ? 'moldId')::text || '|' || ((fs_t.lot('CU-1') #> '{params,steps,0}') ? 'moldId')::text, 'ตู้อบ|false|false', 'the machine is named, no mold is stored');
select throws_ok($$ select fs_t.cu('CU-1', 'EX-1', jsonb_build_object('steps', jsonb_build_array(current_setting('test.ov')::jsonb, current_setting('test.hc')::jsonb)), 10, '{"moldId":"HC-NOPE"}') $$, 'RF_INVALID_LOT', 'nor may the HCM name one that does not exist');
select lives_ok($$ select fs_t.cu('CU-1', 'EX-1', jsonb_build_object('steps', jsonb_build_array(current_setting('test.ov')::jsonb, current_setting('test.hc')::jsonb)), 10) $$, 'the HCM without a line');
select is(fs_t.state('CU-1') || '|' || (fs_t.lot('CU-1') ->> 'machine') || '|' || ((fs_t.lot('CU-1') #> '{params,steps,1}') ? 'moldId')::text, 'false|pass|HCM|false', 'completes the lot');
select is(fs_t.usage('OV-T') + fs_t.usage('HC-T'), 0::numeric, 'nothing is counted');
select lives_ok($$ select fs_t.cu('CU-2', 'EX-1', jsonb_build_object('steps', jsonb_build_array(current_setting('test.ov')::jsonb)), 0, '{"moldId":"OV-T"}') $$, 'a page from before this change sends the mold');
select lives_ok($$ select fs_t.cu('CU-2', 'EX-1', jsonb_build_object('steps', jsonb_build_array(current_setting('test.ov')::jsonb, current_setting('test.hc')::jsonb)), 10, '{"moldId":"HC-T"}') $$, 'and the line');
select is(fs_t.usage('OV-T') || '|' || fs_t.usage('HC-T') || '|' || (fs_t.lot('CU-2') ->> 'machine') || '|' || (fs_t.lot('CU-2') #>> '{params,steps,0,moldId}'), '1|1|HCM 1|OV-T', 'both are counted and shown as before');
select lives_ok($$ select fs_t.cu('CU-N1', 'EX-N1', '{"method":"hcm","std":null,"cabinets":[{"temp":1,"speed":1},{"temp":1,"speed":1},{"temp":1,"speed":1},{"temp":1,"speed":1}]}', 10) $$, 'one-step HCM without a sheet');
select is(fs_t.lot('CU-N1') ->> 'machine', 'HCM', 'is named after its method');

-- 9.1 สีที่ใบสั่งผลิตจำไว้: ล็อตเก่าที่ใช้สีเดิมของตัวเองไม่ทับสีที่เลือกใหม่ (หัวหน้าแก้สีที่ชุดถัดไปแล้วค่อยฉีดและอบชุดแรก)
select lives_ok($$ select fs_t.mix('MX-C2', 'REQ-C', 2, fs_t.ref('STD-CB2'), jsonb_build_array(current_setting('test.s1')::jsonb, current_setting('test.s2')::jsonb || '{"color":"BK01"}'), 48) $$, 'the next batch is corrected to black');
select is(fs_t.rec('orders', 'WO-C') ->> 'stdColor', 'BK01', 'which the work order remembers');
select lives_ok($$ select fs_t.ex('EX-C2', 'MX-C1', jsonb_build_object('std', fs_t.ref('STD-CW'), 'step3', '{"added":true,"method":"ผสมมือ"}'::jsonb)) $$, 'the white batch is extruded as white');
select is(fs_t.rec('orders', 'WO-C') ->> 'stdColor', 'BK01', 'the work order still remembers black');
select lives_ok($$ select fs_t.cu('CU-C1', 'EX-C2', jsonb_build_object('method', 'oven', 'temp', 150, 'time', 60, 'std', fs_t.ref('STD-CW')), 10) $$, 'and cured as white');
select is(fs_t.rec('orders', 'WO-C') ->> 'stdColor', 'BK01', 'black stays');
select lives_ok($$ select fs_t.cu('CU-C2', 'EX-C2', jsonb_build_object('method', 'oven', 'temp', 150, 'time', 60, 'std', fs_t.ref('STD-CB2')), 10) $$, 'another colour than the rubber had');
select is(fs_t.lot('CU-C2') #>> '{params,std,id}', 'STD-CB2', 'is taken as a correction');
reset role;
update public.rf_orders set std_color = null where is_test and wo_no = 'WO-C';
-- EX-2 เป็นล็อตฉีดที่หน้าเว็บรุ่นก่อนบันทึกไว้ (ไม่มีคีย์ step3): ใช้ตรวจการแก้ไขในหัวข้อ 10
update public.rf_lots set params = params - 'step3' where is_test and lot_no = 'EX-2';
update public.rf_master_state set version = version + 1 where is_test;
insert into public.rf_transfers (is_test, transfer_no, lot_no, order_no, from_stage, to_stage, uom, qty_sent, qty_received, remaining, status)
select true, 'TR-C1', 'MX-C1', 'WO-C', 'mixing', 'extrusion', 'kg', 10, 10, 10, 'received';
set local role authenticated;
select throws_ok($$ select fs_t.ex('EX-X', 'TR-C1', jsonb_build_object('std', fs_t.ref('STD-CW'), 'step3', null), '{"sources":[{"type":"transfer","id":"TR-C1","qty":5}]}') $$, 'RF_INVALID_LOT', 'an old transfer note asks for step 3 of its lot too');
select lives_ok($$ select fs_t.ex('EX-C3', 'TR-C1', jsonb_build_object('std', fs_t.ref('STD-CW'), 'step3', '{"added":true,"method":"ผสมมือ"}'::jsonb), '{"sources":[{"type":"transfer","id":"TR-C1","qty":5}]}') $$, 'and is extruded with it');
select is(fs_t.rec('orders', 'WO-C') ->> 'stdColor', 'WH01', 'with nothing remembered the colour of the lot is');

-- 10. แก้ไขและยกเลิก ----------------------------------------------------------------------------------------------------------------
select throws_ok($$ select fs_t.fix('MX-1', jsonb_set(fs_t.lot('MX-1') -> 'params', '{stages,1,mixerTemp}', '93')) $$, 'RF_FORBIDDEN', 'RB staff do not correct a lot');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select fs_t.fix('MX-1', jsonb_set(fs_t.lot('MX-1') -> 'params', '{stages,1,mixerTemp}', '"93"')) $$, 'RF_INVALID_LOT', 'the head cannot store a text either');
select lives_ok($$ select fs_t.fix('MX-1', jsonb_set(fs_t.lot('MX-1') -> 'params', '{stages,1,mixerTemp}', '93') || jsonb_build_object('std', fs_t.ref('STD-S2'))) $$, 'the head corrects step 2 over the limit');
select is(fs_t.state('MX-1'), 'false|hold|เครื่องผสมขั้น 2 93°C เกินที่กำหนด (ไม่เกิน 92)', 'the lot is judged by the sheet it was mixed by, not the one sent');
select is(fs_t.changes('MX-1'), '{"stage2.mixerTemp":[85,93]}'::jsonb, 'the change is named');
select lives_ok($$ select fs_t.fix('MX-1', (fs_t.lot('MX-1') -> 'params') || jsonb_build_object('stages', jsonb_build_array(current_setting('test.m1')::jsonb, '{"stage":2,"mixerTemp":85,"mixMin":5}'::jsonb))) $$, 'and back, without naming the colour');
select is(fs_t.state('MX-1') || '|' || (fs_t.lot('MX-1') #>> '{params,stages,1,color}') || '|' || (fs_t.lot('MX-1') #>> '{params,std,id}'), 'false|pass|BK01|STD-S', 'passes; the confirmed colour and the sheet stay');
select lives_ok($$ select fs_t.fix('MX-O1', jsonb_set(fs_t.lot('MX-O1') -> 'params', '{stages,1,dumpTemp}', '150')) $$, 'the head corrects a batch begun before the sheets');
select is(fs_t.state('MX-O1') || '|' || ((fs_t.lot('MX-O1') -> 'params') ? 'std')::text, 'false|hold|Dump temp ขั้น 2 150°C นอกช่วง 140±6|false', 'it is judged by the recipe and still has no sheet');
select throws_ok($$ select fs_t.fix('EX-1', jsonb_set(fs_t.lot('EX-1') -> 'params', '{step3}', '{"added":true,"method":"บด","temp":60}')) $$, 'RF_INVALID_LOT', 'a corrected step 3 still needs the values of the sheet');
select lives_ok($$ select fs_t.fix('EX-1', jsonb_set(fs_t.lot('EX-1') -> 'params', '{step3}', '{"added":true,"method":"บดเปิด","temp":60,"min":6}')) $$, 'the head corrects step 3');
select is(fs_t.changes('EX-1'), '{"step3.method":["2 ลูกกลิ้ง","บดเปิด"],"step3.temp":[99,60]}'::jsonb, 'only what changed is named');
select lives_ok($$ select fs_t.fix('EX-1', (fs_t.lot('EX-1') -> 'params') - 'step3' || '{"rpm":11}') $$, 'a correction that does not mention step 3');
select is(fs_t.lot('EX-1') #>> '{params,step3,method}', 'บดเปิด', 'leaves it as it is');
select lives_ok($$ select fs_t.fix('EX-2', (fs_t.lot('EX-2') -> 'params') || jsonb_build_object('rpm', 11, 'step3', current_setting('test.k3')::jsonb)) $$, 'a lot recorded without step 3');
select is((fs_t.lot('EX-2') -> 'params') ? 'step3', false, 'gets none from a correction');
select lives_ok($$ select fs_t.fix('CU-1', jsonb_set(jsonb_set(fs_t.lot('CU-1') -> 'params', '{steps,0,temp}', '170'), '{steps,0,moldId}', '"OV-T"')) $$, 'the Oven step of a lot without a mold');
select is(fs_t.state('CU-1') || '|' || ((fs_t.lot('CU-1') #> '{params,steps,0}') ? 'moldId')::text || '|' || fs_t.usage('OV-T'), 'false|hold|Oven อุณหภูมิอบ 170 °C นอกสเปก 155±5|false|1', 'is judged again and gets no mold');
select lives_ok($$ select fs_t.rf('lots', jsonb_build_array(fs_t.lot('CU-1') || '{"cancel":{"reason":"ทดสอบยกเลิก"}}'), 'cancelLot') $$, 'a lot without a mold can be cancelled');
select is(fs_t.usage('OV-T') || '|' || fs_t.usage('HC-T'), '1|1', 'and gives nothing back to a mold');

select * from finish();
rollback;
