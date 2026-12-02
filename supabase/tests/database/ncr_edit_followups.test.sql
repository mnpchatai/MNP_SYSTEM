-- ทดสอบ 20270124010000_ncr_edit_followups.sql
--   1) app_ncr_answer_info แจ้งเตือนผู้ลงนามคนถัดไปตามคอลัมน์ลายเซ็น: ไม่มีลายเซ็นถูกล้าง = แจ้งเตือนเดียวถึงขั้นที่ขอข้อมูล (เหมือนเดิม)
--      ลายเซ็นถูกล้างจากการแก้ส่วนที่ 3 ระหว่างรอข้อมูล = แจ้ง ผจก./ผช.ผจก. แผนก QA (ผู้ลงนามคนถัดไป) และแจ้งขั้นที่ขอข้อมูลอีกข้อความ
--   2) app_ncr_edit_followup บังคับบันทึกเฉพาะใบที่ QA ส่งกลับ (แถวล่าสุดของ followup_return / edit_reopen_response ใน ncr_status_history)
--   3) ปฏิเสธ: anon เรียกไม่ได้ · บัญชี lab-only ถูกด่านกัน · ผู้ที่ไม่มีสิทธิ์ถูกปฏิเสธเหมือนเดิม
begin;

create extension if not exists pgtap with schema extensions;
select plan(46);

-- 1. สิทธิ์ของฟังก์ชันที่ถูกแทนที่ ---------------------------------------------------------------
select ok(
  not has_function_privilege('anon', 'public.app_ncr_answer_info(uuid, text)', 'execute')
    and has_function_privilege('authenticated', 'public.app_ncr_answer_info(uuid, text)', 'execute')
    and not has_function_privilege('anon', 'public.app_ncr_edit_followup(uuid, timestamptz, text, text)', 'execute')
    and has_function_privilege('authenticated', 'public.app_ncr_edit_followup(uuid, timestamptz, text, text)', 'execute'),
  'the replaced functions stay executable by signed-in users only (anon cannot)'
);
select ok(
  (select bool_and(p.prosecdef and p.proconfig = array['search_path=""'] and position('perform private.lab_only_block();' in p.prosrc) > 0)
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('app_ncr_answer_info', 'app_ncr_edit_followup')),
  'both stay security definer with an empty search_path and keep the lab-only gate'
);

-- 2. ผู้ใช้ทดสอบ ------------------------------------------------------------------
-- 1 พนักงาน PK (ผู้ออกใบ) · 2 พนักงาน PK อีกคน · 3 พนักงาน RB · 4 ผจก. RB · 5 พนักงาน GR · 6 ผจก.โรงงาน
-- 7 พนักงาน QA · 8 ผจก. QA · 9 ผจก.ทั่วไป · 10 admin · 11 พนักงาน PP · 12 ผช.ผจก. QA · 13 บัญชี lab-only (MNPLAB001)
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;

insert into auth.users (id, email, raw_user_meta_data) values
  ('7e100000-0000-0000-0000-000000000001', 'ncre-pk-s1@mnp.local', '{}'::jsonb),
  ('7e100000-0000-0000-0000-000000000002', 'ncre-pk-s2@mnp.local', '{}'::jsonb),
  ('7e100000-0000-0000-0000-000000000003', 'ncre-rb-s@mnp.local', '{}'::jsonb),
  ('7e100000-0000-0000-0000-000000000004', 'ncre-rb-m@mnp.local', '{}'::jsonb),
  ('7e100000-0000-0000-0000-000000000005', 'ncre-gr-s@mnp.local', '{}'::jsonb),
  ('7e100000-0000-0000-0000-000000000006', 'ncre-fm@mnp.local', '{}'::jsonb),
  ('7e100000-0000-0000-0000-000000000007', 'ncre-qa-s@mnp.local', '{}'::jsonb),
  ('7e100000-0000-0000-0000-000000000008', 'ncre-qa-m@mnp.local', '{}'::jsonb),
  ('7e100000-0000-0000-0000-000000000009', 'ncre-gm@mnp.local', '{}'::jsonb),
  ('7e100000-0000-0000-0000-000000000010', 'ncre-admin@mnp.local', '{}'::jsonb),
  ('7e100000-0000-0000-0000-000000000011', 'ncre-pp-s@mnp.local', '{}'::jsonb),
  ('7e100000-0000-0000-0000-000000000012', 'ncre-qa-am@mnp.local', '{}'::jsonb),
  ('7e100000-0000-0000-0000-000000000013', 'mnplab001-ncre@pilot.mnp.local', '{}'::jsonb);

