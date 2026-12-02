-- ============================================================================
-- แผนผลิต (Gantt) เฟส 4 ขั้น M1: ฝ่ายขายอ่านข้อมูลที่เครื่องคำนวณแผนผลิตใช้ (อ่านอย่างเดียว) · ผู้จัดการทั่วไปเป็นผู้แก้กลุ่มเครื่อง
-- เจ้าของตัดสิน 2026-12-02
--   B) หน้าของฝ่ายขาย (SA) แสดง "วันเสร็จคาดการณ์" ต่อใบ = วันเสร็จของใบที่เครื่องคำนวณแผนผลิต (modules/production-schedule.js) คำนวณในเบราว์เซอร์ของฝ่ายขาย
--      ฝ่ายขายจึงต้องอ่านข้อมูลเข้าเครื่องคำนวณได้: คิวที่รอทำ แผนที่จัดไว้ กลุ่มเครื่อง / ค่าตั้งต้นของชิ้น / OT และนาทีต่อ kg ของ RB
--      ฝ่ายขายไม่ได้หน้าแผนผลิต ประวัติการแก้ การแก้คิว หรือเหตุผล: ผู้เรียกที่เป็นฝ่ายขายอย่างเดียว (private.bom_can_sell และไม่ใช่ private.bom_can_read)
--      ได้ changes = [] · rights ทุกช่องเป็น false / ว่าง · OT ไม่มีเหตุผล · ไม่มีรายการเครื่อง · บันทึกไม่ได้ (app_gantt_save / app_gantt_capacity_save ไม่เปลี่ยน = BOM_FORBIDDEN)
--      ไม่ส่งสูตร น้ำหนัก หรือราคา (app_gantt_rb_rates ส่งแค่นาทีต่อ kg ต่อคอมปาวด์เหมือนเดิม)
--   C) private.gantt_machine_writer: เพิ่มบทบาท general_manager (เท่ากับ factory_manager / assistant_factory_manager / admin: ทุกแผนกที่มีคิว)
--   ยังเป็นโหมดทดสอบเท่านั้น: ไม่แตะ private.bom_real_open() (false) และ private.bom_actor() · ไม่มีตารางใหม่ ไม่แก้ตาราง · anon ยังเรียกไม่ได้
--   ข้อมูลของ BOM ที่เครื่องคำนวณใช้ (ใบ งาน ชิ้นงาน BOM สูตรยาง) ฝ่ายขายอ่านจาก app_bom_master อยู่แล้วในโหมดทดสอบ (private.bom_reader: ทุก persona อ่านข้อมูลทดสอบได้)
--     จึงไม่แก้ private.bom_can_read / private.bom_reader · นอกโหมดทดสอบ (หลังเปิดใช้จริง) ฝ่ายขายยังอ่าน app_bom_master ไม่ได้ = เรื่องของการเปิดใช้จริง ไม่ใช่ไฟล์นี้
--
-- สิ่งที่แตะ (replace · ลายเซ็นเดิม · security definer · search_path '' · private.lab_only_block() · execute ให้ authenticated เท่านั้น ไม่ให้ anon)
--   private.gantt_machine_writer(public.employees, text)  จาก 20270126010000_gantt_machine_rights.sql (+ general_manager)
--   public.app_gantt_plan()                               จาก 20270126010000_gantt_machine_rights.sql (+ ผู้อ่านที่เป็นฝ่ายขาย)
--   public.app_gantt_capacity()                           จาก 20270126010000_gantt_machine_rights.sql (+ ผู้อ่านที่เป็นฝ่ายขาย)
--   public.app_gantt_rb_rates()                           จาก 20270114010000_gantt_plan_edits.sql (+ ผู้อ่านที่เป็นฝ่ายขาย · เนื้อหาคำตอบไม่เปลี่ยน)
--   ไม่แตะ: app_gantt_save / app_gantt_capacity_save (ด่านสิทธิ์ของสองตัวนี้ยังเป็น private.bom_can_read + สิทธิ์แก้ · ฝ่ายขาย = BOM_FORBIDDEN เหมือนเดิม
--     และผู้จัดการทั่วไปได้สิทธิ์เครื่องจักรผ่าน private.gantt_machine_writer ที่สองตัวนี้เรียกอยู่แล้ว)
--
-- ลำดับ deploy: apply migration นี้ที่ production (เมื่อผู้ใช้อนุมัติ) ก่อน merge หน้าเว็บที่แสดงวันเสร็จคาดการณ์ในหน้าฝ่ายขาย
--   หน้าเว็บใหม่กับฐานเก่า: ฝ่ายขายเรียก RPC แล้วได้ BOM_FORBIDDEN → เครื่องคำนวณใช้ลำดับตามกำหนดส่งแบบเฟส 1 (วันเสร็จคาดการณ์ยังแสดง แต่อาจต่างจากที่ฝ่ายวางแผนเห็น)
--     ผู้จัดการทั่วไปเห็นปุ่มตั้งค่ากลุ่มเครื่องได้เฉพาะเมื่อฐานข้อมูลบอกสิทธิ์ (rights) จึงไม่เห็นปุ่มจนกว่าจะ apply
--   ก่อน apply ที่ production: เทียบ md5(pg_get_functiondef(...)) ของสี่ฟังก์ชันที่ replace กับ stack ที่ apply ถึง 20270126010000_gantt_machine_rights.sql
--   (ส่วนที่ 0 ตรวจข้อความสำคัญของนิยามเดิมอีกชั้น) · migration รุ่นหลังที่ replace ฟังก์ชันเหล่านี้ต้องเริ่มจากนิยามของไฟล์นี้
--
-- Rollback (ยังเป็นข้อมูลทดสอบทั้งหมด · ไม่มีข้อมูลต้องย้อน): create or replace สี่ฟังก์ชันกลับเป็นนิยามต้นทางที่ระบุข้างบน (revoke / grant เดิมคงอยู่)
-- ============================================================================

