-- ============================================================================
-- ระบบสำนักงาน (ใบสั่งงาน IT / ใบแจ้งซ่อม IT / ใบขอสิทธิ์ IT): เพิ่ม stage_since ให้ list RPC ที่หน้าแรก "งานของคุณวันนี้" ใช้
--
-- ที่มา: เจ้าของสั่ง 30/11/2026 · ตัวอย่างจริงใบ IT01-26/009: แจ้ง ศ. 27/11 · อนุมัติครบ ศ. · IT รับงาน จ. 30/11 → งาน "ส่งงาน" ของ IT
--   ต้องนับ "ค้าง N วัน" จากวันที่ IT รับงาน (จ.) ไม่ใช่จากวันแจ้ง (ศ.) เดิมหน้าแรกนับจาก created_at ซึ่งทำให้งานที่เพิ่งมาถึงขั้นนี้ดูค้างนานเกินจริง
--
-- stage_since = เวลาที่ใบ "มาถึงขั้นปัจจุบัน" = เวลาของ event ล่าสุดในประวัติของใบ (ไม่มี event = created_at)
--   ทุก action ที่มีใน CHECK ของตาราง events ล้วนเปลี่ยนสถานะหรือเปลี่ยนว่าใบรอใคร จึงนับทุก action:
--     itwo / itrp : created, dept_approved, dept_rejected, it_mgr_approved, it_mgr_rejected, cancelled, started, completed,
--                   received, rework_requested, info_requested, info_provided
--     itar        : created, dept_approved, dept_rejected, it_mgr_approved, it_mgr_rejected, cancelled, started, applied,
--                   acknowledged, info_requested, info_provided
--   ข้อความถาม-ตอบ ไฟล์แนบ และบันทึกการซ่อมอยู่ในตารางอื่น (itwo_comments, *_attachments, itrp_repair_reports …) ไม่ใช่ events จึงไม่ขยับ stage_since
--   ข้อยกเว้น 2 ข้อ (เฉพาะ itwo / itrp ที่มีงานด่วน: IT เริ่มทำก่อนอนุมัติครบ แล้วผู้จัดการอนุมัติตามหลัง) — event เหล่านี้ไม่เปลี่ยนว่าผู้ดูรายการนั้นกำลังรอใคร:
--     - app_*_list_pending_approvals (ผู้อนุมัติ): ไม่นับ 'started' · IT เริ่มงานไม่ได้ทำให้ผู้อนุมัติรอสั้นลง (ผู้อนุมัติรอตั้งแต่มาถึงขั้นของเขา)
--     - app_*_list_it (IT): ถ้าใบอยู่สถานะ in_progress ไม่นับ 'dept_approved' / 'it_mgr_approved' · การอนุมัติตามหลังไม่ทำให้ IT เริ่มรอใหม่
--       (ใบที่ยังไม่เริ่ม/อนุมัติครบก่อนเริ่มตามปกติไม่ได้รับผลกระทบ เพราะ started เป็น event ล่าสุดอยู่แล้ว)
--   app_*_list_mine (ผู้แจ้ง) และ itar ทุกรายการนับทุก event
--
-- ผลต่อ RPC (ทุกตัวเพิ่มคอลัมน์ stage_since timestamptz "ท้ายสุด" คอลัมน์เดิมทุกตัวไม่เปลี่ยน ลำดับการเรียงไม่เปลี่ยน สิทธิ์การมองเห็นไม่เปลี่ยน ไม่แตะตาราง):
--   app_itwo_list_mine / app_itwo_list_pending_approvals / app_itwo_list_it
--   app_itrp_list_mine / app_itrp_list_pending_approvals / app_itrp_list_it
--   app_itar_list_mine / app_itar_list_pending_approvals / app_itar_list_it
--   คำนวณด้วย scalar subquery ต่อแถว ใช้ index เดิม (work_order_id|request_id, is_test, id) ของ events · ใบมีน้อยมาก (3–6 ใบ/สัปดาห์)
--
-- นิยามที่ replace (ทั้ง 9 ตัว: ผลลัพธ์เพิ่มคอลัมน์ จึง drop แล้วสร้างใหม่ · เริ่มจากนิยามล่าสุดบน main ณ 30/11/2026 ไม่มี migration ใดมา replace ต่อ ·
--   ก่อน apply ที่ production เทียบ md5(pg_get_functiondef(oid)) กับต้นทางก่อน)
--   - public.app_itwo_list_mine / list_pending_approvals / list_it  จาก 20261206010000_itwo_v3_request_info.sql
--       (20261208010000_itwo_v4_approver_rules.sql กล่าวถึงใน comment เท่านั้น ไม่ได้ replace)
--   - public.app_itrp_list_mine / list_pending_approvals / list_it  จาก 20261212010000_itrp_repair_requests.sql
--   - public.app_itar_list_mine / list_pending_approvals / list_it  จาก 20270107010000_itar_access_requests.sql
--   ไม่ replace app_*_pending_count / get_detail (ไม่เกี่ยว)
--
-- ลำดับ deploy: หน้าเว็บอ่าน stage_since ถ้ามี · ยังไม่มี (ก่อน apply) = ใช้ created_at เงียบ ๆ จึง merge หน้าเว็บก่อนหรือหลัง apply ก็ไม่พัง
--   หน้าเว็บรุ่นเก่าอ่านคอลัมน์ตามชื่อ (ไม่พึ่งตำแหน่ง) คอลัมน์ใหม่ท้ายสุดจึงไม่กระทบ
--
-- Rollback: drop 9 ฟังก์ชันแล้ว create ด้วยนิยามต้นทางข้างบน แล้วตั้งสิทธิ์ซ้ำ (revoke all from public, anon · grant execute to authenticated)
-- ============================================================================


