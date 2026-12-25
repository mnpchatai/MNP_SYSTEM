-- RubberFlow batch 1: หัวหน้า RB แก้ไข / ยกเลิกล็อต ใบส่งมอบ และใบเบิก (20270113010000_rf_corrections.sql)
-- ตรวจทั้งอนุญาตและปฏิเสธ: โครงสร้าง (คอลัมน์ / check / ฟังก์ชัน / สิทธิ์) · ด่านหัวหน้า RB (พนักงาน RB / ฝ่ายวางแผน / หัวหน้า QA = RF_FORBIDDEN)
-- · เครื่องหมายและเหตุผล (RF_INVALID_CORRECTION) · ปลายทางที่ใช้อยู่ (RF_USED_DOWNSTREAM <kind>:<เลข>) · ต่ำกว่าที่ใช้ไป (RF_BELOW_USED)
-- · ยอดคืนตรง (remaining / transferredQty / rb_kg / สถานะใบเบิก / ตัวนับแม่พิมพ์ / producedQty / ล็อตยางเส้นยาว / กล่อง)
-- · รายการที่ยกเลิกถูกตัดออก (ส่งต่อ / ตรวจ QC / รับ / นับ batch) · สำเนาชุดอื่นเขียนอะไรไม่ได้ · มิติการฉีดตามสเปกของสูตร (Part B) · audit
-- (authenticated อ่านตาราง rf_* / bom_* ตรงไม่ได้ จึงอ่านตารางและแก้ข้อมูลตั้งต้นด้วย reset role เสมอ)
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ ------------------------------------------------------------------------------------------------------
select is((select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ', ' order by a.attname)
           from pg_attribute a where a.attrelid = 'public.rf_lots'::regclass and a.attname in ('corrections', 'cancelled_at', 'cancelled_by', 'cancel_reason') and not a.attisdropped),
  'cancel_reason:text:false, cancelled_at:timestamp with time zone:false, cancelled_by:uuid:false, corrections:jsonb:true',
  'a lot keeps its corrections and an optional cancel mark');
select is((select string_agg(a.attname, ', ' order by a.attname)
           from pg_attribute a where a.attrelid = 'public.rf_transfers'::regclass and a.attname in ('corrections', 'cancelled_at', 'cancelled_by', 'cancel_reason') and not a.attisdropped),
  'cancel_reason, cancelled_at, cancelled_by, corrections', 'a transfer keeps its corrections and an optional cancel mark');
select is((select string_agg(a.attname, ', ' order by a.attname)
           from pg_attribute a where a.attrelid = 'public.rf_requisitions'::regclass and a.attname in ('corrections', 'cancelled_at', 'cancelled_by', 'cancel_reason') and not a.attisdropped),
  'cancel_reason, cancelled_at, cancelled_by', 'a requisition has a cancel mark (no corrections)');
select ok(pg_get_constraintdef((select c.oid from pg_constraint c where c.conrelid = 'public.rf_transfers'::regclass and c.conname = 'rf_transfers_status_check')) like '%cancelled%'
      and pg_get_constraintdef((select c.oid from pg_constraint c where c.conrelid = 'public.rf_requisitions'::regclass and c.conname = 'rf_requisitions_status_check')) like '%cancelled%'
      and pg_get_constraintdef((select c.oid from pg_constraint c where c.conrelid = 'public.rf_fg_boxes'::regclass and c.conname = 'rf_fg_boxes_status_check')) like '%cancelled%'
      and pg_get_constraintdef((select c.oid from pg_constraint c where c.conrelid = 'public.bom_rod_lots'::regclass and c.conname = 'bom_rod_lots_status_check')) like '%cancelled%',
  'transfers, requisitions, boxes and rod lots may be cancelled');
select ok(exists (select 1 from pg_constraint c where c.conrelid = 'public.rf_lots'::regclass and c.conname = 'rf_lots_cancel_check')
      and exists (select 1 from pg_constraint c where c.conrelid = 'public.rf_lots'::regclass and c.conname = 'rf_lots_corrections_check')
      and exists (select 1 from pg_constraint c where c.conrelid = 'public.rf_transfers'::regclass and c.conname = 'rf_transfers_cancel_check')
      and exists (select 1 from pg_constraint c where c.conrelid = 'public.rf_requisitions'::regclass and c.conname = 'rf_requisitions_cancel_check')
      and exists (select 1 from pg_constraint c where c.conrelid = 'public.bom_rod_lots'::regclass and c.conname = 'bom_rod_lots_state_check'),
  'the cancel and correction checks exist and the rod lot state check is kept');
select ok(array['correctLot', 'cancelLot', 'correctTransfer', 'cancelTransfer', 'cancelRequisition', 'recordFinishing', 'returnRequisition', 'receiveBoxes'] <@ private.rf_client_actions(),
  'the five correction actions are on the RubberFlow whitelist and the earlier actions stay');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
           where p.oid in ('private.rf_lot_values(text,jsonb,numeric,numeric,numeric,public.rf_requisitions,public.rf_orders,boolean)'::regprocedure,
                           'private.rf_finishing_used(public.rf_lots,public.rf_orders)'::regprocedure,
                           'private.rf_rod_follow(public.rf_lots,public.rf_orders)'::regprocedure,
                           'private.rf_recut_boxes(public.rf_lots,public.rf_orders,numeric,integer)'::regprocedure,
                           'private.rf_correct_lot(public.employees,text,text,jsonb,bigint,bigint)'::regprocedure,
                           'private.rf_correct_transfer(public.employees,text,text,jsonb,bigint,bigint)'::regprocedure,
                           'private.rf_cancel_requisition(public.employees,text,jsonb,bigint,bigint)'::regprocedure,
                           'private.rf_save_lots(public.employees,text,boolean,boolean,text,jsonb,bigint,bigint)'::regprocedure,
                           'private.rf_save_transfers(public.employees,boolean,boolean,jsonb,bigint,bigint)'::regprocedure,
                           'private.rf_save_qc(public.employees,boolean,boolean,jsonb,bigint,bigint)'::regprocedure,
                           'private.rf_records(bigint)'::regprocedure, 'public.app_rf_save(jsonb,bigint,text,jsonb,text)'::regprocedure,
                           'public.app_rf_cost_data()'::regprocedure)),
  'the new and replaced functions are security definer with an empty search_path');
select ok((select p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = 'private.rf_check_markers(jsonb,text)'::regprocedure),
  'the marker check has an empty search_path');
select ok(not exists (
    select 1 from pg_proc p
    where p.pronamespace = 'private'::regnamespace
      and p.proname in ('rf_lot_values', 'rf_finishing_used', 'rf_rod_follow', 'rf_recut_boxes', 'rf_check_markers', 'rf_correct_lot', 'rf_correct_transfer',
                        'rf_cancel_requisition', 'rf_save_lots', 'rf_save_transfers', 'rf_save_requisitions', 'rf_return_requisitions', 'rf_save_qc',
                        'rf_save_boxes', 'rf_records', 'rf_client_actions')
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))),
  'clients cannot call the new helpers or the replaced writers directly');
select ok(position('rf_apply_feedback' in pg_get_functiondef('private.rf_save_transfers(public.employees,boolean,boolean,jsonb,bigint,bigint)'::regprocedure)) = 0
      and position('rf_apply_feedback' in pg_get_functiondef('private.rf_save_lots(public.employees,text,boolean,boolean,text,jsonb,bigint,bigint)'::regprocedure)) > 0
      and position('private.rf_lot_values' in pg_get_functiondef('private.rf_save_lots(public.employees,text,boolean,boolean,text,jsonb,bigint,bigint)'::regprocedure)) > 0
      and position('private.rf_lot_values' in pg_get_functiondef('private.rf_correct_lot(public.employees,text,text,jsonb,bigint,bigint)'::regprocedure)) > 0,
  'creation and correction share one per-stage check; the transfer writer still writes no BOM feedback');

-- 2. บัญชีทดสอบและตัวช่วย ----------------------------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values ('8f130000-0000-0000-0000-000000000001', 'rfcorr-admin@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8f130000-0000-0000-0000-000000000101', 'RFCORR-ADMIN', 'Rfcorr', 'Admin', 'rfcorr-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8f130000-0000-0000-0000-000000000001');
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select count(set_config('test.n_' || lower(replace(employee_no, '-', '_')), first_name || ' ' || last_name, true)) from public.employees where is_test;
select ok((select private.rf_is_rb_head(e) from public.employees e where e.employee_no = 'SBX-RB-MGR')
      and (select not private.rf_is_rb_head(e) from public.employees e where e.employee_no = 'SBX-RB-STAFF')
      and (select not private.rf_is_rb_head(e) and private.bom_can_edit(e) from public.employees e where e.employee_no = 'SBX-PP-STAFF')
      and (select not private.rf_is_rb_head(e) and private.qa_head(e) from public.employees e where e.employee_no = 'SBX-QA-MGR'),
  'the RB manager is an RB head; RB staff, the PP planner and the QA head are not');
