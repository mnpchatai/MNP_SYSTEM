-- ============================================================================
-- ใบแจ้งซ่อม IT (itrp): รายการแนะนำรหัสเครื่อง/อุปกรณ์ในฟอร์มส่งงาน รวมทะเบียนอุปกรณ์เต็ม (itas_assets)
-- ----------------------------------------------------------------------------
-- ที่มา: ช่อง "รหัสเครื่อง" ของฟอร์มส่งงานแนะนำรหัสจาก app_itrp_list_devices ซึ่งอ่านแค่ทะเบียนอย่างย่อ itrp_devices (123 เครื่อง)
--        อุปกรณ์อื่นในทะเบียนเต็ม (เช่น อุปกรณ์เครือข่าย AP2026001) ไม่อยู่ในคำแนะนำ ผู้ดูแลงานต้องจำรหัสเอง
--
-- สิ่งที่ทำ: เพิ่มฟังก์ชันใหม่ 1 ตัว (ไม่แก้ฟังก์ชันเดิม ไม่มีตารางใหม่ ไม่แตะ private.sandbox_unguarded_tables)
--   public.app_itrp_device_suggestions() -> (code, label, source)
--     รวม 3 แหล่ง (รหัสซ้ำเหลือแถวเดียว เลือกแหล่งที่ label ละเอียดกว่าก่อน):
--       itas    = ทะเบียนอุปกรณ์เต็ม itas_assets ที่ยังไม่ยกเลิกใช้งาน · code = รหัสอุปกรณ์ (device_code) หรือถ้าไม่มีใช้เลขทะเบียน (reg_no)
--                 label = ชนิด (ตัดส่วนอังกฤษในวงเล็บ) · ชื่อ · รุ่น · ถ้าแถวนี้ไม่มีทั้งชื่อและรุ่น (เช่น เครื่องคอมในทะเบียนเต็มส่วนใหญ่)
--                 และรหัสเดียวกันอยู่ในทะเบียนอย่างย่อด้วย จะต่อชื่อ CPU ของทะเบียนอย่างย่อท้ายป้าย
--       itrp    = ทะเบียนเครื่องอย่างย่อ itrp_devices ที่ยังไม่ยกเลิกใช้งาน · label = ชนิด · ชื่อ CPU
--       history = รหัสที่มีประวัติการซ่อมแต่ไม่อยู่ในทะเบียนใดเลย (ทั้งสองทะเบียน ไม่ว่าสถานะใด) · label = "มีประวัติการซ่อม"
--     โหมดจริง/ทดสอบแยกตามผู้เรียก (is_test) · เรียงตามรหัส · ไม่เกิน 3,000 แถว
--
-- ความปลอดภัย:
--   - สิทธิ์เท่ากับ app_itrp_list_devices ทุกประการ: ผู้ดูแลงาน IT, ผู้อนุมัติขั้น IT หรือหัวหน้า IT (itwo_staff) เท่านั้น · anon เรียกไม่ได้
--   - คืนเฉพาะรหัสกับป้ายสั้น ๆ ไม่อ่านและไม่คืน: ชื่อผู้ใช้เครื่อง, แผนก, serial, ราคา, สถานที่, attrs, ช่องลับ (secrets), IP, ชื่อบัญชี
--     (หมายเหตุ: ชื่อเครื่อง/รุ่นเป็นข้อความที่ผู้ดูแลทะเบียนกรอกเองในช่อง name/model ของอุปกรณ์ ไม่ใช่ข้อมูลผู้ใช้)
--   - SECURITY DEFINER + search_path = '' · มี private.lab_only_block() เหมือนฟังก์ชัน itrp ทั้งหมด
--
-- ลำดับ deploy: หน้าเว็บเรียกฟังก์ชันนี้ก่อน ถ้าฐานข้อมูลยังไม่มี (PGRST202 / 42883) จะใช้ app_itrp_list_devices เดิมเงียบ ๆ
--   จึง merge หน้าเว็บก่อน apply ได้โดยไม่เสียหาย
--
-- ย้อน: drop function public.app_itrp_device_suggestions();
-- ============================================================================

do $$
begin
  if to_regprocedure('public.app_itrp_list_devices(text, boolean)') is null then
    raise exception 'ไม่พบ app_itrp_list_devices กรุณา apply 20261218010000_itrp_repair_history.sql ก่อน';
  end if;
  if to_regclass('public.itas_assets') is null or to_regclass('public.itas_types') is null then
    raise exception 'ไม่พบทะเบียนอุปกรณ์ IT (itas_assets) กรุณา apply 20261222010000_itas_asset_register.sql ก่อน';
  end if;
  if to_regprocedure('private.itrp_history_rows(boolean, text)') is null or to_regprocedure('private.itrp_is_it_viewer(uuid)') is null then
    raise exception 'ไม่พบฟังก์ชันช่วยของโมดูลใบแจ้งซ่อม กรุณา apply migration ก่อนหน้าของ itrp ให้ครบ';
  end if;
