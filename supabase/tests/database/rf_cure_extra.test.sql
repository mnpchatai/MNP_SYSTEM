-- RubberFlow สเปกการอบต่อสินค้า (Oven / HCM) และใบเบิกเกินใบสั่งผลิต (20270308010000_rf_cure_specs_extra_requisitions.sql)
-- ตรวจทั้งอนุญาตและปฏิเสธ: โครงสร้างและสิทธิ์ · สินค้าของ WO (itemCode) · สเปกการอบเดิมเขียนไม่ได้แล้ว (20270310010000) แต่ยังอ่านได้ · ล็อตอบใหม่ไม่อ่าน
-- · ล็อตเดิม (ไม่มีคีย์ std) กักตามสเปกของสินค้าเมื่อ correctLot (วิธีจากที่เก็บ ล็อตที่ไม่มีวิธีใช้ค่าคงที่) · ใบเบิก extra (สิทธิ์ เหตุผล
-- จำนวนชุด ไม่นับในยอดที่ WO ต้องใช้ ยกเลิก ผสม ต้นทุน audit) · แยกโหมดทดสอบ / จริง · ล้างข้อมูลทดสอบ
-- (authenticated อ่านตาราง rf_* ตรงไม่ได้ จึงอ่านตารางและแก้ข้อมูลตั้งต้นด้วย reset role เสมอ)
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ ------------------------------------------------------------------------------------------------------
select ok((select c.relrowsecurity from pg_class c where c.oid = 'public.rf_cure_specs'::regclass), 'rf_cure_specs has RLS enabled');
select ok(not exists (
    select 1 from unnest(array['anon', 'authenticated']) r(role), unnest(array['select', 'insert', 'update', 'delete']) p(priv)
    where has_table_privilege(r.role, 'public.rf_cure_specs', p.priv)),
  'anon and authenticated have no direct privilege on rf_cure_specs');
select ok(exists (select 1 from pg_policy p where p.polrelid = 'public.rf_cure_specs'::regclass and p.polname = 'rf_cure_specs_no_direct_access')
      and exists (select 1 from pg_policy p where p.polrelid = 'public.rf_cure_specs'::regclass and p.polname = 'lab_only_no_access' and not p.polpermissive),
  'it has the deny-all policy and the restrictive lab-only policy');
select is((select count(*)::integer from pg_trigger g where g.tgrelid = 'public.rf_cure_specs'::regclass and not g.tgisinternal
           and g.tgname in ('rf_cure_specs_sandbox_scope', 'rf_cure_specs_stamp_version')), 2, 'sandbox scope and version stamp triggers exist');
select ok('rf_cure_specs' = any (private.sandbox_unguarded_tables()), 'the sandbox knows the new table');
select ok('rf_part_categories' = any (private.sandbox_unguarded_tables()) and 'rf_chem_docs' = any (private.sandbox_unguarded_tables()), 'and keeps the earlier ones');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
           where p.oid in ('private.rf_order_item_code(public.rf_orders)'::regprocedure,
                           'private.rf_save_requisitions(uuid,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
                           'private.rf_lot_values(text,jsonb,numeric,numeric,numeric,public.rf_requisitions,public.rf_orders,boolean)'::regprocedure,
                           'private.rf_save_lots(public.employees,text,boolean,boolean,text,jsonb,bigint,bigint)'::regprocedure,
                           'private.rf_correct_lot(public.employees,text,text,jsonb,bigint,bigint)'::regprocedure,
                           'private.rf_records(bigint)'::regprocedure, 'private.rf_delta(bigint)'::regprocedure,
                           'public.app_rf_save(jsonb,bigint,text,jsonb,text)'::regprocedure)),
  'the new and replaced functions are security definer with an empty search_path');
select ok(not exists (
    select 1 from pg_proc p
    where p.pronamespace = 'private'::regnamespace
      and p.proname in ('rf_order_item_code', 'rf_client_actions', 'rf_save_requisitions', 'rf_lot_values',
                        'rf_save_lots', 'rf_correct_lot', 'rf_records', 'rf_delta')
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))),
  'neither anon nor authenticated may execute the private functions');
select ok(to_regprocedure('private.rf_parse_cure(jsonb)') is null and to_regprocedure('private.rf_save_cure_specs(uuid,jsonb,bigint,bigint)') is null,
  'the cure spec writer and parser are gone (20270310010000)');
select ok(has_function_privilege('authenticated', 'public.app_rf_save(jsonb,bigint,text,jsonb,text)', 'execute')
      and not has_function_privilege('anon', 'public.app_rf_save(jsonb,bigint,text,jsonb,text)', 'execute')
      and has_function_privilege('authenticated', 'public.app_sandbox_purge_rf()', 'execute')
      and not has_function_privilege('anon', 'public.app_sandbox_purge_rf()', 'execute'),
  'the RPC and the purge keep their grants');
set local role authenticated;
select throws_ok($$ select * from public.rf_cure_specs $$, '42501', null, 'a signed-in client cannot read the specs');
select throws_ok($$ insert into public.rf_cure_specs (item_code, cure) values ('X', '{}') $$, '42501', null, 'nor insert one');
select throws_ok($$ update public.rf_cure_specs set cure = '{}' $$, '42501', null, 'nor change one');
select throws_ok($$ delete from public.rf_cure_specs $$, '42501', null, 'nor delete one');
select throws_ok($$ select private.rf_records(0) $$, '42501', null, 'nor read them through the private reader');
set local role anon;
select throws_ok($$ select * from public.rf_cure_specs $$, '42501', null, 'an anonymous client cannot read them');
reset role;

-- 2. บัญชีทดสอบ ข้อมูลจริง และตัวช่วย ------------------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values ('8f180000-0000-0000-0000-000000000001', 'rfcure-admin@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8f180000-0000-0000-0000-000000000101', 'RFCURE-ADMIN', 'Rfcure', 'Admin', 'rfcure-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8f180000-0000-0000-0000-000000000001');
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select set_config('test.now_ms', (extract(epoch from now()) * 1000)::bigint::text, true);
-- แถวของระบบจริง: โหมดทดสอบต้องไม่เห็นและไม่ลบ
insert into public.bom_items (code, kind, name, owner_dept, uom) values ('RB-REAL', 'RB', 'ยางจริง', 'RB', 'kg');
insert into public.rf_cure_specs (item_code, cure) values ('RB-T-03', '{"oven":{"temp":{"target":1,"tol":0}}}');

