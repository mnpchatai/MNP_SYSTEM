-- ทดสอบไฟล์ผลงานที่ IT แนบตอนส่งงานของใบแจ้งซ่อมคอมพิวเตอร์ (20270120010000_itrp_completion_files.sql)
--   A) โครงสร้าง: คอลัมน์ report_id + FK + constraint ผูกได้อย่างเดียว, RPC ใหม่ SECURITY DEFINER + search_path ว่าง + anon เรียกไม่ได้ + ด่าน lab-only
--   B) สิทธิ์: เฉพาะผู้ดูแลงาน IT · เฉพาะใบที่เพิ่งส่งงาน (it_closed) · เฉพาะบันทึกการซ่อมชุดล่าสุด · ภายใน 30 นาที · ≤10 ไฟล์ต่อการส่งงาน
--   C) Storage policy: IT อัปโหลดใต้โฟลเดอร์ของใบได้เฉพาะช่วงนั้น · ผู้แจ้ง/คนอื่นอัปโหลดไฟล์ผลงานไม่ได้ · ผู้แจ้งอ่านไฟล์ผลงานได้
--   D) get_detail: ไฟล์ผลงานอยู่ใน repair_report(s)[].attachments ไม่ปนกับไฟล์ตอนแจ้ง · ส่งงานรอบสองมีไฟล์ของตัวเอง
--   E) เพิ่มได้อย่างเดียว · โหมดทดสอบใช้บัคเก็ตทดสอบ และล้างข้อมูลทดสอบไม่ติด FK
-- ผู้ใช้ทดสอบเป็นบัญชีจริงใหม่ (ITC-*) ในแผนก ZXA/ZXB ที่สร้างในไฟล์นี้ · persona SBX-IT-* มาจาก migration ใบสั่งงาน IT, SBX-ZX-* สร้างในไฟล์นี้
begin;

create extension if not exists pgtap with schema extensions;
select plan(79);

create function pg_temp.sub(n integer) returns text language sql as $$
  select format('{"sub":"2d900000-0000-0000-0000-%s","role":"authenticated"}', lpad(n::text, 12, '0')) $$;
create function pg_temp.uid(n integer) returns text language sql as $$ select '2d900000-0000-0000-0000-' || lpad(n::text, 12, '0') $$;
create function pg_temp.new_req() returns text language sql as $$
  select (select id::text from public.app_itrp_create(null, 'PC-01', 'repair', null, 'computer', null, 'เปิดเครื่องไม่ติด', false)) $$;
-- ชื่อไฟล์ <uuid>.<นามสกุล> จากเลขลำดับ (prefix p ทำให้แต่ละหมวดไม่ชนกัน)
create function pg_temp.fn(p text, n integer, ext text default 'pdf') returns text language sql as $$
  select p || '0000-0000-0000-' || lpad(n::text, 12, '0') || '.' || ext $$;
-- อัปโหลดเข้า Storage ตามสิทธิ์ของ role ปัจจุบัน (ผ่าน policy จริง)
create function pg_temp.up(p_bucket text, p_name text, p_owner integer, p_meta jsonb default '{"size": 100, "mimetype": "application/pdf"}') returns void language sql as $$
  insert into storage.objects (bucket_id, name, owner_id, metadata) values (p_bucket, p_name, pg_temp.uid(p_owner), p_meta) $$;
-- ลงทะเบียนไฟล์ผลงาน (path = <ใบ>/<ชื่อไฟล์>)
create function pg_temp.reg(p_req text, p_report text, p_file text, p_label text default 'งาน.pdf') returns uuid language sql as $$
  select public.app_itrp_add_report_attachment(p_req::uuid, p_report::uuid, p_req || '/' || p_file, p_label, 'application/pdf', 1) $$;
-- พาใบที่แจ้งแล้ว (ผู้แจ้งแผนก ZXA) ให้อนุมัติครบ เริ่มทำ และส่งงาน · คืน id ของบันทึกการซ่อม · ผู้ใช้ปัจจุบันถูกตั้งกลับเป็น IT admin (sub 4)
create function pg_temp.deliver(p_req text) returns text language plpgsql as $$
declare v_report text;
begin
  perform set_config('request.jwt.claims', pg_temp.sub(3), true);
  perform public.app_itrp_approve(p_req::uuid);
  perform set_config('request.jwt.claims', pg_temp.sub(5), true);
  perform public.app_itrp_approve(p_req::uuid);
  perform set_config('request.jwt.claims', pg_temp.sub(4), true);
  perform public.app_itrp_start(p_req::uuid);
  select public.app_itrp_complete(p_req::uuid, 'ก', 'usage', null, 'internal', null, 'แก้', null)::text into v_report;
  return v_report;
