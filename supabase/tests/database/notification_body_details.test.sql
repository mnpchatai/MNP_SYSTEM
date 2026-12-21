-- ทดสอบ 20270228010000_notification_body_details.sql: เนื้อหา (body) แจ้งเตือนใบคำร้อง/MT และ NCR ครบหลายบรรทัด
--   1) สิทธิ์: ฟังก์ชันช่วยและ trigger function เรียกจาก anon/authenticated ไม่ได้
--   2) ใบคำร้อง: ผู้อนุมัติขั้นปัจจุบัน (ผ่าน private.notify_approval_step จริง) · เปลี่ยนสถานะพร้อมเหตุผลและชื่อผู้กด
--      (บรรทัดแรกยังเป็น "<เลขที่> เปลี่ยนเป็น <สถานะ>" ที่ notify-email อ่าน) · ข้อความพิเศษของ body เดิมไม่หาย
--   3) NCR: บรรทัดปัญหา/แผนก/ผู้ออก/สถานะ + เหตุผลจากประวัติ
--   4) ไม่แตะ: reminder/escalation · ระบบสำนักงาน · Gantt · body หลายบรรทัดอยู่แล้ว · action_url NCR ที่ไม่ใช่ uuid ไม่ทำให้ insert ล้ม
begin;

create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. สิทธิ์ ------------------------------------------------------------------------
select ok(
  not has_function_privilege('authenticated', 'private.notifications_enrich_body()', 'execute')
  and not has_function_privilege('anon', 'private.notifications_enrich_body()', 'execute')
  and not has_function_privilege('authenticated', 'private.request_notification_body(uuid, uuid, text, text)', 'execute')
  and not has_function_privilege('anon', 'private.request_notification_body(uuid, uuid, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'private.ncr_notification_body(text, text)', 'execute')
  and not has_function_privilege('anon', 'private.ncr_notification_body(text, text)', 'execute')
  and not has_function_privilege('authenticated', 'private.notification_person(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.notification_clip(text, integer)', 'execute'),
  'the body helpers and the trigger function are not executable by anon/authenticated'
);
select ok(
  (select p.prosecdef and p.proconfig @> array['search_path=""']
   from pg_proc p where p.oid = 'private.notifications_enrich_body()'::regprocedure),
  'the trigger function is security definer with a fixed search_path'
);
select is(
  (select count(*)::int from pg_trigger where tgrelid = 'public.notifications'::regclass and tgname = 'notifications_enrich_body' and not tgisinternal),
  1,
  'the enrich trigger exists on notifications'
);

-- 2. ใบคำร้อง (ตัวอย่างจาก seed: ผู้ยื่น = สายฝน พนักงาน, ขั้น 1 = สมชาย หัวหน้างาน, สถานะ pending_approval)
create temp table target as
  select r.id, r.request_no, r.title, t.name_th as type_name, d.name_th as dept_name
  from public.requests r
  join public.request_types t on t.id = r.request_type_id
  join public.departments d on d.id = r.department_id
  where r.id = '60000000-0000-0000-0000-000000000002';

delete from public.notifications where request_id = (select id from target);

-- 2.1 ผู้อนุมัติขั้นปัจจุบัน: ใช้ฟังก์ชันจริงที่ RPC เรียก
select private.notify_approval_step(
  (select id from public.approval_steps where request_id = (select id from target) and step_order = 1),
  (select request_no || ' · ' || 'หัวหน้าแผนก' from target)
);
select is(
  (select split_part(body, E'\n', 1) from public.notifications where request_id = (select id from target)),
  (select request_no || ' · ' || title from target),
  'approver notification: line 1 is the document number and the subject'
);
select is(
  (select title from public.notifications where request_id = (select id from target)),
  'มีคำร้องรออนุมัติ',
  'the title is unchanged'
);
select ok(
  (select body from public.notifications where request_id = (select id from target))
    like '%' || E'\n' || 'ผู้ยื่น: สายฝน พนักงาน (' || (select dept_name from target) || ')%',
  'approver notification: names the requester and the department'
);
select ok(
  (select body from public.notifications where request_id = (select id from target))
    like '%' || E'\n' || 'ประเภท: ' || (select type_name from target) || ' · ขั้น: หัวหน้าแผนก' || E'\n' || '%',
  'approver notification: names the request type and the current step'
);
select ok(
  (select body from public.notifications where request_id = (select id from target)) like '%รายละเอียด: ต้องการสิทธิ์อ่าน dashboard%',
  'approver notification: carries the description'
);
select ok(
  (select body from public.notifications where request_id = (select id from target)) like '%' || E'\n' || 'สิ่งที่ต้องทำ: พิจารณาอนุมัติ',
  'approver notification: tells the approver what to do'
);
select is(
  (select count(*)::int from regexp_matches((select body from public.notifications where request_id = (select id from target)), 'หัวหน้าแผนก', 'g')),
  1,
  'the step name appears once (the old "number · step" line is not repeated)'
);

-- 2.2 เปลี่ยนสถานะ + เหตุผล + ชื่อผู้กด
delete from public.notifications where request_id = (select id from target);
select private.set_status_note('ข้อมูลงบประมาณยังไม่ครบ');
update public.requests set status = 'rejected', last_changed_by = '50000000-0000-0000-0000-000000000002'
where id = (select id from target);
select is(
  (select split_part(body, E'\n', 1) from public.notifications where request_id = (select id from target)),
  (select request_no || ' เปลี่ยนเป็น ไม่อนุมัติ' from target),
  'status change: line 1 keeps the "<number> เปลี่ยนเป็น <status>" form that notify-email reads'
);
select ok(
  (select body from public.notifications where request_id = (select id from target)) like '%' || E'\n' || 'เรื่อง: ' || (select title from target) || '%',
  'status change: has the subject line'
);
select ok(
  (select body from public.notifications where request_id = (select id from target)) like '%' || E'\n' || 'โดย: สมชาย หัวหน้างาน' || E'\n' || '%',
  'status change: names who pressed the button'
);
select ok(
  (select body from public.notifications where request_id = (select id from target)) like '%' || E'\n' || 'เหตุผล: ข้อมูลงบประมาณยังไม่ครบ',
  'status change: carries the reason the approver typed'
);
select ok(
  (select body from public.notifications where request_id = (select id from target)) not like '%สิ่งที่ต้องทำ%',
  'a rejection asks the requester to do nothing'
);

-- 2.3 ผู้ยื่นต้องส่งข้อมูลเพิ่ม
delete from public.notifications where request_id = (select id from target);
update public.requests set status = 'more_info', last_changed_by = '50000000-0000-0000-0000-000000000002'
where id = (select id from target);
select ok(
  (select body from public.notifications where request_id = (select id from target)) like '%' || E'\n' || 'สิ่งที่ต้องทำ: ส่งข้อมูลเพิ่มเติม',
  'more_info: the requester is told to send more information'
);
select ok(
  (select body from public.notifications where request_id = (select id from target)) not like '%เหตุผล:%',
  'a status change without a note has no reason line'
);

-- 2.4 ข้อความพิเศษของ body เดิมไม่หาย
delete from public.notifications where request_id = (select id from target);
insert into public.notifications (recipient_id, request_id, title, body, action_url)
select '50000000-0000-0000-0000-000000000002', id, 'ผู้แจ้งแก้ไขรายละเอียดใบ x', request_no || ' · ' || title || ' · แก้ไขหลังที่ท่านอนุมัติแล้ว', '/requests/' || id::text
from target;
select is(
  (select split_part(body, E'\n', 1) from public.notifications where request_id = (select id from target)),
  (select request_no || ' · ' || title from target),
  'extra text: line 1 is not polluted by the extra text'
);
select ok(
  (select body from public.notifications where request_id = (select id from target)) like '%' || E'\n' || 'หมายเหตุ: แก้ไขหลังที่ท่านอนุมัติแล้ว' || E'\n' || '%',
  'extra text: the special remark of the original body is kept as its own line'
);

delete from public.notifications where request_id = (select id from target);
insert into public.notifications (recipient_id, request_id, title, body, action_url)
select '50000000-0000-0000-0000-000000000003', id, 'เลื่อนกำหนดเสร็จงานซ่อม', request_no || ' · กำหนดเสร็จเดิม 01/01/2027 เป็น 05/01/2027 · รอชิ้นส่วน', '/requests/' || id::text
from target;
select ok(
  (select body from public.notifications where request_id = (select id from target)) like '%' || E'\n' || 'รายละเอียด: กำหนดเสร็จเดิม 01/01/2027 เป็น 05/01/2027 · รอชิ้นส่วน' || E'\n' || '%',
  'extra text: reschedule dates survive'
);

-- 2.5 ความยาว: ข้อความยาวถูกตัดเป็นช่องละไม่เกิน 200/300 และรวมไม่เกิน 1500
delete from public.notifications where request_id = (select id from target);
update public.requests set description = repeat('ก', 4000) where id = (select id from target);
select private.set_status_note(repeat('ข', 900));
update public.requests set status = 'cancelled', last_changed_by = '50000000-0000-0000-0000-000000000003' where id = (select id from target);
select ok(
  (select char_length(body) <= 1500 and body like '%เหตุผล: ' || repeat('ข', 299) || '…'
   from public.notifications where request_id = (select id from target)),
  'long reason is clipped to 300 characters and the body stays within 1500 characters'
);
insert into public.notifications (recipient_id, request_id, title, body, action_url)
select '50000000-0000-0000-0000-000000000002', id, 'ได้รับสำเนาคำร้อง', request_no || ' · ' || title, '/requests/' || id::text
from target;
select ok(
  (select char_length(body) <= 1500 and body like '%' || E'\n' || 'รายละเอียด: ' || repeat('ก', 199) || '…'
   from public.notifications where request_id = (select id from target) and recipient_id = '50000000-0000-0000-0000-000000000002'),
  'a long description is clipped to 200 characters'
);
select ok(
  (select body from public.notifications where request_id = (select id from target) and title <> 'ได้รับสำเนาคำร้อง') not like '%ผู้ยื่น:%'
  and (select body from public.notifications where request_id = (select id from target) and title <> 'ได้รับสำเนาคำร้อง') not like '%รายละเอียด:%',
  'the requester is not shown their own name and description again'
);

-- 3. NCR -----------------------------------------------------------------------------
insert into public.ncr_reports (id, ncr_no, reporter_id, reporter_department_id, issue_date, product_name, qty_total, qty_defect,
                                unit, source, defect_type_id, description, lot_no) values
  ('77000000-0000-0000-0000-000000000001', 'NBD-1/26', '50000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000007',
   current_date, 'NBD สินค้าทดสอบ', 100, 5.5, 'ชิ้น', 'in_process',
   (select id from public.ncr_defect_types where code = 'DIM'), E'รูในใหญ่เกินสเปค\nวัดได้ 11.2mm', 'LOT-9');
insert into public.ncr_responsibilities (ncr_id, department_id, share) values
  ('77000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', 1);

select private.ncr_notify('77000000-0000-0000-0000-000000000001', 'reporter', 'NCR ใหม่ รอพิจารณา', null);
select is(
  (select count(*)::int from public.notifications where action_url = '/ncr/77000000-0000-0000-0000-000000000001'),
  1,
  'the NCR notification was created'
);
select is(
  (select title from public.notifications where action_url = '/ncr/77000000-0000-0000-0000-000000000001'),
  'NCR ใหม่ รอพิจารณา',
  'the NCR title is unchanged'
);
select is(
  (select split_part(body, E'\n', 1) from public.notifications where action_url = '/ncr/77000000-0000-0000-0000-000000000001'),
  'NBD-1/26 · NBD สินค้าทดสอบ',
  'NCR: line 1 stays "<ncr no> · <product>"'
);
select ok(
  (select body from public.notifications where action_url = '/ncr/77000000-0000-0000-0000-000000000001')
    like '%' || E'\n' || 'ปัญหา: ' || (select name_th from public.ncr_defect_types where code = 'DIM') || ' · รูในใหญ่เกินสเปค วัดได้ 11.2mm' || E'\n' || '%',
  'NCR: has the problem line (defect type and the description on one line)'
);
select ok(
  (select body from public.notifications where action_url = '/ncr/77000000-0000-0000-0000-000000000001')
    like '%' || E'\n' || 'จำนวนที่พบ: 5.5 ชิ้น จากทั้งหมด 100 · ล็อต: LOT-9' || E'\n' || '%',
  'NCR: has the quantity and lot line'
);
select ok(
  (select body from public.notifications where action_url = '/ncr/77000000-0000-0000-0000-000000000001')
    like '%' || E'\n' || 'แผนกที่รับผิดชอบ: ' || (select name_th from public.departments where id = '10000000-0000-0000-0000-000000000002') || E'\n' || '%',
  'NCR: names the responsible department'
);
select ok(
  (select body from public.notifications where action_url = '/ncr/77000000-0000-0000-0000-000000000001')
    like '%' || E'\n' || 'ออกโดย: สายฝน พนักงาน (' || (select name_th from public.departments where id = '10000000-0000-0000-0000-000000000007') || ')' || E'\n' || '%',
  'NCR: names the issuer and the department'
);
select ok(
  (select body from public.notifications where action_url = '/ncr/77000000-0000-0000-0000-000000000001') like '%' || E'\n' || 'สถานะ: รอผู้จัดการโรงงานพิจารณา',
  'NCR: shows the Thai status'
);

-- ยกเลิกพร้อมเหตุผล: ประวัติที่ ncr_log เขียนก่อนแจ้งเตือน
delete from public.notifications where action_url = '/ncr/77000000-0000-0000-0000-000000000001';
select private.ncr_log('77000000-0000-0000-0000-000000000001', 'awaiting_disposition', 'cancelled', 'cancel', 'ลูกค้ายกเลิกคำสั่งซื้อ', '50000000-0000-0000-0000-000000000002');
update public.ncr_reports set status = 'cancelled', cancelled_by = '50000000-0000-0000-0000-000000000002', cancelled_at = now(), cancel_reason = 'ลูกค้ายกเลิกคำสั่งซื้อ'
where id = '77000000-0000-0000-0000-000000000001';
select private.ncr_notify('77000000-0000-0000-0000-000000000001', 'reporter', 'NCR ถูกยกเลิก', null);
select ok(
  (select body from public.notifications where action_url = '/ncr/77000000-0000-0000-0000-000000000001')
    like '%' || E'\n' || 'สถานะ: ยกเลิก' || E'\n' || 'โดย: สมชาย หัวหน้างาน' || E'\n' || 'เหตุผล: ลูกค้ายกเลิกคำสั่งซื้อ',
  'NCR cancel: status, who did it and the reason'
);

-- 3.1 ป้ายของข้อความจากประวัติขึ้นกับ action: ออกใบไม่มีบรรทัด "โดย" (ซ้ำกับ ออกโดย) · assign_responder ไม่แสดง note
--     · answer_info = คำตอบ · dispose = ความเห็น · ขอข้อมูลเพิ่ม = เหตุผล · action อื่น = หมายเหตุ
update public.ncr_reports set status = 'awaiting_disposition', cancelled_by = null, cancelled_at = null, cancel_reason = null
where id = '77000000-0000-0000-0000-000000000001';

select private.ncr_log('77000000-0000-0000-0000-000000000001', null, 'awaiting_disposition', 'issue', null, '50000000-0000-0000-0000-000000000003');
-- เรียกฟังก์ชันสร้างเนื้อหาตรง ๆ (ไม่ต้องมีผู้รับในข้อมูลทดสอบ) เพื่อตรวจรูปแบบ
select ok(
  private.ncr_notification_body('/ncr/77000000-0000-0000-0000-000000000001', 'NBD-1/26 · NBD สินค้าทดสอบ') not like '%' || E'\n' || 'โดย:%'
  and private.ncr_notification_body('/ncr/77000000-0000-0000-0000-000000000001', 'NBD-1/26 · NBD สินค้าทดสอบ') like '%' || E'\n' || 'ออกโดย: สายฝน พนักงาน%',
  'NCR issue: the body has "ออกโดย" but no "โดย" line'
);

select private.ncr_log('77000000-0000-0000-0000-000000000001', 'awaiting_response', 'awaiting_response', 'assign_responder', 'PRD: สมชาย หัวหน้างาน', '50000000-0000-0000-0000-000000000002');
select ok(
  private.ncr_notification_body('/ncr/77000000-0000-0000-0000-000000000001', 'NBD-1/26 · NBD สินค้าทดสอบ') like '%' || E'\n' || 'โดย: สมชาย หัวหน้างาน'
  and private.ncr_notification_body('/ncr/77000000-0000-0000-0000-000000000001', 'NBD-1/26 · NBD สินค้าทดสอบ') not like '%PRD: สมชาย%'
  and private.ncr_notification_body('/ncr/77000000-0000-0000-0000-000000000001', 'NBD-1/26 · NBD สินค้าทดสอบ') not like '%เหตุผล:%'
  and private.ncr_notification_body('/ncr/77000000-0000-0000-0000-000000000001', 'NBD-1/26 · NBD สินค้าทดสอบ') not like '%หมายเหตุ:%',
  'NCR assign_responder: shows who did it but no note line'
);

select private.ncr_log('77000000-0000-0000-0000-000000000001', 'awaiting_disposition', 'awaiting_response', 'dispose', 'ให้แก้ไขภายในสัปดาห์นี้', '50000000-0000-0000-0000-000000000002');
select ok(
  private.ncr_notification_body('/ncr/77000000-0000-0000-0000-000000000001', 'NBD-1/26 · NBD สินค้าทดสอบ') like '%' || E'\n' || 'ความเห็น: ให้แก้ไขภายในสัปดาห์นี้',
  'NCR dispose: the note is labelled ความเห็น'
);

select private.ncr_log('77000000-0000-0000-0000-000000000001', 'awaiting_signoff', 'awaiting_info', 'request_info', 'ขอรูปถ่ายหน้างาน', '50000000-0000-0000-0000-000000000002');
select ok(
  private.ncr_notification_body('/ncr/77000000-0000-0000-0000-000000000001', 'NBD-1/26 · NBD สินค้าทดสอบ') like '%' || E'\n' || 'เหตุผล: ขอรูปถ่ายหน้างาน',
  'NCR request_info: the note is labelled เหตุผล'
);

select private.ncr_log('77000000-0000-0000-0000-000000000001', 'awaiting_info', 'awaiting_signoff', 'answer_info', 'แนบรูปแล้ว', '50000000-0000-0000-0000-000000000003');
select ok(
  private.ncr_notification_body('/ncr/77000000-0000-0000-0000-000000000001', 'NBD-1/26 · NBD สินค้าทดสอบ') like '%' || E'\n' || 'คำตอบ: แนบรูปแล้ว',
  'NCR answer_info: the note is labelled คำตอบ'
);

select private.ncr_log('77000000-0000-0000-0000-000000000001', 'awaiting_signoff', 'awaiting_signoff', 'edit_section2', 'แก้ตัวเลขผิด', '50000000-0000-0000-0000-000000000003');
select ok(
  private.ncr_notification_body('/ncr/77000000-0000-0000-0000-000000000001', 'NBD-1/26 · NBD สินค้าทดสอบ') like '%' || E'\n' || 'เหตุผล: แก้ตัวเลขผิด',
  'NCR edit_*: the note is labelled เหตุผล'
);

-- ncr_edit_after บันทึก signoff_reset (note ว่าง) ตามหลัง edit_section<N> ก่อนแจ้งเตือน: เหตุผลการแก้ไขต้องยังอยู่
select private.ncr_log('77000000-0000-0000-0000-000000000001', 'awaiting_signoff', 'awaiting_signoff', 'signoff_reset', null, '50000000-0000-0000-0000-000000000003');
select ok(
  private.ncr_notification_body('/ncr/77000000-0000-0000-0000-000000000001', 'NBD-1/26 · NBD สินค้าทดสอบ') like '%' || E'\n' || 'เหตุผล: แก้ตัวเลขผิด',
  'NCR edit then signoff_reset: the edit reason still shows'
);

select private.ncr_log('77000000-0000-0000-0000-000000000001', 'awaiting_signoff', 'awaiting_signoff', 'something_else', 'ข้อความอื่น', '50000000-0000-0000-0000-000000000003');
select ok(
  private.ncr_notification_body('/ncr/77000000-0000-0000-0000-000000000001', 'NBD-1/26 · NBD สินค้าทดสอบ') like '%' || E'\n' || 'หมายเหตุ: ข้อความอื่น',
  'NCR other actions: the note is labelled หมายเหตุ'
);

-- 4. ไม่แตะ / ไม่ล้ม ------------------------------------------------------------------
-- 4.1 สรุปงานค้าง/ทวงงาน (kind reminder/escalation) แม้ผูก request_id
delete from public.notifications where request_id = (select id from target);
insert into public.notifications (recipient_id, request_id, title, body, action_url, kind, digest)
select '50000000-0000-0000-0000-000000000002', id, 'รายการงานค้าง', 'สรุป 1 รายการ', '/', 'reminder',
       jsonb_build_array(jsonb_build_object('item_type', 'request', 'item_id', id))
from target;
select is(
  (select body from public.notifications where request_id = (select id from target) and kind = 'reminder'),
  'สรุป 1 รายการ',
  'reminder rows keep their body'
);
insert into public.notifications (recipient_id, request_id, title, body, action_url, kind, digest)
select '50000000-0000-0000-0000-000000000002', id, 'ทวงงาน', 'ค้างเกินกำหนด', '/', 'escalation',
       jsonb_build_array(jsonb_build_object('item_type', 'request', 'item_id', id))
from target;
select is(
  (select body from public.notifications where request_id = (select id from target) and kind = 'escalation'),
  'ค้างเกินกำหนด',
  'escalation rows keep their body'
);

-- 4.2 ระบบสำนักงาน / Gantt / แจ้งเตือนทั่วไป
insert into public.notifications (id, recipient_id, title, body, action_url) values
  ('77000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-000000000002', 'งาน IT', 'ทดสอบ · แผนก · งานออกแบบ', '/office/work-order/x'),
  ('77000000-0000-0000-0000-0000000000a2', '50000000-0000-0000-0000-000000000002', 'Gantt', 'แผนผลิตเปลี่ยน', '/pp/gantt/x'),
  ('77000000-0000-0000-0000-0000000000a3', '50000000-0000-0000-0000-000000000002', 'ทั่วไป', 'ไม่มีลิงก์', null);
select is(
  (select string_agg(body, '|' order by id) from public.notifications where id::text like '77000000-0000-0000-0000-0000000000a%'),
  'ทดสอบ · แผนก · งานออกแบบ|แผนผลิตเปลี่ยน|ไม่มีลิงก์',
  'office, gantt and linkless rows keep their body'
);

-- 4.3 body ที่เป็นหลายบรรทัดอยู่แล้วไม่ถูกเติมซ้ำ
insert into public.notifications (id, recipient_id, request_id, title, body, action_url)
select '77000000-0000-0000-0000-0000000000b1', '50000000-0000-0000-0000-000000000002', id, 'มีคำร้องรออนุมัติ', E'บรรทัด 1\nบรรทัด 2', '/requests/' || id::text
from target;
select is(
  (select body from public.notifications where id = '77000000-0000-0000-0000-0000000000b1'),
  E'บรรทัด 1\nบรรทัด 2',
  'a body that is already multi-line is left alone'
);

-- 4.4 action_url ของ NCR ที่ไม่ใช่ uuid / ไม่มีใบ ไม่ทำให้ insert ล้ม
select lives_ok(
  $$ insert into public.notifications (id, recipient_id, title, body, action_url) values
     ('77000000-0000-0000-0000-0000000000c1', '50000000-0000-0000-0000-000000000002', 'NCR x', 'NCR-1 · สินค้า', '/ncr/not-a-uuid'),
     ('77000000-0000-0000-0000-0000000000c2', '50000000-0000-0000-0000-000000000002', 'NCR x', 'NCR-2 · สินค้า', '/ncr/77000000-0000-0000-0000-0000000000ff'),
     ('77000000-0000-0000-0000-0000000000c3', '50000000-0000-0000-0000-000000000002', 'NCR x', 'NCR-3 · สินค้า', '/ncr/') $$,
  'a bad or unknown NCR link does not fail the insert'
);
select is(
  (select string_agg(body, '|' order by id) from public.notifications where id::text like '77000000-0000-0000-0000-0000000000c%'),
  'NCR-1 · สินค้า|NCR-2 · สินค้า|NCR-3 · สินค้า',
  'and those rows keep their original body'
);

-- 4.5 enrichment พังต้องไม่ทำให้ insert ล้ม (ทำให้ฟังก์ชันช่วยล้มจริงแล้วดูว่าแถวยังเข้า)
create or replace function private.notification_clip(p_text text, p_max integer default 200)
returns text language plpgsql as $$ begin raise exception 'boom'; end $$;
select lives_ok(
  $$ insert into public.notifications (id, recipient_id, request_id, title, body, action_url)
     select '77000000-0000-0000-0000-0000000000d1', '50000000-0000-0000-0000-000000000002', id, 'มีคำร้องรออนุมัติ', request_no || ' · ' || title, '/requests/' || id::text
     from public.requests where id = '60000000-0000-0000-0000-000000000002' $$,
  'a failing enrichment never fails the notification insert'
);
select is(
  (select body from public.notifications where id = '77000000-0000-0000-0000-0000000000d1'),
  (select request_no || ' · ' || title from public.requests where id = '60000000-0000-0000-0000-000000000002'),
  'and the original body is kept'
);

select * from finish();
rollback;