create schema ce_t;
grant usage on schema ce_t to authenticated;
create function ce_t.rver() returns bigint language sql stable as $$ select (public.app_rf_master() ->> 'version')::bigint $$;
create function ce_t.rf(p_changes jsonb, p_action text, p_base bigint default null) returns jsonb language sql volatile as $$
  select public.app_rf_save(p_changes, coalesce(p_base, ce_t.rver()), p_action)
$$;
create function ce_t.rec(p_list text, p_id text) returns jsonb language sql stable as $$
  select x from jsonb_array_elements(public.app_rf_master() -> p_list) x where x ->> 'id' = p_id
$$;
create function ce_t.sec(p_list text, p_rows jsonb) returns jsonb language sql immutable as $$
  select jsonb_build_object(p_list, jsonb_build_object('upsert', p_rows))
$$;
-- สเปกการอบเดิมเขียนผ่าน RPC ไม่ได้แล้ว: ใส่ / แก้ตรงในตารางแบบที่ตัวเขียนเดิมเก็บ
create function ce_t.set_spec(p_item text, p_cure jsonb) returns void language sql volatile security definer as $$
  insert into public.rf_cure_specs (is_test, item_code, cure) values (true, p_item, p_cure)
  on conflict (item_code, is_test) do update set cure = excluded.cure, updated_at = now();
  update public.rf_master_state set version = version + 1 where is_test;
$$;
create function ce_t.oven_temp(p_target numeric) returns jsonb language sql immutable as $$
  select jsonb_build_object('oven', jsonb_build_object('temp', jsonb_build_object('target', p_target, 'tol', 5)))
$$;
create function ce_t.cure(p_item text) returns jsonb language sql stable as $$ select ce_t.rec('cureSpecs', p_item) -> 'cure' $$;
-- อ่านตารางและ audit ข้ามสิทธิ์ (ของตัวช่วยทดสอบเท่านั้น)
create function ce_t.audit() returns jsonb language sql stable security definer as $$
  select a.metadata from public.audit_logs a where a.action = 'RF_SAVE' order by a.entity_id::bigint desc limit 1
$$;
create function ce_t.audits() returns integer language sql stable security definer as $$
  select count(*)::integer from public.audit_logs a where a.action = 'RF_SAVE'
$$;
create function ce_t.spec_rows() returns integer language sql stable security definer as $$ select count(*)::integer from public.rf_cure_specs where is_test $$;
create function ce_t.req_rows() returns integer language sql stable security definer as $$ select count(*)::integer from public.rf_requisitions where is_test $$;
create function ce_t.lot_rows() returns integer language sql stable security definer as $$ select count(*)::integer from public.rf_lots where is_test and stage = 'curing' $$;
-- ล็อตอบ 10 ชิ้นจากใบส่งมอบ
create function ce_t.curow(p_id text, p_tr text, p_params jsonb) returns jsonb language sql immutable as $$
  select jsonb_build_object('id', p_id, 'stage', 'curing', 'uom', 'pcs', 'shift', 'D', 'moldId', 'MD-T',
    'sources', jsonb_build_array(jsonb_build_object('type', 'transfer', 'id', p_tr, 'qty', 10)),
    'params', p_params, 'goodQty', 10, 'scrapQty', 0, 'scrapReason', '')
$$;
create function ce_t.cu(p_id text, p_tr text, p_params jsonb) returns jsonb language sql volatile as $$
  select ce_t.rf(ce_t.sec('lots', jsonb_build_array(ce_t.curow(p_id, p_tr, p_params))), 'recordCuring')
$$;
create function ce_t.oven(p_temp numeric, p_time numeric) returns jsonb language sql immutable as $$
  select jsonb_build_object('method', 'oven', 'temp', p_temp, 'time', p_time)
$$;
create function ce_t.hcm(p_temp numeric, p_time numeric, p_press numeric) returns jsonb language sql immutable as $$
  select jsonb_build_object('method', 'hcm', 'temp', p_temp, 'time', p_time, 'pressure', p_press)
$$;
create function ce_t.lot(p_id text) returns jsonb language sql stable as $$ select ce_t.rec('lots', p_id) $$;
create function ce_t.verdict(p_id text) returns text language sql stable as $$
  select (ce_t.lot(p_id) ->> 'qc') || ' ' || (ce_t.lot(p_id) ->> 'holdReasons')
$$;
-- แก้ไขล็อต: p_patch ทับแถวที่เก็บ
create function ce_t.fix(p_list text, p_id text, p_patch jsonb, p_action text) returns jsonb language sql volatile as $$
  select ce_t.rf(ce_t.sec(p_list, jsonb_build_array(
    ce_t.rec(p_list, p_id) || p_patch
    || jsonb_build_object(case when p_action like 'cancel%' then 'cancel' else 'correction' end, jsonb_build_object('reason', 'ทดสอบแก้ไข')))), p_action)
$$;
-- ล็อตอบที่บันทึกก่อนมีใบมาตรฐาน (ไม่มีคีย์ std) ของ WO-<p_wo> จากใบส่งมอบ TR-<p_wo> 10 ชิ้น
create function ce_t.old_lot(p_id text, p_wo text, p_params jsonb) returns void language sql volatile security definer as $$
  insert into public.rf_lots (is_test, lot_no, stage, order_no, uom, mold_id, good_qty, qc, sources, params) values
    (true, p_id, 'curing', 'WO-' || p_wo, 'pcs', 'MD-T', 10, 'pass',
     jsonb_build_array(jsonb_build_object('type', 'transfer', 'id', 'TR-' || p_wo, 'lotId', 'EX-' || p_wo, 'qty', 10)), p_params);
  update public.rf_master_state set version = version + 1 where is_test;
