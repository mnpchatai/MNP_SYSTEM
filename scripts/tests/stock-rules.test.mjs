import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";

// กติกาล้วนของโมดูลสต็อกสินค้า (stock-rules.js) · บาร์โค้ด Code 128 (stock-label.js) · ตัวเขียน .xlsx (stock-xlsx.js) · แถวรายงาน (stock-reports.js)
const require = createRequire(import.meta.url);
const R = require("../../modules/stock-rules.js");
const L = require("../../modules/stock-label.js");
const X = require("../../modules/stock-xlsx.js");
const { openWorkbook } = require("../../modules/bom-xlsx.js");

const A = "a-store";
const B = "b-store";
const balances = new Map([["bolt|a-store", 4], ["bolt|b-store", 6], ["wire|a-store", 0]]);
const balanceOf = (goodsId, storeId) => balances.get(`${goodsId}|${storeId}`) ?? 0;
const doc = (extra) => ({ type: "out", docDate: "2026-12-10", storeId: A, destStoreId: "", partnerId: "", draft: false, lines: [{ goodsId: "bolt", quantity: "3" }], ...extra });

test("validateDocument: ช่องที่ขาด · ทศนิยม · จำนวนไม่เป็นบวก · คู่ค้าผิดชนิด · โอนคลังเดียวกัน · นับซ้ำ", () => {
  const errs = (d, opts) => R.validateDocument(d, { balanceOf, partnerKind: (id) => (id === "sup" ? "supplier" : "customer"), ...opts }).errors.map((e) => `${e.field}`);
  assert.deepEqual(errs(doc({ storeId: "", lines: [] })), ["storeId", "lines"]);
  assert.deepEqual(errs(doc({ lines: [{ goodsId: "bolt", quantity: "0" }] })), ["lines.0.quantity"]);
  assert.deepEqual(errs(doc({ lines: [{ goodsId: "", quantity: "x" }] })), ["lines.0.goodsId", "lines.0.quantity"]);
  assert.deepEqual(errs(doc({ lines: [{ goodsId: "bolt", quantity: "1.12345" }] })), ["lines.0.quantity"]);
  assert.deepEqual(errs(doc({ type: "transfer", destStoreId: A })), ["destStoreId"]);
  assert.deepEqual(errs(doc({ type: "transfer", destStoreId: "" })), ["destStoreId"]);
  assert.deepEqual(errs(doc({ type: "in", partnerId: "cus" })), ["partnerId"]);
  assert.deepEqual(errs(doc({ type: "out", partnerId: "sup" })), ["partnerId"]);
  assert.deepEqual(errs(doc({ type: "count", partnerId: "sup", lines: [{ goodsId: "bolt", quantity: "0" }, { goodsId: "bolt", quantity: "1" }] })), ["partnerId", "lines.1.goodsId"]);
  assert.deepEqual(errs(doc({ type: "count", lines: [{ goodsId: "bolt", quantity: "0" }] })), [], "นับเป็น 0 ได้");
  assert.deepEqual(errs(doc({ type: "nope" })), ["type"]);
  assert.equal(R.validateDocument(doc({ lines: Array.from({ length: 501 }, (_, i) => ({ goodsId: `g${i}`, quantity: "1" })) }), { balanceOf }).errors[0].field, "lines");
});