insert into public.employees (id, employee_no, first_name, last_name, email, department_id, role_id, auth_user_id) values
  ('7e100000-0000-0000-0000-000000000101', 'NCRE-PK-S1', 'ทดสอบ', 'ผู้ออกใบ PK', 'ncre-pk-s1@mnp.local',
   (select id from public.departments where code = 'PK'), (select id from public.roles where code = 'staff'), '7e100000-0000-0000-0000-000000000001'),
  ('7e100000-0000-0000-0000-000000000102', 'NCRE-PK-S2', 'ทดสอบ', 'พนักงาน PK อีกคน', 'ncre-pk-s2@mnp.local',
   (select id from public.departments where code = 'PK'), (select id from public.roles where code = 'staff'), '7e100000-0000-0000-0000-000000000002'),
  ('7e100000-0000-0000-0000-000000000103', 'NCRE-RB-S', 'ทดสอบ', 'พนักงาน RB', 'ncre-rb-s@mnp.local',
   (select id from public.departments where code = 'RB'), (select id from public.roles where code = 'staff'), '7e100000-0000-0000-0000-000000000003'),
  ('7e100000-0000-0000-0000-000000000104', 'NCRE-RB-M', 'ทดสอบ', 'ผจก. RB', 'ncre-rb-m@mnp.local',
   (select id from public.departments where code = 'RB'), (select id from public.roles where code = 'department_manager'), '7e100000-0000-0000-0000-000000000004'),
  ('7e100000-0000-0000-0000-000000000105', 'NCRE-GR-S', 'ทดสอบ', 'พนักงาน GR', 'ncre-gr-s@mnp.local',
   (select id from public.departments where code = 'GR'), (select id from public.roles where code = 'staff'), '7e100000-0000-0000-0000-000000000005'),
  ('7e100000-0000-0000-0000-000000000106', 'NCRE-FM', 'ทดสอบ', 'ผจก.โรงงาน', 'ncre-fm@mnp.local',
   (select id from public.departments where code = 'FT'), (select id from public.roles where code = 'factory_manager'), '7e100000-0000-0000-0000-000000000006'),
  ('7e100000-0000-0000-0000-000000000107', 'NCRE-QA-S', 'ทดสอบ', 'พนักงาน QA', 'ncre-qa-s@mnp.local',
   (select id from public.departments where code = 'QA'), (select id from public.roles where code = 'staff'), '7e100000-0000-0000-0000-000000000007'),
  ('7e100000-0000-0000-0000-000000000108', 'NCRE-QA-M', 'ทดสอบ', 'ผจก. QA', 'ncre-qa-m@mnp.local',
   (select id from public.departments where code = 'QA'), (select id from public.roles where code = 'department_manager'), '7e100000-0000-0000-0000-000000000008'),
  ('7e100000-0000-0000-0000-000000000109', 'NCRE-GM', 'ทดสอบ', 'ผจก.ทั่วไป', 'ncre-gm@mnp.local',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'general_manager'), '7e100000-0000-0000-0000-000000000009'),
  ('7e100000-0000-0000-0000-000000000110', 'NCRE-ADMIN', 'ทดสอบ', 'แอดมิน', 'ncre-admin@mnp.local',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '7e100000-0000-0000-0000-000000000010'),
  ('7e100000-0000-0000-0000-000000000111', 'NCRE-PP-S', 'ทดสอบ', 'พนักงาน PP', 'ncre-pp-s@mnp.local',
   (select id from public.departments where code = 'PP'), (select id from public.roles where code = 'staff'), '7e100000-0000-0000-0000-000000000011'),
  ('7e100000-0000-0000-0000-000000000112', 'NCRE-QA-AM', 'ทดสอบ', 'ผช.ผจก. QA', 'ncre-qa-am@mnp.local',
   (select id from public.departments where code = 'QA'), (select id from public.roles where code = 'assistant_department_manager'), '7e100000-0000-0000-0000-000000000012'),
  -- บัญชี lab-only (MNPLAB001) ที่อยู่แผนก QA เป็น ผจก. และเป็นผู้ที่แก้ได้ทุกส่วนถ้าไม่มีด่าน: ด่าน lab-only ต้องปฏิเสธก่อน
  ('7e100000-0000-0000-0000-000000000113', 'MNPLAB001', 'แล็บ', 'หนึ่ง', 'mnplab001-ncre@pilot.mnp.local',
   (select id from public.departments where code = 'QA'), (select id from public.roles where code = 'department_manager'), '7e100000-0000-0000-0000-000000000013');

