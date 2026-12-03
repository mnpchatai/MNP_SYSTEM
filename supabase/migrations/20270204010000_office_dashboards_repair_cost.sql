-- แดชบอร์ดสรุปของระบบสำนักงาน: ใบสั่งงาน IT (itwo) และใบแจ้งซ่อม (itrp) + ช่องค่าใช้จ่ายของใบแจ้งซ่อม · เจ้าของสั่ง 03/12/2026
-- ส่วนฐานข้อมูลอย่างเดียว (หน้าเว็บทำรอบถัดไปตามสัญญา docs/office-dashboards-contract.md)
--
-- ใครดูได้ (อ่านอย่างเดียว): ทีม IT = ผู้มีแถวใน itwo_staff (ธงใดก็ได้ is_it_admin / is_it_approver / is_it_viewer) + ผู้จัดการทั่วไป
--   (private.office_has_role(emp, 'general_manager') จาก 20270203010000) · ไม่รวม admin ทั่วไปที่ไม่ได้อยู่ใน itwo_staff และไม่ใช่ผู้จัดการทั่วไป
--   ตัดสินที่ helper เดียว private.office_is_dashboard_viewer(uuid) · โหมดทดสอบ: ผู้ทำรายการ = persona (is_test) เห็นเฉพาะข้อมูลทดสอบ
--   (ผู้จัดการทั่วไปในโหมดทดสอบไม่มีสิทธิ์ ตามกติกา office_has_role ที่ไม่นับบัญชี is_test)
--
-- ของใหม่
--   ตารางใหม่ 1: itrp_report_cost_revisions (รอยแก้ค่าบริการหลังส่งงาน เพิ่มได้อย่างเดียว) · คอลัมน์ใหม่ (nullable, CHECK >= 0, numeric(12,2)):
--     itrp_repair_reports.service_cost  = ค่าซ่อมภายนอก/ค่าบริการ (บาท) ที่ IT กรอกตอนส่งงาน (ค่าตอนส่งงาน ไม่แก้ที่แถวนี้ · แก้ภายหลังผ่าน app_itrp_set_service_cost ลงตารางรอยแก้ ค่าปัจจุบัน = รอยแก้ล่าสุด)
--     itrp_history_entries.cost         = ค่าใช้จ่าย (บาท) ของประวัติที่ลงเอง/นำเข้า (แก้ย้อนหลังได้ผ่าน app_itrp_history_update ที่เก็บรอยแก้)
--   RPC ใหม่ (public): app_itwo_dashboard(date, date, text) · app_itrp_dashboard(date, date, text, text) · app_itrp_set_service_cost(uuid, numeric, text)
--   helper (private): office_is_dashboard_viewer, office_dashboard_check_range, office_dashboard_buckets,
--     itrp_money_error, itrp_report_service_cost (ค่าบริการปัจจุบัน ที่เดียว), itrp_request_cost, itrp_dash_repairs, itrp_dash_costs
--
-- ฟังก์ชันที่ replace (md5 บน prod ก่อนแก้ ดึง 03/12/2026 · "def" = md5(pg_get_functiondef) / "src" = md5(prosrc) · ต้องเทียบซ้ำก่อน apply):
--   private.itrp_history_entries_guard()       def 694faa26cd8fa56ec20e1f45527c4785  src 0d0997bf94817435a5e6e2bae61535c3   (ต้นทาง 20261218010000) เพิ่ม cost ในรายการที่นับเป็น "แก้เนื้อหา" (เก็บรอยแก้ revisions)
--   private.itrp_report_json(uuid)             def f8f36e1ac5d753e4ddae818b29e9805c  src 608ccf2aa9c11946fccb65b2eedcdad4   (20270120010000) เพิ่มคีย์ service_cost / parts_cost / total_cost (คีย์เดิมไม่เปลี่ยน → app_itrp_get_detail คืนให้เอง)
--   public.app_itrp_complete(…10 พารามิเตอร์)   def 5a8df67e72001e42cbf4214d96d21576  src 78a98bc0749585adf124c37c209ffcd8   (20261218010000) drop + create ใหม่ เพิ่ม p_service_cost numeric default null ท้ายสุด
--   public.app_itrp_history_add(…8 พารามิเตอร์)  def 27b61dc2558b15a70fece25adf79df24  src c5251a5a1d91a8cd5220d3d8973f4972   (20261218010000) drop + create ใหม่ เพิ่ม p_cost numeric default null ท้ายสุด
--   public.app_itrp_history_update(…9 พารามิเตอร์) def 1c4724a6465fe10c3c297c7aaaeee41b src cc08095c54bfe3e0a84a3796212bc702 (20261218010000) drop + create ใหม่ เพิ่ม p_cost numeric default null, p_clear_cost boolean default false ท้ายสุด
--   public.app_itrp_history_get(bigint)        def 20e1cfc78804e78938a3d72d38a5be90  src b7735e82f918a364637da8b0fdf7f7c3   (20261218010000) เพิ่มคีย์ entry.cost
--   public.app_itrp_device_history(text)       def c1884af6b05d1deee60c8be3196761cf  src f8e2a58e1d3a9bfacb05c52adda31834   (20261218010000) แถวประวัติเพิ่มคีย์ cost / cost_devices
--   public.app_itwo_my_role()                  def a811717d650e494b0afe5f8e4a2ef8cb  src dcf575e55987598b897c40193e1aa78b   (20270201010000) เพิ่มคีย์ can_view_dashboard
--   public.app_itrp_my_role()                  def a89f2f8be0a7ff3f61cc4ba96ed7aaf3  src b6f90fb7e92990548aad4b59cadfa0e5   (20270201010000) เพิ่มคีย์ can_view_dashboard
--   อ้างแต่ไม่แก้ (md5 อ้างอิง): private.itrp_history_rows(boolean,text) def 308506c75f7b9d7f172ee60ddeb54f46 src 4a90609b2fed41da3d3dde3856238eef ·
--     private.itwo_work_minutes(uuid) src 0fb5327c39b87bd6546a86d586708bd2 · private.itrp_work_minutes(uuid) src 1f609372c535ab640817912f955445b5 ·
--     private.office_has_role(uuid,text) def eef20fc1d6cececa11605a845976716c · private.office_is_system_admin(uuid) def 45c4e6c6f6fd3bafef4d36d1fea677ec
--
-- กติกาการนับ (รายละเอียดเต็มและรูป jsonb ที่คืน: docs/office-dashboards-contract.md)
--   วัน/ช่วงเวลาทุกจุดตัดตาม Asia/Bangkok · สัปดาห์เริ่มวันจันทร์ · bucket = day/week/month/quarter/year (ป้ายของ bucket = วันแรกของ bucket)
--   ใบสั่งงาน/ใบแจ้งซ่อม "อยู่ในช่วง" ตามวันที่สร้างใบ (ยอดตามสถานะ = สถานะปัจจุบันของใบที่สร้างในช่วง) ·
--     "ส่งงาน/จบงาน" นับตามวันที่ของ event ครั้งแรก (completed / received) ที่ตกในช่วง
--   เวลาทำงานสุทธิ = private.itwo_work_minutes / itrp_work_minutes เดิม (ไม่เขียนใหม่) · ตรงเวลา = วันที่ส่งงานครั้งแรก (ไทย) ไม่เกิน needed_date (เฉพาะใบสั่งงาน)
--   ใบแจ้งซ่อม: "ครั้งซ่อม" = ใบที่ IT ส่งงานแล้วและไม่ยกเลิก/ไม่อนุมัติ (นับตามวันที่ส่งงานครั้งแรก) + ประวัติ import/manual ที่ยังไม่ยกเลิก
--     (นับตาม finished_on ถ้าไม่มีใช้ reported_on) · แยกยอด "จากใบแจ้งซ่อม" กับ "จากประวัติเดิม" ไม่นับซ้ำ (คนละแหล่ง ไม่มีใบเดียวกันอยู่ทั้งสองฝั่ง)
--   ต้นทุน = อะไหล่ (quantity × price ราคาต่อหน่วย, price ว่าง = 0) + ค่าซ่อมภายนอก/บริการ (service_cost ว่าง = 0) นับตามวันที่ส่งงานของแต่ละรอบ (ใบที่ขอแก้ไขแล้วส่งงานซ้ำนับทุกรอบ)
--     + cost ของประวัติเดิม · กรองอุปกรณ์ = ตามแท็บประวัติการซ่อม (private.itrp_history_rows: เครื่องของบันทึกรอบล่าสุด ไม่มีใช้ asset_code) ·
--     ค่าใช้จ่ายของงานที่ซ่อมหลายเครื่องแบ่งเท่ากันต่อเครื่อง (ยอดรวมทุกเครื่อง = ต้นทุนของงาน ไม่นับซ้ำ)
--
-- แตะเพิ่ม (ของ itrp เอง): private.sandbox_unguarded_tables() ต่อชื่อ itrp_report_cost_revisions (แทรกในนิยามที่ใช้อยู่แบบเดียวกับ 20270130010000) · public.app_sandbox_purge_itrp() ลบตารางใหม่ก่อน itrp_repair_reports
--   public.app_sandbox_purge_itrp()            def 2ed6ac0cc15de90317c6e4198ceeac5f  src d82e82a1cb10f1e9a7f09e3d50be6e1f   (20270120010000)
--   private.sandbox_unguarded_tables()         def 8785c99a8925c16e58cbe53fbcf504a1  src 6053ad4d5c03a9743049ace24cb8136d   (120 ชื่อ)
-- ไม่แตะ: ตาราง/ trigger อื่น, ฟังก์ชันของเพื่อน, storage · ACL: ฟังก์ชัน public ใหม่/สร้างใหม่ anon เรียกไม่ได้ authenticated เรียกได้ · private ผู้ใช้เรียกไม่ได้
--
-- ลำดับ deploy: migration นี้ apply ก่อนหรือหลังหน้าเว็บก็ได้ (หน้าเว็บเดิมไม่ส่งพารามิเตอร์ใหม่ → ใช้ default) · หน้าเว็บส่วนแดชบอร์ดต้องมี fallback ถ้า RPC ยังไม่มี
-- ก่อน apply ที่ production: เช็ก migration ใหม่บน prod (ต้องไม่ใหม่กว่า 20270203010000 ของ office_gm_register_readonly ในไฟล์ / ชื่อชน) และ md5 ของฟังก์ชันข้างบนตรงกับค่าฐาน
--   หลัง apply ตรวจ: คอลัมน์ใหม่ 2 ตัว · app_itrp_complete / history_add / history_update เหลือ signature เดียว · public RPC ใหม่ secdef + search_path='' + anon เรียกไม่ได้ ·
--   private ใหม่ผู้ใช้เรียกไม่ได้ · เรียก dashboard ด้วยผู้ใช้ทีม IT/ผู้จัดการทั่วไปได้ ผู้ใช้ทั่วไปถูกปฏิเสธ
--
-- ย้อน (ยังไม่มีข้อมูลใช้ช่องใหม่): drop function public.app_itwo_dashboard, app_itrp_dashboard, drop 3 ฟังก์ชันที่ drop+create กลับเป็นฉบับเดิม (ไฟล์ต้นทางด้านบน)
--   create or replace ฟังก์ชันที่เหลือกลับเป็นนิยามเดิม · drop function private.office_is_dashboard_viewer ฯลฯ · alter table drop column service_cost / cost
--   ถ้ามีข้อมูลค่าใช้จ่ายแล้ว ห้ามย้อนด้วย drop column (เป็นบันทึก ISO) ให้แก้ไปข้างหน้าด้วย migration ใหม่

