-- ============================================================================
-- MNP LAB · รายงานทดสอบ MDR: MH ของ F1 = ค่าสูงสุดตั้งแต่จุดต่ำสุด และป้าย "ยางไม่สุก" (เจ้าของงานอนุมัติ 2026-12-08)
--
-- ปัญหา: กราฟ F1 บางเส้นเริ่มสูงที่วินาที 0 (ตอนปิดแม่พิมพ์) แล้วแรงบิดลดลง เดิม MH = ค่าสูงสุดของทั้งกราฟ จึงสูงเกินจริงและ t50/t90 ไม่มีค่า
--   เครื่อง MDR ใช้ ML = ค่าต่ำสุดของกราฟ (ครั้งแรกที่พบ) · MH = ค่าสูงสุดตั้งแต่จุดต่ำสุดนั้นเป็นต้นไป
--   (กติกาเดียวกับ plateauOf / private.lab_mdr_plateau_s ใน 20270214010000 และ app_lab_mdr_attach_curves ใน 20270119010000)
--   หน้าเว็บ (modules/lab-mdr-model.js cureFromCurve) เปลี่ยนเป็นกติกานี้ใน PR เดียวกัน กราฟที่ค่าสูงสุดอยู่หลังจุดต่ำสุดได้ผลเท่าเดิมทุกค่า
--
-- ก. public.app_lab_mdr_upload (ข้อ 1): เริ่มจากนิยามล่าสุด (20261219010000_lab_access_extra_ids.sql) แก้เฉพาะการตรวจ MH
--    20261215010000 (หัวไฟล์) เขียนว่า "ฐานข้อมูลตรวจว่า ML/MH ตรงกับค่าต่ำสุด/สูงสุดของกราฟ" — ตั้งแต่ migration นี้
--    ML ยังต้องตรงกับค่าต่ำสุดของกราฟ ส่วน MH ต้องตรงกับค่าสูงสุดตั้งแต่จุดต่ำสุดครั้งแรก (ความคลาดเคลื่อน 0.0005 เท่าเดิม)
--    ไฟล์ที่ค่าสูงสุดอยู่ก่อนจุดต่ำสุด: หน้าเว็บใหม่ส่ง MH หลังจุดต่ำสุด (ฐานเดิมปฏิเสธ) · หน้าเว็บเก่าส่ง MH ของทั้งกราฟ (ฐานใหม่ปฏิเสธ)
--    สิทธิ์ ด่าน security definer, search_path ว่าง, revoke/grant เหมือนเดิมทุกอย่าง
--
-- ข. "ยางไม่สุก" (F1 · ข้อ 2–4): MH − ML < 1 dNm (numeric ตรงทุกหลัก) = t50/t90 ไม่ใช่ผลวัด ไม่นับ t90 เหมือน F2 ยางไม่พองตัว
--    ใช้ตอนคำนวณเท่านั้น ไม่แก้ข้อมูล (ML/MH/t50/t90 ที่เก็บคงเดิม) · หน้าเว็บ: model.notCured (NOT_CURED_RISE = 1) ปัด MH − ML ที่ทศนิยม 6 ตำแหน่งก่อนเทียบ
--    ค่าในไฟล์มีทศนิยมไม่เกิน 6 ตำแหน่ง ผลจึงตรงกับ mh − ml < 1 แบบ numeric ทุกครั้ง
--    private.lab_mdr_trend_days (20270211010000) · public.app_lab_mdr_out_of_range (20270212010000) ไม่นับ t90 ของครั้งที่ยางไม่สุก
--    public.app_lab_mdr_cure_times (20270214010000) ไม่นับทั้ง t90 และนาทีที่กราฟนิ่ง และคืนคีย์ใหม่ not_cured (จำนวนครั้งที่ยางไม่สุก F2 = 0)
--      หน้าเว็บอ่านคำตอบของฐานข้อมูลเก่า (ไม่มี not_cured) เป็น 0 · app_lab_mdr_reference ไม่คิดช่วงในฐานข้อมูล จึงไม่เปลี่ยน
--    ทุกฟังก์ชันเริ่มจากนิยามล่าสุดบน main แก้เฉพาะเงื่อนไข t90 / คีย์ใหม่ สิทธิ์และ grant เดิม
--
-- ค. แก้ข้อมูลที่เก็บแล้ว (ข้อ 5–6 · private.lab_mdr_f1_recompute_mh เรียกหนึ่งครั้งท้ายไฟล์ · pgTAP เรียกซ้ำได้):
--    เฉพาะแถว F1 ที่ค่าสูงสุดของทั้งกราฟอยู่ก่อนจุดต่ำสุดครั้งแรก และ MH ที่เก็บสูงกว่าค่าสูงสุดหลังจุดต่ำสุดเกิน 0.0005
--    (ตรวจกับ production 2026-12-08: 9 แถว) คิด mh, ts1_s, ts2_s, t50_s, t90_s ใหม่จาก curve แบบเดียวกับ cureFromCurve · ML ไม่เปลี่ยน
--      ค่าในกราฟ (real) → numeric (Postgres แปลง real เป็น numeric ที่ 6 หลักสำคัญ = ทศนิยมตามไฟล์ เช่น 10.263 ค่า MDR มีไม่เกิน 5 หลัก)
--      MH เก็บเป็นค่านั้นตรงตัว (เหมือนที่หน้าเว็บส่งค่าจากไฟล์ตอนอัปโหลด ไม่ปัดเพิ่ม) · เกณฑ์และการเทียบเป็น double precision ของค่านั้น
--      (= Number("10.263") ของหน้าเว็บ) ML + 1 · ML + 2 · ML + 0.5·(MH − ML) · ML + 0.9·(MH − ML) · วินาที = ตำแหน่งในกราฟนับจาก 0
--      ตั้งแต่จุดต่ำสุด · ไม่ถึงเกณฑ์ = null
--    รันซ้ำได้: แถวที่แก้แล้วมี MH = ค่าสูงสุดหลังจุดต่ำสุด จึงไม่ผ่านเงื่อนไข MH เกิน 0.0005 อีก (ไม่แก้ ไม่เขียน audit ซ้ำ)
--    ร่องรอย: audit_logs หนึ่งแถวต่อแถวที่แก้ (action LAB_MDR_RECOMPUTE_MH, entity_id = id ของผล, metadata.old / metadata.new)
--      ไม่ใช้ header ของแถว (เป็นหัวไฟล์ดิบของเครื่อง) และไม่สร้างตารางใหม่
--    trigger ของตาราง: lab_only_no_access เป็น policy ของ authenticated (migration รันเป็นเจ้าของตาราง ไม่ผ่าน RLS)
--      sandbox_guard ปล่อยเมื่อ auth.uid() ว่าง (migration) · lab_mdr_tests_trend ทำงานเฉพาะ insert จึงคิดสัญญาณใหม่เอง:
--      ฟังก์ชันคิดสัญญาณแนวโน้มของสูตรที่แก้ใหม่แบบเงียบ (private.lab_mdr_trend_refresh(สูตร, 'F1', false) ไม่แจ้งเตือน)
--      และท้ายไฟล์คิดใหม่ทุกสูตรของ F1 แบบเงียบ เพราะกติกายางไม่สุกเปลี่ยนจุด t90 (เหมือนการคิดย้อนหลังของ 20270211010000)
--
-- ลำดับ deploy: apply migration นี้ที่ production (เมื่อผู้ใช้อนุมัติ) ก่อน merge หน้าเว็บ
--   ก่อน apply ตรวจว่า app_lab_mdr_upload / lab_mdr_trend_days / app_lab_mdr_out_of_range / app_lab_mdr_cure_times บน production
--   ยังเป็นนิยามของไฟล์ที่ระบุข้างบน (md5(pg_get_functiondef) เทียบกับ local) ข้อ 0 ด้านล่างตรวจรูปแบบไว้ด้วย
--
-- Rollback:
--   นำ public.app_lab_mdr_upload กลับเป็นนิยามของ 20261219010000_lab_access_extra_ids.sql;
--   นำ private.lab_mdr_trend_days กลับเป็นนิยามของ 20270211010000_lab_mdr_trend_alerts.sql;
--   นำ public.app_lab_mdr_out_of_range กลับเป็นนิยามของ 20270212010000_lab_mdr_reference_periods.sql;
--   นำ public.app_lab_mdr_cure_times กลับเป็นนิยามของ 20270214010000_lab_mdr_cure_times.sql;
--   คืนค่าข้อมูลเดิมจาก audit_logs:
--     update public.lab_mdr_tests t set mh = (a.metadata->'old'->>'mh')::numeric, ts1_s = (a.metadata->'old'->>'ts1_s')::integer,
--       ts2_s = (a.metadata->'old'->>'ts2_s')::integer, t50_s = (a.metadata->'old'->>'t50_s')::integer, t90_s = (a.metadata->'old'->>'t90_s')::integer
--     from public.audit_logs a where a.action = 'LAB_MDR_RECOMPUTE_MH' and a.entity_type = 'lab_mdr_tests' and a.entity_id = t.id::text;
--   แล้ว select private.lab_mdr_trend_refresh(formula, 'F1', false) ของทุกสูตร F1; drop function private.lab_mdr_f1_recompute_mh();
-- ============================================================================