end $$;

-- 1. โครงสร้าง ------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
select ok((select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'itrp_attachments' and column_name = 'report_id' and is_nullable = 'YES') = 1, 'itrp_attachments has a nullable report_id');
select ok(exists (select 1 from pg_constraint where conname = 'itrp_attachments_report_fk' and contype = 'f' and confrelid = 'public.itrp_repair_reports'::regclass), 'report_id is a foreign key to the repair report (with the request id)');
select ok((select pg_get_constraintdef(oid) from pg_constraint where conname = 'itrp_attachments_one_owner') like '%num_nonnulls(rework_id, comment_id, report_id) <= 1%', 'a file belongs to at most one of rework / message / repair report');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'app_itrp_add_report_attachment'), 1, 'there is exactly one app_itrp_add_report_attachment');
select ok((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'app_itrp_add_report_attachment'), 'it is SECURITY DEFINER with an empty search_path');
select ok(not has_function_privilege('anon', 'public.app_itrp_add_report_attachment(uuid, uuid, text, text, text, bigint)', 'execute') and has_function_privilege('authenticated', 'public.app_itrp_add_report_attachment(uuid, uuid, text, text, text, bigint)', 'execute'), 'anon cannot execute it and authenticated can');
select ok(not has_function_privilege('authenticated', 'private.itrp_report_attach_open(public.itrp_requests, public.employees)', 'execute'), 'the private window helper is not callable by users');
select ok(not exists (select 1 from private.lab_only_unguarded_functions() f where f like '%app_itrp_add_report_attachment%'), 'the new RPC has the lab-only guard');

-- 2. ข้อมูลทดสอบ ----------------------------------------------------------
insert into public.departments (code, name_th, name_en) values
  ('ZXA', 'แผนกทดสอบ X-A (มีผู้จัดการ)', 'ZX A'), ('ZXB', 'แผนกทดสอบ X-B', 'ZX B');
insert into auth.users (id, email, raw_user_meta_data)
select pg_temp.uid(n)::uuid, 'itc-u' || n || '@test.local', '{}'::jsonb from generate_series(1, 8) n;
insert into public.employees (employee_no, first_name, last_name, email, department_id, role_id, auth_user_id, is_active)
select v.no, 'ทดสอบ', v.no, lower(v.no) || '@itc.test', d.id, r.id, pg_temp.uid(v.n)::uuid, true
from (values
  (1, 'ITC-REQ1', 'ZXA', 'staff'), (2, 'ITC-REQ2', 'ZXA', 'staff'), (3, 'ITC-MGR', 'ZXA', 'department_manager'),
  (4, 'ITC-ADM', 'MGT', 'staff'), (5, 'ITC-APPR', 'MGT', 'general_manager'), (6, 'ITC-REQB', 'ZXB', 'staff'),
  (7, 'ITC-SBXADMIN', 'MGT', 'admin'), (8, 'ITC-REQ3', 'ZXA', 'staff')
) as v(n, no, dep, role)
join public.departments d on d.code = v.dep join public.roles r on r.code = v.role;
insert into public.itwo_staff (employee_id, is_it_admin, is_it_approver)
select e.id, v.adm, v.appr from (values ('ITC-ADM', true, false), ('ITC-APPR', false, true)) v(no, adm, appr)
join public.employees e on e.employee_no = v.no;
insert into public.employees (employee_no, first_name, last_name, email, department_id, role_id, is_active, is_test) values
  ('SBX-ZX-STAFF', 'ทดสอบ', 'ผู้แจ้ง ZXA', 'sbx-zx-staff@sandbox.local', (select id from public.departments where code = 'ZXA'), (select id from public.roles where code = 'staff'), false, true),
  ('SBX-ZX-MGR', 'ทดสอบ', 'ผจก. ZXA', 'sbx-zx-mgr@sandbox.local', (select id from public.departments where code = 'ZXA'), (select id from public.roles where code = 'department_manager'), false, true);
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;

