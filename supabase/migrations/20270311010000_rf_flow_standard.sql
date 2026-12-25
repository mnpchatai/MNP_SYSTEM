-- ============================================================================
-- RubberFlow (RB) โหมดทดสอบ: การกรอกตั้งแต่ผสมถึงอบตามใบมาตรฐานการผลิต (docs/specs/rubberflow-standards.md เจ้าของยืนยัน 2026-12-25)
--
-- ทำไม
--   20270310010000 ใช้ใบมาตรฐานเฉพาะตอนฉีดและอบ การผสมยังเทียบกับค่าของสูตรยาง และขั้นที่ 3 เป็นแค่ข้อความ · ไฟล์นี้ทำให้ทั้งสายใช้ใบเดียวกัน
--   ยังเป็นโหมดทดสอบเท่านั้น: ไม่แตะ private.bom_real_open() REAL_STAFF_OPEN rf_actor() rf_reader() · ไม่เขียนล็อตเดิมใหม่ ไม่มี backfill
--   ไฟล์นี้ไม่มีค่าจากใบจริง
--
-- กติกา
--   ผสม: ชุดใหม่ที่รหัสยางมีใบใช้งานเก็บ params.std = {id, rev, spec} (private.rf_mix_spec) และใช้ใบนั้นจนจบชุด · ไม่มีใบ = std null ใช้สูตรเหมือนเดิม
--     ใบก่อน ค่าที่ใบไม่ให้ใช้ของสูตร · อุณหภูมิปล่อยยางใช้ค่าเผื่อ dump_tol ของสูตรรอบค่าของใบ · ขั้น 2 มีค่าสูงสุดของเครื่องผสม (mixerMax): เกิน = กัก ต่ำกว่าไม่กัก
--     เวลาตากหลังขั้นมาจากใบ (restHours) · รหัสยางที่มีใบหลายสีต้องเลือกสี จำไว้ที่ rf_orders.std_color
--     สี: ใบระบุสี = ขั้น 2 ต้องยืนยันสีนั้น (stages[].color) · ใบที่ไม่ผสมสี (noColor) ไม่ถาม
--   ขั้นที่ 3 (เติมเคมีก่อนฉีด) บันทึกพร้อมการฉีดที่ params.step3 = {added, method, temp, min} · บันทึกไว้อย่างเดียวไม่กัก · ล็อตผสมที่บันทึกขั้น 3 ไปแล้วไม่ถามซ้ำ (null)
--   เครื่อง: ไม่ถามหัวดาย แม่พิมพ์ / สายอบแล้ว · ไม่ส่ง = ไม่นับรอบทำความสะอาด · ส่งมา (หน้าเว็บรุ่นก่อน) = ต้องมีจริงและยังนับ
--   ล็อตที่เริ่มก่อนไฟล์นี้ (ไม่มีคีย์ std ในล็อตผสม · มีหัวดาย แม่พิมพ์) บันทึกต่อ แก้ และอ่านด้วยกติกาเดิมทุกข้อ
--   สิทธิ์ไม่เปลี่ยน
--
-- ตาราง: ไม่เปลี่ยน (คีย์ใหม่อยู่ใน jsonb: rf_standards.content.mix · rf_lots.params)
--
-- นิยามที่ replace (ลายเซ็นเดิม คง owner / grant เดิม · ทุกตัวเริ่มจากนิยามล่าสุดบน main b74e7dea
--   · md5 ของ pg_get_functiondef ก่อนแก้ วัดบนฐาน local ที่ apply migration ครบถึง 20270310010000 ขึ้นบรรทัดแบบ LF):
--   - private.rf_parse_standard(jsonb)  จาก 20270310010000  9c49eb7a41e25f7e8a31d311c1f16d2f
--   - private.rf_pair_out(numeric, jsonb)  จาก 20270310010000  0297ef166df710c58c7c195bed21ff83
--   - private.rf_std_spec(jsonb, text)  จาก 20270310010000  97f43eb5a7108d0097f64249483e7e89
--   - private.rf_lot_values(text, jsonb, numeric, numeric, numeric, public.rf_requisitions, public.rf_orders, boolean)  จาก 20270310010000  c9319c3e0b1b8e09901afa7cdda260dc
--   - private.rf_mix_steps(jsonb, jsonb, public.rf_requisitions, public.rf_recipes, numeric, numeric, text, text, text)  จาก 20270309010000  d3066abeae08e3d0b3cbb7da231ab24a
--   - private.rf_add_step(text, public.rf_lots, jsonb, bigint, bigint)  จาก 20270310010000  a33198297950a936ae733f38e49ea6cb
--   - private.rf_save_lots(public.employees, text, boolean, boolean, text, jsonb, bigint, bigint)  จาก 20270310010000  a2fa1fa253907f73e2070a1e8a6638d3
--   - private.rf_correct_lot(public.employees, text, text, jsonb, bigint, bigint)  จาก 20270310010000  95ef41cf976938f20e780836d2862f8e
--   ใหม่ (security definer · search_path = '' · revoke all from public, anon, authenticated):
--     private.rf_mix_target · rf_mix_spec · rf_mix_rest · rf_step3_due · rf_step3_values
--
-- ลำดับ deploy (AGENTS.md "Deployment order"): apply ไฟล์นี้ที่ production (ด้วยการอนุมัติของผู้ใช้สำหรับไฟล์นี้) ก่อน แล้ว merge Pilot
--   ก่อน apply เทียบ md5(pg_get_functiondef(oid)) ของฟังก์ชันข้างบนกับ production แล้ว apply "ไฟล์ที่อยู่บน branch" ตรง ๆ
--   Pilot เก่า + ฐานข้อมูลใหม่: ใช้ได้ครบ (ส่งหัวดาย แม่พิมพ์ / สายอบมา ไม่มีคีย์ std ของการผสมและ step3 = กติกาเดิม)
--     ยกเว้นชุดผสมที่หน้าใหม่เริ่มไว้ด้วยใบแล้วไปบันทึกขั้น 2 ต่อบนหน้าเก่า (ไม่มีการยืนยันสี) = RF_INVALID_LOT ให้โหลดหน้าใหม่
--   Pilot ใหม่ + ฐานข้อมูลเก่า: บันทึกการฉีดและอบไม่ได้ (ฐานเดิมบังคับหัวดาย แม่พิมพ์) -> ห้าม merge ก่อน apply
--
-- Rollback (ข้อมูลทดสอบเท่านั้น):
--   1) ทำให้ครบขั้นหรือยกเลิกล็อตผสมที่ in_progress และมี params.std (นิยามเดิมเทียบกับสูตร ไม่รู้จักใบของชุดผสม)
--   2) create or replace ฟังก์ชันข้างบนด้วยนิยามต้นทาง (ลายเซ็นเดิม สิทธิ์เดิมคงอยู่) แล้ว drop function ใหม่ 5 ตัว
--   ล็อตที่มี params.step3 หรือไม่มีหัวดาย / แม่พิมพ์ยังอ่านได้ · แก้ล็อตผสมที่มีใบ = เทียบกับสูตร · คีย์ mixerMax / restHours / noColor ที่บันทึกในใบแล้วจะเปิดแก้ด้วยนิยามเดิมไม่ได้
-- ============================================================================

