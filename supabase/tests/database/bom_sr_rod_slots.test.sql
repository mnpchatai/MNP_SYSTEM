-- คลังยางเส้นยาว SR: ล็อตเดียวเก็บได้หลายช่อง + หน่วยความยาวของยางเส้นยาว (20270301010000_bom_sr_rod_slots.sql)
-- ตรวจทั้งฝั่งอนุญาตและปฏิเสธ: โครงสร้าง (bom_rod_moves.slot, kind relocate, ดัชนี, ตารางยังปิดการเข้าถึงตรง) · ข้อมูลเดิม (backfill ช่อง / lengthUnit)
-- · receiveRods / receiveRodsOpening แบ่งหลายช่อง (ผลรวมไม่ตรง ช่องซ้ำ ล็อตกักมีสองช่อง ถูกปฏิเสธ) · setRodLocation ย้ายช่องบางส่วน / ย้ายเกิน / ผู้ไม่มีสิทธิ์ / รูปเก่า
-- · issueRods ระบุช่อง / จ่ายเกินช่อง / client เก่าไม่ระบุช่อง (แบ่งตามเลขช่อง A-2 ก่อน A-10) · reverseRodIssue คัดลอกช่อง · adjustRods (ระบุช่อง / ไม่ระบุ / ต้องระบุ)
-- · ปล่อยผลิตหยิบตามช่อง และเปิดใบกลับคงช่อง · ชุดเรคอร์ด rodMoves มี slot · rubber.lengthUnit รับ mm / cm / m และปฏิเสธอื่น
-- ข้อควรระวัง: ถ้าอ่านตารางตรงในนาม authenticated จะเกิด 42501 และทำให้ทั้งไฟล์ล้ม ("No plan found") อ่านตารางด้วย reset role เท่านั้น (ตรวจการปฏิเสธด้วย throws_ok)
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้าง สิทธิ์ ตัวช่วย ---------------------------------------------------------------------------------------------------------
select is((select format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || pg_get_expr(d.adbin, d.adrelid)
           from pg_attribute a join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
           where a.attrelid = 'public.bom_rod_moves'::regclass and a.attname = 'slot' and not a.attisdropped),
  'text:true:''''::text', 'the move table has slot (not null, empty by default)');
select ok(exists (select 1 from pg_constraint c where c.conrelid = 'public.bom_rod_moves'::regclass and c.conname = 'bom_rod_moves_slot_check'
                  and pg_get_constraintdef(c.oid) like '%char_length(slot) <= 40%'), 'a slot is at most 40 characters');
select ok(exists (select 1 from pg_indexes i where i.schemaname = 'public' and i.indexname = 'bom_rod_moves_bucket_idx'
                  and i.indexdef like '%(lot_id, owner_order_pk, slot)%'), 'the bucket index covers (lot, owner, slot)');
select ok(exists (select 1 from pg_constraint c where c.conrelid = 'public.bom_rod_moves'::regclass and c.conname = 'bom_rod_moves_kind_check' and pg_get_constraintdef(c.oid) like '%relocate%')
      and exists (select 1 from pg_constraint c where c.conrelid = 'public.bom_rod_moves'::regclass and c.conname = 'bom_rod_moves_shape_check' and pg_get_constraintdef(c.oid) like '%relocate%'),
  'the kind and shape checks know the relocate move');
select is((select count(*) from pg_class c where c.oid in ('public.bom_rod_lots'::regclass, 'public.bom_rod_moves'::regclass) and c.relrowsecurity), 2::bigint,
  'both store tables still have RLS enabled');
select ok(not exists (
    select 1 from unnest(array['anon', 'authenticated']) r(role), unnest(array['public.bom_rod_lots', 'public.bom_rod_moves']) t(name),
                  unnest(array['select', 'insert', 'update', 'delete']) p(priv)
    where has_table_privilege(r.role, t.name, p.priv)),
  'anon and authenticated still have no direct table privilege on the store tables');
select ok(exists (select 1 from pg_policy p where p.polrelid = 'public.bom_rod_moves'::regclass and p.polname = 'bom_rod_moves_no_direct_access')
      and exists (select 1 from pg_policy p where p.polrelid = 'public.bom_rod_moves'::regclass and p.polname = 'lab_only_no_access' and not p.polpermissive),
  'the move table keeps the deny-all and the restrictive lab-only policies');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
           where p.oid in ('private.bom_rod_credit(uuid,text,public.bom_rod_lots)'::regprocedure,
                           'private.bom_rod_credit_slots(uuid,text,public.bom_rod_lots,jsonb)'::regprocedure,
                           'private.bom_rod_slots(jsonb,numeric)'::regprocedure, 'private.bom_rod_slot_balance(uuid,uuid,text)'::regprocedure,
                           'private.bom_rod_slot_total(uuid,text)'::regprocedure,
                           'private.bom_rod_save_lots(public.employees,text,boolean,text,jsonb)'::regprocedure,
                           'private.bom_rod_save_moves(public.employees,boolean,text,jsonb)'::regprocedure,
                           'private.bom_rod_take(uuid,jsonb,jsonb,uuid)'::regprocedure, 'private.bom_rod_return(uuid,uuid)'::regprocedure,
                           'private.bom_records(bigint)'::regprocedure, 'private.bom_save_items(uuid,jsonb,bigint,bigint)'::regprocedure)),
  'the new and replaced store functions are security definer with an empty search_path');
select ok(not exists (
    select 1 from pg_proc p
    where p.pronamespace = 'private'::regnamespace and (p.proname like 'bom\_rod\_%' or p.proname in ('bom_slot_sort_key', 'bom_records', 'bom_save_items'))
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))),
  'clients cannot call the slot helpers or the replaced writers directly');
select is((select count(*)::integer from private.lab_only_unguarded_functions()), 0, 'every callable public function keeps the lab-only guard');
select is((select array_agg(s order by private.bom_slot_sort_key(s) collate "C") from unnest(array['A-10', 'A-2', 'B-1', 'A-1', 'C', 'A-100', '']) s),
  array['', 'A-1', 'A-2', 'A-10', 'A-100', 'B-1', 'C'], 'slots sort in natural order (A-2 before A-10)');
select is(private.bom_slot_sort_key('A-2'), 'A-0000000002', 'a digit run is left-padded to ten digits');
select ok(position($$'slot', m.slot$$ in pg_get_functiondef('private.bom_records(bigint)'::regprocedure)) > 0
      and position('rf_cost_viewer' in pg_get_functiondef('private.bom_records(bigint)'::regprocedure)) > 0
      and position('p_since = -2' in pg_get_functiondef('private.bom_records(bigint)'::regprocedure)) > 0,
  'bom_records has slot in its move records and keeps the cost and slim-snapshot edits of the earlier migrations');
select ok(position('lengthUnit' in pg_get_functiondef('private.bom_save_items(uuid,jsonb,bigint,bigint)'::regprocedure)) > 0
      and position('rf_cost_viewer' in pg_get_functiondef('private.bom_save_items(uuid,jsonb,bigint,bigint)'::regprocedure)) > 0,
  'bom_save_items knows lengthUnit and keeps the cost rule');

-- 2. ข้อจำกัดของตารางและข้อมูลเดิม (ใส่ตรง ข้อมูลจริง ยังไม่มี claims) ------------------------------------------------------------------------
insert into public.bom_orders (pi_no, customer, country, order_type, ordered_at, wh_due) values ('REAL-SL-PI', 'ลูกค้าจริง', 'TH', 'SA', 1762300000000, 1762400000000);
insert into public.bom_rod_lots (lot_no, item_code, uom, qty_sent, status, qty_received, received_at, location, source, source_note) values
  ('OP-REAL-SL1', 'REAL-RB', 'pcs', 5, 'stored', 5, now(), ' a-05 ', 'opening', 'ยกยอดจากการนับ'),
  ('OP-REAL-SL2', 'REAL-RB', 'pcs', 3, 'stored', 3, now(), '', 'opening', 'ยกยอดจากการนับ'),
  ('OP-REAL-SL3', 'REAL-RB', 'pcs', 2, 'stored', 2, now(), 'B-07', 'opening', 'ยกยอดจากการนับ');
insert into public.bom_rod_moves (lot_id, item_code, kind, qty)
select l.id, 'REAL-RB', 'receive', l.qty_received from public.bom_rod_lots l where not l.is_test and l.lot_no like 'OP-REAL-SL%';
insert into public.bom_items (code, kind, name, owner_dept, uom, rubber) values
  ('REAL-RB-U1', 'RB', 'เส้นจริง 1', 'RB', 'pcs', '{"lengthMm":216}'),
  ('REAL-RB-U2', 'RB', 'เส้นจริง 2', 'RB', 'pcs', '{"lengthMm":3,"lengthUnit":"m"}'),
  ('REAL-RB-U3', 'RB', 'เส้นจริง 3', 'RB', 'pcs', null),
  ('REAL-SE-U1', 'SE', 'ชิ้นจริง 1', 'GR', 'pcs', '{"lengthMm":204,"holeMm":10}'),
  ('REAL-FG-U1', 'FG', 'สินค้าจริง 1', 'PK', 'set', null);
-- ข้อมูลเดิมของ migration (คำสั่งเดียวกัน เฉพาะแถวจริงของเทสต์นี้): หนึ่งล็อตหนึ่งช่อง · RB = cm, SE = mm
update public.bom_rod_lots set location = upper(btrim(location)) where not is_test and location <> upper(btrim(location));
update public.bom_rod_moves m set slot = upper(btrim(l.location))
from public.bom_rod_lots l
where l.id = m.lot_id and l.is_test = m.is_test and l.location <> '' and m.slot <> upper(btrim(l.location)) and not m.is_test;
update public.bom_items
set rubber = rubber || jsonb_build_object('lengthUnit', case kind when 'RB' then 'cm' else 'mm' end)
where kind in ('RB', 'SE') and rubber is not null and jsonb_typeof(rubber) = 'object' and not (rubber ? 'lengthUnit') and not is_test;
select is((select string_agg(l.lot_no || '=' || l.location || '/' || m.slot, ', ' order by l.lot_no) from public.bom_rod_lots l join public.bom_rod_moves m on m.lot_id = l.id
           where not l.is_test and l.lot_no like 'OP-REAL-SL%'),
  'OP-REAL-SL1=A-05/A-05, OP-REAL-SL2=/, OP-REAL-SL3=B-07/B-07', 'backfill: the one place of a lot becomes the slot of its moves (upper case, trimmed) · no place stays empty');
select is((select string_agg(i.code || '=' || coalesce(i.rubber ->> 'lengthUnit', '-'), ', ' order by i.code) from public.bom_items i where not i.is_test and i.code like 'REAL-%-U%'),
  'REAL-FG-U1=-, REAL-RB-U1=cm, REAL-RB-U2=m, REAL-RB-U3=-, REAL-SE-U1=mm', 'backfill: RB gets cm and SE gets mm · an existing unit and items without rubber data are kept');
select lives_ok($$ insert into public.bom_rod_moves (lot_id, item_code, kind, qty, slot, note)
  select l.id, 'REAL-RB', 'relocate', -1, 'A-05', 'ย้าย' from public.bom_rod_lots l where not l.is_test and l.lot_no = 'OP-REAL-SL1' $$,
  'a relocate row is a valid move kind');
select throws_ok($$ insert into public.bom_rod_moves (lot_id, item_code, kind, qty, slot)
  select l.id, 'REAL-RB', 'receive', 1, repeat('A', 41) from public.bom_rod_lots l where not l.is_test and l.lot_no = 'OP-REAL-SL1' $$,
  '23514', null, 'a slot is at most 40 characters');
select throws_ok($$ insert into public.bom_rod_moves (lot_id, item_code, kind, qty, for_order_pk)
  select l.id, 'REAL-RB', 'relocate', 1, o.id from public.bom_rod_lots l, public.bom_orders o where not l.is_test and l.lot_no = 'OP-REAL-SL1' and o.pi_no = 'REAL-SL-PI' $$,
  '23514', null, 'a relocate row has no order it is for');
select throws_ok($$ insert into public.bom_rod_moves (lot_id, item_code, kind, qty)
  select l.id, 'REAL-RB', 'move', 1 from public.bom_rod_lots l where not l.is_test and l.lot_no = 'OP-REAL-SL1' $$,
  '23514', null, 'an unknown move kind is refused');

-- 3. บัญชีทดสอบและตัวช่วยของเทสต์ ---------------------------------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values ('8ed00000-0000-0000-0000-000000000001', 'srslots-admin@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8ed00000-0000-0000-0000-000000000101', 'SRSLOTS-ADMIN', 'Srslots', 'Admin', 'srslots-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8ed00000-0000-0000-0000-000000000001');
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select count(set_config('test.n_' || lower(replace(employee_no, '-', '_')), first_name || ' ' || last_name, true)) from public.employees where is_test;
select is((select count(*)::integer from public.employees e join public.departments d on d.id = e.department_id join public.roles r on r.id = e.role_id
           where e.is_test and ((e.employee_no = 'SBX-SR-STAFF' and d.code = 'SR') or (e.employee_no = 'SBX-QA-STAFF' and d.code = 'QA')
                                or (e.employee_no = 'SBX-GR-STAFF' and d.code = 'GR') or (e.employee_no = 'SBX-PP-STAFF' and d.code = 'PP')
                                or (e.employee_no = 'SBX-QA-MGR' and d.code = 'QA' and r.code = 'department_manager'))), 5,
  'the personas used below belong to the departments and roles the rules name');

create schema sl_t;
grant usage on schema sl_t to authenticated;
create function sl_t.ver() returns bigint language sql stable as $$ select (public.app_bom_master() ->> 'version')::bigint $$;
create function sl_t.save(p_changes jsonb, p_action text) returns jsonb language sql volatile as $$
  select public.app_bom_save_master(p_changes, sl_t.ver(), p_action)
$$;
create function sl_t.lot(p_no text) returns jsonb language sql stable as $$
  select l from jsonb_array_elements(public.app_bom_master() -> 'rodLots') l where l ->> 'lotNo' = p_no
$$;
create function sl_t.lot_id(p_no text) returns text language sql stable as $$ select sl_t.lot(p_no) ->> 'id' $$;
create function sl_t.order_row(p_no text) returns jsonb language sql stable as $$
  select o from jsonb_array_elements(public.app_bom_master() -> 'orders') o where o ->> 'id' = p_no
$$;
-- ยอดแต่ละช่องของถัง (ล็อต, เลข PI เจ้าของ | null = สต็อกกลาง) เป็นข้อความ 'A-10:30 A-2:20' เรียงช่องตาม collate "C" (ช่องยอด 0 ไม่แสดง) จากชุด rodMoves ที่ client อ่าน
create function sl_t.bk(p_lot text, p_owner text) returns text language sql stable as $$
  select coalesce(string_agg(x.s || ':' || x.q, ' ' order by x.s collate "C"), '-') from (
    select m ->> 'slot' as s, trim_scale(sum((m ->> 'qty')::numeric)) as q
    from jsonb_array_elements(public.app_bom_master() -> 'rodMoves') m
    where m ->> 'lotId' = sl_t.lot_id(p_lot) and (m ->> 'ownerOrderId') is not distinct from p_owner
    group by m ->> 'slot' having sum((m ->> 'qty')::numeric) <> 0) x
$$;
-- ยอดแต่ละช่องของล็อตรวมทุกถัง
create function sl_t.bkall(p_lot text) returns text language sql stable as $$
  select coalesce(string_agg(x.s || ':' || x.q, ' ' order by x.s collate "C"), '-') from (
    select m ->> 'slot' as s, trim_scale(sum((m ->> 'qty')::numeric)) as q
    from jsonb_array_elements(public.app_bom_master() -> 'rodMoves') m
    where m ->> 'lotId' = sl_t.lot_id(p_lot)
    group by m ->> 'slot' having sum((m ->> 'qty')::numeric) <> 0) x
$$;
create function sl_t.nmoves() returns integer language sql stable as $$ select jsonb_array_length(public.app_bom_master() -> 'rodMoves') $$;
create function sl_t.audit() returns text language sql stable as $$ select public.app_bom_audit(1) -> 0 ->> 'detail' $$;
create function sl_t.lots(p_rows jsonb, p_action text) returns jsonb language sql volatile as $$
  select sl_t.save(jsonb_build_object('rodLots', jsonb_build_object('upsert', p_rows)), p_action)
$$;
create function sl_t.moves(p_rows jsonb, p_action text) returns jsonb language sql volatile as $$
  select sl_t.save(jsonb_build_object('rodMoves', jsonb_build_object('upsert', p_rows)), p_action)
$$;
-- รับนอกใบสั่ง: { id, lotNo, itemCode, qty, note } + ส่วนที่ต่าง (location / slots) ทับด้วย ||
create function sl_t.opening(p_id text, p_lot_no text, p_qty numeric, p_extra jsonb) returns jsonb language sql volatile as $$
  select sl_t.lots(jsonb_build_array(jsonb_build_object('id', p_id, 'lotNo', p_lot_no, 'itemCode', 'RB-A', 'qty', p_qty, 'note', 'ยกยอดจากการนับคลัง') || p_extra), 'receiveRodsOpening')
$$;
-- รับล็อตของใบ: { id, qtyReceived, qc } + ส่วนที่ต่าง
create function sl_t.receive(p_no text, p_qty numeric, p_result text, p_extra jsonb) returns jsonb language sql volatile as $$
  select sl_t.lots(jsonb_build_array(jsonb_build_object('id', sl_t.lot_id(p_no), 'qtyReceived', p_qty,
    'qc', jsonb_build_object('values', '{}'::jsonb, 'result', p_result, 'note', case when p_result = 'fail' then 'หนาเกิน' else '' end)) || p_extra), 'receiveRods')
$$;
create function sl_t.relocate(p_no text, p_extra jsonb) returns jsonb language sql volatile as $$
  select sl_t.lots(jsonb_build_array(jsonb_build_object('id', sl_t.lot_id(p_no), 'moveId', gen_random_uuid()::text) || p_extra), 'setRodLocation')
$$;
create function sl_t.issue_row(p_id text, p_lot text, p_qty numeric, p_extra jsonb) returns jsonb language sql stable as $$
  select jsonb_build_object('id', p_id, 'kind', 'issue', 'lotId', sl_t.lot_id(p_lot), 'ownerOrderId', null, 'forOrderId', '251204-26001', 'itemCode', 'RB-A', 'qty', p_qty) || p_extra
$$;
create function sl_t.adjust_row(p_id text, p_lot text, p_qty numeric, p_extra jsonb) returns jsonb language sql stable as $$
  select jsonb_build_object('id', p_id, 'kind', 'adjust', 'lotId', sl_t.lot_id(p_lot), 'qty', p_qty, 'note', 'นับจริงไม่ตรง') || p_extra
$$;
create function sl_t.release(p_no text, p_extra jsonb, p_jobs jsonb) returns jsonb language sql volatile as $$
  select sl_t.save(jsonb_build_object(
    'orders', jsonb_build_object('upsert', jsonb_build_array(sl_t.order_row(p_no) || p_extra || '{"status":"released"}'::jsonb)),
    'jobs', jsonb_build_object('upsert', p_jobs)), 'releaseOrder')
$$;
create function sl_t.free(p_code text) returns numeric language sql stable security definer set search_path = '' as $$
  select private.bom_rod_free(p_code)
$$;

-- 4. ข้อมูลตั้งต้น: ชิ้น RB / SE / FG · ใบ 26001 ปล่อยผลิต 26002 ร่าง · ล็อตของใบสามล็อต (รอรับ) ---------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"8ed00000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select set_config('test.ord', '{"id":"X","customer":"ACME","country":"TH","orderType":"SA","orderedAt":1762387200000,"whDue":1765065600000,"due":{"RB":1763000000000,"PK":1764000000000},"dueDefaults":["RB"],"revision":0,"status":"draft","items":[{"fgCode":"FG-A","qty":10,"colorSet":"A","note":""}],"explosion":[{"itemCode":"FG-A","kind":"FG","level":0,"fgQty":10,"required":10},{"itemCode":"SE-A","kind":"SE","level":1,"fgQty":10,"required":20},{"itemCode":"RB-A","kind":"RB","level":2,"fgQty":10,"required":40}],"explodedAt":null,"stockCounts":{},"note":""}', true);
select set_config('test.job', '{"id":"X","orderId":"X","dept":"RB","itemCode":"RB-A","name":"งานทดสอบ","kind":"RB","uom":"pcs","qtyPlanned":100,"qtyRequired":100,"stockCounted":null,"qtyDone":0,"qtyReject":0,"dueAt":1764201600000,"status":"queued","externalRef":null,"fgCodes":["FG-A"],"reports":[]}', true);
select sl_t.save('{"items":{"upsert":[
  {"code":"FG-A","kind":"FG","name":"สินค้า A","ownerDept":"PK","uom":"set"},
  {"code":"SE-A","kind":"SE","name":"ชิ้นยาง A","ownerDept":"GR","uom":"pcs"},
  {"code":"RB-A","kind":"RB","name":"เส้นยาง A","ownerDept":"RB","uom":"pcs","rubber":{"compound":"CP-1","color":"BK01","lengthMm":1000}}]}}'::jsonb, 'importFlat');
select sl_t.save(jsonb_build_object('orders', jsonb_build_object('upsert', jsonb_build_array(
  current_setting('test.ord')::jsonb || '{"id":"251204-26001"}'::jsonb,
  current_setting('test.ord')::jsonb || '{"id":"251204-26002"}'::jsonb))), 'createOrder');
select sl_t.release('251204-26001', '{}'::jsonb, jsonb_build_array(
  current_setting('test.job')::jsonb || '{"id":"JOB-1-RB","orderId":"251204-26001"}'::jsonb,
  current_setting('test.job')::jsonb || '{"id":"JOB-1-GR","orderId":"251204-26001","dept":"GR","itemCode":"SE-A","kind":"SE"}'::jsonb,
  current_setting('test.job')::jsonb || '{"id":"JOB-1-PK","orderId":"251204-26001","dept":"PK","itemCode":"FG-A","kind":"FG","uom":"set"}'::jsonb));
select is(sl_t.order_row('251204-26001') ->> 'status' || '/' || (sl_t.order_row('251204-26002') ->> 'status'), 'released/draft', 'one order is released and the other stays a draft');

-- ล็อตรอรับของใบ 26001 ใส่ตรง (ข้ามสาย RubberFlow ที่ตรวจใน bom_sr_rod_store.test.sql)
reset role;
insert into public.bom_rod_lots (is_test, lot_no, item_code, order_pk, job_no, wo_no, recipe_code, uom, qty_sent)
select true, v.lot_no, 'RB-A', o.id, 'JOB-1-RB', 'WO-SL', 'RC-SL', 'pcs', v.qty
from public.bom_orders o cross join (values ('FN-SL-1', 10::numeric), ('FN-SL-2', 8), ('FN-SL-3', 6), ('FN-SL-4', 4), ('FN-SL-5', 3)) as v(lot_no, qty)
where o.is_test and o.pi_no = '251204-26001';
update public.bom_master_state set version = version + 1 where is_test;
set local role authenticated;

-- 5. receiveRodsOpening: แบ่งหลายช่อง ----------------------------------------------------------------------------------------------------
select set_config('test.slots', '[{"slot":" a-10 ","qty":30},{"slot":"a-2","qty":20},{"slot":"B-1","qty":10}]', true);
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select throws_ok($$ select sl_t.opening('00000000-0000-4000-8000-000000000601', 'OP-1', 60, jsonb_build_object('slots', current_setting('test.slots')::jsonb)) $$, 'BOM_FORBIDDEN',
  'GR staff cannot take rods into the store (also with slots)');
select public.app_sandbox_enter(current_setting('test.p_sbx_sr_staff')::uuid);
select throws_ok($$ select sl_t.opening('00000000-0000-4000-8000-000000000601', 'OP-1', 59, jsonb_build_object('slots', current_setting('test.slots')::jsonb)) $$, 'BOM_ROD_SLOT_INVALID',
  'the slot quantities must add up to the quantity');
select throws_ok($$ select sl_t.opening('00000000-0000-4000-8000-000000000601', 'OP-1', 61, jsonb_build_object('slots', current_setting('test.slots')::jsonb)) $$, 'BOM_ROD_SLOT_INVALID',
  'also when they add up to less');
select throws_ok($$ select sl_t.opening('00000000-0000-4000-8000-000000000601', 'OP-1', 50, '{"slots":[{"slot":"a-2","qty":20},{"slot":" A-2 ","qty":30}]}'::jsonb) $$, 'BOM_ROD_SLOT_INVALID',
  'a slot may appear once (after trimming and upper-casing)');
select throws_ok($$ select sl_t.opening('00000000-0000-4000-8000-000000000601', 'OP-1', 10, '{"slots":[{"slot":" ","qty":10}]}'::jsonb) $$, 'BOM_ROD_SLOT_INVALID', 'a slot is not blank');
select throws_ok($$ select sl_t.opening('00000000-0000-4000-8000-000000000601', 'OP-1', 10, jsonb_build_object('slots', jsonb_build_array(jsonb_build_object('slot', repeat('A', 41), 'qty', 10)))) $$,
  'BOM_ROD_SLOT_INVALID', 'a slot is at most 40 characters');
select throws_ok($$ select sl_t.opening('00000000-0000-4000-8000-000000000601', 'OP-1', 10, '{"slots":[{"slot":"A-1","qty":0},{"slot":"A-2","qty":10}]}'::jsonb) $$, 'BOM_ROD_SLOT_INVALID',
  'a slot holds more than zero');
select throws_ok($$ select sl_t.opening('00000000-0000-4000-8000-000000000601', 'OP-1', 10, '{"slots":[{"slot":"A-1","qty":"10"}]}'::jsonb) $$, 'BOM_ROD_SLOT_INVALID', 'a slot quantity is a number');
select throws_ok($$ select sl_t.opening('00000000-0000-4000-8000-000000000601', 'OP-1', 10, '{"slots":[]}'::jsonb) $$, 'BOM_ROD_SLOT_INVALID', 'at least one slot');
select throws_ok($$ select sl_t.opening('00000000-0000-4000-8000-000000000601', 'OP-1', 21,
  jsonb_build_object('slots', (select jsonb_agg(jsonb_build_object('slot', 'S-' || g, 'qty', 1)) from generate_series(1, 21) g))) $$, 'BOM_ROD_SLOT_INVALID', 'at most 20 slots');
select throws_ok($$ select sl_t.opening('00000000-0000-4000-8000-000000000601', 'OP-1', 10, '{"slots":"A-1"}'::jsonb) $$, 'BOM_ROD_SLOT_INVALID', 'slots is a list');
select is(sl_t.nmoves(), 0, 'the refused calls wrote no move');
select set_config('test.bv', sl_t.ver()::text, true);
select set_config('test.res', sl_t.opening('00000000-0000-4000-8000-000000000601', 'OP-1', 60, jsonb_build_object('slots', current_setting('test.slots')::jsonb))::text, true);
select is(sl_t.bk('OP-1', null), 'A-10:30 A-2:20 B-1:10', 'SR takes one lot into three slots (trimmed and upper-cased), with the quantity of each');
select is((select string_agg(m ->> 'slot' || '=' || (m ->> 'qty'), ',') from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'rodMoves' -> 'upsert') m),
  'A-10=30,A-2=20,B-1=10', 'one receive row per slot, in the order sent');
select is(sl_t.lot('OP-1') ->> 'location', 'A-10', 'the lot keeps its first slot as the location');
select is(sl_t.audit(), 'rodLots +1, rodMoves +3', 'the history counts the lot and the three moves');
select is(sl_t.ver(), current_setting('test.bv')::bigint + 1, 'one BOM counter step');
-- รูปเก่า: location ช่องเดียวทั้งจำนวน
select lives_ok($$ select sl_t.opening('00000000-0000-4000-8000-000000000602', 'OP-2', 5, '{"location":" c-1 "}'::jsonb) $$, 'the old request shape (location only) still works');
select is(sl_t.bk('OP-2', null) || '/' || (sl_t.lot('OP-2') ->> 'location'), 'C-1:5/C-1', 'it is one slot with the whole quantity, upper-cased');
select lives_ok($$ select sl_t.opening('00000000-0000-4000-8000-000000000603', 'OP-3', 12, '{"location":"X-1","slots":[{"slot":"x-1","qty":7},{"slot":"x-2","qty":5}]}'::jsonb) $$,
  'slots win over location when both are sent');
select is(sl_t.bk('OP-3', null), 'X-1:7 X-2:5', 'the lot has the two slots');
select lives_ok($$ select sl_t.opening('00000000-0000-4000-8000-000000000604', 'OP-4', 20, '{"slots":[{"slot":"A-10","qty":8},{"slot":"A-2","qty":12}]}'::jsonb) $$,
  'a fourth lot with A-10 and A-2 (for the order of issuing)');

-- 6. receiveRods: ล็อตของใบแบ่งช่อง · ล็อตกักได้ช่องเดียว · QA ยอมรับใช้ lot.location ---------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select throws_ok($$ select sl_t.receive('FN-SL-1', 10, 'pass', '{"slots":[{"slot":"A-2","qty":6},{"slot":"D-1","qty":4}]}'::jsonb) $$, 'BOM_FORBIDDEN', 'GR staff cannot receive rods');
select public.app_sandbox_enter(current_setting('test.p_sbx_sr_staff')::uuid);
select throws_ok($$ select sl_t.receive('FN-SL-1', 10, 'pass', '{"slots":[{"slot":"A-2","qty":6},{"slot":"D-1","qty":3}]}'::jsonb) $$, 'BOM_ROD_SLOT_INVALID', 'the slot quantities must add up to the quantity received');
select throws_ok($$ select sl_t.receive('FN-SL-1', 10, 'pass', '{"slots":[{"slot":"A-2","qty":6},{"slot":"a-2","qty":4}]}'::jsonb) $$, 'BOM_ROD_SLOT_INVALID', 'a slot may appear once');
select throws_ok($$ select sl_t.receive('FN-SL-1', 10, 'pass', '{}'::jsonb) $$, 'BOM_INVALID_ROD', 'without slots a location is still required');
select throws_ok($$ select sl_t.receive('FN-SL-2', 8, 'fail', '{"slots":[{"slot":"Q-1","qty":5},{"slot":"Q-2","qty":3}]}'::jsonb) $$, 'BOM_ROD_SLOT_INVALID', 'a lot that is held (QC failed) has one slot only');
select is(sl_t.lot('FN-SL-1') ->> 'status' || '/' || (sl_t.lot('FN-SL-2') ->> 'status'), 'pending/pending', 'the refused calls changed nothing');
select set_config('test.res', sl_t.receive('FN-SL-1', 10, 'pass', '{"slots":[{"slot":"a-2","qty":6},{"slot":"D-1","qty":4}]}'::jsonb)::text, true);
select is(sl_t.lot('FN-SL-1') ->> 'status' || '/' || (sl_t.lot('FN-SL-1') ->> 'location'), 'stored/A-2', 'a lot of an order is stored in two slots (the first is its location)');
select is(sl_t.bk('FN-SL-1', '251204-26001') || '/' || sl_t.bk('FN-SL-1', null), 'A-2:6 D-1:4/-', 'the order needs the rods: both slots go to the bucket of the order');
select is((select count(*)::integer from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'rodMoves' -> 'upsert') m where m ->> 'kind' = 'receive'), 2, 'two receive rows');
select lives_ok($$ select sl_t.receive('FN-SL-2', 8, 'fail', '{"slots":[{"slot":" q-1 ","qty":8}]}'::jsonb) $$, 'a failed lot is held in one slot');
select is(sl_t.lot('FN-SL-2') ->> 'status' || '/' || (sl_t.lot('FN-SL-2') ->> 'location') || '/' || sl_t.bkall('FN-SL-2'), 'held/Q-1/-', 'it waits at Q-1 and has no stock move yet');
select lives_ok($$ select sl_t.receive('FN-SL-3', 6, 'pass', '{"location":" d-04 "}'::jsonb) $$, 'the old request shape still works for a lot of an order');
select is(sl_t.bk('FN-SL-3', '251204-26001') || '/' || (sl_t.lot('FN-SL-3') ->> 'location'), 'D-04:6/D-04', 'one slot with the whole quantity');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_mgr')::uuid);
select lives_ok($$ select sl_t.lots(jsonb_build_array(jsonb_build_object('id', sl_t.lot_id('FN-SL-2'), 'decision', 'accept', 'decisionNote', 'ใช้ตามสภาพ')), 'decideRods') $$, 'the QA head accepts the held lot');
select is(sl_t.bk('FN-SL-2', '251204-26001'), 'Q-1:8', 'the receive row of the accepted lot uses the slot the lot waited in');
select public.app_sandbox_enter(current_setting('test.p_sbx_sr_staff')::uuid);

-- 7. setRodLocation: ย้ายช่อง ---------------------------------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select throws_ok($$ select sl_t.relocate('OP-1', '{"from":"A-2","to":"E-5","qty":5}'::jsonb) $$, 'BOM_FORBIDDEN', 'GR staff cannot move stock between slots');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select sl_t.relocate('OP-1', '{"from":"A-2","to":"E-5","qty":5}'::jsonb) $$, 'BOM_FORBIDDEN', 'nor can QA staff');
select public.app_sandbox_enter(current_setting('test.p_sbx_sr_staff')::uuid);
select throws_ok($$ select sl_t.relocate('OP-1', '{"from":"A-2","to":"E-5","qty":21}'::jsonb) $$, 'BOM_ROD_SLOT_SHORT', 'a slot cannot give more than it holds');
select throws_ok($$ select sl_t.relocate('OP-1', '{"from":"Z-9","to":"E-5"}'::jsonb) $$, 'BOM_ROD_SLOT_SHORT', 'an empty slot has nothing to move');
select throws_ok($$ select sl_t.relocate('OP-1', '{"from":"A-2","to":"E-5","qty":0}'::jsonb) $$, 'BOM_ROD_SLOT_INVALID', 'a quantity of zero is refused');
select throws_ok($$ select sl_t.relocate('OP-1', '{"from":"A-2","to":" a-2 "}'::jsonb) $$, 'BOM_ROD_SLOT_INVALID', 'the same slot is not a move');
select throws_ok($$ select sl_t.relocate('OP-1', '{"to":"E-5","qty":5}'::jsonb) $$, 'BOM_ROD_SLOT_INVALID', 'a stored lot needs the slot to move from');
select throws_ok($$ select sl_t.relocate('OP-1', '{"from":"A-2","to":"  "}'::jsonb) $$, 'BOM_ROD_SLOT_INVALID', 'and the slot to move to');
select throws_ok($$ select sl_t.relocate('OP-1', jsonb_build_object('from', 'A-2', 'to', repeat('E', 41))) $$, 'BOM_ROD_SLOT_INVALID', 'a slot is at most 40 characters');
select throws_ok($$ select sl_t.relocate('OP-1', '{"from":"A-2","to":"E-5","note":"x"}'::jsonb || jsonb_build_object('note', repeat('x', 301))) $$, 'BOM_INVALID_ROD', 'a note is at most 300 characters');
select throws_ok($$ select sl_t.lots(jsonb_build_array(jsonb_build_object('id', '00000000-0000-4000-8000-0000000006ff', 'moveId', gen_random_uuid()::text, 'from', 'A-2', 'to', 'E-5')), 'setRodLocation') $$, 'BOM_INVALID_ROD', 'an unknown lot is refused');
select is(sl_t.nmoves(), 12, 'the refused calls wrote no move (3 + 1 + 2 + 2 opening rows, 2 + 1 + 1 receive rows)');
select set_config('test.n0', sl_t.nmoves()::text, true);
select set_config('test.bv', sl_t.ver()::text, true);
select set_config('test.res', sl_t.relocate('OP-1', '{"from":"a-2","to":"e-5","qty":5,"note":"จัดชั้น"}'::jsonb)::text, true);
select is(sl_t.bk('OP-1', null), 'A-10:30 A-2:15 B-1:10 E-5:5', 'SR moves 5 rods of A-2 to E-5');
select is((select string_agg(m ->> 'kind' || ':' || (m ->> 'slot') || ':' || (m ->> 'qty') || ':' || (m ->> 'note'), ' | ' order by (m ->> 'qty')::numeric)
           from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'rodMoves' -> 'upsert') m),
  'relocate:A-2:-5:จัดชั้น | relocate:E-5:5:จัดชั้น', 'one pair of relocate rows with the note');
select is(sl_t.nmoves(), current_setting('test.n0')::integer + 2, 'two history rows');
select is(sl_t.lot('OP-1') ->> 'location', 'A-10', 'the first slot of the lot is unchanged while it still holds rods');
select is(sl_t.audit(), 'rodLots +1, rodMoves +2', 'the history counts the request (one lot) and the pair');
select is(sl_t.ver(), current_setting('test.bv')::bigint + 1, 'one BOM counter step');
-- ส่งซ้ำ (คำตอบหาย): moveId เดิม = id ของแถว -n แถวแรก → ปฏิเสธ ไม่ย้ายซ้ำ · ไม่มี moveId / ไม่ใช่ uuid = ปฏิเสธ
select set_config('test.mv', (select (m ->> 'id') from jsonb_array_elements(current_setting('test.res')::jsonb -> 'changes' -> 'rodMoves' -> 'upsert') m where (m ->> 'qty')::numeric < 0), true);
select throws_ok(format($f$ select sl_t.relocate('OP-1', '{"from":"A-2","to":"E-5","qty":5,"moveId":"%s"}'::jsonb) $f$, current_setting('test.mv')), 'BOM_INVALID_ROD', 'the same move sent again is refused');
select is(sl_t.bk('OP-1', null), 'A-10:30 A-2:15 B-1:10 E-5:5', 'the replay moved nothing more');
select is(sl_t.nmoves(), current_setting('test.n0')::integer + 2, 'and wrote no history row');
select throws_ok($$ select sl_t.lots(jsonb_build_array(jsonb_build_object('id', sl_t.lot_id('OP-1'), 'from', 'A-2', 'to', 'E-5', 'qty', 1)), 'setRodLocation') $$, 'BOM_INVALID_ROD', 'a move needs its moveId');
select throws_ok($$ select sl_t.relocate('OP-1', '{"from":"A-2","to":"E-5","qty":1,"moveId":"not-a-uuid"}'::jsonb) $$, 'BOM_INVALID_ROD', 'a moveId is a uuid');
-- ทั้งช่อง (ไม่ใส่ qty): ช่องแรกของล็อตว่าง → ช่องแรกใหม่คือปลายทาง
select lives_ok($$ select sl_t.relocate('OP-1', '{"from":"A-10","to":"A-2"}'::jsonb) $$, 'SR moves everything of A-10 to A-2');
select is(sl_t.bk('OP-1', null), 'A-2:45 B-1:10 E-5:5', 'A-10 is empty now');
select is(sl_t.lot('OP-1') ->> 'location', 'A-2', 'the location of the lot follows its emptied first slot');
-- ถังของใบ: ล็อตของใบอยู่ในถังเจ้าของ หยิบจากถังของใบเมื่อสต็อกกลางไม่มี
select lives_ok($$ select sl_t.relocate('FN-SL-1', '{"from":"A-2","to":"F-1","qty":4}'::jsonb) $$, 'SR moves rods held in the bucket of an order');
select is(sl_t.bk('FN-SL-1', '251204-26001') || '/' || sl_t.bk('FN-SL-1', null), 'A-2:2 D-1:4 F-1:4/-', 'the pair stays in the same owner bucket');
select throws_ok($$ select sl_t.relocate('FN-SL-1', '{"from":"A-2","to":"F-1","qty":3}'::jsonb) $$, 'BOM_ROD_SLOT_SHORT', 'only the 2 left in A-2 can move');
-- รูปเก่า {id, location}: ล็อตในคลังรวมทุกช่องมาที่เดียว
select set_config('test.n0', sl_t.nmoves()::text, true);
select lives_ok($$ select sl_t.relocate('OP-3', '{"location":" x-3 "}'::jsonb) $$, 'the old request shape moves the whole stored lot to one place');
select is(sl_t.bk('OP-3', null) || '/' || (sl_t.lot('OP-3') ->> 'location'), 'X-3:12/X-3', 'all slots are merged into X-3');
select is(sl_t.nmoves(), current_setting('test.n0')::integer + 4, 'two pairs of relocate rows');
select set_config('test.n0', sl_t.nmoves()::text, true);
select lives_ok($$ select sl_t.relocate('OP-3', '{"location":"X-3"}'::jsonb) $$, 'moving a lot to the place it already is');
select is(sl_t.nmoves(), current_setting('test.n0')::integer, 'writes no stock move');
-- ล็อตที่กัก: แก้ที่ที่รออยู่เท่านั้น ไม่เขียนแถวประวัติ · ล็อตรอรับย้ายไม่ได้
select lives_ok($$ select sl_t.receive('FN-SL-4', 4, 'fail', '{"location":"P-1"}'::jsonb) $$, 'a lot is held at P-1');
select set_config('test.n0', sl_t.nmoves()::text, true);
select lives_ok($$ select sl_t.relocate('FN-SL-4', '{"from":"P-1","to":"p-2"}'::jsonb) $$, 'SR moves a held lot (new request shape)');
select is(sl_t.lot('FN-SL-4') ->> 'status' || '/' || (sl_t.lot('FN-SL-4') ->> 'location') || '/' || (sl_t.nmoves() - current_setting('test.n0')::integer), 'held/P-2/0',
  'only the place the lot waits at changes · no stock move');
select throws_ok($$ select sl_t.relocate('FN-SL-5', '{"from":"A-1","to":"A-2"}'::jsonb) $$, 'BOM_INVALID_TRANSITION', 'a lot that is not received yet cannot be moved');

-- 8. issueRods: ระบุช่อง · จ่ายเกินช่อง · client เก่าไม่ระบุช่อง (แบ่งตามเลขช่อง) ------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select throws_ok($$ select sl_t.moves(jsonb_build_array(sl_t.issue_row('00000000-0000-4000-8000-000000000701', 'OP-1', -4, '{"slot":"B-1"}'::jsonb)), 'issueRods') $$, 'BOM_FORBIDDEN',
  'GR staff cannot issue rods (with a slot either)');
select public.app_sandbox_enter(current_setting('test.p_sbx_sr_staff')::uuid);
select throws_ok($$ select sl_t.moves(jsonb_build_array(sl_t.issue_row('00000000-0000-4000-8000-000000000701', 'OP-1', -6, '{"slot":"E-5"}'::jsonb)), 'issueRods') $$, 'BOM_ROD_SLOT_SHORT',
  'a slot cannot give more than it holds even when the lot holds more elsewhere');
select throws_ok($$ select sl_t.moves(jsonb_build_array(sl_t.issue_row('00000000-0000-4000-8000-000000000701', 'OP-1', -1, '{"slot":"Z-9"}'::jsonb)), 'issueRods') $$, 'BOM_ROD_SLOT_SHORT',
  'a slot the lot is not in has nothing to give');
select throws_ok($$ select sl_t.moves(jsonb_build_array(sl_t.issue_row('00000000-0000-4000-8000-000000000701', 'OP-1', -1, '{"slot":7}'::jsonb)), 'issueRods') $$, 'BOM_ROD_SLOT_INVALID',
  'a slot is text');
select throws_ok($$ select sl_t.moves(jsonb_build_array(sl_t.issue_row('00000000-0000-4000-8000-000000000701', 'OP-1', -1, jsonb_build_object('slot', repeat('B', 41)))), 'issueRods') $$, 'BOM_ROD_SLOT_INVALID',
  'a slot is at most 40 characters');
select throws_ok($$ select sl_t.moves(jsonb_build_array(
  sl_t.issue_row('00000000-0000-4000-8000-000000000701', 'OP-1', -3, '{"slot":"B-1"}'::jsonb),
  sl_t.issue_row('00000000-0000-4000-8000-000000000702', 'OP-1', -8, '{"slot":"B-1"}'::jsonb)), 'issueRods') $$, 'BOM_ROD_SLOT_SHORT',
  'rows of one call add up: the second row overdraws the slot and nothing is written');
select is(sl_t.bk('OP-1', null), 'A-2:45 B-1:10 E-5:5', 'the refused calls wrote nothing');
select lives_ok($$ select sl_t.moves(jsonb_build_array(sl_t.issue_row('00000000-0000-4000-8000-000000000701', 'OP-1', -4, '{"slot":"b-1"}'::jsonb)), 'issueRods') $$, 'SR issues 4 rods from slot B-1');
select is(sl_t.bk('OP-1', null), 'A-2:45 B-1:6 E-5:5', 'the slot lost 4');
select is((select m ->> 'slot' || '/' || (m ->> 'qty') || '/' || (m ->> 'forOrderId') from jsonb_array_elements(public.app_bom_master() -> 'rodMoves') m where m ->> 'id' = '00000000-0000-4000-8000-000000000701'),
  'B-1/-4/251204-26001', 'the issue row carries the slot');
select lives_ok($$ select sl_t.moves(jsonb_build_array(sl_t.issue_row('00000000-0000-4000-8000-000000000702', 'OP-1', -12, '{"slot":"A-2"}'::jsonb)), 'issueRods') $$, 'and 12 rods from A-2');
select is(sl_t.bk('OP-1', null), 'A-2:33 B-1:6 E-5:5', 'the slot lost 12');
-- client เก่า: ไม่ระบุช่อง ล็อต OP-4 มี A-10: 8 และ A-2: 12 · แบ่งตามเลขช่อง A-2 ก่อน A-10 (ไม่ใช่ตามตัวอักษร)
select set_config('test.n0', sl_t.nmoves()::text, true);
select lives_ok($$ select sl_t.moves(jsonb_build_array(sl_t.issue_row('00000000-0000-4000-8000-000000000703', 'OP-4', -15, '{}'::jsonb)), 'issueRods') $$, 'an old client issues 15 rods without a slot');
select is(sl_t.bk('OP-4', null), 'A-10:5', 'the rods came from A-2 first (12), then A-10 (3): natural order, not text order');
select is((select string_agg(m ->> 'slot' || '=' || (m ->> 'qty'), ',' order by m ->> 'slot' collate "C") from jsonb_array_elements(public.app_bom_master() -> 'rodMoves') m
           where m ->> 'lotId' = sl_t.lot_id('OP-4') and m ->> 'kind' = 'issue'), 'A-10=-3,A-2=-12', 'two issue rows, one per slot');
select is(sl_t.nmoves(), current_setting('test.n0')::integer + 2, 'two history rows');
select is((select m ->> 'slot' from jsonb_array_elements(public.app_bom_master() -> 'rodMoves') m where m ->> 'id' = '00000000-0000-4000-8000-000000000703'), 'A-2',
  'the first row of the split keeps the id the client sent');
select throws_ok($$ select sl_t.moves(jsonb_build_array(sl_t.issue_row('00000000-0000-4000-8000-000000000705', 'OP-4', -6, '{}'::jsonb)), 'issueRods') $$, 'BOM_ROD_EXCEEDS',
  'without a slot the whole bucket still limits the issue');
select lives_ok($$ select sl_t.moves(jsonb_build_array(sl_t.issue_row('00000000-0000-4000-8000-000000000704', 'OP-2', -2, '{}'::jsonb)), 'issueRods') $$, 'an old client issues from a lot with one slot');
select is(sl_t.bk('OP-2', null) || '/' || (select count(*)::integer from jsonb_array_elements(public.app_bom_master() -> 'rodMoves') m
                                           where m ->> 'lotId' = sl_t.lot_id('OP-2') and m ->> 'kind' = 'issue'), 'C-1:3/1', 'one row, in its only slot');

-- 9. reverseRodIssue: แถวย้อนคัดลอกช่อง ---------------------------------------------------------------------------------------------------
select lives_ok($$ select sl_t.moves('[{"id":"00000000-0000-4000-8000-000000000711","kind":"unissue","reversesId":"00000000-0000-4000-8000-000000000701","note":"จ่ายผิดใบ"}]'::jsonb, 'reverseRodIssue') $$,
  'SR reverses the issue from B-1');
select is(sl_t.bk('OP-1', null), 'A-2:33 B-1:10 E-5:5', 'the rods are back in B-1');
select is((select m ->> 'slot' || '/' || (m ->> 'qty') from jsonb_array_elements(public.app_bom_master() -> 'rodMoves') m where m ->> 'id' = '00000000-0000-4000-8000-000000000711'),
  'B-1/4', 'the reversal row copies the slot of the issue');
select lives_ok($$ select sl_t.moves('[{"id":"00000000-0000-4000-8000-000000000712","kind":"unissue","reversesId":"00000000-0000-4000-8000-000000000703","note":"จ่ายผิดใบ"}]'::jsonb, 'reverseRodIssue') $$,
  'and the first row of a split issue');
select is(sl_t.bk('OP-4', null), 'A-10:5 A-2:12', 'it goes back to A-2 (the slot of that row)');
select lives_ok($$ select sl_t.moves(jsonb_build_array(sl_t.issue_row('00000000-0000-4000-8000-000000000706', 'OP-4', -12, '{"slot":"A-2"}'::jsonb)), 'issueRods') $$, 'SR issues them again with the slot');

-- 10. adjustRods: ช่อง ------------------------------------------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select throws_ok($$ select sl_t.moves(jsonb_build_array(sl_t.adjust_row('00000000-0000-4000-8000-000000000801', 'OP-1', -1, '{"slot":"B-1"}'::jsonb)), 'adjustRods') $$, 'BOM_FORBIDDEN',
  'GR staff cannot adjust the stock (with a slot either)');
select public.app_sandbox_enter(current_setting('test.p_sbx_sr_staff')::uuid);
select throws_ok($$ select sl_t.moves(jsonb_build_array(sl_t.adjust_row('00000000-0000-4000-8000-000000000801', 'OP-1', -1, '{}'::jsonb)), 'adjustRods') $$, 'BOM_ROD_SLOT_REQUIRED',
  'a lot in three slots needs the slot of an adjustment');
select throws_ok($$ select sl_t.moves(jsonb_build_array(sl_t.adjust_row('00000000-0000-4000-8000-000000000801', 'OP-1', -100, '{}'::jsonb)), 'adjustRods') $$, 'BOM_ROD_EXCEEDS',
  'without a slot the whole bucket limits the adjustment first');
select throws_ok($$ select sl_t.moves(jsonb_build_array(sl_t.adjust_row('00000000-0000-4000-8000-000000000801', 'OP-1', -11, '{"slot":"b-1"}'::jsonb)), 'adjustRods') $$, 'BOM_ROD_SLOT_SHORT',
  'an adjustment cannot take more than the slot holds');
select throws_ok($$ select sl_t.moves(jsonb_build_array(sl_t.adjust_row('00000000-0000-4000-8000-000000000801', 'OP-1', -1, '{"slot":["B-1"]}'::jsonb)), 'adjustRods') $$, 'BOM_ROD_SLOT_INVALID',
  'a slot is text');
select lives_ok($$ select sl_t.moves(jsonb_build_array(sl_t.adjust_row('00000000-0000-4000-8000-000000000801', 'OP-1', -3, '{"slot":"b-1"}'::jsonb)), 'adjustRods') $$, 'SR adjusts slot B-1 down by 3');
select lives_ok($$ select sl_t.moves(jsonb_build_array(sl_t.adjust_row('00000000-0000-4000-8000-000000000802', 'OP-1', 2, '{"slot":"g-7"}'::jsonb)), 'adjustRods') $$, 'and finds 2 more in a new slot');
select is(sl_t.bk('OP-1', null), 'A-2:33 B-1:7 E-5:5 G-7:2', 'the slots show both');
select is((select m ->> 'slot' || '/' || (m ->> 'kind') from jsonb_array_elements(public.app_bom_master() -> 'rodMoves') m where m ->> 'id' = '00000000-0000-4000-8000-000000000802'), 'G-7/adjust',
  'the adjustment row carries the slot');
-- ไม่ระบุช่อง: ช่องเดียว = ช่องนั้น
select lives_ok($$ select sl_t.moves(jsonb_build_array(sl_t.adjust_row('00000000-0000-4000-8000-000000000803', 'OP-2', -1, '{}'::jsonb)), 'adjustRods') $$, 'a lot with free stock in one slot needs no slot');
select is(sl_t.bk('OP-2', null), 'C-1:2', 'it is taken from that slot');
select throws_ok($$ select sl_t.moves(jsonb_build_array(sl_t.adjust_row('00000000-0000-4000-8000-000000000804', 'OP-2', -9, '{}'::jsonb)), 'adjustRods') $$, 'BOM_ROD_EXCEEDS', 'and the bucket still limits it');
select lives_ok($$ select sl_t.moves(jsonb_build_array(sl_t.adjust_row('00000000-0000-4000-8000-000000000805', 'OP-4', 1, '{}'::jsonb)), 'adjustRods') $$,
  'free stock sits in one slot only (A-2 is empty): that slot');
select is(sl_t.bk('OP-4', null), 'A-10:6', 'A-10 has 6');
-- ล็อตที่ไม่มีสต็อกกลางเลย: ช่องแรกของล็อต
select lives_ok($$ select sl_t.moves(jsonb_build_array(sl_t.adjust_row('00000000-0000-4000-8000-000000000806', 'FN-SL-1', 1, '{}'::jsonb)), 'adjustRods') $$, 'a lot with no free stock gets a found rod in its first slot');
select is(sl_t.bk('FN-SL-1', null), 'A-2:1', 'in the slot the lot is located at');
select is(sl_t.free('RB-A'), 68::numeric, 'free central stock: 47 + 2 + 12 + 6 + 1');

-- 11. ปล่อยผลิตหยิบตามช่อง · เปิดใบกลับคืนตามช่อง (ย้ายช่องหลังหยิบก็คืนครบ) ---------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select set_config('test.jobs2', jsonb_build_array(
  current_setting('test.job')::jsonb || '{"id":"JOB-2-RB","orderId":"251204-26002","qtyPlanned":5,"qtyRequired":40}'::jsonb,
  current_setting('test.job')::jsonb || '{"id":"JOB-2-GR","orderId":"251204-26002","dept":"GR","itemCode":"SE-A","kind":"SE"}'::jsonb,
  current_setting('test.job')::jsonb || '{"id":"JOB-2-PK","orderId":"251204-26002","dept":"PK","itemCode":"FG-A","kind":"FG","uom":"set"}'::jsonb)::text, true);
select set_config('test.n0', sl_t.nmoves()::text, true);
select set_config('test.res', sl_t.release('251204-26002', '{"stockCounts":{"RB-A":35}}'::jsonb, current_setting('test.jobs2')::jsonb)::text, true);
select is(sl_t.order_row('251204-26002') ->> 'status', 'released', 'the release takes 35 rods from the store');
select is(sl_t.bk('OP-1', '251204-26002') || ' / ' || sl_t.bk('OP-1', null), 'A-2:33 B-1:2 / B-1:5 E-5:5 G-7:2',
  'the oldest lot first, its slots in natural order: all 33 of A-2, then 2 of B-1 · the pairs keep their slot');
select is(sl_t.nmoves(), current_setting('test.n0')::integer + 4, 'two transfer rows per bucket taken (A-2 and B-1)');
select is((select string_agg(m ->> 'slot' || ':' || (m ->> 'qty') || ':' || coalesce(m ->> 'ownerOrderId', 'free'), ' ' order by m ->> 'slot' collate "C", (m ->> 'qty')::numeric)
           from jsonb_array_elements(public.app_bom_master() -> 'rodMoves') m where m ->> 'kind' = 'transfer' and m ->> 'lotId' = sl_t.lot_id('OP-1')),
  'A-2:-33:free A-2:33:251204-26002 B-1:-2:free B-1:2:251204-26002', 'each transfer pair has one slot');
select is(sl_t.free('RB-A'), 33::numeric, 'free central stock is 68 - 35');
-- ย้ายช่องหลังหยิบ: ถังของใบ 26002 ย้ายจาก A-2 ไป H-1
select public.app_sandbox_enter(current_setting('test.p_sbx_sr_staff')::uuid);
select lives_ok($$ select sl_t.relocate('OP-1', '{"from":"A-2","to":"H-1","qty":10}'::jsonb) $$, 'SR moves 10 rods of A-2 (all held by the released order) to H-1');
select is(sl_t.bk('OP-1', '251204-26002'), 'A-2:23 B-1:2 H-1:10', 'the bucket of the order moved, the free bucket did not');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select set_config('test.n0', sl_t.nmoves()::text, true);
select set_config('test.res', sl_t.save(jsonb_build_object('orders', jsonb_build_object('upsert', jsonb_build_array(
  sl_t.order_row('251204-26002') || '{"status":"draft"}'::jsonb))), 'updateOrderItem')::text, true);
select is(sl_t.order_row('251204-26002') ->> 'status', 'draft', 'the planner reopens the order');
select is(sl_t.bk('OP-1', '251204-26002') || ' / ' || sl_t.bk('OP-1', null), '- / A-2:23 B-1:7 E-5:5 G-7:2 H-1:10',
  'the rods return to the free bucket in the slots they sit in now');
select is(sl_t.nmoves(), current_setting('test.n0')::integer + 6, 'two transfer rows per slot returned (A-2, B-1 and H-1)');
select is(sl_t.free('RB-A'), 68::numeric, 'free central stock is whole again');

-- 12. ชุดเรคอร์ด -----------------------------------------------------------------------------------------------------------------
select ok((select bool_and(m ? 'slot' and jsonb_typeof(m -> 'slot') = 'string') from jsonb_array_elements(public.app_bom_master() -> 'rodMoves') m)
      and jsonb_array_length(public.app_bom_master() -> 'rodMoves') > 0, 'every rod move record carries its slot');
select is((select array_agg(k order by k collate "C") from jsonb_object_keys((select m from jsonb_array_elements(public.app_bom_master() -> 'rodMoves') m limit 1)) k),
  array['at', 'by', 'forOrderId', 'id', 'itemCode', 'kind', 'lotId', 'note', 'ownerOrderId', 'qty', 'reversesId', 'slot'], 'the move record has twelve fields');
select ok(exists (select 1 from jsonb_array_elements(public.app_bom_master() -> 'rodMoves') m where m ->> 'kind' = 'relocate'), 'relocate rows are in the record set');
select is(public.app_bom_master_since(0) -> 'changes' -> 'rodMoves', jsonb_build_object('upsert', public.app_bom_master() -> 'rodMoves', 'delete', '[]'::jsonb),
  'the delta from version 0 equals the snapshot for the rod moves');
select ok(not exists (select 1 from jsonb_array_elements(public.app_bom_master() -> 'rodMoves') m where m ->> 'slot' <> upper(btrim(m ->> 'slot'))), 'every slot is trimmed and upper-case');

-- 13. หน่วยความยาว rubber.lengthUnit ------------------------------------------------------------------------------------------------------
select lives_ok($$ select sl_t.save('{"items":{"upsert":[
  {"code":"RB-U1","kind":"RB","name":"เส้น ซม.","ownerDept":"RB","uom":"pcs","rubber":{"lengthMm":216,"lengthUnit":"cm"}},
  {"code":"RB-U2","kind":"RB","name":"เส้น ม.","ownerDept":"RB","uom":"pcs","rubber":{"lengthMm":3,"lengthUnit":"m"}},
  {"code":"SE-U1","kind":"SE","name":"ชิ้น มม.","ownerDept":"GR","uom":"pcs","rubber":{"lengthMm":204,"lengthUnit":"mm"}}]}}'::jsonb, 'importFlat') $$, 'the length unit mm, cm or m is accepted');
select is((select string_agg(i ->> 'code' || '=' || (i -> 'rubber' ->> 'lengthUnit'), ',' order by i ->> 'code') from jsonb_array_elements(public.app_bom_master() -> 'items') i where i ->> 'code' in ('RB-U1', 'RB-U2', 'SE-U1')),
  'RB-U1=cm,RB-U2=m,SE-U1=mm', 'and read back with the item');
select throws_ok($$ select sl_t.save('{"items":{"upsert":[{"code":"RB-U3","kind":"RB","name":"x","ownerDept":"RB","uom":"pcs","rubber":{"lengthMm":10,"lengthUnit":"inch"}}]}}'::jsonb, 'importFlat') $$,
  'BOM_INVALID_RUBBER', 'the unit inch is refused');
select throws_ok($$ select sl_t.save('{"items":{"upsert":[{"code":"RB-U3","kind":"RB","name":"x","ownerDept":"RB","uom":"pcs","rubber":{"lengthMm":10,"lengthUnit":"CM"}}]}}'::jsonb, 'importFlat') $$,
  'BOM_INVALID_RUBBER', 'the unit is written in lower case');
select throws_ok($$ select sl_t.save('{"items":{"upsert":[{"code":"RB-U3","kind":"RB","name":"x","ownerDept":"RB","uom":"pcs","rubber":{"lengthMm":10,"lengthUnit":5}}]}}'::jsonb, 'importFlat') $$,
  'BOM_INVALID_RUBBER', 'a unit that is not text is refused');
select throws_ok($$ select sl_t.save('{"items":{"upsert":[{"code":"RB-U3","kind":"RB","name":"x","ownerDept":"RB","uom":"pcs","rubber":{"lengthMm":10,"lengthUnit":""}}]}}'::jsonb, 'importFlat') $$,
  'BOM_INVALID_RUBBER', 'an empty unit is refused');
select throws_ok($$ select sl_t.save('{"items":{"upsert":[{"code":"RB-U3","kind":"RB","name":"x","ownerDept":"RB","uom":"pcs","rubber":{"lengthMm":10,"widthUnit":"mm"}}]}}'::jsonb, 'importFlat') $$,
  'BOM_INVALID_RUBBER', 'other unknown keys are still refused');
select lives_ok($$ select sl_t.save('{"items":{"upsert":[{"code":"RB-U4","kind":"RB","name":"เส้นไม่มีหน่วย","ownerDept":"RB","uom":"pcs","rubber":{"lengthMm":10}}]}}'::jsonb, 'importFlat') $$,
  'an item without a unit is still accepted (clients read it as cm for RB and mm for SE)');

-- 14. ตารางยังปิดการเข้าถึงตรง -----------------------------------------------------------------------------------------------------------
select throws_ok($$ select count(*) from public.bom_rod_moves $$, '42501', null, 'a signed-in user cannot read the move table directly');
select throws_ok($$ insert into public.bom_rod_moves (lot_id, item_code, kind, qty, slot) select l.id, 'RB-A', 'receive', 1, 'A-1' from public.bom_rod_lots l limit 1 $$, '42501', null,
  'nor insert into it (with a slot either)');
select throws_ok($$ update public.bom_rod_moves set slot = 'Z-9' $$, '42501', null, 'nor change a slot');
reset role;
set local role anon;
select throws_ok($$ select count(*) from public.bom_rod_moves $$, '42501', null, 'the anonymous role cannot read the move table');
select throws_ok($$ insert into public.bom_rod_moves (lot_id, item_code, kind, qty, slot) select l.id, 'RB-A', 'receive', 1, 'A-1' from public.bom_rod_lots l limit 1 $$, '42501', null,
  'nor insert into it');
reset role;
select is((select count(*) from public.bom_rod_moves where is_test and slot = 'Z-9'), 0::bigint, 'the refused calls changed no row');

select * from finish();
rollback;
