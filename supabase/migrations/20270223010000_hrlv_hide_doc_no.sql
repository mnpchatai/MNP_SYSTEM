-- ใบลาออนไลน์ (hrlv): ข้อความที่ผู้ใช้เห็นต้องไม่มีเลขที่เอกสาร (เจ้าของสั่ง)
--   hrlv_requests.doc_no (LV-YY/NNN) ยังอยู่เป็นรหัสภายในตามเดิม ไม่ลบคอลัมน์ ไม่เปลี่ยนการออกเลข (ฟังก์ชันตั้งเลขถัดไปไม่แตะ)
--   ที่แก้มี 2 ฟังก์ชัน (replace เฉพาะข้อความ ไม่เปลี่ยนตรรกะ/สิทธิ์ · คง security definer, search_path = '', owner และ ACL เดิม):
--     1) private.hrlv_notify_on_event()  หัวข้อแจ้งเตือนเดิม "ใบลา LV-26/001 รอคุณอนุมัติ" -> "ใบลาของ <ชื่อผู้ลา> (<ประเภทลา>) รอคุณอนุมัติ"
--        (ทุกหัวข้อใช้ตัวแปร v_title ร่วมกัน ส่วนเนื้อหา (summary/body) เดิมไม่มีเลขอยู่แล้ว · action_url เดิม /office/leave/<uuid> · ตัวกรองแจ้งเตือนดูที่ action_url ไม่ได้ดู title)
--     2) private.hrlv_prepare(...)       error ซ้อนทับเดิม "...ซ้อนทับกับใบลาเลขที่ LV-26/001 ที่ยัง..." -> "...ซ้อนทับกับใบ<ประเภทลา> ช่วง <วว/ดด/ปปปป> ที่ยัง..."
--   md5 ของ pg_get_functiondef บนฐานจริง "ก่อนแก้" (ดึง 16/12/2026; ตรงกับ migration 20270210010000 ทุกตัวอักษรของตัวฟังก์ชัน):
--     private.hrlv_notify_on_event()                                       ab53c928e17af1c13e20907b45a54ce8
--     private.hrlv_prepare(employees, bigint, text, date, date, text, time, time, boolean)  05ba3c4d7a7027127cc8e7dcb3ac3882
--   ย้อนกลับ: replace กลับเป็นนิยามใน 20270210010000_hrlv_leave_requests.sql
--   หน้าเว็บไม่ต้องเปลี่ยน (ไม่มีโค้ดที่เทียบข้อความทั้งสองนี้)

create or replace function private.hrlv_notify_on_event()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_req public.hrlv_requests%rowtype;
  v_name text;
  v_dept text;
  v_type text;
  v_actor_name text;
  v_summary text;
  v_title text;
  v_url text;
  v_step text;
  v_state record;
  v_role text;
  v_id uuid;