select set_config('test.now_ms', (extract(epoch from now()) * 1000)::bigint::text, true);

create schema rc_t;
grant usage on schema rc_t to authenticated;
create function rc_t.rver() returns bigint language sql stable as $$ select (public.app_rf_master() ->> 'version')::bigint $$;
create function rc_t.bver() returns bigint language sql stable as $$ select (public.app_bom_master() ->> 'version')::bigint $$;
create function rc_t.rf(p_changes jsonb, p_action text, p_base bigint default null) returns jsonb language sql volatile as $$
  select public.app_rf_save(p_changes, coalesce(p_base, rc_t.rver()), p_action)
$$;
create function rc_t.save(p_changes jsonb, p_action text) returns jsonb language sql volatile as $$
  select public.app_bom_save_master(p_changes, rc_t.bver(), p_action)
$$;
create function rc_t.rec(p_list text, p_id text) returns jsonb language sql stable as $$
  select x from jsonb_array_elements(public.app_rf_master() -> p_list) x where x ->> 'id' = p_id
$$;
create function rc_t.lot(p_id text) returns jsonb language sql stable as $$ select rc_t.rec('lots', p_id) $$;
create function rc_t.tr(p_id text) returns jsonb language sql stable as $$ select rc_t.rec('transfers', p_id) $$;
create function rc_t.req(p_id text) returns jsonb language sql stable as $$ select rc_t.rec('requisitions', p_id) $$;
create function rc_t.wo(p_id text) returns jsonb language sql stable as $$ select rc_t.rec('orders', p_id) $$;
create function rc_t.box(p_id text) returns jsonb language sql stable as $$ select rc_t.rec('fgBoxes', p_id) $$;
create function rc_t.mold(p_id text) returns jsonb language sql stable as $$ select rc_t.rec('molds', p_id) $$;
create function rc_t.mlot(p_no text) returns jsonb language sql stable as $$
  select x from jsonb_array_elements(public.app_rf_master() -> 'materialLots') x where x ->> 'lotNo' = p_no
$$;
create function rc_t.rod(p_no text) returns jsonb language sql stable as $$
  select x from jsonb_array_elements(public.app_bom_master() -> 'rodLots') x where x ->> 'lotNo' = p_no
$$;
create function rc_t.job(p_id text) returns jsonb language sql stable as $$
  select j from jsonb_array_elements(public.app_bom_master() -> 'jobs') j where j ->> 'id' = p_id
$$;
create function rc_t.order_row(p_no text) returns jsonb language sql stable as $$
  select o from jsonb_array_elements(public.app_bom_master() -> 'orders') o where o ->> 'id' = p_no
$$;
-- สถานะ:ยอด ของทุกกล่องของล็อต เรียงตามเลขกล่อง เช่น 'pending_wh:20,cancelled:10'
create function rc_t.boxes(p_lot text) returns text language sql stable as $$
  select string_agg((x ->> 'status') || ':' || (x ->> 'qty'), ',' order by x ->> 'id') from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'lotId' = p_lot
$$;
-- แถวที่มีเครื่องหมาย: เรคอร์ดปัจจุบัน + ค่าที่แก้ + {correction | cancel: {reason}} ในชุดของรายการ
create function rc_t.marked(p_list text, p_id text, p_patch jsonb, p_kind text, p_reason text) returns jsonb language sql stable as $$
  select rc_t.rec(p_list, p_id) || p_patch || jsonb_build_object(p_kind, jsonb_build_object('reason', p_reason))
$$;
create function rc_t.fix(p_list text, p_id text, p_patch jsonb, p_action text, p_reason text, p_extra jsonb default '{}'::jsonb, p_base bigint default null)
returns jsonb language sql volatile as $$
  select rc_t.rf(jsonb_build_object(p_list, jsonb_build_object('upsert', jsonb_build_array(
    rc_t.marked(p_list, p_id, p_patch, case when p_action like 'cancel%' then 'cancel' else 'correction' end, p_reason)))) || p_extra, p_action, p_base)
$$;
create function rc_t.lotfix(p_id text, p_patch jsonb, p_action text, p_reason text) returns jsonb language sql volatile as $$
  select rc_t.fix('lots', p_id, p_patch, p_action, p_reason)
$$;
create function rc_t.trfix(p_id text, p_patch jsonb, p_action text, p_reason text) returns jsonb language sql volatile as $$
  select rc_t.fix('transfers', p_id, p_patch, p_action, p_reason)
$$;
create function rc_t.reqfix(p_id text, p_reason text) returns jsonb language sql volatile as $$
  select rc_t.fix('requisitions', p_id, '{}'::jsonb, 'cancelRequisition', p_reason)
$$;
-- params ของล็อตปัจจุบัน + ค่าที่แก้ · แหล่ง transfer ของล็อตปัจจุบันด้วยปริมาณใหม่
create function rc_t.params(p_id text, p_patch jsonb) returns jsonb language sql stable as $$
  select jsonb_build_object('params', (rc_t.lot(p_id) -> 'params') || p_patch)
$$;
create function rc_t.use_qty(p_id text, p_qty numeric) returns jsonb language sql stable as $$
  select jsonb_build_object('sources', jsonb_build_array((rc_t.lot(p_id) -> 'sources' -> 0) || jsonb_build_object('qty', p_qty)))
$$;
create function rc_t.mix_params(p_dump2 numeric) returns jsonb language sql immutable as $$
  select jsonb_build_object('params', jsonb_build_object('batchNo', 1, 'std', null, 'stages', jsonb_build_array(
    jsonb_build_object('stage', 1, 'mixerTemp', 80, 'dumpTemp', 115, 'mixMin', 3),
    jsonb_build_object('stage', 2, 'mixerTemp', 90, 'dumpTemp', p_dump2, 'mixMin', 2)), 'batches', 1))
$$;
create function rc_t.transfer(p_id text, p_lot text, p_qty numeric) returns jsonb language sql volatile as $$
  select rc_t.rf(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array(jsonb_build_object(
    'id', p_id, 'lotId', p_lot, 'uom', 'kg', 'qtySent', p_qty, 'qtyReceived', null, 'remaining', 0, 'condition', null, 'note', '', 'status', 'in_transit')))), 'createTransfer')
$$;
create function rc_t.receive(p_id text, p_qty numeric) returns jsonb language sql volatile as $$
  select rc_t.rf(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array(
    rc_t.tr(p_id) || jsonb_build_object('status', 'received', 'qtyReceived', p_qty)))), 'receiveTransfer')
$$;
-- ใบส่งมอบเดิม (ก่อน 20270309010000 สร้างผ่าน RPC ไม่ได้แล้ว): ใส่ตรงแบบที่ตัวเขียนเดิมทำ (20270113010000) = แถว in_transit
-- และ transferred_qty ของล็อตเพิ่ม · เรียกหลัง reset role เท่านั้น
create function rc_t.old_note(p_id text, p_lot text, p_qty numeric) returns void language plpgsql as $$
begin
  insert into public.rf_transfers (is_test, transfer_no, lot_no, order_no, from_stage, to_stage, uom, qty_sent, remaining, note, status, created_by)
  select true, p_id, l.lot_no, l.order_no, l.stage, case l.stage when 'mixing' then 'extrusion' when 'extrusion' then 'curing' else 'finishing' end,
         l.uom, p_qty, 0, '', 'in_transit', current_setting('test.p_sbx_rb_staff')::uuid
  from public.rf_lots l where l.is_test and l.lot_no = p_lot;
  update public.rf_lots set transferred_qty = trim_scale(round(transferred_qty + p_qty, 3)), updated_at = now() where is_test and lot_no = p_lot;
  update public.rf_master_state set version = version + 1 where is_test;
end;
$$;
create function rc_t.qc(p_id text, p_lot text, p_result text) returns jsonb language sql volatile as $$
  select rc_t.rf(jsonb_build_object('qcRecords', jsonb_build_object('upsert', jsonb_build_array(jsonb_build_object(
    'id', p_id, 'lotId', p_lot, 'orderId', rc_t.lot(p_lot) ->> 'orderId', 'stage', rc_t.lot(p_lot) ->> 'stage',
    'tests', '[{"key":"hardness","value":65,"pass":true}]'::jsonb, 'result', p_result, 'note', '', 'inspector', 'x', 'at', 1)))), 'addQcRecord')