-- ตัวช่วยของไฟล์ทดสอบ (security definer เพื่อให้ทดสอบ "ไม่มีสิทธิ์" ได้โดยไม่ติด RLS ตอนอ่านค่าปัจจุบันของใบ) ถูก rollback ท้ายไฟล์
-- tst_act(n) = สลับผู้ใช้ n · tst_v = เวอร์ชัน (updated_at) ปัจจุบันของใบ
create function public.tst_act(p_n integer) returns void language sql as $$
  select set_config('request.jwt.claims',
    '{"sub":"7e100000-0000-0000-0000-' || lpad(p_n::text, 12, '0') || '","role":"authenticated"}', true)
$$;
create function public.tst_v(p_ncr uuid) returns timestamptz language sql security definer set search_path = '' as $$
  select updated_at from public.ncr_reports where id = p_ncr
$$;
-- ส่วนที่ 1: ส่งค่าปัจจุบันของใบ ยกเว้นช่องที่ระบุใน p_over (ค่า null ใน jsonb = ล้างช่อง)
create function public.tst_edit3(p_ncr uuid, p_reason text, p_over jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  n public.ncr_reports%rowtype;
begin
  select * into n from public.ncr_reports where id = p_ncr;
  return public.app_ncr_edit_response(
    p_ncr, n.updated_at, p_reason,
    case when p_over ? 'causes' then array(select jsonb_array_elements_text(p_over -> 'causes')) else n.causes end,
    case when p_over ? 'root_cause' then p_over ->> 'root_cause' else n.root_cause end,
    case when p_over ? 'correction' then p_over ->> 'correction' else n.correction end,
    case when p_over ? 'prevention' then p_over ->> 'prevention' else n.prevention end,
    case when p_over ? 'correction_due' then (p_over ->> 'correction_due')::date else n.correction_due end,
    case when p_over ? 'prevention_due' then (p_over ->> 'prevention_due')::date else n.prevention_due end
  );
end;
$$;
-- พา NCR ไปถึงขั้นที่ขอ: disposition (ออกใบ) · response (พิจารณาส่ง RB) · followup (RB ตอบ) · signoff (QA ปิดประเด็น)
-- signed_qa (ผจก. QA ลงนาม) · info (ผจก.โรงงานขอข้อมูลเพิ่มเติม) แต่ละขั้นทำโดยผู้ที่มีสิทธิ์ตัวจริงผ่าน RPC เดิม
create function public.tst_ncr_to(p_name text, p_stage text) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform public.tst_act(1);
  v_id := (public.app_ncr_issue(p_name, 100, 10, 'ท่อน', 'in_process', 'DIM', 'รูในใหญ่เกินสเปค 10±0.5mm วัดได้ 11.2mm',
    'P-100', 'ลูกค้า ก', 'C-1', 'PO-1', 'LOT-1', 20, 2) ->> 'id')::uuid;
  if p_stage = 'disposition' then return v_id; end if;
  perform public.tst_act(6);
  perform public.app_ncr_dispose(v_id, array['sort'], array[(select id from public.departments where code = 'RB')], 'คัดแยก');
  if p_stage = 'response' then return v_id; end if;
  perform public.tst_act(3);
  perform public.app_ncr_respond(v_id, array['machine'], 'อุณหภูมิอบไม่คงที่', 'คัดแยกและซ่อม', 'ปรับตั้งเครื่องอบ');
  if p_stage = 'followup' then return v_id; end if;
  perform public.tst_act(7);
  perform public.app_ncr_followup(v_id, 'close', 'ติดตามแล้ว เรียบร้อย');
  if p_stage = 'signoff' then return v_id; end if;
  perform public.tst_act(8);
  perform public.app_ncr_signoff(v_id);
  if p_stage = 'signed_qa' then return v_id; end if;
  perform public.tst_act(6);
  perform public.app_ncr_request_info(v_id, 'ขอผลวัดเพิ่มเติมของล็อตนี้');
  return v_id;
end;
$$;


-- (บัญชี lab-only 113 เป็น ผจก. QA ในข้อมูลทดสอบ ปัจจุบัน private.ncr_audience ไม่คืนบัญชี lab-only แล้ว (20270125010000) เงื่อนไข recipient_id <> 113 ในการนับผู้รับด้านล่างจึงเป็นแค่ความระมัดระวังซ้ำ)
-- 2. ใบทดสอบ -------------------------------------------------------------------------------------------
-- P: รอข้อมูลเพิ่มเติมที่ ผจก.โรงงานขอ (ลายเซ็น QA ยังอยู่ ไม่มีใครแก้) · Q: เหมือน P แต่แผนกแก้ส่วนที่ 3 ระหว่างรอ (ลายเซ็นถูกล้าง)
-- R: ผจก. QA ขอข้อมูลตั้งแต่ขั้นแรก (ยังไม่มีลายเซ็น) · X: QA ส่งกลับ · Y: ผจก.โรงงานเปลี่ยนแผนก · Z: ส่งกลับ ปิดประเด็น แล้วเปลี่ยนแผนก
-- W: ผจก.ทั่วไปขอข้อมูลหลัง QA และ ผจก.โรงงานลงนามแล้ว (ขั้น gm) · V: รอแผนกตอบ มี followed_up_at แต่ไม่มีประวัติ followup_return / edit_reopen_response
select set_config('test.ncr_p', public.tst_ncr_to('NCRF_P', 'info')::text, true);
select set_config('test.ncr_q', public.tst_ncr_to('NCRF_Q', 'info')::text, true);
select set_config('test.ncr_r', public.tst_ncr_to('NCRF_R', 'signoff')::text, true);
select set_config('test.ncr_x', public.tst_ncr_to('NCRF_X', 'followup')::text, true);
select set_config('test.ncr_y', public.tst_ncr_to('NCRF_Y', 'signed_qa')::text, true);
select set_config('test.ncr_z', public.tst_ncr_to('NCRF_Z', 'followup')::text, true);
select set_config('test.ncr_w', public.tst_ncr_to('NCRF_W', 'signed_qa')::text, true);
select set_config('test.ncr_v', public.tst_ncr_to('NCRF_V', 'response')::text, true);

-- W: ผจก.โรงงานลงนามต่อ แล้ว ผจก.ทั่วไปขอข้อมูลเพิ่มเติม (ขั้น gm)
select public.tst_act(6);
select public.app_ncr_signoff(current_setting('test.ncr_w')::uuid);
select public.tst_act(9);
select public.app_ncr_request_info(current_setting('test.ncr_w')::uuid, 'ขอผลวัดเพิ่มเติมของล็อตนี้');
-- V: สร้างสถานะตรง ๆ ในนามเจ้าของฐานข้อมูล (RPC ปกติไม่พาใบมาถึงสถานะนี้) ใบรอแผนกตอบ มี followed_up_at แต่ไม่มีประวัติส่งกลับ
update public.ncr_reports set followed_up_at = now() where id = current_setting('test.ncr_v')::uuid;

select public.tst_act(8);
select public.app_ncr_request_info(current_setting('test.ncr_r')::uuid, 'ขอผลวัดเพิ่มเติมของล็อตนี้');
select results_eq(
  $$ select step from public.ncr_info_requests where ncr_id = current_setting('test.ncr_p')::uuid
     union all select step from public.ncr_info_requests where ncr_id = current_setting('test.ncr_q')::uuid
     union all select step from public.ncr_info_requests where ncr_id = current_setting('test.ncr_r')::uuid $$,
  $$ values ('factory'::text), ('factory'::text), ('qa'::text) $$,
  'P and Q wait for information the factory manager asked for; R waits for information the QA manager asked for'
);

-- 3. app_ncr_answer_info ------------------------------------------------------------------------------
set local role authenticated;

-- 3.1 ปฏิเสธเหมือนเดิม
select public.tst_act(5);
select throws_ok(
  $$ select public.app_ncr_answer_info(current_setting('test.ncr_p')::uuid, 'ส่งผลวัดเพิ่มเติมของล็อตนี้แล้ว') $$,
  'NOT_AUTHORIZED',
  'an employee of a department that is not responsible cannot answer'
);
select public.tst_act(13);
select throws_ok(
  $$ select public.app_ncr_answer_info(current_setting('test.ncr_p')::uuid, 'ส่งผลวัดเพิ่มเติมของล็อตนี้แล้ว') $$,
  'LAB_ONLY_ACCOUNT',
  'a lab-only account is stopped by the lab-only gate'
);
select public.tst_act(3);
select throws_ok(
  $$ select public.app_ncr_answer_info(current_setting('test.ncr_p')::uuid, 'สั้น') $$,
  'INVALID_INFO_ANSWER',
  'a too short answer is still rejected'
);
select throws_ok(
  $$ select public.app_ncr_answer_info(current_setting('test.ncr_x')::uuid, 'ส่งผลวัดเพิ่มเติมของล็อตนี้แล้ว') $$,
  'INVALID_TRANSITION',
  'an NCR that is not waiting for information cannot be answered'
);

-- 3.2 ไม่มีลายเซ็นถูกล้าง (P): แจ้งเตือนเดียวถึงขั้นที่ขอข้อมูล = ผจก.โรงงาน เหมือนเดิม
select lives_ok(
  $$ select public.app_ncr_answer_info(current_setting('test.ncr_p')::uuid, 'ส่งผลวัดเพิ่มเติมของล็อตนี้แล้ว') $$,
  'P: the department answers the request'
);
reset role;
select results_eq(
  $$ select recipient_id::text, title from public.notifications
     where action_url = '/ncr/' || current_setting('test.ncr_p') and title like 'NCR ได้รับข้อมูลเพิ่มเติมแล้ว%'
       and recipient_id::text like '7e100000-%' and recipient_id <> '7e100000-0000-0000-0000-000000000113' order by recipient_id $$,
  $$ values ('7e100000-0000-0000-0000-000000000106'::text, 'NCR ได้รับข้อมูลเพิ่มเติมแล้ว รอลงนามต่อ'::text) $$,
  'P: no signature was cleared, so the factory manager who asked is the only one notified, with the usual title'
);
select ok(
  (select status = 'awaiting_signoff' and signoff_qa_at is not null and signoff_factory_at is null from public.ncr_reports where id = current_setting('test.ncr_p')::uuid),
  'P: the NCR waits for the factory manager with the QA signature still in place'
);

-- 3.3 ผู้ลงนามขั้นแรกขอข้อมูล (R): ยังไม่มีลายเซ็น แจ้ง ผจก./ผช.ผจก. QA ที่เป็นผู้ลงนามต่อ ข้อความเดียว
set local role authenticated;
select public.tst_act(3);
select lives_ok(
  $$ select public.app_ncr_answer_info(current_setting('test.ncr_r')::uuid, 'ส่งผลวัดเพิ่มเติมของล็อตนี้แล้ว') $$,
  'R: the department answers the request of the first signer'
);
reset role;
select results_eq(
  $$ select recipient_id::text, title from public.notifications
     where action_url = '/ncr/' || current_setting('test.ncr_r') and title like 'NCR ได้รับข้อมูลเพิ่มเติมแล้ว%'
       and recipient_id::text like '7e100000-%' and recipient_id <> '7e100000-0000-0000-0000-000000000113' order by recipient_id $$,
  $$ values ('7e100000-0000-0000-0000-000000000108'::text, 'NCR ได้รับข้อมูลเพิ่มเติมแล้ว รอลงนามต่อ'::text),
            ('7e100000-0000-0000-0000-000000000112'::text, 'NCR ได้รับข้อมูลเพิ่มเติมแล้ว รอลงนามต่อ'::text) $$,
  'R: the QA managers who sign next are notified once with the usual title'
);

-- 3.4 ลายเซ็นถูกล้างจากการแก้ส่วนที่ 3 ระหว่างรอข้อมูล (Q)
set local role authenticated;
select public.tst_act(3);
select lives_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_q')::uuid, 'แก้สาเหตุให้ถูกต้อง', '{"root_cause":"อุณหภูมิอบไม่คงที่และขั้นตอนตั้งเครื่องไม่ชัด"}') $$,
  'Q: the department edits its answer while the request is open'
);
reset role;
select ok(
  (select status = 'awaiting_info' and signoff_qa_at is null and signoff_factory_at is null and signoff_gm_at is null from public.ncr_reports where id = current_setting('test.ncr_q')::uuid),
  'Q: the edit cleared the signatures and left the NCR waiting for information'
);
set local role authenticated;
select public.tst_act(3);
select lives_ok(
  $$ select public.app_ncr_answer_info(current_setting('test.ncr_q')::uuid, 'ส่งผลวัดเพิ่มเติมของล็อตนี้แล้ว') $$,
  'Q: the department answers the request'
);
reset role;
select results_eq(
  $$ select recipient_id::text, title from public.notifications
     where action_url = '/ncr/' || current_setting('test.ncr_q') and title like 'NCR ได้รับข้อมูลเพิ่มเติมแล้ว%'
       and recipient_id::text like '7e100000-%' and recipient_id <> '7e100000-0000-0000-0000-000000000113' order by recipient_id $$,
  $$ values ('7e100000-0000-0000-0000-000000000106'::text, 'NCR ได้รับข้อมูลเพิ่มเติมแล้ว (ลายเซ็นถูกล้างจากการแก้ไข เริ่มลงนามใหม่ที่ ผจก.แผนก QA)'::text),
            ('7e100000-0000-0000-0000-000000000108'::text, 'NCR ได้รับข้อมูลเพิ่มเติมแล้ว รอลงนามต่อ'::text),
            ('7e100000-0000-0000-0000-000000000112'::text, 'NCR ได้รับข้อมูลเพิ่มเติมแล้ว รอลงนามต่อ'::text) $$,
  'Q: the QA managers where signing restarts get the usual title; the factory manager who asked is told the signatures were cleared'
);
select ok(
  (select status = 'awaiting_signoff' and signoff_qa_at is null from public.ncr_reports where id = current_setting('test.ncr_q')::uuid)
    and (select answered_at is not null from public.ncr_info_requests where ncr_id = current_setting('test.ncr_q')::uuid),
  'Q: the request is answered and the NCR waits at the QA manager'
);
select is(
  (select count(*)::int from public.notifications
   where action_url = '/ncr/' || current_setting('test.ncr_q') and title like 'NCR ได้รับข้อมูลเพิ่มเติมแล้ว%' and recipient_id = '7e100000-0000-0000-0000-000000000103'),
  0,
  'Q: the person who answered is not notified'
);

