-- ทดสอบรายการแนะนำรหัสเครื่องของฟอร์มส่งงานใบแจ้งซ่อม (20270118010000_itrp_device_suggestions.sql)
--   1) โครงสร้าง: ฟังก์ชันเดียว ไม่มี overload, SECURITY DEFINER + search_path ว่าง, anon เรียกไม่ได้, มี lab-only guard, ไม่อ่านช่องลับ/ชื่อผู้ใช้
--   2) สิทธิ์: ผู้ดูแลงาน IT / ผู้อนุมัติขั้น IT เรียกได้ · พนักงานทั่วไป ผู้จัดการแผนก เรียกไม่ได้ (ข้อความเดียวกับ app_itrp_list_devices)
--   3) ข้อมูล: รวมทะเบียนเต็ม (itas) + ทะเบียนอย่างย่อ (itrp) + รหัสที่มีแต่ในประวัติ · ไม่รวมสถานะยกเลิกใช้งาน · รหัสซ้ำเหลือแถวเดียว
--      · ป้ายไม่มีชื่อผู้ใช้/serial/สถานที่/ราคา · เรียงตามรหัส
--   4) โหมดทดสอบ: ผู้ใช้ persona เห็นเฉพาะข้อมูลโหมดทดสอบ
-- ผู้ใช้ทดสอบเป็นบัญชีจริงใหม่ (ITS-*) ในแผนกทดสอบ ZSG ที่สร้างในไฟล์นี้ · persona SBX-IT-* มาจาก migration ใบสั่งงาน IT
begin;

create extension if not exists pgtap with schema extensions;
select plan(42);

-- ตัวช่วย (ชั่วคราว): claims ของผู้ใช้ทดสอบเลขที่ n
create function pg_temp.sub(n integer) returns text language sql as $$
  select format('{"sub":"1d900000-0000-0000-0000-%s","role":"authenticated"}', lpad(n::text, 12, '0')) $$;
-- สร้างอุปกรณ์ในทะเบียนเต็ม (ผู้ใช้ปัจจุบันต้องเป็น itas admin)
create function pg_temp.mk(p_type text, p_data jsonb, p_attrs jsonb default '{}'::jsonb) returns text language sql as $$
  select public.app_itas_save_asset(null, p_type, p_data, p_attrs) -> 'asset' ->> 'id' $$;
-- รายการที่ระบบคืน: 'รหัส=ป้าย|แหล่ง,...' เฉพาะรหัสที่ขึ้นต้นด้วยคำนำหน้า (ตัดข้อมูลอื่นในฐานข้อมูลออก) เรียงตามที่ระบบคืน
create function pg_temp.sg(p_prefix text) returns text language sql as $$
  select coalesce(string_agg(s.code || '=' || s.label || '|' || s.source, ',' order by s.code collate "C"), '-')
  from public.app_itrp_device_suggestions() s where s.code like p_prefix || '%' $$;
-- รายการที่ระบบคืนตามลำดับจริง (ไม่เรียงซ้ำ) เฉพาะรหัสที่ขึ้นต้นด้วยคำนำหน้า
create function pg_temp.sgo(p_prefix text) returns text language sql as $$
  select coalesce(string_agg(x.code, ',' order by x.n), '-')
  from (select s.code, row_number() over () as n from public.app_itrp_device_suggestions() s) x where x.code like p_prefix || '%' $$;