-- 0. ตรวจฐานที่ migration นี้ต่อยอด ---------------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.lab_mdr_tests') is null or to_regclass('public.audit_logs') is null
     or to_regprocedure('public.app_lab_mdr_upload(jsonb)') is null
     or to_regprocedure('private.lab_mdr_trend_days(text,text)') is null
     or to_regprocedure('private.lab_mdr_trend_refresh(text,text,boolean)') is null
     or to_regprocedure('public.app_lab_mdr_out_of_range(text)') is null
     or to_regprocedure('public.app_lab_mdr_cure_times(text)') is null
     or to_regprocedure('private.lab_mdr_plateau_s(real[])') is null then
    raise exception 'ไม่พบตาราง/ฟังก์ชันของ LAB MDR ที่ migration นี้ต่อยอด กรุณา apply 20270214010000_lab_mdr_cure_times.sql และก่อนหน้าก่อน';
  end if;
  -- นิยามที่ถูกแทนที่ต้องยังเป็นของไฟล์ที่ระบุ ไม่เช่นนั้นการแทนที่ด้านล่างจะทับงานอื่น
  if pg_get_functiondef('public.app_lab_mdr_upload(jsonb)'::regprocedure) !~ 'abs\(v_mh - \(select max\(v\) from unnest\(v_curve\) v\)\) > 0\.0005'
     or pg_get_functiondef('public.app_lab_mdr_upload(jsonb)'::regprocedure) !~ 'private\.can_write_lab\(\)' then
    raise exception 'public.app_lab_mdr_upload(jsonb) ไม่ใช่นิยามของ 20261219010000_lab_access_extra_ids.sql (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if pg_get_functiondef('private.lab_mdr_trend_days(text,text)'::regprocedure) ~ 'p_part = ''F1''' then
    raise exception 'private.lab_mdr_trend_days มีกติกาของ F1 อยู่แล้ว (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if pg_get_functiondef('public.app_lab_mdr_out_of_range(text)'::regprocedure) !~ 'lab_mdr_reference_periods'
     or pg_get_functiondef('public.app_lab_mdr_out_of_range(text)'::regprocedure) ~ 'p_part = ''F1''' then
    raise exception 'public.app_lab_mdr_out_of_range(text) ไม่ใช่นิยามของ 20270212010000_lab_mdr_reference_periods.sql (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if pg_get_functiondef('public.app_lab_mdr_cure_times(text)'::regprocedure) !~ 'private\.lab_mdr_plateau_s'
     or pg_get_functiondef('public.app_lab_mdr_cure_times(text)'::regprocedure) ~ 'not_cured' then
    raise exception 'public.app_lab_mdr_cure_times(text) ไม่ใช่นิยามของ 20270214010000_lab_mdr_cure_times.sql (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
