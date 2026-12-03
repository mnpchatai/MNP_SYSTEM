-- ผู้แจ้งแก้ไขรายละเอียดใบที่ส่งแล้ว (เจ้าของระบบอนุมัติกติกา 2026-12-03 หลังพบคำผิดในใบแจ้งซ่อม MT01-FM05 ระหว่างรอ ผจก.โรงงาน)
--
-- กติกา (ห้ามเปลี่ยนโดยไม่ถามเจ้าของระบบ)
--   1) แก้ได้เฉพาะผู้แจ้ง (requests.requester_id = พนักงานที่ผูกกับบัญชีที่ล็อกอินและยังใช้งานอยู่) ผู้อนุมัติ/admin แก้เนื้อหาไม่ได้
--   2) แก้ได้เมื่อ (ก) status = pending_approval และยังไม่มีขั้นไหนมีมติ (ทุกขั้น status pending และ acted_at ว่าง) หรือ (ข) status = more_info
--      สถานะอื่นแก้ไม่ได้ ใบแจ้งซ่อม (uses_repair_workflow) แก้ไม่ได้อีกเมื่อมีช่างแล้ว (assignee_id หรือมีแถวใน request_technicians)
--      ใบแจ้งซ่อม IT (IT_REPAIR) ไม่รองรับ (ทีม IT ใช้ฟอร์มของตัวเอง)
--   3) แก้ได้: หัวข้อ รายละเอียด และช่องที่ผู้แจ้งกรอก (details) · ไม่แก้: ประเภท เลขที่ แผนก สายอนุมัติ สำเนาถึงแผนก (รวมช่อง cc_other_note ที่เป็นส่วนของสำเนา)
--      ใบแจ้งซ่อม MT: แก้ได้ รายละเอียด วันที่ต้องการใช้งาน แจ้งด่วน (priority ตาม is_urgent เหมือน app_create_repair_request)
--      หัวข้อคำนวณใหม่แบบเดียวกับตอนสร้าง left(trim(machine_name || ' — ' || trim(description)), 200) เมื่อแก้รายละเอียด
--   4) ทุกครั้งที่แก้ลงประวัติ public.request_edits (ใคร เมื่อไร ค่าเดิม ค่าใหม่เฉพาะช่องที่เปลี่ยน) ทุกคนที่เปิดใบได้อ่านได้
--   5) แก้ตอน more_info หลังมีขั้นที่อนุมัติแล้ว: มติเดิมคงอยู่ (ไม่แตะ approval_steps) ประวัติบันทึก after_step_name = ชื่อขั้นล่าสุดที่อนุมัติ
--      และผู้ที่อนุมัติขั้นก่อนหน้า (acted_by) ได้รับแจ้งเตือน
--   6) แก้ตอน pending_approval: แจ้งผู้อนุมัติของขั้นปัจจุบัน (private.approval_step_recipients ชุดเดียวกับ app_resubmit_request)
--
-- การออกแบบ
--   * ไม่เขียน request_status_history: การแก้ไม่ใช่การเปลี่ยนสถานะ และหน้าเว็บ/การเตือนงานค้างใช้แถว to_status = 'pending_approval' เป็น
--     "รอมาตั้งแต่เมื่อไร" แถวปลอมจะรีเซ็ตเวลารอ (เหมือนเหตุผลของ request_expected_date_changes)
--   * app_edit_request(p_request_id, p_changes jsonb): p_changes คือ "แพตช์" มีเฉพาะช่องที่ต้องการแก้
--       generic : { "title": text, "description": text, "details": { "<key>": text } }   (details: ค่าว่าง = ลบช่อง · ช่องที่ไม่อยู่ในแพตช์คงเดิม)
--       MT      : { "description": text, "needed_date": "YYYY-MM-DD" หรือ null (= ล้างวันที่), "is_urgent": boolean }
--     ช่องที่ไม่อยู่ในแพตช์ = ไม่เปลี่ยน (ใช้ jsonb แทน parameter แยก เพราะ needed_date ต้องแยก "ไม่แตะ" ออกจาก "ล้าง" ได้)
--     ช่อง details ที่แก้ได้ = คีย์ที่มีอยู่ใน requests.details ∪ request_types.form_schema->'fields' (เฉพาะ text ตัดช่องว่างแล้ว ≤ 2000 ตัวอักษร)
--     ตรวจแล้ว: ไม่มี migration ใดเขียนคีย์ระบบลง requests.details หลังสร้างใบ (ทุกที่ insert จาก p_details ของผู้ใช้เท่านั้น) จึงไม่มีคีย์ระบบให้กัน
--     ยกเว้น cc_other_note ที่กันไว้เพราะเป็นส่วนของ "สำเนาถึงแผนก" (ไม่แก้)
--   * กันชนกับการตัดสิน: app_approval_decision ล็อกแถวขั้นก่อนแล้วล็อกแถวใบ (for update ทั้งคู่) ฟังก์ชันนี้ล็อกขั้นทั้งหมดของใบก่อน
--     แล้วล็อกแถวใบ (ลำดับเดียวกัน จึงไม่ deadlock กับการตัดสิน) แล้วตรวจเงื่อนไขซ้ำ ใครมาถึงก่อนชนะ: ตัดสินก่อน = แก้ไม่ได้ (REQUEST_NOT_EDITABLE)
--     แก้ก่อน = การตัดสินเห็นหัวข้อ/รายละเอียดใหม่ · app_resubmit_request ล็อกใบก่อนแล้วขั้น (ลำดับกลับ) ถ้าผู้แจ้งกดสองอย่างพร้อมกันจริง ๆ
--     อย่างใดอย่างหนึ่งอาจถูก Postgres ยกเลิกด้วย deadlock (ผู้ใช้กดซ้ำได้) · ไม่เปลี่ยนฟังก์ชันเดิม
--   * ด่าน lab-only: ฟังก์ชันเริ่มด้วย perform private.lab_only_block() ตารางเรียก private.lab_only_guard_table
--     โหมดทดสอบ: ตารางเรียก private.sandbox_guard_table (เหมือน requests ที่ยังไม่รองรับโหมดทดสอบ)
--
-- ลำดับ deploy: หน้าเว็บรุ่นใหม่ซ่อนปุ่มและป้ายเองเมื่ออ่านตาราง request_edits ไม่ได้ (ยังไม่ apply migration) และฐานข้อมูลรุ่นนี้ทำงานกับ
--   หน้าเว็บรุ่นเก่าได้ (ไม่มีฟังก์ชันเดิมถูกเปลี่ยน) จึง apply ก่อนหรือหลัง merge ก็ไม่พัง แต่ปุ่มแก้ไขจะโผล่หลัง apply เท่านั้น
--   การแจ้งเตือน 'ผู้แจ้งแก้ไขรายละเอียดใบ …' ใช้การแสดงผลทั่วไปของ notify-email/notify-push (หัวข้อตรงตามที่ตั้ง ไม่ต้อง deploy Edge Function)
-- Rollback: drop function public.app_edit_request(uuid, jsonb); drop table public.request_edits;
--   (ประวัติการแก้ไขหายไปกับตาราง · ค่าปัจจุบันของใบใน requests ไม่ถูกย้อน · แจ้งเตือนที่ส่งไปแล้วคงอยู่)

