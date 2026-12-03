-- MNP LAB: รายงานทดสอบ MDR เก็บล็อตการผลิต (Batch lot) ของแต่ละการทดสอบ
--
-- ล็อตของโรงงาน = ddmmyy-<สูตร>-<โม่>-<เส้น> (ddmmyy = วันผลิต) ไฟล์ .ini ของเครื่อง MDR ไม่มีวันผลิต
-- วันผลิตอยู่ในชื่อไฟล์ "MDR test report" (<ชื่อ> d-m-yy.xls) ที่เจ้าหน้าที่พิมพ์เอง แต่ละแถวในไฟล์มี ID ชื่อ วันที่ทดสอบ และเวลา
-- หน้าเว็บอ่านไฟล์นั้นแล้วส่งแถวเข้ามาที่ app_lab_mdr_set_lots ฟังก์ชันนี้หาแถวผลที่มีอยู่แล้วจากชื่อ + วันที่ทดสอบ + เวลา (HH:MM)
-- แล้วเขียนวันผลิตกับเลขล็อตลงคอลัมน์ใหม่ของ public.lab_mdr_tests (ไม่สร้างแถว ไม่มีตารางใหม่ ไม่แตะคอลัมน์เดิม)
--
-- สมมติฐานที่ใช้ทำงาน (เจ้าของยังไม่ยืนยัน):
--   1. ID ในรายงานเป็นเลข 3 หลัก หลักละ 1–9: หลักที่ 1 = โม่ หลักที่ 2 = เส้น หลักที่ 3 = ชิ้นทดสอบ (ชิ้นที่)
--      ID ที่ไม่ใช่เลข 3 หลัก 1–9 (เช่น 0000, 120) เก็บวันผลิตอย่างเดียว โม่/เส้น/ชิ้นที่ เป็น null
--   2. ID ของรายงานใช้เป็นเลขล็อต (เก็บใน lot_report_id) ส่วน machine_id คงตามที่เครื่องเขียนไว้ ไม่ถูกแก้
--      ID ของรายงานกับของเครื่องมักตรงกันแต่ไม่เสมอไป ผลต่อรายการจึงบอก id_differs ให้หน้าเว็บเตือน
--      ใช้ ID ของรายงานเลือกแถวเฉพาะเมื่อชื่อ + วันที่ + เวลา ตรงกันมากกว่าหนึ่งแถว (แถวที่ machine_id = ID ของรายงาน)
--
-- สิทธิ์: app_lab_mdr_set_lots ตรวจเหมือน app_lab_mdr_attach_curves (20270119010000) ตามลำดับนี้ auth.uid(), private.can_access_lab(),
-- private.can_write_lab() (บัญชีดูอย่างเดียวถูกปฏิเสธ) และโหมดทดสอบของ admin (SANDBOX_MODULE_UNSUPPORTED)
-- ตารางไม่ grant ให้ anon/authenticated อยู่แล้ว เขียนผ่านฟังก์ชัน security definer นี้เท่านั้น
-- บันทึก audit_logs หนึ่งแถวต่อการเรียกที่เขียนอย่างน้อยหนึ่งแถว (action LAB_MDR_SET_LOTS)
-- ค่าเดิมที่ถูกแทนเก็บใน lot_history (สูงสุด 20 รายการล่าสุดต่อแถว)
--
-- app_lab_mdr_feed: นิยามเดียวกับ 20270122010000_lab_mdr_start_torque.sql (ไม่มี migration ใดแก้ภายหลัง)
-- เพิ่มเพียงห้าคีย์ในแต่ละรายการของ tests: production_date, lot_mill, lot_strand, lot_specimen, lot_report_id
-- ลายเซ็น การตรวจสิทธิ์ ลำดับ คีย์อื่น และ grant เหมือนเดิมทุกอย่าง (app_lab_mdr_curves ไม่เปลี่ยน หน้าเว็บจับคู่กราฟกับผลด้วย id)
--
-- ใช้ร่วมกันได้ทั้งสองทาง: หน้าเว็บเดิมไม่ใช้คีย์เพิ่มและไม่เรียก app_lab_mdr_set_lots
-- หน้าเว็บใหม่ถือว่าไม่มีคีย์ = ยังไม่รู้ล็อต และไม่มีฟังก์ชัน = แจ้งว่ายังบันทึกล็อตไม่ได้ จึงใช้งานได้ทั้งก่อนและหลังนำ migration นี้ไปใช้จริง
--
-- Rollback (ล็อตที่บันทึกแล้วหายด้วย อัปโหลดไฟล์รายงานชุดเดิมใหม่ได้):
--   create or replace public.app_lab_mdr_feed(text, text, date) ด้วยเนื้อฟังก์ชันจาก 20270122010000_lab_mdr_start_torque.sql;
--   drop function public.app_lab_mdr_set_lots(jsonb, boolean);
--   alter table public.lab_mdr_tests drop constraint lab_mdr_tests_lot_parts, drop constraint lab_mdr_tests_lot_set,
--     drop constraint lab_mdr_tests_lot_parts_need_date, drop constraint lab_mdr_tests_lot_history,
--     drop column production_date, drop column lot_mill, drop column lot_strand, drop column lot_specimen,
--     drop column lot_report_id, drop column lot_source_file, drop column lot_set_by, drop column lot_set_at, drop column lot_history;

