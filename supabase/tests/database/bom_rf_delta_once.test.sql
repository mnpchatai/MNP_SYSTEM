-- ส่วนต่างของ BOM / RubberFlow ประกอบข้อมูลรอบเดียวต่อการเรียก (20270226010000_bom_rf_delta_once.sql)
-- แทน private.bom_records / private.rf_records ด้วยตัวนับ (stable เหมือนของจริง เพื่อให้ตัววางแผนตัดสินใจแบบเดียวกัน) แล้วเรียกส่วนต่างหนึ่งครั้ง
-- เนื้อหาของส่วนต่างจริงตรวจอยู่แล้วใน bom_master_data / bom_orders_jobs / bom_gr_module / bom_sales_orders / rubberflow_* (ผ่าน app_bom_save_master / app_rf_save)
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ -------------------------------------------------------------------------------------------
select ok((select bool_and(p.prosecdef and p.provolatile = 's' and p.proconfig @> array['search_path=""']) from pg_proc p
           where p.oid in ('private.bom_delta(bigint)'::regprocedure, 'private.rf_delta(bigint)'::regprocedure)),
  'both delta functions stay stable, security definer, with an empty search_path');
select ok(not exists (select 1 from unnest(array['private.bom_delta(bigint)', 'private.rf_delta(bigint)']) f(sig), unnest(array['anon', 'authenticated']) u(usr)
                      where has_function_privilege(u.usr, f.sig, 'execute')),
  'clients cannot call the delta functions directly');
select ok((select bool_and(p.provolatile = 's') from pg_proc p
           where p.oid in ('private.bom_records(bigint)'::regprocedure, 'private.rf_records(bigint)'::regprocedure)),
  'the real record functions are stable, as the counting stand-ins below are');

-- 2. ส่วนต่างจริง = ระเบียนของ bom_records / rf_records ทุกรายการ -----------------------------------------------------
select ok((select count(*) = 24 and bool_and((d.value -> 'upsert') is not distinct from (private.bom_records(0) -> d.key))
           from jsonb_each(private.bom_delta(0) -> 'changes') d),
  'the BOM delta carries the 24 lists of bom_records unchanged');
select ok((select count(*) = 13 and bool_and((d.value -> 'upsert') is not distinct from (private.rf_records(0) -> d.key) and d.value -> 'delete' = '[]'::jsonb)
           from jsonb_each(private.rf_delta(0) -> 'changes') d),
  'the RubberFlow delta carries the 13 lists of rf_records unchanged');

-- 3. จำนวนรอบ ------------------------------------------------------------------------------------------------------
create sequence public.delta_once_bom_calls;
create sequence public.delta_once_rf_calls;

create or replace function private.bom_records(p_since bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform nextval('public.delta_once_bom_calls');
  return jsonb_build_object('items', jsonb_build_array(p_since), 'orderRequests', '["last"]'::jsonb);
end;
$$;
create or replace function private.rf_records(p_since bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform nextval('public.delta_once_rf_calls');
  return jsonb_build_object('materials', jsonb_build_array(p_since), 'chemDocs', '["last"]'::jsonb);
end;
$$;

select is((select jsonb_build_array(d #> '{changes,items,upsert}', d #> '{changes,orderRequests,upsert}') from (select private.bom_delta(7) as d offset 0) x),
  '[[7], ["last"]]'::jsonb, 'the BOM delta passes p_since on and reads the lists from the result');
select is((select jsonb_build_array(d #> '{changes,materials,upsert}', d #> '{changes,chemDocs,upsert}') from (select private.rf_delta(7) as d offset 0) x),
  '[[7], ["last"]]'::jsonb, 'the RubberFlow delta passes p_since on and reads the lists from the result');

-- อ่านผ่านตัวแปรเดียวเพื่อให้ส่วนต่างถูกเรียกครั้งเดียวแน่นอน
select setval('public.delta_once_bom_calls', 1, false), setval('public.delta_once_rf_calls', 1, false);
do $$
declare
  v jsonb;
begin
  v := private.bom_delta(7);
  v := private.rf_delta(7);
end;
$$;
select is((select case when is_called then last_value else 0 end from public.delta_once_bom_calls), 1::bigint, 'one BOM delta builds the records once, not once per list');
select is((select case when is_called then last_value else 0 end from public.delta_once_rf_calls), 1::bigint, 'one RubberFlow delta builds the records once, not once per list');

select * from finish();
rollback;
