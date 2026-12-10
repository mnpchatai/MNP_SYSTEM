-- โหลด BOM ครั้งแรกให้เล็กลง (เจ้าของเลือก 2026-12-10 "B: ลดขนาดข้อมูล" แทนการเพิ่มเครื่อง)
--
-- ปัญหา: public.app_bom_master() คืน JSON 6.56 MB (บรรทัดสูตร BOM 2.55 MB · ชิ้นงาน 2.39 MB) เครื่องฐานข้อมูลเล็ก (shared_buffers 224 MB)
--   สร้าง jsonb ก้อนนี้หลายรอบในหน่วยความจำ เวลาจึงแกว่ง 1.2–29 วินาที และเกิน statement_timeout 8 วินาทีของ authenticated (HTTP 500)
--
-- สิ่งที่เพิ่ม (ของเดิมไม่เปลี่ยนผลลัพธ์ หน้าเว็บรุ่นเก่าที่ยังเปิดค้างอยู่จึงใช้ app_bom_master เดิมได้ต่อ):
--   1. private.bom_records(bigint): p_since = -2 = ชุดเดียวกับ -1 (snapshot) แต่ส่วน items และ boms ว่าง (แก้ในที่ด้วย replace แบบ 20270110010000 §3)
--   2. private.bom_snapshot_slim() + public.app_bom_master_slim(): snapshot ที่ items / boms อยู่ในรูปตาราง { cols, opt, rows }
--      (cols = ชื่อช่องตามลำดับของ jsonb · opt = ช่องที่ไม่มีในระเบียนเมื่อค่าเป็น null · rows = ค่าตามลำดับ cols) และ boms ไม่มี lines
--      client (modules/bom-store.js) แปลงกลับเป็นระเบียนรูปเดิมทุกช่อง (ยกเว้น lines) จึงเหมือน app_bom_master ทุกค่า
--   3. public.app_bom_lines(text[] default null): บรรทัดสูตรของ BOM ทุกใบ (หรือเฉพาะเลขที่ส่งมา) รูปตาราง { cols, opt, boms: { bomId: rows } }
--      client โหลดครั้งเดียวเมื่อเปิดหน้าที่ใช้บรรทัดสูตร (BOM วางแผน ต้นทุน แผนผลิต) หรือก่อนคำสั่งบันทึกที่อ่านบรรทัด
--   ส่วนต่าง (app_bom_master_since / private.bom_delta) และคำตอบของการบันทึก (private.bom_records(p_since >= 0)) ไม่เปลี่ยน: ยังส่ง BOM พร้อม lines
--
-- สิทธิ์: สองฟังก์ชัน public ใช้ private.lab_only_block() + private.bom_reader() เหมือน app_bom_master · security definer · search_path ว่าง ·
--   ข้อมูลตามโหมดของผู้เรียก (private.bom_test_mode()) · unitCost เฉพาะผู้เห็นต้นทุน (private.rf_cost_viewer เหมือน 20270110010000) · execute เฉพาะ authenticated
--
-- นิยามที่แก้: private.bom_records(bigint) (prod md5 ก่อนแก้ ee222544d0ad842b3df3ab0530d50e93 = 20261227010000 §7 + 20270110010000 §3)
--   migration รุ่นหลังที่เปลี่ยนช่องของ items / boms ใน private.bom_records ต้องเปลี่ยน private.bom_snapshot_slim ด้วย
--   (supabase/tests/database/bom_slim_snapshot.test.sql เทียบสองชุดนี้ทุกช่อง)
-- ย้อนกลับ: drop function public.app_bom_lines(text[]), public.app_bom_master_slim(), private.bom_snapshot_slim() แล้ว replace
--   'case when p_since = -2 then ''[]''::jsonb else coalesce((' กลับเป็น 'coalesce((' และ '''[]''::jsonb) end,' กลับเป็น '''[]''::jsonb),' ในสองส่วนนี้

-- 1. private.bom_records: p_since = -2 ข้าม items / boms ---------------------------------------------------------------------------
do $$
declare
  v_def text;
  v_new text;
  v_frag record;
begin
  if to_regprocedure('private.bom_records(bigint)') is null then
    raise exception 'ไม่พบ private.bom_records(bigint)';
  end if;
  v_def := pg_get_functiondef('private.bom_records(bigint)'::regprocedure);
  if position('p_since = -2' in v_def) > 0 then
    return; -- ใส่ไว้แล้ว
  end if;
  v_new := v_def;
  for v_frag in
    select * from (values
      ($x$'items', coalesce(($x$, $x$'items', case when p_since = -2 then '[]'::jsonb else coalesce(($x$),
      ($x$and i.changed_version > p_since), '[]'::jsonb),$x$, $x$and i.changed_version > p_since), '[]'::jsonb) end,$x$),
      ($x$'boms', coalesce(($x$, $x$'boms', case when p_since = -2 then '[]'::jsonb else coalesce(($x$),
      ($x$and b.changed_version > p_since), '[]'::jsonb),$x$, $x$and b.changed_version > p_since), '[]'::jsonb) end,$x$)
    ) as f(old_text, new_text)
  loop
    if (length(v_new) - length(replace(v_new, v_frag.old_text, ''))) / length(v_frag.old_text) <> 1 then
      raise exception 'แก้ private.bom_records ไม่ได้ (ไม่พบ หรือพบมากกว่าหนึ่งที่: %)', v_frag.old_text;
    end if;
    v_new := replace(v_new, v_frag.old_text, v_frag.new_text);
  end loop;
  execute v_new;