-- 0. ตรวจข้อมูลอ้างอิงที่ migration นี้ต้องใช้ ---------------------------------------------
do $$
begin
  if to_regclass('public.itwo_staff') is null or to_regclass('public.itrp_repair_reports') is null
     or to_regclass('public.itrp_history_entries') is null or to_regclass('public.itrp_repair_parts') is null
     or to_regclass('public.itrp_request_devices') is null or to_regclass('public.itas_assets') is null then
    raise exception 'ต้อง apply migration ของ itwo/itrp/itas ก่อน';
  end if;
  if to_regclass('public.itrp_report_cost_revisions') is not null then
    raise exception 'มีตาราง itrp_report_cost_revisions อยู่แล้ว (migration นี้เคย apply หรือมีงานอื่นสร้างชื่อชน)';
  end if;
  if not ('itrp_request_devices' = any (private.sandbox_unguarded_tables())) or to_regprocedure('public.app_sandbox_purge_itrp()') is null then
    raise exception 'private.sandbox_unguarded_tables() / app_sandbox_purge_itrp() ไม่ใช่ฉบับที่คาดไว้ (ต้อง apply 20270108010000 ขึ้นไปก่อน)';
  end if;
  if to_regprocedure('private.office_has_role(uuid, text)') is null then
    raise exception 'ต้อง apply 20270203010000_office_gm_register_readonly.sql ก่อน (ตัวช่วย private.office_has_role)';
  end if;
  if to_regprocedure('private.itwo_work_minutes(uuid)') is null or to_regprocedure('private.itrp_work_minutes(uuid)') is null then
    raise exception 'ต้อง apply 20261230010000_office_it_approver_worktime.sql ก่อน (เวลาทำงานสุทธิ)';
  end if;
  if to_regprocedure('public.app_itrp_complete(uuid, text, text, text, text, text, text, text, jsonb, jsonb)') is null
     or to_regprocedure('public.app_itrp_history_add(text, text, date, text, text, date, text, text)') is null
     or to_regprocedure('public.app_itrp_history_update(bigint, text, text, date, text, text, date, text, text)') is null then
    raise exception 'ไม่พบ signature เดิมของ app_itrp_complete / history_add / history_update (มีงานอื่นแก้ไปแล้ว ต้องรวมก่อน)';
  end if;
end $$;

-- 1. คอลัมน์ค่าใช้จ่าย ---------------------------------------------------------------
-- itrp_repair_reports เพิ่มได้อย่างเดียว (trigger กัน UPDATE/DELETE) · เพิ่มคอลัมน์ nullable ไม่แตะแถวเดิม · แถวเดิม = null (นับเป็น 0 ในต้นทุน)
alter table public.itrp_repair_reports
  add column service_cost numeric(12, 2) check (service_cost is null or service_cost >= 0);
comment on column public.itrp_repair_reports.service_cost is
  'ค่าซ่อมภายนอก/ค่าบริการ (บาท) ที่ IT กรอกตอนส่งงาน · ว่าง = ไม่มี · เพิ่มได้ครั้งเดียวตอนสร้างบันทึก (ตารางเพิ่มได้อย่างเดียว)';
-- ประวัติย้อนหลัง/นำเข้า: แก้ได้ผ่าน app_itrp_history_update (trigger เก็บฉบับก่อนแก้ลง revisions เหมือนคอลัมน์อื่น)
alter table public.itrp_history_entries
  add column cost numeric(12, 2) check (cost is null or cost >= 0);
comment on column public.itrp_history_entries.cost is
  'ค่าใช้จ่ายของการซ่อมครั้งนี้ (บาท) · ว่าง = ไม่ทราบ/ไม่มี · แก้ได้พร้อมรอยแก้ใน itrp_history_entry_revisions';



-- 1.1 รอยแก้ค่าบริการหลังส่งงาน (ISO: เพิ่มได้อย่างเดียว ไม่เปิด UPDATE ที่ itrp_repair_reports) ------------------
-- 1 แถว = การแก้ค่าบริการของรายงานส่งงาน 1 ครั้ง · old_cost/new_cost เก็บทั้งค่าก่อนและหลัง (null = ว่าง/ล้างค่า) · เหตุผลบังคับ
-- ค่าปัจจุบันของรายงาน = new_cost ของรอยแก้ล่าสุด (id มากสุด) ถ้ามี ไม่งั้น itrp_repair_reports.service_cost (ดู private.itrp_report_service_cost)
-- แถวแรกของรายงานมี old_cost = ค่าตอนส่งงานเสมอ จึงเห็นประวัติครบตั้งแต่ค่าเริ่มต้น · เขียนผ่าน app_itrp_set_service_cost เท่านั้น
create table public.itrp_report_cost_revisions (
  id bigint generated always as identity primary key,
  is_test boolean not null default false,
  report_id uuid not null references public.itrp_repair_reports(id),
  request_id uuid not null references public.itrp_requests(id),
  old_cost numeric(12, 2) check (old_cost is null or old_cost >= 0),
  new_cost numeric(12, 2) check (new_cost is null or new_cost >= 0),
  reason text not null check (btrim(reason) <> '' and char_length(reason) <= 500 and reason !~ '[[:cntrl:]]'),
  created_by uuid not null references public.employees(id),
  created_at timestamptz not null default now(),
  constraint itrp_report_cost_revisions_changed_ck check (old_cost is distinct from new_cost)
);
create index itrp_report_cost_revisions_report_idx on public.itrp_report_cost_revisions (report_id, id desc);
create index itrp_report_cost_revisions_request_idx on public.itrp_report_cost_revisions (request_id);
create index itrp_report_cost_revisions_created_by_idx on public.itrp_report_cost_revisions (created_by);
comment on table public.itrp_report_cost_revisions is
  'รอยแก้ค่าซ่อมภายนอก/ค่าบริการของรายงานส่งงาน (ใบแจ้งซ่อม) · เพิ่มได้อย่างเดียว (trigger) · เขียนผ่าน app_itrp_set_service_cost เท่านั้น · ค่าปัจจุบัน = รอยแก้ล่าสุด';

-- ปิดการเข้าถึงตรง (RLS เปิด ไม่มี grant ให้ใครรวม service_role) เหมือนตาราง itrp อื่น + บัญชี lab-only มองไม่เห็น
revoke all on public.itrp_report_cost_revisions from public, anon, authenticated, service_role;
revoke all on sequence public.itrp_report_cost_revisions_id_seq from public, anon, authenticated, service_role;
alter table public.itrp_report_cost_revisions enable row level security;
create policy itrp_report_cost_revisions_no_direct_access on public.itrp_report_cost_revisions for all to authenticated using (false) with check (false);
select private.lab_only_guard_table('public.itrp_report_cost_revisions');
-- โหมดทดสอบ + เพิ่มได้อย่างเดียว: ชื่อ trigger ใช้แบบเดียวกับ itrp_report_devices (กัน UPDATE/DELETE ยกเว้นล้างแถวทดสอบ และกัน TRUNCATE)
create trigger itrp_report_cost_revisions_sandbox_scope before insert or update or delete on public.itrp_report_cost_revisions
  for each row execute function private.sandbox_row_scope();
create trigger itrp_report_cost_revisions_append_only before update or delete on public.itrp_report_cost_revisions
  for each row execute function private.itrp_append_only_guard();
create trigger itrp_report_cost_revisions_no_truncate before truncate on public.itrp_report_cost_revisions
  for each statement execute function private.itrp_append_only_guard();

-- 2. ตัวช่วยกลาง (private · ไม่ผูกชื่อโมดูล โมดูลสำนักงานอื่นเรียกใช้ได้) ----------------------------
-- ใครดูแดชบอร์ดสรุปได้: ทีม IT (มีแถวใน itwo_staff ธงใดก็ได้) หรือผู้จัดการทั่วไป · ไม่รวม admin ทั่วไป (private.office_is_system_admin)
-- วิธีใช้: private.office_is_dashboard_viewer(<employees.id>) → boolean
create or replace function private.office_is_dashboard_viewer(p_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.itwo_staff s where s.employee_id = p_employee_id)
      or private.office_has_role(p_employee_id, 'general_manager')
$$;
revoke all on function private.office_is_dashboard_viewer(uuid) from public, anon, authenticated;

