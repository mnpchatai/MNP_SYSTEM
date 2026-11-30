-- ============================================================================
-- RubberFlow (RB) โหมดทดสอบ: batch 1 แก้ไขและยกเลิกรายการที่บันทึกแล้ว (ล็อต ใบส่งมอบ ใบเบิก) + มิติการฉีดไม่บังคับเมื่อสูตรไม่มีสเปก
--
-- ทำไม (เจ้าของโรงงาน 2026-11-30, rf-batch1-contract): เดิมแก้อะไรไม่ได้เลย (ล็อตเดิมรับแค่ endRest · ใบส่งมอบเดินได้แค่ in_transit -> received · ใบเบิกยกเลิกไม่ได้)
--   1) แก้หรือยกเลิกได้เฉพาะหัวหน้า RB (private.rf_is_rb_head: ผู้จัดการ / ผู้ช่วยผู้จัดการแผนก RB · ผู้ช่วยผู้จัดการโรงงานขึ้นไป · admin) อื่น = RF_FORBIDDEN
--   2) รายการที่ถูกใช้ต่อแล้วยกเลิกไม่ได้ ต้องยกเลิกรายการปลายทางก่อน (ไม่ลบต่อเนื่อง) = RF_USED_DOWNSTREAM <kind>:<เลขเอกสาร>
--   3) แก้ตัวเลขในรายการเดิมพร้อมเหตุผล 3-300 ตัวอักษร (เก็บในแถวเอง: corrections / cancel_reason) · ผู้ทำและเวลาเซิร์ฟเวอร์ตั้ง
--   ยังเป็นโหมดทดสอบเท่านั้น: ไม่แตะ private.bom_real_open() (ยังเป็น false) rf_actor() / rf_reader() / bom_actor() กลไก sandbox และ lab-only
--
-- คำสั่งใหม่ของ app_rf_save (หัวหน้า RB เท่านั้น ตรวจก่อนตัวเขียนทุกตัว) · แถวที่มีเครื่องหมายมีหนึ่งแถวในชุดของคำสั่งพอดี
--   correctLot (lots · correction {reason}) · cancelLot (lots · cancel {reason}) · correctTransfer (transfers · correction) · cancelTransfer (transfers · cancel)
--   · cancelRequisition (requisitions · cancel) · เครื่องหมายบนคำสั่งอื่น / สองแถว / ไม่มี / ผิดชนิด / เหตุผลไม่ถึง 3 หรือเกิน 300 = RF_INVALID_CORRECTION
--   ชุดที่ส่งมาด้วยได้ (สำเนาผลข้างเคียงของ client): orders transfers lots fgBoxes materialLots molds requisitions · เซิร์ฟเวอร์ไม่ส่งสำเนาเหล่านี้ให้ตัวเขียนใดเลย
--     (คำนวณผลข้างเคียงเองทั้งหมด) แถวที่ไม่มีเครื่องหมายในชุดของคำสั่งก็ถูกเมิน · ชุดอื่น (materials recipes qcRecords ncrs purchaseOrders chemDocs) = RF_INVALID_CORRECTION
--   ลำดับตรวจ: คำสั่ง -> หัวหน้า RB (RF_FORBIDDEN) -> รูปคำขอ / เครื่องหมาย (RF_INVALID_CORRECTION) -> เลขเอกสารซ้ำ (RF_CONFLICT) -> ชน (RF_STALE)
--     -> สถานะ (RF_INVALID_TRANSITION ผ่าน private.rf_fail) -> ปลายทาง (RF_USED_DOWNSTREAM) -> เนื้อหา (รหัสเดียวกับตอนสร้าง) -> ต่ำกว่าที่ใช้ไป (RF_BELOW_USED)
--     -> ไม่มีอะไรเปลี่ยน / ประวัติครบ 50 (RF_INVALID_CORRECTION)
--   correctLot: แก้ goodQty scrapQty scrapReason ปริมาณที่ใช้จากใบส่งมอบ (sources ของชนิด transfer) และค่าที่วัดใน params · ช่องอื่นเมิน
--     ตรวจด้วย private.rf_lot_values ตัวเดียวกับตอนสร้าง (rf_save_lots) · เหตุผลกักอัตโนมัติคิดใหม่ (ผสม / ฉีด / อบ):
--       มีเหตุผลใหม่ = hold · ไม่มี + ไม่มีผลตรวจ QA และไม่มี NCR ที่ยังไม่ปิดของล็อต = pass · อื่น ๆ = qc เดิมคงอยู่ แทนเฉพาะเหตุผลอัตโนมัติ (เหตุผล "เปิด <NCR>" คงไว้)
--       fail (สถานะสุดท้าย) คง fail เสมอ · ตกแต่งไม่แตะ qc · ไม่คำนวณเวลาบ่มใหม่
--     ใบส่งมอบต้นทาง remaining ตามส่วนต่าง · goodQty ต่ำกว่า transferredQty = RF_BELOW_USED · ตัวนับแม่พิมพ์ / หัวดายตามส่วนต่าง (ไม่ต่ำกว่า 0)
--     ตกแต่ง: SR รับล็อตยางเส้นยาวแล้ว = RF_USED_DOWNSTREAM sr:<ล็อต> · WH รับ / ส่งมอบกล่องใดของล็อตแล้ว = RF_USED_DOWNSTREAM wh:<ล็อต>
--       ล็อตที่นับเข้า WO: produced_qty ตามส่วนต่าง (ลดได้เฉพาะทางนี้ ไม่ต่ำกว่า 0 · ไม่เปลี่ยนสถานะ WO) · ล็อตยางเส้นยาวรอรับตาม (qty_sent / ยกเลิกเมื่อเหลือ 0)
--       กล่องที่ยังไม่รับตัดใหม่ตาม goodQty / perBox (เลขเดิมคงเลข เพิ่มกล่อง ส่วนเกิน = cancelled)
--       ล็อตที่เคยป้อนยอดให้งาน BOM ตรงด้วยทางเดิม (รายงาน "ผ่านตกแต่ง <ล็อต> จาก WO …" ก่อน 20261202010000) แก้ไม่ได้ = RF_INVALID_TRANSITION
--   cancelLot: มีใบส่งมอบที่ไม่ยกเลิกของล็อต = RF_USED_DOWNSTREAM transfer:<ใบ> · ตกแต่ง sr / wh เหมือนข้างบน · NCR / ผลตรวจที่มีอยู่ไม่กัน
--     ผล: ผสม -> ใบเบิกกลับเป็น issued · อื่น -> remaining ของใบส่งมอบต้นทางคืน · ตัวนับแม่พิมพ์ลด · ล็อตตกแต่งที่นับเข้า WO: produced_qty ลด, counted_to_order = false,
--     ล็อตยางเส้นยาวรอรับ = cancelled · กล่องที่ยังไม่รับ (pending_wh / hold) = cancelled · สถานะ WO ไม่เปลี่ยน
--   correctTransfer: in_transit แก้ qtySent (> 0 ไม่เกินที่ล็อตยังส่งได้ · transferred_qty ตาม) · received แก้ qtyReceived (ไม่เกิน 102% ของที่ส่ง ·
--     ต่ำกว่าที่ล็อตปลายทางใช้ไป = RF_BELOW_USED · remaining ตาม)
--   cancelTransfer: in_transit หรือ received ที่ยังไม่มีล็อต (ที่ไม่ยกเลิก) ใช้ = status cancelled, remaining 0, transferred_qty ของล็อตลด · ถูกใช้ = RF_USED_DOWNSTREAM lot:<ล็อต>
--   cancelRequisition: issued เท่านั้น (consumed = RF_USED_DOWNSTREAM lot:<ล็อต> · อื่น / รับคืนแล้ว = RF_INVALID_TRANSITION) · เคมีทุกบรรทัดคืนล็อตเดิมในคลังของใบ
--     ด้วยเพดานเดียวกับ private.rf_return_requisitions (เกิน = RF_INVALID_REQUISITION) · status cancelled
--
-- รายการที่ยกเลิกแล้วถูกตัดออก: สร้างใบส่งมอบจากล็อตที่ยกเลิก / บันทึกผลตรวจของล็อตที่ยกเลิก = RF_INVALID_TRANSITION · รับใบส่งมอบที่ยกเลิก / ผสมจากใบเบิกที่ยกเลิก /
--   ล็อตจากใบส่งมอบที่ยกเลิก = RF_INVALID_TRANSITION (สถานะเดิม) · ใบเบิกที่ยกเลิกไม่นับเป็น batch ที่ WO เบิกแล้ว · คืนเคมีของ WO ที่ยกเลิกข้ามใบที่ยกเลิก
--   · กล่อง cancelled รับ / ส่งมอบ / ย้อนไม่ได้ และผลตรวจ QA ไม่แตะ · app_rf_cost_data ไม่ส่งล็อตผสมที่ยกเลิก
--   · คลังยางเส้นยาว: bom_rod_lots สถานะใหม่ cancelled (ไม่ใช่ pending ตัว SR จึงไม่แสดงในรอรับ · ไม่มีแถว rod moves จึงไม่อยู่ในสต็อก)
--     เพราะ delta ของ BOM ลบแถว rodLots ไม่ได้ (bom_delta ลบได้แค่ colorSets / packages / jobs)
--
-- Part B: ล็อตฉีด thickness / width / weightPerM บังคับเฉพาะคีย์ที่ extrusion_spec ของสูตร (revision ของ WO) กำหนด · ไม่ส่ง = ไม่เก็บคีย์นั้น
--
-- ตาราง (ไม่มีตารางใหม่ · คอลัมน์ใหม่อยู่บนตารางเดิมที่มี sandbox_row_scope / rf_stamp_version / lab-only / การล้างข้อมูลทดสอบครอบอยู่แล้ว)
--   rf_lots + corrections jsonb [] (≤ 50) + cancelled_at / cancelled_by / cancel_reason (ยกเลิก = cancelled_at มีค่า · ไม่มีคอลัมน์สถานะ)
--   rf_transfers + corrections + cancelled_* · status + 'cancelled' (ยกเลิก = status cancelled = cancelled_at มีค่า)
--   rf_requisitions + cancelled_* · status + 'cancelled'
--   rf_fg_boxes status + 'cancelled' · bom_rod_lots status + 'cancelled' (สถานะเหมือน pending: ยังไม่มีการรับ)
--   รูปที่ส่งกลับ (rf_records -> app_rf_master / rf_delta): lots / transfers + corrections [{at ms, by ชื่อ, reason, changes {ช่อง: [เดิม, ใหม่]}}] เสมอ
--     · lots / transfers / requisitions + cancelled {at ms, by ชื่อ, reason} เมื่อยกเลิก
--
-- นิยามที่ replace (ลายเซ็นเดิม คง owner / grant เดิม · ทุกตัวเริ่มจากนิยามล่าสุดบน main df310d2):
--   - private.rf_client_actions()  จาก 20261220010000_st_rb_chemical_store.sql (+ 5 คำสั่ง)
--   - private.rf_save_lots(public.employees, text, boolean, boolean, text, jsonb, bigint, bigint)  จาก 20261227010000_bom_sales_followups.sql
--   - private.rf_save_transfers(public.employees, boolean, boolean, jsonb, bigint, bigint)  จาก 20261130010000_bom_rf_go_live.sql
--   - private.rf_save_requisitions(uuid, text, boolean, text, jsonb, bigint, bigint)  จาก 20261220010000_st_rb_chemical_store.sql
--   - private.rf_return_requisitions(public.employees, text, jsonb, bigint, bigint)  จาก 20261220010000_st_rb_chemical_store.sql
--   - private.rf_save_qc(public.employees, boolean, boolean, jsonb, bigint, bigint)  จาก 20261221010000_qa_head_decisions.sql
--   - private.rf_save_boxes(public.employees, text, text, jsonb, bigint, bigint)  จาก 20261207010000_wh_rb_boxes.sql
--   - private.rf_records(bigint)  จาก 20261220010000_st_rb_chemical_store.sql
--   - public.app_rf_cost_data()  จาก 20270109010000_cost_rb_formula_prices.sql (20270110010000 / 20270111010000 ไม่ได้แทนตัวนี้)
--   - public.app_rf_save(jsonb, bigint, text, jsonb, text)  จาก 20261220010000_st_rb_chemical_store.sql
--   ใหม่ (security definer · search_path = '' · revoke all from public, anon, authenticated):
--     private.rf_lot_values(text, jsonb, numeric, numeric, numeric, public.rf_requisitions, public.rf_orders, boolean)
--     private.rf_finishing_used(public.rf_lots, public.rf_orders) · private.rf_rod_follow(public.rf_lots, public.rf_orders)
--     private.rf_recut_boxes(public.rf_lots, public.rf_orders, numeric, integer) · private.rf_check_markers(jsonb, text)
--     private.rf_correct_lot(public.employees, text, text, jsonb, bigint, bigint) · private.rf_correct_transfer(public.employees, text, text, jsonb, bigint, bigint)
--     private.rf_cancel_requisition(public.employees, text, jsonb, bigint, bigint)
--   ตรวจแล้วไม่แตะ (แถวที่ยกเลิกไม่ทำให้ผลเปลี่ยน): private.rf_box_credit / rf_box_uncredit (เรียกเฉพาะตอน WH รับ / ย้อนกล่องที่ไม่ใช่ cancelled
--     และใช้ good_qty ปัจจุบัน) · private.rf_save_ncrs (เปิด NCR บนล็อตที่ยกเลิกแล้วกักแถวที่ยกเลิก ไม่มีผลต่อยอด) · private.rf_save_chem_docs
--     (จองยอดเฉพาะใบ weighing) · private.rf_add_produced / rf_apply_feedback (ทางสร้างเดิม) · private.bom_rod_lot_create / bom_rod_credit /
--     bom_rod_take / bom_rod_return / bom_rod_save_moves / bom_rod_save_lots (ใช้สถานะ pending / held / stored ตรงตัว cancelled จึงไม่ผ่าน)
--     · private.bom_records (ส่งสถานะตามจริง) · private.rf_delta / rf_snapshot / app_rf_master (เรียก rf_records)
--
-- ลำดับ deploy (AGENTS.md "Deployment order"): ไฟล์นี้ต้อง apply ที่ production (ด้วยการอนุมัติของผู้ใช้สำหรับไฟล์นี้) ก่อน merge Pilot ที่ส่งคำสั่งใหม่
--   ก่อน apply เทียบ md5(pg_get_functiondef(oid)) ของสิบฟังก์ชันที่ replace กับนิยามในไฟล์ต้นทางที่ระบุ แล้ว apply "ไฟล์ที่อยู่บน branch" ตรง ๆ
--   Pilot เก่า + ฐานข้อมูลใหม่ (ใช้ได้): ช่อง corrections / cancelled ถูกเมิน · ล็อตฉีดของสูตรที่ไม่มีสเปกไม่ส่งมิติได้ (Pilot เก่าส่งครบอยู่แล้ว)
--   Pilot ใหม่ + ฐานข้อมูลเก่า: คำสั่งใหม่ = RF_INVALID_ACTION · ล็อตฉีดที่ไม่ส่งมิติ = RF_INVALID_LOT -> ห้าม merge ก่อน apply
--
-- Rollback (ข้อมูลทดสอบเท่านั้น) ลำดับสำคัญ:
--   1) create or replace สิบฟังก์ชันกลับด้วยนิยามต้นทางที่ระบุข้างบน (ลายเซ็นเดิม สิทธิ์เดิมคงอยู่) แล้ว drop แปดฟังก์ชันใหม่
--   2) แถวที่ยกเลิกแล้ว (ข้อมูลทดสอบ): delete from public.rf_fg_boxes where status = 'cancelled' · update public.bom_rod_lots ... หรือ delete where status = 'cancelled'
--      (ยังไม่มี rod moves) · ใบส่งมอบ / ใบเบิกที่ยกเลิกต้องลบหรือแก้สถานะเองก่อนคืน check (ยอดคืนไปแล้วตอนยกเลิก: อย่าตั้งกลับเป็น received / issued เฉย ๆ)
--   3) คืน check เดิม: rf_transfers_status_check (in_transit, received) · rf_requisitions_status_check (weighing, issued, consumed)
--      · rf_fg_boxes_status_check (pending_wh, in_stock, hold, shipped) · bom_rod_lots_status_check / bom_rod_lots_state_check ตาม 20261204010000_bom_sr_store_module.sql
--   4) alter table ... drop constraint rf_lots_corrections_check, rf_lots_cancel_check, rf_transfers_corrections_check, rf_transfers_cancel_check,
--      rf_requisitions_cancel_check แล้ว drop column corrections / cancelled_at / cancelled_by / cancel_reason ของสามตาราง
--   ยอดที่แก้ไปแล้ว (good_qty / remaining / produced_qty / rb_kg) ไม่ถูกย้อนอัตโนมัติ ประวัติอยู่ใน corrections และ audit_logs (RF_SAVE metadata.correction)
-- ============================================================================

