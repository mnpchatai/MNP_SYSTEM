-- ============================================================================
-- MNP LAB · รายงานทดสอบ MDR: t100 ที่เครื่องเขียน 0:00 (เจ้าของงานตัดสิน 2026-12-09)
--
-- เดิม (20270217010000_lab_mdr_t100.sql): หัวไฟล์ T100 0:00 = null (F2 แสดง "–") · F1 ใช้ค่าจากกราฟแทน
-- ใหม่: เครื่องเขียน T100 เป็น 0:00 = เก็บ t100_s = 0 ทั้ง F1 และ F2 · หน้าเว็บแสดง "0:00" สีเทาและไม่นับใน AVG/SD
--   (t100 ไม่อยู่ในกราฟแนวโน้ม ช่วงอ้างอิง สัญญาณแนวโน้ม นอกช่วงอ้างอิง และเวลาทดสอบแนะนำอยู่แล้ว: ฟังก์ชันเหล่านั้นไม่เปลี่ยน)
--   เวลาอื่น (ts1/ts2/t50/t90) 0:00 ยังเป็น null เหมือนเดิม
--
-- 1. private.lab_mdr_t100(part, curve, header): เริ่มจากนิยามของ 20270217010000 แก้ลำดับ
--    อ่านนาฬิกาในหัวไฟล์ก่อน (T100 · หัวไฟล์ชื่อเลื่อน = มี T10 ไม่มี T100 ใช้ T90 · "m:ss" รูปแบบเดิม) ได้ 0 วินาที = คืน 0 (F1 ด้วย: แทนค่าจากกราฟเฉพาะกรณีนี้)
--    ไม่ใช่ 0: F1 ที่มีกราฟ = ค่าจากกราฟเหมือนเดิม · อย่างอื่น = วินาทีจากหัวไฟล์ · ไม่มี/อ่านไม่ได้ = null
--    immutable search_path ว่าง ไม่ใช่ security definer · revoke จาก public/anon/authenticated เหมือนเดิม
-- 2. public.app_lab_mdr_upload: เริ่มจากนิยามของ 20270217010000 แก้เฉพาะค่า t100 ที่เก็บ
--    กติกาได้ 0 = เก็บ 0 ไม่ว่าหน้าเว็บส่งอะไรมา · อย่างอื่น = coalesce(ค่าที่ส่งมา, กติกา) เหมือนเดิม
--    การตรวจค่าที่ส่งมา (เวลาอยู่ในกราฟ t90 ≤ t100) ไม่เปลี่ยน: หน้าเว็บยังส่งค่าจากกราฟ/หัวไฟล์เหมือนเดิม · สิทธิ์ ด่าน revoke/grant เหมือนเดิม
-- 3. เติมค่าแถวเดิม: private.lab_mdr_t100_backfill() (แทนนิยามของ 20270217010000) แก้เฉพาะแถวที่ t100_s ต่างจากกติกาใหม่ (รันซ้ำ = 0 แถว)
--    เรียกหนึ่งครั้งท้ายข้อนี้ · audit_logs หนึ่งแถวสรุปเมื่อมีแถวที่แก้ (action LAB_MDR_BACKFILL_T100, metadata.updated = จำนวน,
--      metadata.rows = [{id, old, new}] ทุกแถวที่แก้: F1 มีค่าเดิมจากกราฟ จึงเก็บค่าเดิมไว้ · production 2026-12-09 คาดว่า ~41 แถว: F1 11 F2 30)
--    trigger ของตาราง: sandbox_guard ปล่อยเมื่อ auth.uid() ว่าง (migration) · lab_mdr_tests_trend ทำงานเฉพาะ insert และ t100 ไม่อยู่ในสัญญาณแนวโน้ม
-- 4. comment ของคอลัมน์ t100_s · app_lab_mdr_feed คืน t100_s อยู่แล้ว ไม่เปลี่ยน · check 0–36000 รับ 0 อยู่แล้ว
--
-- ลำดับ deploy: merge หน้าเว็บก่อน แล้วจึง apply migration นี้ (หน้าเว็บใหม่ทำงานได้ทั้งกับฐานเก่าและฐานใหม่: ฐานเก่าไม่มีแถวที่ t100_s = 0
--   และหน้าเว็บส่งค่าเหมือนเดิม · ส่วนหน้าเว็บก่อน 20270218010000 นับ 0 เป็นค่าจริงใน AVG/SD ถ้าเจอฐานใหม่)
--   แต่ "0:00" จะแสดงเมื่อ apply migration นี้ที่ production แล้วเท่านั้น (เมื่อผู้ใช้อนุมัติ) · ก่อน apply ตรวจว่า
--   private.lab_mdr_t100 / private.lab_mdr_t100_backfill / public.app_lab_mdr_upload บน production ยังเป็นนิยามของ 20270217010000_lab_mdr_t100.sql
--   (md5(pg_get_functiondef) เทียบกับ local) ข้อ 0 ด้านล่างตรวจรูปแบบไว้ด้วย
--
-- Rollback:
--   นำ private.lab_mdr_t100, private.lab_mdr_t100_backfill และ public.app_lab_mdr_upload กลับเป็นนิยามของ 20270217010000_lab_mdr_t100.sql
--   แล้วเรียก private.lab_mdr_t100_backfill() หนึ่งครั้ง (แถว 0 กลับเป็นค่าจากกราฟ/null ตามกติกาเดิม) ·
--   ค่าเดิมของแต่ละแถวอยู่ใน audit_logs (LAB_MDR_BACKFILL_T100 ของ migration นี้ metadata.rows) · แถว audit คงไว้เป็นประวัติได้
-- ============================================================================

