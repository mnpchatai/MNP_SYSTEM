-- โหลด BOM ครั้งแรกแบบกระชับ (20270222010000_bom_slim_snapshot.sql)
-- public.app_bom_master_slim(): items / boms รูปตาราง { cols, opt, rows } และ BOM ไม่มี lines · public.app_bom_lines(text[]): บรรทัดสูตรตามเลข BOM
-- แปลงกลับแล้วต้องเท่ากับ public.app_bom_master() ทุกค่า (ทั้งผู้เห็นต้นทุนและผู้ไม่เห็น) · สิทธิ์และโหมดเหมือน app_bom_master · ส่วนต่างยังมี lines
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- แปลงรูปตารางกลับเป็นระเบียน (ตรงกับ decodeRows ของ modules/bom-store.js): ช่องใน opt ที่เป็น null ไม่อยู่ในระเบียน
create function pg_temp.untable(t jsonb) returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(z.o order by z.ord), '[]'::jsonb)
  from (
    select r.ord, (select jsonb_object_agg(c.col, r.row -> (c.i::int - 1))
                   from jsonb_array_elements_text(t -> 'cols') with ordinality c(col, i)
                   where not ((t -> 'opt') ? c.col and jsonb_typeof(r.row -> (c.i::int - 1)) = 'null')) as o
    from jsonb_array_elements(coalesce(t -> 'rows', '[]'::jsonb)) with ordinality r(row, ord)) z
$$;
-- ตรวจทุกช่อง: snapshot แบบกระชับ + บรรทัด = snapshot เต็ม
create function pg_temp.slim_matches() returns text language plpgsql as $$
declare
  v_full jsonb := public.app_bom_master();
  v_slim jsonb := public.app_bom_master_slim();
  v_lines jsonb := public.app_bom_lines();
begin
  if (v_slim ->> 'slim') is distinct from 'true' then return 'slim flag missing'; end if;
  if pg_temp.untable(v_slim -> 'items') is distinct from v_full -> 'items' then return 'items differ'; end if;
  if pg_temp.untable(v_slim -> 'boms') is distinct from (select coalesce(jsonb_agg(b - 'lines' order by o), '[]'::jsonb) from jsonb_array_elements(v_full -> 'boms') with ordinality x(b, o)) then
    return 'boms differ';
  end if;
  if (v_slim - 'items' - 'boms' - 'slim') is distinct from (v_full - 'items' - 'boms') then return 'other lists differ'; end if;
  if exists (select 1 from jsonb_array_elements(v_full -> 'boms') b
             where pg_temp.untable(jsonb_build_object('cols', v_lines -> 'cols', 'opt', v_lines -> 'opt', 'rows', v_lines -> 'boms' -> (b ->> 'id'))) is distinct from b -> 'lines') then
    return 'lines differ';
  end if;
  if (select count(*) from jsonb_object_keys(v_lines -> 'boms')) <> jsonb_array_length(v_full -> 'boms') then return 'lines miss a BOM'; end if;
  if (v_lines -> 'version') is distinct from (v_full -> 'version') or (v_lines -> 'epoch') is distinct from (v_full -> 'epoch') then return 'lines version / epoch differ'; end if;
  return 'same';
end;
$$;

-- 1. โครงสร้างและสิทธิ์ -------------------------------------------------------------------------------------------
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
           where p.oid in ('public.app_bom_master_slim()'::regprocedure, 'public.app_bom_lines(text[])'::regprocedure, 'private.bom_snapshot_slim()'::regprocedure)),
  'the slim snapshot and the lines read are security definer with an empty search_path');
select ok(not exists (select 1 from pg_proc p where p.oid in ('public.app_bom_master_slim()'::regprocedure, 'public.app_bom_lines(text[])'::regprocedure)
                      and (p.prosrc not like '%private.lab_only_block()%' or p.prosrc not like '%private.bom_reader()%')),
  'both RPCs block lab-only accounts and go through the BOM reader');
