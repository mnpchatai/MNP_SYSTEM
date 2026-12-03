-- ใบสั่งงาน IT (itwo) รุ่น 1.20: ผู้แจ้งกด "ขยายเวลา" (วันที่ต้องการงาน = กำหนดเสร็จ) ได้ เผื่องานติดรอข้อมูลของบุคคลที่ 3 · เจ้าของสั่ง 03/12/2026
-- ส่วนฐานข้อมูล (หน้าเว็บอยู่ใน PR เดียวกัน · หน้าเว็บต้องมี fallback ถ้า RPC/คีย์ใหม่ยังไม่มี)
--
-- กติกา (เจ้าของตัดสิน)
--   ใครขยายได้: ผู้แจ้ง (เจ้าของใบ) เท่านั้น · ผู้จัดการ/IT/คนอื่นไม่ได้ · ขยายแทนกันไม่ได้
--   เมื่อไหร่: หลังอนุมัติครบทั้งสองขั้น และก่อน IT ส่งงาน = สถานะ approved / in_progress / need_info ที่อนุมัติครบแล้ว
--     (งานด่วนที่ IT เริ่มก่อนอนุมัติครบ ยังขยายไม่ได้จนกว่าจะอนุมัติครบ) · ส่งงานแล้ว (it_closed) / จบ / ยกเลิก / ไม่อนุมัติ = ขยายไม่ได้
--   ขยายอะไร: ใบที่ยังไม่เคยถูกขอแก้ไข = วันที่ต้องการงานของใบ (itwo_work_orders.needed_date) ·
--     ใบที่อยู่ในรอบแก้ไข (ผู้แจ้งกด "แก้ไขงาน" แล้ว สถานะกลับเป็น in_progress) = กำหนดเสร็จของรอบแก้ไขล่าสุด (itwo_reworks.due_date)
--   ขยายอย่างไร: เลือกวันใหม่ + เหตุผลบังคับ (≤ 400 ตัวอักษร) · วันใหม่ต้องหลังกำหนดปัจจุบัน และไม่ก่อนวันนี้ (เวลาไทย) และไม่เกินวันนี้ + 3 ปี · ไม่จำกัดจำนวนครั้ง
--   needed_date / due_date เดิมห้ามแก้ทับ (หลักฐาน ISO) · กำหนดปัจจุบัน = วันใหม่ของการขยายครั้งล่าสุด ไม่มีการขยาย = ค่าเดิม (private.itwo_current_deadline ที่เดียว)
--
-- ของใหม่
--   ตาราง itwo_deadline_extensions (เพิ่มได้อย่างเดียว: trigger กัน UPDATE/DELETE/TRUNCATE ยกเว้นล้างแถวทดสอบ · RLS เปิด ไม่มี grant ให้ใคร)
--     คอลัมน์: id, is_test, work_order_id, rework_id (null = ขยายวันที่ต้องการงานของใบ), old_date, new_date, reason, created_by, created_at
--   event ใหม่ของ itwo_events: deadline_extended (reason = "ขยายวันที่ต้องการงานจาก ... เป็น ...: <เหตุผล>" ขึ้นไทม์ไลน์/ใบพิมพ์) · ขยาย CHECK itwo_events_action_check
--   RPC public.app_itwo_extend_deadline(p_work_order_id uuid, p_new_date date, p_reason text) → jsonb { extension_id, rework_id, round_no, old_date, new_date }
--   helper (private): itwo_current_deadline(uuid, uuid default null) · itwo_extend_rework_id(uuid) · itwo_can_extend(itwo_work_orders, employees)
--   แจ้งเตือน: ผู้ดูแลงาน IT (itwo_staff.is_it_admin) ทุกครั้งที่ขยาย ผ่าน private.office_notify (ลิงก์ /office/work-order/<uuid>) · ใบทดสอบไม่ส่ง (ตามเดิม)
--   allowed_actions เพิ่ม extend_deadline · แดชบอร์ด: ตรงเวลา/เกินกำหนดเทียบกำหนดหลังขยาย + คีย์ใหม่ extensions{count,orders}, performance.extended
--
-- ฟังก์ชันที่ replace (md5 บน prod ก่อนแก้ ดึง 03/12/2026 · "def" = md5(pg_get_functiondef) / "src" = md5(prosrc) · ต้องเทียบซ้ำก่อน apply):
--   private.itwo_allowed_actions(itwo_work_orders, employees)   def 2cefce2e3adb8cfebf256d7fca5779a7 src b19f3b517db9d50d86e3545f0a11429b  เพิ่ม extend_deadline ท้ายสุด
--   private.itwo_notify_gm_done()                               def 838b4348c553074245a71f8a8e545c79 src 4ffb46181cc7581e245e541df64ea0a8  (จาก 20270201010000 / #492) ข้อความ "ต้องการ …" ใช้ itwo_current_deadline
--   private.itwo_notify_on_event()                              def dd51229a0b3ab359d83f6e9ef639c6be src 8a154ab2e1f29ad08ab49485ab525b78  เพิ่มกิ่ง deadline_extended + ข้อความ "ต้องการ ..." ใช้กำหนดปัจจุบัน
--   public.app_itwo_get_detail(uuid)                            def 6cd069e5392f5740fdb20d56f655f1fe src fe5f4924245679a868d3a53f2afcbdd6  เพิ่มคีย์ current_needed_date / extend_target / extension_count / deadline_extensions / reworks[].current_due_date · latest_due_date = กำหนดปัจจุบัน
--   public.app_itwo_list_mine()                                 def df78f2702e1f8425863d1f8951c5117c src ad5091c47373e5d930c1545d3ab1c118  drop + create ใหม่ เพิ่มคอลัมน์ท้าย extension_count, can_extend · needed_date/rework_due_date = กำหนดปัจจุบัน
--   public.app_itwo_list_it()                                   def e5c95f17cc996f9d345216b6a1cade2e src 20a52761807908ae79f4db9b0132a592  drop + create ใหม่ เพิ่มคอลัมน์ท้าย extension_count · needed_date/rework_due_date = กำหนดปัจจุบัน
--   public.app_itwo_list_pending_approvals()                    def 68a34490d7e9aab5e94fc485179b670e src 1c6c124ae3c0829b4e8fae57fb0e00e1  คอลัมน์เท่าเดิม needed_date = กำหนดปัจจุบัน
--   public.app_itwo_dashboard(date, date, text)                 def f2bd2df45f3b36b2d4ac4058e97b5701 src 7754ae6b0ec607de9e0c85c0625ef4f9  ตรงเวลา/เกินกำหนดเทียบกำหนดหลังขยาย + คีย์ใหม่ (เพิ่มอย่างเดียว)
--   public.app_sandbox_purge_itwo()                             def c90d4c856d223d7263bfe976bad5ef63 src 35a16358dc95a383965be9a111d64a3b  (แก้แบบแทรกชื่อในนิยามที่ใช้อยู่บน prod ตอน apply)
--   private.sandbox_unguarded_tables()                          (แทรกชื่อ itwo_deadline_extensions ในนิยามที่ใช้อยู่ ไม่ทับงานของคนอื่น)
-- ไม่แตะ: ตาราง/trigger อื่นของ itwo, สิทธิ์ทีม IT, ฟังก์ชันของเพื่อน, storage · ACL: ฟังก์ชัน public ใหม่/สร้างใหม่ anon เรียกไม่ได้ authenticated เรียกได้ · private ผู้ใช้เรียกไม่ได้
--
-- ลำดับ deploy: หน้าเว็บทนกรณี migration ยังไม่ apply (ไม่มีปุ่ม ไม่ error) จะ merge ก่อนหรือหลัง apply ก็ได้ แต่ปุ่มขยายเวลาขึ้นหลัง apply
-- ก่อน apply ที่ production: เช็ก migration ใหม่บน prod (ต้องไม่ใหม่กว่า 20270205010000 / ชื่อชน) และ md5 ของฟังก์ชันข้างบนตรงกับค่าฐาน (ห้ามมีงานอื่นแก้ฟังก์ชันพวกนี้ไปก่อน)
--   หลัง apply ตรวจ: ตารางใหม่ RLS เปิด grant 0 · trigger 3 ตัวเปิด · RPC ใหม่ secdef + search_path='' + anon เรียกไม่ได้ · list_mine/list_it มีคอลัมน์ใหม่ ·
--   itwo_events CHECK มี deadline_extended · sandbox_unguarded_tables มีชื่อใหม่ · เรียก get_detail ของใบเดิมได้ปกติ
--
-- ย้อน (ยังไม่มีข้อมูลขยายเวลา): drop function public.app_itwo_extend_deadline; create or replace ฟังก์ชันที่ replace กลับเป็นนิยามเดิม (list_mine/list_it ต้อง drop + create กลับ) ·
--   drop function private.itwo_can_extend, itwo_extend_rework_id, itwo_current_deadline · คืน CHECK ของ itwo_events.action · drop table itwo_deadline_extensions
--   ถ้ามีข้อมูลขยายเวลาแล้ว ห้ามย้อน (เป็นบันทึก ISO) ให้แก้ไปข้างหน้าด้วย migration ใหม่

-- 0. ตรวจข้อมูลอ้างอิงที่ migration นี้ต้องใช้ ---------------------------------------------
do $$
begin
  if to_regclass('public.itwo_work_orders') is null or to_regclass('public.itwo_reworks') is null
     or to_regclass('public.itwo_events') is null or to_regclass('public.itwo_comments') is null then
    raise exception 'ต้อง apply migration ของ itwo (รุ่น 1–3) ก่อน';
  end if;
  if to_regclass('public.itwo_deadline_extensions') is not null then
    raise exception 'มีตาราง itwo_deadline_extensions อยู่แล้ว (migration นี้เคย apply หรือมีงานอื่นสร้างชื่อชน)';
  end if;
  if to_regprocedure('public.app_itwo_dashboard(date, date, text)') is null or to_regprocedure('private.office_is_dashboard_viewer(uuid)') is null then
    raise exception 'ต้อง apply 20270204010000_office_dashboards_repair_cost.sql ก่อน (แดชบอร์ดใบสั่งงาน)';
  end if;
  if to_regprocedure('private.itwo_notify_gm_done()') is null then
    raise exception 'ไม่พบ private.itwo_notify_gm_done (ต้อง apply 20270201010000_office_gm_notify_admin_view ก่อน)';
  end if;
  if to_regprocedure('private.office_format_date(date)') is null or to_regprocedure('private.office_clip(text, integer)') is null then
    raise exception 'ไม่พบ private.office_format_date / office_clip (ต้อง apply migration แจ้งเตือนของ itwo ก่อน)';
  end if;
  if not ('itwo_comments' = any (private.sandbox_unguarded_tables())) then
    raise exception 'private.sandbox_unguarded_tables() ไม่ใช่ฉบับที่คาดไว้ (ไม่มี itwo_comments)';
  end if;
end $$;

-- 1. ตารางรอยขยายเวลา (เพิ่มได้อย่างเดียว) ------------------------------------------------
-- 1 แถว = การขยายเวลา 1 ครั้ง · rework_id ว่าง = ขยายวันที่ต้องการงานของใบเดิม · ไม่ว่าง = ขยายกำหนดเสร็จของรอบแก้ไขนั้น
-- กำหนดปัจจุบัน = new_date ของแถวล่าสุด (id มากสุด) ของเป้าหมายเดียวกัน · old_date = กำหนดปัจจุบัน ณ ตอนกด (เก็บไว้ให้เห็นก่อน→หลังครบ)
create table public.itwo_deadline_extensions (
  id bigint generated always as identity primary key,
  is_test boolean not null default false,
  work_order_id uuid not null,
  rework_id uuid,
  old_date date not null,
  new_date date not null,
  reason text not null check (btrim(reason) <> '' and char_length(reason) <= 500 and reason !~ '[[:cntrl:]]'),
  created_by uuid not null references public.employees(id),
  created_at timestamptz not null default now(),
  constraint itwo_deadline_extensions_later check (new_date > old_date),
  foreign key (work_order_id, is_test) references public.itwo_work_orders (id, is_test),
  -- MATCH SIMPLE: rework_id ว่าง = ไม่ตรวจ · ไม่ว่าง = ต้องเป็นรอบของใบเดียวกัน
  foreign key (rework_id, work_order_id) references public.itwo_reworks (id, work_order_id)
);
create index itwo_deadline_extensions_wo_idx on public.itwo_deadline_extensions (work_order_id, id desc);
create index itwo_deadline_extensions_rework_idx on public.itwo_deadline_extensions (rework_id) where rework_id is not null;
create index itwo_deadline_extensions_created_by_idx on public.itwo_deadline_extensions (created_by);
comment on table public.itwo_deadline_extensions is
  'รอยขยายวันที่ต้องการงาน (กำหนดเสร็จ) ของใบสั่งงาน IT · เพิ่มได้อย่างเดียว (trigger) เขียนผ่าน app_itwo_extend_deadline เท่านั้น · กำหนดปัจจุบัน = รอยล่าสุด';

-- ปิดการเข้าถึงตรง (RLS เปิด ไม่มี grant ให้ใครรวม service_role) + ด่าน lab-only เหมือนตาราง itwo อื่น
revoke all on public.itwo_deadline_extensions from public, anon, authenticated, service_role;
revoke all on sequence public.itwo_deadline_extensions_id_seq from public, anon, authenticated, service_role;
alter table public.itwo_deadline_extensions enable row level security;
create policy itwo_deadline_extensions_no_direct_access on public.itwo_deadline_extensions for all to authenticated using (false) with check (false);
select private.lab_only_guard_table('public.itwo_deadline_extensions');
create trigger itwo_deadline_extensions_sandbox_scope before insert or update or delete on public.itwo_deadline_extensions
  for each row execute function private.sandbox_row_scope();
create trigger itwo_deadline_extensions_append_only before update or delete on public.itwo_deadline_extensions
  for each row execute function private.itwo_append_only_guard();
create trigger itwo_deadline_extensions_no_truncate before truncate on public.itwo_deadline_extensions
  for each statement execute function private.itwo_append_only_guard();

-- 2. event ใหม่ในประวัติ ISO ------------------------------------------------------------
alter table public.itwo_events drop constraint itwo_events_action_check;
alter table public.itwo_events add constraint itwo_events_action_check check (action in (
  'created', 'dept_approved', 'dept_rejected', 'it_mgr_approved', 'it_mgr_rejected',
  'cancelled', 'started', 'completed', 'received', 'rework_requested', 'info_requested', 'info_provided', 'deadline_extended'));

-- 3. ตัวช่วยภายใน (private) ----------------------------------------------------------------
-- รอบแก้ไขล่าสุดของใบ (null = ยังไม่เคยขอแก้ไข) · ใบที่สถานะ approved/in_progress/need_info และมีรอบแก้ไข = กำลังอยู่ในรอบล่าสุดเสมอ
-- (ส่งงานซ้ำจะเป็น it_closed แล้วออกจากรอบด้วยการรับงาน/ขอแก้ไขรอบใหม่เท่านั้น)
create or replace function private.itwo_extend_rework_id(p_work_order_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select r.id from public.itwo_reworks r where r.work_order_id = p_work_order_id order by r.round_no desc limit 1
$$;

-- กำหนดปัจจุบัน: p_rework_id ว่าง = วันที่ต้องการงานของใบ · มีค่า = กำหนดเสร็จของรอบแก้ไขนั้น · ค่าใหม่ของการขยายครั้งล่าสุด ไม่มี = ค่าเดิม
create or replace function private.itwo_current_deadline(p_work_order_id uuid, p_rework_id uuid default null)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select x.new_date from public.itwo_deadline_extensions x
     where x.work_order_id = p_work_order_id and x.rework_id is not distinct from p_rework_id
     order by x.id desc limit 1),
    case when p_rework_id is null then (select w.needed_date from public.itwo_work_orders w where w.id = p_work_order_id)
         else (select r.due_date from public.itwo_reworks r where r.id = p_rework_id and r.work_order_id = p_work_order_id) end)
