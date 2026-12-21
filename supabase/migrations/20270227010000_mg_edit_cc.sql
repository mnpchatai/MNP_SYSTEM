-- ใบคำร้องถึงฝ่ายบริหาร (MANAGEMENT, PP01-FM08): ผู้ยื่นแก้ "สำเนาถึงแผนก" หลังส่งใบแล้วได้ (เจ้าของระบบตัดสินกติกา 2026-12-21)
--
-- เดิม requests.cc_department_ids และ details.cc_other_note ตั้งได้ตอนสร้างใบเท่านั้น (app_edit_request กันไว้ตั้งใจ)
-- migration นี้เพิ่ม RPC ใหม่ตัวเดียว public.app_edit_request_cc และ "ไม่ replace" ฟังก์ชันเดิมใดๆ
-- (app_edit_request / app_approval_decision / private.can_access_request คงเดิมทุกตัวอักษร ไม่มีตารางใหม่ ไม่แตะ RLS)
--
-- กติกา
--   1) แก้ได้เฉพาะผู้ยื่น (requests.requester_id = พนักงานที่ผูกกับบัญชีที่ล็อกอินและยังใช้งานอยู่) ผู้อนุมัติ/admin แก้ไม่ได้
--   2) เฉพาะใบประเภท MANAGEMENT (ฟอร์ม PP01-FM08) ประเภทอื่น = REQUEST_TYPE_NOT_EDITABLE
--   3) แก้ได้ทุกสถานะที่ยังไม่ปิด: pending_approval (รวมที่บางขั้นอนุมัติแล้ว), more_info, approved
--      และ in_progress (ใบเก่าที่เคยถูกกดรับงานก่อน 20261014040000 — ปัจจุบัน MANAGEMENT ไม่ไปสถานะนี้แล้ว แต่ใบเก่ายังมีสิทธิ์อ่านสำเนาอยู่)
--      แก้ไม่ได้: rejected, cancelled, completed, acknowledged, draft
--      acknowledged = ใบปิดที่ "รับทราบข้อมูล" ก่อนถึงขั้นสุดท้าย ระบบไม่เคยส่งสำเนาให้แผนกและแผนกที่ถูกสำเนาอ่านใบไม่ได้
--      (can_access_request เปิดอ่านเฉพาะ approved/in_progress/completed) จึงไม่มีความหมายให้แก้ — ไม่เปลี่ยนพฤติกรรมสิทธิ์อ่านเดิม
--   4) เพิ่มหรือเอาแผนกออกได้ · ส่งสถานะเต็มของสำเนา (ไม่ใช่แพตช์): p_cc_department_ids = แผนกทั้งหมดที่ต้องการหลังแก้,
--      p_cc_other_note = ข้อความช่อง "อื่นๆ" ทั้งหมดหลังแก้ (ว่าง/null = ล้างช่อง) · แผนกที่เพิ่มใหม่ต้องมีอยู่และ active
--      (แผนกที่ค้างอยู่เดิมแล้วเพิ่งถูกปิดภายหลังคงไว้ได้ ไม่บังคับให้ต้องเอาออก) · ไม่มีอะไรเปลี่ยน = NO_CHANGES (ไม่บันทึก)
--      ไม่กันแผนกของผู้ยื่นเอง เพราะฟอร์มสร้างเดิม (app_create_request) ไม่กัน
--   5) ผลต่อสิทธิ์อ่าน: เป็นไปเองเพราะ private.can_access_request อ่าน cc_department_ids สดทุกครั้ง
--      เอาแผนกออกหลังอนุมัติ = แผนกนั้นเปิดอ่านใบไม่ได้อีก · เพิ่มแผนกหลังอนุมัติ = แผนกนั้นอ่านได้ทันที
--   6) แจ้งเตือน: ใบที่อนุมัติครบแล้ว (approved/in_progress) แผนกที่ "เพิ่มใหม่" ได้ 'ได้รับสำเนาคำร้อง' แบบเดียวกับที่
--      app_approval_decision ส่งตอนอนุมัติ (พนักงาน active ของแผนก, action_url /requests/<id>) · แผนกที่เอาออกไม่แจ้ง
--      ก่อนอนุมัติครบ (pending_approval/more_info) ไม่แจ้ง เพราะ app_approval_decision จะส่งสำเนาตาม cc ปัจจุบันเองตอนอนุมัติขั้นสุดท้าย
--   7) ประวัติ (เอกสาร ISO): ลง public.request_edits เดิม ค่าเดิม/ค่าใหม่เฉพาะที่เปลี่ยน
--        old_values/new_values = { cc_departments: [รหัสแผนก เรียงตัวอักษร], cc_other_note: text|null }
--      เก็บเป็น "รหัสแผนก" (เช่น QA) ไม่ใช่ uuid เพื่อให้ไทม์ไลน์อ่านออกและคงอยู่แม้แผนกถูกเปลี่ยนชื่อภายหลัง
--      after_step_name = ชื่อขั้นล่าสุดที่อนุมัติ/รับทราบแล้ว (ถ้ามี) หน้าเว็บแสดงเป็น "แก้ไขหลัง…อนุมัติ"
--
-- การออกแบบ
--   * ล็อกขั้นอนุมัติทั้งหมดก่อน แล้วล็อกแถวใบ (ลำดับเดียวกับ app_approval_decision / app_edit_request จึงไม่ deadlock) แล้วตรวจเงื่อนไขซ้ำ
--     ใครมาถึงก่อนชนะ: ถ้ามติสุดท้ายออกก่อน การแก้เห็นสถานะ approved และแจ้งแผนกใหม่ · ถ้าแก้ก่อน การอนุมัติอ่าน cc ใหม่เอง
--   * ด่าน lab-only: perform private.lab_only_block() · โหมดทดสอบ: ลงประวัติผ่านตาราง request_edits ซึ่งมี sandbox_guard เดิมอยู่แล้ว
--
-- ลำดับ deploy: หน้าเว็บรุ่นใหม่ทนกรณียังไม่ apply migration (เรียกแล้วไม่พบฟังก์ชัน → แจ้ง "ฟีเจอร์ยังไม่พร้อม" ไม่พัง) และฐานข้อมูลรุ่นนี้
--   ทำงานกับหน้าเว็บรุ่นเก่าได้ (ไม่มีฟังก์ชันเดิมถูกเปลี่ยน) จึง apply ก่อนหรือหลัง merge ก็ไม่พัง ปุ่มแก้ไขสำเนาจะใช้ได้หลัง apply
-- Rollback: drop function public.app_edit_request_cc(uuid, uuid[], text);
--   (แถวใน request_edits ที่เกิดจากฟังก์ชันนี้คงอยู่ · ค่า cc ปัจจุบันของใบใน requests ไม่ถูกย้อน · แจ้งเตือนที่ส่งไปแล้วคงอยู่)

