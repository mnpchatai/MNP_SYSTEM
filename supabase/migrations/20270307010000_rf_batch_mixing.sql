-- ============================================================================
-- RubberFlow (RB) โหมดทดสอบ: ผสมยางตามจริง หนึ่งบันทึกการผสมต่อหนึ่งชุดผสม (rf-mixing-contract 2026-12-24)
--
-- ทำไม (เจ้าของโรงงาน "เฉพาะผสมยาง"): หน้างานผสมทีละชุด แต่ระบบให้บันทึกครั้งเดียวทั้งใบเบิก และบันทึกได้แค่ผสมขั้น 1-2
--   1) ล็อตผสมใหม่หนึ่งล็อต = หนึ่งชุดของใบเบิก (params.batchNo · batches = 1) · ใบเบิกคง issued จนครบทุกชุดจึง consumed
--   2) ส่วนของการผสม: 0 = เตรียมวัตถุดิบ (เวลา) · 1-3 = ผสมขั้น 1-3 · สูตรกำหนดค่ามาตรฐาน 2-4 แถว (1, 2 บังคับ · 0, 3 ไม่บังคับ)
--      ส่วนที่สูตรมีค่ามาตรฐานต้องบันทึก ที่ไม่มีบันทึกหรือไม่ก็ได้ · กักอัตโนมัติเมื่อ Dump temp ของขั้นที่มีค่ามาตรฐานหลุดค่าเผื่อ
--   3) เคมีของ WO ที่ยกเลิก: ใบที่ผสมไปแล้วบางชุดรับคืนได้เฉพาะส่วนของชุดที่ยังไม่ผสม
--   4) เคมีของ WO ที่ปิดแล้ว (completed) ทั้งที่ยังมีชุดไม่ได้ผสม: ใบของคลัง RB คืนเข้าคลัง RB ได้แบบเดียวกัน (เจ้าของโรงงาน 2026-12-24 "ให้คืนเข้าคลัง RB ได้")
--   ล็อตผสมเดิม (ไม่มี batchNo · สองขั้น · ทั้งใบเบิก) อ่านและแก้ไขได้เหมือนเดิม ไม่ถูกเขียนใหม่ · สูตรสองแถวเดิมใช้ต่อได้ ไม่ถูกเขียนใหม่
--   ยังเป็นโหมดทดสอบเท่านั้น: ไม่แตะ private.bom_real_open() REAL_STAFF_OPEN rf_actor() rf_reader() · ไม่มีตาราง คอลัมน์ RPC หรือคำสั่งใหม่
--
-- กติกา (คำสั่งและรหัสข้อผิดพลาดเดิมทั้งหมด)
--   recordMixing: batchNo จำนวนเต็ม 1..batches ที่ยังไม่มีล็อตผสมที่ใช้งานถืออยู่ ไม่ส่ง / ไม่ใช่ตัวเลข / เศษ = RF_INVALID_LOT
--     นอกช่วง / ชุดถูกบันทึกแล้ว = RF_INVALID_LOT หรือ RF_STALE เมื่อใบเบิกเปลี่ยนหลังเวอร์ชันฐาน · ยอดดี + เศษ ไม่เกินยอดจ่ายจริงต่อชุด + 0.5 kg
--     เวลาบ่ม (ready_at) นับแยกรายล็อต · ใบเบิกถูกประทับเวอร์ชันทุกครั้งที่บันทึก
--   correctLot: ล็อตรายชุดใช้กติกาตอนสร้าง (batchNo จากที่เก็บ) ส่วนไม่บังคับเพิ่ม / แก้ / ตัดออกได้ · changes stage<N>.<ช่อง> (null = เพิ่ม / ตัดออก)
--     ล็อตเดิม: สองขั้นและยอดทั้งใบเบิกเหมือนเดิม batchNo ที่ส่งมาถูกเมิน
--   cancelLot ของล็อตผสม: ใบเบิกกลับเป็น issued ไม่ว่ายกเลิกชุดไหน ว่างเฉพาะชุดนั้น · ใบเบิกที่คืนเคมีไปแล้ว = RF_INVALID_TRANSITION
--     (คืนได้ครั้งเดียวต่อใบ ถ้ายอมให้ยกเลิก เคมีของชุดนั้นจะหายจากยอดคลัง)
--   cancelRequisition: มีล็อตผสมที่ยังใช้งานของใบ = RF_USED_DOWNSTREAM lot:<ล็อตแรกตามเลข>
--   returnRequisition: WO ที่ cancelled (ทุกใบ) หรือ completed (เฉพาะใบของคลัง RB) · เพดานต่อบรรทัด = round(actualKg * (batches - ชุดที่ผสมแล้ว) / batches, 4) แทน actualKg (ยังไม่ผสมเลย = actualKg พอดี)
--   app_rf_cost_data: ล็อตรายชุด batches = 1 และ targetKg / actualKg ของบรรทัด = ยอดของใบ / จำนวนชุด (4 ตำแหน่ง)
--
-- ตาราง: rf_recipes_stages_check จาก stages ยาว 2 พอดี เป็น 2-4 (แถวเดิมไม่ถูกแตะ)
--
-- นิยามที่ replace (ลายเซ็นเดิม คง owner / grant เดิม · ทุกตัวเริ่มจากนิยามล่าสุดบน main 71edb054):
--   - private.rf_save_recipes(uuid, boolean, jsonb, bigint, bigint)  จาก 20270109010000_cost_rb_formula_prices.sql
--   - private.rf_lot_values(text, jsonb, numeric, numeric, numeric, public.rf_requisitions, public.rf_orders, boolean)  จาก 20270113010000_rf_corrections.sql
--   - private.rf_save_lots(public.employees, text, boolean, boolean, text, jsonb, bigint, bigint)  จาก 20270113010000_rf_corrections.sql
--   - private.rf_return_requisitions(public.employees, text, jsonb, bigint, bigint)  จาก 20270113010000_rf_corrections.sql
--   - private.rf_correct_lot(public.employees, text, text, jsonb, bigint, bigint)  จาก 20270113010000_rf_corrections.sql
--   - private.rf_cancel_requisition(public.employees, text, jsonb, bigint, bigint)  จาก 20270113010000_rf_corrections.sql
--   - public.app_rf_cost_data()  จาก 20270113010000_rf_corrections.sql
--   ใหม่ (security definer · search_path = '' · revoke all from public, anon, authenticated):
--     private.rf_mixing_lots(public.rf_requisitions)
--
-- ลำดับ deploy (AGENTS.md "Deployment order"): ไฟล์นี้ต้อง apply ที่ production (ด้วยการอนุมัติของผู้ใช้สำหรับไฟล์นี้) ก่อน merge Pilot ที่บันทึกรายชุด
--   ก่อน apply เทียบ md5(pg_get_functiondef(oid)) ของเจ็ดฟังก์ชันที่ replace กับนิยามในไฟล์ต้นทางที่ระบุ แล้ว apply "ไฟล์ที่อยู่บน branch" ตรง ๆ
--   Pilot ใหม่ + ฐานข้อมูลเก่า: บันทึกล็อตรายชุดถูกปฏิเสธ -> ห้าม merge ก่อน apply
--   Pilot เก่า + ฐานข้อมูลใหม่: บันทึกการผสมถูกปฏิเสธ (ไม่มี batchNo) จนกว่าจะโหลดหน้าใหม่หลัง merge (โหมดทดสอบเท่านั้น)
--
-- Rollback (ข้อมูลทดสอบเท่านั้น) ลำดับสำคัญ:
--   1) create or replace เจ็ดฟังก์ชันกลับด้วยนิยามต้นทางที่ระบุข้างบน (ลายเซ็นเดิม สิทธิ์เดิมคงอยู่) แล้ว drop function private.rf_mixing_lots(public.rf_requisitions)
--   2) ล็อตรายชุด (params ? 'batchNo') และใบเบิกที่ผสมไปบางชุดต้องลบหรือแก้สถานะเองก่อน: ฟังก์ชันเดิมถือว่าใบ issued ยังไม่ได้ผสมเลย
--      (ยกเลิกใบ / คืนเคมีได้เต็มยอด) และ app_rf_cost_data เดิมนับล็อตรายชุดเป็นทั้งใบ
--   3) สูตรที่มี 3-4 แถว (revision ใหม่) ต้องลบก่อนคืน check: alter table public.rf_recipes drop constraint rf_recipes_stages_check;
--      alter table public.rf_recipes add constraint rf_recipes_stages_check check (jsonb_typeof(stages) = 'array' and jsonb_array_length(stages) = 2);
-- ============================================================================

