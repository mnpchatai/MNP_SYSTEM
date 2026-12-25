-- ============================================================================
-- RubberFlow (RB) โหมดทดสอบ: ใบมาตรฐานการผลิตต่อรหัสยาง + สี (docs/specs/rubberflow-standards.md เจ้าของยืนยัน 2026-12-25)
--
-- ทำไม
--   ค่ามาตรฐานของแต่ละสินค้า (รอบเครื่อง หน้าแปลน ขนาดยางดิบ ตู้อบ HCM 4 ตู้) อยู่ในใบกระดาษ SD01-RB-03 ระบบมีแค่สเปกการอบแบบค่าเดียวต่อวิธี
--   ยังเป็นโหมดทดสอบเท่านั้น: ไม่แตะ private.bom_real_open() REAL_STAFF_OPEN rf_actor() rf_reader() · ไม่เขียนล็อตเดิมใหม่ ไม่มี backfill
--   ไฟล์นี้ไม่มีค่าจากใบจริง การนำเข้าใบเดิมเป็นงานแยกที่ขออนุมัติอีกครั้ง
--
-- กติกา
--   ใบ (rf_standards) = รหัสยางไม่รวมสี + สี + ลูกค้า (ว่าง = ทั่วไป) · draft → approved → retired · มี approved ได้ครั้งละหนึ่งใบ (unique index)
--     แก้ได้เฉพาะ draft · แก้ใบที่ใช้งาน = ร่าง Rev. ใหม่ ใบเดิมใช้ต่อจนกว่าร่างจะอนุมัติ แล้วเป็น retired ในคำสั่งเดียวกัน · Rev. เซิร์ฟเวอร์ให้เอง
--     อนุมัติได้เมื่อข้อมูลครบ รหัสมีใน BOM และไม่มีปัญหาจากการนำเข้าเหลือ (private.rf_std_gaps) · อนุมัติหลายใบ: ใบเดียวผิด = ไม่เขียนทั้งชุด
--   ค่าเผื่อ: ของใบ → ค่ากลางของแผนก (rf_standard_tols) → ไม่มี = บันทึกได้ ไม่กัก · อุณหภูมิตู้อบไม่มีค่ากลาง · ใบที่ให้เป็นช่วงใช้ช่วงนั้น
--   ใบของใบสั่งผลิต (private.rf_lot_std): ใบของลูกค้ารายนั้นก่อนใบทั่วไป · รหัสระบุสีต้องตรงสี · เหลือหลายสี = ผู้บันทึกเลือก จำไว้ที่ rf_orders.std_color
--   ล็อตฉีดและอบใหม่เก็บ params.std (หรือ steps[].std) = {id, rev, spec} หรือ null (ไม่มีใบ: กรอกเอง ไม่กัก) · แก้ใบหรือค่ากลางภายหลังไม่เปลี่ยนล็อต
--     ฉีด: รอบเครื่องและขนาดยางดิบที่ใบมีบังคับ · ขนาดกักเมื่อมีค่าเผื่อ รอบเครื่องไม่กัก
--     Oven: อุณหภูมิ เวลา · HCM: 4 ตู้ อุณหภูมิ (กักรายตู้) + ความเร็วสายพาน (ไม่กัก) ไม่มีเวลาและความดันอีก
--     เส้นทางอบมาจากใบ: ใบมีค่า HCM = Oven ต่อด้วย HCM · ไม่มี = Oven · ยังไม่มีใบ = ผู้บันทึกเลือก Oven / HCM / Oven ต่อด้วย HCM
--   ล็อตที่ไม่มีคีย์ std (บันทึกก่อนไฟล์นี้) อ่านและแก้ด้วยกติกาเดิมทุกข้อ (rf_cure_specs · สเปกขนาดฉีดของสูตร)
--   สิทธิ์: ร่าง = private.rf_is_rb หรือ private.bom_can_edit · ค่าเผื่อ = หัวหน้า RB หรือหัวหน้า QA · อนุมัติ = หัวหน้า RB · อ่าน = ทุกคนที่เปิด RubberFlow ได้
--   สูตรยังรับ extrusionSpec เดิม (private.rf_save_recipes ไม่เปลี่ยน) แต่ล็อตใหม่ไม่อ่าน
--
-- ตาราง: ใหม่ public.rf_standards · public.rf_standard_tols (RLS ปิด ไม่มี grant ให้ client อยู่ในชุดล้างข้อมูลทดสอบ) · คอลัมน์ใหม่ public.rf_orders.std_color
--
-- นิยามที่ replace (ลายเซ็นเดิม คง owner / grant เดิม · ทุกตัวเริ่มจากนิยามล่าสุดบน main 099b1884
--   · md5 ของ pg_get_functiondef ก่อนแก้ วัดบนฐาน local ที่ apply migration ครบถึง 20270309010000 ขึ้นบรรทัดแบบ LF):
--   - private.sandbox_unguarded_tables()  จาก 20270308010000 (แทรกชื่อตารางในนิยามที่ใช้อยู่)  a4717faa060371200528abf7d0e84210
--   - public.app_sandbox_purge_rf()  จาก 20270308010000 (แทรกชื่อตารางในนิยามที่ใช้อยู่)  17b5154d5cc699ff21e5923f42833632
--   - private.rf_cure_step(text, jsonb, jsonb, text)  จาก 20270309010000  f7fc6728f7cc4c671a08c94e2b682bea
--   - private.rf_lot_values(text, jsonb, numeric, numeric, numeric, public.rf_requisitions, public.rf_orders, boolean)  จาก 20270309010000  fd8918559ac29d72bbf9b0ff01d332e9
--   - private.rf_add_step(text, public.rf_lots, jsonb, bigint, bigint)  จาก 20270309010000  ced4bea95c5056de87af28c268b15d6f
--   - private.rf_save_lots(public.employees, text, boolean, boolean, text, jsonb, bigint, bigint)  จาก 20270309010000  8d757170cfac9f4cf5d904aafde695db
--   - private.rf_correct_lot(public.employees, text, text, jsonb, bigint, bigint)  จาก 20270309010000  e83ad3c1be332eee1702bdfaaafdf701
--   - private.rf_records(bigint)  จาก 20270309010000  7dc0944aed4d00758a6acc2f2eb6c891
--   - private.rf_delta(bigint)  จาก 20270308010000  2c67af9f18a9ae9ae9b0c409d5db65ba
--   - private.rf_client_actions()  จาก 20270308010000  840faf63392cffdc389e6a3b87e652ec
--   - public.app_rf_save(jsonb, bigint, text, jsonb, text)  จาก 20270308010000  be9a88a7d978a4a750dd62d9c7149aaa
--   เลิกใช้ (drop): private.rf_save_cure_specs(uuid, jsonb, bigint, bigint)  a4d34e16affd8f5d6c0d3968e1d9d033 · private.rf_parse_cure(jsonb)  e6e5d133cccb9958a9bb88ca5b16f749
--   ใหม่ (security definer · search_path = '' · revoke all from public, anon, authenticated):
--     private.rf_std_key · rf_std_code · rf_std_pairs · rf_std_no_tol · rf_std_pair · rf_std_spec · rf_pair_out · rf_std_usable · rf_lot_std · rf_cabinet_changes
--     private.rf_std_node · rf_std_list · rf_std_num · rf_std_read_pair · rf_std_texts · rf_parse_standard · rf_std_gaps · rf_save_standard · rf_approve_standards · rf_save_standard_tols
--
-- ลำดับ deploy (AGENTS.md "Deployment order"): apply ไฟล์นี้ที่ production (ด้วยการอนุมัติของผู้ใช้สำหรับไฟล์นี้) ก่อน แล้ว merge Pilot ทันที
--   ก่อน apply เทียบ md5(pg_get_functiondef(oid)) ของฟังก์ชันข้างบนกับ production แล้ว apply "ไฟล์ที่อยู่บน branch" ตรง ๆ
--   Pilot เก่า + ฐานข้อมูลใหม่: ยังไม่มีใบอนุมัติ = บันทึกฉีดและ Oven ได้ (ไม่กัก) · บันทึก HCM และสเปกการอบไม่ได้จนกว่าจะโหลดหน้าใหม่ (โหมดทดสอบเท่านั้น)
--   Pilot ใหม่ + ฐานข้อมูลเก่า: ไม่มีรายการใบ บันทึกใบและ HCM 4 ตู้ไม่ได้ -> ห้าม merge ก่อน apply
--
-- Rollback (ข้อมูลทดสอบเท่านั้น) ลำดับสำคัญ:
--   1) ทำให้ครบขั้นหรือยกเลิกล็อตอบที่ in_progress และมี steps[].std (นิยามเดิมต่อ HCM แบบ 4 ตู้ไม่ได้)
--   2) สร้าง private.rf_parse_cure และ private.rf_save_cure_specs กลับ แล้ว create or replace ฟังก์ชันข้างบนด้วยนิยามต้นทาง (ลายเซ็นเดิม สิทธิ์เดิมคงอยู่)
--   3) drop function ใหม่ข้างบน · drop table public.rf_standards, public.rf_standard_tols · alter table public.rf_orders drop column std_color
--   ล็อตที่มี params.std ยังอ่านได้กับนิยามเดิม แต่ล็อต HCM 4 ตู้แก้ไม่ได้ (นิยามเดิมต้องมีอุณหภูมิ เวลา ความดัน) และใบมาตรฐานที่บันทึกไว้หายไปพร้อมตาราง
-- ============================================================================

-- 0. ตรวจฐานที่ migration นี้ต่อยอด ---------------------------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('private.rf_cure_step(text,jsonb,jsonb,text)') is null
     or to_regprocedure('private.rf_add_step(text,public.rf_lots,jsonb,bigint,bigint)') is null then
    raise exception 'ไม่พบ private.rf_cure_step / rf_add_step กรุณา apply 20270309010000_rf_floor_steps.sql ก่อน';
  end if;
  if to_regclass('public.rf_cure_specs') is null then
    raise exception 'ไม่พบ public.rf_cure_specs กรุณา apply 20270308010000_rf_cure_specs_extra_requisitions.sql ก่อน';
  end if;
end $$;

