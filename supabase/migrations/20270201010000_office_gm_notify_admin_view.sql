-- ระบบสำนักงาน (ใบสั่งงาน IT / ใบแจ้งซ่อมคอมพิวเตอร์ / ใบขอสิทธิ์): เจ้าของตัดสิน 03/12/2026 สองเรื่อง
--
-- (1) แจ้งเตือน "ผู้จัดการทั่วไป" เมื่อใบ "จบงานจริง" ทุกโมดูล
--     ผู้รับ = employees ที่ active ไม่ถูกลบ ไม่ใช่บัญชีทดสอบ มีบัญชีล็อกอิน และ coalesce(acting_role_id, role_id) = roles.code 'general_manager'
--     (ผู้ดูแลระบบ admin ที่ตั้ง "ทำหน้าที่แทน" เป็นผู้จัดการทั่วไปในหน้า Admin ก็ได้รับ — แบบเดียวกับสายอนุมัติของระบบเพื่อน 20261003010000_admin_acting_role.sql)
--     เหตุการณ์ที่นับว่า "จบจริง" (1 ครั้งต่อใบ):
--       itwo  = event received (ผู้แจ้งกดยืนยันรับงาน)
--       itrp  = event received (ผู้แจ้งกดยืนยันรับงาน)
--       itar  = event acknowledged (ผู้ใช้รับทราบสิทธิ์ในระบบ หรือ IT บันทึกรับทราบด้วยกระดาษ — ทั้งสองทางเขียน acknowledged แล้วใบเป็น done)
--               และ applied ของใบประเภท revoke_all (ยกเลิกสิทธิ์ทั้งหมด จบทันทีไม่รอรับทราบ ใบเป็น done)
--     ไม่ส่ง: ใบทดสอบ/โหมดทดสอบ (กติกาเดิมของ private.office_notify) · ผู้กดเอง · ผู้แจ้ง (ผู้แจ้ง/ผู้ยื่นได้ข้อความของตัวเองอยู่แล้ว หรือเป็นผู้กดเอง)
--     ตัวกรองแผนก ID ทำงานตามเดิม (private.notifications_department_filter ที่ trigger ของตาราง notifications)
--     วิธีทำ: trigger ตัวที่สองบน *_events (AFTER INSERT ... WHEN action) แยกจาก trigger แจ้งเตือนเดิมของโมดูล
--       => ไม่ replace itwo_notify_on_event / itrp_notify_on_event / itar_notify_on_event เลย (ฟังก์ชันที่ replace หลายรอบและมี md5 ฐานหลายฉบับ)
--       ล้มเหลวแล้วเป็น warning ไม่ทำให้การรับงาน/รับทราบสิทธิ์ล้ม (แจ้งเตือนเป็นเรื่องรอง ห้ามขวางบันทึก ISO)
--
--     helper กลางใหม่ (ไม่ผูกชื่อโมดูล ใช้ซ้ำได้): private.office_notify_role(role_code, title, body, action_url, exclude_ids)
--       ส่งข้อความเดียวกันถึงทุกคนที่ทำหน้าที่ role นั้น (รวม acting) ผ่าน private.office_notify ต่อคน → คิว notifications เดียวกัน (กระดิ่ง + อีเมล + Web Push)
--       ตรวจแล้ว: ระบบเพื่อนไม่มีฟังก์ชันส่งแจ้งเตือนตามบทบาทแบบทั่วไป (มีเฉพาะ private.notify_approval_step ผูกกับ approval_steps ของคำร้อง) จึงสร้างใหม่
--
-- (2) ผู้ดูแลระบบ (employees.role_id จริง = admin ไม่ใช่ acting) เห็นทุกใบของทั้งสามโมดูลแบบอ่านอย่างเดียว
--     เดิม "เห็นทุกใบ" = มีแถวใน itwo_staff (private.itwo_is_staff / itrp_is_staff / itar_is_staff) ซึ่งใช้ตัดสินสองจุดเท่านั้น:
--       *_can_view (ผู้แจ้ง / ทีม IT / ผู้อนุมัติแผนก → ใช้ใน get_detail, ไฟล์แนบ storage, ใบพิมพ์, ประวัติ) และ guard ของ app_*_list_it
--     จึงแก้จุดเดียวที่ *_is_staff ให้ = มีแถวใน itwo_staff หรือ private.office_is_system_admin (role_id = admin) · ไม่ต้อง replace *_can_view / list_it / storage helper
--     "เห็น" กับ "อนุมัติแทน" แยกกันชัดเจน:
--       - เห็นทุกใบ  = *_is_staff (ฟังก์ชัน 3 ตัวนี้ที่แก้)
--       - อนุมัติแทน (ใบที่ผู้อนุมัติขั้น IT แจ้งเอง) = *_is_it_stage_approver ซึ่งอ่านธง itwo_staff.is_it_viewer ตรงๆ → "ไม่แก้" ผู้ดูแลระบบจึงอนุมัติแทนไม่ได้ (FANG เท่านั้น)
--       - อนุมัติ/เริ่ม/ส่งงาน/ถาม/ตั้งค่า = ธง is_it_admin / is_it_approver / is_dept_approver ไม่แก้ → ผู้ดูแลระบบไม่ได้สิทธิ์เหล่านี้
--     my_role ของทั้งสามโมดูลเพิ่มคีย์ can_view_all (true เมื่ออยู่ใน itwo_staff หรือเป็น admin) ให้หน้าเว็บแสดงแท็บ "งาน IT" แบบไม่มีปุ่มกระทำ
--       ผู้ใช้ปกติที่ไม่ใช่ทีม IT ไม่เห็นเปลี่ยน · ไม่รวมทะเบียนอุปกรณ์/ทะเบียนสิทธิ์ (itas/itua) ในรอบนี้
--
-- ฟังก์ชันที่ "replace" (ต้องเทียบ md5 ฐานก่อน apply):
--   private.itwo_is_staff(uuid)            ต้นทาง 20261203010000_itwo_work_orders.sql
--   private.itrp_is_staff(uuid)            ต้นทาง 20261212010000_itrp_repair_requests.sql
--   private.itar_is_staff(uuid)            ต้นทาง 20270107010000_itar_access_requests.sql
--   public.app_itwo_my_role()              ต้นทาง 20261230010000_office_it_approver_worktime.sql
--   public.app_itrp_my_role()              ต้นทาง 20261230010000_office_it_approver_worktime.sql
--   public.app_itar_my_role()              ต้นทาง 20270116010000_itar_owner_round1.sql
-- ฟังก์ชันใหม่ (ไม่มีของเดิมให้เทียบ):
--   private.office_is_system_admin(uuid), private.office_notify_role(text, text, text, text, uuid[]),
--   private.itwo_notify_gm_done(), private.itrp_notify_gm_done(), private.itar_notify_gm_done()
-- trigger ใหม่: itwo_events_notify_gm, itrp_events_notify_gm, itar_events_notify_gm (ไม่มีตารางใหม่ → ไม่ต้องแก้ sandbox_unguarded_tables)
--
-- RLS/grant: ไม่มีตารางใหม่ · ฟังก์ชัน private ทั้งหมด SECURITY DEFINER search_path ว่าง ถอนสิทธิ์ public/anon/authenticated
--   my_role 3 ตัวเป็น CREATE OR REPLACE ACL เดิมคงอยู่ (anon เรียกไม่ได้ authenticated เรียกได้)
--
-- ย้อน (แจ้งเตือนที่ส่งไปแล้วคงอยู่ในกระดิ่ง ไม่ลบ):
--   drop trigger if exists itwo_events_notify_gm on public.itwo_events; (และ itrp_events_notify_gm / itar_events_notify_gm)
--   drop function if exists private.itwo_notify_gm_done(); (และ itrp_ / itar_) · drop function private.office_notify_role(text, text, text, text, uuid[]);
--   แล้วนำนิยามเดิมของฟังก์ชัน 6 ตัวด้านบนกลับจากไฟล์ต้นทาง (is_staff = เฉพาะ exists itwo_staff · my_role = ไม่มีคีย์ can_view_all) · drop function private.office_is_system_admin(uuid)

