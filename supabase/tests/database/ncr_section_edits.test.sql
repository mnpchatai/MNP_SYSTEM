-- ทดสอบ 20270123010000_ncr_section_edits.sql
--   ผู้รับผิดชอบแต่ละส่วนแก้ข้อมูลส่วนที่ 1–4 ของ NCR ได้ พร้อมประวัติการแก้ไขรายช่อง
--   1) โครงสร้างและสิทธิ์ของตาราง/RPC
--   2) ส่วนที่ 1: ผู้ออกใบ หรือ ผจก./ผช.ผจก. แผนก QA · เหตุผล เวอร์ชัน ไม่มีการเปลี่ยน ค่าที่ไม่ถูกต้อง · ผลดำเนินการจริงไม่เกินจำนวนทั้งหมด · ล้างลายเซ็น
--   3) ส่วนที่ 2: ผจก.โรงงาน · แก้ความเห็น · เปลี่ยนแผนกก่อน/หลังแผนกตอบ (ส่งกลับให้ตอบใหม่ ล้างคำตอบ)
--   4) ส่วนที่ 3: ผู้ที่ตอบได้ · ระหว่างรอข้อมูลเพิ่มเติมแก้ได้ส่วนนี้ส่วนเดียว (ล้างลายเซ็น คำขอยังเปิด) · แนวทางป้องกันห้ามว่างหลัง QA ปิดประเด็น
--   5) ส่วนที่ 4: พนักงาน QA · ใบที่ QA ส่งกลับ
--   6) ใบที่ปิด/ยกเลิกถูกล็อก · ไม่พบใบ
--   7) RLS/grants ของประวัติการแก้ไข · audit · ด่าน lab-only · ล้าง audit ของใบทดสอบ
--   8) โหมดทดสอบ (ใบทดสอบกับใบจริงไม่ข้ามกัน)
begin;

create extension if not exists pgtap with schema extensions;
select plan(181);

-- 1. โครงสร้าง ------------------------------------------------------------------
select ok(
  exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relname = 'ncr_edit_history' and c.relrowsecurity),
  'ncr_edit_history exists and has row level security enabled'
);
select ok(
  has_table_privilege('authenticated', 'public.ncr_edit_history', 'select')
    and not has_table_privilege('anon', 'public.ncr_edit_history', 'select')
    and not has_table_privilege('authenticated', 'public.ncr_edit_history', 'insert')
    and not has_table_privilege('authenticated', 'public.ncr_edit_history', 'update')
    and not has_table_privilege('authenticated', 'public.ncr_edit_history', 'delete'),
  'signed-in users may only read the edit history; anon cannot read it and nobody writes it directly'
);
select ok(
  not has_function_privilege('anon', 'public.app_ncr_edit_report(uuid, timestamptz, text, text, text, text, text, text, text, numeric, numeric, numeric, numeric, text, text, text, text)', 'execute')
    and has_function_privilege('authenticated', 'public.app_ncr_edit_report(uuid, timestamptz, text, text, text, text, text, text, text, numeric, numeric, numeric, numeric, text, text, text, text)', 'execute')
    and not has_function_privilege('anon', 'public.app_ncr_edit_disposition(uuid, timestamptz, text, text[], text, uuid[])', 'execute')
    and has_function_privilege('authenticated', 'public.app_ncr_edit_disposition(uuid, timestamptz, text, text[], text, uuid[])', 'execute')
    and not has_function_privilege('anon', 'public.app_ncr_edit_response(uuid, timestamptz, text, text[], text, text, text, date, date)', 'execute')
    and has_function_privilege('authenticated', 'public.app_ncr_edit_response(uuid, timestamptz, text, text[], text, text, text, date, date)', 'execute')
    and not has_function_privilege('anon', 'public.app_ncr_edit_followup(uuid, timestamptz, text, text)', 'execute')
    and has_function_privilege('authenticated', 'public.app_ncr_edit_followup(uuid, timestamptz, text, text)', 'execute'),
  'only signed-in users can execute the four edit RPCs'
);
select ok(
  not has_function_privilege('authenticated', 'private.ncr_edit_lock(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'private.ncr_edit_write(uuid, smallint, jsonb, jsonb, text, uuid)', 'execute')
    and not has_function_privilege('authenticated', 'private.ncr_edit_after(public.ncr_reports, smallint, text, uuid, boolean)', 'execute')
    and not has_function_privilege('authenticated', 'private.ncr_edit_precheck(public.ncr_reports, timestamptz, text)', 'execute'),
  'the edit helpers cannot be called directly by signed-in users'
);
select ok(
  'ncr_edit_history' = any (private.sandbox_unguarded_tables()) and 'ncr_info_requests' = any (private.sandbox_unguarded_tables()),
  'the history table is listed as sandbox aware next to the other NCR child tables'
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
create function public.tst_edit1(p_ncr uuid, p_reason text, p_over jsonb default '{}'::jsonb, p_version timestamptz default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  n public.ncr_reports%rowtype;
  v_code text;
begin
  select * into n from public.ncr_reports where id = p_ncr;
  select code into v_code from public.ncr_defect_types where id = n.defect_type_id;
  return public.app_ncr_edit_report(
    p_ncr, coalesce(p_version, n.updated_at), p_reason,
    case when p_over ? 'product_code' then p_over ->> 'product_code' else n.product_code end,
    case when p_over ? 'product_name' then p_over ->> 'product_name' else n.product_name end,
    case when p_over ? 'customer_name' then p_over ->> 'customer_name' else n.customer_name end,
    case when p_over ? 'customer_code' then p_over ->> 'customer_code' else n.customer_code end,
    case when p_over ? 'po_no' then p_over ->> 'po_no' else n.po_no end,
    case when p_over ? 'lot_no' then p_over ->> 'lot_no' else n.lot_no end,
    case when p_over ? 'qty_total' then (p_over ->> 'qty_total')::numeric else n.qty_total end,
    case when p_over ? 'qty_sampled' then (p_over ->> 'qty_sampled')::numeric else n.qty_sampled end,
    case when p_over ? 'qty_defect' then (p_over ->> 'qty_defect')::numeric else n.qty_defect end,
    case when p_over ? 'qty_returned' then (p_over ->> 'qty_returned')::numeric else n.qty_returned end,
    case when p_over ? 'unit' then p_over ->> 'unit' else n.unit end,
    case when p_over ? 'source' then p_over ->> 'source' else n.source end,
    case when p_over ? 'defect_type_code' then p_over ->> 'defect_type_code' else v_code end,
    case when p_over ? 'description' then p_over ->> 'description' else n.description end
  );
end;
$$;
-- ส่วนที่ 3: ส่งค่าปัจจุบันของใบ ยกเว้นช่องที่ระบุใน p_over (causes เป็น jsonb array)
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

select set_config('test.ncr_a', public.tst_ncr_to('NCRE_A', 'signed_qa')::text, true);
select set_config('test.ncr_b', public.tst_ncr_to('NCRE_B', 'info')::text, true);
select set_config('test.ncr_c', public.tst_ncr_to('NCRE_C', 'response')::text, true);
select set_config('test.ncr_d', public.tst_ncr_to('NCRE_D', 'disposition')::text, true);
select set_config('test.ncr_e', public.tst_ncr_to('NCRE_E', 'followup')::text, true);
select set_config('test.ncr_f', public.tst_ncr_to('NCRE_F', 'followup')::text, true);
select set_config('test.ncr_g', public.tst_ncr_to('NCRE_G', 'signed_qa')::text, true);
select set_config('test.ncr_h', public.tst_ncr_to('NCRE_H', 'disposition')::text, true);
select set_config('test.ncr_i', public.tst_ncr_to('NCRE_I', 'followup')::text, true);

select is(
  (select status from public.ncr_reports where id = current_setting('test.ncr_a')::uuid),
  'awaiting_signoff',
  'NCR A waits for sign-off with the QA manager already signed'
);
select is(
  (select status from public.ncr_reports where id = current_setting('test.ncr_b')::uuid),
  'awaiting_info',
  'NCR B waits for information the factory manager asked for'
);

set local role authenticated;

-- 3. ส่วนที่ 1 (NCR A: รอลงนาม ผจก. QA ลงนามแล้ว) -------------------------------------------------
-- 3.1 ปฏิเสธ: ไม่ใช่ผู้ออกใบ/ผจก. QA
select public.tst_act(2);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_a')::uuid, 'แก้ชื่อสินค้าให้ถูก', '{"product_name":"สินค้าใหม่"}') $$,
  'NOT_AUTHORIZED',
  'section 1: another employee who is not the reporter cannot edit'
);
select public.tst_act(3);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_a')::uuid, 'แก้ชื่อสินค้าให้ถูก', '{"product_name":"สินค้าใหม่"}') $$,
  'NOT_AUTHORIZED',
  'section 1: the responsible department cannot edit the report'
);
select public.tst_act(7);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_a')::uuid, 'แก้ชื่อสินค้าให้ถูก', '{"product_name":"สินค้าใหม่"}') $$,
  'NOT_AUTHORIZED',
  'section 1: QA staff who is not a manager cannot edit'
);
select public.tst_act(6);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_a')::uuid, 'แก้ชื่อสินค้าให้ถูก', '{"product_name":"สินค้าใหม่"}') $$,
  'NOT_AUTHORIZED',
  'section 1: the factory manager cannot edit the report'
);