$$;

-- ผู้แจ้งขยายเวลาได้ไหม (ที่เดียว ใช้ทั้ง allowed_actions / list_mine / RPC): เจ้าของใบ + สถานะ approved/in_progress/need_info + อนุมัติครบทั้งสองขั้น
create or replace function private.itwo_can_extend(p_wo public.itwo_work_orders, p_actor public.employees)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_dept_done boolean;
  v_it_done boolean;
begin
  if p_wo.id is null or p_actor.id is null or p_wo.is_test <> p_actor.is_test or p_wo.requester_id <> p_actor.id then
    return false;
  end if;
  if p_wo.status not in ('approved', 'in_progress', 'need_info') then
    return false;
  end if;
  select s.dept_done, s.it_done into v_dept_done, v_it_done from private.itwo_event_state(p_wo.id) s;
  return coalesce(v_dept_done, false) and coalesce(v_it_done, false);
end;
$$;
revoke all on function private.itwo_extend_rework_id(uuid) from public, anon, authenticated;
revoke all on function private.itwo_current_deadline(uuid, uuid) from public, anon, authenticated;
revoke all on function private.itwo_can_extend(public.itwo_work_orders, public.employees) from public, anon, authenticated;

-- 4. RPC ขยายเวลา --------------------------------------------------------------------------
-- app_itwo_extend_deadline(p_work_order_id, p_new_date, p_reason) → jsonb { extension_id, rework_id, round_no, old_date, new_date }
--   ล็อกแถวใบก่อนตรวจ (กดพร้อมกันสองครั้ง: ครั้งหลังเห็นกำหนดใหม่แล้วและต้องเลือกวันที่เลยไปอีก) · เหตุผล: ช่องว่างหลายบรรทัดรวมเป็นช่องว่างเดียว
--   บันทึก 2 อย่างในธุรกรรมเดียว: แถวใน itwo_deadline_extensions + event deadline_extended (ลายเซ็นอิเล็กทรอนิกส์) · trigger แจ้งเตือนทำงานจาก event
create or replace function public.app_itwo_extend_deadline(p_work_order_id uuid, p_new_date date, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_wo public.itwo_work_orders%rowtype;
  v_reason text := private.itwo_clean(regexp_replace(coalesce(p_reason, ''), '[[:space:]]+', ' ', 'g'));
  v_today_th date := (now() at time zone 'Asia/Bangkok')::date;
  v_rework_id uuid;
  v_round integer := 0;
  v_old date;
  v_ext_id bigint;
  v_dept_done boolean;
  v_it_done boolean;
begin
  perform private.lab_only_block();
  v_actor := private.itwo_actor();

  select * into v_wo from public.itwo_work_orders w where w.id = p_work_order_id for update;
  if v_wo.id is null or v_wo.is_test <> v_actor.is_test then
    raise exception 'ไม่พบใบสั่งงานนี้' using errcode = 'check_violation';
  end if;
  if v_wo.requester_id <> v_actor.id then
    raise exception 'เฉพาะผู้แจ้งเท่านั้นที่ขยายเวลาได้' using errcode = 'insufficient_privilege';
  end if;
  if v_wo.status in ('pending_dept', 'pending_it_mgr') then
    raise exception 'ขยายเวลาได้หลังอนุมัติครบทั้งสองขั้นแล้วเท่านั้น' using errcode = 'check_violation';
  elsif v_wo.status = 'it_closed' then
    raise exception 'ใบนี้ IT ส่งงานแล้ว ขยายเวลาไม่ได้ ถ้างานยังไม่เรียบร้อยให้กด แก้ไขงาน' using errcode = 'check_violation';
  elsif v_wo.status not in ('approved', 'in_progress', 'need_info') then
    raise exception '%', private.itwo_status_message(v_wo.status) using errcode = 'check_violation';
  end if;
  -- งานด่วนที่ IT เริ่มก่อนอนุมัติครบ (in_progress / need_info) ยังขยายไม่ได้จนกว่าจะอนุมัติครบ
  select s.dept_done, s.it_done into v_dept_done, v_it_done from private.itwo_event_state(v_wo.id) s;
  if not (coalesce(v_dept_done, false) and coalesce(v_it_done, false)) then
    raise exception 'ขยายเวลาได้หลังอนุมัติครบทั้งสองขั้นแล้วเท่านั้น' using errcode = 'check_violation';
  end if;

  if v_reason is null then
    raise exception 'กรุณากรอกเหตุผลที่ขอขยายเวลา' using errcode = 'check_violation';
  end if;
  if char_length(v_reason) > 400 then
    raise exception 'เหตุผลที่ขอขยายเวลาต้องไม่เกิน 400 ตัวอักษร' using errcode = 'check_violation';
  end if;
  if v_reason ~ '[[:cntrl:]]' then
    raise exception 'เหตุผลที่ขอขยายเวลามีอักขระที่ใช้ไม่ได้' using errcode = 'check_violation';
  end if;
  if p_new_date is null then
    raise exception 'กรุณาเลือกวันที่ใหม่' using errcode = 'check_violation';
  end if;

  -- เป้าหมาย: ใบที่เคยขอแก้ไข = รอบแก้ไขล่าสุด · ไม่เคย = วันที่ต้องการงานของใบ
  v_rework_id := private.itwo_extend_rework_id(v_wo.id);
  if v_rework_id is not null then
    select r.round_no into v_round from public.itwo_reworks r where r.id = v_rework_id;
  end if;
  v_old := private.itwo_current_deadline(v_wo.id, v_rework_id);
  if p_new_date < v_today_th then
    raise exception 'วันที่ใหม่ต้องไม่ใช่วันที่ผ่านมาแล้ว' using errcode = 'check_violation';
  end if;
  if p_new_date <= v_old then
    raise exception 'วันที่ใหม่ต้องหลังกำหนดปัจจุบัน (%)', private.office_format_date(v_old) using errcode = 'check_violation';
  end if;
  if p_new_date > v_today_th + 1095 then
    raise exception 'วันที่ใหม่ไกลเกินไป (ไม่เกิน 3 ปีนับจากวันนี้)' using errcode = 'check_violation';
  end if;

  insert into public.itwo_deadline_extensions (is_test, work_order_id, rework_id, old_date, new_date, reason, created_by)
  values (v_wo.is_test, v_wo.id, v_rework_id, v_old, p_new_date, v_reason, v_actor.id)
  returning id into v_ext_id;
  insert into public.itwo_events (is_test, work_order_id, actor_id, action, reason)
  values (v_wo.is_test, v_wo.id, v_actor.id, 'deadline_extended',
          'ขยายวันที่ต้องการงาน' || case when v_round > 0 then ' (แก้ไขครั้งที่ ' || v_round || ')' else '' end
          || ' จาก ' || private.office_format_date(v_old) || ' เป็น ' || private.office_format_date(p_new_date) || ': ' || v_reason);

  return jsonb_build_object('extension_id', v_ext_id, 'rework_id', v_rework_id, 'round_no', v_round,
                            'old_date', v_old, 'new_date', p_new_date);
end;
$$;

-- 5. ฟังก์ชันที่ replace (คัดจากนิยามบน prod 03/12/2026 แก้เฉพาะจุด) -----------------------------
create or replace FUNCTION private.itwo_allowed_actions(p_wo itwo_work_orders, p_actor employees)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actions text[] := '{}';
  v_caps record;
  v_is_admin boolean;
  v_pending boolean := p_wo.status in ('pending_dept', 'pending_it_mgr');
begin
  if p_wo.id is null or p_wo.is_test <> p_actor.is_test then
    return v_actions;
  end if;
  v_is_admin := private.itwo_is_it_admin(p_actor.id);

  -- ยกเลิกได้ก่อน IT ปิดงานครั้งแรกเท่านั้น: ใบที่เคยมี completed (แม้อยู่ในรอบแก้ไข) ไม่ส่ง cancel (การรับงานเป็นขั้นสุดท้าย)
  -- ระหว่างรอผู้แจ้งตอบ (need_info) ยกเลิกได้ตามเดิม · รุ่น 1.02: ผู้ดูแลงาน IT (it_admin) ยกเลิก "แทนผู้แจ้ง" ได้เฉพาะใบ need_info
  -- (กันใบค้างถาวรเมื่อผู้แจ้งไม่ตอบ) · ผู้แจ้งที่เป็น it_admin เองใช้สิทธิ์ผู้แจ้งตามปกติ
  if ((p_wo.requester_id = p_actor.id and p_wo.status in ('pending_dept', 'pending_it_mgr', 'approved', 'in_progress', 'need_info'))
      or (v_is_admin and p_wo.status = 'need_info'))
     and not exists (select 1 from public.itwo_events e where e.work_order_id = p_wo.id and e.action = 'completed') then
    v_actions := array_append(v_actions, 'cancel');
  end if;

  -- ระหว่างรอผู้แจ้งตอบ (need_info) ผู้อนุมัติทั้งอนุมัติและไม่อนุมัติไม่ได้ ต้องรอคำตอบก่อน (รุ่น 1.02)
  select * into v_caps from private.itwo_approval_caps(p_wo.id, p_actor.id);
  if (v_caps.can_dept or v_caps.can_it) and p_wo.status <> 'need_info' then
    v_actions := v_actions || array['approve', 'reject'];
  end if;

  -- start / complete ต้องเป็นผู้ดูแลงาน IT (it_admin) เท่านั้น: ผู้อนุมัติขั้น IT ที่ไม่ใช่ it_admin ได้แค่อนุมัติ/ไม่อนุมัติ/ถาม/ดู
  if v_is_admin and (p_wo.status = 'approved' or (p_wo.is_urgent and v_pending)) then
    v_actions := array_append(v_actions, 'start');
  end if;

  if v_is_admin and p_wo.status = 'in_progress' then
    -- ปิดงานได้เมื่ออนุมัติครบทั้งสองขั้นแล้วเท่านั้น (งานด่วนและงานที่ขอแก้ไขก็เช่นกัน)
    if (select s.dept_done and s.it_done from private.itwo_event_state(p_wo.id) s) then
      v_actions := array_append(v_actions, 'complete');
    end if;
  end if;

  -- IT ปิดงานแล้ว: ผู้แจ้งเลือกได้ว่ารับงาน หรือขอแก้ไขงาน (ไม่จำกัดจำนวนรอบ)
  if p_wo.requester_id = p_actor.id and p_wo.status = 'it_closed' then
    v_actions := array_append(v_actions, 'receive');
    v_actions := array_append(v_actions, 'request_rework');
  end if;

  -- ถามกลับผู้แจ้ง (ผู้อนุมัติของขั้นที่ใบรออยู่ / ผู้ดูแลงาน IT หลังอนุมัติ) และผู้แจ้งตอบ
  if private.itwo_info_stage(p_wo, p_actor) is not null then
    v_actions := array_append(v_actions, 'request_info');
  end if;
  if p_wo.requester_id = p_actor.id and p_wo.status = 'need_info' then
    v_actions := array_append(v_actions, 'provide_info');
  end if;

  -- รุ่น 1.20: ผู้แจ้งขยายวันที่ต้องการงาน (กำหนดเสร็จ) ได้หลังอนุมัติครบ และก่อน IT ส่งงาน · เงื่อนไขอยู่ที่ private.itwo_can_extend ที่เดียว
  if private.itwo_can_extend(p_wo, p_actor) then
    v_actions := array_append(v_actions, 'extend_deadline');
  end if;
  return v_actions;
end;
$$;

create or replace FUNCTION public.app_itwo_get_detail(p_work_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor public.employees%rowtype;
  v_wo public.itwo_work_orders%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itwo_actor();
  select * into v_wo from public.itwo_work_orders w where w.id = p_work_order_id;
  if v_wo.id is null or not private.itwo_can_view(v_wo, v_actor) then
    raise exception 'ไม่พบใบสั่งงานนี้หรือคุณไม่มีสิทธิ์ดูใบนี้' using errcode = 'insufficient_privilege';
  end if;

  return jsonb_build_object(
    'id', v_wo.id,
    'is_test', v_wo.is_test,
    'doc_no', v_wo.doc_no,
    'doc_year', v_wo.doc_year,
    'doc_seq', v_wo.doc_seq,
    'requester_id', v_wo.requester_id,
    'department_id', v_wo.department_id,
    'request_type', v_wo.request_type,
    'misc_detail', v_wo.misc_detail,
    'order_ref', v_wo.order_ref,
    'attachment_flag', v_wo.attachment_flag,
    'attachment_note', v_wo.attachment_note,
    'details', v_wo.details,
    'needed_date', v_wo.needed_date,
    'is_urgent', v_wo.is_urgent,
    'status', v_wo.status,
    'info_return_status', v_wo.info_return_status,
    'created_at', v_wo.created_at,
    'rework_round', (select coalesce(max(r.round_no), 0) from public.itwo_reworks r where r.work_order_id = v_wo.id),
    -- needed_date = วันที่ผู้แจ้งระบุตอนแจ้ง (หลักฐาน ไม่แก้ทับ) · current_needed_date = กำหนดปัจจุบันหลังขยายเวลา
    'current_needed_date', private.itwo_current_deadline(v_wo.id),
    -- กำหนดเสร็จล่าสุดของใบ = ของรอบแก้ไขล่าสุด (หลังขยายแล้ว) ถ้ามี ไม่มี = current_needed_date
    'latest_due_date', coalesce(
      (select private.itwo_current_deadline(v_wo.id, r.id) from public.itwo_reworks r where r.work_order_id = v_wo.id order by r.round_no desc limit 1),
      private.itwo_current_deadline(v_wo.id)),
    -- กำหนดที่ขยายได้ตอนนี้: รอบแก้ไขล่าสุด (rework_id) ถ้ามีรอบแก้ไข ไม่มี = วันที่ต้องการงานของใบ (rework_id null, round_no 0)
    'extend_target', jsonb_build_object(
      'rework_id', private.itwo_extend_rework_id(v_wo.id),
      'round_no', coalesce((select r.round_no from public.itwo_reworks r where r.id = private.itwo_extend_rework_id(v_wo.id)), 0),
      'current_due', private.itwo_current_deadline(v_wo.id, private.itwo_extend_rework_id(v_wo.id))),
    'extension_count', (select count(*)::integer from public.itwo_deadline_extensions x
                        where x.work_order_id = v_wo.id and x.rework_id is not distinct from private.itwo_extend_rework_id(v_wo.id)),
    -- ประวัติการขยายเวลาทุกครั้ง (เรียงตามลำดับจริง) · round_no 0 = ขยายวันที่ต้องการงานของใบเดิม
    'deadline_extensions', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', x.id,
               'rework_id', x.rework_id,
               'round_no', coalesce(rw.round_no, 0),
               'old_date', x.old_date,
               'new_date', x.new_date,
               'reason', x.reason,
               'created_at', x.created_at,
               'by_employee_no', a.employee_no,
               'by_full_name', a.first_name || ' ' || a.last_name
             ) order by x.id), '[]'::jsonb)
      from public.itwo_deadline_extensions x
      join public.employees a on a.id = x.created_by
      left join public.itwo_reworks rw on rw.id = x.rework_id
      where x.work_order_id = v_wo.id),
    'requester', (
      select jsonb_build_object('employee_no', r.employee_no, 'full_name', r.first_name || ' ' || r.last_name)
      from public.employees r where r.id = v_wo.requester_id),
    'department', (
      select jsonb_build_object('code', d.code, 'name_th', d.name_th)
      from public.departments d where d.id = v_wo.department_id),
    -- ประวัติ ISO เรียงตาม id (identity = ลำดับเหตุการณ์จริง) พร้อมชื่อผู้ทำ
    'events', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', ev.id,
               'action', ev.action,
               'reason', ev.reason,
               'created_at', ev.created_at,
               'actor_employee_no', a.employee_no,
               'actor_full_name', a.first_name || ' ' || a.last_name
             ) order by ev.id), '[]'::jsonb)
      from public.itwo_events ev
      join public.employees a on a.id = ev.actor_id
      where ev.work_order_id = v_wo.id),
    'access_changes', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', ac.id,
               'system', ac.system,
               'action', ac.action,
               'new_username', ac.new_username,
               'old_username', ac.old_username,
               'note', ac.note
             ) order by ac.line_no, ac.id), '[]'::jsonb)
      from public.itwo_access_changes ac
      where ac.work_order_id = v_wo.id),
    'reworks', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', rw.id,
               'round_no', rw.round_no,
               'details', rw.details,
               'due_date', rw.due_date,
               'current_due_date', private.itwo_current_deadline(v_wo.id, rw.id),
               'created_at', rw.created_at,
               'requested_by_employee_no', a.employee_no,
               'requested_by_full_name', a.first_name || ' ' || a.last_name
             ) order by rw.round_no), '[]'::jsonb)
      from public.itwo_reworks rw
      join public.employees a on a.id = rw.requested_by
      where rw.work_order_id = v_wo.id),
    -- ไฟล์ตอนแจ้ง/รอบแก้ไข (ไฟล์ของข้อความถาม/ตอบอยู่ใน comments[].attachments)
    'attachments', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', att.id,
               'rework_id', att.rework_id,
               'round_no', coalesce(rw.round_no, 0),
               'storage_path', att.storage_path,
               'bucket', case when att.is_test then 'itwo-test-files' else 'itwo-files' end,
               'file_name', att.file_name,
               'mime_type', att.mime_type,
               'size_bytes', att.size_bytes,
               'created_at', att.created_at,
               'uploaded_by_full_name', a.first_name || ' ' || a.last_name
             ) order by coalesce(rw.round_no, 0), att.created_at, att.id), '[]'::jsonb)
      from public.itwo_attachments att
      join public.employees a on a.id = att.uploaded_by
      left join public.itwo_reworks rw on rw.id = att.rework_id
      where att.work_order_id = v_wo.id and att.comment_id is null),
    -- ถามตอบ (ทุกคนที่เห็นใบเห็นครบ) เรียงตามลำดับจริง (id)
    'comments', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', c.id,
               'kind', c.kind,
               'stage', c.stage,
               'body', c.body,
               'reply_to', c.reply_to,
               'created_at', c.created_at,
               'author_employee_no', a.employee_no,
               'author_full_name', a.first_name || ' ' || a.last_name,
               'attachments', (
                 select coalesce(jsonb_agg(jsonb_build_object(
                          'id', att.id,
                          'storage_path', att.storage_path,
                          'bucket', case when att.is_test then 'itwo-test-files' else 'itwo-files' end,
                          'file_name', att.file_name,
                          'mime_type', att.mime_type,
                          'size_bytes', att.size_bytes,
                          'created_at', att.created_at
                        ) order by att.created_at, att.id), '[]'::jsonb)
                 from public.itwo_attachments att
                 where att.comment_id = c.id)
             ) order by c.id), '[]'::jsonb)
      from public.itwo_comments c
      join public.employees a on a.id = c.author_id
      where c.work_order_id = v_wo.id),
    -- คำถามที่ค้างอยู่ (เฉพาะตอนใบ need_info) ไม่มี = null
    'info_pending', case when v_wo.status = 'need_info' then (
      select jsonb_build_object(
               'comment_id', q.id,
               'stage', q.stage,
               'body', q.body,
               'asked_at', q.created_at,
               'asked_by_employee_no', a.employee_no,
               'asked_by_full_name', a.first_name || ' ' || a.last_name)
      from public.itwo_comments q
      join public.employees a on a.id = q.author_id
      where q.id = (private.itwo_pending_question(v_wo.id)).id) end,
    -- ลายเซ็นอนุมัติ (event แรกของแต่ละขั้น) ยังไม่อนุมัติ = null
    'approvals', jsonb_build_object(
      'dept', (
        select jsonb_build_object('by', a.first_name || ' ' || a.last_name, 'at', ev.created_at, 'reason', ev.reason)
        from public.itwo_events ev join public.employees a on a.id = ev.actor_id
        where ev.work_order_id = v_wo.id and ev.action = 'dept_approved'
        order by ev.id limit 1),
      'it_mgr', (
        select jsonb_build_object('by', a.first_name || ' ' || a.last_name, 'at', ev.created_at, 'reason', ev.reason)
        from public.itwo_events ev join public.employees a on a.id = ev.actor_id
        where ev.work_order_id = v_wo.id and ev.action = 'it_mgr_approved'
        order by ev.id limit 1)
    ),
    -- นาทีทำงานของ IT (เวลาทำงานเท่านั้น หักช่วงรอผู้แจ้งตอบ) · null = IT ยังไม่เคยส่งงาน
    'work_minutes', private.itwo_work_minutes(v_wo.id),
    'allowed_actions', to_jsonb(private.itwo_allowed_actions(v_wo, v_actor))
  );