-- ตรวจช่วงวันที่/หน่วยเวลาของแดชบอร์ด (ข้อความไทย errcode check_violation)
--   bucket ∈ day/week/month/quarter/year · from ≤ to · ช่วงไม่เกิน 15 ปี (5,480 วัน) · รายวันไม่เกิน 400 วัน
create or replace function private.office_dashboard_check_range(p_from date, p_to date, p_bucket text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_from is null or p_to is null then
    raise exception 'กรุณาระบุช่วงวันที่ (วันเริ่มและวันสิ้นสุด)' using errcode = 'check_violation';
  end if;
  if p_bucket is null or p_bucket not in ('day', 'week', 'month', 'quarter', 'year') then
    raise exception 'หน่วยเวลาไม่ถูกต้อง (ใช้ได้เฉพาะ วัน สัปดาห์ เดือน ไตรมาส ปี)' using errcode = 'check_violation';
  end if;
  if p_from > p_to then
    raise exception 'วันที่เริ่มต้องไม่หลังวันที่สิ้นสุด' using errcode = 'check_violation';
  end if;
  if p_from < date '1990-01-01' or p_to > date '2100-01-01' then
    raise exception 'ช่วงวันที่ไม่ถูกต้อง' using errcode = 'check_violation';
  end if;
  if p_to - p_from > 5480 then
    raise exception 'ช่วงวันที่ยาวเกินไป (ดูได้ไม่เกิน 15 ปีต่อครั้ง)' using errcode = 'check_violation';
  end if;
  if p_bucket = 'day' and p_to - p_from + 1 > 400 then
    raise exception 'ช่วงวันที่ยาวเกินไปสำหรับการแสดงรายวัน (ไม่เกิน 400 วัน) กรุณาเลือกหน่วยสัปดาห์หรือเดือน' using errcode = 'check_violation';
  end if;
end;
$$;
revoke all on function private.office_dashboard_check_range(date, date, text) from public, anon, authenticated;

-- รายการ bucket ที่ครอบช่วง from..to (ไม่ข้าม bucket ว่าง) · b_start = วันแรกของ bucket (สัปดาห์เริ่มจันทร์ ไตรมาสเริ่ม ม.ค./เม.ย./ก.ค./ต.ค.) · b_end = วันสุดท้ายของ bucket
-- bucket ที่ชนขอบช่วงอาจกว้างกว่าช่วงที่เลือก (นับเฉพาะรายการที่อยู่ในช่วง) · ต้องผ่าน office_dashboard_check_range มาก่อน
create or replace function private.office_dashboard_buckets(p_from date, p_to date, p_bucket text)
returns table(b_start date, b_end date)
language sql
stable
set search_path = ''
as $$
  select s::date,
         (s + case p_bucket when 'day' then interval '1 day' when 'week' then interval '1 week' when 'month' then interval '1 month'
                            when 'quarter' then interval '3 months' else interval '1 year' end)::date - 1
  from generate_series(
         date_trunc(p_bucket, p_from::timestamp),
         p_to::timestamp,
         case p_bucket when 'day' then interval '1 day' when 'week' then interval '1 week' when 'month' then interval '1 month'
                       when 'quarter' then interval '3 months' else interval '1 year' end) s
$$;
revoke all on function private.office_dashboard_buckets(date, date, text) from public, anon, authenticated;

-- ตรวจจำนวนเงิน (บาท) ของใบแจ้งซ่อม: ไม่ติดลบ ทศนิยมไม่เกิน 2 ตำแหน่ง ไม่เกิน 99,999,999.99 (เท่ากติการาคาอะไหล่) · ผ่าน/ว่าง = null
create or replace function private.itrp_money_error(p_amount numeric, p_label text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_amount is null then null
    when p_amount < 0 or p_amount >= 100000000 or p_amount <> round(p_amount, 2)
      then p_label || 'ต้องเป็นตัวเลขไม่ติดลบ ทศนิยมไม่เกิน 2 ตำแหน่ง และไม่เกิน 99,999,999.99 บาท'
  end
$$;
revoke all on function private.itrp_money_error(numeric, text) from public, anon, authenticated;

-- ค่าซ่อมภายนอก/ค่าบริการ "ปัจจุบัน" ของรายงานส่งงาน (ที่เดียวที่ตัดสินค่า · ใช้ทุกจุด: get_detail, device_history, แดชบอร์ด)
--   = new_cost ของรอยแก้ล่าสุดใน itrp_report_cost_revisions (รอยแก้ที่ล้างค่า new_cost = null → ค่าว่าง) ถ้าไม่เคยแก้ = itrp_repair_reports.service_cost
-- วิธีใช้: private.itrp_report_service_cost(<itrp_repair_reports.id>) → numeric (null = ไม่มีค่าบริการ นับเป็น 0)
create or replace function private.itrp_report_service_cost(p_report_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select case when rv.id is not null then rv.new_cost else r.service_cost end
  from public.itrp_repair_reports r
  left join lateral (
    select v.id, v.new_cost from public.itrp_report_cost_revisions v where v.report_id = r.id order by v.id desc limit 1
  ) rv on true
  where r.id = p_report_id
$$;
revoke all on function private.itrp_report_service_cost(uuid) from public, anon, authenticated;

-- ต้นทุนรวมของใบแจ้งซ่อม = ทุกบันทึกการซ่อม (ทุกรอบที่ส่งงาน): อะไหล่ (quantity × price ต่อหน่วย, ว่าง = 0) ปัดสองตำแหน่งต่อรอบ + ค่าซ่อมภายนอก/บริการ
create or replace function private.itrp_request_cost(p_request_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(round(coalesce(pp.s, 0), 2) + coalesce(private.itrp_report_service_cost(r.id), 0)), 0)
  from public.itrp_repair_reports r
  left join lateral (
    select sum(pt.quantity * coalesce(pt.price, 0)) as s from public.itrp_repair_parts pt where pt.report_id = r.id
  ) pp on true
  where r.request_id = p_request_id
$$;
revoke all on function private.itrp_request_cost(uuid) from public, anon, authenticated;

-- "ครั้งซ่อม" ทั้งหมดของโหมดที่ระบุ (ใช้ภายในแดชบอร์ดเท่านั้น · ผู้เรียกตรวจสิทธิ์/โหมดมาแล้ว) 1 แถวต่อครั้งซ่อม ไม่ซ้ำตามจำนวนเครื่อง
--   r_key = 'r:<request_id>' (ใบในระบบ) หรือ 'h:<entry_id>' (ประวัติ import/manual) · ใบ: ต้องเคยส่งงานและสถานะไม่ใช่ cancelled/rejected (เหมือนแท็บประวัติ)
--   r_done_on = วันที่ (ไทย) ที่ IT ส่งงานครั้งแรก · ประวัติ: finished_on ถ้าไม่มีใช้ reported_on (ว่างทั้งคู่ = null นับเป็น "ไม่มีวันที่")
--   r_cause_kind / r_repair_method = ของบันทึกการซ่อมรอบล่าสุด · r_work_minutes = เวลาทำงานสุทธิ (ใช้ private.itrp_work_minutes เดิม)
create or replace function private.itrp_dash_repairs(p_is_test boolean)
returns table(
  r_key text, r_source text, r_request_id uuid, r_entry_id bigint, r_done_on date, r_department_id uuid,
  r_request_kind text, r_cause_kind text, r_repair_method text, r_work_minutes integer)
language sql
stable
security definer
set search_path = ''
as $$
  select 'r:' || rq.id::text, 'request'::text, rq.id, null::bigint,
         (fd.at at time zone 'Asia/Bangkok')::date, rq.department_id, rq.request_kind, lr.cause_kind, lr.repair_method,
         private.itrp_work_minutes(rq.id)
  from public.itrp_requests rq
  join lateral (
    select min(e.created_at) as at from public.itrp_events e where e.request_id = rq.id and e.action = 'completed'
  ) fd on fd.at is not null
  join lateral (
    select r.cause_kind, r.repair_method from public.itrp_repair_reports r
    where r.request_id = rq.id order by r.completed_event_id desc limit 1
  ) lr on true
  where rq.is_test = p_is_test and rq.status not in ('cancelled', 'rejected')
  union all
  select 'h:' || e.id::text, e.source, null::uuid, e.id, coalesce(e.finished_on, e.reported_on), null::uuid,
         null::text, null::text, null::text, null::integer
  from public.itrp_history_entries e
  where e.is_test = p_is_test and e.voided_at is null
$$;
revoke all on function private.itrp_dash_repairs(boolean) from public, anon, authenticated;

-- รายการค่าใช้จ่าย 1 แถวต่อบันทึกการซ่อม (ใบ) หรือต่อประวัติ (import/manual) · c_key ตรงกับ r_key ของ itrp_dash_repairs
--   c_on = วันที่ (ไทย) ที่ส่งงานของบันทึกรอบนั้น / วันที่ของประวัติ (finished_on ไม่มีใช้ reported_on) · c_parts = อะไหล่ · c_service = ค่าซ่อมภายนอก/บริการ · c_history = cost ของประวัติ
create or replace function private.itrp_dash_costs(p_is_test boolean)
returns table(c_key text, c_on date, c_parts numeric, c_service numeric, c_history numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select 'r:' || r.request_id::text, (ev.created_at at time zone 'Asia/Bangkok')::date,
         round(coalesce(pp.s, 0), 2), coalesce(private.itrp_report_service_cost(r.id), 0), 0::numeric
  from public.itrp_repair_reports r
  join public.itrp_events ev on ev.id = r.completed_event_id
  join public.itrp_requests rq on rq.id = r.request_id and rq.status not in ('cancelled', 'rejected')
  left join lateral (
    select sum(pt.quantity * coalesce(pt.price, 0)) as s from public.itrp_repair_parts pt where pt.report_id = r.id
  ) pp on true
  where r.is_test = p_is_test
  union all
  select 'h:' || e.id::text, coalesce(e.finished_on, e.reported_on), 0::numeric, 0::numeric, coalesce(e.cost, 0)
  from public.itrp_history_entries e
  where e.is_test = p_is_test and e.voided_at is null
$$;
revoke all on function private.itrp_dash_costs(boolean) from public, anon, authenticated;


-- 3. ฟังก์ชันเดิมที่แก้ (เริ่มจากนิยามบน prod 03/12/2026 แก้เฉพาะจุดที่ระบุ) ------------------------------------

-- 3.1 itrp_history_entries_guard: เพิ่ม cost ในรายการที่นับเป็น "แก้เนื้อหา" → แก้ค่าใช้จ่ายทุกครั้งเก็บฉบับก่อนแก้ลง itrp_history_entry_revisions (snapshot = to_jsonb(old) มี cost อยู่แล้ว)
create or replace function private.itrp_history_entries_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_content_changed boolean;
  v_voiding boolean;
  v_revision_no integer;
begin
  if tg_op = 'DELETE' then
    if private.itrp_purge_allowed(old.is_test) then
      return old;
    end if;
    raise exception 'ประวัติการซ่อมลบไม่ได้ ให้ยกเลิกรายการพร้อมเหตุผลแทน (บันทึกสำหรับ ISO)' using errcode = 'insufficient_privilege';
  elsif tg_op = 'TRUNCATE' then
    raise exception 'ประวัติการซ่อมล้างทั้งตารางไม่ได้ (บันทึกสำหรับ ISO)' using errcode = 'insufficient_privilege';
  end if;

  if (new.id, new.is_test, new.source, new.created_by, new.created_at)
     is distinct from (old.id, old.is_test, old.source, old.created_by, old.created_at) then
    raise exception 'แหล่งที่มา ผู้ลง และเวลาที่ลงของประวัติการซ่อมแก้ไขไม่ได้' using errcode = 'insufficient_privilege';
  end if;
  if old.voided_at is not null then
    raise exception 'รายการที่ยกเลิกแล้วแก้ไขไม่ได้' using errcode = 'insufficient_privilege';
  end if;
  v_voiding := new.voided_at is not null;
  v_content_changed := (new.device_code, new.doc_no, new.reported_on, new.symptom, new.action, new.finished_on, new.remark, new.reporter_name, new.cost)
    is distinct from (old.device_code, old.doc_no, old.reported_on, old.symptom, old.action, old.finished_on, old.remark, old.reporter_name, old.cost);

  if v_voiding then
    if v_content_changed then
      raise exception 'ยกเลิกรายการต้องไม่แก้เนื้อหาพร้อมกัน' using errcode = 'check_violation';
    end if;
  elsif v_content_changed then
    if new.updated_by is null then
      raise exception 'ต้องระบุผู้แก้ไข' using errcode = 'check_violation';
    end if;
    new.updated_at := now();
  else
    -- ไม่มีอะไรเปลี่ยน: ห้ามเปลี่ยนเฉพาะผู้แก้/เวลาแก้ (จะดูเหมือนแก้แต่ไม่มีรอยแก้)
    if (new.updated_by, new.updated_at) is distinct from (old.updated_by, old.updated_at) then
      raise exception 'แก้เฉพาะผู้แก้ไข/เวลาแก้ไม่ได้' using errcode = 'insufficient_privilege';
    end if;
    return new;
  end if;

  select coalesce(max(r.revision_no), 0) + 1 into v_revision_no
  from public.itrp_history_entry_revisions r where r.entry_id = old.id;
  insert into public.itrp_history_entry_revisions (is_test, entry_id, revision_no, change_kind, snapshot, changed_by, reason)
  values (old.is_test, old.id, v_revision_no,
          case when v_voiding then 'void' else 'update' end,
          to_jsonb(old),
          case when v_voiding then new.voided_by else new.updated_by end,
          case when v_voiding then new.void_reason end);
  return new;
end;
$$;

-- 3.2 itrp_report_json: เพิ่มคีย์ service_cost (ค่าซ่อมภายนอก/บริการ หรือ null) · parts_cost (รวมอะไหล่ ปัด 2 ตำแหน่ง) · total_cost (parts_cost + service_cost)
create or replace function private.itrp_report_json(p_report_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
  select jsonb_build_object(
    'id', r.id,
    'completed_event_id', r.completed_event_id,
    'completed_at', ev.created_at,
    'completed_by_employee_no', a.employee_no,
    'completed_by_full_name', a.first_name || ' ' || a.last_name,
    'cause', r.cause,
    'cause_kind', r.cause_kind,
    'cause_kind_note', r.cause_kind_note,
    'repair_method', r.repair_method,
    'repair_vendor', r.repair_vendor,
    'repair_action', r.repair_action,
    'pr_po_no', r.pr_po_no,
    'service_cost', private.itrp_report_service_cost(r.id),
    'parts_cost', (
      select round(coalesce(sum(p.quantity * coalesce(p.price, 0)), 0), 2)
      from public.itrp_repair_parts p
      where p.report_id = r.id),
    'total_cost', (
      select round(coalesce(sum(p.quantity * coalesce(p.price, 0)), 0), 2)
      from public.itrp_repair_parts p
      where p.report_id = r.id) + coalesce(private.itrp_report_service_cost(r.id), 0),
    'parts', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'line_no', p.line_no,
               'item_name', p.item_name,
               'quantity', p.quantity,
               'price', p.price,
               'note', p.note
             ) order by p.line_no), '[]'::jsonb)
      from public.itrp_repair_parts p
      where p.report_id = r.id),
    'devices', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'seq', d.seq,
               'device_code', d.device_code,
               'symptom_note', d.symptom_note,
               'action_note', d.action_note,
               'remark', d.remark
             ) order by d.seq), '[]'::jsonb)
      from public.itrp_report_devices d
      where d.report_id = r.id),
    'attachments', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', att.id,
               'storage_path', att.storage_path,
               'bucket', case when att.is_test then 'itrp-test-files' else 'itrp-files' end,
               'file_name', att.file_name,
               'mime_type', att.mime_type,
               'size_bytes', att.size_bytes,
               'created_at', att.created_at
             ) order by att.created_at, att.id), '[]'::jsonb)
      from public.itrp_attachments att
      where att.report_id = r.id),
    -- ประวัติการแก้ค่าบริการหลังส่งงาน (เก่า→ใหม่) · แถวแรกมี old_cost = ค่าตอนส่งงาน · ไม่เคยแก้ = []
    'service_cost_revisions', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', v.id,
               'old_cost', v.old_cost,
               'new_cost', v.new_cost,
               'reason', v.reason,
               'created_at', v.created_at,
               'changed_by_employee_no', cb.employee_no,
               'changed_by_full_name', cb.first_name || ' ' || cb.last_name
             ) order by v.id), '[]'::jsonb)
      from public.itrp_report_cost_revisions v
      join public.employees cb on cb.id = v.created_by
      where v.report_id = r.id)
  )
  from public.itrp_repair_reports r
  join public.itrp_events ev on ev.id = r.completed_event_id
  join public.employees a on a.id = r.created_by
  where r.id = p_report_id
