-- ============================================================================
-- แจ้งเตือนของใบคำร้อง/แจ้งซ่อม MT และ NCR: เนื้อหา (body) ให้ครบหลายบรรทัด
--
-- เดิม body ของแจ้งเตือนใบคำร้องเป็น "<เลขที่> · <เรื่อง>" (หรือ "<เลขที่> เปลี่ยนเป็น <สถานะ>" ตอนเปลี่ยนสถานะ)
-- และของ NCR เป็น "<เลข NCR> · <ชื่อสินค้า>" ผู้รับต้องเปิดเข้าไปอ่านเองว่าใครยื่น เรื่องอะไร ต้องทำอะไร
-- เจ้าของระบบตัดสินใจ (2026-12-21) ให้แสดงเนื้อหาเต็มทั้งในกระดิ่ง อีเมล และ Push (รวมบนหน้าจอล็อก)
--
-- วิธี: trigger BEFORE INSERT บน public.notifications เขียน NEW.body ใหม่ ไม่ต้องแก้ RPC ทุกตัวที่แจ้งเตือน
--   * แถวที่มี request_id (kind ไม่ใช่ reminder/escalation)  → private.request_notification_body
--   * แถวที่ไม่มี request_id และ action_url เป็น /ncr/<uuid>   → private.ncr_notification_body
--   แถวชนิดอื่นไม่ถูกแตะเลย (ระบบสำนักงาน Gantt LAB MDR บัญชี สรุปงานค้าง/ทวงงาน)
--
-- สิ่งที่คงไว้
--   * title ไม่เปลี่ยน (notify-email จับกฎจากหัวข้อ)
--   * แจ้งเตือนเปลี่ยนสถานะ บรรทัดแรกยังเป็น "<เลขที่> เปลี่ยนเป็น <สถานะ>" เหมือนเดิม (notify-email อ่านสถานะจากบรรทัดนี้)
--   * ข้อความพิเศษที่ body เดิมมี (ขั้นยังไม่มีผู้ถือบทบาท, วันที่เลื่อน, หมายเหตุตรวจรับ, "แก้ไขหลังที่ท่านอนุมัติแล้ว")
--     ถูกเก็บเป็นบรรทัดของตัวเอง ไม่ถูกตัดทิ้ง
--   * ผู้รับ/เงื่อนไขการแจ้ง/คิวอีเมลและ push ไม่เปลี่ยน แถวเก่าคงไว้ตามเดิม
--
-- ความปลอดภัย: trigger ต้องไม่ทำให้การแจ้งเตือน (และธุรกรรมของคำร้อง) ล้มเด็ดขาด การเติมเนื้อหาอยู่ใน
-- begin ... exception when others แล้วใช้ body เดิมแทน ไม่ใส่อีเมล/รหัสผ่าน/โทเคนใดๆ ข้อความที่ผู้ใช้พิมพ์ถูกตัดช่องว่างซ้ำ
-- และจำกัดความยาวต่อช่อง ส่วน body ทั้งก้อนไม่เกิน 1500 ตัวอักษร
--
-- ลำดับ deploy (สำคัญ): notify-email ที่ใช้งานอยู่บน production ยังอ่านสถานะด้วย regex แบบไม่ multiline บน body ทั้งก้อน
--   ("^\S+ เปลี่ยนเป็น (.+?)\s*$") เมื่อ body เป็นหลายบรรทัดจะอ่านสถานะไม่ได้ อีเมลเปลี่ยนสถานะจะผิดชนิด
--   จึงต้อง deploy Edge Function notify-email และ notify-push (รุ่นใหม่ที่อ่านสถานะจากบรรทัดแรกและตัดบรรทัดที่ซ้ำกับตารางข้อมูล)
--   ให้เสร็จก่อน → แล้วจึง apply migration นี้ (ด้วยความเห็นชอบของผู้ใช้) → แล้วจึง merge client (Pilot)
--
-- Rollback: drop trigger notifications_enrich_body on public.notifications; แล้ว drop function
--   private.notifications_enrich_body(), private.request_notification_body(uuid, uuid, text, text),
--   private.ncr_notification_body(text, text), private.notification_person(uuid), private.notification_clip(text, integer)
--   (แถวที่เขียนไปแล้วยังเป็นข้อความหลายบรรทัดตามเดิม ไม่เสียหาย)
-- ============================================================================