-- 1. โครงสร้าง ----------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'app_itrp_device_suggestions'), 1, 'there is exactly one app_itrp_device_suggestions (no ambiguous overload)');
select ok(not has_function_privilege('anon', 'public.app_itrp_device_suggestions()', 'execute') and has_function_privilege('authenticated', 'public.app_itrp_device_suggestions()', 'execute'), 'callable by authenticated and not by anon');
select ok((select p.prosecdef and p.proconfig @> array['search_path=""'] and p.provolatile = 's' from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'app_itrp_device_suggestions'), 'SECURITY DEFINER with an empty search_path, STABLE');
select ok(not exists (select 1 from private.lab_only_unguarded_functions() f where f like '%itrp_device_suggestions%'), 'the new RPC has the lab-only guard');
select ok(pg_get_functiondef('public.app_itrp_device_suggestions()'::regprocedure) !~* '\y(serial|secret|secrets|price|place|auth_name|vendor|attrs|user_name|division|express_code|account_no|password)\y', 'the definition never reads secrets, serial numbers, prices, places, user names or divisions');
select ok(pg_get_functiondef('public.app_itrp_device_suggestions()'::regprocedure) not like '%ใบสั่งงาน%', 'the message says "ใบแจ้งซ่อม"-side wording only, never "ใบสั่งงาน"');
select ok(to_regprocedure('public.app_itrp_list_devices(text, boolean)') is not null, 'the old app_itrp_list_devices is still there (the web falls back to it)');

-- 2. ข้อมูลทดสอบ (ผู้ใช้จริง ไม่ใช่ persona) ------------------------------
insert into public.departments (code, name_th, name_en) values ('ZSG', 'แผนกทดสอบ SG', 'ZS G');
insert into auth.users (id, email, raw_user_meta_data)
select ('1d900000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'its-' || n || '@test.local', '{}'::jsonb
from generate_series(1, 6) n;
insert into public.employees (employee_no, first_name, last_name, email, department_id, role_id, auth_user_id, is_active)
select v.no, 'ทดสอบ', v.no, lower(v.no) || '@its.test', d.id, r.id, ('1d900000-0000-0000-0000-' || lpad(v.n::text, 12, '0'))::uuid, true
from (values
  (1, 'ITS-REQ', 'ZSG', 'staff'),
  (2, 'ITS-MGR', 'ZSG', 'department_manager'),
  (3, 'ITS-ADM', 'MGT', 'staff'),
  (4, 'ITS-APPR', 'MGT', 'general_manager'),
  (5, 'ITS-OTHER', 'MGT', 'staff'),
  (6, 'ITS-SBXADMIN', 'MGT', 'admin')
) as v(n, no, dep, role)
join public.departments d on d.code = v.dep join public.roles r on r.code = v.role;
-- สิทธิ์ทีม IT ของใบ (itwo_staff): ADM = ผู้ดูแลงาน · APPR = ผู้อนุมัติขั้น IT
insert into public.itwo_staff (employee_id, is_it_admin, is_it_approver)
select e.id, v.adm, v.appr from (values ('ITS-ADM', true, false), ('ITS-APPR', false, true)) v(no, adm, appr)
join public.employees e on e.employee_no = v.no;
-- สิทธิ์ทะเบียนอุปกรณ์ (itas_admins): ADM เท่านั้น
insert into public.itas_admins (employee_id, is_test) select e.id, false from public.employees e where e.employee_no = 'ITS-ADM';
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;

set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(3), true);
-- ทะเบียนเต็ม (ใส่ช่องที่ห้ามหลุดไว้ตรวจ: ชื่อผู้ใช้ ชื่อบัญชี แผนก serial สถานที่ ราคา)
select pg_temp.mk('COMPUTER', '{"device_code": "sg-com1", "name": "คอมทดสอบ 1", "model": "ModelX", "serial": "SERIAL-SECRET-9", "place": "ห้องลับชั้น 9", "price": 123456.78}'::jsonb,
  '{"user_name": "สมชาย ลับสุดยอด", "auth_name": "AUTHNAME-SECRET", "division": "แผนกลับ"}'::jsonb);