$$;
-- ผลของค่าชุดหนึ่งบนล็อตเดิม: ใส่ล็อตที่เวลาต่างไป 1 แล้วหัวหน้า RB แก้เป็น p_params (กติกาเดิมตัดสินตอนแก้)
create function ce_t.judge(p_id text, p_wo text, p_params jsonb) returns text language plpgsql volatile as $$
begin
  perform ce_t.old_lot(p_id, p_wo, p_params || jsonb_build_object('time', (p_params ->> 'time')::numeric + 1));
  perform ce_t.fix('lots', p_id, jsonb_build_object('params', p_params), 'correctLot');
  return ce_t.verdict(p_id);
end;
$$;
-- ใบเบิก: p_extra = null คือใบปกติ
create function ce_t.reqrow(p_id text, p_wo text, p_batches numeric, p_extra jsonb default null) returns jsonb language sql immutable as $$
  select jsonb_build_object('id', p_id, 'orderId', p_wo, 'batches', p_batches, 'note', '')
    || case when p_extra is null then '{}'::jsonb else jsonb_build_object('extra', p_extra) end
$$;
create function ce_t.draw(p_id text, p_wo text, p_batches numeric, p_base bigint default null) returns jsonb language sql volatile as $$
  select ce_t.rf(ce_t.sec('requisitions', jsonb_build_array(ce_t.reqrow(p_id, p_wo, p_batches))), 'createRequisition', p_base)
$$;
create function ce_t.extra(p_id text, p_wo text, p_batches numeric, p_extra jsonb default '{"reason":"ยางชุดแรกเสีย"}', p_base bigint default null)
returns jsonb language sql volatile as $$
  select ce_t.rf(ce_t.sec('requisitions', jsonb_build_array(jsonb_build_object('id', p_id, 'orderId', p_wo, 'batches', p_batches, 'note', '', 'extra', p_extra))),
    'createRequisition', p_base)
$$;

-- 3. ข้อมูลตั้งต้น (โหมดทดสอบ) ------------------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"8f180000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select ok(ce_t.rf(ce_t.sec('materials', '[{"code":"MAT-A","name":"ยาง","category":"วัตถุดิบ","storage":"A-1","uom":"kg","active":true},
  {"code":"MAT-B","name":"เขม่าดำ","category":"วัตถุดิบ","storage":"A-1","uom":"kg","active":true}]'::jsonb), 'saveMaterial') is not null, 'the planner adds the materials');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select ok(ce_t.rf(ce_t.sec('recipes', jsonb_build_array(jsonb_build_object('id', 'RM', 'revision', 1, 'productCode', 'P-RM', 'uom', 'pcs', 'batchKg', 50,
  'stages', '[{"stage":1,"mixerTemp":80,"dumpTemp":115,"mixMin":3},{"stage":2,"mixerTemp":90,"dumpTemp":140,"mixMin":2}]'::jsonb, 'dumpTol', 6, 'restHours', 0, 'yieldPerKg', 6.1,
  'items', '[{"materialCode":"MAT-A","phr":100,"stage":1},{"materialCode":"MAT-B","phr":50,"stage":1}]'::jsonb, 'status', 'draft'))), 'createRecipe') is not null, 'RB drafts the recipe');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select ok(ce_t.rf(ce_t.sec('recipes', jsonb_build_array(ce_t.rec('recipes', 'RM') || '{"status":"approved"}'::jsonb)), 'approveRecipe') is not null, 'the RB head approves it');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select set_config('test.wo', '{"customer":"ACME","customerPo":"PI-C","recipeId":"RM","recipeRevision":1,"color":"ดำ","targetQty":1000,"targetKg":150,"producedQty":0,"startDate":1762387200000,"dueDate":1765065600000,"priority":"normal","note":"","status":"planned"}', true);
select ok(ce_t.rf(ce_t.sec('orders', (select jsonb_agg(current_setting('test.wo')::jsonb || jsonb_build_object('id', w.id, 'itemCode', 'CLIENT-SAYS'))
  from unnest(array['WO-1', 'WO-2', 'WO-3', 'WO-M', 'WO-G', 'WO-E', 'WO-R', 'WO-R2', 'WO-P']) as w(id))), 'createOrder') is not null,
  'the planner opens the work orders (an itemCode in the row is ignored)');
select ok(ce_t.rf(ce_t.sec('orders', (select jsonb_agg(w || '{"status":"released"}'::jsonb) from jsonb_array_elements(public.app_rf_master() -> 'orders') w
  where w ->> 'id' <> 'WO-P')), 'setOrderStatus') is not null, 'and releases all but WO-P');

reset role;
insert into public.bom_items (is_test, code, kind, name, owner_dept, uom) values
  (true, 'RB-T-01', 'RB', 'ยาง 1', 'RB', 'kg'), (true, 'RB-T-02', 'RB', 'ยาง 2', 'RB', 'kg'), (true, 'RB-T-03', 'RB', 'ยาง 3', 'RB', 'kg'),
  (true, 'RB-T-NOWO', 'RB', 'ยางยังไม่มีใบสั่งผลิต', 'RB', 'kg'), (true, 'FG-T', 'FG', 'ของสำเร็จ', 'PK', 'pcs'), (true, repeat('R', 60), 'RB', 'ยางรหัสยาว', 'RB', 'kg');
