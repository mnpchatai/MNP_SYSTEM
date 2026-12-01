-- ============================================================================
-- ใบแจ้งซ่อม IT (itrp): IT แนบรูป/ไฟล์ "ผลงาน" ตอนส่งงาน ให้ผู้แจ้งดูก่อนยืนยันรับงาน
-- ----------------------------------------------------------------------------
-- ที่มา: ก่อนหน้านี้ไฟล์แนบมีแค่ 3 ช่วง (ตอนแจ้ง / รอบขอแก้ไขของผู้แจ้ง / ข้อความถาม-ตอบ) และ IT ลงทะเบียนไฟล์ให้ใบไม่ได้
--        (app_itrp_add_attachment เฉพาะผู้แจ้ง) ผู้แจ้งจึงไม่เห็นภาพ/เอกสารผลงานที่ IT ส่งมอบ
--
-- สิ่งที่ทำ (ไม่มีตารางใหม่):
--   1) public.itrp_attachments: เพิ่มคอลัมน์ report_id (ว่างได้) อ้างบันทึกการซ่อมของการส่งงานรอบนั้น (FK คู่กับ request_id)
--      · ไฟล์ผลงานผูกกับ "บันทึกการซ่อมแต่ละชุด" (ส่งงานใหม่หลังขอแก้ไข = ชุดใหม่ มีไฟล์ของตัวเอง) · เพิ่มได้อย่างเดียวเหมือนเดิม (trigger เดิมคุมอยู่)
--      · constraint itrp_attachments_one_owner: ผูกได้อย่างใดอย่างหนึ่งจาก 3 (รอบแก้ไข / ข้อความ / บันทึกการซ่อม) ไม่ใช่หลายอย่างพร้อมกัน
--      · public.itrp_repair_reports: เพิ่ม unique (id, request_id) เป็นเป้าหมายของ FK ข้างบน (id เป็น PK อยู่แล้ว ไม่กระทบข้อมูล)
--   2) public.app_itrp_add_report_attachment(request, report, path, file_name, mime, size) -> uuid  (ใหม่)
--      เฉพาะผู้ดูแลงาน IT (itwo_staff.is_it_admin) · เฉพาะบันทึกการซ่อม "ชุดล่าสุด" ของใบ · เฉพาะตอนใบอยู่สถานะ it_closed (เพิ่งส่งงาน ผู้แจ้งยังไม่ตอบรับ/ขอแก้ไข)
--      ภายใน 30 นาทีหลังส่งงาน (private.itrp_attach_window) · ≤10 ไฟล์ต่อบันทึก · ชนิด/ขนาดใช้ค่าจาก Storage (เหมือนตัวอื่น) · ลองใหม่ด้วย path เดิมได้ (คืนทะเบียนเดิม)
--   3) private.itrp_report_attach_open (ใหม่) + replace private.itrp_storage_can_upload: นโยบายอัปโหลดของ Storage ให้ผู้ดูแลงาน IT อัปโหลดใต้โฟลเดอร์ของใบได้
--      ตามเงื่อนไขเดียวกับข้อ 2 · เพดานจำนวนไฟล์ต่อโฟลเดอร์นับบันทึกการซ่อมเพิ่มเข้าไปด้วย
--   4) replace private.itrp_report_json: เพิ่มคีย์ attachments[] ของบันทึกแต่ละชุด (ใช้ใน repair_report และ repair_reports[] ของ get_detail) · คีย์เดิมไม่เปลี่ยน
--   5) replace public.app_itrp_get_detail: เหมือน 20270108010000 ทุกบรรทัด ต่างที่เดียว: attachments[] ของใบไม่รวมไฟล์ผลงาน (report_id is null)
--      เพราะไฟล์ผลงานอยู่ใน repair_report(s)[].attachments แล้ว (ไม่เช่นนั้นจะถูกนับเป็น "ไฟล์ตอนแจ้ง")
--   6) replace public.app_sandbox_purge_itrp: เหมือน 20270108010000 ทุกบรรทัด ต่างที่ลำดับลบ: itrp_attachments ก่อน itrp_repair_reports (FK ใหม่)
--
-- ฟังก์ชันเดิมที่ replace (เริ่มจากนิยามล่าสุดบน main · ก่อน apply ที่ production ให้เทียบ md5(pg_get_functiondef(oid)) กับ prod ตรง ๆ ถ้าไม่ตรงให้หยุดแล้วตรวจว่ามี migration อื่นแก้ไปก่อน):
--   private.itrp_storage_can_upload(text, boolean)   ต้นทาง 20261212010000
--   private.itrp_report_json(uuid)                    ต้นทาง 20261218010000
--   public.app_itrp_get_detail(uuid)                  ต้นทาง 20270108010000
--   public.app_sandbox_purge_itrp()                   ต้นทาง 20270108010000
--   (ไม่ drop ฟังก์ชันใดเลย · ลายเซ็นไม่เปลี่ยน · สิทธิ์เรียกคงเดิม)
--
-- ความปลอดภัย:
--   - ฟังก์ชันใหม่เป็น SECURITY DEFINER + search_path = '' · มี private.lab_only_block() · anon เรียกไม่ได้ · authenticated เรียกได้ (ภายในตรวจบทบาทซ้ำ)
--   - ไม่มีทางลบ/แก้ไฟล์ (ISO): trigger append-only ของ itrp_attachments คงเดิม · บัคเก็ตจริงไม่มี policy DELETE/UPDATE
--   - ไฟล์ผลงานอ่านได้ตามสิทธิ์เห็นใบเดิม (itrp_storage_can_read ไม่เปลี่ยน): ผู้แจ้ง ทีม IT ผู้อนุมัติแผนก
--
-- ลำดับ deploy: หน้าเว็บตรวจว่ามี app_itrp_add_report_attachment ก่อนแสดงช่องแนบไฟล์ผลงาน (ไม่มี = ซ่อนเงียบ ๆ ส่งงานได้ตามเดิม) และอ่านคีย์ attachments ของบันทึกแบบทนว่าง
--   จึง merge หน้าเว็บก่อน apply ได้โดยไม่เสียหาย
--
-- ย้อน: replace ทั้ง 4 ฟังก์ชันกลับเป็นนิยามเดิม (ต้นทางตามรายการข้างบน) แล้ว drop function public.app_itrp_add_report_attachment(uuid, uuid, text, text, text, bigint),
--       drop function private.itrp_report_attach_open(public.itrp_requests, public.employees) · ถ้ายังไม่มีไฟล์ผลงาน drop column report_id ได้
--       (ถ้ามีแล้ว ห้ามย้อนส่วนข้อมูล: ไฟล์ผลงานเป็นหลักฐาน ISO)
-- ============================================================================