-- 1. helper กลาง ------------------------------------------------------------------------------------------
-- ผู้ดูแลระบบของระบบเพื่อน: roles.code = 'admin' ตาม role_id จริง (ไม่ดู acting_role_id) · active ไม่ถูกลบ ไม่ใช่บัญชีทดสอบ
-- ใช้ตอบ "เห็นทุกใบ" เท่านั้น ไม่ให้สิทธิ์อนุมัติ/ทำงาน IT ใดๆ
create or replace function private.office_is_system_admin(p_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.employees e
    join public.roles r on r.id = e.role_id
    where e.id = p_employee_id
      and r.code = 'admin'
      and e.is_active
      and e.deleted_at is null
      and not e.is_test
  )
$$;
revoke all on function private.office_is_system_admin(uuid) from public, anon, authenticated;

-- วิธีใช้: perform private.office_notify_role('general_manager', 'หัวข้อ', 'เนื้อหา', '/office/work-order/<uuid>', array[<คนที่ไม่ต้องส่ง>]);
--   ส่งถึงทุกคนที่ coalesce(acting_role_id, role_id) = roles.code ที่ระบุ (active, ไม่ถูกลบ, ไม่ใช่บัญชีทดสอบ, ผูกบัญชีล็อกอินแล้ว)
--   p_exclude_ids = คนที่ไม่ต้องได้ (เช่น ผู้กดเอง หรือคนที่ได้ข้อความอื่นของเหตุการณ์เดียวกันไปแล้ว) · คืนจำนวนคนที่บันทึกแจ้งเตือนสำเร็จ
--   ตัวกรองต่อคนทั้งหมด (โหมดทดสอบ, lab-only, ตัวกรองแผนก ID) ทำใน private.office_notify ตามเดิม โมดูลใดเรียกใช้ก็ได้
create or replace function private.office_notify_role(
  p_role_code text,
  p_title text,
  p_body text,
  p_action_url text,
  p_exclude_ids uuid[] default '{}'
)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_sent integer := 0;
begin
  if nullif(btrim(coalesce(p_role_code, '')), '') is null then
    return 0;
  end if;
  for v_id in
    select e.id
    from public.employees e
    join public.roles r on r.id = coalesce(e.acting_role_id, e.role_id)
    where r.code = p_role_code
      and e.is_active
      and e.deleted_at is null
      and not e.is_test
      and e.auth_user_id is not null
      and e.id <> all (coalesce(p_exclude_ids, '{}'))
    order by e.id
  loop
    if private.office_notify(v_id, p_title, p_body, p_action_url) then
      v_sent := v_sent + 1;
    end if;
  end loop;
  return v_sent;
