-- ============================================================================
-- RubberFlow (RB) โหมดทดสอบ: ไม่รับการบันทึกจากหน้าเว็บรุ่นก่อน 20270311010000 ที่ยังเปิดค้าง (docs/specs/rubberflow-standards.md หัวข้อ 9)
--
-- ทำไม
--   20270311010000 ยังรับแถวที่ไม่มีคีย์ใหม่ เพื่อให้หน้าเว็บเดิมใช้ได้ระหว่าง apply กับ merge · ช่วงนั้นจบแล้ว (merge 2026-12-25)
--   ที่เหลือคือช่องว่าง: หน้าที่เปิดค้างเริ่มชุดผสมโดยไม่ผ่านค่าสูงสุดของขั้น 2 และการยืนยันสี และบันทึกการฉีดโดยไม่ยืนยันเคมีขั้นที่ 3
--
-- กติกา (เปลี่ยนสองข้อ นอกนั้นคงเดิมทุกข้อ)
--   ชุดผสมใหม่ที่ไม่มีคีย์ params.std = RF_INVALID_LOT · std null = ผู้บันทึกเห็นว่าไม่มีใบ ยังใช้สูตรได้ (มีใบใช้งานแต่ส่ง null = ถูกปฏิเสธอยู่แล้วที่ private.rf_lot_std)
--   ล็อตฉีดใหม่ที่ไม่มีคีย์ params.step3 = RF_INVALID_LOT · step3 null = ไม่ถึงคราวขั้นที่ 3 ยังใช้ได้ (ถึงคราวแต่ส่ง null = ถูกปฏิเสธอยู่แล้ว)
--   ไม่กระทบ: ชุดผสมที่เริ่มแล้ว (ไม่มี std ที่เก็บไว้ = ใช้สูตรจนจบ · private.rf_add_step) การแก้ไขและยกเลิกของหัวหน้า RB (private.rf_correct_lot) การอบ ตกแต่ง และการอ่าน
--   หัวดาย / แม่พิมพ์ / สายอบที่ส่งมายังรับและยังนับรอบ: ไม่ได้ข้ามการตรวจข้อใด (การฉีดจากหน้ารุ่นก่อนถูกปฏิเสธด้วย step3 อยู่แล้ว · การอบเทียบใบด้วยกติกาเดียวกันทุกหน้า)
--   สิทธิ์ไม่เปลี่ยน · ไม่แตะข้อมูลเดิม ไม่มี backfill
--
-- นิยามที่ replace (ลายเซ็นเดิม คง owner / grant เดิม · เริ่มจากนิยามล่าสุดบน main bfba5c4e
--   · md5 ของ pg_get_functiondef ก่อนแก้ วัดบนฐาน local ที่ apply migration ครบถึง 20270311010000 ขึ้นบรรทัดแบบ LF):
--   - private.rf_save_lots(public.employees, text, boolean, boolean, text, jsonb, bigint, bigint)  จาก 20270311010000  14a748e0567e0f5aa09620a2d010c86a
--   ตรวจหลัง apply (วัดแบบเดียวกัน): md5 = e4cb90f13ad093ffa151457b989f7c41 · proacl = {postgres=X/postgres}
--
-- ลำดับ deploy (AGENTS.md "Deployment order"): หน้าเว็บบน main ตั้งแต่ bfba5c4e ส่งคีย์ทั้งสองทุกครั้ง จึง apply ก่อนหรือหลัง merge ก็ได้
--   ต้องได้รับอนุมัติจากผู้ใช้สำหรับไฟล์นี้ก่อน apply · เทียบ md5 ข้างบนกับ production แล้ว apply "ไฟล์ที่อยู่บน branch" ตรง ๆ
--   หน้าที่เปิดค้างจากก่อน bfba5c4e แสดงข้อความเดิมของรุ่นนั้น ("ข้อมูลล็อตผลิตไม่ถูกต้อง") เพราะข้อความอยู่ในหน้าเว็บ · ปุ่ม "มีระบบเวอร์ชันใหม่" ของหน้านั้นพาไปโหลดหน้าใหม่
--
-- Rollback: create or replace ฟังก์ชันข้างบนด้วยนิยามต้นทาง (20270311010000) · ข้อมูลที่บันทึกระหว่างนั้นใช้ได้ทั้งสองนิยาม
-- ============================================================================