select pg_temp.mk('COMPUTER', '{"device_code": "sg-comr", "name": "คอมที่เลิกใช้", "status": "retired"}'::jsonb);
select pg_temp.mk('NETWORK', '{"reg_no": "sg-ap2026001", "name": "AP ชั้น 2", "model": "AP-X"}'::jsonb);
select pg_temp.mk('MONITOR', '{"device_code": "sg-mnt1", "reg_no": "sg-mnt-reg1", "name": "จอ 1", "model": "จอ 1"}'::jsonb);
select pg_temp.mk('PRINTER', '{"device_code": "sg-prt1"}'::jsonb);
select pg_temp.mk('MOUSE', '{"reg_no": "sg-regonly", "name": "เมาส์มีแต่เลขทะเบียน"}'::jsonb);
-- คอมในทะเบียนเต็มที่ไม่มีชื่อ/รุ่น (เหมือนข้อมูลจริงส่วนใหญ่): SG-COM3 มี CPU ในทะเบียนย่อ → ต่อ CPU ท้ายป้าย · SG-COM4 ไม่มีในทะเบียนย่อ → ป้ายเป็นชนิดอย่างเดียว
select pg_temp.mk('COMPUTER', '{"device_code": "sg-com3"}'::jsonb);
select pg_temp.mk('COMPUTER', '{"device_code": "sg-com4"}'::jsonb);
-- SG-COM5: ทะเบียนเต็มไม่มีชื่อ/รุ่น แต่ทะเบียนย่อไม่มี CPU → ไม่ต่อ · SG-COM6: ทะเบียนเต็มมีชื่อ ทะเบียนย่อมี CPU → ไม่ต่อ (ป้ายละเอียดอยู่แล้ว)
select pg_temp.mk('COMPUTER', '{"device_code": "sg-com5"}'::jsonb);
select pg_temp.mk('COMPUTER', '{"device_code": "sg-com6", "name": "คอมมีชื่อ"}'::jsonb);
-- ทะเบียนอย่างย่อ itrp_devices: SG-COM1 ซ้ำกับทะเบียนเต็ม (ทะเบียนเต็มต้องชนะ), SG-LEG1 มีแต่ในทะเบียนย่อ, SG-OLDL เลิกใช้
select public.app_itrp_save_device('SG-COM1', 'computer', 'ผู้ใช้เครื่องลับ1', 'แผนกลับ1', 'Intel Core i5', '12400', '2023-02-01', 'AS-SECRET-1', 'active', 'หมายเหตุลับ');
select public.app_itrp_save_device('SG-COM3', 'computer', 'ผู้ใช้เครื่องลับ3', null, 'Intel Core i3', null, null, null, 'active', null);
select public.app_itrp_save_device('SG-COM5', 'computer', null, null, null, null, null, null, 'active', null);
select public.app_itrp_save_device('SG-COM6', 'computer', null, null, 'Intel Core i9', null, null, null, 'active', null);
select public.app_itrp_save_device('SG-LEG1', 'printer', 'ผู้ใช้เครื่องลับ2', 'แผนกลับ2', 'Intel Core i7', null, null, null, 'active', null);
select public.app_itrp_save_device('SG-LEG2', 'other', null, null, null, null, null, null, 'active', null);
select public.app_itrp_save_device('SG-OLDL', 'computer', null, null, null, null, null, null, 'retired', null);
-- รหัสที่มีแต่ในประวัติ: SG-HIST1 (ไม่อยู่ทะเบียนไหน) · SG-OLDL (อยู่ทะเบียนย่อสถานะเลิกใช้ ต้องไม่โผล่) · SG-COMR (อยู่ทะเบียนเต็มสถานะเลิกใช้ ต้องไม่โผล่) · SG-LEG1 (อยู่ทะเบียน ไม่ซ้ำเป็น history)
select public.app_itrp_history_add('sg-hist1', null, '2024-05-10', 'จอดับ', 'เปลี่ยนสาย', '2024-05-11', null, null);
select public.app_itrp_history_add('sg-hist1', null, '2024-06-10', 'จอดับอีก', 'เปลี่ยนจอ', '2024-06-11', null, null);
select public.app_itrp_history_add('sg-oldl', null, '2024-05-10', 'x', 'y', null, null, null);
select public.app_itrp_history_add('sg-comr', null, '2024-05-10', 'x', 'y', null, null, null);
select public.app_itrp_history_add('sg-leg1', null, '2024-05-10', 'x', 'y', null, null, null);

