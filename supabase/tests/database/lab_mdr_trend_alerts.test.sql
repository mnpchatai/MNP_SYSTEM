-- ทดสอบสัญญาณแนวโน้มของรายงานทดสอบ MDR (20270211010000_lab_mdr_trend_alerts.sql)
--   กติกา: shift / trend / edge ขึ้นเมื่อครบจำนวนจุด และไม่ขึ้นเมื่อขาดหนึ่งวัน · วันผิดปกติวันเดียวไม่ขึ้น · SD = 0 ไม่ขึ้น
--   วงจร: ยังเป็นอยู่ = ขยายช่วงไม่แจ้งซ้ำ · หายไป = ปิด · กลับมาภายใน 12 ชม. = แถวเดิมเงียบ ๆ (คงการรับทราบ) · หลัง 12 ชม. = แถวใหม่แจ้งใหม่
--          สัญญาณที่หายไปก่อน commit ไม่แจ้ง (constraint trigger แบบ deferred)
--   ผู้รับ: หัวหน้าแผนก RB และผู้ช่วยได้คนละหนึ่งแถว · บัญชี lab-only หัวหน้าแผนก QA ผู้ไม่ active ดูอย่างเดียว admin ไม่ได้
--   สิทธิ์: anon / ไม่มี subject / staff / QA head ถูกปฏิเสธ · GODGAZ และหัวหน้าแผนก RB อ่านได้ รับทราบและอัปโหลดไม่ได้ · lab-only และ admin รับทราบได้ · โหมดทดสอบรับทราบไม่ได้
--   ข้อมูลทั้งหมดเป็นข้อมูลสมมติ (สูตร TRxxx, F2, 30 นาที 155 °C, MH คงที่ 100000 จึงมีสัญญาณเฉพาะ ML)
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ ----------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'public.lab_mdr_trend_alerts'::regclass), 'the alert table has RLS enabled');
select ok(not has_table_privilege('authenticated', 'public.lab_mdr_trend_alerts', 'select')
          and not has_table_privilege('authenticated', 'public.lab_mdr_trend_alerts', 'insert')
          and not has_table_privilege('authenticated', 'public.lab_mdr_trend_alerts', 'update')
          and not has_table_privilege('anon', 'public.lab_mdr_trend_alerts', 'select'),
  'the alert table is not reachable through the Data API');
select ok(exists (select 1 from pg_policy where polrelid = 'public.lab_mdr_trend_alerts'::regclass and polname = 'lab_only_no_access'),
  'the lab-only guard covers the alert table');
select ok(exists (select 1 from pg_trigger where tgrelid = 'public.lab_mdr_trend_alerts'::regclass and tgname = 'sandbox_guard' and not tgisinternal),
  'the sandbox guard covers the alert table');
select ok(exists (select 1 from pg_trigger where tgrelid = 'public.lab_mdr_tests'::regclass and tgname = 'lab_mdr_tests_trend' and not tgisinternal),
  'inserting MDR results recomputes the trend signals');
select ok(exists (select 1 from pg_trigger where tgrelid = 'public.lab_mdr_trend_alerts'::regclass and tgname = 'lab_mdr_trend_alerts_notify'
                  and tgdeferrable and tginitdeferred and not tgisinternal),
  'notifications are sent at commit (deferred constraint trigger)');
select ok(not has_function_privilege('anon', 'public.app_lab_mdr_trend(text,text)', 'execute')
          and not has_function_privilege('public', 'public.app_lab_mdr_trend(text,text)', 'execute')
          and has_function_privilege('authenticated', 'public.app_lab_mdr_trend(text,text)', 'execute'),
  'the trend read RPC is for signed-in users only');
select ok(not has_function_privilege('anon', 'public.app_lab_mdr_trend_ack(bigint,text)', 'execute')
          and not has_function_privilege('public', 'public.app_lab_mdr_trend_ack(bigint,text)', 'execute')
          and has_function_privilege('authenticated', 'public.app_lab_mdr_trend_ack(bigint,text)', 'execute'),
  'the acknowledge RPC is for signed-in users only');
select ok((select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
           where oid in ('public.app_lab_mdr_trend(text,text)'::regprocedure, 'public.app_lab_mdr_trend_ack(bigint,text)'::regprocedure)),
  'both RPCs are security definer with an empty search_path');