set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select set_config('t.ra', pg_temp.new_req(), true);  -- ใบหลัก: ส่งงานแล้วแนบไฟล์ผลงาน
select set_config('t.rp', pg_temp.new_req(), true);  -- ใบที่ยังไม่ส่งงาน (กำลังดำเนินการ)
select set_config('t.rw', pg_temp.new_req(), true);  -- ใบที่ขอแก้ไขแล้วส่งงานรอบสอง
select set_config('t.rt', pg_temp.new_req(), true);  -- ใบที่ทดสอบหน้าต่างเวลา
select set_config('t.rc', pg_temp.new_req(), true);  -- ใบที่ผู้แจ้งตอบรับแล้ว
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select set_config('t.rx', pg_temp.new_req(), true);  -- ใบของเพื่อนร่วมแผนก (ไม่เกี่ยว)
select set_config('request.jwt.claims', pg_temp.sub(1), true);

-- ใบ RP: อนุมัติครบ เริ่มทำ แต่ยังไม่ส่งงาน
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select public.app_itrp_approve(current_setting('t.rp')::uuid);
select set_config('request.jwt.claims', pg_temp.sub(5), true);
select public.app_itrp_approve(current_setting('t.rp')::uuid);
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select public.app_itrp_start(current_setting('t.rp')::uuid);

-- 3. ก่อนส่งงาน: แนบไฟล์ผลงานไม่ได้ ------------------------------------------
select throws_ok($$ select pg_temp.up('itrp-files', current_setting('t.rp') || '/' || pg_temp.fn('aaaaaaaa-', 1), 4, '{"size": 1}') $$, '42501', null, 'while the job is still in progress, IT cannot upload files into the folder (nothing delivered yet)');
select throws_ok($$ select pg_temp.reg(current_setting('t.rp'), '00000000-0000-0000-0000-000000000000', pg_temp.fn('aaaaaaaa-', 1)) $$, '23514', 'ไม่พบบันทึกการซ่อมนี้ในใบแจ้งซ่อม', 'there is no repair report to attach to before the first delivery');

-- 4. ส่งงานแล้ว (it_closed): IT อัปโหลด + ลงทะเบียน -----------------------------
select set_config('t.repa', pg_temp.deliver(current_setting('t.ra')), true);
select is(public.app_itrp_get_detail(current_setting('t.ra')::uuid)->>'status', 'it_closed', 'the request is delivered (it_closed)');
select is(public.app_itrp_get_detail(current_setting('t.ra')::uuid)->'repair_report'->>'id', current_setting('t.repa'), 'complete returns the id of the repair report that files attach to');
select lives_ok($$ select pg_temp.up('itrp-files', current_setting('t.ra') || '/' || pg_temp.fn('aaaaaaaa-', 1), 4, '{"size": 100, "mimetype": "application/pdf"}') $$, 'right after delivery the IT admin uploads a result file into the folder of the request');
select throws_ok($$ select pg_temp.up('itrp-files', current_setting('t.ra') || '/' || pg_temp.fn('aaaaaaaa-', 2), 5, '{"size": 1}') $$, '42501', null, 'the IT approver (not an IT admin) cannot upload result files');
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select throws_ok($$ select pg_temp.up('itrp-files', current_setting('t.ra') || '/' || pg_temp.fn('aaaaaaaa-', 3), 1, '{"size": 1}') $$, '42501', null, 'the requester cannot upload into the folder after the delivery (no rework yet, nothing to answer)');
select throws_ok($$ select pg_temp.reg(current_setting('t.ra'), current_setting('t.repa'), pg_temp.fn('aaaaaaaa-', 1)) $$, '42501', 'เฉพาะผู้ดูแลงาน IT เท่านั้นที่แนบไฟล์ผลงานได้', 'the requester cannot register a result file');
select set_config('request.jwt.claims', pg_temp.sub(6), true);
select throws_ok($$ select pg_temp.up('itrp-files', current_setting('t.ra') || '/' || pg_temp.fn('aaaaaaaa-', 4), 6, '{"size": 1}') $$, '42501', null, 'a stranger cannot upload into the folder');
select set_config('request.jwt.claims', pg_temp.sub(5), true);
select throws_ok($$ select pg_temp.reg(current_setting('t.ra'), current_setting('t.repa'), pg_temp.fn('aaaaaaaa-', 1)) $$, '42501', 'เฉพาะผู้ดูแลงาน IT เท่านั้นที่แนบไฟล์ผลงานได้', 'the IT approver cannot register a result file either');

