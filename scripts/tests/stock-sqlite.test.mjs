import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

// ตัวอ่านไฟล์ SQLite ของโมดูลสต็อกสินค้า (modules/stock-sqlite.js): ฐานข้อมูลสร้างตอนรันเทสต์ด้วย node:sqlite (ข้อมูลสมมติทั้งหมด)
const require = createRequire(import.meta.url);
const { openDatabase, readTables, SqliteError } = require("../../modules/stock-sqlite.js");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stk-sqlite-"));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
let counter = 0;
function make(setup, { pageSize = 4096, wal = false } = {}) {
  const file = path.join(dir, `t${counter += 1}.db`);
  const db = new DatabaseSync(file);
  if (!wal) db.exec(`PRAGMA page_size=${pageSize}; PRAGMA journal_mode=DELETE;`);
  else db.exec("PRAGMA journal_mode=WAL;");
  setup(db);
  return { db, file, bytes: () => new Uint8Array(fs.readFileSync(file)) };
}
const expectCode = (fn, code) => assert.throws(fn, (error) => error instanceof SqliteError && error.code === code && /[\u0E00-\u0E7F]/.test(error.message), `ต้องปฏิเสธด้วยรหัส ${code} และข้อความไทย`);

test("อ่านทุกชนิดค่า: จำนวนเต็มทุกขนาด ทศนิยม ข้อความไทย NULL blob และ INTEGER PRIMARY KEY เป็น rowid", () => {
  const { db, bytes } = make((conn) => {
    conn.exec("CREATE TABLE t (_id integer primary key autoincrement, a integer, b real, c text, d blob, e)");
    const insert = conn.prepare("INSERT INTO t (a, b, c, d, e) VALUES (?, ?, ?, ?, ?)");
    const ints = [0, 1, -1, 127, -128, 300, -300, 70000, -70000, 3000000000, -3000000000, 2 ** 40, -(2 ** 40), 2 ** 52];
    ints.forEach((n) => insert.run(n, n / 8, `ข้อความ ${n}`, new Uint8Array([1, 2, 3, n & 255]), null));
    insert.run(9007199254740993n, 1.5, "", new Uint8Array(0), 7);
  });
  const rows = openDatabase(bytes()).rows("t");
  assert.equal(rows.length, 15);
  assert.deepEqual(rows.map((row) => row._id), Array.from({ length: 15 }, (_, i) => i + 1));
  assert.deepEqual(rows.slice(0, 14).map((row) => row.a), [0, 1, -1, 127, -128, 300, -300, 70000, -70000, 3000000000, -3000000000, 2 ** 40, -(2 ** 40), 2 ** 52]);
  assert.equal(rows[14].a, 9007199254740993n, "เกินช่วงปลอดภัยของ Number คืนเป็น BigInt");
  assert.equal(rows[5].b, 300 / 8);
  assert.equal(rows[3].c, "ข้อความ 127");
  assert.equal(rows[0].e, null);
  assert.equal(rows[14].e, 7);
  assert.deepEqual([...rows[2].d], [1, 2, 3, 255]);
  assert.equal(rows[14].c, "");
  db.close();
});

test("ข้อความยาวที่ต้องใช้หน้า overflow หลายหน้า (ขนาดหน้าเล็ก) อ่านกลับตรงตัว", () => {
  const long = "ก".repeat(9000) + "z".repeat(5000);
  const blob = Uint8Array.from({ length: 20000 }, (_, i) => (i * 7) % 256);
  const { db, bytes } = make((conn) => {
    conn.exec("CREATE TABLE doc (_id integer primary key, body text, raw blob, tail integer)");
    conn.prepare("INSERT INTO doc VALUES (1, ?, ?, 42)").run(long, blob);
    conn.prepare("INSERT INTO doc VALUES (2, ?, ?, 43)").run("สั้น", new Uint8Array([9]));
  }, { pageSize: 512 });
  const rows = openDatabase(bytes()).rows("doc");
  assert.equal(rows[0].body, long);
  assert.deepEqual(rows[0].raw, blob);
  assert.equal(rows[0].tail, 42);
  assert.equal(rows[1].body, "สั้น");
  db.close();
});

test("ต้นไม้หลายชั้น (interior มากกว่าหนึ่งระดับ): หลายหมื่นแถวบนหน้า 512 ไบต์ครบและเรียงตาม rowid", () => {
  const { db, bytes } = make((conn) => {
    conn.exec("CREATE TABLE big (_id integer primary key autoincrement, n integer, label text)");
    const insert = conn.prepare("INSERT INTO big (n, label) VALUES (?, ?)");
    conn.exec("BEGIN");
    for (let i = 1; i <= 30000; i += 1) insert.run(i * 3, `รายการที่ ${i} ${"x".repeat(i % 40)}`);
    conn.exec("COMMIT");
  }, { pageSize: 512 });
  const data = bytes();
  const reader = openDatabase(data);
  const rows = reader.rows("big");
  assert.equal(rows.length, 30000);
  assert.ok(rows.every((row, i) => row._id === i + 1 && row.n === (i + 1) * 3 && row.label.startsWith(`รายการที่ ${i + 1} `)));
  // ยืนยันว่าต้นไม้ลึกจริง: รากเป็นหน้าใน และลูกของรากก็เป็นหน้าใน
  const rootPage = db.prepare("SELECT rootpage FROM sqlite_master WHERE name='big'").get().rootpage;
  const kindAt = (page) => data[(page - 1) * 512];
  assert.equal(kindAt(rootPage), 0x05);
  const view = new DataView(data.buffer, data.byteOffset);
  const cellPointer = view.getUint16((rootPage - 1) * 512 + 12);
  const child = view.getUint32((rootPage - 1) * 512 + cellPointer);
  assert.equal(kindAt(child), 0x05, "ชั้นที่สองก็เป็นหน้าใน (ต้นไม้ลึกอย่างน้อยสามชั้น)");
  db.close();
});