-- 3.5 ผจก.ทั่วไปขอข้อมูล (W): QA และ ผจก.โรงงานลงนามแล้ว แผนกแก้ส่วนที่ 3 (ลายเซ็นถูกล้างทั้งหมด) แล้วตอบ
select is(
  (select step from public.ncr_info_requests where ncr_id = current_setting('test.ncr_w')::uuid),
  'gm',
  'W: the general manager asked for the information at the last step'
);
set local role authenticated;
select public.tst_act(3);
select lives_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_w')::uuid, 'แก้สาเหตุให้ถูกต้อง', '{"root_cause":"อุณหภูมิอบไม่คงที่และขั้นตอนตั้งเครื่องไม่ชัด"}') $$,
  'W: the department edits its answer while the general manager request is open'
);
select lives_ok(
  $$ select public.app_ncr_answer_info(current_setting('test.ncr_w')::uuid, 'ส่งผลวัดเพิ่มเติมของล็อตนี้แล้ว') $$,
  'W: the department answers the general manager request'
);
reset role;
select results_eq(
  $$ select recipient_id::text, title from public.notifications
     where action_url = '/ncr/' || current_setting('test.ncr_w') and title like 'NCR ได้รับข้อมูลเพิ่มเติมแล้ว%'
       and recipient_id::text like '7e100000-%' order by recipient_id $$,
  $$ values ('7e100000-0000-0000-0000-000000000108'::text, 'NCR ได้รับข้อมูลเพิ่มเติมแล้ว รอลงนามต่อ'::text),
            ('7e100000-0000-0000-0000-000000000109'::text, 'NCR ได้รับข้อมูลเพิ่มเติมแล้ว (ลายเซ็นถูกล้างจากการแก้ไข เริ่มลงนามใหม่ที่ ผจก.แผนก QA)'::text),
            ('7e100000-0000-0000-0000-000000000112'::text, 'NCR ได้รับข้อมูลเพิ่มเติมแล้ว รอลงนามต่อ'::text) $$,
  'W: the QA managers where signing restarts get the usual title and the general manager who asked is told the signatures were cleared'
);

