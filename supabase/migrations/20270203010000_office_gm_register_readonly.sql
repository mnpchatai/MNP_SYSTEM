-- ระบบสำนักงาน: ให้ "ผู้จัดการทั่วไป" ดูทะเบียนอุปกรณ์ IT (itas) และทะเบียนสิทธิ์ผู้ใช้ (itua) แบบอ่านอย่างเดียว (เจ้าของตัดสิน 03/12/2026)
--
-- ผู้จัดการทั่วไป = พนักงาน active ไม่ถูกลบ ไม่ใช่บัญชีทดสอบ ที่ coalesce(acting_role_id, role_id) → roles.code = 'general_manager'
--   (แบบเดียวกับ private.office_notify_role ของ 20270201010000 · ตอนนี้คือ FANG ที่เป็น admin ทำหน้าที่แทน · เปลี่ยนคนในหน้า Admin ของระบบเพื่อน ไม่ต้องแก้โค้ด)
--
-- ขอบเขต (เจ้าของสั่งชัด):
--   1) อ่านได้: รายการ/หน้ารวมเครื่องคอม/ประวัติ (log+moves) ของ itas · รายการ/หน้าต่อคน/เมทริกซ์/โฟลเดอร์-โปรแกรม ของ itua
--   2) เขียนอะไรไม่ได้เลย: RPC เขียน/แก้/ตั้งค่า/ชนิด-ช่อง/ผูกบัญชี/นำเข้า ยังเรียก private.itas_require_admin / itua_require_admin (= itas_admins เท่านั้น) ไม่แตะ
--   3) ตู้เซฟห้ามแตะ: RPC ตู้เซฟ 3 ตัวยังเป็น itas_admins เท่านั้น + ผู้จัดการทั่วไปที่ไม่ใช่ itas_admins จะได้ข้อมูลอุปกรณ์แบบ "ตัดค่าลับ":
--        - itas_assets.secrets (ciphertext) ถูกแทนด้วย {} ในทุกรูปอุปกรณ์ (รายการ/ดูชิ้นเดียว/หน้ารวมเครื่อง)
--        - ประวัติ itas_asset_log (old_values/new_values คือทั้งแถว รวม secrets) ถูกตัดคีย์ secrets ออก
--        - ชื่อ/ป้ายของช่องลับในนิยามชนิด (app_itas_list_types) ยังคืน (ไม่ใช่ค่าลับ หน้าเว็บซ่อนเอง)
--      itas_admins ได้ข้อมูลเหมือนเดิมทุกบรรทัด (ฟังก์ชันที่ replace เปลี่ยนเฉพาะ: ด่านสิทธิ์ + ตัดค่าลับสำหรับผู้อ่านที่ไม่ใช่ itas_admins)
--   4) ไม่เปลี่ยนสิทธิ์ admin คนอื่น (THTWGOT ฯลฯ) · ไม่เปลี่ยน itas_admins · ไม่แตะ itar/itrp
--   5) โหมดทดสอบ: ผู้จัดการทั่วไป "ไม่มีสิทธิ์" ในโหมดทดสอบ (ใน session โหมดทดสอบ ผู้ทำรายการ = persona is_test ซึ่งไม่เคยเป็นผู้จัดการทั่วไป)
--      = กติกาเดียวกับ #492 (office_is_system_admin / office_notify_role ไม่นับบัญชี is_test) · การ์ดจึงไม่ขึ้นในโหมดทดสอบ · itas_admins ใช้โหมดทดสอบตามเดิม
--
-- ตาราง RPC (public.app_itas_* / app_itua_* ทุกตัว ณ prod 03/12/2026) และสิทธิ์หลัง migration นี้:
--   ชนิด      RPC                                  ด่านสิทธิ์                      ผู้จัดการทั่วไป
--   อ่าน      app_itas_list_types                  itas_require_reader (ใหม่)      อ่านได้
--   อ่าน      app_itas_list_assets                 itas_require_reader             อ่านได้ (ตัดค่าลับ)
--   อ่าน      app_itas_get_asset                   itas_require_reader             อ่านได้ (ตัดค่าลับ)
--   อ่าน      app_itas_asset_history               itas_require_reader             อ่านได้ (ตัดค่าลับ)
--   อ่าน      app_itas_host_overview               itas_require_reader             อ่านได้ (ตัดค่าลับ)
--   อ่าน      app_itas_my_access                   ผู้ล็อกอิน (ไม่ raise)           คืน can_view/can_edit/read_only เพิ่ม (คีย์เดิมไม่เปลี่ยน)
--   อ่าน      app_itua_list_users                  itua_require_reader (ใหม่)      อ่านได้
--   อ่าน      app_itua_get_user                    itua_require_reader             อ่านได้
--   อ่าน      app_itua_matrix                      itua_require_reader             อ่านได้
--   อ่าน      app_itua_list_catalog                itua_require_reader             อ่านได้
--   เขียน     app_itas_save_type / save_asset      itas_require_admin (ไม่แก้)      ถูกปฏิเสธ
--   เขียน     app_itua_save_user / set_status / set_grants / add_email / close_email / save_folder / save_program   itua_require_admin (ไม่แก้)   ถูกปฏิเสธ
--   อ่าน(ผูก) app_itua_employee_options            itua_require_admin (ไม่แก้)      ถูกปฏิเสธ (ใช้ตอนแก้/ผูกบัญชี = งานเขียน)
--   ตู้เซฟ    app_itas_vault_get / vault_init / vault_rotate   itas_require_admin (ไม่แก้)   ถูกปฏิเสธ (ไม่คืน wrap/ciphertext ตู้เซฟใดๆ)
--   ล้างทดสอบ app_sandbox_purge_itas / app_sandbox_purge_itua  เฉพาะ admin ในโหมดทดสอบ (ไม่แก้)   ถูกปฏิเสธ
--   ทางอ้อม   app_itrp_part_changes_* (ใบแจ้งซ่อมเปลี่ยนชิ้นส่วน)  itas_require_admin + itwo_staff (ไม่แก้)   ถูกปฏิเสธ
--
-- สัญญา my_access ใหม่ {allowed, is_test, can_view, can_edit, read_only}:
--   itas_admins              → allowed true  · can_view true · can_edit true  · read_only false  (allowed เดิมไม่เปลี่ยนความหมาย = ใช้ทะเบียนแบบเต็ม)
--   ผู้จัดการทั่วไป           → allowed false · can_view true · can_edit false · read_only true   (allowed คงเป็น false เพื่อไม่ให้หน้าเว็บรุ่นเก่าที่ยังไม่รู้จัก read_only เปิดหน้าแก้ไขให้)
--   คนอื่น                   → ทุกคีย์ false
--
-- ฟังก์ชันที่ "replace" (md5 ของ prosrc บน prod ก่อนแก้ ดึง 03/12/2026 · ต้องเทียบซ้ำก่อน apply):
--   public.app_itas_list_types()                         72c0cbb292a09bb18c5ce63a58d5ab1b  (ต้นทาง 20261222010000)
--   public.app_itas_list_assets(text,text,text,text,integer,integer)   ef1e4c1900ce2269124680406f5e7d88  (20261222010000)
--   public.app_itas_get_asset(uuid)                      7716fbb2480799d6fc7f58d097ebfd47  (20261222010000)
--   public.app_itas_asset_history(uuid,integer)          52320ef042b2477155e38a4b05dd76e2  (20261225010000)
--   public.app_itas_host_overview(text,boolean)          df6f13f5045b0955e854e99f887bfb18  (20261222010000)
--   public.app_itas_my_access()                          58fa69d2a263151e7216138b6cb915fc  (20261222010000)
--   public.app_itua_list_users(text,text,text,text,integer,integer)    4d2dc4208287a57a35da5cc3e833e2e7  (20270105010000)
--   public.app_itua_get_user(uuid,integer)               00169223706caf03ca645cde32202b0f  (20270105010000)
--   public.app_itua_matrix(text,text,text,text,integer,integer)        011acda75a4c10ef84190e706ad13910  (20270105010000)
--   public.app_itua_list_catalog()                       8f4b117742d70817eb6b00f68686e714  (20270105010000)
--   ฟังก์ชันที่อ้างแต่ "ไม่แก้" (md5 ที่ prod เพื่ออ้างอิง): private.employee_working_role_code eb8123e471808e3b4194ff7e2d0264e7 (ของเพื่อน ต้องมีบน prod แล้ว ใช้ใน office_has_role) · private.itas_require_admin b3aefef3de7a3311f9f9fdf21a68951d · private.itua_require_admin ea2f666d9683e4c21d1b0f717313ab52
--     private.itas_is_it_admin 2b25edf1af0847dd7377871f21c24487 · private.itas_asset_json 13a5b07be8a31a5c4c082afa94601b9e · private.itas_actor / itua_actor a3951f32456f0f28dac3f0eb1fd8487a
-- ฟังก์ชันใหม่: private.office_has_role(uuid, text) · private.itas_is_register_reader(uuid) · private.itas_require_reader() · private.itua_require_reader()
--               private.itas_asset_view(public.itas_assets, boolean) · private.itas_strip_secrets(jsonb)
-- ไม่มีตาราง/trigger ใหม่ → ไม่ต้องแก้ sandbox_unguarded_tables · ACL ของ public.app_* คงเดิม (CREATE OR REPLACE: anon เรียกไม่ได้ authenticated เรียกได้)
--
-- ก่อน apply ที่ production: เช็ก migration ใหม่บน prod (ต้องไม่ใหม่กว่า 20270202010000 ซึ่งเป็นของ requester_edit_request), md5 ของ 10 ฟังก์ชันข้างบนต้องตรง
-- หลัง apply ตรวจ: ฟังก์ชันใหม่ secdef + search_path='' + ผู้ใช้เรียก private ไม่ได้ · my_access ของ IT3462 = can_edit true · my_access ของ FANG = read_only true · RPC เขียน/ตู้เซฟยังปฏิเสธ FANG
--
-- ย้อน (ไม่มีข้อมูลเปลี่ยน): นำนิยามเดิม 10 ฟังก์ชันกลับจากไฟล์ต้นทางข้างบน แล้ว
--   drop function private.itas_require_reader(); drop function private.itua_require_reader(); drop function private.itas_is_register_reader(uuid);
--   drop function private.itas_asset_view(public.itas_assets, boolean); drop function private.itas_strip_secrets(jsonb); drop function private.office_has_role(uuid, text);

