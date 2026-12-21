-- ============================================================================
-- BOM โหมดทดสอบ: คลังยางเส้นยาว SR เก็บล็อตเดียวได้หลายช่อง (ช่องละกี่เส้นก็ระบุ) + หน่วยความยาวของยางเส้นยาว
--
-- ทำไม (คำตอบเจ้าของโรงงาน 2026-12-21): การ์ดช่องของคลัง SR ต้องรู้ว่าแต่ละช่องมีกี่เส้นของล็อตไหน ล็อตหนึ่งแยกเก็บหลายช่องได้ (A-01 = 30 เส้น, A-02 = 20 เส้น)
--   ตำแหน่งยังเป็นข้อความที่ SR พิมพ์เอง (ไม่มีทะเบียนช่อง) · จ่ายให้ GR: FIFO ข้ามล็อตเหมือนเดิม ในล็อตเดียวกันหยิบตามเลขช่อง (A-2 ก่อน A-10)
--   ความยาวของยางเส้นยาวเก็บหน่วยคู่ตัวเลข (rubber.lengthUnit = mm | cm | m) · ข้อมูลเดิม: RB = cm, SE = mm (ตรวจชื่อชิ้นของ production แล้ว)
--   ยังเป็นโหมดทดสอบเท่านั้น: ไม่แตะ private.bom_real_open()
--
-- โครงสร้าง (ไม่มีตารางใหม่ จึงไม่มี RLS / grant ใหม่ · bom_rod_moves ยังปิดการเข้าถึงตรงทุกบทบาท):
--   bom_rod_moves.slot text not null default '' (<= 40) · ถังของสต็อกเป็น (lot_id, owner_order_pk, slot) · ยอดช่อง = ผลรวม qty ของแถวในถังนั้น
--   kind ใหม่ 'relocate': แถวมาเป็นคู่ในคำสั่งเดียว -n ที่ช่องต้นทาง และ +n ที่ช่องปลายทาง ล็อตเดียวกัน เจ้าของเดียวกัน (for_order_pk / reverses_id ว่าง)
--   ดัชนี bom_rod_moves (lot_id, owner_order_pk, slot)
--   ข้อมูลเดิม: ล็อตหนึ่งตำแหน่งเดียว (bom_rod_lots.location) → แถวประวัติทั้งหมดของล็อตนั้นได้ slot = ตำแหน่งนั้น (ตัวพิมพ์ใหญ่ ตัดช่องว่าง) ล็อตที่ตำแหน่งว่างได้ slot ''
--   bom_rod_lots.location คงอยู่ ล็อตรอรับ / กัก = ที่ที่ล็อตรออยู่ · ล็อตในคลัง = ช่องแรกของล็อต (ข้อมูลประกอบ · ยอดช่องอ่านจากประวัติเสมอ)
--   ชิ้น RB / SE ที่มีข้อมูลยาง: rubber.lengthUnit ใส่ให้ (RB = 'cm', SE = 'mm') ตามที่ client ถือเป็นค่าเริ่มต้นอยู่แล้ว จึงแสดงผลเหมือนเดิมทุกประการ
--   ถ้ามีแถวถูกแก้: ตัวนับ bom_master_state เพิ่ม 1 (ต่อโหมด) เพื่อให้ client ที่ถือ snapshot เก่ารับ delta ของแถวที่เติม slot / lengthUnit
--
-- รูปแถวที่ client ส่ง (action เดิม ชื่อเดิม · คำขอรูปเก่ายังใช้ได้ทั้งหมดระหว่างช่วง deploy)
--   receiveRods        {id, qtyReceived, location, qc, slots?}  slots = [{slot, qty}] 1-20 แถว ช่องไม่ซ้ำ (หลัง trim + ตัวพิมพ์ใหญ่) qty > 0 ผลรวม = qtyReceived
--                      ไม่มี slots = หนึ่งช่อง = location ทั้งจำนวน · ตรวจไม่ผ่าน (held) ได้ช่องเดียว (slots > 1 แถว = BOM_ROD_SLOT_INVALID) เก็บที่ lot.location ไม่เขียนแถวประวัติ
--                      ผ่าน: แถว receive หนึ่งแถวต่อช่อง (ส่วนที่งานของใบต้องการเข้าถังของใบ ไล่ตามลำดับช่องที่ส่ง ที่เหลือเข้าสต็อกกลาง) · lot.location = ช่องแรก
--                      ตอน QA ยอมรับล็อตที่กัก (decideRods accept) ใช้ lot.location เป็นช่อง
--   receiveRodsOpening {id, lotNo, itemCode, qty, location, note, slots?}  กฎ slots เหมือนกัน
--   setRodLocation     {id, location} (เดิม) หรือ {id, from, to, moveId, qty?, note?} (ใหม่ · moveId = uuid ของแถว relocate แถวแรก ส่งซ้ำ = BOM_INVALID_ROD)
--                      ล็อตกัก: แก้ lot.location (location หรือ to) · ล็อตในคลัง รูปใหม่: ย้าย qty (ไม่ใส่ = ทั้งหมด) จากช่อง from ไป to (from <> to)
--                      หยิบจากถังของช่อง from ตามลำดับ: สต็อกกลางก่อน แล้วถังของใบตามลำดับเดิม · คู่ relocate ต่อถังที่แตะ · เกินที่ช่องมี = BOM_ROD_SLOT_SHORT
--                      ถ้า lot.location = from และช่อง from ว่างแล้ว lot.location = to · ล็อตในคลัง รูปเก่า {id, location}: ย้ายทุกช่องมารวมที่ location
--   issueRods          {..., slot?} มี slot: ยอดถัง (ล็อต, เจ้าของ, ช่อง) + qty >= 0 ไม่ใช่ = BOM_ROD_SLOT_SHORT · ไม่มี slot (client เก่า): แบ่งแถวตามช่องของถังนั้นตามเลขช่อง
--                      (ยอดถังรวมไม่พอ = BOM_ROD_EXCEEDS เหมือนเดิม · แถวแรกที่แบ่งใช้ id ของ client แถวที่เหลือ id ใหม่)
--   reverseRodIssue    แถว unissue คัดลอก slot ของแถว issue ที่ย้อน
--   adjustRods         {..., slot?} มี slot: ลบเกินยอดสต็อกกลางของช่อง = BOM_ROD_SLOT_SHORT · ไม่มี slot: สต็อกกลางของล็อตอยู่ช่องเดียว → ช่องนั้น · ไม่มีเลย → lot.location
--                      · มากกว่าหนึ่งช่อง = BOM_ROD_SLOT_REQUIRED · ยอดเกินยอดถัง = BOM_ROD_EXCEEDS เหมือนเดิม
--   ปล่อยผลิต (private.bom_rod_take) / เปิดใบกลับ (private.bom_rod_return): คู่ transfer คงช่องเดิม (แท่งไม่ได้ย้ายที่จริง) ปล่อยผลิตไล่ล็อตเก่าก่อน ในถังเดียวกันไล่ช่องตามเลขช่อง
--                      เปิดใบกลับคืนต่อล็อต k = min(transfer สุทธิ, ยอดถังของใบ) แล้วกระจายตามช่องที่ถังของใบมียอด (รองรับกรณีที่ย้ายช่องหลังหยิบ)
--   รหัสข้อผิดพลาดใหม่: BOM_ROD_SLOT_SHORT (ช่องมีไม่พอ) · BOM_ROD_SLOT_REQUIRED (ต้องระบุช่อง) · BOM_ROD_SLOT_INVALID (ข้อความช่องผิด / ซ้ำ / ผลรวมไม่ตรง / เกิน 20 แถว)
--   ชุดเรคอร์ด rodMoves เพิ่มคีย์ slot · private.bom_save_items รับ rubber.lengthUnit ('mm' | 'cm' | 'm' · อื่น = BOM_INVALID_RUBBER)
--
-- นิยามที่แทนที่ (ลายเซ็น / security definer / search_path / สิทธิ์ เหมือนเดิม):
--   private.bom_rod_credit(uuid, text, public.bom_rod_lots)       จาก 20261202010000_bom_sr_rod_store.sql · เหลือตัวห่อ เรียก private.bom_rod_credit_slots (ใหม่)
--   private.bom_rod_save_lots(public.employees, text, boolean, text, jsonb)  จาก 20261221010000_qa_head_decisions.sql
--   private.bom_rod_save_moves(public.employees, boolean, text, jsonb)       จาก 20261204010000_bom_sr_store_module.sql
--   private.bom_rod_take(uuid, jsonb, jsonb, uuid) / private.bom_rod_return(uuid, uuid)  จาก 20261202010000_bom_sr_rod_store.sql
--   แก้ในที่ด้วย replace (ต้องพบข้อความเดิมพอดีหนึ่งที่ ไม่เช่นนั้น migration ล้ม):
--   private.bom_records(bigint) (prod md5 ก่อนแก้ = ผลของ 20261227010000 §7 + 20270110010000 §3 + 20270222010000 §1: เพิ่ม 'slot' ในเรคอร์ด rodMoves)
--   private.bom_save_items(uuid, jsonb, bigint, bigint) (ผลของ 20261130010000 + 20270110010000 §3: เพิ่มคีย์ lengthUnit)
--   ใหม่: private.bom_slot_sort_key(text), private.bom_rod_slot_balance(uuid, uuid, text), private.bom_rod_slot_total(uuid, text), private.bom_rod_slots(jsonb, numeric), private.bom_rod_credit_slots(...)
--   ไม่แตะ: private.bom_rod_balance / bom_rod_free / bom_rod_owned (ผลรวมไม่แยกช่อง) · app_bom_save_master (นับ moves จากผลตัวเขียน) · private.bom_real_open()
--
-- ก่อน apply / ลำดับ deploy: Pilot Web ใน PR เดียวกับไฟล์นี้ส่ง slots / slot / from-to และอ่านคีย์ slot ของ rodMoves จึงต้อง apply ไฟล์นี้ที่ production
--   (ด้วยการอนุมัติของผู้ใช้ ครั้งนี้เท่านั้น) ก่อน merge ตาม "Deployment order" ใน AGENTS.md · ก่อน apply เทียบ md5(pg_get_functiondef(oid)) ของฟังก์ชันที่ replace
--   ที่ production กับนิยามต้นทางข้างบน แล้ว apply "ไฟล์ที่อยู่บน branch" ตรง ๆ · หลัง apply เทียบ md5 กับ local stack ที่ผ่าน db:test
--   Pilot เก่า + ฐานข้อมูลใหม่: ทำงานได้ (รูปคำขอเก่ารับทั้งหมด · ล็อตที่แยกหลายช่องแล้วจะแสดงเป็นล็อตเดียวในหน้าเก่า)
--   Pilot ใหม่ + ฐานข้อมูลเก่า: slots / slot ถูกเมิน · rodMoves ไม่มีคีย์ slot · ย้ายช่องแบบ from-to ไม่ได้ · จึงห้าม merge ก่อน apply
--
-- Rollback (ข้อมูลทดสอบเท่านั้น) ลำดับสำคัญ:
--   1) create or replace ฟังก์ชันที่แทนที่กลับด้วยนิยามต้นทางข้างบน แล้ว drop function private.bom_rod_credit_slots(uuid, text, public.bom_rod_lots, jsonb),
--      private.bom_rod_slots(jsonb, numeric), private.bom_rod_slot_balance(uuid, uuid, text), private.bom_slot_sort_key(text)
--      (bom_records / bom_save_items: replace กลับ 'slot', m.slot, และสาขา lengthUnit ในนิยามด้วยมือ)
--   2) delete from public.bom_rod_moves where kind = 'relocate' (ยอดช่องหาย ยอดรวมต่อถังไม่เปลี่ยน เพราะคู่ relocate รวมเป็นศูนย์)
--   3) alter table public.bom_rod_moves drop constraint bom_rod_moves_shape_check, drop constraint bom_rod_moves_kind_check แล้วสร้างตาม 20261202010000
--      · drop index bom_rod_moves_bucket_idx · drop column slot
--   4) update public.bom_items set rubber = rubber - 'lengthUnit' where rubber ? 'lengthUnit'
-- ============================================================================

