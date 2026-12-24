-- ============================================================================
-- RubberFlow (RB) โหมดทดสอบ: หน้างาน RB บันทึกทีละขั้น (docs/specs/rubberflow-floor.md เจ้าของยืนยัน 2026-12-24)
--
-- ทำไม
--   1) งานผสมของ JBP-07 กระจายสองวัน (ตาก 4 ชม. หลังขั้น 1 และหลังขั้น 2 · ขั้น 3 ฉีดทันที) แต่ระบบให้กรอกทุกขั้นพร้อมกันและมีเวลาตากค่าเดียว
--   2) ยางบางรหัสออกจาก Oven แล้วเข้า HCM ทันที แต่การอบหนึ่งครั้งเลือกได้วิธีเดียว
--   3) ทุกช่วงระหว่างสถานีของแผนกเดียวกันต้องสร้างและรับใบส่งมอบ
--   ยังเป็นโหมดทดสอบเท่านั้น: ไม่แตะ private.bom_real_open() REAL_STAFF_OPEN rf_actor() rf_reader() · ไม่เขียนข้อมูลเดิมใหม่ ไม่มี backfill
--
-- กติกา
--   สูตร: rf_recipes.stages[].restHours (0-1000) มีทุกขั้นหรือไม่มีเลย · มี = rest_hours ของสูตรคือค่าของขั้นสุดท้าย · ไม่มี (สูตรเดิม) = ตากหลังขั้นสุดท้ายเท่านั้น
--   ล็อตที่ยังไม่ครบขั้น: rf_lots.in_progress = true (ผสมไม่ครบ / Oven แล้วรอ HCM) · qc ว่าง ยอด 0 · ไม่เข้าต้นทุน ผลตรวจ QC และสถานีถัดไป
--   บันทึกขั้น (recordMixing / recordCuring กับล็อตเดิมของสถานีนั้น): ต่อขั้นถัดไปในแถวเดิม · ข้ามขั้น = RF_INVALID_LOT · ตากไม่ครบ = RF_RESTING (เวลาเซิร์ฟเวอร์)
--     ล็อตเปลี่ยนหลังเวอร์ชันฐาน = RF_STALE · จำนวนขั้นไม่มากกว่าที่เก็บ = สำเนา ข้าม · ขั้นที่บันทึกแล้วไม่ถูกเขียนทับ
--     เซิร์ฟเวอร์เก็บ at by machine shift ต่อขั้น และ auto[] = ช่องที่ยังเท่าค่ามาตรฐานและผู้บันทึกไม่ได้แก้
--     ครบขั้น: ยอดและผล QC · ขั้นใดหลุดสเปก หรือมี NCR ที่ยังเปิดของล็อต = hold
--   ใบเบิก consumed เมื่อล็อตที่ผสมครบทุกขั้นมีเท่าจำนวนชุด · ชุดที่เริ่มแล้วถือเลขชุด กันการยกเลิกใบเบิก และไม่คืนเคมี (private.rf_mixing_lots เดิม)
--   ข้ามเวลาตาก (endRest): สิทธิ์และเหตุผลเดิม · เก็บที่ stages[ขั้นล่าสุด].skipRest แยกทุกครั้ง · ล็อตเดิมเก็บ params.skipRest ตามเดิม
--   แหล่งของล็อตฉีด อบ ตกแต่ง: {type 'lot', id, qty} = สถานีก่อนหน้า QC ผ่าน ตากครบ ไม่เกิน good - transferred (ล็อกแถว นับใน transferred_qty)
--     หรือใบส่งมอบเดิมที่รับแล้วและยังเหลือ · แหล่งเดียวต่อล็อต · ใบส่งมอบใหม่ = RF_TRANSFER_CLOSED ทุกคน
--   เส้นทางอบ: rf_cure_specs.cure.route oven | hcm | oven_hcm · มี = วิธีอบต้องตาม · oven_hcm = ล็อตเดียวสองขั้น (params.route, params.steps[]) ยอดนับหลัง HCM
--     แม่พิมพ์ / สายอบนับทุกขั้น (Oven = ยอดที่เข้า · HCM = ดี + เสีย) · ไม่มีเส้นทาง = ผู้บันทึกเลือกวิธีเองเหมือนเดิม
--   แก้ / ยกเลิกล็อต: ใช้กับล็อตที่ยังไม่ครบขั้นได้ (เฉพาะขั้นที่บันทึกแล้ว) · ล็อตที่ล็อตอื่นหยิบไปแล้ว = RF_USED_DOWNSTREAM lot:<เลข>
--   ข้อความกักของการฉีดและการอบต่อท้ายด้วยช่วงที่ยอมรับ (ล็อตเดิมคงข้อความเดิม)
--   app_gantt_actuals().rbLotStarts ยังนับล็อตที่ยังไม่ครบขั้น (งานเริ่มแล้วจริง)
--
-- ตาราง: คอลัมน์ใหม่ public.rf_lots.in_progress boolean not null default false + check · ไม่มีตารางใหม่ RLS และ grant เดิม
--
-- นิยามที่ replace (ลายเซ็นเดิม คง owner / grant เดิม · ทุกตัวเริ่มจากนิยามล่าสุดบน main f1e30dab
--   · md5 ของ pg_get_functiondef ก่อนแก้ วัดบนฐาน local ที่ apply migration ครบถึง 20270308010000 ขึ้นบรรทัดแบบ LF):
--   - private.rf_save_recipes(uuid, boolean, jsonb, bigint, bigint)  จาก 20270307010000  aacbbe09e5c34ca7a82937ef5b5b24ad
--   - private.rf_parse_cure(jsonb)  จาก 20270308010000  bff9328370bd92afe9b57f8c4783c213
--   - private.rf_lot_values(text, jsonb, numeric, numeric, numeric, public.rf_requisitions, public.rf_orders, boolean)  จาก 20270308010000  2ab39e417600cd8eb2881db198700cff
--   - private.rf_save_lots(public.employees, text, boolean, boolean, text, jsonb, bigint, bigint)  จาก 20270308010000  95b622559e2e38375b5ab2b8d2919303
--   - private.rf_correct_lot(public.employees, text, text, jsonb, bigint, bigint)  จาก 20270308010000  a01247dbc474453db2a2a44675a89fd8
--   - private.rf_save_transfers(public.employees, boolean, boolean, jsonb, bigint, bigint)  จาก 20270113010000  cd7e298ce8db291b1067717e0ca6ce59
--   - private.rf_save_qc(public.employees, boolean, boolean, jsonb, bigint, bigint)  จาก 20270113010000  de77c8cbd37924ba4bbd71dad67838e9
--   - private.rf_records(bigint)  จาก 20270308010000  8601d9b0169b7b93c1e461f54057ff93
--   - public.app_rf_cost_data()  จาก 20270307010000  9c123d24a0c3d6ba3601237c40ba4794
--   ใหม่ (security definer · search_path = '' · revoke all from public, anon, authenticated):
--     private.rf_stage_rest · private.rf_auto_keys · private.rf_merge_step · private.rf_cure_step · private.rf_cure_shots · private.rf_cure_usage
--     private.rf_mix_steps · private.rf_add_step
--
-- ลำดับ deploy (AGENTS.md "Deployment order"): apply ไฟล์นี้ที่ production (ด้วยการอนุมัติของผู้ใช้สำหรับไฟล์นี้) ก่อน แล้ว merge Pilot ทันที
--   ก่อน apply เทียบ md5(pg_get_functiondef(oid)) ของเก้าฟังก์ชันข้างบนกับ production แล้ว apply "ไฟล์ที่อยู่บน branch" ตรง ๆ
--   Pilot เก่า + ฐานข้อมูลใหม่: สร้างใบส่งมอบไม่ได้ และใช้กับสูตรที่ตากแยกขั้น / รหัสที่ตั้ง Oven ต่อด้วย HCM ไม่ได้ จนกว่าจะโหลดหน้าใหม่ (โหมดทดสอบเท่านั้น)
--   Pilot ใหม่ + ฐานข้อมูลเก่า: บันทึกทีละขั้นและหยิบล็อตโดยตรงไม่ได้ -> ห้าม merge ก่อน apply
--
-- Rollback (ข้อมูลทดสอบเท่านั้น) ลำดับสำคัญ:
--   1) ทำให้ครบขั้นหรือยกเลิกล็อตที่ in_progress ทั้งหมด (นิยามเดิมอ่านเป็นล็อตยอด 0 ที่ยังไม่มีผล QC และนับว่าใบเบิกใช้ไปแล้ว)
--      ล็อตที่มีแหล่ง type 'lot' และล็อต params.steps แก้ / ยกเลิกไม่ได้กับนิยามเดิม: ยกเลิกก่อนย้อนถ้าต้องการคืนยอด
--   2) create or replace เก้าฟังก์ชันกลับด้วยนิยามต้นทางข้างบน (ลายเซ็นเดิม สิทธิ์เดิมคงอยู่)
--   3) drop function แปดตัวใหม่ข้างบน แล้ว alter table public.rf_lots drop column in_progress
--   สูตรที่มี stages[].restHours และสเปกที่มี route ยังอ่านได้กับนิยามเดิม (คีย์ถูกเมิน) แต่บันทึกสเปกซ้ำไม่ได้จนกว่าจะเอา route ออก
-- ============================================================================

