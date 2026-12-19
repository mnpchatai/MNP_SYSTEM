import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

// หน้าสต็อกสินค้า #/stock (modules/stock-*.js · module-stock.js): สิทธิ์เมนู · ทุกมุมมองวาดได้ · ข้อมูลที่ผู้ใช้กรอกถูก escape · ปุ่มตามสิทธิ์เขียน · ข้อความผิดพลาดภาษาไทย
// ใช้ Supabase จำลอง (ข้อมูลสมมติทั้งหมด) · สิทธิ์จริงตัดสินที่ฐานข้อมูล (supabase/tests/database/stk_stock_module.test.sql)
const FILES = [
  "vendor/qrcode-generator/qrcode.js", "modules/ui-icons.js", "modules/department-access.js", "modules/rubberflow-rules.js", "modules/rubberflow-ui.js", "modules/factory-kit.js", "modules/bom-xlsx.js",
  "modules/stock-sqlite.js", "modules/stock-import.js", "modules/stock-rules.js", "modules/stock-xlsx.js", "modules/stock-label.js", "modules/stock-data.js", "modules/stock-pages.js",
  "modules/stock-goods.js", "modules/stock-docs.js", "modules/stock-reports.js", "modules/stock-admin.js", "modules/module-stock.js",
];
const escapeHtml = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
const emp = (dept, role = "employee", extra = {}) => ({ id: `e-${dept}-${role}`, department: { code: dept }, role: { code: role }, isSandbox: true, ...extra });
const tick = () => new Promise((resolve) => setImmediate(resolve));
const XSS = '<img src=x onerror=alert(1)>';
const XSS_ESCAPED = "&lt;img src=x onerror=alert(1)&gt;";

const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const G = { bolt: ID(1), cable: ID(2), old: ID(3), xss: ID(4) };
const S = { a: ID(11), b: ID(12) };
const P = { sup: ID(21), cus: ID(22) };
const DOC = { in: ID(31), count: ID(32) };
const SNAPSHOT = (canWrite) => ({
  access: { canWrite, canImport: canWrite }, version: 5, lastImport: { at: "2026-12-17T03:00:00Z", by: XSS, fileName: "stodo_backup_2026-12-17.bp2", backupDate: "2026-12-17", adjustments: { rows: 3, net: -4 } },
  stores: [{ id: S.a, name: "คลังหลัก", color: "#16a34a", sort: 1, isActive: true }, { id: S.b, name: XSS, color: null, sort: 2, isActive: true }],
  tags: [{ id: ID(41), name: "โซน A", color: null, isActive: true }],
  partners: [{ id: P.sup, kind: "supplier", name: "ผู้ขายหนึ่ง", phone: "", note: "", isActive: true }, { id: P.cus, kind: "customer", name: XSS, phone: XSS, note: "", isActive: true }],
  goods: {
    cols: ["id", "name", "sku", "barcode", "description", "unit", "minQuantity", "isActive", "revision", "tagIds"],
    rows: [
      [G.bolt, "น็อต M6", "SK-1", "8850001", "", "ตัว", 10, true, 1, [ID(41)]], [G.cable, "สายไฟ", "", "", "", "เมตร", 0, true, 1, []], [G.old, "ของเลิกขาย", "", "", "", "ตัว", 0, false, 1, []],
      [G.xss, XSS, XSS, XSS, XSS, XSS, 5, true, 1, []],
    ],
  },
  balances: { cols: ["goodsId", "storeId", "quantity", "minQuantity"], rows: [[G.bolt, S.a, 4, 10], [G.bolt, S.b, 6.5, 0], [G.cable, S.a, -2, 0], [G.xss, S.a, 1, 5]] },
  photos: { cols: ["id", "goodsId", "path", "thumbPath", "isMain", "sort"], rows: [] },
});
const DOC_ROW = (id, type, extra = {}) => ({ id, type, docNo: `${type.toUpperCase()}-1`, docDate: "2026-12-10", status: "posted", isPaid: false, storeId: S.a, destStoreId: null, partnerId: P.sup, note: XSS, lineCount: 1, totalQuantity: 3, source: "app", createdAt: "2026-12-10T03:00:00Z", createdBy: XSS, revision: 1, ...extra });