$$;
create function rc_t.extrude(p_id text, p_wo text, p_tr text, p_qty numeric, p_params jsonb) returns jsonb language sql volatile as $$
  select rc_t.rf(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(jsonb_build_object(
    'id', p_id, 'stage', 'extrusion', 'orderId', p_wo, 'uom', 'm', 'machine', 'EX-11', 'shift', 'D', 'dieId', 'DIE-C',
    'sources', jsonb_build_array(jsonb_build_object('type', 'transfer', 'id', p_tr, 'qty', p_qty)),
    'params', '{"step3":null}'::jsonb || p_params, 'goodQty', 120, 'scrapQty', 2, 'scrapReason', '', 'qc', 'pass')))), 'recordExtrusion')
$$;
create function rc_t.extrude_lot(p_id text, p_wo text, p_lot text, p_qty numeric, p_params jsonb) returns jsonb language sql volatile as $$
  select rc_t.rf(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(jsonb_build_object(
    'id', p_id, 'stage', 'extrusion', 'orderId', p_wo, 'uom', 'm', 'machine', 'EX-11', 'shift', 'D', 'dieId', 'DIE-C',
    'sources', jsonb_build_array(jsonb_build_object('type', 'lot', 'id', p_lot, 'qty', p_qty)),
    'params', '{"step3":null}'::jsonb || p_params, 'goodQty', 1, 'scrapQty', 0, 'scrapReason', '')))), 'recordExtrusion')
$$;
create function rc_t.finish(p_extra jsonb) returns jsonb language sql volatile as $$
  select rc_t.rf(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(
    '{"id":"X","stage":"finishing","orderId":"X","uom":"pcs","shift":"E","grade":"A","sources":[],"params":{},"goodQty":0,"scrapQty":0,"scrapReason":"","qc":"pass"}'::jsonb
    || p_extra))), 'recordFinishing')
$$;

-- 3. ข้อมูลตั้งต้น: วัตถุดิบ · สูตร RC-C (ไม่มีสเปกการฉีด) / RC-S (สเปกความหนาอย่างเดียว) · ใบ PI ที่มีงาน RB · WO-C / WO-S / WO-L (ผูกงาน) / WO-U (ขาย) ----
select set_config('request.jwt.claims', '{"sub":"8f130000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select set_config('test.mat', '{"code":"X","name":"x","category":"วัตถุดิบ","storage":"A-1","uom":"kg","active":true}', true);
select ok(rc_t.rf(jsonb_build_object('materials', jsonb_build_object('upsert', jsonb_build_array(
  current_setting('test.mat')::jsonb || '{"code":"MAT-A","name":"ยาง EPDM"}'::jsonb, current_setting('test.mat')::jsonb || '{"code":"MAT-B","name":"เขม่าดำ"}'::jsonb))), 'saveMaterial') is not null,
  'the planner adds the materials');
select set_config('test.rec', '{"id":"RC-C","revision":1,"productCode":"P-C","uom":"m","batchKg":60,"stages":[{"stage":1,"mixerTemp":80,"dumpTemp":115,"mixMin":3},{"stage":2,"mixerTemp":90,"dumpTemp":140,"mixMin":2}],"dumpTol":6,"restHours":4,"yieldPerKg":6.1,"items":[{"materialCode":"MAT-A","phr":100,"stage":1},{"materialCode":"MAT-B","phr":50,"stage":1}],"status":"draft"}', true);
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select ok(rc_t.rf(jsonb_build_object('recipes', jsonb_build_object('upsert', jsonb_build_array(
  current_setting('test.rec')::jsonb, current_setting('test.rec')::jsonb || '{"id":"RC-S","extrusionSpec":{"thickness":{"target":2.5,"tol":0.12}}}'::jsonb))), 'createRecipe') is not null,
  'RB drafts both recipes');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select ok(rc_t.rf(jsonb_build_object('recipes', jsonb_build_object('upsert',
  (select jsonb_agg(r || '{"status":"approved"}'::jsonb) from jsonb_array_elements(public.app_rf_master() -> 'recipes') r where r ->> 'id' in ('RC-C', 'RC-S')))), 'approveRecipe') is not null,
  'the RB head approves them');

select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select ok(rc_t.save('{"items":{"upsert":[
  {"code":"FG-C","kind":"FG","name":"สินค้า C","ownerDept":"PK","uom":"set"},
  {"code":"SE-C","kind":"SE","name":"ชิ้นยาง C","ownerDept":"GR","uom":"pcs"},
  {"code":"RB-C","kind":"RB","name":"เส้นยาง C","ownerDept":"RB","uom":"pcs"}]}}'::jsonb, 'importFlat') is not null, 'the planner imports the items');
select ok(rc_t.save(jsonb_build_object('orders', jsonb_build_object('upsert', jsonb_build_array(
  '{"id":"251130-28001","customer":"ACME","country":"TH","orderType":"SA","orderedAt":1762387200000,"whDue":1765065600000,"due":{"RB":1763000000000,"PK":1764000000000},"dueDefaults":["RB"],"revision":0,"status":"draft","items":[{"fgCode":"FG-C","qty":10,"colorSet":"A","note":""}],"explosion":[{"itemCode":"FG-C","kind":"FG","level":0,"fgQty":10,"required":10},{"itemCode":"SE-C","kind":"SE","level":1,"fgQty":10,"required":20},{"itemCode":"RB-C","kind":"RB","level":2,"fgQty":10,"required":100}],"explodedAt":null,"stockCounts":{},"note":""}'::jsonb))),
  'createOrder') is not null, 'the planner opens the order');
select set_config('test.job', '{"id":"X","orderId":"251130-28001","dept":"RB","itemCode":"RB-C","name":"งานทดสอบ","kind":"RB","uom":"pcs","qtyPlanned":100,"qtyRequired":100,"stockCounted":null,"qtyDone":0,"qtyReject":0,"dueAt":1764201600000,"status":"queued","externalRef":null,"fgCodes":["FG-C"],"reports":[]}', true);
select ok(rc_t.save(jsonb_build_object(
  'orders', jsonb_build_object('upsert', jsonb_build_array(rc_t.order_row('251130-28001') || '{"status":"released"}'::jsonb)),
  'jobs', jsonb_build_object('upsert', jsonb_build_array(
    current_setting('test.job')::jsonb || '{"id":"JOB-C-RB"}'::jsonb,
    current_setting('test.job')::jsonb || '{"id":"JOB-C-GR","dept":"GR","itemCode":"SE-C","kind":"SE"}'::jsonb,
    current_setting('test.job')::jsonb || '{"id":"JOB-C-PK","dept":"PK","itemCode":"FG-C","kind":"FG","uom":"set"}'::jsonb))), 'releaseOrder') is not null,
  'the planner releases the order with its RB job');

select set_config('test.wo', '{"id":"X","customer":"ACME","customerPo":"PI-28001","recipeId":"RC-C","recipeRevision":1,"color":"ดำ","targetQty":1000,"targetKg":60,"producedQty":0,"startDate":1762387200000,"dueDate":1765065600000,"priority":"normal","note":"","status":"planned"}', true);
select ok(rc_t.rf(jsonb_build_object('orders', jsonb_build_object('upsert', jsonb_build_array(
  current_setting('test.wo')::jsonb || '{"id":"WO-C"}'::jsonb,
  current_setting('test.wo')::jsonb || '{"id":"WO-S","recipeId":"RC-S"}'::jsonb,
  current_setting('test.wo')::jsonb || '{"id":"WO-L","sourceJobId":"JOB-C-RB"}'::jsonb,
  current_setting('test.wo')::jsonb || '{"id":"WO-U","customer":"BETA Co.","customerPo":"PO-U1","targetQty":50}'::jsonb))), 'createOrder') is not null,
  'the planner opens four work orders');
select ok(rc_t.rf(jsonb_build_object('orders', jsonb_build_object('upsert',
  (select jsonb_agg(w || '{"status":"released"}'::jsonb) from jsonb_array_elements(public.app_rf_master() -> 'orders') w where w ->> 'id' in ('WO-C', 'WO-S', 'WO-L', 'WO-U')))),
  'setOrderStatus') is not null, 'and releases them');
select is(rc_t.job('JOB-C-RB') -> 'externalRef' ->> 'woId', 'WO-L', 'WO-L is linked to the RB job');