-- ใส่วัตถุใน Storage แทนการอัปโหลดผ่าน API (ด้วยสิทธิ์เจ้าของฐานข้อมูล) · ขนาด/ชนิดอยู่ใน metadata เหมือน Storage จริง
reset role;
select set_config('request.jwt.claims', '', true);
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('itrp-files', current_setting('t.ra') || '/' || pg_temp.fn('aaaaaaaa-', 5), pg_temp.uid(1), '{"size": 100, "mimetype": "application/pdf"}'),
  ('itrp-files', current_setting('t.ra') || '/' || pg_temp.fn('aaaaaaaa-', 6), pg_temp.uid(4), '{"size": 100, "mimetype": "application/zip"}'),
  ('itrp-files', current_setting('t.ra') || '/' || pg_temp.fn('aaaaaaaa-', 7, 'jpg'), pg_temp.uid(4), '{"size": 100, "mimetype": "image/jpeg"}'),
  ('itrp-files', current_setting('t.rx') || '/' || pg_temp.fn('aaaaaaaa-', 8), pg_temp.uid(4), '{"size": 100, "mimetype": "application/pdf"}');
update storage.objects set metadata = '{"size": 2048, "mimetype": "application/pdf"}'::jsonb where bucket_id = 'itrp-files' and name = current_setting('t.ra') || '/' || pg_temp.fn('aaaaaaaa-', 1);
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select set_config('t.f1', pg_temp.reg(current_setting('t.ra'), current_setting('t.repa'), pg_temp.fn('aaaaaaaa-', 1), '  ผลงาน.pdf  ')::text, true);
select ok(current_setting('t.f1')::uuid is not null, 'the IT admin registers the result file and gets an id');
select is(pg_temp.reg(current_setting('t.ra'), current_setting('t.repa'), pg_temp.fn('aaaaaaaa-', 1))::text, current_setting('t.f1'), 'registering the same path for the same report again (retry after a dropped connection) returns the same id');
select throws_ok($$ select pg_temp.reg(current_setting('t.ra'), current_setting('t.repa'), pg_temp.fn('aaaaaaaa-', 5)) $$, '23514', 'ไม่พบไฟล์ที่อัปโหลด กรุณาอัปโหลดไฟล์ใหม่', 'a file uploaded by someone else cannot be registered (the caller must be the uploader)');
select throws_ok($$ select pg_temp.reg(current_setting('t.ra'), current_setting('t.repa'), pg_temp.fn('aaaaaaaa-', 6)) $$, '23514', 'ชนิดไฟล์นี้ไม่รองรับ (รับรูปภาพ PDF Word Excel PowerPoint ข้อความ และ CSV)', 'a type outside the allowed list is refused (the type comes from Storage)');
select throws_ok($$ select pg_temp.reg(current_setting('t.ra'), current_setting('t.repa'), pg_temp.fn('aaaaaaaa-', 99)) $$, '23514', 'ไม่พบไฟล์ที่อัปโหลด กรุณาอัปโหลดไฟล์ใหม่', 'a path that was never uploaded is refused');
select throws_ok($$ select public.app_itrp_add_report_attachment(current_setting('t.ra')::uuid, current_setting('t.repa')::uuid, current_setting('t.rx') || '/' || pg_temp.fn('aaaaaaaa-', 8), 'x.pdf', 'application/pdf', 1) $$, '23514', 'ที่อยู่ไฟล์ไม่ถูกต้อง หรือไม่ใช่ไฟล์ของใบแจ้งซ่อมนี้', 'a path in the folder of another request is refused');
select throws_ok($$ select public.app_itrp_add_report_attachment(current_setting('t.ra')::uuid, current_setting('t.repa')::uuid, 'ไม่ใช่path.pdf', 'x.pdf', 'application/pdf', 1) $$, '23514', 'ที่อยู่ไฟล์ไม่ถูกต้อง หรือไม่ใช่ไฟล์ของใบแจ้งซ่อมนี้', 'a malformed path is refused');
select throws_ok($$ select public.app_itrp_add_report_attachment(current_setting('t.rx')::uuid, current_setting('t.repa')::uuid, current_setting('t.rx') || '/' || pg_temp.fn('aaaaaaaa-', 8), 'x.pdf', 'application/pdf', 1) $$, '23514', 'ไม่พบบันทึกการซ่อมนี้ในใบแจ้งซ่อม', 'a report of another request cannot be used');
select throws_ok($$ select public.app_itrp_add_report_attachment(current_setting('t.ra')::uuid, current_setting('t.repa')::uuid, current_setting('t.ra') || '/' || pg_temp.fn('aaaaaaaa-', 7, 'jpg'), '   ', 'image/jpeg', 1) $$, '23514', 'กรุณาระบุชื่อไฟล์', 'a blank file name is refused');
select ok(pg_temp.reg(current_setting('t.ra'), current_setting('t.repa'), pg_temp.fn('aaaaaaaa-', 7, 'jpg'), 'หน้างาน.jpg') is not null, 'a photo is registered as well');