select ok((select provolatile = 's' from pg_proc where oid = 'public.app_lab_mdr_trend(text,text)'::regprocedure), 'the read RPC is stable');
select ok(not has_function_privilege('authenticated', 'private.lab_mdr_trend_refresh(text,text,boolean)', 'execute')
          and not has_function_privilege('authenticated', 'private.lab_mdr_trend_notify(bigint)', 'execute')
          and not has_function_privilege('authenticated', 'private.lab_mdr_trend_days(text,text)', 'execute')
          and not has_function_privilege('authenticated', 'private.lab_mdr_trend_signals(numeric[],date[])', 'execute')
          and not has_function_privilege('authenticated', 'private.lab_mdr_trend_recipients()', 'execute')
          and not has_function_privilege('authenticated', 'private.is_rb_head_employee(uuid)', 'execute')
          and not has_function_privilege('anon', 'private.is_rb_head_employee(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'private.can_access_lab()', 'execute'),
  'the private helpers are not callable through the Data API');

-- 2. ผู้ใช้ทดสอบ ------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('8e000000-0000-0000-0000-000000000001', 'trend-rb-head@mnp.local', '{}'::jsonb),
  ('8e000000-0000-0000-0000-000000000002', 'trend-rb-assistant@mnp.local', '{}'::jsonb),
  ('8e000000-0000-0000-0000-000000000003', 'trend-rb-inactive@mnp.local', '{}'::jsonb),
  ('8e000000-0000-0000-0000-000000000004', 'trend-qa-head@mnp.local', '{}'::jsonb),
  ('8e000000-0000-0000-0000-000000000005', 'trend-lab-only@mnp.local', '{}'::jsonb),
  ('8e000000-0000-0000-0000-000000000006', 'trend-godgaz@pilot.mnp.local', '{}'::jsonb),
  ('8e000000-0000-0000-0000-000000000007', 'trend-admin@mnp.local', '{}'::jsonb),
  ('8e000000-0000-0000-0000-000000000008', 'trend-staff@mnp.local', '{}'::jsonb);
update public.employees set auth_user_id = '8e000000-0000-0000-0000-000000000007' where id = '50000000-0000-0000-0000-000000000001';
update public.employees set auth_user_id = '8e000000-0000-0000-0000-000000000008' where id = '50000000-0000-0000-0000-000000000003';
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id, is_active)
select v.id::uuid, v.no, v.first_name, v.last_name, v.email, 'ทดสอบ',
       (select d.id from public.departments d where d.code = v.dept), (select r.id from public.roles r where r.code = v.role),
       v.auth::uuid, v.active
from (values
  -- หัวหน้าแผนก RB และผู้ช่วย = ผู้รับ
  ('8e000000-0000-0000-0000-000000000011', 'TRRB01', 'หัวหน้า', 'อาร์บี', 'trend-rb-head@mnp.local', 'RB', 'department_manager', '8e000000-0000-0000-0000-000000000001', true),
  ('8e000000-0000-0000-0000-000000000012', 'TRRB02', 'ผู้ช่วย', 'อาร์บี', 'trend-rb-assistant@mnp.local', 'RB', 'assistant_department_manager', '8e000000-0000-0000-0000-000000000002', true),
  -- หัวหน้าแผนก RB ที่ไม่ active · หัวหน้าแผนก RB ที่ยังไม่ผูกบัญชีล็อกอิน
  ('8e000000-0000-0000-0000-000000000013', 'TRRB03', 'เลิก', 'อาร์บี', 'trend-rb-inactive@mnp.local', 'RB', 'department_manager', '8e000000-0000-0000-0000-000000000003', false),
  ('8e000000-0000-0000-0000-000000000017', 'TRRB04', 'ไม่มี', 'บัญชี', 'trend-rb-nologin@mnp.local', 'RB', 'department_manager', null, true),
  -- หัวหน้าแผนก QA (ไม่ใช่ผู้รับ ดู LAB ได้อย่างเดียวตั้งแต่ 20270219010000)
  ('8e000000-0000-0000-0000-000000000014', 'TRQA01', 'หัวหน้า', 'คิวเอ', 'trend-qa-head@mnp.local', 'QA', 'department_manager', '8e000000-0000-0000-0000-000000000004', true),
  -- บัญชี lab-only อยู่ในแผนก RB ตำแหน่งผู้จัดการแผนก: ผ่านเงื่อนไขหัวหน้าแผนก แต่ต้องไม่ได้รับแจ้งเตือน
  ('8e000000-0000-0000-0000-000000000015', 'MNPLAB002', 'แล็บ', 'สอง', 'trend-lab-only@mnp.local', 'RB', 'department_manager', '8e000000-0000-0000-0000-000000000005', true),
  -- ดูอย่างเดียว (private.lab_access_employee_nos)
  ('8e000000-0000-0000-0000-000000000016', 'GODGAZ', 'ก็อด', 'แก๊ส', 'trend-godgaz@pilot.mnp.local', 'QA', 'staff', '8e000000-0000-0000-0000-000000000006', true)
) as v(id, no, first_name, last_name, email, dept, role, auth, active);
select is((select count(*) from public.employees where id::text like '8e000000-%'), 7::bigint, 'the seven test employees exist');
select is(private.lab_mdr_trend_recipients() @> array['8e000000-0000-0000-0000-000000000011', '8e000000-0000-0000-0000-000000000012']::uuid[],
  true, 'the RB head and assistant head are recipients');