insert into public.bom_orders (is_test, pi_no, customer, country, order_type, ordered_at, wh_due) values (true, 'PI-C', 'ACME', 'TH', 'SA', 1762300000000, 1762400000000);
insert into public.bom_jobs (is_test, job_no, order_pk, dept, item_code, name, kind, uom, qty_planned, qty_required)
select true, j.job, o.id, 'RB', j.item, 'งานยาง', 'RB', 'pcs', 1000, 1000
from public.bom_orders o, (values ('JOB-1', 'RB-T-01'), ('JOB-2', 'RB-T-02'), ('JOB-3', 'RB-T-03')) as j(job, item) where o.is_test and o.pi_no = 'PI-C';
update public.rf_orders set source_job_no = 'JOB-' || right(wo_no, 1) where is_test and wo_no in ('WO-1', 'WO-2', 'WO-3');
update public.rf_orders set source_job_no = 'JOB-GONE' where is_test and wo_no = 'WO-G';
update public.rf_orders set product_code = '' where is_test and wo_no = 'WO-E';
insert into public.rf_molds (is_test, mold_no, name, kind, unit, per_cycle, clean_every) values (true, 'MD-T', 'แม่พิมพ์ทดสอบ', 'mold', 'pcs', 10, 100000);
insert into public.rf_lots (is_test, lot_no, stage, order_no, uom, good_qty, qc, transferred_qty)
select true, 'EX-' || right(w.id, 1), 'extrusion', w.id, 'pcs', 1000, 'pass', 1000 from unnest(array['WO-1', 'WO-2', 'WO-3', 'WO-M']) as w(id);
insert into public.rf_transfers (is_test, transfer_no, lot_no, order_no, from_stage, to_stage, uom, qty_sent, qty_received, remaining, status, received_at)
select true, 'TR-' || right(w.id, 1), 'EX-' || right(w.id, 1), w.id, 'extrusion', 'curing', 'pcs', 1000, 1000, 1000, 'received', now()
from unnest(array['WO-1', 'WO-2', 'WO-3', 'WO-M']) as w(id);
insert into public.rf_material_lots (is_test, lot_no, material_code, qty_kg, rb_kg, initial_kg, expiry) values
  (true, 'RML-A', 'MAT-A', 0, 3000, 3000, current_setting('test.now_ms')::bigint + 864000000),
  (true, 'RML-B', 'MAT-B', 0, 1500, 3000, current_setting('test.now_ms')::bigint + 864000000);
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);

-- 4. สินค้าของใบสั่งผลิต ----------------------------------------------------------------------------------------------------
select is((select jsonb_object_agg(o ->> 'id', o -> 'itemCode') from jsonb_array_elements(public.app_rf_master() -> 'orders') o where o ->> 'id' in ('WO-1', 'WO-2', 'WO-3')),
  '{"WO-1":"RB-T-01","WO-2":"RB-T-02","WO-3":"RB-T-03"}'::jsonb, 'a linked work order carries the item of its BOM job (one recipe, three items)');
select is(ce_t.rec('orders', 'WO-M') ->> 'itemCode', 'P-RM', 'a manual work order falls back to its product code');
select is(ce_t.rec('orders', 'WO-G') ->> 'itemCode', 'P-RM', 'so does one whose job is gone');
select ok(not (ce_t.rec('orders', 'WO-E') ? 'itemCode'), 'no job and no product code: the key is absent');
select is(public.app_rf_master() -> 'cureSpecs', '[]'::jsonb, 'the snapshot has an empty spec list (the real spec is not visible)');

-- 5. สเปกการอบเดิมเลิกเขียนแล้ว: ไม่มีคำสั่งและไม่รับชุด cureSpecs ----------------------------------------------------------
select set_config('test.a0', ce_t.audits()::text, true);
select throws_ok($$ select ce_t.rf(ce_t.sec('cureSpecs', '[{"id":"RB-T-01","cure":{}}]'), 'saveCureSpec') $$, 'RF_INVALID_ACTION', 'RB staff cannot save a cure spec');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_mgr')::uuid);
select throws_ok($$ select ce_t.rf(ce_t.sec('cureSpecs', '[{"id":"RB-T-01","cure":{}}]'), 'saveCureSpec') $$, 'RF_INVALID_ACTION', 'nor the QA head');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select ce_t.rf(ce_t.sec('cureSpecs', '[{"id":"RB-T-01","cure":{}}]'), 'saveCureSpec') $$, 'RF_INVALID_ACTION', 'nor the RB head');
select throws_ok(format($q$ select ce_t.rf(ce_t.sec('cureSpecs', '[{"id":"RB-T-01","cure":{}}]'), %L) $q$, x.action), 'RF_INVALID_PAYLOAD', 'refused: the spec list with ' || x.action)
from unnest(array['saveMaterial', 'recordCuring', 'createRequisition', 'shipBoxes', 'countRbStock', 'correctLot', 'saveStandard', 'saveStandardTol']) as x(action);
select is(ce_t.spec_rows(), 0, 'no spec was stored');
select is(ce_t.audits(), current_setting('test.a0')::integer, 'and no refusal wrote an audit entry');

-- 6. สเปกที่เก็บไว้ยังอ่านได้ (ใช้แก้ล็อตเดิม) --------------------------------------------------------------------------------
select set_config('test.v0', ce_t.rver()::text, true);
select set_config('test.spec1', '{"oven":{"temp":{"target":160,"tol":5},"time":{"target":240,"tol":10}},"hcm":{"temp":{"target":200,"tol":6},"time":{"target":150,"tol":10},"pressure":{"target":150,"tol":15}}}', true);
select ce_t.set_spec('RB-T-01', current_setting('test.spec1')::jsonb);
select ce_t.set_spec('RB-T-02', ce_t.oven_temp(180));
select ce_t.set_spec('P-RM', ce_t.oven_temp(105));
select is(ce_t.cure('RB-T-01'), current_setting('test.spec1')::jsonb, 'a stored spec is still in the snapshot');
select is((select jsonb_agg(k order by k) from jsonb_object_keys(ce_t.rec('cureSpecs', 'RB-T-01')) k), '["createdAt","cure","id","updatedAt","updatedBy"]'::jsonb,
  'the record has the contract keys');
select is((select jsonb_agg(x ->> 'id' order by x ->> 'id') from jsonb_array_elements(public.app_rf_master_since(current_setting('test.v0')::bigint) -> 'changes' -> 'cureSpecs' -> 'upsert') x),
  '["P-RM","RB-T-01","RB-T-02"]'::jsonb, 'the delta carries them');
select is(jsonb_array_length(public.app_rf_master_since(ce_t.rver()) -> 'changes' -> 'cureSpecs' -> 'upsert'), 0, 'and nothing when up to date');