$$;

-- 3.3 app_itrp_complete: เพิ่ม p_service_cost numeric default null ท้ายสุด (ค่าซ่อมภายนอก/ค่าบริการ บาท) · ต้อง drop ฉบับ 10 พารามิเตอร์ก่อน (create or replace เพิ่มพารามิเตอร์ไม่ได้ และเก็บไว้คู่กันจะกำกวม)
--   หน้าเว็บเก่าที่ไม่ส่ง p_service_cost เรียกได้เหมือนเดิม (ทั้งตามตำแหน่งและตามชื่อ) · ที่เหลือเหมือน prod ทุกบรรทัด
drop function public.app_itrp_complete(uuid, text, text, text, text, text, text, text, jsonb, jsonb);
create or replace function public.app_itrp_complete(p_request_id uuid, p_cause text, p_cause_kind text, p_cause_kind_note text, p_repair_method text, p_repair_vendor text, p_repair_action text, p_pr_po_no text, p_parts jsonb DEFAULT '[]'::jsonb, p_devices jsonb DEFAULT '[]'::jsonb, p_service_cost numeric DEFAULT NULL::numeric)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor public.employees%rowtype;
  v_req public.itrp_requests%rowtype;
  v_dept_done boolean;
  v_it_done boolean;
  v_cause text := private.itrp_clean(p_cause);
  v_money_error text := private.itrp_money_error(p_service_cost, 'ค่าซ่อมภายนอก/ค่าบริการ');
  v_cause_note text := private.itrp_clean(p_cause_kind_note);
  v_vendor text := private.itrp_clean(p_repair_vendor);
  v_action text := private.itrp_clean(p_repair_action);
  v_pr_po text := private.itrp_clean(p_pr_po_no);
  v_parts jsonb := case when p_parts is null or jsonb_typeof(p_parts) = 'null' then '[]'::jsonb else p_parts end;
  v_devices jsonb := case when p_devices is null or jsonb_typeof(p_devices) = 'null' then '[]'::jsonb else p_devices end;
  c_decimal constant text := '^[0-9]{1,8}(\.[0-9]{1,2})?$';
  v_row jsonb;
  v_i integer;
  v_line integer := 0;
  v_item text;
  v_qty_text text;
  v_price_text text;
  v_note text;
  v_dev_code text;
  v_dev_symptom text;
  v_dev_action text;
  v_dev_remark text;
  v_dev_codes text[] := '{}';
  v_dev_seq integer := 0;
  v_code_error text;
  v_event_id bigint;
  v_report_id uuid;
begin
  perform private.lab_only_block();
  v_actor := private.itrp_actor();
  if not private.itrp_is_it_admin(v_actor.id) then
    raise exception 'เฉพาะผู้ดูแลงาน IT เท่านั้นที่ส่งงานได้' using errcode = 'insufficient_privilege';
  end if;

  select * into v_req from public.itrp_requests w where w.id = p_request_id for update;
  if v_req.id is null or v_req.is_test <> v_actor.is_test then
    raise exception 'ไม่พบใบแจ้งซ่อมนี้' using errcode = 'check_violation';
  end if;
  if v_req.status <> 'in_progress' then
    raise exception '%', case
      when v_req.status in ('pending_dept', 'pending_it_mgr', 'approved')
        then 'ใบแจ้งซ่อมต้องอยู่ในสถานะกำลังดำเนินการ (กดเริ่มทำก่อน) จึงจะส่งงานได้'
      when v_req.status = 'it_closed' then 'IT ส่งงานใบนี้ไปแล้ว'
      else private.itrp_status_message(v_req.status)
    end using errcode = 'check_violation';
  end if;

  select s.dept_done, s.it_done into v_dept_done, v_it_done from private.itrp_event_state(v_req.id) s;
  if not v_dept_done and not v_it_done then
    raise exception 'ส่งงานไม่ได้ ต้องรอผู้จัดการแผนกและผู้อนุมัติขั้น IT อนุมัติครบก่อน' using errcode = 'check_violation';
  elsif not v_dept_done then
    raise exception 'ส่งงานไม่ได้ ต้องรอผู้จัดการแผนกอนุมัติก่อน' using errcode = 'check_violation';
  elsif not v_it_done then
    raise exception 'ส่งงานไม่ได้ ต้องรอผู้อนุมัติขั้น IT อนุมัติก่อน' using errcode = 'check_violation';
  end if;

  -- ตรวจส่วน "สำหรับแผนก IT" ทั้งหมดก่อนแตะข้อมูล (ตารางก็มี CHECK ซ้ำอีกชั้น)
  if v_cause is null then
    raise exception 'กรุณาระบุสาเหตุ' using errcode = 'check_violation';
  end if;
  if char_length(v_cause) > 2000 then
    raise exception 'สาเหตุต้องไม่เกิน 2,000 ตัวอักษร' using errcode = 'check_violation';
  end if;
  if p_cause_kind is null or p_cause_kind not in ('usage', 'part_expired', 'other') then
    raise exception 'กรุณาเลือกสรุปสาเหตุเกิดจาก' using errcode = 'check_violation';
  end if;
  if p_cause_kind = 'other' then
    if v_cause_note is null then
      raise exception 'กรุณาระบุสรุปสาเหตุ (เมื่อเลือก "อื่นๆ")' using errcode = 'check_violation';
    end if;
    if char_length(v_cause_note) > 200 then
      raise exception 'สรุปสาเหตุ (อื่นๆ) ต้องไม่เกิน 200 ตัวอักษร' using errcode = 'check_violation';
    end if;
  else
    v_cause_note := null;
  end if;
  if p_repair_method is null or p_repair_method not in ('internal', 'external_onsite', 'sent_out') then
    raise exception 'กรุณาเลือกการตรวจซ่อม' using errcode = 'check_violation';
  end if;
  if p_repair_method = 'sent_out' and v_vendor is null then
    raise exception 'กรุณาระบุสถานที่ที่ส่งซ่อม' using errcode = 'check_violation';
  end if;
  if v_vendor is not null and char_length(v_vendor) > 200 then
    raise exception 'ชื่อผู้ซ่อม/สถานที่ส่งซ่อมต้องไม่เกิน 200 ตัวอักษร' using errcode = 'check_violation';
  end if;
  if p_repair_method = 'internal' then
    -- ซ่อมภายในไม่มีผู้ซ่อมภายนอก ล้างทิ้งกันข้อมูลตกค้าง
    v_vendor := null;
  end if;
  if v_action is null then
    raise exception 'กรุณาระบุการซ่อม-แก้ไขที่เกิดขึ้น' using errcode = 'check_violation';
  end if;
  if char_length(v_action) > 2000 then
    raise exception 'การซ่อม-แก้ไขที่เกิดขึ้นต้องไม่เกิน 2,000 ตัวอักษร' using errcode = 'check_violation';
  end if;
  if v_pr_po is not null and char_length(v_pr_po) > 100 then
    raise exception 'เลขที่ PR./PO. ต้องไม่เกิน 100 ตัวอักษร' using errcode = 'check_violation';
  end if;
  if v_money_error is not null then
    raise exception '%', v_money_error using errcode = 'check_violation';
  end if;
  if jsonb_typeof(v_parts) <> 'array' then
    raise exception 'รายการอะไหล่/วัสดุที่ใช้ต้องเป็นรายการ' using errcode = 'check_violation';
  end if;
  if jsonb_array_length(v_parts) > 10 then
    raise exception 'รายการอะไหล่/วัสดุที่ใช้ต้องไม่เกิน 10 แถว' using errcode = 'check_violation';
  end if;
  -- ตรวจทุกแถวก่อนบันทึก (แถวที่ว่างทุกช่องข้าม · ตัวเลขรับเฉพาะเลขจำนวนเต็ม/ทศนิยมไม่เกิน 2 ตำแหน่ง ไม่ติดลบ ไม่เกิน 8 หลักก่อนจุด)
  for v_i in 0 .. jsonb_array_length(v_parts) - 1 loop
    v_row := v_parts -> v_i;
    if jsonb_typeof(v_row) <> 'object' then
      raise exception 'แถวที่ % ของรายการอะไหล่/วัสดุไม่ถูกต้อง', v_i + 1 using errcode = 'check_violation';
    end if;
    v_item := private.itrp_clean(v_row ->> 'item_name');
    v_qty_text := private.itrp_clean(v_row ->> 'quantity');
    v_price_text := private.itrp_clean(v_row ->> 'price');
    v_note := private.itrp_clean(v_row ->> 'note');
    continue when v_item is null and v_qty_text is null and v_price_text is null and v_note is null;
    if v_item is null then
      raise exception 'แถวที่ %: กรุณาระบุรายการอะไหล่/วัสดุ', v_i + 1 using errcode = 'check_violation';
    end if;
    if char_length(v_item) > 200 then
      raise exception 'แถวที่ %: ชื่อรายการต้องไม่เกิน 200 ตัวอักษร', v_i + 1 using errcode = 'check_violation';
    end if;
    if v_qty_text is null then
      raise exception 'แถวที่ %: กรุณาระบุจำนวน', v_i + 1 using errcode = 'check_violation';
    end if;
    -- ตรวจรูปแบบก่อนแล้วค่อยแปลงเป็นตัวเลข (แยก if กัน cast ของข้อความผิดรูปแบบทำให้ error ที่ไม่ใช่ภาษาไทย)
    if v_qty_text !~ c_decimal then
      raise exception 'แถวที่ %: จำนวนต้องเป็นตัวเลขมากกว่า 0 (ทศนิยมไม่เกิน 2 ตำแหน่ง)', v_i + 1 using errcode = 'check_violation';
    end if;
    if v_qty_text::numeric <= 0 then
      raise exception 'แถวที่ %: จำนวนต้องเป็นตัวเลขมากกว่า 0 (ทศนิยมไม่เกิน 2 ตำแหน่ง)', v_i + 1 using errcode = 'check_violation';
    end if;
    if v_price_text is not null and v_price_text !~ c_decimal then
      raise exception 'แถวที่ %: ราคาต้องเป็นตัวเลขไม่ติดลบ (ทศนิยมไม่เกิน 2 ตำแหน่ง)', v_i + 1 using errcode = 'check_violation';
    end if;
    if v_note is not null and char_length(v_note) > 200 then
      raise exception 'แถวที่ %: หมายเหตุต้องไม่เกิน 200 ตัวอักษร', v_i + 1 using errcode = 'check_violation';
    end if;
  end loop;

  -- เครื่อง/อุปกรณ์ที่ซ่อม (ใหม่): ตรวจทุกแถวก่อนบันทึก · แถวที่ว่างทุกช่องข้าม · รหัสเครื่องซ้ำกันในรอบเดียวกันไม่ได้
  if jsonb_typeof(v_devices) <> 'array' then
    raise exception 'รายการเครื่อง/อุปกรณ์ที่ซ่อมต้องเป็นรายการ' using errcode = 'check_violation';
  end if;
  if jsonb_array_length(v_devices) > 10 then
    raise exception 'เครื่อง/อุปกรณ์ที่ซ่อมต้องไม่เกิน 10 รายการ' using errcode = 'check_violation';
  end if;
  for v_i in 0 .. jsonb_array_length(v_devices) - 1 loop
    v_row := v_devices -> v_i;
    if jsonb_typeof(v_row) <> 'object' then
      raise exception 'แถวที่ % ของรายการเครื่อง/อุปกรณ์ไม่ถูกต้อง', v_i + 1 using errcode = 'check_violation';
    end if;
    v_dev_code := private.itrp_norm_code(v_row ->> 'device_code');
    v_dev_symptom := private.itrp_clean(v_row ->> 'symptom_note');
    v_dev_action := private.itrp_clean(v_row ->> 'action_note');
    v_dev_remark := private.itrp_clean(v_row ->> 'remark');
    continue when v_dev_code is null and v_dev_symptom is null and v_dev_action is null and v_dev_remark is null;
    v_code_error := private.itrp_code_error(v_dev_code);
    if v_code_error is not null then
      raise exception 'แถวที่ %: %', v_i + 1, v_code_error using errcode = 'check_violation';
    end if;
    if v_dev_code = any (v_dev_codes) then
      raise exception 'แถวที่ %: รหัสเครื่อง % ซ้ำกับแถวก่อนหน้า (ใส่รหัสเดียวกันสองครั้งในการส่งงานเดียวกันไม่ได้)', v_i + 1, v_dev_code using errcode = 'check_violation';
    end if;
    v_dev_codes := v_dev_codes || v_dev_code;
    if v_dev_symptom is not null and char_length(v_dev_symptom) > 2000 then
      raise exception 'แถวที่ %: อาการของเครื่องต้องไม่เกิน 2,000 ตัวอักษร', v_i + 1 using errcode = 'check_violation';
    end if;
    if v_dev_action is not null and char_length(v_dev_action) > 2000 then
      raise exception 'แถวที่ %: การแก้ไขของเครื่องต้องไม่เกิน 2,000 ตัวอักษร', v_i + 1 using errcode = 'check_violation';
    end if;
    if v_dev_remark is not null and char_length(v_dev_remark) > 500 then
      raise exception 'แถวที่ %: ข้อเสนอแนะต้องไม่เกิน 500 ตัวอักษร', v_i + 1 using errcode = 'check_violation';
    end if;
  end loop;

  update public.itrp_requests set status = 'it_closed' where id = v_req.id;
  insert into public.itrp_events (is_test, request_id, actor_id, action)
  values (v_req.is_test, v_req.id, v_actor.id, 'completed')
  returning id into v_event_id;

  insert into public.itrp_repair_reports (
    is_test, request_id, completed_event_id, cause, cause_kind, cause_kind_note,
    repair_method, repair_vendor, repair_action, pr_po_no, service_cost, created_by)
  values (
    v_req.is_test, v_req.id, v_event_id, v_cause, p_cause_kind, v_cause_note,
    p_repair_method, v_vendor, v_action, v_pr_po, p_service_cost, v_actor.id)
  returning id into v_report_id;

  for v_i in 0 .. jsonb_array_length(v_parts) - 1 loop
    v_row := v_parts -> v_i;
    v_item := private.itrp_clean(v_row ->> 'item_name');
    v_qty_text := private.itrp_clean(v_row ->> 'quantity');
    v_price_text := private.itrp_clean(v_row ->> 'price');
    v_note := private.itrp_clean(v_row ->> 'note');
    continue when v_item is null and v_qty_text is null and v_price_text is null and v_note is null;
    v_line := v_line + 1;
    insert into public.itrp_repair_parts (is_test, report_id, line_no, item_name, quantity, price, note)
    values (v_req.is_test, v_report_id, v_line, v_item, v_qty_text::numeric, v_price_text::numeric, v_note);
  end loop;

  for v_i in 0 .. jsonb_array_length(v_devices) - 1 loop
    v_row := v_devices -> v_i;
    v_dev_code := private.itrp_norm_code(v_row ->> 'device_code');
    v_dev_symptom := private.itrp_clean(v_row ->> 'symptom_note');
    v_dev_action := private.itrp_clean(v_row ->> 'action_note');
    v_dev_remark := private.itrp_clean(v_row ->> 'remark');
    continue when v_dev_code is null and v_dev_symptom is null and v_dev_action is null and v_dev_remark is null;
    v_dev_seq := v_dev_seq + 1;
    insert into public.itrp_report_devices (is_test, report_id, seq, device_code, symptom_note, action_note, remark)
    values (v_req.is_test, v_report_id, v_dev_seq, v_dev_code, v_dev_symptom, v_dev_action, v_dev_remark);
  end loop;

  return v_report_id;