select ok(not (private.lab_mdr_trend_recipients() && array['8e000000-0000-0000-0000-000000000013', '8e000000-0000-0000-0000-000000000014',
                                                           '8e000000-0000-0000-0000-000000000015', '8e000000-0000-0000-0000-000000000016',
                                                           '8e000000-0000-0000-0000-000000000017', '50000000-0000-0000-0000-000000000001']::uuid[]),
  'inactive, not signed-up, QA, lab-only, view-only and admin accounts are not recipients');

-- 3. ตัวช่วย (ใส่ผลตรงด้วยผู้ใช้ฐานข้อมูล ทีละคำสั่ง = trigger ทำงานทีละครั้งเหมือนการอัปโหลด) --------------------
create function pg_temp.days(p_formula text, p_first date, p_values numeric[]) returns void language plpgsql as $$
declare
  i integer;
begin
  for i in 1 .. cardinality(p_values) loop
    insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh)
    values (p_formula || 'F2', p_formula, 'F2', 'M1', p_first + (i - 1), '08:00', 155, 30, p_values[i], 100000);
  end loop;
end;
$$;
create function pg_temp.one(p_formula text, p_date date, p_ml numeric, p_machine text) returns void language sql as $$
  insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh)
  values (p_formula || 'F2', p_formula, 'F2', p_machine, p_date, '08:00', 155, 30, p_ml, 100000);
$$;
create function pg_temp.sent(p_employee uuid, p_formula text) returns bigint language sql as $$
  select count(*) from public.notifications n where n.recipient_id = p_employee and n.action_url = '/lab/mdr/F2/' || p_formula;
$$;
create function pg_temp.active(p_formula text) returns bigint language sql as $$
  select count(*) from public.lab_mdr_trend_alerts a where a.formula = p_formula and a.part = 'F2' and a.active;
