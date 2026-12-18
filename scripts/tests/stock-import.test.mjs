import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

// แปลงไฟล์สำรอง StoDo เป็น payload ของ app_stk_import_stodo + นำเข้าสินค้าจาก Excel (modules/stock-import.js) · ฐานข้อมูลสร้างตอนรันเทสต์จากข้อมูลสมมติ
const require = createRequire(import.meta.url);
const { openDatabase } = require("../../modules/stock-sqlite.js");
const I = require("../../modules/stock-import.js");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stk-import-"));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const SECRET_URL = "https://firebasestorage.example/v0/b/x/o/photo.jpg?alt=media&token=SECRET-TOKEN";
const SECRET_MAIL = "owner.person@example.invalid";
let backupCount = 0;
function buildBackup() {
  const file = path.join(dir, `stodo_backup_2026-01-05_${backupCount += 1}.bp2`);
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE documents (_id integer primary key autoincrement, doc_type integer default 0, add_date date, doc_date date, doc_num text, doc_description text, doc_state text default 'dsPaid', doc_contras_id integer default -1, modified_time integer, doc_discount real default 0, doc_store_id integer default -2, doc_dest_store_id integer default -1, cloud_id text, owner text, doc_stock_state integer default 0);
    CREATE TABLE tovars (_id integer primary key autoincrement, barcode text, name text, image_file text, description text, measure text, decimal_quantity real default 0, min_quantity real default 0, cloud_id text, sku text);
    CREATE TABLE doc_lines (_id integer primary key autoincrement, doc_id integer, tovar_id integer, modified_time integer, decimal_quantity real default 0, cloud_id text, stock_diff real default 0);
    CREATE TABLE backup_tovars (_id integer primary key autoincrement, tovar_id integer, doc_line_id integer, doc_id integer, decimal_quantity real default 0, store_quantity real default 0);
    CREATE TABLE contragents (_id integer primary key autoincrement, cont_name text, cont_phone text, cont_remark text, cont_email text, cont_type integer default -1, cloud_id text);
    CREATE TABLE stores (_id integer primary key autoincrement, hidden integer default 0, name text, color integer default -1, cloud_id text);
    CREATE TABLE stock (_id integer primary key autoincrement, min_quantity real default 0, tovar_id integer, store_id integer default -2, decimal_quantity real default 0);
    CREATE TABLE tags (_id integer primary key autoincrement, name text, color integer default -1, cloud_id text);
    CREATE TABLE tovar_tags (_id integer primary key autoincrement, tag_id integer, tovar_id integer, cloud_id text);
  `);
  // คลัง: _id -2 ก็เป็นคลังจริง (เหมือนไฟล์จริง) สีเป็นจำนวนเต็ม ARGB ติดลบ
  db.exec(`INSERT INTO stores (_id, name, color, cloud_id) VALUES (-2, 'คลังหลัก', -16711936, 'st-main'), (1, 'คลังรอง', -1, 'st-b'), (2, 'คลังเขียว', -14575885, 'st-c')`);
  db.exec(`INSERT INTO tags (_id, name, color, cloud_id) VALUES (1, 'โซน A', -769226, 'tg-a'), (2, 'โซน B', -1, 'tg-b')`);
  db.exec(`INSERT INTO contragents (_id, cont_name, cont_phone, cont_remark, cont_email, cont_type, cloud_id) VALUES (1, 'ผู้ขายหนึ่ง', '081', 'หมายเหตุ', '${SECRET_MAIL}', 0, 'pt-s'), (2, 'ลูกค้าหนึ่ง', '', '', '', 1, 'pt-c')`);
  db.exec(`INSERT INTO tovars (_id, barcode, name, image_file, description, measure, min_quantity, cloud_id, sku) VALUES
    (1, '8850001', 'น็อต M6', '${SECRET_URL}', 'รายละเอียด', 'ตัว', 10, 'g-1', 'SK-1'),
    (2, '', 'สายไฟ', '', '', 'เมตร', 0, 'g-2', ''),
    (3, '8850001', 'น็อต M6', '', '', '', 5, 'g-3', 'SK-3'),
    (4, '8850004', 'ท่อ', '', '', 'เส้น', 0, 'g-4', '')`);
  db.exec(`INSERT INTO tovar_tags (tag_id, tovar_id, cloud_id) VALUES (1, 1, 'l1'), (2, 1, 'l2'), (9, 1, 'l3'), (1, 99, 'l4')`);
  db.exec(`INSERT INTO stock (min_quantity, tovar_id, store_id, decimal_quantity) VALUES (10, 1, -2, 4), (0, 1, 1, 6.5), (0, 2, -2, 0), (0, 3, 2, -2), (0, 4, 1, 1.25)`);
  db.exec(`INSERT INTO documents (_id, doc_type, doc_date, doc_num, doc_description, doc_state, doc_contras_id, modified_time, doc_store_id, doc_dest_store_id, cloud_id, owner, doc_stock_state) VALUES
    (1, 1, '2026-01-02', 'IN-1', 'รับของ', 'dsUnpaid', 1, 1767312000000, -2, -1, 'd-1', '${SECRET_MAIL}', 0),
    (2, 2, '2026-01-03', '', '', 'dsPaid', 2, 1767398400000, -2, -1, 'd-2', '${SECRET_MAIL}', 0),
    (3, 3, '2026-01-03', 'TR-1', '', 'dsPaid', -1, 1767398500000, -2, 1, 'd-3', '', 0),
    (4, 0, '2026-01-04', 'CT-1', 'นับรอบ', 'dsPaid', -1, 1767484800000, 1, -1, 'd-4', '', 0),
    (5, 2, '2026-01-04', 'OUT-5', 'ใบสั่ง', 'dsUnpaid', 2, 1767484900000, -2, -1, 'd-5', '', 2),
    (6, 1, '2026-01-05', '', 'ไม่มีรายการ', 'dsPaid', 1, 1767571200000, -2, -1, 'd-6', '', 0)`);
  db.exec(`INSERT INTO doc_lines (_id, doc_id, tovar_id, decimal_quantity, cloud_id, stock_diff) VALUES
    (10, 1, 1, 10, 'l-a', 0), (11, 1, 2, 3.5, 'l-b', 0), (12, 2, 1, 2, 'l-c', 0), (13, 3, 1, 1, 'l-d', 0), (14, 4, 4, 1.25, 'l-e', 0.25), (15, 5, 1, 7, 'l-f', 0), (9, 1, 4, 2, 'l-g', 0)`);
  db.exec(`INSERT INTO backup_tovars (tovar_id, doc_line_id, doc_id, store_quantity) VALUES (4, 14, 4, 1)`);
  db.close();
  return new Uint8Array(fs.readFileSync(file));
}

test("แปลงไฟล์สำรอง: จำนวน expected นับจากตารางต้นทาง และสัดส่วนที่แปลงตรงกัน", () => {
  const { payload, summary } = I.mapStodo(openDatabase(buildBackup()), { fileName: "stodo_backup_2026-01-05.bp2" });
  assert.deepEqual(payload.expected, { goods: 4, stores: 3, partners: 2, tags: 2, documents: 6, incoming: 2, outgoing: 2, counts: 1, transfers: 1, drafts: 1, lines: 7, stockRows: 5, totalQuantity: 9.75, negative: 1 });
  assert.equal(payload.backupDate, "2026-01-05");
  assert.equal(payload.fileName, "stodo_backup_2026-01-05.bp2");
  assert.equal(payload.goods.length, 4);
  assert.equal(payload.documents.length, 6);
  assert.equal(payload.lines.length, 7);
  assert.equal(payload.stock.length, 5);
  assert.equal(payload.skippedTagLinks, 2, "ป้ายที่ชี้ไปสินค้าหรือป้ายที่ถูกลบ ถูกข้ามและนับ");
  assert.deepEqual(payload.goodsTags, [["g-1", "tg-a"], ["g-1", "tg-b"]]);
  assert.equal(summary.skippedTagLinks, 2);
  assert.equal(summary.duplicateNames, 1);
  assert.equal(summary.duplicateBarcodes, 1);
  assert.equal(summary.withoutUnit, 1);
  assert.equal(summary.documentsWithoutLines, 1);
});

test("แปลงแต่ละตาราง: สีเป็น #rrggbb · ชนิดเอกสาร · ร่าง · ชำระ · lineNo ตาม doc_lines._id · ยอดก่อนนับและผลต่าง", () => {
  const { payload } = I.mapStodo(openDatabase(buildBackup()), { fileName: "x.bp2" });
  assert.deepEqual(payload.stores, [["st-main", -2, "คลังหลัก", "#00ff00"], ["st-b", 1, "คลังรอง", null], ["st-c", 2, "คลังเขียว", "#2196f3"]]);
  assert.deepEqual(payload.tags, [["tg-a", "โซน A", "#f44336"], ["tg-b", "โซน B", null]]);
  assert.deepEqual(payload.partners, [["pt-s", "supplier", "ผู้ขายหนึ่ง", "081", "หมายเหตุ"], ["pt-c", "customer", "ลูกค้าหนึ่ง", "", ""]]);
  assert.deepEqual(payload.goods[0], ["g-1", 1, "น็อต M6", "SK-1", "8850001", "รายละเอียด", "ตัว", 10]);
  assert.deepEqual(payload.stock.find((row) => row[0] === "g-3"), ["g-3", "st-c", -2, 0]);
  const doc = (id) => payload.documents.find((row) => row[0] === id);
  assert.deepEqual(doc("d-1"), ["d-1", "in", "IN-1", "2026-01-02", "st-main", null, "pt-s", false, false, "รับของ", 1767312000000]);
  assert.deepEqual(doc("d-2").slice(1, 9), ["out", "", "2026-01-03", "st-main", null, "pt-c", true, false]);
  assert.deepEqual(doc("d-3").slice(1, 8), ["transfer", "TR-1", "2026-01-03", "st-main", "st-b", null, true]);
  assert.deepEqual(doc("d-4").slice(1, 5), ["count", "CT-1", "2026-01-04", "st-b"]);
  assert.equal(doc("d-5")[8], true, "doc_stock_state 2 = ร่าง/ใบสั่ง");
  const lineNo = (id) => payload.lines.find((row) => row[0] === id)[2];
  assert.deepEqual(["l-g", "l-a", "l-b"].map(lineNo), [1, 2, 3], "ลำดับตาม doc_lines._id (9, 10, 11) ไม่ใช่ลำดับที่ใส่");
  assert.deepEqual(payload.lines.find((row) => row[0] === "l-e"), ["l-e", "d-4", 1, "g-4", 1.25, 1, 0.25]);
  assert.deepEqual(payload.lines.find((row) => row[0] === "l-a").slice(5), [null, null], "เอกสารที่ไม่ใช่การนับไม่มียอดก่อน/ผลต่าง");
});

test("payload ไม่มี URL ของ Firebase และอีเมลเจ้าของ", () => {
  const { payload } = I.mapStodo(openDatabase(buildBackup()), { fileName: "x.bp2" });
  const json = JSON.stringify(payload);
  assert.equal(json.includes("SECRET-TOKEN"), false);
  assert.equal(json.includes("firebase"), false);
  assert.equal(json.includes(SECRET_MAIL), false);
  assert.equal(json.includes("http"), false);
});

test("buildPayload ของ harness (ตารางที่อ่านแล้ว) ให้ payload เดียวกัน และรับ backupDate", () => {
  const db = openDatabase(buildBackup());
  const tables = Object.fromEntries(db.tableNames().map((name) => [name, db.rows(name)]));
  const a = I.buildPayload(tables, { fileName: "no-date.bp2", backupDate: "2026-02-03" });
  assert.equal(a.backupDate, "2026-02-03");
  assert.deepEqual({ ...a, backupDate: null, fileName: "" }, { ...I.mapStodo(db, { fileName: "" }).payload, backupDate: null });
});

test("ไฟล์ที่ไม่ใช่ของ StoDo / ข้อมูลไม่ครบ ปฏิเสธด้วยข้อความไทย", () => {
  const file = path.join(dir, "other.db");
  const other = new DatabaseSync(file);
  other.exec("CREATE TABLE x (a integer)");
  other.close();
  assert.throws(() => I.mapStodo(openDatabase(new Uint8Array(fs.readFileSync(file)))), /ไม่ใช่ไฟล์สำรองของ StoDo/);
  const db = openDatabase(buildBackup());
  const tables = Object.fromEntries(db.tableNames().map((name) => [name, db.rows(name)]));
  tables.doc_lines.push({ _id: 99, doc_id: 999, tovar_id: 1, decimal_quantity: 1, cloud_id: "z", stock_diff: 0 });
  assert.throws(() => I.buildPayload(tables, {}), /อ้างเอกสารหรือสินค้าที่ไม่มี/);
});

test("md5 และ id ของสินค้าตรงกับ md5(...)::uuid ของฐานข้อมูล · colorHex", () => {
  for (const text of ["", "a", "stodo:goods:abc", "ก".repeat(70), "x".repeat(300)]) assert.equal(I.md5Hex(text), crypto.createHash("md5").update(text).digest("hex"));
  assert.equal(I.goodsIdOf("g-1"), I.uuidOf(crypto.createHash("md5").update("stodo:goods:g-1").digest("hex")));
  assert.match(I.goodsIdOf("g-1"), /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.equal(I.colorHex(-16777216), "#000000");
  assert.equal(I.colorHex(-1), null);
  assert.equal(I.colorHex(null), null);
  assert.equal(I.colorHex(0xff112233 | 0), "#112233");
});

// ---------- Excel ----------
const goods = [
  { id: "00000000-0000-4000-8000-000000000001", revision: 3, name: "น็อต", sku: "SK-1", barcode: "111", description: "", unit: "ตัว", minQuantity: 5, tagIds: ["tag-a"] },
  { id: "00000000-0000-4000-8000-000000000002", revision: 1, name: "สกรู", sku: "SK-2", barcode: "222", description: "", unit: "ตัว", minQuantity: 0, tagIds: [] },
  { id: "00000000-0000-4000-8000-000000000003", revision: 1, name: "สกรู 2", sku: "SK-2", barcode: "333", description: "", unit: "ตัว", minQuantity: 0, tagIds: [] },
  { id: "00000000-0000-4000-8000-000000000004", revision: 1, name: "ท่อ", sku: "", barcode: "444", description: "", unit: "เส้น", minQuantity: 0, tagIds: [] },
];
const tags = [{ id: "tag-a", name: "โซน A" }, { id: "tag-b", name: "โซน B" }];
let seq = 0;
const makeId = () => `new-${(seq += 1)}`;
const HEAD = ["รหัสระบบ", "ชื่อสินค้า", "SKU", "บาร์โค้ด", "รายละเอียด", "หน่วย", "ขั้นต่ำ", "ป้าย", "จำนวน"];

test("Excel: จับคู่ตามรหัสระบบ แล้ว SKU/บาร์โค้ดที่เป็นของสินค้าเดียว มิฉะนั้นใหม่ · ซ้ำคลุมเครือรายงานและไม่นำเข้า", () => {
  seq = 0;
  const sheet = [
    ["รายงานสินค้า"], HEAD,
    [goods[1].id, "สกรู", "SK-2", "222", "", "ตัว", "0", "", "99"], // ไม่เปลี่ยน (จำนวนไม่นำเข้า)
    ["", "น็อตใหม่ชื่อ", "SK-1", "111", "", "ตัว", "5", "โซน A", ""], // ตรงตาม SKU (เป็นของตัวเดียว) → เปลี่ยนชื่อ
    ["", "ท่อ ใหญ่", "", "444", "", "เส้น", "12", "โซน A; โซน B; ไม่มีป้าย", ""], // ตรงตามบาร์โค้ด + ขั้นต่ำ + ป้าย
    ["", "สกรูซ้ำ", "SK-2", "", "", "ตัว", "", "", ""], // SKU ตรงสองสินค้า → ปัญหา
    ["", "ใหม่", "SK-9", "999", "รายละเอียด", "ชิ้น", "2,5", "", ""], // ขั้นต่ำ 2,5 → 25 ไม่ใช่: คอมมาตัดออก → 25
    ["", "", "", "", "", "ชิ้น", "", "", ""], // ใหม่แต่ไม่มีชื่อ → ปัญหา
    ["", "ใหม่สองซ้ำ SKU ในไฟล์", "SK-9", "", "", "ชิ้น", "", "", ""], // ซ้ำในไฟล์ → ปัญหา
    ["", "SKU กับบาร์โค้ดคนละตัว", "SK-1", "444", "", "", "", "", ""], // ปัญหา
    ["", "", "", "", "", "", "", "", ""],
  ];
  const result = I.mapGoodsSheet(sheet, goods, tags, { makeId });
  assert.equal(result.error, undefined);
  assert.deepEqual(result.counts, { new: 1, changed: 2, unchanged: 1, problem: 4 });
  assert.deepEqual(result.quantityColumns, ["จำนวน"]);
  assert.deepEqual(result.rows.map((row) => row.id), [goods[0].id, goods[3].id, "new-1"]);
  assert.deepEqual(result.rows[0], { id: goods[0].id, revision: 3, name: "น็อตใหม่ชื่อ" }, "ส่งเฉพาะคีย์ที่เปลี่ยน");
  assert.deepEqual(result.rows[1], { id: goods[3].id, revision: 1, name: "ท่อ ใหญ่", minQuantity: 12, tagIds: ["tag-a", "tag-b"] });
  assert.deepEqual(result.rows[2], { id: "new-1", revision: null, name: "ใหม่", sku: "SK-9", barcode: "999", description: "รายละเอียด", unit: "ชิ้น", minQuantity: 25, isActive: true, tagIds: [] });
  const byLine = (line) => result.items.find((item) => item.line === line);
  assert.equal(byLine(3).status, "unchanged");
  assert.match(byLine(5).warnings.join(""), /ไม่พบแท็ก "ไม่มีป้าย"/);
  assert.match(byLine(6).reason, /แยกไม่ได้/);
  assert.match(byLine(8).reason, /ชื่อสินค้า/);
  assert.match(byLine(9).reason, /ซ้ำกับแถว 7/);
  assert.match(byLine(4).changes.join(), /name/);
  assert.match(byLine(10).reason, /คนละรายการ/);
  assert.ok(result.rows.every((row) => !("quantity" in row)), "ไม่นำเข้าจำนวน");
});

test("Excel: หัวภาษาอังกฤษ · รหัสระบบที่ไม่มี · ขั้นต่ำผิด · ไม่มีหัวตาราง", () => {
  const result = I.mapGoodsSheet([["Name", "SKU", "Barcode", "Unit", "Min", "Qty"], ["ปะเก็น", "G-7", "", "แผ่น", "x", "5"], ["แหวน", "G-8", "", "ตัว", "3", "2"]], goods, tags, { makeId });
  assert.deepEqual(result.counts, { new: 1, changed: 0, unchanged: 0, problem: 1 });
  assert.match(result.items[0].reason, /ตัวเลข/);
  assert.equal(result.rows[0].minQuantity, 3);
  assert.deepEqual(result.quantityColumns, ["Qty"]);
  const bad = I.mapGoodsSheet([["รหัสระบบ", "ชื่อสินค้า"], ["99999999-0000-4000-8000-000000000000", "x"]], goods, tags);
  assert.match(bad.items[0].reason, /ไม่พบรหัสระบบ/);
  assert.match(I.mapGoodsSheet([["a", "b"], ["1", "2"]], goods, tags).error, /ไม่พบหัวตาราง/);
});