create or replace function public.app_edit_request_cc(
  p_request_id uuid,
  p_cc_department_ids uuid[],
  p_cc_other_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_employee public.employees%rowtype;
  v_owner uuid;
  v_request public.requests%rowtype;
  v_type_code text;
  v_old_ids uuid[];
  v_new_ids uuid[];
  v_added uuid[];
  v_old_note text;
  v_new_note text;
  v_details jsonb;
  v_old_codes text[];
  v_new_codes text[];
  v_old jsonb := '{}'::jsonb;
  v_new jsonb := '{}'::jsonb;
  v_after_step text;
begin
  perform private.lab_only_block();
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  select * into v_employee
  from public.employees
  where auth_user_id = auth.uid() and is_active
  limit 1;
  if v_employee.id is null then
    raise exception 'EMPLOYEE_NOT_FOUND';
  end if;

  -- รูปข้อมูลที่รับ: แผนกต้องเป็นอาร์เรย์ที่ไม่มีค่า null (ว่างได้ = ไม่สำเนาถึงแผนกใดเลย)
  if p_cc_department_ids is null
     or exists (select 1 from unnest(p_cc_department_ids) d where d is null)
     or coalesce(array_length(p_cc_department_ids, 1), 0) > 100 then
    raise exception 'INVALID_CC_DEPARTMENTS';
  end if;
  v_new_note := nullif(trim(coalesce(p_cc_other_note, '')), '');
  -- ช่อง "อื่นๆ" ในฟอร์มจำกัด 200 ตัวอักษร (modules/module-mg.js)
  if v_new_note is not null and char_length(v_new_note) > 200 then
    raise exception 'INVALID_CC_OTHER_NOTE';
  end if;

  -- ตรวจเจ้าของก่อนล็อก: คนอื่นเรียกด้วยรหัสใบสุ่มไม่ถือล็อกแถวของใบที่ไม่ใช่ของตน
  select requester_id into v_owner from public.requests where id = p_request_id;
  if not found then
    raise exception 'REQUEST_NOT_FOUND';
  end if;
  if v_owner <> v_employee.id then
    raise exception 'NOT_AUTHORIZED';
  end if;

  -- ล็อกขั้นทั้งหมดก่อน แล้วล็อกใบ (ลำดับเดียวกับ app_approval_decision) แล้วตรวจเงื่อนไขซ้ำจากแถวที่ล็อกไว้
  perform 1 from public.approval_steps where request_id = p_request_id order by step_order for update;
  select * into v_request from public.requests where id = p_request_id for update;
  if v_request.id is null then
    raise exception 'REQUEST_NOT_FOUND';
  end if;
  if v_request.requester_id <> v_employee.id then
    raise exception 'NOT_AUTHORIZED';
  end if;

  select code into v_type_code from public.request_types where id = v_request.request_type_id;
  if v_type_code is distinct from 'MANAGEMENT' then
    raise exception 'REQUEST_TYPE_NOT_EDITABLE';
  end if;
  if v_request.status not in ('pending_approval', 'more_info', 'approved', 'in_progress') then
    raise exception 'REQUEST_NOT_EDITABLE';
  end if;

  -- เทียบเป็นชุด (ไม่สนลำดับ/ซ้ำ) เก็บเรียงตามรหัสเพื่อให้เทียบกันได้
  select coalesce(array_agg(distinct d order by d), '{}'::uuid[]) into v_old_ids from unnest(v_request.cc_department_ids) d;
  select coalesce(array_agg(distinct d order by d), '{}'::uuid[]) into v_new_ids from unnest(p_cc_department_ids) d;
  v_added := array(select d from unnest(v_new_ids) d except select d from unnest(v_old_ids) d);

  -- แผนกที่เพิ่มใหม่ต้องมีอยู่และ active (แผนกที่ค้างอยู่เดิมคงไว้ได้)
  if exists (
    select 1 from unnest(v_added) d
    where not exists (select 1 from public.departments dep where dep.id = d and dep.is_active)
  ) then
    raise exception 'INVALID_CC_DEPARTMENTS';
  end if;

  v_old_note := nullif(trim(coalesce(v_request.details ->> 'cc_other_note', '')), '');

  if v_new_ids is not distinct from v_old_ids and v_new_note is not distinct from v_old_note then
    raise exception 'NO_CHANGES';
  end if;

  -- ประวัติเก็บรหัสแผนก (ไม่ใช่ uuid) เรียงตามไบต์ให้ผลเท่ากันทุกฐานข้อมูล
  if v_new_ids is distinct from v_old_ids then
    select coalesce(array_agg(coalesce(dep.code, d::text) order by coalesce(dep.code, d::text) collate "C"), '{}'::text[])
      into v_old_codes
    from unnest(v_old_ids) d left join public.departments dep on dep.id = d;
    select coalesce(array_agg(coalesce(dep.code, d::text) order by coalesce(dep.code, d::text) collate "C"), '{}'::text[])
      into v_new_codes
    from unnest(v_new_ids) d left join public.departments dep on dep.id = d;
    v_old := v_old || jsonb_build_object('cc_departments', to_jsonb(v_old_codes));
    v_new := v_new || jsonb_build_object('cc_departments', to_jsonb(v_new_codes));
  end if;
  if v_new_note is distinct from v_old_note then
    v_old := v_old || jsonb_build_object('cc_other_note', v_old_note);
    v_new := v_new || jsonb_build_object('cc_other_note', v_new_note);
  end if;

  v_details := case when jsonb_typeof(v_request.details) = 'object' then v_request.details else '{}'::jsonb end;
  if v_new_note is null then
    v_details := v_details - 'cc_other_note';
  else
    v_details := v_details || jsonb_build_object('cc_other_note', v_new_note);
  end if;

  -- ชื่อขั้นล่าสุดที่อนุมัติ/รับทราบแล้ว (ถ้ามี) ให้ประวัติบอกว่าแก้หลังใครอนุมัติ
  select s.step_name into v_after_step
  from public.approval_steps s
  where s.request_id = v_request.id and s.status in ('approved', 'acknowledged')
  order by s.step_order desc
  limit 1;

  update public.requests
  set cc_department_ids = v_new_ids,
      details = v_details,
      last_changed_by = v_employee.id
  where id = v_request.id;

  insert into public.request_edits (request_id, edited_by, status_at_edit, after_step_name, old_values, new_values)
  values (v_request.id, v_employee.id, v_request.status, v_after_step, v_old, v_new);

  -- ใบที่อนุมัติครบแล้ว: แผนกที่เพิ่มใหม่ได้รับสำเนาแบบเดียวกับตอนอนุมัติ (20261014100000 app_approval_decision)
  -- ก่อนอนุมัติครบไม่ส่ง เพราะการอนุมัติขั้นสุดท้ายจะส่งตาม cc ปัจจุบันเอง
  if v_request.status in ('approved', 'in_progress') and coalesce(array_length(v_added, 1), 0) > 0 then
    insert into public.notifications (recipient_id, request_id, title, body, action_url)
    select e.id, v_request.id, 'ได้รับสำเนาคำร้อง',
           v_request.request_no || ' · ' || v_request.title,
           '/requests/' || v_request.id::text
    from public.employees e
    where e.is_active
      and e.department_id = any(v_added);
  end if;

  return v_request.id;
end;
$$;
revoke all on function public.app_edit_request_cc(uuid, uuid[], text) from public, anon;
grant execute on function public.app_edit_request_cc(uuid, uuid[], text) to authenticated;
