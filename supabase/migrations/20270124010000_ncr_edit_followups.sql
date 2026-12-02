-- NCR: แก้ผลข้างเคียงสองจุดที่พบหลัง migration 20270123010000_ncr_section_edits.sql (สองจุดนี้ไม่เกี่ยวข้องกัน แต่แก้ในไฟล์เดียว)
--
-- 1) public.app_ncr_answer_info(uuid, text) — แจ้งเตือนหลังแผนกให้ข้อมูลเพิ่มเติมตามผู้ลงนามคนถัดไปจริง
--    เดิม แจ้งเตือนกลุ่มของ ncr_info_requests.step (ขั้นที่ขอข้อมูล) เสมอ แต่ถ้าระหว่าง awaiting_info มีการแก้ส่วนที่ 3
--    (app_ncr_edit_response) ลายเซ็นทุกขั้นถูกล้าง ผู้ลงนามคนถัดไปจึงเป็น ผจก.แผนก QA ไม่ใช่ขั้นที่ขอข้อมูล
--    ตอนนี้: คำนวณผู้ลงนามคนถัดไปจากคอลัมน์ signoff_*_at (เหมือนที่หน้าเว็บและ pending_work_items ใช้)
--      signoff_qa_at ว่าง -> qa_managers · ไม่ว่างแต่ signoff_factory_at ว่าง -> factory · นอกนั้น -> general_manager
--    แจ้งผู้ลงนามคนถัดไปด้วยข้อความเดิม 'NCR ได้รับข้อมูลเพิ่มเติมแล้ว รอลงนามต่อ'
--    ถ้ากลุ่มของขั้นที่ขอข้อมูลต่างจากผู้ลงนามคนถัดไป (= ลายเซ็นถูกล้างไประหว่างรอข้อมูล) แจ้งกลุ่มของขั้นที่ขอข้อมูลอีกข้อความหนึ่ง
--    ว่าลายเซ็นถูกล้างและเริ่มลงนามใหม่ที่ ผจก.แผนก QA · กรณีไม่มีลายเซ็นถูกล้าง ผลเหมือนเดิมทุกอย่าง (แจ้งเตือนเดียวกลุ่มเดียวกัน)
--    ส่วนอื่นของฟังก์ชัน (ด่าน lab-only, สิทธิ์ผู้ตอบ, สถานะ, ความยาวคำตอบ, การเขียน, ประวัติ) เหมือนนิยามเดิมทุกบรรทัด
--
-- 2) public.app_ncr_edit_followup(uuid, timestamptz, text, text) — บังคับบันทึกการติดตามเฉพาะใบที่ QA ส่งกลับ
--    เดิม ทุกใบที่สถานะ awaiting_response ต้องมีบันทึกอย่างน้อย 3 ตัวอักษร (NCR_RETURN_NOTE_REQUIRED) แต่ใบที่รอแผนกตอบเพราะ
--    ผจก.โรงงานเปลี่ยนแผนกหลังแผนกตอบ (ประวัติ action edit_reopen_response) ไม่ใช่ใบที่ QA ส่งกลับ จึงไม่ควรบังคับ
--    ตอนนี้: ดูแถวล่าสุดใน ncr_status_history ของ action followup_return / edit_reopen_response (เรียงตาม id)
--      ล่าสุดเป็น edit_reopen_response -> ไม่บังคับ · นอกนั้น (followup_return หรือไม่พบทั้งสองแบบ) -> บังคับเหมือนเดิม
--    นิยามเริ่มจาก 20270123010000_ncr_section_edits.sql ทุกบรรทัด เปลี่ยนเฉพาะเงื่อนไข NCR_RETURN_NOTE_REQUIRED
--
-- ทั้งสองฟังก์ชันเริ่มด้วย perform private.lab_only_block(); เหมือนนิยามเดิม (ตามกติกาของ 20261019005000_lab_only_accounts.sql)
-- search_path ว่างเหมือนเดิม และ revoke/grant ถูกระบุซ้ำเท่ากับของเดิม (ไม่เปิดสิทธิ์เพิ่ม · anon ไม่มีสิทธิ์)
-- นิยามฐานของ app_ncr_answer_info คือ 20261020010000_ncr_responder_designation.sql (ฉบับล่าสุด ไม่มี migration ใดแก้ต่อ)
-- ไม่มีข้อมูลเดิมถูกแก้ ไม่มีการเปลี่ยนโครงสร้างตาราง
--
-- ลำดับ deploy: migration นี้เปลี่ยนเฉพาะข้อความ/ผู้รับแจ้งเตือน และผ่อนกฎบังคับบันทึก (ฐานข้อมูลเก่าเข้มกว่า) จึงไม่ต้องรอ client
--   และ client รุ่นนี้ทำงานกับฐานข้อมูลเดิมได้ (ฐานข้อมูลเก่าจะปฏิเสธใบที่ ผจก.โรงงานเปลี่ยนแผนกถ้าบันทึกว่าง แสดงข้อความ
--   NCR_RETURN_NOTE_REQUIRED ตามปกติ) · ก่อน apply ให้เทียบ md5(pg_get_functiondef(oid)) ของทั้งสองฟังก์ชันบนฐานจริงกับนิยามฐานข้างบน
-- Rollback: create or replace app_ncr_answer_info กลับเป็นนิยามจาก 20261020010000_ncr_responder_designation.sql และ
--   app_ncr_edit_followup กลับเป็นนิยามจาก 20270123010000_ncr_section_edits.sql (ไม่มีข้อมูลที่ต้องย้อน)

