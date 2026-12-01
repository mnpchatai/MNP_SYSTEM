-- MNP LAB: แนบกราฟแรงบิดของการทดสอบการพองตัวของยาง (F2) ที่ #/lab?module=mdr&part=F2
--
-- ไฟล์ผลของ F2 (.ini ที่มีหัวไฟล์) ไม่มีแถวกราฟ เครื่อง MDR เขียนกราฟของ F2 แยกเป็นอีกไฟล์ `<ชื่อ>$<ID>.ini` ในโฟลเดอร์ของวัน
-- (ไม่มีหัวไฟล์ มีแต่แถว "วินาทีก่อน แรงบิดก่อน วินาที แรงบิด" หนึ่งแถวต่อวินาที) เจ้าหน้าที่ LAB อัปโหลดไฟล์กราฟต่อจากไฟล์ผล
-- หน้าเว็บอ่านชื่อ/ID จากชื่อไฟล์ วันที่จากชื่อโฟลเดอร์ แล้วส่งเข้ามาที่นี่ ฟังก์ชันนี้แนบกราฟเข้ากับแถวผล F2 ที่มีอยู่แล้ว
-- (ไม่สร้างแถวใหม่ ไม่แตะ app_lab_mdr_upload / app_lab_mdr_feed / app_lab_mdr_curves และไม่แก้ตาราง: คอลัมน์ curve เดิมรองรับ 10–7,201 จุดอยู่แล้ว)
--
-- p_curves = อาร์เรย์ 1–25 รายการ แต่ละรายการ { name, test_date (YYYY-MM-DD), machine_id, curve: [ตัวเลข] }
--   name ต้องลงท้าย F2 (F1 มีกราฟมากับไฟล์ผลอยู่แล้ว) · ID เป็นข้อความ (เก็บเลข 0 นำหน้า เช่น 0000) · curve = แรงบิดทุก 1 วินาที เริ่มวินาที 0
--   เก็บค่าตามไฟล์ทุกประการ: ค่ากราฟของ F2 เป็น 1 ใน 10 ของหัวไฟล์ (หัวไฟล์ MH = 10 × แรงบิดสูงสุดของกราฟ) หน้าเว็บคูณ 10 ตอนวาดให้ตรงกับคอลัมน์ ML/MH
-- รายการที่โครงสร้างผิด (ไม่ใช่ object, ชื่อไม่ลงท้าย F2, วันที่/ID ผิดรูปแบบ, กราฟไม่ใช่ตัวเลข 10–7,201 จุด หรือค่านอก −100…100,000)
-- = ปฏิเสธทั้งชุดด้วย LAB_MDR_INVALID_CURVE และ detail = ลำดับของรายการ (นับจาก 1) ไม่ส่งค่าในไฟล์กลับ
--
-- รายการที่โครงสร้างถูก ได้ผลต่อรายการ (ไม่ใช่ error) โดยหาแถวจาก part = 'F2' + ชื่อ + วันที่ + ID:
--   no_result  = ยังไม่มีผลทดสอบของไฟล์นี้ (อัปโหลดไฟล์ผลก่อน) · ambiguous = พบมากกว่าหนึ่งแถว ไม่เขียนอะไร
--   already    = แถวนั้นมีกราฟแล้ว ไม่เขียนทับ
--   short      = กราฟสั้นกว่าเวลาทดสอบ (จุด < Settime × 60 − 5) เครื่องหยุดกลางคัน
--   mismatch   = กราฟไม่ตรงกับผล: |10 × max(กราฟตั้งแต่จุดต่ำสุดครั้งแรกเป็นต้นไป) − MH| > 0.5 (ความคลาดเคลื่อนที่ยอมรับ 0.5 หน่วยของหัวไฟล์)
--   attached   = แนบแล้ว (update เฉพาะแถวที่ curve ยังเป็น null ไม่เปลี่ยนคอลัมน์อื่น)
-- ที่มาของเกณฑ์ mismatch: ตรวจกับการทดสอบ F2 จริง 119 รายการและไฟล์กราฟจริง 188 ไฟล์ (ธ.ค. 2569) ตรงทั้ง 119 จาก 119 โดยผลต่างเป็น 0
--   ต้องเริ่มนับจุดต่ำสุดครั้งแรกเพราะกราฟเริ่มด้วยการปิดแม่พิมพ์ที่พุ่งสูงกว่าทุกจุดหลังจากนั้น (9 ครั้งที่ยางไม่พองตัว ใช้ 10 × max ทั้งกราฟไม่ได้)
--   ไม่ตรวจกับ ML (10 × ต่ำสุด ตรง ML เพียง 80 จาก 119) · ความคลาดเคลื่อน 0.5 หน่วยของหัวไฟล์ = 0.05 ของกราฟ
--   ใช้ 0.5 ไม่ใช่ 1 เพราะที่ 0.5 กราฟไม่เคยตรงกับ MH ของการทดสอบอื่นเลยในคู่ไขว้ราว 14,000 คู่ (ที่ 1 พบตรงผิดคู่ 2 ครั้ง) จึงกันการแนบกราฟผิดได้
--   ส่วนการทดสอบจริงทั้ง 119 รายการต่างเป็น 0 พอดี ไม่เสียรายการที่ถูกต้อง
--
-- สิทธิ์: เหมือน app_lab_mdr_upload (20261219010000) ตรวจ auth.uid(), private.can_access_lab(), private.can_write_lab() (บัญชีดูอย่างเดียวถูกปฏิเสธ)
-- และโหมดทดสอบของ admin (SANDBOX_MODULE_UNSUPPORTED) ตามลำดับนี้ · ตารางไม่ grant ให้ anon/authenticated อยู่แล้ว เขียนผ่านฟังก์ชัน security definer นี้เท่านั้น
-- บันทึก audit_logs หนึ่งแถวต่อการเรียกที่แนบได้อย่างน้อยหนึ่งกราฟ (action LAB_MDR_ATTACH_CURVES, metadata มีจำนวนต่อผลและ id ของแถวที่ได้กราฟ)
--
-- Rollback: drop function public.app_lab_mdr_attach_curves(jsonb);
-- (เอากราฟที่แนบแล้วออกด้วย: update public.lab_mdr_tests set curve = null where part = 'F2'; หน้าเว็บที่ไม่มีฟังก์ชันนี้ยังใช้งานได้ตามเดิม
-- อัปโหลดผล F1/F2 ได้ ส่วนไฟล์กราฟ F2 จะแจ้งว่ายังบันทึกกราฟไม่ได้)