reset role;
-- คลังเคมีของ RB: MAT-A 80 kg · MAT-B 40 kg (ยอดรับเข้า 100 / 50 ส่วนที่เหลืออยู่คลัง ST)
insert into public.rf_material_lots (is_test, lot_no, material_code, qty_kg, rb_kg, initial_kg, expiry) values
  (true, 'RM-A1', 'MAT-A', 20, 80, 100, current_setting('test.now_ms')::bigint + 864000000),
  (true, 'RM-B1', 'MAT-B', 10, 40, 50, current_setting('test.now_ms')::bigint + 864000000);
insert into public.rf_molds (is_test, mold_no, name, kind, unit, per_cycle, clean_every) values
  (true, 'DIE-C', 'หัวดาย C', 'die', 'm', 1, 100000);
update public.rf_orders set status = 'in_progress' where is_test and wo_no in ('WO-S', 'WO-L', 'WO-U');
-- ล็อตต้นทางของสถานีถัดไป (ใส่ตรง): ผสมของ WO-S (ไปฉีด) ผสมของ WO-C (ไปฉีด) อบของ WO-L / WO-U (ไปตกแต่ง)
insert into public.rf_lots (is_test, lot_no, stage, order_no, uom, good_qty, qc, transferred_qty) values
  (true, 'MX-S1', 'mixing', 'WO-S', 'kg', 100, 'pass', 50),
  (true, 'MX-C9', 'mixing', 'WO-C', 'kg', 100, 'pass', 10),
  (true, 'CU-L1', 'curing', 'WO-L', 'pcs', 300, 'pass', 300),
  (true, 'CU-U1', 'curing', 'WO-U', 'pcs', 100, 'pass', 100);
insert into public.rf_transfers (is_test, transfer_no, lot_no, order_no, from_stage, to_stage, uom, qty_sent, remaining, status) values
  (true, 'TR-S1', 'MX-S1', 'WO-S', 'mixing', 'extrusion', 'kg', 50, 0, 'in_transit'),
  (true, 'TR-C9', 'MX-C9', 'WO-C', 'mixing', 'extrusion', 'kg', 10, 0, 'in_transit'),
  (true, 'TR-L1', 'CU-L1', 'WO-L', 'curing', 'finishing', 'pcs', 300, 0, 'in_transit'),
  (true, 'TR-U1', 'CU-U1', 'WO-U', 'curing', 'finishing', 'pcs', 100, 0, 'in_transit');
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select ok(rc_t.rf(jsonb_build_object('transfers', jsonb_build_object('upsert',
  (select jsonb_agg(x || jsonb_build_object('status', 'received', 'qtyReceived', (x ->> 'qtySent')::numeric))
   from jsonb_array_elements(public.app_rf_master() -> 'transfers') x where x ->> 'id' in ('TR-S1', 'TR-C9', 'TR-L1', 'TR-U1')))), 'receiveTransfer') is not null,
  'RB receives the four transfers');

-- 4. ใบเบิกและล็อตผสม ------------------------------------------------------------------------------------------------------------
select ok(rc_t.rf(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array('{"id":"REQ-C1","orderId":"WO-C","batches":1,"note":""}'::jsonb))),
  'createRequisition') is not null, 'RB draws the one batch WO-C needs');
select is(rc_t.req('REQ-C1') ->> 'status', 'issued', 'the requisition is issued at once');
select is((rc_t.mlot('RM-A1') ->> 'rbKg') || '/' || (rc_t.mlot('RM-B1') ->> 'rbKg'), '40/20', 'and the RB store gave 40 kg of MAT-A and 20 kg of MAT-B');
select throws_ok($$ select rc_t.rf(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array('{"id":"REQ-CX","orderId":"WO-C","batches":1,"note":""}'::jsonb))), 'createRequisition') $$,
  'RF_INVALID_REQUISITION', 'the work order has drawn every batch it needs');

-- cancelRequisition: ปฏิเสธ
select throws_ok($$ select rc_t.reqfix('REQ-C1', 'เบิกผิดใบ') $$, 'RF_FORBIDDEN', 'RB staff cannot cancel a requisition');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select throws_ok($$ select rc_t.reqfix('REQ-C1', 'เบิกผิดใบ') $$, 'RF_FORBIDDEN', 'nor can the PP planner');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_mgr')::uuid);
select throws_ok($$ select rc_t.reqfix('REQ-C1', 'เบิกผิดใบ') $$, 'RF_FORBIDDEN', 'nor the QA head');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select rc_t.reqfix('REQ-C1', null) $$, 'RF_INVALID_CORRECTION', 'a cancel needs a reason');
select throws_ok($$ select rc_t.reqfix('REQ-C1', '  ab  ') $$, 'RF_INVALID_CORRECTION', 'a reason of two characters (after trimming) is too short');
select throws_ok($$ select rc_t.reqfix('REQ-C1', repeat('ก', 301)) $$, 'RF_INVALID_CORRECTION', 'a reason longer than 300 characters is refused');
select throws_ok($$ select rc_t.rf(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(rc_t.req('REQ-C1')))), 'cancelRequisition') $$,
  'RF_INVALID_CORRECTION', 'a cancel without its marker is refused');
select throws_ok($$ select rc_t.rf(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(
  rc_t.marked('requisitions', 'REQ-C1', '{}'::jsonb, 'correction', 'เบิกผิดใบ')))), 'cancelRequisition') $$,
  'RF_INVALID_CORRECTION', 'a correction marker does not cancel a requisition');
select throws_ok($$ select rc_t.fix('requisitions', 'REQ-C1', '{}'::jsonb, 'cancelRequisition', 'เบิกผิดใบ',
  jsonb_build_object('materials', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.mat')::jsonb || '{"code":"MAT-Z","name":"z"}'::jsonb)))) $$,
  'RF_INVALID_CORRECTION', 'a cancel cannot carry a section outside its side effects (materials)');
select throws_ok($$ select rc_t.rf(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array(
  rc_t.marked('requisitions', 'REQ-C1', '{}'::jsonb, 'cancel', 'เบิกผิดใบ')))), 'createRequisition') $$,
  'RF_INVALID_CORRECTION', 'a cancel marker on another action is refused');

-- ล็อตผสมจากใบเบิก แล้วใบเบิกยกเลิกไม่ได้
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select ok(rc_t.rf(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(jsonb_build_object(
  'id', 'MX-C1', 'stage', 'mixing', 'orderId', 'WO-C', 'recipeId', 'RC-C', 'uom', 'kg', 'machine', 'KN-01', 'shift', 'D',
  'sources', '[{"type":"requisition","id":"REQ-C1"}]'::jsonb, 'goodQty', 58, 'scrapQty', 1, 'scrapReason', '', 'qc', 'pass', 'holdReasons', '[]'::jsonb)
  || rc_t.mix_params(140)))), 'recordMixing') is not null, 'RB mixes REQ-C1 into MX-C1');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select rc_t.reqfix('REQ-C1', 'เบิกผิดใบ') $$, 'RF_USED_DOWNSTREAM lot:MX-C1', 'a requisition that was mixed names the lot to cancel first');
reset role;
update public.rf_lots set ready_at = now() - interval '1 hour' where is_test and lot_no = 'MX-C1';
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
-- 20270309010000: สร้างใบส่งมอบใหม่ไม่ได้อีก (ทุกคน) · ใบเดิมยังรับ แก้ ยกเลิก และใช้ต่อได้ จึงใส่ใบเดิมตรง ๆ
select throws_ok($$ select rc_t.transfer('TR-C1', 'MX-C1', 30) $$, 'RF_TRANSFER_CLOSED', 'RB staff cannot create a new transfer note, even for a passed and rested lot');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select rc_t.transfer('TR-C1', 'MX-C1', 30) $$, 'RF_TRANSFER_CLOSED', 'nor can the RB head');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select throws_ok($$ select rc_t.transfer('TR-C1', 'MX-C1', 30) $$, 'RF_TRANSFER_CLOSED', 'nor the PP planner');
reset role;
select rc_t.old_note('TR-C1', 'MX-C1', 30);
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);

-- 5. ใบส่งมอบระหว่างทาง: แก้ / ยกเลิก -------------------------------------------------------------------------------------------
select throws_ok($$ select rc_t.trfix('TR-C1', '{"qtySent":35}'::jsonb, 'correctTransfer', 'นับใหม่ได้ 35') $$, 'RF_FORBIDDEN', 'RB staff cannot correct a transfer');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select rc_t.trfix('TR-C1', '{"qtySent":59}'::jsonb, 'correctTransfer', 'นับใหม่') $$, 'RF_INVALID_TRANSFER',
  'a transfer cannot send more than the lot still has (58 good)');