end;
$$;
revoke all on function private.office_notify_role(text, text, text, text, uuid[]) from public, anon, authenticated;

-- 2. "เห็นทุกใบ" = ทีม IT (แถวใน itwo_staff ทุกธง) หรือผู้ดูแลระบบ -----------------------------------------------
-- ชื่อ *_is_staff คงเดิมเพื่อไม่ต้อง replace ผู้ใช้ทั้งหมด (can_view, list_it guard, storage ผ่าน can_view) · ความหมายใหม่ = "เห็นทุกใบได้"
-- ไม่ใช่สิทธิ์ทำงาน: การกระทำทุกอย่างยังตรวจธง is_it_admin / is_it_approver / is_dept_approver / is_it_viewer (อนุมัติแทน) แยกต่างหาก
create or replace function private.itwo_is_staff(p_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.itwo_staff s where s.employee_id = p_employee_id)
      or private.office_is_system_admin(p_employee_id)
$$;
revoke all on function private.itwo_is_staff(uuid) from public, anon, authenticated;

create or replace function private.itrp_is_staff(p_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.itwo_staff s where s.employee_id = p_employee_id)
      or private.office_is_system_admin(p_employee_id)
$$;
revoke all on function private.itrp_is_staff(uuid) from public, anon, authenticated;

create or replace function private.itar_is_staff(p_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.itwo_staff s where s.employee_id = p_employee_id)
      or private.office_is_system_admin(p_employee_id)