do $$
begin
  if to_regprocedure('public.app_itrp_get_detail(uuid)') is null
     or to_regprocedure('public.app_sandbox_purge_itrp()') is null
     or to_regprocedure('private.itrp_storage_can_upload(text, boolean)') is null
     or to_regprocedure('private.itrp_report_json(uuid)') is null then
    raise exception 'ไม่พบฟังก์ชันใบแจ้งซ่อมที่ต้องแก้ กรุณา apply migration ของ itrp ก่อนหน้าให้ครบ (ถึง 20270108010000_itrp_request_devices.sql)';
  end if;
  if to_regclass('public.itrp_request_devices') is null then
    raise exception 'ไม่พบตาราง itrp_request_devices กรุณา apply 20270108010000_itrp_request_devices.sql ก่อน';
  end if;
end;
$$;

-- 1. โครงสร้าง ------------------------------------------------------------------------------
alter table public.itrp_repair_reports
  add constraint itrp_repair_reports_id_request_key unique (id, request_id);

alter table public.itrp_attachments add column report_id uuid;
alter table public.itrp_attachments
  add constraint itrp_attachments_report_fk foreign key (report_id, request_id) references public.itrp_repair_reports (id, request_id);
-- ผูกได้อย่างใดอย่างหนึ่ง (รอบแก้ไข หรือ ข้อความ หรือ บันทึกการซ่อม) ไม่ใช่หลายอย่างพร้อมกัน
alter table public.itrp_attachments drop constraint itrp_attachments_one_owner;
alter table public.itrp_attachments
  add constraint itrp_attachments_one_owner check (num_nonnulls(rework_id, comment_id, report_id) <= 1);
create index itrp_attachments_report_idx on public.itrp_attachments (report_id) where report_id is not null;
comment on column public.itrp_attachments.report_id is
  'ไฟล์ผลงานที่ IT แนบตอนส่งงาน: อ้างบันทึกการซ่อมของการส่งงานรอบนั้น · ว่าง = ไฟล์ตอนแจ้ง/รอบแก้ไข/ข้อความถาม-ตอบ';