end;
$$;

create or replace function public.app_itrp_device_suggestions()
returns table(code text, label text, source text)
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
  -- สิทธิ์เดียวกับ app_itrp_list_devices (ข้อความเดียวกัน หน้าเว็บแสดงตามที่ได้)
  if not (private.itrp_is_it_admin(v_actor.id) or private.itrp_is_it_approver(v_actor.id) or private.itrp_is_it_viewer(v_actor.id)) then
    raise exception 'เฉพาะผู้ดูแลงาน IT และผู้อนุมัติขั้น IT เท่านั้นที่ดูทะเบียนเครื่องได้' using errcode = 'insufficient_privilege';
  end if;
  return query
  with itas_rows as (
    -- ทะเบียนเต็ม: รหัสอุปกรณ์ก่อน ไม่มีก็ใช้เลขทะเบียน · ถ้ารหัสหนึ่งตรงกับสองแถว (device_code ของแถวหนึ่ง = reg_no ของอีกแถว) เอาแถวที่มี device_code
    select coalesce(a.device_code, a.reg_no) as c,
           left(concat_ws(' · ',
             nullif(btrim(split_part(t.name, ' (', 1)), ''),
             nullif(btrim(a.name), ''),
             case when a.model is distinct from a.name then nullif(btrim(a.model), '') end), 120) as l,
           (nullif(btrim(a.name), '') is not null or nullif(btrim(a.model), '') is not null) as has_detail,
           row_number() over (partition by coalesce(a.device_code, a.reg_no) order by (a.device_code is not null) desc, a.id) as rn
    from public.itas_assets a
    join public.itas_types t on t.is_test = a.is_test and t.code = a.type_code
    where a.is_test = v_actor.is_test
      and a.status <> 'retired'
      and coalesce(a.device_code, a.reg_no) is not null
  ),
  itrp_rows as (
    select d.code as c,
           nullif(btrim(d.cpu_name), '') as cpu,
           left(concat_ws(' · ',
             case d.kind when 'computer' then 'คอมพิวเตอร์' when 'laptop' then 'โน้ตบุ๊ก' when 'monitor' then 'จอภาพ'
                         when 'printer' then 'เครื่องพิมพ์' when 'ups' then 'เครื่องสำรองไฟ' else 'อื่นๆ' end,
             nullif(btrim(d.cpu_name), '')), 120) as l
    from public.itrp_devices d
    where d.is_test = v_actor.is_test and d.status <> 'retired'
  ),
  history_rows as (
    -- รหัสที่มีแต่ในประวัติ: ไม่เสนอถ้าอยู่ในทะเบียนใดก็ตาม (รวมที่ยกเลิกใช้งานแล้ว ไม่ให้เครื่องที่เลิกใช้โผล่กลับมา)
    select distinct h.h_device_code as c
    from private.itrp_history_rows(v_actor.is_test, null) h
    where not exists (select 1 from public.itrp_devices d where d.is_test = v_actor.is_test and d.code = h.h_device_code)
      and not exists (select 1 from public.itas_assets a
                      where a.is_test = v_actor.is_test and (a.device_code = h.h_device_code or a.reg_no = h.h_device_code))
  ),
  merged as (
    -- ทะเบียนเต็มที่ไม่มีชื่อ/รุ่น แต่ทะเบียนอย่างย่อมีชื่อ CPU ของรหัสเดียวกัน → ต่อ CPU ท้ายป้าย (แหล่งยังเป็น itas)
    select i.c,
           case when i.has_detail or r.cpu is null then i.l else left(concat_ws(' · ', i.l, r.cpu), 120) end as l,
           'itas'::text as s, 1 as prio
    from itas_rows i left join itrp_rows r on r.c = i.c
    where i.rn = 1
    union all
    select r.c, r.l, 'itrp'::text, 2 from itrp_rows r
    union all
    select h.c, 'มีประวัติการซ่อม'::text, 'history'::text, 3 from history_rows h
  ),
  ranked as (
    select m.c, m.l, m.s, row_number() over (partition by m.c order by m.prio) as rk
    from merged m
  )
  select k.c, k.l, k.s
  from ranked k
  where k.rk = 1
  order by k.c collate "C"
  limit 3000;
end;
$$;

-- สิทธิ์เรียก: เฉพาะผู้ล็อกอินแล้ว (สิทธิ์ตามบทบาทตรวจในฟังก์ชัน)
revoke all on function public.app_itrp_device_suggestions() from public, anon;
grant execute on function public.app_itrp_device_suggestions() to authenticated;