-- 1. helper กลาง -----------------------------------------------------------------------------------------------
-- วิธีใช้: private.office_has_role(<employees.id>, 'general_manager') → true ถ้าบทบาทที่ทำงาน (coalesce(acting_role_id, role_id)) ของพนักงานคนนั้นคือบทบาทนี้
--   (active ไม่ถูกลบ ไม่ใช่บัญชีทดสอบ) · ไม่ผูกชื่อโมดูล โมดูลสำนักงานใดๆ ใช้ตัดสินสิทธิ์ตามบทบาทของระบบเพื่อนได้ · ไม่ให้สิทธิ์เขียนเอง ผู้เรียกต้องตัดสินว่าจะให้ทำอะไร
-- ประกอบจาก private.employee_working_role_code(uuid) ของเพื่อน (20261102010000_ncr_gm_signoff_admin_acting_role) ไม่คำนวณ acting role ซ้ำ
-- หมายเหตุสิทธิ์ (ตั้งใจ ตามกติกาบทบาทของระบบเพื่อน): บัญชี admin ตั้ง "ทำหน้าที่แทน" (acting role) ให้ตัวเองได้ผ่าน public.app_set_my_acting_role
--   ดังนั้น admin ที่ตั้ง acting role เป็น general_manager จะอ่านทะเบียนได้แบบอ่านอย่างเดียวด้วย · ไม่ได้สิทธิ์เขียน/ตู้เซฟเพิ่ม
create or replace function private.office_has_role(p_employee_id uuid, p_role_code text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.employee_working_role_code(p_employee_id) = p_role_code, false)
    and exists (
      select 1
      from public.employees e
      where e.id = p_employee_id
        and e.is_active
        and e.deleted_at is null
        and not e.is_test
    )