-- 2. IT แนบไฟล์ผลงานได้เมื่อ: เป็นผู้ดูแลงาน IT · ใบเพิ่งถูกส่งงาน (it_closed) · ภายในหน้าต่างเวลาหลังส่งงานของบันทึกชุดล่าสุด --------------
create or replace function private.itrp_report_attach_open(p_req public.itrp_requests, p_actor public.employees)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_req.id is not null
    and p_actor.id is not null
    and p_actor.is_test = p_req.is_test
    and p_req.status = 'it_closed'
    and private.itrp_is_it_admin(p_actor.id)
    and exists (
      select 1 from public.itrp_repair_reports r
      where r.request_id = p_req.id
        and r.completed_event_id = (select max(x.completed_event_id) from public.itrp_repair_reports x where x.request_id = p_req.id)
        and now() - r.created_at <= private.itrp_attach_window()
    )
$$;

-- 3. Storage: นโยบายอัปโหลด (เหมือน 20261212010000 ทุกบรรทัด เพิ่มเฉพาะเงื่อนไขผู้ดูแลงาน IT แนบไฟล์ผลงาน + นับบันทึกการซ่อมในเพดานจำนวนไฟล์) --------------
create or replace function private.itrp_storage_can_upload(p_name text, p_is_test boolean)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_req public.itrp_requests%rowtype;
  v_actor public.employees%rowtype;
  v_id uuid := private.itrp_file_path_order_id(p_name);
begin
  if v_id is null then
    return false;
  end if;
  v_actor := private.itrp_actor_quiet();
  if v_actor.id is null then
    return false;
  end if;
  select * into v_req from public.itrp_requests w where w.id = v_id;
  if v_req.id is null or v_req.is_test <> p_is_test or v_actor.is_test <> p_is_test then
    return false;
  end if;
  if not (
       (v_req.requester_id = v_actor.id
        and (private.itrp_initial_attach_open(v_req) or private.itrp_rework_attach_open(v_req, null)))
       or private.itrp_comment_attach_open(v_req, null, v_actor)
       or private.itrp_report_attach_open(v_req, v_actor)
     ) then
    return false;
  end if;
  return (
    select count(*) from storage.objects o
    where o.bucket_id = case when p_is_test then 'itrp-test-files' else 'itrp-files' end
      and starts_with(o.name, v_id::text || '/')
  ) < 20 * (1
            + (select count(*) from public.itrp_reworks r where r.request_id = v_id)
            + (select count(*) from public.itrp_comments c where c.request_id = v_id)
            + (select count(*) from public.itrp_repair_reports p where p.request_id = v_id));
end;
$$;

-- 4. ลงทะเบียนไฟล์ผลงานที่อัปโหลดแล้ว · ผู้ดูแลงาน IT เท่านั้น ------------------------------------
create or replace function public.app_itrp_add_report_attachment(p_request_id uuid, p_report_id uuid, p_storage_path text, p_file_name text, p_mime_type text, p_size_bytes bigint)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_req public.itrp_requests%rowtype;
  v_report public.itrp_repair_reports%rowtype;
  v_file_name text := private.itrp_clean(p_file_name);
  v_existing public.itrp_attachments%rowtype;
  v_file record;
  v_id uuid;