-- ≤10 ไฟล์ต่อการส่งงาน
reset role;
select set_config('request.jwt.claims', '', true);
insert into storage.objects (bucket_id, name, owner_id, metadata)
select 'itrp-files', current_setting('t.ra') || '/' || pg_temp.fn('bbbbbbbb-', g), pg_temp.uid(4), '{"size": 100, "mimetype": "application/pdf"}' from generate_series(1, 9) g;
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select is((select count(pg_temp.reg(current_setting('t.ra'), current_setting('t.repa'), pg_temp.fn('bbbbbbbb-', g), 'f' || g || '.pdf')) from generate_series(1, 8) g)::int, 8, 'eight more files are registered (ten on this delivery)');
select throws_ok($$ select pg_temp.reg(current_setting('t.ra'), current_setting('t.repa'), pg_temp.fn('bbbbbbbb-', 9), 'f9.pdf') $$, '23514', 'แนบไฟล์ผลงานได้ไม่เกิน 10 ไฟล์ต่อการส่งงาน', 'the eleventh file of the delivery is refused');

-- 5. อ่านไฟล์ผลงาน: get_detail + Storage ----------------------------------
select is(jsonb_array_length(public.app_itrp_get_detail(current_setting('t.ra')::uuid)->'repair_report'->'attachments'), 10, 'the repair report lists its ten result files');
select is(jsonb_array_length(public.app_itrp_get_detail(current_setting('t.ra')::uuid)->'attachments'), 0, 'result files are not mixed into the filing-time file list');
select is((select count(*)::int from jsonb_array_elements(public.app_itrp_get_detail(current_setting('t.ra')::uuid)->'repair_reports'->0->'attachments') a where a->>'bucket' = 'itrp-files'), 10, 'the history list carries the same files and names the bucket');
select ok(public.app_itrp_get_detail(current_setting('t.ra')::uuid)->'repair_report'->'attachments'->0 ?& array['id', 'storage_path', 'bucket', 'file_name', 'mime_type', 'size_bytes', 'created_at'], 'each result file carries the fields the page needs');
select ok(exists (select 1 from jsonb_array_elements(public.app_itrp_get_detail(current_setting('t.ra')::uuid)->'repair_report'->'attachments') f where f->>'file_name' = 'ผลงาน.pdf'), 'the file name is trimmed');
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(jsonb_array_length(public.app_itrp_get_detail(current_setting('t.ra')::uuid)->'repair_report'->'attachments'), 10, 'the requester sees the result files');
select is((select count(*)::int from storage.objects where bucket_id = 'itrp-files' and starts_with(name, current_setting('t.ra') || '/')), 13, 'the requester can read every object in the folder of the own request, result files included');
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select is(jsonb_array_length(public.app_itrp_get_detail(current_setting('t.ra')::uuid)->'repair_report'->'attachments'), 10, 'the department manager sees the result files');
select set_config('request.jwt.claims', pg_temp.sub(6), true);
select is((select count(*)::int from storage.objects where bucket_id = 'itrp-files' and starts_with(name, current_setting('t.ra') || '/')), 0, 'a stranger reads nothing from the folder');
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select throws_ok($$ select public.app_itrp_get_detail(current_setting('t.ra')::uuid) $$, '42501', 'ไม่พบใบแจ้งซ่อมนี้หรือคุณไม่มีสิทธิ์ดูใบนี้', 'a colleague cannot read the request or its result files');

