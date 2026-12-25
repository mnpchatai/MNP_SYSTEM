-- RubberFlow รอบที่ 2 (20261108010000_rubberflow_shopfloor.sql): ล็อตวัตถุดิบ ใบเบิก (FEFO จ่ายทันที; ใบเก่าที่ค้างชั่งยังชั่ง/จ่ายทั้งใบได้) ล็อตผลิต 4 สถานี ใบส่งมอบ + ป้อนผลผลิตกลับ BOM เมื่อล็อตตกแต่งผ่าน QC (ไม่ใช่ตอนรับมอบ)
-- กล่อง FG ผลตรวจ QC NCR แม่พิมพ์ · ตรวจทั้งฝั่งอนุญาตและปฏิเสธต่อบทบาท (ST / SR / WH / QA / สมาชิก RB / หัว RB / กลุ่มวางแผน) ชนรายระเบียนก่อนสิทธิ์ audit และล้างข้อมูลทดสอบ
-- (authenticated อ่านตาราง rf_* ตรงไม่ได้ จึงนับตารางด้วย reset role เสมอ) ส่วนที่ไม่เปลี่ยนจากรอบที่ 1 ตรวจใน rubberflow_core.test.sql
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ ------------------------------------------------------------
create temp table rf2_tables(name text) on commit drop;
insert into rf2_tables values ('rf_molds'), ('rf_material_lots'), ('rf_requisitions'), ('rf_lots'), ('rf_transfers'), ('rf_fg_boxes'), ('rf_qc_records'), ('rf_ncrs');

select is((select count(*) from rf2_tables t join pg_class c on c.oid = ('public.' || t.name)::regclass where c.relrowsecurity),
  8::bigint, 'every new RubberFlow table has RLS enabled');
select ok(not exists (
    select 1 from rf2_tables t, unnest(array['anon', 'authenticated']) r(role), unnest(array['select', 'insert', 'update', 'delete']) p(priv)
    where has_table_privilege(r.role, 'public.' || t.name, p.priv)),
  'anon and authenticated have no direct table privilege on any new RubberFlow table');
select ok(not exists (
    select 1 from rf2_tables t
    where not exists (select 1 from pg_policy p where p.polrelid = ('public.' || t.name)::regclass and p.polname = t.name || '_no_direct_access')),
  'every new table has the deny-all policy');
select ok(not exists (
    select 1 from rf2_tables t
    where not exists (select 1 from pg_policy p where p.polrelid = ('public.' || t.name)::regclass
                      and p.polname = 'lab_only_no_access' and not p.polpermissive)),
  'every new table has the restrictive lab_only_no_access policy');
select ok(not exists (
    select 1 from rf2_tables t
    where not exists (select 1 from pg_trigger g where g.tgrelid = ('public.' || t.name)::regclass and g.tgname = t.name || '_sandbox_scope' and not g.tgisinternal)
       or not exists (select 1 from pg_trigger g where g.tgrelid = ('public.' || t.name)::regclass and g.tgname = t.name || '_stamp_version' and not g.tgisinternal)),
  'every new table separates test data from real data and stamps changed_version by trigger');
select ok(not exists (select 1 from rf2_tables t where not (t.name = any (private.sandbox_unguarded_tables()))),
  'the new tables are registered as sandbox aware');
select ok('rf_orders' = any (private.sandbox_unguarded_tables()) and 'bom_jobs' = any (private.sandbox_unguarded_tables()) and 'ncr_reports' = any (private.sandbox_unguarded_tables()),
  'the redefined sandbox list keeps the earlier RubberFlow, BOM and NCR tables');
select is((select count(*) from pg_indexes where schemaname = 'public' and indexname in ('rf_molds_changed_idx', 'rf_material_lots_changed_idx', 'rf_requisitions_changed_idx',
  'rf_lots_changed_idx', 'rf_transfers_changed_idx', 'rf_fg_boxes_changed_idx', 'rf_qc_records_changed_idx', 'rf_ncrs_changed_idx')), 8::bigint,
  'the new tables are indexed by (is_test, changed_version)');
select ok(not exists (
    select 1 from pg_constraint c
    where c.contype = 'f' and c.conrelid in ('public.rf_requisitions'::regclass, 'public.rf_lots'::regclass, 'public.rf_transfers'::regclass,
                                             'public.rf_fg_boxes'::regclass, 'public.rf_qc_records'::regclass, 'public.rf_material_lots'::regclass)
      and (select r.relname from pg_class r where r.oid = c.confrelid) like 'rf\_%'
      and pg_get_constraintdef(c.oid) not like '%, is_test) REFERENCES %'),
  'every foreign key of the new tables is paired with is_test');
select ok(not exists (select 1 from pg_constraint c where c.conrelid in ('public.rf_requisitions'::regclass, 'public.rf_lots'::regclass, 'public.rf_transfers'::regclass,
  'public.rf_orders'::regclass) and c.contype = 'f' and pg_get_constraintdef(c.oid) like '%bom_%'), 'no RubberFlow table has a foreign key into BOM');
select ok(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'rf_orders' and column_name = 'fed_back_at'),
  'the retired feedback marker column is gone');
select ok(not exists (
    select 1 from unnest(array['public.app_rf_master()', 'public.app_rf_master_since(bigint)', 'public.app_rf_save(jsonb,bigint,text,jsonb,text)',
                               'public.app_rf_audit(integer)', 'public.app_sandbox_purge_rf()']) f(sig)
    where has_function_privilege('anon', f.sig, 'execute') or not has_function_privilege('authenticated', f.sig, 'execute')),
  'the public RubberFlow RPCs keep their grants (signed-in users only)');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
           where p.oid in ('public.app_rf_save(jsonb,bigint,text,jsonb,text)'::regprocedure, 'public.app_sandbox_purge_rf()'::regprocedure)),
  'the replaced RPCs are still security definer with an empty search_path');
select is((select count(*)::integer from private.lab_only_unguarded_functions()), 0, 'every callable public function keeps the lab-only guard');
select ok(not exists (
    select 1 from pg_proc p
    where p.pronamespace = 'private'::regnamespace and p.proname like 'rf\_%'
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))),
  'clients cannot call any private RubberFlow helper (the new writers included)');
select ok(exists (select 1 from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname = 'rf_apply_feedback' and p.pronargs = 3 and p.proargtypes[1] = 'public.rf_lots'::regtype::oid)
      and not exists (select 1 from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname = 'rf_apply_feedback' and p.proargtypes[1] <> 'public.rf_lots'::regtype::oid),
  'the feedback function now takes the finishing lot (the transfer-based and the order-only signatures are gone)');
select ok(pg_get_functiondef('private.rf_save_requisitions(uuid,text,boolean,text,jsonb,bigint,bigint)'::regprocedure) like '%trunc(least(v_free, v_left), 4)%'
      and pg_get_functiondef('private.rf_save_requisitions(uuid,text,boolean,text,jsonb,bigint,bigint)'::regprocedure) not like '%greatest(0, trim_scale(round(v_lot.qty_kg - v_target%'
      and pg_get_functiondef('private.rf_save_requisitions(uuid,text,boolean,text,jsonb,bigint,bigint)'::regprocedure) like '%if v_after < 0 then raise exception ''RF_INSUFFICIENT_STOCK''%',
  'a new requisition allocates truncated kilos (never above a lot) and stops instead of clamping a lot to zero');
select ok(array['receiveMaterial', 'setMaterialLotStatus', 'createRequisition', 'weighLine', 'issueRequisition', 'endRest', 'createTransfer', 'receiveTransfer', 'shipBoxes',
                'createNcr', 'updateNcr', 'closeNcr', 'cleanMold', 'saveMold', 'recordMixing', 'recordExtrusion', 'recordCuring', 'recordFinishing', 'addQcRecord']
          <@ private.rf_client_actions(), 'the action whitelist knows every shop-floor action');

-- 2. บัญชีทดสอบและแถวจริงที่ต้องไม่ถูกแตะ ---------------------------------------------------------
create schema rf2_t;
-- ใบส่งมอบเดิม (ก่อน 20270309010000 สร้างผ่าน RPC ไม่ได้แล้ว): ใส่ตรงแบบที่ตัวเขียนเดิมทำ (20270113010000) = แถว in_transit
-- และ transferred_qty ของล็อตเพิ่ม · เรียกหลัง reset role เท่านั้น
create function rf2_t.old_note(p_id text, p_lot text, p_qty numeric) returns void language plpgsql as $$
begin
  insert into public.rf_transfers (is_test, transfer_no, lot_no, order_no, from_stage, to_stage, uom, qty_sent, remaining, note, status, created_by)
  select true, p_id, l.lot_no, l.order_no, l.stage, case l.stage when 'mixing' then 'extrusion' when 'extrusion' then 'curing' else 'finishing' end,
         l.uom, p_qty, 0, '', 'in_transit', current_setting('test.p_sbx_rb_staff')::uuid
  from public.rf_lots l where l.is_test and l.lot_no = p_lot;
  update public.rf_lots set transferred_qty = trim_scale(round(transferred_qty + p_qty, 3)), updated_at = now() where is_test and lot_no = p_lot;
  update public.rf_master_state set version = version + 1 where is_test;
