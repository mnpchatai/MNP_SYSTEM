-- NCR: ผู้รับผิดชอบแต่ละส่วนแก้ข้อมูลส่วนที่ 1–4 ที่กรอกไปแล้วได้ พร้อมประวัติการแก้ไขรายช่อง (ค่าเดิม -> ค่าใหม่ + เหตุผล)
--
-- กติกา (ตกลงกับผู้ใช้งานแล้ว)
--   * แก้ได้ทุกสถานะยกเว้น closed / cancelled (NCR_LOCKED) · ใบทดสอบและใบจริงแยกกัน (SANDBOX_SCOPE_MISMATCH)
--   * ทุกครั้งต้องมีเหตุผล (ตัดช่องว่างแล้ว 3–1000 ตัวอักษร: NCR_EDIT_REASON_REQUIRED) · ไม่มีช่องไหนเปลี่ยนจริง = NCR_EDIT_NO_CHANGE
--   * กันแก้ทับกัน: ผู้เรียกส่ง ncr_reports.updated_at ที่เห็นตอนเปิดฟอร์มมาด้วย ถ้าใบถูกแก้ไปแล้วจะได้ NCR_EDIT_CONFLICT
--   * แก้ระหว่าง awaiting_signoff = ล้างลายเซ็นทุกขั้น (ถ้ามี) สถานะยังเป็น awaiting_signoff เริ่มลงนามใหม่ที่ ผจก.แผนก QA
--     (ใบที่รอลงนามแต่ยังไม่มีใครลงนาม ไม่มีอะไรให้ล้างจึงไม่ลงประวัติ signoff_reset และไม่แจ้งเตือนซ้ำ)
--   * ระหว่าง awaiting_info แก้ได้เฉพาะส่วนที่ 3 (ส่วน 1, 2, 4 = NCR_EDIT_NOT_AVAILABLE) ล้างลายเซ็นเหมือนข้างบน แต่สถานะยังเป็น
--     awaiting_info และคำขอข้อมูลใน ncr_info_requests ยังเปิดอยู่ แผนกตอบผ่าน app_ncr_answer_info ตามปกติ ซึ่งคืนสถานะเป็น awaiting_signoff
--     แล้วลำดับลงนามคำนวณจากคอลัมน์ signoff_*_at (ล้างแล้ว = เริ่มที่ ผจก.แผนก QA) · app_ncr_answer_info ไม่ถูกแก้ในไฟล์นี้:
--     ข้อความแจ้งเตือนหลังตอบยังส่งไปยังผู้ลงนามขั้นที่ขอข้อมูล (ncr_info_requests.step) ไม่ใช่ขั้น QA ที่เริ่มใหม่
--   * ส่วนที่ 1  ผู้ออกใบ หรือ ผจก./ผช.ผจก. แผนก QA (สิทธิ์เดียวกับยกเลิก/ลงนามขั้น QA) · กติกาตรวจเดียวกับ app_ncr_issue
--                ไม่แก้วันที่ออกใบ (issue_date) · ลดจำนวนทั้งหมดต่ำกว่าผลดำเนินการจริงที่บันทึกไว้ (ncr_outcomes) ไม่ได้ = OUTCOME_EXCEEDS_LOT
--                (เทียบแบบเดียวกับ app_ncr_save_outcome)
--   * ส่วนที่ 2  ผจก.โรงงาน (สิทธิ์เดียวกับ app_ncr_dispose) หลังพิจารณาแล้วเท่านั้น (ก่อนพิจารณาใช้ฟอร์มพิจารณาปกติ)
--                เปลี่ยนชุดแผนกที่รับผิดชอบหลังแผนกตอบแล้ว (responded_at ไม่ว่าง): ล้างคำตอบส่วนที่ 3 ล้างลายเซ็น
--                สถานะกลับเป็น awaiting_response กำหนดตอบใหม่ = วันนี้ + 5 (เหมือนส่งกลับของ QA) ผลติดตามส่วนที่ 4 (followup_note,
--                followed_up_by/at) คงไว้ · ผู้ตอบที่ระบุ (responder_id) ของแผนกที่คงอยู่ไม่เปลี่ยน แผนกที่เอาออกถูกลบพร้อมการระบุ
--                แผนกใหม่ไม่ระบุผู้ตอบ · ค่าที่ถูกล้างเก็บไว้ใน ncr_edit_history (ค่าเดิม -> ว่าง) ก่อนถูกล้าง
--   * ส่วนที่ 3  ผู้ที่ตอบได้ตาม private.ncr_can_respond · ต้องมีคำตอบอยู่แล้วและอยู่ขั้นหลังคำตอบ (รอ QA ติดตาม / รอลงนาม / รอข้อมูลเพิ่ม)
--                ไม่นับใบที่ QA ส่งกลับ (รอแผนกตอบ) เพราะคำตอบนั้นรอถูกแทนด้วยฟอร์มตอบ · แนวทางป้องกันว่างได้เฉพาะตอนรอ QA ติดตาม
--                (ขั้นรอลงนามต้องมีแนวทางป้องกันเสมอ เพราะ QA ปิดประเด็นได้เมื่อมีแล้วเท่านั้น)
--   * ส่วนที่ 4  พนักงานแผนก QA ทุกคน (สิทธิ์เดียวกับ app_ncr_followup) หลัง QA ติดตามแล้ว (followed_up_at ไม่ว่าง) และไม่ใช่ตอนรอ QA ติดตาม
--                หรือรอข้อมูลเพิ่มเติม
--
-- โครงสร้าง
--   public.ncr_edit_history  แถวละช่องที่เปลี่ยน (section 1–4, field, old_value, new_value jsonb, reason, edited_by, edited_at)
--                            อ่านได้ตามสิทธิ์อ่าน NCR (private.can_access_ncr) เขียนผ่าน RPC ข้างล่างเท่านั้น (ไม่มี grant เขียน)
--   public.app_ncr_edit_report / app_ncr_edit_disposition / app_ncr_edit_response / app_ncr_edit_followup
--     ส่งค่าของทั้งส่วนมา (ไม่ใช่เฉพาะช่องที่แก้) ฐานข้อมูลหาช่องที่ต่างเอง และบันทึก ncr_status_history
--     action edit_section1..4 (หมายเหตุ = เหตุผล) + signoff_reset เมื่อล้างลายเซ็น + edit_reopen_response เมื่อส่งกลับให้แผนกตอบใหม่
--   ทุก RPC ล็อกแถวใบ (for update) แล้วตรวจสิทธิ์ สถานะ และเวอร์ชันในธุรกรรมเดียวกับการเขียน
--   โหมดทดสอบ: ตารางใหม่ผูก trigger ขอบเขตทดสอบ (private.ncr_child_sandbox_scope) และอยู่ใน private.sandbox_unguarded_tables()
--   ด่าน lab-only: ทุก RPC เริ่มด้วย perform private.lab_only_block() และตารางเรียก private.lab_only_guard_table
--
-- ฟังก์ชันที่ replace (แทรกข้อความในนิยามที่ใช้อยู่จริงด้วย pg_get_functiondef จึงไม่ทับสิ่งที่ migration อื่นเพิ่มไว้ ไม่พบจุดแทรก = migration ล้มทั้งก้อน)
--   private.sandbox_unguarded_tables()  แทรก 'ncr_edit_history' ต่อจาก 'ncr_info_requests',
--   private.purge_test_audit_logs()     แทรก 'ncr_edit_history' ต่อจาก 'ncr_info_requests' ในรายการ entity_type ของตารางลูก NCR
--                                       (การล้าง audit ของใบทดสอบจะลบ audit ของประวัติการแก้ไขด้วย ฟังก์ชันนี้ไม่ถูกเรียกใน migration นี้)
--   ไม่มีฟังก์ชัน NCR เดิมตัวอื่นถูกแก้ ไม่มีข้อมูลเดิมถูกแก้
--
-- ลำดับ deploy: ต้อง apply migration นี้ก่อนเผยแพร่ Pilot Web รุ่นที่มีปุ่ม "แก้ไข" (หน้าเว็บรุ่นใหม่ซ่อนปุ่มเองเมื่อฐานข้อมูลยังไม่มีตาราง
--   ncr_edit_history และฐานข้อมูลรุ่นนี้ทำงานกับหน้าเว็บรุ่นเก่าได้ เพราะไม่มีการเปลี่ยนฟังก์ชันที่หน้าเว็บเก่าเรียก)
-- Rollback: drop function public.app_ncr_edit_report(...) / app_ncr_edit_disposition(...) / app_ncr_edit_response(...) / app_ncr_edit_followup(...),
--   private.ncr_edit_*, drop table public.ncr_edit_history แล้ว create or replace private.sandbox_unguarded_tables() และ private.purge_test_audit_logs() เอาชื่อ ncr_edit_history ออก
--   (ประวัติการแก้ไขที่บันทึกไว้จะหายไปกับตาราง · ค่าของใบที่แก้แล้วคงอยู่ในตาราง ncr_reports ไม่ถูกย้อน)