end $$;
revoke all on function private.bom_records(bigint) from public, anon, authenticated;

-- 2. snapshot แบบกระชับ -------------------------------------------------------------------------------------------------------------
-- ช่องของระเบียนเรียงตามลำดับคีย์ของ jsonb (สั้นก่อน แล้วตามไบต์) client จึงได้ระเบียนลำดับคีย์เดียวกับ app_bom_master
create or replace function private.bom_snapshot_slim()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
      'version', coalesce((select s.version from public.bom_master_state s where s.is_test = (select private.bom_test_mode())), 0),
      'epoch', (select s.epoch from public.bom_master_state s where s.is_test = (select private.bom_test_mode())),
      'slim', true)
    || private.bom_records(-2)
    || jsonb_build_object(
      'items', jsonb_build_object(
        'cols', '["uom","code","kind","name","group","image","active","rubber","weightG","unitCost","createdAt","ownerDept","updatedAt","clonedFrom","legacyCodes","importedFrom"]'::jsonb,
        'opt', '["image","unitCost","clonedFrom","importedFrom"]'::jsonb,
        'rows', coalesce((
          select jsonb_agg(jsonb_build_array(
              i.uom, i.code, i.kind, i.name, i.item_group, i.image, i.active, i.rubber, i.weight_g,
              case when (select coalesce(private.rf_cost_viewer(private.bom_actor()), false)) then i.unit_cost end,
              private.bom_ms(i.created_at), i.owner_dept, private.bom_ms(i.updated_at), i.cloned_from, i.legacy_codes, i.imported_from)
            order by i.code collate "C")
          from public.bom_items i where i.is_test = (select private.bom_test_mode())), '[]'::jsonb)),
      'boms', jsonb_build_object(
        'cols', '["id","note","status","itemCode","revision","changeLog","createdAt","createdBy","ownerDept","approvedAt","approvedBy","supersededAt"]'::jsonb,
        'opt', '["supersededAt"]'::jsonb,
        'rows', coalesce((
          select jsonb_agg(jsonb_build_array(
              b.bom_id, b.note, b.status, b.item_code, b.revision, b.change_log,
              private.bom_ms(b.created_at), coalesce(private.bom_person(b.created_by), ''), b.owner_dept,
              private.bom_ms(b.approved_at), coalesce(private.bom_person(b.approved_by), ''), private.bom_ms(b.superseded_at))
            order by b.bom_id collate "C")
          from public.bom_boms b where b.is_test = (select private.bom_test_mode())), '[]'::jsonb)))
$$;
revoke all on function private.bom_snapshot_slim() from public, anon, authenticated;

create or replace function public.app_bom_master_slim()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.lab_only_block();
  perform private.bom_reader();
  return private.bom_snapshot_slim();
end;
$$;
revoke all on function public.app_bom_master_slim() from public, anon;
grant execute on function public.app_bom_master_slim() to authenticated;

-- 3. บรรทัดสูตรตามต้องการ -----------------------------------------------------------------------------------------------------------
-- p_bom_ids null = ทุกใบของโหมดผู้เรียก · ส่งเลขมา = เฉพาะใบเหล่านั้น (ไม่เกิน 5000 เลข) · ใบที่ไม่มีบรรทัดได้ [] · เลขที่ไม่มีไม่อยู่ในผล
-- version / epoch = รุ่นข้อมูล ณ ตอนอ่าน (client ทิ้งผลที่ epoch ไม่ตรงชุดที่ถือ)
create or replace function public.app_bom_lines(p_bom_ids text[] default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.lab_only_block();
  perform private.bom_reader();
  if p_bom_ids is not null and coalesce(cardinality(p_bom_ids), 0) > 5000 then
    raise exception 'BOM_INVALID_PAYLOAD';
  end if;
  return jsonb_build_object(
    'version', coalesce((select s.version from public.bom_master_state s where s.is_test = (select private.bom_test_mode())), 0),
    'epoch', (select s.epoch from public.bom_master_state s where s.is_test = (select private.bom_test_mode())),
    'cols', '["qty","uom","note","step","flags","scrapPct","childCode","consumerDept","producerDept"]'::jsonb,
    'opt', '["step"]'::jsonb,
    'boms', coalesce((
      select jsonb_object_agg(b.bom_id, coalesce(x.rows, '[]'::jsonb))
      from public.bom_boms b
      left join lateral (
        select jsonb_agg(jsonb_build_array(l.qty, l.uom, l.note, l.step, l.flags, l.scrap_pct, l.child_code, l.consumer_dept, l.producer_dept)
                         order by l.line_no) as rows
        from public.bom_bom_lines l where l.bom_pk = b.id) x on true
      where b.is_test = (select private.bom_test_mode()) and (p_bom_ids is null or b.bom_id = any (p_bom_ids))), '{}'::jsonb));
end;
$$;
revoke all on function public.app_bom_lines(text[]) from public, anon;
grant execute on function public.app_bom_lines(text[]) to authenticated;
