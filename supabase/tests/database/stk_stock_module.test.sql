-- โมดูลสต็อกสินค้า (20270224010000_stk_stock_module.sql + 20270225010000_stk_manager_write.sql): สิทธิ์ · เอกสาร · ยอด · ห้ามติดลบ · นำเข้าจาก StoDo · รูป
-- ข้อมูลในไฟล์นี้แต่งขึ้นทั้งหมด
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ -------------------------------------------------------------------------------------------
select ok((select count(*) = 12 and bool_and(c.relrowsecurity) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname like 'stk\_%'),
  'the twelve stock tables have RLS on');
select ok(not exists (select 1 from pg_class c cross join unnest(array['anon', 'authenticated']) r(role) cross join unnest(array['select', 'insert', 'update', 'delete']) a(priv)
                      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname like 'stk\_%' and has_table_privilege(r.role, c.oid, a.priv)),
  'clients have no direct privilege on any stock table');
select ok(not exists (select 1 from pg_policy p join pg_class c on c.oid = p.polrelid where c.relname like 'stk\_%' and p.polpermissive), 'no permissive policy opens a stock table');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""'] and p.prosrc like '%private.lab_only_block()%') from pg_proc p
           where p.pronamespace = 'public'::regnamespace and (p.proname like 'app\_stk\_%' or p.proname = 'app_sandbox_purge_stk')),
  'every stock RPC is security definer, has an empty search_path and blocks lab-only accounts');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'app\_stk\_%' or p.proname = 'app_sandbox_purge_stk')
                      and (has_function_privilege('anon', p.oid, 'execute') or not has_function_privilege('authenticated', p.oid, 'execute'))),
  'only signed-in users can execute the stock RPCs');
select is((select array_agg(p.proname::text) from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname like 'stk\_%' and has_function_privilege('authenticated', p.oid, 'execute')),
  array['stk_storage_can'], 'the storage check is the only private stock function a client can run');
select is((select public from storage.buckets where id = 'stk-test-files'), false, 'the photo bucket is private');
select is((select count(*)::integer from pg_policy p where p.polrelid = 'storage.objects'::regclass and p.polname like 'stk\_%'), 3, 'photo files: read, upload and delete policies, none for update');

-- 2. บัญชี ---------------------------------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('8f610000-0000-0000-0000-000000000001', 'stk-admin@test.local', '{}'), ('8f610000-0000-0000-0000-000000000002', 'stk-wh@test.local', '{}'),
  ('8f610000-0000-0000-0000-000000000003', 'stk-gm@test.local', '{}'), ('8f610000-0000-0000-0000-000000000004', 'mnplab001-stk@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id, is_active) values
  ('8f610000-0000-0000-0000-000000000101', 'STK-ADMIN', 'Stock', 'Admin', 'stk-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8f610000-0000-0000-0000-000000000001', true),
  ('8f610000-0000-0000-0000-000000000102', 'STK-WH', 'Real', 'Warehouse', 'stk-wh@test.local', 'Staff',
   (select id from public.departments where code = 'WH'), (select id from public.roles where code = 'staff'), '8f610000-0000-0000-0000-000000000002', true),
  ('8f610000-0000-0000-0000-000000000103', 'STK-GM', 'Real', 'Manager', 'stk-gm@test.local', 'General Manager',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'general_manager'), '8f610000-0000-0000-0000-000000000003', true),
  ('8f610000-0000-0000-0000-000000000104', 'MNPLAB001', 'Lab', 'Only', 'mnplab001-stk@test.local', 'LAB',
   (select id from public.departments where code = 'QA'), (select id from public.roles where code = 'staff'), '8f610000-0000-0000-0000-000000000004', true);
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;