$$;
create function pg_temp.as_user(p_auth text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_auth, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_user(text) to authenticated;

-- แจ้งเตือนทันทีที่จบแต่ละคำสั่ง (ปกติรอ commit ซึ่งเทสต์นี้ไม่ถึง) · ข้อ 9 ทดสอบแบบรอ commit แยก
set constraints all immediate;

-- 4. shift ---------------------------------------------------------------------------------
-- 6 วันอ้างอิง 10/12 (ค่าเฉลี่ย 11) + 13 ทุกวัน: 12 จุดยังไม่พอ (ต้อง 13) และไม่มีกติกาอื่นขึ้น (13 ยังไม่เกิน AVG + 2SD)
select pg_temp.days('TRSHIFT', '2026-10-01', array[10, 12, 10, 12, 10, 12, 13, 13, 13, 13, 13, 13]::numeric[]);
select is((select count(*) from public.lab_mdr_trend_alerts where formula = 'TRSHIFT'), 0::bigint, 'shift: 12 test days (one short) give no alert');
select pg_temp.days('TRSHIFT', '2026-10-13', array[13]::numeric[]);
select is(pg_temp.active('TRSHIFT'), 1::bigint, 'shift: the 13th test day opens exactly one alert');
select is((select jsonb_build_object('metric', metric, 'rule', rule, 'direction', direction, 'first', first_date, 'last', last_date,
                                     'points', points, 'ref_days', ref_days, 'ref_mean', ref_mean, 'set', set_minutes, 'temp', temperature_c)
           from public.lab_mdr_trend_alerts where formula = 'TRSHIFT' and active),
  '{"metric":"ml","rule":"shift","direction":"up","first":"2026-10-07","last":"2026-10-13","points":7,"ref_days":6,"ref_mean":11.000000,"set":30,"temp":155}'::jsonb,
  'shift: ML up, run = the last 7 test days, reference = the 6 days before');
select ok((select notified_at is not null and not needs_notify and acknowledged_at is null from public.lab_mdr_trend_alerts where formula = 'TRSHIFT' and active),
  'shift: the new alert is marked as notified');
select set_config('test.shift_id', (select id::text from public.lab_mdr_trend_alerts where formula = 'TRSHIFT' and active), true);
select is(pg_temp.sent('8e000000-0000-0000-0000-000000000011', 'TRSHIFT'), 1::bigint, 'the RB head gets exactly one notification');
select is(pg_temp.sent('8e000000-0000-0000-0000-000000000012', 'TRSHIFT'), 1::bigint, 'the RB assistant head gets exactly one notification');
select is((select pg_temp.sent('8e000000-0000-0000-0000-000000000013', 'TRSHIFT') + pg_temp.sent('8e000000-0000-0000-0000-000000000014', 'TRSHIFT')
                + pg_temp.sent('8e000000-0000-0000-0000-000000000015', 'TRSHIFT') + pg_temp.sent('8e000000-0000-0000-0000-000000000016', 'TRSHIFT')
                + pg_temp.sent('8e000000-0000-0000-0000-000000000017', 'TRSHIFT') + pg_temp.sent('50000000-0000-0000-0000-000000000001', 'TRSHIFT')),
  0::bigint, 'the inactive RB head, an RB head without login, the QA head, the lab-only account, GODGAZ and the admin get none');
select is((select jsonb_build_object('title', title, 'body', body, 'kind', kind, 'email', email_status, 'push', push_status, 'request', request_id)
           from public.notifications where recipient_id = '8e000000-0000-0000-0000-000000000011' and action_url = '/lab/mdr/F2/TRSHIFT'),
  jsonb_build_object('title', 'แนวโน้ม MDR สูตร TRSHIFT (F2): ML สูงขึ้น',
                     'body', 'ML สูงกว่าค่าอ้างอิง 7 วันทดสอบติดกัน · 7–13 ต.ค. 2569 · 30 นาที · 155 °C',
                     'kind', 'event', 'email', 'skipped', 'push', 'pending', 'request', null),
  'the notification is a Thai bell + push event (no email) that links to the formula page');

-- วันที่ 14 ยังเป็นอยู่: แถวเดิม ช่วงยาวขึ้น ไม่แจ้งซ้ำ
select pg_temp.days('TRSHIFT', '2026-10-14', array[13]::numeric[]);
select is((select jsonb_build_object('id', id::text, 'first', first_date, 'last', last_date, 'points', points)
           from public.lab_mdr_trend_alerts where formula = 'TRSHIFT' and active),
  jsonb_build_object('id', current_setting('test.shift_id'), 'first', '2026-10-07', 'last', '2026-10-14', 'points', 8),
  'shift still firing: the same row grows to 8 points');
select is(pg_temp.sent('8e000000-0000-0000-0000-000000000011', 'TRSHIFT'), 1::bigint, 'shift still firing: no second notification');

-- 5. สิทธิ์อ่าน / รับทราบ -------------------------------------------------------------------------
set local role authenticated;

-- หัวหน้าแผนก RB: เปิด MNP LAB ได้แบบดูอย่างเดียว
select pg_temp.as_user('8e000000-0000-0000-0000-000000000001');
select is(public.app_lab_access(), true, 'the RB head now has MNP LAB access');
select is(public.app_lab_can_write(), false, 'the RB head is view only');
select is(jsonb_array_length(public.app_lab_mdr_trend('F2', 'TRSHIFT')->'alerts'), 1, 'the RB head reads the alert of the formula');
select lives_ok($$ select public.app_lab_mdr_feed('F2', 'TRSHIFT') $$, 'the RB head can read the MDR feed of the formula');
select throws_ok(format('select public.app_lab_mdr_trend_ack(%s, %L)', current_setting('test.shift_id'), 'ยางล็อตใหม่'),
  'NOT_AUTHORIZED', 'the RB head cannot acknowledge');
select throws_ok($$ select public.app_lab_mdr_upload('[]'::jsonb) $$, 'NOT_AUTHORIZED', 'the RB head cannot upload MDR results');
select pg_temp.as_user('8e000000-0000-0000-0000-000000000002');
select is(public.app_lab_access(), true, 'the RB assistant head has MNP LAB access too');

-- หัวหน้าแผนก RB ที่ไม่ active · staff: ไม่มีสิทธิ์ · หัวหน้าแผนก QA ดูได้อย่างเดียว (20270219010000)
select pg_temp.as_user('8e000000-0000-0000-0000-000000000003');
select is(public.app_lab_access(), false, 'an inactive RB head has no LAB access');
select throws_ok($$ select public.app_lab_mdr_trend('F2') $$, 'NOT_AUTHORIZED', 'an inactive RB head cannot read the trend');
select pg_temp.as_user('8e000000-0000-0000-0000-000000000004');
select is(public.app_lab_access(), true, 'a QA head has view-only LAB access (20270219010000)');
select lives_ok($$ select public.app_lab_mdr_trend('F2') $$, 'a QA head can read the trend');
select throws_ok(format('select public.app_lab_mdr_trend_ack(%s, %L)', current_setting('test.shift_id'), 'ยางล็อตใหม่'),
  'NOT_AUTHORIZED', 'a QA head cannot acknowledge');
select pg_temp.as_user('8e000000-0000-0000-0000-000000000008');
select throws_ok($$ select public.app_lab_mdr_trend('F2') $$, 'NOT_AUTHORIZED', 'staff without LAB access cannot read the trend');
select throws_ok(format('select public.app_lab_mdr_trend_ack(%s, %L)', current_setting('test.shift_id'), 'ยางล็อตใหม่'),
  'NOT_AUTHORIZED', 'staff without LAB access cannot acknowledge');
select throws_ok($$ select * from public.lab_mdr_trend_alerts $$, '42501', null, 'staff cannot read the alert table directly');

-- GODGAZ (ดูอย่างเดียว): อ่านได้ รับทราบไม่ได้
select pg_temp.as_user('8e000000-0000-0000-0000-000000000006');
select lives_ok($$ select public.app_lab_mdr_trend('F2') $$, 'GODGAZ can read the trend');
select throws_ok(format('select public.app_lab_mdr_trend_ack(%s, %L)', current_setting('test.shift_id'), 'ยางล็อตใหม่'),
  'NOT_AUTHORIZED', 'GODGAZ (view only) cannot acknowledge');

-- ไม่มี subject · ชุดทดสอบไม่ถูกต้อง
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_trend('F2') $$, 'AUTH_REQUIRED', 'a call without a subject cannot read');
select throws_ok($$ select public.app_lab_mdr_trend_ack(1, 'ยางล็อตใหม่') $$, 'AUTH_REQUIRED', 'a call without a subject cannot acknowledge');