-- 4. app_ncr_edit_followup ------------------------------------------------------------------------------
-- 4.1 X: QA ส่งกลับ (followup_return) -> ต้องมีบันทึก
set local role authenticated;
select public.tst_act(7);
select lives_ok(
  $$ select public.app_ncr_followup(current_setting('test.ncr_x')::uuid, 'return', 'ข้อมูลไม่ครบ ให้เพิ่มผลวัด') $$,
  'X: QA sends the NCR back to the department'
);
select throws_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_x')::uuid, public.tst_v(current_setting('test.ncr_x')::uuid), 'ลบบันทึกที่ไม่ต้องการ', null) $$,
  'NCR_RETURN_NOTE_REQUIRED',
  'X: a blank note is rejected on an NCR that QA sent back'
);
select throws_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_x')::uuid, public.tst_v(current_setting('test.ncr_x')::uuid), 'ลบบันทึกที่ไม่ต้องการ', '   ') $$,
  'NCR_RETURN_NOTE_REQUIRED',
  'X: a note of spaces is rejected on an NCR that QA sent back'
);
select throws_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_x')::uuid, public.tst_v(current_setting('test.ncr_x')::uuid), 'ลบบันทึกที่ไม่ต้องการ', 'ab') $$,
  'NCR_RETURN_NOTE_REQUIRED',
  'X: a note shorter than three characters is rejected on an NCR that QA sent back'
);
select lives_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_x')::uuid, public.tst_v(current_setting('test.ncr_x')::uuid), 'ระบุเหตุผลให้ชัดเจน', 'ข้อมูลไม่ครบ ให้เพิ่มผลวัดและรูปถ่าย') $$,
  'X: a note of three characters or more is accepted'
);