end;
$$;
insert into auth.users (id, email, raw_user_meta_data) values ('8f100000-0000-0000-0000-000000000001', 'rf2-admin@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8f100000-0000-0000-0000-000000000101', 'RF2-ADMIN', 'Rf', 'Admin', 'rf2-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8f100000-0000-0000-0000-000000000001');
-- persona ผู้ดูแลระบบ (is_test) ไว้ตรวจว่า admin ยังรับล็อตใหม่ได้ (ไม่มี persona บทบาท admin ในชุดตั้งต้น)
insert into public.employees (employee_no, first_name, last_name, email, job_title, department_id, role_id, is_active, is_test) values
  ('SBX-ADMIN-T', 'ทดสอบ', 'ผู้ดูแลระบบ', 'sbx-admin-t@sandbox.local', 'ผู้ดูแลระบบ (ทดสอบ)',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), false, true),
  -- ผู้ช่วยผู้จัดการแผนก QA (หัวหน้า QA ที่ไม่อยู่กลุ่มวางแผน · 20261221010000_qa_head_decisions.sql) ไม่มีในชุดตั้งต้น
  ('SBX-QA-AMGR-T', 'ทดสอบ', 'ผู้ช่วย ผจก. QA', 'sbx-qa-amgr-t@sandbox.local', 'ผู้ช่วย ผจก. QA (ทดสอบ)',
   (select id from public.departments where code = 'QA'), (select id from public.roles where code = 'assistant_department_manager'), false, true);
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select count(set_config('test.n_' || lower(replace(employee_no, '-', '_')), first_name || ' ' || last_name, true)) from public.employees where is_test;
-- ข้อมูลจริง (ไม่ใช่โหมดทดสอบ) ใส่ตรง: โหมดทดสอบต้องมองไม่เห็นและ purge ไม่แตะ
insert into public.rf_materials (code, name) values ('REAL-MAT', 'วัตถุดิบจริง');
insert into public.rf_material_lots (lot_no, material_code, qty_kg, initial_kg, expiry) values ('REAL-LOT', 'REAL-MAT', 10, 10, 1900000000000);
insert into public.rf_molds (mold_no, name, clean_every) values ('REAL-DIE', 'หัวดายจริง', 1000);
select is((select count(*) from public.rf_material_lots where not is_test) + (select count(*) from public.rf_molds where not is_test), 2::bigint, 'the real stock lot and mold were inserted as real (non-test) rows');
select set_config('test.now_ms', (extract(epoch from now()) * 1000)::bigint::text, true);
select set_config('request.jwt.claims', '{"sub":"8f100000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select throws_ok('select count(*) from public.rf_lots', '42501', null, 'clients cannot read the production lot table directly');
select throws_ok($$ insert into public.rf_fg_boxes (box_no, lot_no, order_no, recipe_code, qty, uom) values ('X', 'X', 'X', 'X', 1, 'm') $$, '42501', null, 'clients cannot write the box table directly');

-- 3. ข้อมูลตั้งต้น: วัตถุดิบ สูตร ใบสั่งผลิต (ผูกงาน BOM) ------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select set_config('test.mat', '{"code":"X","name":"x","category":"วัตถุดิบ","storage":"A-1","uom":"kg","active":true}', true);
select set_config('test.rec', '{"id":"RC-1","revision":1,"productCode":"P-1","uom":"m","batchKg":60,"stages":[{"stage":1,"mixerTemp":80,"dumpTemp":115,"mixMin":3},{"stage":2,"mixerTemp":90,"dumpTemp":140,"mixMin":2}],"dumpTol":6,"restHours":4,"yieldPerKg":6.1,"items":[{"materialCode":"MAT-A","phr":100,"stage":1},{"materialCode":"MAT-B","phr":50,"stage":1},{"materialCode":"MAT-C","phr":10,"stage":2}],"extrusionSpec":{"thickness":{"target":2.5,"tol":0.12},"width":{"target":18,"tol":0.25},"weightPerM":{"target":160,"tol":6}},"status":"draft"}', true);
select set_config('test.wo', '{"id":"WO-S1","customer":"ACME","customerPo":"PO-1","recipeId":"RC-1","recipeRevision":1,"color":"ดำ","targetQty":140,"targetKg":17.5,"kgPerUnit":0.125,"producedQty":0,"startDate":1762387200000,"dueDate":1765065600000,"priority":"normal","note":"","status":"planned"}', true);
select set_config('test.ord', '{"id":"X","customer":"ACME","country":"TH","orderType":"SA","orderedAt":1762387200000,"whDue":1765065600000,"due":{"RB":1763000000000,"PK":1764000000000},"dueDefaults":["RB"],"revision":0,"status":"draft","items":[],"explosion":null,"explodedAt":null,"stockCounts":{},"note":""}', true);
select set_config('test.job', '{"id":"X","orderId":"X","dept":"RB","itemCode":"RB-A","name":"งานทดสอบ","kind":"RB","uom":"pcs","qtyPlanned":1000,"qtyRequired":1000,"stockCounted":null,"qtyDone":0,"qtyReject":0,"dueAt":1764201600000,"status":"queued","externalRef":null,"fgCodes":["FG-A"],"reports":[]}', true);
select set_config('test.expl', '[{"itemCode":"FG-A","level":0,"fgQty":10,"required":10},{"itemCode":"SE-A","level":1,"fgQty":10,"required":20},{"itemCode":"RB-A","level":2,"fgQty":10,"required":40}]', true);
select public.app_rf_save(jsonb_build_object('materials', jsonb_build_object('upsert', jsonb_build_array(
  current_setting('test.mat')::jsonb || '{"code":"MAT-A","name":"ยาง EPDM"}'::jsonb, current_setting('test.mat')::jsonb || '{"code":"MAT-B","name":"เขม่าดำ"}'::jsonb,
  current_setting('test.mat')::jsonb || '{"code":"MAT-C","name":"สารตัวเร่ง"}'::jsonb))), 0, 'saveMaterial');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select public.app_rf_save(jsonb_build_object('recipes', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.rec')::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createRecipe');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select public.app_rf_save(jsonb_build_object('recipes', jsonb_build_object('upsert', jsonb_build_array(
  (select r || '{"status":"approved"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'recipes') r where r ->> 'id' = 'RC-1')))), (public.app_rf_master() ->> 'version')::bigint, 'approveRecipe');
select is((select r ->> 'status' from jsonb_array_elements(public.app_rf_master() -> 'recipes') r where r ->> 'id' = 'RC-1'), 'approved', 'the RB head approved the two-stage recipe');

-- BOM: ใบ PI 25001 ปล่อยผลิตแล้ว มีงาน RB 1,000 ชิ้น (WO ผูกงานนี้เพื่อทดสอบการป้อนกลับต่อใบส่งมอบ)
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select public.app_bom_save_master('{"items":{"upsert":[
  {"code":"FG-A","kind":"FG","name":"สินค้า A","ownerDept":"PK","uom":"set"},
  {"code":"SE-A","kind":"SE","name":"ชิ้นยาง A","ownerDept":"GR","uom":"pcs"},
  {"code":"RB-A","kind":"RB","name":"เส้นยาง A","ownerDept":"RB","uom":"pcs"},
  {"code":"P-1","kind":"PURCHASED","name":"กล่อง","ownerDept":"ST","uom":"box"}]}}'::jsonb, 0, 'importFlat');
select public.app_bom_save_master(jsonb_build_object('orders', jsonb_build_object('upsert', jsonb_build_array(
  current_setting('test.ord')::jsonb || jsonb_build_object('id', '251108-25001', 'items', '[{"fgCode":"FG-A","qty":10,"colorSet":"A","note":""}]'::jsonb, 'explosion', current_setting('test.expl')::jsonb)))),
  (public.app_bom_master() ->> 'version')::bigint, 'createOrder');
select public.app_bom_save_master(jsonb_build_object(
  'orders', jsonb_build_object('upsert', (select jsonb_agg(o || '{"status":"released"}'::jsonb) from jsonb_array_elements(public.app_bom_master() -> 'orders') o)),
  'jobs', jsonb_build_object('upsert', jsonb_build_array(
    current_setting('test.job')::jsonb || '{"id":"JOB-S1-RB","orderId":"251108-25001","dept":"RB","itemCode":"RB-A","kind":"RB"}'::jsonb,
    current_setting('test.job')::jsonb || '{"id":"JOB-S1-GR","orderId":"251108-25001","dept":"GR","itemCode":"SE-A","kind":"SE"}'::jsonb,
    current_setting('test.job')::jsonb || '{"id":"JOB-S1-PK","orderId":"251108-25001","dept":"PK","itemCode":"FG-A","kind":"FG","uom":"set"}'::jsonb))),
  (public.app_bom_master() ->> 'version')::bigint, 'releaseOrder');
select is((select count(*)::integer from jsonb_array_elements(public.app_bom_master() -> 'jobs')), 3, 'three jobs were created by the release');

select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select public.app_rf_save(jsonb_build_object('orders', jsonb_build_object('upsert', jsonb_build_array(
  current_setting('test.wo')::jsonb || '{"sourceJobId":"JOB-S1-RB"}'::jsonb, current_setting('test.wo')::jsonb || '{"id":"WO-S2","targetQty":50}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createOrder');
select is((select j -> 'externalRef' ->> 'woId' from jsonb_array_elements(public.app_bom_master() -> 'jobs') j where j ->> 'id' = 'JOB-S1-RB'), 'WO-S1', 'the work order is linked to the RB job');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select public.app_rf_save(jsonb_build_object('orders', jsonb_build_object('upsert', jsonb_build_array(
  (select w || '{"status":"released"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'orders') w where w ->> 'id' = 'WO-S1')))), (public.app_rf_master() ->> 'version')::bigint, 'setOrderStatus');
select is((select w ->> 'status' from jsonb_array_elements(public.app_rf_master() -> 'orders') w where w ->> 'id' = 'WO-S1'), 'released', 'the planner released the work order (WO-S2 stays planned)');
select is(public.app_rf_master() #>> '{materialLots,0}', null, 'the real stock lot is never listed');


-- 4. แม่พิมพ์ / หัวดาย -------------------------------------------------------------------
select set_config('test.mold', '{"id":"X","name":"x","kind":"die","unit":"m","perCycle":1,"cleanEvery":6000,"pmLimit":250000,"totalUsage":0,"usageSinceClean":0}', true);
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('molds', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mold')::jsonb || '{"id":"DIE-1","name":"หัวดาย"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'saveMold') $$, 'RF_FORBIDDEN', 'ST staff cannot add a mold');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('molds', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mold')::jsonb || '{"id":"DIE-1","name":"หัวดาย"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'saveMold') $$, 'RF_FORBIDDEN', 'QA staff cannot add a mold');
select public.app_sandbox_enter(current_setting('test.p_sbx_sr_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('molds', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mold')::jsonb || '{"id":"DIE-1","name":"หัวดาย"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'saveMold') $$, 'RF_FORBIDDEN', 'SR staff cannot add a mold');
select public.app_sandbox_enter(current_setting('test.p_sbx_wh_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('molds', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mold')::jsonb || '{"id":"DIE-1","name":"หัวดาย"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'saveMold') $$, 'RF_FORBIDDEN', 'WH staff cannot add a mold');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('molds', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mold')::jsonb || '{"id":"bad id","name":"x"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'saveMold') $$, 'RF_INVALID_MOLD', 'a mold code with a space is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('molds', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mold')::jsonb || jsonb_build_object('id', 'DIE-1', 'name', repeat('ก', 121))))), (public.app_rf_master() ->> 'version')::bigint, 'saveMold') $$, 'RF_INVALID_MOLD', 'a mold name is at most 120 characters (the lot machine column is 120)');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('molds', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mold')::jsonb || '{"id":"DIE-1","name":"x","kind":"press"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'saveMold') $$, 'RF_INVALID_MOLD', 'an unknown mold kind is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('molds', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mold')::jsonb || '{"id":"DIE-1","name":"x","cleanEvery":0}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'saveMold') $$, 'RF_INVALID_MOLD', 'a zero cleaning interval is refused');
select set_config('test.res', (public.app_rf_save(jsonb_build_object('molds', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mold')::jsonb || '{"id":"DIE-1","name":"หัวดาย Door Seal","totalUsage":182400,"usageSinceClean":1200,"lastCleanAt":1}'::jsonb, current_setting('test.mold')::jsonb || '{"id":"MD-1","name":"แม่พิมพ์ 24 cavity","kind":"mold","unit":"shot","perCycle":24,"cleanEvery":1200,"pmLimit":60000}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'saveMold'))::text, true);
select is(jsonb_array_length(current_setting('test.res')::jsonb -> 'changes' -> 'molds' -> 'upsert'), '2', 'an RB member adds two molds in one call');
select is((select x ->> 'totalUsage' from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'molds' -> 'upsert') x where x ->> 'id' = 'DIE-1'), '0', 'a new mold starts at zero total usage (the client value is ignored)');
select is((select x ->> 'usageSinceClean' from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'molds' -> 'upsert') x where x ->> 'id' = 'DIE-1'), '0', 'and at zero usage since cleaning');
select is((select x ->> 'lastCleanAt' from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'molds' -> 'upsert') x where x ->> 'id' = 'DIE-1'), current_setting('test.now_ms'), 'the last cleaning time of a new mold is the server time, not the client value');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select is(public.app_rf_save(jsonb_build_object('molds', jsonb_build_object('upsert', jsonb_build_array((select x || '{"name":"หัวดาย Door Seal 18x2.5","pmLimit":300000}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'molds') x where x ->> 'id' = 'DIE-1')))), (public.app_rf_master() ->> 'version')::bigint, 'saveMold') -> 'changes' -> 'molds' -> 'upsert' -> 0 ->> 'name', 'หัวดาย Door Seal 18x2.5', 'a planner edits the mold master data');
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('molds', jsonb_build_object('upsert', jsonb_build_array((select x || '{"name":"ห้ามแก้"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'molds') x where x ->> 'id' = 'DIE-1')))), (public.app_rf_master() ->> 'version')::bigint, 'saveMold') $$, 'RF_FORBIDDEN', 'ST staff cannot edit a mold');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select set_config('test.v', (public.app_rf_master() ->> 'version')::text, true);
select is(public.app_rf_save(jsonb_build_object('molds', jsonb_build_object('upsert', jsonb_build_array((select x || '{"usageSinceClean":5,"totalUsage":9}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'molds') x where x ->> 'id' = 'DIE-1')))), (public.app_rf_master() ->> 'version')::bigint, 'saveMold') ->> 'version', current_setting('test.v'), 'usage counters sent by a client are ignored: nothing is written');
select is(public.app_rf_save(jsonb_build_object('molds', jsonb_build_object('upsert', jsonb_build_array((select x || jsonb_build_object('usageSinceClean', 0, 'lastCleanAt', current_setting('test.now_ms')::bigint + 1000) from jsonb_array_elements(public.app_rf_master() -> 'molds') x where x ->> 'id' = 'DIE-1')))), (public.app_rf_master() ->> 'version')::bigint, 'cleanMold') -> 'changes' -> 'molds' -> 'upsert' -> 0 ->> 'usageSinceClean', '0', 'an RB member cleans a mold (the usage since cleaning resets)');
select ok((select x ->> 'lastCleanAt' from jsonb_array_elements(public.app_rf_master() -> 'molds') x where x ->> 'id' = 'DIE-1') is not null, 'the cleaning time is set by the server');
select is((select x ->> 'totalUsage' from jsonb_array_elements(public.app_rf_master() -> 'molds') x where x ->> 'id' = 'DIE-1'), '0', 'cleaning leaves the total usage alone');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('molds', jsonb_build_object('upsert', jsonb_build_array((select x || jsonb_build_object('usageSinceClean', 0, 'lastCleanAt', 1) from jsonb_array_elements(public.app_rf_master() -> 'molds') x where x ->> 'id' = 'MD-1')))), (public.app_rf_master() ->> 'version')::bigint, 'cleanMold') $$, 'RF_FORBIDDEN', 'QA staff cannot clean a mold');

-- 5. ล็อตวัตถุดิบ ------------------------------------------------------------------------------
select set_config('test.ml', jsonb_build_object('lotNo', 'X', 'materialCode', 'MAT-A', 'qtyKg', 100, 'expiry', current_setting('test.now_ms')::bigint + 864000000, 'supplier', 'บจก. โพลีเคม', 'location', 'A-1', 'status', 'available', 'coa', true)::text, true);
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ml')::jsonb || '{"lotNo":"RM-A-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'receiveMaterial') $$, 'RF_FORBIDDEN', 'an RB member cannot receive material into stock');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ml')::jsonb || '{"lotNo":"RM-A-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'receiveMaterial') $$, 'RF_FORBIDDEN', 'QA staff cannot receive material into stock');
select public.app_sandbox_enter(current_setting('test.p_sbx_wh_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ml')::jsonb || '{"lotNo":"RM-A-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'receiveMaterial') $$, 'RF_FORBIDDEN', 'WH staff cannot receive material into stock');
select public.app_sandbox_enter(current_setting('test.p_sbx_sr_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ml')::jsonb || '{"lotNo":"RM-A-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'receiveMaterial') $$, 'RF_FORBIDDEN', 'SR staff cannot receive material into stock');
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ml')::jsonb || '{"lotNo":"bad lot"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'receiveMaterial') $$, 'RF_INVALID_MATERIAL_LOT', 'a lot number with a space is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ml')::jsonb || '{"lotNo":"RM-A-1","materialCode":"NOPE"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'receiveMaterial') $$, 'RF_INVALID_MATERIAL_LOT', 'an unknown material is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ml')::jsonb || '{"lotNo":"RM-A-1","qtyKg":0}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'receiveMaterial') $$, 'RF_INVALID_MATERIAL_LOT', 'a zero quantity is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ml')::jsonb || jsonb_build_object('lotNo', 'RM-A-1', 'expiry', current_setting('test.now_ms')::bigint - 1000)))), (public.app_rf_master() ->> 'version')::bigint, 'receiveMaterial') $$, 'RF_INVALID_MATERIAL_LOT', 'an expiry in the past is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ml')::jsonb || '{"lotNo":"RM-A-1","status":"hold"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'receiveMaterial') $$, 'RF_INVALID_TRANSITION', 'a lot cannot be received on hold');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ml')::jsonb || '{"lotNo":"RM-A-1","coa":"yes"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'receiveMaterial') $$, 'RF_INVALID_MATERIAL_LOT', 'the CoA must be a flag or an object');
select set_config('test.res', (public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ml')::jsonb || '{"lotNo":"RM-A-1","qtyKg":100,"receivedAt":1,"receivedBy":"ใครก็ได้"}'::jsonb, current_setting('test.ml')::jsonb || '{"lotNo":"RM-A-2","qtyKg":300}'::jsonb || jsonb_build_object('expiry', current_setting('test.now_ms')::bigint + 17280000000), current_setting('test.ml')::jsonb || '{"lotNo":"RM-B-1","materialCode":"MAT-B","qtyKg":200}'::jsonb || jsonb_build_object('expiry', current_setting('test.now_ms')::bigint + 8640000000)))), (public.app_rf_master() ->> 'version')::bigint, 'receiveMaterial'))::text, true);
select is(jsonb_array_length(current_setting('test.res')::jsonb -> 'changes' -> 'materialLots' -> 'upsert'), '3', 'ST staff receives three lots in one call');
select is((select x ->> 'receivedBy' from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'materialLots' -> 'upsert') x where x ->> 'lotNo' = 'RM-A-1'), current_setting('test.n_sbx_st_staff'), 'the receiver is the persona, not what the client sent');
select is((select x ->> 'initialKg' from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'materialLots' -> 'upsert') x where x ->> 'lotNo' = 'RM-A-1'), '100', 'the initial quantity equals the received quantity');
select ok(((select x ->> 'receivedAt' from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'materialLots' -> 'upsert') x where x ->> 'lotNo' = 'RM-A-1'))::bigint <> 1, 'the receiving time is the server time');
select is((select x ->> 'location' from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'materialLots' -> 'upsert') x where x ->> 'lotNo' = 'RM-A-1'), 'A-1', 'the location is stored');
-- กติกา (20261119010000_rf_purchase_by_st.sql): รับล็อตใหม่เข้าคลังได้เฉพาะ ST และ admin · กลุ่มวางแผนและผู้จัดการแผนกอื่นได้ RF_FORBIDDEN
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ml')::jsonb || '{"lotNo":"RM-C-1","materialCode":"MAT-C","qtyKg":20}'::jsonb || jsonb_build_object('expiry', current_setting('test.now_ms')::bigint + 8640000000)))), (public.app_rf_master() ->> 'version')::bigint, 'receiveMaterial') $$, 'RF_FORBIDDEN', 'PP staff (the planning group) cannot receive material into stock');
select public.app_sandbox_enter(current_setting('test.p_sbx_pk_mgr')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ml')::jsonb || '{"lotNo":"RM-C-1","materialCode":"MAT-C","qtyKg":20}'::jsonb || jsonb_build_object('expiry', current_setting('test.now_ms')::bigint + 8640000000)))), (public.app_rf_master() ->> 'version')::bigint, 'receiveMaterial') $$, 'RF_FORBIDDEN', 'a department manager outside ST cannot receive material into stock');
select public.app_sandbox_enter(current_setting('test.p_sbx_admin_t')::uuid);
select is(public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ml')::jsonb || '{"lotNo":"RM-C-1","materialCode":"MAT-C","qtyKg":20}'::jsonb || jsonb_build_object('expiry', current_setting('test.now_ms')::bigint + 8640000000)))), (public.app_rf_master() ->> 'version')::bigint, 'receiveMaterial') -> 'changes' -> 'materialLots' -> 'upsert' -> 0 ->> 'lotNo', 'RM-C-1', 'admin receives a lot too');
reset role;
insert into public.rf_material_lots (is_test, lot_no, material_code, qty_kg, initial_kg, expiry) values (true, 'RM-A-X', 'MAT-A', 50, 50, current_setting('test.now_ms')::bigint - 86400000);
-- แถวที่ใส่ตรงถูก trigger ประทับ version + 1 จึงเดินตัวนับตามแบบที่ RPC ทำ
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select set_config('test.v0', (public.app_rf_master() ->> 'version')::text, true);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"hold"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-A-2')))), (public.app_rf_master() ->> 'version')::bigint, 'setMaterialLotStatus') $$, 'RF_FORBIDDEN', 'an RB member cannot hold a stock lot');
select public.app_sandbox_enter(current_setting('test.p_sbx_wh_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"hold"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-A-2')))), (public.app_rf_master() ->> 'version')::bigint, 'setMaterialLotStatus') $$, 'RF_FORBIDDEN', 'WH staff cannot hold a stock lot');
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array((select x || '{"supplier":"บจก. อื่น"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-A-2')))), (public.app_rf_master() ->> 'version')::bigint, 'setMaterialLotStatus') $$, 'RF_INVALID_MATERIAL_LOT', 'the content of a received lot cannot change');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array((select x || '{"expiry":1}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-A-2')))), (public.app_rf_master() ->> 'version')::bigint, 'setMaterialLotStatus') $$, 'RF_INVALID_MATERIAL_LOT', 'the expiry of a received lot cannot change');
select is(public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array((select x || '{"qtyKg":1,"initialKg":1}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-A-2')))), (public.app_rf_master() ->> 'version')::bigint, 'setMaterialLotStatus') ->> 'version', current_setting('test.v0'), 'quantities sent by a client are ignored: nothing is written');
select is(public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"hold"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-A-2')))), (public.app_rf_master() ->> 'version')::bigint, 'setMaterialLotStatus') -> 'changes' -> 'materialLots' -> 'upsert' -> 0 ->> 'status', 'hold', 'ST staff puts a lot on hold');
-- ปล่อยวัตถุดิบที่กัก (hold -> available) = หัวหน้า QA เท่านั้น (20261221010000_qa_head_decisions.sql · qa_head_decisions.test.sql)
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_mgr')::uuid);
select is(public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"available"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-A-2')))), (public.app_rf_master() ->> 'version')::bigint, 'setMaterialLotStatus') -> 'changes' -> 'materialLots' -> 'upsert' -> 0 ->> 'status', 'available', 'the QA head releases a lot');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select set_config('test.rbase', (public.app_rf_master() ->> 'version')::text, true);
select set_config('test.stalelot', ((select x from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-A-2'))::text, true);
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"hold"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-A-2')))), (public.app_rf_master() ->> 'version')::bigint, 'setMaterialLotStatus');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_mgr')::uuid);
select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"available"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-A-2')))), (public.app_rf_master() ->> 'version')::bigint, 'setMaterialLotStatus');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.stalelot')::jsonb || '{"status":"hold"}'::jsonb))), current_setting('test.rbase')::bigint, 'setMaterialLotStatus') $$, 'RF_STALE', 'a stale copy asking for a hold it may not make is stale before it is forbidden');
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ml')::jsonb || '{"lotNo":"RM-A-1","qtyKg":100,"receivedAt":5}'::jsonb))), 0, 'receiveMaterial') $$, 'RF_STALE', 'a lot number that someone else just received is stale, not a silent overwrite');