end;
$$;

-- 3.4 app_itrp_history_add: เพิ่ม p_cost numeric default null ท้ายสุด (ค่าใช้จ่าย บาท) · drop ฉบับ 8 พารามิเตอร์ก่อน (เหตุผลเดียวกับข้างบน)
drop function public.app_itrp_history_add(text, text, date, text, text, date, text, text);
create or replace function public.app_itrp_history_add(p_device_code text, p_doc_no text, p_reported_on date, p_symptom text, p_action text, p_finished_on date, p_remark text, p_reporter_name text, p_cost numeric DEFAULT NULL::numeric)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor public.employees%rowtype;
  v_code text := private.itrp_norm_code(p_device_code);
  v_code_error text;
  v_doc text := nullif(private.itrp_clean(p_doc_no), '-');
  v_symptom text := private.itrp_clean(p_symptom);
  v_action text := private.itrp_clean(p_action);
  v_remark text := private.itrp_clean(p_remark);
  v_reporter text := private.itrp_clean(p_reporter_name);
  v_money_error text := private.itrp_money_error(p_cost, 'ค่าใช้จ่าย');
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_id bigint;
begin
  perform private.lab_only_block();
  v_actor := private.itrp_actor();
  if not private.itrp_is_it_admin(v_actor.id) then
    raise exception 'เฉพาะผู้ดูแลงาน IT เท่านั้นที่ลงประวัติการซ่อมย้อนหลังได้' using errcode = 'insufficient_privilege';
  end if;
  v_code_error := private.itrp_code_error(v_code);
  if v_code_error is not null then
    raise exception '%', v_code_error using errcode = 'check_violation';
  end if;
  if p_reported_on is null then
    raise exception 'กรุณาระบุวันที่แจ้งซ่อม' using errcode = 'check_violation';
  end if;
  if p_reported_on < date '1990-01-01' or p_reported_on > v_today then
    raise exception 'วันที่แจ้งซ่อมไม่ถูกต้อง (ต้องไม่เป็นวันในอนาคต)' using errcode = 'check_violation';
  end if;
  if p_finished_on is not null and (p_finished_on < p_reported_on or p_finished_on > v_today) then
    raise exception 'วันที่ซ่อมเสร็จต้องไม่ก่อนวันที่แจ้งและไม่เป็นวันในอนาคต' using errcode = 'check_violation';
  end if;
  if v_symptom is null and v_action is null then
    raise exception 'กรุณาระบุอาการเสียหรือการแก้ไขอย่างน้อยหนึ่งอย่าง' using errcode = 'check_violation';
  end if;
  if char_length(coalesce(v_doc, '')) > 50 then
    raise exception 'เลขที่ใบแจ้งซ่อมต้องไม่เกิน 50 ตัวอักษร' using errcode = 'check_violation';
  end if;
  if char_length(coalesce(v_symptom, '')) > 2000 then
    raise exception 'อาการเสียต้องไม่เกิน 2,000 ตัวอักษร' using errcode = 'check_violation';
  end if;
  if char_length(coalesce(v_action, '')) > 2000 then
    raise exception 'การแก้ไขต้องไม่เกิน 2,000 ตัวอักษร' using errcode = 'check_violation';
  end if;
  if char_length(coalesce(v_remark, '')) > 500 then
    raise exception 'ข้อเสนอแนะต้องไม่เกิน 500 ตัวอักษร' using errcode = 'check_violation';
  end if;
  if char_length(coalesce(v_reporter, '')) > 200 then
    raise exception 'ชื่อผู้แจ้งต้องไม่เกิน 200 ตัวอักษร' using errcode = 'check_violation';
  end if;
  if v_money_error is not null then
    raise exception '%', v_money_error using errcode = 'check_violation';
  end if;
  if v_doc is not null and exists (
       select 1 from public.itrp_history_entries e
       where e.is_test = v_actor.is_test and e.device_code = v_code and e.doc_no = v_doc and e.voided_at is null) then
    raise exception 'มีประวัติของเครื่อง % เลขที่ใบ % อยู่แล้ว', v_code, v_doc using errcode = 'check_violation';
  end if;

  insert into public.itrp_history_entries (
    is_test, source, doc_no, device_code, reported_on, symptom, action, finished_on, remark, reporter_name, cost, created_by)
  values (
    v_actor.is_test, 'manual', v_doc, v_code, p_reported_on, v_symptom, v_action, p_finished_on, v_remark, v_reporter, p_cost, v_actor.id)
  returning id into v_id;
  return v_id;
end;
$$;