-- 4.2 Y: ผจก.โรงงานเปลี่ยนแผนกหลังแผนกตอบ (edit_reopen_response) -> ไม่บังคับบันทึก
select public.tst_act(6);
select is(
  (select public.app_ncr_edit_disposition(current_setting('test.ncr_y')::uuid, public.tst_v(current_setting('test.ncr_y')::uuid), 'ต้องให้แผนก GR ร่วมรับผิดชอบด้วย',
     array['sort'], 'คัดแยก',
     array[(select id from public.departments where code = 'RB'), (select id from public.departments where code = 'GR')]) ->> 'reopened'),
  'true',
  'Y: the factory manager adds a department after the response, so the NCR goes back to the departments'
);
select public.tst_act(7);
select lives_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_y')::uuid, public.tst_v(current_setting('test.ncr_y')::uuid), 'ลบบันทึกที่ไม่ใช้แล้ว', null) $$,
  'Y: QA may leave the note blank because the NCR is waiting only because the departments changed'
);
reset role;
select ok(
  (select status = 'awaiting_response' and followup_note is null from public.ncr_reports where id = current_setting('test.ncr_y')::uuid),
  'Y: the note is cleared and the NCR keeps waiting for the departments'
);
set local role authenticated;
select public.tst_act(7);
select lives_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_y')::uuid, public.tst_v(current_setting('test.ncr_y')::uuid), 'เพิ่มบันทึกภายหลัง', 'ผลติดตามรอบแรกเรียบร้อย') $$,
  'Y: a note can still be written'
);
select lives_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_y')::uuid, public.tst_v(current_setting('test.ncr_y')::uuid), 'ลบบันทึกอีกครั้ง', '   ') $$,
  'Y: and a note of spaces is accepted too'
);

