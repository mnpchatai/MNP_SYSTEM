-- ============================================================================
-- แผนผลิต (Gantt) เฟส 4 ขั้น M3.1: แจ้งเตือนของฝ่ายขายเปิดหน้าใบของฝ่ายขาย
-- เจ้าของตัดสิน 2026-12-03: ฝ่ายขาย (SA) เปิดหน้าแผนผลิตไม่ได้ จึงเห็นแจ้งเตือนของแผนผลิตบนหน้าของฝ่ายขายเอง (#/sa)
--   และลิงก์ของแจ้งเตือนที่ฝ่ายขายได้รับพาไปหน้าใบของฝ่ายขาย ไม่ใช่หน้าแผนผลิต
--   ลิงก์ต่อผู้รับ (private.gantt_alert_send):
--     ฝ่ายขาย (private.bom_can_sell) + ใบเลยกำหนด / กลับมาทันกำหนด = '/sa/order/<เลขใบ>' → #/sa?order=<เลขใบ>
--     ฝ่ายขาย + สรุป 08:30 (และชนิดอื่นที่ไม่มีเลขใบ) = '/sa/orders' → #/sa?tab=orders (รายการใบของฝ่ายขาย)
--     คนอื่นทุกคน (ฝ่ายวางแผน หัวหน้าแผนก ผู้จัดการ) = '/pp/gantt' → #/pp?p=gantt เหมือนเดิม
--   ลิงก์ใช้ทั้งทางจริง (public.notifications.action_url) และโหมดทดสอบ (public.bom_plan_alerts.action_url ใหม่) รายการทดสอบจึงตรงกับของจริง
--   app.js notificationHref · notify-email linkFor · notify-push pushUrlFor ต้องแปลงสองเส้นทางใหม่เหมือนกัน (scripts/tests/gantt-notify-links.test.mjs)
--   ผู้รับ ข้อความ จังหวะการแจ้ง และการกันแจ้งซ้ำไม่เปลี่ยน
--
-- สิ่งที่แตะ
--   public.bom_plan_alerts: เพิ่มคอลัมน์ action_url (ว่างได้ · ไม่เกิน 300 ตัวอักษร) · แถวเดิมคงว่าง · สิทธิ์ตาราง / RLS / trigger เดิม (ไม่มีสิทธิ์ตรงของ anon / authenticated)
--   private.gantt_alert_send: เพิ่มพารามิเตอร์ท้าย p_order_pi text default null (drop ฉบับ 7 พารามิเตอร์ แล้วสร้างฉบับ 8 พารามิเตอร์ · revoke ซ้ำ)
--     ผู้เรียกเดิมที่ไม่ส่งเลขใบ (private.gantt_alert_on_change ย้ายคิว / งานด่วน · สรุป 08:30) ใช้ได้เหมือนเดิมด้วยค่าตั้งต้น
--   public.app_gantt_alerts_sync: ส่งเลขใบ (bom_orders.pi_no จาก order_pk) ให้ gantt_alert_send ของใบเลยกำหนดและกลับมาทันกำหนดเท่านั้น
--     ส่วนอื่นเหมือนนิยามใน 20270130010000 ทุกไบต์ · revoke / grant เดิม
--   private.gantt_alert_summary: ตรวจ "ส่งสรุปวันนี้แล้ว" ของทางจริงด้วยลิงก์ทั้ง '/pp/gantt' และ '/sa/orders' · ส่วนอื่นเหมือนเดิม
--   private.gantt_alert_feed: แต่ละรายการมี 'url' (action_url · ว่างได้สำหรับแถวก่อน migration นี้)
--   ไม่แตะ: ตาราง / policy / trigger ของ M3 · gantt_alert_people / recipients / message / on_change · app_gantt_alerts · งาน pg_cron
--
-- ลำดับ deploy: apply migration นี้ที่ production (เมื่อผู้ใช้อนุมัติ) ก่อน merge หน้าเว็บที่อ่าน 'url' ของรายการแจ้งเตือน
--   หน้าเว็บใหม่กับฐานเก่า: รายการไม่มี url = หน้าฝ่ายขายไม่มีชิปแจ้งเตือนต่อใบ และกล่องรายการไม่มีลิงก์ (ส่วนอื่นใช้ได้เหมือนเดิม)
--   Edge Functions notify-email (linkFor) และ notify-push (pushUrlFor) ต้อง deploy ใหม่เพื่อให้ลิงก์ของฝ่ายขายเปิดหน้าใบ (ก่อน deploy = หน้าการแจ้งเตือน)
--     แจ้งเตือนจริงยังไม่เกิดจนกว่า BOM เปิดใช้จริง (private.bom_real_open() = false) จึง deploy หลัง merge ได้
--
-- Rollback: แทน public.app_gantt_alerts_sync / private.gantt_alert_summary / private.gantt_alert_feed ด้วยนิยามใน 20270130010000 ·
--   drop function private.gantt_alert_send(boolean, uuid[], text, text, text, uuid, timestamptz, text) แล้วสร้างฉบับ 7 พารามิเตอร์ของ 20270130010000 (พร้อม revoke) ·
--   alter table public.bom_plan_alerts drop column action_url (แถวทดสอบเท่านั้น) · แถว notifications ที่สร้างไปแล้วคงลิงก์เดิม (ระฆังที่ไม่รู้จักลิงก์ = ไม่มีลิงก์)
-- ============================================================================

-- 0. ตรวจฐานที่ migration นี้ต่อยอด (M3 ต้องมีครบ และยังไม่ถูกแก้) -------------------------------------------------------
do $$
begin
  if to_regclass('public.bom_plan_alerts') is null or to_regclass('public.bom_plan_alert_states') is null
     or to_regprocedure('private.gantt_alert_send(boolean,uuid[],text,text,text,uuid,timestamptz)') is null
     or to_regprocedure('private.gantt_alert_feed(uuid)') is null or to_regprocedure('private.gantt_alert_summary(timestamptz)') is null
     or to_regprocedure('private.gantt_alert_on_change()') is null or to_regprocedure('private.gantt_alert_recipients(public.bom_plan_alert_states)') is null
     or to_regprocedure('private.gantt_alert_message(public.bom_plan_alert_states,text)') is null
     or to_regprocedure('public.app_gantt_alerts_sync(jsonb)') is null or to_regprocedure('public.app_gantt_alerts()') is null then
    raise exception 'ไม่พบแจ้งเตือนของแผนผลิตเฟส 4 M3 กรุณา apply 20270130010000_gantt_phase4_m3_alerts.sql ก่อน';
  end if;
  if to_regprocedure('private.bom_can_sell(public.employees)') is null or to_regprocedure('private.bom_real_open()') is null then
    raise exception 'ไม่พบตัวช่วยของ BOM (bom_can_sell / bom_real_open)';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bom_plan_alerts' and column_name = 'action_url') then
    raise exception 'public.bom_plan_alerts มีคอลัมน์ action_url แล้ว (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if to_regprocedure('private.gantt_alert_send(boolean,uuid[],text,text,text,uuid,timestamptz,text)') is not null then
    raise exception 'private.gantt_alert_send ฉบับ 8 พารามิเตอร์มีอยู่แล้ว (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if position('/sa/' in pg_get_functiondef('public.app_gantt_alerts_sync(jsonb)'::regprocedure)) > 0
     or position('p_order_pi' in pg_get_functiondef('public.app_gantt_alerts_sync(jsonb)'::regprocedure)) > 0
     or position('/sa/' in pg_get_functiondef('private.gantt_alert_summary(timestamptz)'::regprocedure)) > 0 then
    raise exception 'app_gantt_alerts_sync / gantt_alert_summary ถูกแก้หลัง 20270130010000 แล้ว (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
end $$;

-- 1. ลิงก์ของรายการแจ้งเตือนในโหมดทดสอบ (เท่ากับ notifications.action_url ของทางจริง) --------------------------------------
alter table public.bom_plan_alerts add column action_url text check (action_url is null or char_length(action_url) between 1 and 300);
comment on column public.bom_plan_alerts.action_url is 'ลิงก์ของแจ้งเตือน (เท่ากับ notifications.action_url ของทางจริง): /pp/gantt · /sa/order/<เลขใบ> · /sa/orders · ว่าง = แถวก่อน 20270131010000';

-- 2. ส่ง: เพิ่มเลขใบ (p_order_pi) เพื่อเลือกลิงก์ต่อผู้รับ ---------------------------------------------------------------------------
-- p_kind: late / on_time / shortage / overload / queue / urgent = ทันที (กระดิ่ง + push · email_status 'skipped' notify-email จึงไม่ส่ง)
--         summary = สรุป 08:30 (กระดิ่ง + อีเมล · push_status 'skipped')
-- p_order_pi: เลขใบของใบเลยกำหนด / กลับมาทันกำหนด (ผู้เรียกอื่นไม่ส่ง = null)
-- ลิงก์ต่อผู้รับ: ฝ่ายขาย (private.bom_can_sell) = '/sa/order/<เลขใบ>' เมื่อมีเลขใบ ไม่เช่นนั้น '/sa/orders' (ฝ่ายขายเปิดหน้าแผนผลิตไม่ได้) · คนอื่น = '/pp/gantt'
-- ไม่ส่งถึง p_exclude (ผู้ที่กดเอง) · ผู้รับซ้ำในชุดเดียวได้แถวเดียว · แถวจริงหนึ่งแถวล้มไม่ทำให้ธุรกรรมของผู้เรียกล้ม (แบบ private.office_notify)
drop function private.gantt_alert_send(boolean, uuid[], text, text, text, uuid, timestamptz);
create function private.gantt_alert_send(p_test boolean, p_recipients uuid[], p_kind text, p_title text, p_body text,
                                         p_exclude uuid default null, p_at timestamptz default now(), p_order_pi text default null)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_n integer := 0;
  v_title text := left(btrim(coalesce(p_title, '')), 200);
  v_body text := left(btrim(coalesce(p_body, '')), 1500);
  v_summary boolean := p_kind = 'summary';
  v_pi text := nullif(btrim(coalesce(p_order_pi, '')), '');
  v_sa boolean;
  v_url text;
begin
  if v_title = '' then return 0; end if;
  if v_body = '' then v_body := v_title; end if;
  -- เลขใบรับมาไม่เกิน 40 ตัวอักษร (app_gantt_alerts_sync) · ยาวผิดปกติ = ไม่ใส่ในลิงก์ (ลิงก์ไม่เกิน 300 ตัวอักษร)
  if char_length(v_pi) > 200 then v_pi := null; end if;
  for v_id in select distinct u.id from unnest(coalesce(p_recipients, '{}'::uuid[])) as u(id) where u.id is not null and u.id is distinct from p_exclude loop
    select coalesce(private.bom_can_sell(e), false) into v_sa from public.employees e where e.id = v_id;
    v_url := case when coalesce(v_sa, false) and v_pi is not null then '/sa/order/' || v_pi
                  when coalesce(v_sa, false) then '/sa/orders'
                  else '/pp/gantt' end;
    if p_test then
      -- โหมดทดสอบ: รายการของบัญชีทดสอบ (หน้าแผนผลิต · หน้าฝ่ายขาย) เท่านั้น
      insert into public.bom_plan_alerts (is_test, recipient_id, kind, title, body, action_url, created_at) values (true, v_id, p_kind, v_title, v_body, v_url, p_at);
      v_n := v_n + 1;
    elsif private.bom_real_open() and (auth.uid() is null or (private.sandbox_persona()).id is null) then
      -- โหมดจริง (หลังเปิดใช้ BOM จริง): คิวกลางของการแจ้งเตือน
      begin
        insert into public.notifications (recipient_id, title, body, action_url, kind, email_status, push_status, created_at)
        values (v_id, v_title, v_body, v_url, 'event',
                case when v_summary then 'pending' else 'skipped' end, case when v_summary then 'skipped' else 'pending' end, p_at);
        v_n := v_n + 1;
      exception when others then
        raise warning 'gantt_alert_send: ส่งแจ้งเตือนถึง % ไม่สำเร็จ: % [%]', v_id, sqlerrm, sqlstate;
      end;
    end if;
    -- นอกจากนี้ (โหมดจริงก่อนเปิดใช้): ไม่ส่งอะไรเลย
  end loop;
  return v_n;
end;
$$;
revoke all on function private.gantt_alert_send(boolean, uuid[], text, text, text, uuid, timestamptz, text) from public, anon, authenticated;

-- 3. รายการของผู้รับหนึ่งคน (โหมดทดสอบ): ใหม่สุดก่อน 30 รายการ · [{at (ISO UTC), kind, title, body, url (ว่างได้)}] ----------------
create or replace function private.gantt_alert_feed(p_recipient uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'at', to_char(a.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'kind', a.kind, 'title', a.title, 'body', a.body, 'url', a.action_url)
    order by a.created_at desc, a.id), '[]'::jsonb)
  from (select * from public.bom_plan_alerts b where b.is_test and b.recipient_id = p_recipient order by b.created_at desc, b.id limit 30) a