-- 6. ผู้แจ้งขอแก้ไข: ไฟล์ผลงานของการส่งงานครั้งก่อนปิด แล้วส่งงานรอบสองมีไฟล์ของตัวเอง ------------------
reset role;
select set_config('request.jwt.claims', '', true);
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select set_config('t.repw1', pg_temp.deliver(current_setting('t.rw')), true);
reset role;
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('itrp-files', current_setting('t.rw') || '/' || pg_temp.fn('cccccccc-', 1), pg_temp.uid(4), '{"size": 100, "mimetype": "application/pdf"}'),
  ('itrp-files', current_setting('t.rw') || '/' || pg_temp.fn('cccccccc-', 2), pg_temp.uid(4), '{"size": 100, "mimetype": "application/pdf"}'),
  ('itrp-files', current_setting('t.rw') || '/' || pg_temp.fn('cccccccc-', 3), pg_temp.uid(4), '{"size": 100, "mimetype": "application/pdf"}');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select ok(pg_temp.reg(current_setting('t.rw'), current_setting('t.repw1'), pg_temp.fn('cccccccc-', 1), 'รอบแรก.pdf') is not null, 'round one: a result file is registered');
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select set_config('t.rw1', (select id::text from public.app_itrp_request_rework(current_setting('t.rw')::uuid, 'ยังเสีย', ((now() at time zone 'Asia/Bangkok')::date + 2))), true);
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select throws_ok($$ select pg_temp.reg(current_setting('t.rw'), current_setting('t.repw1'), pg_temp.fn('cccccccc-', 2)) $$, '23514', 'ใบแจ้งซ่อมกลับมากำลังดำเนินการแล้ว (ผู้แจ้งขอแก้ไขงาน) แนบไฟล์ผลงานของการส่งงานครั้งก่อนไม่ได้', 'after the requester asks for a rework the first delivery takes no more files');
select throws_ok($$ select pg_temp.up('itrp-files', current_setting('t.rw') || '/' || pg_temp.fn('cccccccc-', 9), 4, '{"size": 1}') $$, '42501', null, 'and Storage refuses uploads while the job is back in progress');
select set_config('t.repw2', public.app_itrp_complete(current_setting('t.rw')::uuid, 'ข', 'usage', null, 'internal', null, 'แก้อีก', null)::text, true);
select throws_ok($$ select pg_temp.reg(current_setting('t.rw'), current_setting('t.repw1'), pg_temp.fn('cccccccc-', 2)) $$, '23514', 'แนบไฟล์ได้เฉพาะบันทึกการซ่อมของการส่งงานครั้งล่าสุด', 'after the second delivery the first report no longer takes files');
select ok(pg_temp.reg(current_setting('t.rw'), current_setting('t.repw2'), pg_temp.fn('cccccccc-', 3), 'รอบสอง.pdf') is not null, 'round two: the new report takes its own file');
select is(jsonb_array_length(public.app_itrp_get_detail(current_setting('t.rw')::uuid)->'repair_report'->'attachments'), 1, 'the latest report lists only the files of the second delivery');
select is(jsonb_array_length(public.app_itrp_get_detail(current_setting('t.rw')::uuid)->'repair_reports'->0->'attachments'), 1, 'the earlier report keeps the files of the first delivery');
select is(public.app_itrp_get_detail(current_setting('t.rw')::uuid)->'repair_reports'->0->'attachments'->0->>'file_name', 'รอบแรก.pdf', 'the first report still shows its own file name');
select is(public.app_itrp_get_detail(current_setting('t.rw')::uuid)->'repair_report'->'attachments'->0->>'file_name', 'รอบสอง.pdf', 'the latest report shows the second file name');
select is(jsonb_array_length(public.app_itrp_get_detail(current_setting('t.rw')::uuid)->'attachments'), 0, 'the filing-time list stays empty');