test("validateDocument: ของไม่พอ (จ่ายออก/โอน) · แก้เอกสารเดิมย้อนผลก่อน · ร่างไม่กระทบยอด · นับตั้งยอดใหม่", () => {
  const check = (d, opts = {}) => R.validateDocument(d, { balanceOf, ...opts });
  assert.deepEqual(check(doc()).shortages, [], "จ่าย 3 จากมี 4");
  const short = check(doc({ lines: [{ goodsId: "bolt", quantity: "7" }, { goodsId: "bolt", quantity: "1" }] }));
  assert.deepEqual(short.shortages, [{ goodsId: "bolt", storeId: A, balance: 4, change: -8, shortage: 4 }], "รวมบรรทัดซ้ำของสินค้าเดียวกัน");
  assert.equal(short.projected.get(`bolt|${A}`), -4);
  const transfer = check(doc({ type: "transfer", destStoreId: B, lines: [{ goodsId: "bolt", quantity: "5" }] }));
  assert.equal(transfer.shortages[0].shortage, 1);
  assert.equal(transfer.projected.get(`bolt|${B}`), 11);
  assert.deepEqual(check(doc({ draft: true, lines: [{ goodsId: "bolt", quantity: "99" }] })).shortages, []);
  assert.deepEqual(check(doc({ type: "in", lines: [{ goodsId: "bolt", quantity: "99" }] })).shortages, []);
  assert.deepEqual(check(doc({ type: "count", lines: [{ goodsId: "bolt", quantity: "0" }] })).shortages, [], "นับลดเป็น 0 ไม่ใช่ของขาด");
  // แก้ใบจ่าย 3 → 4: ย้อนผลเดิมก่อน (มี 4 + คืน 3 = 7) แล้วจ่าย 4 พอ · แต่ 8 ไม่พอ
  const original = doc({ status: "posted" });
  const stock = new Map([["bolt|a-store", 1]]);
  const afterOut = (goodsId, storeId) => stock.get(`${goodsId}|${storeId}`) ?? 0;
  assert.deepEqual(R.validateDocument(doc({ lines: [{ goodsId: "bolt", quantity: "4" }] }), { balanceOf: afterOut, original }).shortages, []);
  assert.equal(R.validateDocument(doc({ lines: [{ goodsId: "bolt", quantity: "8" }] }), { balanceOf: afterOut, original }).shortages[0].shortage, 4);
});

test("effects: ผลต่อยอดของแต่ละชนิดเอกสาร", () => {
  const e = (d) => R.effects(d, balanceOf);
  assert.deepEqual(e(doc({ type: "in" })), [{ goodsId: "bolt", storeId: A, delta: 3 }]);
  assert.deepEqual(e(doc()), [{ goodsId: "bolt", storeId: A, delta: -3 }]);
  assert.deepEqual(e(doc({ type: "transfer", destStoreId: B })).map((x) => x.delta), [-3, 3]);
  assert.deepEqual(e(doc({ type: "count", lines: [{ goodsId: "bolt", quantity: "10" }] })), [{ goodsId: "bolt", storeId: A, delta: 6, set: 10 }]);
  assert.deepEqual(e(doc({ status: "cancelled" })), []);
  assert.deepEqual(e(doc({ status: "draft" })), []);
});

test("ค้นหาและสแกน: บาร์โค้ดตรงตัวขึ้นก่อน · ไทยไม่สนตัวพิมพ์ · สแกนหนึ่งตัวเท่านั้น", () => {
  const goods = [{ id: "1", name: "น็อต M6", sku: "SK-6", barcode: "123" }, { id: "2", name: "สายไฟ 123 ม้วน", sku: "", barcode: "" }, { id: "3", name: "ท่อ", sku: "123", barcode: "" }, { id: "4", name: "ซ้ำ", sku: "", barcode: "999" }, { id: "5", name: "ซ้ำสอง", sku: "", barcode: "999" }];
  assert.deepEqual(R.searchGoods(goods, "123").map((row) => row.id), ["1", "3", "2"]);
  assert.deepEqual(R.searchGoods(goods, "m6 น็อต").map((row) => row.id), ["1"]);
  assert.deepEqual(R.searchGoods(goods, "sk-6").map((row) => row.id), ["1"]);
  assert.equal(R.searchGoods(goods, "  ").length, goods.length);
  assert.equal(R.scanHit(goods, " 123 ").id, "1");
  assert.equal(R.scanHit(goods, "999"), null, "บาร์โค้ดซ้ำสองสินค้า = ไม่เปิดเอง");
  assert.equal(R.scanHit(goods, ""), null);
});