-- 6. ใบเบิก: เซิร์ฟเวอร์จัดสรร FEFO เองแล้วจ่ายทันที (actualKg = targetKg หักสต็อกล็อต สถานะ issued) -------------------------------------------------------------------
-- ใบเบิกใหม่ตัดคลังเคมีของ RB (rb_kg · 20261220010000_st_rb_chemical_store.sql): ตั้งยอดคลัง RB ของล็อตทดสอบเท่ายอด ST ตรง ๆ (ยอดคลัง ST คงเดิม
-- ไว้ให้ใบเบิกเก่าที่ค้างชั่งในหัวข้อ 7 ตัดต่อ) · การย้ายจริง ST -> RB ด้วยใบขอเบิกตรวจใน st_rb_chemical_store.test.sql
reset role;
update public.rf_material_lots set rb_kg = qty_kg where is_test;
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select set_config('test.req', '{"id":"X","orderId":"WO-S1","recipeId":"RC-1","recipeRevision":1,"batches":1,"totalKg":60,"lines":[{"materialCode":"MAT-A","lotNo":"RM-A-2","targetKg":999,"actualKg":5}],"status":"issued","note":"","requestedBy":"ใครก็ได้","createdAt":1}', true);
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.req')::jsonb || '{"id":"REQ-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createRequisition') $$, 'RF_FORBIDDEN', 'ST staff cannot create a requisition');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.req')::jsonb || '{"id":"REQ-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createRequisition') $$, 'RF_FORBIDDEN', 'QA staff cannot create a requisition');
select public.app_sandbox_enter(current_setting('test.p_sbx_wh_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.req')::jsonb || '{"id":"REQ-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createRequisition') $$, 'RF_FORBIDDEN', 'WH staff cannot create a requisition');
select public.app_sandbox_enter(current_setting('test.p_sbx_sr_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.req')::jsonb || '{"id":"REQ-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createRequisition') $$, 'RF_FORBIDDEN', 'SR staff cannot create a requisition');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.req')::jsonb || '{"id":"REQ-1","orderId":"WO-S2"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createRequisition') $$, 'RF_INVALID_REQUISITION', 'a requisition needs a released or running work order');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.req')::jsonb || '{"id":"REQ-1","orderId":"WO-NOPE"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createRequisition') $$, 'RF_INVALID_REQUISITION', 'an unknown work order is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.req')::jsonb || '{"id":"REQ-1","batches":11}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createRequisition') $$, 'RF_INVALID_REQUISITION', 'more than 10 batches is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.req')::jsonb || '{"id":"REQ-1","batches":0.5}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createRequisition') $$, 'RF_INVALID_REQUISITION', 'less than one batch is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.req')::jsonb || '{"id":"bad id"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createRequisition') $$, 'RF_INVALID_REQUISITION', 'a requisition number with a space is refused');
-- WO ต้องใช้ 600 kg = 10 batch (ใบละไม่เกิน 10): ทดสอบสต็อกไม่พอของใบ 10 batch
reset role;
update public.rf_orders set target_kg = 600 where is_test and wo_no = 'WO-S1';
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.req')::jsonb || '{"id":"REQ-1","batches":10}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createRequisition') $$, 'RF_INSUFFICIENT_STOCK', 'ten batches need more MAT-A than the stock holds');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.req')::jsonb || '{"id":"REQ-1","batches":10}'::jsonb))), 0, 'createRequisition') $$, 'RF_STALE', 'the same shortage seen from an old version is stale, not a real shortage');
reset role;
update public.rf_orders set target_kg = 17.5 where is_test and wo_no = 'WO-S1';
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
-- จำนวน batch ที่ client ส่งต้องเท่ากับที่ WO เหลือ (17.5 kg ÷ 60 = 1 batch)
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.req')::jsonb || '{"id":"REQ-1","batches":2}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createRequisition') $$, 'RF_INVALID_REQUISITION', 'two batches are refused when the work order needs one');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.req')::jsonb || '{"id":"REQ-1","batches":10}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createRequisition') $$, 'RF_INVALID_REQUISITION', 'ten batches are refused when the work order needs one (the stock is not even looked at)');
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"hold"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-B-1')))), (public.app_rf_master() ->> 'version')::bigint, 'setMaterialLotStatus');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.req')::jsonb || '{"id":"REQ-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createRequisition') $$, 'RF_INSUFFICIENT_STOCK', 'a lot on hold is never allocated');
-- ปล่อยวัตถุดิบที่กัก (hold -> available) = หัวหน้า QA เท่านั้น (20261221010000_qa_head_decisions.sql · qa_head_decisions.test.sql)
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_mgr')::uuid);
select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"available"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-B-1')))), (public.app_rf_master() ->> 'version')::bigint, 'setMaterialLotStatus');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select set_config('test.res', (public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.req')::jsonb || '{"id":"REQ-1","batches":1}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createRequisition'))::text, true);
select is(jsonb_array_length(current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines'), '3', 'the server exploded the recipe into three lines (the junk line from the client is gone)');
select is((current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines' -> 0 ->> 'lotNo'), 'RM-A-1', 'FEFO: the lot that expires first is picked (the expired lot and the later lot are skipped)');
select is((current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines' -> 0 ->> 'targetKg'), '37.5', 'MAT-A needs 100/160 of a 60 kg batch');
select is((current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines' -> 1 ->> 'materialCode') || '/' || (current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines' -> 1 ->> 'lotNo') || '/' || (current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines' -> 1 ->> 'targetKg'), 'MAT-B/RM-B-1/18.75', 'MAT-B comes from its only lot');
select is((current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines' -> 2 ->> 'stage'), '2', 'stage 2 materials come after stage 1 materials');
select is((current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines' -> 2 ->> 'targetKg'), '3.75', 'MAT-C needs 10/160 of a batch');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines' -> 0 ->> 'actualKg', '37.5', 'the first line is issued at its target kilograms (no weighing)');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines' -> 0 ->> 'weighedBy', current_setting('test.n_sbx_rb_staff'), 'the line records who issued it');
select ok((current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines' -> 0 ->> 'weighedAt')::bigint >= current_setting('test.now_ms')::bigint, 'and the server time');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines' -> 1 ->> 'actualKg', '18.75', 'every line is issued at its target');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines' -> 2 ->> 'actualKg', '3.75', 'including the stage 2 line');
select ok(current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 ? 'issuedAt', 'the issue time is set by the server');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 ->> 'issuedBy', current_setting('test.n_sbx_rb_staff'), 'and the issuer is the persona');
select is((select x ->> 'rbKg' from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-A-1'), '62.5', 'the RB store of the lot is drawn down at once (100 - 37.5)');
select is((select x ->> 'rbKg' from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-B-1'), '181.25', 'every issued lot is drawn down (200 - 18.75)');
select is((select x ->> 'rbKg' from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-C-1'), '16.25', 'including the stage 2 lot (20 - 3.75)');
select is((select x ->> 'qtyKg' from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-A-1'), '100', 'the ST store of the lot is not touched by a mixing requisition');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 ->> 'store', 'RB', 'the requisition belongs to the RB store');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 ->> 'status', 'issued', 'the status is set by the server, not by the client: a requisition is issued at once');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 ->> 'requestedBy', current_setting('test.n_sbx_rb_staff'), 'the requester is the persona');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 ->> 'totalKg', '60', 'the total is batches x batch weight');
-- จำนวน batch มาจาก WO (ต้องใช้ target_kg ÷ batch_kg ปัดขึ้น หักที่ใบเบิกก่อนหน้าเบิกไปแล้ว): WO-S1 ต้องใช้ 17.5 kg = 1 batch และ REQ-1 เบิกไปแล้ว จึงเหลือ 0
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.req')::jsonb || '{"id":"REQ-X","batches":1}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createRequisition') $$, 'RF_INVALID_REQUISITION', 'a work order whose batches are all requisitioned cannot be requisitioned again');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.req')::jsonb || '{"id":"REQ-X","batches":2}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createRequisition') $$, 'RF_INVALID_REQUISITION', 'and a different batch count does not get around it');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.req')::jsonb || '{"id":"REQ-X","batches":1}'::jsonb))), 0, 'createRequisition') $$, 'RF_STALE', 'a copy older than the requisition sees the work order as covered: stale, so the client catches up first');
reset role;
update public.rf_orders set target_kg = 180 where is_test and wo_no = 'WO-S1';
update public.rf_master_state set version = version + 1 where is_test;
select is((select count(*) from public.rf_requisitions where is_test and order_no = 'WO-S1'), 1::bigint, 'only the first requisition exists for the work order so far');
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.req')::jsonb || '{"id":"REQ-X","batches":1}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createRequisition') $$, 'RF_INVALID_REQUISITION', '180 kg needed - 60 kg requisitioned = 120 kg = 2 batches: one batch is not what the work order needs');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.req')::jsonb || '{"id":"REQ-X","batches":3}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createRequisition') $$, 'RF_INVALID_REQUISITION', 'and three batches are too many');
select set_config('test.res', (public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.req')::jsonb || '{"id":"REQ-2","batches":2}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createRequisition'))::text, true);
select is(jsonb_array_length(current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines'), '4', 'a second requisition splits MAT-A over two lots');
select is((current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines' -> 0 ->> 'lotNo') || '/' || (current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines' -> 0 ->> 'targetKg'), 'RM-A-1/62.5', 'the first lot is only free for what the first requisition did not reserve');
select is((current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines' -> 1 ->> 'lotNo') || '/' || (current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines' -> 1 ->> 'targetKg'), 'RM-A-2/12.5', 'the rest comes from the next lot');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 ->> 'totalKg', '120', 'two batches weigh 120 kg');
select is((select x ->> 'rbKg' from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-A-1'), '0', 'the first lot is empty in the RB store now');
select is((select x ->> 'rbKg' from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-A-2'), '287.5', 'and the next lot gives the rest (300 - 12.5)');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.req')::jsonb || '{"id":"REQ-1","createdAt":5}'::jsonb))), 0, 'createRequisition') $$, 'RF_STALE', 'a requisition number that someone else just created is stale');

-- 7. ใบเบิกเก่าที่ค้างสถานะ weighing (ข้อมูลก่อนมีการจ่ายทันที ตอนนี้สร้างด้วย createRequisition ไม่ได้แล้ว จึงใส่ตรงด้วยสิทธิ์เจ้าของตาราง) ----------------
-- weighLine ยังใช้ได้ทีละบรรทัด (เกณฑ์ ± max(0.02, 1.5%) หักสต็อกล็อตทันที) · issueRequisition จ่ายทุกบรรทัดที่ยังไม่ชั่งที่ targetKg พอดีในคำสั่งเดียว
reset role;
update public.rf_orders set target_kg = 17.5 where is_test and wo_no = 'WO-S1';
insert into public.rf_requisitions (is_test, req_no, order_no, recipe_code, recipe_revision, batches, total_kg, lines, status)
values
  (true, 'REQ-L1', 'WO-S1', 'RC-1', 1, 1, 60, '[{"materialCode":"MAT-A","stage":1,"lotNo":"RM-A-2","targetKg":10,"actualKg":null,"weighedAt":null},{"materialCode":"MAT-B","stage":1,"lotNo":"RM-B-1","targetKg":5,"actualKg":null,"weighedAt":null},{"materialCode":"MAT-C","stage":2,"lotNo":"RM-C-1","targetKg":2,"actualKg":null,"weighedAt":null}]'::jsonb, 'weighing'),
  (true, 'REQ-L2', 'WO-S1', 'RC-1', 1, 1, 60, '[{"materialCode":"MAT-A","stage":1,"lotNo":"RM-A-2","targetKg":20,"actualKg":null,"weighedAt":null},{"materialCode":"MAT-B","stage":1,"lotNo":"RM-B-1","targetKg":10,"actualKg":null,"weighedAt":null}]'::jsonb, 'weighing'),
  (true, 'REQ-L3', 'WO-S1', 'RC-1', 1, 1, 60, '[{"materialCode":"MAT-A","stage":1,"lotNo":"RM-A-2","targetKg":1,"actualKg":null,"weighedAt":null}]'::jsonb, 'weighing');
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array((select r || jsonb_build_object('lines', (select jsonb_agg(case when e.ord - 1 = 0 then e.v || '{"actualKg":10.1}'::jsonb else e.v end order by e.ord) from jsonb_array_elements(r -> 'lines') with ordinality as e(v, ord))) from jsonb_array_elements(public.app_rf_master() -> 'requisitions') r where r ->> 'id' = 'REQ-L1')))), (public.app_rf_master() ->> 'version')::bigint, 'weighLine') $$, 'RF_FORBIDDEN', 'ST staff cannot weigh');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array((select r || jsonb_build_object('lines', (select jsonb_agg(case when e.ord - 1 = 0 then e.v || '{"actualKg":10.1}'::jsonb else e.v end order by e.ord) from jsonb_array_elements(r -> 'lines') with ordinality as e(v, ord))) from jsonb_array_elements(public.app_rf_master() -> 'requisitions') r where r ->> 'id' = 'REQ-L1')))), (public.app_rf_master() ->> 'version')::bigint, 'weighLine') $$, 'RF_FORBIDDEN', 'QA staff cannot weigh');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array((select r || jsonb_build_object('lines', (select jsonb_agg(case when e.ord - 1 = 0 then e.v || '{"actualKg":10.2}'::jsonb else e.v end order by e.ord) from jsonb_array_elements(r -> 'lines') with ordinality as e(v, ord))) from jsonb_array_elements(public.app_rf_master() -> 'requisitions') r where r ->> 'id' = 'REQ-L1')))), (public.app_rf_master() ->> 'version')::bigint, 'weighLine') $$, 'RF_OUT_OF_TOLERANCE', 'a weight above the tolerance (1.5 percent) is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array((select r || jsonb_build_object('lines', (select jsonb_agg(case when e.ord - 1 = 0 then e.v || '{"actualKg":9.8}'::jsonb else e.v end order by e.ord) from jsonb_array_elements(r -> 'lines') with ordinality as e(v, ord))) from jsonb_array_elements(public.app_rf_master() -> 'requisitions') r where r ->> 'id' = 'REQ-L1')))), (public.app_rf_master() ->> 'version')::bigint, 'weighLine') $$, 'RF_OUT_OF_TOLERANCE', 'a weight below the tolerance is refused');
select set_config('test.res', (public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array((select r || jsonb_build_object('lines', (select jsonb_agg(case when e.ord - 1 = 0 then e.v || '{"actualKg":10.1}'::jsonb else e.v end order by e.ord) from jsonb_array_elements(r -> 'lines') with ordinality as e(v, ord))) from jsonb_array_elements(public.app_rf_master() -> 'requisitions') r where r ->> 'id' = 'REQ-L1')))), (public.app_rf_master() ->> 'version')::bigint, 'weighLine'))::text, true);
select is(current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines' -> 0 ->> 'actualKg', '10.1', 'the first line of an old requisition is weighed');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines' -> 0 ->> 'weighedBy', current_setting('test.n_sbx_rb_staff'), 'the weigher is the persona');
select ok((current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines' -> 0 ->> 'weighedAt')::bigint >= current_setting('test.now_ms')::bigint, 'the weighing time is the server time');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 ->> 'status', 'weighing', 'the requisition is still weighing');
select is((select x ->> 'qtyKg' from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-A-2'), '289.9', 'the ST stock of the lot is reduced as soon as the line of the old requisition is weighed (300 - 10.1)');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array((select r || jsonb_build_object('lines', (select jsonb_agg(case when e.ord - 1 = 0 then e.v || '{"actualKg":10}'::jsonb else e.v end order by e.ord) from jsonb_array_elements(r -> 'lines') with ordinality as e(v, ord))) from jsonb_array_elements(public.app_rf_master() -> 'requisitions') r where r ->> 'id' = 'REQ-L1')))), (public.app_rf_master() ->> 'version')::bigint, 'weighLine') $$, 'RF_INVALID_REQUISITION', 'a line that is already weighed cannot be weighed again');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array((select r || jsonb_build_object('lines', (select jsonb_agg(case when e.ord - 1 = 0 then e.v || '{"actualKg":null}'::jsonb else e.v end order by e.ord) from jsonb_array_elements(r -> 'lines') with ordinality as e(v, ord))) from jsonb_array_elements(public.app_rf_master() -> 'requisitions') r where r ->> 'id' = 'REQ-L1')))), (public.app_rf_master() ->> 'version')::bigint, 'weighLine') $$, 'RF_INVALID_REQUISITION', 'a weighed line cannot be un-weighed');
select set_config('test.v', (public.app_rf_master() ->> 'version')::text, true);
select is(public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"consumed","consumedBy":"MX-9","issuedAt":1}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'requisitions') x where x ->> 'id' = 'REQ-L1')))), (public.app_rf_master() ->> 'version')::bigint, 'weighLine') ->> 'version', current_setting('test.v'), 'a status the client forges is ignored: nothing is written');
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"hold"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-C-1')))), (public.app_rf_master() ->> 'version')::bigint, 'setMaterialLotStatus');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array((select r || jsonb_build_object('lines', (select jsonb_agg(case when e.ord - 1 = 1 then e.v || '{"actualKg":5.05}'::jsonb when e.ord - 1 = 2 then e.v || '{"actualKg":2.02}'::jsonb else e.v end order by e.ord) from jsonb_array_elements(r -> 'lines') with ordinality as e(v, ord))) from jsonb_array_elements(public.app_rf_master() -> 'requisitions') r where r ->> 'id' = 'REQ-L1')))), (public.app_rf_master() ->> 'version')::bigint, 'weighLine') $$, 'RF_LOT_UNAVAILABLE', 'a line whose lot went on hold cannot be weighed');
-- ปล่อยวัตถุดิบที่กัก (hold -> available) = หัวหน้า QA เท่านั้น (20261221010000_qa_head_decisions.sql · qa_head_decisions.test.sql)
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_mgr')::uuid);
select public.app_rf_save(jsonb_build_object('materialLots', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"available"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-C-1')))), (public.app_rf_master() ->> 'version')::bigint, 'setMaterialLotStatus');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select set_config('test.res', (public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array((select r || jsonb_build_object('lines', (select jsonb_agg(case when e.ord - 1 = 1 then e.v || '{"actualKg":5.05}'::jsonb when e.ord - 1 = 2 then e.v || '{"actualKg":2.02}'::jsonb else e.v end order by e.ord) from jsonb_array_elements(r -> 'lines') with ordinality as e(v, ord))) from jsonb_array_elements(public.app_rf_master() -> 'requisitions') r where r ->> 'id' = 'REQ-L1')))), (public.app_rf_master() ->> 'version')::bigint, 'weighLine'))::text, true);
select is(current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 ->> 'status', 'issued', 'weighing the last lines issues the requisition');
select ok(current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 ? 'issuedAt', 'the issue time is set by the server');
select is((select x ->> 'qtyKg' from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-B-1'), '194.95', 'the other stock lots are reduced too (200 - 5.05)');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array((select r || jsonb_build_object('lines', (select jsonb_agg(case when e.ord - 1 = 0 then e.v || '{"actualKg":10.05}'::jsonb else e.v end order by e.ord) from jsonb_array_elements(r -> 'lines') with ordinality as e(v, ord))) from jsonb_array_elements(public.app_rf_master() -> 'requisitions') r where r ->> 'id' = 'REQ-L1')))), (public.app_rf_master() ->> 'version')::bigint, 'weighLine') $$, 'RF_INVALID_TRANSITION', 'an issued requisition cannot be weighed again');

-- 7b. จ่ายทั้งใบ (issueRequisition): สมาชิก RB / กลุ่มวางแผน · ทุกบรรทัดที่ยังไม่ชั่งต้องตั้ง = เป้าหมายพอดี ------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array((select r || jsonb_build_object('lines', (select jsonb_agg(case when e.ord - 1 = 0 then e.v || '{"actualKg":20}'::jsonb when e.ord - 1 = 1 then e.v || '{"actualKg":10}'::jsonb else e.v end order by e.ord) from jsonb_array_elements(r -> 'lines') with ordinality as e(v, ord))) from jsonb_array_elements(public.app_rf_master() -> 'requisitions') r where r ->> 'id' = 'REQ-L2')))), (public.app_rf_master() ->> 'version')::bigint, 'issueRequisition') $$, 'RF_FORBIDDEN', 'ST staff cannot issue a requisition');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array((select r || jsonb_build_object('lines', (select jsonb_agg(case when e.ord - 1 = 0 then e.v || '{"actualKg":20}'::jsonb when e.ord - 1 = 1 then e.v || '{"actualKg":10}'::jsonb else e.v end order by e.ord) from jsonb_array_elements(r -> 'lines') with ordinality as e(v, ord))) from jsonb_array_elements(public.app_rf_master() -> 'requisitions') r where r ->> 'id' = 'REQ-L2')))), 0, 'issueRequisition') $$, 'RF_FORBIDDEN', 'ST staff is forbidden at the list level whatever version the copy has (rights come before the stale check)');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array((select r || jsonb_build_object('lines', (select jsonb_agg(case when e.ord - 1 = 0 then e.v || '{"actualKg":20}'::jsonb when e.ord - 1 = 1 then e.v || '{"actualKg":10}'::jsonb else e.v end order by e.ord) from jsonb_array_elements(r -> 'lines') with ordinality as e(v, ord))) from jsonb_array_elements(public.app_rf_master() -> 'requisitions') r where r ->> 'id' = 'REQ-L2')))), (public.app_rf_master() ->> 'version')::bigint, 'issueRequisition') $$, 'RF_FORBIDDEN', 'QA staff cannot issue a requisition');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array((select r || jsonb_build_object('lines', (select jsonb_agg(case when e.ord - 1 = 0 then e.v || '{"actualKg":20}'::jsonb when e.ord - 1 = 1 then e.v || '{"actualKg":10}'::jsonb else e.v end order by e.ord) from jsonb_array_elements(r -> 'lines') with ordinality as e(v, ord))) from jsonb_array_elements(public.app_rf_master() -> 'requisitions') r where r ->> 'id' = 'REQ-L2')))), 0, 'issueRequisition') $$, 'RF_STALE', 'RB staff holding an old copy of a requisition that changed since is told it is stale (not forbidden, not invalid)');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array((select r || jsonb_build_object('lines', (select jsonb_agg(case when e.ord - 1 = 0 then e.v || '{"actualKg":20}'::jsonb else e.v end order by e.ord) from jsonb_array_elements(r -> 'lines') with ordinality as e(v, ord))) from jsonb_array_elements(public.app_rf_master() -> 'requisitions') r where r ->> 'id' = 'REQ-L2')))), (public.app_rf_master() ->> 'version')::bigint, 'issueRequisition') $$, 'RF_INVALID_REQUISITION', 'issuing leaves no open line behind');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array((select r || jsonb_build_object('lines', (select jsonb_agg(case when e.ord - 1 = 0 then e.v || '{"actualKg":20.1}'::jsonb when e.ord - 1 = 1 then e.v || '{"actualKg":10}'::jsonb else e.v end order by e.ord) from jsonb_array_elements(r -> 'lines') with ordinality as e(v, ord))) from jsonb_array_elements(public.app_rf_master() -> 'requisitions') r where r ->> 'id' = 'REQ-L2')))), (public.app_rf_master() ->> 'version')::bigint, 'issueRequisition') $$, 'RF_INVALID_REQUISITION', 'issuing is at exactly the target kilograms, not within a tolerance');
select set_config('test.res', (public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array((select r || jsonb_build_object('lines', (select jsonb_agg(case when e.ord - 1 = 0 then e.v || '{"actualKg":20}'::jsonb when e.ord - 1 = 1 then e.v || '{"actualKg":10}'::jsonb else e.v end order by e.ord) from jsonb_array_elements(r -> 'lines') with ordinality as e(v, ord))) from jsonb_array_elements(public.app_rf_master() -> 'requisitions') r where r ->> 'id' = 'REQ-L2')))), (public.app_rf_master() ->> 'version')::bigint, 'issueRequisition'))::text, true);
select is(current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 ->> 'status', 'issued', 'one press issues the whole old requisition');
select is((current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines' -> 0 ->> 'actualKg') || '/' || (current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines' -> 1 ->> 'actualKg'), '20/10', 'every line is issued at its target');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 -> 'lines' -> 1 ->> 'weighedBy', current_setting('test.n_sbx_rb_staff'), 'the issuer is the persona');
select ok(current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 ? 'issuedAt', 'the issue time is set by the server');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'requisitions' -> 'upsert' -> 0 ->> 'issuedBy', current_setting('test.n_sbx_rb_staff'), 'and the issuer');
select is((select x ->> 'qtyKg' from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-A-2'), '269.9', 'the stock of the first lot falls by the issued kilograms once (289.9 - 20)');
select is((select x ->> 'qtyKg' from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = 'RM-B-1'), '184.95', 'and the second (194.95 - 10)');
select set_config('test.v', (public.app_rf_master() ->> 'version')::text, true);
select is(public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array((select x from jsonb_array_elements(public.app_rf_master() -> 'requisitions') x where x ->> 'id' = 'REQ-L2')))), (public.app_rf_master() ->> 'version')::bigint, 'issueRequisition') ->> 'version', current_setting('test.v'), 'sending the same weights again changes nothing (no second draw-down)');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array((select r || jsonb_build_object('lines', (select jsonb_agg(case when e.ord - 1 = 0 then e.v || '{"actualKg":19}'::jsonb else e.v end order by e.ord) from jsonb_array_elements(r -> 'lines') with ordinality as e(v, ord))) from jsonb_array_elements(public.app_rf_master() -> 'requisitions') r where r ->> 'id' = 'REQ-L2')))), (public.app_rf_master() ->> 'version')::bigint, 'issueRequisition') $$, 'RF_INVALID_TRANSITION', 'different weights on an issued requisition are refused');