-- บัญชี lab-only: ตรวจข้อความสาเหตุ แล้วรับทราบ
select pg_temp.as_user('8e000000-0000-0000-0000-000000000005');
select throws_ok($$ select public.app_lab_mdr_trend('F3') $$, 'LAB_MDR_INVALID_PART', 'an unknown part is refused');
select throws_ok($$ select public.app_lab_mdr_trend(null) $$, 'LAB_MDR_INVALID_PART', 'a missing part is refused');
select throws_ok(format('select public.app_lab_mdr_trend_ack(%s, %L)', current_setting('test.shift_id'), '  ab  '),
  'LAB_MDR_TREND_INVALID_NOTE', 'a cause shorter than 3 characters after trimming is refused');
select throws_ok(format('select public.app_lab_mdr_trend_ack(%s, null)', current_setting('test.shift_id')),
  'LAB_MDR_TREND_INVALID_NOTE', 'a missing cause is refused');
select throws_ok(format('select public.app_lab_mdr_trend_ack(%s, %L)', current_setting('test.shift_id'), repeat('ก', 501)),
  'LAB_MDR_TREND_INVALID_NOTE', 'a cause longer than 500 characters is refused');
select throws_ok($$ select public.app_lab_mdr_trend_ack(-1, 'ยางล็อตใหม่') $$, 'LAB_MDR_TREND_NOT_FOUND', 'an unknown alert is refused');
select lives_ok(format('select public.app_lab_mdr_trend_ack(%s, %L)', current_setting('test.shift_id'), '  สารตัวเร่งล็อตใหม่  '),
  'a lab-only account acknowledges with a cause');
