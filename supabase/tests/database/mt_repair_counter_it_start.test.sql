-- ทดสอบ 20270212010000_mt_repair_counter_it_start.sql
--   1) ตัวนับใบแจ้งซ่อม MT ของแผนก IT ปี 2026 อย่างน้อย 3 (ใบถัดไปได้ IT004/26 ต่อจากกระดาษ)
--   2) มีแถวเดียว และไม่แตะตัวนับ NCR / แผนก QA
begin;

create extension if not exists pgtap with schema extensions;
select plan(3);

select ok(
  (select last_number from public.document_counters where department_code = 'IT' and year_key = '26') >= 3,
  'the IT repair counter for 2026 is at least 3, so the next real number is IT004/26 or later'
);
select is(
  (select count(*)::int from public.document_counters where department_code = 'IT' and year_key = '26'),
  1,
  'there is exactly one IT counter row for 2026'
);
select is(
  (select last_number from public.document_counters where department_code = 'NCR' and year_key = '26'),
  51,
  'the NCR counter is untouched by this migration'
);

select * from finish();
rollback;