-- 0. ตรวจฐานที่ migration นี้ต่อยอด ---------------------------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('private.rf_order_item_code(public.rf_orders)') is null or to_regclass('public.rf_cure_specs') is null then
    raise exception 'ไม่พบ public.rf_cure_specs กรุณา apply 20270308010000_rf_cure_specs_extra_requisitions.sql ก่อน';
  end if;
  if to_regprocedure('private.rf_mixing_lots(public.rf_requisitions)') is null then
    raise exception 'ไม่พบ private.rf_mixing_lots กรุณา apply 20270307010000_rf_batch_mixing.sql ก่อน';
  end if;
end $$;

-- 1. ล็อตที่ยังไม่ครบขั้น ---------------------------------------------------------------------------------------------------------------
alter table public.rf_lots add column in_progress boolean not null default false;
alter table public.rf_lots add constraint rf_lots_in_progress_check check (
  not in_progress or (stage in ('mixing', 'curing') and qc is null and good_qty = 0 and scrap_qty = 0 and transferred_qty = 0 and not counted_to_order));
comment on column public.rf_lots.in_progress is 'ยังบันทึกไม่ครบขั้น (ผสมไม่ครบทุกขั้น / Oven แล้วรอ HCM): ไม่มียอดและผล QC ไม่นับในต้นทุน ยอดผลิต คิว QC และสถานีถัดไป';

