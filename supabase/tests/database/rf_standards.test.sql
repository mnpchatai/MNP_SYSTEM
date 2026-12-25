-- RubberFlow ใบมาตรฐานสินค้าแผนก RB (20270310010000_rf_standards.sql)
-- ตรวจทั้งอนุญาตและปฏิเสธ: โครงสร้างและสิทธิ์ · รูปรหัสยาง รูปค่าของใบ ช่องที่ยังขาด · สิทธิ์ของร่าง / อนุมัติ / ค่าเผื่อ / ปล่อยล็อตที่กัก · วงจร Rev.
-- (ชน ค้าง แก้ไม่ได้ อนุมัติเป็นชุด ร่างซ้ำ รหัสไม่มีใน BOM ปัญหาจากการนำเข้า) · ค่าเผื่อกลาง · การเลือกใบของใบสั่งผลิต · ล็อตฉีด อบ HCM 4 ตู้
-- · correctLot · แยกโหมดทดสอบ / จริง · ล้างข้อมูลทดสอบ
-- ค่าทุกค่า รหัสยาง สี และชื่อลูกค้าเป็นของสมมติ
-- (authenticated อ่านตาราง rf_* ตรงไม่ได้ จึงอ่านตารางและแก้ข้อมูลตั้งต้นด้วย reset role หรือตัวช่วย security definer)
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ ------------------------------------------------------------------------------------------------------
select ok((select bool_and(c.relrowsecurity) and count(*) = 2 from pg_class c where c.oid in ('public.rf_standards'::regclass, 'public.rf_standard_tols'::regclass)),
  'both new tables have RLS enabled');
select ok(not exists (
    select 1 from unnest(array['anon', 'authenticated']) r(role), unnest(array['select', 'insert', 'update', 'delete']) p(priv),
                  unnest(array['public.rf_standards', 'public.rf_standard_tols']) t(tab)
    where has_table_privilege(r.role, t.tab, p.priv)),
  'anon and authenticated have no direct privilege on the new tables');
select is((select count(*)::integer from pg_policy p where (p.polrelid, p.polname) in
    (('public.rf_standards'::regclass, 'rf_standards_no_direct_access'), ('public.rf_standard_tols'::regclass, 'rf_standard_tols_no_direct_access'))), 2,
  'each has its deny-all policy');
select is((select count(*)::integer from pg_policy p where p.polrelid in ('public.rf_standards'::regclass, 'public.rf_standard_tols'::regclass)
           and p.polname = 'lab_only_no_access' and not p.polpermissive), 2, 'and the restrictive lab-only policy');
select is((select count(*)::integer from pg_trigger g where not g.tgisinternal and g.tgrelid in ('public.rf_standards'::regclass, 'public.rf_standard_tols'::regclass)
           and g.tgname in ('rf_standards_sandbox_scope', 'rf_standards_stamp_version', 'rf_standard_tols_sandbox_scope', 'rf_standard_tols_stamp_version')), 4,
  'sandbox scope and version stamp triggers exist on both');
create temp table st_funcs (fn regprocedure, definer boolean) on commit drop;
insert into st_funcs select f::regprocedure, true from unnest(array[
  'private.rf_std_key(text)', 'private.rf_std_code(text)', 'private.rf_std_pairs(jsonb)', 'private.rf_std_no_tol(jsonb)', 'private.rf_std_pair(jsonb,text)',
  'private.rf_std_spec(jsonb,text)', 'private.rf_pair_out(numeric,jsonb)', 'private.rf_std_usable(jsonb)', 'private.rf_lot_std(public.rf_orders,jsonb,text,bigint,bigint,jsonb)',
  'private.rf_cabinet_changes(jsonb,jsonb)', 'private.rf_std_node(jsonb,text[])', 'private.rf_std_list(jsonb,integer)', 'private.rf_std_num(jsonb)',
  'private.rf_std_read_pair(jsonb)', 'private.rf_std_texts(jsonb,text[])', 'private.rf_parse_standard(jsonb)', 'private.rf_std_gaps(public.rf_standards,boolean)',
  'private.rf_save_standard(uuid,boolean,boolean,jsonb,bigint,bigint)', 'private.rf_approve_standards(uuid,jsonb,bigint,bigint)',
  'private.rf_save_standard_tols(uuid,text,jsonb,bigint,bigint)', 'private.rf_cure_step(text,jsonb,jsonb,text)',
  'private.rf_lot_values(text,jsonb,numeric,numeric,numeric,public.rf_requisitions,public.rf_orders,boolean)',
  'private.rf_add_step(text,public.rf_lots,jsonb,bigint,bigint)', 'private.rf_save_lots(public.employees,text,boolean,boolean,text,jsonb,bigint,bigint)',
  'private.rf_correct_lot(public.employees,text,text,jsonb,bigint,bigint)', 'private.rf_records(bigint)', 'private.rf_delta(bigint)',
  'public.app_rf_save(jsonb,bigint,text,jsonb,text)']) f;
insert into st_funcs select f::regprocedure, false from unnest(array['private.rf_client_actions()', 'private.sandbox_unguarded_tables()']) f;
select ok((select bool_and(p.prosecdef) from st_funcs s join pg_proc p on p.oid = s.fn where s.definer), 'every new and replaced function is security definer');
select ok((select bool_and(p.proconfig @> array['search_path=""']) from st_funcs s join pg_proc p on p.oid = s.fn), 'and has an empty search_path');
select is((select coalesce(array_agg(s.fn::text order by s.fn::text), '{}') from st_funcs s join pg_proc p on p.oid = s.fn
           where p.pronamespace = 'private'::regnamespace and (has_function_privilege('anon', s.fn, 'execute') or has_function_privilege('authenticated', s.fn, 'execute'))),
  '{}'::text[], 'neither anon nor authenticated may execute any of the private ones');
select ok(has_function_privilege('authenticated', 'public.app_rf_save(jsonb,bigint,text,jsonb,text)', 'execute')
      and not has_function_privilege('anon', 'public.app_rf_save(jsonb,bigint,text,jsonb,text)', 'execute')
      and has_function_privilege('authenticated', 'public.app_sandbox_purge_rf()', 'execute')
      and not has_function_privilege('anon', 'public.app_sandbox_purge_rf()', 'execute'),
  'the RPC and the purge keep their grants');
select ok(array['rf_standards', 'rf_standard_tols', 'rf_cure_specs', 'rf_part_categories', 'rf_chem_docs'] <@ private.sandbox_unguarded_tables(),
  'the sandbox knows the new tables and keeps the earlier ones');
set local role authenticated;
select throws_ok(format('select * from public.%I', t.tab), '42501', null, 'a signed-in client cannot select ' || t.tab) from unnest(array['rf_standards', 'rf_standard_tols']) t(tab);
select throws_ok($$ insert into public.rf_standards (std_no, item_code, rev) values ('STD-X', 'X', 1) $$, '42501', null, 'nor insert a sheet');
select throws_ok($$ insert into public.rf_standard_tols (tol_key) values ('raw') $$, '42501', null, 'nor insert a tolerance');
select throws_ok($$ update public.rf_standards set status = 'approved' $$, '42501', null, 'nor update a sheet');
select throws_ok($$ update public.rf_standard_tols set tol = 9 $$, '42501', null, 'nor update a tolerance');
select throws_ok(format('delete from public.%I', t.tab), '42501', null, 'nor delete from ' || t.tab) from unnest(array['rf_standards', 'rf_standard_tols']) t(tab);
select throws_ok($$ select private.rf_parse_standard('{}') $$, '42501', null, 'nor call the private parser');
set local role anon;
select throws_ok(format('select * from public.%I', t.tab), '42501', null, 'an anonymous client cannot select ' || t.tab) from unnest(array['rf_standards', 'rf_standard_tols']) t(tab);
reset role;

-- 2. รูปรหัสยาง รูปค่าของใบ ช่องที่ยังขาด ----------------------------------------------------------------------------------------
select is(private.rf_std_code(' rb-dm01 - 02--bk01-1000-10-20 '), '{"code":"RB-DM01-02-1000-10-20","color":"BK01","type":"02","valid":true}'::jsonb,
  'a code is normalised and its colour taken out');
select is(private.rf_std_code('RB-DM01-02-BK01-RD02-1000-10-20') ->> 'color', 'BK01-RD02', 'two colour parts stay one colour');
select is(private.rf_std_code('RB-DM02-04-1000-2.5-20') ->> 'code', 'RB-DM02-04-1000-2.5-20', 'decimal dimensions are part of the code');
select is(private.rf_std_code(x.code), jsonb_build_object('code', x.code, 'color', '', 'type', '', 'valid', false), 'not a sheet code, kept whole: ' || x.code)
from unnest(array['RB-NOFORMAT', 'RB-DM01-02-1000-10', 'XX-DM01-02-1000-10-20', 'RB-DM01-02-1000-10-20X', 'RB-DM01-02-ONE-10-20']) x(code);
select is(private.rf_std_key('  BK01    X '), 'bk01 x', 'colour and customer keys ignore case and repeated spaces');

select set_config('test.full', '{"mix":{"notes":["ข้อควรระวัง ก"],"stages":[{"stage":1,"mixerTemp":80,"dumpTemp":115,"mixMin":3}]},"step3":{"method":"บดเปิด"},"extrusion":{"screen":"40 mesh","plate":"P-01","rpm":[10,12]},"raw":{"id":{"target":10},"od":{"target":20}},"oven":{"temp":{"target":160},"min":{"target":60},"tray":"ถาด"}}', true);
select set_config('test.cabs', '[{"temp":{"target":146},"speed":2},{"temp":{"target":146,"tol":2},"speed":2},{"temp":{"target":160},"speed":2},{"temp":{"min":140,"max":150},"speed":2}]', true);
select set_config('test.hcm', jsonb_set(current_setting('test.full')::jsonb, '{hcm}', jsonb_build_object('cabinets', current_setting('test.cabs')::jsonb, 'strands', '4'))::text, true);
select is(private.rf_parse_standard(current_setting('test.full')::jsonb), current_setting('test.full')::jsonb, 'a complete sheet is kept as sent');
select is(private.rf_parse_standard(current_setting('test.hcm')::jsonb), current_setting('test.hcm')::jsonb, 'and one with the four HCM cabinets');
select is(private.rf_parse_standard(x.v), '{}'::jsonb, 'nothing to keep: ' || x.why)
from (values ('{}'::jsonb, 'empty object'), (null, 'no values'), ('{"mix":{"notes":["  "]},"step3":{"method":""},"extrusion":{"water":["","",""],"rpm":[]},"raw":{"id":{}},"oven":{},"hcm":{}}'::jsonb, 'blank fields')) x(v, why);
select is(private.rf_parse_standard('{"raw":{"od":{"target":1.50,"tol":0}},"extrusion":{"plate":"  P  ","water":["a","","c"]}}'),
  '{"raw":{"od":{"target":1.5,"tol":0}},"extrusion":{"plate":"P","water":["a","","c"]}}'::jsonb, 'texts are trimmed, a zero tolerance is kept');