select throws_ok(format('select public.app_lab_mdr_trend_ack(%s, %L)', current_setting('test.shift_id'), 'กดซ้ำ'),
  'LAB_MDR_TREND_ALREADY_ACKNOWLEDGED', 'a second acknowledgement is refused');
select is((select jsonb_build_object('ack', a->'acknowledged', 'by', a->'acknowledged_by_name', 'note', a->'ack_note', 'text', a->>'rule')
           from jsonb_array_elements(public.app_lab_mdr_trend('F2', 'TRSHIFT')->'alerts') a),
  '{"ack":true,"by":"แล็บ สอง","note":"สารตัวเร่งล็อตใหม่","text":"shift"}'::jsonb,
  'the read RPC shows who acknowledged and the trimmed cause');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*) from public.audit_logs where action = 'LAB_MDR_TREND_ACK' and entity_type = 'lab_mdr_trend_alerts'
           and entity_id = current_setting('test.shift_id') and actor_id = '8e000000-0000-0000-0000-000000000015'),
  1::bigint, 'the acknowledgement is written to the audit log');

-- anon
set local role anon;
select throws_ok($$ select public.app_lab_mdr_trend('F2') $$, '42501', null, 'anon cannot read the trend (grant)');
select throws_ok($$ select public.app_lab_mdr_trend_ack(1, 'ยางล็อตใหม่') $$, '42501', null, 'anon cannot acknowledge (grant)');
reset role;

-- 6. หายไป · กลับมาภายใน 12 ชม. · กลับมาหลัง 12 ชม. -----------------------------------------------
-- วันที่ 15 = 9: 7 จุดล่าสุดไม่อยู่เหนือค่าอ้างอิงทั้งหมดแล้ว (9 ต่ำกว่า AVG − 2SD ของ 12 วันก่อน แต่เพียง 1 ใน 3 วันล่าสุด)
select pg_temp.days('TRSHIFT', '2026-10-15', array[9]::numeric[]);
select ok((select not active and resolved_at is not null from public.lab_mdr_trend_alerts where id = current_setting('test.shift_id')::bigint),
  'the alert resolves when the signal goes away');
select is(pg_temp.active('TRSHIFT'), 0::bigint, 'no alert of the formula stays active');
set local role authenticated;
select pg_temp.as_user('8e000000-0000-0000-0000-000000000005');
select is(jsonb_array_length(public.app_lab_mdr_trend('F2', 'TRSHIFT')->'alerts'), 0, 'a resolved alert is not listed');
select throws_ok(format('select public.app_lab_mdr_trend_ack(%s, %L)', current_setting('test.shift_id'), 'ยางล็อตใหม่'),
  'LAB_MDR_TREND_NOT_ACTIVE', 'a resolved alert cannot be acknowledged');
reset role;
select set_config('request.jwt.claims', '', true);

-- ผลอีกครั้งของวันเดียวกัน (17) → ค่าเฉลี่ยวันที่ 15 = 13 สัญญาณกลับมา: แถวเดิม คงการรับทราบ ไม่แจ้งซ้ำ
select pg_temp.one('TRSHIFT', '2026-10-15', 17, 'M2');
select is((select jsonb_build_object('id', id::text, 'active', active, 'ack', acknowledged_at is not null, 'note', ack_note, 'last', last_date)
           from public.lab_mdr_trend_alerts where formula = 'TRSHIFT' and active),
  jsonb_build_object('id', current_setting('test.shift_id'), 'active', true, 'ack', true, 'note', 'สารตัวเร่งล็อตใหม่', 'last', '2026-10-15'),
  'firing again within 12 hours re-activates the same row with its acknowledgement');
select is((select count(*) from public.lab_mdr_trend_alerts where formula = 'TRSHIFT'), 1::bigint, 'quiet re-activation adds no row');
select is(pg_temp.sent('8e000000-0000-0000-0000-000000000011', 'TRSHIFT'), 1::bigint, 'quiet re-activation sends no notification');