-- 0. ตรวจฐานที่ migration นี้ต่อยอด ---------------------------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('private.rf_parse_standard(jsonb)') is null
     or to_regprocedure('private.rf_lot_std(public.rf_orders,jsonb,text,bigint,bigint,jsonb)') is null then
    raise exception 'ไม่พบ private.rf_parse_standard / rf_lot_std กรุณา apply 20270310010000_rf_standards.sql ก่อน';
  end if;
end;
$$;

-- 1. ใบมาตรฐาน: คีย์ใหม่ของการผสม ---------------------------------------------------------------------------------------------------
-- private.rf_parse_standard(jsonb) จาก 20270310010000 (+ mix.noColor · mix.stages[].mixerMax เฉพาะขั้น 2 · mix.stages[].restHours 0-1000)
create or replace function private.rf_parse_standard(p_values jsonb)
returns jsonb
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  c_err constant text := 'RF_INVALID_STANDARD';
  v_all jsonb := private.rf_std_node(p_values, array['mix', 'step3', 'extrusion', 'raw', 'oven', 'hcm']);
  v_mix jsonb := private.rf_std_node(v_all -> 'mix', array['notes', 'stages', 'noColor']);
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
  if jsonb_typeof(coalesce(v_mix -> 'noColor', 'null'::jsonb)) not in ('boolean', 'null') then raise exception '%', c_err; end if;
  for v_el in select t.e from jsonb_array_elements(private.rf_std_list(v_mix -> 'notes', 12)) as t(e) loop
    v_text := private.bom_text(jsonb_build_object('x', v_el), 'x', 200, 0, c_err);
    if v_text <> '' then v_notes := v_notes || to_jsonb(v_text); end if;
  end loop;
  for v_el in select t.e from jsonb_array_elements(private.rf_std_list(v_mix -> 'stages', 2)) as t(e) order by t.e ->> 'stage' loop
    v_el := private.rf_std_node(v_el, array['stage', 'mixerTemp', 'mixerMax', 'dumpTemp', 'mixMin', 'restHours']);
    if coalesce(v_el -> 'stage', 'null'::jsonb) not in ('1'::jsonb, '2'::jsonb) or v_stages @> jsonb_build_array(jsonb_build_object('stage', v_el -> 'stage')) then raise exception '%', c_err; end if;
    v_one := jsonb_strip_nulls(jsonb_build_object('mixerTemp', private.rf_std_num(v_el -> 'mixerTemp'), 'mixerMax', private.rf_std_num(v_el -> 'mixerMax'), 'dumpTemp', private.rf_std_num(v_el -> 'dumpTemp'),
      'mixMin', private.rf_std_num(v_el -> 'mixMin'), 'restHours', trim_scale(private.bom_num(v_el -> 'restHours', c_err, 0, 1000))));
    -- ค่าสูงสุดของเครื่องผสมมีเฉพาะขั้น 2 และไม่ต่ำกว่าค่าเป้าหมาย
    if v_one ? 'mixerMax' and (v_el -> 'stage' <> '2'::jsonb or (v_one ->> 'mixerTemp')::numeric > (v_one ->> 'mixerMax')::numeric) then raise exception '%', c_err; end if;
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
    'mix', nullif(jsonb_strip_nulls(jsonb_build_object('notes', nullif(v_notes, '[]'::jsonb), 'stages', nullif(v_stages, '[]'::jsonb),
      'noColor', nullif(v_mix -> 'noColor', 'false'::jsonb))), '{}'::jsonb),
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
revoke all on function private.rf_parse_standard(jsonb) from public, anon, authenticated;