-- 0. ตรวจฐานที่ migration นี้ต่อยอด ---------------------------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('private.gantt_machine_writer(public.employees,text)') is null or to_regprocedure('public.app_gantt_plan()') is null
     or to_regprocedure('public.app_gantt_capacity()') is null or to_regprocedure('public.app_gantt_rb_rates()') is null
     or to_regprocedure('private.gantt_queue_depts()') is null or to_regprocedure('private.gantt_queue(text,boolean)') is null then
    raise exception 'ไม่พบแผนผลิตเฟส 3.1 กรุณา apply 20270126010000_gantt_machine_rights.sql ก่อน';
  end if;
  if to_regprocedure('private.bom_actor()') is null or to_regprocedure('private.bom_test_mode()') is null
     or to_regprocedure('private.bom_can_read(public.employees)') is null or to_regprocedure('private.bom_can_sell(public.employees)') is null
     or to_regprocedure('private.bom_can_plan_orders(public.employees)') is null or to_regprocedure('private.bom_gr_is_head(public.employees,text)') is null
     or to_regprocedure('private.employee_role_code(uuid)') is null or to_regprocedure('private.lab_only_block()') is null then
    raise exception 'ไม่พบตัวช่วยของ BOM (bom_actor / bom_test_mode / bom_can_read / bom_can_sell / bom_can_plan_orders / bom_gr_is_head / employee_role_code / lab_only_block)';
  end if;
  if not exists (select 1 from public.roles r where r.code = 'general_manager') then
    raise exception 'ไม่พบบทบาท general_manager';
  end if;
  -- นิยามที่จะ replace ยังเป็นของ 20270126010000 / 20270114010000 (ข้อความสำคัญของสิทธิ์เดิม)
  if position('in (''factory_manager'', ''assistant_factory_manager'', ''admin'')' in pg_get_functiondef('private.gantt_machine_writer(public.employees,text)'::regprocedure)) = 0
     or position('''machineDepts''' in pg_get_functiondef('public.app_gantt_plan()'::regprocedure)) = 0
     or position('bom_can_sell' in pg_get_functiondef('public.app_gantt_plan()'::regprocedure)) > 0
     or position('jsonb_build_object(''pp'', v_pp, ''all'', v_all, ''depts'', to_jsonb(v_depts))' in pg_get_functiondef('public.app_gantt_capacity()'::regprocedure)) = 0
     or position('bom_can_sell' in pg_get_functiondef('public.app_gantt_capacity()'::regprocedure)) > 0
     or position('if not coalesce(private.bom_can_read(v_actor), false) then raise exception ''BOM_FORBIDDEN''; end if;' in pg_get_functiondef('public.app_gantt_rb_rates()'::regprocedure)) = 0 then
    raise exception 'นิยามของ app_gantt_* / gantt_machine_writer ไม่ใช่ของ 20270126010000 / 20270114010000 (มี migration อื่นแก้ไปแล้ว ต้องเริ่มจากนิยามล่าสุดแทน)';
  end if;