-- 0. ตรวจฐานที่ migration นี้ต่อยอด -------------------------------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.bom_rod_moves') is null or to_regclass('public.bom_rod_lots') is null or to_regclass('public.bom_items') is null
     or to_regprocedure('private.bom_records(bigint)') is null
     or to_regprocedure('private.bom_save_items(uuid,jsonb,bigint,bigint)') is null
     or to_regprocedure('private.bom_rod_credit(uuid,text,public.bom_rod_lots)') is null
     or to_regprocedure('private.bom_rod_save_lots(public.employees,text,boolean,text,jsonb)') is null
     or to_regprocedure('private.bom_rod_save_moves(public.employees,boolean,text,jsonb)') is null
     or to_regprocedure('private.bom_rod_take(uuid,jsonb,jsonb,uuid)') is null
     or to_regprocedure('private.bom_rod_return(uuid,uuid)') is null
     or to_regprocedure('private.bom_rod_balance(uuid,uuid)') is null then
    raise exception 'ไม่พบตาราง / ฟังก์ชันของคลังยางเส้นยาว (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
end $$;

-- 1. ตาราง: ช่องของสต็อก + kind relocate --------------------------------------------------------------------------------------------
alter table public.bom_rod_moves add column slot text not null default '' check (char_length(slot) <= 40);
comment on column public.bom_rod_moves.slot is 'ช่องจัดเก็บที่แถวนี้เปลี่ยนยอด (ข้อความที่ SR พิมพ์เอง ตัวพิมพ์ใหญ่ ตัดช่องว่าง) · ถังของสต็อก = (lot_id, owner_order_pk, slot) · ว่าง = ยังไม่ได้บันทึกช่อง (20270301010000)';

-- ชื่ออัตโนมัติของ check ระดับคอลัมน์ใน 20261202010000 (kind text not null check (...)) · ชื่อผิดให้ล้มดีกว่าค้าง check เดิมไว้
alter table public.bom_rod_moves drop constraint bom_rod_moves_kind_check;
alter table public.bom_rod_moves add constraint bom_rod_moves_kind_check
  check (kind in ('receive', 'transfer', 'issue', 'unissue', 'adjust', 'relocate'));
alter table public.bom_rod_moves drop constraint bom_rod_moves_shape_check;
alter table public.bom_rod_moves add constraint bom_rod_moves_shape_check check (
  (kind = 'receive' and qty > 0 and for_order_pk is null and reverses_id is null)
  or (kind = 'transfer' and for_order_pk is not null and reverses_id is null)
  or (kind = 'issue' and qty < 0 and for_order_pk is not null and reverses_id is null)
  or (kind = 'unissue' and qty > 0 and for_order_pk is not null and reverses_id is not null and reverses_id <> id
      and char_length(btrim(note)) between 3 and 300)
  or (kind = 'adjust' and owner_order_pk is null and for_order_pk is null and reverses_id is null and char_length(btrim(note)) between 3 and 300)
  or (kind = 'relocate' and for_order_pk is null and reverses_id is null));
comment on table public.bom_rod_moves is 'ประวัติสต็อกยางเส้นยาวที่จ่ายได้ของคลังยางเส้นยาว SR (receive / transfer / issue / unissue / adjust / relocate) ต่อถัง (ล็อต, ใบเจ้าของ, ช่อง) · relocate = ย้ายช่องเป็นคู่ -n / +n · เขียนผ่าน app_bom_save_master เท่านั้น ไม่มีสิทธิ์เขียนจาก client';
create index bom_rod_moves_bucket_idx on public.bom_rod_moves (lot_id, owner_order_pk, slot);

-- ข้อมูลเดิม: หนึ่งล็อตหนึ่งช่อง
update public.bom_rod_lots set location = upper(btrim(location)) where location <> upper(btrim(location));
update public.bom_rod_moves m set slot = upper(btrim(l.location))
from public.bom_rod_lots l
where l.id = m.lot_id and l.is_test = m.is_test and l.location <> '' and m.slot <> upper(btrim(l.location));

-- ชิ้น RB / SE: หน่วยความยาวที่ client ถือเป็นค่าเริ่มต้นอยู่แล้ว (RB = cm, SE = mm)
update public.bom_items
set rubber = rubber || jsonb_build_object('lengthUnit', case kind when 'RB' then 'cm' else 'mm' end)
where kind in ('RB', 'SE') and rubber is not null and jsonb_typeof(rubber) = 'object' and not (rubber ? 'lengthUnit');

-- แถวที่ถูกแก้ถูกประทับ changed_version = ตัวนับ + 1 · เพิ่มตัวนับ 1 ให้ client ที่ถือ snapshot เก่ารับ delta (ไม่มีแถว = ไม่เพิ่ม)
update public.bom_master_state s set version = s.version + 1, updated_at = now()
where exists (select 1 from public.bom_rod_moves m where m.is_test = s.is_test and m.changed_version > s.version)
   or exists (select 1 from public.bom_rod_lots l where l.is_test = s.is_test and l.changed_version > s.version)
   or exists (select 1 from public.bom_items i where i.is_test = s.is_test and i.changed_version > s.version);