-- 4.3 Y ต่อ: แผนกตอบใหม่ QA ส่งกลับ (followup_return เกิดหลัง edit_reopen_response) -> บังคับบันทึกอีกครั้ง
select public.tst_act(3);
select lives_ok(
  $$ select public.app_ncr_respond(current_setting('test.ncr_y')::uuid, array['machine'], 'สาเหตุรอบสองคือตั้งเครื่องผิด', 'ปรับตั้งเครื่องใหม่แล้ว', 'ทำคู่มือตั้งเครื่อง') $$,
  'Y: the departments answer again'
);
select public.tst_act(7);
select lives_ok(
  $$ select public.app_ncr_followup(current_setting('test.ncr_y')::uuid, 'return', 'ผลวัดรอบสองยังไม่ครบ') $$,
  'Y: QA sends it back after the departments answered again'
);
select throws_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_y')::uuid, public.tst_v(current_setting('test.ncr_y')::uuid), 'ลบบันทึกที่ไม่ต้องการ', null) $$,
  'NCR_RETURN_NOTE_REQUIRED',
  'Y: after a later return by QA the note is required again'
);
select lives_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_y')::uuid, public.tst_v(current_setting('test.ncr_y')::uuid), 'แก้เหตุผลให้ชัด', 'ผลวัดรอบสองยังไม่ครบ ให้เพิ่มรูปถ่าย') $$,
  'Y: and a real note is accepted'
);