-- 0. ตรวจฐานที่ migration นี้ต่อยอด ---------------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.lab_mdr_tests') is null or to_regclass('public.audit_logs') is null
     or to_regprocedure('public.app_lab_mdr_upload(jsonb)') is null
     or to_regprocedure('private.lab_mdr_t100(text,real[],jsonb)') is null
     or to_regprocedure('private.lab_mdr_t100_backfill()') is null
     or not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'lab_mdr_tests' and column_name = 't100_s') then
    raise exception 'ไม่พบคอลัมน์/ฟังก์ชัน t100 ของ LAB MDR ที่ migration นี้ต่อยอด กรุณา apply 20270217010000_lab_mdr_t100.sql และก่อนหน้าก่อน';
  end if;
  -- นิยามที่ถูกแทนที่ต้องยังเป็นของ 20270217010000 (หรือของ migration นี้เมื่อรันซ้ำ) ไม่เช่นนั้นการแทนที่ด้านล่างจะทับงานอื่น
  if pg_get_functiondef('private.lab_mdr_t100(text,real[],jsonb)'::regprocedure) !~ 'where u\.o >= v_low and u\.v >= v_high'
     or pg_get_functiondef('private.lab_mdr_t100(text,real[],jsonb)'::regprocedure) !~ 'v_match\[1\]::integer \* 60 \+ v_match\[2\]::integer' then
    raise exception 'private.lab_mdr_t100(text,real[],jsonb) ไม่ใช่นิยามของ 20270217010000_lab_mdr_t100.sql (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if pg_get_functiondef('private.lab_mdr_t100_backfill()'::regprocedure) !~ 'LAB_MDR_BACKFILL_T100'
     or pg_get_functiondef('private.lab_mdr_t100_backfill()'::regprocedure) !~ 'is distinct from private\.lab_mdr_t100\(t\.part, t\.curve, t\.header\)' then
    raise exception 'private.lab_mdr_t100_backfill() ไม่ใช่นิยามของ 20270217010000_lab_mdr_t100.sql (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if pg_get_functiondef('public.app_lab_mdr_upload(jsonb)'::regprocedure) !~ 'where u\.o >= v_first\)\) > 0\.0005'
     or pg_get_functiondef('public.app_lab_mdr_upload(jsonb)'::regprocedure) !~ 'private\.can_write_lab\(\)'
     or pg_get_functiondef('public.app_lab_mdr_upload(jsonb)'::regprocedure) !~ '\(v_item->>''t90_s''\)::integer > \(v_item->>''t100_s''\)::integer'
     or pg_get_functiondef('public.app_lab_mdr_upload(jsonb)'::regprocedure) !~ 'coalesce\(\(v_item->>''t100_s''\)::integer, ' then
    raise exception 'public.app_lab_mdr_upload(jsonb) ไม่ใช่นิยามของ 20270217010000_lab_mdr_t100.sql (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
end $$;

comment on column public.lab_mdr_tests.t100_s is
  'วินาทีที่แรงบิดถึง MH: F1 จากกราฟ (ตั้งแต่จุดต่ำสุด) · F2 จากหัวไฟล์ (T100 หรือ T90 ของหัวไฟล์ที่ชื่อเลื่อน) · 0 = เครื่องเขียน T100 เป็น 0:00 (ไม่มีค่า ไม่นับใน AVG/SD) · null = ไม่มีค่า (private.lab_mdr_t100)';