-- ชุดนำเข้าเล็ก: 2 คลัง 2 สินค้า (บาร์โค้ดซ้ำกัน) · รับ 10 จ่าย 3 นับเหลือ 5 ร่างจ่าย 2 · ยอด StoDo ของ g1/s1 = 6 (ต่างจากเอกสาร 1) และ g2/s2 = -1
select set_config('test.payload', $json${
  "fileName": "sample.bp2", "backupDate": "2026-12-17",
  "expected": {"goods": 2, "stores": 2, "partners": 2, "tags": 1, "documents": 4, "incoming": 1, "outgoing": 2, "counts": 1, "transfers": 0, "drafts": 1, "lines": 4, "stockRows": 2, "totalQuantity": 5, "negative": 1},
  "stores": [["s1", "1", "Store 1", "#aa0000"], ["s2", "2", "Store 2", null]], "tags": [["t1", "Zone", null]],
  "partners": [["p1", "supplier", "Supplier", "", ""], ["p2", "customer", "Customer", "", ""]],
  "goods": [["g1", "101", "Item 1", "", "123456789012", "", "pcs", 0], ["g2", "102", "Item 2", "", "123456789012", "", "", 0]],
  "goodsTags": [["g1", "t1"]], "stock": [["g1", "s1", 6, 8], ["g2", "s2", -1, 0]],
  "documents": [["d1", "in", "N1", "2026-01-01", "s1", null, "p1", true, false, "", 1767225600000], ["d2", "out", "N2", "2026-01-02", "s1", null, "p2", false, false, "", 1767312000000],
                ["d3", "count", "N3", "2026-01-03", "s1", null, null, true, false, "", 1767398400000], ["d4", "out", "N2", "2026-01-04", "s1", null, "p2", false, true, "", 1767484800000]],
  "lines": [["l1", "d1", 1, "g1", 10, null, null], ["l2", "d2", 1, "g1", 3, null, null], ["l3", "d3", 1, "g1", 5, null, -2], ["l4", "d4", 1, "g1", 2, null, null]]
}$json$, true);
select set_config('test.g1', md5('stodo:goods:g1')::uuid::text, true), set_config('test.g2', md5('stodo:goods:g2')::uuid::text, true),
       set_config('test.s1', md5('stodo:store:s1')::uuid::text, true), set_config('test.s2', md5('stodo:store:s2')::uuid::text, true);
-- ยอดของสินค้า x คลัง ผ่าน snapshot
create function pg_temp.bal(p_goods text, p_store text) returns numeric language sql as $$
  select (r ->> 2)::numeric from jsonb_array_elements(public.app_stk_snapshot() -> 'balances' -> 'rows') r
  where r ->> 0 = current_setting('test.' || p_goods) and r ->> 1 = current_setting('test.' || p_store)
$$;
-- เอกสารหนึ่งบรรทัดของ g1
create function pg_temp.doc(p_n integer, p_type text, p_qty numeric, p_extra jsonb default '{}') returns jsonb language sql as $$
  select public.app_stk_save_document(jsonb_build_object('id', '8f620000-0000-0000-0000-' || lpad(p_n::text, 12, '0'), 'revision', null, 'type', p_type, 'docNo', '', 'docDate', '2026-12-17',
    'storeId', current_setting('test.s1'), 'lines', jsonb_build_array(jsonb_build_object('goodsId', current_setting('test.g1'), 'quantity', p_qty))) || p_extra)
$$;
-- ผู้จัดการ (20270225010000): เข้าเป็นบัญชีทดสอบนั้น แล้วบันทึก แก้ไข ยกเลิกเอกสาร เพิ่มสินค้า และเพิ่มรูป
create function pg_temp.manager_writes(p_persona text, p_n integer, p_label text) returns setof text language plpgsql as $fn$
declare
  v_doc text := '8f620000-0000-0000-0000-' || lpad(p_n::text, 12, '0');
  v_goods text := '8f630000-0000-0000-0000-' || lpad(p_n::text, 12, '0');
  v_photo text := '8f640000-0000-0000-0000-' || lpad(p_n::text, 12, '0');
  v_path text := v_goods || '/' || v_photo;