-- 3.2 เหตุผล เวอร์ชัน ไม่มีการเปลี่ยน และค่าที่ไม่ถูกต้อง (ผู้ออกใบ)
select public.tst_act(1);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_a')::uuid, 'ab', '{"product_name":"สินค้าใหม่"}') $$,
  'NCR_EDIT_REASON_REQUIRED',
  'section 1: a reason of two characters is rejected'
);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_a')::uuid, '     ', '{"product_name":"สินค้าใหม่"}') $$,
  'NCR_EDIT_REASON_REQUIRED',
  'section 1: a reason of spaces is rejected'
);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_a')::uuid, null, '{"product_name":"สินค้าใหม่"}') $$,
  'NCR_EDIT_REASON_REQUIRED',
  'section 1: a missing reason is rejected'
);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_a')::uuid, 'แก้ชื่อสินค้าให้ถูก', '{"product_name":"สินค้าใหม่"}', now() - interval '1 day') $$,
  'NCR_EDIT_CONFLICT',
  'section 1: a stale version is rejected so nobody overwrites a newer edit'
);
select throws_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_a')::uuid, null, 'แก้บันทึกให้ถูก', 'x') $$,
  'NOT_AUTHORIZED',
  'a reporter is not a QA employee, so section 4 is refused before the version is looked at'
);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_a')::uuid, 'แก้ชื่อสินค้าให้ถูก') $$,
  'NCR_EDIT_NO_CHANGE',
  'section 1: sending the current values changes nothing and is rejected'
);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_a')::uuid, 'แก้ชื่อสินค้าให้ถูก', '{"product_name":"ก"}') $$,
  'INVALID_PRODUCT_NAME',
  'section 1: the product name rule of app_ncr_issue applies'
);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_a')::uuid, 'แก้รายละเอียดให้ถูก', '{"description":"สั้นไป"}') $$,
  'INVALID_NCR_DESCRIPTION',
  'section 1: the description rule of app_ncr_issue applies'
);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_a')::uuid, 'แก้จำนวนให้ถูก', '{"qty_defect":1000}') $$,
  'INVALID_QUANTITY',
  'section 1: defects above the total are rejected'
);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_a')::uuid, 'แก้จำนวนให้ถูก', '{"qty_returned":-1}') $$,
  'INVALID_QUANTITY',
  'section 1: a negative returned quantity is rejected'
);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_a')::uuid, 'แก้หน่วยให้ถูก', '{"unit":"กล่อง"}') $$,
  'INVALID_UNIT',
  'section 1: an unknown unit is rejected'
);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_a')::uuid, 'แก้แหล่งให้ถูก', '{"source":"somewhere"}') $$,
  'INVALID_SOURCE',
  'section 1: an unknown source is rejected'
);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_a')::uuid, 'แก้ประเภทให้ถูก', '{"defect_type_code":"NOPE"}') $$,
  'INVALID_DEFECT_TYPE',
  'section 1: an unknown defect type is rejected'
);
select ok(
  (select not exists (select 1 from information_schema.parameters where specific_schema = 'public' and parameter_name = 'p_issue_date'
                      and specific_name like 'app_ncr_edit_report%')),
  'section 1: the issue date is not an editable parameter'
);

reset role;
select is(
  (select count(*)::int from public.ncr_edit_history where ncr_id = current_setting('test.ncr_a')::uuid),
  0,
  'every rejected edit wrote no history row'
);
select ok(
  (select signoff_qa_at is not null and status = 'awaiting_signoff' and product_name = 'NCRE_A' from public.ncr_reports where id = current_setting('test.ncr_a')::uuid),
  'and left the NCR, its status and the QA signature untouched'
);
set local role authenticated;

-- 3.3 ผู้ออกใบแก้ระหว่างรอลงนาม: ล้างลายเซ็น กลับรอลงนามใหม่
select public.tst_act(1);
select is(
  (select public.tst_edit1(current_setting('test.ncr_a')::uuid, 'พิมพ์ชื่อสินค้าและจำนวนผิด',
     '{"product_name":"NCRE_A แก้ไขแล้ว","qty_defect":12,"customer_name":null}') ->> 'signoff_reset'),
  'true',
  'section 1: the reporter edits while signing is in progress and the signatures are reset'
);

reset role;
select results_eq(
  $$ select section::int, field, old_value::text, new_value::text from public.ncr_edit_history
     where ncr_id = current_setting('test.ncr_a')::uuid order by field $$,
  $$ values (1, 'customer_name'::text, '"ลูกค้า ก"'::text, null::text),
            (1, 'product_name'::text, '"NCRE_A"'::text, '"NCRE_A แก้ไขแล้ว"'::text),
            (1, 'qty_defect'::text, '10.000'::text, '12.000'::text) $$,
  'one history row per changed field with the old and the new value (cleared field = null)'
);
select is(
  (select count(distinct reason)::text || '/' || min(edited_by::text) from public.ncr_edit_history where ncr_id = current_setting('test.ncr_a')::uuid),
  '1/7e100000-0000-0000-0000-000000000101',
  'every row carries the reason and the editor'
);
select ok(
  (select product_name = 'NCRE_A แก้ไขแล้ว' and qty_defect = 12 and customer_name is null and description like 'รูในใหญ่%'
          and lot_no = 'LOT-1' and unit = 'ท่อน' from public.ncr_reports where id = current_setting('test.ncr_a')::uuid),
  'only the changed fields were updated'
);
select ok(
  (select signoff_qa_by is null and signoff_qa_at is null and signoff_factory_at is null and signoff_gm_at is null and status = 'awaiting_signoff'
   from public.ncr_reports where id = current_setting('test.ncr_a')::uuid),
  'all signatures are cleared and the NCR is waiting for signatures again'
);
select results_eq(
  $$ select action, from_status, to_status, note from public.ncr_status_history
     where ncr_id = current_setting('test.ncr_a')::uuid and action in ('edit_section1', 'signoff_reset') order by id $$,
  $$ values ('edit_section1'::text, 'awaiting_signoff'::text, 'awaiting_signoff'::text, 'พิมพ์ชื่อสินค้าและจำนวนผิด'::text),
            ('signoff_reset'::text, 'awaiting_signoff'::text, 'awaiting_signoff'::text, null::text) $$,
  'the status history records the edit with the reason as its note, then the signature reset'
);
select is(
  (select count(*)::int from public.notifications
   where recipient_id = '7e100000-0000-0000-0000-000000000108' and action_url = '/ncr/' || current_setting('test.ncr_a')
     and title = 'NCR ถูกแก้ไข ต้องลงนามใหม่ตั้งแต่ ผจก.แผนก QA'),
  1,
  'the QA manager is told that signing starts again'
);
set local role authenticated;

-- 3.4 ผจก. QA และ ผช.ผจก. QA แก้ได้ (ไม่มีลายเซ็นให้ล้างแล้ว จึงไม่ลงประวัติล้างซ้ำ)
select public.tst_act(8);
select is(
  (select public.tst_edit1(current_setting('test.ncr_a')::uuid, 'ล็อตระบุผิด แก้ให้ตรงใบส่งของ', '{"lot_no":"LOT-2"}') ->> 'signoff_reset'),
  'false',
  'section 1: the QA manager edits; nothing is signed, so nothing is reset'
);
select public.tst_act(12);
select lives_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_a')::uuid, 'หน่วยระบุผิด แก้ให้ตรงใบส่งของ', '{"unit":"ชิ้น"}') $$,
  'section 1: the QA assistant manager edits'
);
reset role;
select is(
  (select count(*)::int from public.ncr_status_history where ncr_id = current_setting('test.ncr_a')::uuid and action = 'signoff_reset'),
  1,
  'the signature reset was logged once, not on every edit'
);
-- ผจก. QA ลงนามอีกครั้งเพื่อทดสอบส่วนที่ 2
select public.tst_act(8);
select public.app_ncr_signoff(current_setting('test.ncr_a')::uuid);
set local role authenticated;