select throws_ok($$ select rc_t.trfix('TR-C1', '{"qtySent":0}'::jsonb, 'correctTransfer', 'นับใหม่') $$, 'RF_INVALID_TRANSFER', 'a zero quantity is refused as at creation');
select throws_ok($$ select rc_t.trfix('TR-C1', '{"qtyReceived":30}'::jsonb, 'correctTransfer', 'นับใหม่') $$, 'RF_INVALID_CORRECTION',
  'a transfer in transit changes only what was sent: nothing changed');
select throws_ok($$ select rc_t.rf(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array(
  rc_t.marked('transfers', 'TR-C1', '{"qtySent":35}'::jsonb, 'correction', 'นับใหม่')))), 'cancelTransfer') $$, 'RF_INVALID_CORRECTION',
  'a correction under the cancel action carries the wrong marker');
select ok(rc_t.trfix('TR-C1', '{"qtySent":35}'::jsonb, 'correctTransfer', 'ชั่งใหม่ได้ 35') is not null, 'the RB head corrects the quantity sent');
select is((rc_t.tr('TR-C1') ->> 'qtySent')::numeric, 35::numeric, 'the transfer now sends 35');
select is((rc_t.lot('MX-C1') ->> 'transferredQty')::numeric, 35::numeric, 'and the lot has transferred 35');
select is(rc_t.tr('TR-C1') -> 'corrections' -> 0 -> 'changes', '{"qtySent":[30,35]}'::jsonb, 'the correction keeps the old and the new value');
select is(rc_t.tr('TR-C1') -> 'corrections' -> 0 ->> 'reason', 'ชั่งใหม่ได้ 35', 'and the reason on the record');
select is(rc_t.tr('TR-C1') -> 'corrections' -> 0 ->> 'by', current_setting('test.n_sbx_rb_mgr'),
  'and who corrected it');
select ok(rc_t.tr('TR-C1') -> 'cancelled' is null and rc_t.lot('MX-C1') -> 'cancelled' is null, 'nothing is cancelled yet');

-- 6. ล็อตผสม: แก้ไข ------------------------------------------------------------------------------------------------------------
select throws_ok($$ select rc_t.lotfix('MX-C1', '{"goodQty":30}'::jsonb, 'correctLot', 'นับใหม่') $$, 'RF_BELOW_USED',
  'the good quantity cannot drop below what was transferred (35)');
select throws_ok($$ select rc_t.lotfix('MX-C1', '{"goodQty":61}'::jsonb, 'correctLot', 'นับใหม่') $$, 'RF_INVALID_LOT',
  'the creation check still applies: no more than the issued material plus 0.5 kg');
select throws_ok($$ select rc_t.lotfix('MX-C1', '{}'::jsonb, 'correctLot', 'นับใหม่') $$, 'RF_INVALID_CORRECTION', 'a correction that changes nothing is refused');
select throws_ok($$ select rc_t.lotfix('MX-C1', '{"machine":"KN-99","shift":"N"}'::jsonb, 'correctLot', 'นับใหม่') $$, 'RF_INVALID_CORRECTION',
  'the machine and the shift are not editable (ignored): nothing changed');
select throws_ok($$ select rc_t.fix('lots', 'MX-C1', '{"goodQty":57}'::jsonb, 'correctLot', 'นับใหม่', '{}'::jsonb, 0) $$, 'RF_STALE',
  'a client that has not seen the latest lot is stale');
select ok(rc_t.lotfix('MX-C1', rc_t.mix_params(150), 'correctLot', 'อ่าน dump temp ผิด') is not null, 'the RB head corrects the stage 2 dump temperature');
select is(rc_t.lot('MX-C1') ->> 'qc', 'hold', 'the new value is out of the recipe tolerance: the lot is held');
select is(rc_t.lot('MX-C1') -> 'holdReasons', '["Dump temp ขั้น 2 150°C นอกช่วง 140±6"]'::jsonb, 'with the same reason creation writes');
select is(rc_t.lot('MX-C1') -> 'corrections' -> 0 -> 'changes', '{"stage2.dumpTemp":[140,150]}'::jsonb, 'the change is named by stage');
select ok(rc_t.lotfix('MX-C1', rc_t.mix_params(140) || '{"goodQty":57,"scrapQty":2,"scrapReason":"เศษติดโรเตอร์"}'::jsonb, 'correctLot', 'แก้กลับและนับใหม่') is not null,
  'the RB head corrects it back and fixes the quantities');
select is(rc_t.lot('MX-C1') ->> 'qc' || '/' || (rc_t.lot('MX-C1') -> 'holdReasons')::text, 'pass/[]', 'no QA record: the lot passes again');
select is(jsonb_array_length(rc_t.lot('MX-C1') -> 'corrections'), 2, 'both corrections are kept, newest last');
select is((select array_agg(k order by k) from jsonb_object_keys(rc_t.lot('MX-C1') -> 'corrections' -> 1 -> 'changes') k),
  array['goodQty', 'scrapQty', 'scrapReason', 'stage2.dumpTemp'], 'every changed field is listed');
select is((rc_t.lot('MX-C1') ->> 'goodQty')::numeric || '/' || (rc_t.lot('MX-C1') ->> 'scrapQty')::numeric, '57/2', 'the new quantities are stored');
select ok((rc_t.lot('MX-C1') ->> 'readyAt') is not null and (rc_t.lot('MX-C1') -> 'params' ->> 'batches') = '1', 'the rest time and the batch count stay');

-- 7. ยกเลิกใบส่งมอบ แล้วยกเลิกล็อตผสม แล้วยกเลิกใบเบิก -------------------------------------------------------------------------------
select throws_ok($$ select rc_t.lotfix('MX-C1', '{}'::jsonb, 'cancelLot', 'บันทึกผิด') $$, 'RF_USED_DOWNSTREAM transfer:TR-C1',
  'a lot with a transfer names the transfer to cancel first');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select rc_t.trfix('TR-C1', '{}'::jsonb, 'cancelTransfer', 'ส่งผิดล็อต') $$, 'RF_FORBIDDEN', 'RB staff cannot cancel a transfer');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select ok(rc_t.trfix('TR-C1', '{}'::jsonb, 'cancelTransfer', 'ส่งผิดล็อต') is not null, 'the RB head cancels the transfer in transit');
select is(rc_t.tr('TR-C1') ->> 'status' || '/' || (rc_t.tr('TR-C1') ->> 'remaining'), 'cancelled/0', 'the transfer is cancelled with nothing left');
select is(rc_t.tr('TR-C1') -> 'cancelled' ->> 'reason', 'ส่งผิดล็อต', 'the cancel reason is on the record');
select ok((rc_t.tr('TR-C1') -> 'cancelled' ->> 'at') is not null and (rc_t.tr('TR-C1') -> 'cancelled' ->> 'by') <> '', 'with its time and who cancelled it');
select is((rc_t.lot('MX-C1') ->> 'transferredQty')::numeric, 0::numeric, 'the lot has nothing transferred again');
select throws_ok($$ select rc_t.trfix('TR-C1', '{}'::jsonb, 'cancelTransfer', 'ส่งผิดล็อต') $$, 'RF_INVALID_TRANSITION', 'a cancelled transfer cannot be cancelled again');
select throws_ok($$ select rc_t.trfix('TR-C1', '{"qtySent":20}'::jsonb, 'correctTransfer', 'แก้') $$, 'RF_INVALID_TRANSITION', 'nor corrected');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select rc_t.receive('TR-C1', 35) $$, 'RF_INVALID_TRANSITION', 'nor received');
select is(rc_t.rf(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array(rc_t.tr('TR-C1') - 'cancelled'))), 'receiveTransfer') ->> 'version',
  rc_t.rver()::text, 'an unchanged copy of a cancelled transfer is ignored (nothing written)');