test("ต่ำกว่าขั้นต่ำ · ติดลบ · ข้อมูลซ้ำ · ข้อเสนอสั่งซื้อ", () => {
  const raw = {
    goods: { cols: ["id", "name", "isActive", "minQuantity", "barcode"], rows: [["g1", "น็อต", true, 10, "1"], ["g2", "สาย", true, 0, "1"], ["g3", "เลิก", false, 5, ""], ["g4", " น็อต ", true, 0, ""]] },
    balances: { cols: ["goodsId", "storeId", "quantity", "minQuantity"], rows: [["g1", A, 4, 10], ["g1", B, 12, 10], ["g2", A, -1, 0], ["g3", A, 1, 5]] },
    stores: [{ id: A, name: "ก", sort: 1 }, { id: B, name: "ข", sort: 2 }],
  };
  const snap = R.decodeSnapshot(raw);
  assert.deepEqual(R.belowMinimumRows(snap).map((row) => `${row.goodsId}|${row.storeId}`), [`g1|${A}`], "สินค้าที่เก็บถาวรแล้วไม่นับ · คลังที่เกินขั้นต่ำไม่นับ");
  assert.equal(R.reorderSuggestion(snap.balances[0]), 6);
  assert.equal(R.reorderSuggestion(snap.balances[1]), 0);
  assert.deepEqual(R.negativeRows(snap).map((row) => row.goodsId), ["g2"]);
  assert.equal(R.quantityOf(snap, "g1"), 16);
  assert.equal(R.quantityOf(snap, "g1", A), 4);
  assert.equal(R.quantityOf(snap, "nope"), 0);
  const dup = R.duplicateGoods(snap.goods);
  assert.deepEqual([...dup.ids].sort(), ["g1", "g2", "g4"]);
  assert.deepEqual([dup.names, dup.barcodes], [1, 1]);
});

test("ข้อความผิดพลาดภาษาไทยทุกรหัส · รายละเอียดสินค้าที่ขาด · ไม่รั่วข้อความดิบ", () => {
  const err = (message, details) => ({ message, details: details ? JSON.stringify(details) : undefined });
  const text = (message, details, names) => R.errorText(err(message, details), names);
  const thai = /[\u0E00-\u0E7F]/;
  for (const code of ["AUTH_REQUIRED", "LAB_ONLY_ACCOUNT", "STK_TEST_MODE_ONLY", "STK_FORBIDDEN", "STK_NOT_FOUND", "STK_STALE", "STK_CANCELLED", "STK_NOT_DRAFT", "STK_GOODS_HAS_STOCK", "STK_IMPORT_HAS_LOCAL", "STK_IMPORT_MISMATCH", "STK_INSUFFICIENT", "STK_INVALID", "STK_SOMETHING_NEW"]) {
    const message = text(code);
    assert.match(message, thai, code);
    assert.equal(message.includes("STK_"), false, `${code}: ไม่โชว์รหัสดิบ`);
  }
  assert.match(text("random failure at db.internal:5432"), /ติดต่อฐานข้อมูลไม่สำเร็จ/);
  assert.equal(text("random failure at db.internal:5432").includes("5432"), false);
  // การปฏิเสธของ Storage และเครือข่ายหลุด: บอกสาเหตุ ไม่ใช่ข้อความกลาง · ข้อความดิบของ Supabase ไม่โผล่
  const refused = R.errorText({ message: "new row violates row-level security policy", statusCode: "403", error: "Unauthorized" });
  assert.match(refused, /ไม่มีสิทธิ์เขียน.*ผู้ใช้ทดสอบคนเดียวกัน/);
  assert.equal(/row-level|policy/i.test(refused), false);
  assert.equal(R.errorCode({ message: "new row violates row-level security policy" }), "STK_STORAGE_FORBIDDEN");
  assert.match(R.errorText({ message: "The object exceeded the maximum allowed size", statusCode: "413" }), /เกิน 5 MB/);
  assert.match(R.errorText({ message: "mime type image/png is not supported" }), /JPEG/);
  assert.match(R.errorText(new TypeError("Failed to fetch")), /เชื่อมต่อไม่ได้/);
  // รหัสของฐานข้อมูลมาก่อนเสมอ แม้ข้อความมีคำที่คล้ายการปฏิเสธของ Storage
  assert.equal(R.errorCode({ message: "STK_FORBIDDEN unauthorized" }), "STK_FORBIDDEN");
  for (const code of ["STK_FORBIDDEN", "STK_STORAGE_FORBIDDEN"]) {
    assert.match(R.errorText({ message: code }), /แผนก WH ผู้จัดการทั่วไป ผู้จัดการโรงงาน ผู้ช่วยผู้จัดการโรงงาน และผู้ดูแลระบบ/, `${code} บอกครบว่าใครเขียนได้`);
  }
  assert.match(text("STK_INSUFFICIENT", { items: [{ goodsId: "g1", storeId: A, balance: 4, change: -7, shortage: 3 }] }, { goods: () => '"น็อต"', store: () => "คลังหลัก" }), /"น็อต" \(คลังหลัก\) มี 4 ต้องการ 7 ขาด 3/);
  assert.match(text("STK_INVALID", { field: "lines.0.quantity", reason: "out_of_range" }), /จำนวน อยู่นอกช่วงที่รับได้/);
  assert.match(text("STK_IMPORT_HAS_LOCAL", { documents: 12, goods: 3 }), /12 เอกสาร 3 สินค้า/);
  assert.equal(R.errorCode({ message: "ERROR: STK_STALE at x" }), "STK_STALE");
  assert.equal(R.errorCode({ details: '{"a":1}', message: "plain" }), "");
});