-- 1. ตาราง ------------------------------------------------------------------------------------------------------------------------
alter table public.rf_lots
  add column corrections jsonb not null default '[]'::jsonb,
  add column cancelled_at timestamptz,
  add column cancelled_by uuid references public.employees(id) on delete set null,
  add column cancel_reason text;
alter table public.rf_lots add constraint rf_lots_corrections_check check (jsonb_typeof(corrections) = 'array' and jsonb_array_length(corrections) <= 50);
alter table public.rf_lots add constraint rf_lots_cancel_check check (
  (cancelled_at is null) = (cancel_reason is null) and (cancel_reason is null or char_length(cancel_reason) between 3 and 300));
comment on column public.rf_lots.corrections is 'ประวัติการแก้ไขของหัวหน้า RB [{at (ms), by (ชื่อ), reason, changes {ช่อง: [เดิม, ใหม่]}}] เซิร์ฟเวอร์ต่อท้ายเท่านั้น ไม่เกิน 50 (20270113010000)';
comment on column public.rf_lots.cancelled_at is 'เวลาที่หัวหน้า RB ยกเลิกล็อต (null = ใช้งาน) · ล็อตที่ยกเลิกไม่ส่งต่อ ไม่ตรวจ QC ไม่นับยอด (20270113010000)';
comment on column public.rf_lots.cancel_reason is 'เหตุผลการยกเลิก 3-300 ตัวอักษร (มีค่าคู่กับ cancelled_at)';

alter table public.rf_transfers
  add column corrections jsonb not null default '[]'::jsonb,
  add column cancelled_at timestamptz,
  add column cancelled_by uuid references public.employees(id) on delete set null,
  add column cancel_reason text;
alter table public.rf_transfers drop constraint rf_transfers_status_check;
alter table public.rf_transfers add constraint rf_transfers_status_check check (status in ('in_transit', 'received', 'cancelled'));
alter table public.rf_transfers add constraint rf_transfers_corrections_check check (jsonb_typeof(corrections) = 'array' and jsonb_array_length(corrections) <= 50);
alter table public.rf_transfers add constraint rf_transfers_cancel_check check (
  (status = 'cancelled') = (cancelled_at is not null) and (cancelled_at is null) = (cancel_reason is null)
  and (cancel_reason is null or char_length(cancel_reason) between 3 and 300));
comment on column public.rf_transfers.corrections is 'ประวัติการแก้ qtySent / qtyReceived ของหัวหน้า RB (รูปเดียวกับ rf_lots.corrections · 20270113010000)';
comment on column public.rf_transfers.cancelled_at is 'เวลาที่หัวหน้า RB ยกเลิกใบ (status cancelled · remaining 0 · transferred_qty ของล็อตคืนแล้ว)';

alter table public.rf_requisitions
  add column cancelled_at timestamptz,
  add column cancelled_by uuid references public.employees(id) on delete set null,
  add column cancel_reason text;
alter table public.rf_requisitions drop constraint rf_requisitions_status_check;
alter table public.rf_requisitions add constraint rf_requisitions_status_check check (status in ('weighing', 'issued', 'consumed', 'cancelled'));
alter table public.rf_requisitions add constraint rf_requisitions_cancel_check check (
  (status = 'cancelled') = (cancelled_at is not null) and (cancelled_at is null) = (cancel_reason is null)
  and (cancel_reason is null or char_length(cancel_reason) between 3 and 300));
comment on column public.rf_requisitions.cancelled_at is 'เวลาที่หัวหน้า RB ยกเลิกใบเบิก issued (เคมีคืนล็อตเดิมในคลังของใบแล้ว · ไม่นับเป็น batch ของ WO · 20270113010000)';

alter table public.rf_fg_boxes drop constraint rf_fg_boxes_status_check;
alter table public.rf_fg_boxes add constraint rf_fg_boxes_status_check check (status in ('pending_wh', 'in_stock', 'hold', 'shipped', 'cancelled'));
comment on column public.rf_fg_boxes.status is 'pending_wh -> in_stock -> shipped · hold ตามผล QA · cancelled = ล็อตถูกยกเลิกหรือแก้ยอดลง (20270113010000 · ไม่ลบแถวเพราะ delta ไม่มีการลบ ทุกตัวอ่านกล่องข้าม cancelled)';

alter table public.bom_rod_lots drop constraint bom_rod_lots_status_check;
alter table public.bom_rod_lots add constraint bom_rod_lots_status_check check (status in ('pending', 'held', 'stored', 'returned', 'scrapped', 'cancelled'));
-- สถานะ (นิยามของ 20261204010000_bom_sr_store_module.sql) + cancelled = ล็อตรอรับที่ RB ยกเลิก / แก้ยอดเหลือ 0 ก่อน SR รับ (ไม่มีการรับ ไม่มีผลตรวจ)
alter table public.bom_rod_lots drop constraint bom_rod_lots_state_check;
alter table public.bom_rod_lots add constraint bom_rod_lots_state_check check (
  ((decision is null) = (decided_at is null))
  and ((status in ('pending', 'cancelled') and qty_received is null and qc is null and received_at is null and decision is null)
       or (status = 'held' and qty_received is not null and qc is not null and received_at is not null and decision is null)
       or (status = 'stored' and qty_received is not null and (qc is not null or source = 'opening') and received_at is not null
           and (decision is null or decision = 'accept'))
       or (status = 'returned' and qty_received is not null and qc is not null and received_at is not null and decision = 'return')
       or (status = 'scrapped' and qty_received is not null and qc is not null and received_at is not null and decision = 'scrap')));
comment on column public.bom_rod_lots.status is 'pending (รอ SR รับ) -> stored / held -> returned / scrapped · cancelled = ล็อตตกแต่งต้นทางถูกหัวหน้า RB ยกเลิกหรือแก้ยอดเหลือ 0 ก่อน SR รับ (20270113010000)';

-- 2. รายการ action ----------------------------------------------------------------------------------------------------------------
-- private.rf_client_actions() จาก 20261220010000_st_rb_chemical_store.sql (+ 5 คำสั่งแก้ไข / ยกเลิกของหัวหน้า RB)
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
    'correctLot', 'cancelLot', 'correctTransfer', 'cancelTransfer', 'cancelRequisition']
$$;
revoke all on function private.rf_client_actions() from public, anon, authenticated;