-- 0. ตรวจฐานที่ migration นี้ต่อยอด ---------------------------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('private.rf_step3_due(text,boolean)') is null
     or to_regprocedure('private.rf_mix_spec(jsonb,text,public.rf_recipes)') is null then
    raise exception 'ไม่พบ private.rf_step3_due / rf_mix_spec กรุณา apply 20270311010000_rf_flow_standard.sql ก่อน';
  end if;
end;
$$;

-- 1. ล็อตของสถานี ---------------------------------------------------------------------------------------------------------------------
-- private.rf_save_lots(...) จาก 20270311010000 (ชุดผสมใหม่ต้องมีคีย์ std · ล็อตฉีดใหม่ต้องมีคีย์ step3 · นอกนั้นคงเดิม)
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
  v_used jsonb;
  v_std jsonb;
  v_two boolean;
  v_step jsonb;
  v_auto jsonb;
  v_due boolean;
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
    v_mold := null;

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
      -- ใบมาตรฐานก่อน (20270311010000): ชุดใหม่เก็บใบของใบสั่งผลิตเป็นกติกาของล็อตจนจบ (params.std · null = ไม่มีใบ ใช้สูตร)
      --   ไม่มีคีย์ std (20270312010000) = หน้าเว็บรุ่นก่อนที่เปิดค้าง ไม่รับ · หลายสี = ต้องเลือก จำไว้ที่ rf_orders.std_color (private.rf_lot_std)
      if not (v_params ? 'std') then raise exception 'RF_INVALID_LOT'; end if;
      select * into v_ord from public.rf_orders o where o.is_test = (select private.bom_test_mode()) and o.wo_no = v_order_no;
      v_std := private.rf_lot_std(v_ord, v_params -> 'std', 'mixing', p_base, p_cur);
      if v_std is not null then
        select v_std || jsonb_build_object('spec', private.rf_mix_spec(s.content, s.color, v_rec)) into v_std
        from public.rf_standards s where s.is_test = (select private.bom_test_mode()) and s.std_no = v_std ->> 'id';
      end if;
      v_step := jsonb_build_object('std', v_std);
      v_vals := private.rf_mix_steps(v_step, v_params, v_req, v_rec, v_good, v_scrap, p_actor_name, v_machine, v_shift);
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
      -- ใบที่ยางนี้ใช้มาแล้ว (20270311010000 · ฉีด = ชุดผสม · อบ = ล็อตฉีด): ใช้สีเดิม = ไม่ทับสีที่ล็อตอื่นแก้ไว้กับใบสั่งผลิต
      select l.params -> 'std' into v_used from public.rf_lots l
      where l.is_test = (select private.bom_test_mode()) and l.lot_no = coalesce(v_slot.lot_no, v_tr.lot_no);

      if v_stage = 'extrusion' then
        -- หัวดายไม่ถามแล้ว (20270311010000): ไม่ส่ง = ไม่นับรอบ · หน้าเว็บรุ่นก่อนยังส่งมา = ต้องมีจริงและยังนับ
        v_mold_id := nullif(private.bom_text(v_row, 'dieId', 60, 0, 'RF_INVALID_LOT'), '');
        if v_mold_id is not null then
          select * into v_mold from public.rf_molds m where m.is_test = (select private.bom_test_mode()) and m.mold_no = v_mold_id for update;
          if not found then raise exception 'RF_INVALID_LOT'; end if;
        end if;
        -- rework ไม่เกิน 10% · รอบเครื่องและขนาดยางดิบตามใบมาตรฐาน (20270310010000 · ไม่มีใบ = ไม่บังคับ ไม่กัก): private.rf_lot_values
        v_std := private.rf_lot_std(v_ord, v_params -> 'std', 'extrusion', p_base, p_cur, v_used);
        v_vals := private.rf_lot_values('extrusion', v_params || jsonb_build_object('std', v_std), v_good, v_scrap, v_use, v_req, v_ord, false);
        v_reasons := v_vals -> 'reasons';
        v_out := v_vals -> 'params';
        v_machine := coalesce(nullif(v_machine, ''), 'เครื่องฉีด');
        -- ขั้นที่ 3 บันทึกพร้อมการฉีด (20270311010000): ถึงคราว = ต้องยืนยัน · ไม่ถึงคราว = null · ไม่มีคีย์ step3 (20270312010000) = หน้าเว็บรุ่นก่อนที่เปิดค้าง ไม่รับ
        if not (v_params ? 'step3') then raise exception 'RF_INVALID_LOT'; end if;
        v_due := coalesce(private.rf_step3_due(coalesce(v_slot.lot_no, v_tr.lot_no), (v_std -> 'spec') ? 'step3'), false);
        if not v_due and jsonb_typeof(v_params -> 'step3') <> 'null' then raise exception 'RF_INVALID_LOT'; end if;
        v_out := v_out || jsonb_build_object('step3', case when v_due then private.rf_step3_values(v_params -> 'step3', v_std #> '{spec,step3}') end);
      elsif v_stage = 'curing' then
        -- แม่พิมพ์ / สายอบไม่ถามแล้ว (20270311010000): เหมือนหัวดาย
        v_mold_id := nullif(private.bom_text(v_row, 'moldId', 60, 0, 'RF_INVALID_LOT'), '');
        if v_mold_id is not null then
          select * into v_mold from public.rf_molds m where m.is_test = (select private.bom_test_mode()) and m.mold_no = v_mold_id for update;
          if not found then raise exception 'RF_INVALID_LOT'; end if;
        end if;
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
        v_std := private.rf_lot_std(v_ord, v_step -> 'std', 'oven', p_base, p_cur, v_used);
        v_done := not (v_params ? 'steps');
        if v_std is not null then
          select s.content ? 'hcm' into v_two from public.rf_standards s where s.is_test = (select private.bom_test_mode()) and s.std_no = v_std ->> 'id';
          if v_step ->> 'method' <> 'oven' or v_done = v_two then raise exception 'RF_INVALID_LOT'; end if;
        end if;
        v_step := v_step || jsonb_build_object('std', v_std);
        if not v_done and (v_good > 0 or v_scrap > 0) then raise exception 'RF_INVALID_LOT'; end if;
        v_vals := private.rf_lot_values('curing', case when v_done then v_step else jsonb_build_object('steps', jsonb_build_array((v_step - 'moldId') || (case when v_mold_id is null then '{}'::jsonb else jsonb_build_object('moldId', v_mold_id) end))) end,
                                        case when v_done then v_good end, v_scrap, v_use, v_req, v_ord, false);
        v_reasons := v_vals -> 'reasons';
        v_out := v_vals -> 'params';
        v_auto := private.rf_auto_keys(v_step -> 'auto', case when v_done then v_out else v_out #> '{steps,0}' end,
          (select jsonb_object_agg(e.key, e.value -> 'target') from jsonb_each(coalesce(v_std -> 'spec', '{}'::jsonb)) e), array['temp', 'time']);
        v_auto := case when v_auto is null then '{}'::jsonb else jsonb_build_object('auto', v_auto) end;
        v_out := case when v_done then v_out || v_auto
          else jsonb_set(v_out, '{steps,0}', (v_out #> '{steps,0}') || jsonb_build_object('at', private.bom_ms(now()), 'by', p_actor_name, 'shift', v_shift) || v_auto) end;
        v_machine := coalesce(v_mold.name, case v_step ->> 'method' when 'oven' then 'ตู้อบ' else 'HCM' end);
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