-- 1. ตารางประวัติการแก้ไข ---------------------------------------------------------------
create table public.request_edits (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  edited_by uuid references public.employees(id) on delete set null,
  status_at_edit public.request_status not null,
  -- ชื่อขั้นล่าสุดที่อนุมัติแล้วก่อนการแก้ (เฉพาะแก้ตอน more_info หลังมีขั้นอนุมัติ) นอกนั้นว่าง
  after_step_name text,
  -- เฉพาะช่องที่เปลี่ยน: { title, description, needed_date, is_urgent, details: { <key>: ค่า } } ช่องที่ถูกล้าง/ยังไม่เคยมี = null
  old_values jsonb not null check (jsonb_typeof(old_values) = 'object'),
  new_values jsonb not null check (jsonb_typeof(new_values) = 'object'),
  created_at timestamptz not null default clock_timestamp()
);
create index request_edits_request_idx on public.request_edits(request_id, created_at);
comment on table public.request_edits is
  'ประวัติที่ผู้แจ้งแก้ไขรายละเอียดใบหลังส่ง (ค่าเดิม -> ค่าใหม่เฉพาะช่องที่เปลี่ยน) เพิ่มอย่างเดียว เขียนผ่าน app_edit_request เท่านั้น ไม่ใส่ request_status_history เพราะไม่ใช่การเปลี่ยนสถานะ';