end $$;

-- 1. ผู้แก้กลุ่มเครื่องของแผนก (replace จาก 20270126010000 · + general_manager) ------------------------------------------------
-- แผนก p_dept ต้องเป็นแผนกที่มีคิว (RB GR PT BG PK) · หัวหน้าแผนกนั้น (private.bom_gr_is_head) หรือ factory_manager / assistant_factory_manager / general_manager / admin
-- ผู้ทำรายการว่าง (id null) = false · ฝ่ายวางแผน (แผนก PP) = false
create or replace function private.gantt_machine_writer(p_actor public.employees, p_dept text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_dept = any (private.gantt_queue_depts()), false)
     and (coalesce(private.bom_gr_is_head(p_actor, p_dept), false)
          or coalesce(private.employee_role_code(p_actor.id) in ('factory_manager', 'assistant_factory_manager', 'general_manager', 'admin'), false))
$$;
revoke all on function private.gantt_machine_writer(public.employees, text) from public, anon, authenticated;

-- 2. RPC กำลังการผลิต (replace จาก 20270126010000) ----------------------------------------------------------------------------------
-- อ่าน: { groups [{id, dept, name, units, machineIds, active, sort}] (รวมกลุ่มที่ปิดใช้) · items [{dept, itemCode, groupId}] ·
--        overtime [{groupId, date 'YYYY-MM-DD', hours, reason}] (work_date ตั้งแต่วันนี้ตามเวลาไทย - 35 วัน) ·
--        machines [{id, code, name, dept}] (เฉพาะแผนกที่ผู้เรียกแก้กลุ่มเครื่องได้ · ใช้งานอยู่ ไม่ใช่แถว placeholder · ไม่มีสิทธิ์แก้ = []) · rights {pp, all, depts} }
--   rights (เฟส 3.1): depts = แผนกที่ผู้เรียกแก้กลุ่มเครื่อง ค่าตั้งต้นของชิ้น และ OT ได้ (private.gantt_machine_writer ตามลำดับแผนก RB GR PT BG PK)
--     all = แก้ได้ทุกแผนก (ผู้จัดการโรงงาน / ผู้ช่วย / ผู้จัดการทั่วไป / admin) · pp = private.bom_can_plan_orders (เท่ากับ app_gantt_plan().rights.pp · สิทธิ์จัดคิว ไม่ใช่สิทธิ์เครื่องจักร)
--   ผู้อ่าน BOM (private.bom_can_read) หรือฝ่ายขาย (private.bom_can_sell · เฟส 4) · ข้อมูลของโหมดผู้เรียก
--   ฝ่ายขายอย่างเดียว (ไม่ใช่ผู้อ่าน BOM): OT ไม่มีช่อง reason · machines = [] · rights = {pp: false, all: false, depts: []}
create or replace function public.app_gantt_capacity()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_test boolean;
  v_reader boolean;
  v_pp boolean;
  v_depts text[];
  v_all boolean;
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
begin
  perform private.lab_only_block();
  v_actor := private.bom_actor();
  v_reader := coalesce(private.bom_can_read(v_actor), false);
  if not v_reader and not coalesce(private.bom_can_sell(v_actor), false) then raise exception 'BOM_FORBIDDEN'; end if;
  v_test := private.bom_test_mode();
  v_pp := v_reader and coalesce(private.bom_can_plan_orders(v_actor), false);
  select coalesce(array_agg(u.dept order by u.n), '{}'::text[]) into v_depts
  from unnest(private.gantt_queue_depts()) with ordinality as u(dept, n)
  where v_reader and private.gantt_machine_writer(v_actor, u.dept);
  v_all := cardinality(v_depts) = cardinality(private.gantt_queue_depts());

  return jsonb_build_object(
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', g.id, 'dept', g.dept, 'name', g.name, 'units', g.units, 'machineIds', to_jsonb(g.machine_ids), 'active', g.active, 'sort', g.sort)
        order by array_position(private.gantt_queue_depts(), g.dept), g.sort, g.name collate "C", g.id)
      from public.bom_machine_groups g
      where g.is_test = v_test), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('dept', m.dept, 'itemCode', m.item_code, 'groupId', m.group_id)
        order by array_position(private.gantt_queue_depts(), m.dept), m.item_code collate "C")
      from public.bom_item_machine_groups m
      where m.is_test = v_test), '[]'::jsonb),
    'overtime', coalesce((
      select jsonb_agg(jsonb_build_object('groupId', o.group_id, 'date', to_char(o.work_date, 'YYYY-MM-DD'), 'hours', trim_scale(o.hours))
                         || case when v_reader then jsonb_build_object('reason', o.reason) else '{}'::jsonb end
        order by o.work_date, o.group_id)
      from public.bom_group_overtime o
      where o.is_test = v_test and o.work_date >= v_today - 35), '[]'::jsonb),
    'machines', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'code', m.code, 'name', m.name, 'dept', d.code)
        order by array_position(v_depts, d.code), m.sort_order, m.code collate "C", m.id)
      from public.machines m
      join public.departments d on d.id = m.department_id
      where m.is_active and not m.is_placeholder and d.code = any (v_depts)), '[]'::jsonb),
    'rights', jsonb_build_object('pp', v_pp, 'all', v_all, 'depts', to_jsonb(v_depts)));