-- 1. ตาราง (แยกโหมดด้วย is_test) ----------------------------------------------------------------------------------------------------
create table public.rf_standards (
  id uuid primary key default gen_random_uuid(),
  is_test boolean not null default false,
  changed_version bigint not null default 0 check (changed_version >= 0),
  std_no text not null check (std_no ~ '^STD-[A-Za-z0-9._-]{1,50}$'),
  -- รหัสยางไม่รวมสี (private.rf_std_code) · ไม่ผูก FK: ใบที่นำเข้าอาจยังไม่มีรหัสใน BOM (อนุมัติไม่ได้จนกว่าจะมี)
  item_code text not null check (char_length(item_code) between 1 and 60),
  color text not null default '' check (char_length(color) <= 40),
  customer text not null default '' check (char_length(customer) <= 120),
  -- ชื่อที่ใช้เทียบ (นิพจน์เดียวกับ private.rf_std_key)
  color_key text generated always as (lower(btrim(regexp_replace(color, '\s+', ' ', 'g')))) stored,
  customer_key text generated always as (lower(btrim(regexp_replace(customer, '\s+', ' ', 'g')))) stored,
  rev integer not null check (rev between 1 and 9999),
  status text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  content jsonb not null default '{}'::jsonb check (jsonb_typeof(content) = 'object'),
  issues jsonb not null default '[]'::jsonb check (jsonb_typeof(issues) = 'array' and jsonb_array_length(issues) <= 50),
  source text not null default '' check (char_length(source) <= 200),
  created_by uuid references public.employees(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references public.employees(id) on delete set null,
  updated_at timestamptz not null default now(),
  approved_by uuid references public.employees(id) on delete set null,
  approved_at timestamptz,
  retired_at timestamptz,
  -- retired ที่ไม่มี approved_at = ร่างซ้ำที่ไม่ถูกเลือก (private.rf_approve_standards)
  constraint rf_standards_status_times_check check (
    (status = 'retired') = (retired_at is not null) and (status <> 'draft' or approved_at is null) and (status <> 'approved' or approved_at is not null)),
  unique (id, is_test),
  unique (std_no, is_test),
  unique (is_test, item_code, color_key, customer_key, rev)
);
create unique index rf_standards_approved_idx on public.rf_standards (is_test, item_code, color_key, customer_key) where status = 'approved';
create index rf_standards_changed_idx on public.rf_standards (is_test, changed_version);
comment on table public.rf_standards is 'ใบมาตรฐานการผลิตของ RB ต่อรหัสยาง + สี (+ ลูกค้า) · แก้ผ่าน app_rf_save (saveStandard / approveStandards) เท่านั้น · รหัส + สี + ลูกค้า มีใบ approved ได้ครั้งละหนึ่งใบ';
comment on column public.rf_standards.customer is 'ว่าง = ใบทั่วไป · มีชื่อ = ใช้กับใบสั่งผลิตของลูกค้ารายนั้นก่อนใบทั่วไป';
comment on column public.rf_standards.content is 'ค่ามาตรฐาน {mix, step3, extrusion, raw, oven, hcm?} ตาม private.rf_parse_standard · ค่าที่กักได้ = {target, tol?} หรือช่วง {min, max}';
comment on column public.rf_standards.issues is 'ปัญหาที่พบตอนนำเข้า [{path, text}] · มีเหลือ = อนุมัติไม่ได้';

-- ค่าเผื่อกลางของแผนก RB: ใช้เมื่อใบไม่ได้ให้ค่าเผื่อเอง · tol ว่าง = ยังไม่ตั้ง (ไม่กัก)
create table public.rf_standard_tols (
  id uuid primary key default gen_random_uuid(),
  is_test boolean not null default false,
  changed_version bigint not null default 0 check (changed_version >= 0),
  tol_key text not null check (tol_key in ('ovenMin', 'hcmLow', 'hcmHigh', 'raw')),
  tol numeric check (tol is null or (tol >= 0 and tol <= 1000000)),
  history jsonb not null default '[]'::jsonb check (jsonb_typeof(history) = 'array' and jsonb_array_length(history) <= 50),
  updated_by uuid references public.employees(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, is_test),
  unique (tol_key, is_test)
);
create index rf_standard_tols_changed_idx on public.rf_standard_tols (is_test, changed_version);
comment on table public.rf_standard_tols is 'ค่าเผื่อกลางของแผนก RB (เวลาตู้อบ · HCM ตู้ 1-2 · HCM ตู้ 3-4 · ขนาดยางดิบ) · แก้ผ่าน app_rf_save (saveStandardTol) โดยหัวหน้า RB หรือหัวหน้า QA · มีผลกับล็อตที่บันทึกหลังจากนั้น';
comment on column public.rf_standard_tols.history is '[{tol, by, at}] ทุกครั้งที่ตั้ง (เซิร์ฟเวอร์เขียน เก็บ 50 ครั้งล่าสุด)';

create trigger rf_standards_sandbox_scope before insert or update or delete on public.rf_standards
  for each row execute function private.sandbox_row_scope();
create trigger rf_standards_stamp_version before insert or update on public.rf_standards
  for each row execute function private.rf_stamp_version();
create trigger rf_standard_tols_sandbox_scope before insert or update or delete on public.rf_standard_tols
  for each row execute function private.sandbox_row_scope();
create trigger rf_standard_tols_stamp_version before insert or update on public.rf_standard_tols
  for each row execute function private.rf_stamp_version();
revoke all on public.rf_standards, public.rf_standard_tols from anon, authenticated;
alter table public.rf_standards enable row level security;
alter table public.rf_standard_tols enable row level security;
create policy rf_standards_no_direct_access on public.rf_standards for all to authenticated using (false) with check (false);
create policy rf_standard_tols_no_direct_access on public.rf_standard_tols for all to authenticated using (false) with check (false);
select private.lab_only_guard_table('public.rf_standards');
select private.lab_only_guard_table('public.rf_standard_tols');

-- สีที่พนักงานเลือกให้ใบสั่งผลิตที่รหัสยางไม่ระบุสี (rf_orders.color เชื่อไม่ได้: ระบบเติม "ดำ" ให้เอง)
alter table public.rf_orders add column std_color text constraint rf_orders_std_color_check check (std_color is null or char_length(std_color) between 1 and 40);
comment on column public.rf_orders.std_color is 'สีของใบมาตรฐานที่ผู้บันทึกเลือก (เซิร์ฟเวอร์เขียนตอนบันทึกล็อต) · ว่าง = ยังไม่เคยต้องเลือก';

-- 2. ตารางใหม่รู้จักโหมดทดสอบ + ล้างข้อมูลทดสอบ: แทรกชื่อในนิยามที่ใช้อยู่ ------------------------------------------------------
do $$
declare
  v_def text;
  v_new text;
begin
  if not (array['rf_standards', 'rf_standard_tols'] <@ private.sandbox_unguarded_tables()) then
    v_def := pg_get_functiondef('private.sandbox_unguarded_tables()'::regprocedure);
    v_new := replace(v_def, '''rf_cure_specs'',', '''rf_cure_specs'',''rf_standards'',''rf_standard_tols'',');
    if v_new = v_def then
      raise exception 'แทรก rf_standards ใน private.sandbox_unguarded_tables() ไม่ได้ (ไม่พบ ''rf_cure_specs'', ในนิยาม)';
    end if;
    execute v_new;
  end if;
  if not (array['rf_standards', 'rf_standard_tols', 'rf_cure_specs', 'rf_part_categories'] <@ private.sandbox_unguarded_tables()) then
    raise exception 'private.sandbox_unguarded_tables() หลังแก้ไม่ครบ';
  end if;

  v_def := pg_get_functiondef('public.app_sandbox_purge_rf()'::regprocedure);
  if position('rf_standards' in v_def) = 0 then
    v_new := replace(v_def, 'array[''rf_cure_specs'', ', 'array[''rf_standards'', ''rf_standard_tols'', ''rf_cure_specs'', ');
    if v_new = v_def then
      raise exception 'แทรก rf_standards ใน public.app_sandbox_purge_rf() ไม่ได้ (ไม่พบรายชื่อตารางที่ขึ้นต้นด้วย rf_cure_specs)';
    end if;
    execute v_new;
  end if;
end $$;
revoke all on function private.sandbox_unguarded_tables() from public, anon, authenticated;
revoke all on function public.app_sandbox_purge_rf() from public, anon;
grant execute on function public.app_sandbox_purge_rf() to authenticated;

-- 3. กติกาของใบ (ตรงกับ modules/rubberflow-rules.js) ----------------------------------------------------------------------------------
-- ชื่อสี / ชื่อลูกค้าเทียบแบบไม่สนตัวพิมพ์และช่องว่างซ้ำ
create function private.rf_std_key(p_text text)
returns text
language sql
immutable
security definer
set search_path = ''
as $$ select lower(btrim(regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g'))) $$;
revoke all on function private.rf_std_key(text) from public, anon, authenticated;

-- RB-<สูตรยาง>-<รูปทรง>[-<สี>]-<ยาว>-<รู/หนา>-<วงนอก> → {code ไม่รวมสี, color, type, valid} · รูปอื่น = ทั้งรหัส ไม่มีสี valid false (rules.stdCode)
create function private.rf_std_code(p_code text)
returns jsonb
language sql
immutable
security definer
set search_path = ''
as $$
  with c as (select regexp_replace(regexp_replace(upper(coalesce(p_code, '')), '\s+', '', 'g'), '-{2,}', '-', 'g') as code),
  p as (select c.code, string_to_array(c.code, '-') as a, cardinality(string_to_array(c.code, '-')) as n from c)
  select case
    when p.n >= 6 and p.a[1] = 'RB' and p.a[p.n - 2] ~ '^\d+(\.\d+)?$' and p.a[p.n - 1] ~ '^\d+(\.\d+)?$' and p.a[p.n] ~ '^\d+(\.\d+)?$'
      then jsonb_build_object('code', array_to_string(p.a[1:3] || p.a[p.n - 2:p.n], '-'), 'color', array_to_string(p.a[4:p.n - 3], '-'), 'type', p.a[3], 'valid', true)
    else jsonb_build_object('code', p.code, 'color', '', 'type', '', 'valid', false) end
  from p
$$;
revoke all on function private.rf_std_code(text) from public, anon, authenticated;

-- ค่าที่กักได้ทุกตัวของใบ และค่าเผื่อกลางที่ใช้แทนเมื่อใบไม่ได้ให้ (อุณหภูมิตู้อบไม่มีค่ากลาง)
create function private.rf_std_pairs(p_content jsonb)
returns table (path text, pair jsonb, tol_key text)
language sql
immutable
security definer
set search_path = ''
as $$
  select x.path, x.pair, x.tol_key
  from (
    select 'raw.' || k.k, p_content #> array['raw', k.k], 'raw' from unnest(array['id', 'od', 'th', 'w']) as k(k)
    union all select 'oven.temp', p_content #> '{oven,temp}', null
    union all select 'oven.min', p_content #> '{oven,min}', 'ovenMin'
    union all select 'hcm.' || n.n || '.temp', p_content #> array['hcm', 'cabinets', (n.n - 1)::text, 'temp'], case when n.n <= 2 then 'hcmLow' else 'hcmHigh' end
    from generate_series(1, 4) as n(n)
  ) as x(path, pair, tol_key)
  where x.pair is not null
$$;
revoke all on function private.rf_std_pairs(jsonb) from public, anon, authenticated;

-- ใบโดยไม่มีค่าเผื่อ: ตั้งค่าเผื่อกับแก้ค่าอื่นใช้คนละสิทธิ์
create function private.rf_std_no_tol(p_content jsonb)
returns jsonb
language sql
immutable
security definer
set search_path = ''
as $$
  select p_content #- '{raw,id,tol}' #- '{raw,od,tol}' #- '{raw,th,tol}' #- '{raw,w,tol}' #- '{oven,temp,tol}' #- '{oven,min,tol}'
    #- '{hcm,cabinets,0,temp,tol}' #- '{hcm,cabinets,1,temp,tol}' #- '{hcm,cabinets,2,temp,tol}' #- '{hcm,cabinets,3,temp,tol}'
$$;
revoke all on function private.rf_std_no_tol(jsonb) from public, anon, authenticated;

-- ค่าเผื่อที่ใช้จริง: ของใบเอง (รวม 0) → ค่ากลาง → ไม่มี (คู่ที่ไม่มี tol ไม่กัก) · ช่วง {min, max} ใช้ช่วงนั้น
create function private.rf_std_pair(p_pair jsonb, p_key text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_pair ? 'target' and not p_pair ? 'tol'
    then p_pair || coalesce((select jsonb_build_object('tol', t.tol) from public.rf_standard_tols t
                             where t.is_test = (select private.bom_test_mode()) and t.tol_key = p_key and t.tol is not null), '{}'::jsonb)
    else p_pair end
$$;
revoke all on function private.rf_std_pair(jsonb, text) from public, anon, authenticated;

-- มาตรฐานของหนึ่งขั้นที่เก็บคู่กับล็อต (params.std.spec): ค่าเผื่อถูกตัดสินตอนบันทึก แก้ใบหรือค่ากลางภายหลังไม่เปลี่ยนล็อต
create function private.rf_std_spec(p_content jsonb, p_part text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_strip_nulls(case p_part
    when 'extrusion' then jsonb_build_object('rpm', p_content #> '{extrusion,rpm}',
      'innerDia', private.rf_std_pair(p_content #> '{raw,id}', 'raw'), 'outerDia', private.rf_std_pair(p_content #> '{raw,od}', 'raw'),
      'thickness', private.rf_std_pair(p_content #> '{raw,th}', 'raw'), 'width', private.rf_std_pair(p_content #> '{raw,w}', 'raw'))
    when 'oven' then jsonb_build_object('temp', p_content #> '{oven,temp}', 'time', private.rf_std_pair(p_content #> '{oven,min}', 'ovenMin'))
    else jsonb_build_object('cabinets', (
      select jsonb_agg(jsonb_build_object('temp', private.rf_std_pair(p_content #> array['hcm', 'cabinets', n.n::text, 'temp'], case when n.n < 2 then 'hcmLow' else 'hcmHigh' end),
                                          'speed', p_content #> array['hcm', 'cabinets', n.n::text, 'speed']) order by n.n)
      from generate_series(0, 3) as n(n))) end)
$$;
revoke all on function private.rf_std_spec(jsonb, text) from public, anon, authenticated;

-- ช่วงที่ยอมรับ ("146±5" / "140–150") เมื่อค่าอยู่นอกช่วง · อยู่ในช่วง (รวมขอบ) หรือไม่มีค่าเผื่อ = null
create function private.rf_pair_out(p_value numeric, p_pair jsonb)
returns text
language sql
immutable
security definer
set search_path = ''
as $$
  select case
    when p_pair ? 'min' and (p_value < (p_pair ->> 'min')::numeric or p_value > (p_pair ->> 'max')::numeric)
      then trim_scale((p_pair ->> 'min')::numeric)::text || '–' || trim_scale((p_pair ->> 'max')::numeric)::text
    when p_pair ? 'tol' and not private.rf_in_spec(p_value, (p_pair ->> 'target')::numeric, (p_pair ->> 'tol')::numeric, null)
      then trim_scale((p_pair ->> 'target')::numeric)::text || '±' || trim_scale((p_pair ->> 'tol')::numeric)::text end
$$;
revoke all on function private.rf_pair_out(numeric, jsonb) from public, anon, authenticated;

-- ใบที่อนุมัติแล้วของรหัสยาง (รหัสระบุสี = เฉพาะสีนั้น)
create function private.rf_std_usable(p_code jsonb)
returns setof public.rf_standards
language sql
stable
security definer
set search_path = ''
as $$
  select s.* from public.rf_standards s
  where s.is_test = (select private.bom_test_mode()) and s.status = 'approved' and s.item_code = p_code ->> 'code'
    and (p_code ->> 'color' = '' or s.color_key = private.rf_std_key(p_code ->> 'color'))
$$;
revoke all on function private.rf_std_usable(jsonb) from public, anon, authenticated;

-- ใบของล็อตใหม่หนึ่งขั้น (ผู้เรียก: rf_save_lots / rf_add_step ซึ่งตรวจสิทธิ์แล้ว) · คืน {id, rev, spec} หรือ null = ไม่มีใบ
--   ใบของลูกค้ารายนั้นก่อนใบทั่วไป · เหลือหลายสี = ใบที่ client เลือก → สีที่จำไว้กับใบสั่งผลิต → RF_STD_COLOR_REQUIRED · สีที่เลือกจำไว้ที่ rf_orders.std_color
--   p_client = {id, rev} ที่ผู้บันทึกเห็นบนจอ (null = ไม่เห็นใบ): ไม่ตรงกับใบที่ใช้จริง = RF_STALE (ใบเปลี่ยนหลังเวอร์ชันฐาน) หรือ RF_INVALID_LOT
--   p_oven = std ของขั้น Oven ในล็อตเดียวกัน (ขั้น HCM เท่านั้น): HCM ที่ใช้สีเดิมของล็อตไม่ทับสีที่ล็อตอื่นแก้ไว้แล้ว
create function private.rf_lot_std(p_ord public.rf_orders, p_client jsonb, p_part text, p_base bigint, p_cur bigint, p_oven jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code jsonb := private.rf_std_code(private.rf_order_item_code(p_ord));
  v_cust text := private.rf_std_key(p_ord.customer);
  v_id text;
  v_rev numeric;
  v_n integer;
  v_seen bigint;
  v_row public.rf_standards%rowtype;
begin
  if jsonb_typeof(p_client) = 'object' then
    v_id := private.bom_text(p_client, 'id', 60, 1, 'RF_INVALID_LOT');
    v_rev := private.bom_num(p_client -> 'rev', 'RF_INVALID_LOT', 1, 9999);
  elsif p_client is not null and jsonb_typeof(p_client) <> 'null' then
    raise exception 'RF_INVALID_LOT';
  end if;
  if not exists (select 1 from private.rf_std_usable(v_code) s where s.customer_key = v_cust) then v_cust := ''; end if;
  select count(*) into v_n from private.rf_std_usable(v_code) s where s.customer_key = v_cust;
  select s.* into v_row from private.rf_std_usable(v_code) s
  where s.customer_key = v_cust and (v_n = 1 or s.std_no = v_id or s.color_key = private.rf_std_key(p_ord.std_color))
  order by (s.std_no = v_id) desc nulls last
  limit 1;
  select s.changed_version into v_seen from public.rf_standards s where s.is_test = (select private.bom_test_mode()) and s.std_no = v_id;
  if v_n > 1 and v_row.id is null then perform private.rf_fail(coalesce(v_seen, 0), p_base, p_cur, 'RF_STD_COLOR_REQUIRED'); end if;
  if v_row.std_no is distinct from v_id or v_row.rev is distinct from v_rev then
    -- ใบที่ client ถือถูกแทนหรือเลิกใช้หลังเวอร์ชันฐาน หรือใบที่ใช้จริงเพิ่งอนุมัติ = RF_STALE
    if v_seen > p_base then perform private.rf_fail(v_seen, p_base, p_cur, 'RF_INVALID_LOT'); end if;
    perform private.rf_fail(coalesce(v_row.changed_version, 0), p_base, p_cur, 'RF_INVALID_LOT');
  end if;
  if v_row.id is null then return null; end if;
  if v_n > 1 and private.rf_std_key(p_ord.std_color) <> v_row.color_key
     and (private.rf_std_key(p_ord.std_color) = '' or not exists (
       select 1 from public.rf_standards s
       where s.is_test = (select private.bom_test_mode()) and s.std_no = p_oven ->> 'id' and s.color_key = v_row.color_key)) then
    update public.rf_orders set std_color = v_row.color, updated_at = now() where id = p_ord.id;
  end if;
  return jsonb_build_object('id', v_row.std_no, 'rev', v_row.rev, 'spec', private.rf_std_spec(v_row.content, p_part));
end;
$$;
revoke all on function private.rf_lot_std(public.rf_orders, jsonb, text, bigint, bigint, jsonb) from public, anon, authenticated;

-- ค่า 4 ตู้ที่ถูกแก้ {hcm.c<ตู้>.temp|speed: [เดิม, ใหม่]} (ล็อตที่ไม่มี cabinets = {})
create function private.rf_cabinet_changes(p_old jsonb, p_new jsonb)
returns jsonb
language sql
immutable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg('hcm.c' || n.n || '.' || k.k, jsonb_build_array(p_old #> array['cabinets', (n.n - 1)::text, k.k], p_new #> array['cabinets', (n.n - 1)::text, k.k])), '{}'::jsonb)
  from generate_series(1, 4) as n(n) cross join unnest(array['temp', 'speed']) as k(k)
  where p_old ? 'cabinets' and p_old #> array['cabinets', (n.n - 1)::text, k.k] is distinct from p_new #> array['cabinets', (n.n - 1)::text, k.k]
$$;
revoke all on function private.rf_cabinet_changes(jsonb, jsonb) from public, anon, authenticated;

-- 4. ตัวอ่านใบที่ client ส่งมา ------------------------------------------------------------------------------------------------------
-- object ที่มีเฉพาะคีย์ที่รู้จัก · ไม่ส่ง / null = {}
create function private.rf_std_node(p_node jsonb, p_keys text[])
returns jsonb
language plpgsql
immutable
security definer
set search_path = ''
as $$
begin
  if p_node is null or jsonb_typeof(p_node) = 'null' then return '{}'::jsonb; end if;
  if jsonb_typeof(p_node) <> 'object' then raise exception 'RF_INVALID_STANDARD'; end if;
  if exists (select 1 from jsonb_object_keys(p_node) k where k <> all (p_keys)) then raise exception 'RF_INVALID_STANDARD'; end if;
  return p_node;
end;
$$;
revoke all on function private.rf_std_node(jsonb, text[]) from public, anon, authenticated;

create function private.rf_std_list(p_node jsonb, p_max integer)
returns jsonb
language plpgsql
immutable
security definer
set search_path = ''
as $$
begin
  if p_node is null or jsonb_typeof(p_node) = 'null' then return '[]'::jsonb; end if;
  if jsonb_typeof(p_node) <> 'array' then raise exception 'RF_INVALID_STANDARD'; end if;
  if jsonb_array_length(p_node) > p_max then raise exception 'RF_INVALID_STANDARD'; end if;
  return p_node;
end;
$$;
revoke all on function private.rf_std_list(jsonb, integer) from public, anon, authenticated;

-- ค่ามาตรฐานต้องมากกว่า 0 (ไม่ส่ง = null)
create function private.rf_std_num(p_node jsonb)
returns numeric
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  v_num numeric := private.bom_num(p_node, 'RF_INVALID_STANDARD', 0, 1000000);
begin
  if v_num = 0 then raise exception 'RF_INVALID_STANDARD'; end if;
  return trim_scale(v_num);
end;
$$;
revoke all on function private.rf_std_num(jsonb) from public, anon, authenticated;

-- {target, tol?} หรือ {min, max} (min < max) · ไม่ส่ง = null
create function private.rf_std_read_pair(p_node jsonb)
returns jsonb
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  v_node jsonb := private.rf_std_node(p_node, array['target', 'tol', 'min', 'max']);
  v_target numeric := private.rf_std_num(v_node -> 'target');
  v_min numeric := private.rf_std_num(v_node -> 'min');
  v_max numeric := private.rf_std_num(v_node -> 'max');
  v_tol numeric := private.bom_num(v_node -> 'tol', 'RF_INVALID_STANDARD', 0, 1000000);
begin
  if v_node = '{}'::jsonb then return null; end if;
  if v_target is not null and v_min is null and v_max is null then
    return jsonb_strip_nulls(jsonb_build_object('target', v_target, 'tol', trim_scale(v_tol)));
  elsif v_target is null and v_tol is null and v_min < v_max then
    return jsonb_build_object('min', v_min, 'max', v_max);
  end if;
  raise exception 'RF_INVALID_STANDARD';
end;
$$;
revoke all on function private.rf_std_read_pair(jsonb) from public, anon, authenticated;

-- ค่าของใบทั้งใบ → รูปที่เก็บ (ตัดช่องว่าง คีย์ที่ไม่รู้จัก = RF_INVALID_STANDARD) · ค่าที่ขาดไม่ผิดตรงนี้ (private.rf_std_gaps กันตอนอนุมัติ)
create function private.rf_parse_standard(p_values jsonb)
returns jsonb
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  c_err constant text := 'RF_INVALID_STANDARD';
  v_all jsonb := private.rf_std_node(p_values, array['mix', 'step3', 'extrusion', 'raw', 'oven', 'hcm']);
  v_mix jsonb := private.rf_std_node(v_all -> 'mix', array['notes', 'stages']);
  v_step jsonb := private.rf_std_node(v_all -> 'step3', array['method', 'temp', 'min', 'note']);
  v_ext jsonb := private.rf_std_node(v_all -> 'extrusion', array['screen', 'chiller', 'water', 'plate', 'shaft', 'head', 'rpm']);
  v_raw jsonb := private.rf_std_node(v_all -> 'raw', array['id', 'od', 'th', 'w']);
  v_oven jsonb := private.rf_std_node(v_all -> 'oven', array['temp', 'min', 'tray']);
  v_hcm jsonb := private.rf_std_node(v_all -> 'hcm', array['cabinets', 'strands', 'exitSize']);
  v_notes jsonb := '[]'::jsonb;
  v_stages jsonb := '[]'::jsonb;
  v_water jsonb := '[]'::jsonb;
  v_rpm jsonb := '[]'::jsonb;
  v_cabs jsonb := '[]'::jsonb;
  v_el jsonb;
  v_one jsonb;
  v_text text;
begin
  for v_el in select t.e from jsonb_array_elements(private.rf_std_list(v_mix -> 'notes', 12)) as t(e) loop
    v_text := private.bom_text(jsonb_build_object('x', v_el), 'x', 200, 0, c_err);
    if v_text <> '' then v_notes := v_notes || to_jsonb(v_text); end if;
  end loop;
  for v_el in select t.e from jsonb_array_elements(private.rf_std_list(v_mix -> 'stages', 2)) as t(e) order by t.e ->> 'stage' loop
    v_el := private.rf_std_node(v_el, array['stage', 'mixerTemp', 'dumpTemp', 'mixMin']);
    if coalesce(v_el -> 'stage', 'null'::jsonb) not in ('1'::jsonb, '2'::jsonb) or v_stages @> jsonb_build_array(jsonb_build_object('stage', v_el -> 'stage')) then raise exception '%', c_err; end if;
    v_one := jsonb_strip_nulls(jsonb_build_object('mixerTemp', private.rf_std_num(v_el -> 'mixerTemp'), 'dumpTemp', private.rf_std_num(v_el -> 'dumpTemp'), 'mixMin', private.rf_std_num(v_el -> 'mixMin')));
    if v_one <> '{}'::jsonb then v_stages := v_stages || jsonb_build_array(v_one || jsonb_build_object('stage', v_el -> 'stage')); end if;
  end loop;
  for v_el in select t.e from jsonb_array_elements(private.rf_std_list(v_ext -> 'water', 3)) as t(e) loop
    v_water := v_water || to_jsonb(private.bom_text(jsonb_build_object('x', v_el), 'x', 200, 0, c_err));
  end loop;
  if jsonb_array_length(v_water) not in (0, 3) then raise exception '%', c_err; end if;
  for v_el in select t.e from jsonb_array_elements(private.rf_std_list(v_ext -> 'rpm', 4)) as t(e) loop
    if private.rf_std_num(v_el) is null then raise exception '%', c_err; end if;
    v_rpm := v_rpm || to_jsonb(private.rf_std_num(v_el));
  end loop;
  if v_hcm <> '{}'::jsonb then
    if jsonb_array_length(private.rf_std_list(v_hcm -> 'cabinets', 4)) <> 4 then raise exception '%', c_err; end if;
    for v_el in select t.e from jsonb_array_elements(v_hcm -> 'cabinets') as t(e) loop
      v_el := private.rf_std_node(v_el, array['temp', 'speed']);
      v_cabs := v_cabs || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('temp', private.rf_std_read_pair(v_el -> 'temp'), 'speed', private.rf_std_num(v_el -> 'speed'))));
    end loop;
  end if;

  return jsonb_strip_nulls(jsonb_build_object(
    'mix', nullif(jsonb_strip_nulls(jsonb_build_object('notes', nullif(v_notes, '[]'::jsonb), 'stages', nullif(v_stages, '[]'::jsonb))), '{}'::jsonb),
    'step3', nullif(private.rf_std_texts(v_step, array['method', 'temp', 'min', 'note']), '{}'::jsonb),
    'extrusion', nullif(private.rf_std_texts(v_ext, array['screen', 'chiller', 'plate', 'shaft', 'head']) || jsonb_strip_nulls(jsonb_build_object(
      'water', case when v_water in ('[]'::jsonb, '["", "", ""]'::jsonb) then null else v_water end, 'rpm', nullif(v_rpm, '[]'::jsonb))), '{}'::jsonb),
    'raw', nullif(jsonb_strip_nulls(jsonb_build_object('id', private.rf_std_read_pair(v_raw -> 'id'), 'od', private.rf_std_read_pair(v_raw -> 'od'),
      'th', private.rf_std_read_pair(v_raw -> 'th'), 'w', private.rf_std_read_pair(v_raw -> 'w'))), '{}'::jsonb),
    'oven', nullif(private.rf_std_texts(v_oven, array['tray']) || jsonb_strip_nulls(jsonb_build_object(
      'temp', private.rf_std_read_pair(v_oven -> 'temp'), 'min', private.rf_std_read_pair(v_oven -> 'min'))), '{}'::jsonb),
    'hcm', case when v_hcm <> '{}'::jsonb then private.rf_std_texts(v_hcm, array['strands', 'exitSize']) || jsonb_build_object('cabinets', v_cabs) end));
end;
$$;

-- ช่องข้อความของใบ (ตัดช่องว่างหัวท้าย · ว่าง = ไม่มีคีย์ · ไม่เกิน 200 ตัวอักษร)
create function private.rf_std_texts(p_node jsonb, p_keys text[])
returns jsonb
language sql
immutable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(x.k, x.v) filter (where x.v <> ''), '{}'::jsonb)
  from (select k.k, private.bom_text(p_node, k.k, 200, 0, 'RF_INVALID_STANDARD') as v from unnest(p_keys) as k(k)) as x
$$;
revoke all on function private.rf_std_texts(jsonb, text[]) from public, anon, authenticated;
revoke all on function private.rf_parse_standard(jsonb) from public, anon, authenticated;

-- ช่องที่ยังขาดหรือขัดกัน (อนุมัติไม่ได้จนกว่าจะว่าง · ตรงกับ rules.standardGaps) · p_known = รหัสมีใน BOM · ค่าเผื่อที่ยังไม่ตั้งไม่นับว่าขาด
create function private.rf_std_gaps(p_std public.rf_standards, p_known boolean)
returns text[]
language sql
immutable
security definer
set search_path = ''
as $$
  with c as (select private.rf_std_code(p_std.item_code) as code, p_std.content as v)
  select coalesce(array_agg(x.path), '{}')
  from c cross join lateral (
    select 'itemCode', p_known and (c.code ->> 'valid')::boolean and c.code ->> 'color' = '' and c.code ->> 'code' = p_std.item_code
    union all select 'color', p_std.color_key <> ''
    union all select 'extrusion.plate', c.v #> '{extrusion,plate}' is not null
    union all select 'extrusion.rpm', c.v #> '{extrusion,rpm}' is not null
    union all select 'raw.' || k.k, c.v #> array['raw', k.k] is not null
      from unnest(case c.code ->> 'type' when '01' then array['od'] when '02' then array['id', 'od'] when '03' then array['th', 'w'] when '04' then array['th', 'w'] else '{}'::text[] end) as k(k)
    union all select 'raw', c.v -> 'raw' is not null where c.code ->> 'type' not in ('01', '02', '03', '04')
    union all select 'oven.temp', c.v #> '{oven,temp}' is not null
    union all select 'oven.min', c.v #> '{oven,min}' is not null
    union all select 'hcm.' || n.n || '.' || k.k, c.v #> array['hcm', 'cabinets', (n.n - 1)::text, k.k] is not null
      from generate_series(1, 4) as n(n) cross join unnest(array['temp', 'speed']) as k(k) where c.v ? 'hcm'
    union all select 'issues', jsonb_array_length(p_std.issues) = 0
  ) as x(path, ok)
  where not x.ok
$$;
revoke all on function private.rf_std_gaps(public.rf_standards, boolean) from public, anon, authenticated;

-- 5. ตัวเขียนใบและค่าเผื่อกลาง (สิทธิ์ของคำสั่งตรวจใน app_rf_save ก่อนเรียก) ----------------------------------------------------------
-- saveStandard: ร่างหนึ่งใบ (ใบใหม่ / Rev. ใหม่ / แก้ร่าง) · Rev. เซิร์ฟเวอร์ให้เอง = มากสุดของรหัส + สี + ลูกค้า + 1 · มีร่างได้ครั้งละหนึ่งใบ
--   ค่าเผื่อที่ต่างจากฉบับก่อนต้องเป็นหัวหน้า RB หรือหัวหน้า QA (p_tol) · ช่องอื่นที่ต่างต้องเป็นพนักงาน RB หรือกลุ่มวางแผน (p_draft)
--   ฉบับก่อน = ร่างที่เก็บอยู่ หรือใบที่ใช้งานของรหัสเดียวกันเมื่อออก Rev. ใหม่ · คืน audit ของแถวที่เขียนจริง (ไม่มี = null)
create function private.rf_save_standard(p_actor uuid, p_draft boolean, p_tol boolean, p_rows jsonb, p_base bigint, p_cur bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_err constant text := 'RF_INVALID_STANDARD';
  v_row jsonb := p_rows -> 0;
  v_no text;
  v_code jsonb;
  v_new public.rf_standards%rowtype;
  v_old public.rf_standards%rowtype;
  v_prev public.rf_standards%rowtype;
  v_other public.rf_standards%rowtype;
  v_same boolean;
  v_el jsonb;
begin
  if jsonb_array_length(p_rows) <> 1 or jsonb_typeof(v_row) <> 'object' then raise exception '%', c_err; end if;
  v_no := private.bom_text(v_row, 'id', 60, 1, c_err);
  if v_no !~ '^STD-[A-Za-z0-9._-]{1,50}$' then raise exception '%', c_err; end if;
  v_new.item_code := private.bom_text(v_row, 'itemCode', 60, 1, c_err);
  v_code := private.rf_std_code(v_new.item_code);
  if v_code ->> 'code' <> v_new.item_code or v_code ->> 'color' <> '' then raise exception '%', c_err; end if;
  v_new.color := btrim(regexp_replace(private.bom_text(v_row, 'color', 40, 0, c_err), '\s+', ' ', 'g'));
  v_new.customer := btrim(regexp_replace(private.bom_text(v_row, 'customer', 120, 0, c_err), '\s+', ' ', 'g'));
  v_new.color_key := private.rf_std_key(v_new.color);
  v_new.customer_key := private.rf_std_key(v_new.customer);
  v_new.content := private.rf_parse_standard(v_row -> 'values');
  v_new.issues := '[]'::jsonb;
  for v_el in select t.e from jsonb_array_elements(private.rf_std_list(v_row -> 'issues', 50)) as t(e) loop
    v_el := private.rf_std_node(v_el, array['path', 'text']);
    v_new.issues := v_new.issues || jsonb_build_array(jsonb_build_object('path', private.bom_text(v_el, 'path', 60, 0, c_err), 'text', private.bom_text(v_el, 'text', 300, 1, c_err)));
  end loop;

  select * into v_old from public.rf_standards s where s.is_test = (select private.bom_test_mode()) and s.std_no = v_no for update;
  if v_old.id is not null then
    if private.rf_created_differs(v_row, array['createdAt'], v_old.created_at) then perform private.rf_fail(v_old.changed_version, p_base, p_cur, 'RF_CONFLICT'); end if;
    if v_old.status <> 'draft' then perform private.rf_fail(v_old.changed_version, p_base, p_cur, 'RF_REVISION_IMMUTABLE'); end if;
    if v_old.item_code = v_new.item_code and v_old.color = v_new.color and v_old.customer = v_new.customer and v_old.content = v_new.content and v_old.issues = v_new.issues then return null; end if;
    if v_old.changed_version > p_base and v_old.changed_version <= p_cur then raise exception 'RF_STALE'; end if;
    v_prev := v_old;
  else
    select * into v_prev from public.rf_standards s
    where s.is_test = (select private.bom_test_mode()) and s.status = 'approved'
      and s.item_code = v_new.item_code and s.color_key = v_new.color_key and s.customer_key = v_new.customer_key;
  end if;
  -- ปัญหาที่พบตอนนำเข้า: เพิ่มไม่ได้ เอาออกได้ (แก้แล้ว)
  if not (coalesce(v_old.issues, '[]'::jsonb) @> v_new.issues) then raise exception '%', c_err; end if;
  -- ร่างของรหัส + สี + ลูกค้าเดียวกันที่คนอื่นเปิดไว้ (ร่างซ้ำจากการนำเข้ายังแก้ค่าในใบเดิมได้)
  v_same := v_old.id is not null and v_old.item_code = v_new.item_code and v_old.color_key = v_new.color_key and v_old.customer_key = v_new.customer_key;
  select * into v_other from public.rf_standards s
  where s.is_test = (select private.bom_test_mode()) and s.status = 'draft' and s.std_no <> v_no and not v_same
    and s.item_code = v_new.item_code and s.color_key = v_new.color_key and s.customer_key = v_new.customer_key
  limit 1;
  if v_other.id is not null then perform private.rf_fail(v_other.changed_version, p_base, p_cur, 'RF_CONFLICT'); end if;

  if not p_draft and (v_prev.id is null or v_prev.item_code <> v_new.item_code or v_prev.color <> v_new.color or v_prev.customer <> v_new.customer
                      or private.rf_std_no_tol(v_prev.content) <> private.rf_std_no_tol(v_new.content) or coalesce(v_old.issues, '[]'::jsonb) <> v_new.issues) then
    raise exception 'RF_FORBIDDEN';
  end if;
  if not p_tol and exists (
      select 1 from private.rf_std_pairs(v_new.content) n left join private.rf_std_pairs(v_prev.content) b on b.path = n.path
      where n.pair ? 'target' and n.pair -> 'tol' is distinct from b.pair -> 'tol') then
    raise exception 'RF_FORBIDDEN';
  end if;

  if v_same then
    v_new.rev := v_old.rev;
  else
    select coalesce(max(s.rev), 0) + 1 into v_new.rev from public.rf_standards s
    where s.is_test = (select private.bom_test_mode()) and s.std_no <> v_no
      and s.item_code = v_new.item_code and s.color_key = v_new.color_key and s.customer_key = v_new.customer_key;
  end if;
  if v_old.id is not null then
    update public.rf_standards set item_code = v_new.item_code, color = v_new.color, customer = v_new.customer, rev = v_new.rev, content = v_new.content, issues = v_new.issues,
      updated_by = p_actor, updated_at = now()
    where id = v_old.id;
  else
    insert into public.rf_standards (is_test, std_no, item_code, color, customer, rev, content, created_by, updated_by)
    values ((select private.bom_test_mode()), v_no, v_new.item_code, v_new.color, v_new.customer, v_new.rev, v_new.content, p_actor, p_actor);
  end if;
  return jsonb_build_array(jsonb_build_object('id', v_no, 'item', v_new.item_code, 'color', v_new.color, 'customer', v_new.customer, 'rev', v_new.rev,
    'before', case when v_prev.id is not null then v_prev.content end, 'after', v_new.content));
end;
$$;
revoke all on function private.rf_save_standard(uuid, boolean, boolean, jsonb, bigint, bigint) from public, anon, authenticated;

-- approveStandards: ร่างที่ครบแล้ว 1-500 ใบ (แถวอื่นที่มาด้วย เช่น ใบเดิมที่ client เปลี่ยนเป็นเลิกใช้ ถูกเมิน) · ใบไหนมีปัญหา = ย้อนทั้งคำสั่ง
--   ใบเดิมของรหัส + สี + ลูกค้าเดียวกันเป็น retired ในธุรกรรมเดียวกัน · อนุมัติ Rev. ที่เก่ากว่าใบที่ใช้งานไม่ได้
--   ร่างอื่นของรหัส + สี + ลูกค้าเดียวกัน (มีได้จากการนำเข้าเท่านั้น หัวหน้าเลือกใบเดียว) เป็น retired ด้วย จึงอนุมัติร่างซ้ำสองใบในคำสั่งเดียวไม่ได้
create function private.rf_approve_standards(p_actor uuid, p_rows jsonb, p_base bigint, p_cur bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_nos text[] := '{}';
  v_no text;
  v_known text[];
  v_old public.rf_standards%rowtype;
  v_prev public.rf_standards%rowtype;
  v_out text[];
  v_audit jsonb := '[]'::jsonb;
begin
  for v_row in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(v_row) <> 'object' then raise exception 'RF_INVALID_STANDARD'; end if;
    continue when v_row ->> 'status' is distinct from 'approved';
    v_no := private.bom_text(v_row, 'id', 60, 1, 'RF_INVALID_STANDARD');
    if v_no = any (v_nos) then raise exception 'RF_INVALID_STANDARD'; end if;
    v_nos := v_nos || v_no;
  end loop;
  if cardinality(v_nos) = 0 then raise exception 'RF_INVALID_STANDARD'; end if;
  if cardinality(v_nos) > 500 then raise exception 'RF_TOO_MANY'; end if;
  select array_agg(distinct private.rf_std_code(i.code) ->> 'code') into v_known
  from public.bom_items i where i.is_test = (select private.bom_test_mode()) and i.kind = 'RB';
  foreach v_no in array v_nos loop
    select * into v_old from public.rf_standards s where s.is_test = (select private.bom_test_mode()) and s.std_no = v_no for update;
    if not found then raise exception 'RF_INVALID_STANDARD'; end if;
    if v_old.status <> 'draft' then perform private.rf_fail(v_old.changed_version, p_base, p_cur, 'RF_INVALID_TRANSITION'); end if;
    -- อนุมัติเฉพาะเนื้อหาที่ผู้อนุมัติเห็น: ร่างที่เปลี่ยนหลังเวอร์ชันฐาน = RF_STALE
    if v_old.changed_version > p_base and v_old.changed_version <= p_cur then raise exception 'RF_STALE'; end if;
    if private.rf_std_gaps(v_old, coalesce(v_old.item_code = any (v_known), false)) <> '{}' then raise exception 'RF_INVALID_STANDARD'; end if;
    select * into v_prev from public.rf_standards s
    where s.is_test = (select private.bom_test_mode()) and s.status = 'approved'
      and s.item_code = v_old.item_code and s.color_key = v_old.color_key and s.customer_key = v_old.customer_key for update;
    if v_prev.rev > v_old.rev then perform private.rf_fail(v_prev.changed_version, p_base, p_cur, 'RF_REVISION_ORDER'); end if;
    with gone as (
      update public.rf_standards s set status = 'retired', retired_at = now(), updated_at = now()
      where s.is_test = (select private.bom_test_mode()) and s.status in ('approved', 'draft') and s.id <> v_old.id
        and s.item_code = v_old.item_code and s.color_key = v_old.color_key and s.customer_key = v_old.customer_key
      returning s.std_no)
    select array_agg(g.std_no order by g.std_no collate "C") into v_out from gone g;
    -- ร่างซ้ำที่ส่งมาอนุมัติด้วยกัน: ต้องเลือกใบเดียว
    if v_out && v_nos then raise exception 'RF_INVALID_STANDARD'; end if;
    update public.rf_standards set status = 'approved', approved_by = p_actor, approved_at = now(), updated_at = now() where id = v_old.id;
    v_audit := v_audit || jsonb_build_array(jsonb_build_object('id', v_no, 'item', v_old.item_code, 'color', v_old.color, 'customer', v_old.customer, 'rev', v_old.rev,
      'approved', true, 'retired', to_jsonb(coalesce(v_out, '{}'))));
  end loop;
  return v_audit;
end;
$$;
revoke all on function private.rf_approve_standards(uuid, jsonb, bigint, bigint) from public, anon, authenticated;

-- saveStandardTol: ค่าเผื่อกลาง {id, tol} · tol null = ยังไม่ตั้ง · ประวัติเซิร์ฟเวอร์เขียนเอง
create function private.rf_save_standard_tols(p_actor uuid, p_actor_name text, p_rows jsonb, p_base bigint, p_cur bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_seen text[] := '{}';
  v_key text;
  v_tol numeric;
  v_old public.rf_standard_tols%rowtype;
  v_audit jsonb := '[]'::jsonb;
begin
  for v_row in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(v_row) <> 'object' then raise exception 'RF_INVALID_STANDARD'; end if;
    v_key := private.bom_text(v_row, 'id', 20, 1, 'RF_INVALID_STANDARD');
    if v_key not in ('ovenMin', 'hcmLow', 'hcmHigh', 'raw') or v_key = any (v_seen) then raise exception 'RF_INVALID_STANDARD'; end if;
    v_seen := v_seen || v_key;
    v_tol := trim_scale(private.bom_num(v_row -> 'tol', 'RF_INVALID_STANDARD', 0, 1000000));
    select * into v_old from public.rf_standard_tols t where t.is_test = (select private.bom_test_mode()) and t.tol_key = v_key for update;
    continue when v_old.tol is not distinct from v_tol;
    if v_old.changed_version > p_base and v_old.changed_version <= p_cur then raise exception 'RF_STALE'; end if;
    if v_old.id is null then
      insert into public.rf_standard_tols (is_test, tol_key) values ((select private.bom_test_mode()), v_key) returning * into v_old;
    end if;
    update public.rf_standard_tols set tol = v_tol, updated_by = p_actor, updated_at = now(),
      history = (case when jsonb_array_length(history) >= 50 then history - 0 else history end)
        || jsonb_build_array(jsonb_build_object('tol', v_tol, 'by', p_actor_name, 'at', private.bom_ms(now())))
    where id = v_old.id;
    v_audit := v_audit || jsonb_build_array(jsonb_build_object('tolerance', v_key, 'before', v_old.tol, 'after', v_tol));
  end loop;
  return v_audit;
end;
$$;
revoke all on function private.rf_save_standard_tols(uuid, text, jsonb, bigint, bigint) from public, anon, authenticated;

-- 6. ค่าที่วัดและการตรวจรายสถานีของล็อต -----------------------------------------------------------------------------------------------
-- private.rf_cure_step(...) จาก 20270309010000 (+ ขั้นที่มี std: เทียบใบมาตรฐานที่เก็บคู่กับขั้น · HCM เป็น 4 ตู้ อุณหภูมิ + ความเร็วสายพาน)
create or replace function private.rf_cure_step(p_method text, p_params jsonb, p_spec jsonb, p_label text)
returns jsonb
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_val numeric;
  v_out jsonb := jsonb_build_object('method', p_method);
  v_reasons jsonb := '[]'::jsonb;
  v_std jsonb := p_params #> '{std,spec}';
  v_cab jsonb;
  v_cabs jsonb := '[]'::jsonb;
  v_speed numeric;
  v_range text;
begin
  if p_method is null or p_method not in ('oven', 'hcm') then raise exception 'RF_INVALID_LOT'; end if;
  -- ขั้นที่บันทึกตั้งแต่มีใบมาตรฐาน (20270310010000): std = {id, rev, spec} หรือ null (ไม่มีใบ = ไม่กัก) · p_spec เป็นของล็อตเดิมเท่านั้น
  if p_params ? 'std' then
    if p_method = 'hcm' then
      if jsonb_typeof(p_params -> 'cabinets') is distinct from 'array' then raise exception 'RF_INVALID_LOT'; end if;
      if jsonb_array_length(p_params -> 'cabinets') <> 4 then raise exception 'RF_INVALID_LOT'; end if;
      for v_i in 0..3 loop
        v_cab := p_params -> 'cabinets' -> v_i;
        v_val := private.bom_num(v_cab -> 'temp', 'RF_INVALID_LOT', 0, 1000000);
        v_speed := private.bom_num(v_cab -> 'speed', 'RF_INVALID_LOT', 0, 1000000);
        if v_val is null or v_speed is null then raise exception 'RF_INVALID_LOT'; end if;
        v_cabs := v_cabs || jsonb_build_array(jsonb_build_object('temp', v_val, 'speed', v_speed));
        v_range := private.rf_pair_out(v_val, v_std -> 'cabinets' -> v_i -> 'temp');
        if v_range is not null then
          v_reasons := v_reasons || to_jsonb('HCM ตู้ ' || (v_i + 1) || ' ' || trim_scale(v_val)::text || ' °C นอกสเปก ' || v_range);
        end if;
      end loop;
      v_out := v_out || jsonb_build_object('cabinets', v_cabs);
    else
      foreach v_key in array array['temp', 'time'] loop
        v_val := private.bom_num(p_params -> v_key, 'RF_INVALID_LOT', 0, 1000000);
        if v_val is null then raise exception 'RF_INVALID_LOT'; end if;
        v_out := v_out || jsonb_build_object(v_key, v_val);
        v_range := private.rf_pair_out(v_val, v_std -> v_key);
        if v_range is not null then
          v_reasons := v_reasons || to_jsonb(p_label || (case v_key when 'temp' then 'อุณหภูมิอบ ' else 'เวลาอบ ' end) || trim_scale(v_val)::text
            || (case v_key when 'temp' then ' °C' else ' นาที' end) || ' นอกสเปก ' || v_range);
        end if;
      end loop;
    end if;
    return jsonb_build_object('params', v_out || jsonb_build_object('std', p_params -> 'std'), 'reasons', v_reasons);
  end if;
  foreach v_key in array array['temp', 'time', 'pressure'] loop
    -- Oven ไม่มีความดัน: ค่าที่ส่งมาเมิน ไม่ตรวจ ไม่เก็บ
    continue when v_key = 'pressure' and p_method = 'oven';
    v_val := private.bom_num(p_params -> v_key, 'RF_INVALID_LOT', 0, 1000000);
    if v_val is null then raise exception 'RF_INVALID_LOT'; end if;
    v_out := v_out || jsonb_build_object(v_key, v_val);
    -- กักเฉพาะค่าที่สเปกกำหนด (ไม่มีสเปก = ไม่กัก) · เวลา: Oven เป็นนาที HCM เป็นวินาที
    if coalesce(p_spec ? v_key, false)
       and not private.rf_in_spec(v_val, (p_spec #>> array[v_key, 'target'])::numeric, (p_spec #>> array[v_key, 'tol'])::numeric, null) then
      v_reasons := v_reasons || to_jsonb(p_label
        || (case v_key when 'temp' then 'อุณหภูมิอบ ' when 'time' then 'เวลาอบ ' else 'ความดัน ' end) || trim_scale(v_val)::text
        || (case v_key when 'temp' then ' °C' when 'pressure' then ' bar' else (case when p_method = 'oven' then ' นาที' else ' s' end) end)
        || ' นอกสเปก ' || trim_scale((p_spec #>> array[v_key, 'target'])::numeric)::text || '±' || trim_scale((p_spec #>> array[v_key, 'tol'])::numeric)::text);
    end if;
  end loop;
  return jsonb_build_object('params', v_out, 'reasons', v_reasons);
end;
$$;
revoke all on function private.rf_cure_step(text, jsonb, jsonb, text) from public, anon, authenticated;

-- private.rf_lot_values(...) จาก 20270309010000 (+ ล็อตฉีดที่มี std: รอบเครื่องและขนาดยางดิบตามใบมาตรฐาน · ล็อตเดิมยังเทียบสเปกของสูตร)
create or replace function private.rf_lot_values(
  p_stage text, p_params jsonb, p_good numeric, p_scrap numeric, p_use numeric,
  p_req public.rf_requisitions, p_ord public.rf_orders, p_boxed boolean)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rec public.rf_recipes%rowtype;
  v_stage_arr jsonb;
  v_stages jsonb := '[]'::jsonb;
  v_i integer;
  v_el jsonb;
  v_std jsonb;
  v_mixer numeric;
  v_dump numeric;
  v_mix numeric;
  v_issued numeric;
  v_rework numeric;
  v_pct numeric;
  v_thick numeric;
  v_width numeric;
  v_wpm numeric;
  v_espec jsonb;
  v_temp numeric;
  v_time numeric;
  v_press numeric;
  v_perbox numeric;
  v_boxes integer := 0;
  v_reasons jsonb := '[]'::jsonb;
  v_out jsonb;
  v_batched boolean;
  v_found boolean;
  v_method text;
  v_cspec jsonb;
  v_gap boolean := false;
  v_steps jsonb := '[]'::jsonb;
  v_one jsonb;
  v_key text;
  v_num numeric;
  v_range text;
begin
  if p_params is null or jsonb_typeof(p_params) <> 'object' then raise exception 'RF_INVALID_LOT'; end if;
  if p_stage = 'mixing' then
    select * into v_rec from public.rf_recipes r
    where r.is_test = (select private.bom_test_mode()) and r.recipe_code = p_req.recipe_code and r.revision = p_req.recipe_revision;
    -- ล็อตรายชุด (params มี batchNo · 20270307010000): ส่วน 0 (เตรียมวัตถุดิบ) และ 1-3 · ส่วนที่สูตรมีค่ามาตรฐานบังคับ ที่ไม่มีไม่บังคับ (ไม่ส่ง = ไม่ได้ทำ)
    -- ล็อตเดิมทั้งใบเบิก (ไม่มี batchNo): สองขั้นพอดีเหมือนเดิม · ผู้เรียกเป็นผู้ตรวจ batchNo (สร้าง = rf_save_lots · แก้ = ใช้ค่าที่เก็บ)
    -- p_good null (20270309010000) = ล็อตที่ยังบันทึกไม่ครบขั้น: ขั้นท้าย ๆ ที่สูตรบังคับยังขาดได้ แต่ข้ามขั้นไม่ได้ · คืน complete = ครบทุกขั้นที่สูตรบังคับ
    -- Dump temp ของขั้น 1-3 ที่สูตรมีค่ามาตรฐานเทียบด้วยค่าเผื่อ dumpTol เดียวกัน ขั้นไหนหลุด = ล็อตถูก QC Hold · เตรียมวัตถุดิบไม่กัก
    v_batched := p_params ? 'batchNo';
    v_stage_arr := p_params -> 'stages';
    if jsonb_typeof(v_stage_arr) is distinct from 'array' then raise exception 'RF_INVALID_LOT'; end if;
    if not v_batched then
      if jsonb_array_length(v_stage_arr) <> 2 then raise exception 'RF_INVALID_LOT'; end if;
    elsif exists (select 1 from jsonb_array_elements(v_stage_arr) as t(e) where jsonb_typeof(t.e) <> 'object' or coalesce(t.e ->> 'stage', '') not in ('0', '1', '2', '3'))
          or (select count(distinct t.e ->> 'stage') from jsonb_array_elements(v_stage_arr) as t(e)) <> jsonb_array_length(v_stage_arr) then
      raise exception 'RF_INVALID_LOT';
    end if;
    for v_i in 0..3 loop
      continue when not v_batched and v_i not in (1, 2);
      select t.e into v_el from jsonb_array_elements(v_stage_arr) as t(e) where jsonb_typeof(t.e) = 'object' and t.e ->> 'stage' = v_i::text;
      v_found := found;
      select t.e into v_std from jsonb_array_elements(v_rec.stages) as t(e) where t.e ->> 'stage' = v_i::text;
      if not v_found then
        if v_i in (1, 2) or v_std is not null then
          if not v_batched then raise exception 'RF_INVALID_LOT'; end if;
          v_gap := true;
        end if;
        continue;
      end if;
      if v_gap then raise exception 'RF_INVALID_LOT'; end if;
      v_mix := private.bom_num(v_el -> 'mixMin', 'RF_INVALID_LOT', 0, 1440);
      if v_i = 0 then
        if v_mix is null or v_mix <= 0 then raise exception 'RF_INVALID_LOT'; end if;
        v_stages := v_stages || jsonb_build_array(jsonb_build_object('stage', v_i, 'mixMin', v_mix));
        continue;
      end if;
      v_mixer := private.bom_num(v_el -> 'mixerTemp', 'RF_INVALID_LOT', 0, 1000);
      v_dump := private.bom_num(v_el -> 'dumpTemp', 'RF_INVALID_LOT', 0, 1000);
      if v_mixer is null or v_dump is null or v_mix is null or v_mix <= 0 then raise exception 'RF_INVALID_LOT'; end if;
      -- สูตรที่ไม่มีค่ามาตรฐานของขั้น 1 / 2 (ข้อมูลรูปเก่า) บันทึกไม่ได้ แทนที่จะปล่อยผ่านโดยไม่เทียบ
      if v_std is null and v_i in (1, 2) then raise exception 'RF_INVALID_RECIPE'; end if;
      if v_std is not null and abs(v_dump - (v_std ->> 'dumpTemp')::numeric) > v_rec.dump_tol then
        v_reasons := v_reasons || to_jsonb('Dump temp ขั้น ' || v_i || ' ' || trim_scale(v_dump)::text || '°C นอกช่วง '
          || trim_scale((v_std ->> 'dumpTemp')::numeric)::text || '±' || trim_scale(v_rec.dump_tol)::text);
      end if;
      v_stages := v_stages || jsonb_build_array(jsonb_build_object('stage', v_i, 'mixerTemp', v_mixer, 'dumpTemp', v_dump, 'mixMin', v_mix));
    end loop;
    if v_stages = '[]'::jsonb or (v_gap and p_good is not null) then raise exception 'RF_INVALID_LOT'; end if;
    v_issued := coalesce((select sum((e ->> 'actualKg')::numeric) from jsonb_array_elements(p_req.lines) e), 0);
    -- ล็อตรายชุดใช้วัตถุดิบของชุดเดียว (ยอดจ่ายจริง / จำนวนชุดของใบ)
    if v_batched then v_issued := v_issued / p_req.batches; end if;
    if p_good + p_scrap > v_issued + 0.5 then raise exception 'RF_INVALID_LOT'; end if;
    v_out := case when v_batched
      then jsonb_build_object('batchNo', (p_params ->> 'batchNo')::numeric::integer, 'batches', 1, 'stages', v_stages)
      else jsonb_build_object('stages', v_stages, 'batches', p_req.batches) end;
  elsif p_stage = 'extrusion' then
    v_rework := coalesce(private.bom_num(p_params -> 'reworkKg', 'RF_INVALID_LOT', 0, 1000000000), 0);
    v_pct := v_rework / (p_use + v_rework) * 100;
    if v_pct > 10 then raise exception 'RF_INVALID_LOT'; end if;
    if p_params ? 'std' then
    -- ล็อตที่บันทึกตั้งแต่มีใบมาตรฐาน (20270310010000): ค่าที่ใบกำหนดบังคับ ที่เหลือไม่บังคับ · กักเฉพาะขนาดที่มีค่าเผื่อ รอบเครื่องไม่กัก
    v_espec := p_params #> '{std,spec}';
    v_out := jsonb_build_object('reworkKg', v_rework, 'reworkPct', trim_scale(round(v_pct, 2)), 'useKg', p_use, 'std', p_params -> 'std');
    foreach v_key in array array['rpm', 'innerDia', 'outerDia', 'thickness', 'width', 'weightPerM'] loop
      v_num := private.bom_num(p_params -> v_key, 'RF_INVALID_LOT', 0, 1000000);
      if v_num is null then
        if coalesce(v_espec ? v_key, false) then raise exception 'RF_INVALID_LOT'; end if;
        continue;
      end if;
      v_out := v_out || jsonb_build_object(v_key, v_num);
      v_range := case when v_key not in ('rpm', 'weightPerM') then private.rf_pair_out(v_num, v_espec -> v_key) end;
      if v_range is not null then
        v_reasons := v_reasons || to_jsonb((case v_key when 'innerDia' then 'ID ' when 'outerDia' then 'OD ' when 'thickness' then 'ความหนา ' else 'ความกว้าง ' end)
          || trim_scale(v_num)::text || ' mm นอกสเปก ' || v_range);
      end if;
    end loop;
    else
    v_thick := private.bom_num(p_params -> 'thickness', 'RF_INVALID_LOT', 0, 1000000);
    v_width := private.bom_num(p_params -> 'width', 'RF_INVALID_LOT', 0, 1000000);
    v_wpm := private.bom_num(p_params -> 'weightPerM', 'RF_INVALID_LOT', 0, 1000000);
    -- สเปกมิติของสูตรยางที่ WO ผูก (revision ของ WO · 20261129010000): กักเฉพาะค่าที่สูตรกำหนด
    v_espec := null;
    select r.extrusion_spec into v_espec from public.rf_recipes r
    where r.is_test = (select private.bom_test_mode()) and r.recipe_code = p_ord.recipe_code and r.revision = p_ord.recipe_revision;
    -- Part B (20270113010000): ค่าที่วัดบังคับเฉพาะคีย์ที่สเปกของสูตรกำหนด · สูตรที่ไม่มีสเปก / ไม่มีคีย์นั้น = ไม่บังคับ (ไม่ส่ง = ไม่เก็บ)
    if (v_thick is null and coalesce(v_espec ? 'thickness', false))
       or (v_width is null and coalesce(v_espec ? 'width', false))
       or (v_wpm is null and coalesce(v_espec ? 'weightPerM', false)) then
      raise exception 'RF_INVALID_LOT';
    end if;
    if coalesce(v_espec ? 'thickness', false)
       and not private.rf_in_spec(v_thick, (v_espec #>> '{thickness,target}')::numeric, (v_espec #>> '{thickness,tol}')::numeric, null) then
      v_reasons := v_reasons || to_jsonb('ความหนา ' || trim_scale(v_thick)::text || ' mm นอกสเปก ' || trim_scale((v_espec #>> '{thickness,target}')::numeric)::text || '±' || trim_scale((v_espec #>> '{thickness,tol}')::numeric)::text);
    end if;
    if coalesce(v_espec ? 'width', false)
       and not private.rf_in_spec(v_width, (v_espec #>> '{width,target}')::numeric, (v_espec #>> '{width,tol}')::numeric, null) then
      v_reasons := v_reasons || to_jsonb('ความกว้าง ' || trim_scale(v_width)::text || ' mm นอกสเปก ' || trim_scale((v_espec #>> '{width,target}')::numeric)::text || '±' || trim_scale((v_espec #>> '{width,tol}')::numeric)::text);
    end if;
    if coalesce(v_espec ? 'weightPerM', false)
       and not private.rf_in_spec(v_wpm, (v_espec #>> '{weightPerM,target}')::numeric, (v_espec #>> '{weightPerM,tol}')::numeric, null) then
      v_reasons := v_reasons || to_jsonb('น้ำหนักต่อเมตร ' || trim_scale(v_wpm)::text || ' g/m นอกสเปก ' || trim_scale((v_espec #>> '{weightPerM,target}')::numeric)::text || '±' || trim_scale((v_espec #>> '{weightPerM,tol}')::numeric)::text);
    end if;
    v_out := jsonb_build_object('reworkKg', v_rework, 'reworkPct', trim_scale(round(v_pct, 2)), 'useKg', p_use)
      || (case when v_thick is null then '{}'::jsonb else jsonb_build_object('thickness', v_thick) end)
      || (case when v_width is null then '{}'::jsonb else jsonb_build_object('width', v_width) end)
      || (case when v_wpm is null then '{}'::jsonb else jsonb_build_object('weightPerM', v_wpm) end);
    end if;
  elsif p_stage = 'curing' then
    if p_good + p_scrap > p_use + 0.000000001 then raise exception 'RF_INVALID_LOT'; end if;
    -- rf_cure_specs ใช้กับล็อต / ขั้นเดิมที่ไม่มี std เท่านั้น (private.rf_cure_step)
    if p_params ?| array['method', 'steps'] then
      select s.cure into v_cspec from public.rf_cure_specs s
      where s.is_test = (select private.bom_test_mode()) and s.item_code = private.rf_order_item_code(p_ord);
    end if;
    -- วิธีอบ (20270308010000): params มี method = ล็อตใหม่ เทียบสเปกของสินค้าของ WO และวิธีนั้น เฉพาะคีย์ที่กำหนด (ไม่มีสเปก = ไม่กัก)
    if p_params ? 'steps' then
      -- Oven ต่อด้วย HCM ในล็อตเดียว (20270309010000): Oven อย่างเดียว = ยังไม่ครบขั้น (p_good null) · ครบสองขั้นจึงมียอด
      if jsonb_typeof(p_params -> 'steps') <> 'array' then raise exception 'RF_INVALID_LOT'; end if;
      v_gap := jsonb_array_length(p_params -> 'steps') = 1;
      if jsonb_array_length(p_params -> 'steps') not in (1, 2) or v_gap is distinct from (p_good is null) then raise exception 'RF_INVALID_LOT'; end if;
      for v_i in 0 .. jsonb_array_length(p_params -> 'steps') - 1 loop
        v_el := p_params -> 'steps' -> v_i;
        v_method := case v_i when 0 then 'oven' else 'hcm' end;
        if jsonb_typeof(v_el) <> 'object' or v_el ->> 'method' is distinct from v_method then raise exception 'RF_INVALID_LOT'; end if;
        v_one := private.rf_cure_step(v_method, v_el, v_cspec -> v_method, case v_i when 0 then 'Oven ' else 'HCM ' end);
        v_reasons := v_reasons || (v_one -> 'reasons');
        v_steps := v_steps || jsonb_build_array((v_one -> 'params') || jsonb_build_object('moldId', v_el -> 'moldId'));
      end loop;
      v_out := jsonb_build_object('route', 'oven_hcm', 'steps', v_steps);
    elsif p_params ? 'method' then
      if jsonb_typeof(p_params -> 'method') <> 'string' then raise exception 'RF_INVALID_LOT'; end if;
      v_method := p_params ->> 'method';
      v_one := private.rf_cure_step(v_method, p_params, v_cspec -> v_method, '');
      v_reasons := v_one -> 'reasons';
      v_out := v_one -> 'params';
    else
      -- ล็อตอบเดิมที่ไม่มีวิธีอบ (บันทึกก่อน 20270308010000 · ใช้ตอนแก้ไขเท่านั้น): ค่าคงที่เดิม
      v_temp := private.bom_num(p_params -> 'temp', 'RF_INVALID_LOT', 0, 1000000);
      v_time := private.bom_num(p_params -> 'time', 'RF_INVALID_LOT', 0, 1000000);
      v_press := private.bom_num(p_params -> 'pressure', 'RF_INVALID_LOT', 0, 1000000);
      if v_temp is null or v_time is null or v_press is null then raise exception 'RF_INVALID_LOT'; end if;
      if not private.rf_in_spec(v_temp, 200, 6, null) then
        v_reasons := v_reasons || to_jsonb('อุณหภูมิอบ ' || trim_scale(v_temp)::text || ' °C นอกสเปก');
      end if;
      if not private.rf_in_spec(v_time, 150, 10, null) then
        v_reasons := v_reasons || to_jsonb('เวลาอบ ' || trim_scale(v_time)::text || ' s นอกสเปก');
      end if;
      if not private.rf_in_spec(v_press, 150, 15, null) then
        v_reasons := v_reasons || to_jsonb('ความดัน ' || trim_scale(v_press)::text || ' bar นอกสเปก');
      end if;
      v_out := jsonb_build_object('temp', v_temp, 'time', v_time, 'pressure', v_press);
    end if;
  elsif p_stage = 'finishing' then
    -- กล่องเกิดเมื่อของไปหาลูกค้า (p_boxed: perBox บังคับ > 0) · ยางเส้นยาวที่ไป SR และล็อตกักของ WO ที่ผูกงานไม่มีกล่อง (perBox ไม่บังคับ ส่งมาต้อง > 0)
    v_perbox := private.bom_num(p_params -> 'perBox', 'RF_INVALID_LOT', 0, 1000000000);
    if v_perbox is null then
      if coalesce(p_boxed, false) then raise exception 'RF_INVALID_LOT'; end if;
    elsif v_perbox <= 0 then
      raise exception 'RF_INVALID_LOT';
    end if;
    if p_good + p_scrap > p_use + 0.000000001 then raise exception 'RF_INVALID_LOT'; end if;
    if coalesce(p_boxed, false) then
      v_boxes := case when p_good > 0 then ceil(p_good / v_perbox)::integer else 0 end;
      if v_boxes > 1000 then raise exception 'RF_INVALID_LOT'; end if;
      v_out := jsonb_build_object('perBox', v_perbox);
    else
      v_boxes := 0;
      v_out := case when v_perbox is null then '{}'::jsonb else jsonb_build_object('perBox', v_perbox) end;
    end if;
  else
    raise exception 'RF_INVALID_LOT';
  end if;
  return jsonb_build_object('params', v_out, 'reasons', v_reasons, 'boxes', v_boxes, 'complete', not v_gap);
end;
$$;
revoke all on function private.rf_lot_values(text, jsonb, numeric, numeric, numeric, public.rf_requisitions, public.rf_orders, boolean) from public, anon, authenticated;

-- private.rf_add_step(...) จาก 20270309010000 (HCM หลัง Oven: 4 ตู้ เทียบใบมาตรฐานที่ใช้งานอยู่ตอนบันทึกขั้นนี้)
create or replace function private.rf_add_step(
  p_actor_name text, p_old public.rf_lots, p_row jsonb, p_base bigint, p_cur bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ord public.rf_orders%rowtype;
  v_req public.rf_requisitions%rowtype;
  v_rec public.rf_recipes%rowtype;
  v_mold public.rf_molds%rowtype;
  v_new public.rf_lots%rowtype;
  v_params jsonb := coalesce(p_row -> 'params', '{}'::jsonb);
  v_machine text := private.bom_text(p_row, 'machine', 120, 0, 'RF_INVALID_LOT');
  v_shift text := private.bom_text(p_row, 'shift', 10, 0, 'RF_INVALID_LOT');
  v_sreason text := private.bom_text(p_row, 'scrapReason', 200, 0, 'RF_INVALID_LOT');
  v_good numeric := private.bom_num(p_row -> 'goodQty', 'RF_INVALID_LOT', 0, 1000000000);
  v_scrap numeric := coalesce(private.bom_num(p_row -> 'scrapQty', 'RF_INVALID_LOT', 0, 1000000000), 0);
  v_vals jsonb;
  v_one jsonb;
  v_step jsonb;
  v_out jsonb;
  v_reasons jsonb;
  v_ncrs jsonb;
  v_done boolean := true;
  v_ready timestamptz := p_old.ready_at;
begin
  if p_old.cancelled_at is not null or not p_old.in_progress then
    perform private.rf_fail(p_old.changed_version, p_base, p_cur, 'RF_INVALID_TRANSITION');
  end if;
  if p_old.ready_at > now() then raise exception 'RF_RESTING'; end if;
  select * into v_ord from public.rf_orders o where o.is_test = (select private.bom_test_mode()) and o.wo_no = p_old.order_no for update;
  if not found then raise exception 'RF_INVALID_LOT'; end if;
  if v_ord.status not in ('released', 'in_progress', 'on_hold') then
    perform private.rf_fail(v_ord.changed_version, p_base, p_cur, 'RF_INVALID_TRANSITION');
  end if;

  if p_old.stage = 'mixing' then
    select * into v_req from public.rf_requisitions q
    where q.is_test = (select private.bom_test_mode())
      and q.req_no = (select s.e ->> 'id' from jsonb_array_elements(p_old.sources) as s(e) where s.e ->> 'type' = 'requisition' limit 1)
    for update;
    if not found then raise exception 'RF_INVALID_LOT'; end if;
    -- เคมีของชุดนี้อยู่ในยางแล้ว ใบที่รับคืนเคมีของชุดอื่นไปแล้วยังทำชุดนี้ต่อได้ (ใบคง issued)
    if v_req.status <> 'issued' then perform private.rf_fail(v_req.changed_version, p_base, p_cur, 'RF_INVALID_TRANSITION'); end if;
    select * into v_rec from public.rf_recipes r
    where r.is_test = (select private.bom_test_mode()) and r.recipe_code = v_req.recipe_code and r.revision = v_req.recipe_revision;
    v_vals := private.rf_mix_steps(p_old.params, v_params, v_req, v_rec, v_good, v_scrap, p_actor_name, v_machine, v_shift);
    v_out := v_vals -> 'params';
    v_reasons := v_vals -> 'reasons';
    v_done := (v_vals ->> 'complete')::boolean;
    v_ready := now() + (v_vals ->> 'rest')::double precision * interval '1 hour';
  else
    -- HCM หลัง Oven: ทั้งยอดที่เข้า Oven อยู่ในล็อตเดียวกัน · Oven ที่บันทึกแล้วคงผลเทียบสเปก ณ ตอนนั้น (hold_reasons ของล็อต)
    if jsonb_array_length(v_params -> 'steps') <> jsonb_array_length(p_old.params -> 'steps') + 1 then raise exception 'RF_INVALID_LOT'; end if;
    v_one := v_params -> 'steps' -> -1;
    if jsonb_typeof(v_one) <> 'object' or v_one ->> 'method' is distinct from 'hcm' or v_good is null then raise exception 'RF_INVALID_LOT'; end if;
    select * into v_mold from public.rf_molds m
    where m.is_test = (select private.bom_test_mode()) and m.mold_no = private.bom_text(p_row, 'moldId', 60, 1, 'RF_INVALID_LOT') for update;
    if not found then raise exception 'RF_INVALID_LOT'; end if;
    if v_good + v_scrap > (p_old.sources #>> '{0,qty}')::numeric + 0.000000001 then raise exception 'RF_INVALID_LOT'; end if;
    -- ใบมาตรฐาน (20270310010000): std ของเซิร์ฟเวอร์ทับที่ client ส่งมาเสมอ
    v_vals := private.rf_cure_step('hcm', v_one || jsonb_build_object('std', private.rf_lot_std(v_ord, v_one -> 'std', 'hcm', p_base, p_cur, p_old.params #> '{steps,0,std}')), null, '');
    v_step := (v_vals -> 'params') || jsonb_build_object('moldId', v_mold.mold_no, 'at', private.bom_ms(now()), 'by', p_actor_name, 'shift', v_shift);
    v_out := p_old.params || jsonb_build_object('steps', (p_old.params -> 'steps') || jsonb_build_array(v_step));
    v_reasons := p_old.hold_reasons || (v_vals -> 'reasons');
    v_machine := v_mold.name;
  end if;

  if v_done then
    -- NCR ที่เปิดไว้ระหว่างที่ล็อตยังไม่ครบขั้น: ล็อตที่เสร็จต้องกัก ไม่ใช่ผ่าน
    v_ncrs := coalesce((select jsonb_agg('เปิด ' || n.ncr_no order by n.ncr_no collate "C") from public.rf_ncrs n
                        where n.is_test = (select private.bom_test_mode()) and n.lot_no = p_old.lot_no and n.status <> 'closed'), '[]'::jsonb);
    v_reasons := v_reasons || v_ncrs;
  end if;
  update public.rf_lots set
    in_progress = not v_done,
    machine = v_machine,
    shift = v_shift,
    mold_id = coalesce(v_mold.mold_no, mold_id),
    params = v_out,
    good_qty = case when v_done then v_good else 0 end,
    scrap_qty = case when v_done then v_scrap else 0 end,
    scrap_reason = case when v_done then v_sreason else scrap_reason end,
    qc = case when not v_done then null when jsonb_array_length(v_reasons) > 0 then 'hold' else 'pass' end,
    hold_reasons = v_reasons,
    ready_at = v_ready,
    updated_at = now()
  where id = p_old.id
  returning * into v_new;

  if p_old.stage = 'curing' then
    perform private.rf_cure_usage(p_old, v_new);
  elsif v_done and (select count(*) from private.rf_mixing_lots(v_req) l where not l.in_progress) >= v_req.batches then
    update public.rf_requisitions set status = 'consumed', consumed_by_lot = p_old.lot_no, updated_at = now() where id = v_req.id;
  end if;
end;
$$;
revoke all on function private.rf_add_step(text, public.rf_lots, jsonb, bigint, bigint) from public, anon, authenticated;

-- 7. ล็อตของสถานี ---------------------------------------------------------------------------------------------------------------------
-- private.rf_save_lots(...) จาก 20270309010000 (ล็อตฉีดและอบใหม่เก็บใบมาตรฐานที่ใช้ · เส้นทางอบมาจากใบ · นอกนั้นคงเดิม)
create or replace function private.rf_save_lots(
  p_actor public.employees, p_actor_name text, p_may boolean, p_may_close boolean, p_action text, p_rows jsonb, p_base bigint, p_cur bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_seen text[] := '{}';
  v_no text;
  v_old public.rf_lots%rowtype;
  v_stage text;
  v_prefix text;
  v_params jsonb;
  v_srcs jsonb;
  v_src jsonb;
  v_src_id text;
  v_use numeric;
  v_machine text;
  v_shift text;
  v_reason text;
  v_good numeric;
  v_scrap numeric;
  v_order_no text;
  v_req public.rf_requisitions%rowtype;
  v_rec public.rf_recipes%rowtype;
  v_tr public.rf_transfers%rowtype;
  v_ord public.rf_orders%rowtype;
  v_mold public.rf_molds%rowtype;
  v_mold_id text;
  v_vals jsonb;
  v_i integer;
  v_reasons jsonb;
  v_qc text;
  v_ready timestamptz;
  v_uom text;
  v_out jsonb;
  v_sources jsonb;
  v_grade text;
  v_perbox numeric;
  v_boxes integer;
  v_cid text;
  v_flot public.rf_lots%rowtype;
  v_res jsonb;
  v_jobs integer := 0;
  v_orders integer := 0;
  v_linked boolean;
  v_rods integer := 0;
  v_dest text;
  v_boxed boolean;
  v_bno numeric;
  v_full boolean;
  v_key text;
  v_last integer;
  v_skip jsonb;
  v_src_type text;
  v_slot public.rf_lots%rowtype;
  v_done boolean;
  v_std jsonb;
  v_two boolean;
  v_step jsonb;
  v_auto jsonb;
begin
  for v_row in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(v_row) <> 'object' then raise exception 'RF_INVALID_LOT'; end if;
    v_no := private.bom_text(v_row, 'id', 60, 1, 'RF_INVALID_LOT');
    if v_no !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$' or v_no = any (v_seen) then raise exception 'RF_INVALID_LOT'; end if;
    v_seen := v_seen || v_no;

    select * into v_old from public.rf_lots l where l.is_test = (select private.bom_test_mode()) and l.lot_no = v_no;
    if found then
      -- เลขล็อตซ้ำกับที่คนอื่นเพิ่งสร้าง (เวลาสร้างต่างกัน) = ชน
      if private.rf_created_differs(v_row, array['createdAt'], v_old.created_at) then
        perform private.rf_fail(v_old.changed_version, p_base, p_cur, 'RF_CONFLICT');
      end if;
      -- ล็อตเดิม: ข้ามเวลาบ่ม (endRest) และบันทึกขั้นถัดไปเท่านั้น ช่องอื่นเป็นของเซิร์ฟเวอร์ (แก้ / ยกเลิกล็อตใช้ correctLot / cancelLot ของ app_rf_save · 20270113010000)
      if p_action = 'endRest' and v_old.ready_at is not null and jsonb_typeof(v_row -> 'readyAt') = 'number'
         and (v_row ->> 'readyAt')::numeric <> private.bom_ms(v_old.ready_at) then
        if v_old.changed_version > p_base and v_old.changed_version <= p_cur then raise exception 'RF_STALE'; end if;
        -- ข้ามเวลาบ่ม (20261128010000): หัวหน้า RB (private.rf_is_rb_head รวมผู้ช่วยผู้จัดการโรงงานขึ้นไปและ admin) หรือแผนก QA (private.rf_is_qa) เท่านั้น
        -- พนักงาน RB ทั่วไปและกลุ่มวางแผนที่ไม่ใช่สองกลุ่มนี้ = RF_FORBIDDEN · เหตุผล 3-300 ตัวอักษร (params.skipRest.reason ของแถวที่ส่งมา ไม่มี/สั้น/ยาวเกิน = RF_INVALID_LOT)
        -- เซิร์ฟเวอร์เก็บ { by, reason, at } ไว้ที่ params.skipRest ของล็อต (ผู้ทำและเวลาเซิร์ฟเวอร์ตั้ง ไม่เชื่อ client) · ล็อตที่บ่มครบแล้วไม่เขียนอะไร
        if not (private.rf_is_rb_head(p_actor) or private.rf_is_qa(p_actor)) then raise exception 'RF_FORBIDDEN'; end if;
        -- ล็อตที่บันทึกทีละขั้น (20270309010000 · ขั้นมี at): เก็บที่ขั้นล่าสุด แยกทุกครั้งที่ข้าม · ล็อตเดิมเก็บที่ params.skipRest ตามเดิม
        v_reason := private.bom_text(coalesce(nullif(v_row #> '{params,skipRest}', 'null'::jsonb), v_row #> '{params,stages}' -> -1 -> 'skipRest'), 'reason', 300, 3, 'RF_INVALID_LOT');
        v_skip := jsonb_build_object('by', p_actor_name, 'reason', v_reason, 'at', private.bom_ms(now()));
        v_last := case when coalesce(v_old.params #> '{stages}' -> -1 ? 'at', false) then jsonb_array_length(v_old.params -> 'stages') - 1 end;
        update public.rf_lots set
          ready_at = now(),
          params = case when v_last is null then params || jsonb_build_object('skipRest', v_skip)
                        else jsonb_set(params, array['stages', v_last::text, 'skipRest'], v_skip) end,
          updated_at = now()
        where id = v_old.id and ready_at > now();
      -- ขั้นถัดไปของล็อตที่ยังไม่ครบขั้น (20270309010000): ล็อตของสถานีเดียวกับคำสั่งบันทึก · ล็อตเปลี่ยนหลังเวอร์ชันฐาน = มีคนบันทึกขั้นนี้ไปก่อน (RF_STALE)
      elsif (p_action = 'recordMixing' and v_old.stage = 'mixing') or (p_action = 'recordCuring' and v_old.stage = 'curing') then
        if v_old.changed_version > p_base and v_old.changed_version <= p_cur then raise exception 'RF_STALE'; end if;
        v_key := case v_old.stage when 'mixing' then 'stages' else 'steps' end;
        -- ขั้นไม่มากกว่าที่เก็บ = สำเนา ไม่เขียนอะไร
        continue when jsonb_typeof(v_row #> array['params', v_key]) is distinct from 'array'
          or jsonb_array_length(v_row #> array['params', v_key]) <= coalesce(jsonb_array_length(v_old.params -> v_key), 0);
        if not p_may then raise exception 'RF_FORBIDDEN'; end if;
        perform private.rf_add_step(p_actor_name, v_old, v_row, p_base, p_cur);
      end if;
      continue;
    end if;

    -- ล็อตใหม่ -------------------------------------------------------------------------------
    if not p_may then raise exception 'RF_FORBIDDEN'; end if;
    v_stage := private.bom_text(v_row, 'stage', 12, 1, 'RF_INVALID_LOT');
    if v_stage not in ('mixing', 'extrusion', 'curing', 'finishing') then raise exception 'RF_INVALID_LOT'; end if;
    v_prefix := case v_stage when 'mixing' then 'MX' when 'extrusion' then 'EX' when 'curing' then 'CU' else 'FN' end;
    if v_no !~ ('^' || v_prefix || '-[A-Za-z0-9._-]{1,50}$') then raise exception 'RF_INVALID_LOT'; end if;
    v_params := coalesce(v_row -> 'params', '{}'::jsonb);
    if jsonb_typeof(v_params) <> 'object' then raise exception 'RF_INVALID_LOT'; end if;
    v_machine := private.bom_text(v_row, 'machine', 120, 0, 'RF_INVALID_LOT');
    v_shift := private.bom_text(v_row, 'shift', 10, 0, 'RF_INVALID_LOT');
    v_reason := private.bom_text(v_row, 'scrapReason', 200, 0, 'RF_INVALID_LOT');
    v_good := private.bom_num(v_row -> 'goodQty', 'RF_INVALID_LOT', 0, 1000000000);
    v_scrap := coalesce(private.bom_num(v_row -> 'scrapQty', 'RF_INVALID_LOT', 0, 1000000000), 0);
    if v_good is null then raise exception 'RF_INVALID_LOT'; end if;
    v_srcs := v_row -> 'sources';
    if jsonb_typeof(v_srcs) is distinct from 'array' then raise exception 'RF_INVALID_LOT'; end if;
    -- แหล่งเดียวต่อล็อต: ใบเบิก (ผสม) · ล็อตของสถานีก่อนหน้า หรือใบส่งมอบเดิมที่ยังเหลือ (สถานีอื่น · 20270309010000)
    v_src := null;
    select (array_agg(t.e))[1], count(*)::integer into v_src, v_i from jsonb_array_elements(v_srcs) as t(e)
    where jsonb_typeof(t.e) = 'object'
      and coalesce(t.e ->> 'type', t.e ->> 'kind') = any (case when v_stage = 'mixing' then array['requisition'] else array['lot', 'transfer'] end);
    if v_src is null or v_i <> 1 then raise exception 'RF_INVALID_LOT'; end if;
    v_src_type := coalesce(v_src ->> 'type', v_src ->> 'kind');
    v_src_id := private.bom_text(v_src, 'id', 60, 1, 'RF_INVALID_LOT');
    v_reasons := '[]'::jsonb;
    v_mold_id := null;
    v_ready := null;
    v_grade := '';
    v_boxes := null;
    v_rec := null;
    v_linked := false;
    v_dest := null;
    v_done := true;
    v_tr := null;
    v_slot := null;

    if v_stage = 'mixing' then
      select * into v_req from public.rf_requisitions q where q.is_test = (select private.bom_test_mode()) and q.req_no = v_src_id for update;
      if not found then raise exception 'RF_INVALID_LOT'; end if;
      -- ใบเบิกที่ยกเลิก (20270113010000) ไม่ใช่ issued จึงผสมไม่ได้ตามเดิม
      if v_req.status <> 'issued' then
        perform private.rf_fail(v_req.changed_version, p_base, p_cur, 'RF_INVALID_TRANSITION');
      end if;
      v_order_no := v_req.order_no;
      select * into v_rec from public.rf_recipes r where r.is_test = (select private.bom_test_mode()) and r.recipe_code = v_req.recipe_code and r.revision = v_req.recipe_revision;
      -- ล็อตผสมใหม่ = หนึ่งชุด (20270307010000): batchNo จำนวนเต็ม 1..batches ของใบ ที่ยังไม่มีล็อตผสมที่ใช้งานถืออยู่ (ล็อตเดิมทั้งใบถือทุกชุด)
      -- ล็อตที่ insert ก่อนหน้าในคำสั่งเดียวกันถูกนับด้วย · ใบถูกแก้หลังเวอร์ชันฐาน = RF_STALE
      if jsonb_typeof(v_params -> 'batchNo') is distinct from 'number' then raise exception 'RF_INVALID_LOT'; end if;
      v_bno := (v_params ->> 'batchNo')::numeric;
      if v_bno <> trunc(v_bno) then raise exception 'RF_INVALID_LOT'; end if;
      if v_bno < 1 or v_bno > v_req.batches
         or exists (select 1 from private.rf_mixing_lots(v_req) l where not (l.params ? 'batchNo') or (l.params ->> 'batchNo')::numeric = v_bno) then
        perform private.rf_fail(v_req.changed_version, p_base, p_cur, 'RF_INVALID_LOT');
      end if;
      -- บันทึกทีละขั้น (20270309010000): ค่าที่วัด เหตุผลกัก ยอดเทียบที่จ่ายจริงต่อชุด + 0.5 kg เมื่อครบขั้น และเวลาตากหลังขั้นล่าสุด: private.rf_mix_steps
      v_vals := private.rf_mix_steps('{}'::jsonb, v_params, v_req, v_rec, v_good, v_scrap, p_actor_name, v_machine, v_shift);
      v_done := (v_vals ->> 'complete')::boolean;
      v_reasons := v_vals -> 'reasons';
      v_out := v_vals -> 'params';
      v_uom := 'kg';
      v_ready := now() + (v_vals ->> 'rest')::double precision * interval '1 hour';
      v_sources := jsonb_build_array(jsonb_build_object('type', 'requisition', 'id', v_req.req_no));
    else
      v_use := private.bom_num(v_src -> 'qty', 'RF_INVALID_LOT', 0, 1000000000);
      if v_use is null or v_use <= 0 then raise exception 'RF_INVALID_LOT'; end if;
      if v_src_type = 'lot' then
      -- หยิบจากล็อตของสถานีก่อนหน้าโดยตรง (20270309010000): ล็อกแถว · ครบขั้น QC ผ่าน ตากครบ และเหลือพอ (ล็อตที่ insert ก่อนหน้าในคำสั่งเดียวกันถูกนับด้วย)
      select * into v_slot from public.rf_lots l where l.is_test = (select private.bom_test_mode()) and l.lot_no = v_src_id for update;
      if not found or v_slot.stage <> (case v_stage when 'extrusion' then 'mixing' when 'curing' then 'extrusion' else 'curing' end) then raise exception 'RF_INVALID_LOT'; end if;
      if v_slot.cancelled_at is not null or v_slot.in_progress then
        perform private.rf_fail(v_slot.changed_version, p_base, p_cur, 'RF_INVALID_TRANSITION');
      end if;
      if v_slot.qc is distinct from 'pass' or v_use > round(v_slot.good_qty - v_slot.transferred_qty, 3) + 0.000000001 then
        perform private.rf_fail(v_slot.changed_version, p_base, p_cur, 'RF_INVALID_LOT');
      end if;
      if v_slot.ready_at > now() then perform private.rf_fail(v_slot.changed_version, p_base, p_cur, 'RF_RESTING'); end if;
      v_order_no := v_slot.order_no;
      else
      -- ใบส่งมอบเดิมที่รับมอบแล้วและส่งมาสถานีนี้ (ใบที่ยกเลิกไม่ใช่ received จึงใช้ไม่ได้ตามเดิม)
      select * into v_tr from public.rf_transfers t where t.is_test = (select private.bom_test_mode()) and t.transfer_no = v_src_id for update;
      if not found or v_tr.to_stage <> v_stage then raise exception 'RF_INVALID_LOT'; end if;
      if v_tr.status <> 'received' then
        perform private.rf_fail(v_tr.changed_version, p_base, p_cur, 'RF_INVALID_TRANSITION');
      end if;
      if v_use > v_tr.remaining + 0.000000001 then
        perform private.rf_fail(v_tr.changed_version, p_base, p_cur, 'RF_INVALID_LOT');
      end if;
      v_order_no := v_tr.order_no;
      end if;
      select * into v_ord from public.rf_orders o where o.is_test = (select private.bom_test_mode()) and o.wo_no = v_order_no;
      v_uom := v_ord.uom;
      v_sources := jsonb_build_array(case when v_src_type = 'lot' then jsonb_build_object('type', 'lot', 'id', v_slot.lot_no, 'lotId', v_slot.lot_no, 'qty', v_use)
        else jsonb_build_object('type', 'transfer', 'id', v_tr.transfer_no, 'lotId', v_tr.lot_no, 'qty', v_use) end);

      if v_stage = 'extrusion' then
        v_mold_id := private.bom_text(v_row, 'dieId', 60, 1, 'RF_INVALID_LOT');
        select * into v_mold from public.rf_molds m where m.is_test = (select private.bom_test_mode()) and m.mold_no = v_mold_id for update;
        if not found then raise exception 'RF_INVALID_LOT'; end if;
        -- rework ไม่เกิน 10% · รอบเครื่องและขนาดยางดิบตามใบมาตรฐาน (20270310010000 · ไม่มีใบ = ไม่บังคับ ไม่กัก): private.rf_lot_values
        v_params := v_params || jsonb_build_object('std', private.rf_lot_std(v_ord, v_params -> 'std', 'extrusion', p_base, p_cur));
        v_vals := private.rf_lot_values('extrusion', v_params, v_good, v_scrap, v_use, v_req, v_ord, false);
        v_reasons := v_vals -> 'reasons';
        v_out := v_vals -> 'params';
      elsif v_stage = 'curing' then
        v_mold_id := private.bom_text(v_row, 'moldId', 60, 1, 'RF_INVALID_LOT');
        select * into v_mold from public.rf_molds m where m.is_test = (select private.bom_test_mode()) and m.mold_no = v_mold_id for update;
        if not found then raise exception 'RF_INVALID_LOT'; end if;
        -- วิธีอบบังคับสำหรับล็อตใหม่ (20270308010000) · ยอดไม่เกินที่ใช้ · Oven อุณหภูมิ + เวลา · HCM 4 ตู้ อุณหภูมิ + ความเร็วสายพาน: private.rf_lot_values
        -- เส้นทางอบมาจากใบมาตรฐาน (20270310010000): มีใบ = เริ่มที่ Oven เสมอ ใบที่มีค่า HCM = Oven ต่อด้วย HCM · ไม่มีใบ = ผู้บันทึกเลือก Oven / HCM / Oven ต่อด้วย HCM
        --   Oven ต่อด้วย HCM = บันทึก Oven ก่อน (ยอด 0 ยังไม่ครบขั้น) แล้วต่อ HCM ในล็อตเดียวกัน (private.rf_add_step)
        --   client ที่ถือใบเก่า = RF_STALE (ใบเปลี่ยนหลังเวอร์ชันฐาน · private.rf_lot_std)
        v_step := v_params;
        if v_params ? 'steps' then
          if jsonb_typeof(v_params -> 'steps') <> 'array' or jsonb_array_length(v_params -> 'steps') <> 1 or jsonb_typeof(v_params -> 'steps' -> 0) <> 'object' then raise exception 'RF_INVALID_LOT'; end if;
          v_step := v_params -> 'steps' -> 0;
        end if;
        if coalesce(v_step ->> 'method', '') not in ('oven', 'hcm') then raise exception 'RF_INVALID_LOT'; end if;
        v_std := private.rf_lot_std(v_ord, v_step -> 'std', 'oven', p_base, p_cur);
        v_done := not (v_params ? 'steps');
        if v_std is not null then
          select s.content ? 'hcm' into v_two from public.rf_standards s where s.is_test = (select private.bom_test_mode()) and s.std_no = v_std ->> 'id';
          if v_step ->> 'method' <> 'oven' or v_done = v_two then raise exception 'RF_INVALID_LOT'; end if;
        end if;
        v_step := v_step || jsonb_build_object('std', v_std);
        if not v_done and (v_good > 0 or v_scrap > 0) then raise exception 'RF_INVALID_LOT'; end if;
        v_vals := private.rf_lot_values('curing', case when v_done then v_step else jsonb_build_object('steps', jsonb_build_array(v_step || jsonb_build_object('moldId', v_mold.mold_no))) end,
                                        case when v_done then v_good end, v_scrap, v_use, v_req, v_ord, false);
        v_reasons := v_vals -> 'reasons';
        v_out := v_vals -> 'params';
        v_auto := private.rf_auto_keys(v_step -> 'auto', case when v_done then v_out else v_out #> '{steps,0}' end,
          (select jsonb_object_agg(e.key, e.value -> 'target') from jsonb_each(coalesce(v_std -> 'spec', '{}'::jsonb)) e), array['temp', 'time']);
        v_auto := case when v_auto is null then '{}'::jsonb else jsonb_build_object('auto', v_auto) end;
        v_out := case when v_done then v_out || v_auto
          else jsonb_set(v_out, '{steps,0}', (v_out #> '{steps,0}') || jsonb_build_object('at', private.bom_ms(now()), 'by', p_actor_name, 'shift', v_shift) || v_auto) end;
        v_machine := v_mold.name;
      else
        -- ปลายทางของล็อตตกแต่ง (20261207010000): ผลผ่านไปคลังยางเส้นยาว SR (sr · เฉพาะ WO ที่ผูกงาน BOM) หรือส่งมอบให้ลูกค้าผ่านคลังสินค้าสำเร็จรูป WH (customer)
        --   ไม่ส่งปลายทาง = WO ที่ผูกงานไป sr (เหมือน Pilot รุ่นก่อน) · WO ที่ไม่ผูกงานไป customer เสมอ (ส่ง sr มา = RF_INVALID_LOT)
        --   ผล hold / fail ไม่มีปลายทาง (ส่งมา = RF_INVALID_LOT) · QA ปล่อยภายหลังเลือกตามการผูกงาน (rf_save_qc)
        v_linked := coalesce(private.bom_rod_wo_linked(v_ord), false);
        v_qc := coalesce(nullif(private.bom_text(v_row, 'qc', 10, 0, 'RF_INVALID_LOT'), ''), 'pass');
        if v_qc not in ('pass', 'hold', 'fail') then raise exception 'RF_INVALID_LOT'; end if;
        v_dest := nullif(private.bom_text(v_row, 'destination', 10, 0, 'RF_INVALID_LOT'), '');
        if v_qc = 'pass' then
          v_dest := coalesce(v_dest, case when v_linked then 'sr' else 'customer' end);
          if v_dest not in ('sr', 'customer') or (v_dest = 'sr' and not v_linked) then raise exception 'RF_INVALID_LOT'; end if;
        elsif v_dest is not null then
          raise exception 'RF_INVALID_LOT';
        end if;
        -- กล่องเกิดเมื่อของไปหาลูกค้า: WO ที่ไม่ผูกงานทุกผล หรือ WO ที่ผูกงานที่เลือก customer (perBox บังคับ > 0)
        -- ยางเส้นยาวที่ไป SR และล็อตกักของ WO ที่ผูกงานไม่มีกล่อง (boxes = 0 perBox ไม่บังคับ ส่งมาต้อง > 0) · ยอดไม่เกินที่ใช้ · ไม่เกิน 1,000 กล่อง: private.rf_lot_values
        v_boxed := not v_linked or coalesce(v_dest = 'customer', false);
        v_vals := private.rf_lot_values('finishing', v_params, v_good, v_scrap, v_use, v_req, v_ord, v_boxed);
        v_out := v_vals -> 'params';
        v_boxes := (v_vals ->> 'boxes')::integer;
        v_perbox := (v_out ->> 'perBox')::numeric;
        v_grade := coalesce(nullif(private.bom_text(v_row, 'grade', 20, 0, 'RF_INVALID_LOT'), ''), 'A');
      end if;
    end if;

    -- ล็อตที่ client ระบุใบสั่งผลิตต่างจากเอกสารต้นทาง = ผิด
    v_cid := nullif(private.bom_text(v_row, 'orderId', 40, 0, 'RF_INVALID_LOT'), '');
    if v_cid is not null and v_cid <> v_order_no then raise exception 'RF_INVALID_LOT'; end if;

    -- บันทึกล็อตของสถานีไหนก็ได้เฉพาะใบ WO ที่ released / in_progress / on_hold (planned / completed / cancelled = RF_INVALID_TRANSITION)
    -- ข้อยกเว้นเดียว: ล็อตตกแต่งที่ client ปิดใบเป็น completed ในคำสั่งเดียวกัน (ใบถูกประทับด้วยเวอร์ชันของคำสั่งนี้ เพราะ client ปิดใบเองเมื่อครบเป้า)
    select * into v_ord from public.rf_orders o where o.is_test = (select private.bom_test_mode()) and o.wo_no = v_order_no for update;
    if not found then raise exception 'RF_INVALID_LOT'; end if;
    -- 20261227010000: ล็อตตกแต่งของ WO ที่ยกเลิกพร้อมใบที่ฝ่ายวางแผนเลือกหยุด (private.rf_wo_sales_stopped) บันทึกได้ · ผล pass ไปที่ SR เท่านั้น
    --   (ยางเส้นยาวรอรับ → SR รับเข้าเป็นสต็อกกลาง private.bom_rod_credit) · WO cancelled อื่นและสถานีอื่น = RF_INVALID_TRANSITION ตามเดิม
    if v_ord.status not in ('released', 'in_progress', 'on_hold')
       and not (v_stage = 'finishing' and v_ord.status = 'completed' and v_ord.changed_version > p_cur)
       and not (v_stage = 'finishing' and private.rf_wo_sales_stopped(v_ord)) then
      perform private.rf_fail(v_ord.changed_version, p_base, p_cur, 'RF_INVALID_TRANSITION');
    end if;
    if v_ord.status = 'cancelled' and v_dest is not null and v_dest <> 'sr' then raise exception 'RF_INVALID_LOT'; end if;

    if v_stage = 'finishing' then
      -- ผลตัดสินของงานตกแต่งมาจากผู้บันทึก (ผ่านนับเข้าใบทันที) อื่น ๆ รอ QA
      v_qc := coalesce(nullif(private.bom_text(v_row, 'qc', 10, 0, 'RF_INVALID_LOT'), ''), 'pass');
      if v_qc not in ('pass', 'hold', 'fail') then raise exception 'RF_INVALID_LOT'; end if;
      if v_qc <> 'pass' then v_reasons := to_jsonb(array['ผลตรวจตกแต่งไม่ผ่าน/รอตัดสิน']); end if;
    else
      -- ยังไม่ครบขั้น = ยังไม่มีผล (เหตุผลที่ขั้นไหนหลุดสเปกเก็บไว้กับล็อต กักเมื่อครบขั้น)
      v_qc := case when not v_done then null when jsonb_array_length(v_reasons) > 0 then 'hold' else 'pass' end;
    end if;

    insert into public.rf_lots (
      is_test, lot_no, stage, order_no, recipe_code, uom, machine, shift, mold_id, sources, params, good_qty, scrap_qty, scrap_reason,
      qc, hold_reasons, transferred_qty, ready_at, grade, boxes, counted_to_order, destination, created_by, in_progress)
    values (
      (select private.bom_test_mode()), v_no, v_stage, v_order_no, case when v_stage = 'mixing' then v_rec.recipe_code end, v_uom, v_machine, v_shift, v_mold_id,
      v_sources, v_out, v_good, v_scrap, v_reason, v_qc, v_reasons, 0, v_ready, v_grade, v_boxes, (v_stage = 'finishing' and v_qc = 'pass'), v_dest, p_actor.id, not v_done)
    returning * into v_flot;

    -- ผลข้างเคียง (ธุรกรรมเดียวกัน) ---------------------------------------------------------------
    if v_stage = 'mixing' then
      -- ใบเบิกถูกประทับเวอร์ชันทุกครั้ง · ผสมครบทุกขั้นทุกชุดจึง consumed (consumed_by_lot = ล็อตที่ครบ) ไม่ครบคง issued (20270307010000 · 20270309010000 ไม่นับชุดที่ค้างขั้น)
      v_full := (select count(*) from private.rf_mixing_lots(v_req) l where not l.in_progress) >= v_req.batches;
      update public.rf_requisitions set
        status = case when v_full then 'consumed' else status end,
        consumed_by_lot = case when v_full then v_no end,
        updated_at = now()
      where id = v_req.id;
      update public.rf_orders set status = 'in_progress', updated_at = now() where is_test = (select private.bom_test_mode()) and wo_no = v_order_no and status = 'released';
    else
      if v_src_type = 'lot' then
        update public.rf_lots set transferred_qty = trim_scale(round(transferred_qty + v_use, 3)), updated_at = now() where id = v_slot.id;
      else
        update public.rf_transfers set remaining = trim_scale(round(remaining - v_use, 3)), updated_at = now() where id = v_tr.id;
      end if;
      if v_stage = 'extrusion' then
        update public.rf_molds set usage_since_clean = usage_since_clean + v_good, total_usage = total_usage + v_good, updated_at = now() where id = v_mold.id;
      elsif v_stage = 'curing' then
        perform private.rf_cure_usage(null, v_flot);
      else
        -- กล่อง: ใบละไม่เกิน perBox ชิ้น (กล่องสุดท้ายเศษ) id = เลขล็อต (FN -> BOX) ต่อด้วยลำดับ 3 หลัก
        -- 20261207010000: กล่องที่ผ่านรอ WH รับเข้า (pending_wh) แทนพร้อมส่งทันที · เก็บลูกค้าและเลข PO / PI ของ WO ไว้กับกล่อง (ส่งมอบให้ลูกค้ารายนั้น)
        for v_i in 1..v_boxes loop
          insert into public.rf_fg_boxes (is_test, box_no, lot_no, order_no, recipe_code, product_code, qty, uom, grade, status, customer, customer_po)
          values ((select private.bom_test_mode()), regexp_replace(v_no, 'FN', 'BOX') || '-' || lpad(v_i::text, 3, '0'), v_no, v_order_no, v_ord.recipe_code, v_ord.product_code,
                  trim_scale(round(least(v_perbox, v_good - (v_i - 1) * v_perbox), 3)), v_uom, v_grade,
                  case when v_qc = 'pass' then 'pending_wh' else 'hold' end, v_ord.customer, v_ord.customer_po);
        end loop;
        if v_qc = 'pass' then
          perform private.rf_add_produced(v_order_no, v_good, p_may_close, p_base, p_cur);
          -- ชิ้นผ่านสถานีสุดท้าย (ตกแต่ง QC ผ่าน นับเข้า WO) = ป้อนผลผลิตกลับงาน BOM ที่ผูกกับ WO นี้ ณ จุดเดียวกับที่นับเข้า WO
          -- 20261202010000: WO ที่ผูกงาน BOM ไม่ป้อนยอดให้งานที่นี่แล้ว ล็อตเป็นแท่งรอรับเข้าคลัง SR (bom_rod_lots pending)
          -- งาน RB ได้ยอดเมื่อ SR รับเข้าผ่าน / QA ยอมรับ · WO ที่ไม่ผูกงานเรียก rf_apply_feedback เหมือนเดิม
          -- 20261207010000: ปลายทาง customer ของ WO ที่ผูกงานไม่สร้างล็อตยางเส้นยาว งาน RB นับยอดเมื่อ WH รับกล่องของล็อตเข้าคลัง (private.rf_box_credit)
          if v_linked then
            if v_dest = 'sr' then
              v_rods := v_rods + private.bom_rod_lot_create(v_flot, v_ord);
            end if;
          else
            v_res := private.rf_apply_feedback(p_actor_name, v_flot, v_ord);
            v_jobs := v_jobs + (v_res ->> 'jobs')::integer;
            v_orders := v_orders + (v_res ->> 'orders')::integer;
          end if;
        end if;
      end if;
    end if;
  end loop;
  return jsonb_build_object('jobs', v_jobs, 'orders', v_orders, 'rodLots', v_rods);
end;
$$;
revoke all on function private.rf_save_lots(public.employees, text, boolean, boolean, text, jsonb, bigint, bigint) from public, anon, authenticated;

-- 8. แก้ไข / ยกเลิกล็อต -----------------------------------------------------------------------------------------------------------
-- private.rf_correct_lot(...) จาก 20270309010000 (+ ใบมาตรฐานที่เก็บกับล็อต ค่า 4 ตู้ รอบเครื่อง ID OD · ล็อตที่ไม่มี std แก้ด้วยกติกาเดิม)
create or replace function private.rf_correct_lot(
  p_actor public.employees, p_actor_name text, p_action text, p_row jsonb, p_base bigint, p_cur bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_no text;
  v_old public.rf_lots%rowtype;
  v_new public.rf_lots%rowtype;
  v_ord public.rf_orders%rowtype;
  v_req public.rf_requisitions%rowtype;
  v_tr public.rf_transfers%rowtype;
  v_mold public.rf_molds%rowtype;
  v_reason text;
  v_params jsonb;
  v_good numeric;
  v_scrap numeric;
  v_sreason text;
  v_src_idx integer;
  v_src_id text;
  v_old_use numeric;
  v_use numeric;
  v_srcs jsonb;
  v_csrc jsonb;
  v_sources jsonb;
  v_vals jsonb;
  v_auto jsonb;
  v_extra jsonb;
  v_reasons jsonb;
  v_qc text;
  v_boxed boolean;
  v_changes jsonb := '{}'::jsonb;
  v_keys text[];
  v_key text;
  v_i integer;
  v_o jsonb;
  v_n jsonb;
  v_diff numeric;
  v_dname text;
  v_rods integer := 0;
  v_src_type text;
  v_slot public.rf_lots%rowtype;
  v_pout jsonb;
  v_cure_same boolean;
begin
  v_no := private.bom_text(p_row, 'id', 60, 1, 'RF_INVALID_CORRECTION');
  select * into v_old from public.rf_lots l where l.is_test = (select private.bom_test_mode()) and l.lot_no = v_no for update;
  if not found then raise exception 'RF_INVALID_CORRECTION'; end if;
  -- เลขเดียวกันแต่เวลาสร้างต่าง = คนละล็อต (ชน) · ล็อตเปลี่ยนหลังเวอร์ชันฐาน = client ถือข้อมูลเก่า (ตามทันแล้วลองใหม่)
  if private.rf_created_differs(p_row, array['createdAt'], v_old.created_at) then
    perform private.rf_fail(v_old.changed_version, p_base, p_cur, 'RF_CONFLICT');
  end if;
  if v_old.changed_version > p_base and v_old.changed_version <= p_cur then raise exception 'RF_STALE'; end if;
  if v_old.cancelled_at is not null then
    perform private.rf_fail(v_old.changed_version, p_base, p_cur, 'RF_INVALID_TRANSITION');
  end if;
  v_reason := private.bom_text(p_row -> (case when p_action = 'cancelLot' then 'cancel' else 'correction' end), 'reason', 300, 3, 'RF_INVALID_CORRECTION');

  select * into v_ord from public.rf_orders o where o.is_test = (select private.bom_test_mode()) and o.wo_no = v_old.order_no for update;
  -- แหล่งที่เก็บไว้ของล็อต (ไม่เชื่อแหล่งที่ client ส่ง): ผสม = ใบเบิก · อื่น = ล็อตของสถานีก่อนหน้า (20270309010000) หรือใบส่งมอบเดิม และปริมาณที่ใช้
  if v_old.stage = 'mixing' then
    select * into v_req from public.rf_requisitions q
    where q.is_test = (select private.bom_test_mode())
      and q.req_no = (select s.e ->> 'id' from jsonb_array_elements(v_old.sources) as s(e) where s.e ->> 'type' = 'requisition' limit 1)
    for update;
  else
    select (t.ord - 1)::integer, t.e ->> 'type', t.e ->> 'id', private.bom_num(t.e -> 'qty', 'RF_INVALID_LOT', 0, 1000000000)
      into v_src_idx, v_src_type, v_src_id, v_old_use
    from jsonb_array_elements(v_old.sources) with ordinality as t(e, ord)
    where jsonb_typeof(t.e) = 'object' and t.e ->> 'type' in ('transfer', 'lot')
    order by t.ord
    limit 1;
    v_old_use := coalesce(v_old_use, 0);
    if v_src_type = 'lot' then
      select * into v_slot from public.rf_lots l where l.is_test = (select private.bom_test_mode()) and l.lot_no = v_src_id for update;
    else
      select * into v_tr from public.rf_transfers x where x.is_test = (select private.bom_test_mode()) and x.transfer_no = v_src_id for update;
    end if;
  end if;
  -- แม่พิมพ์ / สายอบของล็อตอบปรับด้วยส่วนต่างต่อขั้น (private.rf_cure_usage)
  if v_old.stage = 'extrusion' and v_old.mold_id is not null then
    select * into v_mold from public.rf_molds m where m.is_test = (select private.bom_test_mode()) and m.mold_no = v_old.mold_id for update;
  end if;

  -- ยกเลิก -------------------------------------------------------------------------------------------------------------------
  if p_action = 'cancelLot' then
    -- ปลายทาง (ตัวแรกที่เจอชนะ): ใบส่งมอบที่ไม่ยกเลิกของล็อต -> SR รับล็อตยางเส้นยาว -> WH รับ / ส่งมอบกล่อง · NCR / ผลตรวจไม่กัน
    select x.transfer_no into v_dname from public.rf_transfers x
    where x.is_test = (select private.bom_test_mode()) and x.lot_no = v_old.lot_no and x.status <> 'cancelled'
    order by x.transfer_no limit 1;
    if v_dname is not null then raise exception 'RF_USED_DOWNSTREAM transfer:%', v_dname; end if;
    -- ล็อตของสถานีถัดไปที่หยิบไปใช้โดยตรง (20270309010000): ยกเลิกจากปลายทางก่อน
    select l.lot_no into v_dname from public.rf_lots l
    where l.is_test = (select private.bom_test_mode()) and l.order_no = v_old.order_no and l.cancelled_at is null
      and l.sources @> jsonb_build_array(jsonb_build_object('type', 'lot', 'id', v_old.lot_no))
    order by l.lot_no collate "C" limit 1;
    if v_dname is not null then raise exception 'RF_USED_DOWNSTREAM lot:%', v_dname; end if;
    if v_old.stage = 'finishing' then
      perform private.rf_finishing_used(v_old, v_ord);
    end if;
    if v_old.stage = 'mixing' then
      -- ใบเบิกคืนเคมีไปแล้ว (คืนได้ครั้งเดียว เฉพาะส่วนของชุดที่ยังไม่ผสม ณ ตอนนั้น): เคมีของชุดนี้จะไม่มีทางกลับเข้าคลังอีก จึงยกเลิกไม่ได้
      if exists (select 1 from jsonb_array_elements(v_req.lines) e where e ? 'returnedAt') then raise exception 'RF_INVALID_TRANSITION'; end if;
      -- ใบเบิกกลับเป็น issued ไม่ว่าจะยกเลิกล็อตของชุดไหน (ว่างเฉพาะชุดนั้น ผสมใหม่ / คืนเคมีของ WO ที่ยกเลิกได้อีก) · ประทับเวอร์ชันใบทุกกรณี (20270307010000)
      update public.rf_requisitions set
        status = case when status = 'consumed' then 'issued' else status end,
        consumed_by_lot = case when status = 'consumed' then null else consumed_by_lot end,
        updated_at = now()
      where id = v_req.id;
    elsif v_tr.id is not null and v_old_use > 0 then
      update public.rf_transfers set remaining = trim_scale(round(remaining + v_old_use, 3)), updated_at = now() where id = v_tr.id;
    elsif v_slot.id is not null and v_old_use > 0 then
      update public.rf_lots set transferred_qty = greatest(0, trim_scale(round(transferred_qty - v_old_use, 3))), updated_at = now() where id = v_slot.id;
    end if;
    if v_mold.id is not null then
      v_diff := v_old.good_qty;
      update public.rf_molds set
        usage_since_clean = greatest(0, usage_since_clean - v_diff), total_usage = greatest(0, total_usage - v_diff), updated_at = now()
      where id = v_mold.id;
    end if;
    if v_old.stage = 'curing' then perform private.rf_cure_usage(v_old, null); end if;
    if v_old.stage = 'finishing' then
      if v_old.counted_to_order then
        -- ยอดผลิตของ WO ลดได้ทางนี้เท่านั้น ไม่ต่ำกว่า 0 · สถานะ WO ไม่เปลี่ยน (ใบ completed คง completed)
        update public.rf_orders set produced_qty = greatest(0, trim_scale(round(produced_qty - v_old.good_qty, 3))), updated_at = now() where id = v_ord.id;
      end if;
      update public.rf_fg_boxes b set status = 'cancelled', updated_at = now()
      where b.is_test = (select private.bom_test_mode()) and b.lot_no = v_old.lot_no and b.status in ('pending_wh', 'hold');
    end if;
    update public.rf_lots set
      cancelled_at = now(), cancelled_by = p_actor.id, cancel_reason = v_reason, counted_to_order = false, updated_at = now()
    where id = v_old.id
    returning * into v_new;
    if v_old.stage = 'finishing' then
      v_rods := private.rf_rod_follow(v_new, v_ord);
    end if;
    return jsonb_build_object('rodLots', v_rods,
      'audit', jsonb_build_object('kind', p_action, 'record', v_no, 'reason', v_reason, 'changes', '{}'::jsonb));
  end if;

  -- แก้ไข --------------------------------------------------------------------------------------------------------------------
  v_good := private.bom_num(p_row -> 'goodQty', 'RF_INVALID_LOT', 0, 1000000000);
  if v_good is null and not v_old.in_progress then raise exception 'RF_INVALID_LOT'; end if;
  v_scrap := coalesce(private.bom_num(p_row -> 'scrapQty', 'RF_INVALID_LOT', 0, 1000000000), 0);
  v_sreason := private.bom_text(p_row, 'scrapReason', 200, 0, 'RF_INVALID_LOT');
  -- ล็อตที่ยังไม่ครบขั้น (20270309010000): แก้ได้เฉพาะค่าของขั้นที่บันทึกแล้วและปริมาณที่ใช้ ยังไม่มียอดงานดี / ของเสีย
  if v_old.in_progress then
    if coalesce(v_good, 0) <> 0 or v_scrap <> 0 then raise exception 'RF_INVALID_LOT'; end if;
    v_good := 0;
    v_sreason := v_old.scrap_reason;
  end if;
  v_params := coalesce(nullif(p_row -> 'params', 'null'::jsonb), '{}'::jsonb);
  if jsonb_typeof(v_params) <> 'object' then raise exception 'RF_INVALID_LOT'; end if;
  -- ชุดผสมที่แก้ไม่ได้ (20270307010000): ใช้ batchNo ที่เก็บของล็อตเท่านั้น · ล็อตเดิมทั้งใบเบิกไม่มี batchNo ที่ client ส่งมาถูกตัดทิ้ง
  if v_old.stage = 'mixing' then
    v_params := (v_params - 'batchNo')
      || (case when v_old.params ? 'batchNo' then jsonb_build_object('batchNo', v_old.params -> 'batchNo') else '{}'::jsonb end);
    -- การแก้ไขเพิ่มหรือตัดขั้นของล็อตที่ยังไม่ครบไม่ได้ (ขั้นใหม่บันทึกด้วย recordMixing)
    if v_old.in_progress and (select array_agg(e ->> 'stage' order by e ->> 'stage') from jsonb_array_elements(case when jsonb_typeof(v_params -> 'stages') = 'array' then v_params -> 'stages' else '[]'::jsonb end) e)
         is distinct from (select array_agg(e ->> 'stage' order by e ->> 'stage') from jsonb_array_elements(v_old.params -> 'stages') e) then
      raise exception 'RF_INVALID_LOT';
    end if;
  end if;
  -- วิธีอบ (20270308010000) เหมือน batchNo: ใช้ค่าที่เก็บของล็อตเท่านั้น ที่ client ส่งมาถูกเมิน (ล็อตเดิมไม่มีวิธีอบจึงไม่ถูกเก็บ)
  -- ใบมาตรฐาน (20270310010000) ก็เช่นกัน: ตัดสินด้วย std ที่เก็บกับล็อตหรือขั้นนั้น ใบหรือค่าเผื่อกลางที่แก้ภายหลังไม่มีผล
  if v_old.stage = 'extrusion' then
    v_params := (v_params - 'std') || (case when v_old.params ? 'std' then jsonb_build_object('std', v_old.params -> 'std') else '{}'::jsonb end);
  elsif v_old.stage = 'curing' and v_old.params ? 'steps' then
    -- Oven ต่อด้วย HCM (20270309010000): ขั้น วิธี และแม่พิมพ์ / สายอบตามที่เก็บ · รับเฉพาะค่าอบของแต่ละขั้นที่บันทึกแล้ว
    v_params := jsonb_build_object('steps', (
      select jsonb_agg(((case when jsonb_typeof(v_params -> 'steps' -> (t.ord - 1)::integer) = 'object' then v_params -> 'steps' -> (t.ord - 1)::integer else '{}'::jsonb end) - 'std')
                       || jsonb_build_object('method', t.e -> 'method', 'moldId', t.e -> 'moldId')
                       || (case when t.e ? 'std' then jsonb_build_object('std', t.e -> 'std') else '{}'::jsonb end) order by t.ord)
      from jsonb_array_elements(v_old.params -> 'steps') with ordinality as t(e, ord)));
  elsif v_old.stage = 'curing' then
    v_params := (v_params - 'method' - 'steps' - 'std')
      || (case when v_old.params ? 'method' then jsonb_build_object('method', v_old.params -> 'method') else '{}'::jsonb end)
      || (case when v_old.params ? 'std' then jsonb_build_object('std', v_old.params -> 'std') else '{}'::jsonb end);
  end if;
  v_sources := v_old.sources;
  if v_old.stage <> 'mixing' then
    if v_tr.id is null and v_slot.id is null then raise exception 'RF_INVALID_LOT'; end if;
    -- ปริมาณที่ใช้: แหล่งชนิดเดียวกันที่ id ตรงกับที่เก็บ (แหล่งอื่น / id อื่นเมิน · ไม่ส่ง = เท่าเดิม)
    v_srcs := p_row -> 'sources';
    if jsonb_typeof(v_srcs) is distinct from 'array' then v_srcs := '[]'::jsonb; end if;
    v_csrc := null;
    select t.e into v_csrc from jsonb_array_elements(v_srcs) as t(e)
    where jsonb_typeof(t.e) = 'object' and coalesce(t.e ->> 'type', t.e ->> 'kind') = v_src_type and t.e ->> 'id' = v_src_id
    limit 1;
    v_use := coalesce(private.bom_num(v_csrc -> 'qty', 'RF_INVALID_LOT', 0, 1000000000), v_old_use);
    if v_use is null or v_use <= 0 then raise exception 'RF_INVALID_LOT'; end if;
    -- ใช้ได้ไม่เกินคงเหลือของใบ + ที่ล็อตนี้ใช้อยู่เดิม (เหมือนตอนสร้าง)
    if v_use > v_tr.remaining + v_old_use + 0.000000001 then
      perform private.rf_fail(v_tr.changed_version, p_base, p_cur, 'RF_INVALID_LOT');
    end if;
    -- แหล่งเป็นล็อต: เพิ่มปริมาณ = ด่านเดียวกับตอนหยิบ (QC ผ่าน ยอดพอ) · ลดทำได้เสมอ
    if v_slot.id is not null and v_use > v_old_use
       and (v_slot.qc is distinct from 'pass' or v_use > round(v_slot.good_qty - v_slot.transferred_qty, 3) + v_old_use + 0.000000001) then
      perform private.rf_fail(v_slot.changed_version, p_base, p_cur, 'RF_INVALID_LOT');
    end if;
    if v_use <> v_old_use then
      v_sources := jsonb_set(v_old.sources, array[v_src_idx::text, 'qty'], to_jsonb(v_use));
    end if;
  end if;
  if v_old.stage = 'finishing' then
    perform private.rf_finishing_used(v_old, v_ord);
    -- ล็อตที่มีกล่อง: ไปหาลูกค้า หรือมีกล่องอยู่แล้ว หรือกัก / ล็อตเดิมของ WO ที่ไม่ผูกงาน (กติกาเดียวกับตอนสร้าง)
    v_boxed := coalesce(v_old.destination = 'customer', false)
      or exists (select 1 from public.rf_fg_boxes b where b.is_test = (select private.bom_test_mode()) and b.lot_no = v_old.lot_no)
      or (v_old.destination is null and not coalesce(private.bom_rod_wo_linked(v_ord), false));
  else
    v_boxed := false;
  end if;
  -- ตรวจซ้ำแบบตอนสร้างด้วยค่าใหม่ (รหัสข้อผิดพลาดเดียวกัน) แล้วคิดเหตุผลกักอัตโนมัติใหม่
  v_vals := private.rf_lot_values(v_old.stage, v_params, case when not v_old.in_progress then v_good end, v_scrap, v_use, v_req, v_ord, v_boxed);
  -- ค่าใหม่ของแต่ละขั้น คงผู้บันทึก เวลา เครื่อง กะ การข้ามเวลาตาก · ช่องที่ถูกแก้ไม่ใช่ค่าที่ระบบเติมอีก
  v_pout := v_vals -> 'params';
  if v_old.stage = 'mixing' then
    v_pout := v_pout || jsonb_build_object('stages', (
      select jsonb_agg(private.rf_merge_step((select s.e from jsonb_array_elements(case when jsonb_typeof(v_old.params -> 'stages') = 'array' then v_old.params -> 'stages' else '[]'::jsonb end) as s(e)
                                              where s.e ->> 'stage' = t.e ->> 'stage' limit 1), t.e) order by t.ord)
      from jsonb_array_elements(v_pout -> 'stages') with ordinality as t(e, ord)));
  elsif v_old.stage = 'curing' and v_old.params ? 'steps' then
    v_pout := v_pout || jsonb_build_object('steps', (
      select jsonb_agg(private.rf_merge_step(v_old.params -> 'steps' -> (t.ord - 1)::integer, t.e) order by t.ord)
      from jsonb_array_elements(v_pout -> 'steps') with ordinality as t(e, ord)));
  elsif v_old.stage = 'curing' then
    v_pout := v_pout || jsonb_strip_nulls(jsonb_build_object('auto', private.rf_merge_step(v_old.params, v_pout) -> 'auto'));
  end if;
  if v_good < v_old.transferred_qty - 0.000000001 then raise exception 'RF_BELOW_USED'; end if;

  -- สิ่งที่เปลี่ยน {ช่อง: [เดิม, ใหม่]}
  if v_good <> v_old.good_qty then v_changes := v_changes || jsonb_build_object('goodQty', jsonb_build_array(v_old.good_qty, v_good)); end if;
  if v_scrap <> v_old.scrap_qty then v_changes := v_changes || jsonb_build_object('scrapQty', jsonb_build_array(v_old.scrap_qty, v_scrap)); end if;
  if v_sreason <> v_old.scrap_reason then v_changes := v_changes || jsonb_build_object('scrapReason', jsonb_build_array(v_old.scrap_reason, v_sreason)); end if;
  if v_old.stage <> 'mixing' and v_use <> v_old_use then
    v_changes := v_changes || jsonb_build_object('useQty', jsonb_build_array(v_old_use, v_use));
  end if;
  if v_old.stage = 'mixing' then
    for v_i in 0..3 loop
      foreach v_key in array array['mixerTemp', 'dumpTemp', 'mixMin'] loop
        v_o := (select s.e -> v_key
                from jsonb_array_elements(case when jsonb_typeof(v_old.params -> 'stages') = 'array' then v_old.params -> 'stages' else '[]'::jsonb end) as s(e)
                where jsonb_typeof(s.e) = 'object' and s.e ->> 'stage' = v_i::text limit 1);
        v_n := (select s.e -> v_key from jsonb_array_elements(v_vals #> '{params,stages}') as s(e) where s.e ->> 'stage' = v_i::text limit 1);
        if coalesce(v_o, 'null'::jsonb) <> coalesce(v_n, 'null'::jsonb) then
          v_changes := v_changes || jsonb_build_object('stage' || v_i || '.' || v_key, jsonb_build_array(coalesce(v_o, 'null'::jsonb), coalesce(v_n, 'null'::jsonb)));
        end if;
      end loop;
    end loop;
  elsif v_old.stage = 'curing' and v_old.params ? 'steps' then
    for v_i in 0 .. jsonb_array_length(v_old.params -> 'steps') - 1 loop
      foreach v_key in array array['temp', 'time', 'pressure'] loop
        v_o := v_old.params -> 'steps' -> v_i -> v_key;
        v_n := v_pout -> 'steps' -> v_i -> v_key;
        if coalesce(v_o, 'null'::jsonb) <> coalesce(v_n, 'null'::jsonb) then
          v_changes := v_changes || jsonb_build_object((v_old.params #>> array['steps', v_i::text, 'method']) || '.' || v_key, jsonb_build_array(coalesce(v_o, 'null'::jsonb), coalesce(v_n, 'null'::jsonb)));
        end if;
      end loop;
      v_changes := v_changes || private.rf_cabinet_changes(v_old.params -> 'steps' -> v_i, v_pout -> 'steps' -> v_i);
    end loop;
  else
    v_changes := v_changes || private.rf_cabinet_changes(v_old.params, v_pout);
    v_keys := (case v_old.stage when 'extrusion' then array['rpm', 'innerDia', 'outerDia', 'thickness', 'width', 'weightPerM', 'reworkKg']
                                when 'curing' then array['temp', 'time', 'pressure'] else array['perBox'] end);
    foreach v_key in array v_keys loop
      v_o := v_old.params -> v_key;
      v_n := v_vals #> array['params', v_key];
      if coalesce(v_o, 'null'::jsonb) <> coalesce(v_n, 'null'::jsonb) then
        v_changes := v_changes || jsonb_build_object(v_key, jsonb_build_array(coalesce(v_o, 'null'::jsonb), coalesce(v_n, 'null'::jsonb)));
      end if;
    end loop;
  end if;
  if v_changes = '{}'::jsonb or jsonb_array_length(v_old.corrections) >= 50 then raise exception 'RF_INVALID_CORRECTION'; end if;

  -- qc / เหตุผลกัก: ตกแต่งไม่แตะ · fail คงเดิม · เหตุผลอัตโนมัติใหม่มี = hold · ไม่มี + ไม่มีผลตรวจ QA และไม่มี NCR ที่ยังไม่ปิดของล็อต = pass
  --   · มีผลตรวจ QA = qc ของ QA คงเดิม · เหตุผลที่ NCR เติม ("เปิด <เลข NCR>") คงอยู่ เหตุผลอัตโนมัติถูกแทน
  -- ล็อตอบที่มีวิธีอบและค่าอบไม่ได้เปลี่ยน (20270308010000): ผลเดิมคงอยู่ แม้สเปกของรหัสยางเปลี่ยนไปแล้ว
  --   (หัวหน้า RB ตั้งสเปกได้ แต่ปลดล็อตที่กักได้เฉพาะ QA · การแก้สเปกแล้วแก้ช่องอื่นของล็อตจึงไม่ปลดหรือกักล็อต)
  v_cure_same := v_old.stage = 'curing' and v_old.params ?| array['method', 'steps']
    and not v_changes ?| array['temp', 'time', 'pressure', 'oven.temp', 'oven.time', 'hcm.temp', 'hcm.time', 'hcm.pressure',
                               'hcm.c1.temp', 'hcm.c2.temp', 'hcm.c3.temp', 'hcm.c4.temp'];
  if v_old.in_progress then
    -- ยังไม่ครบขั้น = ยังไม่มีผล เก็บเหตุผลไว้ กักเมื่อครบขั้น
    v_qc := null;
    v_reasons := case when v_cure_same then v_old.hold_reasons else v_vals -> 'reasons' end;
  elsif v_old.stage = 'finishing' or v_cure_same then
    v_qc := v_old.qc;
    v_reasons := v_old.hold_reasons;
  else
    v_auto := v_vals -> 'reasons';
    v_extra := coalesce((select jsonb_agg(r.e) from jsonb_array_elements(v_old.hold_reasons) as r(e)
                         where jsonb_typeof(r.e) = 'string' and starts_with(r.e #>> '{}', 'เปิด ')), '[]'::jsonb);
    v_reasons := v_auto || v_extra;
    if v_old.qc = 'fail' then
      v_qc := 'fail';
    elsif jsonb_array_length(v_auto) > 0 then
      v_qc := 'hold';
    elsif not exists (select 1 from public.rf_qc_records c where c.is_test = (select private.bom_test_mode()) and c.lot_no = v_old.lot_no)
          and not exists (select 1 from public.rf_ncrs n where n.is_test = (select private.bom_test_mode()) and n.lot_no = v_old.lot_no and n.status <> 'closed') then
      v_qc := 'pass';
    else
      v_qc := v_old.qc;
    end if;
    if v_qc = 'pass' then v_reasons := '[]'::jsonb; end if;
  end if;

  -- ผลข้างเคียง ------------------------------------------------------------------------------------------------------------------
  if v_old.stage <> 'mixing' and v_use <> v_old_use then
    if v_slot.id is not null then
      update public.rf_lots set transferred_qty = greatest(0, trim_scale(round(transferred_qty + (v_use - v_old_use), 3))), updated_at = now() where id = v_slot.id;
    else
      update public.rf_transfers set remaining = trim_scale(round(remaining - (v_use - v_old_use), 3)), updated_at = now() where id = v_tr.id;
    end if;
  end if;
  if v_mold.id is not null then
    v_diff := v_good - v_old.good_qty;
    if v_diff <> 0 then
      update public.rf_molds set
        usage_since_clean = greatest(0, usage_since_clean + v_diff), total_usage = greatest(0, total_usage + v_diff), updated_at = now()
      where id = v_mold.id;
    end if;
  end if;
  update public.rf_lots set
    good_qty = v_good,
    scrap_qty = v_scrap,
    scrap_reason = v_sreason,
    params = (params - array['stages', 'batches', 'thickness', 'width', 'weightPerM', 'reworkKg', 'reworkPct', 'useKg', 'temp', 'time', 'pressure', 'perBox', 'route', 'steps', 'auto',
                              'rpm', 'innerDia', 'outerDia', 'cabinets', 'std'])
             || v_pout,
    sources = v_sources,
    qc = v_qc,
    hold_reasons = v_reasons,
    boxes = (case when v_old.stage = 'finishing' then (v_vals ->> 'boxes')::integer else boxes end),
    corrections = corrections || jsonb_build_array(jsonb_build_object(
      'at', private.bom_ms(now()), 'by', p_actor_name, 'reason', v_reason, 'changes', v_changes)),
    updated_at = now()
  where id = v_old.id
  returning * into v_new;
  if v_old.stage = 'curing' then perform private.rf_cure_usage(v_old, v_new); end if;
  if v_old.stage = 'finishing' then
    if v_boxed then
      perform private.rf_recut_boxes(v_new, v_ord, (v_vals #>> '{params,perBox}')::numeric, (v_vals ->> 'boxes')::integer);
    end if;
    if v_old.counted_to_order then
      -- ยอดผลิตของ WO ตามส่วนต่าง (ลดได้ทางนี้เท่านั้น ไม่ต่ำกว่า 0) · สถานะ WO ไม่เปลี่ยนทั้งขึ้นและลง
      if v_good <> v_old.good_qty then
        update public.rf_orders set produced_qty = greatest(0, trim_scale(round(produced_qty + (v_good - v_old.good_qty), 3))), updated_at = now() where id = v_ord.id;
      end if;
      v_rods := private.rf_rod_follow(v_new, v_ord);
    end if;
  end if;
  return jsonb_build_object('rodLots', v_rods,
    'audit', jsonb_build_object('kind', p_action, 'record', v_no, 'reason', v_reason, 'changes', v_changes));
end;
$$;
revoke all on function private.rf_correct_lot(public.employees, text, text, jsonb, bigint, bigint) from public, anon, authenticated;

-- 9. ข้อมูลที่ client อ่าน ------------------------------------------------------------------------------------------------------------
-- private.rf_records(bigint) จาก 20270309010000 (+ standards standardTols และสีที่จำไว้ของ WO · cureSpecs ยังส่งให้แก้ล็อตเดิม)
create or replace function private.rf_records(p_since bigint)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'materials', coalesce((
      select jsonb_agg(jsonb_build_object(
          'code', m.code, 'name', m.name, 'category', m.category, 'storage', m.storage_location, 'uom', m.uom, 'active', m.active,
          'safetyKg', m.safety_kg, 'shelfLifeDays', m.shelf_life_days, 'createdAt', private.bom_ms(m.created_at)) order by m.code collate "C")
      from public.rf_materials m where m.is_test = (select private.bom_test_mode()) and m.changed_version > p_since), '[]'::jsonb),
    'recipes', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', r.recipe_code, 'revision', r.revision, 'productCode', r.product_code,
          'uom', r.uom, 'batchKg', r.batch_kg, 'stages', r.stages, 'dumpTol', r.dump_tol,
          'restHours', r.rest_hours, 'yieldPerKg', r.yield_per_kg, 'items', r.items, 'status', r.status,
          'createdBy', coalesce(private.bom_person(r.created_by), ''), 'createdAt', private.bom_ms(r.created_at))
        || case when r.approved_at is null then '{}'::jsonb
                else jsonb_build_object('approvedBy', coalesce(private.bom_person(r.approved_by), ''), 'approvedAt', private.bom_ms(r.approved_at)) end
        || case when r.superseded_at is null then '{}'::jsonb else jsonb_build_object('supersededAt', private.bom_ms(r.superseded_at)) end
        || case when r.extrusion_spec is null then '{}'::jsonb else jsonb_build_object('extrusionSpec', r.extrusion_spec) end
        order by r.recipe_code collate "C", r.revision)
      from public.rf_recipes r where r.is_test = (select private.bom_test_mode()) and r.changed_version > p_since), '[]'::jsonb),
    'orders', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', o.wo_no, 'customer', o.customer, 'customerPo', o.customer_po, 'recipeId', o.recipe_code, 'recipeRevision', o.recipe_revision,
          'productCode', o.product_code, 'uom', o.uom, 'color', o.color,
          'targetQty', o.target_qty, 'producedQty', o.produced_qty, 'startDate', o.start_date, 'dueDate', o.due_date,
          'priority', o.priority, 'note', o.note, 'status', o.status,
          'createdBy', coalesce(private.bom_person(o.created_by), ''), 'createdAt', private.bom_ms(o.created_at))
        || case when o.target_kg is null then '{}'::jsonb else jsonb_build_object('targetKg', o.target_kg) end
        || case when o.kg_per_unit is null then '{}'::jsonb else jsonb_build_object('kgPerUnit', o.kg_per_unit) end
        || case when o.source_job_no is null then '{}'::jsonb else jsonb_build_object('sourceJobId', o.source_job_no) end
        || case when o.released_at is null then '{}'::jsonb
                else jsonb_build_object('releasedAt', private.bom_ms(o.released_at), 'releasedBy', coalesce(private.bom_person(o.released_by), '')) end
        || case when o.completed_at is null then '{}'::jsonb else jsonb_build_object('completedAt', private.bom_ms(o.completed_at)) end
        || case when o.cancelled_at is null then '{}'::jsonb else jsonb_build_object('cancelledAt', private.bom_ms(o.cancelled_at)) end
        -- สินค้าของ WO (20270308010000): รหัสยางที่ใช้หาสเปกการอบ ไม่มี = ไม่มีคีย์
        || jsonb_strip_nulls(jsonb_build_object('itemCode', private.rf_order_item_code(o), 'stdColor', o.std_color))
        order by o.created_at desc, o.wo_no collate "C" desc)
      from public.rf_orders o where o.is_test = (select private.bom_test_mode()) and o.changed_version > p_since), '[]'::jsonb),
    'molds', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', d.mold_no, 'name', d.name, 'kind', d.kind, 'unit', d.unit, 'perCycle', d.per_cycle, 'cleanEvery', d.clean_every,
          'pmLimit', d.pm_limit, 'totalUsage', d.total_usage, 'usageSinceClean', d.usage_since_clean)
        || case when d.last_clean_at is null then '{}'::jsonb else jsonb_build_object('lastCleanAt', private.bom_ms(d.last_clean_at)) end
        order by d.mold_no collate "C")
      from public.rf_molds d where d.is_test = (select private.bom_test_mode()) and d.changed_version > p_since), '[]'::jsonb),
    'materialLots', coalesce((
      select jsonb_agg(jsonb_build_object(
          'lotNo', l.lot_no, 'materialCode', l.material_code, 'qtyKg', l.qty_kg, 'rbKg', l.rb_kg, 'initialKg', l.initial_kg, 'expiry', l.expiry,
          'supplier', l.supplier, 'location', l.location, 'status', l.status, 'coa', l.coa,
          'receivedAt', private.bom_ms(l.received_at), 'receivedBy', coalesce(private.bom_person(l.received_by), ''))
        order by l.lot_no collate "C")
      from public.rf_material_lots l where l.is_test = (select private.bom_test_mode()) and l.changed_version > p_since), '[]'::jsonb),
    'requisitions', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', q.req_no, 'orderId', q.order_no, 'recipeId', q.recipe_code, 'recipeRevision', q.recipe_revision,
          'batches', q.batches, 'totalKg', q.total_kg, 'lines', q.lines, 'status', q.status, 'note', q.note, 'store', q.source_store,
          'requestedBy', coalesce(private.bom_person(q.requested_by), ''), 'createdAt', private.bom_ms(q.created_at))
        || case when q.issued_at is null then '{}'::jsonb
                else jsonb_build_object('issuedAt', private.bom_ms(q.issued_at), 'issuedBy', coalesce(private.bom_person(q.issued_by), '')) end
        || case when q.consumed_by_lot is null then '{}'::jsonb else jsonb_build_object('consumedBy', q.consumed_by_lot) end
        || case when q.cancelled_at is null then '{}'::jsonb
                else jsonb_build_object('cancelled', jsonb_build_object('at', private.bom_ms(q.cancelled_at),
                       'by', coalesce(private.bom_person(q.cancelled_by), ''), 'reason', q.cancel_reason)) end
        || case when q.extra_reason is null then '{}'::jsonb else jsonb_build_object('extra', jsonb_build_object('reason', q.extra_reason)) end
        order by q.req_no collate "C")
      from public.rf_requisitions q where q.is_test = (select private.bom_test_mode()) and q.changed_version > p_since), '[]'::jsonb),
    'lots', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', t.lot_no, 'stage', t.stage, 'orderId', t.order_no, 'uom', t.uom, 'machine', t.machine, 'shift', t.shift,
          'sources', t.sources, 'params', t.params, 'goodQty', t.good_qty, 'scrapQty', t.scrap_qty, 'scrapReason', t.scrap_reason,
          'qc', t.qc, 'holdReasons', t.hold_reasons, 'transferredQty', t.transferred_qty, 'corrections', t.corrections,
          'createdAt', private.bom_ms(t.created_at), 'operator', coalesce(private.bom_person(t.created_by), ''))
        || case when t.recipe_code is null then '{}'::jsonb else jsonb_build_object('recipeId', t.recipe_code) end
        || case when t.ready_at is null then '{}'::jsonb else jsonb_build_object('readyAt', private.bom_ms(t.ready_at)) end
        || case when t.in_progress then jsonb_build_object('inProgress', true) else '{}'::jsonb end
        || case when t.stage = 'extrusion' and t.mold_id is not null then jsonb_build_object('dieId', t.mold_id)
                when t.stage = 'curing' and t.mold_id is not null then jsonb_build_object('moldId', t.mold_id)
                else '{}'::jsonb end
        || case when t.stage = 'finishing' then jsonb_build_object('grade', t.grade, 'boxes', t.boxes, 'countedToOrder', t.counted_to_order,
                  'destination', t.destination,
                  'whCredit', case when t.wh_credit_qty is null then null else jsonb_build_object('jobNo', t.wh_credit_job_no, 'qty', t.wh_credit_qty) end)
                else '{}'::jsonb end
        || case when t.cancelled_at is null then '{}'::jsonb
                else jsonb_build_object('cancelled', jsonb_build_object('at', private.bom_ms(t.cancelled_at),
                       'by', coalesce(private.bom_person(t.cancelled_by), ''), 'reason', t.cancel_reason)) end
        order by t.lot_no collate "C")
      from public.rf_lots t where t.is_test = (select private.bom_test_mode()) and t.changed_version > p_since), '[]'::jsonb),
    'transfers', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', x.transfer_no, 'lotId', x.lot_no, 'orderId', x.order_no, 'from', x.from_stage, 'to', x.to_stage, 'uom', x.uom,
          'qtySent', x.qty_sent, 'qtyReceived', x.qty_received, 'remaining', x.remaining, 'condition', x.condition, 'note', x.note,
          'status', x.status, 'corrections', x.corrections, 'createdAt', private.bom_ms(x.created_at), 'createdBy', coalesce(private.bom_person(x.created_by), ''),
          'sentAt', private.bom_ms(x.created_at), 'sentBy', coalesce(private.bom_person(x.created_by), ''))
        || case when x.received_at is null then '{}'::jsonb
                else jsonb_build_object('receivedAt', private.bom_ms(x.received_at), 'receivedBy', coalesce(private.bom_person(x.received_by), '')) end
        || case when x.cancelled_at is null then '{}'::jsonb
                else jsonb_build_object('cancelled', jsonb_build_object('at', private.bom_ms(x.cancelled_at),
                       'by', coalesce(private.bom_person(x.cancelled_by), ''), 'reason', x.cancel_reason)) end
        order by x.transfer_no collate "C")
      from public.rf_transfers x where x.is_test = (select private.bom_test_mode()) and x.changed_version > p_since), '[]'::jsonb),
    'fgBoxes', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', b.box_no, 'lotId', b.lot_no, 'orderId', b.order_no, 'recipeId', b.recipe_code, 'productCode', b.product_code,
          'qty', b.qty, 'uom', b.uom, 'grade', b.grade, 'status', b.status, 'createdAt', private.bom_ms(b.created_at),
          'customer', b.customer, 'customerPo', b.customer_po, 'moves', b.moves)
        || case when b.received_at is null then '{}'::jsonb
                else jsonb_build_object('receivedAt', private.bom_ms(b.received_at), 'receivedBy', coalesce(private.bom_person(b.received_by), '')) end
        || case when b.shipped_at is null then '{}'::jsonb
                else jsonb_build_object('shippedAt', private.bom_ms(b.shipped_at), 'shippedBy', coalesce(private.bom_person(b.shipped_by), '')) end
        order by b.box_no collate "C")
      from public.rf_fg_boxes b where b.is_test = (select private.bom_test_mode()) and b.changed_version > p_since), '[]'::jsonb),
    'qcRecords', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', c.qc_no, 'lotId', c.lot_no, 'orderId', c.order_no, 'stage', c.stage, 'tests', c.tests, 'result', c.result, 'note', c.note,
          'inspector', coalesce(private.bom_person(c.tested_by), ''), 'at', private.bom_ms(c.tested_at),
          'testedBy', coalesce(private.bom_person(c.tested_by), ''), 'testedAt', private.bom_ms(c.tested_at))
        order by c.qc_no collate "C")
      from public.rf_qc_records c where c.is_test = (select private.bom_test_mode()) and c.changed_version > p_since), '[]'::jsonb),
    'ncrs', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', n.ncr_no, 'title', n.title, 'stage', n.stage, 'lotId', n.lot_no, 'severity', n.severity, 'defectQty', n.defect_qty,
          'whys', n.whys, 'containment', n.containment, 'corrective', n.corrective, 'preventive', n.preventive, 'owner', n.owner,
          'status', n.status, 'createdAt', private.bom_ms(n.created_at), 'createdBy', coalesce(private.bom_person(n.created_by), ''),
          'openedAt', private.bom_ms(n.created_at), 'openedBy', coalesce(private.bom_person(n.created_by), ''))
        || case when n.closed_at is null then '{}'::jsonb
                else jsonb_build_object('closedAt', private.bom_ms(n.closed_at), 'closedBy', coalesce(private.bom_person(n.closed_by), ''), 'verification', n.verification) end
        order by n.ncr_no collate "C")
      from public.rf_ncrs n where n.is_test = (select private.bom_test_mode()) and n.changed_version > p_since), '[]'::jsonb),
    'purchaseOrders', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', o.po_no, 'status', o.status, 'sourcePi', o.source_pi, 'sourceRequisition', o.source_requisition, 'note', o.note,
          'lines', o.lines, 'createdAt', private.bom_ms(o.created_at), 'createdBy', coalesce(private.bom_person(o.created_by), ''),
          'cancelledAt', private.bom_ms(o.cancelled_at))
        order by o.po_no collate "C")
      from public.rf_purchase_orders o where o.is_test = (select private.bom_test_mode()) and o.changed_version > p_since), '[]'::jsonb),
    'chemDocs', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', c.doc_no, 'kind', c.kind, 'status', c.status, 'lines', c.lines, 'note', c.note, 'reason', c.reason,
          'createdAt', private.bom_ms(c.created_at), 'createdBy', coalesce(private.bom_person(c.created_by), ''))
        || case when c.done_at is null then '{}'::jsonb
                else jsonb_build_object('doneAt', private.bom_ms(c.done_at), 'doneBy', coalesce(private.bom_person(c.done_by), '')) end
        order by c.doc_no collate "C")
      from public.rf_chem_docs c where c.is_test = (select private.bom_test_mode()) and c.changed_version > p_since), '[]'::jsonb),
    'cureSpecs', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', s.item_code, 'createdAt', private.bom_ms(s.created_at), 'updatedAt', private.bom_ms(s.updated_at),
          'updatedBy', coalesce(private.bom_person(s.updated_by), ''), 'cure', s.cure)
        order by s.item_code collate "C")
      from public.rf_cure_specs s where s.is_test = (select private.bom_test_mode()) and s.changed_version > p_since), '[]'::jsonb),
    -- unknownCode = ยังไม่มีรหัสนี้ใน BOM ณ ตอนที่ส่ง (ตอนอนุมัติตรวจสดอีกครั้ง)
    'standards', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', s.std_no, 'itemCode', s.item_code, 'color', s.color, 'customer', s.customer, 'rev', s.rev, 'status', s.status,
          'values', s.content, 'issues', s.issues, 'source', s.source,
          'createdAt', private.bom_ms(s.created_at), 'createdBy', coalesce(private.bom_person(s.created_by), ''),
          'updatedAt', private.bom_ms(s.updated_at), 'updatedBy', coalesce(private.bom_person(s.updated_by), ''))
        || case when s.approved_at is null then '{}'::jsonb
                else jsonb_build_object('approvedAt', private.bom_ms(s.approved_at), 'approvedBy', coalesce(private.bom_person(s.approved_by), '')) end
        || case when s.retired_at is null then '{}'::jsonb else jsonb_build_object('retiredAt', private.bom_ms(s.retired_at)) end
        || case when s.item_code in (select private.rf_std_code(i.code) ->> 'code' from public.bom_items i
                                     where i.is_test = (select private.bom_test_mode()) and i.kind = 'RB') then '{}'::jsonb
                else jsonb_build_object('unknownCode', true) end
        order by s.std_no collate "C")
      from public.rf_standards s where s.is_test = (select private.bom_test_mode()) and s.changed_version > p_since), '[]'::jsonb),
    'standardTols', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', t.tol_key, 'tol', t.tol, 'history', t.history, 'updatedAt', private.bom_ms(t.updated_at),
          'updatedBy', coalesce(private.bom_person(t.updated_by), ''))
        order by t.tol_key collate "C")
      from public.rf_standard_tols t where t.is_test = (select private.bom_test_mode()) and t.changed_version > p_since), '[]'::jsonb))
$$;
revoke all on function private.rf_records(bigint) from public, anon, authenticated;

-- private.rf_delta(bigint) จาก 20270308010000 (+ standards standardTols · คง "as materialized")
create or replace function private.rf_delta(p_since bigint)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with r as materialized (select private.rf_records(p_since) as records)
  select jsonb_build_object(
    'version', coalesce((select s.version from public.rf_master_state s where s.is_test = (select private.bom_test_mode())), 0),
    'epoch', (select s.epoch from public.rf_master_state s where s.is_test = (select private.bom_test_mode())),
    'changes', (
      select jsonb_object_agg(l.list, jsonb_build_object('upsert', r.records -> l.list, 'delete', '[]'::jsonb))
      from (values ('materials'), ('recipes'), ('orders'), ('molds'), ('materialLots'), ('requisitions'), ('lots'),
                   ('transfers'), ('fgBoxes'), ('qcRecords'), ('ncrs'), ('purchaseOrders'), ('chemDocs'), ('cureSpecs'), ('standards'), ('standardTols')) as l(list)
      cross join r))
$$;
revoke all on function private.rf_delta(bigint) from public, anon, authenticated;

-- 10. รายการคำสั่งและ RPC บันทึก ------------------------------------------------------------------------------------------------------
-- private.rf_client_actions() จาก 20270308010000 (saveCureSpec → saveStandard approveStandards saveStandardTol)
create or replace function private.rf_client_actions()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['saveMaterial', 'createRecipe', 'saveRecipe', 'approveRecipe', 'createOrder', 'setOrderStatus',
    'recordMixing', 'recordExtrusion', 'recordCuring', 'recordFinishing', 'addQcRecord',
    'receiveMaterial', 'setMaterialLotStatus', 'createRequisition', 'weighLine', 'endRest',
    'createTransfer', 'receiveTransfer', 'shipBoxes', 'createNcr', 'updateNcr', 'closeNcr', 'cleanMold', 'saveMold',
    'createPurchaseOrder', 'receivePurchaseLine', 'cancelPurchaseOrder', 'issueRequisition', 'returnRequisition', 'closePurchaseLine',
    'receiveBoxes', 'reverseBoxReceipt', 'reverseBoxShip',
    'requestChemicals', 'cancelChemicalRequest', 'issueChemicals', 'closeChemicalRequest', 'countRbStock',
    'returnChemicals', 'receiveChemicalReturn', 'rejectChemicalReturn',
    'correctLot', 'cancelLot', 'correctTransfer', 'cancelTransfer', 'cancelRequisition',
    'saveStandard', 'approveStandards', 'saveStandardTol']
$$;
revoke all on function private.rf_client_actions() from public, anon, authenticated;

-- public.app_rf_save(jsonb, bigint, text, jsonb, text) จาก 20270308010000
--   (+ คำสั่งใบมาตรฐานสามคำสั่ง ชุด standards / standardTols และ audit standards / standard_tols ที่เซิร์ฟเวอร์เขียน · เลิกรับ saveCureSpec และชุด cureSpecs · นอกนั้นคงเดิม)
create or replace function public.app_rf_save(
  p_changes jsonb, p_base_version bigint, p_action text, p_audit jsonb default '[]'::jsonb, p_epoch text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_actor_name text;
  v_planner boolean;
  v_rb boolean;
  v_head boolean;
  v_qa boolean;
  v_st boolean;
  v_wh boolean;
  v_sections constant text[] := array['materials', 'recipes', 'orders', 'molds', 'materialLots', 'requisitions', 'lots',
                                       'transfers', 'fgBoxes', 'qcRecords', 'ncrs', 'purchaseOrders', 'chemDocs', 'standards', 'standardTols'];
  v_key text;
  v_sub text;
  v_sec jsonb;
  v_node jsonb;
  v_n integer;
  v_total integer := 0;
  v_counts jsonb := '{}'::jsonb;
  v_audit jsonb := '[]'::jsonb;
  v_entry jsonb;
  v_version bigint;
  v_epoch uuid;
  v_res jsonb;
  v_bom_jobs integer := 0;
  v_bom_orders integer := 0;
  v_bom_version bigint;
  v_may boolean;
  v_po jsonb;
  v_bom_stock integer := 0;
  v_bom_rods integer := 0;
  v_box_actions constant text[] := array['shipBoxes', 'receiveBoxes', 'reverseBoxReceipt', 'reverseBoxShip'];
  v_chem_actions constant text[] := array['requestChemicals', 'cancelChemicalRequest', 'issueChemicals', 'closeChemicalRequest', 'countRbStock',
                                          'returnChemicals', 'receiveChemicalReturn', 'rejectChemicalReturn'];
  v_fix_actions constant text[] := array['correctLot', 'cancelLot', 'correctTransfer', 'cancelTransfer', 'cancelRequisition'];
  v_fix_row jsonb;
  v_fix_audit jsonb;
  v_qah boolean;
  v_std_audit jsonb;
  v_tol_audit jsonb;
  v_new_reqs text[];
  v_extra_req jsonb;
begin
  perform private.lab_only_block();
  -- ล็อกเดียวกับ app_bom_save_master (20261108020000: ปล่อยผลิตแล้วเปิด WO ล็อก BOM ก่อน RF) ธุรกรรมละหนึ่งตัว ปล่อยเมื่อจบ จึงไม่วนกัน
  perform pg_advisory_xact_lock(hashtext('mnp_bom_rf_master'));
  v_actor := private.rf_reader();
  v_planner := private.bom_can_edit(v_actor);
  v_rb := private.rf_is_rb(v_actor);
  v_head := private.rf_is_rb_head(v_actor);
  v_qa := private.rf_is_qa(v_actor);
  v_st := coalesce(private.bom_dept_of(v_actor) = 'ST', false);
  v_wh := coalesce(private.bom_dept_of(v_actor) = 'WH', false);
  if p_action is null or not (p_action = any (private.rf_client_actions())) then raise exception 'RF_INVALID_ACTION'; end if;
  -- แก้ไข / ยกเลิกรายการที่บันทึกแล้ว (20270113010000): หัวหน้า RB เท่านั้น (private.rf_is_rb_head) ตรวจก่อนรูปคำขอและตัวเขียนทุกตัว
  if p_action = any (v_fix_actions) and not v_head then raise exception 'RF_FORBIDDEN'; end if;
  -- ใบมาตรฐาน (20270310010000) ตรวจก่อนเนื้อหา: อนุมัติ = หัวหน้า RB · ค่าเผื่อกลาง = หัวหน้า RB หรือหัวหน้า QA (private.qa_head)
  --   ร่าง = พนักงาน RB หรือกลุ่มวางแผน และผู้ตั้งค่าเผื่อ (ช่องไหนแก้ได้ตรวจใน private.rf_save_standard)
  v_qah := coalesce(private.qa_head(v_actor), false);
  if (p_action = 'approveStandards' and not v_head)
     or (p_action = 'saveStandardTol' and not (v_head or v_qah))
     or (p_action = 'saveStandard' and not (v_planner or v_rb or v_head or v_qah)) then
    raise exception 'RF_FORBIDDEN';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_base_version is null or p_base_version < 0 then
    raise exception 'RF_INVALID_PAYLOAD';
  end if;

  -- audit ของ client: [{action, detail}] ไม่เกิน 20 รายการ
  if p_audit is not null and jsonb_typeof(p_audit) <> 'null' then
    if jsonb_typeof(p_audit) <> 'array' or jsonb_array_length(p_audit) > 20 then raise exception 'RF_INVALID_PAYLOAD'; end if;
    for v_entry in select value from jsonb_array_elements(p_audit) loop
      if jsonb_typeof(v_entry) <> 'object' then raise exception 'RF_INVALID_PAYLOAD'; end if;
      v_audit := v_audit || jsonb_build_array(jsonb_build_object(
        'action', private.bom_text(v_entry, 'action', 80, 1, 'RF_INVALID_PAYLOAD'),
        'detail', private.bom_text(v_entry, 'detail', 300, 0, 'RF_INVALID_PAYLOAD')));
    end loop;
  end if;

  -- รูปของ payload: ส่วนที่รู้จัก, upsert เท่านั้น (ไม่มีลบ), อาร์เรย์ไม่เกิน 5,000 เรคอร์ดต่อส่วน
  for v_key in select jsonb_object_keys(p_changes) loop
    if not (v_key = any (v_sections)) then raise exception 'RF_INVALID_PAYLOAD'; end if;
    v_sec := p_changes -> v_key;
    if jsonb_typeof(v_sec) <> 'object' then raise exception 'RF_INVALID_PAYLOAD'; end if;
    for v_sub in select jsonb_object_keys(v_sec) loop
      if v_sub <> 'upsert' then raise exception 'RF_INVALID_PAYLOAD'; end if;
      v_node := v_sec -> v_sub;
      if jsonb_typeof(v_node) <> 'array' then raise exception 'RF_INVALID_PAYLOAD'; end if;
      v_n := jsonb_array_length(v_node);
      if v_n > 5000 then raise exception 'RF_TOO_MANY'; end if;
      -- ใบมาตรฐานและค่าเผื่อกลาง (20270310010000): ส่งได้เฉพาะคำสั่งของตัวเอง และคำสั่งเหล่านั้นส่งได้เฉพาะชุดของตัวเอง (รูปคำขอ ตรวจก่อนสิทธิ์ของชุด)
      if v_n > 0 and ((v_key = 'standards') is distinct from (p_action in ('saveStandard', 'approveStandards'))
                      or (v_key = 'standardTols') is distinct from (p_action = 'saveStandardTol')) then
        raise exception 'RF_INVALID_STANDARD';
      end if;
      -- กล่องสินค้า (20261207010000): สี่คำสั่งของกล่อง (รับเข้า ส่งมอบ ย้อนรับเข้า ย้อนส่งมอบ) ส่งได้เฉพาะชุด fgBoxes (รูปคำขอ ตรวจก่อนสิทธิ์ของชุด)
      if v_n > 0 and p_action = any (v_box_actions) and v_key <> 'fgBoxes' then
        raise exception 'RF_INVALID_BOX';
      end if;
      -- คลังเคมี ST / RB (20261220010000): ชุด chemDocs ส่งได้เฉพาะแปดคำสั่งของคลังเคมี และคำสั่งเหล่านั้นส่งได้เฉพาะชุด chemDocs
      --   กับสำเนาล็อตวัตถุดิบ (ยอดที่ client คำนวณไว้ ตัวเขียนล็อตเมินยอดอยู่แล้ว) · ผิด = RF_INVALID_CHEM (รูปคำขอ ตรวจก่อนสิทธิ์ของชุด)
      if v_n > 0 and ((v_key = 'chemDocs' and not (p_action = any (v_chem_actions)))
                      or (p_action = any (v_chem_actions) and v_key not in ('chemDocs', 'materialLots'))) then
        raise exception 'RF_INVALID_CHEM';
      end if;
      -- แก้ไข / ยกเลิก (20270113010000): ส่งได้เฉพาะชุดของรายการและสำเนาผลข้างเคียงที่ client store เปลี่ยนเอง (เซิร์ฟเวอร์คำนวณเองทั้งหมด สำเนาถูกเมิน)
      --   ชุดอื่น = RF_INVALID_CORRECTION (รูปคำขอ ตรวจก่อนสิทธิ์ของชุด)
      if v_n > 0 and p_action = any (v_fix_actions)
         and v_key not in ('orders', 'transfers', 'lots', 'fgBoxes', 'materialLots', 'molds', 'requisitions') then
        raise exception 'RF_INVALID_CORRECTION';
      end if;
      -- ใครส่งชุดไหนมาได้บ้าง (ตรวจหยาบก่อน: สิทธิ์รายระเบียน/รายช่องตรวจในตัวเขียนหลังตรวจชน) ชุดที่เป็นผลข้างเคียงของ action ของแผนกอื่น
      -- (เช่น ล็อตวัตถุดิบตอน RB ชั่ง กล่อง/ล็อตตอน QA ตรวจ) ผู้ส่งมาด้วยได้ แต่ช่องที่เซิร์ฟเวอร์คำนวณเองเมิน ช่องที่เขียนได้จริงตรวจรายช่อง
      v_may := case v_key
        when 'materials' then v_planner or v_rb or (v_st and p_action = 'createPurchaseOrder')
        when 'recipes' then v_planner or v_rb
        when 'orders' then v_planner or v_rb or (v_qa and p_action = 'addQcRecord')
        when 'molds' then v_planner or v_rb
        when 'materialLots' then v_planner or v_rb or v_st or v_qa
        when 'requisitions' then v_planner or v_rb or (v_st and p_action = 'returnRequisition')
        when 'lots' then v_planner or v_rb or v_qa
        -- ใบส่งมอบ WIP ระหว่างสถานีของ RB: ส่งและรับมอบโดยแผนก RB หรือกลุ่มวางแผน (ผู้รับเดิมคือแผนก SR จนถึง 20261202010000)
        when 'transfers' then v_planner or v_rb
        when 'fgBoxes' then v_planner or v_rb or v_wh or v_qa
        when 'qcRecords' then v_planner or v_qa
        when 'ncrs' then v_planner or v_qa or v_rb
        when 'purchaseOrders' then v_planner or v_rb or v_st
        -- เอกสารคลังเคมี: ด่านหยาบ · สิทธิ์รายคำสั่งตรวจในตัวเขียน (ขอเบิก / ยกเลิก / คืน = ฝ่ายวางแผนคลังเคมี | RB · จ่าย / ปิดยอด / รับคืน / ปฏิเสธ = ST | admin
        --   · นับ = ฝ่ายวางแผนคลังเคมี | ผู้จัดการแผนก RB) ผู้จัดการแผนกอื่นผ่านด่านนี้ได้แต่ตัวเขียนปฏิเสธ
        when 'chemDocs' then v_planner or v_rb or v_st
        when 'standards' then v_planner or v_rb or v_head or v_qah
        when 'standardTols' then v_head or v_qah
        else false end;
      if v_n > 0 and not v_may then raise exception 'RF_FORBIDDEN'; end if;
      -- ใบสั่งซื้อ: ชุด purchaseOrders ส่งได้เฉพาะสี่คำสั่งของใบสั่งซื้อ และแต่ละคำสั่งส่งได้เฉพาะชุดที่เกี่ยวข้อง (รับเข้า = ใบ + ล็อตวัตถุดิบ, สร้าง = ใบ + วัตถุดิบ, ยกเลิก / ปิดยอดที่เหลือ = ใบ)
      if v_n > 0 and ((v_key = 'purchaseOrders' and not (p_action = any (array['createPurchaseOrder', 'receivePurchaseLine', 'cancelPurchaseOrder', 'closePurchaseLine'])))
                      or (p_action = 'createPurchaseOrder' and v_key not in ('purchaseOrders', 'materials'))
                      or (p_action = 'receivePurchaseLine' and v_key not in ('purchaseOrders', 'materialLots'))
                      or (p_action in ('cancelPurchaseOrder', 'closePurchaseLine') and v_key <> 'purchaseOrders')) then
        raise exception 'RF_INVALID_PURCHASE';
      end if;
      -- รับเคมีคืน (20261128010000): returnRequisition ส่งได้เฉพาะชุดใบเบิก และล็อตวัตถุดิบ (สำเนายอดที่ client คำนวณไว้ ตัวเขียนล็อตเมินยอดอยู่แล้ว)
      if v_n > 0 and p_action = 'returnRequisition' and v_key not in ('requisitions', 'materialLots') then
        raise exception 'RF_INVALID_REQUISITION';
      end if;
      v_total := v_total + v_n;
      v_counts := v_counts || jsonb_build_object(v_key, coalesce(v_counts -> v_key, '{}'::jsonb) || jsonb_build_object(v_sub, v_n));
    end loop;
  end loop;
  -- เครื่องหมายแก้ไข / ยกเลิก (20270113010000): ห้าคำสั่งต้องมีแถวที่มีเครื่องหมายชนิดของตัวเองหนึ่งแถวพอดีในชุดของตัวเอง (เหตุผล 3-300)
  --   คำสั่งอื่นมีเครื่องหมาย = RF_INVALID_CORRECTION (ตรวจรูปก่อนตัวนับและตัวเขียน)
  v_fix_row := private.rf_check_markers(p_changes, p_action);

  -- ล็อกตัวนับ RF ก่อนตรวจชน (ลำดับล็อก: RF ก่อน BOM เสมอ) v_version = เวอร์ชันก่อนบันทึกนี้ (p_cur ของตัวเขียน)
  insert into public.rf_master_state (is_test) values ((select private.bom_test_mode())) on conflict (is_test) do nothing;
  select s.version, s.epoch into v_version, v_epoch from public.rf_master_state s where s.is_test = (select private.bom_test_mode()) for update;
  -- client ถือข้อมูลของรอบก่อนล้างข้อมูลทดสอบ: ไม่เขียนอะไร
  if p_epoch is not null and p_epoch <> v_epoch::text then raise exception 'RF_RESET'; end if;
  if p_base_version > v_version then raise exception 'RF_INVALID_PAYLOAD'; end if;
  if v_total = 0 then return private.rf_delta(p_base_version); end if;

  v_actor_name := v_actor.first_name || ' ' || v_actor.last_name;

  begin
    if p_action = any (v_fix_actions) then
      -- แก้ไข / ยกเลิก: ตัวเขียนของตัวเองกับแถวที่มีเครื่องหมายเท่านั้น · ผลข้างเคียงทั้งหมด (ใบส่งมอบต้นทาง ล็อต WO กล่อง แม่พิมพ์ ใบเบิก ล็อตวัตถุดิบ
      --   ล็อตยางเส้นยาว) เซิร์ฟเวอร์คำนวณเอง · สำเนาชุดอื่นที่ส่งมาไม่ถูกส่งให้ตัวเขียนใด จึงเขียนอะไรไม่ได้
      if p_action in ('correctLot', 'cancelLot') then
        v_res := private.rf_correct_lot(v_actor, v_actor_name, p_action, v_fix_row, p_base_version, v_version);
      elsif p_action in ('correctTransfer', 'cancelTransfer') then
        v_res := private.rf_correct_transfer(v_actor, v_actor_name, p_action, v_fix_row, p_base_version, v_version);
      else
        v_res := private.rf_cancel_requisition(v_actor, v_actor_name, v_fix_row, p_base_version, v_version);
      end if;
      v_bom_rods := v_bom_rods + coalesce((v_res ->> 'rodLots')::integer, 0);
      v_fix_audit := v_res -> 'audit';
    elsif p_action = 'saveStandard' then
      v_std_audit := private.rf_save_standard(v_actor.id, v_planner or v_rb, v_head or v_qah, coalesce(p_changes #> '{standards,upsert}', '[]'::jsonb), p_base_version, v_version);
    elsif p_action = 'approveStandards' then
      v_std_audit := private.rf_approve_standards(v_actor.id, coalesce(p_changes #> '{standards,upsert}', '[]'::jsonb), p_base_version, v_version);
    elsif p_action = 'saveStandardTol' then
      v_tol_audit := private.rf_save_standard_tols(v_actor.id, v_actor_name, coalesce(p_changes #> '{standardTols,upsert}', '[]'::jsonb), p_base_version, v_version);
    else
      perform private.rf_save_materials(v_actor.id, p_action, coalesce(p_changes #> '{materials,upsert}', '[]'::jsonb), p_base_version, v_version);
      perform private.rf_save_recipes(v_actor.id, v_head, coalesce(p_changes #> '{recipes,upsert}', '[]'::jsonb), p_base_version, v_version);
      v_res := private.rf_save_orders(v_actor, v_actor_name, v_planner, v_rb, v_head,
                                      coalesce(p_changes #> '{orders,upsert}', '[]'::jsonb), p_base_version, v_version);
      v_bom_jobs := v_bom_jobs + (v_res ->> 'jobs')::integer;
      v_bom_orders := v_bom_orders + (v_res ->> 'orders')::integer;
      perform private.rf_save_molds(v_actor.id, v_planner or v_rb, p_action, coalesce(p_changes #> '{molds,upsert}', '[]'::jsonb), p_base_version, v_version);
      -- ใบสั่งซื้อก่อนล็อตวัตถุดิบ (RF_STALE ของใบมาก่อนสิทธิ์ของล็อต) แล้วตรวจว่าใบรับเข้ามีล็อตใหม่ที่ตรงกันหลังตัวเขียนล็อต
      v_po := private.rf_save_purchase_orders(v_actor, v_actor_name, v_planner, v_rb, v_st, p_action,
                                              coalesce(p_changes #> '{purchaseOrders,upsert}', '[]'::jsonb), p_base_version, v_version);
      v_bom_stock := coalesce((v_po ->> 'bomStock')::integer, 0);
      -- คำสั่งคลังเคมี (20261220010000): สำเนาล็อตที่มาด้วยต้องตรงกับที่เก็บทุกช่องยกเว้นยอด (ล็อตใหม่ / เปลี่ยนสถานะ / ข้อมูลล็อต = RF_INVALID_CHEM)
      --   ตรวจก่อนตัวเขียนล็อต ตัวเขียนล็อตจึงข้ามทุกแถว (ไม่มีการรับเข้าหรือกักกันภายใต้คำสั่งคลังเคมี)
      if p_action = any (v_chem_actions) then
        perform private.rf_check_chem_lot_copies(coalesce(p_changes #> '{materialLots,upsert}', '[]'::jsonb), p_base_version, v_version);
      end if;
      perform private.rf_save_material_lots(v_actor.id, v_planner, v_st, v_qa, coalesce(p_changes #> '{materialLots,upsert}', '[]'::jsonb), p_base_version, v_version);
      perform private.rf_check_po_receipt(v_actor.id, v_po -> 'receipt', v_version);
      -- รับบรรทัดของซื้อ = ไม่มีล็อตวัตถุดิบมาด้วย (ล็อตที่ถูกเขียนในคำสั่งนี้ = ย้อนทั้งคำสั่ง)
      if coalesce((v_po ->> 'partReceipt')::boolean, false)
         and exists (select 1 from public.rf_material_lots t where t.is_test = (select private.bom_test_mode()) and t.changed_version > v_version) then
        raise exception 'RF_INVALID_PURCHASE';
      end if;
      -- เอกสารคลังเคมี ST / RB (20261220010000): หลังตัวเขียนล็อต (สำเนาล็อตที่มากับคำสั่งถูกเมินยอด) ก่อนใบเบิก · ล็อกล็อตตามเลขล็อตเหมือนตัวเขียนใบเบิก
      --   สิทธิ์ใช้ฝ่ายวางแผนคลังเคมี (private.rf_chem_planner) ไม่ใช่ v_planner (bom_can_edit รวมผู้จัดการแผนกทุกแผนกในสายผลิต)
      perform private.rf_save_chem_docs(v_actor, v_actor_name, private.rf_chem_planner(v_actor), v_rb, v_st, p_action,
                                        coalesce(p_changes #> '{chemDocs,upsert}', '[]'::jsonb), p_base_version, v_version);
      -- รับเคมีคืนเข้าล็อตเดิม (returnRequisition: ใบคลัง ST = แผนก ST หรือ admin · ใบคลัง RB = ฝ่ายวางแผนคลังเคมี หรือ RB) ใช้ตัวเขียนของตัวเอง · คำสั่งอื่นใช้ตัวเขียนใบเบิกเดิม
      if p_action = 'returnRequisition' then
        perform private.rf_return_requisitions(v_actor, v_actor_name, coalesce(p_changes #> '{requisitions,upsert}', '[]'::jsonb), p_base_version, v_version);
      else
        -- ใบเบิกเกินใบสั่งผลิตที่คำสั่งนี้จะสร้าง (มี extra และเลขนี้ยังไม่มีในฐาน) สำหรับ audit (20270308010000)
        select array_agg(btrim(t.e ->> 'id')) into v_new_reqs
        from jsonb_array_elements(coalesce(p_changes #> '{requisitions,upsert}', '[]'::jsonb)) as t(e)
        where jsonb_typeof(t.e) = 'object' and t.e ? 'extra'
          and not exists (select 1 from public.rf_requisitions q where q.is_test = (select private.bom_test_mode()) and q.req_no = btrim(t.e ->> 'id'));
        perform private.rf_save_requisitions(v_actor.id, v_actor_name, v_planner or v_rb, p_action, coalesce(p_changes #> '{requisitions,upsert}', '[]'::jsonb), p_base_version, v_version);
        select jsonb_build_object('requisition', q.req_no, 'order', q.order_no, 'batches', q.batches, 'reason', q.extra_reason) into v_extra_req
        from public.rf_requisitions q
        where q.is_test = (select private.bom_test_mode()) and q.req_no = any (v_new_reqs) and q.extra_reason is not null;
      end if;
      -- ป้อนผลผลิตกลับงาน BOM เกิดที่ล็อตตกแต่งผ่าน (rf_save_lots) และตอน QA ตัดสินล็อตตกแต่งเป็น pass (rf_save_qc) เท่านั้น ใบส่งมอบรับมอบไม่เขียน BOM
      v_res := private.rf_save_lots(v_actor, v_actor_name, v_planner or v_rb, v_planner or v_rb, p_action, coalesce(p_changes #> '{lots,upsert}', '[]'::jsonb), p_base_version, v_version);
      v_bom_jobs := v_bom_jobs + (v_res ->> 'jobs')::integer;
      v_bom_orders := v_bom_orders + (v_res ->> 'orders')::integer;
      -- คลังแท่งยาว SR (20261202010000): ล็อตตกแต่งของ WO ที่ผูกงาน BOM ที่ผ่าน = แท่งรอรับเข้าคลัง (bom_rod_lots) นับเป็นการเขียนฝั่ง BOM
      v_bom_rods := v_bom_rods + coalesce((v_res ->> 'rodLots')::integer, 0);
      -- รับมอบใบส่งมอบ WIP: แผนก RB หรือกลุ่มวางแผน (20261204010000 · เดิมแผนก SR)
      perform private.rf_save_transfers(v_actor, v_planner or v_rb, v_planner or v_rb,
                                        coalesce(p_changes #> '{transfers,upsert}', '[]'::jsonb), p_base_version, v_version);
      -- กล่องสินค้า (20261207010000): รับเข้า / ส่งมอบ = แผนก WH หรือ admin · ย้อนรับเข้า / ย้อนส่งมอบ = ผู้จัดการแผนก WH หรือ admin (ตรวจในตัวเขียน)
      --   รับเข้าล็อตที่ส่งมอบให้ลูกค้าของ WO ที่ผูกงาน BOM = นับยอดเข้างาน RB · ย้อนรับเข้า = ถอนยอดนั้น (เขียนฝั่ง BOM นับใน v_bom_jobs / v_bom_orders)
      v_res := private.rf_save_boxes(v_actor, v_actor_name, p_action, coalesce(p_changes #> '{fgBoxes,upsert}', '[]'::jsonb), p_base_version, v_version);
      v_bom_jobs := v_bom_jobs + (v_res ->> 'jobs')::integer;
      v_bom_orders := v_bom_orders + (v_res ->> 'orders')::integer;
      v_res := private.rf_save_qc(v_actor, v_planner or v_qa, v_planner or v_rb, coalesce(p_changes #> '{qcRecords,upsert}', '[]'::jsonb), p_base_version, v_version);
      v_bom_jobs := v_bom_jobs + (v_res ->> 'jobs')::integer;
      v_bom_orders := v_bom_orders + (v_res ->> 'orders')::integer;
      v_bom_rods := v_bom_rods + coalesce((v_res ->> 'rodLots')::integer, 0);
      perform private.rf_save_ncrs(v_actor, v_actor_name, v_planner or v_qa, v_planner or v_qa or v_rb, coalesce(p_changes #> '{ncrs,upsert}', '[]'::jsonb), p_base_version, v_version);
    end if;
  exception
    when unique_violation then
      raise exception 'RF_CONFLICT';
    when check_violation or not_null_violation or foreign_key_violation or invalid_text_representation
      or numeric_value_out_of_range or string_data_right_truncation or datetime_field_overflow then
      -- ข้อความกลาง ๆ ไม่คืนค่าหรือชื่อ constraint กลับไป
      raise exception 'RF_INVALID_DATA';
  end;

  -- ไม่มีแถวไหนเปลี่ยนจริง (ทุกเรคอร์ดตรงกับที่เก็บ หรือต่างกันเฉพาะช่องที่เซิร์ฟเวอร์คำนวณเอง): คืน delta โดยไม่เพิ่ม version ไม่เขียน audit
  -- แถวที่เขียนในคำสั่งนี้ถูก trigger ประทับ version ก่อนบันทึก + 1 จึงมี changed_version > v_version ส่วนฝั่ง BOM นับจาก v_bom_*
  if v_bom_jobs + v_bom_orders + v_bom_stock + v_bom_rods = 0
     and not exists (select 1 from public.rf_materials t where t.is_test = (select private.bom_test_mode()) and t.changed_version > v_version)
     and not exists (select 1 from public.rf_recipes t where t.is_test = (select private.bom_test_mode()) and t.changed_version > v_version)
     and not exists (select 1 from public.rf_orders t where t.is_test = (select private.bom_test_mode()) and t.changed_version > v_version)
     and not exists (select 1 from public.rf_molds t where t.is_test = (select private.bom_test_mode()) and t.changed_version > v_version)
     and not exists (select 1 from public.rf_material_lots t where t.is_test = (select private.bom_test_mode()) and t.changed_version > v_version)
     and not exists (select 1 from public.rf_requisitions t where t.is_test = (select private.bom_test_mode()) and t.changed_version > v_version)
     and not exists (select 1 from public.rf_lots t where t.is_test = (select private.bom_test_mode()) and t.changed_version > v_version)
     and not exists (select 1 from public.rf_transfers t where t.is_test = (select private.bom_test_mode()) and t.changed_version > v_version)
     and not exists (select 1 from public.rf_fg_boxes t where t.is_test = (select private.bom_test_mode()) and t.changed_version > v_version)
     and not exists (select 1 from public.rf_qc_records t where t.is_test = (select private.bom_test_mode()) and t.changed_version > v_version)
     and not exists (select 1 from public.rf_ncrs t where t.is_test = (select private.bom_test_mode()) and t.changed_version > v_version)
     and not exists (select 1 from public.rf_purchase_orders t where t.is_test = (select private.bom_test_mode()) and t.changed_version > v_version)
     and not exists (select 1 from public.rf_chem_docs t where t.is_test = (select private.bom_test_mode()) and t.changed_version > v_version)
     and not exists (select 1 from public.rf_standards t where t.is_test = (select private.bom_test_mode()) and t.changed_version > v_version)
     and not exists (select 1 from public.rf_standard_tols t where t.is_test = (select private.bom_test_mode()) and t.changed_version > v_version) then
    return private.rf_delta(p_base_version);
  end if;

  v_version := v_version + 1;
  update public.rf_master_state set version = v_version, updated_at = now(), updated_by = v_actor.id where is_test = (select private.bom_test_mode());

  -- เขียนฝั่ง BOM (ผูกงาน / ป้อนผลผลิตกลับ / ล้างการผูก / ล็อตยางเส้นยาวที่ตามการแก้ไข): เพิ่มตัวนับ BOM อีก 1 (ล็อกไว้แล้วตอนเขียนงาน) แถวที่แก้ถูกประทับเวอร์ชันนี้โดย trigger แล้ว
  -- เขียน audit ของ BOM ด้วย ให้ประวัติ BOM บอกว่างาน/ใบเปลี่ยนเพราะ RubberFlow
  if v_bom_jobs + v_bom_orders + v_bom_stock + v_bom_rods > 0 then
    update public.bom_master_state set version = version + 1, updated_at = now(), updated_by = v_actor.id where is_test = (select private.bom_test_mode())
    returning version into v_bom_version;
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
    values (private.bom_audit_actor_id(), 'BOM_MASTER_SAVE', 'bom_master', v_bom_version::text,
            jsonb_build_object('client_action', 'rubberflow:' || p_action, 'version', v_bom_version, 'base_version', v_bom_version - 1,
                               'counts', jsonb_strip_nulls(jsonb_build_object(
                                 'jobs', case when v_bom_jobs > 0 then jsonb_build_object('upsert', v_bom_jobs) end,
                                 'orders', case when v_bom_orders > 0 then jsonb_build_object('upsert', v_bom_orders) end,
                                 'stock', case when v_bom_stock > 0 then jsonb_build_object('upsert', v_bom_stock) end,
                                 'rodLots', case when v_bom_rods > 0 then jsonb_build_object('upsert', v_bom_rods) end)),
                               'is_test', (select private.bom_test_mode()), 'persona_employee_no', v_actor.employee_no, 'persona_name', v_actor_name,
                               'entries', '[]'::jsonb));
  end if;

  -- metadata.correction (20270113010000): สิ่งที่หัวหน้า RB แก้ / ยกเลิก {kind, record, reason, changes} ตามที่เซิร์ฟเวอร์เขียนจริง (ไม่ใช่ข้อความของ client)
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (private.bom_audit_actor_id(), 'RF_SAVE', 'rf_master', v_version::text,
          jsonb_build_object('client_action', p_action, 'version', v_version, 'base_version', p_base_version, 'counts', v_counts,
                             'bom_jobs', v_bom_jobs, 'bom_orders', v_bom_orders, 'bom_stock', v_bom_stock, 'bom_rod_lots', v_bom_rods,
                             'is_test', (select private.bom_test_mode()), 'persona_employee_no', v_actor.employee_no, 'persona_name', v_actor_name,
                             'entries', v_audit)
          || (case when v_fix_audit is null then '{}'::jsonb else jsonb_build_object('correction', v_fix_audit) end)
          || (case when v_std_audit is null then '{}'::jsonb else jsonb_build_object('standards', v_std_audit) end)
          || (case when v_tol_audit is null then '{}'::jsonb else jsonb_build_object('standard_tols', v_tol_audit) end)
          || (case when v_extra_req is null then '{}'::jsonb else jsonb_build_object('extra_requisition', v_extra_req) end));
  return private.rf_delta(p_base_version);
end;
$$;
revoke all on function public.app_rf_save(jsonb, bigint, text, jsonb, text) from public, anon;
grant execute on function public.app_rf_save(jsonb, bigint, text, jsonb, text) to authenticated;

-- 11. เลิกใช้ตัวเขียนสเปกการอบ (ตาราง rf_cure_specs คงไว้ ใช้ตัดสินตอนแก้ล็อตที่บันทึกก่อนไฟล์นี้) ---------------------------------------
drop function private.rf_save_cure_specs(uuid, jsonb, bigint, bigint);
drop function private.rf_parse_cure(jsonb);
comment on table public.rf_cure_specs is 'เลิกใช้กับล็อตใหม่ตั้งแต่ 20270310010000 (แทนด้วย rf_standards) · อ่านอย่างเดียว ใช้ตัดสินตอนแก้ล็อตอบที่บันทึกก่อนมีใบมาตรฐาน';
