import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import test from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const source = readFileSync(new URL("../../supabase/functions/notify-email/body.ts", import.meta.url), "utf8");
const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const exports = {};
vm.runInNewContext(output, { exports, Object, String, Array });
const { statusFromBody, localizeStatuses, escapeHtml, bodyToHtml, dedupeBodyForEmail } = exports;

const approverBody = [
  "MT-2026-0012 · ปั๊มน้ำรั่ว · ปั๊ม P-01",
  "ผู้ยื่น: สมชาย ใจดี (MT)",
  "ประเภท: ใบแจ้งซ่อม MT · ขั้น: ผู้จัดการอนุมัติ",
  "รายละเอียด: น้ำรั่วที่ซีล",
  "ต้องการภายใน: 25/12/2026",
  "ขั้นก่อนหน้า: หัวหน้าแผนก อนุมัติโดย สมหญิง · ความเห็น: ด่วน",
  "สิ่งที่ต้องทำ: พิจารณาอนุมัติ",
].join("\n");

test("statusFromBody reads the first line of a multi-line body", () => {
  const body = ["MT-2026-0012 เปลี่ยนเป็น ไม่อนุมัติ", "เรื่อง: ปั๊มน้ำรั่ว", "โดย: สมศักดิ์", "เหตุผล: ราคาสูง เปลี่ยนเป็น approved"].join("\n");
  assert.equal(statusFromBody(body), "rejected");
  assert.equal(statusFromBody("MT-2026-0012 เปลี่ยนเป็น approved\r\nโดย: x"), "approved");
  assert.equal(statusFromBody("MT-2026-0012 เปลี่ยนเป็น รออนุมัติ"), "pending_approval");
  // บรรทัดถัดไปที่ผู้ใช้พิมพ์เองต้องไม่ถูกอ่านเป็นสถานะ
  assert.equal(statusFromBody("MT-2026-0012 · ปั๊มน้ำรั่ว\nMT-2026-0013 เปลี่ยนเป็น approved"), null);
  assert.equal(statusFromBody(null), null);
  assert.equal(statusFromBody("MT-2026-0012 · ปั๊มน้ำรั่ว"), null);
});

test("localizeStatuses only translates the first line, never user-typed lines", () => {
  const body = "MT-2026-0012 เปลี่ยนเป็น approved\nเหตุผล: อย่า cancelled เพราะ rejected ไม่ได้";
  assert.equal(localizeStatuses(body), "MT-2026-0012 เปลี่ยนเป็น อนุมัติแล้ว\nเหตุผล: อย่า cancelled เพราะ rejected ไม่ได้");
  assert.equal(localizeStatuses("MT-2026-0001 เปลี่ยนเป็น more_info"), "MT-2026-0001 เปลี่ยนเป็น ขอข้อมูลเพิ่ม");
  assert.equal(localizeStatuses("a approved\r\nb approved"), "a อนุมัติแล้ว\r\nb approved");
  assert.equal(localizeStatuses(""), "");
});

test("body is escaped first, then line breaks become <br>", () => {
  assert.equal(escapeHtml(`<b>"x" & 'y'</b>`), "&lt;b&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/b&gt;");
  assert.equal(bodyToHtml("a\nb\r\nc"), "a<br>b<br>c");
  const html = bodyToHtml("MT-2026-0001 · <script>alert(1)</script>\nเหตุผล: a & b");
  assert.equal(html, "MT-2026-0001 · &lt;script&gt;alert(1)&lt;/script&gt;<br>เหตุผล: a &amp; b");
  assert.ok(!html.includes("<script"));
  // <br> เป็นแท็กเดียวที่ถูกสร้างขึ้นเอง
  assert.deepEqual([...html.matchAll(/<[^>]+>/g)].map((m) => m[0]), ["<br>"]);
});

test("dedupeBodyForEmail drops what the fields table and the next box already show", () => {
  const result = dedupeBodyForEmail(approverBody, { requestNo: "MT-2026-0012", hasFields: true, hasNext: true });
  assert.equal(result, [
    "ขั้น: ผู้จัดการอนุมัติ",
    "รายละเอียด: น้ำรั่วที่ซีล",
    "ขั้นก่อนหน้า: หัวหน้าแผนก อนุมัติโดย สมหญิง · ความเห็น: ด่วน",
  ].join("\n"));
});

test("dedupeBodyForEmail keeps lines the email does not show", () => {
  const statusBody = ["MT-2026-0012 เปลี่ยนเป็น ไม่อนุมัติ", "เรื่อง: ปั๊มน้ำรั่ว", "ประเภท: ใบแจ้งซ่อม MT", "ต้องการภายใน: 25/12/2026", "โดย: สมศักดิ์ ผู้อนุมัติ", "เหตุผล: ราคาสูงเกินไป"].join("\n");
  assert.equal(
    dedupeBodyForEmail(statusBody, { requestNo: "MT-2026-0012", hasFields: true, hasNext: true }),
    "MT-2026-0012 เปลี่ยนเป็น ไม่อนุมัติ\nโดย: สมศักดิ์ ผู้อนุมัติ\nเหตุผล: ราคาสูงเกินไป",
  );
  // ไม่มีตารางข้อมูล (ดึงรายละเอียดคำร้องไม่ได้) = ไม่ตัดอะไรที่เป็นข้อมูลเลย
  assert.equal(dedupeBodyForEmail(approverBody, { requestNo: null, hasFields: false, hasNext: false }), approverBody);
  // มีตารางแต่ไม่มีกล่อง "สิ่งที่ต้องทำต่อ" = เก็บบรรทัดสิ่งที่ต้องทำไว้
  const noNext = dedupeBodyForEmail(approverBody, { requestNo: "MT-2026-0012", hasFields: true, hasNext: false });
  assert.ok(noNext.split("\n").includes("สิ่งที่ต้องทำ: พิจารณาอนุมัติ"));
  assert.ok(!noNext.includes("ผู้ยื่น:"));
  // บรรทัดแรกที่เลขที่ไม่ตรงกับคำร้องไม่ถูกตัด
  assert.ok(dedupeBodyForEmail(approverBody, { requestNo: "MT-2026-0999", hasFields: true, hasNext: true }).startsWith("MT-2026-0012 · "));
});

test("dedupeBodyForEmail leaves a legacy single-line body untouched", () => {
  const legacy = "MT-2026-0012 · ปั๊มน้ำรั่ว · หมายเหตุ: รอชิ้นส่วน";
  assert.equal(dedupeBodyForEmail(legacy, { requestNo: "MT-2026-0012", hasFields: true, hasNext: true }), legacy);
  assert.equal(dedupeBodyForEmail(null, { requestNo: "MT-2026-0012", hasFields: true, hasNext: true }), "");
  // ทุกบรรทัดซ้ำ = ว่าง (อีเมลไม่ใส่ย่อหน้า body)
  assert.equal(dedupeBodyForEmail("MT-2026-0001 · เรื่อง\nผู้ยื่น: a", { requestNo: "MT-2026-0001", hasFields: true, hasNext: true }), "");
});