select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select ok(rc_t.lotfix('MX-C1', '{}'::jsonb, 'cancelLot', 'บันทึกผสมผิดใบเบิก') is not null, 'the RB head cancels the mixing lot');
select is(rc_t.lot('MX-C1') -> 'cancelled' ->> 'reason', 'บันทึกผสมผิดใบเบิก', 'the lot carries its cancel mark');
select ok(rc_t.req('REQ-C1') ->> 'status' = 'issued' and rc_t.req('REQ-C1') -> 'consumedBy' is null, 'its requisition is issued again');
select throws_ok($$ select rc_t.lotfix('MX-C1', '{}'::jsonb, 'cancelLot', 'อีกครั้ง') $$, 'RF_INVALID_TRANSITION', 'a cancelled lot cannot be cancelled again');
select throws_ok($$ select rc_t.lotfix('MX-C1', '{"goodQty":50}'::jsonb, 'correctLot', 'แก้') $$, 'RF_INVALID_TRANSITION', 'nor corrected');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select rc_t.extrude_lot('EX-C0', 'WO-C', 'MX-C1', 10, '{"reworkKg":0}'::jsonb) $$, 'RF_INVALID_TRANSITION',
  'the next station cannot take a cancelled lot');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_mgr')::uuid);
select throws_ok($$ select rc_t.qc('QC-C1', 'MX-C1', 'hold') $$, 'RF_INVALID_TRANSITION', 'QA cannot record a result on a cancelled lot');

select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select ok(rc_t.reqfix('REQ-C1', 'เบิกเกินแผน') is not null, 'the RB head cancels the requisition');
select is(rc_t.req('REQ-C1') ->> 'status' || '/' || (rc_t.req('REQ-C1') -> 'cancelled' ->> 'reason'), 'cancelled/เบิกเกินแผน', 'the requisition is cancelled with its reason');
select is((rc_t.mlot('RM-A1') ->> 'rbKg') || '/' || (rc_t.mlot('RM-B1') ->> 'rbKg') || '/' || (rc_t.mlot('RM-A1') ->> 'qtyKg'), '80/40/20',
  'every kilogram went back to the same lots in the RB store (the ST store is untouched)');
select throws_ok($$ select rc_t.reqfix('REQ-C1', 'อีกครั้ง') $$, 'RF_INVALID_TRANSITION', 'a cancelled requisition cannot be cancelled again');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select ok(rc_t.rf(jsonb_build_object('requisitions', jsonb_build_object('upsert', jsonb_build_array('{"id":"REQ-C2","orderId":"WO-C","batches":1,"note":""}'::jsonb))),
  'createRequisition') is not null, 'a cancelled requisition does not count: WO-C may draw its batch again');
select is(rc_t.req('REQ-C2') ->> 'batches', '1', 'one batch');
reset role;
select is((select metadata -> 'correction' ->> 'reason' || '/' || (metadata -> 'correction' ->> 'record') from public.audit_logs
           where action = 'RF_SAVE' and metadata ->> 'client_action' = 'cancelRequisition' order by created_at desc, id desc limit 1),
  'เบิกเกินแผน/REQ-C1', 'the RubberFlow audit names the cancelled record and the reason');
set local role authenticated;

-- 8. ใบส่งมอบที่รับแล้วกับล็อตฉีด · Part B มิติตามสเปก ------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select lives_ok($$ select rc_t.extrude('EX-S1', 'WO-S', 'TR-S1', 20, '{"reworkKg":0,"thickness":9}'::jsonb) $$,
  'a new lot does not read the recipe spec of WO-S (standard sheets since 20270310010000)');
select is(rc_t.lot('EX-S1') -> 'params', '{"std":null,"step3":null,"thickness":9,"reworkKg":0,"reworkPct":0,"useKg":20}'::jsonb,
  'measurements not sent are not stored, and there was no standard sheet');
select is(rc_t.lot('EX-S1') ->> 'qc', 'pass', 'so a thickness outside the recipe spec does not hold it');
select lives_ok($$ select rc_t.extrude('EX-C9', 'WO-C', 'TR-C9', 10, '{"reworkKg":0}'::jsonb) $$, 'a recipe without a spec needs no measurement at all');
select is(rc_t.lot('EX-C9') ->> 'qc', 'pass', 'and never holds the lot for its dimensions');
-- EX-S1 เป็นล็อตที่บันทึกก่อนมีใบมาตรฐาน (ไม่มีคีย์ std และ step3): สเปกของสูตรยังใช้ตอนแก้
reset role;
update public.rf_lots set params = (params - 'std' - 'step3') || '{"thickness":2.5}' where is_test and lot_no = 'EX-S1';
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select is(rc_t.lot('EX-S1') -> 'params', '{"thickness":2.5,"reworkKg":0,"reworkPct":0,"useKg":20}'::jsonb, 'EX-S1 now has the shape of a lot recorded before the standard sheets');
select is((rc_t.tr('TR-S1') ->> 'remaining')::numeric || '/' || (rc_t.mold('DIE-C') ->> 'totalUsage')::numeric, '30/240', 'the transfer has 30 kg left and the die counted 240 m');

select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select rc_t.trfix('TR-S1', '{"qtyReceived":15}'::jsonb, 'correctTransfer', 'ชั่งใหม่') $$, 'RF_BELOW_USED',
  'the received quantity cannot drop below what EX-S1 used (20)');
select throws_ok($$ select rc_t.trfix('TR-S1', '{"qtyReceived":52}'::jsonb, 'correctTransfer', 'ชั่งใหม่') $$, 'RF_INVALID_TRANSFER',
  'nor exceed 102% of what was sent, as at receipt');
select ok(rc_t.trfix('TR-S1', '{"qtyReceived":40,"qtySent":45}'::jsonb, 'correctTransfer', 'ชั่งรับใหม่ได้ 40') is not null, 'the RB head corrects the received quantity');
select is((rc_t.tr('TR-S1') ->> 'qtyReceived')::numeric || '/' || (rc_t.tr('TR-S1') ->> 'remaining')::numeric || '/' || (rc_t.tr('TR-S1') ->> 'qtySent')::numeric, '40/20/50',
  'received 40, 20 left after the 20 used; what was sent is not editable once received');
select is(rc_t.tr('TR-S1') -> 'corrections' -> 0 -> 'changes', '{"qtyReceived":[50,40]}'::jsonb, 'only the received quantity is a change');

select throws_ok($$ select rc_t.lotfix('EX-S1', rc_t.use_qty('EX-S1', 41), 'correctLot', 'ใช้จริง 41') $$, 'RF_INVALID_LOT',
  'a lot cannot use more than the transfer has left plus what it used (20 + 20)');
select throws_ok($$ select rc_t.lotfix('EX-S1', rc_t.params('EX-S1', '{"thickness":null}'::jsonb), 'correctLot', 'ลืมวัด') $$, 'RF_INVALID_LOT',
  'a correction follows the same spec rule: the thickness stays required');
select ok(rc_t.lotfix('EX-S1', rc_t.use_qty('EX-S1', 25) || rc_t.params('EX-S1', '{"thickness":2.7}'::jsonb) || '{"goodQty":100}'::jsonb,
  'correctLot', 'ป้อนข้อมูลผิดแถว') is not null, 'the RB head corrects the used quantity, the length and the thickness');
select is((rc_t.tr('TR-S1') ->> 'remaining')::numeric, 15::numeric, 'the transfer gives the extra 5 kg');
select is((rc_t.mold('DIE-C') ->> 'totalUsage')::numeric || '/' || (rc_t.mold('DIE-C') ->> 'usageSinceClean')::numeric, '220/220', 'the die counter follows the length (-20 m)');
select is((rc_t.lot('EX-S1') -> 'sources' -> 0 ->> 'qty')::numeric || '/' || (rc_t.lot('EX-S1') -> 'params' ->> 'useKg')::numeric, '25/25', 'the lot records the new use');
select is(rc_t.lot('EX-S1') ->> 'qc' || ' ' || (rc_t.lot('EX-S1') ->> 'holdReasons'), 'hold ["ความหนา 2.7 mm นอกสเปก 2.5±0.12"]', 'the new thickness holds the lot');
select is((select array_agg(k order by k) from jsonb_object_keys(rc_t.lot('EX-S1') -> 'corrections' -> 0 -> 'changes') k),
  array['goodQty', 'thickness', 'useQty'], 'the changed fields are listed');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select ok(rc_t.qc('QC-S1', 'EX-S1', 'hold') is not null, 'QA records a hold result on the lot');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select ok(rc_t.lotfix('EX-S1', rc_t.params('EX-S1', '{"thickness":2.5}'::jsonb), 'correctLot', 'วัดใหม่') is not null, 'the RB head corrects the thickness back into spec');
select is(rc_t.lot('EX-S1') ->> 'qc' || ' ' || (rc_t.lot('EX-S1') ->> 'holdReasons'), 'hold []',
  'QA has decided on the lot: its hold stays, only the automatic reason is gone');