-- 0. ตรวจฐานที่ migration นี้ต่อยอด ---------------------------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.ncr_reports') is null or to_regclass('public.ncr_responsibilities') is null or to_regclass('public.ncr_defect_types') is null
     or to_regclass('public.ncr_outcomes') is null or to_regclass('public.ncr_info_requests') is null or to_regclass('public.ncr_status_history') is null then
    raise exception 'ไม่พบตารางของ NCR (ncr_reports / ncr_responsibilities / ncr_defect_types / ncr_outcomes / ncr_info_requests / ncr_status_history)';
  end if;
  if to_regclass('public.ncr_edit_history') is not null then
    raise exception 'ncr_edit_history มีอยู่แล้ว (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if to_regprocedure('private.ncr_current_employee()') is null or to_regprocedure('private.employee_role_code(uuid)') is null
     or to_regprocedure('private.is_qa_department(uuid)') is null or to_regprocedure('private.ncr_can_respond(uuid,public.employees)') is null
     or to_regprocedure('private.ncr_log(uuid,text,text,text,text,uuid)') is null or to_regprocedure('private.ncr_notify(uuid,text,text,uuid)') is null
     or to_regprocedure('private.bangkok_today()') is null or to_regprocedure('private.can_access_ncr(uuid)') is null then
    raise exception 'ไม่พบตัวช่วยของ NCR (ncr_current_employee / employee_role_code / is_qa_department / ncr_can_respond / ncr_log / ncr_notify / bangkok_today / can_access_ncr)';
  end if;
  if to_regprocedure('private.sandbox_scope_matches(boolean)') is null or to_regprocedure('private.ncr_child_sandbox_scope()') is null
     or to_regprocedure('private.sandbox_unguarded_tables()') is null or to_regprocedure('private.audit_row_change()') is null then
    raise exception 'ไม่พบตัวช่วยโหมดทดสอบ/audit (sandbox_scope_matches / ncr_child_sandbox_scope / sandbox_unguarded_tables / audit_row_change)';
  end if;
  if to_regprocedure('private.lab_only_block()') is null or to_regprocedure('private.lab_only_guard_table(regclass)') is null then
    raise exception 'ไม่พบด่าน lab-only (lab_only_block / lab_only_guard_table)';
  end if;
  if to_regprocedure('private.purge_test_audit_logs()') is null then
    raise exception 'ไม่พบ private.purge_test_audit_logs() กรุณา apply 20261103010000_purge_factory_and_test_ncr_audit_logs.sql ก่อน';
  end if;
  if to_regprocedure('public.app_ncr_answer_info(uuid,text)') is null or to_regprocedure('public.app_ncr_save_outcome(uuid,jsonb)') is null then
    raise exception 'ไม่พบ app_ncr_answer_info / app_ncr_save_outcome (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if not ('ncr_info_requests' = any (private.sandbox_unguarded_tables())) then
    raise exception 'private.sandbox_unguarded_tables() ไม่มี ncr_info_requests (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  -- ต้องเป็นฉบับที่ระบุตารางลูกของ NCR ด้วย entity_type (จุดที่จะแทรกชื่อในหัวข้อ 2)
  if position('''ncr_info_requests'')' in pg_get_functiondef('private.purge_test_audit_logs()'::regprocedure)) = 0 then
    raise exception 'private.purge_test_audit_logs() ไม่ใช่ฉบับที่คาดไว้ (ไม่พบ ''ncr_info_requests'') ในนิยาม)';
  end if;
end $$;

-- 1. ตารางประวัติการแก้ไข ---------------------------------------------------------------
create table public.ncr_edit_history (
  id bigint generated always as identity primary key,
  ncr_id uuid not null references public.ncr_reports(id) on delete cascade,
  section smallint not null check (section between 1 and 4),
  field text not null check (char_length(field) between 1 and 60),
  old_value jsonb,
  new_value jsonb,
  reason text not null check (char_length(reason) between 3 and 1000),
  edited_by uuid not null references public.employees(id),
  edited_at timestamptz not null default now()
);
create index ncr_edit_history_ncr_idx on public.ncr_edit_history(ncr_id, edited_at, id);
comment on table public.ncr_edit_history is
  'ประวัติการแก้ไขข้อมูลส่วนที่ 1–4 ของ NCR รายช่อง (ค่าเดิม -> ค่าใหม่ + เหตุผล) เพิ่มอย่างเดียว เขียนผ่าน app_ncr_edit_* เท่านั้น';

create trigger ncr_edit_history_audit after insert or update or delete on public.ncr_edit_history
for each row execute function private.audit_row_change();
create trigger ncr_edit_history_sandbox_scope before insert or update or delete on public.ncr_edit_history
for each row execute function private.ncr_child_sandbox_scope();

alter table public.ncr_edit_history enable row level security;
revoke all on public.ncr_edit_history from anon, authenticated;
grant select on public.ncr_edit_history to authenticated;
create policy ncr_edit_history_read on public.ncr_edit_history for select to authenticated
using (private.can_access_ncr(ncr_id));
select private.lab_only_guard_table('public.ncr_edit_history');

-- 2. โหมดทดสอบรู้จักตารางใหม่ผ่าน trigger ขอบเขตทดสอบข้างบน จึงไม่ต้องใส่ด่านปิดการเขียนกลาง ---------------
-- แทรกชื่อในนิยามที่ใช้อยู่จริง (เหมือน 20270115010000_gantt_capacity.sql) ไม่คัดลอกรายชื่อทั้งก้อนมาทับ
do $$
declare
  v_def text;
  v_new text;
begin
  if not ('ncr_edit_history' = any (private.sandbox_unguarded_tables())) then
    v_def := pg_get_functiondef('private.sandbox_unguarded_tables()'::regprocedure);
    v_new := replace(v_def, '''ncr_info_requests'',', '''ncr_info_requests'',''ncr_edit_history'',');
    if v_new = v_def then
      raise exception 'แทรกตาราง ncr_edit_history ใน private.sandbox_unguarded_tables() ไม่ได้ (ไม่พบ ''ncr_info_requests'', ในนิยาม)';
    end if;
    execute v_new;
  end if;
  if not ('ncr_edit_history' = any (private.sandbox_unguarded_tables())) then
    raise exception 'private.sandbox_unguarded_tables() หลังแก้ไม่มี ncr_edit_history';
  end if;
end $$;
revoke all on function private.sandbox_unguarded_tables() from public, anon, authenticated;

-- การล้างบันทึกตรวจสอบของใบ NCR ทดสอบ (private.purge_test_audit_logs) ต้องรู้จักตารางลูกใหม่ด้วย ไม่เช่นนั้น audit ของประวัติการแก้ไขของใบทดสอบค้างอยู่
do $$
declare
  v_def text;
  v_new text;
begin
  v_def := pg_get_functiondef('private.purge_test_audit_logs()'::regprocedure);
  if position('''ncr_edit_history''' in v_def) = 0 then
    v_new := replace(v_def, '''ncr_info_requests'')', '''ncr_info_requests'', ''ncr_edit_history'')');
    if v_new = v_def then
      raise exception 'แทรก ncr_edit_history ใน private.purge_test_audit_logs() ไม่ได้ (ไม่พบ ''ncr_info_requests'') ในนิยาม)';
    end if;
    execute v_new;
  end if;
  if position('''ncr_edit_history''' in pg_get_functiondef('private.purge_test_audit_logs()'::regprocedure)) = 0 then
    raise exception 'private.purge_test_audit_logs() หลังแก้ไม่มี ncr_edit_history';
  end if;
end $$;
revoke all on function private.purge_test_audit_logs() from public, anon, authenticated;

-- 3. ตัวช่วย (schema private ไม่เปิดผ่าน Data API) ------------------------------------------
-- ล็อกแถวใบและตรวจว่าอยู่โหมดเดียวกับผู้เรียก (ใบทดสอบเห็น/แก้ได้เฉพาะในโหมดทดสอบ ใบจริงเฉพาะนอกโหมดทดสอบ)
create or replace function private.ncr_edit_lock(p_ncr_id uuid)
returns public.ncr_reports
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ncr public.ncr_reports%rowtype;
begin
  select * into v_ncr from public.ncr_reports where id = p_ncr_id for update;
  if v_ncr.id is null then
    raise exception 'NCR_NOT_FOUND';
  end if;
  if not private.sandbox_scope_matches(v_ncr.is_test) then
    raise exception 'SANDBOX_SCOPE_MISMATCH';
  end if;
  return v_ncr;
end;
$$;

-- ตรวจสถานะล็อก เหตุผล และเวอร์ชัน (เรียกหลังตรวจสิทธิ์แล้ว) คืนเหตุผลที่ตัดช่องว่างแล้ว
create or replace function private.ncr_edit_precheck(p_ncr public.ncr_reports, p_expected_updated_at timestamptz, p_reason text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if p_ncr.status in ('closed', 'cancelled') then
    raise exception 'NCR_LOCKED';
  end if;
  if char_length(v_reason) not between 3 and 1000 then
    raise exception 'NCR_EDIT_REASON_REQUIRED';
  end if;
  -- ไม่ส่งเวอร์ชันมา = ถือว่าไม่ได้ดูใบล่าสุด
  if p_expected_updated_at is distinct from p_ncr.updated_at then
    raise exception 'NCR_EDIT_CONFLICT';
  end if;
  return v_reason;
end;
$$;

-- เรียงและตัดค่าซ้ำของรายการตัวเลือก เพื่อเทียบ "ชุดเดียวกัน" โดยไม่สนลำดับที่ผู้ใช้ติ๊ก
create or replace function private.ncr_edit_norm_array(p_values text[])
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array(select distinct x from unnest(p_values) as x order by x), '{}'::text[])
$$;

-- บันทึกทุกช่องที่ต่างกันระหว่าง p_old กับ p_new (jsonb object คีย์เดียวกัน) แถวละช่อง คืนจำนวนช่องที่เปลี่ยน
-- null ของ JSON ถูกเก็บเป็น null ของคอลัมน์ ตัวเลขเทียบตามค่า (100.000 = 100)
create or replace function private.ncr_edit_write(
  p_ncr_id uuid, p_section smallint, p_old jsonb, p_new jsonb, p_reason text, p_actor uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  insert into public.ncr_edit_history (ncr_id, section, field, old_value, new_value, reason, edited_by)
  select p_ncr_id, p_section, k.key,
         nullif(p_old -> k.key, 'null'::jsonb), nullif(p_new -> k.key, 'null'::jsonb), p_reason, p_actor
  from jsonb_object_keys(p_new) as k(key)
  where coalesce(p_old -> k.key, 'null'::jsonb) is distinct from coalesce(p_new -> k.key, 'null'::jsonb);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- หลังเขียนช่องของส่วนที่แก้แล้ว: ลงประวัติ edit_sectionN และถ้ามีลายเซ็นอยู่ ล้างลายเซ็นทั้งสามขั้น ลงประวัติ signoff_reset
-- และแจ้ง ผจก.แผนก QA (เฉพาะใบที่รอลงนามอยู่) สถานะไม่เปลี่ยน ใบที่รอข้อมูลเพิ่มเติมยังรออยู่ คำขอข้อมูลไม่ถูกแตะ
-- แผนกตอบด้วย app_ncr_answer_info ตามปกติ แล้วใบกลับไปรอลงนามที่ ผจก.แผนก QA (ลำดับลงนามคำนวณจากคอลัมน์ signoff_*_at)
-- p_ncr = แถวก่อนแก้ (สถานะเดิม) · p_reopened = ส่วนที่ 2 ส่งใบกลับไปรอแผนกตอบแล้ว (RPC นั้นตั้งสถานะและล้างลายเซ็นเอง)
create or replace function private.ncr_edit_after(
  p_ncr public.ncr_reports, p_section smallint, p_reason text, p_actor uuid, p_reopened boolean
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reset boolean := p_ncr.signoff_qa_at is not null or p_ncr.signoff_factory_at is not null or p_ncr.signoff_gm_at is not null;
begin
  perform private.ncr_log(p_ncr.id, p_ncr.status, p_ncr.status, 'edit_section' || p_section::text, p_reason, p_actor);
  if not v_reset then
    return false;
  end if;

  update public.ncr_reports
  set signoff_qa_by = null, signoff_qa_at = null,
      signoff_factory_by = null, signoff_factory_at = null,
      signoff_gm_by = null, signoff_gm_at = null
  where id = p_ncr.id;

  perform private.ncr_log(p_ncr.id, p_ncr.status, p_ncr.status, 'signoff_reset', null, p_actor);
  if not p_reopened and p_ncr.status = 'awaiting_signoff' then
    perform private.ncr_notify(p_ncr.id, 'qa_managers', 'NCR ถูกแก้ไข ต้องลงนามใหม่ตั้งแต่ ผจก.แผนก QA', p_actor);
  end if;
  return true;
end;
$$;

revoke all on function private.ncr_edit_lock(uuid) from public, anon, authenticated;
revoke all on function private.ncr_edit_precheck(public.ncr_reports, timestamptz, text) from public, anon, authenticated;
revoke all on function private.ncr_edit_norm_array(text[]) from public, anon, authenticated;
revoke all on function private.ncr_edit_write(uuid, smallint, jsonb, jsonb, text, uuid) from public, anon, authenticated;
revoke all on function private.ncr_edit_after(public.ncr_reports, smallint, text, uuid, boolean) from public, anon, authenticated;

-- 4. ส่วนที่ 1: ข้อมูลใบรายงาน (ผู้ออกใบ หรือ ผจก./ผช.ผจก. แผนก QA) ---------------------------------
create or replace function public.app_ncr_edit_report(
  p_ncr_id uuid,
  p_expected_updated_at timestamptz,
  p_reason text,
  p_product_code text,
  p_product_name text,
  p_customer_name text,
  p_customer_code text,
  p_po_no text,
  p_lot_no text,
  p_qty_total numeric,
  p_qty_sampled numeric,
  p_qty_defect numeric,
  p_qty_returned numeric,
  p_unit text,
  p_source text,
  p_defect_type_code text,
  p_description text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_employee public.employees%rowtype;
  v_ncr public.ncr_reports%rowtype;
  v_reason text;
  v_defect_type_id uuid;
  v_defect_type_name text;
  v_old_defect_type jsonb;
  v_old jsonb;
  v_new jsonb;
  v_changes integer;
  v_product_code text := nullif(left(trim(coalesce(p_product_code, '')), 100), '');
  v_customer_name text := nullif(left(trim(coalesce(p_customer_name, '')), 200), '');
  v_customer_code text := nullif(left(trim(coalesce(p_customer_code, '')), 50), '');
  v_po_no text := nullif(left(trim(coalesce(p_po_no, '')), 100), '');
  v_lot_no text := nullif(left(trim(coalesce(p_lot_no, '')), 100), '');
  v_reset boolean;
begin
  perform private.lab_only_block();
  v_employee := private.ncr_current_employee();
  v_ncr := private.ncr_edit_lock(p_ncr_id);

  if not (v_ncr.reporter_id = v_employee.id
          or (private.employee_role_code(v_employee.id) in ('department_manager', 'assistant_department_manager')
              and private.is_qa_department(v_employee.department_id))) then
    raise exception 'NOT_AUTHORIZED';
  end if;
  v_reason := private.ncr_edit_precheck(v_ncr, p_expected_updated_at, p_reason);
  -- ระหว่างรอข้อมูลเพิ่มเติมแก้ได้เฉพาะส่วนที่ 3
  if v_ncr.status = 'awaiting_info' then
    raise exception 'NCR_EDIT_NOT_AVAILABLE';
  end if;

  -- กติกาเดียวกับ app_ncr_issue
  if char_length(trim(coalesce(p_product_name, ''))) not between 2 and 300 then
    raise exception 'INVALID_PRODUCT_NAME';
  end if;
  if char_length(trim(coalesce(p_description, ''))) not between 10 and 5000 then
    raise exception 'INVALID_NCR_DESCRIPTION';
  end if;
  if p_qty_total is null or p_qty_total <= 0
     or p_qty_defect is null or p_qty_defect <= 0 or p_qty_defect > p_qty_total
     or (p_qty_sampled is not null and (p_qty_sampled <= 0 or p_qty_sampled > p_qty_total))
     or (p_qty_returned is not null and (p_qty_returned < 0 or p_qty_returned > p_qty_total)) then
    raise exception 'INVALID_QUANTITY';
  end if;
  if p_unit is null or p_unit not in ('ชุด', 'ชิ้น', 'เซต', 'ม้วน', 'เส้น', 'กก.', 'ท่อน', 'เมตร', 'ลูก', 'ใบ', 'รายการ') then
    raise exception 'INVALID_UNIT';
  end if;
  if p_source is null or p_source not in ('incoming', 'in_process', 'final_fg', 'customer_reject', 'other') then
    raise exception 'INVALID_SOURCE';
  end if;
  -- ประเภทข้อบกพร่องที่ใบใช้อยู่แล้วเก็บไว้ได้แม้ถูกปิดใช้งานภายหลัง
  select t.id, t.name_th into v_defect_type_id, v_defect_type_name
  from public.ncr_defect_types t
  where t.code = p_defect_type_code and (t.is_active or t.id = v_ncr.defect_type_id);
  if v_defect_type_id is null then
    raise exception 'INVALID_DEFECT_TYPE';
  end if;
  -- ผลดำเนินการจริงที่บันทึกไว้แล้ว (ncr_outcomes) ต้องไม่เกินจำนวนทั้งหมดใหม่ เทียบแบบเดียวกับ app_ncr_save_outcome
  if exists (
    select 1 from public.ncr_outcomes o
    where o.ncr_id = v_ncr.id
      and (o.qty_sorted > round(p_qty_total, 3)
           or o.qty_repaired + o.qty_scrapped + o.qty_returned + o.qty_accepted > round(p_qty_total, 3))
  ) then
    raise exception 'OUTCOME_EXCEEDS_LOT';
  end if;

  -- ประเภทข้อบกพร่องเทียบด้วยรหัส (ชื่อซ้ำกันได้) เก็บชื่อไว้แสดงในประวัติ
  select jsonb_build_object('code', t.code, 'name', t.name_th) into v_old_defect_type
  from public.ncr_defect_types t where t.id = v_ncr.defect_type_id;
  v_old := jsonb_build_object(
    'product_code', v_ncr.product_code, 'product_name', v_ncr.product_name,
    'customer_name', v_ncr.customer_name, 'customer_code', v_ncr.customer_code, 'po_no', v_ncr.po_no, 'lot_no', v_ncr.lot_no,
    'qty_total', v_ncr.qty_total, 'qty_sampled', v_ncr.qty_sampled, 'qty_defect', v_ncr.qty_defect, 'qty_returned', v_ncr.qty_returned,
    'unit', v_ncr.unit, 'source', v_ncr.source,
    'defect_type', v_old_defect_type,
    'description', v_ncr.description
  );
  v_new := jsonb_build_object(
    'product_code', v_product_code, 'product_name', trim(p_product_name),
    'customer_name', v_customer_name, 'customer_code', v_customer_code, 'po_no', v_po_no, 'lot_no', v_lot_no,
    'qty_total', round(p_qty_total, 3), 'qty_sampled', round(p_qty_sampled, 3), 'qty_defect', round(p_qty_defect, 3),
    'qty_returned', round(p_qty_returned, 3), 'unit', p_unit, 'source', p_source,
    'defect_type', jsonb_build_object('code', p_defect_type_code, 'name', v_defect_type_name), 'description', trim(p_description)
  );
  v_changes := private.ncr_edit_write(v_ncr.id, 1::smallint, v_old, v_new, v_reason, v_employee.id);
  if v_changes = 0 then
    raise exception 'NCR_EDIT_NO_CHANGE';
  end if;

  update public.ncr_reports
  set product_code = v_product_code,
      product_name = trim(p_product_name),
      customer_name = v_customer_name,
      customer_code = v_customer_code,
      po_no = v_po_no,
      lot_no = v_lot_no,
      qty_total = p_qty_total,
      qty_sampled = p_qty_sampled,
      qty_defect = p_qty_defect,
      qty_returned = p_qty_returned,
      unit = p_unit,
      source = p_source,
      defect_type_id = v_defect_type_id,
      description = trim(p_description)
  where id = v_ncr.id;

  v_reset := private.ncr_edit_after(v_ncr, 1::smallint, v_reason, v_employee.id, false);
  return jsonb_build_object('id', v_ncr.id, 'changed', v_changes, 'signoff_reset', v_reset, 'reopened', false);
end;
$$;

-- 5. ส่วนที่ 2: ความเห็นผู้บริหารโรงงานและแผนกที่รับผิดชอบ (ผจก.โรงงาน หลังพิจารณาแล้ว) ------------------
create or replace function public.app_ncr_edit_disposition(
  p_ncr_id uuid,
  p_expected_updated_at timestamptz,
  p_reason text,
  p_dispositions text[],
  p_note text,
  p_department_ids uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_employee public.employees%rowtype;
  v_ncr public.ncr_reports%rowtype;
  v_reason text;
  v_count integer;
  v_share numeric;
  v_old_ids uuid[];
  v_dispositions text[];
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_dept_changed boolean;
  v_reopen boolean;
  v_old jsonb;
  v_new jsonb;
  v_changes integer;
  v_reset boolean;
begin
  perform private.lab_only_block();
  v_employee := private.ncr_current_employee();
  v_ncr := private.ncr_edit_lock(p_ncr_id);

  if private.employee_role_code(v_employee.id) is distinct from 'factory_manager' then
    raise exception 'NOT_AUTHORIZED';
  end if;
  v_reason := private.ncr_edit_precheck(v_ncr, p_expected_updated_at, p_reason);
  -- ก่อนพิจารณาใช้ฟอร์มพิจารณาปกติ (app_ncr_dispose) · ระหว่างรอข้อมูลเพิ่มเติมแก้ได้เฉพาะส่วนที่ 3
  if v_ncr.status in ('awaiting_disposition', 'awaiting_info') or v_ncr.disposed_at is null then
    raise exception 'NCR_EDIT_NOT_AVAILABLE';
  end if;

  -- กติกาเดียวกับ app_ncr_dispose
  if coalesce(cardinality(p_dispositions), 0) = 0
     or not (p_dispositions <@ array['return', 'accept', 'reproduce', 'exchange', 'repair', 'sort', 'scrap', 'sell', 'other']::text[]) then
    raise exception 'INVALID_DISPOSITION';
  end if;
  if char_length(coalesce(p_note, '')) > 1000 then
    raise exception 'INVALID_NOTE';
  end if;

  select coalesce(array_agg(r.department_id), '{}'::uuid[]) into v_old_ids
  from public.ncr_responsibilities r where r.ncr_id = v_ncr.id;
  v_count := coalesce(cardinality(p_department_ids), 0);
  -- แผนกที่รับผิดชอบอยู่แล้วเก็บไว้ได้แม้ถูกปิดใช้งานภายหลัง แผนกที่เพิ่มใหม่ต้องยังใช้งานอยู่
  if v_count = 0 or v_count > 10
     or array_position(p_department_ids, null) is not null
     or (select count(distinct x) from unnest(p_department_ids) x) <> v_count
     or (select count(*) from public.departments d
         where d.id = any(p_department_ids) and (d.is_active or d.id = any(v_old_ids))) <> v_count then
    raise exception 'INVALID_RESPONSIBILITIES';
  end if;

  v_dispositions := private.ncr_edit_norm_array(p_dispositions);
  v_dept_changed := (select array_agg(x order by x) from unnest(v_old_ids) x)
    is distinct from (select array_agg(x order by x) from unnest(p_department_ids) x);
  v_reopen := v_dept_changed and v_ncr.responded_at is not null;

  v_old := jsonb_build_object(
    'dispositions', to_jsonb(private.ncr_edit_norm_array(v_ncr.dispositions)),
    'disposition_note', v_ncr.disposition_note,
    'departments', (select coalesce(jsonb_agg(d.code order by d.code), '[]'::jsonb)
                    from public.ncr_responsibilities r join public.departments d on d.id = r.department_id
                    where r.ncr_id = v_ncr.id)
  );
  v_new := jsonb_build_object(
    'dispositions', to_jsonb(v_dispositions),
    'disposition_note', v_note,
    'departments', (select coalesce(jsonb_agg(d.code order by d.code), '[]'::jsonb)
                    from public.departments d where d.id = any(p_department_ids))
  );
  v_changes := private.ncr_edit_write(v_ncr.id, 2::smallint, v_old, v_new, v_reason, v_employee.id);
  if v_changes = 0 then
    raise exception 'NCR_EDIT_NO_CHANGE';
  end if;

  update public.ncr_reports
  set dispositions = v_dispositions,
      disposition_note = v_note
  where id = v_ncr.id;

  if v_dept_changed then
    -- สัดส่วนแบ่งเท่ากันเหมือน app_ncr_dispose (แผนกสุดท้ายรับเศษ) ผู้ตอบที่ระบุของแผนกที่คงอยู่ไม่เปลี่ยน
    v_share := round(1::numeric / v_count, 4);
    delete from public.ncr_responsibilities
    where ncr_id = v_ncr.id and not (department_id = any(p_department_ids));
    insert into public.ncr_responsibilities (ncr_id, department_id, share)
    select v_ncr.id, x.department_id,
           case when x.position = v_count then 1 - v_share * (v_count - 1) else v_share end
    from unnest(p_department_ids) with ordinality as x(department_id, position)
    on conflict (ncr_id, department_id) do update set share = excluded.share;
  end if;

  if v_reopen then
    -- เก็บคำตอบส่วนที่ 3 ที่กำลังจะถูกล้างไว้ในประวัติ (ค่าเดิม -> ว่าง) ก่อนล้าง ผลติดตามส่วนที่ 4 คงไว้
    perform private.ncr_edit_write(v_ncr.id, 3::smallint,
      jsonb_build_object('causes', to_jsonb(v_ncr.causes), 'root_cause', v_ncr.root_cause, 'correction', v_ncr.correction,
                         'correction_due', v_ncr.correction_due, 'prevention', v_ncr.prevention, 'prevention_due', v_ncr.prevention_due),
      jsonb_build_object('causes', '[]'::jsonb, 'root_cause', null::text, 'correction', null::text,
                         'correction_due', null::date, 'prevention', null::text, 'prevention_due', null::date),
      v_reason, v_employee.id);

    update public.ncr_reports
    set status = 'awaiting_response',
        causes = '{}', root_cause = null, correction = null, correction_due = null,
        prevention = null, prevention_due = null, responded_by = null, responded_at = null,
        signoff_qa_by = null, signoff_qa_at = null,
        signoff_factory_by = null, signoff_factory_at = null,
        signoff_gm_by = null, signoff_gm_at = null,
        response_due = private.bangkok_today() + 5
    where id = v_ncr.id;
  end if;

  v_reset := private.ncr_edit_after(v_ncr, 2::smallint, v_reason, v_employee.id, v_reopen);
  if v_reopen then
    perform private.ncr_log(v_ncr.id, v_ncr.status, 'awaiting_response', 'edit_reopen_response', v_reason, v_employee.id);
    perform private.ncr_notify(v_ncr.id, 'responsible_managers', 'NCR ส่งกลับให้แผนกตอบใหม่ เพราะแผนกที่รับผิดชอบเปลี่ยน', v_employee.id);
  elsif v_dept_changed then
    perform private.ncr_notify(v_ncr.id, 'responsible_managers', 'NCR เปลี่ยนแผนกที่รับผิดชอบ', v_employee.id);
  end if;
  return jsonb_build_object('id', v_ncr.id, 'changed', v_changes, 'signoff_reset', v_reset, 'reopened', v_reopen);
end;
$$;

-- 6. ส่วนที่ 3: คำตอบของแผนก (ผู้ที่ตอบได้ตาม private.ncr_can_respond หลังตอบแล้ว) -----------------------
create or replace function public.app_ncr_edit_response(
  p_ncr_id uuid,
  p_expected_updated_at timestamptz,
  p_reason text,
  p_causes text[],
  p_root_cause text,
  p_correction text,
  p_prevention text,
  p_correction_due date,
  p_prevention_due date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_employee public.employees%rowtype;
  v_ncr public.ncr_reports%rowtype;
  v_reason text;
  v_prevention text := nullif(trim(coalesce(p_prevention, '')), '');
  v_causes text[];
  v_old jsonb;
  v_new jsonb;
  v_changes integer;
  v_reset boolean;
begin
  perform private.lab_only_block();
  v_employee := private.ncr_current_employee();
  v_ncr := private.ncr_edit_lock(p_ncr_id);

  if not private.ncr_can_respond(v_ncr.id, v_employee) then
    raise exception 'NOT_AUTHORIZED';
  end if;
  v_reason := private.ncr_edit_precheck(v_ncr, p_expected_updated_at, p_reason);
  -- ก่อนตอบ (หรือใบที่ QA ส่งกลับให้ตอบใหม่) ใช้ฟอร์มตอบปกติ
  if v_ncr.responded_at is null or v_ncr.status not in ('awaiting_followup', 'awaiting_signoff', 'awaiting_info') then
    raise exception 'NCR_EDIT_NOT_AVAILABLE';
  end if;

  -- กติกาเดียวกับ app_ncr_respond / app_ncr_submit_prevention
  if coalesce(cardinality(p_causes), 0) = 0
     or not (p_causes <@ array['man', 'machine', 'material', 'method', 'measure', 'environment', 'other']::text[]) then
    raise exception 'INVALID_CAUSES';
  end if;
  if char_length(trim(coalesce(p_root_cause, ''))) not between 5 and 5000 then
    raise exception 'INVALID_ROOT_CAUSE';
  end if;
  if char_length(trim(coalesce(p_correction, ''))) not between 5 and 5000 then
    raise exception 'INVALID_CORRECTION';
  end if;
  if v_prevention is not null and char_length(v_prevention) not between 5 and 5000 then
    raise exception 'INVALID_PREVENTION';
  end if;
  -- ขั้นรอลงนามผ่านการปิดประเด็นของ QA มาแล้ว ซึ่งต้องมีแนวทางป้องกัน จึงลบแนวทางป้องกันได้เฉพาะตอนรอ QA ติดตาม
  if v_prevention is null and v_ncr.status <> 'awaiting_followup' then
    raise exception 'NCR_EDIT_PREVENTION_REQUIRED';
  end if;
  -- กำหนดเสร็จต้องมีทั้งสองวัน (ระบบตั้งให้ตอนตอบเสมอ) ไม่ก่อนวันออกใบและไม่ไกลเกินจริง
  if p_correction_due is null or p_prevention_due is null
     or p_correction_due < v_ncr.issue_date or p_prevention_due < v_ncr.issue_date
     or p_correction_due > private.bangkok_today() + 3650 or p_prevention_due > private.bangkok_today() + 3650 then
    raise exception 'INVALID_DUE_DATE';
  end if;

  v_causes := private.ncr_edit_norm_array(p_causes);
  v_old := jsonb_build_object(
    'causes', to_jsonb(private.ncr_edit_norm_array(v_ncr.causes)), 'root_cause', v_ncr.root_cause, 'correction', v_ncr.correction,
    'correction_due', v_ncr.correction_due, 'prevention', v_ncr.prevention, 'prevention_due', v_ncr.prevention_due
  );
  v_new := jsonb_build_object(
    'causes', to_jsonb(v_causes), 'root_cause', trim(p_root_cause), 'correction', trim(p_correction),
    'correction_due', p_correction_due, 'prevention', v_prevention, 'prevention_due', p_prevention_due
  );
  v_changes := private.ncr_edit_write(v_ncr.id, 3::smallint, v_old, v_new, v_reason, v_employee.id);
  if v_changes = 0 then
    raise exception 'NCR_EDIT_NO_CHANGE';
  end if;

  update public.ncr_reports
  set causes = v_causes,
      root_cause = trim(p_root_cause),
      correction = trim(p_correction),
      correction_due = p_correction_due,
      prevention = v_prevention,
      prevention_due = p_prevention_due
  where id = v_ncr.id;

  v_reset := private.ncr_edit_after(v_ncr, 3::smallint, v_reason, v_employee.id, false);
  return jsonb_build_object('id', v_ncr.id, 'changed', v_changes, 'signoff_reset', v_reset, 'reopened', false);
end;
$$;

-- 7. ส่วนที่ 4: บันทึกการติดตามของ QA (พนักงานแผนก QA หลัง QA ติดตามแล้ว) -----------------------------
create or replace function public.app_ncr_edit_followup(
  p_ncr_id uuid,
  p_expected_updated_at timestamptz,
  p_reason text,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_employee public.employees%rowtype;
  v_ncr public.ncr_reports%rowtype;
  v_reason text;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_changes integer;
  v_reset boolean;
begin
  perform private.lab_only_block();
  v_employee := private.ncr_current_employee();
  v_ncr := private.ncr_edit_lock(p_ncr_id);

  if not private.is_qa_department(v_employee.department_id) then
    raise exception 'NOT_AUTHORIZED';
  end if;
  v_reason := private.ncr_edit_precheck(v_ncr, p_expected_updated_at, p_reason);
  -- ก่อน QA ติดตามใช้ฟอร์มติดตามปกติ (ตอนรอ QA ติดตามของใบที่เคยส่งกลับ ผลรอบใหม่ยังไม่เกิด) · ระหว่างรอข้อมูลเพิ่มเติมแก้ได้เฉพาะส่วนที่ 3
  if v_ncr.followed_up_at is null or v_ncr.status in ('awaiting_followup', 'awaiting_info') then
    raise exception 'NCR_EDIT_NOT_AVAILABLE';
  end if;

  if char_length(coalesce(p_note, '')) > 2000 then
    raise exception 'INVALID_NOTE';
  end if;
  -- ใบที่ QA ส่งกลับ (รอแผนกตอบ) ต้องมีบันทึกเหตุผลที่ส่งกลับเสมอ เหมือน app_ncr_followup
  if v_ncr.status = 'awaiting_response' and char_length(coalesce(v_note, '')) < 3 then
    raise exception 'NCR_RETURN_NOTE_REQUIRED';
  end if;

  v_changes := private.ncr_edit_write(v_ncr.id, 4::smallint,
    jsonb_build_object('followup_note', v_ncr.followup_note), jsonb_build_object('followup_note', v_note),
    v_reason, v_employee.id);
  if v_changes = 0 then
    raise exception 'NCR_EDIT_NO_CHANGE';
  end if;

  update public.ncr_reports set followup_note = v_note where id = v_ncr.id;

  v_reset := private.ncr_edit_after(v_ncr, 4::smallint, v_reason, v_employee.id, false);
  return jsonb_build_object('id', v_ncr.id, 'changed', v_changes, 'signoff_reset', v_reset, 'reopened', false);
end;
$$;

revoke all on function public.app_ncr_edit_report(uuid, timestamptz, text, text, text, text, text, text, text, numeric, numeric, numeric, numeric, text, text, text, text) from public, anon;
revoke all on function public.app_ncr_edit_disposition(uuid, timestamptz, text, text[], text, uuid[]) from public, anon;
revoke all on function public.app_ncr_edit_response(uuid, timestamptz, text, text[], text, text, text, date, date) from public, anon;
revoke all on function public.app_ncr_edit_followup(uuid, timestamptz, text, text) from public, anon;
grant execute on function public.app_ncr_edit_report(uuid, timestamptz, text, text, text, text, text, text, text, numeric, numeric, numeric, numeric, text, text, text, text) to authenticated;
grant execute on function public.app_ncr_edit_disposition(uuid, timestamptz, text, text[], text, uuid[]) to authenticated;
grant execute on function public.app_ncr_edit_response(uuid, timestamptz, text, text[], text, text, text, date, date) to authenticated;
grant execute on function public.app_ncr_edit_followup(uuid, timestamptz, text, text) to authenticated;