-- ตัดช่องว่างซ้ำ/ขึ้นบรรทัดใหม่ในข้อความที่ผู้ใช้พิมพ์ให้เหลือบรรทัดเดียว และจำกัดความยาว
create or replace function private.notification_clip(p_text text, p_max integer default 200)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when x.t is null then null
    when char_length(x.t) > p_max then left(x.t, greatest(p_max - 1, 1)) || '…'
    else x.t
  end
  from (select nullif(btrim(regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g')), '') as t) x
$$;

-- ---------------------------------------------------------------------------
-- ใบคำร้อง / แจ้งซ่อม MT
-- ---------------------------------------------------------------------------
create or replace function private.request_notification_body(
  p_recipient_id uuid, p_request_id uuid, p_title text, p_body text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.requests%rowtype;
  v_type text;
  v_dept text;
  v_requester text;
  v_step_id uuid;
  v_step_name text;
  v_tail text;
  v_extra text;
  v_extra_label text := 'หมายเหตุ: ';
  v_cand text;
  v_matched boolean := false;
  v_is_status boolean := false;
  v_status_text text;
  v_actor_id uuid;
  v_note text;
  v_found_history boolean := false;
  v_prev_name text;
  v_prev_actor uuid;
  v_prev_comment text;
  v_prev_ack boolean;
  v_is_approver boolean := false;
  v_action text;
  v_line text;
  v_lines text[] := '{}';
begin
  -- มีหลายบรรทัดอยู่แล้ว (RPC ใหม่เขียนเอง) ไม่ต้องเติมซ้ำ
  if p_body is null or position(E'\n' in p_body) > 0 then
    return p_body;
  end if;

  select * into v_req from public.requests where id = p_request_id;
  if v_req.id is null then
    return p_body;
  end if;

  -- แยก body เดิม: ส่วนที่เป็นเลขที่/เรื่อง/ชื่อขั้นซ้ำกับที่จะสร้างใหม่ทิ้ง ส่วนที่เหลือเก็บไว้เป็นข้อความเสริม
  v_tail := case
    when left(p_body, char_length(v_req.request_no)) = v_req.request_no
      then substr(p_body, char_length(v_req.request_no) + 1)
  end;
  if v_tail is null then
    v_extra := p_body;
    v_extra_label := '';
  elsif left(v_tail, char_length(' เปลี่ยนเป็น ')) = ' เปลี่ยนเป็น ' then
    v_is_status := true;
    v_status_text := btrim(substr(v_tail, char_length(' เปลี่ยนเป็น ') + 1));
  elsif left(v_tail, 3) = ' · ' then
    v_tail := substr(v_tail, 4);
    for v_cand in
      select q.c
      from (
        select v_req.title as c
        union all select v_req.machine_name
        union all select s.step_name from public.approval_steps s where s.request_id = v_req.id
      ) q
      where nullif(btrim(q.c), '') is not null
      order by char_length(q.c) desc
    loop
      if v_tail = v_cand then
        v_matched := true;
        exit;
      elsif left(v_tail, char_length(v_cand) + 3) = v_cand || ' · ' then
        v_extra := substr(v_tail, char_length(v_cand) + 4);
        v_matched := true;
        exit;
      end if;
    end loop;
    if not v_matched then
      v_extra := v_tail;
    end if;
    if p_title like '%ความคืบหน้า%' or p_title like '%เลื่อน%' or p_title like '%มาส่ง%' then
      v_extra_label := 'รายละเอียด: ';
    elsif p_title like '%ตรวจรับ%' then
      v_extra_label := 'หมายเหตุการตรวจรับ: ';
    end if;
  elsif btrim(v_tail) <> '' then
    v_extra := p_body;
    v_extra_label := '';
  end if;

  select t.name_th into v_type from public.request_types t where t.id = v_req.request_type_id;
  select d.name_th into v_dept from public.departments d where d.id = v_req.department_id;
  select nullif(btrim(e.first_name || ' ' || e.last_name), '') into v_requester
  from public.employees e where e.id = v_req.requester_id;

  if v_req.status = 'pending_approval' and v_req.current_step > 0 then
    select s.id, s.step_name into v_step_id, v_step_name
    from public.approval_steps s
    where s.request_id = v_req.id and s.step_order = v_req.current_step and s.status = 'pending';
    if v_step_id is not null then
      v_is_approver := exists (
        select 1 from private.approval_step_recipients(v_step_id) x where x.employee_id = p_recipient_id
      );
    end if;
  end if;

  -- บรรทัดที่ 1
  if v_is_status then
    v_lines := v_lines || p_body;
    v_lines := v_lines || ('เรื่อง: ' || private.notification_clip(v_req.title, 200)
      || case when nullif(btrim(v_req.machine_name), '') is not null
                   and position(btrim(v_req.machine_name) in v_req.title) = 0
              then ' · ' || private.notification_clip(v_req.machine_name, 100) else '' end);
  else
    v_lines := v_lines || (v_req.request_no || ' · ' || private.notification_clip(v_req.title, 200)
      || case when nullif(btrim(v_req.machine_name), '') is not null
                   and position(btrim(v_req.machine_name) in v_req.title) = 0
              then ' · ' || private.notification_clip(v_req.machine_name, 100) else '' end);
  end if;

  if v_extra is not null and nullif(btrim(v_extra), '') is not null then
    v_lines := v_lines || (v_extra_label || private.notification_clip(v_extra, 300));
  end if;

  -- ผู้ยื่นเองไม่ต้องอ่านชื่อและรายละเอียดของใบที่ตัวเองเขียน (แสดงข้อเท็จจริงละครั้งเดียว)
  if v_requester is not null and p_recipient_id is distinct from v_req.requester_id then
    v_lines := v_lines || ('ผู้ยื่น: ' || v_requester
      || case when v_dept is not null then ' (' || v_dept || ')' else '' end);
  end if;

  v_line := concat_ws(' · ',
    case when v_type is not null then 'ประเภท: ' || v_type end,
    case when v_step_name is not null then 'ขั้น: ' || v_step_name end);
  if v_line <> '' then
    v_lines := v_lines || v_line;
  end if;

  v_line := private.notification_clip(v_req.description, 200);
  if v_line is not null and v_line is distinct from private.notification_clip(v_req.title, 200)
     and p_recipient_id is distinct from v_req.requester_id then
    v_lines := v_lines || ('รายละเอียด: ' || v_line);
  end if;

  if v_req.needed_date is not null and v_req.status not in ('completed', 'cancelled', 'rejected') then
    v_lines := v_lines || ('ต้องการภายใน: ' || to_char(v_req.needed_date, 'DD/MM/YYYY'));
  end if;

  if v_is_status then
    -- แถวประวัติสถานะที่ trigger สร้างในธุรกรรมเดียวกันก่อนแจ้งเตือนนี้ (ใหม่สุดที่สถานะตรงกัน)
    select h.changed_by, nullif(btrim(h.note), ''), true
      into v_actor_id, v_note, v_found_history
    from public.request_status_history h
    where h.request_id = v_req.id
      and h.created_at = now()
      and (private.request_status_label(h.to_status) = v_status_text or h.to_status::text = v_status_text)
    order by h.created_at desc, h.ctid desc
    limit 1;
    if v_found_history then
      v_line := private.notification_person(v_actor_id);
      if v_line is not null then
        v_lines := v_lines || ('โดย: ' || v_line);
      end if;
      if v_note is not null then
        v_lines := v_lines || (
          case when v_req.status in ('rejected', 'more_info', 'cancelled') then 'เหตุผล: ' else 'ความเห็น: ' end
          || private.notification_clip(v_note, 300)
        );
      end if;
    end if;
  elsif v_is_approver and p_title like '%รออนุมัติ%' then
    -- ผู้อนุมัติขั้นถัดไปเห็นว่าขั้นก่อนหน้าใครอนุมัติ และเขียนอะไรไว้
    select s.step_name, s.acted_by, nullif(btrim(s.comment), ''), s.status = 'acknowledged'
      into v_prev_name, v_prev_actor, v_prev_comment, v_prev_ack
    from public.approval_steps s
    where s.request_id = v_req.id and s.status in ('approved', 'acknowledged') and s.step_order < v_req.current_step
    order by s.step_order desc
    limit 1;
    if v_prev_name is not null then
      v_lines := v_lines || ('ขั้นก่อนหน้า: ' || v_prev_name
        || coalesce(case when v_prev_ack then ' รับทราบโดย ' else ' อนุมัติโดย ' end || private.notification_person(v_prev_actor),
                    case when v_prev_ack then ' รับทราบแล้ว' else ' อนุมัติแล้ว' end)
        || coalesce(' · ความเห็น: ' || private.notification_clip(v_prev_comment, 300), ''));
    end if;
  end if;

  -- สิ่งที่ผู้รับต้องทำ: ใส่เฉพาะที่ชัดเจน
  if v_is_approver then
    v_action := 'พิจารณาอนุมัติ';
  elsif p_recipient_id = v_req.requester_id and v_req.status = 'more_info' and p_title like '%ขอข้อมูลเพิ่มเติม%' then
    v_action := 'ส่งข้อมูลเพิ่มเติม';
  elsif p_recipient_id = v_req.requester_id and v_req.status = 'pending_verify' and p_title like '%ตรวจรับ%' then
    v_action := 'ตรวจรับงาน';
  elsif v_req.status in ('assigned', 'in_progress')
        and (p_title like '%ได้รับมอบหมายงานซ่อม%' or p_title like '%ต้องซ่อมเพิ่มเติม%')
        and (
          p_recipient_id = v_req.assignee_id
          or exists (
            select 1 from public.request_technicians rt
            where rt.request_id = v_req.id and rt.technician_id = p_recipient_id
          )
        ) then
    v_action := 'ดำเนินการซ่อม';
  elsif v_req.status = 'pending_assign' and p_recipient_id <> v_req.requester_id and p_title like '%รอมอบหมายช่าง%' then
    v_action := 'มอบหมายช่างซ่อม';
  end if;
  if v_action is not null then
    v_lines := v_lines || ('สิ่งที่ต้องทำ: ' || v_action);
  end if;

  return array_to_string(v_lines, E'\n');
end;
$$;

-- ---------------------------------------------------------------------------
-- NCR
-- ---------------------------------------------------------------------------
create or replace function private.ncr_notification_body(p_action_url text, p_body text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ncr public.ncr_reports%rowtype;
  v_defect text;
  v_depts text;
  v_issuer text;
  v_issuer_dept text;
  v_actor_id uuid;
  v_note text;
  v_hist_action text;
  v_found_history boolean := false;
  v_line text;
  v_lines text[] := '{}';
begin
  if p_body is null or position(E'\n' in p_body) > 0 then
    return p_body;
  end if;
  -- action_url มาจาก RPC แต่ตรวจรูปแบบก่อน cast เสมอ ไม่ใช่ uuid = ไม่เติม
  if p_action_url is null
     or p_action_url !~* '^/ncr/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return p_body;
  end if;

  select * into v_ncr from public.ncr_reports where id = substr(p_action_url, 6)::uuid;
  if v_ncr.id is null then
    return p_body;
  end if;

  select t.name_th into v_defect from public.ncr_defect_types t where t.id = v_ncr.defect_type_id;
  select string_agg(d.name_th, ', ' order by d.name_th) into v_depts
  from public.ncr_responsibilities r
  join public.departments d on d.id = r.department_id
  where r.ncr_id = v_ncr.id;
  select nullif(btrim(e.first_name || ' ' || e.last_name), ''), d.name_th into v_issuer, v_issuer_dept
  from public.employees e
  left join public.departments d on d.id = v_ncr.reporter_department_id
  where e.id = v_ncr.reporter_id;

  v_lines := v_lines || p_body;

  v_line := concat_ws(' · ', v_defect, private.notification_clip(v_ncr.description, 200));
  if v_line <> '' then
    v_lines := v_lines || ('ปัญหา: ' || v_line);
  end if;

  v_line := concat_ws(' · ',
    'จำนวนที่พบ: ' || trim_scale(v_ncr.qty_defect)::text || ' ' || v_ncr.unit
      || ' จากทั้งหมด ' || trim_scale(v_ncr.qty_total)::text,
    case when nullif(btrim(v_ncr.lot_no), '') is not null then 'ล็อต: ' || private.notification_clip(v_ncr.lot_no, 100) end,
    case when nullif(btrim(v_ncr.customer_name), '') is not null then 'ลูกค้า: ' || private.notification_clip(v_ncr.customer_name, 100) end);
  v_lines := v_lines || v_line;

  if v_depts is not null then
    v_lines := v_lines || ('แผนกที่รับผิดชอบ: ' || private.notification_clip(v_depts, 300));
  end if;
  if v_issuer is not null then
    v_lines := v_lines || ('ออกโดย: ' || v_issuer
      || case when v_issuer_dept is not null then ' (' || v_issuer_dept || ')' else '' end);
  end if;

  -- คำไทยชุดเดียวกับ STATUS_LABELS ใน modules/module-ncr.js
  v_lines := v_lines || ('สถานะ: ' || case v_ncr.status
    when 'awaiting_disposition' then 'รอผู้จัดการโรงงานพิจารณา'
    when 'awaiting_response' then 'รอแผนกตอบ'
    when 'awaiting_followup' then 'รอ QA ติดตามผล'
    when 'awaiting_signoff' then 'รอลงนามปิด'
    when 'awaiting_info' then 'รอข้อมูลเพิ่มเติม'
    when 'closed' then 'ปิดแล้ว'
    when 'cancelled' then 'ยกเลิก'
    else v_ncr.status
  end);

  if v_ncr.response_due is not null and v_ncr.status = 'awaiting_response' then
    v_lines := v_lines || ('กำหนดตอบ: ' || to_char(v_ncr.response_due, 'DD/MM/YYYY'));
  end if;

  -- แถวประวัติที่ private.ncr_log เขียนในธุรกรรมเดียวกันก่อนแจ้งเตือน (ส่งกลับ ขอข้อมูล ยกเลิก ฯลฯ)
  select h.changed_by, nullif(btrim(h.note), ''), h.action, true into v_actor_id, v_note, v_hist_action, v_found_history
  from public.ncr_status_history h
  -- ncr_edit_after บันทึก edit_section<N> (มีเหตุผล) แล้วตามด้วย signoff_reset (note ว่าง) ก่อนแจ้งเตือน: ข้าม signoff_reset
  where h.ncr_id = v_ncr.id and h.changed_at = now() and h.action <> 'signoff_reset'
  order by h.id desc
  limit 1;
  if v_found_history then
    -- ออกใบ NCR: ผู้ทำรายการคือผู้ออกใบ (มีบรรทัด "ออกโดย" แล้ว) ไม่ใส่ซ้ำ
    if v_hist_action is distinct from 'issue' then
      v_line := private.notification_person(v_actor_id);
      if v_line is not null then
        v_lines := v_lines || ('โดย: ' || v_line);
      end if;
    end if;
    -- ป้ายของข้อความที่ผู้ทำรายการพิมพ์ ขึ้นกับชนิดการกระทำ (action ของ private.ncr_log)
    --   assign_responder: note เป็นข้อความที่ระบบสร้างเอง (ชื่อผู้ตอบ) ไม่ใช่สิ่งที่ผู้ใช้พิมพ์ ไม่แสดง
    if v_note is not null and v_hist_action is distinct from 'assign_responder' then
      v_lines := v_lines || (
        case
          when v_hist_action in ('cancel', 'request_info') or v_hist_action like 'edit\_%' then 'เหตุผล: '
          when v_hist_action = 'answer_info' then 'คำตอบ: '
          when v_hist_action = 'dispose' or v_hist_action like 'followup\_%' then 'ความเห็น: '
          else 'หมายเหตุ: '
        end || private.notification_clip(v_note, 300)
      );
    end if;
  end if;

  return array_to_string(v_lines, E'\n');
end;
$$;

-- ชื่อ-สกุลของพนักงาน (ไม่ใส่อีเมล/เบอร์โทร)
create or replace function private.notification_person(p_employee_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select nullif(btrim(e.first_name || ' ' || e.last_name), '')
  from public.employees e
  where e.id = p_employee_id
$$;

-- ---------------------------------------------------------------------------
-- trigger: ไม่ raise เด็ดขาด
-- ---------------------------------------------------------------------------
create or replace function private.notifications_enrich_body()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_body text;
begin
  begin
    if coalesce(new.kind, 'event') in ('reminder', 'escalation') then
      return new;
    end if;
    if new.request_id is not null then
      v_body := private.request_notification_body(new.recipient_id, new.request_id, new.title, new.body);
    elsif new.action_url like '/ncr/%' then
      v_body := private.ncr_notification_body(new.action_url, new.body);
    end if;
    if nullif(btrim(v_body), '') is not null then
      new.body := left(v_body, 1500);
    end if;
  exception when others then
    -- การเติมเนื้อหาเป็นของเสริม ห้ามทำให้การแจ้งเตือนหรือธุรกรรมของคำร้องล้ม
    raise warning 'notifications_enrich_body: % [%]', sqlerrm, sqlstate;
    return new;
  end;
  return new;
end;
$$;

revoke all on function private.notification_clip(text, integer) from public, anon, authenticated;
revoke all on function private.notification_person(uuid) from public, anon, authenticated;
revoke all on function private.request_notification_body(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function private.ncr_notification_body(text, text) from public, anon, authenticated;
revoke all on function private.notifications_enrich_body() from public, anon, authenticated;

drop trigger if exists notifications_enrich_body on public.notifications;
create trigger notifications_enrich_body
  before insert on public.notifications
  for each row execute function private.notifications_enrich_body();
