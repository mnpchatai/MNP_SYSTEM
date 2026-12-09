-- ============================================================================
-- MNP LAB · รายงานทดสอบ MDR: เก็บและแสดง t100 (เจ้าของงานขอ 2026-12-08 "แก้ไขให้แสดงค่า T100 ด้วย")
--
-- t100 = เวลา (วินาที) ที่แรงบิดถึง MH
--   F1 (การสุก มีกราฟทุก 1 วินาที): วินาทีแรกตั้งแต่จุดต่ำสุดครั้งแรกที่แรงบิด ≥ MH · MH = ค่าสูงสุดของกราฟตั้งแต่จุดต่ำสุดนั้น
--     (กติกาเดียวกับ cureFromCurve ของหน้าเว็บ และ MH ใน 20270215010000_lab_mdr_f1_mh_after_min.sql)
--     ตรวจกับ production 2026-12-08: ตรงกับ T100 ในหัวไฟล์ของเครื่องทุกแถวที่เครื่องเขียนค่าไว้ (201 แถว)
--     เครื่องเขียน 0:00 ไว้ 11 แถวที่ยางสุก ยังใช้ค่าจากกราฟ
--   F2 (การพองตัว ไฟล์ผลไม่มีกราฟ): จากหัวไฟล์ (คอลัมน์ header) T100 · หัวไฟล์ที่ชื่อ T เลื่อน (มี T10 ไม่มี T100: ชื่อ T10 T30 T50 T90
--     = ค่าจริง T30 T50 T90 T100) ใช้ T90 · "m:ss" (นาที 1–3 หลัก วินาที 2 หลัก ตัดช่องว่าง) · 0:00 หรืออ่านไม่ได้ = null
--     (กติกาเดียวกับ headerTimes / parseClock ของหน้าเว็บ) กราฟ F2 ที่แนบทีหลัง (app_lab_mdr_attach_curves) ไม่เปลี่ยน t100
--
-- 1. public.lab_mdr_tests.t100_s integer (null ได้) + check lab_mdr_tests_t100_s_range (0–36000 เหมือน ts1/ts2/t50/t90) · เพิ่มซ้ำได้ (if not exists)
-- 2. private.lab_mdr_t100(part, curve, header): กติกาข้างบน immutable search_path ว่าง ไม่ใช่ security definer · revoke จาก public/anon/authenticated
--    F1 เทียบกับค่าสูงสุดจริงของกราฟ (real) ที่คิดในฟังก์ชัน ไม่ใช่ mh ที่เก็บ (numeric): real กับ numeric เท่ากันไม่ตรงทุกบิต (เช่น mh 11.5028)
-- 3. เติมค่าแถวเดิม: private.lab_mdr_t100_backfill() แก้เฉพาะแถวที่ t100_s ต่างจากค่าของ private.lab_mdr_t100 (รันซ้ำ = 0 แถว)
--    เรียกหนึ่งครั้งท้ายข้อนี้ · audit_logs หนึ่งแถวสรุปเมื่อมีแถวที่แก้ (action LAB_MDR_BACKFILL_T100, metadata.updated = จำนวน)
--      ไม่เขียนหนึ่งแถวต่อผล เพราะค่าเดิมเป็น null ทุกแถว (คอลัมน์ใหม่) ไม่มีค่าเดิมให้เก็บ
--    trigger ของตาราง: sandbox_guard ปล่อยเมื่อ auth.uid() ว่าง (migration) · lab_mdr_tests_trend ทำงานเฉพาะ insert และ t100 ไม่อยู่ในสัญญาณแนวโน้ม
--      · lab_only_no_access เป็น policy ของ authenticated (migration รันเป็นเจ้าของตาราง ไม่ผ่าน RLS)
-- 4. public.app_lab_mdr_upload: เริ่มจากนิยามล่าสุด (20270215010000_lab_mdr_f1_mh_after_min.sql) แก้เฉพาะ
--    รับคีย์ t100_s (number หรือ null ตรวจแบบเดียวกับเวลาอื่น) · F1: t100_s < จำนวนจุดของกราฟ และ t90_s ≤ t100_s เมื่อมีทั้งคู่
--    เก็บ coalesce(ค่าที่ส่งมา, private.lab_mdr_t100(...)) หน้าเว็บเก่าที่ยังไม่ส่ง t100_s จึงยังได้ค่า · สิทธิ์ ด่าน revoke/grant เหมือนเดิม
-- 5. public.app_lab_mdr_feed: เริ่มจากนิยามล่าสุด (20270205010000_lab_mdr_batch_lot.sql) เพิ่มเฉพาะคีย์ t100_s ต่อจาก t90_s · grant เหมือนเดิม
-- t100 ไม่อยู่ในกราฟแนวโน้ม ช่วงอ้างอิง สัญญาณแนวโน้ม นอกช่วงอ้างอิง หรือเวลาทดสอบแนะนำ: ฟังก์ชันเหล่านั้นไม่เปลี่ยน
--
-- ลำดับ deploy: หน้าเว็บทำงานได้ทั้งกับฐานเก่าและฐานใหม่ (ฟีดไม่มี t100_s = ไม่มีคอลัมน์ t100 · ฐานเก่าไม่อ่านคีย์ t100_s ที่ส่งมา)
--   แต่ t100 จะแสดงเมื่อ apply migration นี้ที่ production แล้วเท่านั้น (เมื่อผู้ใช้อนุมัติ) · ก่อน apply ตรวจว่า app_lab_mdr_upload / app_lab_mdr_feed
--   บน production ยังเป็นนิยามของไฟล์ที่ระบุข้างบน (md5(pg_get_functiondef) เทียบกับ local) ข้อ 0 ด้านล่างตรวจรูปแบบไว้ด้วย
--
-- Rollback:
--   นำ public.app_lab_mdr_upload กลับเป็นนิยามของ 20270215010000_lab_mdr_f1_mh_after_min.sql;
--   นำ public.app_lab_mdr_feed กลับเป็นนิยามของ 20270205010000_lab_mdr_batch_lot.sql;
--   drop function private.lab_mdr_t100_backfill(); drop function private.lab_mdr_t100(text, real[], jsonb);
--   alter table public.lab_mdr_tests drop constraint lab_mdr_tests_t100_s_range, drop column t100_s;
--   (ค่า t100 คิดใหม่ได้จาก curve / header ที่เก็บอยู่ ไม่มีข้อมูลเดิมถูกแก้) แถว audit_logs ของ LAB_MDR_BACKFILL_T100 คงไว้เป็นประวัติได้
-- ============================================================================