-- 4. ส่วนที่ 2 (NCR A) ----------------------------------------------------------------------
select public.tst_act(4);
select throws_ok(
  $$ select public.app_ncr_edit_disposition(current_setting('test.ncr_a')::uuid, public.tst_v(current_setting('test.ncr_a')::uuid), 'แก้ความเห็นให้ถูก',
       array['sort'], 'คัดแยก', array[(select id from public.departments where code = 'RB')]) $$,
  'NOT_AUTHORIZED',
  'section 2: the responsible department manager cannot edit the disposition'
);
select public.tst_act(8);
select throws_ok(
  $$ select public.app_ncr_edit_disposition(current_setting('test.ncr_a')::uuid, public.tst_v(current_setting('test.ncr_a')::uuid), 'แก้ความเห็นให้ถูก',
       array['sort'], 'คัดแยก', array[(select id from public.departments where code = 'RB')]) $$,
  'NOT_AUTHORIZED',
  'section 2: the QA manager cannot edit the disposition'
);
select public.tst_act(1);
select throws_ok(
  $$ select public.app_ncr_edit_disposition(current_setting('test.ncr_a')::uuid, public.tst_v(current_setting('test.ncr_a')::uuid), 'แก้ความเห็นให้ถูก',
       array['sort'], 'คัดแยก', array[(select id from public.departments where code = 'RB')]) $$,
  'NOT_AUTHORIZED',
  'section 2: the reporter cannot edit the disposition'
);
select public.tst_act(6);
select throws_ok(
  $$ select public.app_ncr_edit_disposition(current_setting('test.ncr_a')::uuid, public.tst_v(current_setting('test.ncr_a')::uuid), 'xy',
       array['sort', 'scrap'], 'คัดแยก', array[(select id from public.departments where code = 'RB')]) $$,
  'NCR_EDIT_REASON_REQUIRED',
  'section 2: a short reason is rejected'
);
select throws_ok(
  $$ select public.app_ncr_edit_disposition(current_setting('test.ncr_a')::uuid, now() - interval '1 day', 'แก้ความเห็นให้ถูก',
       array['sort', 'scrap'], 'คัดแยก', array[(select id from public.departments where code = 'RB')]) $$,
  'NCR_EDIT_CONFLICT',
  'section 2: a stale version is rejected'
);
select throws_ok(
  $$ select public.app_ncr_edit_disposition(current_setting('test.ncr_a')::uuid, public.tst_v(current_setting('test.ncr_a')::uuid), 'แก้ความเห็นให้ถูก',
       array['sort'], 'คัดแยก', array[(select id from public.departments where code = 'RB')]) $$,
  'NCR_EDIT_NO_CHANGE',
  'section 2: the same disposition, note and departments change nothing'
);
select throws_ok(
  $$ select public.app_ncr_edit_disposition(current_setting('test.ncr_a')::uuid, public.tst_v(current_setting('test.ncr_a')::uuid), 'แก้ความเห็นให้ถูก',
       array['bogus'], 'คัดแยก', array[(select id from public.departments where code = 'RB')]) $$,
  'INVALID_DISPOSITION',
  'section 2: an unknown disposition is rejected'
);
select throws_ok(
  $$ select public.app_ncr_edit_disposition(current_setting('test.ncr_a')::uuid, public.tst_v(current_setting('test.ncr_a')::uuid), 'แก้ความเห็นให้ถูก',
       array[]::text[], 'คัดแยก', array[(select id from public.departments where code = 'RB')]) $$,
  'INVALID_DISPOSITION',
  'section 2: at least one disposition is required'
);
select throws_ok(
  $$ select public.app_ncr_edit_disposition(current_setting('test.ncr_a')::uuid, public.tst_v(current_setting('test.ncr_a')::uuid), 'แก้ความเห็นให้ถูก',
       array['sort'], repeat('ก', 1001), array[(select id from public.departments where code = 'RB')]) $$,
  'INVALID_NOTE',
  'section 2: a note over 1000 characters is rejected'
);
select throws_ok(
  $$ select public.app_ncr_edit_disposition(current_setting('test.ncr_a')::uuid, public.tst_v(current_setting('test.ncr_a')::uuid), 'แก้แผนกให้ถูก',
       array['sort'], 'คัดแยก', array[]::uuid[]) $$,
  'INVALID_RESPONSIBILITIES',
  'section 2: at least one department is required'
);
select throws_ok(
  $$ select public.app_ncr_edit_disposition(current_setting('test.ncr_a')::uuid, public.tst_v(current_setting('test.ncr_a')::uuid), 'แก้แผนกให้ถูก',
       array['sort'], 'คัดแยก', array[(select id from public.departments where code = 'RB'), (select id from public.departments where code = 'RB')]) $$,
  'INVALID_RESPONSIBILITIES',
  'section 2: the same department twice is rejected'
);
select throws_ok(
  $$ select public.app_ncr_edit_disposition(current_setting('test.ncr_a')::uuid, public.tst_v(current_setting('test.ncr_a')::uuid), 'แก้แผนกให้ถูก',
       array['sort'], 'คัดแยก', array[gen_random_uuid()]) $$,
  'INVALID_RESPONSIBILITIES',
  'section 2: an unknown department is rejected'
);

reset role;
select is(
  (select count(*)::int from public.ncr_edit_history where ncr_id = current_setting('test.ncr_a')::uuid and section = 2),
  0,
  'rejected section 2 edits wrote nothing'
);
set local role authenticated;

-- 4.1 แก้เฉพาะความเห็น/หมายเหตุ: สถานะเดิม แผนกและคำตอบไม่เปลี่ยน ลายเซ็นถูกล้าง
select public.tst_act(6);
select is(
  (select public.app_ncr_edit_disposition(current_setting('test.ncr_a')::uuid, public.tst_v(current_setting('test.ncr_a')::uuid), 'เพิ่มวิธีทิ้งของที่คัดแล้วไม่ผ่าน',
     array['sort', 'scrap'], 'คัดแยกและทิ้งบางส่วน', array[(select id from public.departments where code = 'RB')]) ->> 'reopened'),
  'false',
  'section 2: the factory manager edits the disposition and note only'
);
reset role;
select results_eq(
  $$ select section::int, field, old_value::text, new_value::text from public.ncr_edit_history
     where ncr_id = current_setting('test.ncr_a')::uuid and section = 2 order by field $$,
  $$ values (2, 'disposition_note'::text, '"คัดแยก"'::text, '"คัดแยกและทิ้งบางส่วน"'::text),
            (2, 'dispositions'::text, '["sort"]'::text, '["scrap", "sort"]'::text) $$,
  'section 2 history lists the disposition and the note, sorted sets'
);
select ok(
  (select status = 'awaiting_signoff' and root_cause is not null and responded_at is not null and signoff_qa_at is null
          and dispositions = array['scrap', 'sort'] and disposition_note = 'คัดแยกและทิ้งบางส่วน'
   from public.ncr_reports where id = current_setting('test.ncr_a')::uuid),
  'the status and the response stay; the QA signature given before is cleared'
);
select is(
  (select count(*)::int from public.ncr_status_history where ncr_id = current_setting('test.ncr_a')::uuid and action = 'edit_section2' and note = 'เพิ่มวิธีทิ้งของที่คัดแล้วไม่ผ่าน'),
  1,
  'the status history has edit_section2 with the reason'
);
select public.tst_act(8);
select public.app_ncr_signoff(current_setting('test.ncr_a')::uuid);
set local role authenticated;