$$;
revoke all on function private.office_has_role(uuid, text) from public, anon, authenticated;

-- อ่านทะเบียนอุปกรณ์/ทะเบียนสิทธิ์ได้ = ผู้อยู่ใน itas_admins (เขียนได้ด้วย) หรือผู้จัดการทั่วไป (อ่านอย่างเดียว)
create or replace function private.itas_is_register_reader(p_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.itas_is_it_admin(p_employee_id) or private.office_has_role(p_employee_id, 'general_manager')
$$;
revoke all on function private.itas_is_register_reader(uuid) from public, anon, authenticated;

-- ข้อความปฏิเสธคงเดิมทุกตัวอักษร (หน้าเว็บ/test เดิมอ้างข้อความนี้)
-- ด่านของ RPC "อ่าน" ของ itas (คู่กับ itas_require_admin ที่ยังใช้กับ RPC เขียน/ตู้เซฟ) · คืนแถวพนักงาน
create or replace function private.itas_require_reader()
returns public.employees
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
begin
  v_actor := private.itas_actor();
  if not private.itas_is_register_reader(v_actor.id) then
    raise exception 'เฉพาะผู้ดูแลงาน IT เท่านั้นที่ใช้ทะเบียนอุปกรณ์ได้' using errcode = 'insufficient_privilege';
  end if;
  return v_actor;
end;
$$;
revoke all on function private.itas_require_reader() from public, anon, authenticated;

-- ด่านของ RPC "อ่าน" ของ itua (ใช้ allowlist เดียวกับ itas) · คืนแถวพนักงาน
create or replace function private.itua_require_reader()
returns public.employees
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
begin
  v_actor := private.itua_actor();
  if not private.itas_is_register_reader(v_actor.id) then
    raise exception 'เฉพาะผู้ดูแลงาน IT เท่านั้นที่ใช้ทะเบียนสิทธิ์ผู้ใช้ได้' using errcode = 'insufficient_privilege';
  end if;
  return v_actor;
end;
$$;
revoke all on function private.itua_require_reader() from public, anon, authenticated;

-- ตัดคีย์ secrets ออกจากรูป JSON ของแถวอุปกรณ์ (ใช้กับประวัติ itas_asset_log ซึ่งเก็บทั้งแถว) · null คง null
create or replace function private.itas_strip_secrets(p_values jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when p_values is null then null else p_values - 'secrets' end
$$;
revoke all on function private.itas_strip_secrets(jsonb) from public, anon, authenticated;

-- รูป JSON ของอุปกรณ์สำหรับผู้อ่าน: p_with_secrets = true → เหมือน private.itas_asset_json ทุกบรรทัด · false → secrets เป็น {} (ไม่คืน ciphertext)
create or replace function private.itas_asset_view(p_asset public.itas_assets, p_with_secrets boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_with_secrets then private.itas_asset_json(p_asset)
              else private.itas_asset_json(p_asset) || jsonb_build_object('secrets', '{}'::jsonb) end
$$;
revoke all on function private.itas_asset_view(public.itas_assets, boolean) from public, anon, authenticated;

-- 2. RPC อ่านของ itas (เปลี่ยนเฉพาะด่านสิทธิ์ + ตัดค่าลับสำหรับผู้ที่ไม่ใช่ itas_admins) ---------------------------------
-- ชนิดอุปกรณ์ (ต้นทาง 20261222010000) · นิยามช่องลับคืนแค่ชื่อ/ป้าย ไม่มีค่า
CREATE OR REPLACE FUNCTION public.app_itas_list_types()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor public.employees%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itas_require_reader();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'code', t.code, 'name', t.name, 'reg_prefix', t.reg_prefix, 'has_device_code', t.has_device_code,
             'fields', t.fields, 'sort', t.sort, 'is_active', t.is_active, 'updated_at', t.updated_at,
             'asset_count', (select count(*)::integer from public.itas_assets a where a.is_test = t.is_test and a.type_code = t.code)
           ) order by t.sort, t.code), '[]'::jsonb)
    from public.itas_types t
    where t.is_test = v_actor.is_test);