-- 1. ค่ามาตรฐานของสูตร 2-4 แถว ------------------------------------------------------------------------------------------------------
alter table public.rf_recipes drop constraint rf_recipes_stages_check;
alter table public.rf_recipes add constraint rf_recipes_stages_check check (jsonb_typeof(stages) = 'array' and jsonb_array_length(stages) between 2 and 4);

-- private.rf_save_recipes(uuid, boolean, jsonb, bigint, bigint) จาก 20270109010000_cost_rb_formula_prices.sql
--   (+ stages 2-4 แถว: ขั้น 1, 2 บังคับ · ขั้น 3 และขั้น 0 (เตรียมวัตถุดิบ เฉพาะ mixMin) ไม่บังคับ · นอกนั้นคงเดิมทุกบรรทัด)
create or replace function private.rf_save_recipes(p_actor uuid, p_head boolean, p_rows jsonb, p_base bigint, p_cur bigint)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_node jsonb;
  v_seen text[] := '{}';
  v_approving text[] := '{}';
  v_code text;
  v_rev numeric;
  v_pcode text;
  v_uom text;
  v_batch numeric;
  v_stages jsonb;
  v_el jsonb;
  v_i integer;
  v_mixer numeric;
  v_dump numeric;
  v_mix numeric;
  v_tol numeric;
  v_rest numeric;
  v_yield numeric;
  v_items jsonb;
  v_status text;
  v_old public.rf_recipes%rowtype;
  v_latest public.rf_recipes%rowtype;
  v_found boolean;
  v_has_latest boolean;
  v_same boolean;
  v_spec jsonb;