function load({ employee = emp("WH"), canWrite = true, failSnapshot = null } = {}) {
  const context = vm.createContext({});
  const log = { hash: "#/stock", rpc: [], toasts: [], renders: 0, notFound: 0 };
  const app = { innerHTML: "" };
  // องค์ประกอบจำลองที่ยอมรับทุกการเรียก (หน้าแค่ผูกตัวฟังกับมัน) · querySelector คืนองค์ประกอบใหม่เสมอ
  const node = () => ({ handlers: {}, dataset: {}, value: "", checked: false, hidden: false, disabled: false, textContent: "", innerHTML: "", classList: { toggle() {}, add() {}, remove() {} }, files: [], addEventListener() {}, removeEventListener() {}, querySelector: () => node(), querySelectorAll: () => [], focus() {}, contains: () => true, closest: () => null, setAttribute() {}, remove() {}, close() {}, showModal() {}, insertAdjacentHTML() {} });
  const content = node();
  const doc = (id) => ({
    ...DOC_ROW(id, id === DOC.count ? "count" : "in"), lines: [{ id: ID(51), lineNo: 1, goodsId: G.xss, quantity: 3, previousQuantity: id === DOC.count ? 1 : null, difference: id === DOC.count ? 2 : null }],
    events: [{ at: "2026-12-10T03:00:00Z", by: XSS, action: "create", changes: { note: { old: XSS, new: "x" } } }],
  });
  Object.assign(context, {
    window: context, addEventListener() {}, escapeHtml, showToast: (message, kind) => log.toasts.push([message, kind ?? "ok"]), friendlyError: (error) => String(error?.message ?? error),
    renderRoute: async () => { log.renders += 1; }, confirmDialog: async () => true, URLSearchParams, Intl, Date, structuredClone, setTimeout, setInterval: () => 0, clearTimeout() {}, encodeURIComponent,
    location: { get hash() { return log.hash; }, set hash(value) { log.hash = value; } },
    app, state: { employee },
    shell: (content2, path, title) => `<shell path="${path}" title="${escapeHtml(title)}">${content2}</shell>`,
    bindShell() {}, renderNotFound: () => { log.notFound += 1; app.innerHTML = "<notfound></notfound>"; },
    currentRoute: () => { const raw = log.hash.replace(/^#\/?/, ""); const [path, query = ""] = raw.split("?"); return { path, params: new URLSearchParams(query) }; },
    document: { querySelector: (selector) => (selector === ".content" ? content : null), querySelectorAll: () => [], body: content, createElement: () => node(), addEventListener() {} },
    localStorage: { getItem: () => null, setItem: () => { throw new Error("ห้ามเก็บข้อมูลสต็อกลงเครื่อง"); }, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem: () => { throw new Error("ห้ามเก็บข้อมูลสต็อกลงเครื่อง"); }, removeItem() {} },
    FormData: class { constructor() { this.values = {}; } entries() { return []; } get() { return null; } },
    MNP_REQUEST_MODULES: {}, TextDecoder, TextEncoder, Uint8Array, DataView, Blob, crypto: globalThis.crypto,
  });
  context.sb = {
    async rpc(name, args) {
      log.rpc.push([name, args]);
      if (name === "app_stk_snapshot") return failSnapshot ? { data: null, error: { message: failSnapshot } } : { data: SNAPSHOT(canWrite), error: null };
      if (name === "app_stk_documents") return { data: { total: 2, rows: [DOC_ROW(DOC.in, "in"), DOC_ROW(DOC.count, "count", { partnerId: null })] }, error: null };
      if (name === "app_stk_document") return { data: doc(args.p_id), error: null };
      if (name === "app_stk_goods_moves") return { data: { total: 1, rows: [{ id: ID(61), docId: DOC.in, docNo: XSS, docType: "in", docDate: "2026-12-10", storeId: S.a, quantity: 3, kind: "post", balance: 4, createdAt: "2026-12-10T03:00:00Z" }] }, error: null };
      if (name === "app_stk_movement_report") return { data: { from: args.p_from, to: args.p_to, rows: [{ goodsId: G.xss, opening: 1, incoming: 3, outgoing: 1, transferIn: 0, transferOut: 0, adjusted: 0, closing: 3 }] }, error: null };
      return { data: null, error: { message: "unknown rpc" } };
    },
  };
  for (const file of FILES) vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
  const entry = context.MNP_REQUEST_MODULES.FACTORY_STOCK;
  const open = async (query = "") => {
    log.hash = `#/stock${query ? `?${query}` : ""}`;
    app.innerHTML = "";
    await entry.pages.stock(new URLSearchParams(query));
    await tick(); await tick();
    app.innerHTML = "";
    await entry.pages.stock(new URLSearchParams(query));
    await tick();
    return app.innerHTML;
  };
  return { context, entry, log, open, app };
}

test("เมนู: เฉพาะ WH ทุกตำแหน่ง admin และผู้จัดการทั่วไป/โรงงาน/ผู้ช่วย (บันทึกได้ทุกคน) ในโหมดทดสอบ · แผนกอื่นและบัญชีจริงไม่เห็น", () => {
  const cases = [
    [emp("WH"), true, true], [emp("WH", "department_manager"), true, true], [emp("AD", "admin"), true, true],
    [emp("OFFICE", "general_manager"), true, true], [emp("OFFICE", "factory_manager"), true, true], [emp("OFFICE", "assistant_factory_manager"), true, true],
    [emp("RB"), false, false], [emp("ST", "department_manager"), false, false], [emp("PP"), false, false], [emp("SA"), false, false],
    [emp("RB", "assistant_department_manager"), false, false], [emp("QA", "department_manager"), false, false],
  ];
  for (const [employee, see, write] of cases) {
    const env = load({ employee });
    const rules = env.context.MNP_STOCK_RULES;
    assert.equal(rules.canSee(employee), see, `canSee ${JSON.stringify(employee)}`);
    assert.equal(rules.canWrite(employee), write, `canWrite ${JSON.stringify(employee)}`);
    assert.equal(env.entry.navAllowed(employee), see);
  }
  const real = { ...emp("WH"), isSandbox: false };
  const env = load({ employee: real });
  assert.equal(env.entry.navAllowed(real), false, "ไม่ใช่บัญชีทดสอบ = ไม่มีเมนู");
  assert.equal(env.context.MNP_STOCK_RULES.canWrite(real), false);
});

test("โมดูลลงทะเบียน: กลุ่มโรงงาน โหมดทดสอบเท่านั้น ใช้จานสี stock · เมนูข้าง 4 รายการ", () => {
  const env = load();
  const { entry } = env;
  assert.equal(entry.code, "FACTORY_STOCK");
  assert.equal(entry.sandbox, true);
  assert.equal(entry.standalone, true);
  assert.equal(entry.palette, "stock");
  assert.equal(entry.nav[0].path, "stock");
  assert.equal(entry.nav[0].sandboxOnly, true);
  assert.equal(entry.nav[0].group, "โรงงาน");
  const labels = [...entry.nav[0].subnav("stock").matchAll(/<span class="rf-nav-text">([^<]*)<\/span>/g)].map((match) => match[1]);
  assert.deepEqual(labels, ["สินค้า", "เอกสาร", "ผู้ขาย / ลูกค้า", "รายงาน"]);
  assert.match(entry.nav[0].subnav("stock"), /data-module="stock"/);
});

test("ทุกมุมมองวาดได้และข้อมูลที่กรอกถูก escape (ไม่มี HTML ดิบหลุด)", async () => {
  const env = load();
  const views = [
    "", "tab=all", "f=low", "f=neg", "f=all", "f=dup", `goods=${G.xss}`, `goods=${G.bolt}`, "labels=1", `labels=1&lg=${G.xss}`, "import=1",
    "v=docs", "v=docs&type=in&status=posted", `v=docs&doc=${DOC.in}`, `v=docs&doc=${DOC.count}`, "v=docs&new=in", "v=docs&new=out", "v=docs&new=transfer", "v=docs&new=count", `v=docs&edit=${DOC.in}`, `v=docs&new=in&goods=${G.xss}`,
    "v=partners", "v=partners&kind=customer", "v=reports", "v=reports&r=moves&from=2026-12-01&to=2026-12-17", "v=reports&r=docs", "v=reports&r=reorder", `v=reports&r=balance&st=${S.b}`,
  ];
  for (const query of views) {
    const html = await env.open(query);
    assert.ok(html.length > 200, `วาดหน้า ${query || "(แรก)"}`);
    assert.equal(env.log.notFound, 0, `ไม่ใช่ notfound: ${query}`);
    assert.equal(html.includes("<img src=x"), false, `escape ครบ: ${query}`);
    assert.equal(html.includes("onerror=alert(1)>"), false, `escape ครบ: ${query}`);
    assert.equal(/\bundefined\b|\[object Object\]|NaN/.test(html), false, `ไม่มีค่าหลุด: ${query}`);
  }
  const list = await env.open("f=all");
  assert.ok(list.includes(XSS_ESCAPED), "ชื่อสินค้าที่มีแท็กแสดงเป็นข้อความ");
});

test("ฐานข้อมูลยังไม่ให้เขียน (เช่น หน้าเว็บขึ้นก่อน migration) = ดูอย่างเดียว: ไม่มีปุ่มบันทึก/นำเข้า · หน้านำเข้าไม่เปิดให้ · ผู้มีสิทธิ์เขียนเห็นปุ่ม", async () => {
  const viewer = emp("OFFICE", "factory_manager");
  const readOnly = load({ employee: viewer, canWrite: false });
  const list = await readOnly.open("f=all");
  assert.equal(/สินค้าใหม่|เพิ่มสินค้า|\?import=1/.test(list), false, "ไม่มีทางเข้านำเข้าหรือเพิ่มสินค้า");
  assert.match(await readOnly.open("import=1"), /ไม่มีสิทธิ์นำเข้า/);
  assert.equal(/data-stk-save/.test(await readOnly.open("v=docs&new=in")) , false, "ผู้ดูอย่างเดียวไม่เห็นฟอร์มบันทึก");
  assert.match(await readOnly.open(""), /ผู้จัดการทั่วไป ผู้จัดการโรงงาน ผู้ช่วยผู้จัดการโรงงาน/, "บอกว่าใครบันทึกได้");
  for (const role of ["general_manager", "factory_manager", "assistant_factory_manager"]) {
    const manager = load({ employee: emp("OFFICE", role) });
    assert.match(await manager.open("f=all"), /เพิ่มสินค้า|สินค้าใหม่/, `${role} เห็นปุ่มเพิ่มสินค้า`);
    assert.match(await manager.open("v=docs&new=in"), /data-stk-save/, `${role} เห็นฟอร์มบันทึกเอกสาร`);
    assert.match(await manager.open("import=1"), /stk-backup-file/, `${role} นำเข้าไฟล์ StoDo ได้`);
  }
  const writer = load();
  assert.match(await writer.open("f=all"), /เพิ่มสินค้า|สินค้าใหม่/);
  assert.match(await writer.open("v=docs&new=in"), /data-stk-save/);
  const importPage = await writer.open("import=1");
  assert.match(importPage, /stk-backup-file/);
  assert.match(importPage, /ล้างข้อมูลทดสอบ/);
});

test("snapshot ไม่มีสิทธิ์ / ล้มเหลว: แสดงข้อความไทย ไม่ใช่หน้าว่าง", async () => {
  const denied = load({ failSnapshot: "STK_FORBIDDEN" });
  assert.match(await denied.open(""), /ไม่มีสิทธิ์ดูสต็อกสินค้า/);
  const broken = load({ failSnapshot: "connection reset <b>x</b>" });
  const html = await broken.open("");
  assert.match(html, /ลองอีกครั้ง/);
  assert.equal(html.includes("<b>x</b>"), false);
  assert.equal(html.includes("connection reset"), false, "ไม่โชว์ข้อความดิบของระบบ");
});

test("ไม่เก็บข้อมูลสต็อกลงเครื่อง (localStorage / sessionStorage ถูกเรียกแล้วจะ throw)", async () => {
  const env = load();
  await env.open("f=all");
  await env.open("v=reports&r=balance");
  assert.ok(env.log.rpc.some(([name]) => name === "app_stk_snapshot"));
});

test("หน้านำเข้า: รูปที่ไม่สำเร็จสรุปจำนวนต่อเหตุผลและบอกสาเหตุที่หยุด · พรีวิว Excel เรียกชื่อช่องเป็นภาษาไทย", () => {
  const { context } = load();
  const admin = context.MNP_STOCK_ADMIN;
  const ui = { callout: (tone, html) => `<callout tone="${tone}">${html}</callout>`, table: (heads, rows) => `<table>${rows.join("")}</table>`, stat: ({ label, value }) => `<stat>${label}:${value}</stat>` };
  const failed = [...Array.from({ length: 250 }, (_, n) => ({ file: `a${n}.jpg`, reason: "ไม่พบไฟล์รูปในโฟลเดอร์" })), { file: XSS, reason: "ดาวน์โหลดรูปไม่สำเร็จ" }];
  const html = admin.photoFailedHtml({ ui }, { failed, aborted: "อัปโหลดรูปไม่ได้: <b>ไม่มีสิทธิ์</b>" });
  assert.ok(html.includes("ไม่พบไฟล์รูปในโฟลเดอร์ 250 · ดาวน์โหลดรูปไม่สำเร็จ 1"), "จำนวนต่อเหตุผล มากไปน้อย");
  assert.ok(html.includes("แสดง 200 จาก 251 รายการ"));
  assert.ok(html.includes('<callout tone="bad">อัปโหลดรูปไม่ได้: &lt;b&gt;ไม่มีสิทธิ์&lt;/b&gt;</callout>'), "สาเหตุที่หยุดแสดงเป็นข้อความ");
  assert.equal(html.includes("<img src=x"), false);
  assert.equal(admin.photoFailedHtml({ ui }, { failed: [] }), "", "ไม่มีรายการไม่สำเร็จ = ไม่แสดงอะไร");
  const one = admin.photoFailedHtml({ ui }, { failed: [{ file: "a.jpg", reason: "อ่านรูปนี้ไม่ได้" }] });
  assert.equal(one.includes("<p class=\"small\">"), false, "เหตุผลเดียว ไม่ซ้ำกับตาราง");

  const preview = admin.excelPreviewHtml({ ui }, { rows: [{}], quantityColumns: [], counts: { new: 0, changed: 1, unchanged: 0, problem: 0 }, items: [{ line: 2, name: "น็อต", status: "changed", reason: "", warnings: [], changes: ["name", "minQuantity", "tagIds", "description", "unit", "sku", "barcode"] }] });
  assert.ok(preview.includes("แก้: ชื่อสินค้า, ขั้นต่ำ, แท็ก, รายละเอียด, หน่วย, SKU, บาร์โค้ด"), "ไม่โชว์ชื่อช่องภายใน");
  assert.equal(/minQuantity|tagIds/.test(preview), false);
});

test("นำเข้ารูปเป็นโฟลเดอร์: ไม่มีสิทธิ์เขียน = หยุดที่รูปแรกและบอกสาเหตุครั้งเดียว · เน็ตสะดุดครั้งเดียวไปต่อ ติดกัน 3 ครั้งจึงหยุด · โหลดซ้ำล้มเหลวไม่ทิ้งข้อมูลเดิม", async () => {
  const { context } = load();
  const D = context.MNP_STOCK_DATA;
  await D.loadSnapshot();
  const blob = { size: 10, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer };
  context.MNP_ATTACHMENT_IMAGE = { normalizeAttachment: async (file) => file, createThumbnail: async () => "data:", dataUrlToBlob: () => blob };
  context.MNP_STOCK_IMPORT.goodsIdOf = () => G.bolt;
  const uploads = [];
  let answer = () => ({ data: null, error: { message: "new row violates row-level security policy", statusCode: "403", error: "Unauthorized" } });
  context.sb.storage = { from: () => ({ upload: async (path) => { uploads.push(path); return answer(uploads.length); }, remove: async () => ({ data: [], error: null }) }) };
  const names = ["a.jpg", "b.jpg", "c.jpg", "d.jpg", "e.jpg"];
  const files = [{ name: "manifest.json", text: async () => JSON.stringify(names.map((file) => ({ file, goods: [{ goods_id: 1, main: false }] }))) }, ...names.map((name) => ({ name }))];
  const run = () => D.importPhotoFolder(files, { cloudIdOf: () => "cloud-1" });

  const refused = await run();
  assert.equal(uploads.length, 1, "หยุดที่รูปแรก ไม่ยิงรูปที่เหลือ");
  assert.match(refused.aborted, /ไม่มีสิทธิ์เขียน/);
  assert.deepEqual([refused.done, refused.added, refused.failed.length], [0, 0, 0], "รูปที่ทำให้หยุดไม่นับและไม่ลงรายการไม่สำเร็จ");

  // เน็ตสะดุดที่รูปที่ 2 เท่านั้น: รูปนั้นไม่สำเร็จ รูปอื่นไปต่อ (ที่เก็บรูปตอบว่ามีไฟล์แล้ว แล้วฐานข้อมูลตอบ unknown rpc = ไม่สำเร็จแบบไม่หยุด)
  uploads.length = 0;
  let photo = 0;
  answer = () => { photo += 1; if (photo === 3) throw new TypeError("Failed to fetch"); return { data: {}, error: null }; };
  const hiccup = await run();
  assert.equal(hiccup.aborted, undefined, "สะดุดครั้งเดียวไม่หยุดทั้งชุด");
  assert.equal(hiccup.done, 5);
  assert.equal(hiccup.failed.filter((item) => /เชื่อมต่อไม่ได้/.test(item.reason)).length, 1);

  uploads.length = 0;
  answer = () => { throw new TypeError("Failed to fetch"); };
  const offline = await run();
  assert.match(offline.aborted, /เชื่อมต่อไม่ได้/);
  assert.deepEqual([offline.done, offline.failed.length, uploads.length], [2, 2, 3], "หยุดเมื่อเชื่อมต่อไม่ได้ติดกัน 3 ครั้ง");

  // โหลดชุดข้อมูลหลักซ้ำล้มเหลวเพราะเครือข่าย: ข้อมูลเดิมยังใช้ได้ และไม่ขอโหลดซ้ำทันที (ไม่วนวาดหน้า)
  const baseRpc = context.sb.rpc;
  context.sb.rpc = async (name, args) => (name === "app_stk_snapshot" ? { data: null, error: { message: "TypeError: Failed to fetch" } } : baseRpc(name, args));
  await D.loadSnapshot({ force: true, keepOnFail: true });
  assert.equal(D.snapshot().status, "ready");
  assert.ok(D.snapshot().data.goodsById.has(G.bolt), "ข้อมูลเดิมยังอยู่");
  assert.equal(D.needsSnapshot(), false, "ไม่ขอโหลดซ้ำทันที");
  // บัญชี LAB-only ถูกฐานข้อมูลปฏิเสธตอนบันทึกรูป: หยุดที่รูปแรก
  uploads.length = 0;
  answer = () => ({ data: {}, error: null });
  context.sb.rpc = async (name, args) => (name === "app_stk_photo_add" ? { data: null, error: { message: "LAB_ONLY_ACCOUNT" } } : baseRpc(name, args));
  const lab = await run();
  assert.match(lab.aborted, /MNP LAB/);
  assert.deepEqual([lab.done, lab.failed.length, uploads.length], [0, 0, 2]);
  // โหลดซ้ำหลังการเขียน (ค่าเริ่มต้น ไม่มี keepOnFail) ล้มเหลว = ไม่แสดงข้อมูลเก่าเป็นข้อมูลล่าสุด
  context.sb.rpc = async (name, args) => (name === "app_stk_snapshot" ? { data: null, error: { message: "TypeError: Failed to fetch" } } : baseRpc(name, args));
  await D.loadSnapshot({ force: true });
  assert.equal(D.snapshot().status, "error");
  assert.equal(D.snapshot().data, null);
  context.sb.rpc = baseRpc;
  await D.loadSnapshot({ force: true });
  assert.equal(D.snapshot().status, "ready");
  context.sb.rpc = async (name, args) => (name === "app_stk_snapshot" ? { data: null, error: { message: "STK_FORBIDDEN" } } : baseRpc(name, args));
  await D.loadSnapshot({ force: true });
  assert.equal(D.snapshot().status, "forbidden");
  assert.equal(D.snapshot().data, null, "ถูกปฏิเสธสิทธิ์ = ทิ้งข้อมูล");
});