begin
  perform private.lab_only_block();
  v_actor := private.itrp_actor();
  if not private.itrp_is_it_admin(v_actor.id) then
    raise exception 'เฉพาะผู้ดูแลงาน IT เท่านั้นที่แนบไฟล์ผลงานได้' using errcode = 'insufficient_privilege';
  end if;

  select * into v_req from public.itrp_requests w where w.id = p_request_id for update;
  if v_req.id is null or v_req.is_test <> v_actor.is_test then
    raise exception 'ไม่พบใบแจ้งซ่อมนี้' using errcode = 'check_violation';
  end if;
  select * into v_report from public.itrp_repair_reports r where r.id = p_report_id and r.request_id = v_req.id;
  if v_report.id is null then
    raise exception 'ไม่พบบันทึกการซ่อมนี้ในใบแจ้งซ่อม' using errcode = 'check_violation';
  end if;
  if v_report.completed_event_id <> (select max(x.completed_event_id) from public.itrp_repair_reports x where x.request_id = v_req.id) then
    raise exception 'แนบไฟล์ได้เฉพาะบันทึกการซ่อมของการส่งงานครั้งล่าสุด' using errcode = 'check_violation';
  end if;

  -- path ต้องอยู่ใต้โฟลเดอร์ของใบนี้ และรูปแบบถูกต้อง
  if p_storage_path is null or private.itrp_file_path_order_id(p_storage_path) is distinct from v_req.id then
    raise exception 'ที่อยู่ไฟล์ไม่ถูกต้อง หรือไม่ใช่ไฟล์ของใบแจ้งซ่อมนี้' using errcode = 'check_violation';
  end if;
  if v_file_name is null then
    raise exception 'กรุณาระบุชื่อไฟล์' using errcode = 'check_violation';
  end if;
  if char_length(v_file_name) > 200 then
    raise exception 'ชื่อไฟล์ต้องไม่เกิน 200 ตัวอักษร' using errcode = 'check_violation';
  end if;

  -- ลองใหม่หลังเน็ตหลุด: path เดิมของบันทึกเดียวกันที่ลงทะเบียนแล้ว = คืนทะเบียนเดิม (ไม่ตรวจหน้าต่างเวลาซ้ำ ไฟล์ถูกลงทะเบียนไปแล้ว)
  select * into v_existing from public.itrp_attachments a where a.storage_path = p_storage_path;
  if v_existing.id is not null then
    if v_existing.request_id = v_req.id and v_existing.report_id is not distinct from v_report.id then
      return v_existing.id;
    end if;
    raise exception 'ไฟล์นี้ถูกลงทะเบียนไว้แล้ว' using errcode = 'check_violation';
  end if;

  if v_req.status <> 'it_closed' then
    raise exception '%', case
      when v_req.status = 'in_progress' then 'ใบแจ้งซ่อมกลับมากำลังดำเนินการแล้ว (ผู้แจ้งขอแก้ไขงาน) แนบไฟล์ผลงานของการส่งงานครั้งก่อนไม่ได้'
      when v_req.status = 'received' then 'ผู้แจ้งยืนยันรับงานแล้ว แนบไฟล์ผลงานเพิ่มไม่ได้'
      else 'ใบแจ้งซ่อมนี้ไม่อยู่ในสถานะที่แนบไฟล์ผลงานได้ (แนบได้หลังส่งงาน ก่อนผู้แจ้งตอบรับหรือขอแก้ไข)'
    end using errcode = 'check_violation';
  end if;
  if now() - v_report.created_at > private.itrp_attach_window() then
    raise exception 'หมดเวลาแนบไฟล์แล้ว (แนบได้ภายใน 30 นาทีหลังส่งงาน)' using errcode = 'check_violation';
  end if;
  if (select count(*) from public.itrp_attachments a where a.report_id = v_report.id) >= 10 then
    raise exception 'แนบไฟล์ผลงานได้ไม่เกิน 10 ไฟล์ต่อการส่งงาน' using errcode = 'check_violation';
  end if;

  -- ไฟล์ต้องอยู่ใน Storage จริง ในบัคเก็ตตามโหมดของใบ และผู้เรียกเป็นคนอัปโหลดเอง (ชนิด/ขนาดใช้ค่าจาก Storage ค่า p_mime_type / p_size_bytes ไม่ถูกเชื่อ)
  select * into v_file from private.itrp_read_stored_file(v_req.is_test, p_storage_path);

  insert into public.itrp_attachments (is_test, request_id, report_id, storage_path, file_name, mime_type, size_bytes, uploaded_by)
  values (v_req.is_test, v_req.id, v_report.id, p_storage_path, v_file_name, v_file.mime_type, v_file.size_bytes, v_actor.id)
  returning itrp_attachments.id into v_id;
  return v_id;
end;
$$;