-- 2. ตัวช่วย ----------------------------------------------------------------------------------------------------------------------
-- คีย์เรียงเลขช่องแบบธรรมชาติ: ช่วงตัวเลขเติม 0 ซ้ายให้ครบ 10 หลัก (A-2 < A-10) · เรียงด้วย collate "C"
create or replace function private.bom_slot_sort_key(p_slot text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(string_agg(case when t.m[1] is not null then repeat('0', greatest(10 - char_length(t.m[1]), 0)) || t.m[1] else t.m[2] end, '' order by t.ord), '')
  from regexp_matches(coalesce(p_slot, ''), '([0-9]+)|([^0-9]+)', 'g') with ordinality as t(m, ord)
$$;
revoke all on function private.bom_slot_sort_key(text) from public, anon, authenticated;

-- ยอดของถัง (ล็อต, เจ้าของ, ช่อง) · เจ้าของ null = สต็อกกลาง
create or replace function private.bom_rod_slot_balance(p_lot_id uuid, p_owner uuid, p_slot text)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(m.qty), 0)
  from public.bom_rod_moves m
  where m.is_test = (select private.bom_test_mode()) and m.lot_id = p_lot_id and m.owner_order_pk is not distinct from p_owner and m.slot = p_slot
$$;
revoke all on function private.bom_rod_slot_balance(uuid, uuid, text) from public, anon, authenticated;

-- ยอดรวมของล็อตในช่องเดียว (ทุกถัง)
create or replace function private.bom_rod_slot_total(p_lot_id uuid, p_slot text)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(m.qty), 0)
  from public.bom_rod_moves m
  where m.is_test = (select private.bom_test_mode()) and m.lot_id = p_lot_id and m.slot = p_slot
$$;
revoke all on function private.bom_rod_slot_total(uuid, text) from public, anon, authenticated;

-- ตรวจ slots ของคำขอรับเข้า: 1-20 แถว {slot, qty} ช่อง 1-40 ตัวอักษรหลัง trim + ตัวพิมพ์ใหญ่ ไม่ซ้ำ qty > 0 ผลรวม = p_total (คลาดไม่เกิน 1e-9) · คืนอาร์เรย์ที่ปรับแล้ว
create or replace function private.bom_rod_slots(p_node jsonb, p_total numeric)
returns jsonb
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  v_entry jsonb;
  v_slot text;
  v_qty numeric;
  v_sum numeric := 0;
  v_seen text[] := '{}';
  v_out jsonb := '[]'::jsonb;
begin
  if p_node is null or jsonb_typeof(p_node) <> 'array' or jsonb_array_length(p_node) not between 1 and 20 then raise exception 'BOM_ROD_SLOT_INVALID'; end if;
  for v_entry in select e.value from jsonb_array_elements(p_node) as e loop
    if jsonb_typeof(v_entry) <> 'object' then raise exception 'BOM_ROD_SLOT_INVALID'; end if;
    v_slot := upper(private.bom_text(v_entry, 'slot', 40, 1, 'BOM_ROD_SLOT_INVALID'));
    v_qty := private.bom_num(v_entry -> 'qty', 'BOM_ROD_SLOT_INVALID', 0, 1000000000);
    if v_qty is null or v_qty <= 0 or v_slot = any (v_seen) then raise exception 'BOM_ROD_SLOT_INVALID'; end if;
    v_seen := v_seen || v_slot;
    v_sum := v_sum + v_qty;
    v_out := v_out || jsonb_build_array(jsonb_build_object('slot', v_slot, 'qty', trim_scale(v_qty)));
  end loop;
  if abs(v_sum - p_total) > 0.000000001 then raise exception 'BOM_ROD_SLOT_INVALID'; end if;
  return v_out;
end;
$$;
revoke all on function private.bom_rod_slots(jsonb, numeric) from public, anon, authenticated;