select is(jsonb_array_length(private.rf_parse_standard(jsonb_build_object('mix', jsonb_build_object('notes', (select jsonb_agg('n' || i) from generate_series(1, 12) i)),
    'extrusion', jsonb_build_object('rpm', '[1,2,3,4]'::jsonb))) #> '{mix,notes}'), 12, 'twelve notes and four speeds are the most');
select throws_ok(format('select private.rf_parse_standard(%L::jsonb)', x.v), 'RF_INVALID_STANDARD', 'refused values: ' || x.why)
from (values
  ('[]', 'not an object'), ('"x"', 'a text'), ('{"other":1}', 'unknown section'),
  ('{"mix":[]}', 'mix is a list'), ('{"mix":{"x":1}}', 'unknown mix key'), ('{"mix":{"notes":"a"}}', 'notes not a list'), ('{"mix":{"notes":[1]}}', 'a note that is a number'),
  ('{"mix":{"notes":["1","2","3","4","5","6","7","8","9","10","11","12","13"]}}', 'thirteen notes'),
  (jsonb_build_object('mix', jsonb_build_object('notes', jsonb_build_array(repeat('a', 201))))::text, 'a note over 200 characters'),
  ('{"mix":{"stages":[{"stage":3,"mixMin":1}]}}', 'stage 3'), ('{"mix":{"stages":[{"mixMin":1}]}}', 'stage missing'), ('{"mix":{"stages":[{"stage":"1","mixMin":1}]}}', 'stage as text'),
  ('{"mix":{"stages":[{"stage":1,"mixMin":1},{"stage":1,"mixMin":2}]}}', 'a stage twice'), ('{"mix":{"stages":[{"stage":1},{"stage":2},{"stage":1}]}}', 'three stages'),
  ('{"mix":{"stages":[{"stage":1,"x":1}]}}', 'unknown stage key'), ('{"mix":{"stages":[{"stage":1,"mixerTemp":0}]}}', 'zero mixer temperature'),
  ('{"mix":{"stages":[{"stage":1,"dumpTemp":-1}]}}', 'negative dump temperature'), ('{"mix":{"stages":[{"stage":1,"mixMin":"3"}]}}', 'mix time as text'),
  ('{"step3":{"x":"a"}}', 'unknown step 3 key'), ('{"step3":{"temp":60}}', 'step 3 temperature as a number'),
  ('{"extrusion":{"x":"a"}}', 'unknown extrusion key'), ('{"extrusion":{"plate":1}}', 'plate as a number'), ('{"extrusion":{"water":["a","b"]}}', 'two water fields'),
  ('{"extrusion":{"rpm":[1,2,3,4,5]}}', 'five speeds'), ('{"extrusion":{"rpm":[0]}}', 'zero speed'), ('{"extrusion":{"rpm":[-2]}}', 'negative speed'),
  ('{"extrusion":{"rpm":["10"]}}', 'speed as text'), ('{"extrusion":{"rpm":[null]}}', 'speed null'), ('{"extrusion":{"rpm":10}}', 'speeds not a list'),
  ('{"raw":{"x":{"target":1}}}', 'unknown dimension'), ('{"raw":{"id":10}}', 'a pair that is a number'), ('{"raw":{"id":{"target":1,"x":1}}}', 'unknown pair key'),
  ('{"raw":{"id":{"target":0}}}', 'zero target'), ('{"raw":{"id":{"target":-1}}}', 'negative target'), ('{"raw":{"id":{"target":"10"}}}', 'target as text'),
  ('{"raw":{"id":{"target":1000001}}}', 'target over the maximum'), ('{"raw":{"id":{"target":10,"tol":-0.1}}}', 'negative tolerance'),
  ('{"raw":{"id":{"min":5,"max":5}}}', 'range min equals max'), ('{"raw":{"id":{"min":6,"max":5}}}', 'range min over max'), ('{"raw":{"id":{"min":5}}}', 'range without max'),
  ('{"raw":{"id":{"min":0,"max":5}}}', 'range from zero'), ('{"raw":{"id":{"target":5,"min":4,"max":6}}}', 'target and range'),
  ('{"raw":{"id":{"min":4,"max":6,"tol":1}}}', 'range with a tolerance'), ('{"raw":{"id":{"tol":1}}}', 'tolerance without a target'),
  ('{"oven":{"x":1}}', 'unknown oven key'), ('{"oven":{"temp":160}}', 'oven temperature not a pair'), ('{"oven":{"tray":1}}', 'tray as a number'),
  ('{"hcm":{"x":1}}', 'unknown HCM key'), ('{"hcm":{"strands":"4"}}', 'HCM without cabinets'), ('{"hcm":{"cabinets":[{},{},{}]}}', 'three cabinets'),
  ('{"hcm":{"cabinets":[{},{},{},{},{}]}}', 'five cabinets'), ('{"hcm":{"cabinets":[{"time":1},{},{},{}]}}', 'unknown cabinet key'),
  ('{"hcm":{"cabinets":[{"speed":0},{},{},{}]}}', 'zero belt speed'), ('{"hcm":{"cabinets":[{"speed":"2"},{},{},{}]}}', 'belt speed as text')
) x(v, why);

create schema st_t;
grant usage on schema st_t to authenticated;
-- ช่องที่ยังขาดของใบรหัส p_item ค่า p_content
create function st_t.gaps(p_item text, p_content jsonb, p_color text default 'bk01', p_known boolean default true, p_issues jsonb default '[]') returns text[] language sql stable as $$
  select array(select g from unnest(private.rf_std_gaps(jsonb_populate_record(null::public.rf_standards,
    jsonb_build_object('item_code', p_item, 'color_key', p_color, 'content', p_content, 'issues', p_issues)), p_known)) g order by g)
$$;
select set_config('test.i02', 'RB-DM01-02-1000-10-20', true);
select is(st_t.gaps(current_setting('test.i02'), current_setting('test.full')::jsonb), '{}'::text[], 'a complete sheet has no gap, although no tolerance is set');
select is(st_t.gaps(current_setting('test.i02'), current_setting('test.hcm')::jsonb), '{}'::text[], 'nor one with the four cabinets');
select is(st_t.gaps(current_setting('test.i02'), current_setting('test.full')::jsonb, 'bk01', false), array['itemCode'], 'a code unknown to the BOM is a gap');
select is(st_t.gaps('RB-DM01-02-BK01-1000-10-20', current_setting('test.full')::jsonb), array['itemCode'], 'so is a code that still carries a colour');
select is(st_t.gaps(current_setting('test.i02'), current_setting('test.full')::jsonb, ''), array['color'], 'the colour is required');
select is(st_t.gaps(current_setting('test.i02'), current_setting('test.full')::jsonb #- x.path, 'bk01'), array[x.gap], 'missing field is named: ' || x.gap)
from (values ('{extrusion,plate}'::text[], 'extrusion.plate'), ('{extrusion,rpm}', 'extrusion.rpm'), ('{raw,id}', 'raw.id'), ('{raw,od}', 'raw.od'),
             ('{oven,temp}', 'oven.temp'), ('{oven,min}', 'oven.min')) x(path, gap);
select is(st_t.gaps(current_setting('test.i02'), current_setting('test.hcm')::jsonb #- x.path), array[x.gap], 'missing HCM value is named: ' || x.gap)
from (values ('{hcm,cabinets,0,temp}'::text[], 'hcm.1.temp'), ('{hcm,cabinets,1,speed}', 'hcm.2.speed'), ('{hcm,cabinets,2,temp}', 'hcm.3.temp'), ('{hcm,cabinets,3,speed}', 'hcm.4.speed')) x(path, gap);
select is(st_t.gaps(x.item, jsonb_set(current_setting('test.full')::jsonb, '{raw}', x.raw::jsonb)), x.gaps::text[], 'dimensions by shape: ' || x.why)
from (values
  ('RB-DM01-01-1000-0-20', '{"od":{"target":1}}', '{}', 'type 01 needs the outer diameter only'),
  ('RB-DM01-01-1000-0-20', '{"id":{"target":1}}', '{raw.od}', 'type 01 without it'),
  ('RB-DM01-03-1000-2-20', '{"th":{"target":1},"w":{"target":2}}', '{}', 'type 03 needs thickness and width'),
  ('RB-DM01-04-1000-2-20', '{"od":{"target":1}}', '{raw.th,raw.w}', 'type 04 without them'),
  ('RB-DM01-09-1000-2-20', '{"w":{"target":1}}', '{}', 'another shape needs any one dimension'),
  ('RB-DM01-09-1000-2-20', '{"th":{"min":1,"max":2}}', '{}', 'a range counts as the dimension')
) x(item, raw, gaps, why);
select is(st_t.gaps('RB-DM01-09-1000-2-20', current_setting('test.full')::jsonb - 'raw'), array['raw'], 'another shape with no dimension at all');
select is(st_t.gaps(current_setting('test.i02'), current_setting('test.full')::jsonb, 'bk01', true, '[{"path":"raw.id","text":"x"}]'), array['issues'],
  'an issue found at import that is left is a gap');

-- 3. บัญชีทดสอบ ข้อมูลจริง ตัวช่วย ---------------------------------------------------------------------------------------------
create or replace function private.bom_real_open() returns boolean language sql stable set search_path = '' as $$ select true $$;
insert into auth.users (id, email, raw_user_meta_data) values ('8f190000-0000-0000-0000-000000000001', 'rfstd-admin@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8f190000-0000-0000-0000-000000000101', 'RFSTD-ADMIN', 'Rfstd', 'Admin', 'rfstd-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8f190000-0000-0000-0000-000000000001');
-- persona เพิ่ม: ผู้ช่วยผู้จัดการแผนก QA และ RB (เป็นหัวหน้าแต่ไม่อยู่ในกลุ่มวางแผน bom_can_edit)
insert into public.employees (employee_no, first_name, last_name, email, job_title, department_id, role_id, is_active, is_test)
select v.no, 'ทดสอบ', v.name, lower(v.no) || '@sandbox.local', v.name,
  (select id from public.departments where code = v.dept), (select id from public.roles where code = 'assistant_department_manager'), false, true
from (values ('SBX-QA-AMGR-T', 'ผู้ช่วย ผจก. QA', 'QA'), ('SBX-RB-AMGR-T', 'ผู้ช่วย ผจก. RB', 'RB')) v(no, name, dept);
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
-- พนักงานจริงสองแผนก: ST เปิด RubberFlow ได้ · PK เปิดไม่ได้
insert into auth.users (id, email, raw_user_meta_data) values ('8f190000-0000-0000-0000-000000000002', 'rfstd-st@test.local', '{}'), ('8f190000-0000-0000-0000-000000000003', 'rfstd-pk@test.local', '{}');
insert into public.employees (employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id)
select v.no, 'Rfstd', v.dept, v.email, 'Staff', (select id from public.departments where code = v.dept), (select id from public.roles where code = 'staff'), v.uid::uuid
from (values ('RFSTD-ST', 'ST', 'rfstd-st@test.local', '8f190000-0000-0000-0000-000000000002'), ('RFSTD-PK', 'PK', 'rfstd-pk@test.local', '8f190000-0000-0000-0000-000000000003')) v(no, dept, email, uid);
-- แถวของระบบจริง: โหมดทดสอบต้องไม่เห็น ไม่ใช้ และไม่ลบ
insert into public.bom_items (code, kind, name, owner_dept, uom) values ('RB-DM01-02-1000-10-20', 'RB', 'ยางจริง', 'RB', 'kg'), ('RB-DM08-02-1000-10-20', 'RB', 'ยางมีแต่ของจริง', 'RB', 'kg');
insert into public.rf_standards (is_test, std_no, item_code, color, rev, status, approved_at, content) values
  (false, 'STD-REAL', 'RB-DM01-02-1000-10-20', 'BK01', 7, 'approved', now(), current_setting('test.full')::jsonb),
  (false, 'STD-REAL-E', 'RB-NOSHEET-1', '', 1, 'approved', now(), current_setting('test.full')::jsonb);
insert into public.rf_standard_tols (is_test, tol_key, tol) values (false, 'raw', 9);

create function st_t.rver() returns bigint language sql stable as $$ select (public.app_rf_master() ->> 'version')::bigint $$;
create function st_t.rf(p_changes jsonb, p_action text, p_base bigint default null) returns jsonb language sql volatile as $$
  select public.app_rf_save(p_changes, coalesce(p_base, st_t.rver()), p_action)
$$;
create function st_t.sec(p_list text, p_rows jsonb) returns jsonb language sql immutable as $$
  select jsonb_build_object(p_list, jsonb_build_object('upsert', p_rows))
$$;
create function st_t.rec(p_list text, p_id text) returns jsonb language sql stable as $$
  select x from jsonb_array_elements(public.app_rf_master() -> p_list) x where x ->> 'id' = p_id
$$;
create function st_t.std(p_id text) returns jsonb language sql stable as $$ select st_t.rec('standards', p_id) $$;
create function st_t.row(p_id text, p_item text, p_values jsonb, p_color text default 'BK01', p_customer text default '', p_issues jsonb default '[]') returns jsonb language sql immutable as $$
  select jsonb_build_object('id', p_id, 'itemCode', p_item, 'color', p_color, 'customer', p_customer, 'values', p_values, 'issues', p_issues)
$$;
create function st_t.save(p_id text, p_item text, p_values jsonb, p_color text default 'BK01', p_customer text default '', p_base bigint default null) returns jsonb language sql volatile as $$
  select st_t.rf(st_t.sec('standards', jsonb_build_array(st_t.row(p_id, p_item, p_values, p_color, p_customer))), 'saveStandard', p_base)
$$;
-- บันทึกใบที่เก็บซ้ำโดยทับด้วย p_patch
create function st_t.edit(p_id text, p_patch jsonb, p_base bigint default null) returns jsonb language sql volatile as $$
  select st_t.rf(st_t.sec('standards', jsonb_build_array(st_t.std(p_id) || p_patch)), 'saveStandard', p_base)
$$;
-- ใส่ค่า p_value ที่ p_path ของ values ของใบที่เก็บ (p_value null = เอาคีย์ออก)
create function st_t.setv(p_id text, p_path text[], p_value jsonb) returns jsonb language sql volatile as $$
  select st_t.edit(p_id, jsonb_build_object('values', case when p_value is null then (st_t.std(p_id) -> 'values') #- p_path else jsonb_set(st_t.std(p_id) -> 'values', p_path, p_value) end))
$$;
create function st_t.approve(p_ids text[], p_base bigint default null) returns jsonb language sql volatile as $$
  select st_t.rf(st_t.sec('standards', (select coalesce(jsonb_agg(coalesce(st_t.std(i.id), jsonb_build_object('id', i.id)) || '{"status":"approved"}'::jsonb order by i.ord), '[]')
                                        from unnest(p_ids) with ordinality i(id, ord))), 'approveStandards', p_base)
$$;
create function st_t.tol(p_key text, p_tol numeric, p_base bigint default null) returns jsonb language sql volatile as $$
  select st_t.rf(st_t.sec('standardTols', jsonb_build_array(jsonb_build_object('id', p_key, 'tol', p_tol))), 'saveStandardTol', p_base)
$$;
create function st_t.tolrec(p_key text) returns jsonb language sql stable as $$ select st_t.rec('standardTols', p_key) $$;
-- อ่าน / เขียนตารางข้ามสิทธิ์ (ของตัวช่วยทดสอบเท่านั้น)
create function st_t.audit() returns jsonb language sql stable security definer as $$
  select a.metadata from public.audit_logs a where a.action = 'RF_SAVE' order by a.entity_id::bigint desc limit 1
$$;
create function st_t.audits() returns integer language sql stable security definer as $$
  select count(*)::integer from public.audit_logs a where a.action = 'RF_SAVE'
$$;
create function st_t.std_rows(p_test boolean default true) returns integer language sql stable security definer as $$
  select count(*)::integer from public.rf_standards where is_test = p_test
$$;
create function st_t.lot_rows() returns integer language sql stable security definer as $$
  select count(*)::integer from public.rf_lots where is_test and lot_no like any (array['EX-%', 'CU-%'])
$$;
-- ใบตั้งต้นใส่ตรงในตาราง (ใช้ในข้อเลือกใบและล็อต และจำลองร่างจากการนำเข้า) · ใบที่ใช้งานเดิมของกุญแจเดียวกันเป็น retired
create function st_t.put(p_no text, p_item text, p_content jsonb, p_rev integer default 1, p_color text default 'BK01', p_customer text default '',
                         p_status text default 'approved', p_issues jsonb default '[]') returns void language plpgsql volatile security definer as $$
begin
  if p_status = 'approved' then
    update public.rf_standards set status = 'retired', retired_at = now()
    where is_test and status = 'approved' and item_code = p_item and color_key = private.rf_std_key(p_color) and customer_key = private.rf_std_key(p_customer);
  end if;
  insert into public.rf_standards (is_test, std_no, item_code, color, customer, rev, status, content, issues, approved_at)
  values (true, p_no, p_item, p_color, p_customer, p_rev, p_status, p_content, p_issues, case when p_status = 'approved' then now() end);
  update public.rf_master_state set version = version + 1 where is_test;
end;
$$;
-- ใบที่ผู้บันทึกเห็นบนจอ {id, rev}
create function st_t.ref(p_no text) returns jsonb language sql stable security definer as $$
  select jsonb_build_object('id', s.std_no, 'rev', s.rev) from public.rf_standards s where s.is_test and s.std_no = p_no
$$;

-- 4. ข้อมูลตั้งต้น (โหมดทดสอบ) ------------------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"8f190000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select ok(st_t.rf(st_t.sec('materials', '[{"code":"MAT-A","name":"ยาง","category":"วัตถุดิบ","storage":"A-1","uom":"kg","active":true},
  {"code":"MAT-B","name":"เขม่าดำ","category":"วัตถุดิบ","storage":"A-1","uom":"kg","active":true}]'::jsonb), 'saveMaterial') is not null, 'the planner adds the materials');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select ok(st_t.rf(st_t.sec('recipes', jsonb_build_array(jsonb_build_object('id', 'RM', 'revision', 1, 'productCode', 'P-RM', 'uom', 'pcs', 'batchKg', 50,
  'stages', '[{"stage":1,"mixerTemp":80,"dumpTemp":115,"mixMin":3},{"stage":2,"mixerTemp":90,"dumpTemp":140,"mixMin":2}]'::jsonb, 'dumpTol', 6, 'restHours', 0, 'yieldPerKg', 6.1,
  'items', '[{"materialCode":"MAT-A","phr":100,"stage":1},{"materialCode":"MAT-B","phr":50,"stage":1}]'::jsonb, 'status', 'draft'))), 'createRecipe') is not null, 'RB drafts the recipe');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select ok(st_t.rf(st_t.sec('recipes', jsonb_build_array(st_t.rec('recipes', 'RM') || '{"status":"approved"}'::jsonb)), 'approveRecipe') is not null, 'the RB head approves it');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select set_config('test.wo', '{"customer":"ACME","customerPo":"PI-S","recipeId":"RM","recipeRevision":1,"color":"ดำ","targetQty":1000,"targetKg":150,"producedQty":0,"startDate":1762387200000,"dueDate":1765065600000,"priority":"normal","note":"","status":"planned"}', true);
select ok(st_t.rf(st_t.sec('orders', (select jsonb_agg(current_setting('test.wo')::jsonb || jsonb_build_object('id', 'WO-' || w.s))
  from unnest(array['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']) w(s))), 'createOrder') is not null, 'the planner opens the work orders');
select ok(st_t.rf(st_t.sec('orders', (select jsonb_agg(w || '{"status":"released"}'::jsonb) from jsonb_array_elements(public.app_rf_master() -> 'orders') w)), 'setOrderStatus') is not null,
  'and releases them');

reset role;
insert into public.bom_items (is_test, code, kind, name, owner_dept, uom)
select true, c, 'RB', 'ยางทดสอบ', 'RB', 'kg' from unnest(array['RB-DM01-02-1000-10-20', 'RB-DM02-02-1000-10-20', 'RB-DM03-02-BK01-1000-10-20', 'RB-DM04-02-1000-10-20',
  'RB-DM05-02-1000-10-20', 'RB-DM06-02-1000-10-20', 'RB-DM07-02-1000-10-20']) c;
update public.rf_orders o set source_job_no = null, product_code = v.item, customer = v.customer
from (values ('A', 'RB-DM11-02-1000-10-20', 'ACME'), ('B', 'RB-DM11-02-1000-10-20', '  ลูกค้าตัวอย่าง    ก '), ('C', 'RB-DM13-02-RD02-1000-10-20', 'ACME'),
             ('D', 'RB-DM13-02-1000-10-20', 'ACME'), ('E', 'RB-NOSHEET-1', 'ACME'), ('F', 'RB-DM12-04-1000-2-20', 'ACME'),
             ('G', 'RB-DM13-02-GY09-1000-10-20', 'ACME'), ('H', 'RB-DM15-02-1000-10-20', 'ACME')) v(s, item, customer)
where o.is_test and o.wo_no = 'WO-' || v.s;
insert into public.rf_molds (is_test, mold_no, name, kind, unit, per_cycle, clean_every) values
  (true, 'MD-T', 'แม่พิมพ์ทดสอบ', 'mold', 'pcs', 10, 100000), (true, 'DIE-T', 'หัวดายทดสอบ', 'die', 'm', 1, 100000);
insert into public.rf_lots (is_test, lot_no, stage, order_no, uom, good_qty, qc, transferred_qty)
select true, x.p || w.s, x.stage, 'WO-' || w.s, x.uom, 1000, 'pass', 1000
from unnest(array['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']) w(s), (values ('MX-', 'mixing', 'kg'), ('E0-', 'extrusion', 'pcs')) x(p, stage, uom);
insert into public.rf_transfers (is_test, transfer_no, lot_no, order_no, from_stage, to_stage, uom, qty_sent, qty_received, remaining, status, received_at)
select true, x.t || w.s, x.p || w.s, 'WO-' || w.s, x.f, x.g, x.uom, 1000, 1000, 1000, 'received', now()
from unnest(array['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']) w(s), (values ('TR-', 'MX-', 'mixing', 'extrusion', 'kg'), ('TC-', 'E0-', 'extrusion', 'curing', 'pcs')) x(t, p, f, g, uom);
update public.rf_master_state set version = version + 1 where is_test;
set local role authenticated;

-- 5. ร่างและสิทธิ์ของร่าง -----------------------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select set_config('test.v0', st_t.rver()::text, true);
select lives_ok($$ select st_t.save('STD-A1', current_setting('test.i02'), current_setting('test.full')::jsonb) $$, 'RB staff drafts a sheet');
select is((select jsonb_agg(k order by k) from jsonb_object_keys(st_t.std('STD-A1')) k),
  '["color","createdAt","createdBy","customer","id","issues","itemCode","rev","source","status","updatedAt","updatedBy","values"]'::jsonb, 'the record has the contract keys');
select is(st_t.std('STD-A1') - array['createdAt', 'updatedAt', 'createdBy', 'updatedBy'],
  jsonb_build_object('id', 'STD-A1', 'itemCode', current_setting('test.i02'), 'color', 'BK01', 'customer', '', 'rev', 1, 'status', 'draft',
    'values', current_setting('test.full')::jsonb, 'issues', '[]'::jsonb, 'source', ''),
  'a general draft of revision 1; the real revision 7 of the same code does not count');
select is(st_t.std('STD-A1') ->> 'createdBy', 'ทดสอบ พนักงาน RB', 'with its author');
select is(st_t.audit() -> 'standards', jsonb_build_array(jsonb_build_object('id', 'STD-A1', 'item', current_setting('test.i02'), 'color', 'BK01', 'customer', '', 'rev', 1,
  'before', null, 'after', current_setting('test.full')::jsonb)), 'the audit entry has the new values and nothing before');
select is((select jsonb_agg(x ->> 'id') from jsonb_array_elements(public.app_rf_master_since(current_setting('test.v0')::bigint) -> 'changes' -> 'standards' -> 'upsert') x),
  '["STD-A1"]'::jsonb, 'the delta carries it');
select is((select count(*)::integer from jsonb_object_keys(public.app_rf_master_since(0) -> 'changes')), 16, 'the delta has sixteen lists');
select set_config('test.v', st_t.rver()::text, true), set_config('test.a', st_t.audits()::text, true);
select lives_ok($$ select st_t.edit('STD-A1', '{}', 1) $$, 'saving the same content again, even from an old version, is accepted');
select is(st_t.rver() || '/' || st_t.audits(), current_setting('test.v') || '/' || current_setting('test.a'), 'and writes nothing: no new version, no audit entry');

-- เซิร์ฟเวอร์ให้ Rev. และเมินช่องที่ client ห้ามตั้ง
select lives_ok($$ select st_t.edit('STD-A1', '{"rev":99,"status":"approved","source":"ปลอม","approvedBy":"ปลอม","values":{"extrusion":{"plate":"P-02"}}}') $$, 'a draft edit that claims a revision and a status');
select is(jsonb_build_array(st_t.std('STD-A1') -> 'rev', st_t.std('STD-A1') -> 'status', st_t.std('STD-A1') -> 'source', st_t.std('STD-A1') ? 'approvedBy', st_t.std('STD-A1') -> 'values'),
  '[1,"draft","",false,{"extrusion":{"plate":"P-02"}}]'::jsonb, 'keeps revision 1 and draft: only the values change');
select lives_ok($$ select st_t.edit('STD-A1', jsonb_build_object('values', current_setting('test.full')::jsonb)) $$, 'and puts them back');

-- พนักงาน RB และกลุ่มวางแผนแตะค่าเผื่อไม่ได้
select throws_ok($$ select st_t.setv('STD-A1', '{raw,od,tol}', '0.5') $$, 'RF_FORBIDDEN', 'RB staff cannot set a tolerance inside a draft');
select throws_ok($$ select st_t.save('STD-X', 'RB-DM02-02-1000-10-20', jsonb_set(current_setting('test.full')::jsonb, '{oven,temp,tol}', '5')) $$, 'RF_FORBIDDEN', 'nor create a sheet with one');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select throws_ok($$ select st_t.setv('STD-A1', '{raw,od,tol}', '0.5') $$, 'RF_FORBIDDEN', 'nor can the planner');
select lives_ok($$ select st_t.setv('STD-A1', '{step3,note}', '"หมายเหตุ"') $$, 'the planner edits a draft');
select is(st_t.std('STD-A1') ->> 'updatedBy', 'ทดสอบ พนักงานวางแผน', 'and is recorded as the last editor');

-- หัวหน้า QA ที่ไม่อยู่ในกลุ่มวางแผน: ค่าเผื่อเท่านั้น
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_amgr_t')::uuid);
select lives_ok($$ select st_t.setv('STD-A1', '{raw,od,tol}', '0.5') $$, 'the QA head sets a tolerance in the draft');
select is(st_t.std('STD-A1') #> '{values,raw,od}', '{"target":20,"tol":0.5}'::jsonb, 'it is stored');
select is(st_t.audit() #> '{standards,0,before,raw,od}', '{"target":20}'::jsonb, 'the audit entry keeps the value before');
select throws_ok($$ select st_t.setv('STD-A1', '{raw,od,target}', '21') $$, 'RF_FORBIDDEN', 'the QA head cannot change a value');
select throws_ok($$ select st_t.setv('STD-A1', '{extrusion,plate}', '"P-09"') $$, 'RF_FORBIDDEN', 'nor a text');
select throws_ok($$ select st_t.edit('STD-A1', jsonb_build_object('values', jsonb_set(jsonb_set(st_t.std('STD-A1') -> 'values', '{raw,od,tol}', '1'), '{oven,tray}', '"อื่น"'))) $$,
  'RF_FORBIDDEN', 'nor slip a value in together with a tolerance');
select throws_ok($$ select st_t.edit('STD-A1', '{"customer":"ลูกค้าตัวอย่าง ก"}') $$, 'RF_FORBIDDEN', 'nor move the draft to a customer');
select throws_ok($$ select st_t.edit('STD-A1', '{"color":"RD02"}') $$, 'RF_FORBIDDEN', 'nor change its colour');
select throws_ok($$ select st_t.save('STD-X', 'RB-DM02-02-1000-10-20', current_setting('test.full')::jsonb) $$, 'RF_FORBIDDEN', 'nor create a sheet of a new code');
select lives_ok($$ select st_t.setv('STD-A1', '{oven,temp,tol}', '5') $$, 'another tolerance');
-- ผู้จัดการแผนก QA อยู่ในกลุ่มวางแผน (QA เป็นแผนกในสายผลิต) จึงร่างค่าได้ด้วยเหมือนร่างสูตร
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_mgr')::uuid);
select lives_ok($$ select st_t.setv('STD-A1', '{step3,note}', '"QA"') $$, 'the QA department manager is in the planner group, so may also edit a value');

select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select lives_ok($$ select st_t.setv('STD-A1', '{step3,note}', '"แก้หมายเหตุ"') $$, 'RB staff edits a value of a draft that has tolerances and keeps them');
select throws_ok($$ select st_t.setv('STD-A1', '{raw,od,tol}', '0.9') $$, 'RF_FORBIDDEN', 'but cannot change a tolerance');
select throws_ok($$ select st_t.setv('STD-A1', '{raw,od,tol}', null) $$, 'RF_FORBIDDEN', 'nor take one off a value');
-- ลอกไปเป็นใบลูกค้า
select throws_ok($$ select st_t.save('STD-C1', current_setting('test.i02'), st_t.std('STD-A1') -> 'values', 'BK01', 'ลูกค้าตัวอย่าง ก') $$,
  'RF_FORBIDDEN', 'RB staff copying a sheet to a customer cannot carry its tolerances');
select lives_ok($$ select st_t.save('STD-C1', current_setting('test.i02'), current_setting('test.full')::jsonb, 'BK01', '  ลูกค้าตัวอย่าง   ก ') $$, 'without them the customer sheet is drafted');
select is(st_t.std('STD-C1') ->> 'customer' || ' ' || (st_t.std('STD-C1') ->> 'rev'), 'ลูกค้าตัวอย่าง ก 1', 'its own revision 1, with the spaces of the name collapsed');

-- ผู้ไม่มีสิทธิ์: ปฏิเสธก่อนดูเนื้อหา
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select st_t.save('STD-X', 'RB-DM02-02-1000-10-20', current_setting('test.full')::jsonb) $$, 'RF_FORBIDDEN', 'QA staff cannot draft');
select throws_ok($$ select st_t.rf(st_t.sec('standards', '[1]'), 'saveStandard') $$, 'RF_FORBIDDEN', 'refused before the content is looked at');
select ok(st_t.std('STD-A1') is not null, 'but QA staff see the sheets');
select public.app_sandbox_enter(current_setting('test.p_sbx_st_staff')::uuid);
select throws_ok($$ select st_t.setv('STD-A1', '{step3,note}', '"ST"') $$, 'RF_FORBIDDEN', 'another department cannot edit');
select throws_ok($$ select st_t.rf(st_t.sec('standards', '[{"values":{"x":1}}]'), 'saveStandard') $$, 'RF_FORBIDDEN', 'whatever it sends');
select ok(st_t.std('STD-A1') is not null, 'and still sees the sheets');
select public.app_sandbox_enter(current_setting('test.p_sbx_pk_staff')::uuid);
select throws_ok($$ select st_t.save('STD-X', 'RB-DM02-02-1000-10-20', current_setting('test.full')::jsonb) $$, 'RF_FORBIDDEN', 'PK staff cannot draft');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select throws_ok($$ select st_t.save('STD-X', 'RB-DM02-02-1000-10-20', current_setting('test.full')::jsonb) $$, 'RF_FORBIDDEN', 'nor an assistant manager of another department');

-- อนุมัติ: หัวหน้า RB เท่านั้น
select set_config('test.a', st_t.audits()::text, true);
-- หนึ่งคอลัมน์ต่อแถว: pg_prove นับผลเฉพาะบรรทัดที่ขึ้นต้นด้วย ok / not ok · case = สลับบทบาทก่อนแล้วจึงตรวจ
select case when public.app_sandbox_enter(current_setting('test.p_' || x.persona)::uuid) is not null then
       throws_ok($$ select st_t.approve(array['STD-A1']) $$, 'RF_FORBIDDEN', 'cannot approve: ' || x.persona) end
from unnest(array['sbx_pp_staff', 'sbx_rb_staff', 'sbx_qa_staff', 'sbx_qa_mgr', 'sbx_qa_amgr_t', 'sbx_st_staff', 'sbx_pk_mgr', 'sbx_pk_staff']) x(persona);
select throws_ok($$ select st_t.rf(st_t.sec('standards', '[1]'), 'approveStandards') $$, 'RF_FORBIDDEN', 'refused before the content is looked at when approving');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select st_t.rf(st_t.sec('standards', '[{}]'), 'approveStandards') $$, 'RF_FORBIDDEN', 'also for RB staff');
select is(st_t.std('STD-A1') ->> 'status', 'draft', 'the sheet is still a draft');
select is(st_t.audits(), current_setting('test.a')::integer, 'and no refusal wrote an audit entry');

-- คำสั่งและชุดต้องตรงกัน · saveStandard ครั้งละหนึ่งใบ · รูปแถว
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok(format($q$ select st_t.rf(st_t.sec(%L, '[{"id":"STD-A1"}]'), %L) $q$, x.sec, x.action), 'RF_INVALID_STANDARD', x.sec || ' cannot be sent with ' || x.action)
from (values ('standards', 'saveMaterial'), ('standards', 'saveStandardTol'), ('standards', 'recordCuring'), ('standardTols', 'saveStandard'),
             ('standardTols', 'approveStandards'), ('standardTols', 'saveMaterial')) x(sec, action);
select set_config('test.v', st_t.rver()::text, true), set_config('test.a', st_t.audits()::text, true);
select lives_ok($$ select st_t.rf('{}', 'saveStandard') $$, 'a command without any row is answered like any other empty save');
select is(st_t.rver() || '/' || st_t.audits(), current_setting('test.v') || '/' || current_setting('test.a'), 'and writes nothing');
select throws_ok($$ select st_t.rf(st_t.sec('standards', jsonb_build_array(st_t.row('STD-X', 'RB-DM02-02-1000-10-20', '{}'), st_t.row('STD-Y', 'RB-DM07-02-1000-10-20', '{}'))), 'saveStandard') $$,
  'RF_INVALID_STANDARD', 'saveStandard with two sheets');
select throws_ok(format($q$ select st_t.rf(st_t.sec('standards', jsonb_build_array(st_t.row('STD-X', 'RB-DM02-02-1000-10-20', '{}') || %L::jsonb)), 'saveStandard') $q$, x.patch),
  'RF_INVALID_STANDARD', 'refused row: ' || x.why)
from (values ('{"id":""}', 'no id'), ('{"id":"X-1"}', 'id without STD-'), ('{"id":"STD-a b"}', 'id with a space'), ('{"itemCode":""}', 'no item code'),
             ('{"itemCode":"rb-dm02-02-1000-10-20"}', 'item code not normalised'), ('{"itemCode":"RB-DM02-02-BK01-1000-10-20"}', 'item code with a colour'),
             ('{"color":1}', 'colour as a number'), (jsonb_build_object('color', repeat('c', 41))::text, 'colour too long'),
             (jsonb_build_object('customer', repeat('c', 121))::text, 'customer too long'), ('{"values":[1]}', 'values not an object'), ('{"values":{"x":1}}', 'unknown value'),
             ('{"issues":[{"path":"a","text":"b"}]}', 'an issue on a new sheet'), ('{"issues":"x"}', 'issues not a list')) x(patch, why);
select is(st_t.std_rows(), 2, 'none of them was stored');

-- 6. วงจร Rev. ---------------------------------------------------------------------------------------------------------------
select set_config('test.vA', st_t.rver()::text, true);
select lives_ok($$ select st_t.approve(array['STD-A1']) $$, 'the RB head approves the draft');
select is(st_t.std('STD-A1') ->> 'status' || ' ' || (st_t.std('STD-A1') ->> 'approvedBy') || ' ' || (st_t.std('STD-A1') ? 'approvedAt')::text,
  'approved ทดสอบ ผจก. RB true', 'with the approver and time');
select is(st_t.audit() -> 'standards', jsonb_build_array(jsonb_build_object('id', 'STD-A1', 'item', current_setting('test.i02'), 'color', 'BK01', 'customer', '', 'rev', 1,
  'approved', true, 'retired', '[]'::jsonb)), 'the approval is audited');
select throws_ok($$ select st_t.setv('STD-A1', '{step3,note}', '"หลังอนุมัติ"') $$, 'RF_REVISION_IMMUTABLE', 'an approved sheet cannot be edited, even by the head');
select throws_ok($$ select st_t.approve(array['STD-A1']) $$, 'RF_INVALID_TRANSITION', 'nor approved twice');

select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select st_t.save('STD-A2', current_setting('test.i02'), jsonb_set(st_t.std('STD-A1') -> 'values', '{raw,od,tol}', '2')) $$,
  'RF_FORBIDDEN', 'a new revision by RB staff cannot change a tolerance of the sheet in use');
select throws_ok($$ select st_t.save('STD-A2', current_setting('test.i02'), (st_t.std('STD-A1') -> 'values') #- '{oven,temp,tol}') $$,
  'RF_FORBIDDEN', 'nor drop one');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_amgr_t')::uuid);
select throws_ok($$ select st_t.save('STD-A2', current_setting('test.i02'), jsonb_set(st_t.std('STD-A1') -> 'values', '{raw,od,target}', '22')) $$,
  'RF_FORBIDDEN', 'the QA head cannot open a revision with other values');
select lives_ok($$ select st_t.save('STD-A2', current_setting('test.i02'), jsonb_set(st_t.std('STD-A1') -> 'values', '{raw,id,tol}', '0.3')) $$,
  'but can open one that only changes tolerances');
select is(st_t.std('STD-A2') ->> 'status' || ' ' || (st_t.std('STD-A2') ->> 'rev') || ' / ' || (st_t.std('STD-A1') ->> 'status'), 'draft 2 / approved',
  'the server numbers it 2 and revision 1 stays in use');
select is(st_t.audit() #> '{standards,0,before,raw,id}', '{"target":10}'::jsonb, 'the audit compares with the sheet in use');

select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select st_t.save('STD-A3', current_setting('test.i02'), st_t.std('STD-A1') -> 'values') $$, 'RF_CONFLICT', 'a second draft of the same code, colour and customer');
select throws_ok($$ select st_t.save('STD-A3', current_setting('test.i02'), st_t.std('STD-A1') -> 'values', 'bk01') $$, 'RF_CONFLICT', 'whatever the case of the colour');
select lives_ok($$ select st_t.save('STD-R1', current_setting('test.i02'), current_setting('test.full')::jsonb, 'RD02') $$, 'another colour has its own draft');
select throws_ok($$ select st_t.edit('STD-R1', '{"color":"BK01"}') $$, 'RF_CONFLICT', 'a draft cannot be moved onto a key that has a draft');
select throws_ok($$ select st_t.edit('STD-R1', '{"createdAt":1}') $$, 'RF_CONFLICT', 'the same id with another creation time is someone else''s sheet');

select set_config('test.base', st_t.rver()::text, true);
select lives_ok($$ select st_t.setv('STD-A2', '{step3,note}', '"คนแรก"') $$, 'a draft is changed');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select st_t.edit('STD-A2', jsonb_build_object('values', current_setting('test.full')::jsonb), current_setting('test.base')::bigint) $$,
  'RF_STALE', 'editing a draft that changed after the version on screen');
select throws_ok($$ select st_t.approve(array['STD-A2'], current_setting('test.base')::bigint) $$, 'RF_STALE', 'approving one that changed after the version on screen');
select lives_ok($$ select st_t.approve(array['STD-A2']) $$, 'the current draft is approved');
select is(st_t.std('STD-A1') ->> 'status' || ' ' || (st_t.std('STD-A1') ? 'retiredAt')::text || ' ' || (st_t.std('STD-A1') ? 'approvedAt')::text || ' / ' || (st_t.std('STD-A2') ->> 'status'),
  'retired true true / approved', 'revision 1 is retired in the same command and keeps its approval');
select is(st_t.audit() #> '{standards,0,retired}', '["STD-A1"]'::jsonb, 'the audit names the retired sheet');
select throws_ok($$ select st_t.approve(array['STD-A1']) $$, 'RF_INVALID_TRANSITION', 'a retired sheet cannot be approved again');
select throws_ok($$ select st_t.setv('STD-A1', '{step3,note}', '"x"') $$, 'RF_REVISION_IMMUTABLE', 'nor edited');

reset role;
select st_t.put('STD-O5', 'RB-DM04-02-1000-10-20', current_setting('test.full')::jsonb, 5);
select st_t.put('STD-O3', 'RB-DM04-02-1000-10-20', current_setting('test.full')::jsonb, 3, 'BK01', '', 'draft');
select throws_ok($$ insert into public.rf_standards (is_test, std_no, item_code, color, rev, status, approved_at) values (true, 'STD-DUP', 'RB-DM04-02-1000-10-20', ' bk01 ', 9, 'approved', now()) $$,
  '23505', null, 'the unique index allows one approved sheet per code, colour and customer');
select throws_ok($$ update public.rf_standards set status = 'retired' where is_test and std_no = 'STD-O5' $$, '23514', null, 'a retired sheet must have its time');
select throws_ok($$ update public.rf_orders set std_color = repeat('c', 41) where is_test and wo_no = 'WO-A' $$, '23514', null, 'the remembered colour is at most 40 characters');
set local role authenticated;
select throws_ok($$ select st_t.approve(array['STD-O3']) $$, 'RF_REVISION_ORDER', 'a revision older than the one in use cannot be approved');

-- 7. อนุมัติเป็นชุด รหัสไม่มีใน BOM ปัญหาจากการนำเข้า ร่างซ้ำ -----------------------------------------------------------------------
select lives_ok($$ select st_t.save('STD-B1', 'RB-DM02-02-1000-10-20', current_setting('test.full')::jsonb) $$, 'a second complete draft');
select lives_ok($$ select st_t.save('STD-B2', 'RB-DM03-02-1000-10-20', current_setting('test.full')::jsonb) $$, 'a third, whose BOM code carries a colour');
select lives_ok($$ select st_t.save('STD-B3', 'RB-DM07-02-1000-10-20', current_setting('test.full')::jsonb #- '{oven,min}') $$, 'and an incomplete one: drafts may have gaps');
select ok(not (st_t.std('STD-B2') ? 'unknownCode'), 'a code that is in the BOM with a colour is known');
select set_config('test.v', st_t.rver()::text, true), set_config('test.a', st_t.audits()::text, true);
select throws_ok($$ select st_t.approve(array['STD-B1', 'STD-B2', 'STD-B3']) $$, 'RF_INVALID_STANDARD', 'one incomplete sheet refuses the whole batch');
select is((st_t.std('STD-B1') ->> 'status') || (st_t.std('STD-B2') ->> 'status') || (st_t.std('STD-B3') ->> 'status'), 'draftdraftdraft', 'nothing was approved');
select is(st_t.rver() || '/' || st_t.audits(), current_setting('test.v') || '/' || current_setting('test.a'), 'no new version and no audit entry');
select throws_ok($$ select st_t.approve(array['STD-B1', 'STD-B1']) $$, 'RF_INVALID_STANDARD', 'the same sheet twice');
select throws_ok($$ select st_t.approve(array['STD-B1', 'STD-NOPE']) $$, 'RF_INVALID_STANDARD', 'an unknown sheet');
select throws_ok($$ select st_t.approve(array['STD-REAL']) $$, 'RF_INVALID_STANDARD', 'a real sheet is unknown to the sandbox');
select throws_ok($$ select st_t.rf(st_t.sec('standards', jsonb_build_array(st_t.std('STD-B1'))), 'approveStandards') $$, 'RF_INVALID_STANDARD', 'no row marked approved');
select throws_ok($$ select st_t.approve(array(select 'STD-N' || i from generate_series(1, 501) i)) $$, 'RF_TOO_MANY', 'more than 500 sheets');
select lives_ok($$ select st_t.rf(st_t.sec('standards', jsonb_build_array(st_t.std('STD-B1') || '{"status":"approved"}'::jsonb, st_t.std('STD-B2') || '{"status":"approved"}'::jsonb,
  st_t.std('STD-B3'), st_t.std('STD-A1') || '{"status":"retired"}'::jsonb)), 'approveStandards') $$, 'the complete ones are approved together; other rows are ignored');
select is((st_t.std('STD-B1') ->> 'status') || (st_t.std('STD-B2') ->> 'status') || (st_t.std('STD-B3') ->> 'status'), 'approvedapproveddraft', 'two approved, the third untouched');
select is(jsonb_path_query_array(st_t.audit(), '$.standards[*].id'), '["STD-B1","STD-B2"]'::jsonb, 'the audit lists both');

select lives_ok($$ select st_t.save('STD-U1', 'RB-DM99-02-1000-10-20', current_setting('test.full')::jsonb) $$, 'a sheet of a code the BOM does not have can be drafted');
select is(st_t.std('STD-U1') -> 'unknownCode', 'true'::jsonb, 'it is flagged');
select throws_ok($$ select st_t.approve(array['STD-U1']) $$, 'RF_INVALID_STANDARD', 'and cannot be approved');
select lives_ok($$ select st_t.save('STD-U2', 'RB-DM08-02-1000-10-20', current_setting('test.full')::jsonb) $$, 'a code that only the real BOM has');
select is(st_t.std('STD-U2') -> 'unknownCode', 'true'::jsonb, 'is unknown to the sandbox');
select throws_ok($$ select st_t.approve(array['STD-U2']) $$, 'RF_INVALID_STANDARD', 'and cannot be approved there');

reset role;
select st_t.put('STD-I1', 'RB-DM05-02-1000-10-20', current_setting('test.full')::jsonb, 1, 'BK01', '', 'draft', '[{"path":"raw.id","text":"ปัญหา 1"},{"path":"oven.temp","text":"ปัญหา 2"}]');
set local role authenticated;
select throws_ok($$ select st_t.approve(array['STD-I1']) $$, 'RF_INVALID_STANDARD', 'a draft with issues left from the import cannot be approved');
select throws_ok($$ select st_t.edit('STD-I1', '{"issues":[{"path":"raw.id","text":"ปัญหา 1"},{"path":"oven.temp","text":"ปัญหา 2"},{"path":"x","text":"เพิ่ม"}]}') $$,
  'RF_INVALID_STANDARD', 'an issue cannot be added');
select throws_ok($$ select st_t.edit('STD-I1', '{"issues":[{"path":"raw.id","text":"เปลี่ยนข้อความ"}]}') $$, 'RF_INVALID_STANDARD', 'nor rewritten');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_amgr_t')::uuid);
select throws_ok($$ select st_t.edit('STD-I1', '{"issues":[]}') $$, 'RF_FORBIDDEN', 'the QA head cannot remove issues');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select lives_ok($$ select st_t.edit('STD-I1', '{"issues":[{"path":"oven.temp","text":"ปัญหา 2"}]}') $$, 'RB staff removes a solved issue');
select is(st_t.std('STD-I1') -> 'issues', '[{"path":"oven.temp","text":"ปัญหา 2"}]'::jsonb, 'the other stays');
select lives_ok($$ select st_t.edit('STD-I1', '{"issues":[]}') $$, 'then the last one');
select public.app_sandbox_enter(current_setting('test.p_sbx_mgt_gm')::uuid);
select lives_ok($$ select st_t.approve(array['STD-I1']) $$, 'and the general manager approves it');

reset role;
select st_t.put('STD-D1', 'RB-DM06-02-1000-10-20', current_setting('test.full')::jsonb, 1, 'BK01', '', 'draft');
select st_t.put('STD-D2', 'RB-DM06-02-1000-10-20', jsonb_set(current_setting('test.full')::jsonb, '{oven,min,target}', '90'), 2, 'BK01', '', 'draft');
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select lives_ok($$ select st_t.setv('STD-D1', '{step3,note}', '"เลือกใบนี้"') $$, 'a duplicate draft from the import can still be edited');
select is(st_t.std('STD-D1') ->> 'rev', '1', 'and keeps its revision');
select public.app_sandbox_enter(current_setting('test.p_sbx_ft_afm')::uuid);
select throws_ok($$ select st_t.approve(array['STD-D1', 'STD-D2']) $$, 'RF_INVALID_STANDARD', 'two drafts of one key cannot be approved together');
select lives_ok($$ select st_t.approve(array['STD-D1']) $$, 'the assistant factory manager approves the chosen one');
select is(st_t.std('STD-D2') ->> 'status' || ' ' || (st_t.std('STD-D2') ? 'retiredAt')::text || ' ' || (st_t.std('STD-D2') ? 'approvedAt')::text, 'retired true false',
  'the other draft is retired without ever having been used');
select is(st_t.audit() #> '{standards,0,retired}', '["STD-D2"]'::jsonb, 'and named in the audit');
select throws_ok($$ select st_t.approve(array['STD-D2']) $$, 'RF_INVALID_TRANSITION', 'it cannot be approved afterwards');
select public.app_sandbox_enter(current_setting('test.p_sbx_ft_fm')::uuid);
select lives_ok($$ select st_t.approve(array['STD-R1']) $$, 'the factory manager may approve too');
select lives_ok($$ select st_t.save('STD-F1', current_setting('test.i02'), jsonb_set(current_setting('test.full')::jsonb, '{raw,od,tol}', '1'), 'GN03') $$,
  'and may draft a sheet with tolerances');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_amgr_t')::uuid);
select lives_ok($$ select st_t.setv('STD-F1', '{raw,od,tol}', '2') $$, 'the assistant RB manager sets a tolerance');
select lives_ok($$ select st_t.setv('STD-F1', '{step3,note}', '"ผช."') $$, 'edits a value');
select lives_ok($$ select st_t.approve(array['STD-F1']) $$, 'and approves');

-- 8. ค่าเผื่อกลาง -------------------------------------------------------------------------------------------------------------
select set_config('test.a', st_t.audits()::text, true);
select case when public.app_sandbox_enter(current_setting('test.p_' || x.persona)::uuid) is not null then
       throws_ok($$ select st_t.tol('raw', 1) $$, 'RF_FORBIDDEN', 'cannot set a department tolerance: ' || x.persona) end
from unnest(array['sbx_pp_staff', 'sbx_rb_staff', 'sbx_qa_staff', 'sbx_st_staff', 'sbx_pk_mgr', 'sbx_pk_staff']) x(persona);
select throws_ok($$ select st_t.rf(st_t.sec('standardTols', '[1]'), 'saveStandardTol') $$, 'RF_FORBIDDEN', 'refused before the content is looked at when setting a tolerance');
select is(public.app_rf_master() -> 'standardTols', '[]'::jsonb, 'nothing is set, and the real tolerance is not shown');

select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select set_config('test.base', st_t.rver()::text, true);
select lives_ok($$ select st_t.tol('raw', 1) $$, 'the RB head sets the dimension tolerance');
select is((select jsonb_agg(k order by k) from jsonb_object_keys(st_t.tolrec('raw')) k), '["history","id","tol","updatedAt","updatedBy"]'::jsonb, 'the record has the contract keys');
select is(st_t.audit() -> 'standard_tols', '[{"tolerance":"raw","before":null,"after":1}]'::jsonb, 'the audit entry');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_mgr')::uuid);
select lives_ok($$ select st_t.tol('ovenMin', 5) $$, 'the QA head sets the oven time tolerance');
select lives_ok($$ select st_t.tol('hcmLow', 5) $$, 'the HCM cabinets 1-2');
select lives_ok($$ select st_t.tol('hcmHigh', 4) $$, 'and cabinets 3-4');
select is((st_t.tolrec('ovenMin') #> '{history,0}') - 'at', '{"tol":5,"by":"ทดสอบ ผจก. QA"}'::jsonb, 'the history says who');
select set_config('test.v', st_t.rver()::text, true), set_config('test.a', st_t.audits()::text, true);
select lives_ok($$ select st_t.tol('raw', 1.0, 0) $$, 'sending the value it has');
select is(st_t.rver() || '/' || st_t.audits(), current_setting('test.v') || '/' || current_setting('test.a'), 'writes nothing');
select throws_ok($$ select st_t.tol('raw', 2, current_setting('test.base')::bigint) $$, 'RF_STALE', 'changing a tolerance someone else set after the version on screen');
select lives_ok($$ select st_t.tol('hcmHigh', null) $$, 'it can be cleared');
select is(st_t.tolrec('hcmHigh') -> 'tol', 'null'::jsonb, 'null means not set');
select is((select jsonb_agg(h -> 'tol' order by ord) from jsonb_array_elements(st_t.tolrec('hcmHigh') -> 'history') with ordinality t(h, ord)), '[4,null]'::jsonb, 'the history keeps both');
select is(st_t.audit() -> 'standard_tols', '[{"tolerance":"hcmHigh","before":4,"after":null}]'::jsonb, 'and the audit too');
select lives_ok($$ select st_t.rf(st_t.sec('standardTols', '[{"id":"raw","tol":1.5,"history":[{"tol":99,"by":"ปลอม","at":1}],"updatedBy":"ปลอม"}]'), 'saveStandardTol') $$, 'a client that sends a history');
select is(jsonb_array_length(st_t.tolrec('raw') -> 'history') || ' ' || (st_t.tolrec('raw') #>> '{history,1,tol}') || ' ' || (st_t.tolrec('raw') ->> 'updatedBy'),
  '2 1.5 ทดสอบ ผจก. QA', 'is ignored: the server writes the history');
select lives_ok($$ select st_t.tol('raw', 1) $$, 'and back to 1');
select throws_ok(format($q$ select st_t.rf(st_t.sec('standardTols', %L::jsonb), 'saveStandardTol') $q$, x.rows), 'RF_INVALID_STANDARD', 'refused tolerance rows: ' || x.why)
from (values ('[{"id":"ovenTemp","tol":5}]', 'oven temperature has no department default'), ('[{"tol":5}]', 'no id'), ('[{"id":"raw","tol":-1}]', 'negative'),
             ('[{"id":"raw","tol":"1"}]', 'text'), ('[{"id":"raw","tol":1000001}]', 'too large'), ('[{"id":"raw","tol":2},{"id":"raw","tol":3}]', 'the same one twice'),
             ('[{"id":"ovenMin","tol":9},{"id":"nope","tol":1}]', 'a good row with a bad one'), ('[1]', 'not an object')) x(rows, why);
select is(st_t.tolrec('ovenMin') -> 'tol', '5'::jsonb, 'nothing of a refused command is stored');
do $$ begin for i in 1..55 loop perform st_t.tol('hcmHigh', i); end loop; end $$;
select is(jsonb_array_length(st_t.tolrec('hcmHigh') -> 'history') || ' ' || (st_t.tolrec('hcmHigh') #>> '{history,49,tol}'), '50 55', 'the history keeps the last 50');
select lives_ok($$ select st_t.tol('hcmHigh', null) $$, 'cabinets 3-4 are left without a default');

-- 9. การเลือกใบของใบสั่งผลิตและล็อตฉีด --------------------------------------------------------------------------------------------
reset role;
select set_config('test.s11', '{"extrusion":{"plate":"P","rpm":[10,12]},"raw":{"id":{"target":10,"tol":0.5},"od":{"target":20}},"oven":{"temp":{"target":160,"tol":5},"min":{"target":60}}}', true);
select set_config('test.s11c', '{"extrusion":{"plate":"P","rpm":[8]},"raw":{"id":{"target":11,"tol":0.1},"od":{"target":21,"tol":0.1}},"oven":{"temp":{"target":170,"tol":5},"min":{"target":60,"tol":1}}}', true);
select set_config('test.s12', '{"extrusion":{"plate":"P","rpm":[10]},"raw":{"th":{"min":1.9,"max":2.1},"w":{"target":20,"tol":0.5}},"oven":{"temp":{"target":150,"tol":3},"min":{"target":30}}}', true);
select set_config('test.s15', jsonb_build_object('extrusion', '{"plate":"P","rpm":[10]}'::jsonb, 'raw', '{"id":{"target":10},"od":{"target":20}}'::jsonb,
  'oven', '{"temp":{"target":160},"min":{"target":60}}'::jsonb, 'hcm', jsonb_build_object('cabinets', current_setting('test.cabs')::jsonb))::text, true);
select st_t.put('STD-S11', 'RB-DM11-02-1000-10-20', current_setting('test.s11')::jsonb);
select st_t.put('STD-S11C', 'RB-DM11-02-1000-10-20', current_setting('test.s11c')::jsonb, 1, 'BK01', 'ลูกค้าตัวอย่าง ก');
select st_t.put('STD-S12', 'RB-DM12-04-1000-2-20', current_setting('test.s12')::jsonb);
select st_t.put('STD-S13B', 'RB-DM13-02-1000-10-20', current_setting('test.s11')::jsonb);
select st_t.put('STD-S13R', 'RB-DM13-02-1000-10-20', jsonb_set(current_setting('test.s11')::jsonb, '{oven,temp,target}', '170'), 1, 'RD02');
select st_t.put('STD-S15', 'RB-DM15-02-1000-10-20', current_setting('test.s15')::jsonb);
select st_t.put('STD-SEd', 'RB-NOSHEET-1', current_setting('test.s11')::jsonb, 1, 'BK01', '', 'draft');
-- แถวล็อตของ WO-<p_wo>: ฉีดจากใบส่งมอบ TR-<p_wo> · อบจาก TC-<p_wo>
create function st_t.exrow(p_id text, p_wo text, p_params jsonb) returns jsonb language sql immutable as $$
  select jsonb_build_object('id', p_id, 'stage', 'extrusion', 'orderId', 'WO-' || p_wo, 'uom', 'm', 'machine', 'EX-11', 'shift', 'D', 'dieId', 'DIE-T',
    'sources', jsonb_build_array(jsonb_build_object('type', 'transfer', 'id', 'TR-' || p_wo, 'qty', 10)),
    'params', p_params || '{"reworkKg":0,"step3":null}'::jsonb, 'goodQty', 60, 'scrapQty', 0, 'scrapReason', '')
$$;
create function st_t.ex(p_id text, p_wo text, p_params jsonb, p_base bigint default null) returns jsonb language sql volatile as $$
  select st_t.rf(st_t.sec('lots', jsonb_build_array(st_t.exrow(p_id, p_wo, p_params))), 'recordExtrusion', p_base)
$$;
create function st_t.xp(p_rpm numeric, p_id numeric, p_od numeric, p_std jsonb) returns jsonb language sql immutable as $$
  select jsonb_strip_nulls(jsonb_build_object('rpm', p_rpm, 'innerDia', p_id, 'outerDia', p_od)) || jsonb_build_object('std', p_std)
$$;
create function st_t.cu(p_id text, p_wo text, p_params jsonb, p_good numeric default 10, p_base bigint default null) returns jsonb language sql volatile as $$
  select st_t.rf(st_t.sec('lots', jsonb_build_array(jsonb_build_object('id', p_id, 'stage', 'curing', 'uom', 'pcs', 'shift', 'D', 'moldId', 'MD-T',
    'sources', jsonb_build_array(jsonb_build_object('type', 'transfer', 'id', 'TC-' || p_wo, 'qty', 10)),
    'params', p_params, 'goodQty', p_good, 'scrapQty', 0, 'scrapReason', ''))), 'recordCuring', p_base)
$$;
create function st_t.oven(p_temp numeric, p_time numeric, p_std jsonb) returns jsonb language sql immutable as $$
  select jsonb_build_object('method', 'oven', 'temp', p_temp, 'time', p_time, 'std', p_std)
$$;
create function st_t.hcm(p_temps numeric[], p_std jsonb, p_speed numeric default 2) returns jsonb language sql immutable as $$
  select jsonb_build_object('method', 'hcm', 'cabinets', (select jsonb_agg(jsonb_build_object('temp', t.v, 'speed', p_speed) order by t.ord) from unnest(p_temps) with ordinality t(v, ord)), 'std', p_std)
$$;
create function st_t.steps(variadic p_steps jsonb[]) returns jsonb language sql immutable as $$ select jsonb_build_object('steps', to_jsonb(p_steps)) $$;
create function st_t.lot(p_id text) returns jsonb language sql stable as $$ select st_t.rec('lots', p_id) $$;
create function st_t.verdict(p_id text) returns jsonb language sql stable as $$
  select jsonb_build_array(st_t.lot(p_id) -> 'qc', st_t.lot(p_id) -> 'holdReasons')
$$;
create function st_t.fix(p_id text, p_params jsonb) returns jsonb language sql volatile as $$
  select st_t.rf(st_t.sec('lots', jsonb_build_array(st_t.lot(p_id) || jsonb_build_object('params', p_params, 'correction', jsonb_build_object('reason', 'ทดสอบแก้ไข')))), 'correctLot')
$$;
create function st_t.changes() returns jsonb language sql stable as $$ select st_t.audit() #> '{correction,changes}' $$;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);

-- ใบทั่วไป (WO-A): client ต้องถือใบที่ใช้จริง และเซิร์ฟเวอร์เป็นคนเขียน spec
select set_config('test.good', st_t.xp(10, 10, 20, st_t.ref('STD-S11'))::text, true);
select throws_ok(format($q$ select st_t.ex('EX-X', 'A', %L::jsonb) $q$, x.params), 'RF_INVALID_LOT', 'refused extrusion lot: ' || x.why)
from (values
  ((current_setting('test.good')::jsonb - 'std')::text, 'no sheet named although there is one'),
  (jsonb_set(current_setting('test.good')::jsonb, '{std}', 'null')::text, 'sheet null'),
  (jsonb_set(current_setting('test.good')::jsonb, '{std}', '{"id":"STD-NOPE","rev":1}')::text, 'a sheet that does not exist'),
  (jsonb_set(current_setting('test.good')::jsonb, '{std,rev}', '2')::text, 'a revision that does not exist'),
  (jsonb_set(current_setting('test.good')::jsonb, '{std}', st_t.ref('STD-S11C'))::text, 'the sheet of another customer'),
  (jsonb_set(current_setting('test.good')::jsonb, '{std}', st_t.ref('STD-REAL'))::text, 'a real sheet'),
  (jsonb_set(current_setting('test.good')::jsonb, '{std}', '"STD-S11"')::text, 'sheet as a text'),
  (jsonb_set(current_setting('test.good')::jsonb, '{std}', '{"id":"STD-S11"}')::text, 'sheet without a revision'),
  ((current_setting('test.good')::jsonb - 'rpm')::text, 'machine speed missing'),
  ((current_setting('test.good')::jsonb - 'innerDia')::text, 'inner diameter missing'),
  ((current_setting('test.good')::jsonb - 'outerDia')::text, 'outer diameter missing'),
  (jsonb_set(current_setting('test.good')::jsonb, '{innerDia}', '"10"')::text, 'a measurement as text')
) x(params, why);
select is(st_t.lot_rows(), 0, 'no refused lot was stored');
select lives_ok($$ select st_t.ex('EX-1', 'A', jsonb_set(current_setting('test.good')::jsonb, '{std,spec}', '{"innerDia":{"target":999,"tol":999}}')) $$,
  'a client that sends its own spec');
select is(st_t.lot('EX-1') #> '{params,std}', jsonb_build_object('id', 'STD-S11', 'rev', 1,
  'spec', '{"rpm":[10,12],"innerDia":{"target":10,"tol":0.5},"outerDia":{"target":20,"tol":1}}'::jsonb),
  'is ignored: the server stores its sheet, with the department tolerance where the sheet has none');
select is(st_t.verdict('EX-1'), '["pass",[]]'::jsonb, 'in spec passes; thickness and width are not asked for');
select lives_ok($$ select st_t.ex('EX-2', 'A', st_t.xp(99, 10.5, 21, st_t.ref('STD-S11'))) $$, 'values exactly on the edge, and a speed the sheet does not list');
select is(st_t.verdict('EX-2'), '["pass",[]]'::jsonb, 'are not held: the machine speed never holds');
select lives_ok($$ select st_t.ex('EX-3', 'A', st_t.xp(10, 10.51, 18.9, st_t.ref('STD-S11'))) $$, 'values beyond the edge');
select is(st_t.verdict('EX-3'), '["hold",["ID 10.51 mm นอกสเปก 10±0.5","OD 18.9 mm นอกสเปก 20±1"]]'::jsonb, 'hold the lot, naming the range');

-- ใบลูกค้า (WO-B) ก่อนใบทั่วไป
select throws_ok($$ select st_t.ex('EX-X', 'B', st_t.xp(8, 11, 21, st_t.ref('STD-S11'))) $$, 'RF_INVALID_LOT', 'the general sheet is refused for a customer that has its own');
select lives_ok($$ select st_t.ex('EX-4', 'B', st_t.xp(8, 11.2, 21, st_t.ref('STD-S11C'))) $$, 'the customer sheet is used, whatever the spaces in the name');
select is(st_t.verdict('EX-4'), '["hold",["ID 11.2 mm นอกสเปก 11±0.1"]]'::jsonb, 'and judges the lot');

-- ขนาดเป็นช่วง (WO-F)
select throws_ok($$ select st_t.ex('EX-X', 'F', '{"rpm":10,"width":20}'::jsonb || jsonb_build_object('std', st_t.ref('STD-S12'))) $$, 'RF_INVALID_LOT', 'a flat shape needs its thickness');
select lives_ok($$ select st_t.ex('EX-5', 'F', '{"rpm":10,"thickness":1.9,"width":20.5,"innerDia":999}'::jsonb || jsonb_build_object('std', st_t.ref('STD-S12'))) $$, 'on the range edges');
select is(st_t.verdict('EX-5'), '["pass",[]]'::jsonb, 'passes; a dimension the sheet does not have never holds');
select lives_ok($$ select st_t.ex('EX-6', 'F', '{"rpm":10,"thickness":2.15,"width":20.6}'::jsonb || jsonb_build_object('std', st_t.ref('STD-S12'))) $$, 'beyond them');
select is(st_t.verdict('EX-6'), '["hold",["ความหนา 2.15 mm นอกสเปก 1.9–2.1","ความกว้าง 20.6 mm นอกสเปก 20±0.5"]]'::jsonb, 'holds with the range and the tolerance');

-- สีในรหัส (WO-C, WO-G) และหลายสี (WO-D)
select throws_ok($$ select st_t.ex('EX-X', 'C', st_t.xp(10, 10, 20, st_t.ref('STD-S13B'))) $$, 'RF_INVALID_LOT', 'the code names RD02: the black sheet is refused');
select lives_ok($$ select st_t.ex('EX-7', 'C', st_t.xp(10, 10, 20, st_t.ref('STD-S13R'))) $$, 'the red sheet is used');
select is(st_t.rec('orders', 'WO-C') ? 'stdColor', false, 'nothing to remember when the code names the colour');
select throws_ok($$ select st_t.ex('EX-X', 'G', st_t.xp(10, 10, 20, st_t.ref('STD-S13B'))) $$, 'RF_INVALID_LOT', 'a colour without a sheet uses no other colour''s sheet');
select lives_ok($$ select st_t.ex('EX-8', 'G', '{"std":null}') $$, 'it has no sheet: nothing is required');
select throws_ok($$ select st_t.ex('EX-X', 'D', st_t.xp(10, 10, 20, null)) $$, 'RF_STD_COLOR_REQUIRED', 'several colours: one must be chosen');
select throws_ok($$ select st_t.ex('EX-X', 'D', '{"rpm":10,"innerDia":10,"outerDia":20}') $$, 'RF_STD_COLOR_REQUIRED', 'also when nothing is sent');
select lives_ok($$ select st_t.ex('EX-9', 'D', st_t.xp(10, 10, 20, st_t.ref('STD-S13R'))) $$, 'the worker picks red');
select is(st_t.rec('orders', 'WO-D') ->> 'stdColor', 'RD02', 'and the order remembers it');
select is(st_t.rec('orders', 'WO-D') ->> 'itemCode', 'RB-DM13-02-1000-10-20', 'the order still has its item code');
select throws_ok($$ select st_t.ex('EX-X', 'D', st_t.xp(10, 10, 20, null)) $$, 'RF_INVALID_LOT', 'the next lot must hold the remembered sheet');
select lives_ok($$ select st_t.cu('CU-D1', 'D', st_t.oven(170, 60, st_t.ref('STD-S13R'))) $$, 'curing uses the remembered colour');
select is(st_t.verdict('CU-D1'), '["pass",[]]'::jsonb, 'judged by the red sheet');
select lives_ok($$ select st_t.ex('EX-10', 'D', st_t.xp(10, 10, 20, st_t.ref('STD-S13B'))) $$, 'another lot picks black explicitly');
select is(st_t.rec('orders', 'WO-D') ->> 'stdColor', 'BK01', 'the order remembers the newer choice');

-- ไม่มีใบ (WO-E): ร่างและใบจริงไม่นับ
select throws_ok($$ select st_t.ex('EX-X', 'E', st_t.xp(10, 10, 20, st_t.ref('STD-SEd'))) $$, 'RF_INVALID_LOT', 'a draft is not used');
select throws_ok($$ select st_t.ex('EX-X', 'E', st_t.xp(10, 10, 20, '{"id":"STD-REAL-E","rev":1}')) $$, 'RF_INVALID_LOT', 'nor a real sheet of the same code');
select lives_ok($$ select st_t.ex('EX-11', 'E', '{"rpm":999,"innerDia":999}') $$, 'without a sheet any value is accepted');
select is(jsonb_build_array(st_t.lot('EX-11') -> 'qc', st_t.lot('EX-11') #> '{params,std}', st_t.lot('EX-11') #> '{params,innerDia}', st_t.lot('EX-11') -> 'params' ? 'outerDia'),
  '["pass",null,999,false]'::jsonb, 'nothing is held and the lot records that there was no sheet');

-- 10. อบ Oven ---------------------------------------------------------------------------------------------------------------
select lives_ok($$ select st_t.cu('CU-1', 'A', st_t.oven(165, 65, st_t.ref('STD-S11'))) $$, 'exactly on the upper edges (time uses the department tolerance)');
select lives_ok($$ select st_t.cu('CU-2', 'A', st_t.oven(155, 55, st_t.ref('STD-S11'))) $$, 'and on the lower ones');
select is(jsonb_build_array(st_t.verdict('CU-1'), st_t.verdict('CU-2')), '[["pass",[]],["pass",[]]]'::jsonb, 'neither is held');
select is(st_t.lot('CU-1') #> '{params,std,spec}', '{"temp":{"target":160,"tol":5},"time":{"target":60,"tol":5}}'::jsonb, 'the spec of the step is stored with the lot');
select lives_ok($$ select st_t.cu('CU-3', 'A', st_t.oven(165.1, 66, st_t.ref('STD-S11'))) $$, 'beyond the edges');
select is(st_t.verdict('CU-3'), '["hold",["อุณหภูมิอบ 165.1 °C นอกสเปก 160±5","เวลาอบ 66 นาที นอกสเปก 60±5"]]'::jsonb, 'held for both');
select lives_ok($$ select st_t.cu('CU-4', 'A', st_t.oven(160, 60, st_t.ref('STD-S11')) || '{"auto":["temp","time"]}'::jsonb) $$, 'values filled in from the sheet');
select is(st_t.lot('CU-4') #> '{params,auto}', '["temp","time"]'::jsonb, 'are marked auto');
select lives_ok($$ select st_t.cu('CU-5', 'A', st_t.oven(161, 60, st_t.ref('STD-S11')) || '{"auto":["temp","time"],"pressure":1}'::jsonb) $$, 'one of them was changed');
select is((st_t.lot('CU-5') -> 'params') - 'std', '{"method":"oven","temp":161,"time":60,"auto":["time"]}'::jsonb, 'only the unchanged one stays auto, and no pressure is kept');
select throws_ok(format($q$ select st_t.cu('CU-X', 'A', %L::jsonb, %s) $q$, x.params, x.good), 'RF_INVALID_LOT', 'refused on a sheet without HCM: ' || x.why)
from (values
  ((st_t.oven(160, 60, st_t.ref('STD-S11')) - 'temp')::text, 10, 'no temperature'),
  ((st_t.oven(160, 60, st_t.ref('STD-S11')) - 'time')::text, 10, 'no time'),
  ((st_t.oven(160, 60, st_t.ref('STD-S11')) - 'std')::text, 10, 'no sheet named'),
  (st_t.hcm(array[1, 1, 1, 1], st_t.ref('STD-S11'))::text, 10, 'HCM alone'),
  (st_t.steps(st_t.oven(160, 60, st_t.ref('STD-S11')))::text, 0, 'Oven then HCM')
) x(params, good, why);

-- ไม่มีใบ: เลือกได้สามแบบ
select lives_ok($$ select st_t.cu('CU-E1', 'E', st_t.oven(999, 999, null)) $$, 'without a sheet: Oven alone');
select lives_ok($$ select st_t.cu('CU-E2', 'E', st_t.hcm(array[1, 999, 1, 999], null)) $$, 'HCM alone');
select lives_ok($$ select st_t.cu('CU-E3', 'E', st_t.steps(st_t.oven(999, 1, null)), 0) $$, 'Oven then HCM');
select lives_ok($$ select st_t.cu('CU-E3', 'E', st_t.steps(st_t.oven(999, 1, null), st_t.hcm(array[1, 2, 3, 4], null))) $$, 'and its HCM step');
select is(jsonb_build_array(st_t.verdict('CU-E1'), st_t.verdict('CU-E2'), st_t.verdict('CU-E3')), '[["pass",[]],["pass",[]],["pass",[]]]'::jsonb, 'none is held');
select throws_ok($$ select st_t.cu('CU-X', 'E', st_t.hcm(array[1, 2, 3], null)) $$, 'RF_INVALID_LOT', 'HCM needs four cabinets even without a sheet');

-- ใบที่ client ถือเก่ากว่า
select set_config('test.base', st_t.rver()::text, true);
select set_config('test.oldref', st_t.ref('STD-S11')::text, true);
reset role;
select st_t.put('STD-S11b', 'RB-DM11-02-1000-10-20', jsonb_set(current_setting('test.s11')::jsonb, '{raw,id,target}', '12'), 2);
select st_t.put('STD-SE', 'RB-NOSHEET-1', current_setting('test.s11')::jsonb, 2);
set local role authenticated;
select throws_ok($$ select st_t.ex('EX-X', 'A', st_t.xp(10, 10, 20, current_setting('test.oldref')::jsonb), current_setting('test.base')::bigint) $$,
  'RF_STALE', 'a new revision approved after the version on screen');
select throws_ok($$ select st_t.cu('CU-X', 'A', st_t.oven(160, 60, current_setting('test.oldref')::jsonb), 10, current_setting('test.base')::bigint) $$,
  'RF_STALE', 'for curing too');
select throws_ok($$ select st_t.ex('EX-X', 'E', '{"std":null}', current_setting('test.base')::bigint) $$, 'RF_STALE', 'a sheet approved after a client saw none');
select throws_ok($$ select st_t.ex('EX-X', 'A', st_t.xp(10, 10, 20, current_setting('test.oldref')::jsonb)) $$, 'RF_INVALID_LOT', 'a client that is up to date cannot use the retired sheet');
select lives_ok($$ select st_t.ex('EX-12', 'A', st_t.xp(10, 12, 20, st_t.ref('STD-S11b'))) $$, 'the new revision is used');
select is(st_t.lot('EX-12') #>> '{params,std,id}', 'STD-S11b', 'and stored');
select is(st_t.lot('EX-1') #>> '{params,std,id}', 'STD-S11', 'earlier lots keep theirs');

-- ค่าเผื่อกลางที่เปลี่ยนภายหลังไม่เปลี่ยนล็อตที่บันทึกแล้ว
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select set_config('test.ex2', st_t.lot('EX-2')::text, true), set_config('test.cu1', st_t.lot('CU-1')::text, true);
select lives_ok($$ select st_t.tol('raw', null) $$, 'the dimension tolerance is cleared');
select lives_ok($$ select st_t.tol('ovenMin', 1) $$, 'and the oven time tolerance narrowed');
select is(jsonb_build_array(st_t.lot('EX-2'), st_t.lot('CU-1')), jsonb_build_array(current_setting('test.ex2')::jsonb, current_setting('test.cu1')::jsonb),
  'the lots recorded before are unchanged');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select lives_ok($$ select st_t.ex('EX-13', 'A', st_t.xp(10, 12, 999, st_t.ref('STD-S11b'))) $$, 'a new lot without a dimension tolerance');
select is(st_t.verdict('EX-13'), '["pass",[]]'::jsonb, 'is not held for that dimension');
select is(st_t.lot('EX-13') #> '{params,std,spec,outerDia}', '{"target":20}'::jsonb, 'its spec says there is no tolerance');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select lives_ok($$ select st_t.tol('raw', 1) $$, 'the tolerances are put back');
select lives_ok($$ select st_t.tol('ovenMin', 5) $$, 'both');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);

-- 11. HCM 4 ตู้ (WO-H: ใบมี HCM = Oven ต่อด้วย HCM) -----------------------------------------------------------------------------
select set_config('test.h', st_t.ref('STD-S15')::text, true);
select throws_ok(format($q$ select st_t.cu('CU-X', 'H', %L::jsonb, %s) $q$, x.params, x.good), 'RF_INVALID_LOT', 'refused on a sheet with HCM: ' || x.why)
from (values
  (st_t.oven(160, 60, current_setting('test.h')::jsonb)::text, 10, 'Oven alone'),
  (st_t.hcm(array[146, 146, 160, 145], current_setting('test.h')::jsonb)::text, 10, 'HCM alone'),
  (st_t.steps(st_t.hcm(array[146, 146, 160, 145], current_setting('test.h')::jsonb))::text, 0, 'HCM first'),
  (st_t.steps(st_t.oven(160, 60, current_setting('test.h')::jsonb), st_t.hcm(array[146, 146, 160, 145], current_setting('test.h')::jsonb))::text, 10, 'both steps at once'),
  (st_t.steps(st_t.oven(160, 60, current_setting('test.h')::jsonb))::text, 10, 'good pieces after Oven only'),
  (st_t.steps(st_t.oven(160, 60, current_setting('test.h')::jsonb) - 'std')::text, 0, 'no sheet named')
) x(params, good, why);
select lives_ok($$ select st_t.cu('CU-H1', 'H', st_t.steps(st_t.oven(999, 70, current_setting('test.h')::jsonb)), 0) $$, 'the Oven step');
select is(jsonb_build_array(st_t.lot('CU-H1') -> 'inProgress', st_t.lot('CU-H1') -> 'qc', st_t.lot('CU-H1') -> 'holdReasons'),
  '[true,null,["Oven เวลาอบ 70 นาที นอกสเปก 60±5"]]'::jsonb, 'no result yet; the temperature without a tolerance does not hold');
select throws_ok($$ select st_t.cu('CU-H1', 'H', st_t.steps(st_t.oven(1, 1, null), st_t.hcm(array[146, 146, 160], current_setting('test.h')::jsonb))) $$, 'RF_INVALID_LOT', 'three cabinets');
select throws_ok($$ select st_t.cu('CU-H1', 'H', st_t.steps(st_t.oven(1, 1, null), st_t.hcm(array[146, 146, 160, 145, 145], current_setting('test.h')::jsonb))) $$, 'RF_INVALID_LOT', 'five cabinets');
select throws_ok($$ select st_t.cu('CU-H1', 'H', st_t.steps(st_t.oven(1, 1, null), st_t.hcm(array[146, null, 160, 145], current_setting('test.h')::jsonb))) $$, 'RF_INVALID_LOT', 'a missing temperature');
select throws_ok($$ select st_t.cu('CU-H1', 'H', st_t.steps(st_t.oven(1, 1, null), st_t.hcm(array[146, 146, 160, 145], current_setting('test.h')::jsonb) #- '{cabinets,3,speed}')) $$, 'RF_INVALID_LOT', 'a missing belt speed');
select throws_ok($$ select st_t.cu('CU-H1', 'H', st_t.steps(st_t.oven(1, 1, null), st_t.hcm(array[146, 146, 160, 145], null))) $$, 'RF_INVALID_LOT', 'the HCM step without the sheet');
select lives_ok($$ select st_t.cu('CU-H1', 'H', st_t.steps(st_t.oven(1, 1, null), st_t.hcm(array[151.1, 146, 999, 139], current_setting('test.h')::jsonb, 99) || '{"time":1,"pressure":1,"auto":["temp"]}'::jsonb)) $$,
  'the HCM step with two cabinets out');
select is(st_t.verdict('CU-H1'), '["hold",["Oven เวลาอบ 70 นาที นอกสเปก 60±5","HCM ตู้ 1 151.1 °C นอกสเปก 146±5","HCM ตู้ 4 139 °C นอกสเปก 140–150"]]'::jsonb,
  'held, naming each cabinet; a cabinet without a tolerance and the belt speed never hold');
select is(st_t.lot('CU-H1') #>> '{params,steps,0,temp}', '999', 'the Oven step is the one recorded before, not the resent one');
select is((select jsonb_agg(k order by k) from jsonb_object_keys(st_t.lot('CU-H1') #> '{params,steps,1}') k), '["at","by","cabinets","method","moldId","shift","std"]'::jsonb,
  'the HCM step keeps no time, pressure or auto');
select is(st_t.lot('CU-H1') #> '{params,steps,1,std,spec,cabinets}',
  '[{"temp":{"target":146,"tol":5},"speed":2},{"temp":{"target":146,"tol":2},"speed":2},{"temp":{"target":160},"speed":2},{"temp":{"min":140,"max":150},"speed":2}]'::jsonb,
  'with the department default for cabinet 1, its own for cabinet 2 and none for cabinet 3');
select lives_ok($$ select st_t.cu('CU-H2', 'H', st_t.steps(st_t.oven(160, 65, current_setting('test.h')::jsonb)), 0) $$, 'another lot, Oven');
select lives_ok($$ select st_t.cu('CU-H2', 'H', st_t.steps(st_t.oven(1, 1, null), st_t.hcm(array[151, 148, 999, 150], current_setting('test.h')::jsonb))) $$, 'HCM exactly on the edges');
select is(st_t.verdict('CU-H2'), '["pass",[]]'::jsonb, 'passes');

-- ขั้น HCM ใช้ใบที่อนุมัติ ณ เวลาที่บันทึกขั้นนั้น
select lives_ok($$ select st_t.cu('CU-H3', 'H', st_t.steps(st_t.oven(160, 60, current_setting('test.h')::jsonb)), 0) $$, 'a lot waits after Oven');
select lives_ok($$ select st_t.cu('CU-H4', 'H', st_t.steps(st_t.oven(160, 60, current_setting('test.h')::jsonb)), 0) $$, 'and another');
select set_config('test.base', st_t.rver()::text, true);
reset role;
select st_t.put('STD-S15b', 'RB-DM15-02-1000-10-20', jsonb_set(current_setting('test.s15')::jsonb, '{hcm,cabinets,0,temp}', '{"target":150,"tol":1}'), 2);
set local role authenticated;
select throws_ok($$ select st_t.cu('CU-H3', 'H', st_t.steps(st_t.oven(1, 1, null), st_t.hcm(array[146, 146, 160, 145], current_setting('test.h')::jsonb)), 10, current_setting('test.base')::bigint) $$,
  'RF_STALE', 'the sheet changed after the version on screen');
select lives_ok($$ select st_t.cu('CU-H5', 'H', st_t.steps(st_t.oven(160, 60, st_t.ref('STD-S15b'))), 0) $$, 'a third lot waits after Oven');
select lives_ok($$ select st_t.cu('CU-H6', 'H', st_t.steps(st_t.oven(160, 60, st_t.ref('STD-S15b'))), 0) $$, 'and a fourth');
select lives_ok($$ select st_t.cu('CU-H7', 'H', st_t.steps(st_t.oven(160, 60, st_t.ref('STD-S15b'))), 0) $$, 'and a fifth');
select lives_ok($$ select st_t.cu('CU-H3', 'H', st_t.steps(st_t.oven(1, 1, null), st_t.hcm(array[146, 146, 160, 145], st_t.ref('STD-S15b')))) $$, 'HCM against the new revision');
select is(st_t.verdict('CU-H3'), '["hold",["HCM ตู้ 1 146 °C นอกสเปก 150±1"]]'::jsonb, 'is judged by it');
select is((st_t.lot('CU-H3') #>> '{params,steps,0,std,id}') || ' ' || (st_t.lot('CU-H3') #>> '{params,steps,1,std,id}'), 'STD-S15 STD-S15b', 'each step keeps its own sheet');
reset role;
select st_t.put('STD-S15c', 'RB-DM15-02-1000-10-20', current_setting('test.s15')::jsonb - 'hcm', 3);
set local role authenticated;
select throws_ok($$ select st_t.cu('CU-H4', 'H', st_t.steps(st_t.oven(1, 1, null), st_t.hcm(array[1, 1, 1, 1], st_t.ref('STD-S15b')))) $$, 'RF_INVALID_LOT', 'a retired sheet cannot judge the HCM step');
select lives_ok($$ select st_t.cu('CU-H4', 'H', st_t.steps(st_t.oven(1, 1, null), st_t.hcm(array[1, 1, 1, 1], st_t.ref('STD-S15c')))) $$, 'the sheet in use has no HCM: the step names it');
select is(jsonb_build_array(st_t.verdict('CU-H4'), st_t.lot('CU-H4') #> '{params,steps,1,std}'), '[["pass",[]],{"id":"STD-S15c","rev":3,"spec":{"cabinets":[{},{},{},{}]}}]'::jsonb, 'and nothing is held');
-- สีที่สองอนุมัติหลังอบ Oven: ต้องบอกสี แล้วล็อตที่ค้างไปต่อได้ (รวมใบที่ไม่มี HCM)
reset role;
select st_t.put('STD-S15R', 'RB-DM15-02-1000-10-20', current_setting('test.s15')::jsonb, 1, 'RD02');
set local role authenticated;
select throws_ok($$ select st_t.cu('CU-H5', 'H', st_t.steps(st_t.oven(1, 1, null), st_t.hcm(array[1, 1, 1, 1], null))) $$, 'RF_STD_COLOR_REQUIRED', 'a second colour was approved after the Oven step: one must be named');
select lives_ok($$ select st_t.cu('CU-H5', 'H', st_t.steps(st_t.oven(1, 1, null), st_t.hcm(array[1, 1, 1, 1], st_t.ref('STD-S15c')))) $$, 'the colour whose sheet has no HCM can be named');
select is(jsonb_build_array(st_t.verdict('CU-H5'), st_t.rec('orders', 'WO-H') -> 'stdColor'), '[["pass",[]],"BK01"]'::jsonb, 'nothing is held and the colour is remembered');
select lives_ok($$ select st_t.cu('CU-H6', 'H', st_t.steps(st_t.oven(1, 1, null), st_t.hcm(array[1, 146, 160, 145], st_t.ref('STD-S15R')))) $$, 'the next lot names the other colour');
select is(jsonb_build_array(st_t.lot('CU-H6') -> 'qc', st_t.lot('CU-H6') #> '{params,steps,1,std,id}', st_t.rec('orders', 'WO-H') -> 'stdColor'), '["hold","STD-S15R","RD02"]'::jsonb, 'and is judged by it');
-- ล็อตที่ใช้สีเดิมของตัวเองไม่ทับสีที่ล็อตอื่นแก้ไว้แล้ว
select lives_ok($$ select st_t.cu('CU-H7', 'H', st_t.steps(st_t.oven(1, 1, null), st_t.hcm(array[1, 1, 1, 1], st_t.ref('STD-S15c')))) $$, 'an older lot finishes with the colour of its own Oven step');
select is(jsonb_build_array(st_t.lot('CU-H7') #> '{params,steps,1,std,id}', st_t.rec('orders', 'WO-H') -> 'stdColor'), '["STD-S15c","RD02"]'::jsonb, 'which does not bring back the colour another lot corrected');

-- ปล่อยล็อตที่กัก: หัวหน้า QA
reset role;
create function st_t.qc(p_no text, p_lot text, p_result text) returns jsonb language sql volatile as $$
  select st_t.rf(st_t.sec('qcRecords', jsonb_build_array(jsonb_build_object('id', p_no, 'lotId', p_lot, 'tests', '[{"key":"hardness","value":65}]'::jsonb, 'result', p_result, 'note', ''))), 'addQcRecord')
$$;
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select st_t.qc('QC-1', 'CU-H1', 'pass') $$, 'RF_FORBIDDEN', 'RB staff cannot release a held lot');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select st_t.qc('QC-1', 'CU-H1', 'pass') $$, 'RF_QA_HEAD_ONLY', 'nor the RB head');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select st_t.qc('QC-1', 'CU-H1', 'pass') $$, 'RF_QA_HEAD_ONLY', 'nor QA staff');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_mgr')::uuid);
select lives_ok($$ select st_t.qc('QC-1', 'CU-H1', 'pass') $$, 'the QA head releases it');
select is(st_t.verdict('CU-H1'), '["pass",[]]'::jsonb, 'it passes');

-- 12. correctLot ของล็อตที่มีใบ ---------------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select st_t.fix('CU-H1', jsonb_set(st_t.lot('CU-H1') -> 'params', '{steps,1,cabinets,1,speed}', '9')) $$, 'RF_FORBIDDEN', 'RB staff cannot correct a lot');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select lives_ok($$ select st_t.fix('CU-H1', jsonb_set(st_t.lot('CU-H1') -> 'params', '{steps,1,cabinets,1,speed}', '9')) $$, 'the head corrects only a belt speed');
select is(st_t.changes(), '{"hcm.c2.speed":[99,9]}'::jsonb, 'the change names the cabinet');
select is(st_t.verdict('CU-H1'), '["pass",[]]'::jsonb, 'the QA result is kept because no temperature or time changed');
select lives_ok($$ select st_t.fix('CU-H1', jsonb_set(st_t.lot('CU-H1') -> 'params', '{steps,1,cabinets,2,temp}', '998')) $$, 'then a cabinet temperature');
select is(st_t.changes(), '{"hcm.c3.temp":[999,998]}'::jsonb, 'named the same way');
select is(st_t.verdict('CU-H1'), '["hold",["Oven เวลาอบ 70 นาที นอกสเปก 60±5","HCM ตู้ 1 151.1 °C นอกสเปก 146±5","HCM ตู้ 4 139 °C นอกสเปก 140–150"]]'::jsonb,
  'the verdict is worked out again from the stored sheets, although they were retired');
select is((st_t.lot('CU-H1') #>> '{params,steps,0,std,id}') || ' ' || (st_t.lot('CU-H1') #>> '{params,steps,1,std,id}') || ' ' || (st_t.lot('CU-H1') #>> '{params,steps,1,std,spec,cabinets,0,temp,target}'),
  'STD-S15 STD-S15 146', 'the stored sheets stay');
select throws_ok($$ select st_t.fix('CU-H2', jsonb_set(st_t.lot('CU-H2') -> 'params', '{steps,1,std}', '{"id":"STD-S15b","rev":2,"spec":{}}')) $$, 'RF_INVALID_CORRECTION',
  'naming another sheet is not a change: the client''s std is ignored');
select lives_ok($$ select st_t.fix('CU-H2', jsonb_set(jsonb_set(st_t.lot('CU-H2') -> 'params', '{steps,1,std}', '{"id":"STD-S15b","rev":2,"spec":{}}'), '{steps,1,cabinets,0,temp}', '152')) $$,
  'a correction that names another sheet');
select is(st_t.lot('CU-H2') #>> '{params,steps,1,std,id}', 'STD-S15', 'keeps the stored one');
select is(st_t.verdict('CU-H2'), '["hold",["HCM ตู้ 1 152 °C นอกสเปก 146±5"]]'::jsonb, 'and is judged by it');
select throws_ok($$ select st_t.fix('CU-H2', (st_t.lot('CU-H2') -> 'params') #- '{steps,1,cabinets,0,temp}') $$, 'RF_INVALID_LOT', 'a cabinet temperature is still required');

select lives_ok($$ select st_t.fix('EX-1', jsonb_set(jsonb_set(st_t.lot('EX-1') -> 'params', '{innerDia}', '10.6'), '{std}', jsonb_build_object('id', 'STD-S11b', 'rev', 2))) $$,
  'the head corrects a diameter of an old-revision lot');
select is(st_t.changes(), '{"innerDia":[10,10.6]}'::jsonb, 'the change is recorded');
select is(st_t.verdict('EX-1'), '["hold",["ID 10.6 mm นอกสเปก 10±0.5"]]'::jsonb, 'judged by the sheet stored with the lot, not the one in use now');
select is(st_t.lot('EX-1') #>> '{params,std,id}', 'STD-S11', 'which stays');
select lives_ok($$ select st_t.fix('EX-1', jsonb_set(st_t.lot('EX-1') -> 'params', '{rpm}', '55')) $$, 'and a machine speed');
select is(st_t.changes(), '{"rpm":[10,55]}'::jsonb, 'also recorded');
select throws_ok($$ select st_t.fix('EX-1', (st_t.lot('EX-1') -> 'params') - 'innerDia') $$, 'RF_INVALID_LOT', 'a value the stored sheet has is still required');
select lives_ok($$ select st_t.fix('EX-2', jsonb_set(st_t.lot('EX-2') -> 'params', '{outerDia}', '21.5')) $$, 'a lot recorded with the department tolerance');
select is(st_t.verdict('EX-2'), '["hold",["OD 21.5 mm นอกสเปก 20±1"]]'::jsonb, 'is judged with the tolerance stored then');
select lives_ok($$ select st_t.fix('CU-1', jsonb_set(st_t.lot('CU-1') -> 'params', '{temp}', '170')) $$, 'an oven lot');
select is(st_t.verdict('CU-1'), '["hold",["อุณหภูมิอบ 170 °C นอกสเปก 160±5"]]'::jsonb, 'is held by its stored spec');
select is(st_t.changes(), '{"temp":[165,170]}'::jsonb, 'with the change');
select lives_ok($$ select st_t.fix('EX-11', jsonb_set(st_t.lot('EX-11') -> 'params', '{innerDia}', '1')) $$, 'a lot without a sheet');
select is(jsonb_build_array(st_t.verdict('EX-11'), st_t.lot('EX-11') #> '{params,std}'), '[["pass",[]],null]'::jsonb, 'is never held by a later sheet');

-- 13. แยกโหมดทดสอบ / จริง และล้างข้อมูลทดสอบ -------------------------------------------------------------------------------------
select ok(st_t.std('STD-REAL') is null and st_t.std('STD-REAL-E') is null, 'the sandbox does not see the real sheets');
reset role;
select is((select status || ' ' || rev || ' ' || (content = current_setting('test.full')::jsonb)::text from public.rf_standards where std_no = 'STD-REAL'), 'approved 7 true',
  'approving in the sandbox did not touch the real sheet');
select throws_ok($$ update public.rf_standards set source = 'x' where std_no = 'STD-REAL' $$, 'SANDBOX_SCOPE_MISMATCH', 'a sandbox session cannot write a real sheet');
set local role authenticated;
select lives_ok($$ select public.app_sandbox_exit() $$, 'the admin leaves the sandbox');
select is((select jsonb_agg(x ->> 'id' order by x ->> 'id') from jsonb_array_elements(public.app_rf_master() -> 'standards') x), '["STD-REAL","STD-REAL-E"]'::jsonb,
  'real mode sees only the real sheets');
select is((select jsonb_agg((x ->> 'id') || '=' || (x ->> 'tol')) from jsonb_array_elements(public.app_rf_master() -> 'standardTols') x), '["raw=9"]'::jsonb, 'and the real tolerances');
select throws_ok($$ select st_t.approve(array['STD-B3']) $$, 'RF_INVALID_STANDARD', 'a test draft cannot be approved from real mode');
select lives_ok($$ select st_t.save('STD-A1', 'RB-DM01-02-1000-10-20', current_setting('test.full')::jsonb) $$, 'a real draft may reuse the id of a test sheet');
select is(st_t.std('STD-A1') ->> 'rev', '8', 'and is numbered after the real revisions only');
select is(st_t.std_rows(false), 3, 'three real sheets');
select lives_ok($$ select st_t.approve(array['STD-A1']) $$, 'the real administrator approves the real draft');
select is((st_t.std('STD-A1') ->> 'status') || ' ' || (st_t.std('STD-REAL') ->> 'status'), 'approved retired', 'which retires the real revision before it');
select lives_ok($$ select st_t.tol('raw', 9, 0) $$, 'and may set a real tolerance (the value it has)');
select lives_ok($$ select st_t.tol('ovenMin', 3) $$, 'or a new one');
select set_config('request.jwt.claims', '{"sub":"8f190000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select is(jsonb_array_length(public.app_rf_master() -> 'standards'), 3, 'ST staff can view the sheets');
select throws_ok($$ select st_t.save('STD-Z', 'RB-DM08-02-1000-10-20', current_setting('test.full')::jsonb) $$, 'RF_FORBIDDEN', 'but not draft one');
select set_config('request.jwt.claims', '{"sub":"8f190000-0000-0000-0000-000000000003","role":"authenticated"}', true);
select throws_ok($$ select public.app_rf_master() $$, 'RF_FORBIDDEN', 'someone who cannot open RubberFlow cannot view them');
select throws_ok($$ select public.app_rf_save('{}', 0, 'saveStandard') $$, 'RF_FORBIDDEN', 'nor save one');
set local role anon;
select throws_ok($$ select public.app_rf_master() $$, '42501', null, 'an anonymous client cannot call the reader');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"8f190000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid) $$, 'back to the sandbox');
select is(st_t.std('STD-A1') ->> 'rev', '1', 'where STD-A1 is still the test sheet');
select set_config('test.n', st_t.std_rows()::text, true);
select ok(current_setting('test.n')::integer > 10, 'there are test sheets and tolerances to clear');
select ok((public.app_sandbox_purge_rf() ->> 'deleted')::integer > 0, 'the admin clears the RubberFlow test data');
select is(jsonb_build_array(public.app_rf_master() -> 'standards', public.app_rf_master() -> 'standardTols'), '[[],[]]'::jsonb, 'no test sheet or tolerance is left');
reset role;
select is(st_t.std_rows() + (select count(*)::integer from public.rf_standard_tols where is_test), 0, 'the test rows are gone');
select is(st_t.std_rows(false) || ' ' || (select string_agg(tol_key || '=' || tol, ' ' order by tol_key collate "C") from public.rf_standard_tols where not is_test), '3 ovenMin=3 raw=9', 'the real rows survive');

select * from finish();
rollback;