-- 7. ล็อตอบใหม่: ไม่อ่าน rf_cure_specs (ใช้ใบมาตรฐาน: rf_standards.test.sql) ยังไม่มีใบ = ไม่กัก -----------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok(format($q$ select ce_t.cu('CU-X', 'TR-1', %L::jsonb) $q$, x.params), 'RF_INVALID_LOT', 'no lot: ' || x.why)
from (values
  ('{"temp":160,"time":240}', 'method missing'), ('{"temp":200,"time":150,"pressure":150}', 'the old shape'),
  ('{"method":null,"temp":160,"time":240}', 'method null'), ('{"method":"","temp":160,"time":240}', 'method empty'),
  ('{"method":"steam","temp":160,"time":240}', 'unknown method'), ('{"method":"OVEN","temp":160,"time":240}', 'wrong case'),
  ('{"method":1,"temp":160,"time":240}', 'method is a number'), ('{"method":["oven"],"temp":160,"time":240}', 'method is a list'),
  ('{"method":"oven","time":240}', 'no temperature'), ('{"method":"oven","temp":160}', 'no time'),
  ('{"method":"oven","temp":"160","time":240}', 'temperature is text'), ('{"method":"hcm","temp":200,"time":150,"pressure":150}', 'HCM in the old shape'),
  ('{"method":"hcm","cabinets":"x"}', 'HCM cabinets are text'),
  ('{"method":"hcm","cabinets":[{"temp":200,"speed":2},{"temp":200,"speed":2},{"temp":200,"speed":2}]}', 'HCM with three cabinets'),
  ('{"method":"hcm","cabinets":[{"temp":200,"speed":2},{"temp":200,"speed":2},{"temp":200,"speed":2},{"temp":200}]}', 'HCM without a speed')
) as x(params, why);
select is(ce_t.lot_rows(), 0, 'nothing was stored');
select lives_ok($$ select ce_t.cu('CU-N1', 'TR-1', ce_t.oven(154, 260)) $$, 'an oven cure outside the old spec');
select is(ce_t.lot('CU-N1') -> 'params', '{"method":"oven","temp":154,"time":260,"std":null}'::jsonb, 'is stored with its method, no pressure and no sheet');
select is(ce_t.verdict('CU-N1'), 'pass []', 'and is not held: the old spec does not apply to a new lot');
select lives_ok($$ select ce_t.cu('CU-N2', 'TR-1', ce_t.oven(160, 240) || '{"pressure":"ignored"}'::jsonb) $$, 'an oven pressure is ignored, whatever it is');
select ok(not (ce_t.lot('CU-N2') -> 'params' ? 'pressure'), 'and not stored');
select lives_ok($$ select ce_t.cu('CU-N3', 'TR-1', '{"method":"hcm","time":161,"pressure":170,"cabinets":[{"temp":1,"speed":1},{"temp":2,"speed":1},{"temp":3,"speed":1},{"temp":4,"speed":1}]}') $$, 'an HCM cure of the four cabinets');
select is(ce_t.lot('CU-N3') -> 'params', '{"method":"hcm","std":null,"cabinets":[{"temp":1,"speed":1},{"temp":2,"speed":1},{"temp":3,"speed":1},{"temp":4,"speed":1}]}'::jsonb, 'keeps neither time nor pressure');
select is(ce_t.verdict('CU-N3'), 'pass []', 'and is not held');
select lives_ok($$ select ce_t.cu('CU-N4', 'TR-M', ce_t.oven(160, 1)) $$, 'a manual work order');
select is(ce_t.verdict('CU-N4'), 'pass []', 'is not judged by the old spec of its product code either');

-- 8. ล็อตเดิมที่มีวิธีอบ: แก้แล้วเทียบสเปกของสินค้าและวิธีนั้น เฉพาะคีย์ที่กำหนด ------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select is(ce_t.judge('CU-1', '1', ce_t.oven(160, 240)), 'pass []', 'an oven lot in spec passes, although it is far from the old 200 / 150 / 150 constants');
select is(ce_t.judge('CU-2', '1', ce_t.oven(165, 250)), 'pass []', 'values on the tolerance limit pass');
select is(ce_t.judge('CU-3', '1', ce_t.oven(154, 260)), 'hold ["อุณหภูมิอบ 154 °C นอกสเปก 160±5", "เวลาอบ 260 นาที นอกสเปก 240±10"]', 'out of spec is held, with the oven time in minutes');
select is(ce_t.judge('CU-4', '1', ce_t.hcm(207, 161, 170)), 'hold ["อุณหภูมิอบ 207 °C นอกสเปก 200±6", "เวลาอบ 161 s นอกสเปก 150±10", "ความดัน 170 bar นอกสเปก 150±15"]', 'an HCM lot is held for all three, time in seconds');
select is(ce_t.lot('CU-4') -> 'params', '{"method":"hcm","temp":207,"time":161,"pressure":170}'::jsonb, 'and keeps its pressure');
select is(ce_t.judge('CU-5', '1', ce_t.hcm(194, 140, 135)), 'pass []', 'HCM on the lower limits passes');
-- สินค้าคนละตัวของสูตรเดียวกันใช้สเปกคนละชุด
select is(ce_t.judge('CU-6', '2', ce_t.oven(160, 240)), 'hold ["อุณหภูมิอบ 160 °C นอกสเปก 180±5"]', 'the other item of the recipe has its own spec, and its time (no key) is not checked');
select is(ce_t.judge('CU-7', '2', ce_t.oven(180, 9999)), 'pass []', 'only the defined key counts');
select is(ce_t.judge('CU-8', '2', ce_t.hcm(1, 1, 1)), 'pass []', 'a method without a spec is never held');
select is(ce_t.judge('CU-9', '3', ce_t.oven(999, 999)), 'pass []', 'an item without any spec (only the real side has one) is never held');
select is(ce_t.judge('CU-10', 'M', ce_t.oven(160, 1)), 'hold ["อุณหภูมิอบ 160 °C นอกสเปก 105±5"]', 'a manual work order is judged by the spec of its product code');

-- 9. แก้สเปกไม่แตะล็อตเดิม · correctLot -----------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select set_config('test.lot3', ce_t.lot('CU-3')::text, true);
select set_config('test.spec2', '{"oven":{"temp":{"target":155,"tol":2},"time":{"target":200,"tol":10}},"hcm":{"temp":{"target":200,"tol":6},"pressure":{"target":150,"tol":15}}}', true);
select lives_ok($$ select ce_t.set_spec('RB-T-01', current_setting('test.spec2')::jsonb) $$, 'the stored spec is changed');
select is(ce_t.lot('CU-3'), current_setting('test.lot3')::jsonb, 'a recorded lot is not touched');
select is(ce_t.verdict('CU-1'), 'pass []', 'nor is one that the new spec would hold');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select ce_t.fix('lots', 'CU-1', '{"goodQty":9}', 'correctLot') $$, 'RF_FORBIDDEN', 'RB staff still cannot correct a lot');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select lives_ok($$ select ce_t.fix('lots', 'CU-1', '{"scrapReason":"note 1"}', 'correctLot') $$, 'a correction that leaves the cure values alone');
select is(ce_t.verdict('CU-1'), 'pass []', 'does not hold a passed lot because the spec became tighter');
select throws_ok($$ select ce_t.fix('lots', 'CU-1', '{"params":{"method":"hcm","temp":160,"time":240,"pressure":150}}', 'correctLot') $$, 'RF_INVALID_CORRECTION',
  'sending another method or a pressure for an oven lot changes nothing');