end;
$$;

drop function public.app_itwo_list_mine();
create or replace FUNCTION public.app_itwo_list_mine()
 RETURNS TABLE(id uuid, doc_no text, status text, is_urgent boolean, request_type text, details text, needed_date date, created_at timestamp with time zone, misc_detail text, rework_round integer, rework_due_date date, info_return_status text, info_stage text, stage_since timestamp with time zone, extension_count integer, can_extend boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor public.employees%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itwo_actor();
  return query
  select wo.id, wo.doc_no, wo.status, wo.is_urgent, wo.request_type, wo.details, private.itwo_current_deadline(wo.id), wo.created_at,
         wo.misc_detail, coalesce(rw.round_no, 0), rw.due_date, wo.info_return_status,
         case when wo.status = 'need_info' then (private.itwo_pending_question(wo.id)).stage end,
         -- stage_since = เวลาที่ใบมาถึงขั้นนี้: การขยายเวลาไม่ได้เปลี่ยนขั้น จึงไม่นับ event deadline_extended
         coalesce((select max(ev.created_at) from public.itwo_events ev
           where ev.work_order_id = wo.id and ev.is_test = wo.is_test and ev.action <> 'deadline_extended'),
           wo.created_at),
         (select count(*)::integer from public.itwo_deadline_extensions x where x.work_order_id = wo.id and x.rework_id is not distinct from rw.rework_id),
         private.itwo_can_extend(wo, v_actor)
  from public.itwo_work_orders wo
  left join lateral (
    select r.id as rework_id, r.round_no, private.itwo_current_deadline(r.work_order_id, r.id) as due_date from public.itwo_reworks r
    where r.work_order_id = wo.id order by r.round_no desc limit 1
  ) rw on true
  where wo.requester_id = v_actor.id and wo.is_test = v_actor.is_test
  order by wo.created_at desc, wo.doc_year desc, wo.doc_seq desc;
end;
$$;

drop function public.app_itwo_list_it();
create or replace FUNCTION public.app_itwo_list_it()
 RETURNS TABLE(id uuid, doc_no text, status text, is_urgent boolean, request_type text, details text, needed_date date, created_at timestamp with time zone, requester_full_name text, department_name text, has_dept_approved boolean, has_it_mgr_approved boolean, misc_detail text, rework_round integer, rework_due_date date, info_return_status text, info_stage text, stage_since timestamp with time zone, extension_count integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor public.employees%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itwo_actor();
  if not private.itwo_is_staff(v_actor.id) then
    raise exception 'เฉพาะทีม IT เท่านั้นที่ดูรายการงานทั้งหมดได้' using errcode = 'insufficient_privilege';
  end if;
  return query
  select wo.id, wo.doc_no, wo.status, wo.is_urgent, wo.request_type, wo.details, private.itwo_current_deadline(wo.id), wo.created_at,
         req.first_name || ' ' || req.last_name, d.name_th,
         exists (select 1 from public.itwo_events ev where ev.work_order_id = wo.id and ev.action = 'dept_approved'),
         exists (select 1 from public.itwo_events ev where ev.work_order_id = wo.id and ev.action = 'it_mgr_approved'),
         wo.misc_detail, coalesce(rw.round_no, 0), rw.due_date, wo.info_return_status,
         case when wo.status = 'need_info' then (private.itwo_pending_question(wo.id)).stage end,
         coalesce((select max(ev.created_at) from public.itwo_events ev
           where ev.work_order_id = wo.id and ev.is_test = wo.is_test
           and ev.action <> 'deadline_extended' -- การขยายเวลาไม่เปลี่ยนขั้น (ไม่นับเป็นเวลาที่ใบมาถึงขั้นนี้)
           and not (wo.status = 'in_progress' and ev.action in ('dept_approved', 'it_mgr_approved'))),
           wo.created_at),
         (select count(*)::integer from public.itwo_deadline_extensions x where x.work_order_id = wo.id and x.rework_id is not distinct from rw.rework_id)
  from public.itwo_work_orders wo
  join public.departments d on d.id = wo.department_id
  join public.employees req on req.id = wo.requester_id
  left join lateral (
    select r.id as rework_id, r.round_no, private.itwo_current_deadline(r.work_order_id, r.id) as due_date from public.itwo_reworks r
    where r.work_order_id = wo.id order by r.round_no desc limit 1
  ) rw on true
  where wo.is_test = v_actor.is_test
  order by wo.is_urgent desc, coalesce(rw.due_date, private.itwo_current_deadline(wo.id)), wo.created_at, wo.doc_year, wo.doc_seq;
end;
$$;

create or replace FUNCTION public.app_itwo_list_pending_approvals()
 RETURNS TABLE(id uuid, doc_no text, request_type text, details text, needed_date date, is_urgent boolean, status text, created_at timestamp with time zone, requester_name text, department_name text, pending_step text, misc_detail text, info_return_status text, info_stage text, stage_since timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor public.employees%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itwo_actor();
  return query
  select wo.id, wo.doc_no, wo.request_type, wo.details, private.itwo_current_deadline(wo.id), wo.is_urgent, wo.status, wo.created_at,
         req.first_name || ' ' || req.last_name, d.name_th,
         case when caps.can_it then 'it_mgr' else 'dept' end,
         wo.misc_detail, wo.info_return_status,
         case when wo.status = 'need_info' then (private.itwo_pending_question(wo.id)).stage end,
         coalesce((select max(ev.created_at) from public.itwo_events ev
           where ev.work_order_id = wo.id and ev.is_test = wo.is_test
           and ev.action not in ('started', 'deadline_extended')),
           wo.created_at)
  from public.itwo_work_orders wo
  join public.departments d on d.id = wo.department_id
  join public.employees req on req.id = wo.requester_id
  cross join lateral private.itwo_approval_caps(wo.id, v_actor.id) caps
  where wo.is_test = v_actor.is_test
    and wo.requester_id <> v_actor.id
    and wo.status in ('pending_dept', 'pending_it_mgr', 'in_progress', 'need_info')
    and (caps.can_dept or caps.can_it)
  order by wo.is_urgent desc, private.itwo_current_deadline(wo.id), wo.created_at, wo.doc_year, wo.doc_seq;
end;
$$;

create or replace FUNCTION public.app_itwo_dashboard(p_from date, p_to date, p_bucket text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor public.employees%rowtype;
  v_test boolean;
  v_result jsonb;
begin
  perform private.lab_only_block();
  v_actor := private.itwo_actor();
  if not private.office_is_dashboard_viewer(v_actor.id) then
    raise exception 'เฉพาะทีม IT และผู้จัดการทั่วไปเท่านั้นที่ดูแดชบอร์ดสรุปได้' using errcode = 'insufficient_privilege';
  end if;
  perform private.office_dashboard_check_range(p_from, p_to, p_bucket);
  v_test := v_actor.is_test;

  v_result := (
    with
    wo as materialized (
      select w.id, w.request_type, w.department_id, w.status, w.is_urgent, w.needed_date,
             (w.created_at at time zone 'Asia/Bangkok')::date as created_on
      from public.itwo_work_orders w
      where w.is_test = v_test
    ),
    created_in as (
      select * from wo where created_on between p_from and p_to
    ),
    first_done as materialized (
      select e.work_order_id, (min(e.created_at) at time zone 'Asia/Bangkok')::date as on_date
      from public.itwo_events e
      where e.is_test = v_test and e.action = 'completed'
      group by e.work_order_id
    ),
    first_recv as materialized (
      select e.work_order_id, (min(e.created_at) at time zone 'Asia/Bangkok')::date as on_date
      from public.itwo_events e
      where e.is_test = v_test and e.action = 'received'
      group by e.work_order_id
    ),
    ev_in as materialized (
      select e.work_order_id, e.action
      from public.itwo_events e
      where e.is_test = v_test
        and e.action in ('rework_requested', 'info_requested', 'info_provided')
        and (e.created_at at time zone 'Asia/Bangkok')::date between p_from and p_to
    ),
    ext_in as materialized (
      select e.work_order_id
      from public.itwo_events e
      where e.is_test = v_test and e.action = 'deadline_extended'
        and (e.created_at at time zone 'Asia/Bangkok')::date between p_from and p_to
    ),
    delivered as materialized (
      -- ตรงเวลา/เกินกำหนดเทียบกับกำหนดล่าสุดหลังขยายเวลา (ขยายหลังส่งงานครั้งแรกทำไม่ได้ จึงเป็นกำหนด ณ วันที่ส่งงาน) · was_extended = เคยขยายเวลาของใบเดิม
      select w.id, private.itwo_current_deadline(w.id) as needed_date, fd.on_date, private.itwo_work_minutes(w.id) as work_minutes,
             exists (select 1 from public.itwo_deadline_extensions x where x.work_order_id = w.id and x.rework_id is null) as was_extended
      from wo w
      join first_done fd on fd.work_order_id = w.id
      where fd.on_date between p_from and p_to and w.status not in ('cancelled', 'rejected')
    ),
    received_in as (
      select r.work_order_id from first_recv r join wo w on w.id = r.work_order_id
      where r.on_date between p_from and p_to
    )
    select jsonb_build_object(
      'range', jsonb_build_object('from', p_from, 'to', p_to, 'bucket', p_bucket, 'is_test', v_test),
      'totals', (
        select jsonb_build_object(
          'created', count(*),
          'urgent', count(*) filter (where is_urgent),
          'by_status', jsonb_build_object(
            'pending_dept', count(*) filter (where status = 'pending_dept'),
            'pending_it_mgr', count(*) filter (where status = 'pending_it_mgr'),
            'approved', count(*) filter (where status = 'approved'),
            'in_progress', count(*) filter (where status = 'in_progress'),
            'need_info', count(*) filter (where status = 'need_info'),
            'it_closed', count(*) filter (where status = 'it_closed'),
            'received', count(*) filter (where status = 'received'),
            'rejected', count(*) filter (where status = 'rejected'),
            'cancelled', count(*) filter (where status = 'cancelled')),
          'waiting_approval', count(*) filter (where status in ('pending_dept', 'pending_it_mgr')),
          'open', count(*) filter (where status not in ('received', 'rejected', 'cancelled')),
          'delivered_in_range', (select count(*) from delivered),
          'received_in_range', (select count(*) from received_in))
        from created_in),
      'by_type', (
        select jsonb_agg(jsonb_build_object('key', t.k, 'count', coalesce(c.n, 0), 'finished', coalesce(c.f, 0)) order by t.ord)
        from (values ('design', 1), ('system_access', 2), ('misc', 3)) t(k, ord)
        left join (
          select request_type, count(*) as n, count(*) filter (where status = 'received') as f
          from created_in group by request_type
        ) c on c.request_type = t.k),
      'by_department', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'department_id', x.department_id, 'code', d.code, 'name_th', d.name_th, 'count', x.n, 'finished', x.f)
               order by x.n desc, d.code collate "C"), '[]'::jsonb)
        from (
          select department_id, count(*) as n, count(*) filter (where status = 'received') as f
          from created_in group by department_id
        ) x
        join public.departments d on d.id = x.department_id),
      'series', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'bucket_start', b.b_start, 'bucket_end', b.b_end,
                 'created', coalesce(c.n, 0), 'delivered', coalesce(dv.n, 0), 'received', coalesce(rc.n, 0)
               ) order by b.b_start), '[]'::jsonb)
        from private.office_dashboard_buckets(p_from, p_to, p_bucket) b
        left join (
          select date_trunc(p_bucket, created_on::timestamp)::date as k, count(*) as n from created_in group by 1
        ) c on c.k = b.b_start
        left join (
          select date_trunc(p_bucket, on_date::timestamp)::date as k, count(*) as n from delivered group by 1
        ) dv on dv.k = b.b_start
        left join (
          select date_trunc(p_bucket, r.on_date::timestamp)::date as k, count(*) as n
          from first_recv r join received_in ri on ri.work_order_id = r.work_order_id group by 1
        ) rc on rc.k = b.b_start),
      'performance', (
        select jsonb_build_object(
          'delivered', count(*),
          'with_work_minutes', count(work_minutes),
          'avg_work_minutes', round(avg(work_minutes))::integer,
          'median_work_minutes', round(percentile_cont(0.5) within group (order by work_minutes))::integer,
          'on_time', count(*) filter (where on_date <= needed_date),
          'late', count(*) filter (where on_date > needed_date),
          'extended', count(*) filter (where was_extended))
        from delivered),
      'rework', jsonb_build_object(
        'rounds', (select count(*) from ev_in where action = 'rework_requested'),
        'orders', (select count(distinct work_order_id) from ev_in where action = 'rework_requested')),
      'questions', jsonb_build_object(
        'asked', (select count(*) from ev_in where action = 'info_requested'),
        'answered', (select count(*) from ev_in where action = 'info_provided'),
        'orders', (select count(distinct work_order_id) from ev_in where action = 'info_requested')),
      -- ผู้แจ้งขยายเวลา: จำนวนครั้ง (event deadline_extended ที่ตกในช่วง) และจำนวนใบที่เกี่ยวข้อง
      'extensions', jsonb_build_object(
        'count', (select count(*) from ext_in),
        'orders', (select count(distinct work_order_id) from ext_in))
    )
  );
  return v_result;