end;
$$;

-- รายการอุปกรณ์ (ต้นทาง 20261222010000) · ผู้จัดการทั่วไปได้ secrets = {}
CREATE OR REPLACE FUNCTION public.app_itas_list_assets(p_type_code text DEFAULT NULL::text, p_search text DEFAULT NULL::text, p_status text DEFAULT NULL::text, p_host_code text DEFAULT NULL::text, p_limit integer DEFAULT 1000, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor public.employees%rowtype;
  v_can_edit boolean;
  v_type text := upper(private.itas_clean(p_type_code));
  v_search text := lower(private.itas_clean(p_search));
  v_status text := private.itas_clean(p_status);
  v_host text := upper(private.itas_clean(p_host_code));
  v_result jsonb;
begin
  perform private.lab_only_block();
  v_actor := private.itas_require_reader();
  v_can_edit := private.itas_is_it_admin(v_actor.id);
  if v_status is not null and v_status not in ('in_use', 'spare', 'broken', 'retired') then
    raise exception 'สถานะต้องเป็น ใช้งาน สำรอง ชำรุด หรือ ยกเลิกใช้งาน' using errcode = 'check_violation';
  end if;
  if p_limit is null or p_limit not between 1 and 2000 then
    raise exception 'จำนวนที่ขอต่อครั้งต้องอยู่ระหว่าง 1–2000' using errcode = 'check_violation';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'ตำแหน่งเริ่มต้องไม่ติดลบ' using errcode = 'check_violation';
  end if;
  -- f = แถวที่ตรงเงื่อนไข (เก็บแค่ id + คีย์เรียง) · หน้าที่ขอ = limit/offset จาก f แล้วค่อยดึงแถวเต็มมาแปลงเป็น JSON
  with f as (
    select a.id, coalesce(a.device_code, a.reg_no, a.name, '') as sort_key
    from public.itas_assets a
    where a.is_test = v_actor.is_test
      and (v_type is null or a.type_code = v_type)
      and (v_status is null or a.status = v_status)
      and (v_host is null or a.host_code = v_host)
      and (v_search is null
           or position(v_search in lower(coalesce(a.name, ''))) > 0
           or position(v_search in lower(coalesce(a.model, ''))) > 0
           or position(v_search in lower(coalesce(a.serial, ''))) > 0
           or position(v_search in lower(coalesce(a.reg_no, ''))) > 0
           or position(v_search in lower(coalesce(a.device_code, ''))) > 0
           or position(v_search in lower(coalesce(a.host_code, ''))) > 0)
  ),
  pg as (
    select f.id, f.sort_key from f order by f.sort_key, f.id limit p_limit offset p_offset
  )
  select jsonb_build_object(
           'total', (select count(*)::integer from f),
           'items', coalesce((
             select jsonb_agg(private.itas_asset_view(a, v_can_edit) order by pg.sort_key, pg.id)
             from pg join public.itas_assets a on a.id = pg.id), '[]'::jsonb))
  into v_result;
  return v_result;
end;
$$;

-- อุปกรณ์ชิ้นเดียว (ต้นทาง 20261222010000)
CREATE OR REPLACE FUNCTION public.app_itas_get_asset(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor public.employees%rowtype;
  v_can_edit boolean;
  v_asset public.itas_assets%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itas_require_reader();
  v_can_edit := private.itas_is_it_admin(v_actor.id);
  select * into v_asset from public.itas_assets a where a.id = p_id and a.is_test = v_actor.is_test;
  if v_asset.id is null then
    raise exception 'ไม่พบอุปกรณ์นี้' using errcode = 'check_violation';
  end if;
  return private.itas_asset_view(v_asset, v_can_edit);
end;
$$;

-- ประวัติอุปกรณ์ (ต้นทาง 20261225010000) · ผู้จัดการทั่วไปได้ old_values/new_values ที่ตัดคีย์ secrets
CREATE OR REPLACE FUNCTION public.app_itas_asset_history(p_id uuid, p_limit integer DEFAULT 200)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor public.employees%rowtype;
  v_can_edit boolean;
begin
  perform private.lab_only_block();
  v_actor := private.itas_require_reader();
  v_can_edit := private.itas_is_it_admin(v_actor.id);
  if p_limit is null or p_limit not between 1 and 500 then
    raise exception 'จำนวนที่ขอต่อครั้งต้องอยู่ระหว่าง 1–500' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.itas_assets a where a.id = p_id and a.is_test = v_actor.is_test) then
    raise exception 'ไม่พบอุปกรณ์นี้' using errcode = 'check_violation';
  end if;
  return jsonb_build_object(
    'asset_id', p_id,
    'log', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', l.id, 'action', l.action, 'actor_employee_no', e.employee_no, 'actor_full_name', e.first_name || ' ' || e.last_name,
               'old_values', case when v_can_edit then l.old_values else private.itas_strip_secrets(l.old_values) end,
               'new_values', case when v_can_edit then l.new_values else private.itas_strip_secrets(l.new_values) end, 'created_at', l.created_at,
               'source_request_id', l.source_request_id, 'source_doc_no', l.source_doc_no
             ) order by l.id desc), '[]'::jsonb)
      from (select * from public.itas_asset_log x where x.asset_id = p_id and x.is_test = v_actor.is_test order by x.id desc limit p_limit) l
      join public.employees e on e.id = l.actor_id),
    'moves', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', m.id, 'from_host', m.from_host, 'to_host', m.to_host, 'from_slot', m.from_slot, 'to_slot', m.to_slot,
               'from_status', m.from_status, 'to_status', m.to_status,
               'actor_employee_no', e.employee_no, 'actor_full_name', e.first_name || ' ' || e.last_name, 'created_at', m.created_at,
               'source_request_id', m.source_request_id, 'source_doc_no', m.source_doc_no
             ) order by m.id desc), '[]'::jsonb)
      from (select * from public.itas_asset_moves x where x.asset_id = p_id and x.is_test = v_actor.is_test order by x.id desc limit p_limit) m
      join public.employees e on e.id = m.actor_id)
  );