-- 7. ผู้แจ้งยืนยันรับงานแล้ว: แนบเพิ่มไม่ได้ --------------------------------
select set_config('t.repc', pg_temp.deliver(current_setting('t.rc')), true);
reset role;
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('itrp-files', current_setting('t.rc') || '/' || pg_temp.fn('dddddddd-', 1), pg_temp.uid(4), '{"size": 100, "mimetype": "application/pdf"}');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select lives_ok($$ select public.app_itrp_receive(current_setting('t.rc')::uuid) $$, 'the requester confirms receipt');
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select throws_ok($$ select pg_temp.reg(current_setting('t.rc'), current_setting('t.repc'), pg_temp.fn('dddddddd-', 1)) $$, '23514', 'ผู้แจ้งยืนยันรับงานแล้ว แนบไฟล์ผลงานเพิ่มไม่ได้', 'after the receipt no result file can be added');
select throws_ok($$ select pg_temp.up('itrp-files', current_setting('t.rc') || '/' || pg_temp.fn('dddddddd-', 2), 4, '{"size": 1}') $$, '42501', null, 'and Storage refuses uploads too');

-- 8. หน้าต่างเวลา 30 นาทีหลังส่งงาน -------------------------------------------
select set_config('t.rept', pg_temp.deliver(current_setting('t.rt')), true);
reset role;
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('itrp-files', current_setting('t.rt') || '/' || pg_temp.fn('eeeeeeee-', 1), pg_temp.uid(4), '{"size": 100, "mimetype": "application/pdf"}'),
  ('itrp-files', current_setting('t.rt') || '/' || pg_temp.fn('eeeeeeee-', 2), pg_temp.uid(4), '{"size": 100, "mimetype": "application/pdf"}');
create or replace function private.itrp_attach_window() returns interval language sql stable security definer set search_path = '' as $$ select interval '-1 second' $$;
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select throws_ok($$ select pg_temp.up('itrp-files', current_setting('t.rt') || '/' || pg_temp.fn('eeeeeeee-', 3), 4, '{"size": 1}') $$, '42501', null, 'when the time window is over, uploads are refused by the policy');
select throws_ok($$ select pg_temp.reg(current_setting('t.rt'), current_setting('t.rept'), pg_temp.fn('eeeeeeee-', 1)) $$, '23514', 'หมดเวลาแนบไฟล์แล้ว (แนบได้ภายใน 30 นาทีหลังส่งงาน)', 'registering after the time window is refused');
reset role;
create or replace function private.itrp_attach_window() returns interval language sql stable security definer set search_path = '' as $$ select interval '30 minutes' $$;
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select set_config('t.f8', pg_temp.reg(current_setting('t.rt'), current_setting('t.rept'), pg_temp.fn('eeeeeeee-', 1))::text, true);
select ok(current_setting('t.f8')::uuid is not null, 'inside the window the same file is registered');
select lives_ok($$ select pg_temp.up('itrp-files', current_setting('t.rt') || '/' || pg_temp.fn('eeeeeeee-', 4), 4) $$, 'and the upload is allowed again');
reset role;
create or replace function private.itrp_attach_window() returns interval language sql stable security definer set search_path = '' as $$ select interval '-1 second' $$;
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select is(pg_temp.reg(current_setting('t.rt'), current_setting('t.rept'), pg_temp.fn('eeeeeeee-', 1))::text, current_setting('t.f8'), 'a retry of an already registered file still works after the window (it only returns the existing id)');
reset role;
create or replace function private.itrp_attach_window() returns interval language sql stable security definer set search_path = '' as $$ select interval '30 minutes' $$;