-- 4.2 เปลี่ยนแผนกหลังแผนกตอบแล้ว: ส่งกลับให้ตอบใหม่
select public.tst_act(6);
select is(
  (select public.app_ncr_edit_disposition(current_setting('test.ncr_a')::uuid, public.tst_v(current_setting('test.ncr_a')::uuid), 'ต้องให้แผนก GR ร่วมรับผิดชอบด้วย',
     array['sort', 'scrap'], 'คัดแยกและทิ้งบางส่วน',
     array[(select id from public.departments where code = 'RB'), (select id from public.departments where code = 'GR')]) ->> 'reopened'),
  'true',
  'section 2: adding a department after the response sends the NCR back to the departments'
);
reset role;
select ok(
  (select status = 'awaiting_response' and responded_at is null and responded_by is null and causes = '{}' and root_cause is null and correction is null
          and correction_due is null and prevention is null and prevention_due is null
          and followup_note = 'ติดตามแล้ว เรียบร้อย' and followed_up_at is not null and followed_up_by is not null
          and signoff_qa_at is null and signoff_factory_at is null and signoff_gm_at is null
          and response_due = private.bangkok_today() + 5
   from public.ncr_reports where id = current_setting('test.ncr_a')::uuid),
  'the response is cleared and the follow-up note is kept; signatures are cleared and the response is due in five days'
);
select results_eq(
  $$ select d.code, r.share::text from public.ncr_responsibilities r join public.departments d on d.id = r.department_id
     where r.ncr_id = current_setting('test.ncr_a')::uuid order by d.code $$,
  $$ values ('GR'::text, '0.5000'::text), ('RB'::text, '0.5000'::text) $$,
  'the shares are split equally between the two departments'
);
select results_eq(
  $$ select section::int, field, old_value::text, new_value::text from public.ncr_edit_history
     where ncr_id = current_setting('test.ncr_a')::uuid and field in ('departments', 'root_cause', 'followup_note', 'causes') order by section, field $$,
  $$ values (2, 'departments'::text, '["RB"]'::text, '["GR", "RB"]'::text),
            (3, 'causes'::text, '["machine"]'::text, '[]'::text),
            (3, 'root_cause'::text, '"อุณหภูมิอบไม่คงที่"'::text, null::text) $$,
  'the departments change and every cleared answer field keep their old values in the history; the follow-up note is not touched'
);
select is(
  (select count(*)::int from public.ncr_edit_history where ncr_id = current_setting('test.ncr_a')::uuid and section = 3 and new_value is null and old_value is not null),
  5,
  'the cleared section 3 fields are logged (the causes list becomes an empty list instead)'
);
select results_eq(
  $$ select action, from_status, to_status from public.ncr_status_history
     where ncr_id = current_setting('test.ncr_a')::uuid and action in ('edit_section2', 'signoff_reset', 'edit_reopen_response')
       and id > (select max(id) from public.ncr_status_history where ncr_id = current_setting('test.ncr_a')::uuid and action = 'signoff_qa') order by id $$,
  $$ values ('edit_section2'::text, 'awaiting_signoff'::text, 'awaiting_signoff'::text),
            ('signoff_reset'::text, 'awaiting_signoff'::text, 'awaiting_signoff'::text),
            ('edit_reopen_response'::text, 'awaiting_signoff'::text, 'awaiting_response'::text) $$,
  'the history records the edit, the signature reset and the return to the departments in order'
);
select is(
  (select count(*)::int from public.notifications
   where recipient_id = '7e100000-0000-0000-0000-000000000105' and action_url = '/ncr/' || current_setting('test.ncr_a')
     and title = 'NCR ส่งกลับให้แผนกตอบใหม่ เพราะแผนกที่รับผิดชอบเปลี่ยน'),
  1,
  'the newly responsible department is told the NCR is waiting for its answer'
);
set local role authenticated;

-- ส่วนที่ 3 ของใบที่ถูกส่งกลับยังไม่มีให้แก้ (ใช้ฟอร์มตอบ) แต่ผลติดตามส่วนที่ 4 ยังอยู่และ QA แก้บันทึกได้
select public.tst_act(3);
select throws_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_a')::uuid, 'แก้คำตอบให้ถูกต้อง', '{"root_cause":"สาเหตุใหม่ที่ถูกต้อง"}') $$,
  'NCR_EDIT_NOT_AVAILABLE',
  'section 3: the cleared answer cannot be edited, the respond form is used instead'
);
select public.tst_act(7);
select lives_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_a')::uuid, public.tst_v(current_setting('test.ncr_a')::uuid), 'เพิ่มรายละเอียดผลติดตามเดิม', 'ติดตามแล้ว เรียบร้อย ตรวจซ้ำรอบแรก') $$,
  'section 4: the kept follow-up note can still be edited by QA after the return'
);

-- 5. ส่วนที่ 2 ก่อนมีคำตอบ (NCR C: รอแผนกตอบ) และก่อนพิจารณา (NCR D) ---------------------------------
select public.tst_act(6);
select lives_ok(
  $$ select public.app_ncr_assign_responder(current_setting('test.ncr_c')::uuid, (select id from public.departments where code = 'RB'),
       '7e100000-0000-0000-0000-000000000103') $$,
  'the factory manager names the RB staff as the responder of NCR C'
);
reset role;
select set_config('test.c_due', (select response_due::text from public.ncr_reports where id = current_setting('test.ncr_c')::uuid), true);
set local role authenticated;
select public.tst_act(6);
select is(
  (select public.app_ncr_edit_disposition(current_setting('test.ncr_c')::uuid, public.tst_v(current_setting('test.ncr_c')::uuid), 'ให้แผนก GR ร่วมรับผิดชอบด้วย',
     array['sort'], 'คัดแยก',
     array[(select id from public.departments where code = 'GR'), (select id from public.departments where code = 'RB')]) ->> 'reopened'),
  'false',
  'section 2: adding a department before any answer only updates the departments'
);
reset role;
select ok(
  (select status = 'awaiting_response' and response_due::text = current_setting('test.c_due') from public.ncr_reports where id = current_setting('test.ncr_c')::uuid),
  'the NCR stays waiting for the answer with the same due date'
);
select results_eq(
  $$ select d.code, r.share::text, r.responder_id from public.ncr_responsibilities r join public.departments d on d.id = r.department_id
     where r.ncr_id = current_setting('test.ncr_c')::uuid order by d.code $$,
  $$ values ('GR'::text, '0.5000'::text, null::uuid), ('RB'::text, '0.5000'::text, '7e100000-0000-0000-0000-000000000103'::uuid) $$,
  'equal shares; the named RB responder is kept and the new GR department names nobody'
);
select is(
  (select count(*)::int from public.ncr_status_history where ncr_id = current_setting('test.ncr_c')::uuid and action in ('edit_reopen_response', 'signoff_reset')),
  0,
  'nothing was sent back and no signatures existed to reset'
);
select is(
  (select count(*)::int from public.notifications
   where recipient_id = '7e100000-0000-0000-0000-000000000105' and action_url = '/ncr/' || current_setting('test.ncr_c')
     and title = 'NCR เปลี่ยนแผนกที่รับผิดชอบ'),
  1,
  'the departments are told that the responsible departments changed'
);
set local role authenticated;
select public.tst_act(6);
select lives_ok(
  $$ select public.app_ncr_edit_disposition(current_setting('test.ncr_c')::uuid, public.tst_v(current_setting('test.ncr_c')::uuid), 'RB ไม่เกี่ยวข้อง เหลือเฉพาะ GR',
       array['sort'], 'คัดแยก', array[(select id from public.departments where code = 'GR')]) $$,
  'section 2: a department can be removed'
);
reset role;
select results_eq(
  $$ select d.code, r.share::text from public.ncr_responsibilities r join public.departments d on d.id = r.department_id
     where r.ncr_id = current_setting('test.ncr_c')::uuid $$,
  $$ values ('GR'::text, '1.0000'::text) $$,
  'only GR remains with the full share'
);
set local role authenticated;
select public.tst_act(5);
select throws_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_c')::uuid, 'แก้คำตอบให้ถูกต้อง', '{"root_cause":"สาเหตุใหม่ที่ถูกต้อง"}') $$,
  'NCR_EDIT_NOT_AVAILABLE',
  'section 3: before the first answer the respond form is used, not the edit'
);

select public.tst_act(6);
select throws_ok(
  $$ select public.app_ncr_edit_disposition(current_setting('test.ncr_d')::uuid, public.tst_v(current_setting('test.ncr_d')::uuid), 'แก้ความเห็นให้ถูก',
       array['sort'], null, array[(select id from public.departments where code = 'RB')]) $$,
  'NCR_EDIT_NOT_AVAILABLE',
  'section 2: before the factory manager decided, the normal disposition form is used'
);
select public.tst_act(1);
select is(
  (select public.tst_edit1(current_setting('test.ncr_d')::uuid, 'ชื่อสินค้าพิมพ์ผิด', '{"product_name":"NCRE_D ที่ถูกต้อง"}') ->> 'signoff_reset'),
  'false',
  'section 1: the reporter can edit before the decision; no sign-off is touched'
);
reset role;
select is(
  (select status from public.ncr_reports where id = current_setting('test.ncr_d')::uuid),
  'awaiting_disposition',
  'the NCR still waits for the factory manager'
);
set local role authenticated;