end $$;

-- 1. app_lab_mdr_upload: นิยามของ 20261219010000_lab_access_extra_ids.sql (ตรงกับ production) + MH = ค่าสูงสุดตั้งแต่จุดต่ำสุดครั้งแรก
create or replace function public.app_lab_mdr_upload(p_tests jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_employee uuid;
  v_item jsonb;
  v_index integer := 0;
  v_name text;
  v_part text;
  v_curve real[];
  v_ml numeric;
  v_mh numeric;
  v_points integer;
  v_first integer;
  v_inserted integer := 0;
  v_count integer;
  v_row_count integer;
  v_time_key text;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if not private.can_access_lab() then raise exception 'NOT_AUTHORIZED'; end if;
  -- ดูอย่างเดียว (ID ใน private.lab_access_employee_nos) อัปโหลดไม่ได้
  if not private.can_write_lab() then raise exception 'NOT_AUTHORIZED'; end if;
  -- โหมดทดสอบเขียนผลจริงไม่ได้ (trigger sandbox_guard ก็กันอยู่) ตรวจก่อนวนรายการ เพราะตัวจับ exception ในวนจะแปลงทุก raise เป็น LAB_MDR_INVALID_TEST
  if (private.sandbox_persona()).id is not null then raise exception 'SANDBOX_MODULE_UNSUPPORTED'; end if;
  v_employee := private.current_employee_id();
  if p_tests is null or jsonb_typeof(p_tests) <> 'array' then raise exception 'LAB_MDR_INVALID_PAYLOAD'; end if;
  v_count := jsonb_array_length(p_tests);
  if v_count not between 1 and 25 then raise exception 'LAB_MDR_INVALID_PAYLOAD'; end if;

  for v_item in select value from jsonb_array_elements(p_tests) loop
    v_index := v_index + 1;
    begin
      if jsonb_typeof(v_item) <> 'object' then raise exception 'bad item'; end if;
      v_name := btrim(v_item->>'name');
      if v_name is null or v_name !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,38}F[12]$' then raise exception 'bad name'; end if;
      v_part := right(v_name, 2);
      if coalesce(v_item->>'test_date', '') !~ '^\d{4}-\d{2}-\d{2}$'
        or coalesce(v_item->>'test_time', '') !~ '^\d{1,2}:\d{2}$'
        or (v_item->>'test_date')::date not between date '2000-01-01' and current_date + 1 then
        raise exception 'bad date';
      end if;
      if jsonb_typeof(v_item->'header') is distinct from 'object' or char_length((v_item->'header')::text) > 4000
        or (select count(*) from jsonb_object_keys(v_item->'header')) > 40 then
        raise exception 'bad header';
      end if;
      -- ตัวเลขต้องเป็น number ของ JSON (ไม่รับข้อความ) ค่า null ได้เฉพาะเวลา/VC/ผล
      if jsonb_typeof(v_item->'ml') <> 'number' or jsonb_typeof(v_item->'mh') <> 'number'
        or jsonb_typeof(v_item->'temperature_c') <> 'number' or jsonb_typeof(v_item->'set_minutes') <> 'number'
        or exists (select 1 from unnest(array['ts1_s', 'ts2_s', 't50_s', 't90_s', 'vc1', 'vc2']) k
                   where jsonb_typeof(v_item->k) not in ('number', 'null'))
        or jsonb_typeof(v_item->'result') not in ('string', 'null') then
        raise exception 'bad number';
      end if;
      v_ml := (v_item->>'ml')::numeric;
      v_mh := (v_item->>'mh')::numeric;
      if v_ml < 0 or v_mh < v_ml or v_mh > (case when v_part = 'F1' then 1000 else 10000000 end) then
        raise exception 'bad torque';
      end if;

      v_curve := null;
      if jsonb_typeof(v_item->'curve') = 'array' then
        if jsonb_array_length(v_item->'curve') not between 10 and 7201
          or exists (select 1 from jsonb_array_elements(v_item->'curve') e where jsonb_typeof(e) <> 'number')
        then
          raise exception 'bad curve';
        end if;
        select array_agg(e::text::real order by o) into v_curve
        from jsonb_array_elements(v_item->'curve') with ordinality as c(e, o);
        if exists (select 1 from unnest(v_curve) v where v not between -100 and 1000) then raise exception 'bad curve'; end if;
      elsif jsonb_typeof(v_item->'curve') is distinct from 'null' and v_item ? 'curve' then
        raise exception 'bad curve';
      end if;

      if v_part = 'F1' then
        -- การสุก: ต้องมีกราฟ และ ML = ค่าต่ำสุดของกราฟ · MH = ค่าสูงสุดตั้งแต่จุดต่ำสุดครั้งแรกเป็นต้นไป (20270215010000: ไม่นับยอดตอนปิดแม่พิมพ์
        -- ช่วงต้นกราฟ เหมือนเครื่อง MDR) เวลาทุกค่าอยู่ภายในกราฟและเรียงลำดับถูก
        if v_curve is null then raise exception 'no curve'; end if;
        v_points := cardinality(v_curve);
        select min(u.o) into v_first
        from unnest(v_curve) with ordinality as u(v, o)
        where u.v = (select min(w) from unnest(v_curve) w);
        if abs(v_ml - (select min(v) from unnest(v_curve) v)) > 0.0005
          or abs(v_mh - (select max(u.v) from unnest(v_curve) with ordinality as u(v, o) where u.o >= v_first)) > 0.0005 then
          raise exception 'torque mismatch';
        end if;
        foreach v_time_key in array array['ts1_s', 'ts2_s', 't50_s', 't90_s'] loop
          if (v_item->>v_time_key)::integer >= v_points then raise exception 'time outside curve'; end if;
        end loop;
        if (v_item->>'ts1_s')::integer > (v_item->>'ts2_s')::integer
          or (v_item->>'t50_s')::integer > (v_item->>'t90_s')::integer then
          raise exception 'time order';
        end if;
      end if;

      insert into public.lab_mdr_tests (
        test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes,
        ml, mh, ts1_s, ts2_s, t50_s, t90_s, vc1, vc2, result, curve, header, uploaded_by
      ) values (
        v_name, left(v_name, -2), v_part, btrim(v_item->>'machine_id'),
        (v_item->>'test_date')::date, (v_item->>'test_time')::time,
        (v_item->>'temperature_c')::numeric, (v_item->>'set_minutes')::numeric,
        v_ml, v_mh,
        (v_item->>'ts1_s')::integer, (v_item->>'ts2_s')::integer, (v_item->>'t50_s')::integer, (v_item->>'t90_s')::integer,
        (v_item->>'vc1')::numeric, (v_item->>'vc2')::numeric, nullif(btrim(v_item->>'result'), ''),
        v_curve, v_item->'header', v_employee
      )
      on conflict on constraint lab_mdr_tests_unique do nothing;
      get diagnostics v_row_count = row_count;
      v_inserted := v_inserted + v_row_count;
    exception
      when raise_exception or check_violation or not_null_violation or invalid_text_representation
        or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range
        or string_data_right_truncation or invalid_parameter_value or data_exception then
        -- ข้อความกลาง ๆ ไม่คืนค่าในไฟล์กลับไป บอกเฉพาะลำดับของรายการ
        raise exception 'LAB_MDR_INVALID_TEST' using detail = v_index::text;
    end;
  end loop;

  if v_inserted > 0 then
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
    values (v_employee, 'IMPORT', 'lab_mdr_tests', null,
            jsonb_build_object('received', v_count, 'inserted', v_inserted, 'duplicates', v_count - v_inserted));
  end if;
  return jsonb_build_object('received', v_count, 'inserted', v_inserted, 'duplicates', v_count - v_inserted);