end;
$$;

-- หน้ารวมเครื่อง (ต้นทาง 20261222010000)
CREATE OR REPLACE FUNCTION public.app_itas_host_overview(p_host_code text, p_include_retired boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor public.employees%rowtype;
  v_can_edit boolean;
  v_host text := upper(private.itas_clean(p_host_code));
  v_device public.itas_assets%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itas_require_reader();
  v_can_edit := private.itas_is_it_admin(v_actor.id);
  if v_host is null then
    raise exception 'กรุณาระบุรหัสเครื่อง' using errcode = 'check_violation';
  end if;
  if char_length(v_host) > 50 then
    raise exception 'รหัสเครื่องต้องไม่เกิน 50 ตัวอักษร' using errcode = 'check_violation';
  end if;
  select * into v_device from public.itas_assets a where a.is_test = v_actor.is_test and a.device_code = v_host;
  return jsonb_build_object(
    'host_code', v_host,
    'device', case when v_device.id is null then null else private.itas_asset_view(v_device, v_can_edit) end,
    'groups', (
      select coalesce(jsonb_agg(g.obj order by g.sort, g.code), '[]'::jsonb)
      from (
        select t.sort, t.code,
               jsonb_build_object('type_code', t.code, 'type_name', t.name,
                                  'items', jsonb_agg(private.itas_asset_view(a, v_can_edit) order by a.slot nulls last, a.reg_no nulls last, a.id)) as obj
        from public.itas_assets a
        join public.itas_types t on t.is_test = a.is_test and t.code = a.type_code
        where a.is_test = v_actor.is_test and a.host_code = v_host
          and (v_device.id is null or a.id <> v_device.id)
          and (coalesce(p_include_retired, true) or a.status <> 'retired')
        group by t.sort, t.code, t.name
      ) g),
    'total_parts', (
      select count(*)::integer from public.itas_assets a
      where a.is_test = v_actor.is_test and a.host_code = v_host
        and (v_device.id is null or a.id <> v_device.id)
        and (coalesce(p_include_retired, true) or a.status <> 'retired'))
  );
end;
$$;

-- สิทธิ์ทะเบียน (ต้นทาง 20261222010000) · คีย์เดิม allowed/is_test ไม่เปลี่ยนความหมาย · เพิ่ม can_view / can_edit / read_only
create or replace function public.app_itas_my_access()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_can_edit boolean;
  v_can_view boolean;
begin
  perform private.lab_only_block();
  v_actor := private.itas_actor();
  v_can_edit := private.itas_is_it_admin(v_actor.id);
  v_can_view := private.itas_is_register_reader(v_actor.id);
  return jsonb_build_object(
    'allowed', v_can_edit,
    'is_test', v_actor.is_test,
    'can_view', v_can_view,
    'can_edit', v_can_edit,
    'read_only', v_can_view and not v_can_edit);
end;
$$;

-- 3. RPC อ่านของ itua (เปลี่ยนเฉพาะด่านสิทธิ์) ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_itua_list_users(p_search text DEFAULT NULL::text, p_department_code text DEFAULT NULL::text, p_division text DEFAULT NULL::text, p_status text DEFAULT NULL::text, p_limit integer DEFAULT 1000, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor public.employees%rowtype;
  v_search text := lower(private.itua_clean(p_search));
  v_dept text := upper(private.itua_clean(p_department_code));
  v_division text := private.itua_clean(p_division);
  v_status text := private.itua_clean(p_status);
  v_result jsonb;
begin
  perform private.lab_only_block();
  v_actor := private.itua_require_reader();
  if v_division is not null and v_division not in ('office', 'factory', 'manager', 'office_indesign') then
    raise exception 'ฝ่ายต้องเป็น สำนักงาน โรงงาน ผู้จัดการ หรือ สำนักงาน (InDesign)' using errcode = 'check_violation';
  end if;
  if v_status is not null and v_status not in ('active', 'resigned') then
    raise exception 'สถานะต้องเป็น ใช้งาน หรือ ลาออก' using errcode = 'check_violation';
  end if;
  if p_limit is null or p_limit not between 1 and 2000 then
    raise exception 'จำนวนที่ขอต่อครั้งต้องอยู่ระหว่าง 1–2000' using errcode = 'check_violation';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'ตำแหน่งเริ่มต้องไม่ติดลบ' using errcode = 'check_violation';
  end if;
  with f as (
    select u.id, u.auth_id as sort_key
    from public.itua_users u
    where u.is_test = v_actor.is_test
      and (v_dept is null or u.department_code = v_dept)
      and (v_division is null or u.division = v_division)
      and (v_status is null or u.status = v_status)
      and (v_search is null
           or position(v_search in lower(u.auth_id)) > 0
           or position(v_search in lower(coalesce(u.name_th, ''))) > 0
           or position(v_search in lower(coalesce(u.name_en, ''))) > 0
           or exists (select 1 from public.itua_emails m where m.user_id = u.id and m.status = 'active' and position(v_search in m.address) > 0))
  ),
  pg as (
    select f.id, f.sort_key from f order by f.sort_key, f.id limit p_limit offset p_offset
  )
  select jsonb_build_object(
           'total', (select count(*)::integer from f),
           'items', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id', u.id, 'auth_id', u.auth_id, 'name_th', u.name_th, 'name_en', u.name_en,
                      'department_code', u.department_code, 'division', u.division, 'internet', u.internet, 'status', u.status,
                      'granted_doc_no', u.granted_doc_no, 'granted_on', u.granted_on, 'updated_at', u.updated_at,
                      'folder_r', (select count(*)::integer from public.itua_folder_grants g where g.user_id = u.id and g.level = 'R'),
                      'folder_f', (select count(*)::integer from public.itua_folder_grants g where g.user_id = u.id and g.level = 'F'),
                      'program_count', (select count(*)::integer from public.itua_program_grants g where g.user_id = u.id),
                      'internal_email', (select m.address from public.itua_emails m where m.user_id = u.id and m.kind = 'internal' and m.status = 'active' limit 1),
                      'email_count', (select count(*)::integer from public.itua_emails m where m.user_id = u.id and m.status = 'active')
                    ) order by pg.sort_key, pg.id)
             from pg join public.itua_users u on u.id = pg.id), '[]'::jsonb))
  into v_result;
  return v_result;