alter table public.lab_mdr_tests
  add column production_date date check (production_date >= date '2000-01-01'),
  add column lot_mill smallint check (lot_mill between 1 and 9),
  add column lot_strand smallint check (lot_strand between 1 and 9),
  add column lot_specimen smallint check (lot_specimen between 1 and 9),
  add column lot_report_id text check (lot_report_id ~ '^[A-Za-z0-9]{1,12}$'),
  add column lot_source_file text check (char_length(lot_source_file) between 1 and 200),
  add column lot_set_by uuid references public.employees(id) on delete set null,
  add column lot_set_at timestamptz,
  add column lot_history jsonb not null default '[]'::jsonb;

-- แถวเดิมทุกแถวผ่าน: คอลัมน์ใหม่เป็น null และ lot_history = [] (ค่าเริ่มต้น)
alter table public.lab_mdr_tests
  -- โม่/เส้น/ชิ้นที่ มีครบทั้งสามหรือไม่มีเลย
  add constraint lab_mdr_tests_lot_parts check (
    (lot_mill is null) = (lot_strand is null) and (lot_strand is null) = (lot_specimen is null)),
  -- ID ของรายงาน ชื่อไฟล์ และเวลาที่บันทึก มีพร้อมวันผลิตเสมอ
  add constraint lab_mdr_tests_lot_set check (
    (lot_report_id is null) = (production_date is null)
    and (lot_source_file is null) = (production_date is null)
    and (lot_set_at is null) = (production_date is null)),
  add constraint lab_mdr_tests_lot_parts_need_date check (lot_mill is null or production_date is not null),
  -- CASE กันไม่ให้ jsonb_array_length ถูกเรียกกับค่าที่ไม่ใช่อาร์เรย์ (AND ไม่รับประกันลำดับ)
  add constraint lab_mdr_tests_lot_history check (
    case when jsonb_typeof(lot_history) = 'array' then jsonb_array_length(lot_history) <= 20 else false end);