$$;
revoke all on function private.itar_is_staff(uuid) from public, anon, authenticated;

-- my_role: เพิ่มคีย์ can_view_all (หน้าเว็บใช้แสดงแท็บ "งาน IT" แบบดูอย่างเดียว) · คีย์เดิมไม่เปลี่ยน
-- ต้นทาง 20261230010000_office_it_approver_worktime.sql
create or replace function public.app_itwo_my_role()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itwo_actor();
  return jsonb_build_object(
    'employee_id', v_actor.id,
    'employee_no', v_actor.employee_no,
    'full_name', v_actor.first_name || ' ' || v_actor.last_name,
    'is_test', v_actor.is_test,
    'department', (select jsonb_build_object('id', d.id, 'code', d.code, 'name_th', d.name_th)
                   from public.departments d where d.id = v_actor.department_id),
    'is_it_department', private.itwo_is_it_department(v_actor.department_id),
    'is_dept_approver', private.itwo_is_dept_approver(v_actor.id, v_actor.department_id, v_actor.is_test),
    'is_it_admin', private.itwo_is_it_admin(v_actor.id),
    'is_it_approver', private.itwo_is_it_approver(v_actor.id),
    'is_it_viewer', private.itwo_is_it_viewer(v_actor.id),
    -- เห็นทุกใบ (อ่านอย่างเดียว) = ทีม IT หรือผู้ดูแลระบบ · ไม่ได้แปลว่าอนุมัติ/ทำงานได้
    'can_view_all', private.itwo_is_staff(v_actor.id)
  );
end;
$$;

-- ต้นทาง 20261230010000_office_it_approver_worktime.sql
create or replace function public.app_itrp_my_role()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itrp_actor();
  return jsonb_build_object(
    'employee_id', v_actor.id,
    'employee_no', v_actor.employee_no,
    'full_name', v_actor.first_name || ' ' || v_actor.last_name,
    'is_test', v_actor.is_test,
    'department', (select jsonb_build_object('id', d.id, 'code', d.code, 'name_th', d.name_th)
                   from public.departments d where d.id = v_actor.department_id),
    'is_it_department', private.itrp_is_it_department(v_actor.department_id),
    'is_dept_approver', private.itrp_is_dept_approver(v_actor.id, v_actor.department_id, v_actor.is_test),
    'is_it_admin', private.itrp_is_it_admin(v_actor.id),
    'is_it_approver', private.itrp_is_it_approver(v_actor.id),
    'is_it_viewer', private.itrp_is_it_viewer(v_actor.id),
    -- เห็นทุกใบ (อ่านอย่างเดียว) = ทีม IT หรือผู้ดูแลระบบ · ไม่ได้แปลว่าอนุมัติ/ทำงานได้
    'can_view_all', private.itrp_is_staff(v_actor.id)
  );
end;
$$;

-- ต้นทาง 20270116010000_itar_owner_round1.sql
create or replace function public.app_itar_my_role()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_is_admin boolean;
  v_is_dept_approver boolean;
begin
  perform private.lab_only_block();
  v_actor := private.itar_actor();
  v_is_admin := private.itar_is_it_admin(v_actor.id);
  v_is_dept_approver := private.itar_is_dept_approver(v_actor.id, v_actor.department_id, v_actor.is_test);
  return jsonb_build_object(
    'employee_id', v_actor.id,
    'employee_no', v_actor.employee_no,
    'full_name', v_actor.first_name || ' ' || v_actor.last_name,
    'is_test', v_actor.is_test,
    'department', (select jsonb_build_object('id', d.id, 'code', d.code, 'name_th', d.name_th)
                   from public.departments d where d.id = v_actor.department_id),
    'is_it_department', private.itar_is_it_department(v_actor.department_id),
    'is_dept_approver', v_is_dept_approver,
    'is_it_admin', v_is_admin,
    'is_it_approver', private.itar_is_it_approver(v_actor.id),
    'is_it_viewer', private.itar_is_it_viewer(v_actor.id),
    -- บันทึกลงทะเบียนสิทธิ์ได้ (ต้องเป็นทั้งผู้ดูแลงาน IT และอยู่ใน itas_admins ของโหมดนี้)
    'is_itas_admin', private.itar_is_itas_admin(v_actor.id, v_actor.is_test),
    -- ยื่นแทนผู้อื่นได้: เฉพาะผู้ดูแลงาน IT (ผู้จัดการ/ผู้ช่วยแผนกยื่นแทนไม่ได้แล้ว ตั้งแต่ 1/12/2026)
    'can_file_for_others', v_is_admin,
    -- เห็นทุกใบ (อ่านอย่างเดียว) = ทีม IT หรือผู้ดูแลระบบ · ไม่ได้แปลว่าอนุมัติ/ทำงานได้
    'can_view_all', private.itar_is_staff(v_actor.id)
  );
