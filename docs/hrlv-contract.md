# สัญญาฐานข้อมูลของโมดูล "ใบลาออนไลน์" (`hrlv_*`)

migration: `supabase/migrations/20270210010000_hrlv_leave_requests.sql` · ทดสอบ: `supabase/tests/database/hrlv_leave_requests.test.sql`
สเปกต้นทาง: `Work-Order/docs/hr-leave-spec.md` (เจ้าของตัดสิน 04/12/2026) · แทนฟอร์มกระดาษ HR-FM17 "ใบลาหยุดงาน" · **ขั้นนี้ = ฐานข้อมูลอย่างเดียว** (หน้าเว็บ `modules/hrlv-*.js` + เส้นทางแจ้งเตือน `/office/leave/<uuid>` ใน app.js/notify-email/notify-push ทำแยก)

โครงคัดจากใบสั่งงาน IT (`itwo_*`) · ทุก RPC เรียกผ่าน `sb.rpc('app_hrlv_…', { p_… })` ด้วย session ของผู้ใช้ (SECURITY DEFINER, anon เรียกไม่ได้) · ข้อความ error เป็นภาษาไทยแสดงให้ผู้ใช้เห็นตรง ๆ (`error.message`) · ตารางทั้งหมดปิดการเข้าถึงตรง (RLS deny-all + ไม่มี grant แม้แต่ service_role) · วันที่ส่งเป็น `YYYY-MM-DD` เวลาเป็น `HH:MM`