-- 3.5 app_itrp_history_update: เพิ่ม p_cost numeric default null และ p_clear_cost boolean default false ท้ายสุด · drop ฉบับ 9 พารามิเตอร์ก่อน
--   ความหมาย: p_cost = null และ p_clear_cost = false → คงค่าใช้จ่ายเดิม (หน้าเว็บเก่าที่ไม่ส่งช่องนี้ไม่ล้างค่า) · p_cost ระบุค่า → ตั้งเป็นค่านั้น · p_clear_cost = true (p_cost ต้องเป็น null) → ล้างเป็นว่าง
drop function public.app_itrp_history_update(bigint, text, text, date, text, text, date, text, text);
create or replace function public.app_itrp_history_update(p_entry_id bigint, p_device_code text, p_doc_no text, p_reported_on date, p_symptom text, p_action text, p_finished_on date, p_remark text, p_reporter_name text, p_cost numeric DEFAULT NULL::numeric, p_clear_cost boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor public.employees%rowtype;
  v_entry public.itrp_history_entries%rowtype;
  v_code text := private.itrp_norm_code(p_device_code);
  v_code_error text;
  v_doc text := nullif(private.itrp_clean(p_doc_no), '-');
  v_symptom text := private.itrp_clean(p_symptom);
  v_action text := private.itrp_clean(p_action);
  v_remark text := private.itrp_clean(p_remark);
  v_reporter text := private.itrp_clean(p_reporter_name);
  v_money_error text := private.itrp_money_error(p_cost, 'ค่าใช้จ่าย');
  v_cost numeric;
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
begin
  perform private.lab_only_block();
  v_actor := private.itrp_actor();
  if not private.itrp_is_it_admin(v_actor.id) then
    raise exception 'เฉพาะผู้ดูแลงาน IT เท่านั้นที่แก้ประวัติการซ่อมได้' using errcode = 'insufficient_privilege';
  end if;
  select * into v_entry from public.itrp_history_entries e where e.id = p_entry_id for update;
  if v_entry.id is null or v_entry.is_test <> v_actor.is_test then
    raise exception 'ไม่พบรายการประวัติการซ่อมนี้' using errcode = 'check_violation';
  end if;
  if v_entry.voided_at is not null then
    raise exception 'รายการนี้ถูกยกเลิกแล้ว แก้ไขไม่ได้' using errcode = 'check_violation';
  end if;
  v_code_error := private.itrp_code_error(v_code);
  if v_code_error is not null then
    raise exception '%', v_code_error using errcode = 'check_violation';
  end if;
  if p_reported_on is null then
    raise exception 'กรุณาระบุวันที่แจ้งซ่อม' using errcode = 'check_violation';
  end if;
  if p_reported_on < date '1990-01-01' or p_reported_on > v_today then
    raise exception 'วันที่แจ้งซ่อมไม่ถูกต้อง (ต้องไม่เป็นวันในอนาคต)' using errcode = 'check_violation';
  end if;
  if p_finished_on is not null and (p_finished_on < p_reported_on or p_finished_on > v_today) then
    raise exception 'วันที่ซ่อมเสร็จต้องไม่ก่อนวันที่แจ้งและไม่เป็นวันในอนาคต' using errcode = 'check_violation';
  end if;
  if v_symptom is null and v_action is null then
    raise exception 'กรุณาระบุอาการเสียหรือการแก้ไขอย่างน้อยหนึ่งอย่าง' using errcode = 'check_violation';
  end if;
  if char_length(coalesce(v_doc, '')) > 50 then
    raise exception 'เลขที่ใบแจ้งซ่อมต้องไม่เกิน 50 ตัวอักษร' using errcode = 'check_violation';
  end if;
  if char_length(coalesce(v_symptom, '')) > 2000 then
    raise exception 'อาการเสียต้องไม่เกิน 2,000 ตัวอักษร' using errcode = 'check_violation';
  end if;
  if char_length(coalesce(v_action, '')) > 2000 then
    raise exception 'การแก้ไขต้องไม่เกิน 2,000 ตัวอักษร' using errcode = 'check_violation';
  end if;
  if char_length(coalesce(v_remark, '')) > 500 then
    raise exception 'ข้อเสนอแนะต้องไม่เกิน 500 ตัวอักษร' using errcode = 'check_violation';
  end if;
  if char_length(coalesce(v_reporter, '')) > 200 then
    raise exception 'ชื่อผู้แจ้งต้องไม่เกิน 200 ตัวอักษร' using errcode = 'check_violation';
  end if;
  if v_money_error is not null then
    raise exception '%', v_money_error using errcode = 'check_violation';
  end if;
  if coalesce(p_clear_cost, false) and p_cost is not null then
    raise exception 'ล้างค่าใช้จ่ายและระบุค่าใหม่พร้อมกันไม่ได้' using errcode = 'check_violation';
  end if;
  v_cost := case when coalesce(p_clear_cost, false) then null when p_cost is not null then p_cost else v_entry.cost end;
  if (v_code, v_doc, p_reported_on, v_symptom, v_action, p_finished_on, v_remark, v_reporter, v_cost)
     is not distinct from
     (v_entry.device_code, v_entry.doc_no, v_entry.reported_on, v_entry.symptom, v_entry.action, v_entry.finished_on, v_entry.remark, v_entry.reporter_name, v_entry.cost) then
    raise exception 'ไม่มีการเปลี่ยนแปลงจากรายการเดิม' using errcode = 'check_violation';
  end if;
  if v_doc is not null and exists (
       select 1 from public.itrp_history_entries e
       where e.is_test = v_actor.is_test and e.id <> v_entry.id and e.device_code = v_code and e.doc_no = v_doc and e.voided_at is null) then
    raise exception 'มีประวัติของเครื่อง % เลขที่ใบ % อยู่แล้ว', v_code, v_doc using errcode = 'check_violation';
  end if;

  -- ฉบับก่อนแก้ถูกเก็บลง revisions โดย trigger itrp_history_entries_guard
  update public.itrp_history_entries
  set device_code = v_code, doc_no = v_doc, reported_on = p_reported_on, symptom = v_symptom, action = v_action,
      finished_on = p_finished_on, remark = v_remark, reporter_name = v_reporter, cost = v_cost,
      updated_by = v_actor.id, updated_at = now()
  where id = v_entry.id;
  return jsonb_build_object(
    'id', v_entry.id,
    'revision_count', (select count(*)::integer from public.itrp_history_entry_revisions r where r.entry_id = v_entry.id));
end;
$$;

-- 3.6 app_itrp_history_get: entry เพิ่มคีย์ cost (revisions[].snapshot มี cost ของฉบับก่อนแก้อยู่แล้วเพราะเป็น to_jsonb ของทั้งแถว)
create or replace function public.app_itrp_history_get(p_entry_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor public.employees%rowtype;
  v_entry public.itrp_history_entries%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itrp_actor();
  if not (private.itrp_is_it_admin(v_actor.id) or private.itrp_is_it_approver(v_actor.id) or private.itrp_is_it_viewer(v_actor.id)) then
    raise exception 'เฉพาะผู้ดูแลงาน IT และผู้อนุมัติขั้น IT เท่านั้นที่ดูประวัติการซ่อมเครื่องได้' using errcode = 'insufficient_privilege';
  end if;
  select * into v_entry from public.itrp_history_entries e where e.id = p_entry_id;
  if v_entry.id is null or v_entry.is_test <> v_actor.is_test then
    raise exception 'ไม่พบรายการประวัติการซ่อมนี้' using errcode = 'check_violation';
  end if;
  return jsonb_build_object(
    'entry', jsonb_build_object(
      'id', v_entry.id, 'source', v_entry.source, 'doc_no', v_entry.doc_no, 'device_code', v_entry.device_code,
      'reported_on', v_entry.reported_on, 'symptom', v_entry.symptom, 'action', v_entry.action,
      'finished_on', v_entry.finished_on, 'remark', v_entry.remark, 'reporter_name', v_entry.reporter_name, 'cost', v_entry.cost,
      'created_at', v_entry.created_at,
      'created_by_employee_no', (select e.employee_no from public.employees e where e.id = v_entry.created_by),
      'created_by_full_name', (select e.first_name || ' ' || e.last_name from public.employees e where e.id = v_entry.created_by),
      'updated_at', v_entry.updated_at,
      'updated_by_full_name', (select e.first_name || ' ' || e.last_name from public.employees e where e.id = v_entry.updated_by),
      'voided_at', v_entry.voided_at, 'void_reason', v_entry.void_reason,
      'voided_by_full_name', (select e.first_name || ' ' || e.last_name from public.employees e where e.id = v_entry.voided_by)),
    'revisions', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'revision_no', r.revision_no, 'change_kind', r.change_kind, 'snapshot', r.snapshot,
               'changed_by_employee_no', a.employee_no, 'changed_by_full_name', a.first_name || ' ' || a.last_name,
               'reason', r.reason, 'created_at', r.created_at
             ) order by r.revision_no), '[]'::jsonb)
      from public.itrp_history_entry_revisions r
      join public.employees a on a.id = r.changed_by
      where r.entry_id = v_entry.id)
  );
end;
$$;

-- 3.7 app_itrp_device_history: แถวประวัติเพิ่ม cost (ใบ = ต้นทุนรวมของงานทุกรอบ · ประวัติเดิม = cost ของรายการ หรือ null) และ cost_devices (ใบ = จำนวนเครื่องในบันทึกรอบล่าสุดที่ต้นทุนนี้ใช้ร่วมกัน ขั้นต่ำ 1 · ประวัติเดิม = 1)
create or replace function public.app_itrp_device_history(p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor public.employees%rowtype;
  v_code text := private.itrp_norm_code(p_code);
  v_code_error text;
begin
  perform private.lab_only_block();
  v_actor := private.itrp_actor();
  if not (private.itrp_is_it_admin(v_actor.id) or private.itrp_is_it_approver(v_actor.id) or private.itrp_is_it_viewer(v_actor.id)) then
    raise exception 'เฉพาะผู้ดูแลงาน IT และผู้อนุมัติขั้น IT เท่านั้นที่ดูประวัติการซ่อมเครื่องได้' using errcode = 'insufficient_privilege';
  end if;
  v_code_error := private.itrp_code_error(v_code);
  if v_code_error is not null then
    raise exception '%', v_code_error using errcode = 'check_violation';
  end if;

  return jsonb_build_object(
    'code', v_code,
    'is_test', v_actor.is_test,
    'device', (
      select jsonb_build_object(
               'id', d.id, 'code', d.code, 'kind', d.kind, 'user_name', d.user_name, 'division', d.division,
               'cpu_name', d.cpu_name, 'cpu_model', d.cpu_model, 'started_on', d.started_on,
               'asset_no', d.asset_no, 'status', d.status, 'note', d.note)
      from public.itrp_devices d where d.is_test = v_actor.is_test and d.code = v_code),
    'rows', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'source', h.h_source, 'entry_id', h.h_entry_id, 'request_id', h.h_request_id, 'request_status', h.h_request_status,
               'doc_no', h.h_doc_no, 'reported_on', h.h_reported_on, 'symptom', h.h_symptom, 'action', h.h_action,
               'finished_on', h.h_finished_on, 'remark', h.h_remark, 'reporter_name', h.h_reporter_name,
               'revision_count', h.h_revision_count, 'updated_at', h.h_updated_at,
               'cost', case when h.h_request_id is not null then private.itrp_request_cost(h.h_request_id)
                            else (select e.cost from public.itrp_history_entries e where e.id = h.h_entry_id) end,
               'cost_devices', case when h.h_request_id is not null then (
                                 select greatest(count(*), 1)::integer from public.itrp_report_devices rd
                                 where rd.report_id = (select r.id from public.itrp_repair_reports r
                                                       where r.request_id = h.h_request_id order by r.completed_event_id desc limit 1))
                               else 1 end
             ) order by coalesce(h.h_reported_on, h.h_finished_on) nulls last, h.h_doc_no nulls last, h.h_entry_id nulls last, h.h_request_id), '[]'::jsonb)
      from private.itrp_history_rows(v_actor.is_test, v_code) h)
  );
end;
$$;

-- 3.8 my_role ของทั้งสองโมดูล: เพิ่มคีย์ can_view_dashboard (คีย์เดิมไม่เปลี่ยน)
create or replace function public.app_itwo_my_role()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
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
    'can_view_all', private.itwo_is_staff(v_actor.id),
    -- ดูแดชบอร์ดสรุป (อ่านอย่างเดียว) = ทีม IT (มีแถวใน itwo_staff) หรือผู้จัดการทั่วไป · ไม่รวม admin ทั่วไป
    'can_view_dashboard', private.office_is_dashboard_viewer(v_actor.id)
  );
end;
$$;

create or replace function public.app_itrp_my_role()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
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
    'can_view_all', private.itrp_is_staff(v_actor.id),
    -- ดูแดชบอร์ดสรุป (อ่านอย่างเดียว) = ทีม IT (มีแถวใน itwo_staff) หรือผู้จัดการทั่วไป · ไม่รวม admin ทั่วไป
    'can_view_dashboard', private.office_is_dashboard_viewer(v_actor.id)
  );