-- ผลที่สาม (1) → ค่าเฉลี่ย 9 หายอีกครั้ง · ย้อนเวลาปิดไป 13 ชม. · ผลที่สี่ (30) → ค่าเฉลี่ย 14.25 กลับมา = แถวใหม่ แจ้งใหม่
select pg_temp.one('TRSHIFT', '2026-10-15', 1, 'M3');
select is(pg_temp.active('TRSHIFT'), 0::bigint, 'the alert resolves again');
update public.lab_mdr_trend_alerts set resolved_at = now() - interval '13 hours' where id = current_setting('test.shift_id')::bigint;
select pg_temp.one('TRSHIFT', '2026-10-15', 30, 'M4');
select is((select count(*) from public.lab_mdr_trend_alerts where formula = 'TRSHIFT'), 2::bigint, 'firing again after 12 hours opens a new row');
select ok((select id <> current_setting('test.shift_id')::bigint and acknowledged_at is null and points = 7
           from public.lab_mdr_trend_alerts where formula = 'TRSHIFT' and active),
  'the new row starts unacknowledged');
select is(pg_temp.sent('8e000000-0000-0000-0000-000000000011', 'TRSHIFT'), 2::bigint, 'the new row notifies the RB head again');
select set_config('test.shift2_id', (select id::text from public.lab_mdr_trend_alerts where formula = 'TRSHIFT' and active), true);

-- 7. trend และ edge -------------------------------------------------------------------------
-- trend: 5 วันอ้างอิง + 11.1–11.5 = 10 จุด (ขาดหนึ่งวัน) ไม่ขึ้น · เพิ่มวันอ้างอิงที่เก่ากว่า → 11 จุด ขึ้น
select pg_temp.days('TRTREND', '2026-10-01', array[10, 12, 10, 12, 10, 11.1, 11.2, 11.3, 11.4, 11.5]::numeric[]);
select is((select count(*) from public.lab_mdr_trend_alerts where formula = 'TRTREND'), 0::bigint, 'trend: 10 test days (one short) give no alert');
select pg_temp.days('TRTREND', '2026-09-30', array[12]::numeric[]);
select is((select jsonb_build_object('rule', rule, 'direction', direction, 'first', first_date, 'last', last_date, 'points', points, 'ref_days', ref_days)
           from public.lab_mdr_trend_alerts where formula = 'TRTREND' and active),
  '{"rule":"trend","direction":"up","first":"2026-10-06","last":"2026-10-10","points":5,"ref_days":6}'::jsonb,
  'trend: 5 rising test days after 6 reference days fire (the only rule)');
select is(pg_temp.sent('8e000000-0000-0000-0000-000000000011', 'TRTREND'), 1::bigint, 'trend: the RB head is notified once');

-- edge: 6 วันอ้างอิง (11 ± 1.095) + 5, 11 = 8 จุด ไม่ขึ้น · + 5 = 2 ใน 3 ต่ำกว่า AVG − 2SD
select pg_temp.days('TREDGE', '2026-10-01', array[10, 12, 10, 12, 10, 12, 5, 11]::numeric[]);
select is((select count(*) from public.lab_mdr_trend_alerts where formula = 'TREDGE'), 0::bigint, 'edge: 8 test days (one short) give no alert');
select pg_temp.days('TREDGE', '2026-10-09', array[5]::numeric[]);
select is((select jsonb_build_object('rule', rule, 'direction', direction, 'first', first_date, 'last', last_date, 'points', points,
                                     'ref_days', ref_days, 'ref_mean', ref_mean, 'ref_sd', ref_sd)
           from public.lab_mdr_trend_alerts where formula = 'TREDGE' and active),
  '{"rule":"edge","direction":"down","first":"2026-10-07","last":"2026-10-09","points":3,"ref_days":6,"ref_mean":11.000000,"ref_sd":1.095445}'::jsonb,
  'edge: 2 of the last 3 test days below AVG − 2SD fire downwards');

-- วันผิดปกติวันเดียวไม่ขึ้น · SD ของวันอ้างอิง = 0 ไม่ขึ้น
select pg_temp.days('TRODD', '2026-10-01', array[10, 12, 10, 12, 10, 12, 10, 12, 10, 12, 10, 12, 30]::numeric[]);
select is((select count(*) from public.lab_mdr_trend_alerts where formula = 'TRODD'), 0::bigint, 'a single odd test day gives no alert');
select pg_temp.days('TRFLAT', '2026-10-01', array[10, 10, 10, 10, 10, 10, 10, 15, 15]::numeric[]);
select is((select count(*) from public.lab_mdr_trend_alerts where formula = 'TRFLAT'), 0::bigint, 'a reference with SD 0 gives no edge alert');
select pg_temp.days('TRFEW', '2026-10-01', array[10, 12, 10, 12, 10]::numeric[]);