select lives_ok($$ select ce_t.fix('lots', 'CU-1', '{"params":{"method":"hcm","temp":161,"time":240,"pressure":150}}', 'correctLot') $$, 'the RB head corrects the temperature');
select is(ce_t.lot('CU-1') -> 'params', '{"method":"oven","temp":161,"time":240}'::jsonb, 'the stored method stays and no pressure appears');
select is(ce_t.lot('CU-1') -> 'corrections' -> -1 -> 'changes', '{"temp":[160,161]}'::jsonb, 'only the temperature is in the changes');
select is(ce_t.verdict('CU-1'), 'hold ["อุณหภูมิอบ 161 °C นอกสเปก 155±2", "เวลาอบ 240 นาที นอกสเปก 200±10"]', 'judged by the spec as it is now');
-- ปลดล็อตที่กักได้เฉพาะ QA: หัวหน้า RB ลบสเปกแล้วแก้ช่องอื่นของล็อต ผลกักเดิมคงอยู่
select lives_ok($$ select ce_t.set_spec('RB-T-01', '{}'::jsonb) $$, 'the spec is cleared');
select lives_ok($$ select ce_t.fix('lots', 'CU-1', '{"scrapReason":"note 2"}', 'correctLot') $$, 'and corrects something other than the cure values');
select is(ce_t.verdict('CU-1'), 'hold ["อุณหภูมิอบ 161 °C นอกสเปก 155±2", "เวลาอบ 240 นาที นอกสเปก 200±10"]', 'the lot stays on hold with its reasons');
select lives_ok($$ select ce_t.set_spec('RB-T-01', current_setting('test.spec2')::jsonb) $$, 'the spec is put back');
select lives_ok($$ select ce_t.fix('lots', 'CU-1', '{"params":{"temp":155,"time":200}}', 'correctLot') $$, 'a correction without a method');
select is(ce_t.verdict('CU-1') || ' ' || (ce_t.lot('CU-1') -> 'params' ->> 'method'), 'pass [] oven', 'uses the stored one and passes');
select throws_ok($$ select ce_t.fix('lots', 'CU-4', '{"params":{"temp":200,"time":150}}', 'correctLot') $$, 'RF_INVALID_LOT', 'an HCM lot still needs its pressure');
select lives_ok($$ select ce_t.fix('lots', 'CU-4', '{"params":{"method":"oven","temp":200,"time":5,"pressure":150}}', 'correctLot') $$, 'an HCM lot stays HCM');
select is(ce_t.verdict('CU-4') || ' ' || (ce_t.lot('CU-4') -> 'params' ->> 'method'), 'pass [] hcm', 'and its time is not checked any more (no key)');

select lives_ok($$ select ce_t.fix('lots', 'CU-N1', '{"params":{"method":"oven","temp":1,"time":260}}', 'correctLot') $$, 'the head corrects a new lot without a sheet');
select is(ce_t.verdict('CU-N1') || ' ' || (ce_t.lot('CU-N1') -> 'params' ->> 'temp') || ' ' || (ce_t.lot('CU-N1') -> 'params' -> 'std')::text, 'pass [] 1 null',
  'the old specs never apply to it');

-- ล็อตอบเดิมที่ไม่มีวิธีอบ: กติกาและค่าคงที่เดิม
reset role;
insert into public.rf_lots (is_test, lot_no, stage, order_no, uom, mold_id, good_qty, qc, sources, params) values
  (true, 'CU-OLD', 'curing', 'WO-1', 'pcs', 'MD-T', 10, 'pass', '[{"type":"transfer","id":"TR-1","lotId":"EX-1","qty":10}]', '{"temp":200,"time":150,"pressure":150}');
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select ce_t.fix('lots', 'CU-OLD', '{"params":{"temp":200,"time":150}}', 'correctLot') $$, 'RF_INVALID_LOT', 'an old lot still needs a pressure');
select throws_ok($$ select ce_t.fix('lots', 'CU-OLD', '{"params":{"method":"oven","temp":200,"time":150,"pressure":150}}', 'correctLot') $$, 'RF_INVALID_CORRECTION',
  'a method sent for an old lot changes nothing');
select lives_ok($$ select ce_t.fix('lots', 'CU-OLD', '{"params":{"method":"oven","temp":155,"time":200,"pressure":170}}', 'correctLot') $$, 'an old lot is corrected');
select is(ce_t.lot('CU-OLD') -> 'params', '{"temp":155,"time":200,"pressure":170}'::jsonb, 'no method is stored on it');
select is(ce_t.verdict('CU-OLD'), 'hold ["อุณหภูมิอบ 155 °C นอกสเปก", "เวลาอบ 200 s นอกสเปก", "ความดัน 170 bar นอกสเปก"]',
  'and it is judged by the old constants, not by the item spec');

-- 10. เบิกเกินใบสั่งผลิต: สิทธิ์ ------------------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select lives_ok($$ select ce_t.draw('REQ-R', 'WO-R', 3) $$, 'RB staff draw everything WO-R needs');
select ok(not (ce_t.rec('requisitions', 'REQ-R') ? 'extra'), 'a normal requisition has no extra key');
select ok(not (ce_t.audit() ? 'extra_requisition') and not (ce_t.audit() ? 'cure_specs'), 'and no extra metadata in its audit entry');
select throws_ok($$ select ce_t.extra('REQ-X', 'WO-R', 1) $$, 'RF_FORBIDDEN', 'RB staff cannot draw beyond the work order');
select throws_ok($$ select ce_t.extra('REQ-X', 'WO-R', 1, 'null') $$, 'RF_FORBIDDEN', 'the key alone makes it an extra draw');
select throws_ok($$ select ce_t.rf(ce_t.sec('requisitions', jsonb_build_array(ce_t.reqrow('REQ-X', 'WO-R', 1, '{"reason":"ลองดู"}'))), 'weighLine') $$,
  'RF_FORBIDDEN', 'nor under another action');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select throws_ok($$ select ce_t.extra('REQ-X', 'WO-R', 1) $$, 'RF_FORBIDDEN', 'the planner cannot');
