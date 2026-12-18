-- ============================================================================
-- โมดูล "สต็อกสินค้า" (#/stock) รอบ 1 — โหมดทดสอบเท่านั้น · ตารางของตัวเอง ไม่ตัดยอดร่วมกับ WH / ST / BOM
--
-- ทำไม: เจ้าของให้ย้ายงานสต็อกจากแอป StoDo Online มาเป็นโมดูลแยกใน Sandbox พร้อมข้อมูลเดิม (2026-12-17)
--   ข้อมูลเดิมนำเข้าผ่าน public.app_stk_import_stodo จากไฟล์สำรองในเครื่องผู้ดูแล ไม่มีข้อมูลบริษัทในไฟล์นี้
--
-- กติกา (เจ้าของตอบ 2026-12-17)
--   - แผนก WH ทุกบทบาท + admin บันทึก แก้ไข ยกเลิกได้ทุกใบ · ผู้จัดการทั่วไป / โรงงาน / ผู้ช่วยผู้จัดการโรงงาน ดูอย่างเดียว · คนอื่นไม่เห็น
--   - ไม่ให้ยอดติดลบ: การเปลี่ยนที่ลดยอดจนต่ำกว่า 0 ไม่ผ่าน (STK_INSUFFICIENT) · ยอดที่ติดลบมาจาก StoDo นำเข้าตามจริง
--   - ไม่ลบเอกสาร: ยกเลิกแล้วคืนยอด เก็บประวัติใน stk_document_events + audit_logs
--   - ยอดสุดท้ายหลังนำเข้ายึดตาม StoDo ส่วนที่ต่างจากการไล่เอกสารบันทึกเป็นเอกสารชนิด adjust ให้เห็น
--
-- โครงยอด: stk_moves = สมุดเคลื่อนไหว (เพิ่มอย่างเดียว) · stk_balances = ผลรวมของ stk_moves ต่อสินค้า x คลัง
--   ทุกการเขียนล็อกแถวเดียวของ stk_state ก่อน แล้ว private.stk_sync() เทียบ "ผลที่เอกสารควรมี" กับ "ที่ลงสมุดไปแล้ว" และลงเฉพาะส่วนต่าง
--
-- ใหม่: ตาราง stk_state, stk_stores, stk_tags, stk_partners, stk_goods, stk_goods_tags, stk_goods_photos, stk_balances, stk_documents,
--   stk_document_lines, stk_moves, stk_document_events · ฟังก์ชัน private.stk_* · RPC public.app_stk_* และ public.app_sandbox_purge_stk
--   บัคเก็ตส่วนตัว stk-test-files + policy stk_test_files_*
-- แก้ในที่: private.sandbox_unguarded_tables() แทรกชื่อตาราง stk_* ต่อจาก 'client_error_logs' (ต้องพบครั้งเดียว)
-- ไม่แตะ: ตารางและฟังก์ชันของ WH / ST / BOM / RubberFlow
--
-- สิทธิ์: ตารางไม่ grant ให้ client · RLS เปิดไม่มี policy อนุญาต · RPC security definer + search_path '' + private.lab_only_block()
--   is_test มี check (is_test) ทุกตาราง: รอบนี้เก็บได้เฉพาะข้อมูลทดสอบ
--
-- ลำดับ deploy: apply ก่อน merge หน้าเว็บ · หน้าเว็บกับฐานเก่า = แจ้งว่ายังไม่พร้อมใช้ ไม่กระทบโมดูลอื่น
-- Rollback (ข้อมูลทดสอบทั้งหมด): ลบไฟล์ในบัคเก็ต stk-test-files ผ่าน Storage API แล้ว drop policy stk_test_files_* on storage.objects,
--   drop function public.app_stk_* / public.app_sandbox_purge_stk / private.stk_*, drop table public.stk_* และเอาชื่อ stk_* ออกจาก private.sandbox_unguarded_tables()
-- ============================================================================

-- 0. ตรวจฐาน ---------------------------------------------------------------------------------------------------
do $$
declare
  v_def text;
begin
  if to_regprocedure('private.sandbox_persona()') is null or to_regprocedure('private.sandbox_admin()') is null
     or to_regprocedure('private.lab_only_block()') is null or to_regprocedure('private.lab_only_guard_table(regclass)') is null
     or to_regprocedure('private.employee_role_code(uuid)') is null or to_regprocedure('private.sandbox_unguarded_tables()') is null then
    raise exception 'ไม่พบตัวช่วยโหมดทดสอบ / lab-only (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if to_regclass('public.stk_goods') is not null then
    raise exception 'ตาราง stk_* มีอยู่แล้ว (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  v_def := pg_get_functiondef('private.sandbox_unguarded_tables()'::regprocedure);
  if length(v_def) - length(replace(v_def, '''client_error_logs''', '')) <> length('''client_error_logs''') then
    raise exception 'private.sandbox_unguarded_tables(): ไม่พบหรือพบซ้ำ ''client_error_logs'' (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
end $$;

-- 1. ตาราง -----------------------------------------------------------------------------------------------------
create table public.stk_state (
  is_test boolean primary key default true check (is_test),
  version bigint not null default 0,
  counters jsonb not null default '{}'::jsonb,
  last_import jsonb,
  updated_at timestamptz not null default now()
);
insert into public.stk_state (is_test) values (true);

create table public.stk_stores (
  id uuid primary key,
  is_test boolean not null default true check (is_test),
  source_id text, source_no text,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  color text check (color ~ '^#[0-9a-f]{6}$'),
  sort integer not null default 0,
  is_active boolean not null default true
);
create table public.stk_tags (
  id uuid primary key,
  is_test boolean not null default true check (is_test),
  source_id text,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  color text check (color ~ '^#[0-9a-f]{6}$'),
  is_active boolean not null default true
);
create table public.stk_partners (
  id uuid primary key,
  is_test boolean not null default true check (is_test),
  source_id text,
  kind text not null check (kind in ('supplier', 'customer')),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  phone text not null default '' check (char_length(phone) <= 60),
  note text not null default '' check (char_length(note) <= 1000),
  is_active boolean not null default true
);
-- ชื่อและบาร์โค้ดซ้ำได้ (ข้อมูลเดิมมีซ้ำ หน้าเว็บทำเครื่องหมายให้ตรวจ) จึงไม่มี unique
create table public.stk_goods (
  id uuid primary key,
  is_test boolean not null default true check (is_test),
  source_id text, source_no text,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  sku text not null default '' check (char_length(sku) <= 60),
  barcode text not null default '' check (char_length(barcode) <= 60),
  description text not null default '' check (char_length(description) <= 2000),
  unit text not null default '' check (char_length(unit) <= 40),
  min_quantity numeric(16, 4) not null default 0 check (min_quantity >= 0),
  is_active boolean not null default true,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  created_by_name text not null default '',
  updated_at timestamptz not null default now(),
  updated_by_name text not null default ''
);
create table public.stk_goods_tags (
  goods_id uuid not null references public.stk_goods(id) on delete cascade,
  tag_id uuid not null references public.stk_tags(id) on delete cascade,
  is_test boolean not null default true check (is_test),
  primary key (goods_id, tag_id)
);
create index stk_goods_tags_tag on public.stk_goods_tags (tag_id);
create table public.stk_goods_photos (
  id uuid primary key,
  goods_id uuid not null references public.stk_goods(id) on delete cascade,
  is_test boolean not null default true check (is_test),
  storage_path text not null unique,
  thumb_path text not null unique,
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  is_main boolean not null default false,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  created_by_name text not null default '',
  unique (goods_id, content_hash)
);
create table public.stk_balances (
  goods_id uuid not null references public.stk_goods(id) on delete cascade,
  store_id uuid not null references public.stk_stores(id),
  is_test boolean not null default true check (is_test),
  quantity numeric(16, 4) not null default 0,
  min_quantity numeric(16, 4) not null default 0 check (min_quantity >= 0),
  primary key (goods_id, store_id)
);
create index stk_balances_store on public.stk_balances (store_id);
create table public.stk_documents (
  id uuid primary key,
  is_test boolean not null default true check (is_test),
  source text not null default 'app' check (source in ('app', 'import')),
  source_id text,
  doc_type text not null check (doc_type in ('in', 'out', 'transfer', 'count', 'adjust')),
  doc_no text not null check (char_length(doc_no) between 1 and 60),
  doc_date date not null,
  store_id uuid not null references public.stk_stores(id),
  dest_store_id uuid references public.stk_stores(id),
  partner_id uuid references public.stk_partners(id),
  status text not null default 'posted' check (status in ('draft', 'posted', 'cancelled')),
  is_paid boolean not null default false,
  note text not null default '' check (char_length(note) <= 1000),
  revision integer not null default 1,
  request_hash text,
  created_at timestamptz not null default now(),
  created_by uuid references public.employees(id) on delete set null,
  created_by_name text not null default '',
  updated_at timestamptz, updated_by_name text,
  cancelled_at timestamptz, cancelled_by_name text, cancel_reason text,
  check ((doc_type = 'transfer') = (dest_store_id is not null)),
  check (dest_store_id is null or dest_store_id <> store_id),
  check (partner_id is null or doc_type in ('in', 'out')),
  check (status <> 'draft' or doc_type in ('in', 'out', 'transfer'))
);
create index stk_documents_date on public.stk_documents (doc_date desc, created_at desc, id);
create index stk_documents_store on public.stk_documents (store_id);
create index stk_documents_dest on public.stk_documents (dest_store_id);
create index stk_documents_partner on public.stk_documents (partner_id);
create table public.stk_document_lines (
  id uuid primary key default gen_random_uuid(),
  is_test boolean not null default true check (is_test),
  document_id uuid not null references public.stk_documents(id) on delete cascade,
  line_no integer not null,
  goods_id uuid not null references public.stk_goods(id),
  quantity numeric(16, 4) not null,
  previous_quantity numeric(16, 4),
  difference numeric(16, 4)
);
create index stk_document_lines_document on public.stk_document_lines (document_id, line_no);
create index stk_document_lines_goods on public.stk_document_lines (goods_id);
create table public.stk_moves (
  id bigint generated always as identity primary key,
  is_test boolean not null default true check (is_test),
  document_id uuid not null references public.stk_documents(id),
  goods_id uuid not null references public.stk_goods(id),
  store_id uuid not null references public.stk_stores(id),
  bucket text not null check (bucket in ('in', 'out', 'transfer_in', 'transfer_out', 'count')),
  kind text not null check (kind in ('post', 'edit', 'reverse')),
  quantity numeric(16, 4) not null check (quantity <> 0),
  balance numeric(16, 4) not null,
  doc_date date not null,
  at timestamptz not null default now(),
  by_name text not null default ''
);
create index stk_moves_goods on public.stk_moves (goods_id, store_id, id);
create index stk_moves_document on public.stk_moves (document_id);
create index stk_moves_store on public.stk_moves (store_id, doc_date);
create table public.stk_document_events (
  id bigint generated always as identity primary key,
  is_test boolean not null default true check (is_test),
  document_id uuid not null references public.stk_documents(id) on delete cascade,
  action text not null check (action in ('import', 'create', 'edit', 'post', 'paid', 'unpaid', 'cancel')),
  at timestamptz not null default now(),
  by_id uuid references public.employees(id) on delete set null,
  by_name text not null default '',
  reason text,
  changes jsonb
);
create index stk_document_events_document on public.stk_document_events (document_id, id);

do $$
declare
  v_table text;
  v_def text;
  v_tables constant text[] := array['stk_state', 'stk_stores', 'stk_tags', 'stk_partners', 'stk_goods', 'stk_goods_tags', 'stk_goods_photos', 'stk_balances',
                                    'stk_documents', 'stk_document_lines', 'stk_moves', 'stk_document_events'];
begin
  foreach v_table in array v_tables loop
    execute format('revoke all on public.%I from public, anon, authenticated', v_table);
    execute format('alter table public.%I enable row level security', v_table);
    execute format('select private.lab_only_guard_table(%L)', 'public.' || v_table);
  end loop;
  -- ตารางใหม่เขียนระหว่างโหมดทดสอบได้ (ไม่ติด sandbox_guard): ทุกแถวเป็น is_test ด้วย check ของตาราง
  v_def := pg_get_functiondef('private.sandbox_unguarded_tables()'::regprocedure);
  execute replace(v_def, '''client_error_logs''', '''client_error_logs'',' || (select string_agg(quote_literal(t), ',' order by o) from unnest(v_tables) with ordinality x(t, o)));
  if not (v_tables || array['client_error_logs', 'bom_items', 'hrlv_requests'] <@ private.sandbox_unguarded_tables()) then
    raise exception 'private.sandbox_unguarded_tables() หลังแก้ไม่ครบ';
  end if;
end $$;
revoke all on function private.sandbox_unguarded_tables() from public, anon, authenticated;

-- 2. ผู้ทำรายการและสิทธิ์ ---------------------------------------------------------------------------------------------
create function private.stk_actor()
returns public.employees
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  v_actor := private.sandbox_persona();
  if v_actor.id is null then raise exception 'STK_TEST_MODE_ONLY'; end if;
  return v_actor;
end;
$$;
create function private.stk_can_write(p_actor public.employees)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(private.employee_role_code(p_actor.id) = 'admin', false)
      or exists (select 1 from public.departments d where d.id = p_actor.department_id and d.code = 'WH')
$$;
create function private.stk_can_read(p_actor public.employees)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.stk_can_write(p_actor)
      or coalesce(private.employee_role_code(p_actor.id) in ('general_manager', 'factory_manager', 'assistant_factory_manager'), false)
$$;
create function private.stk_reader()
returns public.employees
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_actor public.employees%rowtype := private.stk_actor();
begin
  if not private.stk_can_read(v_actor) then raise exception 'STK_FORBIDDEN'; end if;
  return v_actor;
end;
$$;
-- ผู้เขียน + ล็อกแถวตัวนับ: การเขียนของโมดูลเข้าทีละรายการ ยอดจึงไม่แข่งกัน
create function private.stk_writer()
returns public.employees
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor public.employees%rowtype := private.stk_actor();
begin
  if not private.stk_can_write(v_actor) then raise exception 'STK_FORBIDDEN'; end if;
  perform 1 from public.stk_state s where s.is_test for update;
  return v_actor;
end;
$$;
create function private.stk_name(p_actor public.employees)
returns text language sql immutable set search_path = ''
as $$ select btrim(coalesce(p_actor.first_name, '') || ' ' || coalesce(p_actor.last_name, '')) $$;
create function private.stk_bump()
returns bigint language sql security definer set search_path = ''
as $$ update public.stk_state set version = version + 1, updated_at = now() where is_test returning version $$;
-- audit กลาง: ผู้กระทำ = บัญชีจริงที่ล็อกอิน · persona อยู่ใน metadata
create function private.stk_audit(p_actor public.employees, p_action text, p_entity text, p_id text, p_meta jsonb)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  select (select e.id from public.employees e where e.auth_user_id = auth.uid() limit 1), p_action, p_entity, p_id,
         jsonb_build_object('is_test', true, 'persona_employee_no', p_actor.employee_no, 'persona_name', private.stk_name(p_actor)) || coalesce(p_meta, '{}'::jsonb)
$$;

-- 3. ตัวตรวจค่าที่รับเข้า ------------------------------------------------------------------------------------------------
create function private.stk_invalid(p_field text, p_reason text)
returns void language plpgsql immutable set search_path = ''
as $$
begin
  raise exception 'STK_INVALID' using detail = jsonb_build_object('field', p_field, 'reason', p_reason)::text;
end;
$$;
create function private.stk_uuid(p_value text)
returns uuid language sql immutable set search_path = ''
as $$ select case when p_value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_value::uuid end $$;
create function private.stk_source_uuid(p_kind text, p_source text)
returns uuid language sql immutable set search_path = ''
as $$ select case when coalesce(p_source, '') <> '' then md5('stodo:' || p_kind || ':' || p_source)::uuid end $$;
create function private.stk_date(p_value text)
returns date language plpgsql immutable set search_path = ''
as $$
begin
  if coalesce(p_value, '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return null; end if;
  return make_date(substr(p_value, 1, 4)::integer, substr(p_value, 6, 2)::integer, substr(p_value, 9, 2)::integer);
exception when others then
  return null;
end;
$$;
-- จำนวน: ตัวเลข 0 ขึ้นไป ทศนิยมไม่เกิน 4 ตำแหน่ง ไม่เกิน 999,999,999 · ไม่ผ่าน = null
create function private.stk_qty(p_value jsonb)
returns numeric language plpgsql immutable set search_path = ''
as $$
declare
  v numeric;
begin
  if jsonb_typeof(p_value) is distinct from 'number' then return null; end if;
  v := (p_value #>> '{}')::numeric;
  if v < 0 or v > 999999999 or v <> round(v, 4) then return null; end if;
  return v;
end;
$$;
create function private.stk_text(p_value jsonb, p_field text, p_max integer)
returns text language plpgsql immutable set search_path = ''
as $$
declare
  v text;
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then return ''; end if;
  if jsonb_typeof(p_value) <> 'string' then perform private.stk_invalid(p_field, 'type'); end if;
  v := btrim(p_value #>> '{}');
  if char_length(v) > p_max then perform private.stk_invalid(p_field, 'too_long'); end if;
  return v;
end;
$$;
create function private.stk_bool(p_value jsonb, p_field text, p_default boolean)
returns boolean language plpgsql immutable set search_path = ''
as $$
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then return p_default; end if;
  if jsonb_typeof(p_value) <> 'boolean' then perform private.stk_invalid(p_field, 'type'); end if;
  return (p_value #>> '{}')::boolean;
end;
$$;
create function private.stk_color(p_value jsonb)
returns text language plpgsql immutable set search_path = ''
as $$
declare
  v text := lower(private.stk_text(p_value, 'color', 7));
begin
  if v = '' then return null; end if;
  if v !~ '^#[0-9a-f]{6}$' then perform private.stk_invalid('color', 'format'); end if;
  return v;
end;
$$;

-- 4. ยอดและสมุดเคลื่อนไหว ------------------------------------------------------------------------------------------------
-- ผลต่อยอดที่เอกสารควรมีตอนนี้ (ร่าง / ยกเลิก = ไม่มี) · p_document_id null = ทุกใบ
create function private.stk_effects(p_document_id uuid)
returns table (document_id uuid, goods_id uuid, store_id uuid, bucket text, doc_date date, quantity numeric)
language sql stable security definer set search_path = ''
as $$
  select x.document_id, x.goods_id, x.store_id, x.bucket, x.doc_date, sum(x.quantity)
  from (
    select d.id as document_id, l.goods_id, d.store_id,
           case d.doc_type when 'in' then 'in' when 'out' then 'out' when 'transfer' then 'transfer_out' else 'count' end as bucket,
           d.doc_date,
           case when d.doc_type = 'in' then l.quantity when d.doc_type in ('out', 'transfer') then -l.quantity else l.difference end as quantity
    from public.stk_documents d join public.stk_document_lines l on l.document_id = d.id
    where d.status = 'posted' and (p_document_id is null or d.id = p_document_id)
    union all
    select d.id, l.goods_id, d.dest_store_id, 'transfer_in', d.doc_date, l.quantity
    from public.stk_documents d join public.stk_document_lines l on l.document_id = d.id
    where d.status = 'posted' and d.doc_type = 'transfer' and (p_document_id is null or d.id = p_document_id)
  ) x
  group by 1, 2, 3, 4, 5
  having sum(x.quantity) <> 0
$$;
-- ลงสมุดเฉพาะส่วนต่างระหว่างผลที่ควรมีกับที่ลงไปแล้ว · ลดยอดจนต่ำกว่า 0 = ไม่ผ่านทั้งใบ · คืนยอดของช่องที่เปลี่ยน
create function private.stk_sync(p_document_id uuid, p_kind text, p_by text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_diff jsonb;
  v_short jsonb;
  v_balances jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('g', t.goods_id, 's', t.store_id, 'b', t.bucket, 'd', t.doc_date, 'q', t.q) order by t.q desc, t.bucket, t.goods_id), '[]'::jsonb)
  into v_diff
  from (
    select z.goods_id, z.store_id, z.bucket, z.doc_date, sum(z.q) as q
    from (
      select e.goods_id, e.store_id, e.bucket, e.doc_date, e.quantity as q from private.stk_effects(p_document_id) e
      union all
      select m.goods_id, m.store_id, m.bucket, m.doc_date, -m.quantity from public.stk_moves m where m.document_id = p_document_id
    ) z
    group by 1, 2, 3, 4
    having sum(z.q) <> 0
  ) t;

  select jsonb_agg(jsonb_build_object('goodsId', n.goods_id, 'storeId', n.store_id, 'balance', n.balance, 'change', n.q, 'shortage', -(n.balance + n.q)) order by n.goods_id, n.store_id)
  into v_short
  from (
    select x.g as goods_id, x.s as store_id, sum(x.q) as q,
           coalesce((select b.quantity from public.stk_balances b where b.goods_id = x.g and b.store_id = x.s), 0) as balance
    from jsonb_to_recordset(v_diff) as x(g uuid, s uuid, q numeric)
    group by x.g, x.s
  ) n
  where n.q < 0 and n.balance + n.q < 0;
  if v_short is not null then
    raise exception 'STK_INSUFFICIENT' using detail = jsonb_build_object('items', v_short)::text;
  end if;

  insert into public.stk_moves (document_id, goods_id, store_id, bucket, kind, quantity, balance, doc_date, by_name)
  select p_document_id, x.g, x.s, x.b, p_kind, x.q,
         coalesce(b.quantity, 0) + sum(x.q) over (partition by x.g, x.s order by x.o), x.d, p_by
  from (select (e ->> 'g')::uuid as g, (e ->> 's')::uuid as s, e ->> 'b' as b, (e ->> 'd')::date as d, (e ->> 'q')::numeric as q, o
        from jsonb_array_elements(v_diff) with ordinality y(e, o)) x
  left join public.stk_balances b on b.goods_id = x.g and b.store_id = x.s
  order by x.o;

  with n as (
    select x.g, x.s, sum(x.q) as q from jsonb_to_recordset(v_diff) as x(g uuid, s uuid, q numeric) group by x.g, x.s
  ), w as (
    insert into public.stk_balances as b (goods_id, store_id, quantity)
    select n.g, n.s, n.q from n
    on conflict (goods_id, store_id) do update set quantity = b.quantity + excluded.quantity
    returning b.goods_id, b.store_id, b.quantity, b.min_quantity
  )
  select coalesce(jsonb_agg(jsonb_build_array(w.goods_id, w.store_id, w.quantity, w.min_quantity)), '[]'::jsonb) into v_balances from w;
  return v_balances;
end;
$$;

-- 5. อ่าน ------------------------------------------------------------------------------------------------------------
create function private.stk_document_row(p_doc public.stk_documents)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_doc.id, 'type', p_doc.doc_type, 'docNo', p_doc.doc_no, 'docDate', p_doc.doc_date, 'status', p_doc.status, 'isPaid', p_doc.is_paid,
    'storeId', p_doc.store_id, 'destStoreId', p_doc.dest_store_id, 'partnerId', p_doc.partner_id, 'note', p_doc.note,
    'lineCount', count(l.id), 'totalQuantity', coalesce(sum(l.quantity), 0), 'source', p_doc.source,
    'createdAt', p_doc.created_at, 'createdBy', p_doc.created_by_name, 'revision', p_doc.revision)
  from public.stk_document_lines l where l.document_id = p_doc.id
$$;
create function private.stk_document_json(p_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select private.stk_document_row(d) || jsonb_build_object(
    'cancelledAt', d.cancelled_at, 'cancelledBy', d.cancelled_by_name, 'cancelReason', d.cancel_reason, 'updatedAt', d.updated_at, 'updatedBy', d.updated_by_name,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'goodsId', l.goods_id, 'quantity', l.quantity, 'previousQuantity', l.previous_quantity, 'difference', l.difference) order by l.line_no, l.id)
                       from public.stk_document_lines l where l.document_id = d.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('at', e.at, 'by', e.by_name, 'action', e.action, 'reason', e.reason, 'changes', e.changes) order by e.id)
                        from public.stk_document_events e where e.document_id = d.id), '[]'::jsonb))
  from public.stk_documents d where d.id = p_id
$$;
-- หัวเอกสาร + บรรทัด แบบย่อ สำหรับเก็บค่าก่อน / หลังแก้
create function private.stk_document_brief(p_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('docDate', d.doc_date, 'docNo', d.doc_no, 'storeId', d.store_id, 'destStoreId', d.dest_store_id, 'partnerId', d.partner_id, 'note', d.note,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('goodsId', l.goods_id, 'quantity', l.quantity) order by l.line_no, l.id)
                       from public.stk_document_lines l where l.document_id = d.id), '[]'::jsonb))
  from public.stk_documents d where d.id = p_id
$$;

create function public.app_stk_snapshot()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_write boolean;
begin
  perform private.lab_only_block();
  v_actor := private.stk_reader();
  v_write := private.stk_can_write(v_actor);
  return jsonb_build_object(
    'access', jsonb_build_object('canWrite', v_write, 'canImport', v_write),
    'version', (select s.version from public.stk_state s where s.is_test),
    'lastImport', (select s.last_import from public.stk_state s where s.is_test),
    'stores', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'color', t.color, 'sort', t.sort, 'isActive', t.is_active) order by t.sort, t.name) from public.stk_stores t), '[]'::jsonb),
    'tags', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'color', t.color, 'isActive', t.is_active) order by t.name) from public.stk_tags t), '[]'::jsonb),
    'partners', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'name', t.name, 'phone', t.phone, 'note', t.note, 'isActive', t.is_active) order by t.name) from public.stk_partners t), '[]'::jsonb),
    'goods', jsonb_build_object('cols', '["id","name","sku","barcode","description","unit","minQuantity","isActive","revision","tagIds"]'::jsonb,
      'rows', coalesce((select jsonb_agg(jsonb_build_array(g.id, g.name, g.sku, g.barcode, g.description, g.unit, g.min_quantity, g.is_active, g.revision, coalesce(t.ids, '[]'::jsonb)) order by g.name, g.id)
                        from public.stk_goods g left join (select x.goods_id, jsonb_agg(x.tag_id) as ids from public.stk_goods_tags x group by 1) t on t.goods_id = g.id), '[]'::jsonb)),
    'balances', jsonb_build_object('cols', '["goodsId","storeId","quantity","minQuantity"]'::jsonb,
      'rows', coalesce((select jsonb_agg(jsonb_build_array(b.goods_id, b.store_id, b.quantity, b.min_quantity)) from public.stk_balances b), '[]'::jsonb)),
    'photos', jsonb_build_object('cols', '["id","goodsId","path","thumbPath","isMain","sort"]'::jsonb,
      'rows', coalesce((select jsonb_agg(jsonb_build_array(p.id, p.goods_id, p.storage_path, p.thumb_path, p.is_main, p.sort) order by p.goods_id, p.is_main desc, p.sort, p.id) from public.stk_goods_photos p), '[]'::jsonb)));
end;
$$;

create function public.app_stk_documents(p_filter jsonb default '{}'::jsonb, p_limit integer default 50, p_offset integer default 0)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  f jsonb := coalesce(p_filter, '{}'::jsonb);
  v_paid boolean;
  v_from date := private.stk_date(f ->> 'from');
  v_to date := private.stk_date(f ->> 'to');
  v_store uuid := private.stk_uuid(f ->> 'storeId');
  v_partner uuid := private.stk_uuid(f ->> 'partnerId');
  v_goods uuid := private.stk_uuid(f ->> 'goodsId');
  v_q text := lower(btrim(left(coalesce(f ->> 'q', ''), 100)));
begin
  perform private.lab_only_block();
  perform private.stk_reader();
  v_paid := private.stk_bool(f -> 'paid', 'paid', null);
  -- ตัวกรองที่ส่งมาแต่อ่านไม่ออกต้องไม่กลายเป็น "ไม่กรอง"
  if coalesce(f ->> 'from', '') <> '' and v_from is null then perform private.stk_invalid('from', 'format'); end if;
  if coalesce(f ->> 'to', '') <> '' and v_to is null then perform private.stk_invalid('to', 'format'); end if;
  if coalesce(f ->> 'storeId', '') <> '' and v_store is null then perform private.stk_invalid('storeId', 'format'); end if;
  if coalesce(f ->> 'partnerId', '') <> '' and v_partner is null then perform private.stk_invalid('partnerId', 'format'); end if;
  if coalesce(f ->> 'goodsId', '') <> '' and v_goods is null then perform private.stk_invalid('goodsId', 'format'); end if;
  return (
    with m as (
      select d.id, d.doc_date, d.created_at
      from public.stk_documents d left join public.stk_partners p on p.id = d.partner_id
      where (coalesce(f ->> 'type', '') = '' or d.doc_type = f ->> 'type')
        and (coalesce(f ->> 'status', '') = '' or d.status = f ->> 'status')
        and (v_paid is null or (d.is_paid = v_paid and d.doc_type in ('in', 'out')))
        and (v_store is null or d.store_id = v_store or d.dest_store_id = v_store)
        and (v_partner is null or d.partner_id = v_partner)
        and (v_goods is null or exists (select 1 from public.stk_document_lines l where l.document_id = d.id and l.goods_id = v_goods))
        and (v_from is null or d.doc_date >= v_from) and (v_to is null or d.doc_date <= v_to)
        and (v_q = '' or position(v_q in lower(d.doc_no || ' ' || d.note || ' ' || coalesce(p.name, ''))) > 0)
    ), pg as (
      select m.* from m order by m.doc_date desc, m.created_at desc, m.id
      limit least(greatest(coalesce(p_limit, 50), 1), 500) offset greatest(coalesce(p_offset, 0), 0)
    )
    select jsonb_build_object('total', (select count(*) from m),
      'rows', coalesce((select jsonb_agg(private.stk_document_row(d) order by d.doc_date desc, d.created_at desc, d.id) from pg join public.stk_documents d on d.id = pg.id), '[]'::jsonb)));
end;
$$;

create function public.app_stk_document(p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v jsonb;
begin
  perform private.lab_only_block();
  perform private.stk_reader();
  v := private.stk_document_json(p_id);
  if v is null then raise exception 'STK_NOT_FOUND'; end if;
  return v;
end;
$$;

create function public.app_stk_goods_moves(p_goods_id uuid, p_store_id uuid default null, p_limit integer default 100, p_offset integer default 0)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.lab_only_block();
  perform private.stk_reader();
  return jsonb_build_object(
    'total', (select count(*) from public.stk_moves m where m.goods_id = p_goods_id and (p_store_id is null or m.store_id = p_store_id)),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'at', x.at, 'docDate', x.doc_date, 'documentId', x.document_id, 'docNo', d.doc_no, 'type', d.doc_type,
                                          'storeId', x.store_id, 'quantity', x.quantity, 'balance', x.balance, 'by', x.by_name, 'kind', x.kind) order by x.id desc)
      from (select m.* from public.stk_moves m where m.goods_id = p_goods_id and (p_store_id is null or m.store_id = p_store_id)
            order by m.id desc limit least(greatest(coalesce(p_limit, 100), 1), 500) offset greatest(coalesce(p_offset, 0), 0)) x
      join public.stk_documents d on d.id = x.document_id), '[]'::jsonb));
end;
$$;

-- ยอดยกมา = ยอดตอนนี้ - ทุกการเคลื่อนไหวตั้งแต่วันเริ่ม (ตามวันที่เอกสาร)
create function public.app_stk_movement_report(p_from date, p_to date, p_store_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.lab_only_block();
  perform private.stk_reader();
  if p_from is null or p_to is null or p_from > p_to then perform private.stk_invalid('period', 'range'); end if;
  return jsonb_build_object('from', p_from, 'to', p_to, 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('goodsId', r.goods_id, 'opening', r.opening, 'incoming', r.incoming, 'outgoing', r.outgoing, 'transferIn', r.t_in,
                                        'transferOut', r.t_out, 'adjusted', r.adjusted, 'closing', r.opening + r.net) order by r.name, r.goods_id)
    from (
      select g.id as goods_id, g.name, coalesce(b.q, 0) - coalesce(m.since, 0) as opening, coalesce(m.incoming, 0) as incoming, coalesce(m.outgoing, 0) as outgoing,
             coalesce(m.t_in, 0) as t_in, coalesce(m.t_out, 0) as t_out, coalesce(m.adjusted, 0) as adjusted, coalesce(m.net, 0) as net, coalesce(m.n, 0) as n
      from public.stk_goods g
      left join (select x.goods_id, sum(x.quantity) as q from public.stk_balances x where p_store_id is null or x.store_id = p_store_id group by 1) b on b.goods_id = g.id
      left join (
        select x.goods_id, sum(x.quantity) as since,
               sum(x.quantity) filter (where x.doc_date <= p_to) as net,
               count(*) filter (where x.doc_date <= p_to) as n,
               sum(x.quantity) filter (where x.doc_date <= p_to and x.bucket = 'in') as incoming,
               -sum(x.quantity) filter (where x.doc_date <= p_to and x.bucket = 'out') as outgoing,
               sum(x.quantity) filter (where x.doc_date <= p_to and x.bucket = 'transfer_in') as t_in,
               -sum(x.quantity) filter (where x.doc_date <= p_to and x.bucket = 'transfer_out') as t_out,
               sum(x.quantity) filter (where x.doc_date <= p_to and x.bucket = 'count') as adjusted
        from public.stk_moves x where x.doc_date >= p_from and (p_store_id is null or x.store_id = p_store_id) group by 1) m on m.goods_id = g.id
    ) r
    where r.n > 0 or r.opening <> 0 or r.opening + r.net <> 0), '[]'::jsonb));
end;
$$;

-- 6. เขียนเอกสาร ------------------------------------------------------------------------------------------------------
create function private.stk_next_no(p_type text, p_date date)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_key text := case p_type when 'in' then 'IN' when 'out' then 'OUT' when 'transfer' then 'TR' when 'count' then 'CT' else 'AJ' end || to_char(p_date, 'YYMM');
  v_next integer;
begin
  update public.stk_state s set counters = jsonb_set(s.counters, array[v_key], to_jsonb(coalesce((s.counters ->> v_key)::integer, 0) + 1))
  where s.is_test returning (s.counters ->> v_key)::integer into v_next;
  return v_key || '-' || lpad(v_next::text, greatest(4, length(v_next::text)), '0');
end;
$$;
create function private.stk_document_result(p_id uuid, p_balances jsonb)
returns jsonb
language sql security definer set search_path = ''
as $$ select private.stk_document_json(p_id) || jsonb_build_object('balances', coalesce(p_balances, '[]'::jsonb), 'version', private.stk_bump()) $$;
-- เอกสารที่จะแก้: ต้องมี ไม่ใช่ใบปรับยอดจากการนำเข้า ยังไม่ยกเลิก และเป็นรุ่นที่ผู้ใช้เห็นอยู่
create function private.stk_lock_document(p_id uuid, p_revision integer)
returns public.stk_documents
language plpgsql security definer set search_path = ''
as $$
declare
  v_doc public.stk_documents%rowtype;
begin
  select * into v_doc from public.stk_documents d where d.id = p_id for update;
  if v_doc.id is null then raise exception 'STK_NOT_FOUND'; end if;
  if v_doc.doc_type = 'adjust' then raise exception 'STK_FORBIDDEN'; end if;
  if v_doc.status = 'cancelled' then raise exception 'STK_CANCELLED'; end if;
  if p_revision is distinct from v_doc.revision then raise exception 'STK_STALE'; end if;
  return v_doc;
end;
$$;

create function public.app_stk_save_document(p_doc jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_by text;
  v_old public.stk_documents%rowtype;
  v_id uuid := private.stk_uuid(p_doc ->> 'id');
  v_new boolean;
  v_type text := p_doc ->> 'type';
  v_no text;
  v_date date := private.stk_date(p_doc ->> 'docDate');
  v_store uuid := private.stk_uuid(p_doc ->> 'storeId');
  v_dest uuid := private.stk_uuid(p_doc ->> 'destStoreId');
  v_partner uuid := private.stk_uuid(p_doc ->> 'partnerId');
  v_note text;
  v_reason text;
  v_draft boolean;
  v_paid boolean;
  v_hash text := md5(coalesce(p_doc, '{}'::jsonb)::text);
  v_before jsonb;
  v_after jsonb;
  v_prev jsonb := '{}'::jsonb;
  v_lines jsonb := p_doc -> 'lines';
  v_bad integer;
  v_balances jsonb;
begin
  perform private.lab_only_block();
  v_actor := private.stk_writer();
  v_by := private.stk_name(v_actor);
  if jsonb_typeof(p_doc) is distinct from 'object' or v_id is null then perform private.stk_invalid('id', 'required'); end if;
  if jsonb_typeof(p_doc -> 'revision') not in ('number', 'null') then perform private.stk_invalid('revision', 'type'); end if;
  v_new := p_doc ->> 'revision' is null;

  if v_new then
    select * into v_old from public.stk_documents d where d.id = v_id;
    if v_old.id is not null then
      -- ส่งซ้ำหลังเน็ตหลุด: ใบเดิมข้อมูลเดิม = คืนใบที่บันทึกแล้ว ไม่ตัดยอดซ้ำ
      if v_old.request_hash = v_hash and v_old.created_by = v_actor.id then
        return private.stk_document_json(v_id) || jsonb_build_object('balances', '[]'::jsonb, 'version', (select s.version from public.stk_state s where s.is_test));
      end if;
      raise exception 'STK_STALE';
    end if;
    if v_type is null or v_type not in ('in', 'out', 'transfer', 'count') then perform private.stk_invalid('type', 'value'); end if;
  else
    v_old := private.stk_lock_document(v_id, (p_doc ->> 'revision')::integer);
    if v_type is distinct from v_old.doc_type then perform private.stk_invalid('type', 'locked'); end if;
    if v_type = 'count' and v_store is distinct from v_old.store_id then perform private.stk_invalid('storeId', 'locked'); end if;
  end if;

  v_no := private.stk_text(p_doc -> 'docNo', 'docNo', 60);
  v_note := private.stk_text(p_doc -> 'note', 'note', 1000);
  v_reason := nullif(private.stk_text(p_doc -> 'reason', 'reason', 500), '');
  v_draft := private.stk_bool(p_doc -> 'draft', 'draft', false);
  v_paid := private.stk_bool(p_doc -> 'isPaid', 'isPaid', case when v_new then v_type not in ('in', 'out') else v_old.is_paid end);
  if v_type not in ('in', 'out') then v_paid := true; end if;
  if v_date is null or v_date < date '2000-01-01' or v_date > date '2100-12-31' then perform private.stk_invalid('docDate', 'format'); end if;
  if v_draft and v_type = 'count' then perform private.stk_invalid('draft', 'not_allowed'); end if;
  if not exists (select 1 from public.stk_stores s where s.id = v_store and (s.is_active or s.id = v_old.store_id)) then perform private.stk_invalid('storeId', 'not_found'); end if;
  if v_type = 'transfer' then
    if not exists (select 1 from public.stk_stores s where s.id = v_dest and (s.is_active or s.id = v_old.dest_store_id)) then perform private.stk_invalid('destStoreId', 'not_found'); end if;
    if v_dest = v_store then perform private.stk_invalid('destStoreId', 'same_store'); end if;
  elsif coalesce(p_doc ->> 'destStoreId', '') <> '' then
    perform private.stk_invalid('destStoreId', 'not_allowed');
  end if;
  if coalesce(p_doc ->> 'partnerId', '') <> '' then
    if v_type not in ('in', 'out') then perform private.stk_invalid('partnerId', 'not_allowed'); end if;
    if not exists (select 1 from public.stk_partners p where p.id = v_partner and p.kind = case v_type when 'in' then 'supplier' else 'customer' end
                   and (p.is_active or p.id = v_old.partner_id)) then
      perform private.stk_invalid('partnerId', 'not_found');
    end if;
  end if;

  if jsonb_typeof(v_lines) is distinct from 'array' then perform private.stk_invalid('lines', 'required'); end if;
  if jsonb_array_length(v_lines) not between 1 and 500 then perform private.stk_invalid('lines', 'count'); end if;
  select min(x.o) into v_bad from jsonb_array_elements(v_lines) with ordinality x(e, o)
  where not exists (select 1 from public.stk_goods g where g.id = private.stk_uuid(x.e ->> 'goodsId')
                    and (g.is_active or exists (select 1 from public.stk_document_lines l where l.document_id = v_old.id and l.goods_id = g.id)));
  if v_bad is not null then perform private.stk_invalid('lines[' || (v_bad - 1) || '].goodsId', 'not_found'); end if;
  select min(x.o) into v_bad from jsonb_array_elements(v_lines) with ordinality x(e, o)
  where private.stk_qty(x.e -> 'quantity') is null or (v_type <> 'count' and private.stk_qty(x.e -> 'quantity') = 0);
  if v_bad is not null then perform private.stk_invalid('lines[' || (v_bad - 1) || '].quantity', 'value'); end if;
  if v_type = 'count' and (select count(*) <> count(distinct lower(x ->> 'goodsId')) from jsonb_array_elements(v_lines) x) then
    perform private.stk_invalid('lines', 'duplicate_goods');
  end if;

  if v_new then
    if v_no = '' then v_no := private.stk_next_no(v_type, v_date); end if;
    insert into public.stk_documents (id, doc_type, doc_no, doc_date, store_id, dest_store_id, partner_id, status, is_paid, note, request_hash, created_by, created_by_name)
    values (v_id, v_type, v_no, v_date, v_store, v_dest, v_partner, case when v_draft then 'draft' else 'posted' end, v_paid, v_note, v_hash, v_actor.id, v_by);
  else
    v_before := private.stk_document_brief(v_id);
    -- ใบนับที่แก้: ยอดก่อนนับของสินค้าเดิมคงค่าเดิม (ไม่ใช้ยอดวันนี้) ส่วนต่างจึงแก้เฉพาะที่นับผิด
    -- ยอดก่อนนับ = จำนวนที่นับ - ส่วนต่างที่ลงบัญชีไว้ (ใบที่นำเข้าอาจไม่มี previous หรือมีส่วนต่างไม่เท่ากับ จำนวน - previous):
    -- บรรทัดที่ไม่ได้แก้จำนวนจึงได้ส่วนต่างเท่าเดิมและยอดคงเหลือไม่ขยับ
    select coalesce(jsonb_object_agg(l.goods_id, l.prev), '{}'::jsonb) into v_prev
    from (select distinct on (x.goods_id) x.goods_id, coalesce(x.quantity - x.difference, x.previous_quantity) as prev from public.stk_document_lines x
          where x.document_id = v_id and coalesce(x.quantity - x.difference, x.previous_quantity) is not null order by x.goods_id, x.line_no, x.id) l;
    delete from public.stk_document_lines l where l.document_id = v_id;
    update public.stk_documents d set doc_no = case when v_no = '' then d.doc_no else v_no end, doc_date = v_date, store_id = v_store, dest_store_id = v_dest, partner_id = v_partner,
      is_paid = v_paid, note = v_note, revision = d.revision + 1, updated_at = now(), updated_by_name = v_by
    where d.id = v_id;
  end if;

  insert into public.stk_document_lines (document_id, line_no, goods_id, quantity, previous_quantity, difference)
  select v_id, x.o, x.g, x.q, case when v_type = 'count' then x.prev end, case when v_type = 'count' then x.q - x.prev end
  from (
    select y.o, (y.e ->> 'goodsId')::uuid as g, private.stk_qty(y.e -> 'quantity') as q,
           coalesce((v_prev ->> lower(y.e ->> 'goodsId'))::numeric,
                    (select b.quantity from public.stk_balances b where b.goods_id = (y.e ->> 'goodsId')::uuid and b.store_id = v_store), 0) as prev
    from jsonb_array_elements(v_lines) with ordinality y(e, o)
  ) x;

  v_balances := private.stk_sync(v_id, case when v_new then 'post' else 'edit' end, v_by);
  v_after := private.stk_document_brief(v_id);
  insert into public.stk_document_events (document_id, action, by_id, by_name, reason, changes)
  values (v_id, case when v_new then 'create' else 'edit' end, v_actor.id, v_by, v_reason,
          case when not v_new then jsonb_build_object('before', v_before, 'after', v_after) end);
  if not v_new and v_paid <> v_old.is_paid then
    insert into public.stk_document_events (document_id, action, by_id, by_name) values (v_id, case when v_paid then 'paid' else 'unpaid' end, v_actor.id, v_by);
  end if;
  perform private.stk_audit(v_actor, case when v_new then 'STK_DOCUMENT_CREATE' else 'STK_DOCUMENT_EDIT' end, 'stk_documents', v_id::text,
    jsonb_build_object('doc_no', v_after ->> 'docNo', 'doc_type', v_type, 'lines', jsonb_array_length(v_lines), 'reason', v_reason));
  return private.stk_document_result(v_id, v_balances);
end;
$$;

create function public.app_stk_post_draft(p_id uuid, p_revision integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_doc public.stk_documents%rowtype;
  v_balances jsonb;
begin
  perform private.lab_only_block();
  v_actor := private.stk_writer();
  v_doc := private.stk_lock_document(p_id, p_revision);
  if v_doc.status <> 'draft' then raise exception 'STK_NOT_DRAFT'; end if;
  if not exists (select 1 from public.stk_document_lines l where l.document_id = p_id) then perform private.stk_invalid('lines', 'count'); end if;
  update public.stk_documents d set status = 'posted', revision = d.revision + 1, updated_at = now(), updated_by_name = private.stk_name(v_actor) where d.id = p_id;
  v_balances := private.stk_sync(p_id, 'post', private.stk_name(v_actor));
  insert into public.stk_document_events (document_id, action, by_id, by_name) values (p_id, 'post', v_actor.id, private.stk_name(v_actor));
  perform private.stk_audit(v_actor, 'STK_DOCUMENT_POST', 'stk_documents', p_id::text, jsonb_build_object('doc_no', v_doc.doc_no));
  return private.stk_document_result(p_id, v_balances);
end;
$$;

create function public.app_stk_set_paid(p_id uuid, p_paid boolean, p_revision integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_doc public.stk_documents%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.stk_writer();
  v_doc := private.stk_lock_document(p_id, p_revision);
  if p_paid is null or v_doc.doc_type not in ('in', 'out') then perform private.stk_invalid('isPaid', 'not_allowed'); end if;
  if v_doc.is_paid <> p_paid then
    update public.stk_documents d set is_paid = p_paid, revision = d.revision + 1, updated_at = now(), updated_by_name = private.stk_name(v_actor) where d.id = p_id;
    insert into public.stk_document_events (document_id, action, by_id, by_name) values (p_id, case when p_paid then 'paid' else 'unpaid' end, v_actor.id, private.stk_name(v_actor));
    perform private.stk_audit(v_actor, 'STK_DOCUMENT_PAID', 'stk_documents', p_id::text, jsonb_build_object('doc_no', v_doc.doc_no, 'paid', p_paid));
  end if;
  return private.stk_document_result(p_id, '[]'::jsonb);
end;
$$;

create function public.app_stk_cancel_document(p_id uuid, p_revision integer, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_doc public.stk_documents%rowtype;
  v_reason text := nullif(btrim(left(coalesce(p_reason, ''), 500)), '');
  v_balances jsonb;
begin
  perform private.lab_only_block();
  v_actor := private.stk_writer();
  v_doc := private.stk_lock_document(p_id, p_revision);
  update public.stk_documents d set status = 'cancelled', revision = d.revision + 1, cancelled_at = now(), cancelled_by_name = private.stk_name(v_actor), cancel_reason = v_reason where d.id = p_id;
  v_balances := private.stk_sync(p_id, 'reverse', private.stk_name(v_actor));
  insert into public.stk_document_events (document_id, action, by_id, by_name, reason) values (p_id, 'cancel', v_actor.id, private.stk_name(v_actor), v_reason);
  perform private.stk_audit(v_actor, 'STK_DOCUMENT_CANCEL', 'stk_documents', p_id::text, jsonb_build_object('doc_no', v_doc.doc_no, 'doc_type', v_doc.doc_type, 'reason', v_reason));
  return private.stk_document_result(p_id, v_balances);
end;
$$;

-- 7. เขียนทะเบียน ------------------------------------------------------------------------------------------------------
-- สินค้า 1–2,000 รายการต่อครั้ง (ฟอร์มหน้าเว็บและนำเข้า Excel ใช้ทางเดียวกัน) · ช่องที่ไม่ส่งมาของสินค้าเดิมคงค่าเดิม
create function public.app_stk_save_goods(p_rows jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_by text;
  v_row jsonb;
  v_at integer := 0;
  v_old public.stk_goods%rowtype;
  v_new public.stk_goods%rowtype;
  v_ids jsonb := '[]'::jsonb;
  v_log jsonb := '[]'::jsonb;
  v_saved integer := 0;
  v_min numeric;
  v_item jsonb;
begin
  perform private.lab_only_block();
  v_actor := private.stk_writer();
  v_by := private.stk_name(v_actor);
  if jsonb_typeof(p_rows) is distinct from 'array' then perform private.stk_invalid('rows', 'required'); end if;
  if jsonb_array_length(p_rows) not between 1 and 2000 then perform private.stk_invalid('rows', 'count'); end if;
  for v_row in select value from jsonb_array_elements(p_rows) loop
    v_new := null;
    v_old := null;
    if jsonb_typeof(v_row) <> 'object' or private.stk_uuid(v_row ->> 'id') is null then perform private.stk_invalid('rows[' || v_at || '].id', 'required'); end if;
    select * into v_old from public.stk_goods g where g.id = private.stk_uuid(v_row ->> 'id') for update;
    if v_row ->> 'revision' is null then
      if v_old.id is not null then raise exception 'STK_STALE'; end if;
    else
      if v_old.id is null then raise exception 'STK_NOT_FOUND'; end if;
      if v_row ->> 'revision' <> v_old.revision::text then raise exception 'STK_STALE'; end if;
    end if;
    v_new.id := private.stk_uuid(v_row ->> 'id');
    v_new.name := case when v_row ? 'name' then private.stk_text(v_row -> 'name', 'rows[' || v_at || '].name', 200) else coalesce(v_old.name, '') end;
    if v_new.name = '' then perform private.stk_invalid('rows[' || v_at || '].name', 'required'); end if;
    v_new.sku := case when v_row ? 'sku' then private.stk_text(v_row -> 'sku', 'rows[' || v_at || '].sku', 60) else coalesce(v_old.sku, '') end;
    v_new.barcode := case when v_row ? 'barcode' then private.stk_text(v_row -> 'barcode', 'rows[' || v_at || '].barcode', 60) else coalesce(v_old.barcode, '') end;
    v_new.description := case when v_row ? 'description' then private.stk_text(v_row -> 'description', 'rows[' || v_at || '].description', 2000) else coalesce(v_old.description, '') end;
    v_new.unit := case when v_row ? 'unit' then private.stk_text(v_row -> 'unit', 'rows[' || v_at || '].unit', 40) else coalesce(v_old.unit, '') end;
    v_new.min_quantity := case when v_row ? 'minQuantity' then private.stk_qty(v_row -> 'minQuantity') else coalesce(v_old.min_quantity, 0) end;
    if v_new.min_quantity is null then perform private.stk_invalid('rows[' || v_at || '].minQuantity', 'value'); end if;
    v_new.is_active := private.stk_bool(v_row -> 'isActive', 'rows[' || v_at || '].isActive', coalesce(v_old.is_active, true));
    if v_old.is_active and not v_new.is_active and exists (select 1 from public.stk_balances b where b.goods_id = v_old.id and b.quantity <> 0) then
      raise exception 'STK_GOODS_HAS_STOCK' using detail = jsonb_build_object('goodsId', v_old.id)::text;
    end if;

    insert into public.stk_goods as g (id, name, sku, barcode, description, unit, min_quantity, is_active, created_by_name, updated_by_name)
    values (v_new.id, v_new.name, v_new.sku, v_new.barcode, v_new.description, v_new.unit, v_new.min_quantity, v_new.is_active, v_by, v_by)
    on conflict (id) do update set name = excluded.name, sku = excluded.sku, barcode = excluded.barcode, description = excluded.description, unit = excluded.unit,
      min_quantity = excluded.min_quantity, is_active = excluded.is_active, revision = g.revision + 1, updated_at = now(), updated_by_name = v_by;

    if v_row ? 'tagIds' then
      if jsonb_typeof(v_row -> 'tagIds') <> 'array'
         or exists (select 1 from jsonb_array_elements_text(v_row -> 'tagIds') t where not exists (select 1 from public.stk_tags k where k.id = private.stk_uuid(t))) then
        perform private.stk_invalid('rows[' || v_at || '].tagIds', 'not_found');
      end if;
      delete from public.stk_goods_tags t where t.goods_id = v_new.id;
      insert into public.stk_goods_tags (goods_id, tag_id) select distinct v_new.id, t::uuid from jsonb_array_elements_text(v_row -> 'tagIds') t;
    end if;
    if v_row ? 'storeMins' then
      if jsonb_typeof(v_row -> 'storeMins') <> 'array' then perform private.stk_invalid('rows[' || v_at || '].storeMins', 'type'); end if;
      for v_item in select value from jsonb_array_elements(v_row -> 'storeMins') loop
        v_min := private.stk_qty(v_item -> 'minQuantity');
        if v_min is null then perform private.stk_invalid('rows[' || v_at || '].storeMins', 'value'); end if;
        if not exists (select 1 from public.stk_stores s where s.id = private.stk_uuid(v_item ->> 'storeId')) then perform private.stk_invalid('rows[' || v_at || '].storeMins', 'not_found'); end if;
        insert into public.stk_balances (goods_id, store_id, min_quantity) values (v_new.id, (v_item ->> 'storeId')::uuid, v_min)
        on conflict (goods_id, store_id) do update set min_quantity = excluded.min_quantity;
      end loop;
    end if;
    -- ประวัติ: ค่าที่ส่งมาทั้งก้อน + ค่าเดิม (เก็บ 200 รายการแรกของชุด กันแถว audit ใหญ่เกิน)
    if v_at < 200 then
      v_log := v_log || jsonb_build_array(jsonb_build_object('id', v_new.id, 'after', v_row - 'id' - 'revision', 'before',
        case when v_old.id is not null then jsonb_build_object('name', v_old.name, 'sku', v_old.sku, 'barcode', v_old.barcode, 'description', v_old.description, 'unit', v_old.unit,
                                                               'minQuantity', v_old.min_quantity, 'isActive', v_old.is_active) end));
    end if;
    v_ids := v_ids || to_jsonb(v_new.id);
    v_saved := v_saved + 1;
    v_at := v_at + 1;
  end loop;
  perform private.stk_audit(v_actor, 'STK_GOODS_SAVE', 'stk_goods', case when v_saved = 1 then v_ids ->> 0 end, jsonb_build_object('saved', v_saved, 'goods', v_log));
  return jsonb_build_object('saved', v_saved, 'ids', v_ids, 'version', private.stk_bump());
end;
$$;

create function public.app_stk_save_partner(p_row jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_id uuid := private.stk_uuid(p_row ->> 'id');
  v_old public.stk_partners%rowtype;
  v_name text;
begin
  perform private.lab_only_block();
  v_actor := private.stk_writer();
  if v_id is null then perform private.stk_invalid('id', 'required'); end if;
  select * into v_old from public.stk_partners p where p.id = v_id;
  v_name := private.stk_text(p_row -> 'name', 'name', 200);
  if v_name = '' then perform private.stk_invalid('name', 'required'); end if;
  if coalesce(p_row ->> 'kind', '') not in ('supplier', 'customer') or (v_old.id is not null and v_old.kind <> p_row ->> 'kind') then perform private.stk_invalid('kind', 'value'); end if;
  insert into public.stk_partners (id, kind, name, phone, note, is_active)
  values (v_id, p_row ->> 'kind', v_name, private.stk_text(p_row -> 'phone', 'phone', 60), private.stk_text(p_row -> 'note', 'note', 1000), private.stk_bool(p_row -> 'isActive', 'isActive', true))
  on conflict (id) do update set name = excluded.name, phone = excluded.phone, note = excluded.note, is_active = excluded.is_active;
  perform private.stk_audit(v_actor, 'STK_PARTNER_SAVE', 'stk_partners', v_id::text, jsonb_build_object('before', case when v_old.id is not null then to_jsonb(v_old) end, 'after', p_row));
  return jsonb_build_object('id', v_id, 'version', private.stk_bump());
end;
$$;

create function public.app_stk_save_store(p_row jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_id uuid := private.stk_uuid(p_row ->> 'id');
  v_old public.stk_stores%rowtype;
  v_name text;
  v_active boolean;
begin
  perform private.lab_only_block();
  v_actor := private.stk_writer();
  if v_id is null then perform private.stk_invalid('id', 'required'); end if;
  select * into v_old from public.stk_stores s where s.id = v_id;
  v_name := private.stk_text(p_row -> 'name', 'name', 120);
  if v_name = '' then perform private.stk_invalid('name', 'required'); end if;
  v_active := private.stk_bool(p_row -> 'isActive', 'isActive', true);
  if not v_active and exists (select 1 from public.stk_balances b where b.store_id = v_id and b.quantity <> 0) then raise exception 'STK_GOODS_HAS_STOCK'; end if;
  insert into public.stk_stores (id, name, color, sort, is_active)
  values (v_id, v_name, private.stk_color(p_row -> 'color'), coalesce(v_old.sort, (select coalesce(max(s.sort), 0) + 1 from public.stk_stores s)), v_active)
  on conflict (id) do update set name = excluded.name, color = excluded.color, is_active = excluded.is_active;
  perform private.stk_audit(v_actor, 'STK_STORE_SAVE', 'stk_stores', v_id::text, jsonb_build_object('before', case when v_old.id is not null then to_jsonb(v_old) end, 'after', p_row));
  return jsonb_build_object('id', v_id, 'version', private.stk_bump());
end;
$$;

create function public.app_stk_save_tag(p_row jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_id uuid := private.stk_uuid(p_row ->> 'id');
  v_old public.stk_tags%rowtype;
  v_name text;
begin
  perform private.lab_only_block();
  v_actor := private.stk_writer();
  if v_id is null then perform private.stk_invalid('id', 'required'); end if;
  select * into v_old from public.stk_tags t where t.id = v_id;
  v_name := private.stk_text(p_row -> 'name', 'name', 120);
  if v_name = '' then perform private.stk_invalid('name', 'required'); end if;
  insert into public.stk_tags (id, name, color, is_active) values (v_id, v_name, private.stk_color(p_row -> 'color'), private.stk_bool(p_row -> 'isActive', 'isActive', true))
  on conflict (id) do update set name = excluded.name, color = excluded.color, is_active = excluded.is_active;
  perform private.stk_audit(v_actor, 'STK_TAG_SAVE', 'stk_tags', v_id::text, jsonb_build_object('before', case when v_old.id is not null then to_jsonb(v_old) end, 'after', p_row));
  return jsonb_build_object('id', v_id, 'version', private.stk_bump());
end;
$$;

-- 8. รูปสินค้า ---------------------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('stk-test-files', 'stk-test-files', false, 5242880, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- ชื่อไฟล์ต้องเป็น <uuid สินค้า>/<uuid รูป>.jpg หรือ _t.jpg (รูปเล็ก)
create function private.stk_file_goods(p_name text)
returns uuid language sql immutable set search_path = ''
as $$ select case when p_name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(_t)?\.jpg$' then split_part(p_name, '/', 1)::uuid end $$;
create function private.stk_storage_can(p_name text, p_action text)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
begin
  if auth.uid() is null or private.is_lab_only_caller() then return false; end if;
  v_actor := private.sandbox_persona();
  if v_actor.id is null then return false; end if;
  if p_action = 'read' then return private.stk_can_read(v_actor); end if;
  if not private.stk_can_write(v_actor) then return false; end if;
  if p_action = 'upload' then return exists (select 1 from public.stk_goods g where g.id = private.stk_file_goods(p_name)); end if;
  -- ลบได้เฉพาะไฟล์ที่ไม่มีรูปไหนอ้างแล้ว
  return p_action = 'delete' and not exists (select 1 from public.stk_goods_photos p where p_name in (p.storage_path, p.thumb_path));
end;
$$;
create policy stk_test_files_read on storage.objects for select to authenticated
using (bucket_id = 'stk-test-files' and private.stk_storage_can(name, 'read'));
create policy stk_test_files_upload on storage.objects for insert to authenticated
with check (bucket_id = 'stk-test-files' and owner_id = (select auth.uid())::text and private.stk_storage_can(name, 'upload'));
create policy stk_test_files_delete on storage.objects for delete to authenticated
using (bucket_id = 'stk-test-files' and private.stk_storage_can(name, 'delete'));

create function public.app_stk_photo_add(p_id uuid, p_goods_id uuid, p_path text, p_thumb_path text, p_is_main boolean, p_content_hash text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_existing uuid;
begin
  perform private.lab_only_block();
  v_actor := private.stk_writer();
  if p_id is null or not exists (select 1 from public.stk_goods g where g.id = p_goods_id) then raise exception 'STK_NOT_FOUND'; end if;
  if coalesce(p_content_hash, '') !~ '^[0-9a-f]{64}$' then perform private.stk_invalid('contentHash', 'format'); end if;
  select p.id into v_existing from public.stk_goods_photos p where p.goods_id = p_goods_id and p.content_hash = p_content_hash;
  if v_existing is not null then return jsonb_build_object('id', v_existing, 'duplicate', true); end if;
  if p_path is distinct from p_goods_id || '/' || p_id || '.jpg' or p_thumb_path is distinct from p_goods_id || '/' || p_id || '_t.jpg' then perform private.stk_invalid('path', 'format'); end if;
  if (select count(*) from storage.objects o where o.bucket_id = 'stk-test-files' and o.name in (p_path, p_thumb_path)) <> 2 then perform private.stk_invalid('path', 'not_uploaded'); end if;
  if (select count(*) from public.stk_goods_photos p where p.goods_id = p_goods_id) >= 30 then perform private.stk_invalid('photos', 'count'); end if;
  if p_is_main then update public.stk_goods_photos p set is_main = false where p.goods_id = p_goods_id and p.is_main; end if;
  insert into public.stk_goods_photos (id, goods_id, storage_path, thumb_path, content_hash, is_main, sort, created_by_name)
  values (p_id, p_goods_id, p_path, p_thumb_path, p_content_hash,
          coalesce(p_is_main, false) or not exists (select 1 from public.stk_goods_photos p where p.goods_id = p_goods_id and p.is_main),
          (select coalesce(max(p.sort), 0) + 1 from public.stk_goods_photos p where p.goods_id = p_goods_id), private.stk_name(v_actor));
  perform private.stk_audit(v_actor, 'STK_PHOTO_ADD', 'stk_goods', p_goods_id::text, jsonb_build_object('photo_id', p_id));
  perform private.stk_bump();
  return jsonb_build_object('id', p_id, 'duplicate', false);
end;
$$;
create function public.app_stk_photo_update(p_id uuid, p_is_main boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_goods uuid;
begin
  perform private.lab_only_block();
  v_actor := private.stk_writer();
  select p.goods_id into v_goods from public.stk_goods_photos p where p.id = p_id;
  if v_goods is null then raise exception 'STK_NOT_FOUND'; end if;
  if p_is_main is not true then perform private.stk_invalid('isMain', 'value'); end if;
  update public.stk_goods_photos p set is_main = (p.id = p_id) where p.goods_id = v_goods;
  perform private.stk_audit(v_actor, 'STK_PHOTO_MAIN', 'stk_goods', v_goods::text, jsonb_build_object('photo_id', p_id));
  return jsonb_build_object('id', p_id, 'version', private.stk_bump());
end;
$$;
create function public.app_stk_photo_remove(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_photo public.stk_goods_photos%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.stk_writer();
  delete from public.stk_goods_photos p where p.id = p_id returning * into v_photo;
  if v_photo.id is null then raise exception 'STK_NOT_FOUND'; end if;
  if v_photo.is_main then
    update public.stk_goods_photos p set is_main = true
    where p.id = (select x.id from public.stk_goods_photos x where x.goods_id = v_photo.goods_id order by x.sort, x.id limit 1);
  end if;
  perform private.stk_audit(v_actor, 'STK_PHOTO_REMOVE', 'stk_goods', v_photo.goods_id::text, jsonb_build_object('photo_id', p_id));
  return jsonb_build_object('paths', jsonb_build_array(v_photo.storage_path, v_photo.thumb_path), 'version', private.stk_bump());
end;
$$;

-- 9. นำเข้าจากไฟล์สำรอง StoDo (admin ตัวจริงในโหมดทดสอบ ที่ทำหน้าที่เป็นผู้บันทึก) --------------------------------------------------
-- แทนที่ข้อมูลทั้งโมดูลด้วยไฟล์ใหม่ใน transaction เดียว · id คิดจาก cloud_id จึงคงเดิมทุกครั้ง รูปและป้ายที่พิมพ์แล้วใช้ต่อได้
create function public.app_stk_import_stodo(p_payload jsonb, p_replace boolean default false)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_p jsonb := coalesce(p_payload, '{}'::jsonb);
  v_key text;
  v_date date := private.stk_date(p_payload ->> 'backupDate');
  v_file text;
  v_docs integer;
  v_goods integer;
  v_others integer;
  v_totals jsonb;
  v_diff jsonb;
  v_adjust jsonb;
  v_result jsonb;
  v_files jsonb;
begin
  perform private.lab_only_block();
  perform private.sandbox_admin();
  v_actor := private.stk_writer();
  if v_date is null then perform private.stk_invalid('backupDate', 'format'); end if;
  v_file := private.stk_text(v_p -> 'fileName', 'fileName', 200);
  if jsonb_typeof(v_p -> 'expected') is distinct from 'object' then perform private.stk_invalid('expected', 'required'); end if;
  foreach v_key in array array['stores', 'tags', 'partners', 'goods', 'goodsTags', 'stock', 'documents', 'lines'] loop
    if jsonb_typeof(v_p -> v_key) is distinct from 'array' then perform private.stk_invalid(v_key, 'required'); end if;
    if jsonb_array_length(v_p -> v_key) > 200000 then perform private.stk_invalid(v_key, 'count'); end if;
  end loop;

  select count(*) into v_docs from public.stk_documents d where d.source = 'app' or d.revision > 1;
  select count(*) into v_goods from public.stk_goods g where g.source_id is null or g.revision > 1;
  -- คลัง แท็ก ผู้ขาย/ลูกค้าที่เพิ่มในโมดูลนี้ (ไม่มีในไฟล์) จะถูกลบเช่นกัน จึงต้องถามก่อน
  v_others := (select count(*) from public.stk_stores s where s.source_id is null) + (select count(*) from public.stk_tags t where t.source_id is null)
            + (select count(*) from public.stk_partners p where p.source_id is null);
  if (v_docs > 0 or v_goods > 0 or v_others > 0) and not coalesce(p_replace, false) then
    raise exception 'STK_IMPORT_HAS_LOCAL' using detail = jsonb_build_object('documents', v_docs, 'goods', v_goods, 'others', v_others)::text;
  end if;

  delete from public.stk_moves where is_test;
  delete from public.stk_document_events where is_test;
  delete from public.stk_document_lines where is_test;
  delete from public.stk_documents where is_test;
  delete from public.stk_balances where is_test;
  delete from public.stk_goods_tags where is_test;

  -- รูปของสินค้าที่ไม่มีในไฟล์ใหม่จะหายไปพร้อมสินค้า: คืน path ให้หน้าเว็บลบไฟล์
  select coalesce(jsonb_agg(f), '[]'::jsonb) into v_files
  from public.stk_goods_photos p cross join lateral unnest(array[p.storage_path, p.thumb_path]) f
  where not exists (select 1 from jsonb_array_elements(v_p -> 'goods') e where private.stk_source_uuid('goods', e ->> 0) = p.goods_id);

  delete from public.stk_partners t where not exists (select 1 from jsonb_array_elements(v_p -> 'partners') e where private.stk_source_uuid('partner', e ->> 0) = t.id);
  delete from public.stk_tags t where not exists (select 1 from jsonb_array_elements(v_p -> 'tags') e where private.stk_source_uuid('tag', e ->> 0) = t.id);
  delete from public.stk_stores t where not exists (select 1 from jsonb_array_elements(v_p -> 'stores') e where private.stk_source_uuid('store', e ->> 0) = t.id);
  create temp table stk_import_goods on commit drop as
    select private.stk_source_uuid('goods', e ->> 0) as id, e, o from jsonb_array_elements(v_p -> 'goods') with ordinality x(e, o);
  delete from public.stk_goods t where not exists (select 1 from pg_temp.stk_import_goods e where e.id = t.id);

  insert into public.stk_stores as t (id, source_id, source_no, name, color, sort)
  select private.stk_source_uuid('store', e ->> 0), e ->> 0, e ->> 1, private.stk_text(e -> 2, 'stores.name', 120), private.stk_color(e -> 3), o
  from jsonb_array_elements(v_p -> 'stores') with ordinality x(e, o)
  on conflict (id) do update set source_no = excluded.source_no, name = excluded.name, color = excluded.color, sort = excluded.sort, is_active = true;
  insert into public.stk_tags (id, source_id, name, color)
  select private.stk_source_uuid('tag', e ->> 0), e ->> 0, private.stk_text(e -> 1, 'tags.name', 120), private.stk_color(e -> 2) from jsonb_array_elements(v_p -> 'tags') e
  on conflict (id) do update set name = excluded.name, color = excluded.color, is_active = true;
  insert into public.stk_partners (id, source_id, kind, name, phone, note)
  select private.stk_source_uuid('partner', e ->> 0), e ->> 0, e ->> 1, private.stk_text(e -> 2, 'partners.name', 200), private.stk_text(e -> 3, 'partners.phone', 60), private.stk_text(e -> 4, 'partners.note', 1000)
  from jsonb_array_elements(v_p -> 'partners') e
  on conflict (id) do update set kind = excluded.kind, name = excluded.name, phone = excluded.phone, note = excluded.note, is_active = true;
  insert into public.stk_goods (id, source_id, source_no, name, sku, barcode, description, unit, min_quantity, created_by_name, updated_by_name)
  select i.id, i.e ->> 0, i.e ->> 1, private.stk_text(i.e -> 2, 'goods.name', 200), private.stk_text(i.e -> 3, 'goods.sku', 60), private.stk_text(i.e -> 4, 'goods.barcode', 60),
         private.stk_text(i.e -> 5, 'goods.description', 2000), private.stk_text(i.e -> 6, 'goods.unit', 40), private.stk_qty(i.e -> 7), 'StoDo', 'StoDo'
  from pg_temp.stk_import_goods i
  on conflict (id) do update set source_no = excluded.source_no, name = excluded.name, sku = excluded.sku, barcode = excluded.barcode, description = excluded.description,
    unit = excluded.unit, min_quantity = excluded.min_quantity, is_active = true, revision = 1, updated_at = now(), updated_by_name = 'StoDo';
  insert into public.stk_goods_tags (goods_id, tag_id)
  select distinct private.stk_source_uuid('goods', e ->> 0), private.stk_source_uuid('tag', e ->> 1) from jsonb_array_elements(v_p -> 'goodsTags') e;

  insert into public.stk_documents (id, source, source_id, doc_type, doc_no, doc_date, store_id, dest_store_id, partner_id, status, is_paid, note, created_at, created_by_name)
  select private.stk_source_uuid('document', e ->> 0), 'import', e ->> 0, e ->> 1, left(coalesce(nullif(btrim(e ->> 2), ''), '-'), 60), private.stk_date(e ->> 3),
         private.stk_source_uuid('store', e ->> 4), private.stk_source_uuid('store', e ->> 5), private.stk_source_uuid('partner', e ->> 6),
         case when (e ->> 8)::boolean then 'draft' else 'posted' end, (e ->> 7)::boolean, left(coalesce(e ->> 9, ''), 1000), to_timestamp((e ->> 10)::numeric / 1000), 'StoDo'
  from jsonb_array_elements(v_p -> 'documents') e;
  insert into public.stk_document_lines (id, document_id, line_no, goods_id, quantity, previous_quantity, difference)
  select private.stk_source_uuid('line', e ->> 0), private.stk_source_uuid('document', e ->> 1), (e ->> 2)::integer, private.stk_source_uuid('goods', e ->> 3),
         private.stk_qty(e -> 4), (e ->> 5)::numeric, (e ->> 6)::numeric
  from jsonb_array_elements(v_p -> 'lines') e;
  insert into public.stk_document_events (document_id, action, at, by_id, by_name) select d.id, 'import', now(), v_actor.id, private.stk_name(v_actor) from public.stk_documents d;

  insert into public.stk_moves (document_id, goods_id, store_id, bucket, kind, quantity, balance, doc_date, at, by_name)
  select x.document_id, x.goods_id, x.store_id, x.bucket, 'post', x.quantity, sum(x.quantity) over (partition by x.goods_id, x.store_id order by x.created_at, x.document_id, x.bucket), x.doc_date, x.created_at, 'StoDo'
  from (select f.*, d.created_at from private.stk_effects(null) f join public.stk_documents d on d.id = f.document_id) x
  order by x.created_at, x.document_id, x.goods_id, x.bucket;

  -- ยอดของ StoDo เป็นหลัก: ส่วนที่ต่างจากการไล่เอกสารลงเป็นใบปรับยอดหนึ่งใบต่อคลัง
  insert into public.stk_balances (goods_id, store_id, quantity, min_quantity)
  select private.stk_source_uuid('goods', e ->> 0), private.stk_source_uuid('store', e ->> 1), (e ->> 2)::numeric, private.stk_qty(e -> 3) from jsonb_array_elements(v_p -> 'stock') e;
  create temp table stk_import_adjust on commit drop as
    select coalesce(b.goods_id, r.goods_id) as goods_id, coalesce(b.store_id, r.store_id) as store_id, coalesce(r.q, 0) as replayed, coalesce(b.quantity, 0) as target
    from public.stk_balances b
    full join (select m.goods_id, m.store_id, sum(m.quantity) as q from public.stk_moves m group by 1, 2) r on r.goods_id = b.goods_id and r.store_id = b.store_id
    where coalesce(r.q, 0) <> coalesce(b.quantity, 0);
  insert into public.stk_documents (id, source, doc_type, doc_no, doc_date, store_id, status, is_paid, note, created_by, created_by_name)
  select md5('stodo:adjust:' || a.store_id)::uuid, 'import', 'adjust', 'STODO-ADJ-' || row_number() over (order by s.sort), v_date, a.store_id, 'posted', true,
         'ส่วนต่างระหว่างยอดคงเหลือใน StoDo กับผลรวมเอกสารที่นำเข้า', v_actor.id, private.stk_name(v_actor)
  from (select distinct store_id from pg_temp.stk_import_adjust) a join public.stk_stores s on s.id = a.store_id;
  insert into public.stk_document_lines (document_id, line_no, goods_id, quantity, previous_quantity, difference)
  select md5('stodo:adjust:' || a.store_id)::uuid, row_number() over (partition by a.store_id order by a.goods_id), a.goods_id, a.target, a.replayed, a.target - a.replayed from pg_temp.stk_import_adjust a;
  insert into public.stk_moves (document_id, goods_id, store_id, bucket, kind, quantity, balance, doc_date, by_name)
  select md5('stodo:adjust:' || a.store_id)::uuid, a.goods_id, a.store_id, 'count', 'post', a.target - a.replayed, a.target, v_date, private.stk_name(v_actor) from pg_temp.stk_import_adjust a;
  insert into public.stk_document_events (document_id, action, by_id, by_name) select d.id, 'import', v_actor.id, private.stk_name(v_actor) from public.stk_documents d where d.doc_type = 'adjust';
  select jsonb_build_object('rows', count(*), 'net', coalesce(sum(a.target - a.replayed), 0), 'documents', count(distinct a.store_id)) into v_adjust from pg_temp.stk_import_adjust a;

  -- นับจากที่เก็บจริง แล้วเทียบกับที่ไฟล์มี: ต่างแม้ตัวเดียว = ยกเลิกทั้งการนำเข้า
  select jsonb_build_object(
    'goods', (select count(*) from public.stk_goods), 'stores', (select count(*) from public.stk_stores), 'partners', (select count(*) from public.stk_partners), 'tags', (select count(*) from public.stk_tags),
    'documents', count(*), 'incoming', count(*) filter (where d.doc_type = 'in'), 'outgoing', count(*) filter (where d.doc_type = 'out'),
    'counts', count(*) filter (where d.doc_type = 'count'), 'transfers', count(*) filter (where d.doc_type = 'transfer'), 'drafts', count(*) filter (where d.status = 'draft'),
    'lines', (select count(*) from public.stk_document_lines l join public.stk_documents x on x.id = l.document_id where x.doc_type <> 'adjust'),
    'stockRows', (select count(*) from public.stk_balances), 'totalQuantity', (select coalesce(sum(b.quantity), 0) from public.stk_balances b),
    'negative', (select count(*) from public.stk_balances b where b.quantity < 0))
  into v_totals from public.stk_documents d where d.doc_type <> 'adjust';
  select jsonb_object_agg(k.key, jsonb_build_object('expected', v_p -> 'expected' -> k.key, 'stored', k.value)) into v_diff
  from jsonb_each(v_totals) k where (v_p -> 'expected' ->> k.key)::numeric is distinct from (k.value #>> '{}')::numeric;
  if v_diff is not null then raise exception 'STK_IMPORT_MISMATCH' using detail = jsonb_build_object('diff', v_diff)::text; end if;
  if exists (select 1 from public.stk_balances b full join (select m.goods_id, m.store_id, sum(m.quantity) as q from public.stk_moves m group by 1, 2) r
             on r.goods_id = b.goods_id and r.store_id = b.store_id where coalesce(b.quantity, 0) <> coalesce(r.q, 0)) then
    raise exception 'STK_IMPORT_MISMATCH' using detail = '{"diff":{"moves":"balance"}}';
  end if;

  v_result := jsonb_build_object('totals', v_totals, 'adjustments', v_adjust, 'negative', v_totals -> 'negative', 'removedFiles', v_files,
    'duplicates', jsonb_build_object(
      'names', (select count(*) from (select 1 from public.stk_goods g group by lower(btrim(g.name)) having count(*) > 1) x),
      'barcodeGroups', (select count(*) from (select 1 from public.stk_goods g where g.barcode <> '' group by g.barcode having count(*) > 1) x),
      'barcodeGoods', (select coalesce(sum(x.n), 0) from (select count(*) as n from public.stk_goods g where g.barcode <> '' group by g.barcode having count(*) > 1) x)));
  update public.stk_state set last_import = jsonb_build_object('at', now(), 'by', private.stk_name(v_actor), 'fileName', v_file, 'backupDate', v_date, 'totals', v_totals, 'adjustments', v_adjust) where is_test;
  perform private.stk_audit(v_actor, 'STK_IMPORT_STODO', 'stk_state', null,
    jsonb_build_object('backup_date', v_date, 'totals', v_totals, 'adjustments', v_adjust, 'replaced_local', jsonb_build_object('documents', v_docs, 'goods', v_goods)));
  drop table pg_temp.stk_import_goods;
  drop table pg_temp.stk_import_adjust;
  return v_result || jsonb_build_object('version', private.stk_bump());
end;
$$;

create function public.app_sandbox_purge_stk()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_table text;
  v_n integer;
  v_deleted integer := 0;
  v_files jsonb;
begin
  perform private.lab_only_block();
  perform private.sandbox_admin();
  v_actor := private.stk_writer(); -- ต้องทำหน้าที่เป็นผู้บันทึก เพราะหน้าเว็บต้องลบไฟล์รูปต่อด้วยสิทธิ์เดียวกัน
  foreach v_table in array array['stk_moves', 'stk_document_events', 'stk_document_lines', 'stk_documents', 'stk_balances', 'stk_goods_photos', 'stk_goods_tags', 'stk_goods', 'stk_partners', 'stk_tags', 'stk_stores'] loop
    execute format('delete from public.%I where is_test', v_table);
    get diagnostics v_n = row_count;
    v_deleted := v_deleted + v_n;
  end loop;
  update public.stk_state set last_import = null, counters = '{}'::jsonb where is_test;
  perform private.stk_bump();
  select coalesce(jsonb_agg(o.name order by o.name), '[]'::jsonb) into v_files from storage.objects o where o.bucket_id = 'stk-test-files';
  perform private.stk_audit(v_actor, 'STK_SANDBOX_PURGE', 'stk_state', null, jsonb_build_object('deleted', v_deleted, 'files_to_remove', jsonb_array_length(v_files)));
  return jsonb_build_object('deleted', v_deleted, 'files', v_files);
end;
$$;

-- 10. สิทธิ์เรียกฟังก์ชัน ------------------------------------------------------------------------------------------------
do $$
declare
  v_fn record;
begin
  for v_fn in
    select p.oid::regprocedure::text as sig, n.nspname, p.proname
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'private' and p.proname like 'stk\_%') or (n.nspname = 'public' and (p.proname like 'app\_stk\_%' or p.proname = 'app_sandbox_purge_stk'))
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn.sig);
    -- policy ของ Storage เรียก stk_storage_can ด้วยสิทธิ์ผู้ใช้
    if v_fn.nspname = 'public' or v_fn.proname = 'stk_storage_can' then
      execute format('grant execute on function %s to authenticated', v_fn.sig);
    end if;
  end loop;
end $$;