end;
$$;

create or replace FUNCTION private.itwo_notify_on_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_wo public.itwo_work_orders%rowtype;
  v_requester_name text;
  v_dept_name text;
  v_actor_name text;
  v_type_text text;
  v_summary text;
  v_title text;
  v_prefix text;
  v_started boolean;
  v_url text;
  v_done uuid[] := '{}';
  v_ids uuid[];
  v_dept_done boolean;
  v_it_done boolean;
  v_question public.itwo_comments%rowtype;
  v_answer public.itwo_comments%rowtype;
  v_rework public.itwo_reworks%rowtype;
  v_ext public.itwo_deadline_extensions%rowtype;
  v_needed date;
begin
  -- ใบทดสอบ ไม่ insert เลย · started / received ไม่แจ้ง (เจ้าของตัดสิน)
  if new.is_test or new.action in ('started', 'received') then
    return new;
  end if;

  begin
    select * into v_wo from public.itwo_work_orders w where w.id = new.work_order_id;
    if v_wo.id is null or v_wo.is_test then
      return new;
    end if;

    -- วันที่ต้องการงานปัจจุบัน (หลังขยายเวลา) ใช้ในข้อความทุกแบบ
    v_needed := private.itwo_current_deadline(v_wo.id);
    select e.first_name || ' ' || e.last_name into v_requester_name from public.employees e where e.id = v_wo.requester_id;
    select e.first_name || ' ' || e.last_name into v_actor_name from public.employees e where e.id = new.actor_id;
    select d.name_th into v_dept_name from public.departments d where d.id = v_wo.department_id;
    v_type_text := private.itwo_request_type_text(v_wo.request_type, v_wo.misc_detail);
    -- "<ชื่อผู้แจ้ง> · <แผนก> · <ประเภท> · ต้องการ <วว/ดด/ปปปป>"
    v_summary := concat_ws(' · ', v_requester_name, v_dept_name, v_type_text,
                           'ต้องการ ' || private.office_format_date(v_needed));
    -- ใบด่วนขึ้นหัวทุกข้อความด้วย "🚨 [ด่วน] " (ครั้งเดียว: notify-email เห็นแล้วตัดออกก่อนใส่ซ้ำที่หัวอีเมล)
    v_prefix := case when v_wo.is_urgent then '🚨 [ด่วน] ' else '' end;
    v_title := v_prefix || 'ใบสั่งงาน ' || v_wo.doc_no;
    v_url := '/office/work-order/' || v_wo.id::text;

    if new.action = 'created' then
      -- ปลายทางแรกของใบ: รอขั้นแผนก -> ผู้อนุมัติแผนก · รอขั้น IT ทันที -> ผู้อนุมัติขั้น IT (ใบของผู้อนุมัติขั้น IT เอง -> หัวหน้า IT)
      -- ตั้งแต่ 26/11/2026 ไม่มีใบที่อนุมัติครบตั้งแต่แจ้งอีกแล้ว (v_ids ว่างเฉพาะกรณีไม่มีผู้รับ)
      if v_wo.status = 'pending_dept' then
        v_ids := private.itwo_notify_dept_approver_ids(v_wo);
      elsif v_wo.status = 'pending_it_mgr' then
        v_ids := private.itwo_notify_it_stage_ids(v_wo);
      else
        v_ids := '{}';
      end if;
      v_done := private.itwo_notify_each(v_ids, v_done, new.actor_id, v_title || ' รอคุณอนุมัติ', v_summary, v_url);
      -- งานด่วน: IT เริ่มทำได้ก่อนอนุมัติครบ จึงแจ้งผู้ดูแลงาน IT ทุกคนทันที (ผู้ดูแลที่เป็นผู้อนุมัติด้วยได้ข้อความรออนุมัติด้านบนแล้ว ไม่ซ้ำ)
      -- (ใบของผู้อนุมัติขั้น IT เองเคยอนุมัติครบตั้งแต่แจ้งจึงไม่เข้ากิ่งนี้ · ตั้งแต่ 26/11/2026 ใบเหล่านั้นรอหัวหน้า IT และเข้ากิ่งนี้ตามปกติเมื่อเป็นงานด่วน)
      if v_wo.is_urgent and v_wo.status in ('pending_dept', 'pending_it_mgr') then
        v_done := private.itwo_notify_each(private.itwo_notify_it_admin_ids(), v_done, new.actor_id,
                                           v_title || ' แจ้งงานด่วน เริ่มทำได้ก่อนอนุมัติครบ', v_summary, v_url);
      end if;

    elsif new.action = 'dept_approved' then
      -- ข้ามเมื่ออนุมัติในตัว (ผู้แจ้งเอง) หรือผู้กดเป็นผู้อนุมัติขั้น IT (it_mgr_approved ตามมาในธุรกรรมเดียวกันเสมอ)
      -- (ผู้ที่เป็นผู้อนุมัติขั้น IT "ของใบนี้" กดแล้ว it_mgr_approved ตามมา · ใบของผู้อนุมัติขั้น IT เอง ขั้น IT คือหัวหน้า IT)
      if new.actor_id <> v_wo.requester_id and not private.itwo_is_it_stage_approver(v_wo.requester_id, new.actor_id) then
        v_done := private.itwo_notify_each(private.itwo_notify_it_stage_ids(v_wo), v_done, new.actor_id,
                                           v_title || ' รอคุณอนุมัติ', v_summary, v_url);
      end if;

    elsif new.action = 'it_mgr_approved' then
      -- อนุมัติครบ: ผู้แจ้งก่อน (ถ้าผู้แจ้งเป็นผู้ดูแลงาน IT ด้วยก็ได้ข้อความนี้ข้อความเดียว) แล้วผู้ดูแลงาน IT
      -- ใบที่ IT เริ่มงานไปแล้ว (งานด่วนที่ทำก่อนอนุมัติครบ) ข้อความต้องไม่บอกว่า "รอ IT ดำเนินการ/รับงาน"
      select exists (select 1 from public.itwo_events e where e.work_order_id = v_wo.id and e.action = 'started') into v_started;
      if v_started then
        v_done := private.itwo_notify_each(array[v_wo.requester_id], v_done, new.actor_id,
                                           v_title || ' อนุมัติครบแล้ว',
                                           'IT กำลังดำเนินการ · ' || v_type_text || ' · ต้องการ ' || private.office_format_date(v_needed),
                                           v_url);
        v_done := private.itwo_notify_each(private.itwo_notify_it_admin_ids(), v_done, new.actor_id,
                                           v_title || ' อนุมัติครบแล้ว ส่งงานได้', v_summary, v_url);
      else
        v_done := private.itwo_notify_each(array[v_wo.requester_id], v_done, new.actor_id,
                                           v_title || ' อนุมัติครบแล้ว',
                                           'รอ IT ดำเนินการ · ' || v_type_text || ' · ต้องการ ' || private.office_format_date(v_needed),
                                           v_url);
        v_done := private.itwo_notify_each(private.itwo_notify_it_admin_ids(), v_done, new.actor_id,
                                           v_title || ' อนุมัติครบ พร้อมให้ IT รับงาน', v_summary, v_url);
      end if;

    elsif new.action in ('dept_rejected', 'it_mgr_rejected') then
      v_done := private.itwo_notify_each(array[v_wo.requester_id], v_done, new.actor_id,
                                         v_title || ' ไม่ได้รับอนุมัติ',
                                         concat_ws(' · ', 'เหตุผล: ' || private.office_clip(new.reason, 200), 'โดย ' || v_actor_name),
                                         v_url);

    elsif new.action = 'info_requested' then
      select * into v_question from public.itwo_comments c
      where c.work_order_id = v_wo.id and c.kind = 'question' order by c.id desc limit 1;
      v_done := private.itwo_notify_each(array[v_wo.requester_id], v_done, new.actor_id,
                                         v_title || ' มีคำถามถึงคุณ',
                                         v_actor_name || ': ' || private.office_clip(coalesce(v_question.body, new.reason), 200),
                                         v_url);

    elsif new.action = 'info_provided' then
      -- แจ้งคนที่ถามคำถามข้อที่ผู้แจ้งเพิ่งตอบ (คำตอบล่าสุดของใบ -> คำถามที่มันตอบ -> ผู้ถาม)
      select * into v_answer from public.itwo_comments a
      where a.work_order_id = v_wo.id and a.kind = 'answer' order by a.id desc limit 1;
      select * into v_question from public.itwo_comments q
      where q.id = v_answer.reply_to and q.work_order_id = v_wo.id;
      if v_question.id is not null then
        v_done := private.itwo_notify_each(array[v_question.author_id], v_done, new.actor_id,
                                           v_title || ' ผู้แจ้งตอบคำถามแล้ว',
                                           v_actor_name || ': ' || private.office_clip(v_answer.body, 200),
                                           v_url);
      end if;

    elsif new.action = 'completed' then
      v_done := private.itwo_notify_each(array[v_wo.requester_id], v_done, new.actor_id,
                                         v_prefix || 'IT ส่งงานใบสั่งงาน ' || v_wo.doc_no || ' แล้ว กรุณาตรวจรับ',
                                         'กดรับงาน หรือขอแก้ไขงานได้ที่หน้าใบสั่งงาน · ' || v_type_text,
                                         v_url);

    elsif new.action = 'rework_requested' then
      select * into v_rework from public.itwo_reworks r
      where r.work_order_id = v_wo.id order by r.round_no desc limit 1;
      v_done := private.itwo_notify_each(private.itwo_notify_it_admin_ids(), v_done, new.actor_id,
                                         v_title || ' ผู้แจ้งขอแก้ไขงาน',
                                         concat_ws(' · ', v_requester_name,
                                                   case when v_rework.id is not null then 'รอบที่ ' || v_rework.round_no end,
                                                   case when v_rework.id is not null then 'ต้องการ ' || private.office_format_date(v_rework.due_date) end,
                                                   private.office_clip(v_rework.details, 150)),
                                         v_url);

    elsif new.action = 'deadline_extended' then
      -- ผู้แจ้งขยายเวลา: แจ้งผู้ดูแลงาน IT ทุกคน พร้อมวันใหม่ วันเดิม และเหตุผล (แถวขยายครั้งล่าสุดของใบ = ครั้งนี้ เพราะบันทึกก่อน event ในธุรกรรมเดียวกัน)
      select * into v_ext from public.itwo_deadline_extensions x where x.work_order_id = v_wo.id order by x.id desc limit 1;
      if v_ext.id is not null then
        v_done := private.itwo_notify_each(private.itwo_notify_it_admin_ids(), v_done, new.actor_id,
                                           v_title || ' ผู้แจ้งขยายเวลา',
                                           concat_ws(' · ', v_requester_name,
                                                     'กำหนดใหม่ ' || private.office_format_date(v_ext.new_date) || ' (เดิม ' || private.office_format_date(v_ext.old_date) || ')',
                                                     'เหตุผล: ' || private.office_clip(v_ext.reason, 200)),
                                           v_url);
      end if;

    elsif new.action = 'cancelled' then
      if new.actor_id = v_wo.requester_id then
        -- ผู้แจ้งยกเลิกเอง: ผู้อนุมัติของขั้นที่ใบรออยู่ · ผู้ดูแลงาน IT เมื่ออนุมัติครบแล้วหรือ IT เริ่มงานแล้ว
        v_ids := private.itwo_notify_stage_approver_ids(v_wo);
        select s.dept_done, s.it_done into v_dept_done, v_it_done from private.itwo_event_state(v_wo.id) s;
        if (v_dept_done and v_it_done)
           or exists (select 1 from public.itwo_events e where e.work_order_id = v_wo.id and e.action = 'started') then
          v_ids := v_ids || private.itwo_notify_it_admin_ids();
        end if;
        v_done := private.itwo_notify_each(v_ids, v_done, new.actor_id, v_title || ' ถูกยกเลิก',
                                           concat_ws(' · ', 'ผู้แจ้งยกเลิก', private.office_clip(new.reason, 200), v_summary),
                                           v_url);
      else
        -- IT ยกเลิกแทนผู้แจ้ง (เหตุผลขึ้นต้นด้วย "IT ยกเลิกแทนผู้แจ้ง: " อยู่แล้ว): แจ้งผู้แจ้ง
        v_done := private.itwo_notify_each(array[v_wo.requester_id], v_done, new.actor_id, v_title || ' ถูกยกเลิก',
                                           concat_ws(' · ', v_actor_name, private.office_clip(new.reason, 200)),
                                           v_url);
      end if;
    end if;
  exception when others then
    -- แจ้งเตือนเป็นเรื่องรอง ห้ามทำให้การอนุมัติ/ส่งงาน (และบันทึก ISO) ล้มตาม
    raise warning 'itwo_notify: สร้างแจ้งเตือนของ event % (ใบ %) ไม่สำเร็จ: % [%]', new.id, new.work_order_id, sqlerrm, sqlstate;
  end;
  return new;