end;
$$;
revoke all on function public.app_lab_mdr_upload(jsonb) from public, anon;
grant execute on function public.app_lab_mdr_upload(jsonb) to authenticated;

-- 2. private.lab_mdr_trend_days: นิยามของ 20270211010000_lab_mdr_trend_alerts.sql + F1 ยางไม่สุก (MH − ML < 1) = ไม่นับ t90
create or replace function private.lab_mdr_trend_days(p_part text, p_formula text default null)
returns table (formula text, set_minutes numeric, temperature_c numeric, metric text, test_date date, k numeric)
language sql
stable
security definer
set search_path = ''
as $$
  with base as (
    select t.formula, t.set_minutes, t.temperature_c, t.test_date, t.ml, t.mh, t.ts2_s::numeric as ts2,
           case when (p_part = 'F2' and (
                  (t.ml::double precision > 0 and t.mh::double precision - t.ml::double precision < 0.01 * t.ml::double precision)
                  or (t.t90_s is not null and t.t90_s >= t.set_minutes * 60 - 10)))
                  or (p_part = 'F1' and t.mh - t.ml < 1)
                then null else t.t90_s::numeric end as t90
    from public.lab_mdr_tests t
    where t.part = p_part and (p_formula is null or t.formula = p_formula)
  ),
  vals as (
    select b.formula, b.set_minutes, b.temperature_c, b.test_date, m.metric, round(m.value * 1000000) as micro
    from base b
    cross join lateral (values ('ml', b.ml), ('mh', b.mh), ('ts2_s', b.ts2), ('t90_s', b.t90)) as m(metric, value)
    where m.value is not null and m.value >= 0
  )
  select v.formula, v.set_minutes, v.temperature_c, v.metric, v.test_date,
         div(2 * sum(v.micro) + count(*), 2 * count(*)) as k
  from vals v
  group by v.formula, v.set_minutes, v.temperature_c, v.metric, v.test_date