-- 4.4 Z: ส่งกลับ แผนกตอบ QA ปิดประเด็น แล้วผจก.โรงงานเปลี่ยนแผนก (edit_reopen_response เกิดหลัง followup_return) -> ไม่บังคับ
select public.tst_act(7);
select public.app_ncr_followup(current_setting('test.ncr_z')::uuid, 'return', 'ข้อมูลไม่ครบ ให้เพิ่มผลวัด');
select public.tst_act(3);
select public.app_ncr_respond(current_setting('test.ncr_z')::uuid, array['machine'], 'สาเหตุรอบสองคือตั้งเครื่องผิด', 'ปรับตั้งเครื่องใหม่แล้ว', 'ทำคู่มือตั้งเครื่อง');
select public.tst_act(7);
select public.app_ncr_followup(current_setting('test.ncr_z')::uuid, 'close', 'ผลวัดครบแล้ว');
select public.tst_act(6);
select is(
  (select public.app_ncr_edit_disposition(current_setting('test.ncr_z')::uuid, public.tst_v(current_setting('test.ncr_z')::uuid), 'ต้องให้แผนก GR ร่วมรับผิดชอบด้วย',
     array['sort'], 'คัดแยก',
     array[(select id from public.departments where code = 'RB'), (select id from public.departments where code = 'GR')]) ->> 'reopened'),
  'true',
  'Z: the factory manager changes the departments after an earlier return and a close'
);
select results_eq(
  $$ select action from public.ncr_status_history
     where ncr_id = current_setting('test.ncr_z')::uuid and action in ('followup_return', 'edit_reopen_response') order by id $$,
  $$ values ('followup_return'::text), ('edit_reopen_response'::text) $$,
  'Z: the history has the earlier return first and the reopen after it'
);
select public.tst_act(7);
select lives_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_z')::uuid, public.tst_v(current_setting('test.ncr_z')::uuid), 'ลบบันทึกที่ไม่ใช้แล้ว', null) $$,
  'Z: the latest of the two actions is the reopen, so a blank note is accepted'
);

-- 4.4.1 V: รอแผนกตอบ มี followed_up_at แต่ไม่มีแถว followup_return / edit_reopen_response -> บังคับบันทึกเหมือนเดิม
reset role;
select is(
  (select count(*)::int from public.ncr_status_history
   where ncr_id = current_setting('test.ncr_v')::uuid and action in ('followup_return', 'edit_reopen_response')),
  0,
  'V: the history has neither a QA return nor a reopen by edit'
);
set local role authenticated;
select public.tst_act(7);
select throws_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_v')::uuid, public.tst_v(current_setting('test.ncr_v')::uuid), 'ลบบันทึกที่ไม่ต้องการ', null) $$,
  'NCR_RETURN_NOTE_REQUIRED',
  'V: without a return or reopen row in the history a blank note is still rejected'
);
select lives_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_v')::uuid, public.tst_v(current_setting('test.ncr_v')::uuid), 'ระบุเหตุผลให้ชัดเจน', 'ข้อมูลไม่ครบ ให้เพิ่มผลวัดและรูปถ่าย') $$,
  'V: a note of three characters or more is accepted'
);

-- 4.5 ปฏิเสธที่เหลือ: ผู้ที่ไม่ใช่ QA · บัญชี lab-only · anon
select public.tst_act(3);
select throws_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_x')::uuid, public.tst_v(current_setting('test.ncr_x')::uuid), 'แก้บันทึกให้ถูก', 'บันทึกใหม่') $$,
  'NOT_AUTHORIZED',
  'an employee outside QA cannot edit section 4'
);
select public.tst_act(13);
select throws_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_x')::uuid, now(), 'เหตุผลทดสอบ', 'บันทึกใหม่') $$,
  'LAB_ONLY_ACCOUNT',
  'a lab-only account cannot edit section 4'
);
reset role;
set local role anon;
select throws_ok(
  $$ select public.app_ncr_edit_followup(gen_random_uuid(), now(), 'แก้บันทึกให้ถูก', 'บันทึกใหม่') $$,
  '42501',
  'permission denied for function app_ncr_edit_followup',
  'anon cannot call app_ncr_edit_followup'
);
select throws_ok(
  $$ select public.app_ncr_answer_info(gen_random_uuid(), 'ส่งผลวัดเพิ่มเติมของล็อตนี้แล้ว') $$,
  '42501',
  'permission denied for function app_ncr_answer_info',
  'anon cannot call app_ncr_answer_info'
);
reset role;

select * from finish();
rollback;