-- private.rf_pair_out(numeric, jsonb) จาก 20270310010000 (+ คู่ที่มีแค่ค่าสูงสุด "ไม่เกิน 92": ต่ำกว่าไม่นับว่าหลุด)
create or replace function private.rf_pair_out(p_value numeric, p_pair jsonb)
returns text
language sql
immutable
security definer
set search_path = ''
as $$
  select case
    when p_pair ? 'min' and (p_value < (p_pair ->> 'min')::numeric or p_value > (p_pair ->> 'max')::numeric)
      then trim_scale((p_pair ->> 'min')::numeric)::text || '–' || trim_scale((p_pair ->> 'max')::numeric)::text
    when p_pair ? 'max' and not p_pair ? 'min' and p_value > (p_pair ->> 'max')::numeric
      then 'ไม่เกิน ' || trim_scale((p_pair ->> 'max')::numeric)::text
    when p_pair ? 'tol' and not private.rf_in_spec(p_value, (p_pair ->> 'target')::numeric, (p_pair ->> 'tol')::numeric, null)
      then trim_scale((p_pair ->> 'target')::numeric)::text || '±' || trim_scale((p_pair ->> 'tol')::numeric)::text end
$$;
revoke all on function private.rf_pair_out(numeric, jsonb) from public, anon, authenticated;