select ok(not exists (select 1 from unnest(array['public.app_bom_master_slim()', 'public.app_bom_lines(text[])']) f(sig)
                      where has_function_privilege('anon', f.sig, 'execute') or not has_function_privilege('authenticated', f.sig, 'execute')),
  'only signed-in users can execute the two RPCs');
select ok(not has_function_privilege('authenticated', 'private.bom_snapshot_slim()', 'execute') and not has_function_privilege('anon', 'private.bom_snapshot_slim()', 'execute'),
  'clients cannot call the private slim snapshot');
select ok(position('p_since = -2' in pg_get_functiondef('private.bom_records(bigint)'::regprocedure)) > 0
      and position('rf_cost_viewer' in pg_get_functiondef('private.bom_records(bigint)'::regprocedure)) > 0,
  'private.bom_records skips items and BOMs for -2 and keeps the cost-viewer rule of 20270110010000');

-- 2. บัญชี ---------------------------------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values ('8f510000-0000-0000-0000-000000000001', 'slim-admin@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id, is_active) values
  ('8f510000-0000-0000-0000-000000000101', 'SLIM-ADMIN', 'Slim', 'Admin', 'slim-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8f510000-0000-0000-0000-000000000001', true);
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;

set local role anon;
select throws_ok('select public.app_bom_master_slim()', '42501', null, 'anon cannot call the slim snapshot');
select throws_ok('select public.app_bom_lines()', '42501', null, 'anon cannot call the lines read');
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok('select public.app_bom_master_slim()', 'AUTH_REQUIRED', 'the slim snapshot requires a session');
select throws_ok('select public.app_bom_lines()', 'AUTH_REQUIRED', 'the lines read requires a session');
select set_config('request.jwt.claims', '{"sub":"8f510000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok('select public.app_bom_master_slim()', 'BOM_TEST_MODE_ONLY', 'outside test mode the slim snapshot is refused like app_bom_master');
select throws_ok('select public.app_bom_lines()', 'BOM_TEST_MODE_ONLY', 'outside test mode the lines read is refused');

-- 3. ข้อมูลทดสอบ: ชิ้นงาน (หนึ่งชิ้นมีต้นทุน · หนึ่งชิ้นรหัสเดิม) BOM สองรุ่น (รุ่นแรกถูกแทน) บรรทัดที่มี / ไม่มี step -----------------
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select is(pg_temp.slim_matches(), 'same', 'an empty test database: the slim snapshot equals the full one');
select is(public.app_bom_master_slim() -> 'items' -> 'rows', '[]'::jsonb, 'no items = no rows');
select is(public.app_bom_lines() -> 'boms', '{}'::jsonb, 'no BOMs = an empty lines map');

select lives_ok($$ select public.app_bom_save_master($json$
{
 "items": {"upsert": [
  {"code": "FG-S1", "kind": "FG", "name": "สินค้าทดสอบ", "ownerDept": "PK", "uom": "set", "weightG": 120, "rubber": null, "legacyCodes": ["FG S1"], "active": true, "group": "TOY"},
  {"code": "P-BOX-S1", "kind": "PURCHASED", "name": "กล่อง", "ownerDept": "ST", "uom": "box", "weightG": 0, "rubber": null, "legacyCodes": [], "active": true, "group": "TOY", "unitCost": 5.5},
  {"code": "x-pl-s1", "kind": "SUBPART", "name": "ชิ้นทำเอง", "ownerDept": "PL", "uom": "pcs"}
 ]},
 "boms": {"upsert": [
  {"id": "BOM-69-0001", "itemCode": "FG-S1", "revision": 1, "status": "approved", "ownerDept": "PK",
   "lines": [
     {"childCode": "x-pl-s1", "qty": 2, "uom": "pcs", "consumerDept": "PK", "producerDept": "PL", "scrapPct": 0, "flags": [], "note": ""},
     {"step": 2, "childCode": "P-BOX-S1", "qty": 1, "uom": "box", "consumerDept": "PK", "producerDept": "ST", "scrapPct": 2.5, "flags": ["P"], "note": "กล่องนอก"}],
   "note": "", "changeLog": [{"at": 1762300000000, "by": "ใครก็ได้", "text": "สร้างใหม่ 2 บรรทัด"}]}
 ]}
}
$json$::jsonb, (public.app_bom_master() ->> 'version')::bigint, 'importFlat') $$, 'the PP persona saves items and a BOM');
select set_config('test.old1', (select b::text from jsonb_array_elements(public.app_bom_master() -> 'boms') b where b ->> 'id' = 'BOM-69-0001'), true);
select lives_ok($$ select public.app_bom_save_master(jsonb_build_object('boms', jsonb_build_object('upsert', jsonb_build_array(
  '{"id":"BOM-69-0002","itemCode":"FG-S1","revision":2,"status":"approved","lines":[{"childCode":"x-pl-s1","qty":3}],"note":"แก้ปริมาณ","changeLog":[]}'::jsonb,
  jsonb_set(current_setting('test.old1')::jsonb, '{status}', '"superseded"')))), (public.app_bom_master() ->> 'version')::bigint, 'saveBom') $$,
  'a new revision supersedes the first one');
select is((select b ->> 'status' from jsonb_array_elements(public.app_bom_master() -> 'boms') b where b ->> 'id' = 'BOM-69-0001'), 'superseded', 'the fixture has a superseded BOM');

-- 4. แปลงกลับแล้วเท่ากับ app_bom_master ทุกค่า ---------------------------------------------------------------------------
select is(pg_temp.slim_matches(), 'same', 'a cost viewer (PP): the slim snapshot plus the lines equals app_bom_master, value for value');
select ok((select bool_or(r ? 'unitCost') from jsonb_array_elements(pg_temp.untable(public.app_bom_master_slim() -> 'items')) r), 'a cost viewer gets unitCost');
select ok((select bool_or(r ? 'supersededAt') from jsonb_array_elements(pg_temp.untable(public.app_bom_master_slim() -> 'boms')) r)
      and not (select bool_and(r ? 'supersededAt') from jsonb_array_elements(pg_temp.untable(public.app_bom_master_slim() -> 'boms')) r),
  'supersededAt is present only on the superseded revision');
select ok(not (public.app_bom_master_slim() -> 'boms' -> 'cols') ? 'lines', 'the slim BOM table carries no lines');
select is((select count(*)::integer from jsonb_array_elements(public.app_bom_lines() -> 'boms' -> 'BOM-69-0001')), 2, 'the lines read returns both lines of the first revision');
select is(public.app_bom_lines(array['BOM-69-0002', 'BOM-NONE']) -> 'boms',
  jsonb_build_object('BOM-69-0002', public.app_bom_lines() -> 'boms' -> 'BOM-69-0002'), 'asking for ids returns only the BOMs that exist');
select is(public.app_bom_lines(array[]::text[]) -> 'boms', '{}'::jsonb, 'an empty id list returns nothing');
select throws_ok($$ select public.app_bom_lines((select array_agg('BOM-' || g) from generate_series(1, 5001) g)) $$, 'BOM_INVALID_PAYLOAD', 'more than 5,000 ids is refused');
select ok((select bool_and(jsonb_array_length(b -> 'lines') > 0) from jsonb_array_elements(public.app_bom_master_since(0) -> 'changes' -> 'boms' -> 'upsert') b),
  'the delta still sends BOMs with their lines');

select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select is(pg_temp.slim_matches(), 'same', 'a persona who does not see costs (RB staff): still equal to app_bom_master');
select ok(not (select bool_or(r ? 'unitCost') from jsonb_array_elements(pg_temp.untable(public.app_bom_master_slim() -> 'items')) r), 'and no unitCost is sent');

-- 5. private.bom_records(-2) = snapshot (-1) ที่ items / boms ว่าง ------------------------------------------------------------
reset role;
select is(private.bom_records(-2) -> 'items', '[]'::jsonb, 'bom_records(-2) leaves the items out');
select is(private.bom_records(-2) -> 'boms', '[]'::jsonb, 'bom_records(-2) leaves the BOMs out');
select is(private.bom_records(-2) - 'items' - 'boms', private.bom_records(-1) - 'items' - 'boms', 'every other list equals the snapshot (-1)');

select * from finish();
rollback;