begin
  -- รหัสสูตรที่มีแถวกำลังจะเป็น approved ในคำสั่งนี้ (ใช้ยอมรับสำเนา superseded ของตัวเดิมที่ client ส่งมาด้วย)
  for v_row in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(v_row) <> 'object' then raise exception 'RF_INVALID_RECIPE'; end if;
    if private.bom_text(v_row, 'status', 20, 0, 'RF_INVALID_RECIPE') = 'approved' then
      v_approving := v_approving || private.bom_text(v_row, 'id', 60, 1, 'RF_INVALID_RECIPE');
    end if;
  end loop;

  for v_row in select value from jsonb_array_elements(p_rows) loop
    v_code := private.bom_text(v_row, 'id', 60, 1, 'RF_INVALID_RECIPE');
    if v_code !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$' then raise exception 'RF_INVALID_RECIPE'; end if;
    v_rev := private.bom_num(v_row -> 'revision', 'RF_INVALID_RECIPE', 1, 9999);
    if v_rev is null or v_rev <> trunc(v_rev) then raise exception 'RF_INVALID_RECIPE'; end if;
    if (v_code || '#' || v_rev::integer) = any (v_seen) then raise exception 'RF_INVALID_RECIPE'; end if;
    v_seen := v_seen || (v_code || '#' || v_rev::integer);
    v_pcode := private.bom_text(v_row, 'productCode', 60, 0, 'RF_INVALID_RECIPE');
    v_uom := coalesce(nullif(private.bom_text(v_row, 'uom', 20, 0, 'RF_INVALID_RECIPE'), ''), 'm');
    if not (v_uom = any (private.bom_uoms())) then raise exception 'RF_INVALID_RECIPE'; end if;
    v_batch := private.bom_num(v_row -> 'batchKg', 'RF_INVALID_RECIPE', 0, 1000000);
    v_tol := coalesce(private.bom_num(v_row -> 'dumpTol', 'RF_INVALID_RECIPE', 0, 100), 5);
    -- ค่ามาตรฐาน 2-4 แถว (20270307010000): ขั้น 1 และ 2 บังคับ · ขั้น 3 ไม่บังคับ (รูปเดียวกับ 1, 2) · ขั้น 0 = เตรียมวัตถุดิบ ไม่บังคับ เก็บเฉพาะ mixMin
    -- เก็บเรียงตามเลขขั้นให้เทียบกับที่เก็บได้ อุณหภูมิ 0-1000 °C เวลา > 0 ถึง 1440 นาที · เลขขั้นอื่น / ซ้ำ / แถวที่ไม่ใช่ object = RF_INVALID_RECIPE
    v_node := v_row -> 'stages';
    if v_node is null or jsonb_typeof(v_node) <> 'array' or jsonb_array_length(v_node) not between 2 and 4 then raise exception 'RF_INVALID_RECIPE'; end if;
    if exists (select 1 from jsonb_array_elements(v_node) as t(e) where jsonb_typeof(t.e) <> 'object' or coalesce(t.e ->> 'stage', '') not in ('0', '1', '2', '3'))
       or (select count(distinct t.e ->> 'stage') from jsonb_array_elements(v_node) as t(e)) <> jsonb_array_length(v_node) then
      raise exception 'RF_INVALID_RECIPE';
    end if;
    v_stages := '[]'::jsonb;
    for v_i in 0..3 loop
      select t.e into v_el from jsonb_array_elements(v_node) as t(e) where t.e ->> 'stage' = v_i::text;
      if not found then
        if v_i in (1, 2) then raise exception 'RF_INVALID_RECIPE'; end if;
        continue;
      end if;
      v_mix := private.bom_num(v_el -> 'mixMin', 'RF_INVALID_RECIPE', 0, 1440);
      if v_i = 0 then
        if v_mix is null or v_mix <= 0 then raise exception 'RF_INVALID_RECIPE'; end if;
        v_stages := v_stages || jsonb_build_array(jsonb_build_object('stage', v_i, 'mixMin', v_mix));
        continue;
      end if;
      v_mixer := private.bom_num(v_el -> 'mixerTemp', 'RF_INVALID_RECIPE', 0, 1000);
      v_dump := private.bom_num(v_el -> 'dumpTemp', 'RF_INVALID_RECIPE', 0, 1000);
      if v_mixer is null or v_dump is null or v_mix is null or v_mix <= 0 then raise exception 'RF_INVALID_RECIPE'; end if;
      v_stages := v_stages || jsonb_build_array(jsonb_build_object('stage', v_i, 'mixerTemp', v_mixer, 'dumpTemp', v_dump, 'mixMin', v_mix));
    end loop;
    v_rest := coalesce(private.bom_num(v_row -> 'restHours', 'RF_INVALID_RECIPE', 0, 1000), 4);
    v_yield := private.bom_num(v_row -> 'yieldPerKg', 'RF_INVALID_RECIPE', 0, 1000000000);
    if v_batch is null or v_batch <= 0 or v_yield is null or v_yield <= 0 then
      raise exception 'RF_INVALID_RECIPE';
    end if;
    v_status := private.bom_text(v_row, 'status', 20, 1, 'RF_INVALID_RECIPE');
    if v_status not in ('draft', 'approved', 'superseded') then raise exception 'RF_INVALID_RECIPE'; end if;
    -- สเปกมิติการฉีด (20261129010000): ไม่ส่ง / null = ไม่มีสเปก
    v_spec := private.rf_parse_extrusion_spec(v_row -> 'extrusionSpec');

    select * into v_old from public.rf_recipes r where r.is_test = (select private.bom_test_mode()) and r.recipe_code = v_code and r.revision = v_rev::integer;
    v_found := found;
    select * into v_latest from public.rf_recipes r where r.is_test = (select private.bom_test_mode()) and r.recipe_code = v_code order by r.revision desc limit 1;
    v_has_latest := found;
    v_node := case when v_found then v_old.items when v_has_latest then v_latest.items end;
    v_items := private.rf_parse_items(v_row -> 'items', v_node);
    -- สูตรแบบน้ำหนัก (20270109010000): น้ำหนักต่อชุดผสม = ผลรวมน้ำหนักทุกบรรทัด เซิร์ฟเวอร์คำนวณเอง ไม่ใช้ค่าที่ client ส่ง
    if private.rf_items_by_weight(v_items) then
      v_batch := (select trim_scale(sum((e ->> 'kg')::numeric)) from jsonb_array_elements(v_items) e);
    end if;

    if v_found then
      v_same := v_old.product_code = v_pcode and v_old.uom = v_uom
        and v_old.batch_kg = v_batch and v_old.stages = v_stages and v_old.dump_tol = v_tol
        and v_old.rest_hours = v_rest and v_old.yield_per_kg = v_yield and v_old.items = v_items
        and v_old.extrusion_spec is not distinct from v_spec;
      -- สำเนาที่ตรงกับแถวล่าสุดทุกช่อง ไม่เขียนอะไร (ไม่ต้องตรวจชน)
      if v_same and v_old.status = v_status then continue; end if;

      -- ชนก่อนสิทธิ์/กฎ revision เสมอ: แถวถูกคนอื่นแก้หลังเวอร์ชันฐาน = client ถือสำเนาเก่า
      if v_old.changed_version > p_base and v_old.changed_version <= p_cur then raise exception 'RF_STALE'; end if;

      if v_old.status = 'draft' then
        if v_status = 'draft' then
          update public.rf_recipes set
            product_code = v_pcode, uom = v_uom, batch_kg = v_batch, stages = v_stages,
            dump_tol = v_tol, rest_hours = v_rest, yield_per_kg = v_yield, items = v_items, extrusion_spec = v_spec, updated_at = now()
          where id = v_old.id;
        elsif v_status = 'approved' then
          -- อนุมัติ: หัว RB เท่านั้น และเนื้อหาต้องตรงกับที่เก็บ (แก้พร้อมอนุมัติในคำสั่งเดียวไม่ได้)
          if not p_head then raise exception 'RF_FORBIDDEN'; end if;
          if not v_same then raise exception 'RF_INVALID_TRANSITION'; end if;
          update public.rf_recipes set status = 'superseded', superseded_at = now(), updated_at = now()
          where is_test = (select private.bom_test_mode()) and recipe_code = v_code and status = 'approved' and id <> v_old.id;
          update public.rf_recipes set status = 'approved', approved_by = p_actor, approved_at = now(), updated_at = now()
          where id = v_old.id;
        else
          raise exception 'RF_INVALID_TRANSITION';
        end if;
      elsif v_old.status = 'approved' then
        if not v_same then raise exception 'RF_REVISION_IMMUTABLE'; end if;
        -- approved -> superseded เกิดเองตอนอนุมัติ revision ใหม่ ยอมรับสำเนา superseded ที่มาพร้อมการอนุมัตินั้น (ข้าม) อย่างอื่นไม่ได้
        if v_status = 'superseded' and v_code = any (v_approving) then continue; end if;
        raise exception 'RF_INVALID_TRANSITION';
      else
        -- superseded เป็นสถานะสุดท้าย
        raise exception 'RF_REVISION_IMMUTABLE';
      end if;
      continue;
    end if;

    -- ระเบียนใหม่: เริ่มเป็นร่างเสมอ
    if v_status <> 'draft' then raise exception 'RF_INVALID_TRANSITION'; end if;
    if not v_has_latest then
      -- สูตรใหม่ทั้งรหัส: รหัสที่ต่างจากของเดิมแค่ตัวพิมพ์ = ซ้ำ · revision แรกต้องเป็น 1
      if exists (select 1 from public.rf_recipes r where r.is_test = (select private.bom_test_mode()) and upper(r.recipe_code) = upper(v_code)) then
        raise exception 'RF_CONFLICT';
      end if;
      if v_rev <> 1 then raise exception 'RF_REVISION_ORDER'; end if;
    else
      if v_rev::integer <> v_latest.revision + 1 then
        -- มีคนแก้สูตรนี้หลังเวอร์ชันฐาน = ถือสำเนาเก่า (ตามทันแล้วทำใหม่) ไม่เช่นนั้นข้ามลำดับเอง
        if exists (select 1 from public.rf_recipes r where r.is_test = (select private.bom_test_mode()) and r.recipe_code = v_code
                   and r.changed_version > p_base and r.changed_version <= p_cur) then
          raise exception 'RF_STALE';
        end if;
        raise exception 'RF_REVISION_ORDER';
      end if;
      -- มีร่างค้างอยู่แล้ว: ให้แก้ร่างนั้น ไม่เปิดร่างที่สอง
      if v_latest.status = 'draft' then raise exception 'RF_INVALID_TRANSITION'; end if;
    end if;
    insert into public.rf_recipes (
      is_test, recipe_code, revision, product_code, uom, batch_kg, stages, dump_tol, rest_hours,
      yield_per_kg, items, status, created_by, extrusion_spec)
    values ((select private.bom_test_mode()), v_code, v_rev::integer, v_pcode, v_uom, v_batch, v_stages, v_tol, v_rest,
            v_yield, v_items, 'draft', p_actor, v_spec);
  end loop;
  return cardinality(v_seen);