end;
$$;

-- 3. แจ้งเตือนผู้จัดการทั่วไปเมื่อใบจบจริง -------------------------------------------------------------------
-- ใบสั่งงาน IT: ผู้แจ้งยืนยันรับงาน (received) · ไม่ส่งถึงผู้กดเอง (= ผู้แจ้ง) และผู้แจ้ง
create or replace function private.itwo_notify_gm_done()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_wo public.itwo_work_orders%rowtype;
  v_requester_name text;
  v_dept_name text;
  v_summary text;
begin
  -- ใบทดสอบ ไม่ insert เลย
  if new.is_test or new.action <> 'received' then
    return new;
  end if;
  begin
    select * into v_wo from public.itwo_work_orders w where w.id = new.work_order_id;
    if v_wo.id is null or v_wo.is_test then
      return new;
    end if;
    select e.first_name || ' ' || e.last_name into v_requester_name from public.employees e where e.id = v_wo.requester_id;
    select d.name_th into v_dept_name from public.departments d where d.id = v_wo.department_id;
    -- "<ชื่อผู้แจ้ง> · <แผนก> · <ประเภท> · ต้องการ <วว/ดด/ปปปป>" เหมือนข้อความอื่นของใบสั่งงาน
    v_summary := concat_ws(' · ', v_requester_name, v_dept_name, private.itwo_request_type_text(v_wo.request_type, v_wo.misc_detail),
                           'ต้องการ ' || private.office_format_date(v_wo.needed_date));
    perform private.office_notify_role(
      'general_manager',
      case when v_wo.is_urgent then '🚨 [ด่วน] ' else '' end || '[จบงาน] ใบสั่งงาน ' || v_wo.doc_no,
      concat_ws(' · ', 'ผู้แจ้งรับงานแล้ว', v_summary),
      '/office/work-order/' || v_wo.id::text,
      array[new.actor_id, v_wo.requester_id]);
  exception when others then
    -- แจ้งเตือนเป็นเรื่องรอง ห้ามทำให้การรับงาน (และบันทึก ISO) ล้มตาม
    raise warning 'itwo_notify_gm_done: สร้างแจ้งเตือนของ event % (ใบ %) ไม่สำเร็จ: % [%]', new.id, new.work_order_id, sqlerrm, sqlstate;
  end;
  return new;
end;
$$;
revoke all on function private.itwo_notify_gm_done() from public, anon, authenticated;

create trigger itwo_events_notify_gm
  after insert on public.itwo_events
  for each row when (new.action = 'received')
  execute function private.itwo_notify_gm_done();

-- ใบแจ้งซ่อมคอมพิวเตอร์: ผู้แจ้งยืนยันรับงาน (received)
create or replace function private.itrp_notify_gm_done()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_req public.itrp_requests%rowtype;
  v_requester_name text;
  v_dept_name text;
  v_summary text;