-- 1. ผลลัพธ์ของ list เพิ่มคอลัมน์ จึงต้อง drop แล้วสร้างใหม่ ----------------------------------------------
drop function public.app_itwo_list_mine();
drop function public.app_itwo_list_pending_approvals();
drop function public.app_itwo_list_it();
drop function public.app_itrp_list_mine();
drop function public.app_itrp_list_pending_approvals();
drop function public.app_itrp_list_it();
drop function public.app_itar_list_mine();
drop function public.app_itar_list_pending_approvals();
drop function public.app_itar_list_it();

-- 1/9 app_itwo_list_mine
create or replace function public.app_itwo_list_mine()
returns table (
  id uuid,
  doc_no text,
  status text,
  is_urgent boolean,
  request_type text,
  details text,
  needed_date date,
  created_at timestamptz,
  misc_detail text,
  rework_round integer,
  rework_due_date date,
  info_return_status text,
  info_stage text,
  stage_since timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itwo_actor();
  return query
  select wo.id, wo.doc_no, wo.status, wo.is_urgent, wo.request_type, wo.details, wo.needed_date, wo.created_at,
         wo.misc_detail, coalesce(rw.round_no, 0), rw.due_date, wo.info_return_status,
         case when wo.status = 'need_info' then (private.itwo_pending_question(wo.id)).stage end,
         coalesce((select max(ev.created_at) from public.itwo_events ev
           where ev.work_order_id = wo.id and ev.is_test = wo.is_test),
           wo.created_at)
  from public.itwo_work_orders wo
  left join lateral (
    select r.round_no, r.due_date from public.itwo_reworks r
    where r.work_order_id = wo.id order by r.round_no desc limit 1
  ) rw on true
  where wo.requester_id = v_actor.id and wo.is_test = v_actor.is_test
  order by wo.created_at desc, wo.doc_year desc, wo.doc_seq desc;
end;
$$;

-- 2/9 app_itwo_list_pending_approvals
create or replace function public.app_itwo_list_pending_approvals()
returns table (
  id uuid,
  doc_no text,
  request_type text,
  details text,
  needed_date date,
  is_urgent boolean,
  status text,
  created_at timestamptz,
  requester_name text,
  department_name text,
  pending_step text,
  misc_detail text,
  info_return_status text,
  info_stage text,
  stage_since timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itwo_actor();
  return query
  select wo.id, wo.doc_no, wo.request_type, wo.details, wo.needed_date, wo.is_urgent, wo.status, wo.created_at,
         req.first_name || ' ' || req.last_name, d.name_th,
         case when caps.can_it then 'it_mgr' else 'dept' end,
         wo.misc_detail, wo.info_return_status,
         case when wo.status = 'need_info' then (private.itwo_pending_question(wo.id)).stage end,
         coalesce((select max(ev.created_at) from public.itwo_events ev
           where ev.work_order_id = wo.id and ev.is_test = wo.is_test
           and ev.action <> 'started'),
           wo.created_at)
  from public.itwo_work_orders wo
  join public.departments d on d.id = wo.department_id
  join public.employees req on req.id = wo.requester_id
  cross join lateral private.itwo_approval_caps(wo.id, v_actor.id) caps
  where wo.is_test = v_actor.is_test
    and wo.requester_id <> v_actor.id
    and wo.status in ('pending_dept', 'pending_it_mgr', 'in_progress', 'need_info')
    and (caps.can_dept or caps.can_it)
  order by wo.is_urgent desc, wo.needed_date, wo.created_at, wo.doc_year, wo.doc_seq;
end;
$$;

-- 3/9 app_itwo_list_it
create or replace function public.app_itwo_list_it()
returns table (
  id uuid,
  doc_no text,
  status text,
  is_urgent boolean,
  request_type text,
  details text,
  needed_date date,
  created_at timestamptz,
  requester_full_name text,
  department_name text,
  has_dept_approved boolean,
  has_it_mgr_approved boolean,
  misc_detail text,
  rework_round integer,
  rework_due_date date,
  info_return_status text,
  info_stage text,
  stage_since timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itwo_actor();
  if not private.itwo_is_staff(v_actor.id) then
    raise exception 'เฉพาะทีม IT เท่านั้นที่ดูรายการงานทั้งหมดได้' using errcode = 'insufficient_privilege';
  end if;
  return query
  select wo.id, wo.doc_no, wo.status, wo.is_urgent, wo.request_type, wo.details, wo.needed_date, wo.created_at,
         req.first_name || ' ' || req.last_name, d.name_th,
         exists (select 1 from public.itwo_events ev where ev.work_order_id = wo.id and ev.action = 'dept_approved'),
         exists (select 1 from public.itwo_events ev where ev.work_order_id = wo.id and ev.action = 'it_mgr_approved'),
         wo.misc_detail, coalesce(rw.round_no, 0), rw.due_date, wo.info_return_status,
         case when wo.status = 'need_info' then (private.itwo_pending_question(wo.id)).stage end,
         coalesce((select max(ev.created_at) from public.itwo_events ev
           where ev.work_order_id = wo.id and ev.is_test = wo.is_test
           and not (wo.status = 'in_progress' and ev.action in ('dept_approved', 'it_mgr_approved'))),
           wo.created_at)
  from public.itwo_work_orders wo
  join public.departments d on d.id = wo.department_id
  join public.employees req on req.id = wo.requester_id
  left join lateral (
    select r.round_no, r.due_date from public.itwo_reworks r
    where r.work_order_id = wo.id order by r.round_no desc limit 1
  ) rw on true
  where wo.is_test = v_actor.is_test
  order by wo.is_urgent desc, coalesce(rw.due_date, wo.needed_date), wo.created_at, wo.doc_year, wo.doc_seq;
end;
$$;

-- 4/9 app_itrp_list_mine
create or replace function public.app_itrp_list_mine()
returns table(
  id uuid, doc_no text, status text, is_urgent boolean, asset_code text, device_name text, request_kind text, request_kind_note text,
  repair_target text, symptom text, created_at timestamptz, rework_round integer, rework_due_date date,
  info_return_status text, info_stage text,
  stage_since timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itrp_actor();
  return query
  select rq.id, rq.doc_no, rq.status, rq.is_urgent, rq.asset_code, rq.device_name, rq.request_kind, rq.request_kind_note,
         rq.repair_target, rq.symptom, rq.created_at, coalesce(rw.round_no, 0), rw.due_date, rq.info_return_status,
         case when rq.status = 'need_info' then (private.itrp_pending_question(rq.id)).stage end,
         coalesce((select max(ev.created_at) from public.itrp_events ev
           where ev.request_id = rq.id and ev.is_test = rq.is_test),
           rq.created_at)
  from public.itrp_requests rq
  left join lateral (
    select r.round_no, r.due_date from public.itrp_reworks r
    where r.request_id = rq.id order by r.round_no desc limit 1
  ) rw on true
  where rq.requester_id = v_actor.id and rq.is_test = v_actor.is_test
  order by rq.created_at desc, rq.doc_year desc, rq.doc_seq desc;
end;
$$;

-- 5/9 app_itrp_list_pending_approvals
create or replace function public.app_itrp_list_pending_approvals()
returns table(
  id uuid, doc_no text, status text, is_urgent boolean, asset_code text, device_name text, request_kind text, request_kind_note text,
  repair_target text, symptom text, created_at timestamptz, requester_name text, department_name text, pending_step text,
  info_return_status text, info_stage text,
  stage_since timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itrp_actor();
  return query
  select rq.id, rq.doc_no, rq.status, rq.is_urgent, rq.asset_code, rq.device_name, rq.request_kind, rq.request_kind_note,
         rq.repair_target, rq.symptom, rq.created_at,
         req.first_name || ' ' || req.last_name, d.name_th,
         case when caps.can_it then 'it_mgr' else 'dept' end,
         rq.info_return_status,
         case when rq.status = 'need_info' then (private.itrp_pending_question(rq.id)).stage end,
         coalesce((select max(ev.created_at) from public.itrp_events ev
           where ev.request_id = rq.id and ev.is_test = rq.is_test
           and ev.action <> 'started'),
           rq.created_at)
  from public.itrp_requests rq
  join public.departments d on d.id = rq.department_id
  join public.employees req on req.id = rq.requester_id
  cross join lateral private.itrp_approval_caps(rq.id, v_actor.id) caps
  where rq.is_test = v_actor.is_test
    and rq.requester_id <> v_actor.id
    and rq.status in ('pending_dept', 'pending_it_mgr', 'in_progress', 'need_info')
    and (caps.can_dept or caps.can_it)
  order by rq.is_urgent desc, rq.created_at, rq.doc_year, rq.doc_seq;
end;
$$;

-- 6/9 app_itrp_list_it
create or replace function public.app_itrp_list_it()
returns table(
  id uuid, doc_no text, status text, is_urgent boolean, asset_code text, device_name text, request_kind text, request_kind_note text,
  repair_target text, symptom text, created_at timestamptz, requester_full_name text, department_name text,
  has_dept_approved boolean, has_it_mgr_approved boolean, rework_round integer, rework_due_date date,
  info_return_status text, info_stage text,
  stage_since timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itrp_actor();
  if not private.itrp_is_staff(v_actor.id) then
    raise exception 'เฉพาะทีม IT เท่านั้นที่ดูรายการงานทั้งหมดได้' using errcode = 'insufficient_privilege';
  end if;
  return query
  select rq.id, rq.doc_no, rq.status, rq.is_urgent, rq.asset_code, rq.device_name, rq.request_kind, rq.request_kind_note,
         rq.repair_target, rq.symptom, rq.created_at,
         req.first_name || ' ' || req.last_name, d.name_th,
         exists (select 1 from public.itrp_events ev where ev.request_id = rq.id and ev.action = 'dept_approved'),
         exists (select 1 from public.itrp_events ev where ev.request_id = rq.id and ev.action = 'it_mgr_approved'),
         coalesce(rw.round_no, 0), rw.due_date, rq.info_return_status,
         case when rq.status = 'need_info' then (private.itrp_pending_question(rq.id)).stage end,
         coalesce((select max(ev.created_at) from public.itrp_events ev
           where ev.request_id = rq.id and ev.is_test = rq.is_test
           and not (rq.status = 'in_progress' and ev.action in ('dept_approved', 'it_mgr_approved'))),
           rq.created_at)
  from public.itrp_requests rq
  join public.departments d on d.id = rq.department_id
  join public.employees req on req.id = rq.requester_id
  left join lateral (
    select r.round_no, r.due_date from public.itrp_reworks r
    where r.request_id = rq.id order by r.round_no desc limit 1
  ) rw on true
  where rq.is_test = v_actor.is_test
  order by rq.is_urgent desc, rw.due_date nulls last, rq.created_at, rq.doc_year, rq.doc_seq;
end;
$$;

-- 7/9 app_itar_list_mine
create or replace function public.app_itar_list_mine()
returns table(
  id uuid, doc_no text, status text, request_type text, subject_name text, department_name text, requester_name text,
  created_at timestamptz, item_count integer, info_return_status text, info_stage text, is_requester boolean, needs_my_ack boolean,
  stage_since timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itar_actor();
  return query
  select rq.id, rq.doc_no, rq.status, rq.request_type, private.itar_subject_name(rq), d.name_th,
         req.first_name || ' ' || req.last_name, rq.created_at,
         (select count(*)::integer from public.itar_request_items i where i.request_id = rq.id),
         rq.info_return_status,
         case when rq.status = 'need_info' then (private.itar_pending_question(rq.id)).stage end,
         rq.requester_id = v_actor.id,
         rq.status = 'awaiting_ack' and rq.subject_employee_id = v_actor.id,
         coalesce((select max(ev.created_at) from public.itar_events ev
           where ev.request_id = rq.id and ev.is_test = rq.is_test),
           rq.created_at)
  from public.itar_requests rq
  join public.departments d on d.id = rq.department_id
  join public.employees req on req.id = rq.requester_id
  where rq.is_test = v_actor.is_test
    and (rq.requester_id = v_actor.id or rq.subject_employee_id = v_actor.id)
  order by rq.created_at desc, rq.doc_year desc, rq.doc_seq desc;
end;
$$;

-- 8/9 app_itar_list_pending_approvals
create or replace function public.app_itar_list_pending_approvals()
returns table(
  id uuid, doc_no text, status text, request_type text, subject_name text, department_name text, requester_name text,
  created_at timestamptz, item_count integer, pending_step text, info_return_status text, info_stage text,
  stage_since timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itar_actor();
  return query
  select rq.id, rq.doc_no, rq.status, rq.request_type, private.itar_subject_name(rq), d.name_th,
         req.first_name || ' ' || req.last_name, rq.created_at,
         (select count(*)::integer from public.itar_request_items i where i.request_id = rq.id),
         case when caps.can_it then 'it_mgr' else 'dept' end,
         rq.info_return_status,
         case when rq.status = 'need_info' then (private.itar_pending_question(rq.id)).stage end,
         coalesce((select max(ev.created_at) from public.itar_events ev
           where ev.request_id = rq.id and ev.is_test = rq.is_test),
           rq.created_at)
  from public.itar_requests rq
  join public.departments d on d.id = rq.department_id
  join public.employees req on req.id = rq.requester_id
  cross join lateral private.itar_approval_caps(rq.id, v_actor.id) caps
  where rq.is_test = v_actor.is_test
    and rq.requester_id <> v_actor.id
    and rq.status in ('pending_dept', 'pending_it_mgr', 'need_info')
    and (caps.can_dept or caps.can_it)
  order by rq.created_at, rq.doc_year, rq.doc_seq;
end;
$$;

-- 9/9 app_itar_list_it
create or replace function public.app_itar_list_it()
returns table(
  id uuid, doc_no text, status text, request_type text, subject_name text, department_name text, requester_name text,
  created_at timestamptz, item_count integer, has_dept_approved boolean, has_it_mgr_approved boolean,
  info_return_status text, info_stage text,
  stage_since timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itar_actor();
  if not private.itar_is_staff(v_actor.id) then
    raise exception 'เฉพาะทีม IT เท่านั้นที่ดูรายการงานทั้งหมดได้' using errcode = 'insufficient_privilege';
  end if;
  return query
  select rq.id, rq.doc_no, rq.status, rq.request_type, private.itar_subject_name(rq), d.name_th,
         req.first_name || ' ' || req.last_name, rq.created_at,
         (select count(*)::integer from public.itar_request_items i where i.request_id = rq.id),
         exists (select 1 from public.itar_events ev where ev.request_id = rq.id and ev.action = 'dept_approved'),
         exists (select 1 from public.itar_events ev where ev.request_id = rq.id and ev.action = 'it_mgr_approved'),
         rq.info_return_status,
         case when rq.status = 'need_info' then (private.itar_pending_question(rq.id)).stage end,
         coalesce((select max(ev.created_at) from public.itar_events ev
           where ev.request_id = rq.id and ev.is_test = rq.is_test),
           rq.created_at)
  from public.itar_requests rq
  join public.departments d on d.id = rq.department_id
  join public.employees req on req.id = rq.requester_id
  where rq.is_test = v_actor.is_test
  order by (rq.status in ('approved', 'in_progress')) desc, rq.created_at, rq.doc_year, rq.doc_seq;
end;
$$;

-- 2. สิทธิ์เรียกฟังก์ชัน ----------------------------------------------------------------------------
-- สิทธิ์เรียกฟังก์ชัน: drop แล้วสร้างใหม่ได้สิทธิ์เริ่มต้นกลับมา จึงตั้งใหม่ให้เหมือนเดิมทุกตัว (ถอน PUBLIC/anon · ให้เฉพาะผู้ล็อกอินแล้ว ภายในตรวจพนักงานซ้ำอีกชั้น)
do $$
declare
  v_sig text;
begin
  for v_sig in
    select p.oid::regprocedure::text
    from pg_catalog.pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('app_itwo_list_mine',
                        'app_itwo_list_pending_approvals',
                        'app_itwo_list_it',
                        'app_itrp_list_mine',
                        'app_itrp_list_pending_approvals',
                        'app_itrp_list_it',
                        'app_itar_list_mine',
                        'app_itar_list_pending_approvals',
                        'app_itar_list_it')
  loop
    execute format('revoke all on function %s from public, anon', v_sig);
    execute format('grant execute on function %s to authenticated', v_sig);
  end loop;
end $$;