-- 0. ตรวจฐานที่ migration นี้ต่อยอด ---------------------------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.app_ncr_answer_info(uuid,text)') is null or to_regprocedure('public.app_ncr_edit_followup(uuid,timestamptz,text,text)') is null then
    raise exception 'ไม่พบ app_ncr_answer_info / app_ncr_edit_followup (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if to_regprocedure('private.lab_only_block()') is null or to_regprocedure('private.ncr_can_respond(uuid,public.employees)') is null
     or to_regprocedure('private.ncr_edit_lock(uuid)') is null or to_regprocedure('private.ncr_edit_precheck(public.ncr_reports,timestamptz,text)') is null then
    raise exception 'ไม่พบตัวช่วยของ NCR (lab_only_block / ncr_can_respond / ncr_edit_lock / ncr_edit_precheck)';
  end if;
end;
$$;

-- 1. ให้ข้อมูลเพิ่มเติมที่ผู้ลงนามขอ — แจ้งเตือนผู้ลงนามคนถัดไปตามคอลัมน์ signoff_*_at
-- (คัดจากนิยามล่าสุดใน 20261020010000_ncr_responder_designation.sql เปลี่ยนเฉพาะการแจ้งเตือนท้ายฟังก์ชัน)
create or replace function public.app_ncr_answer_info(p_ncr_id uuid, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_employee public.employees%rowtype;
  v_ncr public.ncr_reports%rowtype;
  v_request public.ncr_info_requests%rowtype;
  v_asked_audience text;
  v_next_audience text;
begin
  perform private.lab_only_block();
  v_employee := private.ncr_current_employee();

  select * into v_ncr from public.ncr_reports where id = p_ncr_id for update;
  if v_ncr.id is null then
    raise exception 'NCR_NOT_FOUND';
  end if;
  if not private.ncr_can_respond(v_ncr.id, v_employee) then
    raise exception 'NOT_AUTHORIZED';
  end if;
  if v_ncr.status <> 'awaiting_info' then
    raise exception 'INVALID_TRANSITION';
  end if;

  select * into v_request
  from public.ncr_info_requests
  where ncr_id = v_ncr.id and answered_at is null
  for update;
  if v_request.id is null then
    raise exception 'INVALID_TRANSITION';
  end if;
  if char_length(trim(coalesce(p_note, ''))) not between 5 and 5000 then
    raise exception 'INVALID_INFO_ANSWER';
  end if;

  update public.ncr_info_requests
  set answer_note = trim(p_note), answered_by = v_employee.id, answered_at = now()
  where id = v_request.id;
  update public.ncr_reports set status = 'awaiting_signoff' where id = v_ncr.id;

  perform private.ncr_log(v_ncr.id, v_ncr.status, 'awaiting_signoff', 'answer_info', p_note, v_employee.id);

  -- ผู้ลงนามคนถัดไปคำนวณจากคอลัมน์ลายเซ็น (ถ้าลายเซ็นถูกล้างจากการแก้ส่วนที่ 3 ระหว่างรอข้อมูล เริ่มที่ ผจก.แผนก QA)
  -- กลุ่มของขั้นที่ขอข้อมูลต่างจากผู้ลงนามคนถัดไป = ลายเซ็นถูกล้าง จึงแจ้งกลุ่มนั้นด้วยอีกข้อความหนึ่ง
  v_asked_audience := case v_request.step when 'qa' then 'qa_managers' when 'factory' then 'factory' else 'general_manager' end;
  v_next_audience := case
    when v_ncr.signoff_qa_at is null then 'qa_managers'
    when v_ncr.signoff_factory_at is null then 'factory'
    else 'general_manager'
  end;
  perform private.ncr_notify(v_ncr.id, v_next_audience, 'NCR ได้รับข้อมูลเพิ่มเติมแล้ว รอลงนามต่อ', v_employee.id);
  if v_asked_audience <> v_next_audience then
    perform private.ncr_notify(
      v_ncr.id,
      v_asked_audience,
      'NCR ได้รับข้อมูลเพิ่มเติมแล้ว (ลายเซ็นถูกล้างจากการแก้ไข เริ่มลงนามใหม่ที่ ผจก.แผนก QA)',
      v_employee.id
    );
  end if;
  return v_request.id;
end;
$$;

revoke all on function public.app_ncr_answer_info(uuid, text) from public, anon;
grant execute on function public.app_ncr_answer_info(uuid, text) to authenticated;

-- 2. ส่วนที่ 4: บันทึกการติดตามของ QA — บังคับบันทึกเฉพาะใบที่ QA ส่งกลับ
-- (คัดจากนิยามใน 20270123010000_ncr_section_edits.sql เปลี่ยนเฉพาะเงื่อนไข NCR_RETURN_NOTE_REQUIRED)
create or replace function public.app_ncr_edit_followup(
  p_ncr_id uuid,
  p_expected_updated_at timestamptz,
  p_reason text,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_employee public.employees%rowtype;
  v_ncr public.ncr_reports%rowtype;
  v_reason text;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_changes integer;
  v_reset boolean;
  v_reopened_by_edit boolean;
begin
  perform private.lab_only_block();
  v_employee := private.ncr_current_employee();
  v_ncr := private.ncr_edit_lock(p_ncr_id);

  if not private.is_qa_department(v_employee.department_id) then
    raise exception 'NOT_AUTHORIZED';
  end if;
  v_reason := private.ncr_edit_precheck(v_ncr, p_expected_updated_at, p_reason);
  -- ก่อน QA ติดตามใช้ฟอร์มติดตามปกติ (ตอนรอ QA ติดตามของใบที่เคยส่งกลับ ผลรอบใหม่ยังไม่เกิด) · ระหว่างรอข้อมูลเพิ่มเติมแก้ได้เฉพาะส่วนที่ 3
  if v_ncr.followed_up_at is null or v_ncr.status in ('awaiting_followup', 'awaiting_info') then
    raise exception 'NCR_EDIT_NOT_AVAILABLE';
  end if;

  if char_length(coalesce(p_note, '')) > 2000 then
    raise exception 'INVALID_NOTE';
  end if;
  -- ใบที่ QA ส่งกลับ (รอแผนกตอบ) ต้องมีบันทึกเหตุผลที่ส่งกลับเสมอ เหมือน app_ncr_followup
  -- แต่ใบที่รอแผนกตอบเพราะ ผจก.โรงงานเปลี่ยนแผนก (แถวล่าสุดของ followup_return / edit_reopen_response เป็น edit_reopen_response) ไม่บังคับ
  select (h.action = 'edit_reopen_response') into v_reopened_by_edit
  from public.ncr_status_history h
  where h.ncr_id = v_ncr.id and h.action in ('followup_return', 'edit_reopen_response')
  order by h.id desc
  limit 1;
  if v_ncr.status = 'awaiting_response' and not coalesce(v_reopened_by_edit, false) and char_length(coalesce(v_note, '')) < 3 then
    raise exception 'NCR_RETURN_NOTE_REQUIRED';
  end if;

  v_changes := private.ncr_edit_write(v_ncr.id, 4::smallint,
    jsonb_build_object('followup_note', v_ncr.followup_note), jsonb_build_object('followup_note', v_note),
    v_reason, v_employee.id);
  if v_changes = 0 then
    raise exception 'NCR_EDIT_NO_CHANGE';
  end if;

  update public.ncr_reports set followup_note = v_note where id = v_ncr.id;

  v_reset := private.ncr_edit_after(v_ncr, 4::smallint, v_reason, v_employee.id, false);
  return jsonb_build_object('id', v_ncr.id, 'changed', v_changes, 'signoff_reset', v_reset, 'reopened', false);
end;
$$;

revoke all on function public.app_ncr_edit_followup(uuid, timestamptz, text, text) from public, anon;
grant execute on function public.app_ncr_edit_followup(uuid, timestamptz, text, text) to authenticated;