end;
$$;
revoke all on function private.rf_save_recipes(uuid, boolean, jsonb, bigint, bigint) from public, anon, authenticated;

-- 2. ล็อตผสมที่ยังใช้งานของใบเบิก (ใช้ร่วมกันตอนบันทึก ยกเลิกใบเบิก และรับเคมีคืน) ----------------------------------------------------------
create function private.rf_mixing_lots(p_req public.rf_requisitions)
returns setof public.rf_lots
language sql
stable
security definer
set search_path = ''
as $$
  select l.* from public.rf_lots l
  where l.is_test = p_req.is_test and l.order_no = p_req.order_no and l.stage = 'mixing' and l.cancelled_at is null
    and l.sources @> jsonb_build_array(jsonb_build_object('type', 'requisition', 'id', p_req.req_no))
$$;
revoke all on function private.rf_mixing_lots(public.rf_requisitions) from public, anon, authenticated;

-- 3. ค่าที่วัดและการตรวจรายสถานีของล็อต (ใช้ร่วมกันตอนสร้าง rf_save_lots และตอนแก้ rf_correct_lot) ----------------------------------------
-- private.rf_lot_values(...) จาก 20270113010000_rf_corrections.sql (+ เฉพาะส่วน mixing: ล็อตรายชุด ส่วน 0-3 และยอดต่อชุด · สถานีอื่นคงเดิม)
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
begin
  if p_params is null or jsonb_typeof(p_params) <> 'object' then raise exception 'RF_INVALID_LOT'; end if;
  if p_stage = 'mixing' then
    select * into v_rec from public.rf_recipes r
    where r.is_test = (select private.bom_test_mode()) and r.recipe_code = p_req.recipe_code and r.revision = p_req.recipe_revision;
    -- ล็อตรายชุด (params มี batchNo · 20270307010000): ส่วน 0 (เตรียมวัตถุดิบ) และ 1-3 · ส่วนที่สูตรมีค่ามาตรฐานบังคับ ที่ไม่มีไม่บังคับ (ไม่ส่ง = ไม่ได้ทำ)
    -- ล็อตเดิมทั้งใบเบิก (ไม่มี batchNo): สองขั้นพอดีเหมือนเดิม · ผู้เรียกเป็นผู้ตรวจ batchNo (สร้าง = rf_save_lots · แก้ = ใช้ค่าที่เก็บ)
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
        if v_i in (1, 2) or v_std is not null then raise exception 'RF_INVALID_LOT'; end if;
        continue;
      end if;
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
-- private.rf_save_lots(public.employees, text, boolean, boolean, text, jsonb, bigint, bigint) จาก 20270113010000_rf_corrections.sql
--   (+ เฉพาะล็อตผสม: ตรวจ batchNo ก่อน rf_lot_values และใบเบิก consumed เมื่อครบทุกชุด · นอกนั้นคงเดิมทุกบรรทัด)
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
  v_bno numeric;
  v_full boolean;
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
      -- ล็อตผสมใหม่ = หนึ่งชุด (20270307010000): batchNo จำนวนเต็ม 1..batches ของใบ ที่ยังไม่มีล็อตผสมที่ใช้งานถืออยู่ (ล็อตเดิมทั้งใบถือทุกชุด)
      -- ล็อตที่ insert ก่อนหน้าในคำสั่งเดียวกันถูกนับด้วย · ใบถูกแก้หลังเวอร์ชันฐาน = RF_STALE
      if jsonb_typeof(v_params -> 'batchNo') is distinct from 'number' then raise exception 'RF_INVALID_LOT'; end if;
      v_bno := (v_params ->> 'batchNo')::numeric;
      if v_bno <> trunc(v_bno) then raise exception 'RF_INVALID_LOT'; end if;
      if v_bno < 1 or v_bno > v_req.batches
         or exists (select 1 from private.rf_mixing_lots(v_req) l where not (l.params ? 'batchNo') or (l.params ->> 'batchNo')::numeric = v_bno) then
        perform private.rf_fail(v_req.changed_version, p_base, p_cur, 'RF_INVALID_LOT');
      end if;
      -- ค่าที่วัดของแต่ละส่วน เหตุผลกัก Dump temp และยอดไม่เกินที่จ่ายจริงต่อชุด + 0.5 kg: private.rf_lot_values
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
      -- ใบเบิกถูกประทับเวอร์ชันทุกครั้ง · ผสมครบทุกชุดจึง consumed (consumed_by_lot = ล็อตที่ครบ) ไม่ครบคง issued (20270307010000)
      v_full := (select count(*) from private.rf_mixing_lots(v_req)) >= v_req.batches;
      update public.rf_requisitions set
        status = case when v_full then 'consumed' else status end,
        consumed_by_lot = case when v_full then v_no end,
        updated_at = now()
      where id = v_req.id;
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