end;
$$;

-- 4. แดชบอร์ดใบสั่งงาน IT ------------------------------------------------------------------
-- app_itwo_dashboard(p_from, p_to, p_bucket) → jsonb (รูปเต็มใน docs/office-dashboards-contract.md) · อ่านอย่างเดียว · ทีม IT + ผู้จัดการทั่วไป
--   ใบ "อยู่ในช่วง" = สร้างใบ (วันที่ไทย) ในช่วง: totals / by_type / by_department / series.created ใช้กลุ่มนี้ (สถานะ = สถานะปัจจุบัน)
--   "ส่งงาน" (delivered) = event completed ครั้งแรกของใบตกในช่วง (ไม่สนว่าสร้างเมื่อไร) · "จบงาน" (received) = event received ตกในช่วง
--   performance = ใบที่ส่งงานครั้งแรกในช่วง: เวลาทำงานสุทธิ (private.itwo_work_minutes เดิม รวมทุกรอบแก้ไข หักช่วงรอผู้แจ้งตอบ) เฉลี่ย/มัธยฐาน (นาที)
--     ตรงเวลา = วันที่ส่งงานครั้งแรก (ไทย) ≤ needed_date · เกิน = หลัง needed_date
--   rework / questions = event rework_requested / info_requested / info_provided ที่ตกในช่วง (นับเหตุการณ์ และจำนวนใบที่เกี่ยวข้อง)
create or replace function public.app_itwo_dashboard(p_from date, p_to date, p_bucket text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
    delivered as materialized (
      select w.id, w.needed_date, fd.on_date, private.itwo_work_minutes(w.id) as work_minutes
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
          'late', count(*) filter (where on_date > needed_date))
        from delivered),
      'rework', jsonb_build_object(
        'rounds', (select count(*) from ev_in where action = 'rework_requested'),
        'orders', (select count(distinct work_order_id) from ev_in where action = 'rework_requested')),
      'questions', jsonb_build_object(
        'asked', (select count(*) from ev_in where action = 'info_requested'),
        'answered', (select count(*) from ev_in where action = 'info_provided'),
        'orders', (select count(distinct work_order_id) from ev_in where action = 'info_requested'))
    )
  );
  return v_result;
end;
$$;



-- 7. แก้ค่าซ่อมภายนอก/ค่าบริการหลังส่งงาน (เก็บรอยแก้) --------------------------------------------------------
-- app_itrp_set_service_cost(p_report_id, p_cost, p_reason) → jsonb { revision_id, report: <private.itrp_report_json ฉบับใหม่> }
--   สิทธิ์ = ผู้ดูแลงาน IT (itrp_is_it_admin) เท่านั้น เหมือนสิทธิ์ส่งงาน · โหมดทดสอบเห็น/แก้เฉพาะรายงานทดสอบ
--   รายงานต้องเป็นของใบที่ส่งงานแล้ว (มีแถวรายงาน) และใบไม่ถูกยกเลิก/ไม่อนุมัติ · p_cost = null → ล้างค่าบริการ (ไม่มี)
--   เหตุผลบังคับ (≤ 500) · ค่าใหม่เท่าค่าปัจจุบัน → error · เขียนลง itrp_report_cost_revisions (ไม่แตะ itrp_repair_reports ที่เพิ่มได้อย่างเดียว)
create or replace function public.app_itrp_set_service_cost(p_report_id uuid, p_cost numeric, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_report public.itrp_repair_reports%rowtype;
  v_status text;
  v_reason text := private.itrp_clean(p_reason);
  v_money_error text := private.itrp_money_error(p_cost, 'ค่าซ่อมภายนอก/ค่าบริการ');
  v_old numeric;
  v_revision_id bigint;
begin
  perform private.lab_only_block();
  v_actor := private.itrp_actor();
  if not private.itrp_is_it_admin(v_actor.id) then
    raise exception 'เฉพาะผู้ดูแลงาน IT เท่านั้นที่แก้ค่าบริการได้' using errcode = 'insufficient_privilege';
  end if;

  -- ล็อกแถวรายงานกันแก้ซ้อนกัน (ไม่ใช่การ UPDATE จึงไม่ชน trigger เพิ่มได้อย่างเดียว)
  select * into v_report from public.itrp_repair_reports r where r.id = p_report_id for update;
  if v_report.id is null or v_report.is_test <> v_actor.is_test then
    raise exception 'ไม่พบบันทึกการส่งงานนี้' using errcode = 'check_violation';
  end if;
  select q.status into v_status from public.itrp_requests q where q.id = v_report.request_id;
  if v_status in ('cancelled', 'rejected') then
    raise exception 'ใบนี้ถูกยกเลิกหรือไม่อนุมัติแล้ว แก้ค่าบริการไม่ได้' using errcode = 'check_violation';
  end if;
  if v_money_error is not null then
    raise exception '%', v_money_error using errcode = 'check_violation';
  end if;
  if v_reason is null then
    raise exception 'กรุณาระบุเหตุผลที่แก้ค่าบริการ' using errcode = 'check_violation';
  end if;
  if char_length(v_reason) > 500 or v_reason ~ '[[:cntrl:]]' then
    raise exception 'เหตุผลต้องไม่เกิน 500 ตัวอักษรและห้ามมีอักขระควบคุม' using errcode = 'check_violation';
  end if;

  v_old := private.itrp_report_service_cost(v_report.id);
  if v_old is not distinct from p_cost then
    raise exception 'ค่าบริการเท่าเดิม ไม่มีการเปลี่ยนแปลง' using errcode = 'check_violation';
  end if;

  insert into public.itrp_report_cost_revisions (is_test, report_id, request_id, old_cost, new_cost, reason, created_by)
  values (v_report.is_test, v_report.id, v_report.request_id, v_old, p_cost, v_reason, v_actor.id)
  returning id into v_revision_id;

  return jsonb_build_object('revision_id', v_revision_id, 'report', private.itrp_report_json(v_report.id));
end;
$$;

-- 5. แดชบอร์ดใบแจ้งซ่อม ---------------------------------------------------------------------
-- app_itrp_dashboard(p_from, p_to, p_bucket, p_device_code default null) → jsonb (รูปเต็มใน docs/office-dashboards-contract.md) · อ่านอย่างเดียว · ทีม IT + ผู้จัดการทั่วไป
--   requests = ใบแจ้งซ่อมที่สร้างในช่วง (สถานะปัจจุบัน แยกประเภทคำขอ/เป้าหมาย/แผนก) · กรองอุปกรณ์: ใบที่ผูกกับรหัสนั้นทางใดทางหนึ่ง
--     (asset_code / host_code / อุปกรณ์ที่ผู้แจ้งเลือก / เครื่องในบันทึกการซ่อมรอบใดก็ได้)
--   repairs = "ครั้งซ่อม" ที่ตกในช่วง (ใบที่ส่งงานครั้งแรก + ประวัติ import/manual) แยกแหล่ง · กรองอุปกรณ์ = ตามแท็บประวัติการซ่อมของเครื่องนั้นเป๊ะ
--   cost = ต้นทุนที่ตกในช่วง: อะไหล่ + ค่าซ่อมภายนอก/บริการ (ใบ) และ cost (ประวัติเดิม) · top_devices = เครื่องที่ซ่อมบ่อยสุด 10 อันดับ (จำนวนครั้ง + ต้นทุนที่แบ่งเท่ากันต่อเครื่อง)
--   device = ข้อมูลเครื่องจากทะเบียน itas (ไม่คืน secrets/attrs) เมื่อระบุ p_device_code · lifetime = สรุปตลอดอายุของเครื่องนั้น (ไม่ผูกช่วงวันที่)
create or replace function public.app_itrp_dashboard(p_from date, p_to date, p_bucket text, p_device_code text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_test boolean;
  v_code text := private.itrp_norm_code(p_device_code);
  v_code_error text;
  v_device jsonb;
  v_result jsonb;
begin
  perform private.lab_only_block();
  v_actor := private.itrp_actor();
  if not private.office_is_dashboard_viewer(v_actor.id) then
    raise exception 'เฉพาะทีม IT และผู้จัดการทั่วไปเท่านั้นที่ดูแดชบอร์ดสรุปได้' using errcode = 'insufficient_privilege';
  end if;
  perform private.office_dashboard_check_range(p_from, p_to, p_bucket);
  if v_code is not null then
    v_code_error := private.itrp_code_error(v_code);
    if v_code_error is not null then
      raise exception '%', v_code_error using errcode = 'check_violation';
    end if;
  end if;
  v_test := v_actor.is_test;

  -- ข้อมูลเครื่อง (ทะเบียนเต็ม itas + ทะเบียนอย่างย่อ itrp_devices) · ไม่คืนช่องลับ (secrets) หรือ attrs
  if v_code is not null then
    v_device := jsonb_build_object(
      'code', v_code,
      'itas', (
        select jsonb_build_object(
                 'type_code', a.type_code, 'type_name', t.name, 'name', a.name, 'model', a.model, 'vendor', a.vendor,
                 'purchase_date', a.purchase_date, 'price', a.price, 'status', a.status, 'place', a.place)
        from public.itas_assets a
        left join public.itas_types t on t.is_test = a.is_test and t.code = a.type_code
        where a.is_test = v_test and (a.device_code = v_code or a.reg_no = v_code)
        order by (a.device_code = v_code) desc, a.id
        limit 1),
      'register', (
        select jsonb_build_object(
                 'kind', d.kind, 'user_name', d.user_name, 'division', d.division, 'cpu_name', d.cpu_name,
                 'started_on', d.started_on, 'status', d.status)
        from public.itrp_devices d where d.is_test = v_test and d.code = v_code));
  end if;

  v_result := (
    with
    -- เครื่องของแต่ละครั้งซ่อม ตามแท็บประวัติ (1 แถวต่อ ครั้งซ่อม × เครื่อง) n = จำนวนเครื่องของครั้งซ่อมนั้น
    devrows as materialized (
      select k.key, k.device_code, count(*) over (partition by k.key) as n
      from (
        select distinct
               case when h.h_request_id is not null then 'r:' || h.h_request_id::text else 'h:' || h.h_entry_id::text end as key,
               h.h_device_code as device_code
        from private.itrp_history_rows(v_test, null) h
      ) k
    ),
    allrep as materialized (select * from private.itrp_dash_repairs(v_test)),
    allcost as materialized (select * from private.itrp_dash_costs(v_test)),
    -- ครั้งซ่อมในขอบเขตที่เลือก · w = น้ำหนักต้นทุน (1 = ทั้งหมด · กรองอุปกรณ์ = 1/จำนวนเครื่องของงาน)
    rep as materialized (
      select a.*, 1::numeric as w from allrep a where v_code is null
      union all
      select a.*, 1::numeric / d.n
      from allrep a join devrows d on d.key = a.r_key
      where v_code is not null and d.device_code = v_code
    ),
    rep_in as (select * from rep where r_done_on between p_from and p_to),
    cost_in as (
      select c.c_on, c.c_parts * rep.w as parts, c.c_service * rep.w as service, c.c_history * rep.w as history
      from allcost c join rep on rep.r_key = c.c_key
      where c.c_on between p_from and p_to
    ),
    rq_in as (
      select q.*
      from (
        select rq.id, rq.status, rq.is_urgent, rq.request_kind, rq.repair_target, rq.department_id, rq.asset_code, rq.host_code,
               (rq.created_at at time zone 'Asia/Bangkok')::date as created_on
        from public.itrp_requests rq
        where rq.is_test = v_test
      ) q
      where q.created_on between p_from and p_to
        and (v_code is null
             or upper(btrim(q.asset_code)) = v_code
             or q.host_code = v_code
             or exists (select 1 from public.itrp_request_devices d where d.request_id = q.id and upper(d.device_code) = v_code)
             or exists (select 1 from public.itrp_repair_reports r
                        join public.itrp_report_devices rd on rd.report_id = r.id
                        where r.request_id = q.id and rd.device_code = v_code))
    ),
    devstats as (
      select d.device_code,
             count(*) filter (where a.r_done_on between p_from and p_to) as repairs,
             round(coalesce(sum(cs.cost / d.n), 0), 2) as cost
      from devrows d
      join allrep a on a.r_key = d.key
      left join (
        select c_key, sum(c_parts + c_service + c_history) as cost
        from allcost where c_on between p_from and p_to group by c_key
      ) cs on cs.c_key = d.key
      where v_code is null or d.device_code = v_code
      group by d.device_code
      having count(*) filter (where a.r_done_on between p_from and p_to) > 0 or coalesce(sum(cs.cost / d.n), 0) > 0
    )
    select jsonb_build_object(
      'range', jsonb_build_object('from', p_from, 'to', p_to, 'bucket', p_bucket, 'is_test', v_test, 'device_code', v_code),
      'device', v_device,
      'requests', (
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
          'by_kind', jsonb_build_object(
            'repair', count(*) filter (where request_kind = 'repair'),
            'replace_part', count(*) filter (where request_kind = 'replace_part'),
            'inspect', count(*) filter (where request_kind = 'inspect'),
            'install', count(*) filter (where request_kind = 'install'),
            'other', count(*) filter (where request_kind = 'other')),
          'by_target', jsonb_build_object(
            'computer', count(*) filter (where repair_target = 'computer'),
            'device', count(*) filter (where repair_target = 'device'),
            'other', count(*) filter (where repair_target = 'other')),
          'by_department', (
            select coalesce(jsonb_agg(jsonb_build_object(
                     'department_id', x.department_id, 'code', d.code, 'name_th', d.name_th, 'count', x.n, 'finished', x.f)
                   order by x.n desc, d.code collate "C"), '[]'::jsonb)
            from (
              select department_id, count(*) as n, count(*) filter (where status = 'received') as f
              from rq_in group by department_id
            ) x
            join public.departments d on d.id = x.department_id))
        from rq_in),
      'repairs', (
        select jsonb_build_object(
          'count', count(*),
          'from_requests', count(*) filter (where r_source = 'request'),
          'from_history', count(*) filter (where r_source <> 'request'),
          'by_cause_kind', jsonb_build_object(
            'usage', count(*) filter (where r_cause_kind = 'usage'),
            'part_expired', count(*) filter (where r_cause_kind = 'part_expired'),
            'other', count(*) filter (where r_cause_kind = 'other')),
          'by_repair_method', jsonb_build_object(
            'internal', count(*) filter (where r_repair_method = 'internal'),
            'external_onsite', count(*) filter (where r_repair_method = 'external_onsite'),
            'sent_out', count(*) filter (where r_repair_method = 'sent_out')),
          'avg_work_minutes', round(avg(r_work_minutes))::integer,
          'median_work_minutes', round(percentile_cont(0.5) within group (order by r_work_minutes))::integer,
          'without_device', count(*) filter (where not exists (select 1 from devrows dv where dv.key = rep_in.r_key)),
          'history_undated', (select count(*) from rep where r_done_on is null and r_source <> 'request'))
        from rep_in),
      'cost', (
        select jsonb_build_object(
          'parts', round(coalesce(sum(parts), 0), 2),
          'service', round(coalesce(sum(service), 0), 2),
          'history', round(coalesce(sum(history), 0), 2),
          'requests_total', round(coalesce(sum(parts + service), 0), 2),
          'total', round(coalesce(sum(parts + service + history), 0), 2),
          'avg_per_repair', round(coalesce(sum(parts + service + history), 0) / nullif((select count(*) from rep_in), 0), 2))
        from cost_in),
      'series', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'bucket_start', b.b_start, 'bucket_end', b.b_end,
                 'requests_created', coalesce(rc.n, 0),
                 'repairs', coalesce(rp.n, 0), 'repairs_from_requests', coalesce(rp.nr, 0), 'repairs_from_history', coalesce(rp.nh, 0),
                 'cost_parts', coalesce(cc.parts, 0), 'cost_service', coalesce(cc.service, 0), 'cost_history', coalesce(cc.history, 0),
                 'cost_total', coalesce(cc.parts + cc.service + cc.history, 0)
               ) order by b.b_start), '[]'::jsonb)
        from private.office_dashboard_buckets(p_from, p_to, p_bucket) b
        left join (
          select date_trunc(p_bucket, created_on::timestamp)::date as k, count(*) as n from rq_in group by 1
        ) rc on rc.k = b.b_start
        left join (
          select date_trunc(p_bucket, r_done_on::timestamp)::date as k, count(*) as n,
                 count(*) filter (where r_source = 'request') as nr, count(*) filter (where r_source <> 'request') as nh
          from rep_in group by 1
        ) rp on rp.k = b.b_start
        left join (
          select date_trunc(p_bucket, c_on::timestamp)::date as k,
                 round(sum(parts), 2) as parts, round(sum(service), 2) as service, round(sum(history), 2) as history
          from cost_in group by 1
        ) cc on cc.k = b.b_start),
      'top_devices', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'device_code', t.device_code, 'repairs', t.repairs, 'cost', t.cost,
                 'type_code', ai.type_code, 'type_name', ai.type_name, 'name', ai.name, 'model', ai.model
               ) order by t.repairs desc, t.cost desc, t.device_code collate "C"), '[]'::jsonb)
        from (
          select s.device_code, s.repairs, s.cost from devstats s
          order by s.repairs desc, s.cost desc, s.device_code collate "C" limit 10
        ) t
        left join lateral (
          select a.type_code, ty.name as type_name, a.name, a.model
          from public.itas_assets a
          left join public.itas_types ty on ty.is_test = a.is_test and ty.code = a.type_code
          where a.is_test = v_test and (a.device_code = t.device_code or a.reg_no = t.device_code)
          order by (a.device_code = t.device_code) desc, a.id
          limit 1
        ) ai on true),
      'lifetime', case when v_code is null then null else (
        select jsonb_build_object(
          'repairs', count(*),
          'first_done_on', min(r_done_on),
          'last_done_on', max(r_done_on),
          'cost', (select round(coalesce(sum((c.c_parts + c.c_service + c.c_history) * rep.w), 0), 2)
                   from allcost c join rep on rep.r_key = c.c_key))
        from rep) end
    )
  );
  return v_result;
