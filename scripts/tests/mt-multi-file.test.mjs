import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

// ช่องแนบไฟล์ของใบแจ้งซ่อม MT ต้องสะสมไฟล์ (เลือกรอบที่ 2 แล้วรูปแรกไม่หาย) — เปิดแบบ opt-in ด้วย data-attachment-accumulate
// ที่เหลือของระบบเพื่อนไม่เปิด จึงพฤติกรรมเดิม · เพดานจำนวน/ขนาดใช้ของ attachment-image.js (10 ไฟล์ รวม 20 MB) ซึ่ง optionalAttachments ใน app.js ตรวจซ้ำตอนส่ง
const mt = fs.readFileSync("modules/module-mt.js", "utf8");
const app = fs.readFileSync("app.js", "utf8");

test("the MT repair form file input accumulates picks", () => {
  assert.match(mt, /id="repair-attachment" name="attachment" type="file" multiple data-attachment-accumulate accept=/);
});

test("every MT file field built by extraFilesFieldHtml opts in to accumulating", () => {
  // แต่ละการเรียกจบด้วย ")}" ติดกับ ${...} ของ template (บางตัวมี ${} ซ้อนในอาร์กิวเมนต์ จึงจับจาก "(" ถึง ")}" ตัวแรกที่ตามด้วยช่องว่างหรือ <)
  const calls = mt.match(/extraFilesFieldHtml\(.*?\)\}(?=\s|<)/g) ?? [];
  assert.ok(calls.length >= 5, "MT has order, reschedule, assign, finish and verify file fields");
  for (const call of calls) assert.match(call, /\{ accumulate: true \}/, call);
});

test("extraFilesFieldHtml only adds data-attachment-accumulate when asked, so other pages keep the old behavior", () => {
  const helper = app.match(/function extraFilesFieldHtml\([\s\S]*?\n\}/)?.[0] ?? "";
  assert.match(helper, /accumulate = false/);
  assert.match(helper, /multiple\$\{accumulate \? " data-attachment-accumulate" : ""\} accept=/);
  // หน้าอื่นของ app.js ที่เรียกโดยไม่ส่ง accumulate ต้องไม่มี attribute นี้
  assert.doesNotMatch(app, /extraFilesFieldHtml\([^\n]*accumulate: true/);
});

test("the shared attachment helper still caps at 10 files, which is what optionalAttachments checks on submit", () => {
  const image = fs.readFileSync("modules/attachment-image.js", "utf8");
  assert.match(image, /const MAX_BATCH_FILES = 10;/);
  assert.match(app, /window\.MNP_ATTACHMENT_IMAGE\?\.checkBatch\(files\)/);
});