-- 2. ตัวช่วยใหม่ -----------------------------------------------------------------------------------------------------------------------
-- เวลาตาก (ชม.) หลังขั้นหนึ่งของสูตร · สูตรที่ตั้งแยกขั้นใช้ค่าของขั้น · สูตรเดิม = rest_hours หลังขั้นสุดท้าย ระหว่างขั้นไม่ตาก
create function private.rf_stage_rest(p_rec public.rf_recipes, p_stage integer, p_last boolean)
returns numeric
language sql
immutable
security definer
set search_path = ''
as $$
  select case
    when exists (select 1 from jsonb_array_elements(p_rec.stages) as t(e) where t.e ? 'restHours')
      then coalesce((select (t.e ->> 'restHours')::numeric from jsonb_array_elements(p_rec.stages) as t(e) where t.e ->> 'stage' = p_stage::text), p_rec.rest_hours)
    when p_last then p_rec.rest_hours
    else 0 end
$$;
revoke all on function private.rf_stage_rest(public.rf_recipes, integer, boolean) from public, anon, authenticated;

-- ช่องที่ระบบเติมให้และผู้บันทึกไม่ได้แก้ ตามที่ client แจ้ง · เก็บเฉพาะช่องที่ค่ายังเท่าค่ามาตรฐานจริง · ไม่มี = null
create function private.rf_auto_keys(p_auto jsonb, p_values jsonb, p_std jsonb, p_keys text[])
returns jsonb
language sql
immutable
security definer
set search_path = ''
as $$
  select jsonb_agg(u.k order by u.ord)
  from unnest(p_keys) with ordinality as u(k, ord)
  where jsonb_typeof(p_auto) = 'array' and p_auto ? u.k and p_std ? u.k and p_values -> u.k = p_std -> u.k
$$;
revoke all on function private.rf_auto_keys(jsonb, jsonb, jsonb, text[]) from public, anon, authenticated;

-- ขั้นที่ถูกแก้ไข: ค่าใหม่ทับค่าเดิม คง at by machine shift skipRest · ช่องที่ค่าเปลี่ยนออกจาก auto
create function private.rf_merge_step(p_old jsonb, p_new jsonb)
returns jsonb
language sql
immutable
security definer
set search_path = ''
as $$
  select ((coalesce(p_old, '{}'::jsonb) || p_new) - 'auto')
    || coalesce((select jsonb_build_object('auto', jsonb_agg(a.k order by a.ord))
                 from jsonb_array_elements_text(case when jsonb_typeof(p_old -> 'auto') = 'array' then p_old -> 'auto' else '[]'::jsonb end) with ordinality as a(k, ord)
                 where p_old -> a.k = p_new -> a.k
                 having count(*) > 0), '{}'::jsonb)
$$;
revoke all on function private.rf_merge_step(jsonb, jsonb) from public, anon, authenticated;

-- ค่าของการอบหนึ่งขั้นตามวิธี (oven = temp time นาที · hcm = temp time วินาที pressure) เทียบสเปกของวิธีนั้น · p_label = คำนำหน้าเหตุผลของล็อตสองขั้น
create function private.rf_cure_step(p_method text, p_params jsonb, p_spec jsonb, p_label text)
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
begin
  if p_method is null or p_method not in ('oven', 'hcm') then raise exception 'RF_INVALID_LOT'; end if;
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