-- 1. กติกา t100 -------------------------------------------------------------------------------------------------------
-- นาฬิกาในหัวไฟล์: T100 · ไม่มี T100 แต่มี T10 = T90 · "m:ss" นาที 1–3 หลัก วินาที 00–59 (ตัวเลข ASCII เหมือน \d ของหน้าเว็บ) ตัดช่องว่าง
--   ได้ 0 วินาที (เครื่องเขียน 0:00) = 0 ทั้ง F1 และ F2 (20270218010000)
-- p_part = 'F1' และมีกราฟ: ตำแหน่ง (ordinality เริ่ม 1) ของจุดต่ำสุดครั้งแรก → ค่าสูงสุด (real) ตั้งแต่จุดนั้น → วินาที = ตำแหน่งแรกที่ ≥ ค่านั้น − 1
--   จุดว่าง (null) ข้าม (การอัปโหลดไม่รับอยู่แล้ว)
-- อย่างอื่น: วินาทีจากหัวไฟล์ · ไม่มีหัวไฟล์ / ไม่มีชื่อ / อ่านไม่ได้ = null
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
  if p_header is not null and jsonb_typeof(p_header) = 'object' then
    if p_header ? 'T100' then
      v_clock := p_header->>'T100';
    elsif p_header ? 'T10' then
      v_clock := p_header->>'T90';
    end if;
    v_match := regexp_match(coalesce(v_clock, ''), '^\s*([0-9]{1,3}):([0-5][0-9])\s*$');
    if v_match is not null then
      v_seconds := v_match[1]::integer * 60 + v_match[2]::integer;
      -- 20270218010000: เครื่องเขียน 0:00 = 0 (หน้าเว็บแสดง "0:00" ไม่นับใน AVG/SD) แทนค่าจากกราฟของ F1 ด้วย
      if v_seconds = 0 then
        return 0;
      end if;
    end if;
  end if;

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

  return v_seconds;
end;
$$;
revoke all on function private.lab_mdr_t100(text, real[], jsonb) from public, anon, authenticated;

-- 2. app_lab_mdr_upload: นิยามของ 20270217010000_lab_mdr_t100.sql + เก็บ 0 เมื่อเครื่องเขียน T100 0:00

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
  v_t100_rule integer;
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

      -- 20270218010000: เครื่องเขียน T100 0:00 (กติกาได้ 0) = เก็บ 0 ไม่ว่าหน้าเว็บส่งค่าใดมา (หน้าเว็บส่งค่าจากกราฟ/หัวไฟล์เหมือนเดิม)
      v_t100_rule := private.lab_mdr_t100(v_part, v_curve, v_item->'header');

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
        case when v_t100_rule = 0 then 0 else coalesce((v_item->>'t100_s')::integer, v_t100_rule) end,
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

-- 3. เติม t100 ของแถวเดิมตามกติกาใหม่ ---------------------------------------------------------------------------------
-- คืนจำนวนแถวที่แก้ · แก้เฉพาะแถวที่ t100_s ต่างจาก private.lab_mdr_t100 (is distinct from: null ↔ ค่า นับว่าต่าง) รันซ้ำ = 0 และไม่เขียน audit
-- audit หนึ่งแถวสรุป พร้อมค่าเดิม/ใหม่ของทุกแถวที่แก้ (o = แถวเดียวกันก่อนแก้: ตารางใน from อ่านจาก snapshot ของคำสั่ง)
-- ไม่ใช่ security definer: เรียกได้เฉพาะเจ้าของฐานข้อมูล (migration / pgTAP)
create or replace function private.lab_mdr_t100_backfill()
returns integer
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_updated integer;
  v_rows jsonb;
begin
  with changed as (
    update public.lab_mdr_tests t
    set t100_s = private.lab_mdr_t100(t.part, t.curve, t.header)
    from public.lab_mdr_tests o
    where o.id = t.id
      and t.t100_s is distinct from private.lab_mdr_t100(t.part, t.curve, t.header)
    returning t.id, o.t100_s as old_t100_s, t.t100_s as new_t100_s
  )
  select count(*)::integer,
         coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'old', c.old_t100_s, 'new', c.new_t100_s) order by c.id), '[]'::jsonb)
  into v_updated, v_rows
  from changed c;
  if v_updated > 0 then
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
    values (null, 'LAB_MDR_BACKFILL_T100', 'lab_mdr_tests', null,
            jsonb_build_object('rule', 'F1 t100 = first second at or after the first minimum where torque >= MH; F2 = header T100 (T90 when shifted); header T100 0:00 = 0 for F1 and F2 (20270218010000)',
                               'updated', v_updated,
                               'rows', v_rows));
  end if;
  return v_updated;
end;
$$;
revoke all on function private.lab_mdr_t100_backfill() from public, anon, authenticated;

do $$
begin
  raise notice 'lab_mdr_t100_backfill: % results updated', private.lab_mdr_t100_backfill();
end $$;