-- 5. แก้ไข / ยกเลิกล็อต ------------------------------------------------------------------------------------------------------------
-- private.rf_correct_lot(public.employees, text, text, jsonb, bigint, bigint) จาก 20270113010000_rf_corrections.sql
--   (+ batchNo จากที่เก็บ · changes ของการผสมครอบส่วน 0-3 · ยกเลิกล็อตผสมชุดไหนใบเบิกก็กลับเป็น issued
--    · ใบเบิกคืนเคมีไปแล้วยกเลิกล็อตผสมไม่ได้ · นอกนั้นคงเดิม)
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
  -- ชุดผสมที่แก้ไม่ได้ (20270307010000): ใช้ batchNo ที่เก็บของล็อตเท่านั้น · ล็อตเดิมทั้งใบเบิกไม่มี batchNo ที่ client ส่งมาถูกตัดทิ้ง
  if v_old.stage = 'mixing' then
    v_params := (v_params - 'batchNo')
      || (case when v_old.params ? 'batchNo' then jsonb_build_object('batchNo', v_old.params -> 'batchNo') else '{}'::jsonb end);
  end if;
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

-- 6. ยกเลิกใบเบิก ----------------------------------------------------------------------------------------------------------------
-- private.rf_cancel_requisition(public.employees, text, jsonb, bigint, bigint) จาก 20270113010000_rf_corrections.sql
--   (+ มีล็อตผสมที่ยังใช้งาน = RF_USED_DOWNSTREAM ไม่ว่าใบสถานะใด · นอกนั้นคงเดิม)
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
  v_dname text;