-- 5. get_detail: บันทึกการซ่อมแต่ละชุดคืนไฟล์ผลงานของมันเอง (private.itrp_report_json) · คีย์เดิมไม่เปลี่ยน เพิ่ม attachments[] ---------------------------
-- attachments[] = [{id, storage_path, bucket, file_name, mime_type, size_bytes, created_at}] เรียงตามเวลาแนบ · ไม่มี = []
create or replace function private.itrp_report_json(p_report_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', r.id,
    'completed_event_id', r.completed_event_id,
    'completed_at', ev.created_at,
    'completed_by_employee_no', a.employee_no,
    'completed_by_full_name', a.first_name || ' ' || a.last_name,
    'cause', r.cause,
    'cause_kind', r.cause_kind,
    'cause_kind_note', r.cause_kind_note,
    'repair_method', r.repair_method,
    'repair_vendor', r.repair_vendor,
    'repair_action', r.repair_action,
    'pr_po_no', r.pr_po_no,
    'parts', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'line_no', p.line_no,
               'item_name', p.item_name,
               'quantity', p.quantity,
               'price', p.price,
               'note', p.note
             ) order by p.line_no), '[]'::jsonb)
      from public.itrp_repair_parts p
      where p.report_id = r.id),
    'devices', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'seq', d.seq,
               'device_code', d.device_code,
               'symptom_note', d.symptom_note,
               'action_note', d.action_note,
               'remark', d.remark
             ) order by d.seq), '[]'::jsonb)
      from public.itrp_report_devices d
      where d.report_id = r.id),
    'attachments', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', att.id,
               'storage_path', att.storage_path,
               'bucket', case when att.is_test then 'itrp-test-files' else 'itrp-files' end,
               'file_name', att.file_name,
               'mime_type', att.mime_type,
               'size_bytes', att.size_bytes,
               'created_at', att.created_at
             ) order by att.created_at, att.id), '[]'::jsonb)
      from public.itrp_attachments att
      where att.report_id = r.id)
  )
  from public.itrp_repair_reports r
  join public.itrp_events ev on ev.id = r.completed_event_id
  join public.employees a on a.id = r.created_by
  where r.id = p_report_id
$$;;

