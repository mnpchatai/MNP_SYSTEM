-- ผู้ดูแลระบบจัดการแผนกเองได้: เพิ่ม / แก้ไข / ปิด-เปิดใช้งาน / ลบ
--
-- ก่อนหน้านี้ตาราง public.departments แก้ได้เฉพาะด้วย migration (ไม่มี RPC และ authenticated อ่านได้อย่างเดียว)
-- migration นี้เพิ่ม RPC ของผู้ดูแลระบบ (role admin) 4 ตัว โดยไม่แก้ตาราง/RLS/policy ของ departments
--
--   app_admin_list_departments()        รายการแผนกทั้ง active/inactive + จำนวนพนักงาน + ธงว่าแก้ชื่อย่อ/ปิด/ลบได้ไหมพร้อมเหตุผลภาษาไทย
--   app_admin_save_department(...)      p_id เป็น null = เพิ่มแผนกใหม่ ไม่เป็น null = แก้ไข
--   app_admin_set_department_active()   ปิด/เปิดใช้งาน (ปิดไม่ได้ถ้ายังมีพนักงาน active หรือคำร้องเปิดบัญชีที่รออนุมัติ)
--   app_admin_delete_department()       ลบถาวร เฉพาะแผนกที่ไม่มีอะไรอ้างอิงเลย
--
-- กติกา
--   * ชื่อย่อ (code) 2–6 ตัว A-Z/0-9 ขึ้นต้นด้วยตัวอักษร ไม่ซ้ำ (ไม่สนตัวพิมพ์) · name_en ว่าง = ใช้ name_th
--   * ปิดใช้งานไม่ได้เมื่อ: มีพนักงาน active / มีคำร้องเปิดบัญชีรออนุมัติ / เป็น request_types.owning_department_id ของประเภทที่ยังเปิดใช้งาน /
--     มีใบที่ยังไม่จบอ้างแผนกอยู่ (requests, itwo_work_orders, itrp_requests, itar_requests) / รหัสแผนกอยู่ในรายการล็อกของระบบ
--   * ชื่อย่อแก้ได้/ลบได้เฉพาะเมื่อ "ไม่มีการอ้างอิง" คือไม่มีแถวใดชี้มาที่แผนกนี้ทั้งทาง FK
--     (ไล่จาก pg_constraint ทุกตาราง ตารางใหม่ในอนาคตนับให้อัตโนมัติ) และทางข้อความรหัสแผนกที่ไม่ใช่ FK
--     (document_counters, itua_users, rf_labour_rates, private.department_notification_modules)
--     และรหัสที่โค้ดของระบบเขียนชื่อไว้ตรง ๆ (private.department_system_codes) ล็อกไว้เสมอ
--     ตัวเลือกเครื่องจักร "สร้างใหม่"/"ไม่มี" (machines.is_placeholder) ที่ไม่มีใครอ้างถึง ไม่นับเป็นการอ้างอิง และถูกลบไปพร้อมแผนก
--   * is_repair_site = true จะเติมตัวเลือกเครื่องจักร "สร้างใหม่"/"ไม่มี" ให้แผนก (เหมือน migration 20261017040000)
--   * ทุกการเปลี่ยนแปลงเขียน public.audit_logs: CREATE_DEPARTMENT / UPDATE_DEPARTMENT / DEACTIVATE_DEPARTMENT /
--     ACTIVATE_DEPARTMENT / DELETE_DEPARTMENT พร้อมค่าก่อน/หลัง
--   * โหมดทดสอบ (sandbox) เขียนไม่ได้: ตาราง departments มี sandbox_guard อยู่แล้ว RPC จึงเช็กก่อนและบอกเหตุผลเป็นภาษาไทย
--   * ตรวจสิทธิ์แบบเดียวกับ app_admin_set_holiday (private.is_admin_employee) + private.lab_only_block() บรรทัดแรก
--
-- ข้อควรรู้: นโยบาย departments_read ให้อ่านเฉพาะแถว is_active ปิดใช้งานแล้วเอกสารเก่าที่ join แผนกด้วย select ตรงจะไม่เห็นชื่อแผนก
-- (หน้า admin ของแผนกอ่านผ่าน RPC นี้ จึงเห็นครบ)
--
-- Rollback: drop function public.app_admin_list_departments(), public.app_admin_save_department(uuid, text, text, text, boolean),
--   public.app_admin_set_department_active(uuid, boolean), public.app_admin_delete_department(uuid);
--   drop function private.department_usage(uuid), private.department_usage_text(jsonb), private.department_status(uuid),
--   private.department_system_codes(), private.department_ensure_repair_machines(uuid), private.department_require_admin(boolean);
--   (แผนกที่เพิ่มด้วย RPC นี้ไม่ถูกลบ ถ้าต้องการให้ลบด้วย app_admin_delete_department ก่อน drop)