-- p_rows = อาร์เรย์ 1–25 รายการ (หน้าเว็บแบ่งส่งเป็นชุด) แต่ละรายการเป็น object ที่ทุกช่องเป็นข้อความ JSON:
--   name (ชื่อการทดสอบ ลงท้าย F1/F2), test_date (YYYY-MM-DD), test_time (H:MM หรือ HH:MM), report_id (ID ในรายงาน),
--   production_date (YYYY-MM-DD วันผลิตจากชื่อไฟล์), source_file (ชื่อไฟล์รายงาน 1–200 ตัวอักษร ไม่มีอักขระควบคุม)
--   วันที่ทั้งสองต้องเป็นวันจริงในช่วง 2000-01-01 … พรุ่งนี้ · วันผลิตหลังวันทดสอบไม่ใช่ข้อผิดพลาด (หน้าเว็บเตือน แก้ได้ด้วยการส่งซ้ำแบบแทนที่)
-- รายการใดผิด = ปฏิเสธทั้งชุดด้วย LAB_MDR_INVALID_LOT และ detail = ลำดับของรายการ (นับจาก 1) ไม่ส่งค่าในไฟล์กลับ
-- p_replace = true แทนวันผลิตที่ต่างจากที่บันทึกไว้ (null นับเป็น false)
--
-- ผลต่อรายการ (ไม่ใช่ error) หาแถวจาก test_name + test_date + test_time:
--   no_result  = ไม่มีแถว · ambiguous = มีหลายแถวและไม่มีแถวที่ machine_id = report_id (ไม่เขียนอะไร)
--   set        = เขียนแล้ว (แถวยังไม่มีวันผลิต · วันผลิตเดิมแต่ ID ของรายงานต่าง · หรือ p_replace กับวันผลิตต่าง)
--   unchanged  = วันผลิตและ ID ของรายงานตรงกับที่บันทึกไว้ (ไม่เขียน)
--   conflict   = วันผลิตต่างจากที่บันทึกไว้และไม่ได้ส่ง p_replace (ไม่เขียน คืน stored_production_date)
-- การเขียนทับเก็บค่าเดิมต่อท้าย lot_history { production_date, report_id, source_file, set_by, set_at, replaced_by, replaced_at }
create function public.app_lab_mdr_set_lots(p_rows jsonb, p_replace boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_employee uuid;
  v_replace boolean := coalesce(p_replace, false);
  v_item jsonb;
  v_index integer := 0;
  v_count integer;
  v_name text;
  v_test_date date;
  v_test_time time;
  v_hour integer;
  v_minute integer;
  v_report_id text;
  v_production date;
  v_source text;
  v_mill smallint;
  v_strand smallint;
  v_specimen smallint;
  v_matches integer;
  v_only_id bigint;
  v_pick_id bigint;
  v_id bigint;
  v_machine text;
  v_stored_date date;
  v_stored_report text;
  v_stored_source text;
  v_stored_by uuid;
  v_stored_at timestamptz;
  v_history jsonb;
  v_write boolean;
  v_outcome text;
  v_items jsonb := '[]'::jsonb;
  v_ids bigint[] := '{}';
  v_set integer := 0;
  v_unchanged integer := 0;
  v_no_result integer := 0;
  v_ambiguous integer := 0;
  v_conflict integer := 0;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if not private.can_access_lab() then raise exception 'NOT_AUTHORIZED'; end if;
  -- ดูอย่างเดียว (ID ใน private.lab_access_employee_nos) บันทึกล็อตไม่ได้
  if not private.can_write_lab() then raise exception 'NOT_AUTHORIZED'; end if;
  -- โหมดทดสอบเขียนผลจริงไม่ได้ (trigger sandbox_guard ก็กันอยู่) ตรวจก่อนวนรายการ เพราะตัวจับ exception ในวนจะแปลงทุก raise เป็น LAB_MDR_INVALID_LOT
  if (private.sandbox_persona()).id is not null then raise exception 'SANDBOX_MODULE_UNSUPPORTED'; end if;
  v_employee := private.current_employee_id();
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then raise exception 'LAB_MDR_INVALID_PAYLOAD'; end if;
  v_count := jsonb_array_length(p_rows);
  if v_count not between 1 and 25 then raise exception 'LAB_MDR_INVALID_PAYLOAD'; end if;

  for v_item in select value from jsonb_array_elements(p_rows) loop
    v_index := v_index + 1;
    -- โครงสร้าง: ผิดข้อใดข้อหนึ่ง = ปฏิเสธทั้งชุด (exception ออกจากฟังก์ชัน รายการก่อนหน้าที่เขียนไปแล้วย้อนกลับด้วย)
    begin
      if jsonb_typeof(v_item) <> 'object' then raise exception 'bad item'; end if;
      -- ทุกช่องต้องเป็นข้อความ JSON ก่อนแปลงชนิด (ตัวเลข/null/ไม่มีช่อง = ผิด)
      if jsonb_typeof(v_item->'name') is distinct from 'string'
        or jsonb_typeof(v_item->'test_date') is distinct from 'string'
        or jsonb_typeof(v_item->'test_time') is distinct from 'string'
        or jsonb_typeof(v_item->'report_id') is distinct from 'string'
        or jsonb_typeof(v_item->'production_date') is distinct from 'string'
        or jsonb_typeof(v_item->'source_file') is distinct from 'string' then
        raise exception 'bad field';
      end if;

      v_name := btrim(v_item->>'name');
      if v_name !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,38}F[12]$' then raise exception 'bad name'; end if;

      -- วันที่: รูปแบบก่อน แล้วจึงแปลง (วันที่ไม่มีจริง เช่น 2026-02-30 ทำให้การแปลง error ซึ่งถูกจับด้านล่าง)
      if (v_item->>'test_date') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'bad test date'; end if;
      v_test_date := (v_item->>'test_date')::date;
      if v_test_date not between date '2000-01-01' and current_date + 1 then raise exception 'bad test date'; end if;
      if (v_item->>'production_date') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'bad production date'; end if;
      v_production := (v_item->>'production_date')::date;
      if v_production not between date '2000-01-01' and current_date + 1 then raise exception 'bad production date'; end if;

      -- เวลา: ชั่วโมง 0–23 นาที 0–59 (ตรวจเองเพราะชนิด time รับ 24:00)
      if (v_item->>'test_time') !~ '^\d{1,2}:\d{2}$' then raise exception 'bad time'; end if;
      v_hour := split_part(v_item->>'test_time', ':', 1)::integer;
      v_minute := split_part(v_item->>'test_time', ':', 2)::integer;
      if v_hour > 23 or v_minute > 59 then raise exception 'bad time'; end if;
      v_test_time := make_time(v_hour, v_minute, 0);

      -- ID ของรายงานเก็บเป็นข้อความตามที่เขียน (เก็บเลข 0 นำหน้า) ไม่ตัดช่องว่าง
      v_report_id := v_item->>'report_id';
      if v_report_id !~ '^[A-Za-z0-9]{1,12}$' then raise exception 'bad report id'; end if;

      v_source := btrim(v_item->>'source_file');
      if char_length(v_source) not between 1 and 200 or v_source ~ '[[:cntrl:]]' then raise exception 'bad source file'; end if;
    exception
      when raise_exception or check_violation or not_null_violation or invalid_text_representation
        or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range
        or string_data_right_truncation or invalid_parameter_value or data_exception then
        -- ข้อความกลาง ๆ ไม่คืนค่าในไฟล์กลับไป บอกเฉพาะลำดับของรายการ
        raise exception 'LAB_MDR_INVALID_LOT' using detail = v_index::text;
    end;

    -- เลขล็อตจาก ID ของรายงาน: เลข 3 หลัก หลักละ 1–9 = โม่/เส้น/ชิ้นที่ (สมมติฐานในหัวไฟล์) อย่างอื่น = ไม่รู้
    if v_report_id ~ '^[1-9]{3}$' then
      v_mill := substr(v_report_id, 1, 1)::smallint;
      v_strand := substr(v_report_id, 2, 1)::smallint;
      v_specimen := substr(v_report_id, 3, 1)::smallint;
    else
      v_mill := null;
      v_strand := null;
      v_specimen := null;
    end if;

    -- ผลของรายการนี้ (ไม่ raise): ล็อกแถวที่ตรงกันไว้ก่อนอ่านค่า กันสองคนบันทึกพร้อมกัน
    -- ชื่อ + วันที่ + เวลา + machine_id ไม่ซ้ำ (lab_mdr_tests_unique) จึงมีแถวที่ machine_id = report_id ได้ไม่เกินหนึ่งแถว
    select count(*), max(t.id), max(t.id) filter (where t.machine_id = v_report_id)
    into v_matches, v_only_id, v_pick_id
    from (
      select m.id, m.machine_id
      from public.lab_mdr_tests m
      where m.test_name = v_name and m.test_date = v_test_date and m.test_time = v_test_time
      for update
    ) t;

    v_id := null;
    v_machine := null;
    v_stored_date := null;
    if v_matches = 1 then
      v_id := v_only_id;
    elsif v_matches > 1 then
      v_id := v_pick_id;
    end if;

    if v_matches = 0 then
      v_outcome := 'no_result';
      v_no_result := v_no_result + 1;
    elsif v_id is null then
      v_outcome := 'ambiguous';
      v_ambiguous := v_ambiguous + 1;
    else
      select m.machine_id, m.production_date, m.lot_report_id, m.lot_source_file, m.lot_set_by, m.lot_set_at, m.lot_history
      into v_machine, v_stored_date, v_stored_report, v_stored_source, v_stored_by, v_stored_at, v_history
      from public.lab_mdr_tests m
      where m.id = v_id;

      v_write := false;
      if v_stored_date is null then
        v_outcome := 'set';
        v_write := true;
      elsif v_stored_date = v_production and v_stored_report = v_report_id then
        v_outcome := 'unchanged';
      elsif v_stored_date <> v_production and not v_replace then
        v_outcome := 'conflict';
      else
        -- วันผลิตเดิมแต่ ID ของรายงานต่าง หรือแทนวันผลิตที่ต่าง: เก็บค่าเดิมไว้ในประวัติ (20 รายการล่าสุด)
        v_outcome := 'set';
        v_write := true;
        v_history := v_history || jsonb_build_array(jsonb_build_object(
          'production_date', v_stored_date, 'report_id', v_stored_report, 'source_file', v_stored_source,
          'set_by', v_stored_by, 'set_at', v_stored_at, 'replaced_by', v_employee, 'replaced_at', now()));
        if jsonb_array_length(v_history) > 20 then
          select coalesce(jsonb_agg(h.e order by h.o), '[]'::jsonb) into v_history
          from jsonb_array_elements(v_history) with ordinality as h(e, o)
          where h.o > jsonb_array_length(v_history) - 20;
        end if;
      end if;

      if v_write then
        -- เขียนเฉพาะคอลัมน์ล็อต machine_id และคอลัมน์ผลเดิมไม่ถูกแตะ
        update public.lab_mdr_tests
        set production_date = v_production,
            lot_mill = v_mill,
            lot_strand = v_strand,
            lot_specimen = v_specimen,
            lot_report_id = v_report_id,
            lot_source_file = v_source,
            lot_set_by = v_employee,
            lot_set_at = now(),
            lot_history = v_history
        where id = v_id;
        v_set := v_set + 1;
        v_ids := v_ids || v_id;
      elsif v_outcome = 'unchanged' then
        v_unchanged := v_unchanged + 1;
      else
        v_conflict := v_conflict + 1;
      end if;
    end if;

    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'index', v_index,
      'outcome', v_outcome,
      'test_id', v_id,
      'machine_id', v_machine,
      'id_differs', v_id is not null and v_report_id <> v_machine,
      'stored_production_date', case when v_outcome = 'conflict' then v_stored_date end));
  end loop;

  if v_set > 0 then
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
    values (v_employee, 'LAB_MDR_SET_LOTS', 'lab_mdr_tests', null,
            jsonb_build_object('received', v_count, 'set', v_set, 'unchanged', v_unchanged, 'no_result', v_no_result,
                               'ambiguous', v_ambiguous, 'conflict', v_conflict, 'replace', v_replace,
                               'test_ids', to_jsonb(v_ids)));
  end if;
  return jsonb_build_object('received', v_count, 'set', v_set, 'unchanged', v_unchanged, 'no_result', v_no_result,
                            'ambiguous', v_ambiguous, 'conflict', v_conflict, 'items', v_items);
end;
$$;
revoke all on function public.app_lab_mdr_set_lots(jsonb, boolean) from public, anon;
grant execute on function public.app_lab_mdr_set_lots(jsonb, boolean) to authenticated;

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
               't50_s', t.t50_s, 't90_s', t.t90_s, 'vc1', t.vc1, 'vc2', t.vc2, 'result', t.result,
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