end;
$$;

-- 5.1 แจ้งผู้จัดการทั่วไปตอนจบงาน (จาก #492): ข้อความ "ต้องการ …" ใช้กำหนดปัจจุบันหลังขยายเวลา (แก้เฉพาะจุดเดียว)
create or replace FUNCTION private.itwo_notify_gm_done()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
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
    -- "<ชื่อผู้แจ้ง> · <แผนก> · <ประเภท> · ต้องการ <วว/ดด/ปปปป>" เหมือนข้อความอื่นของใบสั่งงาน · วันที่ = กำหนดปัจจุบันหลังขยายเวลา (รุ่น 1.20)
    v_summary := concat_ws(' · ', v_requester_name, v_dept_name, private.itwo_request_type_text(v_wo.request_type, v_wo.misc_detail),
                           'ต้องการ ' || private.office_format_date(private.itwo_current_deadline(v_wo.id)));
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

-- 6. ตารางใหม่รู้จักโหมดทดสอบ + ล้างข้อมูลทดสอบ: แทรกชื่อในนิยามที่ใช้อยู่บน prod ------------------------------------
-- (แบบเดียวกับ 20270204010000: ดึงนิยามปัจจุบัน แทรกเฉพาะชื่อใหม่ ไม่ทับงานของคนอื่นที่ต่อรายการท้ายไว้)
do $$
declare
  v_def text;
  v_new text;
  v_anchor constant text := '''itwo_comments'',';
  v_lock_anchor constant text := 'public.itwo_reworks, public.itwo_comments,';
  v_purge_anchor constant text := '''itwo_comments'', ''itwo_reworks'',';
begin
  -- private.sandbox_unguarded_tables(): ต่อ itwo_deadline_extensions หลัง itwo_comments (พบครั้งเดียวในนิยาม)
  if not ('itwo_deadline_extensions' = any (private.sandbox_unguarded_tables())) then
    v_def := pg_get_functiondef('private.sandbox_unguarded_tables()'::regprocedure);
    if length(v_def) - length(replace(v_def, v_anchor, '')) <> length(v_anchor) then
      raise exception 'private.sandbox_unguarded_tables(): ไม่พบหรือพบซ้ำ % ในนิยาม (ฐานไม่ใช่ฉบับที่คาดไว้)', v_anchor;
    end if;
    execute replace(v_def, v_anchor, v_anchor || '''itwo_deadline_extensions'',');
  end if;
  if not (array['itwo_deadline_extensions', 'itwo_comments', 'itwo_work_orders', 'itrp_request_devices'] <@ private.sandbox_unguarded_tables()) then
    raise exception 'private.sandbox_unguarded_tables() หลังแก้ไม่ครบ';
  end if;

  -- public.app_sandbox_purge_itwo(): ล็อก + ลบแถวทดสอบของตารางใหม่ก่อน itwo_reworks (ตารางใหม่มี FK ชี้ไป)
  v_def := pg_get_functiondef('public.app_sandbox_purge_itwo()'::regprocedure);
  if position('itwo_deadline_extensions' in v_def) = 0 then
    v_new := v_def;
    if length(v_new) - length(replace(v_new, v_lock_anchor, '')) <> length(v_lock_anchor) then
      raise exception 'app_sandbox_purge_itwo(): ไม่พบหรือพบซ้ำรายการล็อกตาราง (ฐานไม่ใช่ฉบับที่คาดไว้)';
    end if;
    v_new := replace(v_new, v_lock_anchor, 'public.itwo_reworks, public.itwo_deadline_extensions, public.itwo_comments,');
    if length(v_new) - length(replace(v_new, v_purge_anchor, '')) <> length(v_purge_anchor) then
      raise exception 'app_sandbox_purge_itwo(): ไม่พบหรือพบซ้ำรายการลำดับลบ (ฐานไม่ใช่ฉบับที่คาดไว้)';
    end if;
    v_new := replace(v_new, v_purge_anchor, '''itwo_comments'', ''itwo_deadline_extensions'', ''itwo_reworks'',');
    execute v_new;
  end if;
end $$;
revoke all on function private.sandbox_unguarded_tables() from public, anon, authenticated;
revoke all on function public.app_sandbox_purge_itwo() from public, anon;
grant execute on function public.app_sandbox_purge_itwo() to authenticated;

-- 7. สิทธิ์เรียก ------------------------------------------------------------------------
-- public ใหม่/สร้างใหม่: anon เรียกไม่ได้ authenticated เรียกได้ · ใน RPC มีด่านสิทธิ์เองทุกตัว · private ผู้ใช้เรียกไม่ได้
revoke all on function public.app_itwo_extend_deadline(uuid, date, text) from public, anon;
grant execute on function public.app_itwo_extend_deadline(uuid, date, text) to authenticated;
revoke all on function public.app_itwo_list_mine() from public, anon;
grant execute on function public.app_itwo_list_mine() to authenticated;
revoke all on function public.app_itwo_list_it() from public, anon;
grant execute on function public.app_itwo_list_it() to authenticated;
revoke all on function private.itwo_allowed_actions(public.itwo_work_orders, public.employees) from public, anon, authenticated;
revoke all on function private.itwo_notify_on_event() from public, anon, authenticated;
revoke all on function private.itwo_notify_gm_done() from public, anon, authenticated;