select throws_ok($$ select rc_t.trfix('TR-S1', '{}'::jsonb, 'cancelTransfer', 'ส่งผิด') $$, 'RF_USED_DOWNSTREAM lot:EX-S1',
  'a received transfer that a lot used names the lot to cancel first');
select ok(rc_t.lotfix('EX-S1', '{}'::jsonb, 'cancelLot', 'ฉีดผิด WO') is not null, 'the RB head cancels the extrusion lot (a QA record does not block it)');
select is((rc_t.tr('TR-S1') ->> 'remaining')::numeric, 40::numeric, 'the transfer gets all 25 kg back');
select is((rc_t.mold('DIE-C') ->> 'totalUsage')::numeric || '/' || (rc_t.mold('DIE-C') ->> 'usageSinceClean')::numeric, '120/120', 'and the die counter drops by the lot');
select ok(rc_t.trfix('TR-S1', '{}'::jsonb, 'cancelTransfer', 'ส่งผิด') is not null, 'now the received transfer can be cancelled');
select is(rc_t.tr('TR-S1') ->> 'status' || '/' || (rc_t.tr('TR-S1') ->> 'remaining') || '/' || (rc_t.lot('MX-S1') ->> 'transferredQty'), 'cancelled/0/0',
  'it is cancelled, nothing left, and the mixing lot has the 50 kg to send again');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select rc_t.extrude('EX-S2', 'WO-S', 'TR-S1', 5, '{"reworkKg":0,"thickness":2.5}'::jsonb) $$, 'RF_INVALID_TRANSITION',
  'a cancelled transfer feeds no lot');

-- 9. สำเนาชุดอื่นเขียนอะไรไม่ได้ · เครื่องหมาย -----------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select set_config('test.mxs1', rc_t.lot('MX-S1')::text, true);
select ok(rc_t.fix('lots', 'EX-C9', '{"scrapQty":3}'::jsonb, 'correctLot', 'นับเศษใหม่', jsonb_build_object(
  'orders', jsonb_build_object('upsert', jsonb_build_array(rc_t.wo('WO-C') || '{"status":"on_hold"}'::jsonb)),
  'transfers', jsonb_build_object('upsert', jsonb_build_array(jsonb_build_object('id', 'TR-ZZ', 'lotId', 'MX-S1', 'qtySent', 5, 'status', 'in_transit'),
                                                             rc_t.tr('TR-C9') || '{"remaining":99}'::jsonb)),
  'molds', jsonb_build_object('upsert', jsonb_build_array(rc_t.mold('DIE-C') || '{"name":"เปลี่ยนชื่อ"}'::jsonb)),
  'materialLots', jsonb_build_object('upsert', jsonb_build_array(rc_t.mlot('RM-A1') || '{"status":"hold"}'::jsonb)))) is not null,
  'a correction may carry copies of other sections');
-- ชุด lots ของคำสั่งเดียวกัน: แถวที่ไม่มีเครื่องหมายก็ถูกเมิน (ทดสอบแยกด้านล่าง)
select is(rc_t.lot('EX-C9') ->> 'scrapQty', '3', 'the marked lot is corrected');
select is(rc_t.wo('WO-C') ->> 'status', 'in_progress', 'the work order copy wrote nothing');
select ok(rc_t.tr('TR-ZZ') is null and (rc_t.tr('TR-C9') ->> 'remaining')::numeric = 0, 'the transfer copies wrote nothing');
select ok(rc_t.mold('DIE-C') ->> 'name' = 'หัวดาย C' and rc_t.mlot('RM-A1') ->> 'status' = 'available', 'the mould and material lot copies wrote nothing');
select ok(rc_t.fix('lots', 'EX-C9', '{"scrapQty":4}'::jsonb, 'correctLot', 'นับเศษใหม่อีกครั้ง', jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(
  rc_t.marked('lots', 'EX-C9', '{"scrapQty":4}'::jsonb, 'correction', 'นับเศษใหม่อีกครั้ง'),
  current_setting('test.mxs1')::jsonb || '{"goodQty":1}'::jsonb,
  '{"id":"MX-NEW","stage":"mixing","orderId":"WO-C","sources":[{"type":"requisition","id":"REQ-C2"}],"goodQty":1}'::jsonb)))) is not null,
  'unmarked rows of the lot section are only copies');
select ok(rc_t.lot('MX-S1') ->> 'goodQty' = '100' and rc_t.lot('MX-NEW') is null and rc_t.lot('EX-C9') ->> 'scrapQty' = '4',
  'they wrote nothing (no new lot, no other lot changed)');
-- NCR ที่ยังไม่ปิดของล็อตกักไว้: แก้ไขที่ไม่มีเหตุผลอัตโนมัติไม่ปล่อยล็อต และเหตุผลของ NCR คงอยู่
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_mgr')::uuid);
select ok(rc_t.rf(jsonb_build_object('ncrs', jsonb_build_object('upsert', jsonb_build_array(
  '{"id":"NCR-C9","title":"ผิวไม่เรียบ","stage":"extrusion","lotId":"EX-C9","severity":"major","defectQty":5,"whys":["ผิว"],"containment":"กักล็อต","corrective":"","preventive":"","owner":"QA","status":"open","createdAt":1,"createdBy":"x"}'::jsonb))),
  'createNcr') is not null, 'QA opens an NCR on EX-C9');
select is(rc_t.lot('EX-C9') ->> 'qc' || ' ' || (rc_t.lot('EX-C9') ->> 'holdReasons'), 'hold ["เปิด NCR-C9"]', 'the NCR holds the lot');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select ok(rc_t.lotfix('EX-C9', '{"scrapQty":5}'::jsonb, 'correctLot', 'นับเศษใหม่ครั้งที่สาม') is not null, 'the RB head corrects the scrap of the held lot');
select is(rc_t.lot('EX-C9') ->> 'qc' || ' ' || (rc_t.lot('EX-C9') ->> 'holdReasons'), 'hold ["เปิด NCR-C9"]',
  'an NCR that is not closed keeps the lot on hold with its reason (no automatic reason, no release)');
select throws_ok($$ select rc_t.rf(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(
  rc_t.marked('lots', 'EX-C9', '{"scrapQty":6}'::jsonb, 'correction', 'นับใหม่'), rc_t.marked('lots', 'MX-S1', '{"goodQty":99}'::jsonb, 'correction', 'นับใหม่')))), 'correctLot') $$,
  'RF_INVALID_CORRECTION', 'two marked rows are refused');
select throws_ok($$ select rc_t.rf(jsonb_build_object('lots', jsonb_build_object('upsert', jsonb_build_array(rc_t.lot('EX-C9') || '{"scrapQty":5}'::jsonb)),
  'transfers', jsonb_build_object('upsert', jsonb_build_array(rc_t.marked('transfers', 'TR-C9', '{}'::jsonb, 'correction', 'นับใหม่')))), 'correctLot') $$,
  'RF_INVALID_CORRECTION', 'a marker in another section is refused');
select throws_ok($$ select rc_t.fix('lots', 'EX-C9', '{"scrapQty":5}'::jsonb, 'correctLot', 'นับใหม่', jsonb_build_object('qcRecords', jsonb_build_object('upsert',
  '[{"id":"QC-ZZ","lotId":"EX-C9","tests":[{"key":"hardness","value":65}],"result":"pass"}]'::jsonb))) $$,
  'RF_INVALID_CORRECTION', 'QC records are not a side effect of a correction');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select rc_t.rf(jsonb_build_object('transfers', jsonb_build_object('upsert', jsonb_build_array(jsonb_build_object(
    'id', 'TR-C3', 'lotId', 'MX-C9', 'qtySent', 5, 'status', 'in_transit'))),
  'lots', jsonb_build_object('upsert', jsonb_build_array(rc_t.marked('lots', 'MX-C9', '{}'::jsonb, 'correction', 'แอบแก้')))), 'createTransfer') $$,
  'RF_INVALID_CORRECTION', 'a marker on an ordinary action is refused');
select throws_ok($$ select rc_t.lotfix('EX-C9', '{"scrapQty":5}'::jsonb, 'correctLot', 'แอบแก้') $$, 'RF_FORBIDDEN', 'RB staff cannot correct a lot');
select throws_ok($$ select rc_t.lotfix('EX-C9', '{}'::jsonb, 'cancelLot', 'แอบยกเลิก') $$, 'RF_FORBIDDEN', 'nor cancel one');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select throws_ok($$ select rc_t.lotfix('EX-C9', '{"scrapQty":5}'::jsonb, 'correctLot', 'แก้แทน') $$, 'RF_FORBIDDEN', 'nor can the PP planner');

