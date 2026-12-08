-- NCR ↔ ผล Lab MDR ตามล็อตยาง (รอบ 1: อ่านอย่างเดียว เห็นเฉพาะผู้ดูแลระบบ) — เจ้าของงานสั่ง 2026-12-08
-- เหตุผล: NCR ของยางระบุล็อตเป็นข้อความที่พนักงานพิมพ์เอง (ncr_reports.lot_no / description) ส่วนผลทดสอบ MDR ของ Lab
--   เก็บล็อตเป็นคอลัมน์ (lab_mdr_tests.formula, production_date, lot_mill, lot_strand) จึงยังดูผล Lab ของล็อตที่มีปัญหาจากหน้า NCR ไม่ได้
--
-- public.app_ncr_lab_lots(p_ncr_id, p_lots) อ่านอย่างเดียว คืน jsonb อาร์เรย์ หนึ่งรายการต่อล็อตที่ขอ (ลำดับเดิม)
--   หน้าเว็บอ่านล็อตจากข้อความของ NCR (modules/ncr-lab-lots.js parseLots · มีชุดทดสอบ) แล้วส่งรายการมา ฟังก์ชันนี้ตรวจซ้ำทั้งหมด:
--     p_lots = อาร์เรย์ไม่เกิน 30 รายการ ของ { formula, production_date, mill, strand } (คีย์ครบสี่ตัว ไม่มีคีย์อื่น)
--       formula          ^[A-Z][A-Z0-9]{1,11}$ และต้องปรากฏในข้อความล็อต/รายละเอียดของ NCR ใบนั้น (ตัวพิมพ์ใหญ่)
--                        — ผูกคำขอกับใบ NCR: ขอผล Lab ของสูตรที่ใบนั้นไม่ได้เขียนถึงไม่ได้
--       production_date  YYYY-MM-DD ที่มีจริง ระหว่าง 2000-01-01 ถึง 2099-12-31
--       mill, strand     จำนวนเต็ม 1–9 ทั้งคู่ หรือ null ทั้งคู่ (null = จับคู่ระดับ สูตร + วันผลิต)
--     ไม่ผ่านข้อใด = NCR_LAB_LOTS_INVALID (ไม่คืนผลบางส่วน)
--   แต่ละรายการที่คืน:
--     { formula, production_date, mill, strand   — ตามที่ขอ
--       level        'match' มีผลของ สูตร + วันผลิต + โม่-เส้น (หรือ สูตร + วันผลิต เมื่อไม่ระบุโม่-เส้น)
--                    'near'  สูตร + วันผลิตมีผล แต่ไม่มีโม่-เส้นนั้น หรือ Lab ไม่มีสูตรที่พิมพ์แต่มีสูตรที่ต่างกันแค่เลขศูนย์นำหน้า (B005 ↔ B0005)
--                    'none'  ยังไม่มีผล Lab
--       lab_formula  ชื่อสูตรตามที่ Lab เก็บ (match และ near แบบโม่-เส้น) ไม่เช่นนั้น null
--       parts        (match) [{ part 'F1'|'F2', tests, ml, mh (ค่าเฉลี่ย ปัด 4 ตำแหน่ง), t90_s (เฉลี่ยวินาที ปัด 1 ตำแหน่ง), t90_n, not_cured, no_swell }]
--                    เฉพาะชุดที่มีผล · MH−ML หน้าเว็บคิดจาก mh − ml (ค่าเฉลี่ยของผลต่าง = ผลต่างของค่าเฉลี่ย)
--       near         { kind: 'lots', tests, lots: [{ mill, strand }] }   โม่-เส้นที่มีผลของวันผลิตนั้น (tests = จำนวนผลของวันนั้น)
--                    { kind: 'formula', formulas: [{ formula, tests }] } สูตรที่ใกล้เคียง (tests = ผลของสูตรนั้นในวันผลิตที่ขอ)
--                    ไม่ใช่ near = null — เป็นข้อเสนอให้คนตรวจ ไม่แก้ข้อความของ NCR }
--   ยางไม่สุก (F1: MH − ML < 1 dNm) และยางไม่พองตัว (F2: ML > 0 และ MH − ML < 1% ของ ML หรือ t90 ≥ เวลาทดสอบ × 60 − 10)
--     ไม่นับ t90 ในค่าเฉลี่ย และนับจำนวนแยก — กติกาเดียวกับ app_lab_mdr_cure_times / app_lab_mdr_out_of_range
--     (20270215010000_lab_mdr_f1_mh_after_min.sql) และ modules/lab-mdr-model.js notCured / noSwell: แก้ที่หนึ่งต้องแก้ที่นี่ด้วย
--   ยังไม่มีธง "นอกช่วงอ้างอิง" ต่อ ล็อต: app_lab_mdr_out_of_range คืนเฉพาะจำนวนต่อสูตร (รอบถัดไป)
--
-- สิทธิ์ (ตามลำดับ): บัญชี lab-only ถูกด่าน lab_only_block กัน (ฟังก์ชันนี้ไม่ใช่ app_lab_*) · ต้องเข้าระบบ ·
--   ผู้เรียกต้องเป็น admin ที่ใช้งานอยู่ (private.is_admin_employee) · ไม่อยู่ในโหมดทดสอบ (ผล Lab เป็นข้อมูลจริง) ·
--   เห็น NCR ใบนั้นได้ (private.can_access_ncr) และใบนั้นไม่ใช่ใบทดสอบ
--   QA ผู้จัดการโรงงาน และผู้ใช้อื่น = NOT_AUTHORIZED: รอบนี้ไม่เปิดผล Lab ให้ใครเพิ่ม (admin อ่านผล Lab ได้อยู่แล้วผ่าน private.can_access_lab)
--   security definer เพราะ lab_mdr_tests ไม่มี policy ให้อ่านตรง · ไม่มีตารางใหม่ ไม่เขียนข้อมูล จึงไม่มี guard ของตารางเพิ่ม
--   ด่าน lab-only / sandbox ของ lab_mdr_tests และ private.can_access_lab ไม่ถูกแตะ
--
-- ลำดับการ deploy: apply migration นี้ก่อน merge หน้าเว็บ · หน้าเว็บที่ฐานข้อมูลยังไม่มีฟังก์ชันนี้ (PGRST202) ไม่แสดงการ์ด หน้า NCR ที่เหลือทำงานปกติ
-- ย้อนกลับ: drop function public.app_ncr_lab_lots(uuid, jsonb); — ไม่มีตารางหรือข้อมูลเปลี่ยน