begin
  perform public.app_sandbox_enter(current_setting('test.p_' || p_persona)::uuid);
  return next is(public.app_stk_snapshot() -> 'access', '{"canWrite": true, "canImport": true}'::jsonb, p_label || ' may record');
  return next is(pg_temp.doc(p_n, 'in', 2) ->> 'status', 'posted', p_label || ' records a document');
  return next is((pg_temp.doc(p_n, 'in', 3, '{"revision": 1}') ->> 'revision')::integer, 2, p_label || ' edits a document');
  return next is(public.app_stk_cancel_document(v_doc::uuid, 2) ->> 'status', 'cancelled', p_label || ' cancels a document');
  return next is(public.app_stk_save_goods(jsonb_build_array(jsonb_build_object('id', v_goods, 'revision', null, 'name', 'Manager goods ' || p_n))) ->> 'saved', '1', p_label || ' saves goods');
  return next lives_ok(format($q$ insert into storage.objects (bucket_id, name, owner_id) select 'stk-test-files', %L || x, '8f610000-0000-0000-0000-000000000001' from unnest(array['.jpg', '_t.jpg']) x $q$, v_path),
    p_label || ' uploads a photo');
  return next is(public.app_stk_photo_add(v_photo::uuid, v_goods::uuid, v_path || '.jpg', v_path || '_t.jpg', true, repeat('b', 64)) ->> 'duplicate', 'false', p_label || ' adds a photo row');
end
$fn$;