test("คอลัมน์ที่เพิ่มด้วย ALTER TABLE: แถวเก่าได้ค่า DEFAULT หรือ null · ชื่อคอลัมน์มาจาก CREATE TABLE", () => {
  const { db, bytes } = make((conn) => {
    conn.exec('CREATE TABLE "my table" (_id integer primary key, "first name" text, qty real default 0)');
    conn.exec("INSERT INTO \"my table\" (\"first name\", qty) VALUES ('ก', 2), ('ข', 3)");
    conn.exec("ALTER TABLE \"my table\" ADD COLUMN cloud_id text");
    conn.exec("ALTER TABLE \"my table\" ADD COLUMN state text DEFAULT 'dsPaid'");
    conn.exec("ALTER TABLE \"my table\" ADD COLUMN rate real DEFAULT 1.5");
    conn.exec("ALTER TABLE \"my table\" ADD COLUMN flag integer DEFAULT -3");
    conn.exec("INSERT INTO \"my table\" (\"first name\", cloud_id, state, rate, flag) VALUES ('ค', 'c3', 'dsUnpaid', 9, 4)");
  });
  const reader = openDatabase(bytes());
  assert.deepEqual(reader.columns("my table"), ["_id", "first name", "qty", "cloud_id", "state", "rate", "flag"]);
  const rows = reader.rows("my table");
  assert.deepEqual(rows[0], { _id: 1, "first name": "ก", qty: 2, cloud_id: null, state: "dsPaid", rate: 1.5, flag: -3 });
  assert.equal(rows[1].state, "dsPaid");
  assert.deepEqual(rows[2], { _id: 3, "first name": "ค", qty: 0, cloud_id: "c3", state: "dsUnpaid", rate: 9, flag: 4 });
  db.close();
});

test("readTables ให้ทุกตารางในครั้งเดียว · hasTable / ตารางที่ไม่มี", () => {
  const { db, bytes } = make((conn) => { conn.exec("CREATE TABLE a (_id integer primary key, x text); CREATE TABLE b (_id integer primary key); INSERT INTO a (x) VALUES ('1')"); });
  const tables = readTables(bytes());
  assert.deepEqual(Object.keys(tables).sort(), ["a", "b"]);
  assert.equal(tables.a[0].x, "1");
  assert.equal(openDatabase(bytes()).hasTable("zzz"), false);
  expectCode(() => openDatabase(bytes()).rows("zzz"), "NO_TABLE");
  db.close();
});

test("ปฏิเสธด้วยข้อความไทย: ไม่ใช่ SQLite · ไฟล์ขาด · ใหญ่เกิน 64 MB · โหมด WAL ที่ข้อมูลยังไม่อยู่ในไฟล์", () => {
  expectCode(() => openDatabase(new TextEncoder().encode("นี่ไม่ใช่ฐานข้อมูล".repeat(20))), "NOT_SQLITE");
  expectCode(() => openDatabase(new Uint8Array(10)), "NOT_SQLITE");
  const { db, bytes } = make((conn) => {
    conn.exec("CREATE TABLE t (_id integer primary key, x text)");
    const insert = conn.prepare("INSERT INTO t (x) VALUES (?)");
    for (let i = 0; i < 400; i += 1) insert.run("y".repeat(500));
  });
  const good = bytes();
  assert.equal(openDatabase(good).rows("t").length, 400);
  expectCode(() => openDatabase(good.subarray(0, good.length - 4096)), "TRUNCATED");
  expectCode(() => openDatabase(good.subarray(0, good.length - 100)), "TRUNCATED");
  db.close();
  const huge = new Uint8Array(64 * 1024 * 1024 + 1);
  huge.set(new TextEncoder().encode("SQLite format 3\0"));
  expectCode(() => openDatabase(huge), "TOO_LARGE");
  // WAL: ข้อมูลที่เขียนล่าสุดยังอยู่ในไฟล์ -wal (ยังไม่ checkpoint) ไฟล์หลักเดี่ยว ๆ ต้องไม่ถูกอ่านเหมือนครบ
  const wal = make((conn) => {
    conn.exec("PRAGMA wal_autocheckpoint=0; CREATE TABLE t (_id integer primary key, x text); INSERT INTO t (x) VALUES ('ในไฟล์ wal เท่านั้น')");
  }, { wal: true });
  expectCode(() => openDatabase(wal.bytes()), "WAL");
  wal.db.close();
});

test("ไฟล์ WAL ที่ checkpoint แล้ว (ข้อมูลครบในไฟล์หลัก) อ่านได้ และบอกว่าเป็นโหมด WAL", () => {
  const { db, bytes } = make((conn) => {
    conn.exec("CREATE TABLE t (_id integer primary key, x text); INSERT INTO t (x) VALUES ('ครบ'), ('ในไฟล์')");
    conn.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  }, { wal: true });
  db.close();
  const reader = openDatabase(bytes());
  assert.equal(reader.walMode, true);
  assert.deepEqual(reader.rows("t").map((row) => row.x), ["ครบ", "ในไฟล์"]);
});