-- private.rf_std_spec(jsonb, text) จาก 20270310010000 (+ ขั้นฉีดเก็บข้อความของขั้นที่ 3)
create or replace function private.rf_std_spec(p_content jsonb, p_part text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_strip_nulls(case p_part
    when 'extrusion' then jsonb_build_object('rpm', p_content #> '{extrusion,rpm}',
      'innerDia', private.rf_std_pair(p_content #> '{raw,id}', 'raw'), 'outerDia', private.rf_std_pair(p_content #> '{raw,od}', 'raw'),
      'thickness', private.rf_std_pair(p_content #> '{raw,th}', 'raw'), 'width', private.rf_std_pair(p_content #> '{raw,w}', 'raw'),
      'step3', p_content -> 'step3')
    when 'mixing' then '{}'::jsonb -- ต้องใช้สูตรด้วย: private.rf_save_lots ใส่ private.rf_mix_spec แทน
    when 'oven' then jsonb_build_object('temp', p_content #> '{oven,temp}', 'time', private.rf_std_pair(p_content #> '{oven,min}', 'ovenMin'))
    else jsonb_build_object('cabinets', (
      select jsonb_agg(jsonb_build_object('temp', private.rf_std_pair(p_content #> array['hcm', 'cabinets', n.n::text, 'temp'], case when n.n < 2 then 'hcmLow' else 'hcmHigh' end),
                                          'speed', p_content #> array['hcm', 'cabinets', n.n::text, 'speed']) order by n.n)
      from generate_series(0, 3) as n(n))) end)
$$;
revoke all on function private.rf_std_spec(jsonb, text) from public, anon, authenticated;

-- ค่าเป้าหมายหนึ่งค่าของการผสม: ของใบก่อน แล้วของสูตร · ไม่มีทั้งคู่ = null (ไม่ถามค่านั้น)
create function private.rf_mix_target(p_sheet jsonb, p_recipe jsonb, p_tol numeric)
returns jsonb
language sql
immutable
security definer
set search_path = ''
as $$
  select case when coalesce(p_sheet, nullif(p_recipe, 'null'::jsonb)) is not null
    then jsonb_strip_nulls(jsonb_build_object('target', coalesce(p_sheet, p_recipe), 'tol', p_tol)) end
$$;
revoke all on function private.rf_mix_target(jsonb, jsonb, numeric) from public, anon, authenticated;

-- กติกาของหนึ่งชุดผสม (ตรงกับ rules.mixSpec): ใบมาตรฐานก่อน ค่าที่ใบไม่ให้ใช้ของสูตร
--   {stages: [{stage, mixerTemp?, dumpTemp?, mixMin?, restHours}], color?, step3?} · ค่าของขั้น = {target, tol?} หรือ {target?, max} · ไม่มีคีย์ = ไม่ต้องกรอกค่านั้น
--   ขั้น 3 ของสูตรไม่อยู่ในการผสมเมื่อใบมีขั้นที่ 3 (บันทึกตอนฉีด) · ขั้น 2 ของใบที่ไม่มีอุณหภูมิปล่อยยาง = ไม่ถาม · อุณหภูมิปล่อยยางใช้ค่าเผื่อ dump_tol ของสูตร
create function private.rf_mix_spec(p_content jsonb, p_color text, p_rec public.rf_recipes)
returns jsonb
language sql
immutable
security definer
set search_path = ''
as $$
  with steps as (
    select n.stage,
      coalesce((select t.e from jsonb_array_elements(p_rec.stages) as t(e) where t.e ->> 'stage' = n.stage::text limit 1), '{}'::jsonb) as base,
      (select t.e from jsonb_array_elements(coalesce(p_content #> '{mix,stages}', '[]'::jsonb)) as t(e) where t.e ->> 'stage' = n.stage::text limit 1) as sheet
    from generate_series(0, 3) as n(stage)
    where (n.stage in (1, 2) or exists (select 1 from jsonb_array_elements(p_rec.stages) as t(e) where t.e ->> 'stage' = n.stage::text))
      and not (n.stage = 3 and p_content ? 'step3')
  )
  select jsonb_build_object('stages', (
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('stage', s.stage,
        'mixerTemp', case when s.stage = 0 then null when s.sheet ? 'mixerMax' then jsonb_build_object('target', s.sheet -> 'mixerTemp', 'max', s.sheet -> 'mixerMax')
          else private.rf_mix_target(s.sheet -> 'mixerTemp', s.base -> 'mixerTemp', null) end,
        'dumpTemp', case when s.stage = 0 or (s.stage = 2 and s.sheet is not null and not s.sheet ? 'dumpTemp') then null
          else private.rf_mix_target(s.sheet -> 'dumpTemp', s.base -> 'dumpTemp', coalesce(p_rec.dump_tol, 0)) end,
        'mixMin', private.rf_mix_target(s.sheet -> 'mixMin', s.base -> 'mixMin', null),
        'restHours', coalesce(s.sheet -> 'restHours', to_jsonb(private.rf_stage_rest(p_rec, s.stage, s.stage = (select max(x.stage) from steps x)))))) order by s.stage)
      from steps s))
    || (case when coalesce(p_color, '') <> '' and not coalesce(p_content #> '{mix,noColor}' = 'true'::jsonb, false) then jsonb_build_object('color', p_color) else '{}'::jsonb end)
    || (case when p_content ? 'step3' then jsonb_build_object('step3', true) else '{}'::jsonb end)
$$;
revoke all on function private.rf_mix_spec(jsonb, text, public.rf_recipes) from public, anon, authenticated;

-- เวลาตาก (ชม.) หลังขั้นผสม: ล็อตที่มีใบมาตรฐานใช้ค่าที่เก็บกับล็อต · ไม่มีใบ = สูตร (private.rf_stage_rest)
create function private.rf_mix_rest(p_spec jsonb, p_rec public.rf_recipes, p_stage integer, p_last boolean)
returns numeric
language sql
immutable
security definer
set search_path = ''
as $$
  select case when p_spec is null then private.rf_stage_rest(p_rec, p_stage, p_last)
    else coalesce((select (t.e ->> 'restHours')::numeric from jsonb_array_elements(p_spec -> 'stages') as t(e) where t.e ->> 'stage' = p_stage::text limit 1), 0) end
$$;
revoke all on function private.rf_mix_rest(jsonb, public.rf_recipes, integer, boolean) from public, anon, authenticated;

-- 2. ขั้นที่ 3 ที่บันทึกพร้อมการฉีด --------------------------------------------------------------------------------------------------
-- ต้องบันทึกหรือไม่ (ตรงกับ rules.step3Due): ล็อตผสมบันทึกไปแล้ว = ไม่ถามซ้ำ · ใบตอนนี้ (p_sheet) ใบตอนผสม หรือใบเบิกจ่ายเคมีขั้น 3 = ต้องบันทึก
create function private.rf_step3_due(p_lot_no text, p_sheet boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(l.params -> 'stages') = 'array' then l.params -> 'stages' else '[]'::jsonb end) as t(e) where t.e ->> 'stage' = '3')
    and (coalesce(p_sheet, false) or coalesce((l.params #> '{std,spec}') ? 'step3', false)
      or exists (select 1 from public.rf_requisitions q cross join lateral jsonb_array_elements(q.lines) as r(e)
                 where q.is_test = (select private.bom_test_mode()) and r.e ->> 'stage' = '3'
                   and q.req_no = (select s.e ->> 'id' from jsonb_array_elements(l.sources) as s(e) where s.e ->> 'type' = 'requisition' limit 1)))
  from public.rf_lots l
  where l.is_test = (select private.bom_test_mode()) and l.lot_no = p_lot_no
$$;
revoke all on function private.rf_step3_due(text, boolean) from public, anon, authenticated;

-- ค่าที่บันทึก {added, method, temp?, min?}: ต้องยืนยันว่าใส่เคมีแล้ว · อุณหภูมิ / เวลาบังคับเมื่อข้อความของใบมีตัวเลข · ไม่กักล็อต (ใบไม่มีค่าเผื่อ)
create function private.rf_step3_values(p_sent jsonb, p_want jsonb)
returns jsonb
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  v_method text;
  v_temp numeric;
  v_min numeric;
begin
  if jsonb_typeof(p_sent) is distinct from 'object' or p_sent -> 'added' is distinct from 'true'::jsonb then raise exception 'RF_INVALID_LOT'; end if;
  v_method := private.bom_text(p_sent, 'method', 60, 1, 'RF_INVALID_LOT');
  v_temp := private.bom_num(p_sent -> 'temp', 'RF_INVALID_LOT', 0, 1000);
  v_min := private.bom_num(p_sent -> 'min', 'RF_INVALID_LOT', 0, 1440);
  if v_min = 0
     or (v_temp is null and coalesce(p_want ->> 'temp', '') ~ '[0-9]')
     or (v_min is null and coalesce(p_want ->> 'min', '') ~ '[0-9]') then
    raise exception 'RF_INVALID_LOT';
  end if;
  return jsonb_strip_nulls(jsonb_build_object('added', true, 'method', v_method, 'temp', v_temp, 'min', v_min));
end;
$$;
revoke all on function private.rf_step3_values(jsonb, jsonb) from public, anon, authenticated;

-- 3. ค่าที่วัดและการบันทึกทีละขั้น -------------------------------------------------------------------------------------------------------
-- private.rf_lot_values(...) จาก 20270310010000 (+ ล็อตผสมที่มีใบมาตรฐาน · ขั้นอบที่ไม่มีแม่พิมพ์ / สายอบ)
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
    -- ล็อตที่เริ่มด้วยใบมาตรฐาน (20270311010000 · params.std.spec จาก private.rf_mix_spec): มีเฉพาะขั้นและค่าที่ใบกำหนด · ไม่มีใบ = สูตรเหมือนเดิม
    v_espec := p_params #> '{std,spec}';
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
      select t.e into v_std from jsonb_array_elements(case when v_espec is null then v_rec.stages else v_espec -> 'stages' end) as t(e) where t.e ->> 'stage' = v_i::text;
      if v_espec is not null and v_std is null then
        if v_found then raise exception 'RF_INVALID_LOT'; end if;
        continue;
      end if;
      if not v_found then
        if v_i in (1, 2) or v_std is not null then
          if not v_batched then raise exception 'RF_INVALID_LOT'; end if;
          v_gap := true;
        end if;
        continue;
      end if;
      if v_gap then raise exception 'RF_INVALID_LOT'; end if;
      if v_espec is not null then
        v_one := jsonb_build_object('stage', v_i);
        foreach v_key in array array['mixerTemp', 'dumpTemp', 'mixMin'] loop
          continue when not v_std ? v_key;
          v_num := private.bom_num(v_el -> v_key, 'RF_INVALID_LOT', 0, case v_key when 'mixMin' then 1440 else 1000 end);
          if v_num is null or (v_key = 'mixMin' and v_num <= 0) then raise exception 'RF_INVALID_LOT'; end if;
          v_one := v_one || jsonb_build_object(v_key, v_num);
          -- กัก: เครื่องผสมเกินค่าสูงสุด (ต่ำกว่าไม่กัก) และอุณหภูมิปล่อยยางนอกค่าเผื่อ · เวลาไม่กัก
          v_range := case when v_key <> 'mixMin' then private.rf_pair_out(v_num, v_std -> v_key) end;
          if v_range is not null then
            v_reasons := v_reasons || to_jsonb(case v_key
              when 'mixerTemp' then 'เครื่องผสมขั้น ' || v_i || ' ' || trim_scale(v_num)::text || '°C เกินที่กำหนด (' || v_range || ')'
              else 'Dump temp ขั้น ' || v_i || ' ' || trim_scale(v_num)::text || '°C นอกช่วง ' || v_range end);
          end if;
        end loop;
        v_stages := v_stages || jsonb_build_array(v_one);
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
    if v_stages = '[]'::jsonb or (v_gap and p_good is not null) then raise exception 'RF_INVALID_LOT'; end if;
    v_issued := coalesce((select sum((e ->> 'actualKg')::numeric) from jsonb_array_elements(p_req.lines) e), 0);
    -- ล็อตรายชุดใช้วัตถุดิบของชุดเดียว (ยอดจ่ายจริง / จำนวนชุดของใบ)
    if v_batched then v_issued := v_issued / p_req.batches; end if;
    if p_good + p_scrap > v_issued + 0.5 then raise exception 'RF_INVALID_LOT'; end if;
    v_out := case when v_batched
      then jsonb_build_object('batchNo', (p_params ->> 'batchNo')::numeric::integer, 'batches', 1, 'stages', v_stages)
      else jsonb_build_object('stages', v_stages, 'batches', p_req.batches) end
      || (case when p_params ? 'std' then jsonb_build_object('std', p_params -> 'std') else '{}'::jsonb end);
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
        v_steps := v_steps || jsonb_build_array((v_one -> 'params') || (case when v_el ? 'moldId' then jsonb_build_object('moldId', v_el -> 'moldId') else '{}'::jsonb end));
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

-- private.rf_mix_steps(...) จาก 20270309010000 (+ ใบมาตรฐานของล็อตใน p_stored: ขั้น ค่า เวลาตาก และการยืนยันสีของขั้น 2)
create or replace function private.rf_mix_steps(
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
  -- ใบมาตรฐานของล็อต (20270311010000 · ผู้เรียกใส่ std ของเซิร์ฟเวอร์ใน p_stored เสมอ): ไม่มีคีย์ = ล็อตของหน้าเว็บรุ่นก่อน · null = ไม่มีใบ ใช้สูตร
  v_ref jsonb := case when p_stored ? 'std' then jsonb_build_object('std', p_stored -> 'std') else '{}'::jsonb end;
  v_spec jsonb := p_stored #> '{std,spec}';
begin
  if jsonb_typeof(p_sent -> 'stages') is distinct from 'array'
     or exists (select 1 from jsonb_array_elements(p_sent -> 'stages') as t(e) where jsonb_typeof(t.e) <> 'object' or coalesce(t.e ->> 'stage', '') not in ('0', '1', '2', '3')) then
    raise exception 'RF_INVALID_LOT';
  end if;
  v_max := coalesce((select max((s.e ->> 'stage')::integer) from jsonb_array_elements(v_old) as s(e)), -1);
  v_new := coalesce((select jsonb_agg(t.e order by (t.e ->> 'stage')::integer) from jsonb_array_elements(p_sent -> 'stages') as t(e)
                     where not exists (select 1 from jsonb_array_elements(v_old) as s(e) where s.e ->> 'stage' = t.e ->> 'stage')), '[]'::jsonb);
  if jsonb_array_length(v_new) = 0 or (v_new -> 0 ->> 'stage')::integer <= v_max then raise exception 'RF_INVALID_LOT'; end if;

  v_vals := private.rf_lot_values('mixing', jsonb_build_object('batchNo', coalesce(p_stored -> 'batchNo', p_sent -> 'batchNo'), 'stages', v_old || v_new) || v_ref,
                                  null, 0, null, p_req, v_ord, false);
  v_done := (v_vals ->> 'complete')::boolean;
  if v_done then
    if p_good is null then raise exception 'RF_INVALID_LOT'; end if;
    v_vals := private.rf_lot_values('mixing', jsonb_build_object('batchNo', coalesce(p_stored -> 'batchNo', p_sent -> 'batchNo'), 'stages', v_old || v_new) || v_ref,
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
    if (v_one ->> 'stage')::integer <> v_last and private.rf_mix_rest(v_spec, p_rec, (v_one ->> 'stage')::integer, false) > 0 then raise exception 'RF_RESTING'; end if;
    if v_spec is null then
      select t.e into v_std from jsonb_array_elements(p_rec.stages) as t(e) where t.e ->> 'stage' = v_one ->> 'stage';
    else
      select jsonb_object_agg(k.key, k.value -> 'target') into v_std
      from jsonb_array_elements(v_spec -> 'stages') as t(e) cross join lateral jsonb_each(t.e) as k
      where t.e ->> 'stage' = v_one ->> 'stage' and jsonb_typeof(k.value) = 'object' and k.value ? 'target';
    end if;
    select t.e into v_el from jsonb_array_elements(v_new) as t(e) where t.e ->> 'stage' = v_one ->> 'stage';
    -- ใบกำหนดสี: ขั้น 2 ต้องยืนยันว่าใส่สีนั้นแล้ว
    if v_one ->> 'stage' = '2' and v_spec ? 'color' then
      if v_el -> 'color' is distinct from v_spec -> 'color' then raise exception 'RF_INVALID_LOT'; end if;
      v_one := v_one || jsonb_build_object('color', v_spec -> 'color');
    end if;
    v_auto := v_el -> 'auto';
    v_auto := private.rf_auto_keys(v_auto, v_one, v_std, array['mixerTemp', 'dumpTemp', 'mixMin']);
    v_stages := v_stages || jsonb_build_array(v_one || jsonb_build_object('at', private.bom_ms(now()), 'by', p_by, 'machine', p_machine, 'shift', p_shift)
      || (case when v_auto is null then '{}'::jsonb else jsonb_build_object('auto', v_auto) end));
  end loop;
  return jsonb_build_object('params', (v_vals -> 'params') || jsonb_build_object('stages', v_stages), 'reasons', v_vals -> 'reasons',
    'complete', v_done, 'rest', private.rf_mix_rest(v_spec, p_rec, v_last, v_done));
end;
$$;
revoke all on function private.rf_mix_steps(jsonb, jsonb, public.rf_requisitions, public.rf_recipes, numeric, numeric, text, text, text) from public, anon, authenticated;

-- private.rf_add_step(...) จาก 20270310010000 (สายอบของ HCM ไม่บังคับ ชื่อเครื่องเป็น HCM)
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
  v_tool text;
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
    -- สายอบไม่ถามแล้ว (20270311010000): ไม่ส่ง = ไม่นับรอบ · หน้าเว็บรุ่นก่อนยังส่งมา = ต้องมีจริงและยังนับ
    v_tool := private.bom_text(p_row, 'moldId', 60, 0, 'RF_INVALID_LOT');
    if v_tool <> '' then
      select * into v_mold from public.rf_molds m where m.is_test = (select private.bom_test_mode()) and m.mold_no = v_tool for update;
      if not found then raise exception 'RF_INVALID_LOT'; end if;
    end if;
    if v_good + v_scrap > (p_old.sources #>> '{0,qty}')::numeric + 0.000000001 then raise exception 'RF_INVALID_LOT'; end if;
    -- ใบมาตรฐาน (20270310010000): std ของเซิร์ฟเวอร์ทับที่ client ส่งมาเสมอ
    v_vals := private.rf_cure_step('hcm', v_one || jsonb_build_object('std', private.rf_lot_std(v_ord, v_one -> 'std', 'hcm', p_base, p_cur, p_old.params #> '{steps,0,std}')), null, '');
    v_step := (v_vals -> 'params') || (case when v_tool <> '' then jsonb_build_object('moldId', v_mold.mold_no) else '{}'::jsonb end)
      || jsonb_build_object('at', private.bom_ms(now()), 'by', p_actor_name, 'shift', v_shift);
    v_out := p_old.params || jsonb_build_object('steps', (p_old.params -> 'steps') || jsonb_build_array(v_step));
    v_reasons := p_old.hold_reasons || (v_vals -> 'reasons');
    v_machine := coalesce(v_mold.name, 'HCM');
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

-- 4. ล็อตของสถานี ---------------------------------------------------------------------------------------------------------------------
-- private.rf_save_lots(...) จาก 20270310010000 (+ ใบมาตรฐานของชุดผสมใหม่ · ขั้นที่ 3 พร้อมการฉีด · หัวดาย / แม่พิมพ์ / สายอบไม่บังคับ
--   · ฉีดและอบด้วยสีเดิมของล็อตต้นทางไม่ทับสีที่ใบสั่งผลิตจำไว้ · นอกนั้นคงเดิม)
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
      --   ไม่มีคีย์ std = หน้าเว็บรุ่นก่อน ใช้สูตรเหมือนเดิม · หลายสี = ต้องเลือก จำไว้ที่ rf_orders.std_color (private.rf_lot_std)
      v_step := '{}'::jsonb;
      if v_params ? 'std' then
        select * into v_ord from public.rf_orders o where o.is_test = (select private.bom_test_mode()) and o.wo_no = v_order_no;
        v_std := private.rf_lot_std(v_ord, v_params -> 'std', 'mixing', p_base, p_cur);
        if v_std is not null then
          select v_std || jsonb_build_object('spec', private.rf_mix_spec(s.content, s.color, v_rec)) into v_std
          from public.rf_standards s where s.is_test = (select private.bom_test_mode()) and s.std_no = v_std ->> 'id';
        end if;
        v_step := jsonb_build_object('std', v_std);
      end if;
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
        -- ขั้นที่ 3 บันทึกพร้อมการฉีด (20270311010000): ถึงคราว = ต้องยืนยัน · ไม่ถึงคราว = null · ไม่มีคีย์ step3 = หน้าเว็บรุ่นก่อน
        if v_params ? 'step3' then
          v_due := coalesce(private.rf_step3_due(coalesce(v_slot.lot_no, v_tr.lot_no), (v_std -> 'spec') ? 'step3'), false);
          if not v_due and jsonb_typeof(v_params -> 'step3') <> 'null' then raise exception 'RF_INVALID_LOT'; end if;
          v_out := v_out || jsonb_build_object('step3', case when v_due then private.rf_step3_values(v_params -> 'step3', v_std #> '{spec,step3}') end);
        end if;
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

-- 5. แก้ไข / ยกเลิกล็อต ------------------------------------------------------------------------------------------------------------------
-- private.rf_correct_lot(...) จาก 20270310010000 (+ ใบมาตรฐานของล็อตผสม · ค่าของขั้นที่ 3 · ขั้นอบที่ไม่มีแม่พิมพ์ / สายอบ)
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
    -- ใบมาตรฐานของชุดผสม (20270311010000) ก็เช่นกัน: ตัดสินด้วย std ที่เก็บกับล็อต · สีที่ยืนยันแล้วคงอยู่กับขั้น (private.rf_merge_step)
    v_params := (v_params - 'std') || (case when v_old.params ? 'std' then jsonb_build_object('std', v_old.params -> 'std') else '{}'::jsonb end);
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
      select jsonb_agg(((case when jsonb_typeof(v_params -> 'steps' -> (t.ord - 1)::integer) = 'object' then v_params -> 'steps' -> (t.ord - 1)::integer else '{}'::jsonb end) - 'std' - 'moldId')
                       || jsonb_build_object('method', t.e -> 'method')
                       || (case when t.e ? 'moldId' then jsonb_build_object('moldId', t.e -> 'moldId') else '{}'::jsonb end)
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
  -- ขั้นที่ 3 ที่บันทึกพร้อมการฉีด (20270311010000): แก้วิธี อุณหภูมิ เวลาได้ · ล็อตที่ไม่ได้บันทึกไว้เพิ่มไม่ได้ · ไม่ส่ง = เท่าเดิม
  if v_old.stage = 'extrusion' and jsonb_typeof(v_old.params -> 'step3') = 'object' and v_params ? 'step3' then
    v_pout := v_pout || jsonb_build_object('step3', private.rf_step3_values(v_params -> 'step3', v_old.params #> '{std,spec,step3}'));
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
  if v_pout ? 'step3' then
    foreach v_key in array array['method', 'temp', 'min'] loop
      v_o := v_old.params -> 'step3' -> v_key;
      v_n := v_pout -> 'step3' -> v_key;
      if coalesce(v_o, 'null'::jsonb) <> coalesce(v_n, 'null'::jsonb) then
        v_changes := v_changes || jsonb_build_object('step3.' || v_key, jsonb_build_array(coalesce(v_o, 'null'::jsonb), coalesce(v_n, 'null'::jsonb)));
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