create function public.app_lab_mdr_attach_curves(p_curves jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_employee uuid;
  v_item jsonb;
  v_index integer := 0;
  v_count integer;
  v_name text;
  v_date date;
  v_machine text;
  v_numbers numeric[];
  v_curve real[];
  v_matches integer;
  v_id bigint;
  v_set_minutes numeric;
  v_mh numeric;
  v_stored boolean;
  v_first integer;
  v_peak real;
  v_row_count integer;
  v_outcome text;
  v_items jsonb := '[]'::jsonb;
  v_ids bigint[] := '{}';
  v_attached integer := 0;
  v_already integer := 0;
  v_no_result integer := 0;
  v_ambiguous integer := 0;
  v_short integer := 0;
  v_mismatch integer := 0;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if not private.can_access_lab() then raise exception 'NOT_AUTHORIZED'; end if;
  -- ดูอย่างเดียว (ID ใน private.lab_access_employee_nos) แนบกราฟไม่ได้
  if not private.can_write_lab() then raise exception 'NOT_AUTHORIZED'; end if;
  -- โหมดทดสอบเขียนผลจริงไม่ได้ (trigger sandbox_guard ก็กันอยู่) ตรวจก่อนวนรายการ เพราะตัวจับ exception ในวนจะแปลงทุก raise เป็น LAB_MDR_INVALID_CURVE
  if (private.sandbox_persona()).id is not null then raise exception 'SANDBOX_MODULE_UNSUPPORTED'; end if;
  v_employee := private.current_employee_id();
  if p_curves is null or jsonb_typeof(p_curves) <> 'array' then raise exception 'LAB_MDR_INVALID_PAYLOAD'; end if;
  v_count := jsonb_array_length(p_curves);
  if v_count not between 1 and 25 then raise exception 'LAB_MDR_INVALID_PAYLOAD'; end if;

  for v_item in select value from jsonb_array_elements(p_curves) loop
    v_index := v_index + 1;
    -- โครงสร้าง: ผิดข้อใดข้อหนึ่ง = ปฏิเสธทั้งชุด (exception ออกจากฟังก์ชัน รายการก่อนหน้าที่แนบไปแล้วย้อนกลับด้วย)
    begin
      if jsonb_typeof(v_item) <> 'object' then raise exception 'bad item'; end if;
      if jsonb_typeof(v_item->'name') is distinct from 'string'
        or jsonb_typeof(v_item->'test_date') is distinct from 'string'
        or jsonb_typeof(v_item->'machine_id') is distinct from 'string' then
        raise exception 'bad field';
      end if;
      v_name := btrim(v_item->>'name');
      if v_name !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,38}F2$' then raise exception 'bad name'; end if;
      if (v_item->>'test_date') !~ '^\d{4}-\d{2}-\d{2}$'
        or (v_item->>'test_date')::date not between date '2000-01-01' and current_date + 1 then
        raise exception 'bad date';
      end if;
      v_date := (v_item->>'test_date')::date;
      v_machine := v_item->>'machine_id';
      if v_machine !~ '^[A-Za-z0-9]{1,12}$' then raise exception 'bad id'; end if;

      -- กราฟ: ตัวเลข JSON ล้วน 10–7,201 จุด ค่าอยู่ใน −100…100,000 (ไฟล์จริง 450–4,637) ตรวจเป็น numeric ก่อนแปลงเป็น real
      if jsonb_typeof(v_item->'curve') is distinct from 'array' then raise exception 'bad curve'; end if;
      if jsonb_array_length(v_item->'curve') not between 10 and 7201 then raise exception 'bad curve'; end if;
      if exists (select 1 from jsonb_array_elements(v_item->'curve') e where jsonb_typeof(e) <> 'number') then
        raise exception 'bad curve';
      end if;
      select array_agg((e::text)::numeric order by o) into v_numbers
      from jsonb_array_elements(v_item->'curve') with ordinality as c(e, o);
      if exists (select 1 from unnest(v_numbers) n where n not between -100 and 100000) then raise exception 'bad curve'; end if;
      v_curve := v_numbers::real[];
    exception
      when raise_exception or check_violation or not_null_violation or invalid_text_representation
        or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range
        or string_data_right_truncation or invalid_parameter_value or data_exception then
        -- ข้อความกลาง ๆ ไม่คืนค่าในไฟล์กลับไป บอกเฉพาะลำดับของรายการ
        raise exception 'LAB_MDR_INVALID_CURVE' using detail = v_index::text;
    end;

    -- ผลของรายการนี้ (ไม่ raise): ล็อกแถวที่ตรงกันไว้ก่อนอ่านค่า กันสองคนแนบพร้อมกัน
    select count(*), max(t.id) into v_matches, v_id
    from (
      select m.id
      from public.lab_mdr_tests m
      where m.part = 'F2' and m.test_name = v_name and m.test_date = v_date and m.machine_id = v_machine
      for update
    ) t;

    if v_matches = 0 then
      v_outcome := 'no_result';
      v_no_result := v_no_result + 1;
    elsif v_matches > 1 then
      v_outcome := 'ambiguous';
      v_ambiguous := v_ambiguous + 1;
    else
      select m.set_minutes, m.mh, m.curve is not null into v_set_minutes, v_mh, v_stored
      from public.lab_mdr_tests m
      where m.id = v_id;
      -- จุดต่ำสุดครั้งแรก แล้วค่าสูงสุดตั้งแต่จุดนั้นเป็นต้นไป (ข้ามจุดพุ่งตอนปิดแม่พิมพ์ที่ต้นกราฟ)
      select min(u.o) into v_first
      from unnest(v_curve) with ordinality as u(v, o)
      where u.v = (select min(w) from unnest(v_curve) w);
      select max(u.v) into v_peak
      from unnest(v_curve) with ordinality as u(v, o)
      where u.o >= v_first;

      if v_stored then
        v_outcome := 'already';
      elsif cardinality(v_curve) < v_set_minutes * 60 - 5 then
        v_outcome := 'short';
      elsif abs(10 * v_peak::numeric - v_mh) > 0.5 then
        v_outcome := 'mismatch';
      else
        -- เติมเฉพาะแถวที่ยังไม่มีกราฟ ไม่เขียนทับ ไม่แตะคอลัมน์อื่น
        update public.lab_mdr_tests set curve = v_curve where id = v_id and curve is null;
        get diagnostics v_row_count = row_count;
        v_outcome := case when v_row_count = 1 then 'attached' else 'already' end;
      end if;

      if v_outcome = 'attached' then
        v_attached := v_attached + 1;
        v_ids := v_ids || v_id;
      elsif v_outcome = 'already' then
        v_already := v_already + 1;
      elsif v_outcome = 'short' then
        v_short := v_short + 1;
      else
        v_mismatch := v_mismatch + 1;
      end if;
    end if;

    v_items := v_items || jsonb_build_array(jsonb_build_object('index', v_index, 'outcome', v_outcome));
  end loop;

  if v_attached > 0 then
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
    values (v_employee, 'LAB_MDR_ATTACH_CURVES', 'lab_mdr_tests', null,
            jsonb_build_object('received', v_count, 'attached', v_attached, 'already', v_already, 'no_result', v_no_result,
                               'ambiguous', v_ambiguous, 'short', v_short, 'mismatch', v_mismatch, 'test_ids', to_jsonb(v_ids)));
  end if;
  return jsonb_build_object('received', v_count, 'attached', v_attached, 'already', v_already, 'no_result', v_no_result,
                            'ambiguous', v_ambiguous, 'short', v_short, 'mismatch', v_mismatch, 'items', v_items);
end;
$$;
revoke all on function public.app_lab_mdr_attach_curves(jsonb) from public, anon;
grant execute on function public.app_lab_mdr_attach_curves(jsonb) to authenticated;
