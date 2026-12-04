# สัญญาฐานข้อมูลของโมดูล "ใบลาออนไลน์" (`hrlv_*`)

migration: `supabase/migrations/20270210010000_hrlv_leave_requests.sql` · ทดสอบ: `supabase/tests/database/hrlv_leave_requests.test.sql`
สเปกต้นทาง: `Work-Order/docs/hr-leave-spec.md` (เจ้าของตัดสิน 04/12/2026) · แทนฟอร์มกระดาษ HR-FM17 "ใบลาหยุดงาน" · **ขั้นนี้ = ฐานข้อมูลอย่างเดียว** (หน้าเว็บ `modules/hrlv-*.js` + เส้นทางแจ้งเตือน `/office/leave/<uuid>` ใน app.js/notify-email/notify-push ทำแยก)

โครงคัดจากใบสั่งงาน IT (`itwo_*`) · ทุก RPC เรียกผ่าน `sb.rpc('app_hrlv_…', { p_… })` ด้วย session ของผู้ใช้ (SECURITY DEFINER, anon เรียกไม่ได้) · ข้อความ error เป็นภาษาไทยแสดงให้ผู้ใช้เห็นตรง ๆ (`error.message`) · ตารางทั้งหมดปิดการเข้าถึงตรง (RLS deny-all + ไม่มี grant แม้แต่ service_role) · วันที่ส่งเป็น `YYYY-MM-DD` เวลาเป็น `HH:MM`