-- 9. เพิ่มได้อย่างเดียว + ผูกได้อย่างเดียว ----------------------------------
select set_config('request.jwt.claims', '', true);
select throws_ok($$ update public.itrp_attachments set file_name = 'แก้' $$, '42501', 'ประวัติการดำเนินการแก้ไขย้อนหลังไม่ได้ (บันทึกสำหรับ ISO)', 'a result file cannot be renamed');
select throws_ok($$ delete from public.itrp_attachments where report_id is not null $$, '42501', 'ประวัติการดำเนินการลบไม่ได้ (บันทึกสำหรับ ISO)', 'a result file cannot be deleted from the register');
select throws_ok($$ insert into public.itrp_attachments (request_id, report_id, rework_id, storage_path, file_name, mime_type, size_bytes, uploaded_by) select r.request_id, r.id, w.id, r.request_id::text || '/zzzzzzzz-0000-0000-0000-000000000001.pdf', 'x', 'application/pdf', 1, r.created_by from public.itrp_repair_reports r join public.itrp_reworks w on w.request_id = r.request_id limit 1 $$, '23514', null, 'a file cannot belong to a repair report and a rework at once');
select throws_ok($$ insert into public.itrp_attachments (request_id, report_id, storage_path, file_name, mime_type, size_bytes, uploaded_by) select r.request_id, (select x.id from public.itrp_repair_reports x where x.request_id <> r.request_id limit 1), r.request_id::text || '/zzzzzzzz-0000-0000-0000-000000000002.pdf', 'x', 'application/pdf', 1, r.created_by from public.itrp_repair_reports r limit 1 $$, '23503', null, 'a file cannot point to the report of another request (the foreign key carries the request id)');
select is((select count(*)::int from public.itrp_attachments where report_id is not null and uploaded_by <> (select id from public.employees where employee_no = 'ITC-ADM')), 0, 'every result file was registered by the IT admin');

-- 10. โหมดทดสอบ: ไฟล์ผลงานอยู่บัคเก็ตทดสอบ และล้างข้อมูลทดสอบไม่ติด FK ------------------
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(7), true);
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.p_sbx_zx_staff')::uuid) $$, 'the admin enters the test mode as a department staff persona');
select set_config('t.ts', pg_temp.new_req(), true);
select lives_ok($$ select public.app_sandbox_exit() $$, 'the admin leaves the test mode');
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.p_sbx_zx_mgr')::uuid) $$, 'the admin enters as the department manager persona');
select lives_ok($$ select public.app_itrp_approve(current_setting('t.ts')::uuid) $$, 'the manager persona approves the test request');
select lives_ok($$ select public.app_sandbox_exit() $$, 'the admin leaves the test mode');
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.p_sbx_it_admin')::uuid) $$, 'the admin enters as the IT admin persona (it is also the IT approver of the test mode)');
select lives_ok($$ select public.app_itrp_approve(current_setting('t.ts')::uuid) $$, 'the IT admin persona approves the IT step of the test request');
select lives_ok($$ select public.app_itrp_start(current_setting('t.ts')::uuid) $$, 'the IT admin persona starts the test request');
select set_config('t.repts', public.app_itrp_complete(current_setting('t.ts')::uuid, 'ก', 'usage', null, 'internal', null, 'แก้', null)::text, true);
select lives_ok($$ select pg_temp.up('itrp-test-files', current_setting('t.ts') || '/' || pg_temp.fn('ffffffff-', 1), 7) $$, 'the IT admin persona uploads a result file into the test bucket');
select throws_ok($$ select pg_temp.up('itrp-files', current_setting('t.ts') || '/' || pg_temp.fn('ffffffff-', 2), 7, '{"size": 1}') $$, '42501', null, 'a test request cannot receive files in the live bucket');
select ok(public.app_itrp_add_report_attachment(current_setting('t.ts')::uuid, current_setting('t.repts')::uuid, current_setting('t.ts') || '/' || pg_temp.fn('ffffffff-', 1), 'ทดสอบ.pdf', 'application/pdf', 1) is not null, 'the persona registers the test result file');
select is(public.app_itrp_get_detail(current_setting('t.ts')::uuid)->'repair_report'->'attachments'->0->>'bucket', 'itrp-test-files', 'the test result file is served from the test bucket');
select set_config('t.purge', public.app_sandbox_purge_itrp()::text, true);
select is(current_setting('t.purge')::jsonb->'files'->>0, current_setting('t.ts') || '/' || pg_temp.fn('ffffffff-', 1), 'the purge deletes the test files, the report and the request without a foreign key error and returns the file to remove');
select lives_ok($$ select public.app_sandbox_exit() $$, 'the admin leaves the test mode at the end');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::int from public.itrp_attachments where is_test) + (select count(*)::int from public.itrp_repair_reports where is_test), 0, 'no test file or test report is left');
select ok((select count(*) from public.itrp_attachments where report_id is not null and not is_test) >= 13, 'the real result files survived the purge');

select * from finish();
rollback;