do $$
begin
  if to_regclass('public.lab_mdr_tests') is null or to_regclass('public.ncr_reports') is null
     or to_regprocedure('private.is_admin_employee(uuid)') is null or to_regprocedure('private.can_access_ncr(uuid)') is null
     or to_regprocedure('private.lab_only_block()') is null or to_regprocedure('private.sandbox_persona()') is null then
    raise exception 'ไม่พบ lab_mdr_tests / ncr_reports / ตัวตรวจสิทธิ์ที่ต้องใช้ (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if not exists (select 1 from pg_attribute a where a.attrelid = 'public.lab_mdr_tests'::regclass and a.attname = 'lot_strand' and not a.attisdropped) then
    raise exception 'lab_mdr_tests ยังไม่มีคอลัมน์ล็อต กรุณา apply 20270205010000_lab_mdr_batch_lot.sql ก่อน';
  end if;
  if to_regprocedure('public.app_ncr_lab_lots(uuid, jsonb)') is not null then
    raise exception 'public.app_ncr_lab_lots(uuid, jsonb) มีอยู่แล้ว (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
end;
$$;

create function public.app_ncr_lab_lots(p_ncr_id uuid, p_lots jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_text text;
  v_item jsonb;
  v_formula text;
  v_date date;
  v_mill smallint;
  v_strand smallint;
  v_day integer;
  v_hit integer;
  v_lab_formula text;
  v_level text;
  v_parts jsonb;
  v_near jsonb;
  v_close jsonb;
  v_out jsonb := '[]'::jsonb;
begin
  perform private.lab_only_block();
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if not coalesce(private.is_admin_employee(private.current_employee_id()), false) then raise exception 'NOT_AUTHORIZED'; end if;
  if (private.sandbox_persona()).id is not null then raise exception 'SANDBOX_MODULE_UNSUPPORTED'; end if;

  select upper(coalesce(n.lot_no, '') || ' ' || coalesce(n.description, '')) into v_text
  from public.ncr_reports n
  where n.id = p_ncr_id and not n.is_test and private.can_access_ncr(n.id);
  if not found then raise exception 'NCR_NOT_FOUND'; end if;

  if p_lots is null or jsonb_typeof(p_lots) is distinct from 'array' or jsonb_array_length(p_lots) > 30 then
    raise exception 'NCR_LAB_LOTS_INVALID';
  end if;

  for v_item in select e.item from jsonb_array_elements(p_lots) with ordinality as e(item, ord) order by e.ord loop
    -- ตรวจรูปแบบของรายการ: คีย์ครบสี่ตัวพอดี ชนิดถูก ค่าอยู่ในช่วง
    if jsonb_typeof(v_item) is distinct from 'object'
       or (select count(*) from jsonb_object_keys(v_item)) <> 4
       or not v_item ?& array['formula', 'production_date', 'mill', 'strand']
       or jsonb_typeof(v_item->'formula') is distinct from 'string'
       or jsonb_typeof(v_item->'production_date') is distinct from 'string'
       or (v_item->>'formula') !~ '^[A-Z][A-Z0-9]{1,11}$'
       or (v_item->>'production_date') !~ '^\d{4}-\d{2}-\d{2}$'
       or not (
         (jsonb_typeof(v_item->'mill') = 'null' and jsonb_typeof(v_item->'strand') = 'null')
         or (jsonb_typeof(v_item->'mill') = 'number' and jsonb_typeof(v_item->'strand') = 'number'
             and (v_item->>'mill') ~ '^[1-9]$' and (v_item->>'strand') ~ '^[1-9]$')
       ) then
      raise exception 'NCR_LAB_LOTS_INVALID';
    end if;
    v_formula := v_item->>'formula';
    begin
      v_date := (v_item->>'production_date')::date;
    exception when datetime_field_overflow or invalid_datetime_format then
      raise exception 'NCR_LAB_LOTS_INVALID';
    end;
    if v_date < date '2000-01-01' or v_date > date '2099-12-31' then raise exception 'NCR_LAB_LOTS_INVALID'; end if;
    -- สูตรต้องอยู่ในข้อความของ NCR ใบนี้
    if position(v_formula in v_text) = 0 then raise exception 'NCR_LAB_LOTS_INVALID'; end if;
    v_mill := (v_item->>'mill')::smallint;
    v_strand := (v_item->>'strand')::smallint;

    select count(*)::integer,
           (count(*) filter (where v_mill is null or (t.lot_mill = v_mill and t.lot_strand = v_strand)))::integer,
           min(t.formula)
      into v_day, v_hit, v_lab_formula
    from public.lab_mdr_tests t
    where upper(t.formula) = v_formula and t.production_date = v_date;

    v_parts := '[]'::jsonb;
    v_near := null;
    if v_hit > 0 then
      v_level := 'match';
      select coalesce(jsonb_agg(jsonb_build_object(
               'part', g.part, 'tests', g.tests, 'ml', g.ml, 'mh', g.mh,
               't90_s', g.t90_s, 't90_n', g.t90_n, 'not_cured', g.not_cured, 'no_swell', g.no_swell) order by g.part), '[]'::jsonb)
        into v_parts
      from (
        select m.part, count(*)::integer as tests, round(avg(m.ml), 4) as ml, round(avg(m.mh), 4) as mh,
               round(avg(m.t90), 1) as t90_s, count(m.t90)::integer as t90_n,
               (count(*) filter (where m.not_cured))::integer as not_cured,
               (count(*) filter (where m.no_swell))::integer as no_swell
        from (
          select t.part, t.ml, t.mh, f.not_cured, f.no_swell,
                 case when f.not_cured or f.no_swell then null else t.t90_s end as t90
          from public.lab_mdr_tests t
          cross join lateral (
            select coalesce(t.part = 'F1' and t.mh - t.ml < 1, false) as not_cured,
                   coalesce(t.part = 'F2' and (
                     (t.ml::double precision > 0 and t.mh::double precision - t.ml::double precision < 0.01 * t.ml::double precision)
                     or (t.t90_s is not null and t.t90_s >= t.set_minutes * 60 - 10)), false) as no_swell
          ) f
          where upper(t.formula) = v_formula and t.production_date = v_date
            and (v_mill is null or (t.lot_mill = v_mill and t.lot_strand = v_strand))
        ) m
        group by m.part
      ) g;
    elsif v_day > 0 then
      v_level := 'near';
      v_near := jsonb_build_object('kind', 'lots', 'tests', v_day, 'lots', coalesce((
        select jsonb_agg(jsonb_build_object('mill', d.lot_mill, 'strand', d.lot_strand) order by d.lot_mill, d.lot_strand)
        from (
          select distinct t.lot_mill, t.lot_strand
          from public.lab_mdr_tests t
          where upper(t.formula) = v_formula and t.production_date = v_date and t.lot_mill is not null
        ) d), '[]'::jsonb));
    else
      v_level := 'none';
      v_lab_formula := null;
      -- Lab ไม่มีสูตรที่พิมพ์เลย: เสนอสูตรที่ต่างกันแค่เลขศูนย์นำหน้าของส่วนตัวเลข (B005 ↔ B0005)
      if not exists (select 1 from public.lab_mdr_tests t where upper(t.formula) = v_formula) then
        select jsonb_agg(jsonb_build_object('formula', c.formula, 'tests', c.tests) order by c.formula) into v_close
        from (
          select t.formula, (count(*) filter (where t.production_date = v_date))::integer as tests
          from public.lab_mdr_tests t
          where regexp_replace(upper(t.formula), '^([A-Z]+)0+', '\1') = regexp_replace(v_formula, '^([A-Z]+)0+', '\1')
          group by t.formula
        ) c;
        if v_close is not null then
          v_level := 'near';
          v_near := jsonb_build_object('kind', 'formula', 'formulas', v_close);
        end if;
      end if;
    end if;

    v_out := v_out || jsonb_build_object(
      'formula', v_formula, 'production_date', v_date, 'mill', v_mill, 'strand', v_strand,
      'level', v_level, 'lab_formula', v_lab_formula, 'parts', v_parts, 'near', v_near);
  end loop;
  return v_out;
end;
$$;

revoke all on function public.app_ncr_lab_lots(uuid, jsonb) from public, anon;
grant execute on function public.app_ncr_lab_lots(uuid, jsonb) to authenticated;