-- 3. เครดิตล็อตที่เข้าคลังแบบยอมรับแล้ว ต่อช่อง ----------------------------------------------------------------------------------------
-- private.bom_rod_credit จาก 20261202010000_bom_sr_rod_store.sql: เหมือนเดิมแต่เขียนแถว receive หนึ่งแถวต่อช่องของ p_slots ([{slot, qty}] ผลรวม = qty_received)
-- ส่วนที่งานของใบต้องการเข้าถังของใบ ไล่ตามลำดับช่อง ที่เหลือเข้าสต็อกกลาง · คืน { moves, jobs, orders }
create or replace function private.bom_rod_credit_slots(p_actor_id uuid, p_actor_name text, p_lot public.bom_rod_lots, p_slots jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_q numeric := p_lot.qty_received;
  v_job public.bom_jobs%rowtype;
  v_ord public.bom_orders%rowtype;
  v_job_found boolean;
  v_open boolean;
  v_owned numeric;
  v_left numeric;
  v_part numeric;
  v_slot record;
  v_done numeric;
  v_status text;
  v_moves integer := 0;
  v_orders integer := 0;
begin
  if v_q is null or v_q <= 0 then raise exception 'BOM_INVALID_ROD'; end if;
  if p_slots is null or jsonb_typeof(p_slots) <> 'array' or jsonb_array_length(p_slots) < 1
     or (select coalesce(sum((e.value ->> 'qty')::numeric), 0) from jsonb_array_elements(p_slots) as e) <> v_q then
    raise exception 'BOM_INVALID_ROD';
  end if;
  select * into v_job from public.bom_jobs j
  where j.is_test = (select private.bom_test_mode()) and j.job_no = p_lot.job_no and j.order_pk = p_lot.order_pk
  for update;
  v_job_found := found;
  select * into v_ord from public.bom_orders o where o.is_test = (select private.bom_test_mode()) and o.id = p_lot.order_pk for update;
  v_open := coalesce(v_job_found and found and v_ord.status in ('released', 'in_progress') and v_job.status <> 'done', false);

  if not v_open then
    for v_slot in select e.value ->> 'slot' as slot, (e.value ->> 'qty')::numeric as qty from jsonb_array_elements(p_slots) with ordinality as e(value, ord) order by e.ord loop
      insert into public.bom_rod_moves (is_test, lot_id, item_code, kind, qty, owner_order_pk, for_order_pk, slot, note, created_by)
      values ((select private.bom_test_mode()), p_lot.id, p_lot.item_code, 'receive', v_slot.qty, null, null, v_slot.slot, '', p_actor_id);
      v_moves := v_moves + 1;
    end loop;
    return jsonb_build_object('moves', v_moves, 'jobs', 0, 'orders', 0);
  end if;

  v_owned := least(v_q, greatest(v_job.qty_planned - v_job.qty_done, 0));
  v_left := v_owned;
  for v_slot in select e.value ->> 'slot' as slot, (e.value ->> 'qty')::numeric as qty from jsonb_array_elements(p_slots) with ordinality as e(value, ord) order by e.ord loop
    v_part := least(v_left, v_slot.qty);
    if v_part > 0 then
      insert into public.bom_rod_moves (is_test, lot_id, item_code, kind, qty, owner_order_pk, for_order_pk, slot, note, created_by)
      values ((select private.bom_test_mode()), p_lot.id, p_lot.item_code, 'receive', v_part, p_lot.order_pk, null, v_slot.slot, '', p_actor_id);
      v_moves := v_moves + 1;
      v_left := v_left - v_part;
    end if;
    if v_slot.qty - v_part > 0 then
      insert into public.bom_rod_moves (is_test, lot_id, item_code, kind, qty, owner_order_pk, for_order_pk, slot, note, created_by)
      values ((select private.bom_test_mode()), p_lot.id, p_lot.item_code, 'receive', v_slot.qty - v_part, null, null, v_slot.slot, '', p_actor_id);
      v_moves := v_moves + 1;
    end if;
  end loop;

  v_done := v_job.qty_done + v_q;
  v_status := case when v_done >= v_job.qty_planned then 'done' else 'in_progress' end;
  update public.bom_jobs set
    qty_done = v_done,
    reports = v_job.reports || jsonb_build_array(jsonb_build_object(
      'at', private.bom_ms(now()), 'by', p_actor_name, 'good', v_q, 'reject', 0,
      'note', left('รับเข้าคลัง SR ผ่านตรวจ ล็อต ' || p_lot.lot_no
                   || case when v_q > v_owned then ' · เกิน ' || trim_scale(v_q - v_owned)::text || ' เข้าสต็อกกลาง' else '' end, 200))),
    status = v_status,
    done_at = case when v_status = 'done' then coalesce(v_job.done_at, now()) else null end,
    updated_at = now()
  where id = v_job.id;
  if v_ord.status = 'released' then
    update public.bom_orders set status = 'in_progress', updated_at = now() where id = v_ord.id;
    v_orders := 1;
  end if;
  return jsonb_build_object('moves', v_moves, 'jobs', 1, 'orders', v_orders);
end;
$$;
revoke all on function private.bom_rod_credit_slots(uuid, text, public.bom_rod_lots, jsonb) from public, anon, authenticated;

-- ลายเซ็นเดิม: ล็อตที่ยอมรับทีหลัง (QA ตัดสิน accept) ช่องเดียว = lot.location ทั้งจำนวน
create or replace function private.bom_rod_credit(p_actor_id uuid, p_actor_name text, p_lot public.bom_rod_lots)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.bom_rod_credit_slots(p_actor_id, p_actor_name, p_lot,
    jsonb_build_array(jsonb_build_object('slot', p_lot.location, 'qty', p_lot.qty_received)))
$$;
revoke all on function private.bom_rod_credit(uuid, text, public.bom_rod_lots) from public, anon, authenticated;

-- 4. ตัวเขียน receiveRods / decideRods / receiveRodsOpening / setRodLocation (หนึ่งแถว) -----------------------------------------------------
-- private.bom_rod_save_lots จาก 20261221010000_qa_head_decisions.sql (+ slots ของการรับเข้า · ย้ายช่อง from / to · ตำแหน่งเป็นตัวพิมพ์ใหญ่)
create or replace function private.bom_rod_save_lots(p_actor public.employees, p_actor_name text, p_planner boolean, p_action text, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_id_text text;
  v_lot public.bom_rod_lots%rowtype;
  v_item public.bom_items%rowtype;
  v_dept text := private.bom_dept_of(p_actor);
  v_q numeric;
  v_qc jsonb;
  v_values jsonb;
  v_clean jsonb := '{}'::jsonb;
  v_key text;
  v_val jsonb;
  v_num numeric;
  v_result text;
  v_pass boolean;
  v_note text;
  v_decision text;
  v_location text;
  v_lot_no text;
  v_code text;
  v_slots jsonb;
  v_slot record;
  v_from text;
  v_to text;
  v_has_from boolean := false;
  v_move_qty numeric;
  v_move_id text;
  v_move_uuid uuid;
  v_total numeric;
  v_left numeric;
  v_part numeric;
  v_bucket record;
  v_moves integer := 0;
  v_res jsonb := jsonb_build_object('moves', 0, 'jobs', 0, 'orders', 0);
begin
  if p_action is null or p_action not in ('receiveRods', 'decideRods', 'receiveRodsOpening', 'setRodLocation') then raise exception 'BOM_INVALID_ROD'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) <> 1 then raise exception 'BOM_INVALID_ROD'; end if;
  v_row := p_rows -> 0;
  if jsonb_typeof(v_row) <> 'object' then raise exception 'BOM_INVALID_ROD'; end if;
  v_id_text := lower(private.bom_text(v_row, 'id', 40, 1, 'BOM_INVALID_ROD'));
  if v_id_text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'BOM_INVALID_ROD'; end if;

  if p_action = 'receiveRods' then
    v_q := private.bom_num(v_row -> 'qtyReceived', 'BOM_INVALID_ROD', 0, 1000000000);
    if v_q is null or v_q <= 0 then raise exception 'BOM_INVALID_ROD'; end if;
    v_qc := v_row -> 'qc';
    if v_qc is null or jsonb_typeof(v_qc) <> 'object' then raise exception 'BOM_INVALID_ROD'; end if;
    v_values := v_qc -> 'values';
    if v_values is null or jsonb_typeof(v_values) = 'null' then v_values := '{}'::jsonb; end if;
    if jsonb_typeof(v_values) <> 'object' then raise exception 'BOM_INVALID_ROD'; end if;
    -- ค่าที่วัด: เฉพาะสามมิติของสเปกการฉีด เป็นตัวเลข > 0 (null = ไม่ได้วัด)
    for v_key, v_val in select e.key, e.value from jsonb_each(v_values) as e loop
      if v_key not in ('thickness', 'width', 'weightPerM') then raise exception 'BOM_INVALID_ROD'; end if;
      v_num := private.bom_num(v_val, 'BOM_INVALID_ROD', 0, 1000000);
      if v_num is null then continue; end if;
      if v_num <= 0 then raise exception 'BOM_INVALID_ROD'; end if;
      v_clean := v_clean || jsonb_build_object(v_key, trim_scale(v_num));
    end loop;
    v_result := private.bom_text(v_qc, 'result', 10, 0, 'BOM_INVALID_ROD');
    if v_result not in ('pass', 'fail') then raise exception 'BOM_INVALID_ROD'; end if;
    v_note := private.bom_text(v_qc, 'note', 300, 0, 'BOM_INVALID_ROD');
    if v_result = 'fail' and char_length(v_note) < 3 then raise exception 'BOM_INVALID_ROD'; end if;
    -- ช่องจัดเก็บ: slots [{slot, qty}] (ผลรวม = qtyReceived) หรือ location (จำเป็น 1-40 ตัวอักษรหลังตัดช่องว่าง) = ช่องเดียวทั้งจำนวน · ตัวพิมพ์ใหญ่
    if coalesce(jsonb_typeof(v_row -> 'slots'), 'null') <> 'null' then
      v_slots := private.bom_rod_slots(v_row -> 'slots', v_q);
      -- ล็อตที่กัก (ตรวจไม่ผ่าน) ไม่แยกช่อง
      if v_result = 'fail' and jsonb_array_length(v_slots) > 1 then raise exception 'BOM_ROD_SLOT_INVALID'; end if;
      v_location := v_slots -> 0 ->> 'slot';
    else
      v_location := upper(private.bom_text(v_row, 'location', 40, 1, 'BOM_INVALID_ROD'));
      v_slots := jsonb_build_array(jsonb_build_object('slot', v_location, 'qty', trim_scale(v_q)));
    end if;
  elsif p_action = 'decideRods' then
    v_decision := private.bom_text(v_row, 'decision', 10, 1, 'BOM_INVALID_ROD');
    if v_decision not in ('accept', 'return', 'scrap') then raise exception 'BOM_INVALID_ROD'; end if;
    v_note := private.bom_text(v_row, 'decisionNote', 300, 3, 'BOM_INVALID_ROD');
  elsif p_action = 'receiveRodsOpening' then
    -- เลขล็อตตัวพิมพ์ใหญ่ 1-40 · FN- เป็นของล็อตตกแต่งของ RubberFlow (bom_rod_lot_create ใช้เลขเดียวกัน) จึงใช้ไม่ได้
    v_lot_no := upper(private.bom_text(v_row, 'lotNo', 40, 1, 'BOM_INVALID_ROD'));
    if v_lot_no like 'FN-%' then raise exception 'BOM_INVALID_ROD'; end if;
    v_code := private.bom_code(private.bom_text(v_row, 'itemCode', 60, 1, 'BOM_INVALID_ROD'));
    if v_code = '' then raise exception 'BOM_INVALID_ROD'; end if;
    v_q := private.bom_num(v_row -> 'qty', 'BOM_INVALID_ROD', 0, 1000000000);
    if v_q is null or v_q <= 0 then raise exception 'BOM_INVALID_ROD'; end if;
    if coalesce(jsonb_typeof(v_row -> 'slots'), 'null') <> 'null' then
      v_slots := private.bom_rod_slots(v_row -> 'slots', v_q);
      v_location := v_slots -> 0 ->> 'slot';
    else
      v_location := upper(private.bom_text(v_row, 'location', 40, 1, 'BOM_INVALID_ROD'));
      v_slots := jsonb_build_array(jsonb_build_object('slot', v_location, 'qty', trim_scale(v_q)));
    end if;
    -- ที่มา / เหตุผล (จำเป็น) 3-300
    v_note := private.bom_text(v_row, 'note', 300, 3, 'BOM_INVALID_ROD');
  else
    -- setRodLocation: รูปใหม่ {id, from, to, moveId, qty?, note?} (มี to) หรือรูปเก่า {id, location}
    if coalesce(jsonb_typeof(v_row -> 'to'), 'null') <> 'null' then
      v_to := upper(private.bom_text(v_row, 'to', 40, 1, 'BOM_ROD_SLOT_INVALID'));
      v_has_from := coalesce(jsonb_typeof(v_row -> 'from'), 'null') = 'string';
      v_from := case when v_has_from then upper(private.bom_text(v_row, 'from', 40, 0, 'BOM_ROD_SLOT_INVALID')) else '' end;
      if v_has_from and v_from = v_to then raise exception 'BOM_ROD_SLOT_INVALID'; end if;
      v_move_qty := private.bom_num(v_row -> 'qty', 'BOM_ROD_SLOT_INVALID', 0, 1000000000);
      if v_move_qty is not null and v_move_qty <= 0 then raise exception 'BOM_ROD_SLOT_INVALID'; end if;
      v_note := private.bom_text(v_row, 'note', 300, 0, 'BOM_INVALID_ROD');
      -- moveId (uuid ที่ client สร้างครั้งเดียวต่อการกดยืนยัน) = id ของแถว relocate แถวแรก (-n) · ส่งซ้ำหลังคำตอบหาย = ปฏิเสธเหมือน id ซ้ำของ issueRods / adjustRods
      v_move_id := lower(private.bom_text(v_row, 'moveId', 40, 1, 'BOM_INVALID_ROD'));
      if v_move_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'BOM_INVALID_ROD'; end if;
      if exists (select 1 from public.bom_rod_moves m where m.id = v_move_id::uuid) then raise exception 'BOM_INVALID_ROD'; end if;
      v_move_uuid := v_move_id::uuid;
      v_location := v_to;
    else
      v_location := upper(private.bom_text(v_row, 'location', 40, 1, 'BOM_INVALID_ROD'));
    end if;
  end if;

  -- สิทธิ์: รับเข้า / รับนอกใบสั่ง / ย้ายตำแหน่ง = แผนก SR หรือกลุ่มวางแผน
  -- ตัดสินล็อตที่กัก (20261221010000) = หัวหน้า QA (private.qa_head) เท่านั้น · พนักงาน QA กลุ่มวางแผน และแผนกอื่น = BOM_QA_HEAD_ONLY
  if p_action in ('receiveRods', 'receiveRodsOpening', 'setRodLocation') and not (p_planner or coalesce(v_dept = 'SR', false)) then
    raise exception 'BOM_FORBIDDEN';
  end if;
  if p_action = 'decideRods' and not private.qa_head(p_actor) then raise exception 'BOM_QA_HEAD_ONLY'; end if;

  -- รับนอกใบสั่ง: ล็อตใหม่ stored เป็นสต็อกกลางทันที (ไม่มีผลตรวจขนาด ไม่มีใบ / งาน / WO) + แถว receive หนึ่งแถวต่อช่อง
  if p_action = 'receiveRodsOpening' then
    select * into v_item from public.bom_items i where i.is_test = (select private.bom_test_mode()) and i.code = v_code;
    if not found or v_item.kind <> 'RB' then raise exception 'BOM_INVALID_ROD'; end if;
    if exists (select 1 from public.bom_rod_lots l where l.id = v_id_text::uuid) then raise exception 'BOM_INVALID_ROD'; end if;
    if exists (select 1 from public.bom_rod_lots l where l.is_test = (select private.bom_test_mode()) and l.lot_no = v_lot_no) then
      raise exception 'BOM_INVALID_ROD';
    end if;
    insert into public.bom_rod_lots (id, is_test, lot_no, item_code, order_pk, job_no, wo_no, recipe_code, uom, qty_sent, spec, status,
                                     qty_received, qc, received_by, received_at, location, source, source_note)
    values (v_id_text::uuid, (select private.bom_test_mode()), v_lot_no, v_item.code, null, null, null, null, v_item.uom, trim_scale(v_q), null, 'stored',
            trim_scale(v_q), null, p_actor.id, clock_timestamp(), v_location, 'opening', v_note)
    returning * into v_lot;
    for v_slot in select e.value ->> 'slot' as slot, (e.value ->> 'qty')::numeric as qty from jsonb_array_elements(v_slots) with ordinality as e(value, ord) order by e.ord loop
      insert into public.bom_rod_moves (is_test, lot_id, item_code, kind, qty, owner_order_pk, for_order_pk, slot, note, created_by)
      values ((select private.bom_test_mode()), v_lot.id, v_lot.item_code, 'receive', v_slot.qty, null, null, v_slot.slot, v_note, p_actor.id);
      v_moves := v_moves + 1;
    end loop;
    return jsonb_build_object('lots', 1, 'moves', v_moves, 'jobs', 0, 'orders', 0);
  end if;

  select * into v_lot from public.bom_rod_lots l where l.is_test = (select private.bom_test_mode()) and l.id = v_id_text::uuid for update;
  if not found then raise exception 'BOM_INVALID_ROD'; end if;

  if p_action = 'receiveRods' then
    if v_lot.status <> 'pending' then raise exception 'BOM_INVALID_TRANSITION'; end if;
    if v_q > v_lot.qty_sent then raise exception 'BOM_INVALID_ROD'; end if;
    -- มีสเปก: ทุกคีย์ของสเปกต้องมีค่า และผลที่ส่งมาต้องเท่ากับผลคำนวณ (rf_in_spec: |ค่า - target| <= tol เผื่อ 1e-9)
    if v_lot.spec is not null then
      v_pass := true;
      for v_key in select k.name from jsonb_object_keys(v_lot.spec) as k(name) loop
        if not (v_clean ? v_key) then raise exception 'BOM_INVALID_ROD'; end if;
        v_pass := v_pass and private.rf_in_spec((v_clean ->> v_key)::numeric, (v_lot.spec -> v_key ->> 'target')::numeric,
                                                (v_lot.spec -> v_key ->> 'tol')::numeric, null);
      end loop;
      if v_result <> (case when v_pass then 'pass' else 'fail' end) then raise exception 'BOM_INVALID_ROD'; end if;
    end if;
    update public.bom_rod_lots set
      status = case when v_result = 'pass' then 'stored' else 'held' end,
      qty_received = v_q,
      qc = jsonb_build_object('values', v_clean, 'result', v_result, 'note', v_note),
      received_by = p_actor.id,
      -- clock_timestamp: ลำดับรับเข้าจริงใช้เรียงล็อตเก่าก่อน (หลายการรับในธุรกรรมเดียวกันก็เรียงถูก)
      received_at = clock_timestamp(),
      location = v_location
    where id = v_lot.id
    returning * into v_lot;
    if v_result = 'pass' then
      v_res := private.bom_rod_credit_slots(p_actor.id, p_actor_name, v_lot, v_slots);
    end if;
  elsif p_action = 'decideRods' then
    if v_lot.status <> 'held' then raise exception 'BOM_INVALID_TRANSITION'; end if;
    update public.bom_rod_lots set
      status = case v_decision when 'accept' then 'stored' when 'return' then 'returned' else 'scrapped' end,
      decision = v_decision,
      decision_note = v_note,
      decided_by = p_actor.id,
      decided_at = clock_timestamp()
    where id = v_lot.id
    returning * into v_lot;
    if v_decision = 'accept' then
      v_res := private.bom_rod_credit(p_actor.id, p_actor_name, v_lot);
    end if;
  else
    -- ย้ายตำแหน่ง: เฉพาะล็อตที่อยู่ในคลัง (stored) หรือกักรอ QA (held) · ล็อตรอรับ คืน RB หรือทิ้งแล้ว = BOM_INVALID_TRANSITION
    if v_lot.status not in ('held', 'stored') then raise exception 'BOM_INVALID_TRANSITION'; end if;
    if v_lot.status = 'held' then
      -- ล็อตที่กักยังไม่มีสต็อก: แก้ที่ที่ล็อตรออยู่เท่านั้น
      update public.bom_rod_lots set location = v_location where id = v_lot.id;
    elsif v_to is not null then
      -- รูปใหม่: ย้าย v_move_qty (ไม่ใส่ = ทั้งหมด) จากช่อง from ไป to · หยิบจากถังของช่อง from: สต็อกกลางก่อน แล้วถังของใบตามลำดับเดิม
      if not v_has_from then raise exception 'BOM_ROD_SLOT_INVALID'; end if;
      select coalesce(sum(b.bal), 0) into v_total
      from (select sum(m.qty) as bal from public.bom_rod_moves m
            where m.is_test = (select private.bom_test_mode()) and m.lot_id = v_lot.id and m.slot = v_from
            group by m.owner_order_pk having sum(m.qty) > 0) as b;
      v_left := coalesce(v_move_qty, v_total);
      if v_left <= 0 or v_left > v_total then raise exception 'BOM_ROD_SLOT_SHORT'; end if;
      for v_bucket in
        select b.owner, b.bal
        from (select m.owner_order_pk as owner, sum(m.qty) as bal from public.bom_rod_moves m
              where m.is_test = (select private.bom_test_mode()) and m.lot_id = v_lot.id and m.slot = v_from
              group by m.owner_order_pk having sum(m.qty) > 0) as b
        left join public.bom_orders o on o.id = b.owner
        order by (b.owner is not null), o.released_at, o.pi_no collate "C"
      loop
        exit when v_left <= 0;
        v_part := least(v_left, v_bucket.bal);
        insert into public.bom_rod_moves (id, is_test, lot_id, item_code, kind, qty, owner_order_pk, for_order_pk, slot, note, created_by)
        values (coalesce(v_move_uuid, gen_random_uuid()), (select private.bom_test_mode()), v_lot.id, v_lot.item_code, 'relocate', -v_part, v_bucket.owner, null, v_from, coalesce(v_note, ''), p_actor.id),
               (gen_random_uuid(), (select private.bom_test_mode()), v_lot.id, v_lot.item_code, 'relocate', v_part, v_bucket.owner, null, v_to, coalesce(v_note, ''), p_actor.id);
        v_move_uuid := null;
        v_left := v_left - v_part;
        v_moves := v_moves + 2;
      end loop;
      -- ช่องแรกของล็อตว่างแล้ว: ช่องแรกใหม่ = ช่องปลายทาง
      if v_lot.location = v_from and private.bom_rod_slot_total(v_lot.id, v_from) = 0 then
        update public.bom_rod_lots set location = v_to where id = v_lot.id;
      end if;
      v_res := jsonb_build_object('moves', v_moves, 'jobs', 0, 'orders', 0);
    else
      -- รูปเก่า {id, location}: ย้ายทุกช่องมารวมที่ location (ความหมายเดิม: ล็อตมีที่เดียว)
      for v_bucket in
        select b.owner, b.slot, b.bal
        from (select m.owner_order_pk as owner, m.slot, sum(m.qty) as bal from public.bom_rod_moves m
              where m.is_test = (select private.bom_test_mode()) and m.lot_id = v_lot.id and m.slot <> v_location
              group by m.owner_order_pk, m.slot having sum(m.qty) > 0) as b
        left join public.bom_orders o on o.id = b.owner
        order by private.bom_slot_sort_key(b.slot) collate "C", b.slot collate "C", (b.owner is not null), o.released_at, o.pi_no collate "C"
      loop
        insert into public.bom_rod_moves (is_test, lot_id, item_code, kind, qty, owner_order_pk, for_order_pk, slot, note, created_by)
        values ((select private.bom_test_mode()), v_lot.id, v_lot.item_code, 'relocate', -v_bucket.bal, v_bucket.owner, null, v_bucket.slot, '', p_actor.id),
               ((select private.bom_test_mode()), v_lot.id, v_lot.item_code, 'relocate', v_bucket.bal, v_bucket.owner, null, v_location, '', p_actor.id);
        v_moves := v_moves + 2;
      end loop;
      update public.bom_rod_lots set location = v_location where id = v_lot.id;
      v_res := jsonb_build_object('moves', v_moves, 'jobs', 0, 'orders', 0);
    end if;
  end if;
  return v_res || jsonb_build_object('lots', 1);
end;
$$;
revoke all on function private.bom_rod_save_lots(public.employees, text, boolean, text, jsonb) from public, anon, authenticated;

-- 5. ตัวเขียน issueRods / reverseRodIssue / adjustRods ----------------------------------------------------------------------------------
-- private.bom_rod_save_moves จาก 20261204010000_bom_sr_store_module.sql (+ slot ของแถวจ่าย / ปรับ · ย้อนจ่ายคัดลอกช่อง · client เก่าไม่ส่ง slot = แบ่งตามเลขช่อง)
-- ลำดับตรวจ: รูปทุกแถว (BOM_INVALID_ROD / BOM_ROD_SLOT_INVALID) -> สิทธิ์ (BOM_FORBIDDEN) -> รายแถวใต้ล็อกแถวล็อต: สถานะ (BOM_INVALID_TRANSITION) -> รหัส / ถัง (BOM_INVALID_ROD)
-- -> ยอด (BOM_ROD_EXCEEDS ไม่ระบุช่อง · BOM_ROD_SLOT_SHORT ระบุช่อง) · คืนจำนวนแถวที่เขียน
create or replace function private.bom_rod_save_moves(p_actor public.employees, p_planner boolean, p_action text, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text := case p_action when 'issueRods' then 'issue' when 'reverseRodIssue' then 'unissue' when 'adjustRods' then 'adjust' end;
  v_dept text := private.bom_dept_of(p_actor);
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_row jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_seen text[] := '{}';
  v_id text;
  v_ref text;
  v_owner_pi text;
  v_for_pi text;
  v_code text;
  v_qty numeric;
  v_note text;
  v_slot_in text;
  v_slot text;
  v_slot_count integer;
  v_left numeric;
  v_part numeric;
  v_first boolean;
  v_bucket record;
  v_lot public.bom_rod_lots%rowtype;
  v_owner public.bom_orders%rowtype;
  v_for public.bom_orders%rowtype;
  v_orig public.bom_rod_moves%rowtype;
  v_owner_pk uuid;
  v_for_pk uuid;
  v_n integer := 0;
begin
  if v_kind is null then raise exception 'BOM_INVALID_ROD'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) < 1
     or jsonb_array_length(p_rows) > (case when v_kind = 'issue' then 50 else 1 end) then
    raise exception 'BOM_INVALID_ROD';
  end if;

  -- รูปทุกแถวก่อนสิทธิ์ (เหมือนตัวเขียนอื่น)
  for v_row in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(v_row) <> 'object' then raise exception 'BOM_INVALID_ROD'; end if;
    v_id := lower(private.bom_text(v_row, 'id', 40, 1, 'BOM_INVALID_ROD'));
    if v_id !~ v_uuid or v_id = any (v_seen) then raise exception 'BOM_INVALID_ROD'; end if;
    if exists (select 1 from public.bom_rod_moves m where m.id = v_id::uuid) then raise exception 'BOM_INVALID_ROD'; end if;
    v_seen := v_seen || v_id;
    if private.bom_text(v_row, 'kind', 10, 1, 'BOM_INVALID_ROD') <> v_kind then raise exception 'BOM_INVALID_ROD'; end if;
    -- หมายเหตุ: จ่าย <= 300 ไม่บังคับ · ย้อนจ่าย / ปรับยอด 3-300 บังคับ
    v_note := private.bom_text(v_row, 'note', 300, (case when v_kind = 'issue' then 0 else 3 end), 'BOM_INVALID_ROD');
    if v_kind = 'unissue' then
      v_ref := lower(private.bom_text(v_row, 'reversesId', 40, 1, 'BOM_INVALID_ROD'));
      if v_ref !~ v_uuid then raise exception 'BOM_INVALID_ROD'; end if;
      v_rows := v_rows || jsonb_build_array(jsonb_build_object('id', v_id, 'reversesId', v_ref, 'note', v_note));
      continue;
    end if;
    v_ref := lower(private.bom_text(v_row, 'lotId', 40, 1, 'BOM_INVALID_ROD'));
    if v_ref !~ v_uuid then raise exception 'BOM_INVALID_ROD'; end if;
    v_qty := private.bom_num(v_row -> 'qty', 'BOM_INVALID_ROD', -1000000000, 1000000000);
    if v_qty is null or v_qty = 0 or (v_kind = 'issue' and v_qty > 0) then raise exception 'BOM_INVALID_ROD'; end if;
    v_owner_pi := nullif(upper(private.bom_text(v_row, 'ownerOrderId', 40, 0, 'BOM_INVALID_ROD')), '');
    v_code := nullif(private.bom_code(private.bom_text(v_row, 'itemCode', 60, 0, 'BOM_INVALID_ROD')), '');
    -- ช่อง (ไม่บังคับ): ข้อความ 0-40 ตัวอักษรหลังตัดช่องว่าง ตัวพิมพ์ใหญ่ · ไม่ใช่ข้อความ = BOM_ROD_SLOT_INVALID · ไม่ส่ง / null = ไม่ระบุ
    v_slot_in := null;
    if coalesce(jsonb_typeof(v_row -> 'slot'), 'null') <> 'null' then
      if jsonb_typeof(v_row -> 'slot') <> 'string' then raise exception 'BOM_ROD_SLOT_INVALID'; end if;
      v_slot_in := upper(private.bom_text(v_row, 'slot', 40, 0, 'BOM_ROD_SLOT_INVALID'));
    end if;
    if v_kind = 'issue' then
      v_for_pi := upper(private.bom_text(v_row, 'forOrderId', 40, 1, 'BOM_INVALID_ROD'));
      if v_code is null then raise exception 'BOM_INVALID_ROD'; end if;
    else
      -- ปรับยอดได้เฉพาะสต็อกกลาง (ไม่มีใบเจ้าของ ไม่มีใบที่จ่ายให้)
      if v_owner_pi is not null or nullif(private.bom_text(v_row, 'forOrderId', 40, 0, 'BOM_INVALID_ROD'), '') is not null then
        raise exception 'BOM_INVALID_ROD';
      end if;
      v_for_pi := null;
    end if;
    v_rows := v_rows || jsonb_build_array(jsonb_build_object(
      'id', v_id, 'lotId', v_ref, 'qty', v_qty, 'ownerPi', v_owner_pi, 'forPi', v_for_pi, 'itemCode', v_code, 'note', v_note, 'slot', v_slot_in));
  end loop;

  -- สิทธิ์: จ่าย / ย้อนจ่าย / ปรับยอด = แผนก SR หรือกลุ่มวางแผน (ปรับยอดเดิมเป็นของกลุ่มวางแผนเท่านั้น · SR ทำได้ตั้งแต่ 20261204010000)
  if not (p_planner or coalesce(v_dept = 'SR', false)) then
    raise exception 'BOM_FORBIDDEN';
  end if;

  for v_row in select value from jsonb_array_elements(v_rows) loop
    if v_kind = 'unissue' then
      select * into v_orig from public.bom_rod_moves m
      where m.is_test = (select private.bom_test_mode()) and m.id = (v_row ->> 'reversesId')::uuid;
      if not found then raise exception 'BOM_INVALID_ROD'; end if;
      perform 1 from public.bom_rod_lots l where l.is_test = (select private.bom_test_mode()) and l.id = v_orig.lot_id for update;
      -- ย้อนได้เฉพาะแถว issue (อื่น = BOM_INVALID_ROD) ที่ยังไม่ถูกย้อน (ย้อนซ้ำ = BOM_INVALID_TRANSITION)
      if v_orig.kind <> 'issue' then raise exception 'BOM_INVALID_ROD'; end if;
      if exists (select 1 from public.bom_rod_moves m where m.is_test = (select private.bom_test_mode()) and m.reverses_id = v_orig.id) then
        raise exception 'BOM_INVALID_TRANSITION';
      end if;
      insert into public.bom_rod_moves (id, is_test, lot_id, item_code, kind, qty, owner_order_pk, for_order_pk, reverses_id, slot, note, created_by)
      values ((v_row ->> 'id')::uuid, (select private.bom_test_mode()), v_orig.lot_id, v_orig.item_code, 'unissue', -v_orig.qty,
              v_orig.owner_order_pk, v_orig.for_order_pk, v_orig.id, v_orig.slot, v_row ->> 'note', p_actor.id);
      v_n := v_n + 1;
      continue;
    end if;

    select * into v_lot from public.bom_rod_lots l
    where l.is_test = (select private.bom_test_mode()) and l.id = (v_row ->> 'lotId')::uuid
    for update;
    if not found then raise exception 'BOM_INVALID_ROD'; end if;
    if v_lot.status <> 'stored' then raise exception 'BOM_INVALID_TRANSITION'; end if;
    if (v_row ->> 'itemCode') is not null and (v_row ->> 'itemCode') <> v_lot.item_code then raise exception 'BOM_INVALID_ROD'; end if;
    v_qty := (v_row ->> 'qty')::numeric;
    v_slot_in := v_row ->> 'slot';
    v_owner_pk := null;
    v_for_pk := null;
    if v_kind = 'issue' then
      -- ใบที่จ่ายให้ต้อง released / in_progress · ถังต้นทางเป็นของใบนั้นเอง หรือสต็อกกลาง (ไม่มีเจ้าของ / ใบเจ้าของปิดแล้ว)
      select * into v_for from public.bom_orders o where o.is_test = (select private.bom_test_mode()) and o.pi_no = (v_row ->> 'forPi');
      if not found then raise exception 'BOM_INVALID_ROD'; end if;
      if v_for.status not in ('released', 'in_progress') then raise exception 'BOM_INVALID_TRANSITION'; end if;
      v_for_pk := v_for.id;
      if (v_row ->> 'ownerPi') is not null then
        select * into v_owner from public.bom_orders o where o.is_test = (select private.bom_test_mode()) and o.pi_no = (v_row ->> 'ownerPi');
        if not found then raise exception 'BOM_INVALID_ROD'; end if;
        if v_owner.id <> v_for.id and v_owner.status not in ('completed', 'cancelled') then raise exception 'BOM_INVALID_ROD'; end if;
        v_owner_pk := v_owner.id;
      end if;

      if v_slot_in is not null then
        -- ระบุช่อง: ยอดถัง (ล็อต, เจ้าของ, ช่อง) ห้ามติดลบ (อ่านรวมแถวที่เพิ่งเขียนในคำสั่งนี้)
        if private.bom_rod_slot_balance(v_lot.id, v_owner_pk, v_slot_in) + v_qty < 0 then raise exception 'BOM_ROD_SLOT_SHORT'; end if;
        insert into public.bom_rod_moves (id, is_test, lot_id, item_code, kind, qty, owner_order_pk, for_order_pk, slot, note, created_by)
        values ((v_row ->> 'id')::uuid, (select private.bom_test_mode()), v_lot.id, v_lot.item_code, 'issue', v_qty, v_owner_pk, v_for_pk,
                v_slot_in, v_row ->> 'note', p_actor.id);
        v_n := v_n + 1;
      else
        -- ไม่ระบุช่อง (client เก่า): ยอดถังรวมห้ามติดลบ แล้วแบ่งแถวตามช่องของถังนั้นตามเลขช่อง
        if private.bom_rod_balance(v_lot.id, v_owner_pk) + v_qty < 0 then raise exception 'BOM_ROD_EXCEEDS'; end if;
        v_left := -v_qty;
        v_first := true;
        for v_bucket in
          select m.slot, sum(m.qty) as bal
          from public.bom_rod_moves m
          where m.is_test = (select private.bom_test_mode()) and m.lot_id = v_lot.id and m.owner_order_pk is not distinct from v_owner_pk
          group by m.slot having sum(m.qty) > 0
          order by private.bom_slot_sort_key(m.slot) collate "C", m.slot collate "C"
        loop
          exit when v_left <= 0;
          v_part := least(v_left, v_bucket.bal);
          insert into public.bom_rod_moves (id, is_test, lot_id, item_code, kind, qty, owner_order_pk, for_order_pk, slot, note, created_by)
          values (case when v_first then (v_row ->> 'id')::uuid else gen_random_uuid() end, (select private.bom_test_mode()), v_lot.id, v_lot.item_code,
                  'issue', -v_part, v_owner_pk, v_for_pk, v_bucket.slot, v_row ->> 'note', p_actor.id);
          v_first := false;
          v_left := v_left - v_part;
          v_n := v_n + 1;
        end loop;
        if v_left > 0 then raise exception 'BOM_ROD_EXCEEDS'; end if;
      end if;
      continue;
    end if;

    -- ปรับยอด (สต็อกกลางเท่านั้น)
    if v_slot_in is not null then
      v_slot := v_slot_in;
      -- ระบุช่อง: ลบได้ไม่เกินยอดสต็อกกลางของช่อง · บวกเข้าช่องใหม่ได้
      if v_qty < 0 and private.bom_rod_slot_balance(v_lot.id, null, v_slot) + v_qty < 0 then raise exception 'BOM_ROD_SLOT_SHORT'; end if;
    else
      -- ไม่ระบุช่อง: ยอดถังรวมห้ามติดลบ · สต็อกกลางของล็อตอยู่ช่องเดียว = ช่องนั้น · ไม่มียอดเลย = ช่องแรกของล็อต · มากกว่าหนึ่งช่อง = ต้องระบุ
      if private.bom_rod_balance(v_lot.id, null) + v_qty < 0 then raise exception 'BOM_ROD_EXCEEDS'; end if;
      select count(*), min(b.slot) into v_slot_count, v_slot
      from (select m.slot from public.bom_rod_moves m
            where m.is_test = (select private.bom_test_mode()) and m.lot_id = v_lot.id and m.owner_order_pk is null
            group by m.slot having sum(m.qty) > 0) as b;
      if v_slot_count > 1 then raise exception 'BOM_ROD_SLOT_REQUIRED'; end if;
      if v_slot_count = 0 then v_slot := v_lot.location; end if;
    end if;
    insert into public.bom_rod_moves (id, is_test, lot_id, item_code, kind, qty, owner_order_pk, for_order_pk, slot, note, created_by)
    values ((v_row ->> 'id')::uuid, (select private.bom_test_mode()), v_lot.id, v_lot.item_code, 'adjust', v_qty, null, null, v_slot, v_row ->> 'note', p_actor.id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke all on function private.bom_rod_save_moves(public.employees, boolean, text, jsonb) from public, anon, authenticated;

-- 6. ปล่อยผลิต / เปิดใบกลับ: คู่ transfer คงช่องเดิม ----------------------------------------------------------------------------------------
-- private.bom_rod_take จาก 20261202010000_bom_sr_rod_store.sql: ล็อตเก่าก่อน (received_at แล้วเลขล็อต) ในล็อตเดียวกันถังไม่มีเจ้าของก่อน แล้วใบที่ปิดตาม released_at / เลข PI
-- ในถังเดียวกันไล่ช่องตามเลขช่อง · ต่อถัง (ล็อต, เจ้าของ, ช่อง) ที่หยิบสองแถว transfer ช่องเดียวกัน · ไม่พอ = BOM_ROD_EXCEEDS · คืนจำนวนแถว
create or replace function private.bom_rod_take(p_order_pk uuid, p_counts jsonb, p_expl jsonb, p_actor uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_need numeric;
  v_src record;
  v_part numeric;
  v_n integer := 0;
begin
  for v_code, v_need in
    select c.key, (c.value #>> '{}')::numeric
    from jsonb_each(coalesce(p_counts, '{}'::jsonb)) as c
    where jsonb_typeof(c.value) = 'number' and (c.value #>> '{}')::numeric > 0
      -- รหัส RB = บรรทัดผลระเบิดของใบที่ kind = 'RB' (กฎเดียวกับ client: netRequirements อ่านชนิดจากบรรทัดผลระเบิด)
      and exists (select 1 from jsonb_array_elements(coalesce(p_expl, '[]'::jsonb)) as e(line)
                  where e.line ->> 'itemCode' = c.key and e.line ->> 'kind' = 'RB')
    order by c.key collate "C"
  loop
    -- ล็อกแถวล็อตของรหัสนี้ (ยอดถังตรวจใต้ล็อกเดียวกับการจ่าย)
    perform 1 from public.bom_rod_lots l
    where l.is_test = (select private.bom_test_mode()) and l.item_code = v_code and l.status = 'stored'
    order by l.id
    for update;
    if private.bom_rod_free(v_code) < v_need then raise exception 'BOM_ROD_EXCEEDS'; end if;
    for v_src in
      select b.lot_id, b.owner, b.slot, b.bal
      from (select m.lot_id, m.owner_order_pk as owner, m.slot, sum(m.qty) as bal
            from public.bom_rod_moves m
            where m.is_test = (select private.bom_test_mode()) and m.item_code = v_code
            group by m.lot_id, m.owner_order_pk, m.slot) as b
      join public.bom_rod_lots l on l.id = b.lot_id
      left join public.bom_orders o on o.id = b.owner
      where b.bal > 0 and (b.owner is null or o.status in ('completed', 'cancelled'))
      order by l.received_at, l.lot_no collate "C", (b.owner is not null), o.released_at, o.pi_no collate "C",
               private.bom_slot_sort_key(b.slot) collate "C", b.slot collate "C"
    loop
      exit when v_need <= 0;
      v_part := least(v_need, v_src.bal);
      insert into public.bom_rod_moves (is_test, lot_id, item_code, kind, qty, owner_order_pk, for_order_pk, slot, note, created_by)
      values ((select private.bom_test_mode()), v_src.lot_id, v_code, 'transfer', -v_part, v_src.owner, p_order_pk, v_src.slot, '', p_actor),
             ((select private.bom_test_mode()), v_src.lot_id, v_code, 'transfer', v_part, p_order_pk, p_order_pk, v_src.slot, '', p_actor);
      v_need := v_need - v_part;
      v_n := v_n + 2;
    end loop;
    if v_need > 0 then raise exception 'BOM_ROD_EXCEEDS'; end if;
  end loop;
  return v_n;
end;
$$;
revoke all on function private.bom_rod_take(uuid, jsonb, jsonb, uuid) from public, anon, authenticated;

-- private.bom_rod_return จาก 20261202010000_bom_sr_rod_store.sql: ต่อล็อต k = min(transfer สุทธิเข้าถังของใบที่ for_order = ใบนี้, ยอดถังของใบในล็อตนั้น)
-- แล้วกระจาย k ตามช่องที่ถังของใบมียอด (ตามเลขช่อง) · ต่อช่องสองแถว transfer (-n ถังของใบ, +n สต็อกกลาง) ช่องเดียวกัน for_order_pk = ใบนี้ · คืนจำนวนแถว
create or replace function private.bom_rod_return(p_order_pk uuid, p_actor uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_src record;
  v_bucket record;
  v_left numeric;
  v_part numeric;
  v_n integer := 0;
begin
  for v_src in
    select t.lot_id, t.item_code, least(t.net_in, private.bom_rod_balance(t.lot_id, p_order_pk)) as k
    from (select m.lot_id, m.item_code, sum(m.qty) as net_in
          from public.bom_rod_moves m
          where m.is_test = (select private.bom_test_mode()) and m.kind = 'transfer'
            and m.for_order_pk = p_order_pk and m.owner_order_pk = p_order_pk
          group by m.lot_id, m.item_code) as t
    join public.bom_rod_lots l on l.id = t.lot_id
    order by t.item_code collate "C", l.received_at, l.lot_no collate "C"
  loop
    continue when v_src.k <= 0;
    v_left := v_src.k;
    for v_bucket in
      select m.slot, sum(m.qty) as bal
      from public.bom_rod_moves m
      where m.is_test = (select private.bom_test_mode()) and m.lot_id = v_src.lot_id and m.owner_order_pk = p_order_pk
      group by m.slot having sum(m.qty) > 0
      order by private.bom_slot_sort_key(m.slot) collate "C", m.slot collate "C"
    loop
      exit when v_left <= 0;
      v_part := least(v_left, v_bucket.bal);
      insert into public.bom_rod_moves (is_test, lot_id, item_code, kind, qty, owner_order_pk, for_order_pk, slot, note, created_by)
      values ((select private.bom_test_mode()), v_src.lot_id, v_src.item_code, 'transfer', -v_part, p_order_pk, p_order_pk, v_bucket.slot, '', p_actor),
             ((select private.bom_test_mode()), v_src.lot_id, v_src.item_code, 'transfer', v_part, null, p_order_pk, v_bucket.slot, '', p_actor);
      v_left := v_left - v_part;
      v_n := v_n + 2;
    end loop;
  end loop;
  return v_n;
end;
$$;
revoke all on function private.bom_rod_return(uuid, uuid) from public, anon, authenticated;

-- 7. แก้ในที่: private.bom_records (rodMoves มี slot) · private.bom_save_items (rubber.lengthUnit) -----------------------------------------
do $$
declare
  v_def text;
  v_new text;
  v_frag record;
begin
  v_def := pg_get_functiondef('private.bom_records(bigint)'::regprocedure);
  if position('''slot'', m.slot' in v_def) = 0 then
    v_new := v_def;
    for v_frag in
      select * from (values
        ($x$'ownerOrderId', ow.pi_no, 'forOrderId', fo.pi_no, 'reversesId', m.reverses_id::text, 'note', m.note,$x$,
         $x$'ownerOrderId', ow.pi_no, 'forOrderId', fo.pi_no, 'reversesId', m.reverses_id::text, 'note', m.note, 'slot', m.slot,$x$)
      ) as f(old_text, new_text)
    loop
      if (length(v_new) - length(replace(v_new, v_frag.old_text, ''))) / length(v_frag.old_text) <> 1 then
        raise exception 'แก้ private.bom_records ไม่ได้ (ไม่พบ หรือพบมากกว่าหนึ่งที่: %)', v_frag.old_text;
      end if;
      v_new := replace(v_new, v_frag.old_text, v_frag.new_text);
    end loop;
    execute v_new;
  end if;

  v_def := pg_get_functiondef('private.bom_save_items(uuid,jsonb,bigint,bigint)'::regprocedure);
  if position('lengthUnit' in v_def) = 0 then
    v_new := v_def;
    for v_frag in
      select * from (values
        ($x$elsif v_key in ('lengthMm', 'holeMm'$x$,
         $x$elsif v_key = 'lengthUnit' then
          if jsonb_typeof(v_val) <> 'string' or (v_val #>> '{}') not in ('mm', 'cm', 'm') then raise exception 'BOM_INVALID_RUBBER'; end if;
        elsif v_key in ('lengthMm', 'holeMm'$x$)
      ) as f(old_text, new_text)
    loop
      if (length(v_new) - length(replace(v_new, v_frag.old_text, ''))) / length(v_frag.old_text) <> 1 then
        raise exception 'แก้ private.bom_save_items ไม่ได้ (ไม่พบ หรือพบมากกว่าหนึ่งที่: %)', v_frag.old_text;
      end if;
      v_new := replace(v_new, v_frag.old_text, v_frag.new_text);
    end loop;
    execute v_new;
  end if;
end $$;
revoke all on function private.bom_records(bigint) from public, anon, authenticated;
revoke all on function private.bom_save_items(uuid, jsonb, bigint, bigint) from public, anon, authenticated;