-- 6. get_detail (replace) -----------------------------------------------------------------------
-- เหมือน 20270108010000 ทุกบรรทัด ต่างที่เดียว: ไฟล์ของใบ (attachments) ไม่รวมไฟล์ผลงาน (att.report_id is null) · ไฟล์ผลงานอยู่ใน repair_report(s)[].attachments
CREATE OR REPLACE FUNCTION public.app_itrp_get_detail(p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor public.employees%rowtype;
  v_req public.itrp_requests%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itrp_actor();
  select * into v_req from public.itrp_requests w where w.id = p_request_id;
  if v_req.id is null or not private.itrp_can_view(v_req, v_actor) then
    raise exception 'ไม่พบใบแจ้งซ่อมนี้หรือคุณไม่มีสิทธิ์ดูใบนี้' using errcode = 'insufficient_privilege';
  end if;

  return jsonb_build_object(
    'id', v_req.id,
    'is_test', v_req.is_test,
    'doc_no', v_req.doc_no,
    'doc_year', v_req.doc_year,
    'doc_seq', v_req.doc_seq,
    'requester_id', v_req.requester_id,
    'department_id', v_req.department_id,
    'asset_code', v_req.asset_code,
    'host_code', v_req.host_code,
    'devices', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'seq', d.seq,
               'type_code', d.type_code,
               'device_code', d.device_code,
               'from_register', d.from_register,
               'note', d.note
             ) order by d.seq), '[]'::jsonb)
      from public.itrp_request_devices d
      where d.request_id = v_req.id),
    'device_name', v_req.device_name,
    'request_kind', v_req.request_kind,
    'request_kind_note', v_req.request_kind_note,
    'repair_target', v_req.repair_target,
    'repair_target_note', v_req.repair_target_note,
    'symptom', v_req.symptom,
    'is_urgent', v_req.is_urgent,
    'status', v_req.status,
    'info_return_status', v_req.info_return_status,
    'created_at', v_req.created_at,
    'rework_round', (select coalesce(max(r.round_no), 0) from public.itrp_reworks r where r.request_id = v_req.id),
    -- วันที่กำหนดเสร็จของรอบขอแก้ไขล่าสุด (ไม่มีรอบแก้ไข = null · ใบแจ้งซ่อมไม่มีวันที่ต้องการงานตอนแจ้ง)
    'latest_due_date', (select r.due_date from public.itrp_reworks r where r.request_id = v_req.id order by r.round_no desc limit 1),
    'requester', (
      select jsonb_build_object('employee_no', r.employee_no, 'full_name', r.first_name || ' ' || r.last_name)
      from public.employees r where r.id = v_req.requester_id),
    'department', (
      select jsonb_build_object('code', d.code, 'name_th', d.name_th)
      from public.departments d where d.id = v_req.department_id),
    -- ประวัติ ISO เรียงตาม id (identity = ลำดับเหตุการณ์จริง) พร้อมชื่อผู้ทำ
    'events', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', ev.id,
               'action', ev.action,
               'reason', ev.reason,
               'created_at', ev.created_at,
               'actor_employee_no', a.employee_no,
               'actor_full_name', a.first_name || ' ' || a.last_name
             ) order by ev.id), '[]'::jsonb)
      from public.itrp_events ev
      join public.employees a on a.id = ev.actor_id
      where ev.request_id = v_req.id),
    'reworks', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', rw.id,
               'round_no', rw.round_no,
               'details', rw.details,
               'due_date', rw.due_date,
               'created_at', rw.created_at,
               'requested_by_employee_no', a.employee_no,
               'requested_by_full_name', a.first_name || ' ' || a.last_name
             ) order by rw.round_no), '[]'::jsonb)
      from public.itrp_reworks rw
      join public.employees a on a.id = rw.requested_by
      where rw.request_id = v_req.id),
    -- ไฟล์ตอนแจ้ง/รอบแก้ไข (ไฟล์ของข้อความถาม/ตอบอยู่ใน comments[].attachments)
    'attachments', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', att.id,
               'rework_id', att.rework_id,
               'round_no', coalesce(rw.round_no, 0),
               'storage_path', att.storage_path,
               'bucket', case when att.is_test then 'itrp-test-files' else 'itrp-files' end,
               'file_name', att.file_name,
               'mime_type', att.mime_type,
               'size_bytes', att.size_bytes,
               'created_at', att.created_at,
               'uploaded_by_full_name', a.first_name || ' ' || a.last_name
             ) order by coalesce(rw.round_no, 0), att.created_at, att.id), '[]'::jsonb)
      from public.itrp_attachments att
      join public.employees a on a.id = att.uploaded_by
      left join public.itrp_reworks rw on rw.id = att.rework_id
      where att.request_id = v_req.id and att.comment_id is null and att.report_id is null),
    -- ถามตอบ (ทุกคนที่เห็นใบเห็นครบ) เรียงตามลำดับจริง (id)
    'comments', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', c.id,
               'kind', c.kind,
               'stage', c.stage,
               'body', c.body,
               'reply_to', c.reply_to,
               'created_at', c.created_at,
               'author_employee_no', a.employee_no,
               'author_full_name', a.first_name || ' ' || a.last_name,
               'attachments', (
                 select coalesce(jsonb_agg(jsonb_build_object(
                          'id', att.id,
                          'storage_path', att.storage_path,
                          'bucket', case when att.is_test then 'itrp-test-files' else 'itrp-files' end,
                          'file_name', att.file_name,
                          'mime_type', att.mime_type,
                          'size_bytes', att.size_bytes,
                          'created_at', att.created_at
                        ) order by att.created_at, att.id), '[]'::jsonb)
                 from public.itrp_attachments att
                 where att.comment_id = c.id)
             ) order by c.id), '[]'::jsonb)
      from public.itrp_comments c
      join public.employees a on a.id = c.author_id
      where c.request_id = v_req.id),
    -- คำถามที่ค้างอยู่ (เฉพาะตอนใบ need_info) ไม่มี = null
    'info_pending', case when v_req.status = 'need_info' then (
      select jsonb_build_object(
               'comment_id', q.id,
               'stage', q.stage,
               'body', q.body,
               'asked_at', q.created_at,
               'asked_by_employee_no', a.employee_no,
               'asked_by_full_name', a.first_name || ' ' || a.last_name)
      from public.itrp_comments q
      join public.employees a on a.id = q.author_id
      where q.id = (private.itrp_pending_question(v_req.id)).id) end,
    -- ลายเซ็นอนุมัติ (event แรกของแต่ละขั้น) ยังไม่อนุมัติ = null · it_mgr = "รับทราบ ฝ่ายบริหาร" บนใบพิมพ์
    'approvals', jsonb_build_object(
      'dept', (
        select jsonb_build_object('by', a.first_name || ' ' || a.last_name, 'at', ev.created_at, 'reason', ev.reason)
        from public.itrp_events ev join public.employees a on a.id = ev.actor_id
        where ev.request_id = v_req.id and ev.action = 'dept_approved'
        order by ev.id limit 1),
      'it_mgr', (
        select jsonb_build_object('by', a.first_name || ' ' || a.last_name, 'at', ev.created_at, 'reason', ev.reason)
        from public.itrp_events ev join public.employees a on a.id = ev.actor_id
        where ev.request_id = v_req.id and ev.action = 'it_mgr_approved'
        order by ev.id limit 1)
    ),
    -- เวลาดำเนินการซ่อมบนใบพิมพ์: เริ่ม = event started · ซ่อมเสร็จ/ส่งมอบงาน = event completed ล่าสุด (ผู้กด = ช่างผู้ดำเนินการ) · รับมอบงาน = ผู้แจ้งที่กดรับ
    -- รวมเวลา (วัน/ชม.) ให้หน้าเว็บคำนวณจาก started.at ถึง completed.at ตอนแสดง
    'started', (
      select jsonb_build_object('by', a.first_name || ' ' || a.last_name, 'at', ev.created_at)
      from public.itrp_events ev join public.employees a on a.id = ev.actor_id
      where ev.request_id = v_req.id and ev.action = 'started'
      order by ev.id limit 1),
    'completed', (
      select jsonb_build_object('by', a.first_name || ' ' || a.last_name, 'at', ev.created_at)
      from public.itrp_events ev join public.employees a on a.id = ev.actor_id
      where ev.request_id = v_req.id and ev.action = 'completed'
      order by ev.id desc limit 1),
    'received', (
      select jsonb_build_object('by', a.first_name || ' ' || a.last_name, 'at', ev.created_at)
      from public.itrp_events ev join public.employees a on a.id = ev.actor_id
      where ev.request_id = v_req.id and ev.action = 'received'
      order by ev.id desc limit 1),
    -- มีการขอแก้ไขค้างอยู่ (ขอแก้ไขหลังการส่งงานล่าสุด และ IT ยังไม่ส่งงานใหม่) = ช่อง "ส่งแก้ไข" บนใบพิมพ์
    'rework_open', coalesce((
      select max(ev.id) from public.itrp_events ev where ev.request_id = v_req.id and ev.action = 'rework_requested'
    ) > coalesce((
      select max(ev.id) from public.itrp_events ev where ev.request_id = v_req.id and ev.action = 'completed'
    ), 0), false),
    -- บันทึกการซ่อม: ชุดล่าสุด (ใช้แสดง/พิมพ์) และทุกชุดเรียงตามการส่งงาน (ประวัติ · ชุดล่าสุดอยู่ท้ายสุด) ยังไม่เคยส่งงาน = null / []
    'repair_report', (
      select private.itrp_report_json(r.id)
      from public.itrp_repair_reports r where r.request_id = v_req.id
      order by r.completed_event_id desc limit 1),
    'repair_reports', (
      select coalesce(jsonb_agg(private.itrp_report_json(r.id) order by r.completed_event_id), '[]'::jsonb)
      from public.itrp_repair_reports r where r.request_id = v_req.id),
    -- นาทีทำงานของ IT (เวลาทำงานเท่านั้น หักช่วงรอผู้แจ้งตอบ) · null = IT ยังไม่เคยส่งงาน
    'work_minutes', private.itrp_work_minutes(v_req.id),
    'allowed_actions', to_jsonb(private.itrp_allowed_actions(v_req, v_actor))
  );