-- 3. ค่าที่วัดและการตรวจรายสถานีของล็อต (ใช้ร่วมกันตอนสร้าง rf_save_lots และตอนแก้ rf_correct_lot) --------------------------------
-- ตรรกะยกมาจาก private.rf_save_lots ของ 20261227010000_bom_sales_followups.sql ตัวต่อตัว (รหัสข้อผิดพลาดเดิม) ยกเว้น Part B:
--   ฉีด: thickness / width / weightPerM บังคับเฉพาะคีย์ที่ extrusion_spec ของสูตร (revision ของ WO) กำหนด · ไม่ส่ง = ไม่เก็บคีย์นั้นใน params
-- p_req = ใบเบิกของล็อตผสม (สูตรและยอดที่จ่ายจริง) · p_ord = WO (สเปกการฉีด) · p_use = ปริมาณที่ใช้จากใบส่งมอบ (> 0 ผู้เรียกตรวจแล้ว · ผสมไม่ใช้)
-- p_boxed = ล็อตตกแต่งที่มีกล่อง (perBox บังคับ) · คืน {params, reasons (เหตุผลกักอัตโนมัติ), boxes}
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
begin
  if p_params is null or jsonb_typeof(p_params) <> 'object' then raise exception 'RF_INVALID_LOT'; end if;
  if p_stage = 'mixing' then
    select * into v_rec from public.rf_recipes r
    where r.is_test = (select private.bom_test_mode()) and r.recipe_code = p_req.recipe_code and r.revision = p_req.recipe_revision;
    -- ผสมสองขั้น: บันทึกทั้งสองขั้น Dump temp ของแต่ละขั้นเทียบกับค่าของสูตรในขั้นนั้นด้วยค่าเผื่อ dumpTol เดียวกัน ขั้นไหนหลุด = ล็อตถูก QC Hold
    v_stage_arr := p_params -> 'stages';
    if jsonb_typeof(v_stage_arr) is distinct from 'array' or jsonb_array_length(v_stage_arr) <> 2 then raise exception 'RF_INVALID_LOT'; end if;
    for v_i in 1..2 loop
      select t.e into v_el from jsonb_array_elements(v_stage_arr) as t(e) where jsonb_typeof(t.e) = 'object' and t.e ->> 'stage' = v_i::text;
      if not found then raise exception 'RF_INVALID_LOT'; end if;
      v_mixer := private.bom_num(v_el -> 'mixerTemp', 'RF_INVALID_LOT', 0, 1000);
      v_dump := private.bom_num(v_el -> 'dumpTemp', 'RF_INVALID_LOT', 0, 1000);
      v_mix := private.bom_num(v_el -> 'mixMin', 'RF_INVALID_LOT', 0, 1440);
      if v_mixer is null or v_dump is null or v_mix is null or v_mix <= 0 then raise exception 'RF_INVALID_LOT'; end if;
      select t.e into v_std from jsonb_array_elements(v_rec.stages) as t(e) where t.e ->> 'stage' = v_i::text;
      -- สูตรที่ไม่มีค่ามาตรฐานของขั้นนี้ (ข้อมูลรูปเก่า) บันทึกไม่ได้ แทนที่จะปล่อยผ่านโดยไม่เทียบ
      if not found then raise exception 'RF_INVALID_RECIPE'; end if;
      if abs(v_dump - (v_std ->> 'dumpTemp')::numeric) > v_rec.dump_tol then
        v_reasons := v_reasons || to_jsonb('Dump temp ขั้น ' || v_i || ' ' || trim_scale(v_dump)::text || '°C นอกช่วง '
          || trim_scale((v_std ->> 'dumpTemp')::numeric)::text || '±' || trim_scale(v_rec.dump_tol)::text);
      end if;
      v_stages := v_stages || jsonb_build_array(jsonb_build_object('stage', v_i, 'mixerTemp', v_mixer, 'dumpTemp', v_dump, 'mixMin', v_mix));
    end loop;
    v_issued := coalesce((select sum((e ->> 'actualKg')::numeric) from jsonb_array_elements(p_req.lines) e), 0);
    if p_good + p_scrap > v_issued + 0.5 then raise exception 'RF_INVALID_LOT'; end if;
    v_out := jsonb_build_object('stages', v_stages, 'batches', p_req.batches);
  elsif p_stage = 'extrusion' then
    v_rework := coalesce(private.bom_num(p_params -> 'reworkKg', 'RF_INVALID_LOT', 0, 1000000000), 0);
    v_pct := v_rework / (p_use + v_rework) * 100;
    if v_pct > 10 then raise exception 'RF_INVALID_LOT'; end if;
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
      v_reasons := v_reasons || to_jsonb('ความหนา ' || trim_scale(v_thick)::text || ' mm นอกสเปก');
    end if;
    if coalesce(v_espec ? 'width', false)
       and not private.rf_in_spec(v_width, (v_espec #>> '{width,target}')::numeric, (v_espec #>> '{width,tol}')::numeric, null) then
      v_reasons := v_reasons || to_jsonb('ความกว้าง ' || trim_scale(v_width)::text || ' mm นอกสเปก');
    end if;
    if coalesce(v_espec ? 'weightPerM', false)
       and not private.rf_in_spec(v_wpm, (v_espec #>> '{weightPerM,target}')::numeric, (v_espec #>> '{weightPerM,tol}')::numeric, null) then
      v_reasons := v_reasons || to_jsonb('น้ำหนักต่อเมตร ' || trim_scale(v_wpm)::text || ' g/m นอกสเปก');
    end if;
    v_out := jsonb_build_object('reworkKg', v_rework, 'reworkPct', trim_scale(round(v_pct, 2)), 'useKg', p_use)
      || (case when v_thick is null then '{}'::jsonb else jsonb_build_object('thickness', v_thick) end)
      || (case when v_width is null then '{}'::jsonb else jsonb_build_object('width', v_width) end)
      || (case when v_wpm is null then '{}'::jsonb else jsonb_build_object('weightPerM', v_wpm) end);
  elsif p_stage = 'curing' then
    if p_good + p_scrap > p_use + 0.000000001 then raise exception 'RF_INVALID_LOT'; end if;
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
  return jsonb_build_object('params', v_out, 'reasons', v_reasons, 'boxes', v_boxes);
end;
$$;
revoke all on function private.rf_lot_values(text, jsonb, numeric, numeric, numeric, public.rf_requisitions, public.rf_orders, boolean) from public, anon, authenticated;

-- 4. RubberFlow: ล็อตของสถานี ------------------------------------------------------------------------------------------------------
-- private.rf_save_lots(public.employees, text, boolean, boolean, text, jsonb, bigint, bigint) จาก 20261227010000_bom_sales_followups.sql
--   (+ ค่าที่วัด / เหตุผลกัก / กล่องคำนวณด้วย private.rf_lot_values ตัวเดียวกับ correctLot · Part B มิติการฉีดตามสเปกของสูตร · นอกนั้นเหมือนเดิม)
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
  v_shots numeric;
  v_cid text;
  v_flot public.rf_lots%rowtype;
  v_res jsonb;
  v_jobs integer := 0;
  v_orders integer := 0;
  v_linked boolean;
  v_rods integer := 0;
  v_dest text;
  v_boxed boolean;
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
      -- ล็อตเดิม: ข้ามเวลาบ่ม (endRest) ได้อย่างเดียว ช่องอื่นเป็นของเซิร์ฟเวอร์ (แก้ / ยกเลิกล็อตใช้ correctLot / cancelLot ของ app_rf_save · 20270113010000)
      if p_action = 'endRest' and v_old.ready_at is not null and jsonb_typeof(v_row -> 'readyAt') = 'number'
         and (v_row ->> 'readyAt')::numeric <> private.bom_ms(v_old.ready_at) then
        if v_old.changed_version > p_base and v_old.changed_version <= p_cur then raise exception 'RF_STALE'; end if;
        -- ข้ามเวลาบ่ม (20261128010000): หัวหน้า RB (private.rf_is_rb_head รวมผู้ช่วยผู้จัดการโรงงานขึ้นไปและ admin) หรือแผนก QA (private.rf_is_qa) เท่านั้น
        -- พนักงาน RB ทั่วไปและกลุ่มวางแผนที่ไม่ใช่สองกลุ่มนี้ = RF_FORBIDDEN · เหตุผล 3-300 ตัวอักษร (params.skipRest.reason ของแถวที่ส่งมา ไม่มี/สั้น/ยาวเกิน = RF_INVALID_LOT)
        -- เซิร์ฟเวอร์เก็บ { by, reason, at } ไว้ที่ params.skipRest ของล็อต (ผู้ทำและเวลาเซิร์ฟเวอร์ตั้ง ไม่เชื่อ client) · ล็อตที่บ่มครบแล้วไม่เขียนอะไร
        if not (private.rf_is_rb_head(p_actor) or private.rf_is_qa(p_actor)) then raise exception 'RF_FORBIDDEN'; end if;
        v_reason := private.bom_text(v_row #> '{params,skipRest}', 'reason', 300, 3, 'RF_INVALID_LOT');
        update public.rf_lots set
          ready_at = now(),
          params = params || jsonb_build_object('skipRest', jsonb_build_object('by', p_actor_name, 'reason', v_reason, 'at', private.bom_ms(now()))),
          updated_at = now()
        where id = v_old.id and ready_at > now();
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
    v_src := null;
    select t.e into v_src from jsonb_array_elements(v_srcs) as t(e)
    where jsonb_typeof(t.e) = 'object'
      and coalesce(t.e ->> 'type', t.e ->> 'kind') = case when v_stage = 'mixing' then 'requisition' else 'transfer' end
    limit 1;
    if v_src is null then raise exception 'RF_INVALID_LOT'; end if;
    v_src_id := private.bom_text(v_src, 'id', 60, 1, 'RF_INVALID_LOT');
    v_reasons := '[]'::jsonb;
    v_mold_id := null;
    v_ready := null;
    v_grade := '';
    v_boxes := null;
    v_rec := null;
    v_linked := false;
    v_dest := null;

    if v_stage = 'mixing' then
      select * into v_req from public.rf_requisitions q where q.is_test = (select private.bom_test_mode()) and q.req_no = v_src_id for update;
      if not found then raise exception 'RF_INVALID_LOT'; end if;
      -- ใบเบิกที่ยกเลิก (20270113010000) ไม่ใช่ issued จึงผสมไม่ได้ตามเดิม
      if v_req.status <> 'issued' then
        perform private.rf_fail(v_req.changed_version, p_base, p_cur, 'RF_INVALID_TRANSITION');
      end if;
      v_order_no := v_req.order_no;
      select * into v_rec from public.rf_recipes r where r.is_test = (select private.bom_test_mode()) and r.recipe_code = v_req.recipe_code and r.revision = v_req.recipe_revision;
      -- สองขั้นของการผสม เหตุผลกัก Dump temp และยอดไม่เกินที่จ่ายจริง + 0.5 kg: private.rf_lot_values
      v_vals := private.rf_lot_values('mixing', v_params, v_good, v_scrap, null, v_req, v_ord, false);
      v_reasons := v_vals -> 'reasons';
      v_out := v_vals -> 'params';
      v_uom := 'kg';
      v_ready := now() + v_rec.rest_hours::double precision * interval '1 hour';
      v_sources := jsonb_build_array(jsonb_build_object('type', 'requisition', 'id', v_req.req_no));
    else
      -- ฉีด / อบ / ตกแต่ง: รับจากใบส่งมอบที่รับมอบแล้วและส่งมาสถานีนี้ (ใบที่ยกเลิกไม่ใช่ received จึงใช้ไม่ได้ตามเดิม)
      select * into v_tr from public.rf_transfers t where t.is_test = (select private.bom_test_mode()) and t.transfer_no = v_src_id for update;
      if not found or v_tr.to_stage <> v_stage then raise exception 'RF_INVALID_LOT'; end if;
      if v_tr.status <> 'received' then
        perform private.rf_fail(v_tr.changed_version, p_base, p_cur, 'RF_INVALID_TRANSITION');
      end if;
      v_use := private.bom_num(v_src -> 'qty', 'RF_INVALID_LOT', 0, 1000000000);
      if v_use is null or v_use <= 0 then raise exception 'RF_INVALID_LOT'; end if;
      if v_use > v_tr.remaining + 0.000000001 then
        perform private.rf_fail(v_tr.changed_version, p_base, p_cur, 'RF_INVALID_LOT');
      end if;
      v_order_no := v_tr.order_no;
      select * into v_ord from public.rf_orders o where o.is_test = (select private.bom_test_mode()) and o.wo_no = v_order_no;
      v_uom := v_ord.uom;
      v_sources := jsonb_build_array(jsonb_build_object('type', 'transfer', 'id', v_tr.transfer_no, 'lotId', v_tr.lot_no, 'qty', v_use));

      if v_stage = 'extrusion' then
        v_mold_id := private.bom_text(v_row, 'dieId', 60, 1, 'RF_INVALID_LOT');
        select * into v_mold from public.rf_molds m where m.is_test = (select private.bom_test_mode()) and m.mold_no = v_mold_id for update;
        if not found then raise exception 'RF_INVALID_LOT'; end if;
        -- rework ไม่เกิน 10% · มิติตามสเปกของสูตรที่ WO ผูก (Part B: บังคับเฉพาะคีย์ที่สเปกกำหนด): private.rf_lot_values
        v_vals := private.rf_lot_values('extrusion', v_params, v_good, v_scrap, v_use, v_req, v_ord, false);
        v_reasons := v_vals -> 'reasons';
        v_out := v_vals -> 'params';
      elsif v_stage = 'curing' then
        v_mold_id := private.bom_text(v_row, 'moldId', 60, 1, 'RF_INVALID_LOT');
        select * into v_mold from public.rf_molds m where m.is_test = (select private.bom_test_mode()) and m.mold_no = v_mold_id for update;
        if not found then raise exception 'RF_INVALID_LOT'; end if;
        -- ยอดไม่เกินที่ใช้ · อุณหภูมิ / เวลา / ความดันบังคับ เทียบค่าคงที่ของการอบ: private.rf_lot_values
        v_vals := private.rf_lot_values('curing', v_params, v_good, v_scrap, v_use, v_req, v_ord, false);
        v_reasons := v_vals -> 'reasons';
        v_out := v_vals -> 'params';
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
      v_qc := case when jsonb_array_length(v_reasons) > 0 then 'hold' else 'pass' end;
    end if;

    insert into public.rf_lots (
      is_test, lot_no, stage, order_no, recipe_code, uom, machine, shift, mold_id, sources, params, good_qty, scrap_qty, scrap_reason,
      qc, hold_reasons, transferred_qty, ready_at, grade, boxes, counted_to_order, destination, created_by)
    values (
      (select private.bom_test_mode()), v_no, v_stage, v_order_no, case when v_stage = 'mixing' then v_rec.recipe_code end, v_uom, v_machine, v_shift, v_mold_id,
      v_sources, v_out, v_good, v_scrap, v_reason, v_qc, v_reasons, 0, v_ready, v_grade, v_boxes, (v_stage = 'finishing' and v_qc = 'pass'), v_dest, p_actor.id)
    returning * into v_flot;

    -- ผลข้างเคียง (ธุรกรรมเดียวกัน) ---------------------------------------------------------------
    if v_stage = 'mixing' then
      update public.rf_requisitions set status = 'consumed', consumed_by_lot = v_no, updated_at = now() where id = v_req.id;
      update public.rf_orders set status = 'in_progress', updated_at = now() where is_test = (select private.bom_test_mode()) and wo_no = v_order_no and status = 'released';
    else
      update public.rf_transfers set remaining = trim_scale(round(remaining - v_use, 3)), updated_at = now() where id = v_tr.id;
      if v_stage = 'extrusion' then
        update public.rf_molds set usage_since_clean = usage_since_clean + v_good, total_usage = total_usage + v_good, updated_at = now() where id = v_mold.id;
      elsif v_stage = 'curing' then
        v_shots := ceil((v_good + v_scrap) / v_mold.per_cycle);
        update public.rf_molds set usage_since_clean = usage_since_clean + v_shots, total_usage = total_usage + v_shots, updated_at = now() where id = v_mold.id;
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

-- 5. ใบส่งมอบ WIP ----------------------------------------------------------------------------------------------------------------
-- private.rf_save_transfers(public.employees, boolean, boolean, jsonb, bigint, bigint) จาก 20261130010000_bom_rf_go_live.sql
--   (+ สำเนาใบที่ยกเลิก (status cancelled) ที่ตรงกับที่เก็บเมินได้ · ยกเลิกผ่านคำสั่งนี้ไม่ได้ (RF_INVALID_TRANSITION)
--    · รับใบที่ยกเลิกไม่ได้ (RF_INVALID_TRANSITION) · สร้างใบจากล็อตที่ยกเลิกไม่ได้ (RF_INVALID_TRANSITION ผ่าน rf_fail))
create or replace function private.rf_save_transfers(
  p_actor public.employees, p_may_send boolean, p_may_receive boolean, p_rows jsonb, p_base bigint, p_cur bigint)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_seen text[] := '{}';
  v_no text;
  v_cstatus text;
  v_old public.rf_transfers%rowtype;
  v_lot public.rf_lots%rowtype;
  v_q numeric;
  v_next text;
  v_avail numeric;
  v_note text;
  v_cond text;
  v_text text;
begin
  for v_row in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(v_row) <> 'object' then raise exception 'RF_INVALID_TRANSFER'; end if;
    v_no := private.bom_text(v_row, 'id', 60, 1, 'RF_INVALID_TRANSFER');
    if v_no !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$' or v_no = any (v_seen) then raise exception 'RF_INVALID_TRANSFER'; end if;
    v_seen := v_seen || v_no;
    v_cstatus := private.bom_text(v_row, 'status', 12, 1, 'RF_INVALID_TRANSFER');
    if v_cstatus not in ('in_transit', 'received', 'cancelled') then raise exception 'RF_INVALID_TRANSFER'; end if;

    select * into v_old from public.rf_transfers t where t.is_test = (select private.bom_test_mode()) and t.transfer_no = v_no;
    if found then
      -- เลขใบส่งมอบซ้ำกับที่คนอื่นเพิ่งสร้าง (เวลาสร้างต่างกัน) = ชน
      if private.rf_created_differs(v_row, array['createdAt', 'sentAt'], v_old.created_at) then
        perform private.rf_fail(v_old.changed_version, p_base, p_cur, 'RF_CONFLICT');
      end if;
      if v_cstatus = v_old.status then continue; end if;
      if v_old.changed_version > p_base and v_old.changed_version <= p_cur then raise exception 'RF_STALE'; end if;
      if not p_may_receive then raise exception 'RF_FORBIDDEN'; end if;
      -- ทางเดียวของคำสั่งนี้: in_transit -> received (ใบที่ยกเลิกแล้ว / การยกเลิก = RF_INVALID_TRANSITION)
      if v_cstatus <> 'received' or v_old.status <> 'in_transit' then raise exception 'RF_INVALID_TRANSITION'; end if;
      v_q := private.bom_num(v_row -> 'qtyReceived', 'RF_INVALID_TRANSFER', 0, 1000000000);
      if v_q is null or v_q > v_old.qty_sent * 1.02 + 0.000000001 then raise exception 'RF_INVALID_TRANSFER'; end if;
      v_cond := coalesce(nullif(private.bom_text(v_row, 'condition', 40, 0, 'RF_INVALID_TRANSFER'), ''), 'ok');
      update public.rf_transfers set
        status = 'received', qty_received = v_q, remaining = v_q, condition = v_cond,
        received_by = p_actor.id, received_at = now(), updated_at = now()
      where id = v_old.id;
      continue;
    end if;

    -- ใบใหม่ ---------------------------------------------------------------------------------
    if not p_may_send then raise exception 'RF_FORBIDDEN'; end if;
    if v_cstatus <> 'in_transit' then raise exception 'RF_INVALID_TRANSITION'; end if;
    v_text := private.bom_text(v_row, 'lotId', 60, 1, 'RF_INVALID_TRANSFER');
    v_q := private.bom_num(v_row -> 'qtySent', 'RF_INVALID_TRANSFER', 0, 1000000000);
    if v_q is null or v_q <= 0 then raise exception 'RF_INVALID_TRANSFER'; end if;
    v_note := private.bom_text(v_row, 'note', 300, 0, 'RF_INVALID_TRANSFER');
    select * into v_lot from public.rf_lots l where l.is_test = (select private.bom_test_mode()) and l.lot_no = v_text for update;
    if not found then raise exception 'RF_INVALID_TRANSFER'; end if;
    -- 20270113010000: ล็อตที่หัวหน้า RB ยกเลิกแล้วส่งต่อไม่ได้
    if v_lot.cancelled_at is not null then
      perform private.rf_fail(v_lot.changed_version, p_base, p_cur, 'RF_INVALID_TRANSITION');
    end if;
    v_next := case v_lot.stage when 'mixing' then 'extrusion' when 'extrusion' then 'curing' when 'curing' then 'finishing' else null end;
    if v_next is null then raise exception 'RF_INVALID_TRANSFER'; end if;
    -- ที่มา/ปลายทาง/ใบสั่งผลิตที่ client ระบุต้องตรงกับล็อต (ค่าจริงมาจากล็อต)
    if (nullif(private.bom_text(v_row, 'from', 12, 0, 'RF_INVALID_TRANSFER'), '') is not null and private.bom_text(v_row, 'from', 12, 0, 'RF_INVALID_TRANSFER') <> v_lot.stage)
       or (nullif(private.bom_text(v_row, 'to', 12, 0, 'RF_INVALID_TRANSFER'), '') is not null and private.bom_text(v_row, 'to', 12, 0, 'RF_INVALID_TRANSFER') <> v_next)
       or (nullif(private.bom_text(v_row, 'orderId', 40, 0, 'RF_INVALID_TRANSFER'), '') is not null and private.bom_text(v_row, 'orderId', 40, 0, 'RF_INVALID_TRANSFER') <> v_lot.order_no) then
      raise exception 'RF_INVALID_TRANSFER';
    end if;
    if v_lot.qc is distinct from 'pass' or (v_lot.stage = 'mixing' and v_lot.ready_at > now()) then
      perform private.rf_fail(v_lot.changed_version, p_base, p_cur, 'RF_INVALID_TRANSFER');
    end if;
    v_avail := greatest(0, round(v_lot.good_qty - v_lot.transferred_qty, 3));
    if v_q > v_avail + 0.000000001 then
      perform private.rf_fail(v_lot.changed_version, p_base, p_cur, 'RF_INVALID_TRANSFER');
    end if;
    insert into public.rf_transfers (is_test, transfer_no, lot_no, order_no, from_stage, to_stage, uom, qty_sent, remaining, note, status, created_by)
    values ((select private.bom_test_mode()), v_no, v_lot.lot_no, v_lot.order_no, v_lot.stage, v_next, v_lot.uom, v_q, 0, v_note, 'in_transit', p_actor.id);
    update public.rf_lots set transferred_qty = trim_scale(round(transferred_qty + v_q, 3)), updated_at = now() where id = v_lot.id;
  end loop;
  return cardinality(v_seen);
end;
$$;
revoke all on function private.rf_save_transfers(public.employees, boolean, boolean, jsonb, bigint, bigint) from public, anon, authenticated;

-- 6. ใบเบิก: ใบที่ยกเลิกไม่นับเป็น batch ที่ WO เบิกแล้ว ---------------------------------------------------------------------------
-- private.rf_save_requisitions(uuid, text, boolean, text, jsonb, bigint, bigint) จาก 20261220010000_st_rb_chemical_store.sql
--   (+ ใบเบิก cancelled ไม่นับในกิโลที่ WO เบิกไปแล้ว · นอกนั้นเหมือนเดิมทุกตัวอักษร)
create or replace function private.rf_save_requisitions(p_actor uuid, p_actor_name text, p_may boolean, p_action text, p_rows jsonb, p_base bigint, p_cur bigint)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_seen text[] := '{}';
  v_no text;
  v_order text;
  v_batches numeric;
  v_note text;
  v_now_ms bigint := private.bom_ms(now());
  v_old public.rf_requisitions%rowtype;
  v_ord public.rf_orders%rowtype;
  v_rec public.rf_recipes%rowtype;
  v_lot public.rf_material_lots%rowtype;
  v_item record;
  v_total numeric;
  v_need_kg numeric;
  v_done_kg numeric;
  v_next numeric;
  v_need numeric;
  v_left numeric;
  v_free numeric;
  v_take numeric;
  v_after numeric;
  v_short text[] := '{}';
  v_new_lines jsonb;
  v_clines jsonb;
  v_cline jsonb;
  v_sline jsonb;
  v_lines jsonb;
  v_i integer;
  v_cact numeric;
  v_sact numeric;
  v_target numeric;
  v_tol numeric;
  v_have numeric;
  v_changed boolean;
  v_done boolean;
begin
  for v_row in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(v_row) <> 'object' then raise exception 'RF_INVALID_REQUISITION'; end if;
    v_no := private.bom_text(v_row, 'id', 60, 1, 'RF_INVALID_REQUISITION');
    if v_no !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$' or v_no = any (v_seen) then raise exception 'RF_INVALID_REQUISITION'; end if;
    v_seen := v_seen || v_no;

    select * into v_old from public.rf_requisitions q where q.is_test = (select private.bom_test_mode()) and q.req_no = v_no;
    if found then
      -- เลขใบเบิกซ้ำกับที่คนอื่นเพิ่งสร้าง (เวลาสร้างต่างกัน) = ชน
      if private.rf_created_differs(v_row, array['createdAt'], v_old.created_at) then
        perform private.rf_fail(v_old.changed_version, p_base, p_cur, 'RF_CONFLICT');
      end if;
      v_clines := v_row -> 'lines';
      if jsonb_typeof(v_clines) is distinct from 'array' then v_clines := '[]'::jsonb; end if;
      v_changed := false;
      for v_i in 0 .. jsonb_array_length(v_old.lines) - 1 loop
        v_cline := v_clines -> v_i;
        continue when v_cline is null or jsonb_typeof(v_cline) <> 'object';
        v_cact := case when jsonb_typeof(v_cline -> 'actualKg') = 'number' then (v_cline ->> 'actualKg')::numeric end;
        v_sact := case when jsonb_typeof(v_old.lines -> v_i -> 'actualKg') = 'number' then (v_old.lines -> v_i ->> 'actualKg')::numeric end;
        if v_cact is distinct from v_sact then v_changed := true; end if;
      end loop;
      if not v_changed then continue; end if;
      if v_old.changed_version > p_base and v_old.changed_version <= p_cur then raise exception 'RF_STALE'; end if;
      if not p_may then raise exception 'RF_FORBIDDEN'; end if;
      if v_old.status <> 'weighing' then raise exception 'RF_INVALID_TRANSITION'; end if;
      v_lines := v_old.lines;
      for v_i in 0 .. jsonb_array_length(v_old.lines) - 1 loop
        v_cline := v_clines -> v_i;
        continue when v_cline is null or jsonb_typeof(v_cline) <> 'object';
        v_cact := case when jsonb_typeof(v_cline -> 'actualKg') = 'number' then (v_cline ->> 'actualKg')::numeric end;
        v_sline := v_old.lines -> v_i;
        v_sact := case when jsonb_typeof(v_sline -> 'actualKg') = 'number' then (v_sline ->> 'actualKg')::numeric end;
        continue when v_cact is not distinct from v_sact;
        -- ชั่งซ้ำบรรทัดที่ชั่งแล้ว หรือลบค่าที่ชั่ง ไม่ได้
        if v_sact is not null or v_cact is null then raise exception 'RF_INVALID_REQUISITION'; end if;
        v_target := (v_sline ->> 'targetKg')::numeric;
        -- จ่ายทั้งใบ = ต้องเท่าเป้าหมายพอดี · ชั่งทีละบรรทัด (ข้อมูลเก่า) = อยู่ในเกณฑ์
        if p_action = 'issueRequisition' then
          if abs(v_cact - v_target) > 0.000000001 then raise exception 'RF_INVALID_REQUISITION'; end if;
        else
          v_tol := greatest(0.02, v_target * 1.5 / 100);
          if abs(v_cact - v_target) > v_tol + 0.000000001 then raise exception 'RF_OUT_OF_TOLERANCE'; end if;
        end if;
        select * into v_lot from public.rf_material_lots l where l.is_test = (select private.bom_test_mode()) and l.lot_no = (v_sline ->> 'lotNo') for update;
        if not found then raise exception 'RF_LOT_UNAVAILABLE'; end if;
        -- คลังของใบ (20261220010000): ใบเดิม (source_store ST) ตัดคลัง ST (qty_kg) เหมือนเดิม · ใบของคลัง RB ตัด rb_kg
        v_have := (case when v_old.source_store = 'RB' then v_lot.rb_kg else v_lot.qty_kg end);
        if v_lot.status = 'hold' or v_have <= 0.0001 or v_lot.expiry <= v_now_ms or v_have < v_cact then
          perform private.rf_fail(v_lot.changed_version, p_base, p_cur, 'RF_LOT_UNAVAILABLE');
        end if;
        if v_old.source_store = 'RB' then
          update public.rf_material_lots set rb_kg = greatest(0, trim_scale(round(v_lot.rb_kg - v_cact, 6))), updated_at = now() where id = v_lot.id;
        else
          update public.rf_material_lots set qty_kg = greatest(0, trim_scale(round(v_lot.qty_kg - v_cact, 6))), updated_at = now() where id = v_lot.id;
        end if;
        v_lines := jsonb_set(v_lines, array[v_i::text],
          (v_lines -> v_i) || jsonb_build_object('actualKg', v_cact, 'weighedAt', v_now_ms, 'weighedBy', p_actor_name));
      end loop;
      v_done := not exists (select 1 from jsonb_array_elements(v_lines) e where jsonb_typeof(e -> 'actualKg') is distinct from 'number');
      if p_action = 'issueRequisition' and not v_done then raise exception 'RF_INVALID_REQUISITION'; end if;
      update public.rf_requisitions set
        lines = v_lines,
        status = case when v_done then 'issued' else status end,
        issued_at = case when v_done then now() else issued_at end,
        issued_by = case when v_done then p_actor else issued_by end,
        updated_at = now()
      where id = v_old.id;
      continue;
    end if;

    -- ใบใหม่: สมาชิก RB / กลุ่มวางแผน · WO ต้อง released หรือ in_progress · เซิร์ฟเวอร์จัดสรร FEFO เองแล้วจ่ายทันที
    -- 20261220010000: ใบใหม่ตัดคลังเคมีของ RB (rb_kg) ไม่ใช่คลัง ST · คลัง RB ไม่พอ = RF_INSUFFICIENT_STOCK (ขอเบิกจาก ST ก่อน)
    if not p_may then raise exception 'RF_FORBIDDEN'; end if;
    v_order := private.bom_text(v_row, 'orderId', 40, 1, 'RF_INVALID_REQUISITION');
    v_batches := private.bom_num(v_row -> 'batches', 'RF_INVALID_REQUISITION', 1, 10);
    if v_batches is null then raise exception 'RF_INVALID_REQUISITION'; end if;
    v_note := private.bom_text(v_row, 'note', 300, 0, 'RF_INVALID_REQUISITION');
    -- ล็อกแถว WO ไว้ (และทั้งธุรกรรมถือ advisory lock ของ app_rf_save อยู่แล้ว) ใบเบิกของ WO เดียวกันจึงไม่ซ้อนกัน
    select * into v_ord from public.rf_orders o where o.is_test = (select private.bom_test_mode()) and o.wo_no = v_order for update;
    if not found then raise exception 'RF_INVALID_REQUISITION'; end if;
    if v_ord.status not in ('released', 'in_progress') then
      perform private.rf_fail(v_ord.changed_version, p_base, p_cur, 'RF_INVALID_REQUISITION');
    end if;
    select * into v_rec from public.rf_recipes r where r.is_test = (select private.bom_test_mode()) and r.recipe_code = v_ord.recipe_code and r.revision = v_ord.recipe_revision;
    -- จำนวน batch มาจาก WO ไม่ใช่ที่ผู้ใช้กรอก (เหมือน rules.nextRequisitionBatches ของ client): กิโลที่ WO ต้องใช้ = target_kg (ถ้ามี) ไม่เช่นนั้น target_qty ÷ yield_per_kg ของสูตรที่ WO ใช้
    -- ลบกิโลที่ใบเบิกของ WO นี้เบิกไปแล้ว (batches × batch_kg · ทุกใบยกเว้นใบที่หัวหน้า RB ยกเลิก (cancelled · 20270113010000)) ปัดขึ้นเป็น batch (เผื่อ 1e-9) ไม่เกิน 10 ต่อใบ
    -- 0 (เบิกครบแล้ว) หรือไม่ตรงกับที่ client ส่ง = RF_INVALID_REQUISITION · แต่ถ้าใบเบิกของ WO นี้เปลี่ยนหลังเวอร์ชันฐาน = client ถือข้อมูลเก่า ได้ RF_STALE (ตามทันแล้วลองใหม่)
    v_need_kg := case when v_ord.target_kg > 0 then v_ord.target_kg else v_ord.target_qty / v_rec.yield_per_kg end;
    v_done_kg := coalesce((select sum(q.batches * v_rec.batch_kg) from public.rf_requisitions q
                           where q.is_test = (select private.bom_test_mode()) and q.order_no = v_order and q.status <> 'cancelled'), 0);
    v_next := least(10, greatest(0, ceil(greatest(0, v_need_kg - v_done_kg) / v_rec.batch_kg - 0.000000001)));
    if v_batches is distinct from v_next or v_next < 1 then
      perform private.rf_fail((select max(q.changed_version) from public.rf_requisitions q where q.is_test = (select private.bom_test_mode()) and q.order_no = v_order), p_base, p_cur, 'RF_INVALID_REQUISITION');
    end if;
    v_total := (select sum((e ->> 'phr')::numeric) from jsonb_array_elements(v_rec.items) e);
    v_new_lines := '[]'::jsonb;
    for v_item in
      select t.e ->> 'materialCode' as code, coalesce((t.e ->> 'stage')::integer, 1) as stage, (t.e ->> 'phr')::numeric as phr
      from jsonb_array_elements(v_rec.items) with ordinality as t(e, ord)
      order by 2, t.ord
    loop
      v_need := round(v_item.phr / v_total * v_rec.batch_kg * v_batches, 4);
      v_left := v_need;
      -- ล็อกแถวล็อตของวัตถุดิบนี้ (เรียงตามเลขล็อต) ก่อนจัดสรร
      perform 1 from public.rf_material_lots l where l.is_test = (select private.bom_test_mode()) and l.material_code = v_item.code order by l.lot_no for update;
      for v_lot in
        select * from public.rf_material_lots l
        where l.is_test = (select private.bom_test_mode()) and l.material_code = v_item.code and l.status = 'available' and l.rb_kg > 0.0001 and l.expiry > v_now_ms
        order by l.expiry, l.received_at, l.lot_no
      loop
        exit when v_left <= 0.0001;
        -- คงเหลือที่จองได้ = ยอดคลัง RB ของล็อต - ที่ใบเบิกเก่าของคลัง RB (ยัง weighing) จองบรรทัดที่ยังไม่ชั่ง - ที่ใบนี้จัดสรรไปแล้ว
        -- (ใบ weighing เดิมเป็นของคลัง ST จึงจองยอด ST ไม่ใช่ยอดคลัง RB)
        v_free := v_lot.rb_kg
          - coalesce((select sum((e ->> 'targetKg')::numeric)
                      from public.rf_requisitions q, jsonb_array_elements(q.lines) e
                      where q.is_test = (select private.bom_test_mode()) and q.status = 'weighing' and q.source_store = 'RB' and e ->> 'lotNo' = v_lot.lot_no
                        and jsonb_typeof(e -> 'actualKg') is distinct from 'number'), 0)
          - coalesce((select sum((e ->> 'targetKg')::numeric) from jsonb_array_elements(v_new_lines) e where e ->> 'lotNo' = v_lot.lot_no), 0);
        continue when v_free <= 0.0001;
        v_take := trunc(least(v_free, v_left), 4);
        continue when v_take <= 0;
        v_new_lines := v_new_lines || jsonb_build_array(jsonb_build_object(
          'materialCode', v_item.code, 'stage', v_item.stage, 'lotNo', v_lot.lot_no,
          'targetKg', trim_scale(v_take), 'actualKg', null, 'weighedAt', null));
        v_left := v_left - v_take;
      end loop;
      if v_left > 0.0001 then
        v_short := v_short || (v_item.code || ' ขาด ' || trim_scale(round(v_left, 2))::text || ' kg');
      end if;
    end loop;
    if cardinality(v_short) > 0 then
      -- สต็อก/ใบเบิกเปลี่ยนหลังเวอร์ชันฐาน = client ถือข้อมูลเก่า (ตามทันแล้วลองใหม่) ไม่เช่นนั้นสต็อกไม่พอจริง
      if exists (select 1 from public.rf_material_lots l where l.is_test = (select private.bom_test_mode()) and l.changed_version > p_base and l.changed_version <= p_cur)
         or exists (select 1 from public.rf_requisitions q where q.is_test = (select private.bom_test_mode()) and q.changed_version > p_base and q.changed_version <= p_cur) then
        raise exception 'RF_STALE';
      end if;
      raise exception 'RF_INSUFFICIENT_STOCK';
    end if;
    -- จ่ายทันที: หักยอดคลัง RB ของล็อตตามบรรทัด (ล็อกไว้แล้วข้างบน จัดสรรไม่เกินคงเหลือ) แล้วตั้งค่าที่จ่ายจริง = เป้าหมาย
    for v_i in 0 .. jsonb_array_length(v_new_lines) - 1 loop
      v_sline := v_new_lines -> v_i;
      v_target := (v_sline ->> 'targetKg')::numeric;
      select * into v_lot from public.rf_material_lots l where l.is_test = (select private.bom_test_mode()) and l.lot_no = (v_sline ->> 'lotNo') for update;
      -- ตัดทศนิยม (trunc) ตอนจัดสรรไม่ให้เกินคงเหลือ · ถ้าหักแล้วติดลบให้หยุดทั้งธุรกรรม ไม่ปัดเป็น 0 เงียบ ๆ
      v_after := v_lot.rb_kg - v_target;
      if v_after < 0 then raise exception 'RF_INSUFFICIENT_STOCK'; end if;
      update public.rf_material_lots set rb_kg = trim_scale(v_after), updated_at = now() where id = v_lot.id;
      v_new_lines := jsonb_set(v_new_lines, array[v_i::text],
        v_sline || jsonb_build_object('actualKg', v_target, 'weighedAt', v_now_ms, 'weighedBy', p_actor_name));
    end loop;
    insert into public.rf_requisitions (is_test, req_no, order_no, recipe_code, recipe_revision, batches, total_kg, lines, status, note, requested_by, issued_at, issued_by, source_store)
    values ((select private.bom_test_mode()), v_no, v_order, v_ord.recipe_code, v_ord.recipe_revision, v_batches,
            trim_scale(round(v_rec.batch_kg * v_batches, 4)), v_new_lines, 'issued', v_note, p_actor, now(), p_actor, 'RB');
  end loop;
  return cardinality(v_seen);
end;
$$;
revoke all on function private.rf_save_requisitions(uuid, text, boolean, text, jsonb, bigint, bigint) from public, anon, authenticated;

-- 7. รับเคมีคืนของใบเบิกของ WO ที่ยกเลิก: ข้ามใบที่ยกเลิกแล้ว ------------------------------------------------------------------------
-- private.rf_return_requisitions(public.employees, text, jsonb, bigint, bigint) จาก 20261220010000_st_rb_chemical_store.sql
--   (+ ใบเบิก cancelled ข้ามเสมอ: เคมีคืนไปแล้วตอนยกเลิก (20270113010000) · นอกนั้นเหมือนเดิม)
create or replace function private.rf_return_requisitions(
  p_actor public.employees, p_actor_name text, p_rows jsonb, p_base bigint, p_cur bigint)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_seen text[] := '{}';
  v_no text;
  v_old public.rf_requisitions%rowtype;
  v_wo_status text;
  v_clines jsonb;
  v_cline jsonb;
  v_sline jsonb;
  v_lines jsonb;
  v_n integer;
  v_act numeric;
  v_kg numeric;
  v_kgs numeric[];
  v_short boolean;
  v_changed boolean;
  v_note text;
  v_lot public.rf_material_lots%rowtype;
  v_ms bigint := private.bom_ms(now());
  v_count integer := 0;
begin
  for v_row in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(v_row) <> 'object' then raise exception 'RF_INVALID_REQUISITION'; end if;
    v_no := private.bom_text(v_row, 'id', 60, 1, 'RF_INVALID_REQUISITION');
    if v_no !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$' or v_no = any (v_seen) then raise exception 'RF_INVALID_REQUISITION'; end if;
    v_seen := v_seen || v_no;
    select * into v_old from public.rf_requisitions q where q.is_test = (select private.bom_test_mode()) and q.req_no = v_no for update;
    if not found then raise exception 'RF_INVALID_REQUISITION'; end if;
    -- ใบที่หัวหน้า RB ยกเลิกแล้ว (20270113010000): เคมีคืนล็อตเดิมไปแล้วตอนยกเลิก ไม่มีอะไรให้รับคืนอีก · สำเนาที่มากับคำสั่งนี้ข้ามเสมอ
    continue when v_old.status = 'cancelled';
    v_clines := v_row -> 'lines';
    if jsonb_typeof(v_clines) is distinct from 'array' then v_clines := '[]'::jsonb; end if;
    v_n := jsonb_array_length(v_old.lines);

    -- สำเนาที่ไม่มีบรรทัดไหนตั้ง returnedKg ต่างจากที่เก็บ (null / ไม่มี = ไม่ได้ตั้ง) ไม่ใช่การรับคืน: ข้ามเหมือนตัวเขียนอื่น
    v_changed := false;
    for v_i in 0 .. v_n - 1 loop
      v_cline := v_clines -> v_i;
      continue when v_cline is null or jsonb_typeof(v_cline) <> 'object';
      if nullif(v_cline -> 'returnedKg', 'null'::jsonb) is distinct from nullif(v_old.lines -> v_i -> 'returnedKg', 'null'::jsonb) then
        v_changed := true;
      end if;
    end loop;
    if not v_changed then continue; end if;
    if v_old.changed_version > p_base and v_old.changed_version <= p_cur then raise exception 'RF_STALE'; end if;
    -- ใบของคลัง RB (20261220010000): ฝ่ายวางแผนคลังเคมีหรือแผนก RB คืนเข้าคลัง RB (ไม่ใช่ผู้จัดการแผนกอื่นใน bom_can_edit) · ใบเดิมของคลัง ST: แผนก ST หรือ admin เข้าคลัง ST เหมือนเดิม
    if (v_old.source_store = 'RB' and not (private.rf_chem_planner(p_actor) or private.rf_is_rb(p_actor)))
       or (v_old.source_store <> 'RB'
           and not (coalesce(private.bom_dept_of(p_actor) = 'ST', false) or coalesce(private.employee_role_code(p_actor.id) = 'admin', false))) then
      raise exception 'RF_FORBIDDEN';
    end if;

    -- ใบที่หักสต็อกแล้ว (issued · weighing ที่จ่ายไปบางบรรทัด) ของ WO ที่ยกเลิกแล้ว และยังไม่เคยรับคืน · consumed (ผสมแล้ว) คืนไม่ได้
    select o.status into v_wo_status from public.rf_orders o where o.is_test = (select private.bom_test_mode()) and o.wo_no = v_old.order_no;
    if v_old.status not in ('issued', 'weighing') or v_wo_status is distinct from 'cancelled'
       or exists (select 1 from jsonb_array_elements(v_old.lines) e where e ? 'returnedAt') then
      raise exception 'RF_INVALID_TRANSITION';
    end if;

    if jsonb_array_length(v_clines) <> v_n then raise exception 'RF_INVALID_REQUISITION'; end if;
    v_note := private.bom_text(v_row, 'returnNote', 300, 0, 'RF_INVALID_REQUISITION');
    v_kgs := '{}';
    v_short := false;
    for v_i in 0 .. v_n - 1 loop
      v_cline := v_clines -> v_i;
      v_sline := v_old.lines -> v_i;
      if jsonb_typeof(v_cline) <> 'object' then raise exception 'RF_INVALID_REQUISITION'; end if;
      -- ที่จ่ายไปจริงของบรรทัด (บรรทัดของใบเก่าที่ยังไม่ชั่ง = 0 ไม่มีอะไรให้คืน)
      v_act := case when jsonb_typeof(v_sline -> 'actualKg') = 'number' then (v_sline ->> 'actualKg')::numeric else 0 end;
      v_kg := private.bom_num(v_cline -> 'returnedKg', 'RF_INVALID_REQUISITION', 0, 1000000000);
      if v_kg is null then
        if v_act > 0 then raise exception 'RF_INVALID_REQUISITION'; end if;
        v_kg := 0;
      end if;
      if v_kg > v_act + 0.000000001 then raise exception 'RF_INVALID_REQUISITION'; end if;
      if v_kg < v_act - 0.000000001 then v_short := true; end if;
      v_kgs := v_kgs || v_kg;
    end loop;
    if v_short and char_length(v_note) < 3 then raise exception 'RF_INVALID_REQUISITION'; end if;

    -- ล็อกล็อตของใบเรียงตามเลขล็อต (ลำดับเดียวกับ rf_save_requisitions) แล้วบวกยอดคืนเข้าล็อตเดิมทีละบรรทัด (ล็อตเดียวกันหลายบรรทัดอ่านยอดล่าสุดทุกครั้ง)
    perform 1 from public.rf_material_lots l
    where l.is_test = (select private.bom_test_mode()) and l.lot_no in (select e ->> 'lotNo' from jsonb_array_elements(v_old.lines) e)
    order by l.lot_no
    for update;
    v_lines := v_old.lines;
    for v_i in 0 .. v_n - 1 loop
      v_sline := v_old.lines -> v_i;
      v_kg := v_kgs[v_i + 1];
      if v_kg > 0 then
        select * into v_lot from public.rf_material_lots l where l.is_test = (select private.bom_test_mode()) and l.lot_no = (v_sline ->> 'lotNo');
        if not found then raise exception 'RF_INVALID_REQUISITION'; end if;
        -- เพดาน (20261220010000): ยอดคลัง ST + คลัง RB + ที่คืนระหว่างทาง + ที่คืนครั้งนี้ ไม่เกินยอดรับเข้าของล็อต
        if v_lot.qty_kg + v_lot.rb_kg + private.rf_lot_in_transit(v_lot.lot_no) + v_kg > v_lot.initial_kg + 0.000001 then raise exception 'RF_INVALID_REQUISITION'; end if;
        if v_old.source_store = 'RB' then
          update public.rf_material_lots set rb_kg = trim_scale(v_lot.rb_kg + v_kg), updated_at = now() where id = v_lot.id;
        else
          update public.rf_material_lots set qty_kg = trim_scale(v_lot.qty_kg + v_kg), updated_at = now() where id = v_lot.id;
        end if;
      end if;
      v_lines := jsonb_set(v_lines, array[v_i::text], v_sline || jsonb_build_object(
        'returnedKg', v_kg, 'returnedAt', v_ms, 'returnedBy', p_actor_name, 'returnNote', v_note));
    end loop;
    update public.rf_requisitions set lines = v_lines, updated_at = now() where id = v_old.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function private.rf_return_requisitions(public.employees, text, jsonb, bigint, bigint) from public, anon, authenticated;

-- 8. ผลตรวจ QC: ล็อตที่ยกเลิกตรวจไม่ได้ · กล่อง cancelled ไม่ถูกแตะ ----------------------------------------------------------------------
-- private.rf_save_qc(public.employees, boolean, boolean, jsonb, bigint, bigint) จาก 20261221010000_qa_head_decisions.sql
--   (+ ล็อตที่ยกเลิกแล้ว = RF_INVALID_TRANSITION ผ่าน rf_fail · การย้ายกล่องตามผลข้ามกล่อง cancelled · นอกนั้นเหมือนเดิม)
create or replace function private.rf_save_qc(p_actor public.employees, p_may boolean, p_may_close boolean, p_rows jsonb, p_base bigint, p_cur bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_seen text[] := '{}';
  v_no text;
  v_old public.rf_qc_records%rowtype;
  v_lot public.rf_lots%rowtype;
  v_node jsonb;
  v_el jsonb;
  v_tests jsonb;
  v_keys text[];
  v_key text;
  v_spec jsonb;
  v_val numeric;
  v_pass boolean;
  v_all boolean;
  v_result text;
  v_note text;
  v_count boolean;
  v_wo public.rf_orders%rowtype;
  v_res jsonb;
  v_jobs integer := 0;
  v_orders integer := 0;
  v_rods integer := 0;
  v_linked boolean;
  v_dest text;
begin
  for v_row in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(v_row) <> 'object' then raise exception 'RF_INVALID_QC'; end if;
    v_no := private.bom_text(v_row, 'id', 60, 1, 'RF_INVALID_QC');
    if v_no !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$' or v_no = any (v_seen) then raise exception 'RF_INVALID_QC'; end if;
    v_seen := v_seen || v_no;

    select * into v_old from public.rf_qc_records q where q.is_test = (select private.bom_test_mode()) and q.qc_no = v_no;
    if found then
      -- ผลตรวจเดิมแก้ไม่ได้ (เมินความต่าง) · เลขซ้ำกับที่คนอื่นเพิ่งบันทึก (เวลาต่างกัน) = ชน
      if private.rf_created_differs(v_row, array['at', 'testedAt'], v_old.tested_at) then
        perform private.rf_fail(v_old.changed_version, p_base, p_cur, 'RF_CONFLICT');
      end if;
      continue;
    end if;

    if not p_may then raise exception 'RF_FORBIDDEN'; end if;
    select * into v_lot from public.rf_lots l where l.is_test = (select private.bom_test_mode()) and l.lot_no = private.bom_text(v_row, 'lotId', 60, 1, 'RF_INVALID_QC') for update;
    if not found then raise exception 'RF_INVALID_QC'; end if;
    -- 20270113010000: ล็อตที่หัวหน้า RB ยกเลิกแล้วบันทึกผลตรวจไม่ได้ (ล็อตเพิ่งถูกยกเลิกหลังเวอร์ชันฐาน = RF_STALE)
    if v_lot.cancelled_at is not null then
      perform private.rf_fail(v_lot.changed_version, p_base, p_cur, 'RF_INVALID_TRANSITION');
    end if;
    v_node := v_row -> 'tests';
    if jsonb_typeof(v_node) is distinct from 'array' or jsonb_array_length(v_node) not between 1 and 20 then raise exception 'RF_INVALID_QC'; end if;
    v_tests := '[]'::jsonb;
    v_keys := '{}';
    v_all := true;
    for v_el in select value from jsonb_array_elements(v_node) loop
      if jsonb_typeof(v_el) <> 'object' then raise exception 'RF_INVALID_QC'; end if;
      v_key := private.bom_text(v_el, 'key', 20, 1, 'RF_INVALID_QC');
      v_spec := private.rf_lab_specs() -> v_key;
      if v_spec is null or v_key = any (v_keys) then raise exception 'RF_INVALID_QC'; end if;
      v_keys := v_keys || v_key;
      v_val := private.bom_num(v_el -> 'value', 'RF_INVALID_QC', -1000000000, 1000000000);
      if v_val is null then raise exception 'RF_INVALID_QC'; end if;
      v_pass := private.rf_in_spec(v_val, (v_spec ->> 'target')::numeric, (v_spec ->> 'tol')::numeric, (v_spec ->> 'min')::numeric);
      v_all := v_all and v_pass;
      v_tests := v_tests || jsonb_build_array(jsonb_build_object('key', v_key, 'value', v_val, 'pass', v_pass));
    end loop;
    v_result := private.bom_text(v_row, 'result', 10, 1, 'RF_INVALID_QC');
    if v_result not in ('pass', 'hold', 'fail') or (v_result = 'pass' and not v_all) then raise exception 'RF_INVALID_QC'; end if;
    v_note := private.bom_text(v_row, 'note', 300, 0, 'RF_INVALID_QC');
    -- fail เป็นสถานะสุดท้ายของล็อต (ย้อนเป็น pass/hold ไม่ได้)
    if v_lot.qc = 'fail' and v_result <> 'fail' then
      perform private.rf_fail(v_lot.changed_version, p_base, p_cur, 'RF_INVALID_TRANSITION');
    end if;
    -- 20261221010000: ตัดสินล็อตที่กักอยู่ (qc ปัจจุบัน = hold) เป็น pass (ปล่อย) หรือ fail = หัวหน้า QA (private.qa_head) เท่านั้น
    --   พนักงาน QA และกลุ่มวางแผนที่ไม่ใช่หัวหน้า QA ยังบันทึกผล hold ซ้ำบนล็อตที่กัก และบันทึกผลใดก็ได้บนล็อตที่ไม่ได้กักเหมือนเดิม
    --   ล็อตเปลี่ยนหลังเวอร์ชันฐานของผู้เรียก (เช่นเพิ่งถูกกักด้วย NCR) = RF_STALE ก่อน RF_QA_HEAD_ONLY
    if v_lot.qc = 'hold' and v_result in ('pass', 'fail') and not private.qa_head(p_actor) then
      perform private.rf_fail(v_lot.changed_version, p_base, p_cur, 'RF_QA_HEAD_ONLY');
    end if;

    insert into public.rf_qc_records (is_test, qc_no, lot_no, order_no, stage, tests, result, note, tested_by)
    values ((select private.bom_test_mode()), v_no, v_lot.lot_no, v_lot.order_no, v_lot.stage, v_tests, v_result, v_note, p_actor.id);
    v_count := v_lot.stage = 'finishing' and v_result = 'pass' and not v_lot.counted_to_order;
    v_dest := v_lot.destination;
    v_linked := false;
    if v_count then
      select * into v_wo from public.rf_orders o where o.is_test = (select private.bom_test_mode()) and o.wo_no = v_lot.order_no;
      v_linked := coalesce(private.bom_rod_wo_linked(v_wo), false);
      -- 20261207010000: ล็อตที่กักไว้ไม่มีปลายทาง QA ปล่อยครั้งแรก = WO ที่ผูกงานไปคลังยางเส้นยาว SR (เหมือนเดิม) · WO ที่ไม่ผูกงานส่งมอบให้ลูกค้าผ่าน WH
      v_dest := coalesce(v_dest, case when v_linked then 'sr' else 'customer' end);
    end if;
    update public.rf_lots set
      qc = v_result,
      hold_reasons = case when v_result = 'pass' then '[]'::jsonb else hold_reasons end,
      counted_to_order = counted_to_order or v_count,
      destination = v_dest,
      updated_at = now()
    where id = v_lot.id
      and (qc is distinct from v_result or (v_result = 'pass' and hold_reasons <> '[]'::jsonb) or v_count);
    -- กล่องตามผล QA (20261207010000): ผ่าน = เฉพาะกล่องที่กักไว้ (hold) กลับที่เดิม (WH รับเข้าแล้ว received_at มีค่า = in_stock · ยังไม่รับ = pending_wh รอ WH รับ)
    --   กล่องที่รอ WH / อยู่ในคลัง / ส่งมอบแล้วไม่ถูกแตะ (QA ผ่านซ้ำไม่ส่งกล่องในคลังกลับไปรอ WH) · อื่น = กล่องที่ยังไม่ส่งมอบและยังไม่กักเป็น hold
    --   20270113010000: กล่อง cancelled (ส่วนเกินหลังหัวหน้า RB แก้ยอดลง) ไม่ถูกแตะเสมอ
    update public.rf_fg_boxes b
    set status = (case when v_result <> 'pass' then 'hold' when b.received_at is null then 'pending_wh' else 'in_stock' end), updated_at = now()
    where b.is_test = (select private.bom_test_mode()) and b.lot_no = v_lot.lot_no and b.status <> 'cancelled'
      and (case when v_result = 'pass' then b.status = 'hold' else b.status not in ('shipped', 'hold') end);
    -- QA ตัดสินไม่ผ่าน (fail · สถานะสุดท้าย) ล็อตที่นับยอดเข้างาน RB ไว้ตอน WH รับเข้า: ถอนยอดนั้นในธุรกรรมเดียวกัน (รายงาน good 0 ของงานบอกล็อต ยอด และเลขผลตรวจ · ล้าง wh_credit_*)
    --   QA ต้องบันทึกไม่ผ่านได้เสมอ: ใบที่ไม่ใช่ released / in_progress (completed / ยกเลิก) หรือไม่พบงาน = บันทึกผล fail โดยไม่ถอนยอดและคง wh_credit_* ไว้
    if v_result = 'fail' and v_lot.wh_credit_qty is not null then
      v_res := private.rf_box_uncredit(p_actor.first_name || ' ' || p_actor.last_name, v_lot, 'qa_fail', v_no);
      v_jobs := v_jobs + (v_res ->> 'jobs')::integer;
    end if;
    if v_count then
      perform private.rf_add_produced(v_lot.order_no, v_lot.good_qty, p_may_close, p_base, p_cur);
      -- QA ตัดสินล็อตตกแต่งเป็น pass ครั้งแรก = ชิ้นผ่านสถานีสุดท้าย ป้อนผลผลิตกลับงาน BOM ณ จุดเดียวกับที่นับเข้า WO
      -- 20261202010000: ล็อตของ WO ที่ผูกงาน BOM เป็นแท่งรอรับเข้าคลัง SR (ครั้งเดียว: v_count เป็นจริงครั้งเดียวต่อล็อต) แทนการป้อนยอดให้งาน
      if v_linked then
        if v_dest = 'sr' then
          v_rods := v_rods + private.bom_rod_lot_create(v_lot, v_wo);
        end if;
      else
        v_res := private.rf_apply_feedback(p_actor.first_name || ' ' || p_actor.last_name, v_lot, v_wo);
        v_jobs := v_jobs + (v_res ->> 'jobs')::integer;
        v_orders := v_orders + (v_res ->> 'orders')::integer;
      end if;
    end if;
  end loop;
  return jsonb_build_object('jobs', v_jobs, 'orders', v_orders, 'rodLots', v_rods);
end;
$$;
revoke all on function private.rf_save_qc(public.employees, boolean, boolean, jsonb, bigint, bigint) from public, anon, authenticated;

-- 9. ตัวเขียนกล่อง: สำเนากล่อง cancelled เมินได้ ------------------------------------------------------------------------------------
-- private.rf_save_boxes(public.employees, text, text, jsonb, bigint, bigint) จาก 20261207010000_wh_rb_boxes.sql
--   (+ status cancelled ของสำเนาจาก client รับได้และเมิน · กล่อง cancelled ไม่ใช่ต้นทางของคำสั่งใด จึงรับ / ส่งมอบ / ย้อนไม่ได้ (RF_INVALID_TRANSITION) · นอกนั้นเหมือนเดิม)
create or replace function private.rf_save_boxes(p_actor public.employees, p_actor_name text, p_action text, p_rows jsonb, p_base bigint, p_cur bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_seen text[] := '{}';
  v_no text;
  v_cstatus text;
  v_old public.rf_fg_boxes%rowtype;
  v_lot text;
  v_from text;
  v_to text;
  v_kind text;
  v_may boolean;
  v_note text;
  v_lots text[] := '{}';
  v_notes jsonb := '{}'::jsonb;
  v_flot public.rf_lots%rowtype;
  v_res jsonb;
  v_jobs integer := 0;
  v_orders integer := 0;
begin
  -- ทางเดียวของแต่ละคำสั่ง (จาก -> ไป) · คำสั่งอื่นไม่เปลี่ยนสถานะกล่อง (v_to null)
  v_from := case p_action when 'receiveBoxes' then 'pending_wh' when 'shipBoxes' then 'in_stock'
                          when 'reverseBoxReceipt' then 'in_stock' when 'reverseBoxShip' then 'shipped' end;
  v_to := case p_action when 'receiveBoxes' then 'in_stock' when 'shipBoxes' then 'shipped'
                        when 'reverseBoxReceipt' then 'pending_wh' when 'reverseBoxShip' then 'in_stock' end;
  v_kind := case p_action when 'receiveBoxes' then 'receive' when 'shipBoxes' then 'ship'
                          when 'reverseBoxReceipt' then 'unreceive' when 'reverseBoxShip' then 'unship' end;
  -- สิทธิ์: รับเข้า / ส่งมอบ = แผนก WH (ทุกบทบาท) หรือ admin · ย้อน = ผู้จัดการแผนก (department_manager) ของแผนก WH หรือ admin
  if p_action in ('reverseBoxReceipt', 'reverseBoxShip') then
    v_may := coalesce(private.employee_role_code(p_actor.id) = 'admin', false)
          or (coalesce(private.bom_dept_of(p_actor) = 'WH', false) and coalesce(private.employee_role_code(p_actor.id) = 'department_manager', false));
  else
    v_may := coalesce(private.employee_role_code(p_actor.id) = 'admin', false) or coalesce(private.bom_dept_of(p_actor) = 'WH', false);
  end if;

  for v_row in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(v_row) <> 'object' then raise exception 'RF_INVALID_BOX'; end if;
    v_no := private.bom_text(v_row, 'id', 80, 1, 'RF_INVALID_BOX');
    if v_no !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$' or v_no = any (v_seen) then raise exception 'RF_INVALID_BOX'; end if;
    v_seen := v_seen || v_no;
    v_cstatus := private.bom_text(v_row, 'status', 12, 1, 'RF_INVALID_BOX');
    -- 20270113010000: cancelled (กล่องของล็อตที่ยกเลิก / ส่วนเกินหลังแก้ยอด) เป็นสถานะที่ client ถือได้ ไม่ใช่ปลายทางของคำสั่งใด จึงถูกเมินข้างล่าง
    if v_cstatus not in ('pending_wh', 'in_stock', 'hold', 'shipped', 'cancelled') then raise exception 'RF_INVALID_BOX'; end if;

    select * into v_old from public.rf_fg_boxes b where b.is_test = (select private.bom_test_mode()) and b.box_no = v_no;
    if not found then
      -- กล่องเกิดจากล็อตตกแต่งที่เพิ่งบันทึกในคำสั่งเดียวกันเท่านั้น (เซิร์ฟเวอร์สร้างไว้แล้ว) นอกนั้นสร้างเองไม่ได้
      v_lot := private.bom_text(v_row, 'lotId', 60, 0, 'RF_INVALID_BOX');
      if v_lot <> '' and exists (select 1 from public.rf_lots l where l.is_test = (select private.bom_test_mode()) and l.lot_no = v_lot and l.stage = 'finishing' and l.changed_version > p_cur) then
        continue;
      end if;
      raise exception 'RF_INVALID_BOX';
    end if;
    -- สถานะที่ไม่ใช่ปลายทางของคำสั่ง (เช่นสำเนาผล QA ที่ client เปลี่ยนเอง) เมิน · ถึงปลายทางแล้ว = ส่งซ้ำ ไม่เขียน
    if v_to is null or v_cstatus <> v_to or v_old.status = v_to then continue; end if;
    if v_old.changed_version > p_base and v_old.changed_version <= p_cur then raise exception 'RF_STALE'; end if;
    if not v_may then raise exception 'RF_FORBIDDEN'; end if;
    -- กล่อง cancelled ไม่ใช่ต้นทางของคำสั่งใด = RF_INVALID_TRANSITION
    if v_old.status <> v_from then raise exception 'RF_INVALID_TRANSITION'; end if;
    v_note := '';
    if v_kind in ('unreceive', 'unship') then
      -- เหตุผลของการย้อน: รายการท้ายของ moves ในแถวที่ส่งมา (client ต่อท้าย {kind, note}) ชนิดต้องตรงกับคำสั่ง · 3-300 ตัวอักษร
      if jsonb_typeof(v_row -> 'moves') is distinct from 'array' or (v_row -> 'moves' -> -1 ->> 'kind') is distinct from v_kind then
        raise exception 'RF_INVALID_BOX';
      end if;
      v_note := private.bom_text(v_row -> 'moves' -> -1, 'note', 300, 3, 'RF_INVALID_BOX');
    end if;
    update public.rf_fg_boxes set
      status = v_to,
      received_at = case v_kind when 'receive' then now() when 'unreceive' then null else received_at end,
      received_by = case v_kind when 'receive' then p_actor.id when 'unreceive' then null else received_by end,
      shipped_at = case v_kind when 'ship' then now() when 'unship' then null else shipped_at end,
      shipped_by = case v_kind when 'ship' then p_actor.id when 'unship' then null else shipped_by end,
      moves = moves || jsonb_build_array(jsonb_build_object('kind', v_kind, 'at', private.bom_ms(now()), 'by', p_actor_name, 'note', v_note)),
      updated_at = now()
    where id = v_old.id;
    if not (v_old.lot_no = any (v_lots)) then
      v_lots := v_lots || v_old.lot_no;
    end if;
    v_notes := v_notes || jsonb_build_object(v_old.lot_no, v_note);
  end loop;

  -- ทั้งล็อตทีเดียว (เจ้าของ 2026-11-19): รับเข้า = ไม่มีกล่อง pending_wh ของล็อตเหลือ แล้วนับยอดเข้างาน RB ·
  -- ย้อนรับเข้า = ล็อตไม่มีกล่องที่ส่งมอบแล้ว / กัก และไม่มีกล่องที่ยังอยู่ในคลัง แล้วถอนยอดที่นับไว้ (กล่อง cancelled ไม่นับทั้งสองทาง)
  foreach v_lot in array v_lots loop
    if p_action not in ('receiveBoxes', 'reverseBoxReceipt') then
      continue;
    end if;
    select * into v_flot from public.rf_lots l where l.is_test = (select private.bom_test_mode()) and l.lot_no = v_lot for update;
    if not found then raise exception 'RF_INVALID_BOX'; end if;
    if p_action = 'receiveBoxes' then
      if exists (select 1 from public.rf_fg_boxes b where b.is_test = (select private.bom_test_mode()) and b.lot_no = v_lot and b.status = 'pending_wh') then
        raise exception 'RF_INVALID_BOX';
      end if;
      v_res := private.rf_box_credit(p_actor_name, v_flot);
    else
      if exists (select 1 from public.rf_fg_boxes b where b.is_test = (select private.bom_test_mode()) and b.lot_no = v_lot and b.status in ('shipped', 'hold')) then
        raise exception 'RF_INVALID_TRANSITION';
      end if;
      if exists (select 1 from public.rf_fg_boxes b where b.is_test = (select private.bom_test_mode()) and b.lot_no = v_lot and b.status = 'in_stock') then
        raise exception 'RF_INVALID_BOX';
      end if;
      v_res := private.rf_box_uncredit(p_actor_name, v_flot, 'unreceive', v_notes ->> v_lot);
    end if;
    v_jobs := v_jobs + (v_res ->> 'jobs')::integer;
    v_orders := v_orders + (v_res ->> 'orders')::integer;
  end loop;
  return jsonb_build_object('boxes', cardinality(v_seen), 'jobs', v_jobs, 'orders', v_orders);
end;
$$;
revoke all on function private.rf_save_boxes(public.employees, text, text, jsonb, bigint, bigint) from public, anon, authenticated;

-- 10. ตัวช่วยของการแก้ไข / ยกเลิก -------------------------------------------------------------------------------------------------
-- ล็อตตกแต่งที่ถูกใช้ต่อแล้ว: SR รับล็อตยางเส้นยาวแล้ว (ไม่ใช่ pending / cancelled) = RF_USED_DOWNSTREAM sr:<ล็อต>
--   · WH รับ / ส่งมอบกล่องใดของล็อตแล้ว (หรือนับยอดเข้างาน RB ไว้) = RF_USED_DOWNSTREAM wh:<ล็อต>
--   · ล็อตที่นับเข้า WO ซึ่งเคยป้อนยอดให้งาน BOM ตรง (ทาง rf_apply_feedback ก่อน 20261202010000: รายงาน "ผ่านตกแต่ง <ล็อต> จาก WO …" ไม่มีล็อตยางเส้นยาว)
--     ปรับยอดงานย้อนหลังอย่างปลอดภัยไม่ได้ (ใบ / งานอาจปิดแล้ว) = RF_INVALID_TRANSITION
create or replace function private.rf_finishing_used(p_lot public.rf_lots, p_wo public.rf_orders)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.bom_rod_lots r
             where r.is_test = (select private.bom_test_mode()) and r.lot_no = p_lot.lot_no and r.status not in ('pending', 'cancelled')) then
    raise exception 'RF_USED_DOWNSTREAM sr:%', p_lot.lot_no;
  end if;
  if p_lot.wh_credit_qty is not null
     or exists (select 1 from public.rf_fg_boxes b
                where b.is_test = (select private.bom_test_mode()) and b.lot_no = p_lot.lot_no
                  and (b.received_at is not null or b.shipped_at is not null or b.status in ('in_stock', 'shipped'))) then
    raise exception 'RF_USED_DOWNSTREAM wh:%', p_lot.lot_no;
  end if;
  if p_lot.counted_to_order and p_wo.source_job_no is not null
     and not exists (select 1 from public.bom_rod_lots r where r.is_test = (select private.bom_test_mode()) and r.lot_no = p_lot.lot_no)
     and exists (select 1 from public.bom_jobs j, jsonb_array_elements(j.reports) e
                 where j.is_test = (select private.bom_test_mode()) and j.job_no = p_wo.source_job_no
                   and starts_with(coalesce(e ->> 'note', ''), 'ผ่านตกแต่ง ' || p_lot.lot_no || ' จาก WO ')) then
    raise exception 'RF_INVALID_TRANSITION';
  end if;
end;
$$;
revoke all on function private.rf_finishing_used(public.rf_lots, public.rf_orders) from public, anon, authenticated;

-- ล็อตยางเส้นยาวรอรับของล็อตตกแต่ง (p_lot = แถวหลังแก้ / ยกเลิก) ตามยอดใหม่: ยังใช้งาน นับเข้า WO และ good > 0 = pending qty_sent = good
--   · ไม่เช่นนั้น = cancelled · ยังไม่มีแถวแต่ควรมี (ยอดเดิม 0 ปลายทาง sr ของ WO ที่ผูกงาน) = สร้างด้วย private.bom_rod_lot_create
--   ล็อกตัวนับ BOM ก่อนเขียน (เหมือน bom_rod_lot_create) · คืนจำนวนแถวที่เขียน (นับเป็น rodLots ของ app_rf_save -> เพิ่มเวอร์ชัน BOM)
create or replace function private.rf_rod_follow(p_lot public.rf_lots, p_wo public.rf_orders)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rod public.bom_rod_lots%rowtype;
  v_live boolean;
  v_n integer := 0;
begin
  if p_lot.stage is distinct from 'finishing' then return 0; end if;
  v_live := p_lot.cancelled_at is null and p_lot.counted_to_order and coalesce(p_lot.good_qty, 0) > 0;
  select * into v_rod from public.bom_rod_lots r where r.is_test = (select private.bom_test_mode()) and r.lot_no = p_lot.lot_no;
  if found then
    if v_rod.status not in ('pending', 'cancelled') then
      raise exception 'RF_USED_DOWNSTREAM sr:%', p_lot.lot_no;
    end if;
    perform private.rf_lock_bom();
    if v_live then
      update public.bom_rod_lots set status = 'pending', qty_sent = trim_scale(p_lot.good_qty)
      where id = v_rod.id and (status <> 'pending' or qty_sent <> trim_scale(p_lot.good_qty));
    else
      update public.bom_rod_lots set status = 'cancelled' where id = v_rod.id and status <> 'cancelled';
    end if;
    get diagnostics v_n = row_count;
    return v_n;
  end if;
  if v_live and p_lot.destination = 'sr' and coalesce(private.bom_rod_wo_linked(p_wo), false) then
    return private.bom_rod_lot_create(p_lot, p_wo);
  end if;
  return 0;
end;
$$;
revoke all on function private.rf_rod_follow(public.rf_lots, public.rf_orders) from public, anon, authenticated;

-- ตัดกล่องที่ยังไม่รับของล็อตตกแต่งใหม่ (p_lot = แถวหลังแก้ · p_n กล่อง perBox ชิ้น กล่องสุดท้ายเศษ · เลขกล่องแบบตอนสร้าง: FN -> BOX ต่อด้วยลำดับ 3 หลัก)
--   กล่องที่มีเลขอยู่แล้วคงเลข (ยอดตามใหม่ · cancelled กลับมาใช้ด้วยสถานะของกล่องอื่นของล็อต หรือ pending_wh / hold ตาม qc) · เลขที่ยังไม่มี = เพิ่ม
--   · กล่องที่เกิน p_n และยังไม่รับ (pending_wh / hold) = cancelled (ไม่ลบแถว เพราะ delta ไม่มีการลบ) · ผู้เรียกตรวจแล้วว่า WH ยังไม่รับกล่องใดของล็อต
create or replace function private.rf_recut_boxes(p_lot public.rf_lots, p_wo public.rf_orders, p_perbox numeric, p_n integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_i integer;
  v_no text;
  v_qty numeric;
  v_status text;
  v_keep text[] := '{}';
begin
  select b.status into v_status from public.rf_fg_boxes b
  where b.is_test = (select private.bom_test_mode()) and b.lot_no = p_lot.lot_no and b.status <> 'cancelled'
  order by b.box_no limit 1;
  v_status := coalesce(v_status, (case when p_lot.qc = 'pass' then 'pending_wh' else 'hold' end));
  for v_i in 1 .. coalesce(p_n, 0) loop
    v_no := regexp_replace(p_lot.lot_no, 'FN', 'BOX') || '-' || lpad(v_i::text, 3, '0');
    v_keep := v_keep || v_no;
    v_qty := trim_scale(round(least(p_perbox, p_lot.good_qty - (v_i - 1) * p_perbox), 3));
    if exists (select 1 from public.rf_fg_boxes b where b.is_test = (select private.bom_test_mode()) and b.box_no = v_no) then
      update public.rf_fg_boxes b set
        qty = v_qty,
        status = (case when b.status = 'cancelled' then v_status else b.status end),
        updated_at = now()
      where b.is_test = (select private.bom_test_mode()) and b.box_no = v_no and (b.qty <> v_qty or b.status = 'cancelled');
    else
      insert into public.rf_fg_boxes (is_test, box_no, lot_no, order_no, recipe_code, product_code, qty, uom, grade, status, customer, customer_po)
      values ((select private.bom_test_mode()), v_no, p_lot.lot_no, p_lot.order_no, p_wo.recipe_code, p_wo.product_code, v_qty, p_lot.uom, p_lot.grade,
              v_status, p_wo.customer, p_wo.customer_po);
    end if;
  end loop;
  update public.rf_fg_boxes b set status = 'cancelled', updated_at = now()
  where b.is_test = (select private.bom_test_mode()) and b.lot_no = p_lot.lot_no and b.status in ('pending_wh', 'hold') and not (b.box_no = any (v_keep));
end;
$$;
revoke all on function private.rf_recut_boxes(public.rf_lots, public.rf_orders, numeric, integer) from public, anon, authenticated;

-- เครื่องหมายการแก้ไข / ยกเลิกในคำขอของ app_rf_save (ตรวจรูปก่อนตัวเขียน): แถวของชุด lots / transfers / requisitions ที่มี correction หรือ cancel (ไม่ใช่ null)
--   คำสั่งอื่นที่มีแถวเช่นนี้ / ห้าคำสั่งที่มีแถวเช่นนี้ในชุดอื่น ไม่มี / มีมากกว่าหนึ่งแถว / ชนิดไม่ตรงคำสั่ง (correctX = correction · cancelX = cancel ไม่มีอีกตัว)
--   / เครื่องหมายไม่ใช่ object / reason (ตัดช่องว่าง) ไม่ใช่ 3-300 ตัวอักษร = RF_INVALID_CORRECTION · คืนแถวที่มีเครื่องหมาย (คำสั่งอื่นคืน null)
create or replace function private.rf_check_markers(p_changes jsonb, p_action text)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_own text := case p_action when 'correctLot' then 'lots' when 'cancelLot' then 'lots' when 'correctTransfer' then 'transfers'
                              when 'cancelTransfer' then 'transfers' when 'cancelRequisition' then 'requisitions' end;
  v_kind text := case when p_action in ('correctLot', 'correctTransfer') then 'correction'
                      when p_action in ('cancelLot', 'cancelTransfer', 'cancelRequisition') then 'cancel' end;
  v_sec text;
  v_rows jsonb;
  v_row jsonb;
  v_corr boolean;
  v_cancel boolean;
  v_found jsonb;
  v_n integer := 0;
begin
  foreach v_sec in array array['lots', 'transfers', 'requisitions'] loop
    v_rows := p_changes #> array[v_sec, 'upsert'];
    continue when v_rows is null or jsonb_typeof(v_rows) <> 'array';
    for v_row in select value from jsonb_array_elements(v_rows) loop
      continue when jsonb_typeof(v_row) is distinct from 'object';
      v_corr := nullif(v_row -> 'correction', 'null'::jsonb) is not null;
      v_cancel := nullif(v_row -> 'cancel', 'null'::jsonb) is not null;
      continue when not (v_corr or v_cancel);
      if v_own is null or v_sec <> v_own or (v_corr and v_cancel)
         or (v_kind = 'correction' and not v_corr) or (v_kind = 'cancel' and not v_cancel)
         or jsonb_typeof(v_row -> v_kind) <> 'object' then
        raise exception 'RF_INVALID_CORRECTION';
      end if;
      perform private.bom_text(v_row -> v_kind, 'reason', 300, 3, 'RF_INVALID_CORRECTION');
      v_n := v_n + 1;
      v_found := v_row;
    end loop;
  end loop;
  if v_own is not null and v_n <> 1 then raise exception 'RF_INVALID_CORRECTION'; end if;
  return v_found;
end;
$$;
revoke all on function private.rf_check_markers(jsonb, text) from public, anon, authenticated;

-- 11. แก้ไข / ยกเลิกล็อต (correctLot / cancelLot · ผู้เรียกเดียวคือ app_rf_save หลังตรวจหัวหน้า RB และเครื่องหมายแล้ว) ---------------------------
-- p_row = แถวที่มีเครื่องหมาย (id + createdAt ระบุล็อต) · ช่องที่แก้ได้: goodQty scrapQty scrapReason qty ของแหล่ง transfer (ผสมไม่มี) และค่าที่วัดใน params
--   ช่องอื่น (สถานี WO แหล่ง เครื่อง กะ หัวดาย / แม่พิมพ์ ผู้ทำ grade qc destination readyAt) เมิน
-- คืน {rodLots, audit {kind, record, reason, changes}}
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
  -- แหล่งที่เก็บไว้ของล็อต (ไม่เชื่อแหล่งที่ client ส่ง): ผสม = ใบเบิก · อื่น = ใบส่งมอบและปริมาณที่ใช้
  if v_old.stage = 'mixing' then
    select * into v_req from public.rf_requisitions q
    where q.is_test = (select private.bom_test_mode())
      and q.req_no = (select s.e ->> 'id' from jsonb_array_elements(v_old.sources) as s(e) where s.e ->> 'type' = 'requisition' limit 1)
    for update;
  else
    select (t.ord - 1)::integer, t.e ->> 'id', private.bom_num(t.e -> 'qty', 'RF_INVALID_LOT', 0, 1000000000)
      into v_src_idx, v_src_id, v_old_use
    from jsonb_array_elements(v_old.sources) with ordinality as t(e, ord)
    where jsonb_typeof(t.e) = 'object' and t.e ->> 'type' = 'transfer'
    order by t.ord
    limit 1;
    v_old_use := coalesce(v_old_use, 0);
    select * into v_tr from public.rf_transfers x where x.is_test = (select private.bom_test_mode()) and x.transfer_no = v_src_id for update;
  end if;
  if v_old.stage in ('extrusion', 'curing') and v_old.mold_id is not null then
    select * into v_mold from public.rf_molds m where m.is_test = (select private.bom_test_mode()) and m.mold_no = v_old.mold_id for update;
  end if;

  -- ยกเลิก -------------------------------------------------------------------------------------------------------------------
  if p_action = 'cancelLot' then
    -- ปลายทาง (ตัวแรกที่เจอชนะ): ใบส่งมอบที่ไม่ยกเลิกของล็อต -> SR รับล็อตยางเส้นยาว -> WH รับ / ส่งมอบกล่อง · NCR / ผลตรวจไม่กัน
    select x.transfer_no into v_dname from public.rf_transfers x
    where x.is_test = (select private.bom_test_mode()) and x.lot_no = v_old.lot_no and x.status <> 'cancelled'
    order by x.transfer_no limit 1;
    if v_dname is not null then raise exception 'RF_USED_DOWNSTREAM transfer:%', v_dname; end if;
    if v_old.stage = 'finishing' then
      perform private.rf_finishing_used(v_old, v_ord);
    end if;
    if v_old.stage = 'mixing' then
      -- ใบเบิกกลับเป็น issued (ผสมใหม่ / ยกเลิกใบ / คืนเคมีของ WO ที่ยกเลิกได้อีก)
      update public.rf_requisitions set status = 'issued', consumed_by_lot = null, updated_at = now()
      where id = v_req.id and status = 'consumed' and consumed_by_lot = v_old.lot_no;
    elsif v_tr.id is not null and v_old_use > 0 then
      update public.rf_transfers set remaining = trim_scale(round(remaining + v_old_use, 3)), updated_at = now() where id = v_tr.id;
    end if;
    if v_mold.id is not null then
      v_diff := (case when v_old.stage = 'extrusion' then v_old.good_qty else ceil((v_old.good_qty + v_old.scrap_qty) / v_mold.per_cycle) end);
      update public.rf_molds set
        usage_since_clean = greatest(0, usage_since_clean - v_diff), total_usage = greatest(0, total_usage - v_diff), updated_at = now()
      where id = v_mold.id;
    end if;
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
  if v_good is null then raise exception 'RF_INVALID_LOT'; end if;
  v_scrap := coalesce(private.bom_num(p_row -> 'scrapQty', 'RF_INVALID_LOT', 0, 1000000000), 0);
  v_sreason := private.bom_text(p_row, 'scrapReason', 200, 0, 'RF_INVALID_LOT');
  v_params := coalesce(nullif(p_row -> 'params', 'null'::jsonb), '{}'::jsonb);
  if jsonb_typeof(v_params) <> 'object' then raise exception 'RF_INVALID_LOT'; end if;
  v_sources := v_old.sources;
  if v_old.stage <> 'mixing' then
    if v_tr.id is null then raise exception 'RF_INVALID_LOT'; end if;
    -- ปริมาณที่ใช้: แหล่งชนิด transfer ที่ id ตรงกับที่เก็บ (แหล่งอื่น / id อื่นเมิน · ไม่ส่ง = เท่าเดิม)
    v_srcs := p_row -> 'sources';
    if jsonb_typeof(v_srcs) is distinct from 'array' then v_srcs := '[]'::jsonb; end if;
    v_csrc := null;
    select t.e into v_csrc from jsonb_array_elements(v_srcs) as t(e)
    where jsonb_typeof(t.e) = 'object' and coalesce(t.e ->> 'type', t.e ->> 'kind') = 'transfer' and t.e ->> 'id' = v_src_id
    limit 1;
    v_use := coalesce(private.bom_num(v_csrc -> 'qty', 'RF_INVALID_LOT', 0, 1000000000), v_old_use);
    if v_use is null or v_use <= 0 then raise exception 'RF_INVALID_LOT'; end if;
    -- ใช้ได้ไม่เกินคงเหลือของใบ + ที่ล็อตนี้ใช้อยู่เดิม (เหมือนตอนสร้าง)
    if v_use > v_tr.remaining + v_old_use + 0.000000001 then
      perform private.rf_fail(v_tr.changed_version, p_base, p_cur, 'RF_INVALID_LOT');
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
  v_vals := private.rf_lot_values(v_old.stage, v_params, v_good, v_scrap, v_use, v_req, v_ord, v_boxed);
  if v_good < v_old.transferred_qty - 0.000000001 then raise exception 'RF_BELOW_USED'; end if;

  -- สิ่งที่เปลี่ยน {ช่อง: [เดิม, ใหม่]}
  if v_good <> v_old.good_qty then v_changes := v_changes || jsonb_build_object('goodQty', jsonb_build_array(v_old.good_qty, v_good)); end if;
  if v_scrap <> v_old.scrap_qty then v_changes := v_changes || jsonb_build_object('scrapQty', jsonb_build_array(v_old.scrap_qty, v_scrap)); end if;
  if v_sreason <> v_old.scrap_reason then v_changes := v_changes || jsonb_build_object('scrapReason', jsonb_build_array(v_old.scrap_reason, v_sreason)); end if;
  if v_old.stage <> 'mixing' and v_use <> v_old_use then
    v_changes := v_changes || jsonb_build_object('useQty', jsonb_build_array(v_old_use, v_use));
  end if;
  if v_old.stage = 'mixing' then
    for v_i in 1..2 loop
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
  else
    v_keys := (case v_old.stage when 'extrusion' then array['thickness', 'width', 'weightPerM', 'reworkKg']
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
  if v_old.stage = 'finishing' then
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
    update public.rf_transfers set remaining = trim_scale(round(remaining - (v_use - v_old_use), 3)), updated_at = now() where id = v_tr.id;
  end if;
  if v_mold.id is not null then
    v_diff := (case when v_old.stage = 'extrusion' then v_good - v_old.good_qty
                    else ceil((v_good + v_scrap) / v_mold.per_cycle) - ceil((v_old.good_qty + v_old.scrap_qty) / v_mold.per_cycle) end);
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
    params = (params - array['stages', 'batches', 'thickness', 'width', 'weightPerM', 'reworkKg', 'reworkPct', 'useKg', 'temp', 'time', 'pressure', 'perBox'])
             || (v_vals -> 'params'),
    sources = v_sources,
    qc = v_qc,
    hold_reasons = v_reasons,
    boxes = (case when v_old.stage = 'finishing' then (v_vals ->> 'boxes')::integer else boxes end),
    corrections = corrections || jsonb_build_array(jsonb_build_object(
      'at', private.bom_ms(now()), 'by', p_actor_name, 'reason', v_reason, 'changes', v_changes)),
    updated_at = now()
  where id = v_old.id
  returning * into v_new;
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

-- 12. แก้ไข / ยกเลิกใบส่งมอบ (correctTransfer / cancelTransfer · ผู้เรียกเดียวคือ app_rf_save) --------------------------------------------------
--   correctTransfer in_transit: qtySent (> 0 ไม่เกินที่ล็อตยังส่งได้ = RF_INVALID_TRANSFER) · received: qtyReceived (ไม่เกิน 102% ของที่ส่ง = RF_INVALID_TRANSFER
--     · ต่ำกว่าที่ล็อตปลายทางใช้ไปแล้ว qty_received - remaining = RF_BELOW_USED) · ช่องอื่นเมิน
--   cancelTransfer: in_transit หรือ received ที่ยังไม่มีล็อต (ที่ไม่ยกเลิก) ใช้ (ล็อตแรกที่ใช้ = RF_USED_DOWNSTREAM lot:<ล็อต>)
create or replace function private.rf_correct_transfer(
  p_actor public.employees, p_actor_name text, p_action text, p_row jsonb, p_base bigint, p_cur bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_no text;
  v_old public.rf_transfers%rowtype;
  v_lot public.rf_lots%rowtype;
  v_reason text;
  v_q numeric;
  v_avail numeric;
  v_used numeric;
  v_dname text;
  v_changes jsonb := '{}'::jsonb;
begin
  v_no := private.bom_text(p_row, 'id', 60, 1, 'RF_INVALID_CORRECTION');
  select * into v_old from public.rf_transfers x where x.is_test = (select private.bom_test_mode()) and x.transfer_no = v_no for update;
  if not found then raise exception 'RF_INVALID_CORRECTION'; end if;
  if private.rf_created_differs(p_row, array['createdAt', 'sentAt'], v_old.created_at) then
    perform private.rf_fail(v_old.changed_version, p_base, p_cur, 'RF_CONFLICT');
  end if;
  if v_old.changed_version > p_base and v_old.changed_version <= p_cur then raise exception 'RF_STALE'; end if;
  if v_old.status not in ('in_transit', 'received') then
    perform private.rf_fail(v_old.changed_version, p_base, p_cur, 'RF_INVALID_TRANSITION');
  end if;
  v_reason := private.bom_text(p_row -> (case when p_action = 'cancelTransfer' then 'cancel' else 'correction' end), 'reason', 300, 3, 'RF_INVALID_CORRECTION');
  select * into v_lot from public.rf_lots l where l.is_test = (select private.bom_test_mode()) and l.lot_no = v_old.lot_no for update;
  if not found then raise exception 'RF_INVALID_TRANSFER'; end if;

  if p_action = 'cancelTransfer' then
    select l.lot_no into v_dname from public.rf_lots l
    where l.is_test = (select private.bom_test_mode()) and l.cancelled_at is null and l.order_no = v_old.order_no and l.stage = v_old.to_stage
      and l.sources @> jsonb_build_array(jsonb_build_object('type', 'transfer', 'id', v_old.transfer_no))
    order by l.lot_no limit 1;
    if v_dname is not null then raise exception 'RF_USED_DOWNSTREAM lot:%', v_dname; end if;
    -- ไม่มีล็อตที่ใช้แต่คงเหลือไม่เท่าที่รับ (ข้อมูลไม่ตรง) = ไม่ยกเลิก
    if v_old.status = 'received' and abs(v_old.remaining - coalesce(v_old.qty_received, 0)) > 0.0005 then
      perform private.rf_fail(v_old.changed_version, p_base, p_cur, 'RF_INVALID_TRANSITION');
    end if;
    update public.rf_transfers set
      status = 'cancelled', remaining = 0, cancelled_at = now(), cancelled_by = p_actor.id, cancel_reason = v_reason, updated_at = now()
    where id = v_old.id;
    update public.rf_lots set transferred_qty = greatest(0, trim_scale(round(transferred_qty - v_old.qty_sent, 3))), updated_at = now() where id = v_lot.id;
    return jsonb_build_object('rodLots', 0,
      'audit', jsonb_build_object('kind', p_action, 'record', v_no, 'reason', v_reason, 'changes', '{}'::jsonb));
  end if;

  if v_old.status = 'in_transit' then
    v_q := private.bom_num(p_row -> 'qtySent', 'RF_INVALID_TRANSFER', 0, 1000000000);
    if v_q is null or v_q <= 0 then raise exception 'RF_INVALID_TRANSFER'; end if;
    if v_q <> v_old.qty_sent then
      -- ไม่เกินที่ล็อตยังส่งได้ (ดี - ส่งไปแล้ว + ที่ใบนี้ส่งอยู่เดิม · เหมือนตอนสร้าง)
      v_avail := greatest(0, round(v_lot.good_qty - v_lot.transferred_qty + v_old.qty_sent, 3));
      if v_q > v_avail + 0.000000001 then
        perform private.rf_fail(v_lot.changed_version, p_base, p_cur, 'RF_INVALID_TRANSFER');
      end if;
      -- เพิ่มจำนวนส่ง = ด่านเดียวกับตอนสร้างใบ: ล็อตต้องผ่าน QC และครบเวลาบ่ม (ลดจำนวนทำได้เสมอ)
      if v_q > v_old.qty_sent and (v_lot.qc is distinct from 'pass' or (v_lot.ready_at is not null and v_lot.ready_at > now())) then
        perform private.rf_fail(v_lot.changed_version, p_base, p_cur, 'RF_INVALID_TRANSFER');
      end if;
      v_changes := jsonb_build_object('qtySent', jsonb_build_array(v_old.qty_sent, v_q));
    end if;
    if v_changes = '{}'::jsonb or jsonb_array_length(v_old.corrections) >= 50 then raise exception 'RF_INVALID_CORRECTION'; end if;
    update public.rf_transfers set
      qty_sent = v_q,
      corrections = corrections || jsonb_build_array(jsonb_build_object('at', private.bom_ms(now()), 'by', p_actor_name, 'reason', v_reason, 'changes', v_changes)),
      updated_at = now()
    where id = v_old.id;
    update public.rf_lots set transferred_qty = greatest(0, trim_scale(round(transferred_qty + (v_q - v_old.qty_sent), 3))), updated_at = now() where id = v_lot.id;
  else
    v_q := private.bom_num(p_row -> 'qtyReceived', 'RF_INVALID_TRANSFER', 0, 1000000000);
    if v_q is null or v_q > v_old.qty_sent * 1.02 + 0.000000001 then raise exception 'RF_INVALID_TRANSFER'; end if;
    v_used := coalesce(v_old.qty_received, 0) - v_old.remaining;
    if v_q is distinct from v_old.qty_received then
      if v_q < v_used - 0.000000001 then raise exception 'RF_BELOW_USED'; end if;
      v_changes := jsonb_build_object('qtyReceived', jsonb_build_array(v_old.qty_received, v_q));
    end if;
    if v_changes = '{}'::jsonb or jsonb_array_length(v_old.corrections) >= 50 then raise exception 'RF_INVALID_CORRECTION'; end if;
    update public.rf_transfers set
      qty_received = v_q,
      remaining = greatest(0, trim_scale(round(v_q - v_used, 3))),
      corrections = corrections || jsonb_build_array(jsonb_build_object('at', private.bom_ms(now()), 'by', p_actor_name, 'reason', v_reason, 'changes', v_changes)),
      updated_at = now()
    where id = v_old.id;
  end if;
  return jsonb_build_object('rodLots', 0,
    'audit', jsonb_build_object('kind', p_action, 'record', v_no, 'reason', v_reason, 'changes', v_changes));
end;
$$;
revoke all on function private.rf_correct_transfer(public.employees, text, text, jsonb, bigint, bigint) from public, anon, authenticated;

-- 13. ยกเลิกใบเบิก (cancelRequisition · ผู้เรียกเดียวคือ app_rf_save) -----------------------------------------------------------------------
--   issued เท่านั้น · consumed = RF_USED_DOWNSTREAM lot:<ล็อตผสม> · weighing / cancelled / รับคืนแล้ว (returnedAt) = RF_INVALID_TRANSITION
--   เคมีที่จ่ายจริงทุกบรรทัดคืนล็อตเดิมในคลังของใบ (RB = rb_kg · ST = qty_kg) ด้วยเพดานของ rf_return_requisitions
--   (ST + RB + คืนระหว่างทาง + ครั้งนี้ ไม่เกินยอดรับเข้า · เกิน / ไม่พบล็อต = RF_INVALID_REQUISITION)
create or replace function private.rf_cancel_requisition(p_actor public.employees, p_actor_name text, p_row jsonb, p_base bigint, p_cur bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_no text;
  v_old public.rf_requisitions%rowtype;
  v_lot public.rf_material_lots%rowtype;
  v_reason text;
  v_sline jsonb;
  v_kg numeric;
begin
  v_no := private.bom_text(p_row, 'id', 60, 1, 'RF_INVALID_CORRECTION');
  select * into v_old from public.rf_requisitions q where q.is_test = (select private.bom_test_mode()) and q.req_no = v_no for update;
  if not found then raise exception 'RF_INVALID_CORRECTION'; end if;
  if private.rf_created_differs(p_row, array['createdAt'], v_old.created_at) then
    perform private.rf_fail(v_old.changed_version, p_base, p_cur, 'RF_CONFLICT');
  end if;
  if v_old.changed_version > p_base and v_old.changed_version <= p_cur then raise exception 'RF_STALE'; end if;
  if v_old.status = 'consumed' then
    raise exception 'RF_USED_DOWNSTREAM lot:%', coalesce(v_old.consumed_by_lot, '-');
  end if;
  if v_old.status <> 'issued' or exists (select 1 from jsonb_array_elements(v_old.lines) e where e ? 'returnedAt') then
    perform private.rf_fail(v_old.changed_version, p_base, p_cur, 'RF_INVALID_TRANSITION');
  end if;
  v_reason := private.bom_text(p_row -> 'cancel', 'reason', 300, 3, 'RF_INVALID_CORRECTION');
  -- ล็อกล็อตของใบเรียงตามเลขล็อต (ลำดับเดียวกับ rf_save_requisitions / rf_return_requisitions) แล้วคืนทีละบรรทัด (ล็อตเดียวกันหลายบรรทัดอ่านยอดล่าสุดทุกครั้ง)
  perform 1 from public.rf_material_lots l
  where l.is_test = (select private.bom_test_mode()) and l.lot_no in (select e ->> 'lotNo' from jsonb_array_elements(v_old.lines) e)
  order by l.lot_no
  for update;
  for v_sline in select value from jsonb_array_elements(v_old.lines) loop
    v_kg := case when jsonb_typeof(v_sline -> 'actualKg') = 'number' then (v_sline ->> 'actualKg')::numeric else 0 end;
    continue when v_kg <= 0;
    select * into v_lot from public.rf_material_lots l where l.is_test = (select private.bom_test_mode()) and l.lot_no = (v_sline ->> 'lotNo');
    if not found then raise exception 'RF_INVALID_REQUISITION'; end if;
    if v_lot.qty_kg + v_lot.rb_kg + private.rf_lot_in_transit(v_lot.lot_no) + v_kg > v_lot.initial_kg + 0.000001 then
      raise exception 'RF_INVALID_REQUISITION';
    end if;
    if v_old.source_store = 'RB' then
      update public.rf_material_lots set rb_kg = trim_scale(v_lot.rb_kg + v_kg), updated_at = now() where id = v_lot.id;
    else
      update public.rf_material_lots set qty_kg = trim_scale(v_lot.qty_kg + v_kg), updated_at = now() where id = v_lot.id;
    end if;
  end loop;
  update public.rf_requisitions set
    status = 'cancelled', cancelled_at = now(), cancelled_by = p_actor.id, cancel_reason = v_reason, updated_at = now()
  where id = v_old.id;
  return jsonb_build_object('rodLots', 0,
    'audit', jsonb_build_object('kind', 'cancelRequisition', 'record', v_no, 'reason', v_reason, 'changes', '{}'::jsonb));
end;
$$;
revoke all on function private.rf_cancel_requisition(public.employees, text, jsonb, bigint, bigint) from public, anon, authenticated;

-- 14. ชุดเรคอร์ด ---------------------------------------------------------------------------------------------------------------
-- private.rf_records(bigint) จาก 20261220010000_st_rb_chemical_store.sql
--   (+ lots / transfers: corrections เสมอ ([] เมื่อไม่เคยแก้) · lots / transfers / requisitions: cancelled {at, by, reason} เมื่อยกเลิก · นอกนั้นเหมือนเดิม)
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
      from public.rf_chem_docs c where c.is_test = (select private.bom_test_mode()) and c.changed_version > p_since), '[]'::jsonb))
$$;
revoke all on function private.rf_records(bigint) from public, anon, authenticated;

-- 15. ข้อมูลต้นทุนสูตร: ล็อตผสมที่ยกเลิกไม่นับ ------------------------------------------------------------------------------------------
-- public.app_rf_cost_data() จาก 20270109010000_cost_rb_formula_prices.sql (+ ไม่ส่งล็อตผสมที่หัวหน้า RB ยกเลิก · นอกนั้นเหมือนเดิม)
create or replace function public.app_rf_cost_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_test boolean;
begin
  perform private.lab_only_block();
  v_actor := private.rf_actor();
  if not private.rf_cost_viewer(v_actor) then raise exception 'RF_FORBIDDEN'; end if;
  v_test := private.bom_test_mode();
  return jsonb_build_object(
    'prices', private.rf_price_rows(),
    'materials', coalesce((
      select jsonb_agg(jsonb_build_object('code', m.code, 'name', m.name, 'category', m.category) order by m.code collate "C")
      from public.rf_materials m where m.is_test = v_test), '[]'::jsonb),
    'recipes', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', r.recipe_code, 'revision', r.revision, 'status', r.status, 'productCode', r.product_code, 'batchKg', r.batch_kg, 'items', r.items)
        order by r.recipe_code collate "C", r.revision)
      from public.rf_recipes r where r.is_test = v_test), '[]'::jsonb),
    'lots', coalesce((
      select jsonb_agg(x.lot order by x.created_at desc, x.lot_no collate "C")
      from (
        select l.created_at, l.lot_no, jsonb_build_object(
            'lotNo', l.lot_no, 'orderId', l.order_no, 'recipeId', l.recipe_code,
            'recipeRevision', (
              select q.recipe_revision from public.rf_requisitions q
              where q.is_test = v_test and q.req_no in (select s ->> 'id' from jsonb_array_elements(l.sources) s where s ->> 'type' = 'requisition')
              order by q.req_no collate "C" limit 1),
            'batches', (
              select sum(q.batches) from public.rf_requisitions q
              where q.is_test = v_test and q.req_no in (select s ->> 'id' from jsonb_array_elements(l.sources) s where s ->> 'type' = 'requisition')),
            'createdAt', private.bom_ms(l.created_at),
            'requisitions', coalesce((
              select jsonb_agg(jsonb_build_object(
                  'id', q.req_no, 'issuedAt', private.bom_ms(q.issued_at),
                  'lines', coalesce((
                    select jsonb_agg(jsonb_build_object(
                        'materialCode', t.e -> 'materialCode', 'stage', t.e -> 'stage', 'targetKg', t.e -> 'targetKg',
                        'actualKg', t.e -> 'actualKg', 'weighedAt', t.e -> 'weighedAt') order by t.ord)
                    from jsonb_array_elements(q.lines) with ordinality as t(e, ord)), '[]'::jsonb))
                order by q.req_no collate "C")
              from public.rf_requisitions q
              where q.is_test = v_test and q.req_no in (select s ->> 'id' from jsonb_array_elements(l.sources) s where s ->> 'type' = 'requisition')), '[]'::jsonb)) as lot
        from public.rf_lots l
        where l.is_test = v_test and l.stage = 'mixing' and l.cancelled_at is null
        order by l.created_at desc, l.lot_no collate "C"
        limit 200) x), '[]'::jsonb));
end;
$$;
revoke all on function public.app_rf_cost_data() from public, anon;
grant execute on function public.app_rf_cost_data() to authenticated;

-- 16. RPC บันทึกของ RubberFlow ---------------------------------------------------------------------------------------------------
-- public.app_rf_save(jsonb, bigint, text, jsonb, text) จาก 20261220010000_st_rb_chemical_store.sql
--   (+ ห้าคำสั่งแก้ไข / ยกเลิก: ด่านหัวหน้า RB ก่อนตัวเขียนทุกตัว · ชุดที่ส่งได้ · เครื่องหมาย (private.rf_check_markers) · ตัวเขียนของตัวเอง
--    แทนตัวเขียนทั้งหมด (สำเนาชุดอื่นไม่ถูกส่งให้ตัวเขียนใด) · ล็อตยางเส้นยาวที่ตามนับใน rodLots ของ BOM · audit RF_SAVE + metadata.correction)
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
                                       'transfers', 'fgBoxes', 'qcRecords', 'ncrs', 'purchaseOrders', 'chemDocs'];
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
        perform private.rf_save_requisitions(v_actor.id, v_actor_name, v_planner or v_rb, p_action, coalesce(p_changes #> '{requisitions,upsert}', '[]'::jsonb), p_base_version, v_version);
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
     and not exists (select 1 from public.rf_chem_docs t where t.is_test = (select private.bom_test_mode()) and t.changed_version > v_version) then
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
          || (case when v_fix_audit is null then '{}'::jsonb else jsonb_build_object('correction', v_fix_audit) end));
  return private.rf_delta(p_base_version);
end;
$$;
revoke all on function public.app_rf_save(jsonb, bigint, text, jsonb, text) from public, anon;
grant execute on function public.app_rf_save(jsonb, bigint, text, jsonb, text) to authenticated;