begin
  -- ใบทดสอบ ไม่ insert เลย
  if new.is_test then
    return new;
  end if;

  begin
    select * into v_req from public.hrlv_requests r where r.id = new.request_id;
    if v_req.id is null or v_req.is_test then
      return new;
    end if;
    select e.first_name || ' ' || e.last_name into v_name from public.employees e where e.id = v_req.employee_id;
    select e.first_name || ' ' || e.last_name into v_actor_name from public.employees e where e.id = new.actor_id;
    select d.name_th into v_dept from public.departments d where d.id = v_req.department_id;
    select lt.name_th into v_type from public.hrlv_leave_types lt where lt.id = v_req.leave_type_id and lt.is_test = v_req.is_test;
    -- "<ชื่อผู้ลา> · <แผนก> · <ประเภทลา> · <วัน/เวลา> · รวม <ระยะเวลา>"
    v_summary := concat_ws(' · ', v_name, v_dept, v_type,
                           private.hrlv_period_text(v_req.unit, v_req.start_date, v_req.end_date, v_req.half, v_req.start_time, v_req.end_time),
                           'รวม ' || private.hrlv_duration_text(v_req.total_minutes));
    -- หัวข้อไม่ใช้เลขที่เอกสาร (doc_no เป็นรหัสภายในเท่านั้น): "ใบลาของ <ชื่อผู้ลา> (<ประเภทลา>)" · ต่อท้ายด้วยสถานะที่ตัวแจ้งเตือนเติม เช่น " รอคุณอนุมัติ"
    -- coalesce กัน title เป็น null (office_notify ไม่ส่งเมื่อหัวข้อว่าง) กรณีหาชื่อ/ประเภทไม่เจอ
    v_title := 'ใบลาของ ' || coalesce(nullif(btrim(v_name), ''), 'พนักงาน') || case when v_type is null then '' else ' (' || v_type || ')' end;
    v_url := '/office/leave/' || v_req.id::text;

    -- 1) ขั้นถัดไปที่ต้องรออนุมัติจริง
    v_step := case new.action
      when 'created' then 'dept' when 'filed_by_hr' then 'dept'
      when 'dept_approved' then 'hr' when 'dept_skipped' then 'hr'
      when 'hr_approved' then 'final' when 'hr_skipped' then 'final' end;
    if v_step is not null then
      select * into v_state from private.hrlv_step_state(v_req, v_step);
      if v_state.state = 'pending' then
        if v_step = 'dept' then
          for v_id in
            select m.id from private.hrlv_dept_manager_ids(v_req.department_id, false) m(id) where m.id <> v_req.employee_id order by m.id
          loop
            perform private.office_notify(v_id, v_title || ' รอคุณอนุมัติ', v_summary, v_url, new.actor_id);
          end loop;
        elsif v_step = 'hr' then
          -- เฉพาะ HR ที่กดขั้น HR ของใบนี้ได้จริง (ไม่รวมผู้ลา ผู้บันทึกแทน ผู้อนุมัติขั้นแผนกของใบนี้ ถ้ามี HR คนอื่น)
          for v_id in
            select h.id from private.hrlv_hr_step_ids(v_req) h(id) order by h.id
          loop
            perform private.office_notify(v_id, v_title || ' รอฝ่าย HR ตรวจสอบ', v_summary, v_url, new.actor_id);
          end loop;
        else
          v_role := private.hrlv_final_role(v_req.employee_id, v_req.employment_type, false);
          if v_role is not null then
            perform private.office_notify_role(v_role, v_title || ' รอคุณอนุมัติ', v_summary, v_url, array[v_req.employee_id, new.actor_id]);
          else
            -- ขั้นสุดท้ายไม่มีผู้อนุมัติที่ใช้งานอยู่ (บทบาทว่าง): ใบค้าง แจ้ง HR (ไม่รวมผู้ลา) ให้ตามผู้อนุมัติหรือยกเลิก
            for v_id in
              select h.id from private.hrlv_hr_ids(false) h(id) where h.id <> v_req.employee_id order by h.id
            loop
              perform private.office_notify(v_id, v_title || ' ค้างขั้นสุดท้าย ไม่มีผู้อนุมัติ',
                concat_ws(' · ', v_summary, 'ไม่มีผู้จัดการ' || case when v_req.employment_type = 'monthly' then 'ทั่วไป' else 'โรงงานหรือผู้จัดการทั่วไป' end || 'ที่ใช้งานอยู่ — ติดตามหรือยกเลิกใบ'),
                v_url);
            end loop;
          end if;
        end if;
      end if;
    end if;

    -- 2) แจ้งผู้ลา
    if new.action in ('final_approved', 'final_skipped') then
      perform private.office_notify(v_req.employee_id, v_title || ' อนุมัติครบแล้ว', v_summary, v_url);
    elsif new.action = 'rejected' then
      perform private.office_notify(v_req.employee_id, v_title || ' ไม่ได้รับอนุมัติ',
        concat_ws(' · ', 'ขั้น' || case new.step when 'dept' then 'ผู้จัดการแผนก' when 'hr' then ' HR' else 'อนุมัติสุดท้าย' end,
                  'เหตุผล: ' || private.office_clip(new.reason, 200), 'โดย ' || v_actor_name),
        v_url);
    elsif new.action = 'filed_by_hr' then
      perform private.office_notify(v_req.employee_id, v_title || ' ฝ่าย HR บันทึกใบลาให้คุณ',
        concat_ws(' · ', v_summary, 'เหตุผลที่บันทึกแทน: ' || private.office_clip(new.reason, 150)), v_url);
    elsif new.action = 'evidence_requested' and new.actor_id <> v_req.employee_id then
      perform private.office_notify(v_req.employee_id, v_title || ' ฝ่าย HR ขอหลักฐานเพิ่มเติม',
        concat_ws(' · ', 'ส่งภายใน ' || private.office_format_date((new.detail ->> 'due_date')::date),
                  private.office_clip(new.reason, 200), 'โดย ' || v_actor_name),
        v_url);
    elsif new.action = 'attachment_added' then
      -- แจ้ง HR เมื่อ "ไม่ใช่ HR เป็นคนแนบ" (HR แนบเองไม่แจ้ง) · แนบหลายไฟล์ติดกันภายใน 10 นาทีของคนเดียวกันแจ้งครั้งเดียว (กัน spam)
      if not private.hrlv_is_hr(new.actor_id)
         and not exists (select 1 from public.hrlv_events p
                         where p.request_id = new.request_id and p.action = 'attachment_added' and p.actor_id = new.actor_id
                           and p.id < new.id and p.created_at > new.created_at - interval '10 minutes') then
        for v_id in
          select h.id from private.hrlv_hr_ids(false) h(id) where h.id <> new.actor_id order by h.id
        loop
          perform private.office_notify(v_id, v_title || ' ผู้ลาแนบหลักฐานเพิ่ม',
            concat_ws(' · ', v_summary, 'โดย ' || v_actor_name), v_url);
        end loop;
      end if;
    elsif new.action = 'hr_reclassified' and new.actor_id <> v_req.employee_id then
      perform private.office_notify(v_req.employee_id, v_title || ' ฝ่าย HR เปลี่ยนประเภทลา',
        concat_ws(' · ',
          'จาก ' || (new.detail -> 'from' ->> 'name_th') || case new.detail -> 'from' ->> 'pay_group' when 'plus' then ' (ลา+)' else ' (ลา−)' end
            || ' เป็น ' || (new.detail -> 'to' ->> 'name_th') || case new.detail -> 'to' ->> 'pay_group' when 'plus' then ' (ลา+)' else ' (ลา−)' end,
          'เหตุผล: ' || private.office_clip(new.reason, 200), 'โดย ' || v_actor_name),
        v_url);
    elsif new.action = 'cancelled' and new.actor_id <> v_req.employee_id then
      perform private.office_notify(v_req.employee_id, v_title || ' ถูกยกเลิก',
        concat_ws(' · ', v_actor_name, private.office_clip(new.reason, 200)), v_url);
    end if;
  exception when others then
    -- แจ้งเตือนเป็นเรื่องรอง ห้ามทำให้การยื่น/อนุมัติ (และบันทึก ISO) ล้มตาม
    raise warning 'hrlv_notify: สร้างแจ้งเตือนของ event % (ใบ %) ไม่สำเร็จ: % [%]', new.id, new.request_id, sqlerrm, sqlstate;
  end;
  return new;