-- 3. ใครเข้าได้ -----------------------------------------------------------------------------------------------------
set local role anon;
select throws_ok('select public.app_stk_snapshot()', '42501', null, 'anon cannot read stock');
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok('select public.app_stk_snapshot()', 'AUTH_REQUIRED', 'a session is required');
select set_config('request.jwt.claims', '{"sub":"8f610000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_ok('select public.app_stk_snapshot()', 'STK_TEST_MODE_ONLY', 'a real warehouse employee cannot read outside test mode');
select throws_ok($$ select pg_temp.doc(1, 'in', 1) $$, 'STK_TEST_MODE_ONLY', 'a real warehouse employee cannot write outside test mode');
select set_config('request.jwt.claims', '{"sub":"8f610000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok('select public.app_stk_snapshot()', 'STK_TEST_MODE_ONLY', 'the admin cannot read outside test mode');
select throws_ok($$ select public.app_stk_import_stodo(current_setting('test.payload')::jsonb) $$, 'STK_TEST_MODE_ONLY', 'the admin cannot import outside test mode');
select set_config('request.jwt.claims', '{"sub":"8f610000-0000-0000-0000-000000000003","role":"authenticated"}', true);
select throws_ok('select public.app_stk_snapshot()', 'STK_TEST_MODE_ONLY', 'a real general manager cannot read outside test mode');
select throws_ok($$ select pg_temp.doc(1, 'in', 1) $$, 'STK_TEST_MODE_ONLY', 'a real general manager cannot write outside test mode');
select is(private.stk_storage_can(current_setting('test.g1') || '/8f640000-0000-0000-0000-000000000009.jpg', 'upload'), false, 'a real general manager cannot upload outside test mode');
select set_config('request.jwt.claims', '{"sub":"8f610000-0000-0000-0000-000000000004","role":"authenticated"}', true);
select throws_ok('select public.app_stk_snapshot()', 'LAB_ONLY_ACCOUNT', 'a lab-only account cannot read stock');
select throws_ok($$ select pg_temp.doc(1, 'in', 1) $$, 'LAB_ONLY_ACCOUNT', 'a lab-only account cannot write stock');
select set_config('request.jwt.claims', '{"sub":"8f610000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok('select * from public.stk_goods', '42501', null, 'tables cannot be read directly');

select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok('select public.app_stk_snapshot()', 'STK_FORBIDDEN', 'another department does not see the module');
select throws_ok('select public.app_stk_documents()', 'STK_FORBIDDEN', 'another department does not see the documents');
select throws_ok($$ select pg_temp.doc(1, 'in', 1) $$, 'STK_FORBIDDEN', 'another department cannot record');
select throws_ok($$ select public.app_stk_import_stodo(current_setting('test.payload')::jsonb) $$, 'STK_FORBIDDEN', 'another department cannot import');
select throws_ok($$ select public.app_sandbox_purge_stk() $$, 'STK_FORBIDDEN', 'another department cannot purge');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok('select public.app_stk_snapshot()', 'STK_FORBIDDEN', 'the manager of another department does not see the module');
select throws_ok($$ select pg_temp.doc(1, 'in', 1) $$, 'STK_FORBIDDEN', 'the manager of another department cannot record');
select public.app_sandbox_enter(current_setting('test.p_sbx_wh_staff')::uuid);
select is(public.app_stk_snapshot() -> 'access' ->> 'canWrite', 'true', 'warehouse staff may record');

-- 4. นำเข้า ---------------------------------------------------------------------------------------------------------
select throws_ok($$ select public.app_stk_import_stodo(jsonb_set(current_setting('test.payload')::jsonb, '{expected,lines}', '9')) $$, 'STK_IMPORT_MISMATCH', 'a wrong control total stops the import');
select is(jsonb_array_length(public.app_stk_snapshot() -> 'goods' -> 'rows'), 0, 'nothing is left of a stopped import');
select is(public.app_stk_import_stodo(current_setting('test.payload')::jsonb) - 'version',
  '{"totals": {"goods": 2, "stores": 2, "partners": 2, "tags": 1, "documents": 4, "incoming": 1, "outgoing": 2, "counts": 1, "transfers": 0, "drafts": 1, "lines": 4, "stockRows": 2, "totalQuantity": 5, "negative": 1},
    "adjustments": {"rows": 2, "net": 0, "documents": 2}, "negative": 1, "removedFiles": [], "duplicates": {"names": 0, "barcodeGroups": 1, "barcodeGoods": 2}}'::jsonb,
  'the import reports totals, adjustments and duplicates');
select is(pg_temp.bal('g1', 's1'), 6::numeric, 'the StoDo balance wins over the replayed documents');
select is(pg_temp.bal('g2', 's2'), -1::numeric, 'a negative StoDo balance is imported as it is');
select is((public.app_stk_documents('{"type":"adjust"}') ->> 'total')::integer, 2, 'the differences are visible as adjustment documents');
select is((select array_agg((r ->> 'balance')::numeric) from jsonb_array_elements(public.app_stk_goods_moves(current_setting('test.g1')::uuid) -> 'rows') r), array[6, 5, 7, 10]::numeric[], 'the movement history replays newest first');
select lives_ok($$ select public.app_stk_import_stodo(current_setting('test.payload')::jsonb) $$, 'an untouched import can be repeated');
select throws_ok($$ select public.app_stk_set_paid(md5('stodo:adjust:' || current_setting('test.s1')::uuid)::uuid, true, 1) $$, 'STK_FORBIDDEN', 'an adjustment document cannot be changed');

-- 5. เอกสาร ---------------------------------------------------------------------------------------------------------
select is(pg_temp.doc(1, 'in', 5) ->> 'docNo', 'IN2612-0001', 'an empty number is filled automatically');
select is(pg_temp.bal('g1', 's1'), 11::numeric, 'incoming adds');
select is((pg_temp.doc(1, 'in', 5) ->> 'revision')::integer, 1, 'sending the same document again returns it');
select is(pg_temp.bal('g1', 's1'), 11::numeric, 'a replay does not add twice');
select throws_ok($$ select pg_temp.doc(1, 'in', 6) $$, 'STK_STALE', 'the same id with other content is refused');
select is(pg_temp.doc(1, 'in', 4, '{"revision": 1}') -> 'balances' -> 0 ->> 2, '10.0000', 'an edit moves only the difference');
select throws_ok($$ select pg_temp.doc(1, 'in', 4, '{"revision": 1}') $$, 'STK_STALE', 'an old revision is refused');
select is(public.app_stk_document('8f620000-0000-0000-0000-000000000001') #>> '{events,1,changes,before,lines,0,quantity}', '5.0000', 'the history keeps the old quantity');
select throws_ok($$ select pg_temp.doc(2, 'out', 11) $$, 'STK_INSUFFICIENT', 'outgoing cannot go below zero');
select is(pg_temp.bal('g1', 's1'), 10::numeric, 'a refused document changes nothing');
select throws_ok($$ select public.app_stk_document('8f620000-0000-0000-0000-000000000002') $$, 'STK_NOT_FOUND', 'a refused document is not stored');
select throws_ok($$ select pg_temp.doc(3, 'transfer', 1, jsonb_build_object('destStoreId', current_setting('test.s1'))) $$, 'STK_INVALID', 'a transfer needs two stores');
select lives_ok($$ select pg_temp.doc(3, 'transfer', 4, jsonb_build_object('destStoreId', current_setting('test.s2'))) $$, 'a transfer is recorded');
select is(array[pg_temp.bal('g1', 's1'), pg_temp.bal('g1', 's2')], array[6, 4]::numeric[], 'a transfer moves between two stores');
select lives_ok($$ select pg_temp.doc(4, 'out', 100, '{"draft": true}') $$, 'a draft may exceed the stock');
select is(pg_temp.bal('g1', 's1'), 6::numeric, 'a draft does not move stock');
select throws_ok($$ select public.app_stk_post_draft('8f620000-0000-0000-0000-000000000004', 1) $$, 'STK_INSUFFICIENT', 'posting a draft checks the stock');
select lives_ok($$ select pg_temp.doc(4, 'out', 2, '{"revision": 1}') $$, 'a draft can be edited');
select is(public.app_stk_post_draft('8f620000-0000-0000-0000-000000000004', 2) ->> 'status', 'posted', 'a draft becomes a document');
select is(pg_temp.bal('g1', 's1'), 4::numeric, 'a posted draft moves stock');
select throws_ok($$ select public.app_stk_post_draft('8f620000-0000-0000-0000-000000000004', 3) $$, 'STK_NOT_DRAFT', 'a document is posted once');
select is((pg_temp.doc(5, 'count', 9) #> '{lines,0}') - array['id', 'goodsId'], '{"quantity": 9.0000, "previousQuantity": 4.0000, "difference": 5.0000}'::jsonb, 'a count stores the previous quantity and the difference');
select is(pg_temp.bal('g1', 's1'), 9::numeric, 'a count replaces the balance');
select lives_ok($$ select pg_temp.doc(6, 'in', 1) $$, 'a later document');
select is(pg_temp.doc(5, 'count', 7, '{"revision": 1}') #>> '{lines,0,previousQuantity}', '4.0000', 'editing a count keeps its previous quantity');
select is(pg_temp.bal('g1', 's1'), 8::numeric, 'editing a count corrects only the counted part');
select throws_ok($$ select pg_temp.doc(7, 'in', 0) $$, 'STK_INVALID', 'a zero quantity is refused');
select throws_ok($$ select pg_temp.doc(7, 'in', 1.00001) $$, 'STK_INVALID', 'more than four decimals are refused');
select throws_ok($$ select pg_temp.doc(7, 'in', 1, jsonb_build_object('partnerId', md5('stodo:partner:p2')::uuid)) $$, 'STK_INVALID', 'a customer cannot be the supplier of an incoming document');
select throws_ok($$ select pg_temp.doc(7, 'adjust', 1) $$, 'STK_INVALID', 'clients cannot create adjustment documents');
select is(public.app_stk_set_paid('8f620000-0000-0000-0000-000000000006', true, 1) ->> 'isPaid', 'true', 'a document can be marked paid');
select is(public.app_stk_cancel_document('8f620000-0000-0000-0000-000000000006', 2, 'wrong') ->> 'cancelReason', 'wrong', 'cancelling keeps the reason');
select is(pg_temp.bal('g1', 's1'), 7::numeric, 'cancelling returns the stock');
select throws_ok($$ select public.app_stk_cancel_document('8f620000-0000-0000-0000-000000000006', 3) $$, 'STK_CANCELLED', 'a cancelled document is closed');
select is((select sum((r ->> 'closing')::numeric) from jsonb_array_elements(public.app_stk_movement_report('2026-12-17', '2026-12-17') -> 'rows') r), 10::numeric, 'the report closes on the current balance');
select ok(not exists (select 1 from jsonb_array_elements(public.app_stk_movement_report('2026-01-02', '2026-12-17', current_setting('test.s1')::uuid) -> 'rows') r
                      where (r ->> 'opening')::numeric + (r ->> 'incoming')::numeric - (r ->> 'outgoing')::numeric + (r ->> 'transferIn')::numeric - (r ->> 'transferOut')::numeric + (r ->> 'adjusted')::numeric <> (r ->> 'closing')::numeric),
  'opening plus the movements equals closing');

-- 6. สินค้าและทะเบียน --------------------------------------------------------------------------------------------------
select throws_ok($$ select public.app_stk_save_goods(jsonb_build_array(jsonb_build_object('id', current_setting('test.g1'), 'revision', 1, 'isActive', false))) $$, 'STK_GOODS_HAS_STOCK', 'goods with stock cannot be closed');
select throws_ok($$ select public.app_stk_save_goods('[{"id":"8f630000-0000-0000-0000-000000000001","revision":null,"name":"A"},{"id":"8f630000-0000-0000-0000-000000000002","revision":null,"name":" "}]') $$, 'STK_INVALID', 'one bad row refuses the whole batch');
select is(public.app_stk_save_goods('[{"id":"8f630000-0000-0000-0000-000000000001","revision":null,"name":"A","barcode":"123456789012"}]') ->> 'saved', '1', 'a repeated barcode is allowed');
select is(public.app_stk_save_goods('[{"id":"8f630000-0000-0000-0000-000000000001","revision":1,"unit":"box"}]') ->> 'saved', '1', 'a partial edit is allowed');
select is((select r ->> 1 from jsonb_array_elements(public.app_stk_snapshot() -> 'goods' -> 'rows') r where r ->> 0 = '8f630000-0000-0000-0000-000000000001'), 'A', 'fields that are not sent keep their value');
select throws_ok($$ select public.app_stk_save_store(jsonb_build_object('id', current_setting('test.s1'), 'name', 'Store 1', 'isActive', false)) $$, 'STK_GOODS_HAS_STOCK', 'a store with stock cannot be closed');

-- 7. รูป ------------------------------------------------------------------------------------------------------------
select set_config('test.photo', current_setting('test.g1') || '/8f640000-0000-0000-0000-000000000001', true);
select throws_ok($$ select public.app_stk_photo_add('8f640000-0000-0000-0000-000000000001', current_setting('test.g1')::uuid, current_setting('test.photo') || '.jpg', current_setting('test.photo') || '_t.jpg', true, repeat('a', 64)) $$,
  'STK_INVALID', 'a photo must be uploaded first');
select lives_ok($$ insert into storage.objects (bucket_id, name, owner_id) select 'stk-test-files', current_setting('test.photo') || x, '8f610000-0000-0000-0000-000000000001' from unnest(array['.jpg', '_t.jpg']) x $$, 'warehouse staff upload a photo');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id) values ('stk-test-files', 'free/name.jpg', '8f610000-0000-0000-0000-000000000001') $$, '42501', null, 'other file names are refused');
select is(public.app_stk_photo_add('8f640000-0000-0000-0000-000000000001', current_setting('test.g1')::uuid, current_setting('test.photo') || '.jpg', current_setting('test.photo') || '_t.jpg', true, repeat('a', 64)) ->> 'duplicate', 'false', 'the photo is registered');
select is(public.app_stk_photo_add('8f640000-0000-0000-0000-000000000002', current_setting('test.g1')::uuid, 'x', 'y', true, repeat('a', 64)) ->> 'duplicate', 'true', 'the same picture is not stored twice');
select is(private.stk_storage_can(current_setting('test.photo') || '.jpg', 'delete'), false, 'a registered file cannot be deleted');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select is((select count(*)::integer from storage.objects where bucket_id = 'stk-test-files'), 0, 'another department does not see the photos');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id) values ('stk-test-files', current_setting('test.g1') || '/8f640000-0000-0000-0000-000000000009.jpg', '8f610000-0000-0000-0000-000000000001') $$, '42501', null, 'another department cannot upload');
select public.app_sandbox_enter(current_setting('test.p_sbx_wh_staff')::uuid);

-- 8. นำเข้าซ้ำเมื่อมีงานในโมดูล และล้างข้อมูล ------------------------------------------------------------------------------------
select throws_ok($$ select public.app_stk_import_stodo(current_setting('test.payload')::jsonb) $$, 'STK_IMPORT_HAS_LOCAL', 'a new import does not silently drop documents recorded here');
select lives_ok($$ select public.app_stk_import_stodo(current_setting('test.payload')::jsonb, true) $$, 'a confirmed import replaces them');
select is(pg_temp.bal('g1', 's1'), 6::numeric, 'the balance is the StoDo balance again');
-- ใบนับที่นำเข้า (ไม่มียอดก่อนนับ มีแต่ส่วนต่าง): แก้แค่หมายเหตุ ยอดต้องไม่ขยับ
select is(pg_temp.doc(0, 'count', 5, jsonb_build_object('id', md5('stodo:document:d3')::uuid, 'revision', 1, 'docDate', '2026-01-03', 'note', 'checked')) #>> '{lines,0,difference}', '-2.0000',
  'editing an imported count without changing the quantity keeps its difference');
select is(pg_temp.bal('g1', 's1'), 6::numeric, 'and leaves the balance alone');
select lives_ok($$ select public.app_stk_import_stodo(current_setting('test.payload')::jsonb, true) $$, 'the import can be repeated');
select public.app_stk_save_partner('{"id":"8f650000-0000-0000-0000-000000000001","kind":"customer","name":"Added here"}');
select throws_ok($$ select public.app_stk_import_stodo(current_setting('test.payload')::jsonb) $$, 'STK_IMPORT_HAS_LOCAL', 'a partner, store or tag added here also asks before a new import');
select lives_ok($$ select public.app_stk_import_stodo(current_setting('test.payload')::jsonb, true) $$, 'and is replaced once confirmed');
select is(jsonb_array_length(public.app_stk_snapshot() -> 'photos' -> 'rows'), 1, 'photos of goods that still exist are kept');
select is(jsonb_array_length(public.app_sandbox_purge_stk() -> 'files'), 2, 'the purge returns the files to delete');
select is(jsonb_array_length(public.app_stk_snapshot() -> 'goods' -> 'rows'), 0, 'the purge empties the module');

-- 9. ผู้จัดการทั่วไป ผู้จัดการโรงงาน ผู้ช่วยผู้จัดการโรงงาน เขียนได้เหมือน WH (20270225010000) -----------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_mgt_gm')::uuid);
select lives_ok($$ select public.app_stk_import_stodo(current_setting('test.payload')::jsonb) $$, 'the general manager imports a StoDo backup');
select pg_temp.manager_writes('sbx_mgt_gm', 101, 'the general manager');
select pg_temp.manager_writes('sbx_ft_fm', 102, 'the factory manager');
select pg_temp.manager_writes('sbx_ft_afm', 103, 'the assistant factory manager');
select is(pg_temp.bal('g1', 's1'), 6::numeric, 'the cancelled manager documents returned their stock');
select is(private.stk_storage_can('8f630000-0000-0000-0000-000000000103/8f640000-0000-0000-0000-000000000103.jpg', 'delete'), false, 'a manager cannot delete a registered file either');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select pg_temp.doc(104, 'in', 1) $$, 'STK_FORBIDDEN', 'another department still cannot record');
select throws_ok($$ select public.app_stk_cancel_document('8f620000-0000-0000-0000-000000000101', 3) $$, 'STK_FORBIDDEN', 'another department still cannot cancel');
select is(private.stk_storage_can('8f630000-0000-0000-0000-000000000101/8f640000-0000-0000-0000-000000000109.jpg', 'upload'), false, 'another department still cannot upload');
select public.app_sandbox_enter(current_setting('test.p_sbx_ft_fm')::uuid);
select is(jsonb_array_length(public.app_sandbox_purge_stk() -> 'files'), 8, 'the factory manager purges the test data');

reset role;
select ok((select count(*) > 10 and bool_and(a.actor_id = '8f610000-0000-0000-0000-000000000101'
                                             and a.metadata ->> 'persona_employee_no' in ('SBX-WH-STAFF', 'SBX-MGT-GM', 'SBX-FT-FM', 'SBX-FT-AFM')) from public.audit_logs a where a.action like 'STK\_%'),
  'the audit log names the real account and the test account');
select is((select array_agg(distinct a.metadata ->> 'persona_employee_no' order by a.metadata ->> 'persona_employee_no') from public.audit_logs a where a.action = 'STK_DOCUMENT_CANCEL'),
  array['SBX-FT-AFM', 'SBX-FT-FM', 'SBX-MGT-GM', 'SBX-WH-STAFF'], 'a cancel by a manager is logged under that test account');
select is((select count(*)::integer from private.lab_only_unguarded_functions()), 0, 'every callable public function keeps the lab-only guard');
select * from finish();
rollback;