-- 10. ล็อตตกแต่งของ WO ที่ผูกงาน: ยางเส้นยาวรอ SR รับ ---------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select lives_ok($$ select rc_t.finish('{"id":"FN-L1","orderId":"WO-L","goodQty":60,"destination":"sr","sources":[{"type":"transfer","id":"TR-L1","qty":60}]}'::jsonb) $$,
  'RB finishes 60 rods of WO-L for the SR store');
select is(rc_t.rod('FN-L1') ->> 'status' || '/' || (rc_t.rod('FN-L1') ->> 'qtySent'), 'pending/60', 'the rod lot waits for SR');
select is(rc_t.wo('WO-L') ->> 'producedQty', '60', 'the work order counts 60');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select set_config('test.bv', rc_t.bver()::text, true);
select ok(rc_t.lotfix('FN-L1', '{"goodQty":50,"scrapQty":10,"scrapReason":"ผิวไม่เรียบ"}'::jsonb, 'correctLot', 'นับชิ้นดีใหม่') is not null, 'the RB head corrects the good quantity down');
select is(rc_t.wo('WO-L') ->> 'producedQty', '50', 'the work order follows the counted lot (the only way it may go down)');
select is(rc_t.rod('FN-L1') ->> 'status' || '/' || (rc_t.rod('FN-L1') ->> 'qtySent'), 'pending/50', 'the pending rod lot follows');
select ok(rc_t.bver() > current_setting('test.bv')::bigint, 'the BOM counter moves so SR sees the new quantity');
select is((rc_t.tr('TR-L1') ->> 'remaining')::numeric, 240::numeric, 'the use did not change: the transfer is untouched');
select ok(rc_t.lotfix('FN-L1', '{}'::jsonb, 'cancelLot', 'บันทึกซ้ำ') is not null, 'the RB head cancels the finishing lot');
select is(rc_t.rod('FN-L1') ->> 'status', 'cancelled', 'the pending rod lot is cancelled (the BOM delta cannot delete it)');
select ok(rc_t.wo('WO-L') ->> 'producedQty' = '0' and rc_t.lot('FN-L1') ->> 'countedToOrder' = 'false', 'the work order no longer counts it');
select is((rc_t.tr('TR-L1') ->> 'remaining')::numeric, 300::numeric, 'and the transfer has the 60 pieces back');

select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select lives_ok($$ select rc_t.finish('{"id":"FN-L2","orderId":"WO-L","goodQty":30,"destination":"sr","sources":[{"type":"transfer","id":"TR-L1","qty":30}]}'::jsonb) $$,
  'RB finishes 30 more rods');
select public.app_sandbox_enter(current_setting('test.p_sbx_sr_staff')::uuid);
select ok(rc_t.save(jsonb_build_object('rodLots', jsonb_build_object('upsert', jsonb_build_array(jsonb_build_object(
  'id', rc_t.rod('FN-L2') ->> 'id', 'qtyReceived', 30, 'location', 'A-01', 'qc', '{"values":{},"result":"pass","note":""}'::jsonb)))), 'receiveRods') is not null,
  'SR receives the rod lot');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select rc_t.lotfix('FN-L2', '{"goodQty":25}'::jsonb, 'correctLot', 'นับใหม่') $$, 'RF_USED_DOWNSTREAM sr:FN-L2',
  'a lot the SR store has received cannot be corrected');
select throws_ok($$ select rc_t.lotfix('FN-L2', '{}'::jsonb, 'cancelLot', 'ยกเลิก') $$, 'RF_USED_DOWNSTREAM sr:FN-L2', 'nor cancelled');

-- 11. ล็อตตกแต่งที่ขาย: กล่องตัดใหม่ · WO ที่ปิดแล้วคงสถานะ · WH รับแล้วแก้ไม่ได้ ----------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select lives_ok($$ select rc_t.finish('{"id":"FN-U1","orderId":"WO-U","goodQty":50,"params":{"perBox":20},"sources":[{"type":"transfer","id":"TR-U1","qty":50}]}'::jsonb) $$,
  'RB finishes the 50 pieces WO-U needs');
select is(rc_t.wo('WO-U') ->> 'status' || '/' || (rc_t.wo('WO-U') ->> 'producedQty'), 'completed/50', 'the work order closes at its target');
select is(rc_t.boxes('FN-U1'), 'pending_wh:20,pending_wh:20,pending_wh:10', 'three boxes wait for WH');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select ok(rc_t.lotfix('FN-U1', '{"goodQty":40}'::jsonb, 'correctLot', 'นับใหม่ได้ 40') is not null, 'the RB head corrects the good quantity to 40');
select is(rc_t.wo('WO-U') ->> 'status' || '/' || (rc_t.wo('WO-U') ->> 'producedQty'), 'completed/40', 'the closed work order stays closed below its target');
select is(rc_t.boxes('FN-U1') || ' ' || (rc_t.lot('FN-U1') ->> 'boxes'), 'pending_wh:20,pending_wh:20,cancelled:10 2', 'the third box is cancelled, not deleted');
select ok(rc_t.lotfix('FN-U1', '{"goodQty":45}'::jsonb, 'correctLot', 'นับใหม่ได้ 45') is not null, 'the RB head corrects it to 45');
select is(rc_t.boxes('FN-U1'), 'pending_wh:20,pending_wh:20,pending_wh:5', 'the third box keeps its number and comes back with the rest');
select ok(rc_t.lotfix('FN-U1', rc_t.params('FN-U1', '{"perBox":15}'::jsonb), 'correctLot', 'บรรจุกล่องละ 15') is not null, 'the RB head corrects the pieces per box');
select is(rc_t.boxes('FN-U1') || ' ' || (rc_t.wo('WO-U') ->> 'producedQty'), 'pending_wh:15,pending_wh:15,pending_wh:15 45', 'the boxes are cut again, the count stays');
select ok(rc_t.lotfix('FN-U1', '{"goodQty":30}'::jsonb, 'correctLot', 'นับใหม่ได้ 30') is not null, 'and the good quantity to 30');
select is(rc_t.boxes('FN-U1'), 'pending_wh:15,pending_wh:15,cancelled:15', 'two boxes are left');
select public.app_sandbox_enter(current_setting('test.p_sbx_wh_staff')::uuid);
select throws_ok($$ select rc_t.rf(jsonb_build_object('fgBoxes', jsonb_build_object('upsert',
  (select jsonb_agg(x || '{"status":"in_stock"}'::jsonb) from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'lotId' = 'FN-U1'))), 'receiveBoxes') $$,
  'RF_INVALID_TRANSITION', 'WH cannot receive a cancelled box');
select lives_ok($$ select rc_t.rf(jsonb_build_object('fgBoxes', jsonb_build_object('upsert',
  (select jsonb_agg(x || case when x ->> 'status' = 'pending_wh' then '{"status":"in_stock"}'::jsonb else '{}'::jsonb end)
   from jsonb_array_elements(public.app_rf_master() -> 'fgBoxes') x where x ->> 'lotId' = 'FN-U1'))), 'receiveBoxes') $$,
  'WH receives the live boxes; the cancelled copy is ignored');
select is(rc_t.boxes('FN-U1'), 'in_stock:15,in_stock:15,cancelled:15', 'only the live boxes are in stock');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select rc_t.lotfix('FN-U1', '{"goodQty":29}'::jsonb, 'correctLot', 'นับใหม่') $$, 'RF_USED_DOWNSTREAM wh:FN-U1',
  'a lot WH has received cannot be corrected');
select throws_ok($$ select rc_t.lotfix('FN-U1', '{}'::jsonb, 'cancelLot', 'ยกเลิก') $$, 'RF_USED_DOWNSTREAM wh:FN-U1', 'nor cancelled');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select ok(rc_t.qc('QC-U1', 'FN-U1', 'hold') is not null, 'QA holds the lot');
select is(rc_t.boxes('FN-U1'), 'hold:15,hold:15,cancelled:15', 'the hold leaves the cancelled box alone');

-- 12. ข้อมูลต้นทุนไม่นับล็อตผสมที่ยกเลิก ----------------------------------------------------------------------------------------------
reset role;
select ok(position('cancelled_at is null' in pg_get_functiondef('public.app_rf_cost_data()'::regprocedure)) > 0, 'the cost data skips cancelled mixing lots');
select is((select string_agg(lot_no, ',' order by lot_no) from public.rf_lots where is_test and cancelled_at is not null), 'EX-S1,FN-L1,MX-C1',
  'only the three lots cancelled above carry a cancel mark');

select * from finish();
rollback;
