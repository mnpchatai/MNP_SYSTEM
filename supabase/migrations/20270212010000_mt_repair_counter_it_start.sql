-- เลขที่ใบคำร้อง/แจ้งซ่อม MT ของแผนก IT ปี 2026 เริ่มที่ IT004/26
--
-- กระดาษจริงของแผนก IT ใช้ถึง IT003/26 แล้ว แต่บน production ยังไม่มีแถว document_counters ของ ('IT','26')
-- เลขตัวอย่างในฟอร์มจึงเป็น IT001/26 และใบแรกที่ออกในระบบจะซ้ำกับกระดาษ
-- (private.next_repair_doc_number ออกเลข = last_number + 1) จึงตั้ง last_number = 3 ใบถัดไปได้ IT004/26
--
-- ปลอดภัยต่อการรันซ้ำและไม่ย้อนกลับ: ถ้าตัวนับ ('IT','26') สูงกว่า 3 อยู่แล้ว (มีเลขออกไปเกินแล้ว) จะคงค่าเดิม ไม่ลดลง
-- ไม่แตะตัวนับของแผนกอื่น ปีอื่น ไม่แก้ตารางอื่น ไม่เปลี่ยนฟังก์ชัน ไม่เปลี่ยนสิทธิ์
-- ลำดับ deploy: ไม่มีโค้ดฝั่งเว็บที่ผูกกับ migration นี้ แต่ต้อง apply ก่อนออกใบ IT ใบแรกของระบบ
--   (ถ้าออกใบแรกก่อน จะได้ IT001/26 และเลขที่ออกไปแล้วแก้ไม่ได้ เลขจะซ้ำกับกระดาษ)
-- Rollback: ลบแถวนี้ได้เฉพาะเมื่อยังไม่มีใบ IT จริงออกจากเลขใหม่
--   (delete from public.document_counters where department_code = 'IT' and year_key = '26' and last_number = 3;)

insert into public.document_counters (department_code, year_key, last_number)
values ('IT', '26', 3)
on conflict (department_code, year_key) do update
  set last_number = greatest(public.document_counters.last_number, excluded.last_number),
      updated_at = case
        when public.document_counters.last_number < excluded.last_number then now()
        else public.document_counters.updated_at
      end;