end;
$$;

CREATE OR REPLACE FUNCTION public.app_itua_get_user(p_id uuid, p_log_limit integer DEFAULT 200)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor public.employees%rowtype;
  v_user public.itua_users%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itua_require_reader();
  if p_log_limit is null or p_log_limit not between 1 and 500 then
    raise exception 'จำนวนประวัติที่ขอต่อครั้งต้องอยู่ระหว่าง 1–500' using errcode = 'check_violation';
  end if;
  select * into v_user from public.itua_users u where u.id = p_id and u.is_test = v_actor.is_test;
  if v_user.id is null then
    raise exception 'ไม่พบผู้ใช้นี้' using errcode = 'check_violation';
  end if;
  return jsonb_build_object(
    'user', private.itua_user_json(v_user),
    'folders', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'folder_id', f.id, 'code', f.code, 'name', f.name, 'is_active', f.is_active, 'level', g.level, 'updated_at', g.updated_at
             ) order by f.sort, f.code), '[]'::jsonb)
      from public.itua_folder_grants g join public.itua_folders f on f.id = g.folder_id
      where g.user_id = v_user.id),
    'emails', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', m.id, 'address', m.address, 'kind', m.kind, 'status', m.status, 'created_at', m.created_at, 'updated_at', m.updated_at
             ) order by (m.status = 'active') desc, (m.kind = 'internal') desc, m.created_at, m.id), '[]'::jsonb)
      from public.itua_emails m where m.user_id = v_user.id),
    'programs', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'program_id', p.id, 'code', p.code, 'name', p.name, 'is_active', p.is_active, 'note', g.note, 'updated_at', g.updated_at
             ) order by p.sort, p.code), '[]'::jsonb)
      from public.itua_program_grants g join public.itua_programs p on p.id = g.program_id
      where g.user_id = v_user.id),
    'log', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', l.id, 'entity', l.entity, 'entity_id', l.entity_id, 'entity_code', l.entity_code, 'action', l.action, 'reason', l.reason,
               'actor_employee_no', e.employee_no, 'actor_full_name', e.first_name || ' ' || e.last_name,
               'old_values', l.old_values, 'new_values', l.new_values,
               'source_request_id', l.source_request_id, 'source_doc_no', l.source_doc_no, 'created_at', l.created_at
             ) order by l.id desc), '[]'::jsonb)
      from (select * from public.itua_log x where x.user_id = v_user.id and x.is_test = v_actor.is_test order by x.id desc limit p_log_limit) l
      join public.employees e on e.id = l.actor_id),
    'acknowledgements', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', a.id, 'request_id', a.request_id, 'acknowledged_by_employee_no', e.employee_no,
               'acknowledged_by_full_name', e.first_name || ' ' || e.last_name, 'acknowledged_at', a.acknowledged_at,
               'snapshot', a.snapshot, 'policy_version', a.policy_version
             ) order by a.id desc), '[]'::jsonb)
      from (select * from public.itua_acknowledgements x where x.user_id = v_user.id and x.is_test = v_actor.is_test order by x.id desc limit 20) a
      join public.employees e on e.id = a.acknowledged_by)
  );