-- รอบของแม่พิมพ์ / สายอบที่ล็อตอบหนึ่งล็อตใช้: ขั้นเดียว = ดี + เสีย · Oven ต่อด้วย HCM = Oven นับยอดที่เข้า HCM นับดี + เสีย
create function private.rf_cure_shots(p_lot public.rf_lots)
returns table (mold_no text, shots numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select m.mold_no, sum(ceil(x.qty / m.per_cycle))
  from (
    select p_lot.mold_id as mold, p_lot.good_qty + p_lot.scrap_qty as qty
    where p_lot.stage = 'curing' and not (p_lot.params ? 'steps')
    union all
    select s.e ->> 'moldId',
      case when s.e ->> 'method' = 'oven' then (p_lot.sources #>> '{0,qty}')::numeric else p_lot.good_qty + p_lot.scrap_qty end
    from jsonb_array_elements(case when p_lot.stage = 'curing' and jsonb_typeof(p_lot.params -> 'steps') = 'array' then p_lot.params -> 'steps' else '[]'::jsonb end) as s(e)
  ) x
  join public.rf_molds m on m.is_test = p_lot.is_test and m.mold_no = x.mold
  group by m.mold_no
$$;
revoke all on function private.rf_cure_shots(public.rf_lots) from public, anon, authenticated;

-- ปรับรอบใช้งานแม่พิมพ์ / สายอบตามส่วนต่างของล็อตอบก่อนและหลัง (ก่อน null = ล็อตใหม่ · หลัง null = ยกเลิก) ไม่ต่ำกว่า 0
create function private.rf_cure_usage(p_before public.rf_lots, p_after public.rf_lots)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_one record;
begin
  for v_one in
    select x.mold_no, sum(x.shots) as diff
    from (select b.mold_no, -b.shots as shots from private.rf_cure_shots(p_before) b
          union all
          select a.mold_no, a.shots from private.rf_cure_shots(p_after) a) x
    group by x.mold_no
    having sum(x.shots) <> 0
    order by x.mold_no
  loop
    update public.rf_molds m set
      usage_since_clean = greatest(0, m.usage_since_clean + v_one.diff), total_usage = greatest(0, m.total_usage + v_one.diff), updated_at = now()
    where m.is_test = (select private.bom_test_mode()) and m.mold_no = v_one.mold_no;
  end loop;
end;
$$;
revoke all on function private.rf_cure_usage(public.rf_lots, public.rf_lots) from public, anon, authenticated;

-- 3. สูตร ---------------------------------------------------------------------------------------------------------------------------
-- private.rf_save_recipes(...) จาก 20270307010000_rf_batch_mixing.sql (+ เวลาตากต่อขั้น stages[].restHours · นอกนั้นคงเดิม)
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
  v_hours numeric;
  v_last_hours numeric;
  v_rested integer;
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
    -- เวลาตากหลังแต่ละขั้น (20270309010000): restHours 0-1000 มีทุกขั้นหรือไม่มีเลย (สูตรเดิม = ตากหลังขั้นสุดท้ายตาม restHours ของสูตร)
    v_stages := '[]'::jsonb;
    v_rested := 0;
    v_last_hours := null;
    for v_i in 0..3 loop
      select t.e into v_el from jsonb_array_elements(v_node) as t(e) where t.e ->> 'stage' = v_i::text;
      if not found then
        if v_i in (1, 2) then raise exception 'RF_INVALID_RECIPE'; end if;
        continue;
      end if;
      v_mix := private.bom_num(v_el -> 'mixMin', 'RF_INVALID_RECIPE', 0, 1440);
      v_hours := private.bom_num(v_el -> 'restHours', 'RF_INVALID_RECIPE', 0, 1000);
      v_last_hours := v_hours;
      if v_hours is not null then v_rested := v_rested + 1; end if;
      if v_i = 0 then
        if v_mix is null or v_mix <= 0 then raise exception 'RF_INVALID_RECIPE'; end if;
        v_stages := v_stages || jsonb_build_array(jsonb_build_object('stage', v_i, 'mixMin', v_mix)
          || (case when v_hours is null then '{}'::jsonb else jsonb_build_object('restHours', v_hours) end));
        continue;
      end if;
      v_mixer := private.bom_num(v_el -> 'mixerTemp', 'RF_INVALID_RECIPE', 0, 1000);
      v_dump := private.bom_num(v_el -> 'dumpTemp', 'RF_INVALID_RECIPE', 0, 1000);
      if v_mixer is null or v_dump is null or v_mix is null or v_mix <= 0 then raise exception 'RF_INVALID_RECIPE'; end if;
      v_stages := v_stages || jsonb_build_array(jsonb_build_object('stage', v_i, 'mixerTemp', v_mixer, 'dumpTemp', v_dump, 'mixMin', v_mix)
        || (case when v_hours is null then '{}'::jsonb else jsonb_build_object('restHours', v_hours) end));
    end loop;
    if v_rested not in (0, jsonb_array_length(v_stages)) then raise exception 'RF_INVALID_RECIPE'; end if;
    -- ตั้งแยกขั้น: เวลาตากของสูตร = ของขั้นสุดท้าย (ค่าที่ client ส่งไม่ใช้)
    v_rest := coalesce(v_last_hours, private.bom_num(v_row -> 'restHours', 'RF_INVALID_RECIPE', 0, 1000), 4);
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

-- 4. สเปกการอบ --------------------------------------------------------------------------------------------------------------------
-- private.rf_parse_cure(jsonb) จาก 20270308010000_rf_cure_specs_extra_requisitions.sql (+ เส้นทางอบ route)
create or replace function private.rf_parse_cure(p_cure jsonb)
returns jsonb
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  v_method text;
  v_key text;
  v_node jsonb;
  v_pair jsonb;
  v_target numeric;
  v_tol numeric;
  v_one jsonb;
  v_out jsonb := '{}'::jsonb;
begin
  if jsonb_typeof(p_cure) is distinct from 'object' then raise exception 'RF_INVALID_SPEC'; end if;
  for v_method in select jsonb_object_keys(p_cure) loop
    -- เส้นทางอบ (20270309010000): ขั้นอบที่รหัสยางนี้ต้องทำ ไม่มี = ผู้บันทึกเลือกวิธีเอง
    if v_method = 'route' then
      if jsonb_typeof(p_cure -> 'route') <> 'string' or p_cure ->> 'route' not in ('oven', 'hcm', 'oven_hcm') then raise exception 'RF_INVALID_SPEC'; end if;
      v_out := v_out || jsonb_build_object('route', p_cure -> 'route');
      continue;
    end if;
    if v_method not in ('oven', 'hcm') then raise exception 'RF_INVALID_SPEC'; end if;
    v_node := p_cure -> v_method;
    if jsonb_typeof(v_node) <> 'object' then raise exception 'RF_INVALID_SPEC'; end if;
    v_one := '{}'::jsonb;
    for v_key in select jsonb_object_keys(v_node) loop
      -- ความดันมีเฉพาะ HCM
      if not (v_key in ('temp', 'time') or (v_key = 'pressure' and v_method = 'hcm')) then raise exception 'RF_INVALID_SPEC'; end if;
      v_pair := v_node -> v_key;
      -- ครบคู่ target + tol เท่านั้น ไม่มีคีย์อื่น
      if jsonb_typeof(v_pair) <> 'object' then raise exception 'RF_INVALID_SPEC'; end if;
      if not (v_pair ? 'target' and v_pair ? 'tol') or (v_pair - 'target' - 'tol') <> '{}'::jsonb then raise exception 'RF_INVALID_SPEC'; end if;
      v_target := private.bom_num(v_pair -> 'target', 'RF_INVALID_SPEC', 0, 1000000);
      v_tol := private.bom_num(v_pair -> 'tol', 'RF_INVALID_SPEC', 0, 1000000);
      if v_target is null or v_tol is null or v_target <= 0 then raise exception 'RF_INVALID_SPEC'; end if;
      v_one := v_one || jsonb_build_object(v_key, jsonb_build_object('target', trim_scale(v_target), 'tol', trim_scale(v_tol)));
    end loop;
    if v_one <> '{}'::jsonb then v_out := v_out || jsonb_build_object(v_method, v_one); end if;
  end loop;
  return v_out;
end;
$$;
revoke all on function private.rf_parse_cure(jsonb) from public, anon, authenticated;

-- 5. ค่าที่วัดและการตรวจรายสถานีของล็อต -----------------------------------------------------------------------------------------------
-- private.rf_lot_values(...) จาก 20270308010000 (+ ล็อตที่ยังไม่ครบขั้น = p_good null · Oven ต่อด้วย HCM (params.steps) · ข้อความกักบอกช่วงที่ยอมรับ)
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
  elsif p_stage = 'curing' then
    if p_good + p_scrap > p_use + 0.000000001 then raise exception 'RF_INVALID_LOT'; end if;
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

-- ขั้นผสมที่บันทึกแล้ว (p_stored) + ขั้นใหม่ที่ส่งมา: ค่า เหตุผลกัก ครบขั้นหรือยัง และเวลาตากหลังขั้นล่าสุด
--   ขั้นที่บันทึกแล้วใช้ค่าที่เก็บเสมอ · ขั้นใหม่ต้องอยู่หลังขั้นที่บันทึกแล้วและไม่ข้ามขั้น · หลายขั้นในคำสั่งเดียวได้เฉพาะเมื่อระหว่างขั้นไม่ต้องตาก (ไม่งั้น RF_RESTING)
--   ยังไม่ครบ = ยอดต้องเป็น 0 · ครบ = ตรวจยอดเทียบที่จ่ายจริงต่อชุด (private.rf_lot_values)
create function private.rf_mix_steps(
  p_stored jsonb, p_sent jsonb, p_req public.rf_requisitions, p_rec public.rf_recipes, p_good numeric, p_scrap numeric, p_by text, p_machine text, p_shift text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_old jsonb := case when jsonb_typeof(p_stored -> 'stages') = 'array' then p_stored -> 'stages' else '[]'::jsonb end;
  v_new jsonb;
  v_vals jsonb;
  v_done boolean;
  v_ord public.rf_orders%rowtype;
  v_max integer;
  v_last integer;
  v_el jsonb;
  v_one jsonb;
  v_std jsonb;
  v_auto jsonb;
  v_stages jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(p_sent -> 'stages') is distinct from 'array'
     or exists (select 1 from jsonb_array_elements(p_sent -> 'stages') as t(e) where jsonb_typeof(t.e) <> 'object' or coalesce(t.e ->> 'stage', '') not in ('0', '1', '2', '3')) then
    raise exception 'RF_INVALID_LOT';
  end if;
  v_max := coalesce((select max((s.e ->> 'stage')::integer) from jsonb_array_elements(v_old) as s(e)), -1);
  v_new := coalesce((select jsonb_agg(t.e order by (t.e ->> 'stage')::integer) from jsonb_array_elements(p_sent -> 'stages') as t(e)
                     where not exists (select 1 from jsonb_array_elements(v_old) as s(e) where s.e ->> 'stage' = t.e ->> 'stage')), '[]'::jsonb);
  if jsonb_array_length(v_new) = 0 or (v_new -> 0 ->> 'stage')::integer <= v_max then raise exception 'RF_INVALID_LOT'; end if;

  v_vals := private.rf_lot_values('mixing', jsonb_build_object('batchNo', coalesce(p_stored -> 'batchNo', p_sent -> 'batchNo'), 'stages', v_old || v_new),
                                  null, 0, null, p_req, v_ord, false);
  v_done := (v_vals ->> 'complete')::boolean;
  if v_done then
    if p_good is null then raise exception 'RF_INVALID_LOT'; end if;
    v_vals := private.rf_lot_values('mixing', jsonb_build_object('batchNo', coalesce(p_stored -> 'batchNo', p_sent -> 'batchNo'), 'stages', v_old || v_new),
                                    p_good, p_scrap, null, p_req, v_ord, false);
  elsif coalesce(p_good, 0) <> 0 or coalesce(p_scrap, 0) <> 0 then
    raise exception 'RF_INVALID_LOT';
  end if;

  v_last := (v_new -> -1 ->> 'stage')::integer;
  for v_one in select t.e from jsonb_array_elements(v_vals #> '{params,stages}') as t(e) loop
    select s.e into v_el from jsonb_array_elements(v_old) as s(e) where s.e ->> 'stage' = v_one ->> 'stage';
    if found then
      v_stages := v_stages || jsonb_build_array(v_el);
      continue;
    end if;
    if (v_one ->> 'stage')::integer <> v_last and private.rf_stage_rest(p_rec, (v_one ->> 'stage')::integer, false) > 0 then raise exception 'RF_RESTING'; end if;
    select t.e into v_std from jsonb_array_elements(p_rec.stages) as t(e) where t.e ->> 'stage' = v_one ->> 'stage';
    select t.e -> 'auto' into v_auto from jsonb_array_elements(v_new) as t(e) where t.e ->> 'stage' = v_one ->> 'stage';
    v_auto := private.rf_auto_keys(v_auto, v_one, v_std, array['mixerTemp', 'dumpTemp', 'mixMin']);
    v_stages := v_stages || jsonb_build_array(v_one || jsonb_build_object('at', private.bom_ms(now()), 'by', p_by, 'machine', p_machine, 'shift', p_shift)
      || (case when v_auto is null then '{}'::jsonb else jsonb_build_object('auto', v_auto) end));
  end loop;
  return jsonb_build_object('params', (v_vals -> 'params') || jsonb_build_object('stages', v_stages), 'reasons', v_vals -> 'reasons',
    'complete', v_done, 'rest', private.rf_stage_rest(p_rec, v_last, v_done));
end;
$$;
revoke all on function private.rf_mix_steps(jsonb, jsonb, public.rf_requisitions, public.rf_recipes, numeric, numeric, text, text, text) from public, anon, authenticated;

-- บันทึกขั้นถัดไปในล็อตที่ยังไม่ครบขั้น (ผู้เรียกเดียวคือ rf_save_lots ซึ่งตรวจสิทธิ์แล้ว)
create function private.rf_add_step(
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
  v_spec jsonb;
  v_one jsonb;
  v_step jsonb;
  v_auto jsonb;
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
    select s.cure -> 'hcm' into v_spec from public.rf_cure_specs s
    where s.is_test = (select private.bom_test_mode()) and s.item_code = private.rf_order_item_code(v_ord);
    v_vals := private.rf_cure_step('hcm', v_one, v_spec, 'HCM ');
    v_step := v_vals -> 'params';
    v_auto := private.rf_auto_keys(v_one -> 'auto', v_step, (select jsonb_object_agg(e.key, e.value -> 'target') from jsonb_each(coalesce(v_spec, '{}'::jsonb)) e), array['temp', 'time', 'pressure']);
    v_step := v_step || jsonb_build_object('moldId', v_mold.mold_no, 'at', private.bom_ms(now()), 'by', p_actor_name, 'shift', v_shift)
      || (case when v_auto is null then '{}'::jsonb else jsonb_build_object('auto', v_auto) end);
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

-- 6. ล็อตของสถานี -------------------------------------------------------------------------------------------------------------------
-- private.rf_save_lots(...) จาก 20270308010000 (+ บันทึกทีละขั้น ตากแยกขั้น หยิบจากล็อตโดยตรง เส้นทางอบ · ตกแต่ง กล่อง ยอดผลิต และการป้อนงาน BOM คงเดิม)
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
  v_cs public.rf_cure_specs%rowtype;
  v_route text;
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
        -- rework ไม่เกิน 10% · มิติตามสเปกของสูตรที่ WO ผูก (Part B: บังคับเฉพาะคีย์ที่สเปกกำหนด): private.rf_lot_values
        v_vals := private.rf_lot_values('extrusion', v_params, v_good, v_scrap, v_use, v_req, v_ord, false);
        v_reasons := v_vals -> 'reasons';
        v_out := v_vals -> 'params';
      elsif v_stage = 'curing' then
        v_mold_id := private.bom_text(v_row, 'moldId', 60, 1, 'RF_INVALID_LOT');
        select * into v_mold from public.rf_molds m where m.is_test = (select private.bom_test_mode()) and m.mold_no = v_mold_id for update;
        if not found then raise exception 'RF_INVALID_LOT'; end if;
        -- วิธีอบบังคับสำหรับล็อตใหม่ (20270308010000) · ยอดไม่เกินที่ใช้ · อุณหภูมิ / เวลา (HCM + ความดัน) บังคับ เทียบสเปกของสินค้า: private.rf_lot_values
        -- เส้นทางอบของรหัสยาง (20270309010000): มี = วิธีต้องตามเส้นทาง · oven_hcm = บันทึก Oven ก่อน (ยอด 0 ยังไม่ครบขั้น) แล้วต่อ HCM ในล็อตเดียวกัน (private.rf_add_step)
        --   client ที่ถือสเปกเก่า = RF_STALE (สเปกเปลี่ยนหลังเวอร์ชันฐาน)
        v_cs := null;
        select * into v_cs from public.rf_cure_specs s where s.is_test = (select private.bom_test_mode()) and s.item_code = private.rf_order_item_code(v_ord);
        v_route := v_cs.cure ->> 'route';
        v_step := v_params;
        if v_params ? 'steps' then
          if jsonb_typeof(v_params -> 'steps') <> 'array' or jsonb_array_length(v_params -> 'steps') <> 1 or jsonb_typeof(v_params -> 'steps' -> 0) <> 'object' then raise exception 'RF_INVALID_LOT'; end if;
          v_step := v_params -> 'steps' -> 0;
        end if;
        if coalesce(v_step ->> 'method', '') not in ('oven', 'hcm') then raise exception 'RF_INVALID_LOT'; end if;
        if (v_params ? 'steps') is distinct from coalesce(v_route = 'oven_hcm', false)
           or (v_route is not null and v_step ->> 'method' <> (case v_route when 'hcm' then 'hcm' else 'oven' end)) then
          perform private.rf_fail(coalesce(v_cs.changed_version, 0), p_base, p_cur, 'RF_INVALID_LOT');
        end if;
        v_done := v_route is distinct from 'oven_hcm';
        if not v_done and (v_good > 0 or v_scrap > 0) then raise exception 'RF_INVALID_LOT'; end if;
        v_vals := private.rf_lot_values('curing', case when v_done then v_step else jsonb_build_object('steps', jsonb_build_array(v_step || jsonb_build_object('moldId', v_mold.mold_no))) end,
                                        case when v_done then v_good end, v_scrap, v_use, v_req, v_ord, false);
        v_reasons := v_vals -> 'reasons';
        v_out := v_vals -> 'params';
        v_auto := private.rf_auto_keys(v_step -> 'auto', case when v_done then v_out else v_out #> '{steps,0}' end,
          (select jsonb_object_agg(e.key, e.value -> 'target') from jsonb_each(coalesce(v_cs.cure -> (v_step ->> 'method'), '{}'::jsonb)) e), array['temp', 'time', 'pressure']);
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

-- 7. แก้ไข / ยกเลิกล็อต -----------------------------------------------------------------------------------------------------------
-- private.rf_correct_lot(...) จาก 20270308010000 (+ ล็อตที่ยังไม่ครบขั้น แหล่งแบบล็อต และ Oven ต่อด้วย HCM · นอกนั้นคงเดิม)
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
  if v_old.stage = 'curing' and v_old.params ? 'steps' then
    -- Oven ต่อด้วย HCM (20270309010000): ขั้น วิธี และแม่พิมพ์ / สายอบตามที่เก็บ · รับเฉพาะค่าอบของแต่ละขั้นที่บันทึกแล้ว
    v_params := jsonb_build_object('steps', (
      select jsonb_agg((case when jsonb_typeof(v_params -> 'steps' -> (t.ord - 1)::integer) = 'object' then v_params -> 'steps' -> (t.ord - 1)::integer else '{}'::jsonb end)
                       || jsonb_build_object('method', t.e -> 'method', 'moldId', t.e -> 'moldId') order by t.ord)
      from jsonb_array_elements(v_old.params -> 'steps') with ordinality as t(e, ord)));
  elsif v_old.stage = 'curing' then
    v_params := (v_params - 'method' - 'steps')
      || (case when v_old.params ? 'method' then jsonb_build_object('method', v_old.params -> 'method') else '{}'::jsonb end);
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
  -- ล็อตอบที่มีวิธีอบและค่าอบไม่ได้เปลี่ยน (20270308010000): ผลเดิมคงอยู่ แม้สเปกของรหัสยางเปลี่ยนไปแล้ว
  --   (หัวหน้า RB ตั้งสเปกได้ แต่ปลดล็อตที่กักได้เฉพาะ QA · การแก้สเปกแล้วแก้ช่องอื่นของล็อตจึงไม่ปลดหรือกักล็อต)
  v_cure_same := v_old.stage = 'curing' and v_old.params ?| array['method', 'steps']
    and not v_changes ?| array['temp', 'time', 'pressure', 'oven.temp', 'oven.time', 'hcm.temp', 'hcm.time', 'hcm.pressure'];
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
    params = (params - array['stages', 'batches', 'thickness', 'width', 'weightPerM', 'reworkKg', 'reworkPct', 'useKg', 'temp', 'time', 'pressure', 'perBox', 'route', 'steps', 'auto'])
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

-- 8. ใบส่งมอบระหว่างสถานี -------------------------------------------------------------------------------------------------------------
-- private.rf_save_transfers(...) จาก 20270113010000_rf_corrections.sql (ใบใหม่ถูกปฏิเสธทุกคน · รับใบเดิมที่ค้างระหว่างทางคงเดิม)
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
  v_q numeric;
  v_cond text;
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

    -- ใบใหม่ (20270309010000): สถานีถัดไปหยิบล็อตที่ผ่านได้โดยตรง (sources type 'lot') จึงไม่มีใครสร้างใบส่งมอบระหว่างสถานีได้อีก
    raise exception 'RF_TRANSFER_CLOSED';
  end loop;
  return cardinality(v_seen);
end;
$$;
revoke all on function private.rf_save_transfers(public.employees, boolean, boolean, jsonb, bigint, bigint) from public, anon, authenticated;

-- 9. ผลตรวจ QC ---------------------------------------------------------------------------------------------------------------------
-- private.rf_save_qc(...) จาก 20270113010000_rf_corrections.sql (+ ล็อตที่ยังไม่ครบขั้นตัดสินไม่ได้ · นอกนั้นคงเดิม)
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
    -- 20270309010000: ล็อตที่ยังบันทึกไม่ครบขั้นยังไม่มีผลให้ตัดสิน
    if v_lot.in_progress then perform private.rf_fail(v_lot.changed_version, p_base, p_cur, 'RF_INVALID_TRANSITION'); end if;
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

-- 10. ข้อมูลที่ client อ่าน ------------------------------------------------------------------------------------------------------------
-- private.rf_records(bigint) จาก 20270308010000 (+ inProgress ของล็อต เฉพาะตัวที่ยังไม่ครบขั้น · นอกนั้นคงเดิม)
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
        || jsonb_strip_nulls(jsonb_build_object('itemCode', private.rf_order_item_code(o)))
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
      from public.rf_cure_specs s where s.is_test = (select private.bom_test_mode()) and s.changed_version > p_since), '[]'::jsonb))
$$;
revoke all on function private.rf_records(bigint) from public, anon, authenticated;

-- 11. ต้นทุน ------------------------------------------------------------------------------------------------------------------------
-- public.app_rf_cost_data() จาก 20270307010000_rf_batch_mixing.sql (ไม่ส่งล็อตผสมที่ยังไม่ครบขั้น · นอกนั้นคงเดิม)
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
        where l.is_test = v_test and l.stage = 'mixing' and l.cancelled_at is null and not l.in_progress
        order by l.created_at desc, l.lot_no collate "C"
        limit 200) x), '[]'::jsonb));
end;
$$;
revoke all on function public.app_rf_cost_data() from public, anon;
grant execute on function public.app_rf_cost_data() to authenticated;