select public.app_sandbox_enter(current_setting('test.p_sbx_pk_mgr')::uuid);
select throws_ok($$ select ce_t.extra('REQ-X', 'WO-R', 1) $$, 'RF_FORBIDDEN', 'the head of another department cannot');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_mgr')::uuid);
select throws_ok($$ select ce_t.extra('REQ-X', 'WO-R', 1) $$, 'RF_FORBIDDEN', 'the QA head cannot');
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select throws_ok($$ select ce_t.extra('REQ-X', 'WO-R', 1) $$, 'RF_FORBIDDEN', 'ST cannot');

-- 11. เบิกเกินใบสั่งผลิต: รูปข้อมูล --------------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select ce_t.draw('REQ-X', 'WO-R', 1) $$, 'RF_INVALID_REQUISITION', 'without extra the RB head follows the normal rule (nothing left)');
select throws_ok(format($q$ select ce_t.extra('REQ-X', 'WO-R', 1, %L::jsonb) $q$, x.extra), 'RF_INVALID_REQUISITION', 'refused: ' || x.why)
from (values ('null', 'extra is null'), ('"เสีย"', 'extra is text'), ('[]', 'extra is a list'), ('true', 'extra is a boolean'), ('{}', 'no reason'),
  ('{"reason":""}', 'empty reason'), ('{"reason":"ab"}', 'two characters'), ('{"reason":"  ab   "}', 'two characters after trimming'),
  ('{"reason":123}', 'reason is a number'), ('{"reason":null}', 'reason is null')) as x(extra, why);
select throws_ok($$ select ce_t.extra('REQ-X', 'WO-R', 1, jsonb_build_object('reason', repeat('ก', 301))) $$, 'RF_INVALID_REQUISITION', 'refused: 301 characters');
select throws_ok(format($q$ select ce_t.extra('REQ-X', 'WO-R', %s) $q$, x.b), 'RF_INVALID_REQUISITION', 'refused: ' || x.b || ' batches')
from unnest(array['0', '1.5', '0.5', '11', '-1', 'null']) as x(b);
select throws_ok($$ select ce_t.rf(ce_t.sec('requisitions', jsonb_build_array(
    ce_t.reqrow('REQ-X', 'WO-R', 1, '{"reason":"หนึ่ง"}'), ce_t.reqrow('REQ-Y', 'WO-R', 1, '{"reason":"สอง"}'))), 'createRequisition') $$,
  'RF_INVALID_REQUISITION', 'one extra requisition per call, so the audit entry names every one');
select throws_ok($$ select ce_t.extra('REQ-X', 'WO-P', 1) $$, 'RF_INVALID_REQUISITION', 'a planned work order takes no extra draw');
select throws_ok($$ select ce_t.extra('REQ-X', 'NOPE', 1) $$, 'RF_INVALID_REQUISITION', 'nor an unknown one');
reset role;
select set_config('test.v0', (select version::text from public.rf_master_state where is_test), true);
update public.rf_orders set status = 'on_hold' where is_test and wo_no = 'WO-R2';
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select ce_t.extra('REQ-X', 'WO-R2', 1) $$, 'RF_INVALID_REQUISITION', 'a work order on hold takes none');
select throws_ok($$ select ce_t.extra('REQ-X', 'WO-R2', 1, '{"reason":"ยางชุดแรกเสีย"}', current_setting('test.v0')::bigint) $$, 'RF_STALE',
  'and a client that has not seen the hold is told it is stale');
reset role;
update public.rf_orders set status = 'completed' where is_test and wo_no = 'WO-R2';
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select ce_t.extra('REQ-X', 'WO-R2', 1) $$, 'RF_INVALID_REQUISITION', 'nor does a closed one');
select is(ce_t.req_rows(), 1, 'no refused requisition was stored');

-- 12. เบิกเกินใบสั่งผลิต: อนุญาต ------------------------------------------------------------------------------------------------
select lives_ok($$ select public.app_rf_save(ce_t.sec('requisitions', jsonb_build_array(ce_t.reqrow('REQ-E1', 'WO-R', 2, '{"reason":"  ยางชุดแรกเสีย  "}'))),
  ce_t.rver(), 'createRequisition', '[{"action":"เบิกเกินใบสั่งผลิต","detail":"REQ-E1 ยางชุดแรกเสีย"}]') $$,
  'the RB head draws two batches beyond a fully drawn work order');
select is(ce_t.rec('requisitions', 'REQ-E1') -> 'extra', '{"reason":"ยางชุดแรกเสีย"}'::jsonb, 'the trimmed reason is on the record');
select is((ce_t.rec('requisitions', 'REQ-E1') ->> 'batches') || ' ' || (ce_t.rec('requisitions', 'REQ-E1') ->> 'status'), '2 issued', 'issued at once, two batches');
select is((select sum((l ->> 'actualKg')::numeric) from jsonb_array_elements(ce_t.rec('requisitions', 'REQ-E1') -> 'lines') l), 100::numeric, 'with 100 kg weighed out');
select is(ce_t.audit() -> 'extra_requisition', '{"requisition":"REQ-E1","order":"WO-R","batches":2,"reason":"ยางชุดแรกเสีย"}'::jsonb, 'the server writes the audit detail');
select is(ce_t.audit() -> 'entries' -> 0 ->> 'action', 'เบิกเกินใบสั่งผลิต', 'next to the client entry');
-- ใบเดิม: extra เป็นสำเนา ถูกเมิน
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select set_config('test.v0', ce_t.rver()::text, true);
select lives_ok($$ select ce_t.rf(ce_t.sec('requisitions', jsonb_build_array(
    ce_t.rec('requisitions', 'REQ-E1') || '{"extra":{"reason":"เปลี่ยน"}}'::jsonb, ce_t.rec('requisitions', 'REQ-R') || '{"extra":{"reason":"ใส่ทีหลัง"}}'::jsonb)), 'createRequisition') $$,
  'extra on a stored row is ignored, even from RB staff');