$$;
revoke all on function private.lab_mdr_trend_days(text, text) from public, anon, authenticated;

-- 3. public.app_lab_mdr_out_of_range: นิยามของ 20270212010000_lab_mdr_reference_periods.sql + F1 ยางไม่สุก (MH − ML < 1) = ไม่นับ t90
--    (MH−ML และ ts2 ของครั้งนั้นยังนับเหมือนเดิม เหมือน F2 ยางไม่พองตัว)
create or replace function public.app_lab_mdr_out_of_range(p_part text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if not private.can_access_lab() then raise exception 'NOT_AUTHORIZED'; end if;
  if p_part is null or p_part not in ('F1', 'F2') then raise exception 'LAB_MDR_INVALID_PART'; end if;
  return coalesce((
    with base as (
      select t.id, t.formula, t.set_minutes, t.temperature_c, t.test_date,
             dense_rank() over (partition by t.formula order by t.test_date desc) as day_rank,
             (t.mh - t.ml)::double precision as delta,
             t.ts2_s::double precision as ts2,
             case when (p_part = 'F2' and (
                    (t.ml::double precision > 0 and t.mh::double precision - t.ml::double precision < 0.01 * t.ml::double precision)
                    or (t.t90_s is not null and t.t90_s >= t.set_minutes * 60 - 10)))
                    or (p_part = 'F1' and t.mh - t.ml < 1)
                  then null else t.t90_s::double precision end as t90
      from public.lab_mdr_tests t
      where t.part = p_part
    ),
    vals as (
      select b.id, b.formula, b.set_minutes, b.temperature_c, b.test_date, b.day_rank, m.metric, m.value
      from base b
      cross join lateral (values ('delta', b.delta), ('ts2', b.ts2), ('t90', b.t90)) as m(metric, value)
      where m.value is not null
    ),
    -- วันทดสอบของแต่ละกลุ่ม (เฉพาะวันที่มีค่าของค่านั้น): ลำดับวัน และจำนวนค่าของวันก่อนหน้า
    daily as (
      select v.formula, v.set_minutes, v.temperature_c, v.metric, v.test_date, count(*) as n
      from vals v
      group by v.formula, v.set_minutes, v.temperature_c, v.metric, v.test_date
    ),
    ranked as (
      select d.formula, d.set_minutes, d.temperature_c, d.metric, d.test_date,
             row_number() over w as day_no,
             coalesce(sum(d.n) over (w rows between unbounded preceding and 1 preceding), 0) as before_n
      from daily d
      window w as (partition by d.formula, d.set_minutes, d.temperature_c, d.metric order by d.test_date)
    ),
    settings as (
      select r.formula, r.set_minutes, r.temperature_c, r.ref_from, r.ref_to
      from public.lab_mdr_reference_periods r
      where r.active and r.part = p_part
    ),
    -- วันของช่วงอ้างอิง: ช่วงที่ตั้งไว้ของเงื่อนไขนั้น ไม่มี = อัตโนมัติ (วันที่ ≤ 2 หรือผลก่อนหน้า < 10)
    ref_days as (
      select k.formula, k.set_minutes, k.temperature_c, k.metric, k.test_date
      from ranked k
      left join settings s on s.formula = k.formula and s.set_minutes = k.set_minutes and s.temperature_c = k.temperature_c
      where (case when s.formula is not null then k.test_date between s.ref_from and s.ref_to
                  else k.day_no <= 2 or k.before_n < 10 end)
    ),
    bands as (
      select v.formula, v.set_minutes, v.temperature_c, v.metric,
             count(*) >= 10 and count(distinct v.test_date) >= 2 and max(v.value) > min(v.value)
               and coalesce(stddev_samp(v.value), 0) > 0 as has_band,
             greatest(0, avg(v.value) - 2 * coalesce(stddev_samp(v.value), 0)) as low,
             avg(v.value) + 2 * coalesce(stddev_samp(v.value), 0) as high
      from vals v
      join ref_days d on d.formula = v.formula and d.set_minutes = v.set_minutes and d.temperature_c = v.temperature_c
                     and d.metric = v.metric and d.test_date = v.test_date
      group by v.formula, v.set_minutes, v.temperature_c, v.metric
    ),
    judged as (
      select v.formula, v.id, (v.value < b.low or v.value > b.high) as is_out
      from vals v
      join bands b on b.formula = v.formula and b.set_minutes = v.set_minutes
                  and b.temperature_c = v.temperature_c and b.metric = v.metric
      where v.day_rank <= 30 and b.has_band
    ),
    per_formula as (
      select f.formula,
             case when count(j.id) > 0 then count(distinct j.id) filter (where j.is_out) end as out_count
      from (select distinct b.formula from base b) f
      left join judged j on j.formula = f.formula
      group by f.formula
    )
    select jsonb_agg(jsonb_build_object('formula', p.formula, 'count', p.out_count) order by p.formula)
    from per_formula p
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.app_lab_mdr_out_of_range(text) from public, anon;
grant execute on function public.app_lab_mdr_out_of_range(text) to authenticated;

-- 4. public.app_lab_mdr_cure_times: นิยามของ 20270214010000_lab_mdr_cure_times.sql + F1 ยางไม่สุก (MH − ML < 1)
--    ไม่นับทั้ง t90 และนาทีที่กราฟนิ่ง (เหมือน no_swell) นับแยกเป็นคีย์ใหม่ not_cured · no_curve ไม่นับครั้งที่ยางไม่สุก (เหมือนไม่นับครั้งที่ไม่พองตัว)
create or replace function public.app_lab_mdr_cure_times(p_part text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if not private.can_access_lab() then raise exception 'NOT_AUTHORIZED'; end if;
  if p_part is null or p_part not in ('F1', 'F2') then raise exception 'LAB_MDR_INVALID_PART'; end if;
  return coalesce((
    with measured as (
      select t.formula, t.set_minutes, t.temperature_c, t.test_date, f.no_swell, f.not_cured,
             case when f.no_swell or f.not_cured then null else t.t90_s end as t90_s,
             t.curve is not null as has_curve,
             array_length(t.curve, 1) - 1 - 300 as hold_s,
             case when f.no_swell or f.not_cured or t.curve is null then null else private.lab_mdr_plateau_s(t.curve) end as reach_s
      from public.lab_mdr_tests t
      cross join lateral (
        select coalesce(p_part = 'F2' and (
                 (t.ml::double precision > 0 and t.mh::double precision - t.ml::double precision < 0.01 * t.ml::double precision)
                 or (t.t90_s is not null and t.t90_s >= t.set_minutes * 60 - 10)), false) as no_swell,
               coalesce(p_part = 'F1' and t.mh - t.ml < 1, false) as not_cured
      ) f
      where t.part = p_part
    ),
    grouped as (
      select m.formula, m.set_minutes, m.temperature_c,
             count(*)::integer as tests, max(m.test_date) as last_date,
             count(m.t90_s)::integer as t90_n, round(avg(m.t90_s))::integer as t90_avg, max(m.t90_s) as t90_max,
             (count(*) filter (where m.reach_s <= m.hold_s))::integer as plateau_n,
             round(avg(m.reach_s) filter (where m.reach_s <= m.hold_s))::integer as plateau_avg,
             max(m.reach_s) filter (where m.reach_s <= m.hold_s) as plateau_max,
             (count(*) filter (where m.reach_s > m.hold_s))::integer as not_flat,
             (count(*) filter (where m.no_swell))::integer as no_swell,
             (count(*) filter (where m.not_cured))::integer as not_cured,
             (count(*) filter (where not m.no_swell and not m.not_cured and not m.has_curve))::integer as no_curve
      from measured m
      group by m.formula, m.set_minutes, m.temperature_c
    )
    select jsonb_agg(jsonb_build_object(
             'formula', g.formula, 'set_minutes', g.set_minutes, 'temperature_c', g.temperature_c,
             'tests', g.tests, 'last_date', g.last_date,
             't90_n', g.t90_n, 't90_avg', g.t90_avg, 't90_max', g.t90_max,
             'plateau_n', g.plateau_n, 'plateau_avg', g.plateau_avg, 'plateau_max', g.plateau_max,
             'not_flat', g.not_flat, 'no_swell', g.no_swell, 'not_cured', g.not_cured, 'no_curve', g.no_curve)
           order by g.formula, g.last_date desc, g.tests desc, g.set_minutes nulls last, g.temperature_c nulls last)
    from grouped g
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.app_lab_mdr_cure_times(text) from public, anon;
grant execute on function public.app_lab_mdr_cure_times(text) to authenticated;

-- 5. คิด MH และเวลาของ F1 ที่เก็บแล้วใหม่ ----------------------------------------------------------------------------
-- คืนจำนวนแถวที่แก้ · เฉพาะแถว F1 ที่ค่าสูงสุดของทั้งกราฟ (real) สูงกว่าทุกจุดตั้งแต่จุดต่ำสุดครั้งแรก และ MH ที่เก็บสูงกว่าค่าสูงสุดหลังจุดต่ำสุดเกิน 0.0005
-- กราฟที่มีจุดว่างหรือค่านอก −100…1,000 (การอัปโหลดไม่รับอยู่แล้ว) ข้าม · ไม่ใช่ security definer: เรียกได้เฉพาะเจ้าของฐานข้อมูล (migration / pgTAP)
create or replace function private.lab_mdr_f1_recompute_mh()
returns integer
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_row record;
  v_vals numeric[];
  v_low integer;
  v_ml numeric;
  v_mh numeric;
  v_ml_d double precision;
  v_mh_d double precision;
  v_ts1 integer;
  v_ts2 integer;
  v_t50 integer;
  v_t90 integer;
  v_fixed integer := 0;
  v_formulas text[] := '{}'::text[];
  v_formula text;
begin
  for v_row in
    select t.id, t.formula, t.mh, t.ts1_s, t.ts2_s, t.t50_s, t.t90_s, t.curve
    from public.lab_mdr_tests t
    where t.part = 'F1'
      and t.curve is not null
      and cardinality(t.curve) > 0
      and not exists (select 1 from unnest(t.curve) as c(v) where c.v is null or not (c.v between -100 and 1000))
      and (select max(c.v) from unnest(t.curve) as c(v))
          > (select max(u.v)
             from unnest(t.curve) with ordinality as u(v, o)
             where u.o >= (select f.o from unnest(t.curve) with ordinality as f(v, o) order by f.v, f.o limit 1))
    order by t.id
    for update of t
  loop
    -- ค่าในกราฟเป็น numeric (real → numeric ของ Postgres = 6 หลักสำคัญ ได้ทศนิยมตามไฟล์ เช่น 10.263)
    select array_agg(u.v::numeric order by u.o) into v_vals
    from unnest(v_row.curve) with ordinality as u(v, o);
    -- จุดต่ำสุดครั้งแรก (ตำแหน่งเริ่ม 1) แล้วค่าสูงสุดตั้งแต่จุดนั้น
    select min(u.o)::integer into v_low
    from unnest(v_vals) with ordinality as u(v, o)
    where u.v = (select min(w) from unnest(v_vals) as w);
    v_ml := v_vals[v_low];
    select max(u.v) into v_mh
    from unnest(v_vals) with ordinality as u(v, o)
    where u.o >= v_low;
    -- แก้แล้ว (MH ที่เก็บ = ค่าสูงสุดหลังจุดต่ำสุด) = ข้าม: รันซ้ำไม่เปลี่ยนอะไร
    if not (v_row.mh - v_mh > 0.0005) then
      continue;
    end if;

    -- เหมือน cureFromCurve ของหน้าเว็บ: เทียบเป็น double precision · วินาที = ตำแหน่งนับจาก 0 ตั้งแต่จุดต่ำสุด · ไม่ถึงเกณฑ์ = null
    v_ml_d := v_ml::double precision;
    v_mh_d := v_mh::double precision;
    select min(u.o)::integer - 1 into v_ts1
    from unnest(v_vals) with ordinality as u(v, o)
    where u.o >= v_low and u.v::double precision >= v_ml_d + 1;
    select min(u.o)::integer - 1 into v_ts2
    from unnest(v_vals) with ordinality as u(v, o)
    where u.o >= v_low and u.v::double precision >= v_ml_d + 2;
    select min(u.o)::integer - 1 into v_t50
    from unnest(v_vals) with ordinality as u(v, o)
    where u.o >= v_low and u.v::double precision >= v_ml_d + (50::double precision / 100) * (v_mh_d - v_ml_d);
    select min(u.o)::integer - 1 into v_t90
    from unnest(v_vals) with ordinality as u(v, o)
    where u.o >= v_low and u.v::double precision >= v_ml_d + (90::double precision / 100) * (v_mh_d - v_ml_d);

    update public.lab_mdr_tests t
    set mh = v_mh, ts1_s = v_ts1, ts2_s = v_ts2, t50_s = v_t50, t90_s = v_t90
    where t.id = v_row.id;
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
    values (null, 'LAB_MDR_RECOMPUTE_MH', 'lab_mdr_tests', v_row.id::text,
            jsonb_build_object(
              'rule', 'F1 MH = max at or after the first minimum (20270215010000)',
              'old', jsonb_build_object('mh', v_row.mh, 'ts1_s', v_row.ts1_s, 'ts2_s', v_row.ts2_s, 't50_s', v_row.t50_s, 't90_s', v_row.t90_s),
              'new', jsonb_build_object('mh', v_mh, 'ts1_s', v_ts1, 'ts2_s', v_ts2, 't50_s', v_t50, 't90_s', v_t90)));
    v_fixed := v_fixed + 1;
    if not (v_row.formula = any (v_formulas)) then
      v_formulas := v_formulas || v_row.formula;
    end if;
  end loop;

  -- trigger ของสัญญาณแนวโน้มทำงานเฉพาะ insert: คิดสัญญาณของสูตรที่แก้ใหม่เอง แบบเงียบ (ไม่แจ้งเตือน)
  foreach v_formula in array v_formulas loop
    perform private.lab_mdr_trend_refresh(v_formula, 'F1', false);
  end loop;
  return v_fixed;
end;
$$;
revoke all on function private.lab_mdr_f1_recompute_mh() from public, anon, authenticated;

-- 6. แก้ข้อมูลหนึ่งครั้ง แล้วคิดสัญญาณแนวโน้มของทุกสูตร F1 ใหม่แบบเงียบ (กติกายางไม่สุกเปลี่ยนจุด t90) ------------------------------
do $$
declare
  v_fixed integer;
  v_formula text;
begin
  v_fixed := private.lab_mdr_f1_recompute_mh();
  raise notice 'lab_mdr_f1_recompute_mh: % F1 results recomputed', v_fixed;
  for v_formula in select distinct t.formula from public.lab_mdr_tests t where t.part = 'F1' order by t.formula loop
    perform private.lab_mdr_trend_refresh(v_formula, 'F1', false);
  end loop;
end $$;