$$;
revoke all on function private.gantt_alert_feed(uuid) from public, anon, authenticated;

-- 4. RPC ส่งสถานะปัจจุบัน: นิยามของ 20270130010000 · ต่างเฉพาะส่งเลขใบ (p_order_pi) ของใบเลยกำหนด / กลับมาทันกำหนดให้ gantt_alert_send ---------
-- กติกาทั้งหมดของคำขอ การตรวจ การเขียน และผลลัพธ์ ดูหัวข้อ 6 ของ 20270130010000_gantt_phase4_m3_alerts.sql
create or replace function public.app_gantt_alerts_sync(p_state jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_test boolean;
  v_kinds text[] := '{}'::text[];
  v_sources text[] := '{}'::text[];
  v_keys text[] := '{}'::text[];
  v_rows jsonb := '[]'::jsonb;
  v_item jsonb;
  v_part jsonb;
  v_subject text;
  v_num numeric;
  v_codes numeric;
  v_depts text[];
  v_allowed text[];
  v_pk uuid;
  v_dept text;
  v_status text;
  v_text text;
  v_at timestamptz;
  v_week date;
  v_monday date := (now() at time zone 'Asia/Bangkok')::date - (extract(isodow from (now() at time zone 'Asia/Bangkok')::date)::integer - 1);
  v_row public.bom_plan_alert_states%rowtype;
  v_found boolean;
  v_notify boolean;
  v_msg text[];
  v_notified integer := 0;
  v_resolved integer := 0;
  v_iso constant text := '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,6})?)?(Z|[+-][0-9]{2}:[0-9]{2})$';
  v_job_depts constant text[] := array['ST', 'RB', 'GR', 'PT', 'BG', 'PK'];
begin
  perform private.lab_only_block();
  v_actor := private.bom_actor();
  -- 1. ผู้เรียก: ผู้อ่าน BOM
  if not coalesce(private.bom_can_read(v_actor), false) then raise exception 'BOM_FORBIDDEN'; end if;
  -- 2. รูปของคำขอ
  if p_state is null or jsonb_typeof(p_state) <> 'object' or octet_length(p_state::text) > 1000000
     or exists (select 1 from jsonb_object_keys(p_state) as k(key) where k.key not in ('late', 'shortage', 'overload')) then
    raise exception 'GANTT_INVALID';
  end if;
  v_test := private.bom_test_mode();

  -- 3. ตรวจทั้งชุด (ยังไม่เขียนอะไร) → v_rows = แถวที่ปรับรูปแล้ว
  -- 3.1 ใบที่เลยกำหนด
  v_part := p_state -> 'late';
  if v_part is not null and jsonb_typeof(v_part) <> 'null' then
    if jsonb_typeof(v_part) <> 'array' or jsonb_array_length(v_part) > 2000 then raise exception 'GANTT_INVALID'; end if;
    v_kinds := v_kinds || 'late'::text;
    for v_item in select e.value from jsonb_array_elements(v_part) as e(value) loop
      if jsonb_typeof(v_item) <> 'object' or jsonb_typeof(v_item -> 'order') is distinct from 'string' or jsonb_typeof(v_item -> 'daysLate') is distinct from 'number'
         or (v_item ? 'depts' and jsonb_typeof(v_item -> 'depts') not in ('array', 'null')) then
        raise exception 'GANTT_INVALID';
      end if;
      v_subject := btrim(v_item ->> 'order');
      v_num := (v_item ->> 'daysLate')::numeric;
      if char_length(v_subject) < 1 or char_length(v_subject) > 40 or ('late|' || v_subject) = any (v_keys)
         or v_num <> trunc(v_num) or v_num < 1 or v_num > 3650 then
        raise exception 'GANTT_INVALID';
      end if;
      if exists (select 1 from jsonb_array_elements(coalesce(nullif(v_item -> 'depts', 'null'::jsonb), '[]'::jsonb)) as d(value) where jsonb_typeof(d.value) <> 'string') then
        raise exception 'GANTT_INVALID';
      end if;
      select coalesce(array_agg(d.value order by d.n), '{}'::text[]) into v_depts
      from jsonb_array_elements_text(coalesce(nullif(v_item -> 'depts', 'null'::jsonb), '[]'::jsonb)) with ordinality as d(value, n);
      if cardinality(v_depts) > 6 or cardinality(v_depts) <> (select count(distinct u.dept) from unnest(v_depts) as u(dept)) then raise exception 'GANTT_INVALID'; end if;
      select o.id into v_pk from public.bom_orders o
      where o.is_test = v_test and o.pi_no = v_subject and o.status in ('released', 'in_progress');
      if not found then raise exception 'GANTT_STALE'; end if;
      select coalesce(array_agg(distinct j.dept), '{}'::text[]) into v_allowed
      from public.bom_jobs j where j.order_pk = v_pk and j.is_test = v_test and j.status <> 'cancelled' and j.dept = any (v_job_depts);
      if not (v_depts <@ v_allowed) then raise exception 'GANTT_INVALID'; end if;
      v_keys := v_keys || ('late|' || v_subject);
      v_rows := v_rows || jsonb_build_array(jsonb_build_object('kind', 'late', 'subject', v_subject, 'order_pk', v_pk, 'depts', to_jsonb(v_depts),
                                                               'detail', jsonb_build_object('daysLate', v_num::integer)));
    end loop;
  end if;

  -- 3.2 วัตถุดิบไม่พอ
  v_part := p_state -> 'shortage';
  if v_part is not null and jsonb_typeof(v_part) <> 'null' then
    if jsonb_typeof(v_part) <> 'object' or jsonb_typeof(v_part -> 'sources') is distinct from 'array' or jsonb_typeof(v_part -> 'items') is distinct from 'array'
       or jsonb_array_length(v_part -> 'items') > 5000 or jsonb_array_length(v_part -> 'sources') < 1 or jsonb_array_length(v_part -> 'sources') > 2
       or exists (select 1 from jsonb_array_elements(v_part -> 'sources') as s(value)
                  where jsonb_typeof(s.value) <> 'string' or (s.value #>> '{}') not in ('part', 'chemical')) then
      raise exception 'GANTT_INVALID';
    end if;
    select array_agg(distinct s.value) into v_sources from jsonb_array_elements_text(v_part -> 'sources') as s(value);
    if cardinality(v_sources) <> jsonb_array_length(v_part -> 'sources') then raise exception 'GANTT_INVALID'; end if;
    v_kinds := v_kinds || 'shortage'::text;
    for v_item in select e.value from jsonb_array_elements(v_part -> 'items') as e(value) loop
      if jsonb_typeof(v_item) <> 'object' or jsonb_typeof(v_item -> 'job') is distinct from 'string' or jsonb_typeof(v_item -> 'source') is distinct from 'string'
         or jsonb_typeof(v_item -> 'plannedStart') is distinct from 'string' or jsonb_typeof(v_item -> 'codes') is distinct from 'number' then
        raise exception 'GANTT_INVALID';
      end if;
      v_text := v_item ->> 'source';
      v_subject := btrim(v_item ->> 'job');
      v_codes := (v_item ->> 'codes')::numeric;
      if not (v_text = any (v_sources)) or char_length(v_subject) < 1 or char_length(v_subject) > 40 or ('shortage|' || v_subject || '|' || v_text) = any (v_keys)
         or v_codes <> trunc(v_codes) or v_codes < 1 or v_codes > 500 or (v_item ->> 'plannedStart') !~ v_iso then
        raise exception 'GANTT_INVALID';
      end if;
      begin
        v_at := (v_item ->> 'plannedStart')::timestamptz;
      exception when others then
        raise exception 'GANTT_INVALID';
      end;
      if v_at < now() - interval '30 days' or v_at > now() + interval '10 days' then raise exception 'GANTT_INVALID'; end if;
      select j.id, j.dept, j.status into v_pk, v_dept, v_status
      from public.bom_jobs j join public.bom_orders o on o.id = j.order_pk and o.is_test = j.is_test
      where j.is_test = v_test and j.job_no = v_subject and o.status in ('released', 'in_progress');
      if not found or v_status <> 'queued' then raise exception 'GANTT_STALE'; end if;
      if not (v_dept = any (v_job_depts)) then raise exception 'GANTT_INVALID'; end if;
      v_keys := v_keys || ('shortage|' || v_subject || '|' || v_text);
      v_rows := v_rows || jsonb_build_array(jsonb_build_object('kind', 'shortage', 'subject', v_subject || '|' || v_text, 'source', v_text, 'job_pk', v_pk,
                                                               'depts', jsonb_build_array(v_dept),
                                                               'detail', jsonb_build_object('plannedStart', to_char(v_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                                                                                            'codes', v_codes::integer)));
    end loop;
  end if;

  -- 3.3 กลุ่มเครื่องเกินกำลัง
  v_part := p_state -> 'overload';
  if v_part is not null and jsonb_typeof(v_part) <> 'null' then
    if jsonb_typeof(v_part) <> 'array' or jsonb_array_length(v_part) > 500 then raise exception 'GANTT_INVALID'; end if;
    v_kinds := v_kinds || 'overload'::text;
    for v_item in select e.value from jsonb_array_elements(v_part) as e(value) loop
      if jsonb_typeof(v_item) <> 'object' or jsonb_typeof(v_item -> 'week') is distinct from 'string' or jsonb_typeof(v_item -> 'pct') is distinct from 'number'
         or jsonb_typeof(v_item -> 'weeks') is distinct from 'number' then
        raise exception 'GANTT_INVALID';
      end if;
      v_pk := private.gantt_json_uuid(v_item -> 'group');
      v_num := (v_item ->> 'pct')::numeric;
      v_codes := (v_item ->> 'weeks')::numeric;
      if v_pk is null or ('overload|' || v_pk::text) = any (v_keys) or (v_item ->> 'week') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
         or v_num <= 100 or v_num > 100000 or v_codes <> trunc(v_codes) or v_codes < 1 or v_codes > 4 then
        raise exception 'GANTT_INVALID';
      end if;
      begin
        v_week := (v_item ->> 'week')::date;
      exception when others then
        raise exception 'GANTT_INVALID';
      end;
      if extract(isodow from v_week) <> 1 or v_week < v_monday or v_week > v_monday + 21 then raise exception 'GANTT_INVALID'; end if;
      select g.dept into v_dept from public.bom_machine_groups g where g.id = v_pk and g.is_test = v_test and g.active;
      if not found then raise exception 'GANTT_STALE'; end if;
      v_keys := v_keys || ('overload|' || v_pk::text);
      v_rows := v_rows || jsonb_build_array(jsonb_build_object('kind', 'overload', 'subject', v_pk::text, 'group_pk', v_pk, 'depts', jsonb_build_array(v_dept),
                                                               'detail', jsonb_build_object('week', to_char(v_week, 'YYYY-MM-DD'), 'pct', round(v_num, 1),
                                                                                            'weeks', v_codes::integer)));
    end loop;
  end if;

  -- 4. เขียน: ทีละโหมด (สองหน้าที่ส่งพร้อมกันไม่แจ้งซ้ำ)
  perform pg_advisory_xact_lock(hashtext('public.app_gantt_alerts_sync'), case when v_test then 1 else 0 end);
  for v_item in select e.value from jsonb_array_elements(v_rows) as e(value) loop
    select * into v_row from public.bom_plan_alert_states s
    where s.is_test = v_test and s.kind = v_item ->> 'kind' and s.subject = v_item ->> 'subject' for update;
    v_found := found;
    select coalesce(array_agg(d.value), '{}'::text[]) into v_depts from jsonb_array_elements_text(v_item -> 'depts') as d(value);
    if v_found and v_row.active then
      -- ยังเป็นอยู่: ปรับรายละเอียดเงียบ ๆ (ค่าเดิม = ไม่เขียน)
      if v_row.depts is distinct from v_depts or v_row.detail is distinct from v_item -> 'detail' then
        update public.bom_plan_alert_states s
        set depts = v_depts, detail = v_item -> 'detail', updated_at = now()
        where s.id = v_row.id;
      end if;
      continue;
    end if;
    v_notify := not v_found or v_row.last_notified_at is null or v_row.last_notified_at < now() - interval '12 hours';
    if v_found then
      update public.bom_plan_alert_states s
      set active = true, notified = v_notify, since = now(), resolved_at = null, depts = v_depts, detail = v_item -> 'detail',
          last_notified_at = case when v_notify then now() else s.last_notified_at end, updated_at = now()
      where s.id = v_row.id
      returning * into v_row;
    else
      insert into public.bom_plan_alert_states (is_test, kind, subject, source, order_pk, job_pk, group_pk, depts, detail, active, notified, since, last_notified_at, updated_at)
      values (v_test, v_item ->> 'kind', v_item ->> 'subject', v_item ->> 'source', (v_item ->> 'order_pk')::uuid, (v_item ->> 'job_pk')::uuid, (v_item ->> 'group_pk')::uuid,
              v_depts, v_item -> 'detail', true, v_notify, now(), case when v_notify then now() end, now())
      returning * into v_row;
    end if;
    if v_notify then
      v_msg := private.gantt_alert_message(v_row, v_row.kind);
      v_notified := v_notified + private.gantt_alert_send(v_test, private.gantt_alert_recipients(v_row), v_row.kind, v_msg[1], v_msg[2],
        p_order_pi => (select o.pi_no from public.bom_orders o where v_row.kind = 'late' and o.id = v_row.order_pk and o.is_test = v_row.is_test));
    end if;
  end loop;

  -- 5. ล้างสถานะของชนิดที่ส่งมาซึ่งไม่อยู่ในชุดแล้ว (วัตถุดิบไม่พอ: เฉพาะแหล่งที่ส่งมา)
  for v_row in
    select s.* from public.bom_plan_alert_states s
    where s.is_test = v_test and s.active and s.kind = any (v_kinds) and (s.kind <> 'shortage' or s.source = any (v_sources))
      and not ((s.kind || '|' || s.subject) = any (v_keys))
    order by s.kind, s.subject
    for update
  loop
    update public.bom_plan_alert_states s set active = false, resolved_at = now(), updated_at = now() where s.id = v_row.id;
    v_resolved := v_resolved + 1;
    -- กลับมาทันกำหนด: เฉพาะใบที่ยังปล่อยผลิต / กำลังผลิต (ใบที่ปิด / ยกเลิกแล้วไม่ใช่ "ทันกำหนด") และรอบนี้แจ้งเลยกำหนดไปแล้ว
    if v_row.kind = 'late' and v_row.notified
       and exists (select 1 from public.bom_orders o where o.id = v_row.order_pk and o.is_test = v_test and o.status in ('released', 'in_progress')) then
      v_msg := private.gantt_alert_message(v_row, 'on_time');
      v_notified := v_notified + private.gantt_alert_send(v_test, private.gantt_alert_recipients(v_row), 'on_time', v_msg[1], v_msg[2],
        p_order_pi => (select o.pi_no from public.bom_orders o where o.id = v_row.order_pk and o.is_test = v_test));
      -- นับเป็นการแจ้งล่าสุด: ใบกลับไปเลยกำหนดภายใน 12 ชม. = เก็บสถานะเงียบ ๆ (ไม่สลับ เลยกำหนด / ทันกำหนด ไปมา)
      update public.bom_plan_alert_states s set last_notified_at = now() where s.id = v_row.id;
    end if;
  end loop;

  return jsonb_build_object('notified', v_notified, 'resolved', v_resolved,
                            'alerts', case when v_test then private.gantt_alert_feed(v_actor.id) else '[]'::jsonb end);
end;
$$;
revoke all on function public.app_gantt_alerts_sync(jsonb) from public, anon;
grant execute on function public.app_gantt_alerts_sync(jsonb) to authenticated;

-- 5. สรุป 08:30: นิยามของ 20270130010000 · ต่างเฉพาะ "ส่งวันนี้แล้ว" ของทางจริงนับทั้ง '/pp/gantt' และ '/sa/orders' ------------------------
-- (ลิงก์ของฝ่ายขาย '/sa/orders' ตั้งโดย gantt_alert_send) · กติกาผู้รับและเนื้อหา ดูหัวข้อ 9 ของ 20270130010000_gantt_phase4_m3_alerts.sql
create or replace function private.gantt_alert_summary(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := (p_now at time zone 'Asia/Bangkok')::date;
  v_from timestamptz := (v_day::timestamp) at time zone 'Asia/Bangkok';
  v_test boolean;
  v_person record;
  v_late integer;
  v_short integer;
  v_over integer;
  v_title text;
  v_body text;
  v_more integer;
  v_sent integer := 0;
  v_real integer := 0;
  v_n integer;
begin
  if not private.is_reminder_day(v_day) then return 0; end if;
  foreach v_test in array array[true, false] loop
    -- ช่องทางจริงเปิดเมื่อ BOM เปิดใช้จริงเท่านั้น
    if not v_test and not private.bom_real_open() then continue; end if;
    for v_person in
      with people as (
        select u.id, 'pp'::text as grp, null::text as dept from unnest(private.gantt_alert_people(v_test, 'pp')) as u(id)
        union all select u.id, 'sa', null from unnest(private.gantt_alert_people(v_test, 'sa')) as u(id)
        union all select u.id, 'top', null from unnest(private.gantt_alert_people(v_test, 'top')) as u(id)
        union all select u.id, 'head', d.dept from unnest(array['ST', 'RB', 'GR', 'PT', 'BG', 'PK']) as d(dept), unnest(private.gantt_alert_people(v_test, 'head', d.dept)) as u(id)
      )
      select p.id, array_agg(distinct p.grp) as grps, coalesce(array_agg(distinct p.dept) filter (where p.dept is not null), '{}'::text[]) as depts
      from people p group by p.id order by p.id
    loop
      if v_test and exists (select 1 from public.bom_plan_alerts a where a.recipient_id = v_person.id and a.kind = 'summary'
                            and a.created_at >= v_from and a.created_at < v_from + interval '1 day') then
        continue;
      end if;
      if not v_test and exists (select 1 from public.notifications n where n.recipient_id = v_person.id and n.action_url in ('/pp/gantt', '/sa/orders')
                                and n.title like 'สรุปแผนผลิต%' and n.created_at >= v_from and n.created_at < v_from + interval '1 day') then
        continue;
      end if;
      with visible as (
        select s.* from public.bom_plan_alert_states s
        where s.is_test = v_test and s.active
          -- สถานะที่ยังเป็นจริงตอนนี้: ใบยังปล่อยผลิต / กำลังผลิต · งานยังรอคิวในใบที่เปิดอยู่ · กลุ่มเครื่องยังใช้งาน
          --   (หน้าแผนผลิตส่งสถานะเฉพาะตอนมีคนเปิด ใบที่ปิด / งานที่เริ่มหลังรอบส่งล่าสุดจึงยังค้าง active ได้)
          and case s.kind
                when 'late' then exists (select 1 from public.bom_orders o where o.id = s.order_pk and o.is_test = s.is_test and o.status in ('released', 'in_progress'))
                when 'shortage' then exists (select 1 from public.bom_jobs j join public.bom_orders o on o.id = j.order_pk and o.is_test = j.is_test
                                             where j.id = s.job_pk and j.is_test = s.is_test and j.status = 'queued' and o.status in ('released', 'in_progress'))
                else exists (select 1 from public.bom_machine_groups g where g.id = s.group_pk and g.is_test = s.is_test and g.active)
              end
          and ('pp' = any (v_person.grps) or 'top' = any (v_person.grps)
               or (s.kind = 'late' and ('sa' = any (v_person.grps) or s.depts && v_person.depts))
               or (s.kind = 'shortage' and ('ST' = any (v_person.depts) or s.depts && v_person.depts))
               or (s.kind = 'overload' and s.depts && v_person.depts))
      ), lines as (
        select v.kind, v.since,
               case v.kind
                 when 'late' then '• ใบ ' || coalesce(o.pi_no, v.subject) || ' เลยกำหนดส่งคลัง ' || coalesce(v.detail ->> 'daysLate', '—') || ' วัน'
                                  || case when cardinality(v.depts) > 0 then ' (' || array_to_string(v.depts, ', ') || ')' else '' end
                 when 'shortage' then '• งาน ' || coalesce(j.job_no, split_part(v.subject, '|', 1)) || ' (' || coalesce(j.dept, array_to_string(v.depts, ', ')) || ') '
                                  || case v.source when 'part' then 'ชิ้นส่วนซื้อ' else 'สารเคมี' end || 'ไม่พอ'
                 else '• กลุ่มเครื่อง ' || coalesce(g.name, '—') || ' (' || coalesce(g.dept, array_to_string(v.depts, ', ')) || ') ภาระสูงสุด '
                      || coalesce(v.detail ->> 'pct', '—') || '%'
               end as line
        from visible v
        left join public.bom_orders o on o.id = v.order_pk and o.is_test = v.is_test
        left join public.bom_jobs j on j.id = v.job_pk and j.is_test = v.is_test
        left join public.bom_machine_groups g on g.id = v.group_pk and g.is_test = v.is_test
      )
      select (select count(*) from visible where kind = 'late'), (select count(distinct job_pk) from visible where kind = 'shortage'),
             (select count(*) from visible where kind = 'overload'),
             (select string_agg(x.line, chr(10) order by x.rank, x.since, x.line) from (
                select l.line, l.since, case l.kind when 'late' then 1 when 'shortage' then 2 else 3 end as rank,
                       row_number() over (order by case l.kind when 'late' then 1 when 'shortage' then 2 else 3 end, l.since, l.line) as n
                from lines l) x where x.n <= 15),
             greatest((select count(*) from lines) - 15, 0)
        into v_late, v_short, v_over, v_body, v_more;
      if v_late + v_short + v_over = 0 then continue; end if;
      v_title := 'สรุปแผนผลิตเช้านี้: ' || concat_ws(' · ',
        case when v_late > 0 then 'ใบเลยกำหนด ' || v_late || ' ใบ' end,
        case when v_short > 0 then 'วัตถุดิบไม่พอ ' || v_short || ' งาน' end,
        case when v_over > 0 then 'เครื่องเกินกำลัง ' || v_over || ' กลุ่ม' end);
      if v_more > 0 then v_body := v_body || chr(10) || 'และอีก ' || v_more || ' รายการ (เปิดแผนผลิตเพื่อดูทั้งหมด)'; end if;
      v_n := private.gantt_alert_send(v_test, array[v_person.id], 'summary', v_title, v_body, null, p_now);
      v_sent := v_sent + v_n;
      if not v_test then v_real := v_real + v_n; end if;
    end loop;
  end loop;
  -- แถวจริงที่รออีเมล: ยิง notify-email ทันที (เหมือนสรุปงานค้าง) · ไม่ได้ตั้งค่า = รอรอบดึงคิวปกติ
  if v_real > 0 then perform private.dispatch_pending_notification_emails(); end if;
  return v_sent;
end;
$$;
revoke all on function private.gantt_alert_summary(timestamptz) from public, anon, authenticated;