-- ผลดำเนินการจริงที่บันทึกไว้ (ncr_outcomes) ต้องไม่เกินจำนวนทั้งหมด: ลดจำนวนทั้งหมดต่ำกว่าไม่ได้ (กติกาเดียวกับ app_ncr_save_outcome)
select public.tst_act(8);
select lives_ok(
  $$ select public.app_ncr_save_outcome(current_setting('test.ncr_d')::uuid, jsonb_build_object('result_date', ((now() at time zone 'Asia/Bangkok')::date)::text,
       'result_status', 'draft', 'qty_sorted', 10, 'qty_repaired', 10, 'qty_scrapped', 5, 'qty_returned', 5, 'qty_accepted', 10, 'downtime_hours', 0, 'cost_reviewed', false)) $$,
  'the QA manager records an actual outcome: sorted 10, handled 30 in total'
);
select public.tst_act(1);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_d')::uuid, 'ลดจำนวนทั้งหมดให้ตรงใบส่งของ', '{"qty_total":5,"qty_defect":5,"qty_sampled":null,"qty_returned":null}') $$,
  'OUTCOME_EXCEEDS_LOT',
  'section 1: a total below the sorted quantity of the recorded outcome is rejected'
);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_d')::uuid, 'ลดจำนวนทั้งหมดให้ตรงใบส่งของ', '{"qty_total":25,"qty_defect":5,"qty_sampled":null,"qty_returned":null}') $$,
  'OUTCOME_EXCEEDS_LOT',
  'section 1: a total below repaired + scrapped + returned + accepted of the recorded outcome is rejected'
);
select is(
  (select qty_total from public.ncr_reports where id = current_setting('test.ncr_d')::uuid),
  100.000,
  'the rejected edits left the total untouched'
);
select lives_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_d')::uuid, 'ลดจำนวนทั้งหมดให้ตรงใบส่งของ', '{"qty_total":30,"qty_defect":5,"qty_sampled":null,"qty_returned":null}') $$,
  'section 1: a total equal to the recorded outcome is allowed'
);
select lives_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_d')::uuid, 'ประเภทข้อบกพร่องเลือกผิด', '{"defect_type_code":"SURF"}') $$,
  'section 1: the defect type is changed'
);
reset role;
select results_eq(
  $$ select old_value ->> 'code', new_value ->> 'code', (new_value ->> 'name') = (select name_th from public.ncr_defect_types where code = 'SURF')
     from public.ncr_edit_history where ncr_id = current_setting('test.ncr_d')::uuid and field = 'defect_type' $$,
  $$ values ('DIM'::text, 'SURF'::text, true) $$,
  'the history compares defect types by code and keeps the name for display'
);
set local role authenticated;

-- 6. ส่วนที่ 3 (NCR B: รอข้อมูลเพิ่มเติม มีคำขอค้างและลายเซ็น QA) -------------------------------------
select public.tst_act(5);
select throws_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_b')::uuid, 'แก้คำตอบให้ถูกต้อง', '{"root_cause":"สาเหตุใหม่ที่ถูกต้อง"}') $$,
  'NOT_AUTHORIZED',
  'section 3: a department that is not responsible cannot edit the answer'
);
select public.tst_act(11);
select throws_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_b')::uuid, 'แก้คำตอบให้ถูกต้อง', '{"root_cause":"สาเหตุใหม่ที่ถูกต้อง"}') $$,
  'NOT_AUTHORIZED',
  'section 3: an unrelated department cannot edit the answer'
);
select public.tst_act(7);
select throws_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_b')::uuid, 'แก้คำตอบให้ถูกต้อง', '{"root_cause":"สาเหตุใหม่ที่ถูกต้อง"}') $$,
  'NOT_AUTHORIZED',
  'section 3: QA cannot edit the department answer'
);
select public.tst_act(6);
select throws_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_b')::uuid, 'แก้คำตอบให้ถูกต้อง', '{"root_cause":"สาเหตุใหม่ที่ถูกต้อง"}') $$,
  'NOT_AUTHORIZED',
  'section 3: the factory manager cannot edit the department answer'
);
select public.tst_act(3);
select throws_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_b')::uuid, 'x', '{"root_cause":"สาเหตุใหม่ที่ถูกต้อง"}') $$,
  'NCR_EDIT_REASON_REQUIRED',
  'section 3: a short reason is rejected'
);
select throws_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_b')::uuid, 'แก้คำตอบให้ถูกต้อง') $$,
  'NCR_EDIT_NO_CHANGE',
  'section 3: the same answer changes nothing'
);
select throws_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_b')::uuid, 'แก้คำตอบให้ถูกต้อง', '{"causes":[]}') $$,
  'INVALID_CAUSES',
  'section 3: at least one cause is required'
);
select throws_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_b')::uuid, 'แก้คำตอบให้ถูกต้อง', '{"causes":["bogus"]}') $$,
  'INVALID_CAUSES',
  'section 3: an unknown cause is rejected'
);
select throws_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_b')::uuid, 'แก้คำตอบให้ถูกต้อง', '{"root_cause":"abc"}') $$,
  'INVALID_ROOT_CAUSE',
  'section 3: a root cause under five characters is rejected'
);
select throws_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_b')::uuid, 'แก้คำตอบให้ถูกต้อง', '{"correction":"abc"}') $$,
  'INVALID_CORRECTION',
  'section 3: a correction under five characters is rejected'
);
select throws_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_b')::uuid, 'แก้คำตอบให้ถูกต้อง', '{"prevention":"abc"}') $$,
  'INVALID_PREVENTION',
  'section 3: a prevention under five characters is rejected'
);
select throws_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_b')::uuid, 'แก้คำตอบให้ถูกต้อง', '{"prevention":null}') $$,
  'NCR_EDIT_PREVENTION_REQUIRED',
  'section 3: prevention cannot be removed once QA has closed the issue and signing started'
);
select throws_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_b')::uuid, 'แก้คำตอบให้ถูกต้อง', '{"correction_due":"2000-01-01"}') $$,
  'INVALID_DUE_DATE',
  'section 3: a due date before the issue date is rejected'
);
select throws_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_b')::uuid, 'แก้คำตอบให้ถูกต้อง', '{"prevention_due":null}') $$,
  'INVALID_DUE_DATE',
  'section 3: both due dates are required'
);

reset role;
select is(
  (select count(*)::int from public.ncr_edit_history where ncr_id = current_setting('test.ncr_b')::uuid),
  0,
  'rejected section 3 edits wrote nothing'
);
select ok(
  (select status = 'awaiting_info' from public.ncr_reports where id = current_setting('test.ncr_b')::uuid)
    and exists (select 1 from public.ncr_info_requests where ncr_id = current_setting('test.ncr_b')::uuid and answered_at is null),
  'the information request is still open after the rejected edits'
);
set local role authenticated;

select public.tst_act(3);
select is(
  (select public.tst_edit3(current_setting('test.ncr_b')::uuid, 'แก้สาเหตุหลังตรวจเครื่องซ้ำ',
     jsonb_build_object('causes', jsonb_build_array('machine', 'method'), 'root_cause', 'อุณหภูมิอบไม่คงที่และขั้นตอนตั้งเครื่องไม่ชัด',
                        'correction_due', ((now() at time zone 'Asia/Bangkok')::date + 30)::text)) ->> 'signoff_reset'),
  'true',
  'section 3: the responder edits while an information request is open and the signatures are reset'
);
reset role;
select results_eq(
  $$ select field, old_value::text, new_value::text from public.ncr_edit_history
     where ncr_id = current_setting('test.ncr_b')::uuid and section = 3 order by field $$,
  $$ values ('causes'::text, '["machine"]'::text, '["machine", "method"]'::text),
            ('correction_due'::text, '"' || ((now() at time zone 'Asia/Bangkok')::date + 5)::text || '"', '"' || ((now() at time zone 'Asia/Bangkok')::date + 30)::text || '"'),
            ('root_cause'::text, '"อุณหภูมิอบไม่คงที่"'::text, '"อุณหภูมิอบไม่คงที่และขั้นตอนตั้งเครื่องไม่ชัด"'::text) $$,
  'section 3 history lists the causes, the due date and the root cause'
);
select ok(
  (select status = 'awaiting_info' and signoff_qa_at is null and signoff_qa_by is null and signoff_factory_at is null and signoff_gm_at is null
          and prevention = 'ปรับตั้งเครื่องอบ' and responded_at is not null
   from public.ncr_reports where id = current_setting('test.ncr_b')::uuid),
  'the NCR stays at awaiting_info with no signatures; the rest of the answer stays'
);
select ok(
  (select answered_at is null and answered_by is null and answer_note is null
   from public.ncr_info_requests where ncr_id = current_setting('test.ncr_b')::uuid),
  'the information request is left open: the edit does not answer or close it'
);
select results_eq(
  $$ select action, from_status, to_status from public.ncr_status_history
     where ncr_id = current_setting('test.ncr_b')::uuid and action in ('edit_section3', 'signoff_reset') order by id $$,
  $$ values ('edit_section3'::text, 'awaiting_info'::text, 'awaiting_info'::text),
            ('signoff_reset'::text, 'awaiting_info'::text, 'awaiting_info'::text) $$,
  'the history shows the edit and the signature reset, both without a status change'
);
set local role authenticated;