select ok(ce_t.rver() = current_setting('test.v0')::bigint and not (ce_t.rec('requisitions', 'REQ-R') ? 'extra')
      and ce_t.rec('requisitions', 'REQ-E1') -> 'extra' ->> 'reason' = 'ยางชุดแรกเสีย', 'nothing changed');
-- ไม่นับในยอดที่ WO ต้องใช้ (เบิกเกินก่อนการเบิกปกติ)
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select lives_ok($$ select ce_t.extra('REQ-E2', 'WO-1', 10, jsonb_build_object('reason', repeat('ก', 300))) $$, 'ten batches with a 300 character reason, before any normal draw');
select lives_ok($$ select ce_t.extra('REQ-E3', 'WO-1', 1, '{"reason":"abc"}') $$, 'and one batch with a 3 character reason');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select ce_t.draw('REQ-N1', 'WO-1', 1) $$, 'RF_INVALID_REQUISITION', 'staff may not draw less than the work order still needs');
select lives_ok($$ select ce_t.draw('REQ-N1', 'WO-1', 3) $$, 'the extra draws did not count: all three batches are still drawn');
select throws_ok($$ select ce_t.draw('REQ-N2', 'WO-1', 1) $$, 'RF_INVALID_REQUISITION', 'then nothing is left');
-- ผสมและต้นทุนนับเหมือนใบปกติ
select lives_ok($$ select ce_t.rf(ce_t.sec('lots', jsonb_build_array(jsonb_build_object('id', 'MX-E1', 'stage', 'mixing', 'uom', 'kg', 'machine', 'KN-01', 'shift', 'D',
    'sources', jsonb_build_array(jsonb_build_object('type', 'requisition', 'id', 'REQ-E3')),
    'params', '{"batchNo":1,"std":null,"stages":[{"stage":1,"mixerTemp":80,"dumpTemp":115,"mixMin":3},{"stage":2,"mixerTemp":90,"dumpTemp":140,"mixMin":2}]}'::jsonb,
    'goodQty', 48, 'scrapQty', 0, 'scrapReason', ''))), 'recordMixing') $$, 'an extra requisition is mixed like any other');
select is(ce_t.rec('requisitions', 'REQ-E3') ->> 'status', 'consumed', 'and consumed');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select ok(public.app_rf_cost_data() -> 'lots' @> '[{"lotNo":"MX-E1","requisitions":[{"id":"REQ-E3"}]}]'::jsonb, 'its chemicals are in the cost data');
-- ยกเลิก: เหตุผลยังอยู่
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select set_config('test.rbA', (select x ->> 'rbKg' from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RML-A'), true);
select lives_ok($$ select ce_t.fix('requisitions', 'REQ-E2', '{}', 'cancelRequisition') $$, 'the RB head cancels an extra requisition');
select is((ce_t.rec('requisitions', 'REQ-E2') ->> 'status') || ' ' || length(ce_t.rec('requisitions', 'REQ-E2') -> 'extra' ->> 'reason'), 'cancelled 300', 'the reason stays');
select is((select (x ->> 'rbKg')::numeric from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RML-A') - current_setting('test.rbA')::numeric,
  333.3333::numeric, 'and its chemicals go back');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select ce_t.draw('REQ-N2', 'WO-1', 1) $$, 'RF_INVALID_REQUISITION', 'cancelling an extra draw frees no need');
-- ผู้บริหารเบิกเกินได้ · ของไม่พอเหมือนใบปกติ
select public.app_sandbox_enter(current_setting('test.p_sbx_mgt_gm')::uuid);
select lives_ok($$ select ce_t.extra('REQ-E4', 'WO-R', 1) $$, 'the general manager may draw beyond the order too');
reset role;
update public.rf_material_lots set rb_kg = 1 where is_test and lot_no = 'RML-A';
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select ce_t.extra('REQ-E5', 'WO-R', 1) $$, 'RF_INSUFFICIENT_STOCK', 'an extra draw needs stock like any other');
reset role;
select throws_ok($$ update public.rf_requisitions set extra_reason = ' ab ' where is_test and req_no = 'REQ-R' $$, '23514', null, 'the table refuses a short reason');
select throws_ok($$ update public.rf_requisitions set extra_reason = repeat('a', 301) where is_test and req_no = 'REQ-R' $$, '23514', null, 'and a long one');
select throws_ok($$ insert into public.rf_cure_specs (is_test, item_code, cure) values (true, '', '{}') $$, '23514', null, 'the spec table refuses an empty code');
select throws_ok($$ insert into public.rf_cure_specs (is_test, item_code, cure) values (true, 'Z', '[]') $$, '23514', null, 'and a cure that is not an object');
select throws_ok($$ insert into public.rf_cure_specs (is_test, item_code, cure) values (true, 'RB-T-01', '{}') $$, '23505', null, 'and a second row for an item in the same mode');

-- 13. แยกโหมดและล้างข้อมูลทดสอบ --------------------------------------------------------------------------------------------------
select is((select array[private.rf_order_item_code(o), private.rf_order_item_code(jsonb_populate_record(o, '{"is_test":false}'))]
           from public.rf_orders o where o.is_test and o.wo_no = 'WO-1'), array['RB-T-01', 'P-RM'],
  'the job of a work order is looked up on the same side only');
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select ok((public.app_sandbox_purge_rf() ->> 'deleted')::integer > 0, 'the admin clears the RubberFlow test data');
select is(public.app_rf_master() -> 'cureSpecs', '[]'::jsonb, 'no test spec is left');
reset role;
select is(ce_t.spec_rows() + ce_t.req_rows(), 0, 'specs and requisitions of the test side are gone');
select is((select cure from public.rf_cure_specs where not is_test and item_code = 'RB-T-03'), '{"oven":{"temp":{"target":1,"tol":0}}}'::jsonb,
  'the real spec survives');

select * from finish();
rollback;