-- 8. ผสม (สถานีที่ 1): QC อัตโนมัติจาก Dump temp ของแต่ละขั้น -----------------------------------------
select set_config('test.mx', '{"id":"X","stage":"mixing","orderId":"WO-S1","recipeId":"RC-1","uom":"kg","machine":"KN-01 Kneader 75L","shift":"D","sources":[{"type":"requisition","id":"REQ-1"}],"params":{"batchNo":1,"std":null,"stages":[{"stage":1,"mixerTemp":80,"dumpTemp":116,"mixMin":3},{"stage":2,"mixerTemp":90,"dumpTemp":141,"mixMin":2}],"batches":1},"goodQty":58,"scrapQty":1.5,"scrapReason":"เศษติดโรเตอร์","qc":"hold","holdReasons":["x"],"readyAt":1,"transferredQty":99,"createdAt":1,"operator":"ใครก็ได้"}', true);
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mx')::jsonb || '{"id":"MX-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordMixing') $$, 'RF_FORBIDDEN', 'ST staff cannot record mixing');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mx')::jsonb || '{"id":"MX-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordMixing') $$, 'RF_FORBIDDEN', 'QA staff cannot record mixing');
select public.app_sandbox_enter(current_setting('test.p_sbx_sr_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mx')::jsonb || '{"id":"MX-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordMixing') $$, 'RF_FORBIDDEN', 'SR staff cannot record mixing');
select public.app_sandbox_enter(current_setting('test.p_sbx_wh_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mx')::jsonb || '{"id":"MX-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordMixing') $$, 'RF_FORBIDDEN', 'WH staff cannot record mixing');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mx')::jsonb || '{"id":"MX-1","sources":[{"type":"requisition","id":"REQ-NOPE"}]}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordMixing') $$, 'RF_INVALID_LOT', 'mixing needs an existing requisition');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mx')::jsonb || '{"id":"MX-1","sources":[{"type":"requisition","id":"REQ-L3"}]}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordMixing') $$, 'RF_INVALID_TRANSITION', 'a requisition that is still on the scale cannot be mixed');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mx')::jsonb || '{"id":"MX-1","goodQty":62}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordMixing') $$, 'RF_INVALID_LOT', 'mixing more rubber than the issued material (plus 0.5 kg) is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mx')::jsonb || '{"id":"MX-1","params":{"batchNo":1,"std":null,"stages":[{"stage":1,"mixerTemp":80,"dumpTemp":116,"mixMin":3}],"batches":1}}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordMixing') $$, 'RF_INVALID_LOT', 'both mixing stages are required');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mx')::jsonb || '{"id":"MX-1","params":{"batchNo":1,"std":null,"stages":[{"stage":1,"mixerTemp":80,"dumpTemp":116,"mixMin":3},{"stage":2,"mixerTemp":90,"dumpTemp":141,"mixMin":0}],"batches":1}}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordMixing') $$, 'RF_INVALID_LOT', 'a zero mixing time is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mx')::jsonb || '{"id":"EX-9"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordMixing') $$, 'RF_INVALID_LOT', 'a mixing lot number must start with MX');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mx')::jsonb || '{"id":"MX-1","orderId":"WO-S2"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordMixing') $$, 'RF_INVALID_LOT', 'the work order must be the one of the requisition');
reset role;
update public.rf_orders set status = 'cancelled' where is_test and wo_no = 'WO-S1';
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mx')::jsonb || '{"id":"MX-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordMixing') $$, 'RF_INVALID_TRANSITION', 'a cancelled work order takes no mixing lot');
reset role;
update public.rf_orders set status = 'planned' where is_test and wo_no = 'WO-S1';
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mx')::jsonb || '{"id":"MX-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordMixing') $$, 'RF_INVALID_TRANSITION', 'a planned (not yet released) work order takes no mixing lot');
reset role;
update public.rf_orders set status = 'released' where is_test and wo_no = 'WO-S1';
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select set_config('test.res', (public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mx')::jsonb || '{"id":"MX-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordMixing'))::text, true);
select is(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert' -> 0 ->> 'qc', 'pass', 'both dump temperatures are within the tolerance: the server sets QC pass (the client value is ignored)');
select ok(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert' -> 0 -> 'holdReasons' = '[]'::jsonb, 'and there are no hold reasons');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert' -> 0 ->> 'uom', 'kg', 'a mixing lot is measured in kg');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert' -> 0 ->> 'recipeId', 'RC-1', 'the lot records the recipe');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert' -> 0 ->> 'transferredQty', '0', 'nothing is transferred yet (the client value is ignored)');
select is((current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert' -> 0 ->> 'readyAt')::bigint between current_setting('test.now_ms')::bigint + 14400000 - 1 and current_setting('test.now_ms')::bigint + 14400000 + 1, true, 'the rest time ends restHours after the server time (not the client readyAt)');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert' -> 0 ->> 'operator', current_setting('test.n_sbx_rb_staff'), 'the operator is the persona');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert' -> 0 -> 'params' ->> 'batches', '1', 'the batches come from the requisition');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert' -> 0 -> 'sources' -> 0 ->> 'id', 'REQ-1', 'the lot points to its requisition');
select is((select x ->> 'status' from jsonb_array_elements(public.app_rf_master() -> 'requisitions') x where x ->> 'id' = 'REQ-1'), 'consumed', 'the requisition is consumed by the server');
select is((select x ->> 'consumedBy' from jsonb_array_elements(public.app_rf_master() -> 'requisitions') x where x ->> 'id' = 'REQ-1'), 'MX-1', 'and points to the lot');
select is((select x ->> 'status' from jsonb_array_elements(public.app_rf_master() -> 'orders') x where x ->> 'id' = 'WO-S1'), 'in_progress', 'the first mixing starts the released work order');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mx')::jsonb || '{"id":"MX-3"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordMixing') $$, 'RF_INVALID_TRANSITION', 'a requisition that was consumed cannot be mixed twice');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mx')::jsonb || '{"id":"MX-1","createdAt":7}'::jsonb))), 0, 'recordMixing') $$, 'RF_STALE', 'a lot number that someone else just created is stale');
select set_config('test.res', (public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mx')::jsonb || '{"id":"MX-2","sources":[{"type":"requisition","id":"REQ-2"}],"params":{"batchNo":1,"std":null,"stages":[{"stage":1,"mixerTemp":80,"dumpTemp":100,"mixMin":3},{"stage":2,"mixerTemp":90,"dumpTemp":141,"mixMin":2}]},"goodQty":58,"scrapQty":1.5,"qc":"pass","holdReasons":[]}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordMixing'))::text, true);
select is(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert' -> 0 ->> 'qc', 'hold', 'a dump temperature outside the recipe tolerance puts the lot on QC hold');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert' -> 0 -> 'holdReasons' ->> 0, 'Dump temp ขั้น 1 100°C นอกช่วง 115±6', 'the hold reason names the stage, the value and the recipe range');
select is(jsonb_array_length(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert' -> 0 -> 'holdReasons'), '1', 'only the stage that is out of range is named');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array((select x || jsonb_build_object('readyAt', current_setting('test.now_ms')::bigint) from jsonb_array_elements(public.app_rf_master() -> 'lots') x where x ->> 'id' = 'MX-1')))), (public.app_rf_master() ->> 'version')::bigint, 'endRest') $$, 'RF_INVALID_LOT', 'QA staff may skip the rest time since 20261128010000 but not without a reason');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select set_config('test.v', (public.app_rf_master() ->> 'version')::text, true);
select is(public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array((select x || jsonb_build_object('readyAt', current_setting('test.now_ms')::bigint, 'qc', 'fail', 'goodQty', 1) from jsonb_array_elements(public.app_rf_master() -> 'lots') x where x ->> 'id' = 'MX-1')))), (public.app_rf_master() ->> 'version')::bigint, 'recordMixing') ->> 'version', current_setting('test.v'), 'a lot changed through any action but endRest is ignored: nothing is written');
select set_config('test.tr', '{"id":"X","lotId":"MX-1","orderId":"WO-S1","from":"mixing","to":"extrusion","uom":"kg","qtySent":58,"qtyReceived":null,"remaining":0,"condition":null,"note":"","status":"in_transit","createdAt":1,"createdBy":"x"}', true);
select set_config('test.ex', '{"id":"X","stage":"extrusion","orderId":"WO-S1","uom":"m","machine":"EX-11 Extruder","shift":"D","dieId":"DIE-1","sources":[{"type":"lot","id":"MX-1","lotId":"MX-1","qty":50}],"params":{"thickness":2.5,"width":18,"weightPerM":160,"reworkKg":2,"reworkPct":99,"useKg":50,"std":{"id":"STD-SF1","rev":1},"step3":null},"goodQty":300,"scrapQty":6,"scrapReason":"เศษช่วงเริ่มเดินเครื่อง","qc":"hold"}', true);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ex')::jsonb || '{"id":"EX-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordExtrusion') $$, 'RF_RESTING', 'rubber that has not rested long enough cannot be taken by the next station');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array((select x || jsonb_build_object('readyAt', current_setting('test.now_ms')::bigint + 5, 'params', (x -> 'params') || '{"skipRest":{"reason":"เร่งงาน"}}'::jsonb) from jsonb_array_elements(public.app_rf_master() -> 'lots') x where x ->> 'id' = 'MX-1')))), (public.app_rf_master() ->> 'version')::bigint, 'endRest') $$, 'RF_FORBIDDEN', 'an RB member who is not the RB head can no longer skip the rest time (20261128010000)');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select is(public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array((select x || jsonb_build_object('readyAt', current_setting('test.now_ms')::bigint + 5, 'params', (x -> 'params') || '{"skipRest":{"reason":"ทดสอบความหนืดผ่านแล้ว"}}'::jsonb) from jsonb_array_elements(public.app_rf_master() -> 'lots') x where x ->> 'id' = 'MX-1')))), (public.app_rf_master() ->> 'version')::bigint, 'endRest') -> 'changes' -> 'lots' -> 'upsert' -> 0 ->> 'readyAt', current_setting('test.now_ms')::bigint::text, 'the RB head ends the rest time with a reason: the server sets the current time');
select is((select x -> 'params' -> 'stages' -> -1 -> 'skipRest' ->> 'reason' from jsonb_array_elements(public.app_rf_master() -> 'lots') x where x ->> 'id' = 'MX-1'), 'ทดสอบความหนืดผ่านแล้ว', 'the reason is kept on the last recorded stage of the lot');
select is((select x -> 'params' -> 'stages' -> -1 -> 'skipRest' ->> 'by' from jsonb_array_elements(public.app_rf_master() -> 'lots') x where x ->> 'id' = 'MX-1'), current_setting('test.n_sbx_rb_mgr'), 'with the RB head as the one who skipped it');

-- 9. ผลตรวจ QC (QA): ตั้งสถานะล็อต · pass ของแต่ละค่าคำนวณใหม่ในเซิร์ฟเวอร์ ------------------------------------
select set_config('test.qc', '{"id":"X","lotId":"MX-2","orderId":"WO-S1","stage":"mixing","tests":[{"key":"hardness","value":65,"pass":true},{"key":"tensile","value":12,"pass":true},{"key":"elongation","value":380,"pass":true},{"key":"sg","value":1.18,"pass":true},{"key":"t90","value":3.2,"pass":true}],"result":"pass","note":"ตรวจซ้ำ","inspector":"x","at":1}', true);
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('qcRecords', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.qc')::jsonb || '{"id":"QC-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'addQcRecord') $$, 'RF_FORBIDDEN', 'an RB member cannot record a QC result');
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('qcRecords', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.qc')::jsonb || '{"id":"QC-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'addQcRecord') $$, 'RF_FORBIDDEN', 'ST staff cannot record a QC result');
select public.app_sandbox_enter(current_setting('test.p_sbx_wh_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('qcRecords', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.qc')::jsonb || '{"id":"QC-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'addQcRecord') $$, 'RF_FORBIDDEN', 'WH staff cannot record a QC result');
select public.app_sandbox_enter(current_setting('test.p_sbx_sr_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('qcRecords', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.qc')::jsonb || '{"id":"QC-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'addQcRecord') $$, 'RF_FORBIDDEN', 'SR staff cannot record a QC result');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('qcRecords', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.qc')::jsonb || '{"id":"QC-1","tests":[]}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'addQcRecord') $$, 'RF_INVALID_QC', 'a QC record needs at least one test');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('qcRecords', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.qc')::jsonb || '{"id":"QC-1","tests":[{"key":"colour","value":1,"pass":true}]}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'addQcRecord') $$, 'RF_INVALID_QC', 'an unknown test is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('qcRecords', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.qc')::jsonb || '{"id":"QC-1","tests":[{"key":"hardness","value":65},{"key":"hardness","value":66}]}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'addQcRecord') $$, 'RF_INVALID_QC', 'the same test twice is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('qcRecords', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.qc')::jsonb || '{"id":"QC-1","tests":[{"key":"hardness","value":"65"}]}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'addQcRecord') $$, 'RF_INVALID_QC', 'a test value must be a number');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('qcRecords', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.qc')::jsonb || '{"id":"QC-1","tests":[{"key":"hardness","value":80,"pass":true}],"result":"pass"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'addQcRecord') $$, 'RF_INVALID_QC', 'pass is refused when a value is out of spec, whatever the client says');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('qcRecords', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.qc')::jsonb || '{"id":"QC-1","result":"maybe"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'addQcRecord') $$, 'RF_INVALID_QC', 'an unknown result is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('qcRecords', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.qc')::jsonb || '{"id":"QC-1","lotId":"MX-NOPE"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'addQcRecord') $$, 'RF_INVALID_QC', 'an unknown lot is refused');
select set_config('test.res', (public.app_rf_save(jsonb_build_object('qcRecords', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.qc')::jsonb || '{"id":"QC-1","tests":[{"key":"hardness","value":70,"pass":true}],"result":"hold"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'addQcRecord'))::text, true);
select is(current_setting('test.res')::jsonb -> 'changes' -> 'qcRecords' -> 'upsert' -> 0 -> 'tests' -> 0 ->> 'pass', 'true', 'the server recomputes pass from the spec (hardness 70 is on the limit 65 + 5 so it passes)');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'qcRecords' -> 'upsert' -> 0 ->> 'stage', 'mixing', 'the stage comes from the lot');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'qcRecords' -> 'upsert' -> 0 ->> 'inspector', current_setting('test.n_sbx_qa_staff'), 'the inspector is the persona');
select is((select x ->> 'qc' from jsonb_array_elements(public.app_rf_master() -> 'lots') x where x ->> 'id' = 'MX-2'), 'hold', 'a hold result keeps the lot on hold');
select set_config('test.res', (public.app_rf_save(jsonb_build_object('qcRecords', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.qc')::jsonb || '{"id":"QC-1b","tests":[{"key":"hardness","value":71,"pass":true}],"result":"hold"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'addQcRecord'))::text, true);
select is(current_setting('test.res')::jsonb -> 'changes' -> 'qcRecords' -> 'upsert' -> 0 -> 'tests' -> 0 ->> 'pass', 'false', 'hardness 71 is outside 65 +- 5: the server stores pass = false although the client said true');
select set_config('test.v', (public.app_rf_master() ->> 'version')::text, true);
select is(public.app_rf_save(jsonb_build_object('qcRecords', jsonb_build_object('upsert', jsonb_build_array((select x || '{"result":"fail","note":"แก้ย้อนหลัง"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'qcRecords') x where x ->> 'id' = 'QC-1')))), (public.app_rf_master() ->> 'version')::bigint, 'addQcRecord') ->> 'version', current_setting('test.v'), 'a QC record is final: changes to it are ignored');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('qcRecords', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.qc')::jsonb || '{"id":"QC-1","at":9}'::jsonb))), 0, 'addQcRecord') $$, 'RF_STALE', 'a QC number that someone else just used is stale');
-- ปล่อยล็อตที่กัก = หัวหน้า QA เท่านั้น (20261221010000_qa_head_decisions.sql · qa_head_decisions.test.sql)
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_mgr')::uuid);
select set_config('test.res', (public.app_rf_save(jsonb_build_object('qcRecords', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.qc')::jsonb || '{"id":"QC-2"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'addQcRecord'))::text, true);
select is((select x ->> 'qc' from jsonb_array_elements(public.app_rf_master() -> 'lots') x where x ->> 'id' = 'MX-2'), 'pass', 'an all-pass result releases the held lot');
select ok((select x ->> 'holdReasons' from jsonb_array_elements(public.app_rf_master() -> 'lots') x where x ->> 'id' = 'MX-2')::jsonb = '[]'::jsonb, 'and clears its hold reasons');

-- 10. ใบส่งมอบ: สร้างใหม่ไม่ได้ · ใบเดิม RB รับมอบ (20261204010000 · เดิม SR) · ป้อนผลผลิตกลับงาน BOM ต่อใบ ---------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.tr')::jsonb || '{"id":"TR-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createTransfer') $$, 'RF_FORBIDDEN', 'ST staff cannot create a transfer');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.tr')::jsonb || '{"id":"TR-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createTransfer') $$, 'RF_FORBIDDEN', 'QA staff cannot create a transfer');
select public.app_sandbox_enter(current_setting('test.p_sbx_wh_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.tr')::jsonb || '{"id":"TR-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createTransfer') $$, 'RF_FORBIDDEN', 'WH staff cannot create a transfer');
select public.app_sandbox_enter(current_setting('test.p_sbx_sr_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.tr')::jsonb || '{"id":"TR-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createTransfer') $$, 'RF_FORBIDDEN', 'SR staff cannot create a transfer');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
-- 20270309010000: สร้างใบส่งมอบใหม่ไม่ได้อีก (ผู้ที่ส่งชุด transfers ได้ = RF_TRANSFER_CLOSED) สถานีถัดไปหยิบจากล็อตโดยตรง
select throws_ok($$ select public.app_rf_save(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.tr')::jsonb || '{"id":"TR-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createTransfer') $$, 'RF_TRANSFER_CLOSED', 'an RB member cannot create a new transfer note, even for a passed and rested lot');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.tr')::jsonb || '{"id":"bad id"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createTransfer') $$, 'RF_INVALID_TRANSFER', 'a transfer number with a space is still refused as a bad request');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.tr')::jsonb || '{"id":"TR-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createTransfer') $$, 'RF_TRANSFER_CLOSED', 'nor can the RB head');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.tr')::jsonb || '{"id":"TR-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createTransfer') $$, 'RF_TRANSFER_CLOSED', 'nor a planner');
select is(jsonb_array_length(public.app_rf_master() -> 'transfers') || '/' || (select x ->> 'transferredQty' from jsonb_array_elements(public.app_rf_master() -> 'lots') x where x ->> 'id' = 'MX-1'), '0/0', 'no note was stored and nothing left the lot');
-- ใบเดิม 8 kg ของ MX-1 (อีก 50 kg ให้สถานีฉีดหยิบจากล็อตโดยตรงในข้อ 11)
reset role;
select rf2_t.old_note('TR-1', 'MX-1', 8);
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select set_config('test.trcopy', ((select x from jsonb_array_elements(public.app_rf_master() -> 'transfers') x where x ->> 'id' = 'TR-1'))::text, true);
select set_config('test.trbase', (public.app_rf_master() ->> 'version')::text, true);
select public.app_sandbox_enter(current_setting('test.p_sbx_sr_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"received","qtyReceived":8}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'transfers') x where x ->> 'id' = 'TR-1')))), (public.app_rf_master() ->> 'version')::bigint, 'receiveTransfer') $$, 'RF_FORBIDDEN', 'SR staff cannot receive a transfer any more (the RB department receives since 20261204010000)');
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"received","qtyReceived":8}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'transfers') x where x ->> 'id' = 'TR-1')))), (public.app_rf_master() ->> 'version')::bigint, 'receiveTransfer') $$, 'RF_FORBIDDEN', 'ST staff cannot receive a transfer');
select public.app_sandbox_enter(current_setting('test.p_sbx_wh_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"received","qtyReceived":8}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'transfers') x where x ->> 'id' = 'TR-1')))), (public.app_rf_master() ->> 'version')::bigint, 'receiveTransfer') $$, 'RF_FORBIDDEN', 'WH staff cannot receive a transfer');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"received","qtyReceived":8}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'transfers') x where x ->> 'id' = 'TR-1')))), (public.app_rf_master() ->> 'version')::bigint, 'receiveTransfer') $$, 'RF_FORBIDDEN', 'QA staff cannot receive a transfer');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"received","qtyReceived":8.2}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'transfers') x where x ->> 'id' = 'TR-1')))), (public.app_rf_master() ->> 'version')::bigint, 'receiveTransfer') $$, 'RF_INVALID_TRANSFER', 'more than 102 percent of the sent quantity cannot be received');
select set_config('test.bv', (public.app_bom_master() ->> 'version')::text, true);
select set_config('test.res', (public.app_rf_save(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"received","qtyReceived":8}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'transfers') x where x ->> 'id' = 'TR-1')))), (public.app_rf_master() ->> 'version')::bigint, 'receiveTransfer'))::text, true);
select is(current_setting('test.res')::jsonb -> 'changes' -> 'transfers' -> 'upsert' -> 0 ->> 'status', 'received', 'an RB member receives the transfer');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'transfers' -> 'upsert' -> 0 ->> 'remaining', '8', 'the received quantity becomes the remaining quantity');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'transfers' -> 'upsert' -> 0 ->> 'condition', 'ok', 'the condition defaults to ok');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'transfers' -> 'upsert' -> 0 ->> 'receivedBy', current_setting('test.n_sbx_rb_staff'), 'the receiver is the persona');
select is((select (j ->> 'qtyDone')::numeric from jsonb_array_elements(public.app_bom_master() -> 'jobs') j where j ->> 'id' = 'JOB-S1-RB'), 0::numeric, 'receiving the mixing transfer feeds nothing back: the BOM job total is untouched');
select is((select j ->> 'status' from jsonb_array_elements(public.app_bom_master() -> 'jobs') j where j ->> 'id' = 'JOB-S1-RB'), 'in_progress', 'and the job keeps its status');
select is((select jsonb_array_length(j -> 'reports') from jsonb_array_elements(public.app_bom_master() -> 'jobs') j where j ->> 'id' = 'JOB-S1-RB'), 0, 'no report entry is appended');
select is((public.app_bom_master() ->> 'version')::bigint, current_setting('test.bv')::bigint, 'the BOM counter does not move for a receipt');
select is((select count(*) from jsonb_array_elements(public.app_bom_audit()) a where a ->> 'action' = 'rubberflow:receiveTransfer'), 0::bigint, 'and the BOM history has no row for a receipt');
select set_config('test.v', (public.app_rf_master() ->> 'version')::text, true);
select set_config('test.bv2', (public.app_bom_master() ->> 'version')::text, true);
select is(public.app_rf_save(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"received","qtyReceived":40}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'transfers') x where x ->> 'id' = 'TR-1')))), (public.app_rf_master() ->> 'version')::bigint, 'receiveTransfer') ->> 'version', current_setting('test.v'), 'receiving an already received transfer again writes nothing');
select is(public.app_bom_master() ->> 'version', current_setting('test.bv2'), 'and feeds nothing back a second time');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.trcopy')::jsonb || '{"note":"x"}'::jsonb))), current_setting('test.trbase')::bigint, 'receiveTransfer') $$, 'RF_STALE', 'a stale copy of a transfer (received after its base version) is stale, whoever sends it');
select is(public.app_rf_save(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.trcopy')::jsonb || '{"status":"received","qtyReceived":8}'::jsonb))), current_setting('test.trbase')::bigint, 'receiveTransfer') ->> 'version', current_setting('test.v'), 'asking for a receipt that has already happened is not an error and writes nothing');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array((select x || jsonb_build_object('readyAt', current_setting('test.now_ms')::bigint, 'params', (x -> 'params') || '{"skipRest":{"reason":"ส่งต่อทันทีเพื่อทดสอบ"}}'::jsonb) from jsonb_array_elements(public.app_rf_master() -> 'lots') x where x ->> 'id' = 'MX-2')))), (public.app_rf_master() ->> 'version')::bigint, 'endRest');
-- ใบเดิม 50 kg ของ MX-2 ค้างระหว่างทาง (เหลือ 8 kg ในล็อต)
reset role;
select rf2_t.old_note('TR-4', 'MX-2', 50);
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select is((select x ->> 'from' from jsonb_array_elements(public.app_rf_master() -> 'transfers') x where x ->> 'id' = 'TR-4') || '/' || (select x ->> 'status' from jsonb_array_elements(public.app_rf_master() -> 'transfers') x where x ->> 'id' = 'TR-4'), 'mixing/in_transit', 'the old note TR-4 of MX-2 stays in transit');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select is(public.app_rf_save(jsonb_build_object('qcRecords', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.qc')::jsonb || '{"id":"QC-3","result":"fail","tests":[{"key":"tensile","value":5,"pass":true}]}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'addQcRecord') -> 'changes' -> 'qcRecords' -> 'upsert' -> 0 ->> 'result', 'fail', 'QA fails a released lot (pass -> fail is allowed)');
select is((select x ->> 'qc' from jsonb_array_elements(public.app_rf_master() -> 'lots') x where x ->> 'id' = 'MX-2'), 'fail', 'the lot is failed');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('qcRecords', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.qc')::jsonb || '{"id":"QC-4"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'addQcRecord') $$, 'RF_INVALID_TRANSITION', 'a failed lot cannot be passed again');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ex')::jsonb || '{"id":"EX-1","sources":[{"type":"lot","id":"MX-2","lotId":"MX-2","qty":5}]}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordExtrusion') $$, 'RF_INVALID_LOT', 'a failed lot cannot be taken, although 8 kg of it are left');

-- 11. ฉีดขึ้นรูป (สถานีที่ 2) --------------------------------------------------------------------
-- ขนาดยางดิบและค่าอบมาจากใบมาตรฐานของสินค้าของ WO-S1 (RB-A · 20270310010000) ใส่ตรงในตาราง: สิทธิ์ การอนุมัติ และกติกาของใบตรวจใน rf_standards.test.sql
reset role;
insert into public.rf_standards (is_test, std_no, item_code, rev, status, approved_at, content) values (true, 'STD-SF1', 'RB-A', 1, 'approved', now(),
  '{"raw":{"th":{"target":2.5,"tol":0.12},"w":{"target":18,"tol":0.25}},"oven":{"temp":{"target":200,"tol":6},"min":{"target":150,"tol":10}}}');
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ex')::jsonb || '{"id":"EX-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordExtrusion') $$, 'RF_FORBIDDEN', 'ST staff cannot record extrusion');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ex')::jsonb || '{"id":"EX-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordExtrusion') $$, 'RF_FORBIDDEN', 'QA staff cannot record extrusion');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ex')::jsonb || '{"id":"EX-1","sources":[{"type":"transfer","id":"TR-4","lotId":"MX-2","qty":10}]}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordExtrusion') $$, 'RF_INVALID_TRANSITION', 'a transfer that has not been received cannot be used');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ex')::jsonb || '{"id":"EX-1","sources":[{"type":"transfer","id":"TR-1","lotId":"MX-1","qty":9}]}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordExtrusion') $$, 'RF_INVALID_LOT', 'more than the received quantity cannot be used');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ex')::jsonb || '{"id":"EX-1","sources":[{"type":"lot","id":"MX-1","lotId":"MX-1","qty":51}]}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordExtrusion') $$, 'RF_INVALID_LOT', 'more than what is left of the lot (58 - 8 on the old note) cannot be taken');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ex')::jsonb || '{"id":"EX-1","sources":[{"type":"transfer","id":"TR-NOPE","lotId":"MX-1","qty":5}]}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordExtrusion') $$, 'RF_INVALID_LOT', 'an unknown transfer is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ex')::jsonb || '{"id":"EX-1","sources":[{"type":"lot","id":"MX-NOPE","lotId":"MX-1","qty":5}]}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordExtrusion') $$, 'RF_INVALID_LOT', 'an unknown lot is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ex')::jsonb || '{"id":"EX-1","params":{"thickness":2.5,"width":18,"weightPerM":160,"reworkKg":10,"std":{"id":"STD-SF1","rev":1},"step3":null}}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordExtrusion') $$, 'RF_INVALID_LOT', 'more than 10 percent recycled rubber is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ex')::jsonb || '{"id":"EX-1","dieId":"DIE-NOPE"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordExtrusion') $$, 'RF_INVALID_LOT', 'an unknown die is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ex')::jsonb || '{"id":"EX-1","params":{"width":18,"weightPerM":160,"reworkKg":2,"std":{"id":"STD-SF1","rev":1},"step3":null}}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordExtrusion') $$, 'RF_INVALID_LOT', 'a missing measurement is refused');
select set_config('test.res', (public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ex')::jsonb || '{"id":"EX-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordExtrusion'))::text, true);
select is((select x from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert') x where x ->> 'id' = 'EX-1') ->> 'qc', 'pass', 'measurements in spec: QC pass (the client hold is ignored)');
select is((select x from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert') x where x ->> 'id' = 'EX-1') ->> 'dieId', 'DIE-1', 'the die is recorded');
select is((select x from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert') x where x ->> 'id' = 'EX-1') ->> 'uom', 'pcs', 'the unit is the unit of the work order');
select is((select x from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert') x where x ->> 'id' = 'EX-1') -> 'params' ->> 'reworkPct', '3.85', 'the recycled share is computed by the server (2 of 52 kg)');
select is((select x from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert') x where x ->> 'id' = 'EX-1') -> 'sources', '[{"type":"lot","id":"MX-1","lotId":"MX-1","qty":50}]'::jsonb, 'the source names the lot that was taken');
select is((select x ->> 'transferredQty' from jsonb_array_elements(public.app_rf_master() -> 'lots') x where x ->> 'id' = 'MX-1'), '58', 'what was taken is added to the transferred quantity of the source lot (8 + 50)');
select is((select x ->> 'usageSinceClean' from jsonb_array_elements(public.app_rf_master() -> 'molds') x where x ->> 'id' = 'DIE-1'), '300', 'the die usage since cleaning went up by the good length');
select is((select x ->> 'totalUsage' from jsonb_array_elements(public.app_rf_master() -> 'molds') x where x ->> 'id' = 'DIE-1'), '300', 'and so did its total usage');
select set_config('test.res', (public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ex')::jsonb || '{"id":"EX-2","sources":[{"type":"transfer","id":"TR-1","lotId":"MX-1","qty":8}],"params":{"thickness":2.68,"width":18,"weightPerM":160,"reworkKg":0,"std":{"id":"STD-SF1","rev":1},"step3":null},"goodQty":40,"scrapQty":1}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordExtrusion'))::text, true);
select is((select x from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert') x where x ->> 'id' = 'EX-2') ->> 'qc', 'hold', 'a measurement out of spec puts the lot on hold');
select is((select x from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert') x where x ->> 'id' = 'EX-2') -> 'holdReasons' ->> 0, 'ความหนา 2.68 mm นอกสเปก 2.5±0.12', 'the reason names the measurement and the accepted range');
select is((select x from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert') x where x ->> 'id' = 'EX-2') -> 'sources' -> 0 ->> 'lotId', 'MX-1', 'a source that is an old note keeps the lot of the note');
select is((select x ->> 'remaining' from jsonb_array_elements(public.app_rf_master() -> 'transfers') x where x ->> 'id' = 'TR-1'), '0', 'the transfer is used up');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ex')::jsonb || '{"id":"EX-3","goodQty":1,"sources":[{"type":"transfer","id":"TR-1","lotId":"MX-1","qty":1}]}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordExtrusion') $$, 'RF_INVALID_LOT', 'nothing is left of the transfer');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ex')::jsonb || '{"id":"EX-3","goodQty":1,"sources":[{"type":"lot","id":"MX-1","lotId":"MX-1","qty":1}]}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordExtrusion') $$, 'RF_INVALID_LOT', 'nor of the lot');
reset role;
select rf2_t.old_note('TR-2', 'EX-1', 20);
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ex')::jsonb || '{"id":"EX-3","sources":[{"type":"transfer","id":"TR-2","lotId":"EX-1","qty":10}]}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordExtrusion') $$, 'RF_INVALID_LOT', 'an old note sent to curing cannot be used for extrusion');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ex')::jsonb || '{"id":"EX-3","sources":[{"type":"lot","id":"EX-1","lotId":"EX-1","qty":10}]}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordExtrusion') $$, 'RF_INVALID_LOT', 'a lot is taken from the previous station only');

-- 12. อบ (สถานีที่ 3) ----------------------------------------------------------------------------
-- ค่าอบเทียบใบ STD-SF1 (ใส่ไว้ที่ข้อ 11) · สเปกการอบเดิมของล็อตเก่า: rf_cure_extra.test.sql
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select set_config('test.cu', '{"id":"X","stage":"curing","orderId":"WO-S1","uom":"m","shift":"E","moldId":"MD-1","machine":"ใครก็ได้","sources":[{"type":"lot","id":"EX-1","lotId":"EX-1","qty":280}],"params":{"method":"oven","temp":200,"time":150,"std":{"id":"STD-SF1","rev":1}},"goodQty":270,"scrapQty":10,"scrapReason":"ฟองอากาศที่ผิว"}', true);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.cu')::jsonb || '{"id":"CU-1","sources":[{"type":"transfer","id":"TR-2","lotId":"EX-1","qty":20}]}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordCuring') $$, 'RF_INVALID_TRANSITION', 'curing needs the transfer to be received first');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select set_config('test.bv', (public.app_bom_master() ->> 'version')::text, true);
select is(public.app_rf_save(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"received","qtyReceived":20}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'transfers') x where x ->> 'id' = 'TR-2')))), (public.app_rf_master() ->> 'version')::bigint, 'receiveTransfer') -> 'changes' -> 'transfers' -> 'upsert' -> 0 ->> 'remaining', '20', 'RB receives the second transfer');
select is((select (j ->> 'qtyDone')::numeric from jsonb_array_elements(public.app_bom_master() -> 'jobs') j where j ->> 'id' = 'JOB-S1-RB'), 0::numeric, 'receiving the extrusion transfer feeds nothing back either');
select is((public.app_bom_master() ->> 'version')::bigint, current_setting('test.bv')::bigint, 'and the BOM counter does not move');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.cu')::jsonb || '{"id":"CU-1","goodQty":275}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordCuring') $$, 'RF_INVALID_LOT', 'good + scrap cannot exceed the quantity put in the mold');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.cu')::jsonb || '{"id":"CU-1","sources":[{"type":"lot","id":"EX-1","lotId":"EX-1","qty":281}]}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordCuring') $$, 'RF_INVALID_LOT', 'more than what is left of the extrusion lot (300 - 20) cannot be taken');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.cu')::jsonb || '{"id":"CU-1","sources":[{"type":"lot","id":"EX-2","lotId":"EX-2","qty":10}],"goodQty":10,"scrapQty":0}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordCuring') $$, 'RF_INVALID_LOT', 'a lot on hold cannot be taken');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.cu')::jsonb || '{"id":"CU-1","moldId":"MD-NOPE"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordCuring') $$, 'RF_INVALID_LOT', 'an unknown mold is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.cu')::jsonb || '{"id":"CU-1","params":{"method":"oven","temp":200,"std":{"id":"STD-SF1","rev":1}}}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordCuring') $$, 'RF_INVALID_LOT', 'a missing parameter is refused');
select set_config('test.res', (public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.cu')::jsonb || '{"id":"CU-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordCuring'))::text, true);
select is((select x from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert') x where x ->> 'id' = 'CU-1') ->> 'qc', 'pass', 'curing parameters in spec: QC pass');
select is((select x from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert') x where x ->> 'id' = 'CU-1') ->> 'machine', 'แม่พิมพ์ 24 cavity', 'the machine is the mold name (not the client text)');
select is((select x from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert') x where x ->> 'id' = 'CU-1') ->> 'moldId', 'MD-1', 'the mold is recorded');
select is((select x ->> 'usageSinceClean' from jsonb_array_elements(public.app_rf_master() -> 'molds') x where x ->> 'id' = 'MD-1'), '12', 'the mold shots are 280 pieces / 24 cavities rounded up');
select is((select x ->> 'transferredQty' from jsonb_array_elements(public.app_rf_master() -> 'lots') x where x ->> 'id' = 'EX-1'), '300', 'the extrusion lot is used up (20 on the old note + 280 taken directly)');
select set_config('test.res', (public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.cu')::jsonb || '{"id":"CU-2","sources":[{"type":"transfer","id":"TR-2","lotId":"EX-1","qty":20}],"params":{"method":"oven","temp":215,"time":150,"std":{"id":"STD-SF1","rev":1}},"goodQty":18,"scrapQty":2}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordCuring'))::text, true);
select is((select x from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert') x where x ->> 'id' = 'CU-2') ->> 'qc', 'hold', 'a temperature out of spec puts the lot on hold');
select is((select x from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert') x where x ->> 'id' = 'CU-2') -> 'holdReasons' ->> 0, 'อุณหภูมิอบ 215 °C นอกสเปก 200±6', 'the reason names the parameter and the accepted range');
select is((select x ->> 'remaining' from jsonb_array_elements(public.app_rf_master() -> 'transfers') x where x ->> 'id' = 'TR-2'), '0', 'the old note is used up');
select is((select x ->> 'usageSinceClean' from jsonb_array_elements(public.app_rf_master() -> 'molds') x where x ->> 'id' = 'MD-1'), '13', 'one more shot for the 20 pieces');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.tr')::jsonb || '{"id":"TR-3","lotId":"CU-1","from":"curing","to":"finishing","uom":"pcs","qtySent":270}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createTransfer') $$, 'RF_TRANSFER_CLOSED', 'a cured lot gets no transfer note either: finishing takes it directly');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select is((select (j ->> 'qtyDone')::numeric from jsonb_array_elements(public.app_bom_master() -> 'jobs') j where j ->> 'id' = 'JOB-S1-RB'), 0::numeric, 'curing feeds nothing back: no piece has passed finishing yet');

-- 20261202010000: WO ที่ผูกงาน BOM ไม่สร้างกล่องและไม่ป้อนยอดให้งานแล้ว (คลังแท่งยาว SR ตรวจใน bom_sr_rod_store.test.sql) ข้อ 13 ตรวจกล่องของ WO ที่ขายเป็นสินค้า
-- จึงปลดการผูกของ WO-S1 ชั่วคราว (คืนในข้อ 15 ก่อนตรวจ rf_apply_feedback ตรง ๆ)
reset role;
update public.rf_orders set source_job_no = null where is_test and wo_no = 'WO-S1';
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;

-- 13. ตกแต่งและบรรจุ (สถานีที่ 4): กล่องและยอดผลิตเกิดที่เซิร์ฟเวอร์ ------------------------------------------
select set_config('test.fn', '{"id":"X","stage":"finishing","orderId":"WO-S1","uom":"m","shift":"E","grade":"A","sources":[{"type":"lot","id":"CU-1","lotId":"CU-1","qty":150}],"params":{"perBox":100},"goodQty":150,"scrapQty":0,"scrapReason":"","qc":"hold","countedToOrder":true,"boxes":9}', true);
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.fn')::jsonb || '{"id":"FN-1","params":{"perBox":0}}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordFinishing') $$, 'RF_INVALID_LOT', 'boxes of zero pieces are refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.fn')::jsonb || '{"id":"FN-1","scrapQty":10}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordFinishing') $$, 'RF_INVALID_LOT', 'passed + scrap cannot exceed what came in');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.fn')::jsonb || '{"id":"FN-1","qc":"maybe"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordFinishing') $$, 'RF_INVALID_LOT', 'an unknown QC result is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.fn')::jsonb || '{"id":"FN-1","sources":[{"type":"lot","id":"CU-1","lotId":"CU-1","qty":271}]}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordFinishing') $$, 'RF_INVALID_LOT', 'more than the good quantity of the cured lot cannot be taken');
select set_config('test.res', (public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.fn')::jsonb || '{"id":"FN-1"}'::jsonb)), 'fgBoxes', jsonb_build_object('upsert', jsonb_build_array('{"id":"BOX-FAKE-1","lotId":"FN-1","orderId":"WO-S1","recipeId":"RC-1","productCode":"P-1","qty":999,"uom":"m","grade":"A","status":"in_stock","createdAt":1}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordFinishing'))::text, true);
select is((select x from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert') x where x ->> 'id' = 'FN-1') ->> 'qc', 'hold', 'the finishing result that is not pass waits for QA');
select is((select x from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert') x where x ->> 'id' = 'FN-1') -> 'holdReasons' ->> 0, 'ผลตรวจตกแต่งไม่ผ่าน/รอตัดสิน', 'with the standard reason');
select is((select x from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert') x where x ->> 'id' = 'FN-1') ->> 'boxes', '2', '150 pieces at 100 per box make two boxes (the client value 9 is ignored)');
select is((select x from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert') x where x ->> 'id' = 'FN-1') ->> 'countedToOrder', 'false', 'a lot that is not passed is not counted (the client value is ignored)');
select is((select x ->> 'qty' from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'id' = 'BOX-1-001') || '/' || (select x ->> 'status' from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'id' = 'BOX-1-001'), '100/hold', 'the first box holds 100 pieces and is on hold');
select is((select x ->> 'qty' from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'id' = 'BOX-1-002'), '50', 'the last box holds the rest');
select is((select count(*)::integer from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') b where b ->> 'id' like 'BOX-FAKE%'), '0', 'the box that the client sent along is ignored (the server makes the boxes)');
select is((select x ->> 'producedQty' from jsonb_array_elements(public.app_rf_master() -> 'orders') x where x ->> 'id' = 'WO-S1'), '0', 'nothing is counted to the work order yet');
select is((select (j ->> 'qtyDone')::numeric from jsonb_array_elements(public.app_bom_master() -> 'jobs') j where j ->> 'id' = 'JOB-S1-RB'), 0::numeric, 'and the BOM job is not fed either (the lot waits for QA)');
select is((select x ->> 'transferredQty' from jsonb_array_elements(public.app_rf_master() -> 'lots') x where x ->> 'id' = 'CU-1'), '150', 'the cured lot has 120 left');
select is((select a ->> 'detail' from jsonb_array_elements(public.app_rf_audit()) a limit 1), 'fgBoxes +1, lots +1', 'the history counts the records of the call');
select public.app_sandbox_enter(current_setting('test.p_sbx_wh_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('fgBoxes', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"shipped"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'id' = 'BOX-1-001')))), (public.app_rf_master() ->> 'version')::bigint, 'shipBoxes') $$, 'RF_INVALID_TRANSITION', 'a box on hold cannot be shipped');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('fgBoxes', jsonb_build_object('upsert', jsonb_build_array('{"id":"BOX-NEW","lotId":"FN-1","orderId":"WO-S1","recipeId":"RC-1","productCode":"","qty":5,"uom":"m","grade":"A","status":"in_stock","createdAt":1}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'shipBoxes') $$, 'RF_INVALID_BOX', 'boxes cannot be created by a client');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select set_config('test.bvf', (public.app_bom_master() ->> 'version')::text, true);
select set_config('test.res', (public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.fn')::jsonb || '{"id":"FN-2","sources":[{"type":"lot","id":"CU-1","lotId":"CU-1","qty":100}],"params":{"perBox":50},"goodQty":100,"qc":"pass"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordFinishing'))::text, true);
select is((select x from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert') x where x ->> 'id' = 'FN-2') ->> 'qc', 'pass', 'a passed finishing lot is counted at once');
select is((select x from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'lots' -> 'upsert') x where x ->> 'id' = 'FN-2') ->> 'countedToOrder', 'true', 'and flagged as counted');
select is((select x ->> 'status' from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'id' = 'BOX-2-001') || '/' || (select x ->> 'qty' from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'id' = 'BOX-2-002'), 'pending_wh/50', 'the boxes wait for the WH receipt (20261207010000: no longer ready to ship at once)');
select is((select x ->> 'producedQty' from jsonb_array_elements(public.app_rf_master() -> 'orders') x where x ->> 'id' = 'WO-S1'), '100', 'the produced quantity of the work order is counted by the server');
select is((select x ->> 'status' from jsonb_array_elements(public.app_rf_master() -> 'orders') x where x ->> 'id' = 'WO-S1'), 'in_progress', '100 of 140: the work order keeps running');
select is((select (j ->> 'qtyDone')::numeric from jsonb_array_elements(public.app_bom_master() -> 'jobs') j where j ->> 'id' = 'JOB-S1-RB'), 0::numeric, 'a passed finishing lot of a work order for sale feeds no BOM job (WO-S1 is unlinked for the box checks)');
select is((select j ->> 'status' from jsonb_array_elements(public.app_bom_master() -> 'jobs') j where j ->> 'id' = 'JOB-S1-RB'), 'in_progress', 'below the plan the job stays in progress');
select is((select jsonb_array_length(j -> 'reports') from jsonb_array_elements(public.app_bom_master() -> 'jobs') j where j ->> 'id' = 'JOB-S1-RB'), 0, 'no report entry was appended');
select is((select count(*)::integer from jsonb_array_elements(public.app_bom_master() -> 'rodLots')), 0, 'and a work order for sale makes no rod lot of the SR store');
select is((public.app_bom_master() ->> 'version')::bigint, current_setting('test.bvf')::bigint, 'the BOM counter did not move');
select ok(not exists (select 1 from jsonb_array_elements(public.app_bom_audit()) a where a ->> 'action' = 'rubberflow:recordFinishing'), 'and the BOM history has no row for it');
select is(public.app_bom_master_since(current_setting('test.bvf')::bigint) -> 'changes' -> 'jobs' -> 'upsert', '[]'::jsonb, 'a BOM client sees no job change in the delta');
-- ปล่อยล็อตที่กัก = หัวหน้า QA เท่านั้น (20261221010000_qa_head_decisions.sql · qa_head_decisions.test.sql) · ผู้ช่วยผู้จัดการแผนก QA ไม่อยู่กลุ่มวางแผน (ปิด WO ไม่ได้เหมือนพนักงาน QA เดิม)
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_amgr_t')::uuid);
select set_config('test.v', (public.app_rf_master() ->> 'version')::text, true);
select set_config('test.res', (public.app_rf_save(jsonb_build_object('qcRecords', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.qc')::jsonb || '{"id":"QC-5","lotId":"FN-1","stage":"finishing"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'addQcRecord'))::text, true);
select is((select x ->> 'qc' from jsonb_array_elements(public.app_rf_master() -> 'lots') x where x ->> 'id' = 'FN-1') || '/' || (select x ->> 'countedToOrder' from jsonb_array_elements(public.app_rf_master() -> 'lots') x where x ->> 'id' = 'FN-1'), 'pass/true', 'QA passes the finishing lot: it is counted to the work order');
select is((select x ->> 'status' from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'id' = 'BOX-1-001'), 'pending_wh', 'its boxes wait for the WH receipt');
select is((select x ->> 'producedQty' from jsonb_array_elements(public.app_rf_master() -> 'orders') x where x ->> 'id' = 'WO-S1'), '250', '100 + 150 pieces are counted');
select is((select (j ->> 'qtyDone')::numeric from jsonb_array_elements(public.app_bom_master() -> 'jobs') j where j ->> 'id' = 'JOB-S1-RB'), 0::numeric, 'the QA pass of a lot of a work order for sale feeds no BOM job');
select is((select count(*)::integer from jsonb_array_elements(public.app_bom_master() -> 'rodLots')), 0, 'nor makes a rod lot');
select is((select x ->> 'status' from jsonb_array_elements(public.app_rf_master() -> 'orders') x where x ->> 'id' = 'WO-S1'), 'in_progress', 'a QA head outside the planner group cannot close the work order even though the target (140) is reached');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select set_config('test.res', (public.app_rf_save(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.fn')::jsonb || '{"id":"FN-3","sources":[{"type":"lot","id":"CU-1","lotId":"CU-1","qty":20}],"goodQty":20,"qc":"pass"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'recordFinishing'))::text, true);
select is((select x ->> 'producedQty' from jsonb_array_elements(public.app_rf_master() -> 'orders') x where x ->> 'id' = 'WO-S1'), '270', 'the last 20 pieces are counted');
select is((select (j ->> 'qtyDone')::numeric from jsonb_array_elements(public.app_bom_master() -> 'jobs') j where j ->> 'id' = 'JOB-S1-RB'), 0::numeric, 'the last finishing lot feeds nothing either');
select is((select j ->> 'status' from jsonb_array_elements(public.app_bom_master() -> 'jobs') j where j ->> 'id' = 'JOB-S1-RB'), 'in_progress', 'the job is not done yet');
select is((select x ->> 'status' from jsonb_array_elements(public.app_rf_master() -> 'orders') x where x ->> 'id' = 'WO-S1'), 'completed', 'a finishing recorded by an RB member closes the work order when the target is reached');
select ok((select x ->> 'completedAt' from jsonb_array_elements(public.app_rf_master() -> 'orders') x where x ->> 'id' = 'WO-S1') is not null, 'with the completion time set by the server');
select is((select x ->> 'transferredQty' from jsonb_array_elements(public.app_rf_master() -> 'lots') x where x ->> 'id' = 'CU-1'), '270', 'the cured lot is used up');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('fgBoxes', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"shipped"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'id' = 'BOX-2-001')))), (public.app_rf_master() ->> 'version')::bigint, 'shipBoxes') $$, 'RF_FORBIDDEN', 'an RB member cannot ship boxes');
select public.app_sandbox_enter(current_setting('test.p_sbx_sr_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('fgBoxes', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"shipped"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'id' = 'BOX-2-001')))), (public.app_rf_master() ->> 'version')::bigint, 'shipBoxes') $$, 'RF_FORBIDDEN', 'SR staff cannot ship boxes');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('fgBoxes', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"shipped"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'id' = 'BOX-2-001')))), (public.app_rf_master() ->> 'version')::bigint, 'shipBoxes') $$, 'RF_FORBIDDEN', 'QA staff cannot ship boxes');
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('fgBoxes', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"shipped"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'id' = 'BOX-2-001')))), (public.app_rf_master() ->> 'version')::bigint, 'shipBoxes') $$, 'RF_FORBIDDEN', 'ST staff cannot ship boxes');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select set_config('test.v', (public.app_rf_master() ->> 'version')::text, true);
select is(public.app_rf_save(jsonb_build_object('fgBoxes', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"hold"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'id' = 'BOX-2-001')))), (public.app_rf_master() ->> 'version')::bigint, 'shipBoxes') ->> 'version', current_setting('test.v'), 'a box status other than shipped that a client sends is ignored');
select public.app_sandbox_enter(current_setting('test.p_sbx_wh_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('fgBoxes', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"shipped"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'id' = 'BOX-2-001')))), (public.app_rf_master() ->> 'version')::bigint, 'shipBoxes') $$, 'RF_INVALID_TRANSITION', 'a box waiting for the WH receipt cannot be shipped');
select is(public.app_rf_save(jsonb_build_object('fgBoxes', jsonb_build_object('upsert', (select jsonb_agg(x || '{"status":"in_stock"}'::jsonb) from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'lotId' = 'FN-2'))), (public.app_rf_master() ->> 'version')::bigint, 'receiveBoxes') -> 'changes' -> 'fgBoxes' -> 'upsert' -> 0 ->> 'status', 'in_stock', 'WH receives the lot (both boxes)');
select set_config('test.res', (public.app_rf_save(jsonb_build_object('fgBoxes', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"shipped"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'id' = 'BOX-2-001')))), (public.app_rf_master() ->> 'version')::bigint, 'shipBoxes'))::text, true);
select is(current_setting('test.res')::jsonb -> 'changes' -> 'fgBoxes' -> 'upsert' -> 0 ->> 'status', 'shipped', 'WH ships a box');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'fgBoxes' -> 'upsert' -> 0 ->> 'shippedBy', current_setting('test.n_sbx_wh_staff'), 'the shipper is the persona');
select set_config('test.v', (public.app_rf_master() ->> 'version')::text, true);
select is(public.app_rf_save(jsonb_build_object('fgBoxes', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"shipped"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'id' = 'BOX-2-001')))), (public.app_rf_master() ->> 'version')::bigint, 'shipBoxes') ->> 'version', current_setting('test.v'), 'shipping a shipped box again writes nothing');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select is(public.app_rf_save(jsonb_build_object('qcRecords', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.qc')::jsonb || '{"id":"QC-6","lotId":"FN-2","stage":"finishing","tests":[{"key":"hardness","value":80,"pass":true}],"result":"hold"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'addQcRecord') -> 'changes' -> 'qcRecords' -> 'upsert' -> 0 ->> 'result', 'hold', 'QA puts the finishing lot on hold');
select is((select x ->> 'status' from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'id' = 'BOX-2-002') || '/' || (select x ->> 'status' from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'id' = 'BOX-2-001'), 'hold/shipped', 'the unshipped box goes on hold; the shipped box stays shipped');
select is((select x ->> 'producedQty' from jsonb_array_elements(public.app_rf_master() -> 'orders') x where x ->> 'id' = 'WO-S1'), '270', 'a lot that is already counted is not counted again');
select is((select (j ->> 'qtyDone')::numeric from jsonb_array_elements(public.app_bom_master() -> 'jobs') j where j ->> 'id' = 'JOB-S1-RB'), 0::numeric, 'and the BOM job is not fed for a lot that is already counted');
select public.app_sandbox_enter(current_setting('test.p_sbx_wh_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('fgBoxes', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"shipped"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'id' = 'BOX-2-002')))), (public.app_rf_master() ->> 'version')::bigint, 'shipBoxes') $$, 'RF_INVALID_TRANSITION', 'even WH cannot ship a box on hold');
-- ปล่อยล็อตที่กัก = หัวหน้า QA เท่านั้น (20261221010000_qa_head_decisions.sql · qa_head_decisions.test.sql)
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_mgr')::uuid);
select public.app_rf_save(jsonb_build_object('qcRecords', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.qc')::jsonb || '{"id":"QC-7","lotId":"FN-2","stage":"finishing"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'addQcRecord');
select is((select (j ->> 'qtyDone')::numeric from jsonb_array_elements(public.app_bom_master() -> 'jobs') j where j ->> 'id' = 'JOB-S1-RB'), 0::numeric, 'a later pass of an already counted lot feeds nothing');
select is((select x ->> 'status' from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'id' = 'BOX-2-002'), 'in_stock', 'QA releases the lot: the received box is back in stock');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('fgBoxes', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"shipped"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'id' = 'BOX-2-002')))), (public.app_rf_master() ->> 'version')::bigint, 'shipBoxes') $$, 'RF_FORBIDDEN', 'a planner no longer ships boxes (20261207010000: WH or admin only)');
select public.app_sandbox_enter(current_setting('test.p_sbx_wh_staff')::uuid);
select is(public.app_rf_save(jsonb_build_object('fgBoxes', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"shipped"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'id' = 'BOX-2-002')))), (public.app_rf_master() ->> 'version')::bigint, 'shipBoxes') -> 'changes' -> 'fgBoxes' -> 'upsert' -> 0 ->> 'status', 'shipped', 'WH ships the released box');

-- 14. NCR: QA เปิด/ปิด · สมาชิก RB กรอก corrective / preventive ได้ --------------------------------------------
select set_config('test.ncr', '{"id":"X","title":"ความหนาเกินสเปก","stage":"extrusion","lotId":"EX-1","severity":"major","defectQty":120,"whys":["ความหนาเกิน","","ลากช้า"],"containment":"กักกันล็อต","corrective":"","preventive":"","owner":"ใครก็ได้","status":"open","createdAt":1,"createdBy":"x"}', true);
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('ncrs', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ncr')::jsonb || '{"id":"NCR-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createNcr') $$, 'RF_FORBIDDEN', 'an RB member cannot open an NCR');
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('ncrs', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ncr')::jsonb || '{"id":"NCR-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createNcr') $$, 'RF_FORBIDDEN', 'ST staff cannot open an NCR');
select public.app_sandbox_enter(current_setting('test.p_sbx_wh_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('ncrs', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ncr')::jsonb || '{"id":"NCR-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createNcr') $$, 'RF_FORBIDDEN', 'WH staff cannot open an NCR');
select public.app_sandbox_enter(current_setting('test.p_sbx_sr_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('ncrs', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ncr')::jsonb || '{"id":"NCR-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createNcr') $$, 'RF_FORBIDDEN', 'SR staff cannot open an NCR');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('ncrs', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ncr')::jsonb || '{"id":"NCR-1","severity":"fatal"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createNcr') $$, 'RF_INVALID_NCR', 'an unknown severity is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('ncrs', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ncr')::jsonb || '{"id":"NCR-1","lotId":"bad lot"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createNcr') $$, 'RF_INVALID_NCR', 'a lot number with a space is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('ncrs', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ncr')::jsonb || '{"id":"NCR-1","title":" "}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createNcr') $$, 'RF_INVALID_NCR', 'a blank title is refused');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('ncrs', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ncr')::jsonb || '{"id":"NCR-1","status":"closed"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createNcr') $$, 'RF_INVALID_TRANSITION', 'an NCR starts open');
select is((select x ->> 'qc' from jsonb_array_elements(public.app_rf_master() -> 'lots') x where x ->> 'id' = 'EX-1'), 'pass', 'the extrusion lot still passes before the NCR');
select set_config('test.res', (public.app_rf_save(jsonb_build_object('ncrs', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ncr')::jsonb || '{"id":"NCR-1"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createNcr'))::text, true);
select is(jsonb_array_length(current_setting('test.res')::jsonb -> 'changes' -> 'ncrs' -> 'upsert' -> 0 -> 'whys'), '2', 'blank why lines are dropped');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'ncrs' -> 'upsert' -> 0 ->> 'createdBy', current_setting('test.n_sbx_qa_staff'), 'the opener is the persona');
select is((select x ->> 'qc' from jsonb_array_elements(public.app_rf_master() -> 'lots') x where x ->> 'id' = 'EX-1'), 'hold', 'opening an NCR puts the passing lot on hold');
select is((select x ->> 'holdReasons' from jsonb_array_elements(public.app_rf_master() -> 'lots') x where x ->> 'id' = 'EX-1')::jsonb ->> 0, 'เปิด NCR-1', 'with the NCR number as the reason');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select set_config('test.rbcopy', ((select x from jsonb_array_elements(public.app_rf_master() -> 'ncrs') x where x ->> 'id' = 'NCR-1'))::text, true);
select set_config('test.rbbase', (public.app_rf_master() ->> 'version')::text, true);
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select public.app_rf_save(jsonb_build_object('ncrs', jsonb_build_object('upsert', jsonb_build_array((select x || '{"whys":["ความหนาเกิน","ลากช้า","เซนเซอร์เพี้ยน"]}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'ncrs') x where x ->> 'id' = 'NCR-1')))), (public.app_rf_master() ->> 'version')::bigint, 'updateNcr');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('ncrs', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.rbcopy')::jsonb || '{"corrective":"สอบเทียบเซนเซอร์"}'::jsonb))), current_setting('test.rbbase')::bigint, 'updateNcr') $$, 'RF_STALE', 'a stale copy of an NCR is stale (QA edited the why lines after the base version)');
select is(public.app_rf_save(jsonb_build_object('ncrs', jsonb_build_object('upsert', jsonb_build_array((select x || '{"corrective":"สอบเทียบเซนเซอร์"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'ncrs') x where x ->> 'id' = 'NCR-1')))), (public.app_rf_master() ->> 'version')::bigint, 'updateNcr') -> 'changes' -> 'ncrs' -> 'upsert' -> 0 ->> 'corrective', 'สอบเทียบเซนเซอร์', 'an RB member fills the corrective action');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('ncrs', jsonb_build_object('upsert', jsonb_build_array((select x || '{"title":"แก้หัวข้อ"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'ncrs') x where x ->> 'id' = 'NCR-1')))), (public.app_rf_master() ->> 'version')::bigint, 'updateNcr') $$, 'RF_FORBIDDEN', 'an RB member cannot change the title');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('ncrs', jsonb_build_object('upsert', jsonb_build_array((select x || '{"corrective":"x","owner":"คนอื่น"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'ncrs') x where x ->> 'id' = 'NCR-1')))), (public.app_rf_master() ->> 'version')::bigint, 'updateNcr') $$, 'RF_FORBIDDEN', 'an RB member cannot change the owner together with a field it may fill');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('ncrs', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"closed","preventive":"x"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'ncrs') x where x ->> 'id' = 'NCR-1')))), (public.app_rf_master() ->> 'version')::bigint, 'closeNcr') $$, 'RF_FORBIDDEN', 'an RB member cannot close an NCR');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('ncrs', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"closed","verification":"ตรวจแล้ว"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'ncrs') x where x ->> 'id' = 'NCR-1')))), (public.app_rf_master() ->> 'version')::bigint, 'closeNcr') $$, 'RF_INVALID_NCR', 'an NCR cannot be closed without a preventive action');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select is(public.app_rf_save(jsonb_build_object('ncrs', jsonb_build_object('upsert', jsonb_build_array((select x || '{"preventive":"เพิ่มรอบสอบเทียบใน PM"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'ncrs') x where x ->> 'id' = 'NCR-1')))), (public.app_rf_master() ->> 'version')::bigint, 'updateNcr') -> 'changes' -> 'ncrs' -> 'upsert' -> 0 ->> 'preventive', 'เพิ่มรอบสอบเทียบใน PM', 'an RB member fills the preventive action');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select set_config('test.res', (public.app_rf_save(jsonb_build_object('ncrs', jsonb_build_object('upsert', jsonb_build_array((select x || '{"status":"closed","verification":"ตรวจ 5 ล็อตถัดไปผ่าน"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'ncrs') x where x ->> 'id' = 'NCR-1')))), (public.app_rf_master() ->> 'version')::bigint, 'closeNcr'))::text, true);
select is(current_setting('test.res')::jsonb -> 'changes' -> 'ncrs' -> 'upsert' -> 0 ->> 'status', 'closed', 'QA closes the NCR');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'ncrs' -> 'upsert' -> 0 ->> 'closedBy', current_setting('test.n_sbx_qa_staff'), 'the closer is the persona');
select ok(current_setting('test.res')::jsonb -> 'changes' -> 'ncrs' -> 'upsert' -> 0 ? 'closedAt', 'the close time is set by the server');
select is(current_setting('test.res')::jsonb -> 'changes' -> 'ncrs' -> 'upsert' -> 0 ->> 'verification', 'ตรวจ 5 ล็อตถัดไปผ่าน', 'the verification is kept');
select throws_ok($$ select public.app_rf_save(jsonb_build_object('ncrs', jsonb_build_object('upsert', jsonb_build_array((select x || '{"title":"แก้ทีหลัง"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'ncrs') x where x ->> 'id' = 'NCR-1')))), (public.app_rf_master() ->> 'version')::bigint, 'updateNcr') $$, 'RF_INVALID_TRANSITION', 'a closed NCR cannot be edited');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_rf_save(jsonb_build_object('ncrs', jsonb_build_object('upsert', jsonb_build_array((select x || '{"corrective":"แก้ทีหลัง"}'::jsonb from jsonb_array_elements(public.app_rf_master() -> 'ncrs') x where x ->> 'id' = 'NCR-1')))), (public.app_rf_master() ->> 'version')::bigint, 'updateNcr') $$, 'RF_INVALID_TRANSITION', 'nor can an RB member fill a closed NCR');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select is(public.app_rf_save(jsonb_build_object('ncrs', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ncr')::jsonb || '{"id":"NCR-2","lotId":"FN-3"}'::jsonb))), (public.app_rf_master() ->> 'version')::bigint, 'createNcr') -> 'changes' -> 'ncrs' -> 'upsert' -> 0 ->> 'id', 'NCR-2', 'a planner opens an NCR too');

-- 15. กฎป้อนกลับ BOM ตรวจตรงที่ฟังก์ชัน (ปรับสถานะงานด้วย superuser เพื่อสร้างสถานการณ์) ----------------------------------
reset role;
-- คืนการผูกของ WO-S1 ที่ปลดไว้ก่อนข้อ 13
update public.rf_orders set source_job_no = 'JOB-S1-RB' where is_test and wo_no = 'WO-S1';
update public.bom_jobs set status = 'done', done_at = now() where is_test and job_no = 'JOB-S1-RB';
select is(private.rf_apply_feedback('x', (select l from public.rf_lots l where l.is_test and l.lot_no = 'FN-2'), (select o from public.rf_orders o where o.is_test and o.wo_no = 'WO-S1')) ->> 'jobs', '0', 'a job that is done takes no more feedback');
update public.bom_jobs set status = 'in_progress', qty_done = 0, done_at = null where is_test and job_no = 'JOB-S1-RB';
select is(private.rf_apply_feedback('x', (select l from public.rf_lots l where l.is_test and l.lot_no = 'CU-1'), (select o from public.rf_orders o where o.is_test and o.wo_no = 'WO-S1')) ->> 'jobs', '0', 'a lot of an earlier station feeds nothing: only the pieces that pass the last station count');
select is(private.rf_apply_feedback('x', (select l from public.rf_lots l where l.is_test and l.lot_no = 'MX-1'), (select o from public.rf_orders o where o.is_test and o.wo_no = 'WO-S1')) ->> 'jobs', '0', 'a mixing lot (kg of compound) feeds nothing');
select is((select qty_done from public.bom_jobs where is_test and job_no = 'JOB-S1-RB'), 0::numeric, 'and the job total is untouched');
select is(private.rf_apply_feedback('x', (select l from public.rf_lots l where l.is_test and l.lot_no = 'FN-2'), (select o from public.rf_orders o where o.is_test and o.wo_no = 'WO-S1')) ->> 'jobs', '1', 'a finishing lot feeds the job');
select is((select qty_done from public.bom_jobs where is_test and job_no = 'JOB-S1-RB'), 100::numeric, 'with its good quantity in the unit of the work order (no kg conversion)');
select is(private.rf_apply_feedback('x', (select l from public.rf_lots l where l.is_test and l.lot_no = 'FN-2'), (select o from public.rf_orders o where o.is_test and o.wo_no = 'WO-S2')) ->> 'jobs', '0', 'a work order that is not linked to a job feeds nothing');
update public.bom_jobs set external_ref = jsonb_build_object('system', 'rubberflow', 'woId', 'WO-OTHER', 'kg', 0) where is_test and job_no = 'JOB-S1-RB';
select is(private.rf_apply_feedback('x', (select l from public.rf_lots l where l.is_test and l.lot_no = 'FN-2'), (select o from public.rf_orders o where o.is_test and o.wo_no = 'WO-S1')) ->> 'jobs', '0', 'a job linked to another work order takes nothing');
update public.bom_jobs set external_ref = jsonb_build_object('system', 'rubberflow', 'woId', 'WO-S1', 'kg', 0) where is_test and job_no = 'JOB-S1-RB';
update public.bom_orders set status = 'completed' where is_test and id = (select order_pk from public.bom_jobs where is_test and job_no = 'JOB-S1-RB');
select is(private.rf_apply_feedback('x', (select l from public.rf_lots l where l.is_test and l.lot_no = 'FN-2'), (select o from public.rf_orders o where o.is_test and o.wo_no = 'WO-S1')) ->> 'jobs', '0', 'a job of a completed PI takes nothing');
update public.bom_orders set status = 'released' where is_test and id = (select order_pk from public.bom_jobs where is_test and job_no = 'JOB-S1-RB');
select is(private.rf_apply_feedback('x', (select l from public.rf_lots l where l.is_test and l.lot_no = 'FN-2'), (select o from public.rf_orders o where o.is_test and o.wo_no = 'WO-S1')) ->> 'jobs', '1', 'a job of a released PI takes the feedback and the PI starts');
select is((select status from public.bom_orders where is_test and id = (select order_pk from public.bom_jobs where is_test and job_no = 'JOB-S1-RB')), 'in_progress', 'released -> in_progress');
update public.bom_jobs set qty_done = 900 where is_test and job_no = 'JOB-S1-RB';
select is(private.rf_apply_feedback('x', (select l from public.rf_lots l where l.is_test and l.lot_no = 'FN-1'), (select o from public.rf_orders o where o.is_test and o.wo_no = 'WO-S1')) ->> 'jobs', '1', 'the last pieces reach the plan');
select is((select status from public.bom_jobs where is_test and job_no = 'JOB-S1-RB'), 'done', 'reaching the plan finishes the job');
select ok((select done_at is not null from public.bom_jobs where is_test and job_no = 'JOB-S1-RB'), 'with the finish time set by the server');
update public.bom_jobs set status = 'in_progress', done_at = null where is_test and job_no = 'JOB-S1-RB';
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;

-- 16. audit และ delta ------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select ok(exists (select 1 from jsonb_array_elements(public.app_rf_audit()) a where a ->> 'action' = 'receiveTransfer' and a ->> 'detail' = 'transfers +1' and a ->> 'user' = current_setting('test.n_sbx_rb_staff')), 'the history records a receipt by its action name and the persona');
select ok(exists (select 1 from jsonb_array_elements(public.app_rf_audit()) a where a ->> 'action' = 'createRequisition' and a ->> 'detail' = 'requisitions +1'), 'and a requisition');
select ok(exists (select 1 from jsonb_array_elements(public.app_rf_audit()) a where a ->> 'action' = 'weighLine' and a ->> 'detail' = 'requisitions +1'), 'and a weighing');
select ok(exists (select 1 from jsonb_array_elements(public.app_rf_audit()) a where a ->> 'action' = 'issueRequisition' and a ->> 'detail' = 'requisitions +1'), 'and an issue of a whole old requisition');
select is((select count(*) from jsonb_array_elements(public.app_bom_audit()) a where a ->> 'action' = 'rubberflow:receiveTransfer'), 0::bigint, 'no receipt writes a BOM history row');
select is((select count(*) from jsonb_array_elements(public.app_bom_audit()) a where a ->> 'action' = 'rubberflow:recordFinishing'), 0::bigint, 'no finishing save of the unlinked work order wrote a BOM history row');
select is((select count(*) from jsonb_array_elements(public.app_bom_audit()) a where a ->> 'action' = 'rubberflow:addQcRecord'), 0::bigint, 'nor did the QA pass of FN-1');
select is(public.app_rf_master_since(0) -> 'changes', (select jsonb_object_agg(l, jsonb_build_object('upsert', public.app_rf_master() -> l, 'delete', '[]'::jsonb)) from unnest(array['materials','recipes','orders','molds','materialLots','requisitions','lots','transfers','fgBoxes','qcRecords','ncrs','purchaseOrders','chemDocs','cureSpecs','standards','standardTols']) l), 'the delta from version 0 equals the snapshot for all sixteen lists');
select set_config('test.vb', (public.app_rf_master() ->> 'version')::text, true);
select set_config('test.res', public.app_rf_save(jsonb_build_object('molds', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mold')::jsonb || '{"id":"DIE-9","name":"หัวดายใหม่"}'::jsonb))), current_setting('test.vb')::bigint, 'saveMold')::text, true);
select is(current_setting('test.res')::jsonb -> 'changes', public.app_rf_master_since(current_setting('test.vb')::bigint) -> 'changes', 'the reply to a save equals the delta RPC from the same base');

-- 17. แยกโหมด และล้างข้อมูลทดสอบ ----------------------------------------------------------------------
reset role;
select ok((select bool_and(changed_version > 0) from public.rf_lots where is_test) and (select bool_and(changed_version > 0) from public.rf_transfers where is_test)
  and (select bool_and(changed_version > 0) from public.rf_fg_boxes where is_test) and (select bool_and(changed_version > 0) from public.rf_requisitions where is_test), 'every test row is stamped with the version that changed it');
select is((select count(*) from public.rf_material_lots where not is_test) + (select count(*) from public.rf_molds where not is_test), 2::bigint, 'the real stock lot and mold are untouched');
select ok((select count(*) from public.rf_lots where is_test) = 9 and (select count(*) from public.rf_fg_boxes where is_test) = 5 and (select count(*) from public.rf_transfers where is_test) = 3, 'the chain made nine lots, five boxes and three transfers (all of them old notes)');
select is((select max(changed_version) from public.rf_transfers where is_test) <= (select version from public.rf_master_state where is_test), true, 'no row is newer than the counter');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"8f100000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select set_config('test.pre_version', public.app_rf_master() ->> 'version', true);
select set_config('test.pre_bom_version', public.app_bom_master() ->> 'version', true);
select set_config('test.purge', public.app_sandbox_purge_rf()::text, true);
select ok((current_setting('test.purge')::jsonb ->> 'deleted')::integer > 40, 'the purge reports the many rows it deleted');
select is(public.app_rf_master() - 'epoch', (select jsonb_build_object('version', current_setting('test.pre_version')::bigint) || jsonb_object_agg(l, '[]'::jsonb) from unnest(array['materials','recipes','orders','molds','materialLots','requisitions','lots','transfers','fgBoxes','qcRecords','ncrs','purchaseOrders','chemDocs','cureSpecs','standards','standardTols']) l), 'every list is empty again and the counter keeps its value');
select is(public.app_bom_master() ->> 'version', current_setting('test.pre_bom_version'), 'the purge did not touch BOM');
reset role;
select is((select count(*) from public.rf_molds where is_test) + (select count(*) from public.rf_material_lots where is_test) + (select count(*) from public.rf_requisitions where is_test)
  + (select count(*) from public.rf_lots where is_test) + (select count(*) from public.rf_transfers where is_test) + (select count(*) from public.rf_fg_boxes where is_test)
  + (select count(*) from public.rf_qc_records where is_test) + (select count(*) from public.rf_ncrs where is_test), 0::bigint, 'no test row is left in any new table');
select is((select count(*) from public.rf_material_lots where not is_test) + (select count(*) from public.rf_molds where not is_test), 2::bigint, 'the real stock lot and mold survive the purge');

select * from finish();
rollback;
