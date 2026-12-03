// ลิงก์ของแจ้งเตือนแผนผลิต (action_url = /pp/gantt) ต้องพาไปหน้าแผนผลิตของ PP (#/pp?p=gantt) ทั้ง 3 ช่องทาง
//   กระดิ่งในเว็บ (app.js notificationHref) · อีเมลสรุปเช้า (notify-email linkFor) · Web Push (notify-push pushUrlFor)
// ฝั่งฐานข้อมูล (ผู้รับ ข้อความ ไม่แจ้งซ้ำ) ทดสอบใน supabase/tests/database/gantt_phase4_m3.test.sql
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import test from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8").split("\r\n").join("\n");
const plain = (value) => JSON.parse(JSON.stringify(value));

const ACTION_URL = "/pp/gantt";
const GANTT_HASH = "#/pp?p=gantt";

// ตัดฟังก์ชันระดับบนสุดออกจากไฟล์ทั้งไฟล์ (จบที่ "}" ตัวแรกที่ขึ้นต้นบรรทัด)
function extractFunction(source, signature) {
  const start = source.indexOf(signature);
  assert.ok(start >= 0, `${signature} not found`);
  return source.slice(start, source.indexOf("\n}\n", start) + 3);
}

test("bell: a production plan notification opens the PP plan page; other links are unchanged", () => {
  const context = vm.createContext({ encodeURIComponent, Array });
  vm.runInContext(extractFunction(read("app.js"), "function notificationHref("), context);
  const href = (item) => vm.runInContext("notificationHref", context)(item);
  assert.equal(href({ request_id: null, action_url: ACTION_URL, kind: "event", digest: null }), GANTT_HASH);
  assert.equal(href({ action_url: "/pp/gantt/x" }), null, "only the exact path counts");
  assert.equal(href({ action_url: "/pp" }), null);
  assert.equal(href({ request_id: "r1", action_url: ACTION_URL }), "#/request?id=r1", "a request id still wins");
  assert.equal(href({ action_url: "/ncr/n1" }), "#/ncr?id=n1");
  assert.equal(href({ action_url: "/", kind: "event", digest: null }), "#/dashboard");
});

test("push: a production plan notification opens the PP plan page (relative hash route)", () => {
  const output = ts.transpileModule(read("supabase/functions/notify-push/payload.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(output, { exports, URL, encodeURIComponent, Array, String });
  const row = (overrides = {}) => ({ request_id: null, action_url: null, kind: "event", digest: null, ...overrides });
  assert.equal(exports.pushUrlFor(row({ action_url: ACTION_URL })), GANTT_HASH);
  assert.equal(exports.pushUrlFor(row({ action_url: "/pp/gantt/x" })), "#/notifications");
  assert.equal(exports.pushUrlFor(row({ action_url: "/ncr/abc" })), "#/ncr?id=abc", "existing routes are unchanged");
});

test("email: the morning summary links to the PP plan page on the app host", () => {
  const source = extractFunction(read("supabase/functions/notify-email/index.ts"), "function linkFor(");
  const output = ts.transpileModule(`type PendingNotification = { request_id: string | null; action_url: string | null };\n${source}`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const context = vm.createContext({ encodeURIComponent, appBaseUrl: () => "https://example.test/app" });
  vm.runInContext(`${output}\nglobalThis.linkFor = linkFor;`, context);
  const link = (row) => plain(vm.runInContext("linkFor", context)(row));
  assert.equal(link({ request_id: null, action_url: ACTION_URL }), `https://example.test/app/${GANTT_HASH}`);
  assert.equal(link({ request_id: null, action_url: "/pp/gantt/x" }), "https://example.test/app/#/notifications");
  assert.equal(link({ request_id: "r1", action_url: null }), "https://example.test/app/#/request?id=r1", "existing links are unchanged");
});

test("the three link rules, the database and the plan page use the same path and hash route", () => {
  const migration = read("supabase/migrations/20270130010000_gantt_phase4_m3_alerts.sql");
  assert.ok(migration.includes(`'${ACTION_URL}'`), "the migration writes the action_url");
  for (const file of ["app.js", "supabase/functions/notify-email/index.ts", "supabase/functions/notify-push/payload.ts"]) {
    const source = read(file);
    assert.ok(source.includes(`"${ACTION_URL}"`), `${file} recognises the path`);
    assert.ok(source.includes(GANTT_HASH), `${file} builds the plan hash`);
  }
  assert.ok(read("modules/gantt-pages.js").includes(GANTT_HASH), "the plan page lives on the same route");
});