test("รูปแบบวันที่/จำนวน และสิทธิ์ของบัญชี", () => {
  assert.equal(R.fmtQty(1234.5), "1,234.5");
  assert.equal(R.fmtQty(0.1 + 0.2), "0.3");
  assert.equal(R.signed(3), "+3");
  assert.equal(R.signed(-3), "-3");
  assert.equal(R.fmtDay("2026-12-17"), "17 ธ.ค. 2569");
  assert.equal(R.fmtDay("not a date"), "");
  assert.equal(R.bangkokDay(Date.parse("2026-12-16T18:30:00Z")), "2026-12-17", "เที่ยงคืนไทยข้ามวัน");
  assert.equal(R.MOVE_LABEL.edit, "แก้ไขเอกสาร");
  assert.ok(R.MOVE_LABEL.post && R.MOVE_LABEL.reverse);
});

// ---------- Code 128 ----------
test("Code 128: ทุกลวดลายรวม 11 โมดูล (stop 13) · ตัวตรวจถูก · เข้ารหัสแล้วอ่านกลับได้ทั้งชุด B และชุด C", () => {
  assert.equal(L.PATTERNS.length, 107);
  assert.equal(new Set(L.PATTERNS).size, 107);
  L.PATTERNS.forEach((pattern, index) => {
    const sum = pattern.split("").reduce((total, width) => total + Number(width), 0);
    assert.equal(sum, index === 106 ? 13 : 11, `ลวดลาย ${index}`);
  });
  for (const text of ["PJJ123C", "SK-6 /x", "ab", "1", "123", "1234", "12345", "885000123456", "8850001234567", "0000", "A1B2"]) {
    const values = L.encode128(text);
    assert.equal(L.decode128(values), text, text);
  }
  assert.equal(L.encode128("1234")[0], 105, "ตัวเลขล้วนยาว ≥ 4 ใช้ชุด C");
  assert.equal(L.encode128("123")[0], 104, "สั้นกว่า 4 ใช้ชุด B");
  assert.equal(L.encode128("12345")[0], 104, "เลขคี่: เริ่มชุด B แล้วสลับไป C");
  assert.deepEqual(L.encode128(""), []);
  const broken = L.encode128("ABC");
  broken[broken.length - 2] = (broken[broken.length - 2] + 1) % 103;
  assert.equal(L.decode128(broken), null, "ตัวตรวจผิดต้องอ่านไม่ผ่าน");
  assert.equal(L.decode128(L.encode128("ก")), "?", "อักขระนอก ASCII แทนด้วย ?");
});