## บทบาทและสิทธิ์
| บทบาท | ที่มา | ทำอะไรได้ |
|---|---|---|
| พนักงานทุกคน | `employees` ที่ล็อกอิน (ต้องมีข้อมูล `hrlv_employee_profiles` ก่อนจึงยื่นได้) | ยื่นใบลา **ของตัวเอง** · ดูตัวอย่าง · ยกเลิกใบตัวเองขณะรออนุมัติ · แนบไฟล์ขณะรออนุมัติ · ดูยอดสิทธิ์/ทะเบียนรายปีของตัวเอง |
| ผู้จัดการแผนก | ผู้ที่ทำหน้าที่ `department_manager` ของแผนกผู้ลา = `coalesce(acting_role_id, role_id)` (รวมผู้ทำหน้าที่แทน · **ผู้ช่วยไม่ได้**) | อนุมัติ/ไม่อนุมัติขั้นแผนก (ใครกดก่อนนับ) · เห็นใบของแผนกตัวเอง |
| HR | แถวใน `hrlv_staff` (seed = พนักงาน active แผนก code `HR`) | เห็นทุกใบ · อนุมัติขั้น HR · **เปลี่ยนประเภทลา** ที่ขั้น HR · บันทึกใบแทนพนักงาน · ยกเลิกใบของคนอื่นที่อนุมัติครบแล้ว **และใบที่ยังรออนุมัติทุกขั้น** (ใบของตัวเองที่อนุมัติครบแล้วยกเลิกเองไม่ได้) · ตั้งค่าทั้งหมด (ประเภทลา กฎสิทธิ์ ข้อมูลพนักงาน ปรับสิทธิ์ รหัสฟอร์ม เลขถัดไป) · แนบไฟล์แทน |
| ผู้จัดการทั่วไป | `coalesce(acting_role_id, role_id)` = `general_manager` (แบบ #492: admin ตั้ง "ทำหน้าที่แทน" ได้ในหน้า Admin) | ขั้นสุดท้ายของพนักงาน**รายเดือน** |
| ผู้จัดการโรงงาน | `coalesce(acting_role_id, role_id)` = `factory_manager` (**ผู้ช่วยผู้จัดการโรงงานไม่ได้**) | ขั้นสุดท้ายของพนักงาน**รายวัน** |
| ผู้ดูแลระบบ (admin) | `roles.code = 'admin'` | เพิ่ม/ถอด HR ได้ (`app_hrlv_set_staff`) · **ไม่เห็นใบลา** (ข้อมูลส่วนบุคคล) |

- ผู้ลาอนุมัติ/ไม่อนุมัติใบของตัวเองไม่ได้ทุกกรณี · HR แก้สิทธิ์ HR ของตัวเอง/ถอดคนสุดท้ายไม่ได้ · ต้องเหลือ HR ที่ใช้งานอยู่ ≥ 1 คน
- การมองเห็นใบ (`private.hrlv_can_view`): ผู้ลา · ผู้บันทึกแทน · HR ทุกใบ · ผู้จัดการแผนกของแผนกผู้ลา (รวม acting) · **ผู้อนุมัติขั้นสุดท้าย (GM/FM รวม acting) เห็นเฉพาะใบที่ `status = pending_final` ขณะตนเป็นผู้อนุมัติ** · ผู้ที่เคยทำรายการกับใบนั้น (มี event actor = ตน — เช่นผู้ที่เคยกดอนุมัติขั้นสุดท้ายยังเห็นต่อหลังจบ) · ใบที่ยังรอขั้นแผนก/HR หรือจบแล้วโดย GM/FM ไม่เคยแตะ = ไม่เห็น (ไฟล์แนบใน Storage ใช้ฟังก์ชันเดียวกันจึงตรงกัน) · คนอื่นได้ "ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้" (`get_detail`) ไม่บอกว่ามีใบอยู่หรือไม่
- **RPC ที่รับ `p_request_id` ทุกตัว (approve / reject / cancel / reclassify / add_attachment) เช็กสิทธิ์เห็นใบก่อนแล้วค่อยบอกสถานะ**: คนที่ไม่มีสิทธิ์เห็นได้ error เดียวกับไม่มีใบ (`23514 ไม่พบใบลานี้`) · ผู้ที่เห็นใบแต่กดไม่ได้ (ผิดขั้น/ไม่ใช่ผู้อนุมัติ) ได้ข้อความบอกเหตุ (42501/23514)
- จุดตัดสินที่ยึดไว้ที่ฟังก์ชันเดียว (แก้ได้ที่เดียว): ใครนับเป็นผู้อนุมัติขั้นแผนก = `private.hrlv_is_dept_approver(employee_id)` (ตอนนี้ = `employee_working_role_code` เป็น department_manager) · ผู้อนุมัติขั้นสุดท้ายเป็นใคร = `private.hrlv_is_final_holder(req, actor_id)` (ตรวจบทบาทอย่างเดียว ใช้ใน `hrlv_can_decide`) · ขอบเขตที่ผู้อนุมัติขั้นสุดท้ายเห็นใบ = `private.hrlv_can_view` · ผู้ทำหน้าที่ผู้จัดการทั่วไป/โรงงาน = `private.hrlv_role_holder_ids` อิงของกลาง `private.employee_working_role_code`
- anon / บัญชี lab-only เรียกไม่ได้ · พนักงานที่ไม่มีบัญชีใช้งานเรียกไม่ได้ (`กรุณาเข้าสู่ระบบ` / `ไม่พบบัญชีพนักงานที่เปิดใช้งาน …`)

## สถานะ + สายอนุมัติ
`status`: `pending_dept` → `pending_hr` → `pending_final` → `approved` · ปลายทางอื่น `rejected` (ไม่อนุมัติ ต้องมีเหตุผล) · `cancelled` (ต้องมีเหตุผล) · เปิดใหม่ไม่ได้ · ใบไม่ถูกลบ

| ขั้น | `step` | ผู้อนุมัติ | ข้ามขั้นเมื่อ (บันทึก event `*_skipped` ในชื่อผู้ลา พร้อมเหตุผล) |
|---|---|---|---|
| 1 แผนก | `dept` | ผู้ถือบทบาท department_manager (รวม acting) ของแผนกผู้ลา **ลบผู้ลา** | ไม่เหลือผู้อนุมัติเลย (ผู้ลาเป็นผู้จัดการคนเดียวของแผนก หรือแผนกไม่มีผู้จัดการ) → ไปขั้น HR · ถ้ายังมีผู้ถือบทบาทคนอื่น (เช่นผู้ทำหน้าที่แทน) ผู้ลาที่เป็นผู้จัดการต้องให้คนนั้นอนุมัติ |
| 2 HR | `hr` | `hrlv_staff` ที่ active · ไม่ใช่ผู้ลา · **ไม่ใช่ผู้บันทึกแทน (`filed_by`) และไม่ใช่คนที่อนุมัติขั้นแผนกของใบนี้ไปแล้ว — ถ้ายังมี HR คนอื่นที่ใช้ได้** (ถ้าไม่เหลือใครเลยยอมให้กด กันใบค้าง) = `private.hrlv_hr_step_ids` | ผู้ลาเป็น HR และไม่มี HR คนอื่นเลย |
| 3 สุดท้าย | `final` | รายเดือน = ผู้ถือบทบาท general_manager (รวม acting) · รายวัน = factory_manager ถ้าไม่เหลือ → general_manager (ทุกขั้น **ลบผู้ลา**) | **ข้ามได้เฉพาะ** เมื่อผู้ลาเองเป็นผู้ถือบทบาท general_manager คนเดียว (จบที่ HR · `final_skipped` "ผู้ลาเป็นผู้จัดการทั่วไปเอง") · บทบาทว่างด้วยเหตุอื่น (ไม่มี FM/GM ที่ใช้งานอยู่ หรือ FM คนเดียวลาโดยไม่มี GM) → **ใบค้าง `pending_final`** ไม่อนุมัติอัตโนมัติ + แจ้ง HR "ค้างขั้นสุดท้าย ไม่มีผู้อนุมัติ" · ผู้ถือบทบาทกลับมาแล้วกดได้ · HR ยกเลิกได้ |

- "ขั้นถัดไป" ตัดสินตอนใบมาถึงขั้น (ไม่ใช่ตอนยื่น) จาก events — จุดตัดสินเดียวคือ `private.hrlv_step_state` ที่ RPC และ trigger แจ้งเตือนใช้ร่วมกัน
- **ตัดผู้ลาออกจากผู้ถือบทบาททุกขั้น (04/12 รอบ 4):** admin ที่ตั้ง acting เป็นผู้จัดการให้ตัวเองข้ามสายอนุมัติของใบตัวเองไม่ได้ถ้ายังมีผู้ถือบทบาทคนอื่น · พฤติกรรมเดิมคงเดิมเมื่อผู้ลาเป็นผู้ถือบทบาทคนเดียว (ผจก.แผนกคนเดียวลา → ข้ามไป HR · FM ลา → GM · GM คนเดียวลา → จบ HR) · ผู้อนุมัติขั้นสุดท้ายคำนวณทุกครั้งที่ใช้ (`private.hrlv_final_role`) ไม่ล็อกตอนยื่น
- ตอนยื่น ฐานข้อมูลตรวจเฉพาะว่าสายเดินได้ที่ขั้น HR: ต้องมี HR ที่ใช้งานอยู่ (คนอื่นที่ไม่ใช่ผู้ลา หรือผู้ลาเองเป็น HR) ไม่เช่นนั้นปฏิเสธ (ไม่มีใบค้างถาวร ไม่ออกเลขที่เอกสาร) · ขั้นแผนกที่ไม่มีผู้จัดการถูกข้ามไป HR อัตโนมัติ (ตามสเปก) · ขั้นสุดท้ายที่ไม่มีผู้อนุมัติ **ไม่ข้าม** (ยกเว้นผู้ลาเป็น GM คนเดียว) ใบจึงยื่นได้แต่ไปค้างที่ pending_final พร้อมแจ้ง HR
- ยกเลิก: ผู้ลาขณะรออนุมัติ (`pending_*`) · HR ยกเลิกใบ `approved` และใบ `pending_*` ทุกขั้นของ**คนอื่น**ได้ (ทางออกเมื่อใบค้างเพราะผู้อนุมัติหายระหว่างทาง เช่นถูกเปลี่ยนตำแหน่ง/ลาออก) เหตุผลบังคับ + แจ้งผู้ลา · HR ยกเลิกใบของตัวเองที่ `approved` แล้วไม่ได้ (ต้องให้ HR คนอื่น) · ใบ `approved` ผู้ลายกเลิกเองไม่ได้ ("ใบลาที่อนุมัติครบแล้วให้ฝ่าย HR เป็นผู้ยกเลิก")
- **HR เปลี่ยนประเภทลา** (`app_hrlv_reclassify`): ขณะ `pending_hr` เฉพาะ HR ที่กดขั้น HR ของใบนั้นได้ · **หลังอนุมัติครบ (`approved`) HR คนใดก็ได้ที่ไม่ใช่ผู้ลา** (เช่นผู้ลาไม่ส่งหลักฐานตามกำหนด) · `pending_dept`/`pending_final`/`rejected`/`cancelled` เปลี่ยนไม่ได้ · ใบตัวเองไม่ได้ · เหตุผลบังคับ ≤ 500 · ประเภทใหม่ต้องเปิดใช้งาน ฝั่งเดียวกับใบ และต่างจากเดิม · เปลี่ยนเป็นลา− ได้เสมอ · เปลี่ยนเป็นลา+ ต้องผ่านเช็กสิทธิ์วันลา (ไม่นับใบนี้ซ้ำ; ข้อความเดียวกับตอนยื่น) ใช้ advisory lock ต่อพนักงานเหมือนตอนยื่น · ไม่เดินขั้น (HR ต้องกดอนุมัติขั้น HR เอง) · แจ้งผู้ลา · อัปเดต snapshot `leave_type_id`/`pay_group` ของใบ (ผ่าน RPC นี้เท่านั้น — trigger ของตารางปฏิเสธการแก้ทางอื่น) · ทะเบียนรายปี/ยอดคงเหลือใช้ประเภทปัจจุบัน
- `hrlv_events.action`: `created` (ผู้ลายื่นเอง) หรือ `filed_by_hr` (HR บันทึกแทน — พนักงานไม่ได้เซ็น) เป็น event แรกของทุกใบ อย่างใดอย่างหนึ่ง · `dept_approved` `hr_approved` `final_approved` · `dept_skipped` `hr_skipped` `final_skipped` · `rejected` (`step` บอกขั้นที่ไม่อนุมัติ) · `cancelled` · `hr_reclassified` (HR เปลี่ยนประเภทลา เหตุผลบังคับ `step` = null และมี `detail` = `{"from": {id, code, name_th, pay_group}, "to": {…}}` ณ ตอนนั้น) · `evidence_requested` (HR ขอหลักฐาน `detail` = `{"due_date": "YYYY-MM-DD"}` `reason` = หมายเหตุ ไม่บังคับ) · `attachment_added` (มีการลงทะเบียนไฟล์แนบ `detail` = `{attachment_id, file_name}`) · เหตุการณ์อื่นห้ามมี `detail` (CHECK ในตาราง) · `step` เป็น `dept`/`hr`/`final` หรือ null · เพิ่มได้อย่างเดียว

## หน่วยการลาและการนับ (ฐานข้อมูลคำนวณเอง ไม่เชื่อหน้าเว็บ)
- `p_unit`: `full_day` (ช่วงวัน `p_start_date`–`p_end_date`) · `half_day` (วันเดียว `p_half` = `am`/`pm`) · `hours` (วันเดียว `p_start_time`–`p_end_time` ต้องอยู่ในเวลางาน)
- 1 วัน = 480 นาที · ครึ่งวัน = 240 · รายชั่วโมงหักพักเที่ยง (`office_work_hours`) · นับเฉพาะวันทำงาน (`working_isodow` ปกติ จ.–ส. หัก `company_holidays`) · `total_minutes` เก็บเป็นนาที
- ไม่รับ: ข้ามปีปฏิทิน (ให้แยก 2 ใบ) · ช่วงที่ไม่มีวันทำงานเลย · ครึ่งวัน/รายชั่วโมงในวันที่ไม่ใช่วันทำงาน · ใบที่ซ้อนทับช่วงเวลาของใบเดิมของคนเดียวกันที่ยังไม่ถูกปฏิเสธ/ยกเลิก (ครึ่งวันเช้า + ครึ่งวันบ่ายวันเดียวกันได้)
- ปีของสิทธิ์ = ปีปฏิทินของ "วันที่ลา" (วันเริ่ม)

## สิทธิ์วันลา (ลา+ เท่านั้น · ลา− ไม่จำกัด)
- ใบที่ยังไม่ถูกปฏิเสธ/ยกเลิก (รวมที่ยังรออนุมัติ) ของประเภทลานั้นในปีนั้น + ใบนี้ ต้องไม่เกินสิทธิ์ · เกิน → ปฏิเสธ พร้อมข้อความ "สิทธิ์…ปี <พ.ศ.> ไม่พอ: สิทธิ์ทั้งปี … ใช้ไป … รออนุมัติ … ใบนี้ … คงเหลือ …" ให้หน้าเว็บเสนอเปลี่ยนเป็นลา− (ไม่เปลี่ยนให้อัตโนมัติ)
- สิทธิ์ต่อปี (วัน) หาตามลำดับ: (1) ปรับรายคน (`hrlv_quota_overrides` ค่าล่าสุดของ คน+ปี+ประเภท) (2) กฎ `hrlv_quota_rules` ที่ตรงประเภทพนักงาน (null = ทั้งสอง) และ `min_service_months` มากที่สุดที่ ≤ อายุงาน ณ วันแรกที่ลา (3) ตัดสิน**ต่อประเภทลา**: ประเภทที่ไม่มีกฎสักแถว (ประเภทพนักงานใดก็ได้) = **ไม่จำกัด** · ประเภทที่มีกฎอย่างน้อย 1 แถวแต่ไม่มีแถวที่ตรงกับคนนี้ = **0 วัน** (ประเภทพนักงานตรงแต่อายุงานยังไม่ถึง → "ยังไม่มีสิทธิ์… (อายุงานยังไม่ถึงเกณฑ์)" · ไม่มีกฎของประเภทพนักงานนี้เลย → "ไม่มีสิทธิ์…สำหรับพนักงานรายวัน/รายเดือน")
- `source` ในยอดสิทธิ์: `override` · `rule` · `rule_not_yet` (มีกฎของประเภทพนักงานนี้แต่ยังไม่ถึงเกณฑ์ = 0) · `rule_not_applicable` (ประเภทลานี้มีกฎ แต่ไม่มีกฎของประเภทพนักงานนี้ = 0) · `none` (ไม่มีกฎทั้งประเภท = ไม่จำกัด) · `no_profile`
- ยื่นย้อนหลัง: `hrlv_leave_types.max_backdate_days` (ลาป่วย 7 วัน · null = ไม่จำกัด) พนักงานยื่นเองติดเพดาน · HR บันทึกแทน (`create_for`) ไม่ติด
- **หลักฐานตามหลัง (เจ้าของตัดสิน 04/12):** ผู้ลาแนบไฟล์ได้ขณะรออนุมัติ และหลังอนุมัติครบจนถึง **max(วันลาสุดท้าย + 30, วันกำหนดส่งของคำขอหลักฐานล่าสุดที่ยังไม่ได้รับ) (เวลาไทย)** (`private.hrlv_attach_until`) · HR ที่เป็นผู้ลาของใบนั้นเอง **ไม่ได้สิทธิ์ HR แนบไม่จำกัด** ใช้หน้าต่างเดียวกับผู้ลาทั่วไป · `rejected`/`cancelled` ไม่มีใครแนบได้ (รวม HR) · HR แนบได้ทุกเมื่อที่ใบยังไม่ `rejected`/`cancelled` · `get_detail.attach_until` = ค่าเดียวกับหน้าต่างข้างบน · ทุกการแนบ (ลงทะเบียนใหม่ ไม่ใช่ลงซ้ำ path เดิม) เขียน event `attachment_added` · แจ้ง HR ทุกคนเมื่อ**ผู้ที่ไม่ใช่ HR**แนบ (HR แนบเองไม่แจ้ง · คนเดียวกันแนบรัวภายใน 10 นาทีแจ้งครั้งเดียว) · เพดานรวม **30 ไฟล์ต่อใบ** (DB) · เพดาน ≤ 10 ไฟล์ต่อการอัปโหลดหนึ่งครั้งเป็นหน้าที่ของหน้าเว็บ · ไฟล์ในโฟลเดอร์ Storage ไม่เกิน 40 (กัน spam)
- **ขอหลักฐาน** (`app_hrlv_request_evidence`): HR ที่ไม่ใช่ผู้ลา ทุกสถานะยกเว้น `rejected`/`cancelled` · `p_due_date` บังคับ ไม่ย้อนอดีต (เวลาไทย) ไม่เกิน **วันนี้ + 90 วัน** (หน้าเว็บส่งค่าเริ่มต้น วันนี้ + 7) · `p_note` ไม่บังคับ ≤ 500 · ไม่หยุดสายอนุมัติ · ขอซ้ำได้ (คำขอล่าสุดชนะ) · แจ้งผู้ลา · **สถานะหลักฐานคำนวณจาก events** (`private.hrlv_evidence`): `none` (ไม่เคยถูกขอ) · `requested` (มีคำขอล่าสุดและยังไม่มี `attachment_added` หลังคำขอนั้น) · `received` (มีการแนบหลังคำขอ) · `overdue` (requested และวันนี้เลย due_date) · คืนใน `hrlv_request_row.evidence_status`/`evidence_due_date` (ทุก list_*) และ `get_detail.evidence {status, due_date, requested_at, requested_by_name, note}` · `app_hrlv_list_evidence(p_only_open boolean = true)` (HR) = ใบที่ requested/overdue (false = รวม received) เกินกำหนดก่อน แล้วตามวันกำหนดส่ง · ไม่รวมใบ rejected/cancelled
- เตือนแนบเอกสาร: `attach_hint_days` (ลาป่วย 3 วัน) — `attach_hint = true` เมื่อใบลายาว ≥ N วัน **เป็นข้อความเตือนอย่างเดียว ไม่บังคับแนบไฟล์** (ยื่นและอนุมัติได้โดยไม่มีไฟล์)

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
| · **HR แก้ข้อมูลของตัวเองไม่ได้ ถ้ามี HR คนอื่นที่ใช้งานอยู่** (แยกหน้าที่ · ไม่มีคนอื่น = ยอม) |`app_hrlv_set_profile(p_employee_id, p_employment_type('daily'/'monthly'), p_start_date, p_reason)` | ตั้ง/แก้ · แก้ของเดิมต้องมีเหตุผล · log ก่อน→หลัง · พนักงานที่ยังไม่มีข้อมูลนี้ยื่นใบลาไม่ได้ |
| · **HR ปรับสิทธิ์ของตัวเองไม่ได้ ถ้ามี HR คนอื่นที่ใช้งานอยู่** (ไม่มีคนอื่น = ยอม) |`app_hrlv_set_quota_override(p_employee_id, p_year, p_leave_type_id, p_days numeric, p_reason)` | ปรับสิทธิ์รายคนรายปี (ลา+ เท่านั้น เหตุผลบังคับ เพิ่มได้อย่างเดียว ค่าล่าสุดชนะ) → id |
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
| `app_hrlv_reclassify(p_request_id uuid, p_new_leave_type_id bigint, p_reason text)` | HR เปลี่ยนประเภทลาที่ขั้น HR หรือหลังอนุมัติครบ (กติกาตามหัวข้อ "HR เปลี่ยนประเภทลา") → void · error เป็นไทย: ยังรอผู้จัดการแผนก / รออนุมัติขั้นสุดท้าย / ไม่อนุมัติหรือยกเลิกแล้ว / ใบของตัวเอง / ผู้บันทึกแทนหรือผู้อนุมัติขั้นแผนกของใบนี้ / ประเภทเดิม / ปิดใช้งาน / เกินสิทธิ์ (ข้อความเดียวกับตอนยื่น) |
| `app_hrlv_request_evidence(p_request_id uuid, p_due_date date, p_note text = null)` | HR ขอหลักฐาน (กติกาตามหัวข้อ "ขอหลักฐาน") → void · error ไทย: ไม่ใช่ HR / ใบตัวเอง / rejected / cancelled / ไม่ระบุวัน / ย้อนอดีต / เกิน 90 วัน / หมายเหตุยาว |
| `app_hrlv_add_attachment(p_request_id, p_storage_path, p_file_name, p_mime_type, p_size_bytes)` | ลงทะเบียนไฟล์ที่อัปโหลดขึ้น Storage แล้ว → uuid ทะเบียน · path ต้องเป็น `<request_id>/<uuid>.<นามสกุล>` ในบัคเก็ต `hrlv-files` (ใบทดสอบ `hrlv-test-files`) · ชนิด/ขนาดใช้ค่าจาก Storage (ค่าที่ส่งมาไม่ถูกเชื่อ) · ≤ 10 ไฟล์ต่อใบ ≤ 20 MB · ชนิดเดียวกับใบสั่งงาน IT (jpg/png/webp/heic/pdf/Office/txt/csv) · ผู้ลาแนบได้ขณะรออนุมัติและหลังอนุมัติครบ ≤ วันลาสุดท้าย + 30 วัน · HR แนบได้ขณะรออนุมัติและหลังอนุมัติครบ · rejected/cancelled แนบไม่ได้ · ≤ 30 ไฟล์ต่อใบ · เขียน event `attachment_added` · ลงซ้ำ path เดิม = คืน id เดิม (ไม่มี event ซ้ำ) |

### อ่าน
`app_hrlv_list_evidence(p_only_open boolean = true)` (HR เท่านั้น → setof `hrlv_request_row` ของใบที่ขอหลักฐานแล้ว) · `app_hrlv_list_mine()` · `app_hrlv_list_pending()` (ที่รอฉันกดในขั้นปัจจุบัน) · `app_hrlv_list_hr(p_status = null, p_year = null)` (HR เท่านั้น กรองตามสถานะ/ปีของวันที่ลา) → ทั้งสามคืน setof `public.hrlv_request_row`:
`{ id, doc_no, status, current_step('dept'|'hr'|'final'|null), leave_type_id, leave_type_name, pay_group, unit, start_date, end_date, half, start_time, end_time, total_minutes, reason, created_at, employee_id, employee_no, employee_name, department_code, department_name, employment_type, attachment_count, filed_by_name, evidence_status (none|requested|received|overdue), evidence_due_date }`
`app_hrlv_pending_count()` → integer (ป้ายตัวเลขบนเมนู)

`app_hrlv_get_detail(p_request_id)` → jsonb:
`{ id, is_test, doc_no, doc_year, doc_seq, status, current_step, employee_id, department_id, employment_type, employee{employee_no,full_name,department{code,name_th},service_start_date}, leave_type{id,code,name_th,pay_group}, original_leave_type{id,code,name_th,pay_group}|null (ประเภทตอนยื่น ถ้า HR เคยเปลี่ยน), pay_group, unit, start_date, end_date, half, start_time, end_time, total_minutes, duration_text, reason, filed_by{employee_no,full_name}|null, filed_reason, created_at, attach_hint, form{form_code,form_rev}, events[{id,action,step,reason,detail (เฉพาะ hr_reclassified),created_at,actor_employee_no,actor_full_name}], approvals{dept,hr,final → {state:'approved'|'skipped', by, employee_no, at, reason}|null}, evidence{status, due_date, requested_at, requested_by_name, note}, attach_until (วันที่ลาสุดท้าย + 30), attachments[{id,file_name,mime_type,size_bytes,created_at,uploaded_by_name,storage_path,bucket}], allowed_actions[] }`
`allowed_actions` ⊂ `approve` `reject` `reclassify` `request_evidence` `cancel` `attach` (เรียงตามนี้) (หน้าเว็บแสดงปุ่มตามนี้ ไม่คำนวณสิทธิ์เอง) · ดาวน์โหลดไฟล์ด้วย signed URL ของ Storage จาก `bucket` + `storage_path` (policy อ่านได้เฉพาะผู้ที่เห็นใบนั้น)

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
- ผู้อนุมัติของ "ขั้นถัดไปที่ต้องรออนุมัติจริง" (ผู้จัดการแผนก "รอคุณอนุมัติ" · HR "รอฝ่าย HR ตรวจสอบ" เฉพาะ HR ที่กดขั้น HR ของใบนั้นได้จริง (`hrlv_hr_step_ids`) · ผู้อนุมัติขั้นสุดท้ายผ่าน `office_notify_role` "รอคุณอนุมัติ") · ไม่แจ้งขั้นที่ถูกข้าม
- ผู้ลา: อนุมัติครบ · ไม่ได้รับอนุมัติ (ขั้น+เหตุผล+ผู้กด) · HR บันทึกใบลาให้ · ถูกยกเลิกโดยคนอื่น · **ฝ่าย HR เปลี่ยนประเภทลา** (จาก→เป็น พร้อมกลุ่ม ลา+/ลา− เหตุผล ผู้กด; ไม่แจ้งผู้อนุมัติ เพราะไม่เดินขั้น) · **ฝ่าย HR ขอหลักฐานเพิ่มเติม** (วันกำหนดส่ง หมายเหตุ ผู้กด) · HR ทุกคนที่ใช้งานอยู่: **ผู้ลา(ที่ไม่ใช่ HR)แนบหลักฐานเพิ่ม** (HR แนบเองไม่แจ้ง · แนบรัวของคนเดียวกันภายใน 10 นาทีแจ้งครั้งเดียว) · ผู้ลายกเลิกเองไม่แจ้งใคร
- **ฝั่งโค้ดที่ต้องทำแยก:** `app.js notificationHref`, `supabase/functions/notify-email linkFor`, `supabase/functions/notify-push/payload.ts pushUrlFor` ให้แปลง `/office/leave/<uuid>` เป็นหน้าใบลา (ต้อง deploy notify-email + notify-push ใหม่) · ตัวกรองแผนก ID ทำงานตามเดิมที่ตาราง notifications

## โหมดทดสอบ (Admin Sandbox)
- ทุกตารางที่มี `is_test` กำหนดค่าจากโหมดของผู้ทำรายการ (trigger `sandbox_row_scope`) · ข้อมูลสองโหมดแยกกันเด็ดขาด (ใบ ตัวนับ ประเภทลา กฎ ข้อมูลพนักงาน รหัสฟอร์ม) · `hrlv_staff` ติด `sandbox_guard` (แก้ไม่ได้ในโหมดทดสอบ)
- persona ทดสอบ: `SBX-HR-HR1`, `SBX-HR-HR2` (HR) + persona เดิมของโมดูลอื่น (ผู้จัดการแผนก/ผู้จัดการทั่วไป/ผู้จัดการโรงงาน/พนักงาน) · ผู้อนุมัติในโหมดทดสอบหาจาก persona (`is_test`) เท่านั้น · persona ทุกคนมีข้อมูลพนักงานตั้งต้น (รายเดือน เข้างาน 01/01/2020) HR ในโหมดทดสอบแก้เป็นรายวันได้
- `app_sandbox_purge_hrlv` ลบเฉพาะแถวธุรกรรมทดสอบ (ใบ ประวัติ ไฟล์แนบ ปรับสิทธิ์ log ตัวนับ) **ไม่ลบ**ค่าตั้งค่าฝั่งทดสอบ (ประเภทลา กฎ ข้อมูลพนักงาน persona รหัสฟอร์ม) · ข้อมูลจริงไม่ถูกแตะ

## ข้อตัดสินใจที่ coder เลือกเอง (นอกสเปก — ให้เจ้าของ/auditor ยืนยัน)
1. ประเภทลาที่**ไม่มีกฎสิทธิ์เลยทั้งประเภท = ไม่จำกัด** แต่ถ้ามีกฎอย่างน้อย 1 แถวแล้วไม่มีแถวที่ตรงกับคนนี้ (อายุงานยังไม่ถึง หรือไม่มีกฎของประเภทพนักงานนี้) = **0 วัน** (เช่น พักผ่อน < 12 เดือน ลาไม่ได้ ต้องใช้ลา−) · (auditor ให้ตัดสินต่อ "ประเภทลา" ไม่ใช่ต่อประเภทพนักงาน — แก้แล้ว 04/12)
2. เพิ่มคอลัมน์ `max_backdate_days` ต่อประเภทลา (ลาป่วย 7 วัน ตามค่าเสนอในสเปก · null = ไม่จำกัด) · HR บันทึกแทนไม่ติดเพดาน
3. เพิ่ม event `final_skipped` (ผู้จัดการทั่วไปลาเอง จบที่ HR) ที่ไม่อยู่ในรายการ event ของ brief · และให้ `*_skipped` ลงชื่อผู้ลาเป็น actor
4. HR ยกเลิกใบของคนอื่นที่ยังรออนุมัติได้ทุกขั้น (ไม่เฉพาะใบที่ตัวเองบันทึกแทน) นอกเหนือจากใบ `approved` · **ผู้บันทึกแทน และคนที่อนุมัติขั้นแผนกของใบนั้นไปแล้ว กดขั้น HR ของใบนั้นไม่ได้ถ้ามี HR คนอื่นที่ใช้ได้** (coder ตีความ "HR คนอื่นที่ active" = HR ที่ไม่ใช่ผู้ลา/ผู้บันทึกแทน/ผู้เซ็นแผนก ของใบนั้น เพื่อกันทางตันเมื่อทุกคนติดเงื่อนไข: ถ้าไม่เหลือใครสะอาดเลย ยอมให้ HR ที่ไม่ใช่ผู้ลากด)
5. แจ้งเตือนเพิ่ม: ผู้ลาเมื่อ HR บันทึกแทน / HR ยกเลิก · ผู้ลายกเลิกเองไม่แจ้งใคร
6. admin ทั่วไป (ที่ไม่ใช่ HR) **ไม่เห็นใบลา** (ต่างจาก #492 ของใบอื่น เพราะเป็นข้อมูลส่วนบุคคล) · ผู้จัดการทั่วไป/โรงงาน (รวม acting) เห็นเฉพาะใบที่ถึงขั้นสุดท้ายแล้ว (pending_final) หรือที่ตนเคยทำรายการ (เจ้าของตัดสิน 04/12)
7. ล้างข้อมูลทดสอบไม่ลบค่าตั้งค่าฝั่งทดสอบ
8. HR เปลี่ยนประเภทลา (เจ้าของสั่ง 04/12): เก็บประเภทเดิม→ใหม่ในคอลัมน์ `hrlv_events.detail` (jsonb) ไม่แยกตาราง (append-only อยู่แล้ว) · อนุญาตเฉพาะ HR ที่ `hrlv_can_decide` ขั้น HR (จึงรวมกฎกันลายเซ็นซ้ำ) · ไม่แจ้งผู้อนุมัติ (ไม่เดินขั้น) · ไม่นับใบที่เปลี่ยนเป็นลา+ ซ้ำตอนเช็กสิทธิ์
9. ใบที่รออนุมัติแต่ผู้อนุมัติขั้นแผนกถูกถอดบทบาท: ไม่มีใครกดได้ → HR ยกเลิกใบ (ข้อ 4) แล้วผู้ลายื่นใหม่ (ไม่มีปุ่ม "ส่งต่อ" — ยังไม่ได้ขอ)
11. (รอบ 3) แจ้ง HR เมื่อผู้ลาแนบไฟล์: แนบรัวของคนเดียวกันภายใน 10 นาทีแจ้งครั้งเดียว (กัน spam เมื่อแนบหลายไฟล์) · ใน test เหตุการณ์ทั้งหมดอยู่ใน transaction เดียว (now() เท่ากัน) จึงทดสอบหน้าต่าง 10 นาทีด้านที่ "ไม่แจ้งซ้ำ" เท่านั้น
12. (รอบ 3) สถานะ received = มีการแนบไฟล์โดยใครก็ได้ (ผู้ลาหรือ HR) หลังคำขอล่าสุด ไม่ตรวจว่าไฟล์ตรงกับที่ขอ (HR ตรวจเอง) · ใบ rejected/cancelled ไม่แสดงในรายการหลักฐานของ HR
13. (รอบ 3) ใบที่ approved แล้วเปลี่ยนประเภทลาได้ไม่จำกัดจำนวนครั้ง (ทุกครั้งเขียน event + แจ้งผู้ลา) · ไม่เชื่อมเงินเดือน (HR ปรับเอง ตามสเปก)
10. HR ยกเลิกใบของตัวเองที่อนุมัติครบแล้วไม่ได้ → ถ้ามี HR คนเดียวและใบของตัวเอง ไม่มีใครยกเลิกให้ (ต้องเพิ่ม HR อีกคน หรือแก้ด้วย migration)

## ตัวช่วยกลางที่ migration นี้เพิ่ม (โมดูลสำนักงานอื่นเรียกใช้ต่อได้)
- `private.office_work_cfg()` → `(work_start, work_end, break_start, break_end, working_isodow smallint[])` ค่าจาก `office_work_hours` (ไม่มีแถว = 08:00-17:00 พัก 12:00-13:00 จันทร์-เสาร์) · `private.office_is_working_day(date)` → boolean (วันในสัปดาห์อยู่ใน working_isodow และไม่ใช่วันหยุดใน `company_holidays`) · migration ตรวจว่าไม่มีชื่อชนก่อนสร้าง (ถ้ามีแล้ว raise) · ถอนสิทธิ์ anon/authenticated (เรียกจากฟังก์ชัน security definer เท่านั้น)

## ลำดับ deploy
ตารางและ RPC ใหม่ล้วน ไม่กระทบโมดูลอื่น (replace แค่ `private.sandbox_unguarded_tables()` แบบต่อท้ายชื่อ) · apply ก่อนหรือหลัง merge ก็ได้ (ยังไม่มีหน้าเว็บเรียก) · หลัง apply: HR กรอกข้อมูลพนักงาน (`app_hrlv_set_profile`) ทุกคน + ตั้งเลขเอกสารถัดไป + วันหยุดบริษัทปี 2027 ใน `company_holidays`