-- 1. รหัสแผนกที่โค้ดของระบบเขียนชื่อไว้ตรง ๆ (ล็อกไว้ แก้ชื่อย่อ/ปิด/ลบไม่ได้) ---------------------------------------
--    ไล่จาก grep ทั้ง repo (modules/, app.js, supabase/functions/, ฟังก์ชันปัจจุบันใน supabase/migrations/) ที่มีรหัสแผนกเป็นข้อความตรง ๆ
--    แต่ละรหัสถูกอ้างที่ (ตัวอย่างหลัก ไม่ใช่ทุกจุด):
--      AC AD BD EX HR MS PC SA SE SP  ตารางสำเนาถึงแผนกของฟอร์ม PP01-FM08 (CC_DEPARTMENT_GRID ใน modules/module-mg.js)
--                                     · AD ยังเป็นแผนกแจ้งซ่อม MT (module-mt.js) · AC ใช้ใน modules/module-qc.js, qc-model.js
--                                     · HR การ์ดระบบสำนักงาน (office-sections.js) · EX/SA ใน modules/bom-*.js, sa-pages.js
--                                     · SE ใน private.bom_add_change_jobs / bom_save_items / bom_save_jobs และ modules/bom-*.js, module-bom.js
--      BG GR PK PT RB                 แผนกผลิต: BOM (bom_*.dept / owner_dept เก็บรหัสเป็นข้อความ), ตารางผลิต (production-schedule.js, gantt-*.js),
--                                     ต้นทุน (cost-*.js), RubberFlow (rubberflow-*.js), อัตราค่าแรง (rf_labour_rates) และแผนกแจ้งซ่อม MT
--      ST WH SR                       คลัง: bom-*.js, module-st/wh/sr.js, rubberflow-*.js, แผนกแจ้งซ่อม MT, migration sync เครื่องจักร ST
--      QA                             ใบ NCR (ฟังก์ชัน private ของ ncr_* ที่ตรวจ d.code = 'QA', modules/module-ncr.js), module-qa.js
--      PP                             ตารางผลิต (ฟังก์ชัน private ใน 20261008010000_factory_gantt_schedule), bom-*.js, factory-kit.js
--      FT                             ผู้ช่วยผู้จัดการโรงงาน (20261008010000), ตัวนับเลขที่ FT-MGMT, แผนกแจ้งซ่อม MT
--      MT                             แผนกแจ้งซ่อม MT (module-mt.js), app.js
--      ID                             ตัวกรองแจ้งเตือน private.department_notification_allowed, modules/department-access.js, notify-email
--      IT                             ใบขอสิทธิ์ IT (ฟังก์ชัน private ของ itar_* ที่ตรวจ d.code = 'IT'), module-mg.js, itua
--      MGT                            บัญชีทดสอบ (persona) ของโหมดทดสอบสร้างโดยอ้างรหัสนี้ (20261005030000, itwo)
--    FIN OPS PUR ไม่ล็อก: พบเฉพาะข้อมูลตั้งต้น (seed) ไม่มีโค้ดอ้างรหัสตรง ๆ (แต่ถ้ามีข้อมูลใช้อยู่ก็ยังลบ/แก้ชื่อย่อไม่ได้ตามปกติ)
--    ตารางที่เก็บรหัสเป็นข้อความโดยไม่มี FK (bom_* บางตาราง, rf_labour_rates, itua_users ฯลฯ) ปลอดภัยเพราะรหัสที่ถูกใช้จริงล้วนอยู่ในรายการล็อกนี้
--    หรือถูกนับเป็นการอ้างอิงใน private.department_usage · พบรหัสใหม่ในโค้ดเมื่อไรให้เพิ่มที่นี่ด้วย migration ถัดไป
create or replace function private.department_system_codes()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['AC', 'AD', 'BD', 'BG', 'EX', 'FT', 'GR', 'HR', 'ID', 'IT', 'MGT', 'MS', 'MT',
               'PC', 'PK', 'PP', 'PT', 'QA', 'RB', 'SA', 'SE', 'SP', 'SR', 'ST', 'WH']