-- ระหว่างรอข้อมูลเพิ่มเติมแก้ได้เฉพาะส่วนที่ 3: ผู้ที่มีสิทธิ์ของส่วนอื่นก็แก้ไม่ได้
select public.tst_act(1);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_b')::uuid, 'แก้ชื่อสินค้าให้ถูก', '{"product_name":"สินค้าใหม่"}') $$,
  'NCR_EDIT_NOT_AVAILABLE',
  'section 1: the reporter cannot edit while the NCR waits for information'
);
select public.tst_act(6);
select throws_ok(
  $$ select public.app_ncr_edit_disposition(current_setting('test.ncr_b')::uuid, public.tst_v(current_setting('test.ncr_b')::uuid), 'แก้ความเห็นให้ถูก',
       array['sort', 'scrap'], 'คัดแยก', array[(select id from public.departments where code = 'RB')]) $$,
  'NCR_EDIT_NOT_AVAILABLE',
  'section 2: the factory manager cannot edit while the NCR waits for information'
);
select public.tst_act(7);
select throws_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_b')::uuid, public.tst_v(current_setting('test.ncr_b')::uuid), 'แก้บันทึกให้ถูก', 'บันทึกใหม่') $$,
  'NCR_EDIT_NOT_AVAILABLE',
  'section 4: QA cannot edit while the NCR waits for information'
);

-- แผนกตอบข้อมูลเพิ่มเติมตามปกติ: ใบกลับไปรอลงนาม ลายเซ็นที่ล้างแล้วทำให้ลงนามเริ่มที่ ผจก.แผนก QA
select public.tst_act(3);
select lives_ok(
  $$ select public.app_ncr_answer_info(current_setting('test.ncr_b')::uuid, 'ส่งผลวัดเพิ่มเติมของล็อตนี้แล้ว') $$,
  'the department answers the open request as usual'
);
reset role;
select ok(
  (select status = 'awaiting_signoff' and signoff_qa_at is null and signoff_factory_at is null and signoff_gm_at is null
   from public.ncr_reports where id = current_setting('test.ncr_b')::uuid)
    and (select answered_at is not null and answer_note = 'ส่งผลวัดเพิ่มเติมของล็อตนี้แล้ว' from public.ncr_info_requests where ncr_id = current_setting('test.ncr_b')::uuid),
  'answering returns the NCR to awaiting_signoff with the request answered and no signatures'
);
select is(
  (select title from public.notifications where action_url = '/ncr/' || current_setting('test.ncr_b') and title like 'NCR ได้รับข้อมูลเพิ่มเติมแล้ว%'
   and recipient_id = '7e100000-0000-0000-0000-000000000108'),
  'NCR ได้รับข้อมูลเพิ่มเติมแล้ว รอลงนามต่อ',
  'app_ncr_answer_info notifies the QA manager where signing restarts (20270124010000; details in ncr_edit_followups.test.sql)'
);
select is(
  (select title from public.notifications where action_url = '/ncr/' || current_setting('test.ncr_b') and title like 'NCR ได้รับข้อมูลเพิ่มเติมแล้ว%'
   and recipient_id = '7e100000-0000-0000-0000-000000000106'),
  'NCR ได้รับข้อมูลเพิ่มเติมแล้ว (ลายเซ็นถูกล้างจากการแก้ไข เริ่มลงนามใหม่ที่ ผจก.แผนก QA)',
  'the factory manager who asked is told that the signatures were cleared and signing restarts at the QA manager'
);
set local role authenticated;
select public.tst_act(6);
select throws_ok(
  $$ select public.app_ncr_signoff(current_setting('test.ncr_b')::uuid) $$,
  'NOT_AUTHORIZED',
  'the factory manager who asked cannot sign first: signing restarts at the QA manager'
);
select public.tst_act(8);
select lives_ok(
  $$ select public.app_ncr_signoff(current_setting('test.ncr_b')::uuid) $$,
  'the QA manager signs first again'
);

-- 6.1 ส่วนที่ 4 (NCR B: หลัง QA ติดตามแล้ว)
select public.tst_act(1);
select throws_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_b')::uuid, public.tst_v(current_setting('test.ncr_b')::uuid), 'แก้บันทึกให้ถูก', 'บันทึกใหม่') $$,
  'NOT_AUTHORIZED',
  'section 4: the reporter cannot edit the follow-up note'
);
select public.tst_act(3);
select throws_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_b')::uuid, public.tst_v(current_setting('test.ncr_b')::uuid), 'แก้บันทึกให้ถูก', 'บันทึกใหม่') $$,
  'NOT_AUTHORIZED',
  'section 4: the responsible department cannot edit the follow-up note'
);
select public.tst_act(6);
select throws_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_b')::uuid, public.tst_v(current_setting('test.ncr_b')::uuid), 'แก้บันทึกให้ถูก', 'บันทึกใหม่') $$,
  'NOT_AUTHORIZED',
  'section 4: the factory manager cannot edit the follow-up note'
);
select public.tst_act(7);
select throws_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_b')::uuid, public.tst_v(current_setting('test.ncr_b')::uuid), 'a', 'บันทึกใหม่') $$,
  'NCR_EDIT_REASON_REQUIRED',
  'section 4: a short reason is rejected'
);
select throws_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_b')::uuid, now() - interval '1 day', 'แก้บันทึกให้ถูก', 'บันทึกใหม่') $$,
  'NCR_EDIT_CONFLICT',
  'section 4: a stale version is rejected'
);
select throws_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_b')::uuid, public.tst_v(current_setting('test.ncr_b')::uuid), 'แก้บันทึกให้ถูก', ' ติดตามแล้ว เรียบร้อย ') $$,
  'NCR_EDIT_NO_CHANGE',
  'section 4: the same note (ignoring spaces) changes nothing'
);
select throws_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_b')::uuid, public.tst_v(current_setting('test.ncr_b')::uuid), 'แก้บันทึกให้ถูก', repeat('ก', 2001)) $$,
  'INVALID_NOTE',
  'section 4: a note over 2000 characters is rejected'
);
select is(
  (select public.app_ncr_edit_followup(current_setting('test.ncr_b')::uuid, public.tst_v(current_setting('test.ncr_b')::uuid), 'เพิ่มผลตรวจที่ลืมบันทึก', 'ติดตามแล้ว เรียบร้อย ผลวัดผ่านเกณฑ์') ->> 'signoff_reset'),
  'true',
  'section 4: any QA employee edits the note; the QA signature given again is reset'
);
reset role;
select results_eq(
  $$ select section::int, field, old_value::text, new_value::text from public.ncr_edit_history
     where ncr_id = current_setting('test.ncr_b')::uuid and section = 4 $$,
  $$ values (4, 'followup_note'::text, '"ติดตามแล้ว เรียบร้อย"'::text, '"ติดตามแล้ว เรียบร้อย ผลวัดผ่านเกณฑ์"'::text) $$,
  'section 4 history holds the old and the new note'
);
select is(
  (select followup_note from public.ncr_reports where id = current_setting('test.ncr_b')::uuid),
  'ติดตามแล้ว เรียบร้อย ผลวัดผ่านเกณฑ์',
  'the follow-up note is updated'
);
set local role authenticated;