begin
  v_no := private.bom_text(p_row, 'id', 60, 1, 'RF_INVALID_CORRECTION');
  select * into v_old from public.rf_requisitions q where q.is_test = (select private.bom_test_mode()) and q.req_no = v_no for update;
  if not found then raise exception 'RF_INVALID_CORRECTION'; end if;
  if private.rf_created_differs(p_row, array['createdAt'], v_old.created_at) then
    perform private.rf_fail(v_old.changed_version, p_base, p_cur, 'RF_CONFLICT');
  end if;
  if v_old.changed_version > p_base and v_old.changed_version <= p_cur then raise exception 'RF_STALE'; end if;
  -- มีล็อตผสมที่ยังใช้งาน (ผสมไปบางชุดก็นับ ใบยังเป็น issued) = ต้องยกเลิกล็อตก่อน บอกล็อตแรกตามเลขล็อต (20270307010000)
  select l.lot_no into v_dname from private.rf_mixing_lots(v_old) l order by l.lot_no collate "C" limit 1;
  if v_dname is not null then raise exception 'RF_USED_DOWNSTREAM lot:%', v_dname; end if;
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

-- 7. รับเคมีคืนของใบเบิกของ WO ที่ยกเลิก ---------------------------------------------------------------------------------------------
-- private.rf_return_requisitions(public.employees, text, jsonb, bigint, bigint) จาก 20270113010000_rf_corrections.sql
--   (+ เพดานรับคืนเฉพาะส่วนของชุดที่ยังไม่ผสม · ใบของคลัง RB คืนได้เมื่อ WO ปิดแล้วด้วย · นอกนั้นคงเดิม)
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
  v_mixed bigint;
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

    -- ใบที่หักสต็อกแล้ว (issued · weighing ที่จ่ายไปบางบรรทัด) และยังไม่เคยรับคืน ของ WO ที่ยกเลิกแล้ว
    -- หรือ WO ที่ปิดแล้ว (completed: ผสมต่อไม่ได้อีก) เฉพาะใบของคลัง RB (20270307010000) · consumed (ผสมครบแล้ว) คืนไม่ได้
    select o.status into v_wo_status from public.rf_orders o where o.is_test = (select private.bom_test_mode()) and o.wo_no = v_old.order_no;
    if v_old.status not in ('issued', 'weighing')
       or not (coalesce(v_wo_status = 'cancelled', false) or coalesce(v_wo_status = 'completed' and v_old.source_store = 'RB', false))
       or exists (select 1 from jsonb_array_elements(v_old.lines) e where e ? 'returnedAt') then
      raise exception 'RF_INVALID_TRANSITION';
    end if;

    if jsonb_array_length(v_clines) <> v_n then raise exception 'RF_INVALID_REQUISITION'; end if;
    v_note := private.bom_text(v_row, 'returnNote', 300, 0, 'RF_INVALID_REQUISITION');
    -- ชุดที่ผสมแล้ว (ล็อตผสมที่ยังใช้งาน) เคมีอยู่ในยางแล้ว คืนได้เฉพาะส่วนของชุดที่ยังไม่ผสม (20270307010000)
    v_mixed := (select count(*) from private.rf_mixing_lots(v_old));
    v_kgs := '{}';
    v_short := false;
    for v_i in 0 .. v_n - 1 loop
      v_cline := v_clines -> v_i;
      v_sline := v_old.lines -> v_i;
      if jsonb_typeof(v_cline) <> 'object' then raise exception 'RF_INVALID_REQUISITION'; end if;
      -- ที่จ่ายไปจริงของบรรทัด (บรรทัดของใบเก่าที่ยังไม่ชั่ง = 0 ไม่มีอะไรให้คืน)
      v_act := case when jsonb_typeof(v_sline -> 'actualKg') = 'number' then (v_sline ->> 'actualKg')::numeric else 0 end;
      -- เพดานรับคืน (และเกณฑ์ต้องมีหมายเหตุ): ยอดจ่ายจริง × ชุดที่ยังไม่ผสม / ชุดทั้งหมด ปัด 4 ตำแหน่ง · ยังไม่ผสมเลย = ยอดจ่ายจริงพอดี (ไม่ปัด)
      if v_mixed > 0 then v_act := round(v_act * (v_old.batches - v_mixed) / v_old.batches, 4); end if;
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