end;
$$;
revoke all on function public.app_gantt_capacity() from public, anon;
grant execute on function public.app_gantt_capacity() to authenticated;

-- 3. RPC แผนผลิต (replace จาก 20270126010000) ------------------------------------------------------------------------------------
-- อ่านแผน: { versions {RB..PK: รุ่น}, queues {RB..PK: [job_no ของงานที่รอทำตามลำดับ (private.gantt_queue)]}, plans [...], changes [...] ใหม่สุดก่อน 500 รายการ,
--            rights {pp, depts, machineDepts} }
--   ผู้อ่าน BOM (private.bom_can_read) หรือฝ่ายขาย (private.bom_can_sell · เฟส 4) · queues เป็นคิวเดียวกับที่ app_gantt_save ตรวจ (หน้าเว็บวาดและสร้าง p_order จากรายการนี้)
--   plans + machineGroupId (null = ตามค่าตั้งต้นของชิ้น) · changes + subject (แถวที่ไม่ใช่งาน: jobId / orderId = '')
--   rights: pp = private.bom_can_plan_orders (จัดคิว ตั้งด่วน ล็อกตำแหน่งได้ทุกแผนก) · depts = แผนกที่จัดคิวได้ (ฝ่ายวางแผน = ทุกแผนก · หัวหน้าแผนก = แผนกตัวเอง)
--     machineDepts (เฟส 3.1) = แผนกที่เปลี่ยนกลุ่มเครื่องของงานได้ (private.gantt_machine_writer)
--   ฝ่ายขายอย่างเดียว (ไม่ใช่ผู้อ่าน BOM): changes = [] (ไม่มีประวัติและเหตุผล) · rights = {pp: false, depts: [], machineDepts: []}
create or replace function public.app_gantt_plan()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_test boolean;
  v_reader boolean;
  v_pp boolean;