-- 7. ส่วนที่ 3/4 ก่อนถึงขั้นของมัน และใบที่ QA ส่งกลับ (NCR E, F) ---------------------------------------
select public.tst_act(7);
select throws_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_e')::uuid, public.tst_v(current_setting('test.ncr_e')::uuid), 'แก้บันทึกให้ถูก', 'บันทึกใหม่') $$,
  'NCR_EDIT_NOT_AVAILABLE',
  'section 4: before QA followed up the follow-up form is used'
);
select public.tst_act(4);
select is(
  (select public.tst_edit3(current_setting('test.ncr_e')::uuid, 'แก้สาเหตุหลังตรวจเครื่องซ้ำ', '{"root_cause":"สาเหตุที่ตรวจพบใหม่: ฮีตเตอร์เสีย"}') ->> 'signoff_reset'),
  'false',
  'section 3: a department manager of the responsible department edits while waiting for QA (no signatures yet)'
);
reset role;
select ok(
  (select status = 'awaiting_followup' and root_cause = 'สาเหตุที่ตรวจพบใหม่: ฮีตเตอร์เสีย' from public.ncr_reports where id = current_setting('test.ncr_e')::uuid),
  'the NCR stays waiting for QA with the new root cause'
);
select is(
  (select count(*)::int from public.ncr_status_history where ncr_id = current_setting('test.ncr_e')::uuid and action = 'signoff_reset'),
  0,
  'no sign-off reset is logged while nobody has signed'
);
set local role authenticated;
select public.tst_act(3);
select lives_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_e')::uuid, 'ถอนแนวทางป้องกัน ต้องทบทวนก่อนส่งใหม่', '{"prevention":null}') $$,
  'section 3: prevention may be removed while the NCR waits for QA'
);
reset role;
select ok(
  (select prevention is null and prevention_due is not null from public.ncr_reports where id = current_setting('test.ncr_e')::uuid),
  'the prevention is empty again and its due date is kept for the reminder'
);
set local role authenticated;
select public.tst_act(7);
select throws_ok(
  $$ select public.app_ncr_followup(current_setting('test.ncr_e')::uuid, 'close', null) $$,
  'NCR_PREVENTION_REQUIRED',
  'QA still cannot close the issue without a prevention (existing rule keeps holding)'
);

-- NCR F: QA ส่งกลับให้แผนกแก้ไขคำตอบ
select public.tst_act(7);
select lives_ok(
  $$ select public.app_ncr_followup(current_setting('test.ncr_f')::uuid, 'return', 'ข้อมูลไม่ครบ ให้เพิ่มผลวัด') $$,
  'QA sends NCR F back to the department'
);
select public.tst_act(3);
select throws_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_f')::uuid, 'แก้คำตอบให้ถูกต้อง', '{"root_cause":"สาเหตุใหม่ที่ถูกต้อง"}') $$,
  'NCR_EDIT_NOT_AVAILABLE',
  'section 3: an answer that QA sent back is answered again with the respond form, not edited'
);
select public.tst_act(7);
select lives_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_f')::uuid, public.tst_v(current_setting('test.ncr_f')::uuid), 'ระบุเหตุผลที่ส่งกลับให้ชัดเจน', 'ข้อมูลไม่ครบ ให้เพิ่มผลวัดและรูปถ่าย') $$,
  'section 4: QA clarifies the note of a returned NCR'
);
select throws_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_f')::uuid, public.tst_v(current_setting('test.ncr_f')::uuid), 'ลบบันทึกที่ไม่ต้องการ', null) $$,
  'NCR_RETURN_NOTE_REQUIRED',
  'section 4: a returned NCR must keep a reason in the note'
);
reset role;
select ok(
  (select status = 'awaiting_response' and followup_note = 'ข้อมูลไม่ครบ ให้เพิ่มผลวัดและรูปถ่าย' from public.ncr_reports where id = current_setting('test.ncr_f')::uuid),
  'the returned NCR keeps its status and shows the new note'
);
set local role authenticated;

-- ผู้ตอบที่ระบุไว้: คนอื่นในแผนกเดียวกัน (แม้เป็น ผจก.แผนก) แก้คำตอบไม่ได้ (NCR I: รอ QA ติดตาม)
select public.tst_act(6);
select lives_ok(
  $$ select public.app_ncr_assign_responder(current_setting('test.ncr_i')::uuid, (select id from public.departments where code = 'RB'),
       '7e100000-0000-0000-0000-000000000103') $$,
  'the factory manager names the RB staff as the responder of NCR I'
);
select public.tst_act(4);
select throws_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_i')::uuid, 'แก้สาเหตุหลังตรวจเครื่องซ้ำ', '{"root_cause":"สาเหตุที่ตรวจพบใหม่: ฮีตเตอร์เสีย"}') $$,
  'NOT_AUTHORIZED',
  'section 3: another member of the same department, even its manager, cannot edit when somebody else is named'
);
select public.tst_act(3);
select lives_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_i')::uuid, 'แก้สาเหตุหลังตรวจเครื่องซ้ำ', '{"root_cause":"สาเหตุที่ตรวจพบใหม่: ฮีตเตอร์เสีย"}') $$,
  'section 3: the named responder can edit'
);

-- 8. ใบที่ปิดหรือยกเลิกถูกล็อก ---------------------------------------------------------------
reset role;
select public.tst_act(6);
select public.app_ncr_signoff(current_setting('test.ncr_g')::uuid);
select public.tst_act(9);
select public.app_ncr_signoff(current_setting('test.ncr_g')::uuid);
select public.tst_act(8);
select public.app_ncr_cancel(current_setting('test.ncr_h')::uuid, 'ออกใบซ้ำ ยกเลิก');
select is(
  (select status from public.ncr_reports where id = current_setting('test.ncr_g')::uuid),
  'closed',
  'NCR G is closed by the three sign-offs'
);
set local role authenticated;

select public.tst_act(1);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_g')::uuid, 'แก้ชื่อสินค้าให้ถูก', '{"product_name":"สินค้าใหม่"}', now()) $$,
  'NCR_LOCKED',
  'section 1: a closed NCR cannot be edited'
);
select public.tst_act(6);
select throws_ok(
  $$ select public.app_ncr_edit_disposition(current_setting('test.ncr_g')::uuid, now(), 'แก้ความเห็นให้ถูก',
       array['scrap'], null, array[(select id from public.departments where code = 'RB')]) $$,
  'NCR_LOCKED',
  'section 2: a closed NCR cannot be edited'
);
select public.tst_act(3);
select throws_ok(
  $$ select public.tst_edit3(current_setting('test.ncr_g')::uuid, 'แก้คำตอบให้ถูกต้อง', '{"root_cause":"สาเหตุใหม่ที่ถูกต้อง"}') $$,
  'NCR_LOCKED',
  'section 3: a closed NCR cannot be edited'
);
select public.tst_act(7);
select throws_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_g')::uuid, now(), 'แก้บันทึกให้ถูก', 'บันทึกใหม่') $$,
  'NCR_LOCKED',
  'section 4: a closed NCR cannot be edited'
);
select public.tst_act(1);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_h')::uuid, 'แก้ชื่อสินค้าให้ถูก', '{"product_name":"สินค้าใหม่"}') $$,
  'NCR_LOCKED',
  'section 1: a cancelled NCR cannot be edited'
);
select throws_ok(
  $$ select public.tst_edit1(gen_random_uuid(), 'แก้ชื่อสินค้าให้ถูก', '{"product_name":"สินค้าใหม่"}') $$,
  'NCR_NOT_FOUND',
  'an unknown NCR is not found'
);
select public.tst_act(6);
select throws_ok(
  $$ select public.app_ncr_edit_disposition(gen_random_uuid(), now(), 'แก้ความเห็นให้ถูก', array['scrap'], null, array[(select id from public.departments where code = 'RB')]) $$,
  'NCR_NOT_FOUND',
  'section 2: an unknown NCR is not found'
);

-- 9. RLS และ grants ของประวัติการแก้ไข ------------------------------------------------------------
select public.tst_act(1);
select ok(
  (select count(*) > 0 from public.ncr_edit_history where ncr_id = current_setting('test.ncr_a')::uuid),
  'the reporter reads the edit history of the NCR'
);
select public.tst_act(3);
select ok(
  (select count(*) > 0 from public.ncr_edit_history where ncr_id = current_setting('test.ncr_b')::uuid),
  'the responsible department reads the edit history of the NCR'
);
select public.tst_act(8);
select ok(
  (select count(*) > 0 from public.ncr_edit_history where ncr_id = current_setting('test.ncr_b')::uuid),
  'QA reads the edit history of the NCR'
);
select public.tst_act(11);
select is(
  (select count(*)::int from public.ncr_edit_history),
  0,
  'an employee of an unrelated department sees no edit history'
);
select public.tst_act(2);
select is(
  (select count(*)::int from public.ncr_edit_history where ncr_id = current_setting('test.ncr_a')::uuid),
  0,
  'another employee who is not the reporter sees no edit history of this NCR'
);
select public.tst_act(6);
select throws_ok(
  $$ insert into public.ncr_edit_history (ncr_id, section, field, old_value, new_value, reason, edited_by)
     values (current_setting('test.ncr_a')::uuid, 1, 'product_name', '"a"', '"b"', 'แก้ตรง', '7e100000-0000-0000-0000-000000000106') $$,
  '42501',
  'permission denied for table ncr_edit_history',
  'nobody inserts edit history directly, not even the factory manager'
);
select throws_ok(
  $$ update public.ncr_edit_history set reason = 'แก้ประวัติ' where ncr_id = current_setting('test.ncr_a')::uuid $$,
  '42501',
  'permission denied for table ncr_edit_history',
  'nobody rewrites edit history directly'
);
select throws_ok(
  $$ delete from public.ncr_edit_history where ncr_id = current_setting('test.ncr_a')::uuid $$,
  '42501',
  'permission denied for table ncr_edit_history',
  'nobody deletes edit history directly'
);
select throws_ok(
  $$ update public.ncr_reports set product_name = 'แก้ตรง' where id = current_setting('test.ncr_a')::uuid $$,
  '42501',
  'permission denied for table ncr_reports',
  'the NCR itself still cannot be changed by writing the table'
);