end;
$function$;;

-- 7. ล้างข้อมูลทดสอบ (replace) ---------------------------------------------------------------------
-- เหมือน 20270108010000 ทุกบรรทัด ต่างที่ลำดับลบ: ไฟล์แนบ (อ้างบันทึกการซ่อมแล้ว) ต้องถูกลบก่อนบันทึกการซ่อม
create or replace function public.app_sandbox_purge_itrp()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin public.employees%rowtype;
  v_persona public.employees%rowtype;
  v_table text;
  v_n integer;
  v_deleted integer := 0;
  v_files text[];
  v_claim_sub text;
  v_claims text;
begin
  perform private.lab_only_block();
  v_admin := private.sandbox_admin();
  v_persona := private.sandbox_persona();
  if v_persona.id is null then
    raise exception 'SANDBOX_NOT_ACTIVE';
  end if;

  -- ล็อกตารางเขียนของโมดูลทั้งหมดไว้จนจบ transaction (ยังอ่านได้) กันคนอื่นแจ้ง/อนุมัติใบทดสอบพร้อมกันระหว่างล้าง
  -- จนเหลือแถวลูกกำพร้า หรือได้เลข TEST- ที่ชนกับตัวนับที่กำลังถูกลบ · ถ้าสั่งพร้อมกัน ฝั่งที่มาทีหลังจะรอแล้วทำงานหลังล้างเสร็จ
  -- ลำดับล็อกเรียงตามลำดับที่ RPC อื่นแตะ (ตัวนับ -> ใบ -> รอบแก้ไข/ข้อความ/ไฟล์แนบ -> ประวัติ -> บันทึกการซ่อม/อะไหล่/เครื่อง -> admin_log -> ทะเบียนเครื่อง/ประวัติย้อนหลัง -> บันทึกเปลี่ยนชิ้นส่วน -> อุปกรณ์ที่ผู้แจ้งเลือก) กัน deadlock
  lock table public.itrp_doc_counters, public.itrp_requests, public.itrp_reworks, public.itrp_comments, public.itrp_attachments,
             public.itrp_events, public.itrp_repair_reports, public.itrp_repair_parts, public.itrp_report_devices, public.itrp_admin_log,
             public.itrp_devices, public.itrp_device_log, public.itrp_history_entries, public.itrp_history_entry_revisions,
             public.itrp_part_changes, public.itrp_request_devices in exclusive mode;

  -- ตรวจสิทธิ์ครบแล้วและลบเฉพาะ is_test: พักค่า claims ไว้แล้วเคลียร์ (transaction-local) ให้ trigger โหมดทดสอบไม่ต้องหา persona ทุกแถว
  -- ตั้ง itrp.purge = on (transaction-local) ให้ trigger ประวัติยอมให้ลบแถวทดสอบเท่านั้น
  v_claim_sub := current_setting('request.jwt.claim.sub', true);
  v_claims := current_setting('request.jwt.claims', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  perform set_config('itrp.purge', 'on', true);

  -- ลูกก่อนแม่: อุปกรณ์ที่ผู้แจ้งเลือก -> บันทึกเปลี่ยนชิ้นส่วน -> อะไหล่/เครื่องที่ซ่อม -> ไฟล์แนบ (อ้างรอบแก้ไข/ข้อความ/บันทึกการซ่อม) -> บันทึกการซ่อม (อ้าง event) -> ข้อความ (อ้างกันเองลบในคำสั่งเดียวได้) -> รอบแก้ไข -> ประวัติ -> ... -> ใบ
  -- แล้วค่อยลบกลุ่มทะเบียนเครื่อง/ประวัติย้อนหลัง (ไม่อ้างตารางใบ): รอยแก้ -> ประวัติย้อนหลัง -> log ทะเบียน -> ทะเบียนเครื่อง
  foreach v_table in array array['itrp_request_devices', 'itrp_part_changes', 'itrp_repair_parts', 'itrp_report_devices', 'itrp_attachments', 'itrp_repair_reports', 'itrp_comments', 'itrp_reworks',
                                 'itrp_events', 'itrp_admin_log', 'itrp_requests', 'itrp_doc_counters',
                                 'itrp_history_entry_revisions', 'itrp_history_entries', 'itrp_device_log', 'itrp_devices'] loop
    execute format('delete from public.%I where is_test', v_table);
    get diagnostics v_n = row_count;
    v_deleted := v_deleted + v_n;
  end loop;

  perform set_config('itrp.purge', 'off', true);
  perform set_config('request.jwt.claim.sub', coalesce(v_claim_sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);

  select coalesce(array_agg(o.name order by o.name), '{}'::text[]) into v_files
  from storage.objects o where o.bucket_id = 'itrp-test-files';

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (v_admin.id, 'ITRP_SANDBOX_PURGE', 'itrp_requests', v_admin.id::text,
          jsonb_build_object('deleted', v_deleted, 'is_test', true, 'persona_employee_no', v_persona.employee_no,
                             'files_to_remove', cardinality(v_files)));
  return jsonb_build_object('deleted', v_deleted, 'files', to_jsonb(v_files));
end;
$$;;

-- 8. สิทธิ์เรียกฟังก์ชัน (เหมือนส่วน 9 ของ 20270108010000 · รันซ้ำทั้งชุดได้ ผลเดียวกัน) -----------------
do $$
declare
  v_sig text;
begin
  for v_sig in
    select p.oid::regprocedure::text
    from pg_catalog.pg_proc p
    where p.pronamespace = 'private'::regnamespace and p.proname like 'itrp\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_sig);
  end loop;
  for v_sig in
    select p.oid::regprocedure::text
    from pg_catalog.pg_proc p
    where p.pronamespace = 'private'::regnamespace
      and p.proname in ('itrp_storage_can_read', 'itrp_storage_can_upload', 'itrp_storage_test_file_removable')
  loop
    execute format('grant execute on function %s to authenticated', v_sig);
  end loop;
  for v_sig in
    select p.oid::regprocedure::text
    from pg_catalog.pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and (p.proname like 'app\_itrp\_%' or p.proname = 'app_sandbox_purge_itrp')
  loop
    execute format('revoke all on function %s from public, anon', v_sig);
    execute format('grant execute on function %s to authenticated', v_sig);
  end loop;
end $$;