end;
$$;



-- 8. ตารางใหม่รู้จักโหมดทดสอบ + ล้างข้อมูลทดสอบ: แทรกชื่อในนิยามที่ใช้อยู่บน prod ------------------------------------
-- (แบบเดียวกับ 20270130010000: ดึงนิยามปัจจุบัน แทรกเฉพาะชื่อใหม่ ไม่ทับงานของเพื่อนที่ต่อรายการท้ายไว้)
do $$
declare
  v_def text;
  v_new text;
  v_anchor constant text := '''itrp_request_devices'',';
begin
  -- private.sandbox_unguarded_tables(): ต่อ itrp_report_cost_revisions หลัง itrp_request_devices
  if not ('itrp_report_cost_revisions' = any (private.sandbox_unguarded_tables())) then
    v_def := pg_get_functiondef('private.sandbox_unguarded_tables()'::regprocedure);
    if length(v_def) - length(replace(v_def, v_anchor, '')) <> length(v_anchor) then
      raise exception 'private.sandbox_unguarded_tables(): ไม่พบหรือพบซ้ำ % ในนิยาม (ฐานไม่ใช่ฉบับที่คาดไว้)', v_anchor;
    end if;
    v_new := replace(v_def, v_anchor, v_anchor || '''itrp_report_cost_revisions'',');
    execute v_new;
  end if;
  if not (array['itrp_report_cost_revisions', 'itrp_request_devices', 'itrp_history_entries', 'itwo_work_orders'] <@ private.sandbox_unguarded_tables()) then
    raise exception 'private.sandbox_unguarded_tables() หลังแก้ไม่ครบ';
  end if;

  -- public.app_sandbox_purge_itrp(): ล็อก + ลบแถวทดสอบของตารางใหม่ก่อน itrp_repair_reports/itrp_requests (มี FK ชี้ไป)
  v_def := pg_get_functiondef('public.app_sandbox_purge_itrp()'::regprocedure);
  if position('itrp_report_cost_revisions' in v_def) = 0 then
    v_new := v_def;
    if length(v_new) - length(replace(v_new, 'public.itrp_part_changes, public.itrp_request_devices in exclusive mode', '')) <> length('public.itrp_part_changes, public.itrp_request_devices in exclusive mode') then
      raise exception 'app_sandbox_purge_itrp(): ไม่พบหรือพบซ้ำรายการล็อกตาราง (ฐานไม่ใช่ฉบับที่คาดไว้)';
    end if;
    v_new := replace(v_new, 'public.itrp_part_changes, public.itrp_request_devices in exclusive mode',
                     'public.itrp_part_changes, public.itrp_request_devices, public.itrp_report_cost_revisions in exclusive mode');
    if length(v_new) - length(replace(v_new, 'array[''itrp_request_devices'', ''itrp_part_changes'',', '')) <> length('array[''itrp_request_devices'', ''itrp_part_changes'',') then
      raise exception 'app_sandbox_purge_itrp(): ไม่พบหรือพบซ้ำรายการลำดับลบ (ฐานไม่ใช่ฉบับที่คาดไว้)';
    end if;
    v_new := replace(v_new, 'array[''itrp_request_devices'', ''itrp_part_changes'',', 'array[''itrp_report_cost_revisions'', ''itrp_request_devices'', ''itrp_part_changes'',');
    execute v_new;
  end if;
end $$;
revoke all on function private.sandbox_unguarded_tables() from public, anon, authenticated;
revoke all on function public.app_sandbox_purge_itrp() from public, anon;
grant execute on function public.app_sandbox_purge_itrp() to authenticated;

-- 6. สิทธิ์เรียก ------------------------------------------------------------------------
-- public ใหม่/สร้างใหม่: anon เรียกไม่ได้ (revoke public + anon) authenticated เรียกได้ (service_role ตามค่าเริ่มต้นของ Supabase เหมือน RPC อื่น) · ใน RPC มีด่านสิทธิ์เองทุกตัว
revoke all on function public.app_itrp_complete(uuid, text, text, text, text, text, text, text, jsonb, jsonb, numeric) from public, anon;
grant execute on function public.app_itrp_complete(uuid, text, text, text, text, text, text, text, jsonb, jsonb, numeric) to authenticated;
revoke all on function public.app_itrp_history_add(text, text, date, text, text, date, text, text, numeric) from public, anon;
grant execute on function public.app_itrp_history_add(text, text, date, text, text, date, text, text, numeric) to authenticated;
revoke all on function public.app_itrp_history_update(bigint, text, text, date, text, text, date, text, text, numeric, boolean) from public, anon;
grant execute on function public.app_itrp_history_update(bigint, text, text, date, text, text, date, text, text, numeric, boolean) to authenticated;
revoke all on function public.app_itwo_dashboard(date, date, text) from public, anon;
grant execute on function public.app_itwo_dashboard(date, date, text) to authenticated;
revoke all on function public.app_itrp_dashboard(date, date, text, text) from public, anon;
grant execute on function public.app_itrp_dashboard(date, date, text, text) to authenticated;
revoke all on function public.app_itrp_set_service_cost(uuid, numeric, text) from public, anon;
grant execute on function public.app_itrp_set_service_cost(uuid, numeric, text) to authenticated;