alter table public.request_edits enable row level security;
revoke all on public.request_edits from anon, authenticated;
grant select on public.request_edits to authenticated;
-- เงื่อนไขอ่านเดียวกับ requests_read / request_expected_date_changes_read (private.can_access_request ฉบับล่าสุด 20261106020000)
create policy request_edits_read on public.request_edits for select to authenticated
using (private.can_access_request(request_id));
select private.lab_only_guard_table('public.request_edits');
select private.sandbox_guard_table('public.request_edits');

-- 2. RPC -----------------------------------------------------------------------------------
create or replace function public.app_edit_request(p_request_id uuid, p_changes jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_employee public.employees%rowtype;
  v_owner uuid;
  v_request public.requests%rowtype;
  v_type public.request_types%rowtype;
  v_is_repair boolean;
  v_top_allowed text[];
  v_reserved text[] := array['cc_other_note'];
  v_allowed text[];
  v_patch jsonb;
  v_key text;
  v_val jsonb;
  v_text text;
  v_title text;
  v_description text;
  v_details jsonb;
  v_needed_date date;
  v_is_urgent boolean;
  v_priority public.request_priority;
  v_old jsonb := '{}'::jsonb;
  v_new jsonb := '{}'::jsonb;
  v_old_details jsonb := '{}'::jsonb;
  v_new_details jsonb := '{}'::jsonb;
  v_after_step text;
  v_current public.approval_steps%rowtype;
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

  if p_changes is null or jsonb_typeof(p_changes) <> 'object' then
    raise exception 'INVALID_CHANGES';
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

  select * into v_type from public.request_types where id = v_request.request_type_id;
  if v_type.code = 'IT_REPAIR' then
    raise exception 'REQUEST_TYPE_NOT_EDITABLE';
  end if;
  v_is_repair := coalesce(v_type.uses_repair_workflow, false);

  if v_request.status = 'pending_approval' then
    if exists (
      select 1 from public.approval_steps s
      where s.request_id = v_request.id and (s.status <> 'pending' or s.acted_at is not null)
    ) then
      raise exception 'REQUEST_NOT_EDITABLE';
    end if;
  elsif v_request.status <> 'more_info' then
    raise exception 'REQUEST_NOT_EDITABLE';
  end if;
  if v_is_repair and (
    v_request.assignee_id is not null
    or exists (select 1 from public.request_technicians t where t.request_id = v_request.id)
  ) then
    raise exception 'REQUEST_NOT_EDITABLE';
  end if;

  -- ช่องระดับบนที่รับได้ของแต่ละแบบ (ช่องอื่น = INVALID_CHANGES)
  if v_is_repair then
    v_top_allowed := array['description', 'needed_date', 'is_urgent'];
  else
    v_top_allowed := array['title', 'description', 'details'];
  end if;
  if exists (select 1 from jsonb_object_keys(p_changes) k where k <> all (v_top_allowed)) then
    raise exception 'INVALID_CHANGES';
  end if;

  v_title := v_request.title;
  v_description := v_request.description;
  v_details := v_request.details;
  v_needed_date := v_request.needed_date;
  v_is_urgent := v_request.is_urgent;
  v_priority := v_request.priority;

  -- หัวข้อ (generic) --------------------------------------------------------------------------
  if p_changes ? 'title' then
    if jsonb_typeof(p_changes -> 'title') <> 'string'
       or char_length(trim(p_changes ->> 'title')) not between 3 and 200 then
      raise exception 'INVALID_TITLE';
    end if;
    v_title := trim(p_changes ->> 'title');
  end if;

  -- รายละเอียด ---------------------------------------------------------------------------------
  if p_changes ? 'description' then
    if jsonb_typeof(p_changes -> 'description') <> 'string'
       or char_length(trim(p_changes ->> 'description')) not between 3 and 5000 then
      raise exception 'INVALID_DESCRIPTION';
    end if;
    v_description := trim(p_changes ->> 'description');
    -- ใบแจ้งซ่อม: หัวข้อ = เครื่อง — รายละเอียด เหมือนตอนสร้าง (app_create_repair_request)
    if v_is_repair then
      v_title := left(trim(coalesce(v_request.machine_name, '') || ' — ' || v_description), 200);
    end if;
  end if;

  -- วันที่ต้องการใช้งาน (ใบแจ้งซ่อม) · null = ล้างวันที่ ---------------------------------------
  if p_changes ? 'needed_date' then
    if jsonb_typeof(p_changes -> 'needed_date') = 'null' then
      v_needed_date := null;
    elsif jsonb_typeof(p_changes -> 'needed_date') = 'string'
          and (p_changes ->> 'needed_date') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      begin
        v_needed_date := (p_changes ->> 'needed_date')::date;
      exception when datetime_field_overflow or invalid_datetime_format or invalid_text_representation then
        raise exception 'INVALID_NEEDED_DATE';
      end;
    else
      raise exception 'INVALID_NEEDED_DATE';
    end if;
  end if;

  -- แจ้งด่วน (ใบแจ้งซ่อม): priority ตาม is_urgent เหมือนตอนสร้าง ---------------------------------
  if p_changes ? 'is_urgent' then
    if jsonb_typeof(p_changes -> 'is_urgent') <> 'boolean' then
      raise exception 'INVALID_CHANGES';
    end if;
    v_is_urgent := (p_changes ->> 'is_urgent')::boolean;
    v_priority := (case when v_is_urgent then 'urgent' else 'normal' end)::public.request_priority;
  end if;

  -- ช่องที่ผู้แจ้งกรอก (generic) -----------------------------------------------------------------
  if p_changes ? 'details' then
    v_patch := p_changes -> 'details';
    if jsonb_typeof(v_patch) <> 'object' then
      raise exception 'INVALID_DETAILS';
    end if;
    -- คีย์ที่แก้ได้ = คีย์ที่มีอยู่แล้วในใบ ∪ ช่องของฟอร์มประเภทนี้ (ไม่รวมคีย์ที่กันไว้)
    select coalesce(array_agg(distinct k), '{}'::text[]) into v_allowed
    from (
      select jsonb_object_keys(case when jsonb_typeof(v_request.details) = 'object' then v_request.details else '{}'::jsonb end) as k
      union
      select jsonb_array_elements_text(case when jsonb_typeof(v_type.form_schema -> 'fields') = 'array' then v_type.form_schema -> 'fields' else '[]'::jsonb end)
    ) keys
    where k <> all (v_reserved);

    for v_key, v_val in select e.key, e.value from jsonb_each(v_patch) e loop
      if v_key <> all (v_allowed) or jsonb_typeof(v_val) <> 'string' then
        raise exception 'INVALID_DETAILS';
      end if;
      v_text := trim(v_val #>> '{}');
      if char_length(v_text) > 2000 then
        raise exception 'INVALID_DETAILS';
      end if;
      v_text := nullif(v_text, '');
      if v_text is distinct from nullif(v_request.details ->> v_key, '') then
        v_old_details := v_old_details || jsonb_build_object(v_key, v_request.details -> v_key);
        v_new_details := v_new_details || jsonb_build_object(v_key, v_text);
        if v_text is null then
          v_details := v_details - v_key;
        else
          v_details := v_details || jsonb_build_object(v_key, v_text);
        end if;
      end if;
    end loop;
  end if;

  -- เทียบค่า: เก็บเฉพาะช่องที่เปลี่ยนจริง ---------------------------------------------------------
  if v_title is distinct from v_request.title then
    v_old := v_old || jsonb_build_object('title', v_request.title);
    v_new := v_new || jsonb_build_object('title', v_title);
  end if;
  if v_description is distinct from v_request.description then
    v_old := v_old || jsonb_build_object('description', v_request.description);
    v_new := v_new || jsonb_build_object('description', v_description);
  end if;
  if v_needed_date is distinct from v_request.needed_date then
    v_old := v_old || jsonb_build_object('needed_date', v_request.needed_date);
    v_new := v_new || jsonb_build_object('needed_date', v_needed_date);
  end if;
  if v_is_urgent is distinct from v_request.is_urgent then
    v_old := v_old || jsonb_build_object('is_urgent', v_request.is_urgent);
    v_new := v_new || jsonb_build_object('is_urgent', v_is_urgent);
  end if;
  if v_new_details <> '{}'::jsonb then
    v_old := v_old || jsonb_build_object('details', v_old_details);
    v_new := v_new || jsonb_build_object('details', v_new_details);
  end if;
  if v_new = '{}'::jsonb then
    raise exception 'NO_CHANGES';
  end if;

  -- ชื่อขั้นล่าสุดที่อนุมัติแล้ว (เฉพาะแก้ตอน more_info)
  if v_request.status = 'more_info' then
    select s.step_name into v_after_step
    from public.approval_steps s
    where s.request_id = v_request.id and s.status in ('approved', 'acknowledged')
    order by s.step_order desc
    limit 1;
  end if;

  update public.requests
  set title = v_title,
      description = v_description,
      details = v_details,
      needed_date = v_needed_date,
      is_urgent = v_is_urgent,
      priority = v_priority,
      last_changed_by = v_employee.id
  where id = v_request.id;

  insert into public.request_edits (request_id, edited_by, status_at_edit, after_step_name, old_values, new_values)
  values (v_request.id, v_employee.id, v_request.status, v_after_step, v_old, v_new);

  if v_request.status = 'pending_approval' then
    -- ผู้อนุมัติขั้นปัจจุบัน (ผู้รับชุดเดียวกับ app_resubmit_request: ผู้ถือบทบาท หรือ admin เมื่อขั้นนั้นไม่มีผู้ถือ)
    select * into v_current
    from public.approval_steps
    where request_id = v_request.id and status = 'pending'
    order by (step_order = v_request.current_step) desc, step_order
    limit 1;
    if v_current.id is not null then
      insert into public.notifications (recipient_id, request_id, title, body, action_url)
      select r.employee_id, v_request.id, 'ผู้แจ้งแก้ไขรายละเอียดใบ ' || v_request.request_no,
             v_request.request_no || ' · ' || v_title
               || (case when r.is_fallback then ' · ขั้นนี้ยังไม่มีผู้ถือบทบาท ผู้ดูแลระบบพิจารณาแทนได้' else '' end),
             '/requests/' || v_request.id::text
      from private.approval_step_recipients(v_current.id) r
      where r.employee_id <> v_employee.id;
    end if;
  else
    -- more_info: ผู้ที่อนุมัติขั้นก่อนหน้าไปแล้วต้องรู้ว่าเนื้อหาที่ตนอนุมัติถูกแก้
    insert into public.notifications (recipient_id, request_id, title, body, action_url)
    select e.id, v_request.id, 'ผู้แจ้งแก้ไขรายละเอียดใบ ' || v_request.request_no,
           v_request.request_no || ' · ' || v_title || ' · แก้ไขหลังที่ท่านอนุมัติแล้ว',
           '/requests/' || v_request.id::text
    from public.employees e
    where e.is_active
      and e.id <> v_employee.id
      and e.id in (
        select s.acted_by from public.approval_steps s
        where s.request_id = v_request.id and s.status in ('approved', 'acknowledged') and s.acted_by is not null
      );
  end if;

  return v_request.id;
end;
$$;
revoke all on function public.app_edit_request(uuid, jsonb) from public, anon;
grant execute on function public.app_edit_request(uuid, jsonb) to authenticated;