-- 8. ข้อมูลต้นทุนสูตร -------------------------------------------------------------------------------------------------------------
-- public.app_rf_cost_data() จาก 20270113010000_rf_corrections.sql (+ ล็อตรายชุด: batches 1 และยอดบรรทัดต่อชุด · นอกนั้นคงเดิม)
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
            'batches', case when l.params ? 'batchNo' then 1 else (
              select sum(q.batches) from public.rf_requisitions q
              where q.is_test = v_test and q.req_no in (select s ->> 'id' from jsonb_array_elements(l.sources) s where s ->> 'type' = 'requisition')) end,
            'createdAt', private.bom_ms(l.created_at),
            'requisitions', coalesce((
              select jsonb_agg(jsonb_build_object(
                  'id', q.req_no, 'issuedAt', private.bom_ms(q.issued_at),
                  'lines', coalesce((
                    select jsonb_agg(jsonb_build_object(
                        'materialCode', t.e -> 'materialCode', 'stage', t.e -> 'stage',
                        -- ล็อตรายชุด (20270307010000): ยอดของบรรทัด / จำนวนชุดของใบ (null คง null)
                        'targetKg', case when l.params ? 'batchNo' and jsonb_typeof(t.e -> 'targetKg') = 'number'
                          then to_jsonb(trim_scale(round((t.e ->> 'targetKg')::numeric / q.batches, 4))) else t.e -> 'targetKg' end,
                        'actualKg', case when l.params ? 'batchNo' and jsonb_typeof(t.e -> 'actualKg') = 'number'
                          then to_jsonb(trim_scale(round((t.e ->> 'actualKg')::numeric / q.batches, 4))) else t.e -> 'actualKg' end,
                        'weighedAt', t.e -> 'weighedAt') order by t.ord)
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