-- 3. สิทธิ์ ---------------------------------------------------------------
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select lives_ok($$ select * from public.app_itrp_device_suggestions() $$, 'the IT admin can read the suggestions');
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select lives_ok($$ select * from public.app_itrp_device_suggestions() $$, 'the IT approver can read the suggestions');
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select throws_ok($$ select * from public.app_itrp_device_suggestions() $$, '42501', 'เฉพาะผู้ดูแลงาน IT และผู้อนุมัติขั้น IT เท่านั้นที่ดูทะเบียนเครื่องได้', 'an ordinary employee cannot read the suggestions');
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select throws_ok($$ select * from public.app_itrp_device_suggestions() $$, '42501', 'เฉพาะผู้ดูแลงาน IT และผู้อนุมัติขั้น IT เท่านั้นที่ดูทะเบียนเครื่องได้', 'a department manager cannot read the suggestions');
select set_config('request.jwt.claims', pg_temp.sub(5), true);
select throws_ok($$ select * from public.app_itrp_device_suggestions() $$, '42501', 'เฉพาะผู้ดูแลงาน IT และผู้อนุมัติขั้น IT เท่านั้นที่ดูทะเบียนเครื่องได้', 'a staff member of another department cannot read the suggestions');
reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;
select throws_ok($$ select * from public.app_itrp_device_suggestions() $$, '42501', 'permission denied for function app_itrp_device_suggestions', 'anon cannot read the suggestions');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"1d900000-0000-0000-0000-000000000099","role":"authenticated"}', true);
select throws_ok($$ select * from public.app_itrp_device_suggestions() $$, '42501', null, 'a signed-in user who is not an employee is refused');

-- 4. เนื้อหา (ผู้ดูแลงาน IT) ------------------------------------------------
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select is(pg_temp.sg('SG-COM1'), 'SG-COM1=คอมพิวเตอร์ · คอมทดสอบ 1 · ModelX|itas', 'a code in both registers shows once, with the full register label (type, name, model) and source itas');
select is(pg_temp.sg('SG-COM3'), 'SG-COM3=คอมพิวเตอร์ · Intel Core i3|itas', 'a full-register computer with no name or model gets the CPU name of the short register on its label');
select is(pg_temp.sg('SG-COM4'), 'SG-COM4=คอมพิวเตอร์|itas', 'with no short-register row the label is just the type');
select is(pg_temp.sg('SG-COM5'), 'SG-COM5=คอมพิวเตอร์|itas', 'a short-register row without a CPU name adds nothing');
select is(pg_temp.sg('SG-COM6'), 'SG-COM6=คอมพิวเตอร์ · คอมมีชื่อ|itas', 'a label that already has a name is not extended with the CPU');
select is(pg_temp.sg('SG-AP2026001'), 'SG-AP2026001=อุปกรณ์เครือข่าย · AP ชั้น 2 · AP-X|itas', 'a network device with only a register number is offered by that number');
select is(pg_temp.sg('SG-MNT1'), 'SG-MNT1=จอภาพ · จอ 1|itas', 'the device code is used when both codes exist, and an identical model is not repeated');
select is(pg_temp.sg('SG-MNT-REG1'), '-', 'the register number of a device that has a device code is not offered separately');
select is(pg_temp.sg('SG-PRT1'), 'SG-PRT1=เครื่องพิมพ์|itas', 'a device with no name or model gets just its type as the label');
select is(pg_temp.sg('SG-REGONLY'), 'SG-REGONLY=เมาส์ · เมาส์มีแต่เลขทะเบียน|itas', 'an item with only a register number is offered by it');
select is(pg_temp.sg('SG-COMR'), '-', 'a retired register item is not offered (not even through its repair history)');
select is(pg_temp.sg('SG-LEG1'), 'SG-LEG1=เครื่องพิมพ์ · Intel Core i7|itrp', 'a code only in the short register is offered with its kind and CPU name');
select is(pg_temp.sg('SG-LEG2'), 'SG-LEG2=อื่นๆ|itrp', 'the "other" kind has a label');
select is(pg_temp.sg('SG-OLDL'), '-', 'a retired short-register device is not offered (not even through its repair history)');
select is(pg_temp.sg('SG-HIST1'), 'SG-HIST1=มีประวัติการซ่อม|history', 'a code that only has repair history is offered once, labelled as such');
select is((select count(*)::int from public.app_itrp_device_suggestions() s where s.code = 'SG-HIST1'), 1, 'two history rows of one code give one suggestion');
select is((select count(*)::int from (select s.code from public.app_itrp_device_suggestions() s group by s.code having count(*) > 1) d), 0, 'no code appears twice');
select is(pg_temp.sgo('SG-'), 'SG-AP2026001,SG-COM1,SG-COM3,SG-COM4,SG-COM5,SG-COM6,SG-HIST1,SG-LEG1,SG-LEG2,SG-MNT1,SG-PRT1,SG-REGONLY', 'the list is ordered by code');
select ok(position('SERIAL-SECRET-9' in (select string_agg(s::text, '') from public.app_itrp_device_suggestions() s)) = 0
      and position('AUTHNAME-SECRET' in (select string_agg(s::text, '') from public.app_itrp_device_suggestions() s)) = 0
      and position('ห้องลับ' in (select string_agg(s::text, '') from public.app_itrp_device_suggestions() s)) = 0
      and position('123456' in (select string_agg(s::text, '') from public.app_itrp_device_suggestions() s)) = 0, 'no serial, account name, place or price is returned');