reset role;
set local role anon;
select throws_ok(
  $$ select count(*) from public.ncr_edit_history $$,
  '42501',
  'permission denied for table ncr_edit_history',
  'anon cannot read the edit history'
);
select throws_ok(
  $$ select public.app_ncr_edit_followup(gen_random_uuid(), now(), 'แก้บันทึกให้ถูก', 'บันทึกใหม่') $$,
  '42501',
  'permission denied for function app_ncr_edit_followup',
  'anon cannot call the edit RPCs'
);
reset role;

-- audit: ตารางประวัติมี trigger บันทึก audit_logs
select ok(
  exists (select 1 from public.audit_logs where entity_type = 'ncr_edit_history' and action = 'INSERT'),
  'edit history rows are written to the audit log'
);
select ok(
  exists (select 1 from pg_trigger t where t.tgrelid = 'public.ncr_edit_history'::regclass and t.tgname = 'ncr_edit_history_sandbox_scope' and not t.tgisinternal)
    and exists (select 1 from pg_trigger t where t.tgrelid = 'public.ncr_edit_history'::regclass and t.tgname = 'ncr_edit_history_audit' and not t.tgisinternal),
  'the history table has the audit and the sandbox scope triggers like the other NCR child tables'
);

-- ด่าน lab-only: บัญชี MNPLAB001 (ทั้งที่เป็น ผจก. QA ที่แก้ได้ถ้าไม่มีด่าน) เรียก RPC ทั้งสี่ตัวไม่ได้
set local role authenticated;
select public.tst_act(13);
select throws_ok(
  $$ select public.app_ncr_edit_report(current_setting('test.ncr_a')::uuid, now(), 'เหตุผลทดสอบ', null, 'สินค้าใหม่', null, null, null, null,
       100, null, 10, null, 'ท่อน', 'in_process', 'DIM', 'รูในใหญ่เกินสเปค 10±0.5mm วัดได้ 11.2mm') $$,
  'LAB_ONLY_ACCOUNT',
  'a lab-only account cannot edit section 1'
);
select throws_ok(
  $$ select public.app_ncr_edit_disposition(current_setting('test.ncr_a')::uuid, now(), 'เหตุผลทดสอบ', array['scrap'], null, array[(select id from public.departments where code = 'RB')]) $$,
  'LAB_ONLY_ACCOUNT',
  'a lab-only account cannot edit section 2'
);
select throws_ok(
  $$ select public.app_ncr_edit_response(current_setting('test.ncr_a')::uuid, now(), 'เหตุผลทดสอบ', array['machine'], 'สาเหตุทดสอบ', 'แก้ไขทดสอบ', null, current_date, current_date) $$,
  'LAB_ONLY_ACCOUNT',
  'a lab-only account cannot edit section 3'
);
select throws_ok(
  $$ select public.app_ncr_edit_followup(current_setting('test.ncr_a')::uuid, now(), 'เหตุผลทดสอบ', 'บันทึกใหม่') $$,
  'LAB_ONLY_ACCOUNT',
  'a lab-only account cannot edit section 4'
);
select is(
  (select count(*)::int from public.ncr_edit_history),
  0,
  'and the lab-only account cannot read the edit history (restrictive policy)'
);
reset role;

-- 10. โหมดทดสอบ ---------------------------------------------------------------------------------
set local role authenticated;
select public.tst_act(10);
select lives_ok(
  $$ select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid) $$,
  'the admin enters the sandbox as the RB staff persona'
);
select lives_ok(
  $$ select set_config('test.ncr_t1', public.app_ncr_issue('NCRE_T1', 100, 10, 'ชิ้น', 'in_process', 'DIM', 'ทดสอบโหมดทดสอบ: รูในใหญ่เกินสเปค')->>'id', true) $$,
  'the persona issues a test NCR'
);
select lives_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_t1')::uuid, 'ชื่อสินค้าของใบทดสอบพิมพ์ผิด', '{"product_name":"NCRE_T1 แก้ไขแล้ว"}') $$,
  'the persona reporter edits the test NCR in the sandbox'
);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_a')::uuid, 'แก้ชื่อสินค้าให้ถูก', '{"product_name":"สินค้าใหม่"}') $$,
  'SANDBOX_SCOPE_MISMATCH',
  'a persona cannot edit a real NCR'
);
select lives_ok(
  $$ select public.app_sandbox_enter(current_setting('test.p_sbx_ft_fm')::uuid) $$,
  'switch to the factory manager persona'
);
select throws_ok(
  $$ select public.app_ncr_edit_disposition(current_setting('test.ncr_c')::uuid, now(), 'แก้ความเห็นให้ถูก', array['scrap'], null, array[(select id from public.departments where code = 'GR')]) $$,
  'SANDBOX_SCOPE_MISMATCH',
  'the factory manager persona cannot edit the disposition of a real NCR'
);
select lives_ok(
  $$ select public.app_sandbox_exit() $$,
  'the admin leaves the sandbox'
);
select public.tst_act(1);
select throws_ok(
  $$ select public.tst_edit1(current_setting('test.ncr_t1')::uuid, 'แก้ชื่อสินค้าให้ถูก', '{"product_name":"สินค้าใหม่"}') $$,
  'SANDBOX_SCOPE_MISMATCH',
  'a real employee cannot edit a test NCR'
);
reset role;
select is(
  (select count(*)::int from public.ncr_edit_history where ncr_id = current_setting('test.ncr_t1')::uuid),
  1,
  'the test NCR has exactly the persona edit in its history'
);
select is(
  (select count(*)::int from public.notifications where action_url = '/ncr/' || current_setting('test.ncr_t1')),
  0,
  'the test NCR notifies nobody'
);

-- ล้าง audit ของใบทดสอบ (private.purge_test_audit_logs) รู้จักประวัติการแก้ไข: ลบของใบทดสอบ ไม่แตะของใบจริง
select ok(
  (select count(*) > 0 from public.audit_logs where entity_type = 'ncr_edit_history' and metadata -> 'new' ->> 'ncr_id' = current_setting('test.ncr_t1')),
  'the test NCR edit history has audit rows before the purge'
);
select lives_ok(
  $$ select private.purge_test_audit_logs() $$,
  'the test audit purge runs'
);
select is(
  (select count(*)::int from public.audit_logs where entity_type = 'ncr_edit_history' and metadata -> 'new' ->> 'ncr_id' = current_setting('test.ncr_t1')),
  0,
  'it removed the audit rows of the test NCR edit history'
);
select ok(
  (select count(*) > 0 from public.audit_logs where entity_type = 'ncr_edit_history' and metadata -> 'new' ->> 'ncr_id' = current_setting('test.ncr_a')),
  'and kept those of the real NCR'
);

-- ล้างข้อมูลทดสอบ: ประวัติการแก้ไขของใบทดสอบถูกลบตามใบ (cascade) ไม่ค้างและไม่ทำให้การล้างล้ม
set local role authenticated;
select public.tst_act(10);
select lives_ok(
  $$ select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid) $$,
  'the admin enters the sandbox again to clear the test data'
);
select lives_ok(
  $$ select public.app_sandbox_purge_ncr() $$,
  'clearing the test NCRs works although one has an edit history'
);
select lives_ok(
  $$ select public.app_sandbox_exit() $$,
  'the admin leaves the sandbox'
);
reset role;
select is(
  (select count(*)::int from public.ncr_edit_history where ncr_id = current_setting('test.ncr_t1')::uuid)
    + (select count(*)::int from public.ncr_reports where id = current_setting('test.ncr_t1')::uuid),
  0,
  'the test NCR and its edit history are gone'
);

select * from finish();
rollback;