-- ผลอ่านของรายการสูตร (ทุกสูตรของ F2)
set local role authenticated;
select pg_temp.as_user('8e000000-0000-0000-0000-000000000005');
select is((select jsonb_object_agg(f->>'formula', (f->>'days')::integer) from jsonb_array_elements(public.app_lab_mdr_trend('F2')->'formulas') f
           where f->>'formula' like 'TR%'),
  '{"TRSHIFT":15,"TRTREND":11,"TREDGE":9,"TRODD":13,"TRFLAT":9,"TRFEW":5}'::jsonb,
  'the list gets the number of test days per formula (enough data from 9)');
select is((public.app_lab_mdr_trend('F2')->>'min_days')::integer, 9, 'the read RPC states the minimum of 9 test days');
select is((select jsonb_agg(a->>'formula' order by a->>'formula') from jsonb_array_elements(public.app_lab_mdr_trend('F2')->'alerts') a
           where a->>'formula' like 'TR%'),
  '["TREDGE","TRSHIFT","TRTREND"]'::jsonb, 'the list gets only the active alerts');
select is(jsonb_array_length(public.app_lab_mdr_trend('F1')->'alerts'), 0, 'one part never returns the alerts of the other part');
select lives_ok(format('select public.app_lab_mdr_trend_ack(%s, %L)', (select (a->>'id') from jsonb_array_elements(public.app_lab_mdr_trend('F2', 'TRTREND')->'alerts') a), 'abc'),
  'a cause of exactly 3 characters is accepted');
reset role;
select set_config('request.jwt.claims', '', true);

-- 8. admin: รับทราบได้ · ในโหมดทดสอบรับทราบไม่ได้ ---------------------------------------------------
select set_config('test.sbx_persona', (select id::text from public.employees where employee_no = 'SBX-RB-STAFF'), true);
set local role authenticated;
select pg_temp.as_user('8e000000-0000-0000-0000-000000000007');
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.sbx_persona')::uuid) $$, 'the admin enters the sandbox');
select throws_ok(format('select public.app_lab_mdr_trend_ack(%s, %L)', current_setting('test.shift2_id'), 'ทดสอบ'),
  'P0001', 'SANDBOX_MODULE_UNSUPPORTED', 'an admin in test mode cannot acknowledge');
select lives_ok($$ select public.app_sandbox_exit() $$, 'the admin leaves the sandbox');
select lives_ok(format('select public.app_lab_mdr_trend_ack(%s, %L)', current_setting('test.shift2_id'), repeat('ข', 500)),
  'an admin acknowledges with a cause of exactly 500 characters');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select acknowledged_by from public.lab_mdr_trend_alerts where id = current_setting('test.shift2_id')::bigint),
  '50000000-0000-0000-0000-000000000001'::uuid, 'the acknowledging admin is recorded');

-- 9. สัญญาณที่หายไปก่อน commit ไม่แจ้ง (การอัปโหลดหนึ่งครั้งเพิ่มผลทีละไฟล์) ------------------------------------
set constraints all deferred;
select pg_temp.days('TRTRANS', '2026-10-01', array[10, 12, 10, 12, 10, 12, 13, 13, 13, 13, 13, 13, 13]::numeric[]);
select is(pg_temp.active('TRTRANS'), 1::bigint, 'transient: the first result of the day opens an alert inside the upload');
select pg_temp.one('TRTRANS', '2026-10-13', 1, 'M2');
select is(pg_temp.active('TRTRANS'), 0::bigint, 'transient: the next file of the same day removes it again');
set constraints all immediate;
select is(pg_temp.sent('8e000000-0000-0000-0000-000000000011', 'TRTRANS'), 0::bigint, 'transient: nothing is sent at commit for an alert that is gone');
select ok((select notified_at is null from public.lab_mdr_trend_alerts where formula = 'TRTRANS'), 'transient: the row stays un-notified');

select * from finish();
rollback;