select ok(position('สมชาย ลับสุดยอด' in (select string_agg(s::text, '') from public.app_itrp_device_suggestions() s)) = 0
      and position('ผู้ใช้เครื่องลับ' in (select string_agg(s::text, '') from public.app_itrp_device_suggestions() s)) = 0
      and position('แผนกลับ' in (select string_agg(s::text, '') from public.app_itrp_device_suggestions() s)) = 0
      and position('AS-SECRET-1' in (select string_agg(s::text, '') from public.app_itrp_device_suggestions() s)) = 0
      and position('หมายเหตุลับ' in (select string_agg(s::text, '') from public.app_itrp_device_suggestions() s)) = 0, 'no user name, division, asset number or note is returned (from either register)');
select ok((select bool_and(s.code = upper(s.code) and char_length(s.label) between 1 and 120 and s.source in ('itas', 'itrp', 'history')) from public.app_itrp_device_suggestions() s), 'every row has an upper-case code, a short label and a known source');
select is((select string_agg(distinct s.source, ',' order by s.source) from public.app_itrp_device_suggestions() s where s.code like 'SG-%'), 'history,itas,itrp', 'all three sources are present');
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select is(pg_temp.sgo('SG-'), 'SG-AP2026001,SG-COM1,SG-COM3,SG-COM4,SG-COM5,SG-COM6,SG-HIST1,SG-LEG1,SG-LEG2,SG-MNT1,SG-PRT1,SG-REGONLY', 'the IT approver sees the same list');

-- 5. โหมดทดสอบ: ผู้ใช้ persona เห็นเฉพาะข้อมูลโหมดทดสอบ ---------------------------
reset role;
select set_config('request.jwt.claims', '', true);
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(6), true);
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.p_sbx_it_admin')::uuid) $$, 'the admin enters the test mode as the IT admin persona');
select pg_temp.mk('NETWORK', '{"reg_no": "sbx-ap9", "name": "AP ทดสอบ"}'::jsonb);
select public.app_itrp_save_device('SBX-LEG9', 'computer', null, null, null, null, null, null, 'active', null);
select is(pg_temp.sgo('SBX-'), 'SBX-AP9,SBX-LEG9', 'the persona sees the test-mode register items');
select is(pg_temp.sgo('SG-'), '-', 'and none of the real ones');
select lives_ok($$ select public.app_sandbox_exit() $$, 'the admin leaves the test mode');
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select is(pg_temp.sgo('SBX-'), '-', 'back in real mode the test-mode items are not offered');
reset role;

select * from finish();
rollback;