test("ป้ายสินค้า: มีบาร์โค้ดใช้ Code 128 · ไม่มีใช้ QR · ชื่อถูก escape · ลิงก์ QR เป็นหน้าสินค้า", () => {
  globalThis.escapeHtml = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  const withCode = L.labelHtml({ id: "g1", name: '<b onclick="x">น็อต</b>', sku: "S&1", barcode: "885000123" }, { size: "60x40" });
  assert.match(withCode, /width:60mm;height:40mm/);
  assert.match(withCode, /class="stk-barcode"/);
  assert.equal(withCode.includes("<b onclick"), false);
  assert.match(withCode, /&lt;b onclick=/);
  const noCode = L.labelHtml({ id: "g2", name: "ท่อ", sku: "", barcode: "" });
  assert.match(noCode, /width:50mm;height:30mm/);
  assert.equal(noCode.includes("stk-barcode"), false);
  assert.equal(L.goodsLink("a b", "https://x.example/app/"), "https://x.example/app/#/stock?goods=a%20b");
  delete globalThis.escapeHtml;
});

// ---------- .xlsx ----------
test("xlsx: ข้อความที่ขึ้นต้นด้วย = + - @ ยังเป็นข้อความ · ตัวเลขยังเป็นตัวเลข · อ่านกลับได้ด้วยตัวอ่านของ BOM · อักขระพิเศษไม่ทำ XML พัง", async () => {
  const rows = [["ชื่อ", "จำนวน", "หมายเหตุ"], ["=SUM(A1:A2)", 12.5, "+1 & <x> \"q\""], ["@cmd", -3, "-5"], ["", 0, null]];
  const bytes = X.buildXlsx([{ name: "ยอด: คงเหลือ/1", rows, widths: [30, 12, 20] }, { name: "ชีตสอง", rows: [["a"], ["b"]] }]);
  assert.equal(bytes[0], 0x50);
  const book = await openWorkbook(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  assert.deepEqual(book.sheets.map((sheet) => sheet.name), ["ยอด  คงเหลือ 1", "ชีตสอง"]);
  const read = await book.rows("ยอด  คงเหลือ 1");
  assert.deepEqual(read[1], ["=SUM(A1:A2)", "12.5", "+1 & <x> \"q\""]);
  assert.equal(read[2][0], "@cmd");
  assert.equal(read[2][1], "-3");
  assert.equal(read[2][2], "-5");
  const text = Buffer.from(bytes).toString("latin1");
  assert.equal(text.includes('t="inlineStr"><is><t xml:space="preserve">=SUM'), true, "สูตรเก็บเป็นข้อความ ไม่ใช่สูตร");
  assert.equal(/<f>/.test(text), false, "ไม่มีสูตรในไฟล์");
  assert.equal(X.columnName(0), "A");
  assert.equal(X.columnName(25), "Z");
  assert.equal(X.columnName(26), "AA");
  assert.equal(X.columnName(701), "ZZ");
  assert.equal(X.crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
});

// ---------- แถวรายงาน (stock-reports.js ใช้ window) ----------
function loadReports() {
  const context = vm.createContext({});
  Object.assign(context, { window: context, escapeHtml: (v) => String(v ?? ""), MNP_STOCK_PAGES: { esc: (v) => v, attr: (v) => v, storeName: (snap, id) => snap.storeById.get(id)?.name ?? "", partnerName: (snap, id) => snap.partnerById.get(id)?.name ?? "", register() {} }, MNP_STOCK_RULES: R });
  vm.runInContext(fs.readFileSync("modules/stock-reports.js", "utf8"), context);
  // ผลจาก vm เป็นอ็อบเจ็กต์ต่าง realm: แปลงเป็นข้อมูลล้วนก่อนเทียบ
  const plain = (value) => JSON.parse(JSON.stringify(value));
  const api = context.MNP_STOCK_REPORTS;
  return Object.fromEntries(Object.entries(api).map(([key, value]) => [key, typeof value === "function" ? (...args) => plain(value(...args)) : value]));
}
test("รายงาน: แถวยอดคงเหลือ (ทุกคลัง = คอลัมน์ต่อคลัง + รวม) · ต้องสั่งซื้อ · เอกสาร · ตัวเลขเป็นตัวเลข", () => {
  const reports = loadReports();
  const snap = R.decodeSnapshot({
    stores: [{ id: A, name: "คลังก", sort: 1, isActive: true }, { id: B, name: "คลังข", sort: 2, isActive: true }, { id: "z", name: "ปิด", sort: 3, isActive: false }],
    partners: [{ id: "p", name: "ผู้ขาย", kind: "supplier" }],
    goods: { cols: ["id", "name", "sku", "barcode", "unit", "isActive", "minQuantity"], rows: [["g1", "น็อต", "S1", "", "ตัว", true, 10], ["g2", "สาย", "", "", "ม.", true, 0], ["g3", "ศูนย์", "", "", "", true, 0], ["g4", "เลิก", "", "", "", false, 0]] },
    balances: { cols: ["goodsId", "storeId", "quantity", "minQuantity"], rows: [["g1", A, 4, 10], ["g1", B, 12.5, 0], ["g2", A, -2, 0], ["g4", A, 9, 0]] },
  });
  const all = reports.balanceRows(snap);
  assert.deepEqual(all.head, ["ชื่อสินค้า", "SKU", "บาร์โค้ด", "หน่วย", "คลังก", "คลังข", "รวม"]);
  assert.deepEqual(all.rows, [["น็อต", "S1", "", "ตัว", 4, 12.5, 16.5], ["สาย", "", "", "ม.", -2, 0, -2]], "ยอด 0 และของเก็บถาวรไม่ออกรายงาน");
  assert.deepEqual(reports.balanceRows(snap, B).rows, [["น็อต", "S1", "", "ตัว", 12.5, 10]]); // คลังที่ไม่ได้ตั้งขั้นต่ำใช้ค่าตั้งต้นของสินค้า (10)
  assert.deepEqual(reports.reorderRows(snap).rows, [["น็อต", "S1", "คลังก", "ตัว", 4, 10, 6]]);
  const docs = reports.docsRows(snap, [{ docDate: "2026-12-10", type: "in", docNo: "IN-1", storeId: A, destStoreId: null, partnerId: "p", status: "posted", isPaid: false, lineCount: 2, totalQuantity: "5.5", note: "x" }]);
  assert.deepEqual(docs.rows[0], ["2026-12-10", "รับเข้า", "IN-1", "คลังก", "", "ผู้ขาย", R.statusLabel("posted"), "ยังไม่ชำระ", 2, 5.5, "x"]);
  const moves = reports.movesRows(snap, { rows: [{ goodsId: "g1", opening: 1, incoming: "3", outgoing: 1, transferIn: 0, transferOut: 0, adjusted: 0, closing: 3 }] });
  assert.deepEqual(moves.rows[0], ["น็อต", "S1", "ตัว", 1, "3", 1, 0, 0, 0, 3]);
  const sheet = reports.sheetOf("ยอดคงเหลือ", all);
  assert.deepEqual(sheet.rows[0], all.head);
  assert.equal(sheet.widths.length, all.head.length);
});