-- 0. ตรวจฐานที่ migration นี้ต่อยอด ---------------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.lab_mdr_tests') is null or to_regclass('public.audit_logs') is null
     or to_regprocedure('public.app_lab_mdr_upload(jsonb)') is null
     or to_regprocedure('public.app_lab_mdr_feed(text,text,date)') is null then
    raise exception 'ไม่พบตาราง/ฟังก์ชันของ LAB MDR ที่ migration นี้ต่อยอด กรุณา apply 20270215010000_lab_mdr_f1_mh_after_min.sql และก่อนหน้าก่อน';
  end if;
  -- นิยามที่ถูกแทนที่ต้องยังเป็นของไฟล์ที่ระบุ (หรือของ migration นี้เมื่อรันซ้ำ) ไม่เช่นนั้นการแทนที่ด้านล่างจะทับงานอื่น
  if pg_get_functiondef('public.app_lab_mdr_upload(jsonb)'::regprocedure) !~ 'where u\.o >= v_first\)\) > 0\.0005'
     or pg_get_functiondef('public.app_lab_mdr_upload(jsonb)'::regprocedure) !~ 'private\.can_write_lab\(\)' then
    raise exception 'public.app_lab_mdr_upload(jsonb) ไม่ใช่นิยามของ 20270215010000_lab_mdr_f1_mh_after_min.sql (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if pg_get_functiondef('public.app_lab_mdr_feed(text,text,date)'::regprocedure) !~ '''lot_report_id'', t\.lot_report_id'
     or pg_get_functiondef('public.app_lab_mdr_feed(text,text,date)'::regprocedure) !~ '''start_torque'', t\.curve\[1\]' then
    raise exception 'public.app_lab_mdr_feed(text,text,date) ไม่ใช่นิยามของ 20270205010000_lab_mdr_batch_lot.sql (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
end $$;

-- 1. คอลัมน์ t100_s ---------------------------------------------------------------------------------------------------
alter table public.lab_mdr_tests add column if not exists t100_s integer;
do $$
begin
  if not exists (select 1 from pg_constraint
                 where conrelid = 'public.lab_mdr_tests'::regclass and conname = 'lab_mdr_tests_t100_s_range') then
    alter table public.lab_mdr_tests add constraint lab_mdr_tests_t100_s_range check (t100_s between 0 and 36000);
  end if;
end $$;
comment on column public.lab_mdr_tests.t100_s is
  'วินาทีที่แรงบิดถึง MH: F1 จากกราฟ (ตั้งแต่จุดต่ำสุด) · F2 จากหัวไฟล์ (T100 หรือ T90 ของหัวไฟล์ที่ชื่อเลื่อน) · null = ไม่มีค่า (private.lab_mdr_t100)';

-- 2. กติกา t100 -------------------------------------------------------------------------------------------------------
-- p_part = 'F1' และมีกราฟ: ตำแหน่ง (ordinality เริ่ม 1) ของจุดต่ำสุดครั้งแรก → ค่าสูงสุด (real) ตั้งแต่จุดนั้น → วินาที = ตำแหน่งแรกที่ ≥ ค่านั้น − 1
--   จุดว่าง (null) ข้าม (การอัปโหลดไม่รับอยู่แล้ว)
-- อย่างอื่น: หัวไฟล์ T100 · ไม่มี T100 แต่มี T10 = T90 · ไม่มีทั้งคู่ = null · "m:ss" นาที 1–3 หลัก วินาที 00–59 (ตัวเลข ASCII เหมือน \d ของหน้าเว็บ)
create or replace function private.lab_mdr_t100(p_part text, p_curve real[], p_header jsonb)
returns integer
language plpgsql
immutable
parallel safe
set search_path = ''
as $$
declare
  v_low bigint;
  v_high real;
  v_clock text;
  v_match text[];
  v_seconds integer;
begin
  if p_part = 'F1' and p_curve is not null and cardinality(p_curve) > 0 then
    select u.o into v_low
    from unnest(p_curve) with ordinality as u(v, o)
    where u.v is not null
    order by u.v, u.o
    limit 1;
    if v_low is null then
      return null;
    end if;
    select max(u.v) into v_high
    from unnest(p_curve) with ordinality as u(v, o)
    where u.o >= v_low;
    return (select (min(u.o) - 1)::integer
            from unnest(p_curve) with ordinality as u(v, o)
            where u.o >= v_low and u.v >= v_high);
  end if;

  if p_header is null or jsonb_typeof(p_header) <> 'object' then
    return null;
  end if;
  if p_header ? 'T100' then
    v_clock := p_header->>'T100';
  elsif p_header ? 'T10' then
    v_clock := p_header->>'T90';
  else
    return null;
  end if;
  v_match := regexp_match(coalesce(v_clock, ''), '^\s*([0-9]{1,3}):([0-5][0-9])\s*$');
  if v_match is null then
    return null;
  end if;
  v_seconds := v_match[1]::integer * 60 + v_match[2]::integer;
  return nullif(v_seconds, 0);
end;
$$;
revoke all on function private.lab_mdr_t100(text, real[], jsonb) from public, anon, authenticated;

-- 3. เติม t100 ของแถวเดิม ---------------------------------------------------------------------------------------------
-- คืนจำนวนแถวที่แก้ · แก้เฉพาะแถวที่ t100_s ต่างจาก private.lab_mdr_t100 (is distinct from: null ↔ ค่า นับว่าต่าง) รันซ้ำ = 0 และไม่เขียน audit
-- ไม่ใช่ security definer: เรียกได้เฉพาะเจ้าของฐานข้อมูล (migration / pgTAP)
create or replace function private.lab_mdr_t100_backfill()
returns integer
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_updated integer;
begin
  update public.lab_mdr_tests t
  set t100_s = private.lab_mdr_t100(t.part, t.curve, t.header)
  where t.t100_s is distinct from private.lab_mdr_t100(t.part, t.curve, t.header);
  get diagnostics v_updated = row_count;
  if v_updated > 0 then
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
    values (null, 'LAB_MDR_BACKFILL_T100', 'lab_mdr_tests', null,
            jsonb_build_object('rule', 'F1 t100 = first second at or after the first minimum where torque >= MH; F2 = header T100 (T90 when shifted) (20270217010000)',
                               'updated', v_updated));
  end if;
  return v_updated;
end;
$$;
revoke all on function private.lab_mdr_t100_backfill() from public, anon, authenticated;

do $$
begin
  raise notice 'lab_mdr_t100_backfill: % results updated', private.lab_mdr_t100_backfill();
end $$;

-- 4. app_lab_mdr_upload: นิยามของ 20270215010000_lab_mdr_f1_mh_after_min.sql + รับและเก็บ t100_s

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
        or exists (select 1 from unnest(array['ts1_s', 'ts2_s', 't50_s', 't90_s', 't100_s', 'vc1', 'vc2']) k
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
        foreach v_time_key in array array['ts1_s', 'ts2_s', 't50_s', 't90_s', 't100_s'] loop
          if (v_item->>v_time_key)::integer >= v_points then raise exception 'time outside curve'; end if;
        end loop;
        -- 20270217010000: t100 (ถึง MH) ไม่ก่อน t90 (ถึง 90% ของช่วง) เมื่อมีทั้งคู่
        if (v_item->>'ts1_s')::integer > (v_item->>'ts2_s')::integer
          or (v_item->>'t50_s')::integer > (v_item->>'t90_s')::integer
          or (v_item->>'t90_s')::integer > (v_item->>'t100_s')::integer then
          raise exception 'time order';
        end if;
      end if;

      insert into public.lab_mdr_tests (
        test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes,
        ml, mh, ts1_s, ts2_s, t50_s, t90_s, t100_s, vc1, vc2, result, curve, header, uploaded_by
      ) values (
        v_name, left(v_name, -2), v_part, btrim(v_item->>'machine_id'),
        (v_item->>'test_date')::date, (v_item->>'test_time')::time,
        (v_item->>'temperature_c')::numeric, (v_item->>'set_minutes')::numeric,
        v_ml, v_mh,
        (v_item->>'ts1_s')::integer, (v_item->>'ts2_s')::integer, (v_item->>'t50_s')::integer, (v_item->>'t90_s')::integer,
        -- 20270217010000: หน้าเว็บก่อน t100 ไม่ส่งคีย์นี้ = คิดจากกราฟ (F1) / หัวไฟล์ (F2) ด้วยกติกาเดียวกัน
        coalesce((v_item->>'t100_s')::integer, private.lab_mdr_t100(v_part, v_curve, v_item->'header')),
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

-- 5. app_lab_mdr_feed: นิยามของ 20270205010000_lab_mdr_batch_lot.sql + คีย์ t100_s ต่อจาก t90_s
create or replace function public.app_lab_mdr_feed(p_part text, p_formula text default null, p_date date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_formula text := nullif(btrim(p_formula), '');
  v_date date;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if not private.can_access_lab() then raise exception 'NOT_AUTHORIZED'; end if;
  if p_part is null or p_part not in ('F1', 'F2') then raise exception 'LAB_MDR_INVALID_PART'; end if;
  if v_formula is not null and char_length(v_formula) > 40 then raise exception 'LAB_MDR_INVALID_FORMULA'; end if;
  if v_formula is not null then
    select coalesce(
      (select t.test_date from public.lab_mdr_tests t
        where t.part = p_part and t.formula = v_formula and t.test_date = p_date limit 1),
      (select max(t.test_date) from public.lab_mdr_tests t where t.part = p_part and t.formula = v_formula)
    ) into v_date;
  end if;
  return jsonb_build_object(
    'formulas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'formula', f.formula, 'tests', f.tests, 'days', f.days,
               'first_date', f.first_date, 'last_date', f.last_date) order by f.formula)
      from (
        select t.formula, count(*)::integer as tests, count(distinct t.test_date)::integer as days,
               min(t.test_date) as first_date, max(t.test_date) as last_date
        from public.lab_mdr_tests t where t.part = p_part group by t.formula
      ) f
    ), '[]'::jsonb),
    'tests', case when v_formula is null then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', t.id, 'machine_id', t.machine_id, 'test_date', t.test_date,
               'test_time', to_char(t.test_time, 'HH24:MI'), 'temperature_c', t.temperature_c,
               'set_minutes', t.set_minutes, 'ml', t.ml, 'mh', t.mh, 'ts1_s', t.ts1_s, 'ts2_s', t.ts2_s,
               't50_s', t.t50_s, 't90_s', t.t90_s, 't100_s', t.t100_s, 'vc1', t.vc1, 'vc2', t.vc2, 'result', t.result,
               'start_torque', t.curve[1],
               'production_date', t.production_date, 'lot_mill', t.lot_mill, 'lot_strand', t.lot_strand,
               'lot_specimen', t.lot_specimen, 'lot_report_id', t.lot_report_id)
             order by t.test_date desc, t.test_time, t.machine_id)
      from public.lab_mdr_tests t where t.part = p_part and t.formula = v_formula
    ), '[]'::jsonb) end,
    'curve_date', v_date,
    'curves', case when v_date is null then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'curve', to_jsonb(t.curve)) order by t.test_time, t.machine_id)
      from public.lab_mdr_tests t
      where t.part = p_part and t.formula = v_formula and t.test_date = v_date and t.curve is not null
    ), '[]'::jsonb) end
  );
end;
$$;
revoke all on function public.app_lab_mdr_feed(text, text, date) from public, anon;
grant execute on function public.app_lab_mdr_feed(text, text, date) to authenticated;