end;
$$;

CREATE OR REPLACE FUNCTION public.app_itua_matrix(p_search text DEFAULT NULL::text, p_department_code text DEFAULT NULL::text, p_division text DEFAULT NULL::text, p_status text DEFAULT NULL::text, p_limit integer DEFAULT 1000, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor public.employees%rowtype;
  v_search text := lower(private.itua_clean(p_search));
  v_dept text := upper(private.itua_clean(p_department_code));
  v_division text := private.itua_clean(p_division);
  v_status text := private.itua_clean(p_status);
  v_result jsonb;
begin
  perform private.lab_only_block();
  v_actor := private.itua_require_reader();
  if v_division is not null and v_division not in ('office', 'factory', 'manager', 'office_indesign') then
    raise exception 'ฝ่ายต้องเป็น สำนักงาน โรงงาน ผู้จัดการ หรือ สำนักงาน (InDesign)' using errcode = 'check_violation';
  end if;
  if v_status is not null and v_status not in ('active', 'resigned') then
    raise exception 'สถานะต้องเป็น ใช้งาน หรือ ลาออก' using errcode = 'check_violation';
  end if;
  if p_limit is null or p_limit not between 1 and 2000 then
    raise exception 'จำนวนที่ขอต่อครั้งต้องอยู่ระหว่าง 1–2000' using errcode = 'check_violation';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'ตำแหน่งเริ่มต้องไม่ติดลบ' using errcode = 'check_violation';
  end if;
  with f as (
    select u.id, u.auth_id as sort_key
    from public.itua_users u
    where u.is_test = v_actor.is_test
      and (v_dept is null or u.department_code = v_dept)
      and (v_division is null or u.division = v_division)
      and (v_status is null or u.status = v_status)
      and (v_search is null
           or position(v_search in lower(u.auth_id)) > 0
           or position(v_search in lower(coalesce(u.name_th, ''))) > 0
           or position(v_search in lower(coalesce(u.name_en, ''))) > 0
           or exists (select 1 from public.itua_emails m where m.user_id = u.id and m.status = 'active' and position(v_search in m.address) > 0))
  ),
  pg as (
    select f.id, f.sort_key from f order by f.sort_key, f.id limit p_limit offset p_offset
  )
  select jsonb_build_object(
           'folders', (
             select coalesce(jsonb_agg(jsonb_build_object(
                      'id', fo.id, 'code', fo.code, 'name', fo.name, 'description', fo.description, 'sort', fo.sort
                    ) order by fo.sort, fo.code), '[]'::jsonb)
             from public.itua_folders fo where fo.is_test = v_actor.is_test and fo.is_active),
           'total', (select count(*)::integer from f),
           'rows', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'user_id', u.id, 'auth_id', u.auth_id, 'name_th', u.name_th, 'name_en', u.name_en,
                      'department_code', u.department_code, 'division', u.division, 'status', u.status, 'internet', u.internet,
                      'levels', coalesce((
                        select jsonb_object_agg(fo.code, g.level)
                        from public.itua_folder_grants g join public.itua_folders fo on fo.id = g.folder_id
                        where g.user_id = u.id and fo.is_active), '{}'::jsonb)
                    ) order by pg.sort_key, pg.id)
             from pg join public.itua_users u on u.id = pg.id), '[]'::jsonb))
  into v_result;
  return v_result;
end;
$$;

CREATE OR REPLACE FUNCTION public.app_itua_list_catalog()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_actor public.employees%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itua_require_reader();
  return jsonb_build_object(
    'folders', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', f.id, 'code', f.code, 'name', f.name, 'description', f.description, 'sort', f.sort, 'is_active', f.is_active,
               'grant_count', (select count(*)::integer from public.itua_folder_grants g where g.folder_id = f.id), 'updated_at', f.updated_at
             ) order by f.sort, f.code), '[]'::jsonb)
      from public.itua_folders f where f.is_test = v_actor.is_test),
    'programs', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', p.id, 'code', p.code, 'name', p.name, 'sort', p.sort, 'is_active', p.is_active,
               'grant_count', (select count(*)::integer from public.itua_program_grants g where g.program_id = p.id), 'updated_at', p.updated_at
             ) order by p.sort, p.code), '[]'::jsonb)
      from public.itua_programs p where p.is_test = v_actor.is_test));
end;
$$;