begin
  perform private.lab_only_block();
  v_actor := private.bom_actor();
  v_reader := coalesce(private.bom_can_read(v_actor), false);
  if not v_reader and not coalesce(private.bom_can_sell(v_actor), false) then raise exception 'BOM_FORBIDDEN'; end if;
  v_test := private.bom_test_mode();
  v_pp := v_reader and coalesce(private.bom_can_plan_orders(v_actor), false);
  return jsonb_build_object(
    'versions', (
      select jsonb_object_agg(u.dept, coalesce(q.version, 0))
      from unnest(private.gantt_queue_depts()) as u(dept)
      left join public.bom_plan_queues q on q.dept = u.dept and q.is_test = v_test),
    'queues', (
      select jsonb_object_agg(u.dept, coalesce((select jsonb_agg(g.job_no order by g.pos) from private.gantt_queue(u.dept, v_test) g), '[]'::jsonb))
      from unnest(private.gantt_queue_depts()) as u(dept)),
    'plans', coalesce((
      select jsonb_agg(jsonb_build_object(
          'jobId', j.job_no, 'dept', j.dept, 'rank', p.queue_rank, 'startNotBefore', to_char(p.start_not_before, 'YYYY-MM-DD'),
          'urgent', p.urgent, 'locked', p.locked, 'machineGroupId', p.machine_group_id)
        order by j.dept collate "C", p.queue_rank nulls last, j.job_no collate "C")
      from public.bom_job_plans p
      join public.bom_jobs j on j.id = p.job_pk and j.is_test = p.is_test
      where p.is_test = v_test), '[]'::jsonb),
    'changes', case when not v_reader then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object(
          'at', to_char(c.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'by', c.actor_name, 'dept', c.dept,
          'jobId', c.job_no, 'orderId', c.order_no, 'field', c.field, 'from', c.old_value, 'to', c.new_value, 'reason', c.reason,
          'subject', c.subject)
        order by c.created_at desc, c.seq desc)
      from (select * from public.bom_plan_changes h where h.is_test = v_test order by h.created_at desc, h.seq desc limit 500) c), '[]'::jsonb) end,
    'rights', jsonb_build_object(
      'pp', v_pp,
      'depts', coalesce((
        select jsonb_agg(u.dept order by u.n)
        from unnest(private.gantt_queue_depts()) with ordinality as u(dept, n)
        where v_reader and (v_pp or coalesce(private.bom_gr_is_head(v_actor, u.dept), false))), '[]'::jsonb),
      'machineDepts', coalesce((
        select jsonb_agg(u.dept order by u.n)
        from unnest(private.gantt_queue_depts()) with ordinality as u(dept, n)
        where v_reader and private.gantt_machine_writer(v_actor, u.dept)), '[]'::jsonb)));
end;
$$;
revoke all on function public.app_gantt_plan() from public, anon;
grant execute on function public.app_gantt_plan() to authenticated;