## บทบาทและสิทธิ์
| บทบาท | ที่มา | ทำอะไรได้ |
|---|---|---|
| พนักงานทุกคน | `employees` ที่ล็อกอิน (ต้องมีข้อมูล `hrlv_employee_profiles` ก่อนจึงยื่นได้) | ยื่นใบลา **ของตัวเอง** · ดูตัวอย่าง · ยกเลิกใบตัวเองขณะรออนุมัติ · แนบไฟล์ขณะรออนุมัติ · ดูยอดสิทธิ์/ทะเบียนรายปีของตัวเอง |
| ผู้จัดการแผนก | `roles.code = 'department_manager'` ของแผนกผู้ลา (**ผู้ช่วยไม่ได้**) | อนุมัติ/ไม่อนุมัติขั้นแผนก (ใครกดก่อนนับ) · เห็นใบของแผนกตัวเอง |
| HR | แถวใน `hrlv_staff` (seed = พนักงาน active แผนก code `HR`) | เห็นทุกใบ · อนุมัติขั้น HR · บันทึกใบแทนพนักงาน · ยกเลิกใบที่อนุมัติครบแล้ว · ตั้งค่าทั้งหมด (ประเภทลา กฎสิทธิ์ ข้อมูลพนักงาน ปรับสิทธิ์ รหัสฟอร์ม เลขถัดไป) · แนบไฟล์แทน |
| ผู้จัดการทั่วไป | `coalesce(acting_role_id, role_id)` = `general_manager` (แบบ #492: admin ตั้ง "ทำหน้าที่แทน" ได้ในหน้า Admin) | ขั้นสุดท้ายของพนักงาน**รายเดือน** |
| ผู้จัดการโรงงาน | `coalesce(acting_role_id, role_id)` = `factory_manager` (**ผู้ช่วยผู้จัดการโรงงานไม่ได้**) | ขั้นสุดท้ายของพนักงาน**รายวัน** |
| ผู้ดูแลระบบ (admin) | `roles.code = 'admin'` | เพิ่ม/ถอด HR ได้ (`app_hrlv_set_staff`) · **ไม่เห็นใบลา** (ข้อมูลส่วนบุคคล) |

- ผู้ลาอนุมัติ/ไม่อนุมัติใบของตัวเองไม่ได้ทุกกรณี · HR แก้สิทธิ์ HR ของตัวเอง/ถอดคนสุดท้ายไม่ได้ · ต้องเหลือ HR ที่ใช้งานอยู่ ≥ 1 คน
- การมองเห็นใบ (`private.hrlv_can_view`): ผู้ลา · ผู้บันทึกแทน · HR ทุกใบ · ผู้จัดการแผนกของแผนกผู้ลา · ผู้อนุมัติขั้นสุดท้ายของใบนั้น (รายเดือน = ผู้จัดการทั่วไป, รายวัน = ผู้จัดการโรงงาน) · ผู้ที่เคยทำรายการกับใบนั้น · คนอื่นได้ "ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้" (ไม่บอกว่ามีใบอยู่หรือไม่)
- anon / บัญชี lab-only เรียกไม่ได้ · พนักงานที่ไม่มีบัญชีใช้งานเรียกไม่ได้ (`กรุณาเข้าสู่ระบบ` / `ไม่พบบัญชีพนักงานที่เปิดใช้งาน …`)

## สถานะ + สายอนุมัติ
`status`: `pending_dept` → `pending_hr` → `pending_final` → `approved` · ปลายทางอื่น `rejected` (ไม่อนุมัติ ต้องมีเหตุผล) · `cancelled` (ต้องมีเหตุผล) · เปิดใหม่ไม่ได้ · ใบไม่ถูกลบ

| ขั้น | `step` | ผู้อนุมัติ | ข้ามขั้นเมื่อ (บันทึก event `*_skipped` ในชื่อผู้ลา พร้อมเหตุผล) |
|---|---|---|---|
| 1 แผนก | `dept` | `department_manager` ของแผนกผู้ลา | ผู้ลาเป็น department_manager เอง · แผนกไม่มี department_manager ที่ใช้งานอยู่ (ไปขั้น HR) |
| 2 HR | `hr` | `hrlv_staff` (ไม่ใช่ผู้ลา) | ผู้ลาเป็น HR และไม่มี HR คนอื่นเลย |
| 3 สุดท้าย | `final` | รายเดือน = general_manager · รายวัน = factory_manager | ผู้ลาเป็น general_manager เอง (จบที่ HR) · ผู้ลาเป็น factory_manager เอง → general_manager อนุมัติแทน (ไม่ข้าม) |

- "ขั้นถัดไป" ตัดสินตอนใบมาถึงขั้น (ไม่ใช่ตอนยื่น) จาก events — จุดตัดสินเดียวคือ `private.hrlv_step_state` ที่ RPC และ trigger แจ้งเตือนใช้ร่วมกัน
- ตอนยื่น ฐานข้อมูลตรวจว่าสายเดินได้: ต้องมี HR ที่ใช้งานอยู่ (คนอื่นที่ไม่ใช่ผู้ลา หรือผู้ลาเองเป็น HR) และมีผู้อนุมัติขั้นสุดท้ายที่ใช้งานอยู่ ไม่เช่นนั้นปฏิเสธ (ไม่มีใบค้างถาวร ไม่ออกเลขที่เอกสาร)
- ยกเลิก: ผู้ลาขณะรออนุมัติ (`pending_*`) · HR ยกเลิกใบ `approved` ได้ และยกเลิกใบที่ HR บันทึกแทนขณะยังรออนุมัติได้ (พนักงานอาจไม่มีบัญชี) · ใบ `approved` ผู้ลายกเลิกเองไม่ได้ ("ใบลาที่อนุมัติครบแล้วให้ฝ่าย HR เป็นผู้ยกเลิก")
- `hrlv_events.action`: `created` (ผู้ลายื่นเอง) หรือ `filed_by_hr` (HR บันทึกแทน — พนักงานไม่ได้เซ็น) เป็น event แรกของทุกใบ อย่างใดอย่างหนึ่ง · `dept_approved` `hr_approved` `final_approved` · `dept_skipped` `hr_skipped` `final_skipped` · `rejected` (`step` บอกขั้นที่ไม่อนุมัติ) · `cancelled` · `step` เป็น `dept`/`hr`/`final` หรือ null · เพิ่มได้อย่างเดียว

## หน่วยการลาและการนับ (ฐานข้อมูลคำนวณเอง ไม่เชื่อหน้าเว็บ)
- `p_unit`: `full_day` (ช่วงวัน `p_start_date`–`p_end_date`) · `half_day` (วันเดียว `p_half` = `am`/`pm`) · `hours` (วันเดียว `p_start_time`–`p_end_time` ต้องอยู่ในเวลางาน)
- 1 วัน = 480 นาที · ครึ่งวัน = 240 · รายชั่วโมงหักพักเที่ยง (`office_work_hours`) · นับเฉพาะวันทำงาน (`working_isodow` ปกติ จ.–ส. หัก `company_holidays`) · `total_minutes` เก็บเป็นนาที
- ไม่รับ: ข้ามปีปฏิทิน (ให้แยก 2 ใบ) · ช่วงที่ไม่มีวันทำงานเลย · ครึ่งวัน/รายชั่วโมงในวันที่ไม่ใช่วันทำงาน · ใบที่ซ้อนทับช่วงเวลาของใบเดิมของคนเดียวกันที่ยังไม่ถูกปฏิเสธ/ยกเลิก (ครึ่งวันเช้า + ครึ่งวันบ่ายวันเดียวกันได้)
- ปีของสิทธิ์ = ปีปฏิทินของ "วันที่ลา" (วันเริ่ม)

## สิทธิ์วันลา (ลา+ เท่านั้น · ลา− ไม่จำกัด)
- ใบที่ยังไม่ถูกปฏิเสธ/ยกเลิก (รวมที่ยังรออนุมัติ) ของประเภทลานั้นในปีนั้น + ใบนี้ ต้องไม่เกินสิทธิ์ · เกิน → ปฏิเสธ พร้อมข้อความ "สิทธิ์…ปี <พ.ศ.> ไม่พอ: สิทธิ์ทั้งปี … ใช้ไป … รออนุมัติ … ใบนี้ … คงเหลือ …" ให้หน้าเว็บเสนอเปลี่ยนเป็นลา− (ไม่เปลี่ยนให้อัตโนมัติ)
- สิทธิ์ต่อปี (วัน) หาตามลำดับ: (1) ปรับรายคน (`hrlv_quota_overrides` ค่าล่าสุดของ คน+ปี+ประเภท) (2) กฎ `hrlv_quota_rules` ที่ตรงประเภทพนักงาน (null = ทั้งสอง) และ `min_service_months` มากที่สุดที่ ≤ อายุงาน ณ วันแรกที่ลา (3) ประเภทที่ไม่มีกฎเลย = **ไม่จำกัด** · มีกฎแต่อายุงานยังไม่ถึงกฎใดเลย = **0 วัน** ("ยังไม่มีสิทธิ์…")
- `source` ในยอดสิทธิ์: `override` · `rule` · `rule_not_yet` (มีกฎแต่ยังไม่ถึงเกณฑ์ = 0) · `none` (ไม่มีกฎ = ไม่จำกัด) · `no_profile`
- ยื่นย้อนหลัง: `hrlv_leave_types.max_backdate_days` (ลาป่วย 7 วัน · null = ไม่จำกัด) พนักงานยื่นเองติดเพดาน · HR บันทึกแทน (`create_for`) ไม่ติด
- เตือนแนบเอกสาร: `attach_hint_days` (ลาป่วย 3 วัน) — `attach_hint = true` เมื่อใบยาว ≥ N วัน (ไม่บังคับ)

## RPC (ทุกตัว `authenticated` เท่านั้น)

### บทบาท / ตั้งค่าทั่วไป
| RPC | ใคร | พารามิเตอร์ → ผลคืน |
|---|---|---|
| `app_hrlv_my_role()` | ทุกคน | → jsonb `{ employee_id, employee_no, full_name, is_test, department{id,code,name_th}, is_hr, is_system_admin, is_dept_manager, is_general_manager, is_factory_manager, can_approve, has_profile, profile{employment_type,start_date} }` (หน้าเว็บใช้ตัดสินแท็บ ไม่ใช่ตัวบังคับสิทธิ์) |
| `app_hrlv_get_settings()` | ทุกคน | → `{ form_code, form_rev, is_test }` (พิมพ์บนใบ เช่น HR-FM17 / Rev.00) |
| `app_hrlv_save_settings(p_form_code, p_form_rev)` | HR | → `{ form_code, form_rev }` · บันทึก log ก่อน→หลัง |
| `app_hrlv_list_leave_types(p_include_inactive boolean = false)` | ทุกคน (HR เห็นที่ปิดแล้วเมื่อส่ง true) | → setof `{ id, code, name_th, pay_group('plus'/'minus'), is_active, sort_order, attach_hint_days, max_backdate_days, request_count }` (request_count เฉพาะ HR) |
| `app_hrlv_save_leave_type(p_id bigint, p_name_th, p_pay_group, p_is_active, p_sort_order, p_attach_hint_days, p_max_backdate_days)` | HR | `p_id` null = เพิ่ม (ระบบสร้าง code `lt<id>`) · → id · ลบไม่ได้ (ปิดใช้งานแทน) · ชื่อซ้ำ = "มีประเภทลาชื่อนี้อยู่แล้ว" · ใบเดิมไม่กระทบเมื่อเปลี่ยนกลุ่ม |
| `app_hrlv_list_staff()` | HR / admin | → setof `{ employee_id, employee_no, full_name, department_name, is_active, updated_at }` |
| `app_hrlv_set_staff(p_employee_no, p_is_hr boolean)` | HR / admin (เฉพาะของจริง) | เพิ่ม/ถอด HR · แก้ของตัวเองไม่ได้ · ต้องเหลือ ≥ 1 คน · บันทึก log |

### กฎสิทธิ์ / ข้อมูลพนักงาน (HR)
| RPC | พารามิเตอร์ → ผลคืน |
|---|---|
| `app_hrlv_list_quota_rules()` | → setof `{ id, leave_type_id, leave_type_name, pay_group, employment_type(null=ทั้งสอง), min_service_months, days_per_year }` |
| `app_hrlv_save_quota_rule(p_id bigint, p_leave_type_id, p_employment_type, p_min_service_months, p_days_per_year numeric)` | `p_id` null = เพิ่ม · → id · เฉพาะประเภทลา+ · เงื่อนไขซ้ำ = error |
| `app_hrlv_delete_quota_rule(p_id)` | ลบกฎ (บันทึก log) · ใบที่ยื่นแล้วไม่ถูกคำนวณย้อนหลัง |
| `app_hrlv_list_profiles(p_only_missing boolean = false)` | → setof `{ employee_id, employee_no, full_name, department_code, department_name, is_active, employment_type, start_date, has_profile }` (พนักงานในโหมดเดียวกับผู้เรียก) |
| `app_hrlv_set_profile(p_employee_id, p_employment_type('daily'/'monthly'), p_start_date, p_reason)` | ตั้ง/แก้ · แก้ของเดิมต้องมีเหตุผล · log ก่อน→หลัง · พนักงานที่ยังไม่มีข้อมูลนี้ยื่นใบลาไม่ได้ |
| `app_hrlv_set_quota_override(p_employee_id, p_year, p_leave_type_id, p_days numeric, p_reason)` | ปรับสิทธิ์รายคนรายปี (ลา+ เท่านั้น เหตุผลบังคับ เพิ่มได้อย่างเดียว ค่าล่าสุดชนะ) → id |
| `app_hrlv_list_quota_overrides(p_employee_id, p_year = null)` | → setof `{ id, year, leave_type_id, leave_type_name, days, reason, created_by_name, created_at, is_current }` ใหม่สุดก่อน |

### ยื่น / ดูตัวอย่าง
| RPC | พารามิเตอร์ → ผลคืน |
|---|---|
| `app_hrlv_preview_minutes(p_leave_type_id, p_unit, p_start_date, p_end_date, p_half, p_start_time, p_end_time, p_employee_id = null)` | ใคร: ทุกคนดูของตัวเอง · HR ดูของคนอื่นได้ (`p_employee_id`) · **ไม่ raise** เมื่อไม่ผ่านกติกา: → `{ ok:false, error:'<ข้อความไทย>' }` · ผ่าน → `{ ok:true, error:null, total_minutes, duration_text('5 วัน 2 ชม.'), days, pay_group, limited, entitlement_source, entitlement_minutes, used_minutes, pending_minutes, remaining_minutes, remaining_after_minutes, over_quota, attach_hint, attach_hint_days, year, employment_type, service_start_date, leave_type{id,name_th,pay_group} }` · `over_quota=true` = เกินสิทธิ์ลา+ (ok ยัง true — หน้าเว็บเตือนและเสนอลา−) |
| `app_hrlv_create(p_leave_type_id, p_unit, p_start_date, p_end_date, p_half, p_start_time, p_end_time, p_reason)` | ยื่นของตัวเอง → table `{ id uuid, doc_no text }` · เหตุผลบังคับ ≤ 500 · ใช้ค่า `half`/`start_time`/`end_time` = null เมื่อไม่เกี่ยว |
| `app_hrlv_create_for(p_employee_id, …เหมือน create…, p_reason, p_filed_reason)` | HR บันทึกแทนพนักงานคนอื่น (บันทึกตัวเองไม่ได้) · `p_filed_reason` บังคับ · event แรก `filed_by_hr` · ไม่ติดเพดานยื่นย้อนหลัง · พนักงานต้องมี profile |

### พิจารณา / ยกเลิก
| RPC | พารามิเตอร์ → ผลคืน |
|---|---|
| `app_hrlv_approve(p_request_id)` | อนุมัติขั้นปัจจุบัน แล้วระบบเดินขั้นถัดไป (ข้ามขั้นที่ต้องข้ามอัตโนมัติ) · lock แถวกันกดซ้อน |
| `app_hrlv_reject(p_request_id, p_reason)` | ไม่อนุมัติ = จบ (`rejected`) · เหตุผลบังคับ |
| `app_hrlv_cancel(p_request_id, p_reason)` | ยกเลิก (กติกาตามหัวข้อ "ยกเลิก") · เหตุผลบังคับ |
| `app_hrlv_add_attachment(p_request_id, p_storage_path, p_file_name, p_mime_type, p_size_bytes)` | ลงทะเบียนไฟล์ที่อัปโหลดขึ้น Storage แล้ว → uuid ทะเบียน · path ต้องเป็น `<request_id>/<uuid>.<นามสกุล>` ในบัคเก็ต `hrlv-files` (ใบทดสอบ `hrlv-test-files`) · ชนิด/ขนาดใช้ค่าจาก Storage (ค่าที่ส่งมาไม่ถูกเชื่อ) · ≤ 10 ไฟล์ต่อใบ ≤ 20 MB · ชนิดเดียวกับใบสั่งงาน IT (jpg/png/webp/heic/pdf/Office/txt/csv) · ผู้ลาแนบได้ขณะรออนุมัติ · HR แนบได้ขณะรออนุมัติและหลังอนุมัติครบ · ลงซ้ำ path เดิม = คืน id เดิม |

### อ่าน
`app_hrlv_list_mine()` · `app_hrlv_list_pending()` (ที่รอฉันกดในขั้นปัจจุบัน) · `app_hrlv_list_hr(p_status = null, p_year = null)` (HR เท่านั้น กรองตามสถานะ/ปีของวันที่ลา) → ทั้งสามคืน setof `public.hrlv_request_row`:
`{ id, doc_no, status, current_step('dept'|'hr'|'final'|null), leave_type_id, leave_type_name, pay_group, unit, start_date, end_date, half, start_time, end_time, total_minutes, reason, created_at, employee_id, employee_no, employee_name, department_code, department_name, employment_type, attachment_count, filed_by_name }`
`app_hrlv_pending_count()` → integer (ป้ายตัวเลขบนเมนู)

`app_hrlv_get_detail(p_request_id)` → jsonb:
`{ id, is_test, doc_no, doc_year, doc_seq, status, current_step, employee_id, department_id, employment_type, employee{employee_no,full_name,department{code,name_th},service_start_date}, leave_type{id,code,name_th,pay_group}, pay_group, unit, start_date, end_date, half, start_time, end_time, total_minutes, duration_text, reason, filed_by{employee_no,full_name}|null, filed_reason, created_at, attach_hint, form{form_code,form_rev}, events[{id,action,step,reason,created_at,actor_employee_no,actor_full_name}], approvals{dept,hr,final → {state:'approved'|'skipped', by, employee_no, at, reason}|null}, attachments[{id,file_name,mime_type,size_bytes,created_at,uploaded_by_name,storage_path,bucket}], allowed_actions[] }`
`allowed_actions` ⊂ `approve` `reject` `cancel` `attach` (หน้าเว็บแสดงปุ่มตามนี้ ไม่คำนวณสิทธิ์เอง) · ดาวน์โหลดไฟล์ด้วย signed URL ของ Storage จาก `bucket` + `storage_path` (policy อ่านได้เฉพาะผู้ที่เห็นใบนั้น)

### ยอดสิทธิ์ / ทะเบียนรายปี / เลขที่เอกสาร
| RPC | ผลคืน |
|---|---|
| `app_hrlv_my_balance(p_year = null)` / `app_hrlv_employee_balance(p_employee_id, p_year = null)` (HR) | jsonb `{ employee_id, year, reference_date, has_profile, employment_type, service_start_date, service_months, items[{ leave_type_id, code, name_th, pay_group, is_active, limited, source, entitlement_days, entitlement_minutes, used_minutes (อนุมัติแล้ว), pending_minutes (รออนุมัติ), remaining_minutes }] }` · ประเภทลา = ที่เปิดใช้งาน + ที่ปิดแล้วแต่มีใบในปีนั้น · วันอ้างอิงคิดอายุงาน: ปีนี้ = วันนี้, ปีก่อน = 31 ธ.ค., ปีถัดไป = 1 ม.ค. |
| `app_hrlv_ledger(p_employee_id, p_year = null)` | ทะเบียนรายปีสำหรับพิมพ์ "ใบลาหยุดงาน" (ลา+) และ "ใบบันทึกหยุดงาน" (ลา−) · ผู้ลาดูของตัวเอง (`p_employee_id` null) / HR ดูได้ทุกคน → jsonb `{ year, employee{id,employee_no,full_name,department,employment_type,start_date}, form{form_code,form_rev}, balance (รูปเดียวกับ my_balance → ช่อง "สิทธิการลา"), rows[{ id, doc_no, created_at, leave_type_id, leave_type_name, pay_group, unit, start_date, end_date, half, start_time, end_time, total_minutes, duration_text, reason, filed_by_name, approvals{dept,hr,final} }] (ใบที่อนุมัติครบแล้วของปีนั้น เรียงตามวันที่ลา แยกลา+/ลา− ด้วย pay_group · หน้าเว็บสร้างคอลัมน์ตามประเภทลาที่ใช้งานอัตโนมัติ), totals{ plus_minutes, minus_minutes, by_type[{leave_type_id,name_th,pay_group,minutes}] } }` |
| `app_hrlv_get_doc_counter(p_year = null)` (HR) | `{ year, last_seq, next_seq, next_doc_no, is_test }` |
| `app_hrlv_set_next_doc_seq(p_next integer, p_year = null)` (HR) | ตั้งเลขถัดไป (1–9999 ปีนี้/ปีหน้า) เดินหน้าอย่างเดียว ห้ามถอย/ซ้ำเลขที่ใช้แล้ว · บันทึก log · `{ year, next_seq, next_doc_no, is_test }` |
| `app_sandbox_purge_hrlv()` | ล้างข้อมูลทดสอบ (admin จริงที่อยู่ในโหมดทดสอบ) → `{ deleted, files[] }` · `files` = path ทุกไฟล์ในบัคเก็ต `hrlv-test-files` ที่หน้าเว็บต้องลบต่อผ่าน Storage API |

เลขเอกสาร: `LV-YY/NNN` (YY = ปี ค.ศ. 2 หลักตามเวลาไทย ณ วันที่ยื่น · ตัวนับแยกโหมด · ทดสอบขึ้นต้น `TEST-` · เกิน 999 แสดงเต็ม) ออกฝั่งฐานข้อมูลแบบ lock ไม่ซ้ำแม้กดพร้อมกัน

## แจ้งเตือน (กระดิ่ง + อีเมล + Web Push ผ่าน `private.office_notify`)
trigger `hrlv_events_notify` (AFTER INSERT บน `hrlv_events`) · ใบทดสอบไม่ส่ง · ปลายทาง `action_url = '/office/leave/<uuid>'`
- ผู้อนุมัติของ "ขั้นถัดไปที่ต้องรออนุมัติจริง" (ผู้จัดการแผนก "รอคุณอนุมัติ" · HR "รอฝ่าย HR ตรวจสอบ" · ผู้อนุมัติขั้นสุดท้ายผ่าน `office_notify_role` "รอคุณอนุมัติ") · ไม่แจ้งขั้นที่ถูกข้าม
- ผู้ลา: อนุมัติครบ · ไม่ได้รับอนุมัติ (ขั้น+เหตุผล+ผู้กด) · HR บันทึกใบลาให้ · ถูกยกเลิกโดยคนอื่น · ผู้ลายกเลิกเองไม่แจ้งใคร
- **ฝั่งโค้ดที่ต้องทำแยก:** `app.js notificationHref`, `supabase/functions/notify-email linkFor`, `supabase/functions/notify-push/payload.ts pushUrlFor` ให้แปลง `/office/leave/<uuid>` เป็นหน้าใบลา (ต้อง deploy notify-email + notify-push ใหม่) · ตัวกรองแผนก ID ทำงานตามเดิมที่ตาราง notifications

## โหมดทดสอบ (Admin Sandbox)
- ทุกตารางที่มี `is_test` กำหนดค่าจากโหมดของผู้ทำรายการ (trigger `sandbox_row_scope`) · ข้อมูลสองโหมดแยกกันเด็ดขาด (ใบ ตัวนับ ประเภทลา กฎ ข้อมูลพนักงาน รหัสฟอร์ม) · `hrlv_staff` ติด `sandbox_guard` (แก้ไม่ได้ในโหมดทดสอบ)
- persona ทดสอบ: `SBX-HR-HR1`, `SBX-HR-HR2` (HR) + persona เดิมของโมดูลอื่น (ผู้จัดการแผนก/ผู้จัดการทั่วไป/ผู้จัดการโรงงาน/พนักงาน) · ผู้อนุมัติในโหมดทดสอบหาจาก persona (`is_test`) เท่านั้น · persona ทุกคนมีข้อมูลพนักงานตั้งต้น (รายเดือน เข้างาน 01/01/2020) HR ในโหมดทดสอบแก้เป็นรายวันได้
- `app_sandbox_purge_hrlv` ลบเฉพาะแถวธุรกรรมทดสอบ (ใบ ประวัติ ไฟล์แนบ ปรับสิทธิ์ log ตัวนับ) **ไม่ลบ**ค่าตั้งค่าฝั่งทดสอบ (ประเภทลา กฎ ข้อมูลพนักงาน persona รหัสฟอร์ม) · ข้อมูลจริงไม่ถูกแตะ

## ข้อตัดสินใจที่ coder เลือกเอง (นอกสเปก — ให้เจ้าของ/auditor ยืนยัน)
1. ประเภทลาที่**ไม่มีกฎสิทธิ์เลย = ไม่จำกัด** แต่ถ้ามีกฎแล้วและอายุงานยังไม่ถึงกฎใดเลย = **0 วัน** (เช่น พักผ่อน < 12 เดือน ลาไม่ได้ ต้องใช้ลา−) · อ่าน "ไม่มีกฎตรง = ไม่จำกัด" ของ brief เป็น "ประเภทนั้นไม่มีกฎ"
2. เพิ่มคอลัมน์ `max_backdate_days` ต่อประเภทลา (ลาป่วย 7 วัน ตามค่าเสนอในสเปก · null = ไม่จำกัด) · HR บันทึกแทนไม่ติดเพดาน
3. เพิ่ม event `final_skipped` (ผู้จัดการทั่วไปลาเอง จบที่ HR) ที่ไม่อยู่ในรายการ event ของ brief · และให้ `*_skipped` ลงชื่อผู้ลาเป็น actor
4. HR ยกเลิกใบที่ตัวเองบันทึกแทนได้ขณะยังรออนุมัติ (พนักงานอาจไม่มีบัญชี) นอกเหนือจากใบ `approved` · HR ที่บันทึกแทนยังอนุมัติขั้น HR ของใบนั้นได้ (กันแค่ผู้ลา)
5. แจ้งเตือนเพิ่ม: ผู้ลาเมื่อ HR บันทึกแทน / HR ยกเลิก · ผู้ลายกเลิกเองไม่แจ้งใคร
6. admin ทั่วไป (ที่ไม่ใช่ HR) **ไม่เห็นใบลา** (ต่างจาก #492 ของใบอื่น เพราะเป็นข้อมูลส่วนบุคคล) · ผู้จัดการทั่วไป/โรงงานเห็นเฉพาะใบที่ตนเป็นผู้อนุมัติขั้นสุดท้าย
7. ล้างข้อมูลทดสอบไม่ลบค่าตั้งค่าฝั่งทดสอบ

## ลำดับ deploy
ตารางและ RPC ใหม่ล้วน ไม่กระทบโมดูลอื่น (replace แค่ `private.sandbox_unguarded_tables()` แบบต่อท้ายชื่อ) · apply ก่อนหรือหลัง merge ก็ได้ (ยังไม่มีหน้าเว็บเรียก) · หลัง apply: HR กรอกข้อมูลพนักงาน (`app_hrlv_set_profile`) ทุกคน + ตั้งเลขเอกสารถัดไป + วันหยุดบริษัทปี 2027 ใน `company_holidays`