$$;
revoke all on function private.department_system_codes() from public, anon, authenticated;

-- 2. ที่ที่อ้างถึงแผนกนี้ (jsonb array ของ {label, count} เฉพาะที่มากกว่า 0) ---------------------------------------
create or replace function private.department_usage(p_department_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_ref record;
  v_count bigint;
  v_label text;
  v_machine_refs text;
  v_items jsonb := '[]'::jsonb;
begin
  select d.code into v_code from public.departments d where d.id = p_department_id;
  if v_code is null then
    return v_items;
  end if;

  -- เครื่องจักรที่ถูกอ้างถึงโดยตารางอื่น (ใบแจ้งซ่อม ฯลฯ) ไล่จาก FK ที่ชี้ machines
  select coalesce(string_agg(
           format('exists (select 1 from %s x where x.%I = m.id)', c.conrelid::regclass::text, a.attname),
           ' or '), 'false')
    into v_machine_refs
  from pg_catalog.pg_constraint c
  join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
  where c.contype = 'f' and c.confrelid = 'public.machines'::regclass;

  -- ทุก foreign key ที่ชี้มาที่ departments (ชี้ id หรือ code)
  for v_ref in
    select c.conrelid::regclass::text as table_name,
           a.attname::text as column_name,
           ra.attname::text as ref_column
    from pg_catalog.pg_constraint c
    join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    join pg_catalog.pg_attribute ra on ra.attrelid = c.confrelid and ra.attnum = c.confkey[1]
    where c.contype = 'f' and c.confrelid = 'public.departments'::regclass
    order by 1, 2
  loop
    if v_ref.table_name = 'public.machines' then
      -- ตัวเลือก "สร้างใหม่"/"ไม่มี" ที่ไม่มีใครอ้างถึงไม่นับ (ลบพร้อมแผนก) เครื่องจริงและตัวเลือกที่ถูกใช้แล้วนับ
      execute format(
        'select count(*) from public.machines m where m.department_id = $1 and (not m.is_placeholder or %s)',
        v_machine_refs)
        into v_count using p_department_id;
    elsif v_ref.ref_column = 'code' then
      execute format('select count(*) from %s where %I = $1', v_ref.table_name, v_ref.column_name)
        into v_count using v_code;
    else
      execute format('select count(*) from %s where %I = $1', v_ref.table_name, v_ref.column_name)
        into v_count using p_department_id;
    end if;
    if v_count > 0 then
      v_label := case v_ref.table_name
        when 'public.employees' then 'พนักงาน'
        when 'public.account_requests' then 'คำร้องเปิดบัญชี'
        when 'public.requests' then 'ใบคำร้อง'
        when 'public.machines' then 'เครื่องจักร'
        when 'public.ncr_reports' then 'ใบ NCR'
        when 'public.ncr_responsibilities' then 'ความรับผิดชอบ NCR'
        when 'public.request_types' then 'ประเภทคำร้อง'
        when 'public.approval_steps' then 'ขั้นอนุมัติ'
        when 'public.itwo_work_orders' then 'ใบสั่งงาน IT'
        when 'public.itrp_requests' then 'ใบแจ้งซ่อม IT'
        when 'public.itar_requests' then 'ใบขอสิทธิ์ IT'
        else case when v_ref.table_name like 'public.bom\_%' then 'ข้อมูล BOM' else v_ref.table_name end
      end;
      v_items := v_items || jsonb_build_array(jsonb_build_object('label', v_label, 'count', v_count));
    end if;
  end loop;

  -- ตารางที่เก็บ "รหัสแผนก" เป็นข้อความโดยไม่มี FK (เปลี่ยนรหัสแล้วจะหลุดจากแผนกนี้)
  -- ใบคำร้องที่ส่งสำเนาถึงแผนกนี้ (requests.cc_department_ids เป็น uuid[] ไม่มี FK)
  select count(*) into v_count from public.requests r where p_department_id = any (r.cc_department_ids);
  if v_count > 0 then
    v_items := v_items || jsonb_build_array(jsonb_build_object('label', 'ใบคำร้องที่ส่งสำเนาถึงแผนกนี้', 'count', v_count));
  end if;
  -- ใบขอสิทธิ์ IT ที่ระบุแผนกของผู้ใช้เป็นรหัสข้อความ (ไม่มี FK)
  select count(*) into v_count from public.itar_requests ir where upper(ir.subject_department_code) = v_code;
  if v_count > 0 then
    v_items := v_items || jsonb_build_array(jsonb_build_object('label', 'ใบขอสิทธิ์ IT (แผนกของผู้ใช้)', 'count', v_count));
  end if;
  select count(*) into v_count from public.document_counters where department_code = v_code;
  if v_count > 0 then
    v_items := v_items || jsonb_build_array(jsonb_build_object('label', 'ตัวนับเลขที่เอกสาร', 'count', v_count));
  end if;
  select count(*) into v_count from private.department_notification_modules where department_code = v_code;
  if v_count > 0 then
    v_items := v_items || jsonb_build_array(jsonb_build_object('label', 'ตัวกรองการแจ้งเตือนของแผนก', 'count', v_count));
  end if;
  select count(*) into v_count from public.itua_users where upper(department_code) = v_code;
  if v_count > 0 then
    v_items := v_items || jsonb_build_array(jsonb_build_object('label', 'ทะเบียนสิทธิ์ผู้ใช้ IT', 'count', v_count));
  end if;
  select count(*) into v_count from public.rf_labour_rates where upper(department_code) = v_code;
  if v_count > 0 then
    v_items := v_items || jsonb_build_array(jsonb_build_object('label', 'อัตราค่าแรง', 'count', v_count));
  end if;

  return v_items;
end;
$$;
revoke all on function private.department_usage(uuid) from public, anon, authenticated;

create or replace function private.department_usage_text(p_usage jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(string_agg((e.item ->> 'label') || ' ' || (e.item ->> 'count'), ', ' order by e.ord), '')
  from jsonb_array_elements(p_usage) with ordinality as e(item, ord)
$$;
revoke all on function private.department_usage_text(jsonb) from public, anon, authenticated;

-- 3. สถานะของแผนกหนึ่ง: ใช้ร่วมกันทั้งรายการและทุกคำสั่งเขียน เพื่อให้ตัดสินใจจากกฎชุดเดียว ----------------------------
create or replace function private.department_status(p_department_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_dept public.departments%rowtype;
  v_usage jsonb;
  v_usage_text text;
  v_active_employees integer;
  v_pending_requests integer;
  v_owned_types integer;
  v_open_docs jsonb := '[]'::jsonb;
  v_open_text text;
  v_count bigint;
  v_is_system boolean;
  v_code_locked text;
  v_delete_blocked text;
  v_deactivate_blocked text;
begin
  select * into v_dept from public.departments d where d.id = p_department_id;
  if not found then
    return null;
  end if;

  v_usage := private.department_usage(p_department_id);
  v_usage_text := private.department_usage_text(v_usage);
  v_is_system := upper(v_dept.code) = any (private.department_system_codes());
  select count(*) into v_active_employees
  from public.employees e
  where e.department_id = p_department_id and e.is_active and e.deleted_at is null;
  select count(*) into v_pending_requests
  from public.account_requests ar
  where ar.department_id = p_department_id and ar.status = 'pending';

  select count(*) into v_owned_types
  from public.request_types rt
  where rt.owning_department_id = p_department_id and rt.is_active;

  -- ใบที่ยังไม่จบของแผนกนี้ (สถานะจบ: คำร้อง completed/rejected/cancelled/acknowledged · ใบสั่งงาน IT และใบแจ้งซ่อม IT received/rejected/cancelled ·
  -- ใบขอสิทธิ์ IT done/rejected/cancelled) · ใช้ "ไม่ใช่สถานะจบ" เพื่อให้สถานะใหม่ที่เพิ่มภายหลังนับเป็นใบที่ยังเปิดอยู่ไว้ก่อน
  select count(*) into v_count from public.requests r
  where r.department_id = p_department_id and r.status::text not in ('completed', 'rejected', 'cancelled', 'acknowledged');
  if v_count > 0 then
    v_open_docs := v_open_docs || jsonb_build_array(jsonb_build_object('label', 'ใบคำร้อง', 'count', v_count));
  end if;
  select count(*) into v_count from public.itwo_work_orders w
  where w.department_id = p_department_id and w.status not in ('received', 'rejected', 'cancelled');
  if v_count > 0 then
    v_open_docs := v_open_docs || jsonb_build_array(jsonb_build_object('label', 'ใบสั่งงาน IT', 'count', v_count));
  end if;
  select count(*) into v_count from public.itrp_requests t
  where t.department_id = p_department_id and t.status not in ('received', 'rejected', 'cancelled');
  if v_count > 0 then
    v_open_docs := v_open_docs || jsonb_build_array(jsonb_build_object('label', 'ใบแจ้งซ่อม IT', 'count', v_count));
  end if;
  select count(*) into v_count from public.itar_requests a
  where a.department_id = p_department_id and a.status not in ('done', 'rejected', 'cancelled');
  if v_count > 0 then
    v_open_docs := v_open_docs || jsonb_build_array(jsonb_build_object('label', 'ใบขอสิทธิ์ IT', 'count', v_count));
  end if;
  v_open_text := private.department_usage_text(v_open_docs);

  if v_is_system then
    v_code_locked := 'แก้ชื่อย่อไม่ได้ เพราะระบบใช้รหัส ' || v_dept.code || ' ในกติกาของระบบ';
    v_delete_blocked := 'ลบไม่ได้ เพราะระบบใช้รหัส ' || v_dept.code || ' ในกติกาของระบบ';
    v_deactivate_blocked := 'ปิดใช้งานไม่ได้ เพราะระบบใช้รหัส ' || v_dept.code || ' ในกติกาของระบบ';
  elsif jsonb_array_length(v_usage) > 0 then
    v_code_locked := 'แก้ชื่อย่อไม่ได้ เพราะมีข้อมูลใช้แผนกนี้อยู่แล้ว: ' || v_usage_text;
    v_delete_blocked := 'ลบไม่ได้ เพราะมีข้อมูลใช้แผนกนี้อยู่แล้ว: ' || v_usage_text || ' (ใช้ปิดใช้งานแทนได้)';
  end if;
  if v_deactivate_blocked is null then
    if v_active_employees > 0 then
      v_deactivate_blocked := 'ปิดใช้งานไม่ได้ เพราะยังมีพนักงานที่ใช้งานอยู่ ' || v_active_employees || ' คน (ย้ายแผนกหรือปิดบัญชีของเขาก่อน)';
    elsif v_pending_requests > 0 then
      v_deactivate_blocked := 'ปิดใช้งานไม่ได้ เพราะมีคำร้องเปิดบัญชีที่รออนุมัติ ' || v_pending_requests || ' รายการ';
    elsif v_owned_types > 0 then
      v_deactivate_blocked := 'ปิดใช้งานไม่ได้ เพราะเป็นแผนกเจ้าของประเภทคำร้องที่ยังเปิดใช้งานอยู่ ' || v_owned_types || ' ประเภท';
    elsif jsonb_array_length(v_open_docs) > 0 then
      v_deactivate_blocked := 'ปิดใช้งานไม่ได้ เพราะยังมีใบที่ยังไม่จบ: ' || v_open_text || ' (รอให้จบหรือยกเลิกก่อน)';
    end if;
  end if;

  return jsonb_build_object(
    'active_employee_count', v_active_employees,
    'usage', v_usage,
    'is_system_code', v_is_system,
    'code_locked_reason', v_code_locked,
    'delete_blocked_reason', v_delete_blocked,
    'deactivate_blocked_reason', v_deactivate_blocked
  );
end;
$$;
revoke all on function private.department_status(uuid) from public, anon, authenticated;

-- 4. ตัวช่วยเขียน ---------------------------------------------------------------------------------------------------
-- ตรวจผู้ดูแลระบบ + ไม่อยู่ในโหมดทดสอบ คืน id พนักงานของผู้เรียก
create or replace function private.department_require_admin(p_for_write boolean)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;
  v_actor := private.current_employee_id();
  if v_actor is null or not private.is_admin_employee(v_actor) then
    raise exception 'NOT_AUTHORIZED';
  end if;
  if p_for_write and (private.sandbox_persona()).id is not null then
    raise exception 'จัดการแผนกได้เฉพาะนอกโหมดทดสอบ กรุณาออกจากโหมดทดสอบก่อน' using errcode = 'check_violation';
  end if;
  return v_actor;
end;
$$;
revoke all on function private.department_require_admin(boolean) from public, anon, authenticated;

-- แผนกที่แจ้งซ่อมได้ต้องมีตัวเลือกเครื่องจักร "สร้างใหม่" กับ "ไม่มี" เสมอ ไม่งั้นผู้แจ้งเลือกเครื่องไม่ได้ (ดู 20260918020000)
create or replace function private.department_ensure_repair_machines(p_department_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.machines (code, name, department_id, is_placeholder, sort_order)
  select v.label, v.label, p_department_id, true, 9000 + v.ord
  from (values ('สร้างใหม่', 1), ('ไม่มี', 2)) as v(label, ord)
  where not exists (
    select 1 from public.machines m
    where m.department_id = p_department_id and m.is_placeholder and m.code = v.label
  )
$$;
revoke all on function private.department_ensure_repair_machines(uuid) from public, anon, authenticated;

-- 5. รายการแผนก -----------------------------------------------------------------------------------------------------
create or replace function public.app_admin_list_departments()
returns table (
  id uuid,
  code text,
  name_th text,
  name_en text,
  is_active boolean,
  is_repair_site boolean,
  active_employee_count integer,
  usage jsonb,
  can_change_code boolean,
  can_delete boolean,
  can_deactivate boolean,
  code_locked_reason text,
  delete_blocked_reason text,
  deactivate_blocked_reason text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.lab_only_block();
  perform private.department_require_admin(false);
  return query
  select d.id, d.code, d.name_th, d.name_en, d.is_active, d.is_repair_site,
         (s.st ->> 'active_employee_count')::integer,
         s.st -> 'usage',
         (s.st ->> 'code_locked_reason') is null,
         (s.st ->> 'delete_blocked_reason') is null,
         d.is_active and (s.st ->> 'deactivate_blocked_reason') is null,
         s.st ->> 'code_locked_reason',
         s.st ->> 'delete_blocked_reason',
         s.st ->> 'deactivate_blocked_reason',
         d.created_at, d.updated_at
  from public.departments d
  cross join lateral (select private.department_status(d.id) as st) s
  order by d.is_active desc, d.code;
end;
$$;
revoke all on function public.app_admin_list_departments() from public, anon;
grant execute on function public.app_admin_list_departments() to authenticated;

-- 6. เพิ่ม/แก้ไข ----------------------------------------------------------------------------------------------------
create or replace function public.app_admin_save_department(
  p_id uuid,
  p_code text,
  p_name_th text,
  p_name_en text,
  p_is_repair_site boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_name_th text := btrim(coalesce(p_name_th, ''));
  v_name_en text := btrim(coalesce(p_name_en, ''));
  v_repair boolean := coalesce(p_is_repair_site, false);
  v_before public.departments%rowtype;
  v_status jsonb;
  v_id uuid;
begin
  perform private.lab_only_block();
  v_actor := private.department_require_admin(true);

  if v_code !~ '^[A-Z][A-Z0-9]{1,5}$' then
    raise exception 'ชื่อย่อแผนกต้องเป็นตัวอักษรภาษาอังกฤษพิมพ์ใหญ่หรือตัวเลข 2–6 ตัว และขึ้นต้นด้วยตัวอักษร' using errcode = 'check_violation';
  end if;
  if char_length(v_name_th) not between 1 and 120 or v_name_th ~ '[[:cntrl:]]' then
    raise exception 'ชื่อแผนก (ไทย) ต้องมี 1–120 ตัวอักษร' using errcode = 'check_violation';
  end if;
  if v_name_en = '' then
    v_name_en := v_name_th;
  end if;
  if char_length(v_name_en) > 120 or v_name_en ~ '[[:cntrl:]]' then
    raise exception 'ชื่อแผนก (อังกฤษ) ต้องไม่เกิน 120 ตัวอักษร' using errcode = 'check_violation';
  end if;

  if p_id is null then
    if exists (select 1 from public.departments d where upper(d.code) = v_code) then
      raise exception 'ชื่อย่อแผนก % ถูกใช้แล้ว', v_code using errcode = 'unique_violation';
    end if;
    begin
      insert into public.departments (code, name_th, name_en, is_active, is_repair_site)
      values (v_code, v_name_th, v_name_en, true, v_repair)
      returning id into v_id;
    exception when unique_violation then
      raise exception 'ชื่อย่อแผนก % ถูกใช้แล้ว', v_code using errcode = 'unique_violation';
    end;
    if v_repair then
      perform private.department_ensure_repair_machines(v_id);
    end if;
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
    values (v_actor, 'CREATE_DEPARTMENT', 'departments', v_id::text, jsonb_build_object(
      'after', jsonb_build_object('code', v_code, 'name_th', v_name_th, 'name_en', v_name_en,
                                  'is_active', true, 'is_repair_site', v_repair)));
    return v_id;
  end if;

  select * into v_before from public.departments d where d.id = p_id for update;
  if not found then
    raise exception 'ไม่พบแผนกที่ต้องการแก้ไข' using errcode = 'no_data_found';
  end if;

  if v_code <> v_before.code then
    v_status := private.department_status(p_id);
    if v_status ->> 'code_locked_reason' is not null then
      raise exception '%', v_status ->> 'code_locked_reason' using errcode = 'foreign_key_violation';
    end if;
    if exists (select 1 from public.departments d where upper(d.code) = v_code and d.id <> p_id) then
      raise exception 'ชื่อย่อแผนก % ถูกใช้แล้ว', v_code using errcode = 'unique_violation';
    end if;
  end if;

  if v_code = v_before.code and v_name_th = v_before.name_th and v_name_en = v_before.name_en
     and v_repair = v_before.is_repair_site then
    return p_id;
  end if;

  begin
    update public.departments
    set code = v_code, name_th = v_name_th, name_en = v_name_en, is_repair_site = v_repair
    where id = p_id;
  exception when unique_violation then
    raise exception 'ชื่อย่อแผนก % ถูกใช้แล้ว', v_code using errcode = 'unique_violation';
  end;
  if v_repair then
    perform private.department_ensure_repair_machines(p_id);
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (v_actor, 'UPDATE_DEPARTMENT', 'departments', p_id::text, jsonb_build_object(
    'before', jsonb_build_object('code', v_before.code, 'name_th', v_before.name_th, 'name_en', v_before.name_en,
                                 'is_active', v_before.is_active, 'is_repair_site', v_before.is_repair_site),
    'after', jsonb_build_object('code', v_code, 'name_th', v_name_th, 'name_en', v_name_en,
                                'is_active', v_before.is_active, 'is_repair_site', v_repair)));
  return p_id;
end;
$$;
revoke all on function public.app_admin_save_department(uuid, text, text, text, boolean) from public, anon;
grant execute on function public.app_admin_save_department(uuid, text, text, text, boolean) to authenticated;

-- 7. ปิด/เปิดใช้งาน --------------------------------------------------------------------------------------------------
create or replace function public.app_admin_set_department_active(p_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_dept public.departments%rowtype;
  v_status jsonb;
begin
  perform private.lab_only_block();
  v_actor := private.department_require_admin(true);
  if p_active is null then
    raise exception 'ต้องระบุว่าจะเปิดหรือปิดใช้งาน' using errcode = 'check_violation';
  end if;

  select * into v_dept from public.departments d where d.id = p_id for update;
  if not found then
    raise exception 'ไม่พบแผนกที่ต้องการ' using errcode = 'no_data_found';
  end if;
  if v_dept.is_active = p_active then
    return;
  end if;

  if not p_active then
    v_status := private.department_status(p_id);
    if v_status ->> 'deactivate_blocked_reason' is not null then
      raise exception '%', v_status ->> 'deactivate_blocked_reason' using errcode = 'foreign_key_violation';
    end if;
  end if;

  update public.departments set is_active = p_active where id = p_id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (v_actor, case when p_active then 'ACTIVATE_DEPARTMENT' else 'DEACTIVATE_DEPARTMENT' end,
          'departments', p_id::text, jsonb_build_object(
    'code', v_dept.code,
    'before', jsonb_build_object('is_active', v_dept.is_active),
    'after', jsonb_build_object('is_active', p_active)));
end;
$$;
revoke all on function public.app_admin_set_department_active(uuid, boolean) from public, anon;
grant execute on function public.app_admin_set_department_active(uuid, boolean) to authenticated;

-- 8. ลบถาวร ---------------------------------------------------------------------------------------------------------
create or replace function public.app_admin_delete_department(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_dept public.departments%rowtype;
  v_status jsonb;
begin
  perform private.lab_only_block();
  v_actor := private.department_require_admin(true);

  select * into v_dept from public.departments d where d.id = p_id for update;
  if not found then
    raise exception 'ไม่พบแผนกที่ต้องการลบ' using errcode = 'no_data_found';
  end if;

  v_status := private.department_status(p_id);
  if v_status ->> 'delete_blocked_reason' is not null then
    raise exception '%', v_status ->> 'delete_blocked_reason' using errcode = 'foreign_key_violation';
  end if;

  -- ตัวเลือก "สร้างใหม่"/"ไม่มี" ที่ไม่มีใครอ้างถึง (ผ่านการตรวจใน department_usage แล้ว) ลบไปพร้อมแผนก
  delete from public.machines where department_id = p_id and is_placeholder;
  delete from public.departments where id = p_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (v_actor, 'DELETE_DEPARTMENT', 'departments', p_id::text, jsonb_build_object(
    'before', jsonb_build_object('code', v_dept.code, 'name_th', v_dept.name_th, 'name_en', v_dept.name_en,
                                 'is_active', v_dept.is_active, 'is_repair_site', v_dept.is_repair_site)));
end;
$$;
revoke all on function public.app_admin_delete_department(uuid) from public, anon;
grant execute on function public.app_admin_delete_department(uuid) to authenticated;