-- 4. นาทีมาตรฐานของ RB ต่อ kg (replace จาก 20270114010000 · เปลี่ยนเฉพาะด่านผู้เรียก) --------------------------------------------------
-- { rates [{compound, minutesPerKg}], missing [{compound, reason}] } · ผู้อ่าน BOM หรือฝ่ายขาย (เฟส 4)
--   ไม่ส่งสูตร น้ำหนักต่อชุดผสม นาทีรวม ราคา หรืออัตราค่าแรง · ชั่วโมง RB ของงาน = จำนวน × kg ต่อหน่วย × minutesPerKg ÷ 60 (หน้าเว็บ)
create or replace function public.app_gantt_rb_rates()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_test boolean;
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_out jsonb;
begin
  perform private.lab_only_block();
  v_actor := private.bom_actor();
  if not coalesce(private.bom_can_read(v_actor), false) and not coalesce(private.bom_can_sell(v_actor), false) then raise exception 'BOM_FORBIDDEN'; end if;
  v_test := private.bom_test_mode();

  with comp as (
    select c.code, btrim(c.recipe_id) as recipe_id
    from public.bom_compounds c
    where c.is_test = v_test and btrim(coalesce(c.recipe_id, '')) <> ''
  ),
  -- currentRevision: approved revision สูงสุด ไม่มีก็ draft สูงสุด ไม่มีก็ revision สูงสุด
  rec as (
    select cp.code, r.id as recipe_pk, r.product_code, r.items, r.batch_kg
    from comp cp
    left join lateral (
      select x.id, x.product_code, x.items, x.batch_kg
      from public.rf_recipes x
      where x.is_test = v_test and x.recipe_code = cp.recipe_id
      order by (x.status = 'approved') desc, (x.status = 'draft') desc, x.revision desc
      limit 1) r on true
  ),
  facts as (
    select rc.code, rc.recipe_pk,
      -- formulaCost().batchKg: แบบน้ำหนัก = ผลรวม kg ของบรรทัด (ติดลบนับ 0) · แบบ PHR = batch_kg · ปัด 9 ตำแหน่ง
      case when rc.recipe_pk is null then null
           when private.rf_items_by_weight(rc.items) then
             round((select coalesce(sum(greatest((e ->> 'kg')::numeric, 0)), 0) from jsonb_array_elements(rc.items) e), 9)
           else round(rc.batch_kg, 9) end as batch_kg,
      -- standardMinutes: ผลรวมนาทีของ 7 ขั้น (บรรทัดแรกของแต่ละขั้น · ไม่ใช่ตัวเลข / ติดลบนับ 0) ปัด 6 ตำแหน่ง · ไม่มีเวลามาตรฐาน = null
      case when st.steps is null then null
           else round((
             select coalesce(sum(m.minutes), 0)
             from unnest(private.rf_standard_steps()) as k(step)
             cross join lateral (
               select case when jsonb_typeof(s.e -> 'minutes') = 'number' then greatest((s.e ->> 'minutes')::numeric, 0) else 0 end as minutes
               from jsonb_array_elements(st.steps) with ordinality as s(e, n)
               where s.e ->> 'step' = k.step
               order by s.n
               limit 1) m), 6) end as minutes
    from rec rc
    -- standardAt: เวลามาตรฐานของรหัสสินค้าของสูตร ที่ effective_from ไม่เกินวันนี้ มากสุด ซ้ำวันใช้ created_at ล่าสุด
    left join lateral (
      select ss.steps
      from public.rf_station_standards ss
      where rc.recipe_pk is not null and rc.product_code <> '' and ss.is_test = v_test and ss.product_code = rc.product_code
        and ss.effective_from <= v_today and jsonb_typeof(ss.steps) = 'array'
      order by ss.effective_from desc, ss.created_at desc, ss.id desc
      limit 1) st on true
  ),
  judged as (
    select f.code, f.batch_kg, f.minutes,
      case when f.recipe_pk is null then 'no-recipe'
           when f.minutes is null or f.minutes <= 0 then 'no-standard'
           when f.batch_kg is null or f.batch_kg <= 0 then 'no-weight'
           else '' end as reason
    from facts f
  )
  select jsonb_build_object(
    'rates', coalesce(jsonb_agg(jsonb_build_object('compound', g.code, 'minutesPerKg', trim_scale(round(g.minutes / nullif(g.batch_kg, 0), 12)))
                                order by g.code collate "C") filter (where g.reason = ''), '[]'::jsonb),
    'missing', coalesce(jsonb_agg(jsonb_build_object('compound', g.code, 'reason', g.reason)
                                  order by g.code collate "C") filter (where g.reason <> ''), '[]'::jsonb))
  into v_out
  from judged g;
  return v_out;
end;
$$;
revoke all on function public.app_gantt_rb_rates() from public, anon;
grant execute on function public.app_gantt_rb_rates() to authenticated;