begin
  if new.is_test or new.action <> 'received' then
    return new;
  end if;
  begin
    select * into v_req from public.itrp_requests w where w.id = new.request_id;
    if v_req.id is null or v_req.is_test then
      return new;
    end if;
    select e.first_name || ' ' || e.last_name into v_requester_name from public.employees e where e.id = v_req.requester_id;
    select d.name_th into v_dept_name from public.departments d where d.id = v_req.department_id;
    -- "<ชื่อผู้แจ้ง> · <แผนก> · <ชื่อเครื่อง> · <ประเภทคำขอ>" เหมือนข้อความอื่นของใบแจ้งซ่อม
    v_summary := concat_ws(' · ', v_requester_name, v_dept_name, v_req.device_name,
                           private.itrp_request_kind_text(v_req.request_kind, v_req.request_kind_note));
    perform private.office_notify_role(
      'general_manager',
      case when v_req.is_urgent then '🚨 [ด่วน] ' else '' end || '[จบงาน] ใบแจ้งซ่อม ' || v_req.doc_no,
      concat_ws(' · ', 'ผู้แจ้งรับงานแล้ว', v_summary),
      '/office/repair/' || v_req.id::text,
      array[new.actor_id, v_req.requester_id]);
  exception when others then
    raise warning 'itrp_notify_gm_done: สร้างแจ้งเตือนของ event % (ใบ %) ไม่สำเร็จ: % [%]', new.id, new.request_id, sqlerrm, sqlstate;
  end;
  return new;
end;
$$;
revoke all on function private.itrp_notify_gm_done() from public, anon, authenticated;

create trigger itrp_events_notify_gm
  after insert on public.itrp_events
  for each row when (new.action = 'received')
  execute function private.itrp_notify_gm_done();

-- ใบขอสิทธิ์: จบงานจริงมี 2 ทาง
--   acknowledged = ผู้ใช้รับทราบสิทธิ์ (ในระบบ หรือ IT บันทึกกระดาษ) แล้วใบเป็น done
--   applied ของ revoke_all = IT ยกเลิกสิทธิ์ทั้งหมด ใบเป็น done ทันทีไม่รอรับทราบ (applied ของประเภทอื่นยังไม่จบ → ไม่ส่ง)
-- ไม่ส่งถึงผู้กดเอง และผู้ยื่น (ผู้ยื่นได้ข้อความ "ใบจบงาน/ยกเลิกสิทธิ์เรียบร้อย" ของ trigger เดิมอยู่แล้ว)
create or replace function private.itar_notify_gm_done()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_req public.itar_requests%rowtype;
  v_requester_name text;
  v_dept_name text;
  v_summary text;
begin
  if new.is_test or new.action not in ('acknowledged', 'applied') then
    return new;
  end if;
  begin
    select * into v_req from public.itar_requests w where w.id = new.request_id;
    if v_req.id is null or v_req.is_test then
      return new;
    end if;
    if new.action = 'applied' and v_req.request_type <> 'revoke_all' then
      return new;
    end if;
    select e.first_name || ' ' || e.last_name into v_requester_name from public.employees e where e.id = v_req.requester_id;
    select d.name_th into v_dept_name from public.departments d where d.id = v_req.department_id;
    -- "<ชื่อผู้ยื่น> · ผู้รับสิทธิ์ <ชื่อ> · <แผนก> · <ประเภทคำขอ>" เหมือนข้อความอื่นของใบขอสิทธิ์
    v_summary := concat_ws(' · ', v_requester_name, 'ผู้รับสิทธิ์ ' || private.itar_subject_name(v_req), v_dept_name,
                           private.itar_type_text(v_req.request_type));
    perform private.office_notify_role(
      'general_manager',
      '[จบงาน] ใบขอสิทธิ์ ' || v_req.doc_no,
      concat_ws(' · ',
                case when new.action = 'acknowledged' then 'ผู้ใช้รับทราบสิทธิ์แล้ว' else 'ยกเลิกสิทธิ์ทั้งหมดเรียบร้อยแล้ว' end,
                v_summary),
      '/office/access/' || v_req.id::text,
      array[new.actor_id, v_req.requester_id]);
  exception when others then
    raise warning 'itar_notify_gm_done: สร้างแจ้งเตือนของ event % (ใบ %) ไม่สำเร็จ: % [%]', new.id, new.request_id, sqlerrm, sqlstate;
  end;
  return new;
end;
$$;
revoke all on function private.itar_notify_gm_done() from public, anon, authenticated;

create trigger itar_events_notify_gm
  after insert on public.itar_events
  for each row when (new.action in ('acknowledged', 'applied'))
  execute function private.itar_notify_gm_done();