end;
$$;

create or replace function private.hrlv_prepare(
  p_employee public.employees,
  p_leave_type_id bigint,
  p_unit text,
  p_start date,
  p_end date,
  p_half text,
  p_start_time time,
  p_end_time time,
  p_check_backdate boolean
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_type public.hrlv_leave_types%rowtype;
  v_prof public.hrlv_employee_profiles%rowtype;
  v_minutes integer;
  v_range tsrange;
  v_overlap public.hrlv_requests%rowtype;
  v_overlap_type text;
  v_year integer;
  v_quota jsonb;
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
begin
  select * into v_type from public.hrlv_leave_types lt where lt.id = p_leave_type_id and lt.is_test = p_employee.is_test;
  if v_type.id is null then
    raise exception 'กรุณาเลือกประเภทลา' using errcode = 'check_violation';
  end if;
  if not v_type.is_active then
    raise exception 'ประเภทลานี้ปิดใช้งานแล้ว กรุณาเลือกประเภทลาอื่น' using errcode = 'check_violation';
  end if;
  select * into v_prof from public.hrlv_employee_profiles p where p.employee_id = p_employee.id;
  if v_prof.employee_id is null then
    raise exception 'ยังไม่ได้ตั้งค่าข้อมูลพนักงาน (รายวัน/รายเดือน และวันเข้างาน) กรุณาติดต่อฝ่าย HR' using errcode = 'check_violation';
  end if;

  v_minutes := private.hrlv_calc_minutes(p_unit, p_start, p_end, p_half, p_start_time, p_end_time);

  if p_check_backdate and v_type.max_backdate_days is not null and p_start < v_today - v_type.max_backdate_days then
    raise exception 'ใบ%ยื่นย้อนหลังได้ไม่เกิน % วัน (ถ้าเลยกำหนด กรุณาติดต่อฝ่าย HR ให้บันทึกแทน)', v_type.name_th, v_type.max_backdate_days
      using errcode = 'check_violation';
  end if;

  -- ซ้อนทับใบเดิมของคนเดียวกันที่ยังไม่ถูกปฏิเสธ/ยกเลิก
  v_range := private.hrlv_range(p_unit, p_start, p_end, p_half, p_start_time, p_end_time);
  select * into v_overlap
  from public.hrlv_requests r
  where r.employee_id = p_employee.id and r.is_test = p_employee.is_test and r.status not in ('rejected', 'cancelled')
    and private.hrlv_range(r.unit, r.start_date, r.end_date, r.half, r.start_time, r.end_time) && v_range
  order by r.created_at
  limit 1;
  if v_overlap.id is not null then
    -- ไม่แสดงเลขที่เอกสาร: บอกประเภทลาและช่วงวันที่ของใบเดิมแทน (วว/ดด/ปปปป พ.ศ. แบบเดียวกับแจ้งเตือน)
    select lt.name_th into v_overlap_type from public.hrlv_leave_types lt where lt.id = v_overlap.leave_type_id and lt.is_test = v_overlap.is_test;
    raise exception 'ช่วงเวลานี้ซ้อนทับกับใบ% ช่วง % ที่ยังไม่ถูกยกเลิกหรือไม่อนุมัติ',
      coalesce(v_overlap_type, 'ลา'),
      private.hrlv_period_text(v_overlap.unit, v_overlap.start_date, v_overlap.end_date, v_overlap.half, v_overlap.start_time, v_overlap.end_time)
      using errcode = 'check_violation';
  end if;

  -- สิทธิ์ต่อปีปฏิทิน (เฉพาะลา+) ใช้อายุงาน ณ วันแรกที่ลา
  v_year := extract(year from p_start)::integer;
  v_quota := private.hrlv_quota_check(p_employee, v_type, v_year, p_start, v_minutes, null);

  return jsonb_build_object(
    'total_minutes', v_minutes,
    'leave_type', jsonb_build_object('id', v_type.id, 'name_th', v_type.name_th, 'pay_group', v_type.pay_group),
    'pay_group', v_type.pay_group,
    'employment_type', v_prof.employment_type,
    'service_start_date', v_prof.start_date,
    'year', v_year,
    'limited', (v_quota ->> 'entitlement_minutes') is not null,
    'entitlement_source', v_quota ->> 'source',
    'entitlement_minutes', (v_quota ->> 'entitlement_minutes')::integer,
    'used_minutes', (v_quota ->> 'used_minutes')::integer,
    'pending_minutes', (v_quota ->> 'pending_minutes')::integer,
    'remaining_minutes', (v_quota ->> 'remaining_minutes')::integer,
    'over_quota', (v_quota ->> 'over_quota')::boolean,
    'attach_hint', v_type.attach_hint_days is not null and v_minutes >= v_type.attach_hint_days * 480,
    'attach_hint_days', v_type.attach_hint_days
  );
end;
$$;
revoke all on function private.hrlv_notify_on_event() from public, anon, authenticated;
revoke all on function private.hrlv_prepare(public.employees, bigint, text, date, date, text, time, time, boolean) from public, anon, authenticated;
