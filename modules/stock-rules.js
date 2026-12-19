// สต็อกสินค้า (โหมดทดสอบ) — กติกาล้วนของโมดูล #/stock: ใครเห็น/แก้ (เพื่อการแสดงผลเท่านั้น) · ป้ายชนิด/สถานะ · ถอดตาราง cols/rows ของ snapshot · ต่ำกว่าขั้นต่ำ · ยอดติดลบ · ข้อมูลซ้ำ
// · ตรวจเอกสารฝั่งหน้าจอ (ยอดคงเหลือหลังบันทึก และจำนวนที่ขาด) · ข้อเสนอสั่งซื้อ · ค้นหา (บาร์โค้ดตรงตัวมาก่อน) · ข้อความผิดพลาดภาษาไทยต่อรหัสของฐานข้อมูล
// สิทธิ์ที่นี่ใช้ซ่อน/แสดงปุ่มเท่านั้น (UX) สิทธิ์จริงตัดสินที่ฐานข้อมูล (STK_FORBIDDEN) · ไม่แตะ DOM และเครือข่าย ใช้ได้ทั้งเบราว์เซอร์ (window.MNP_STOCK_RULES) และ node
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports;
  const MODULE_CODE = "FACTORY_STOCK";
  const WRITE_ROLES = Object.freeze(["admin", "general_manager", "factory_manager", "assistant_factory_manager"]);
  const roleOf = (employee) => String(employee?.role?.code ?? employee?.role_code ?? "");
  const deptOf = (employee) => String(employee?.department?.code ?? employee?.department_code ?? "").toUpperCase();

  // ใครเห็นเมนู: แผนก WH ทุกตำแหน่ง · admin · ผู้จัดการทั่วไป/ผู้จัดการโรงงาน/ผู้ช่วยผู้จัดการโรงงาน · ทุกคนที่เห็นบันทึกได้ (20270225010000) · โหมดทดสอบเท่านั้น
  const canWrite = (employee) => employee?.isSandbox === true && (WRITE_ROLES.includes(roleOf(employee)) || deptOf(employee) === "WH");
  const canSee = (employee) => canWrite(employee);

  // ---------- ป้าย ----------
  const TYPE_LABEL = Object.freeze({ in: "รับเข้า", out: "จ่ายออก", transfer: "โอนระหว่างคลัง", count: "นับสต็อก", adjust: "ปรับยอดให้ตรงกับ StoDo" });
  const TYPE_SHORT = Object.freeze({ in: "รับเข้า", out: "จ่ายออก", transfer: "โอน", count: "นับ", adjust: "ปรับยอด" });
  const TYPE_TONE = Object.freeze({ in: "good", out: "info", transfer: "", count: "", adjust: "" });
  const STATUS_LABEL = Object.freeze({ posted: "บันทึกแล้ว", draft: "ร่าง / ใบสั่ง", cancelled: "ยกเลิกแล้ว" });
  const STATUS_TONE = Object.freeze({ posted: "good", draft: "warn", cancelled: "" });
  const ACTION_LABEL = Object.freeze({ import: "นำเข้าจาก StoDo", create: "สร้างเอกสาร", edit: "แก้ไข", post: "ยืนยันเอกสาร", paid: "ทำเครื่องหมายชำระแล้ว", unpaid: "ทำเครื่องหมายยังไม่ชำระ", cancel: "ยกเลิก" });
  const KIND_LABEL = Object.freeze({ supplier: "ผู้ขาย", customer: "ลูกค้า" });
  const MOVE_LABEL = Object.freeze({ post: "ตัดสต็อก", edit: "แก้ไขเอกสาร", reverse: "ย้อนรายการ" });
  const typeLabel = (type) => TYPE_LABEL[type] ?? String(type ?? "");
  const statusLabel = (status) => STATUS_LABEL[status] ?? String(status ?? "");

  // ---------- รูปแบบตัวเลข / วันที่ ----------
  const QTY = new Intl.NumberFormat("th-TH", { maximumFractionDigits: 4 });
  const fmtQty = (value) => (Number.isFinite(Number(value)) ? QTY.format(Number(value)) : "");
  const signed = (value) => (Number(value) > 0 ? `+${fmtQty(value)}` : fmtQty(value));
  const ymd = (value) => (/^\d{4}-\d{2}-\d{2}/.test(String(value ?? "")) ? String(value).slice(0, 10) : "");
  // yyyy-mm-dd → 17 ธ.ค. 2569 (พ.ศ.) ไม่ผ่านเขตเวลา
  function fmtDay(value) {
    const day = ymd(value);
    if (!day) return "";
    return new Date(`${day}T12:00:00Z`).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  }
  function fmtDateTime(value) {
    const time = typeof value === "number" ? value : Date.parse(value);
    if (!Number.isFinite(time)) return "";
    return new Date(time).toLocaleString("th-TH", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });
  }
  const bangkokDay = (now = Date.now()) => new Date(now).toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });

  // ---------- ถอดตาราง { cols, rows } เป็นออบเจ็กต์ ----------
  function decodeTable(table) {
    const cols = Array.isArray(table?.cols) ? table.cols : [];
    return (Array.isArray(table?.rows) ? table.rows : []).map((row) => Object.fromEntries(cols.map((col, index) => [col, row[index]])));
  }
  const num = (value) => { const n = Number(value); return Number.isFinite(n) ? n : 0; };
  // snapshot จากฐานข้อมูล → โครงที่หน้าใช้: รายการ + ดัชนีตาม id + ยอดคงเหลือต่อ (สินค้า, คลัง) + รูปต่อสินค้า (รูปหลักก่อน)
  function decodeSnapshot(raw) {
    const goods = decodeTable(raw?.goods).map((row) => ({ ...row, minQuantity: num(row.minQuantity), tagIds: Array.isArray(row.tagIds) ? row.tagIds : [], isActive: row.isActive !== false }));
    // ขั้นต่ำของคลัง: ค่าที่ตั้งไว้ของคลังนั้น ถ้าไม่ได้ตั้ง (0) ใช้ค่าตั้งต้นของสินค้า
    const goodsMin = new Map(goods.map((row) => [row.id, row.minQuantity]));
    const balances = decodeTable(raw?.balances).map((row) => ({ ...row, quantity: num(row.quantity), minQuantity: num(row.minQuantity) || goodsMin.get(row.goodsId) || 0 }));
    const photos = decodeTable(raw?.photos);
    const byGoods = new Map();
    for (const row of balances) {
      if (!byGoods.has(row.goodsId)) byGoods.set(row.goodsId, new Map());
      byGoods.get(row.goodsId).set(row.storeId, row);
    }
    const photosByGoods = new Map();
    for (const photo of photos) {
      if (!photosByGoods.has(photo.goodsId)) photosByGoods.set(photo.goodsId, []);
      photosByGoods.get(photo.goodsId).push(photo);
    }
    for (const list of photosByGoods.values()) list.sort((a, b) => (b.isMain === true) - (a.isMain === true) || num(a.sort) - num(b.sort));
    const stores = (raw?.stores ?? []).slice().sort((a, b) => num(a.sort) - num(b.sort) || String(a.name).localeCompare(String(b.name), "th"));
    return {
      access: { canWrite: raw?.access?.canWrite === true, canImport: raw?.access?.canImport === true },
      version: raw?.version ?? null, lastImport: raw?.lastImport ?? null,
      stores, tags: raw?.tags ?? [], partners: raw?.partners ?? [], goods, balances, photos,
      goodsById: new Map(goods.map((row) => [row.id, row])), storeById: new Map(stores.map((row) => [row.id, row])),
      tagById: new Map((raw?.tags ?? []).map((row) => [row.id, row])), partnerById: new Map((raw?.partners ?? []).map((row) => [row.id, row])),
      balanceOf: byGoods, photosByGoods,
    };
  }
  const balanceRow = (snap, goodsId, storeId) => snap.balanceOf.get(goodsId)?.get(storeId) ?? null;
  const quantityIn = (snap, goodsId, storeId) => balanceRow(snap, goodsId, storeId)?.quantity ?? 0;
  // รวมทุกคลัง (storeId ว่าง) หรือเฉพาะคลังเดียว
  function quantityOf(snap, goodsId, storeId = null) {
    if (storeId) return quantityIn(snap, goodsId, storeId);
    let sum = 0;
    for (const row of snap.balanceOf.get(goodsId)?.values() ?? []) sum += row.quantity;
    return Math.round(sum * 10000) / 10000;
  }

  // ---------- ต่ำกว่าขั้นต่ำ / ติดลบ / ข้อมูลซ้ำ ----------
  // ต่ำกว่าขั้นต่ำ = ยอด < ขั้นต่ำ และขั้นต่ำ > 0 (นับต่อคลัง) · storeId ว่าง = ทุกคลัง
  const isBelowMinimum = (row) => row.minQuantity > 0 && row.quantity < row.minQuantity;
  function belowMinimumRows(snap, storeId = null) {
    return snap.balances.filter((row) => (!storeId || row.storeId === storeId) && isBelowMinimum(row) && snap.goodsById.get(row.goodsId)?.isActive !== false);
  }
  const negativeRows = (snap, storeId = null) => snap.balances.filter((row) => (!storeId || row.storeId === storeId) && row.quantity < 0);
  // ข้อเสนอสั่งซื้อ = ขั้นต่ำ − ยอดคงเหลือ (เฉพาะที่ต่ำกว่าขั้นต่ำ)
  const reorderSuggestion = (row) => (isBelowMinimum(row) ? Math.round((row.minQuantity - row.quantity) * 10000) / 10000 : 0);
  const normText = (value) => String(value ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase("th-TH");
  // สินค้าที่ชื่อหรือบาร์โค้ดซ้ำกับสินค้าอื่น: { ids: Set, names: n กลุ่ม, barcodes: n กลุ่ม }
  function duplicateGoods(goods) {
    const groups = (keyOf) => {
      const map = new Map();
      for (const row of goods) { const key = keyOf(row); if (key) map.set(key, [...(map.get(key) ?? []), row.id]); }
      return [...map.values()].filter((ids) => ids.length > 1);
    };
    const names = groups((row) => normText(row.name));
    const barcodes = groups((row) => String(row.barcode ?? "").trim());
    return { ids: new Set([...names, ...barcodes].flat()), names: names.length, barcodes: barcodes.length };
  }

  // ---------- ค้นหา ----------
  // คำค้นทุกคำต้องอยู่ในชื่อ / SKU / บาร์โค้ด · บาร์โค้ดตรงตัวขึ้นก่อน แล้ว SKU ตรงตัว แล้วตามลำดับเดิม
  function searchGoods(goods, query) {
    const words = normText(query).split(" ").filter(Boolean);
    if (!words.length) return goods;
    const exact = String(query ?? "").trim();
    const ranked = [];
    goods.forEach((row, index) => {
      const hay = normText(`${row.name} ${row.sku ?? ""} ${row.barcode ?? ""}`);
      if (!words.every((word) => hay.includes(word))) return;
      const rank = row.barcode && row.barcode === exact ? 0 : row.sku && normText(row.sku) === normText(exact) ? 1 : 2;
      ranked.push({ row, rank, index });
    });
    return ranked.sort((a, b) => a.rank - b.rank || a.index - b.index).map((entry) => entry.row);
  }
  // บาร์โค้ดตรงตัวของสินค้าเดียว (เครื่องสแกนพิมพ์ตัวเลขแล้วกด Enter) → สินค้านั้น
  const scanHit = (goods, code) => { const value = String(code ?? "").trim(); const hits = value ? goods.filter((row) => row.barcode === value) : []; return hits.length === 1 ? hits[0] : null; };

  // ---------- ตรวจเอกสารฝั่งหน้าจอ ----------
  const DOC_TYPES = Object.freeze(["in", "out", "transfer", "count"]);
  const MAX_LINES = 500;
  const decimals = (value) => { const text = String(value); const at = text.indexOf("."); return at < 0 ? 0 : text.length - at - 1; };
  // ผลของเอกสารต่อยอด: [{ goodsId, storeId, delta }] (นับ = ตั้งยอดใหม่ จึงต้องรู้ยอดเดิม: ส่ง balanceOf) · ร่างไม่กระทบยอด
  function effects(doc, balanceOf) {
    if (!doc || doc.status === "draft" || doc.status === "cancelled" || doc.draft === true) return [];
    const out = [];
    for (const line of doc.lines ?? []) {
      const q = num(line.quantity);
      if (doc.type === "in") out.push({ goodsId: line.goodsId, storeId: doc.storeId, delta: q });
      else if (doc.type === "out") out.push({ goodsId: line.goodsId, storeId: doc.storeId, delta: -q });
      else if (doc.type === "transfer") out.push({ goodsId: line.goodsId, storeId: doc.storeId, delta: -q }, { goodsId: line.goodsId, storeId: doc.destStoreId, delta: q });
      else if (doc.type === "count") out.push({ goodsId: line.goodsId, storeId: doc.storeId, delta: q - num(balanceOf(line.goodsId, doc.storeId)), set: q });
    }
    return out;
  }
  // doc = ฟอร์ม { type, storeId, destStoreId, partnerId, docDate, lines: [{ goodsId, quantity }], draft }
  // opts = { balanceOf(goodsId, storeId), original (เอกสารเดิมที่กำลังแก้ ถ้ามี), partnerKind(id) }
  // คืน { errors: [{ field, message }], shortages: [{ goodsId, storeId, balance, change, shortage }], projected: Map(`${goodsId}|${storeId}` → ยอดหลังบันทึก) }
  function validateDocument(doc, { balanceOf = () => 0, original = null, partnerKind = () => null } = {}) {
    const errors = [];
    const add = (field, message) => errors.push({ field, message });
    if (!DOC_TYPES.includes(doc?.type)) add("type", "เลือกชนิดเอกสาร");
    if (!doc?.docDate || !ymd(doc.docDate)) add("docDate", "ระบุวันที่เอกสาร");
    if (!doc?.storeId) add("storeId", doc?.type === "transfer" ? "เลือกคลังต้นทาง" : "เลือกคลัง");
    if (doc?.type === "transfer") {
      if (!doc.destStoreId) add("destStoreId", "เลือกคลังปลายทาง");
      else if (doc.destStoreId === doc.storeId) add("destStoreId", "คลังปลายทางต้องไม่ใช่คลังเดียวกับต้นทาง");
    }
    if (doc?.partnerId && doc.type === "in" && partnerKind(doc.partnerId) === "customer") add("partnerId", "ใบรับเข้าเลือกได้เฉพาะผู้ขาย");
    if (doc?.partnerId && doc.type === "out" && partnerKind(doc.partnerId) === "supplier") add("partnerId", "ใบจ่ายออกเลือกได้เฉพาะลูกค้า");
    if (doc?.partnerId && ["transfer", "count"].includes(doc.type)) add("partnerId", "เอกสารชนิดนี้ไม่มีผู้ขาย / ลูกค้า");
    const lines = doc?.lines ?? [];
    if (!lines.length) add("lines", "เพิ่มสินค้าอย่างน้อย 1 รายการ");
    if (lines.length > MAX_LINES) add("lines", `เอกสารหนึ่งใบมีได้ไม่เกิน ${MAX_LINES} รายการ`);
    const seen = new Set();
    lines.forEach((line, index) => {
      const at = `lines.${index}`;
      const q = Number(line.quantity);
      if (!line.goodsId) add(`${at}.goodsId`, "เลือกสินค้า");
      if (line.quantity === "" || line.quantity === null || line.quantity === undefined || !Number.isFinite(q)) add(`${at}.quantity`, "ระบุจำนวนเป็นตัวเลข");
      else if (doc.type === "count" ? q < 0 : q <= 0) add(`${at}.quantity`, doc.type === "count" ? "จำนวนที่นับต้องไม่ติดลบ" : "จำนวนต้องมากกว่า 0");
      else if (decimals(q) > 4) add(`${at}.quantity`, "ทศนิยมไม่เกิน 4 ตำแหน่ง");
      if (doc.type === "count" && line.goodsId) {
        if (seen.has(line.goodsId)) add(`${at}.goodsId`, "ใบนับสต็อกมีสินค้าเดียวกันได้บรรทัดเดียว");
        seen.add(line.goodsId);
      }
    });
    // ยอดหลังบันทึก: ย้อนผลของเอกสารเดิมที่กำลังแก้ก่อน (ใบนับย้อนไม่ได้) แล้วใส่ผลของเอกสารใหม่ · ร่างไม่กระทบยอด
    const key = (goodsId, storeId) => `${goodsId}|${storeId}`;
    const reversed = new Map();
    if (original && original.type !== "count") for (const effect of effects(original, balanceOf)) reversed.set(key(effect.goodsId, effect.storeId), (reversed.get(key(effect.goodsId, effect.storeId)) ?? 0) - effect.delta);
    const startOf = (goodsId, storeId) => num(balanceOf(goodsId, storeId)) + (reversed.get(key(goodsId, storeId)) ?? 0);
    const projected = new Map();
    const net = new Map();
    const valid = lines.filter((line) => line.goodsId && Number.isFinite(Number(line.quantity)));
    for (const effect of doc?.storeId ? effects({ ...doc, lines: valid }, startOf) : []) { // ยังไม่เลือกคลัง = ยังไม่รู้ยอด ไม่เตือนว่าของขาด
      const k = key(effect.goodsId, effect.storeId);
      net.set(k, (net.get(k) ?? 0) + effect.delta);
      projected.set(k, Math.round((startOf(effect.goodsId, effect.storeId) + net.get(k)) * 10000) / 10000);
    }
    const shortages = [];
    for (const [k, after] of projected) {
      const [goodsId, storeId] = k.split("|");
      if (after < 0 && net.get(k) < 0) shortages.push({ goodsId, storeId, balance: startOf(goodsId, storeId), change: net.get(k), shortage: Math.round(-after * 10000) / 10000 });
    }
    return { errors, shortages, projected };
  }

  // ---------- ข้อความผิดพลาด ----------
  const FIELD_LABEL = Object.freeze({
    name: "ชื่อ", unit: "หน่วย", sku: "SKU", barcode: "บาร์โค้ด", quantity: "จำนวน", minQuantity: "ขั้นต่ำ", docDate: "วันที่", docNo: "เลขที่เอกสาร", storeId: "คลัง", destStoreId: "คลังปลายทาง",
    partnerId: "ผู้ขาย / ลูกค้า", goodsId: "สินค้า", lines: "รายการสินค้า", isPaid: "การชำระ", draft: "ร่าง", period: "ช่วงวันที่", from: "วันที่เริ่ม", to: "วันที่สิ้นสุด", photos: "รูปภาพ", path: "ไฟล์รูป", revision: "รุ่นของข้อมูล", id: "รหัส", note: "หมายเหตุ", type: "ชนิดเอกสาร", color: "สี", phone: "โทรศัพท์", kind: "ชนิด", rows: "แถวข้อมูล",
  });
  const REASON_LABEL = Object.freeze({ required: "ต้องระบุ", too_long: "ยาวเกินไป", invalid: "ไม่ถูกต้อง", duplicate: "ซ้ำ", out_of_range: "อยู่นอกช่วงที่รับได้", too_many: "มากเกินไป", empty: "ว่าง",
    not_found: "ไม่พบหรือถูกปิดใช้งานแล้ว โหลดหน้าใหม่แล้วเลือกอีกครั้ง", format: "รูปแบบไม่ถูกต้อง", value: "ค่าไม่ถูกต้อง", locked: "เปลี่ยนไม่ได้หลังบันทึกแล้ว", not_allowed: "ใช้กับเอกสารชนิดนี้ไม่ได้",
    same_store: "ต้องไม่ใช่คลังเดียวกับต้นทาง", count: "มีจำนวนมากเกินไป", duplicate_goods: "มีสินค้าซ้ำกัน", type: "ชนิดข้อมูลไม่ถูกต้อง", range: "ช่วงไม่ถูกต้อง", not_uploaded: "ยังอัปโหลดไม่สำเร็จ" });
  // การปฏิเสธของ Storage (อัปโหลดรูป) และเครือข่ายหลุดไม่มีรหัส STK_ ในข้อความ: จับจากข้อความของ Supabase แล้วให้รหัสภายในเพื่อบอกสาเหตุได้ตรง
  const STORAGE_CODES = Object.freeze([
    [/row-level security/i, "STK_STORAGE_FORBIDDEN"],
    [/maximum allowed size|payload too large|entity too large/i, "STK_STORAGE_TOO_LARGE"],
    [/mime type/i, "STK_STORAGE_TYPE"],
    [/failed to fetch|networkerror|load failed/i, "STK_OFFLINE"],
  ]);
  // รหัสและรายละเอียดอยู่ใน error.message / error.details (JSON ข้อความ หรือออบเจ็กต์) ของ Supabase
  function parseError(error) {
    const haystack = [error?.message, error?.details, error?.hint, error?.code, error?.error, error?.statusCode].map((part) => String(part ?? "")).join(" ");
    const code = (/\b(AUTH_REQUIRED|LAB_ONLY_ACCOUNT|STK_[A-Z_]+)\b/.exec(haystack) ?? [])[1] ?? (STORAGE_CODES.find(([pattern]) => pattern.test(haystack)) ?? [])[1] ?? "";
    let details = error?.details;
    if (typeof details === "string") { try { details = JSON.parse(details); } catch { details = null; } }
    return { code, details: details && typeof details === "object" ? details : {} };
  }
  // names = { goods(id) → ชื่อ, store(id) → ชื่อ } ให้ STK_INSUFFICIENT เรียกชื่อสินค้าและคลัง
  function errorText(error, names = {}) {
    const { code, details } = parseError(error);
    const goods = names.goods ?? ((id) => id);
    const store = names.store ?? ((id) => id);
    switch (code) {
      case "AUTH_REQUIRED": return "กรุณาเข้าสู่ระบบอีกครั้ง";
      case "LAB_ONLY_ACCOUNT": return "บัญชีนี้ใช้ได้เฉพาะ MNP LAB";
      case "STK_TEST_MODE_ONLY": return "โมดูลสต็อกสินค้าใช้ได้เฉพาะในโหมดทดสอบ";
      case "STK_FORBIDDEN": return "บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้ (ผู้ที่แก้ได้คือแผนก WH ผู้จัดการทั่วไป ผู้จัดการโรงงาน ผู้ช่วยผู้จัดการโรงงาน และผู้ดูแลระบบ)";
      case "STK_NOT_FOUND": return "ไม่พบรายการนี้ (อาจถูกลบหรือโหลดยังไม่เสร็จ) โหลดหน้าใหม่แล้วลองอีกครั้ง";
      case "STK_STALE": return "รายการนี้ถูกแก้ไขโดยผู้อื่นไปแล้ว ระบบโหลดข้อมูลล่าสุดให้ ตรวจสอบแล้วบันทึกอีกครั้ง";
      case "STK_CANCELLED": return "เอกสารนี้ถูกยกเลิกแล้ว แก้ไขหรือทำรายการต่อไม่ได้";
      case "STK_NOT_DRAFT": return "เอกสารนี้ไม่ใช่ร่างแล้ว (อาจมีผู้ยืนยันไปก่อน) โหลดหน้าใหม่เพื่อดูสถานะล่าสุด";
      case "STK_GOODS_HAS_STOCK": return "เก็บสินค้านี้ถาวรไม่ได้ เพราะยังมียอดคงเหลือในบางคลัง (ต้องเป็น 0 ทุกคลังก่อน)";
      case "STK_IMPORT_HAS_LOCAL": return `โมดูลนี้มีข้อมูลที่บันทึกไว้เอง${details.documents !== undefined ? ` (${fmtQty(details.documents)} เอกสาร ${fmtQty(details.goods)} สินค้า${num(details.others) ? ` และคลัง แท็ก หรือผู้ขาย/ลูกค้า ${fmtQty(details.others)} รายการ` : ""})` : ""} การนำเข้าใหม่จะทับข้อมูลนั้น`;
      case "STK_IMPORT_MISMATCH": return `นำเข้าไม่สำเร็จ: ตัวเลขที่ฐานข้อมูลนับได้ไม่ตรงกับในไฟล์${details.diff ? ` (${Object.entries(details.diff).map(([key, value]) => `${key}: ${typeof value === "object" ? JSON.stringify(value) : value}`).join(", ")})` : ""} ไม่มีข้อมูลใดถูกบันทึก`;
      case "STK_INSUFFICIENT": {
        const items = Array.isArray(details.items) ? details.items : [];
        if (!items.length) return "สต็อกไม่พอ ยอดคงเหลือจะติดลบ (ระบบไม่ให้ติดลบ)";
        return `สต็อกไม่พอ (ระบบไม่ให้ยอดติดลบ): ${items.map((item) => `${goods(item.goodsId)} (${store(item.storeId)}) มี ${fmtQty(item.balance)} ต้องการ ${fmtQty(Math.abs(num(item.change)))} ขาด ${fmtQty(item.shortage)}`).join(" · ")}`;
      }
      case "STK_INVALID": {
        const field = details.field ? String(details.field) : "";
        const last = field.split(".").at(-1);
        const label = FIELD_LABEL[last] ?? FIELD_LABEL[field.replace(/\[.*$/, "")] ?? "";
        const reason = REASON_LABEL[details.reason] ?? (details.reason ? String(details.reason) : "");
        return `ข้อมูลไม่ถูกต้อง${label ? `: ${label}` : ""}${reason ? ` ${reason}` : ""}`;
      }
      case "STK_STORAGE_FORBIDDEN": return "ที่เก็บรูปไม่รับไฟล์นี้: บัญชีที่ใช้อยู่ตอนนี้ไม่มีสิทธิ์เขียน (ผู้ที่เขียนได้คือแผนก WH ผู้จัดการทั่วไป ผู้จัดการโรงงาน ผู้ช่วยผู้จัดการโรงงาน และผู้ดูแลระบบ) หรือสินค้านี้ถูกลบไปแล้ว ถ้าเปิดโหมดทดสอบไว้หลายหน้าต่าง ให้ทุกหน้าต่างใช้ผู้ใช้ทดสอบคนเดียวกัน โหลดหน้าใหม่แล้วลองอีกครั้ง";
      case "STK_STORAGE_TOO_LARGE": return "อัปโหลดรูปไม่ได้: ไฟล์ใหญ่เกิน 5 MB";
      case "STK_STORAGE_TYPE": return "อัปโหลดรูปไม่ได้: ที่เก็บรูปรับเฉพาะไฟล์ JPEG";
      case "STK_OFFLINE": return "เชื่อมต่อไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง";
      default: return "ติดต่อฐานข้อมูลไม่สำเร็จ ลองอีกครั้ง";
    }
  }
  const errorCode = (error) => parseError(error).code;

  const api = {
    MODULE_CODE, MAX_LINES, TYPE_LABEL, TYPE_SHORT, TYPE_TONE, STATUS_LABEL, STATUS_TONE, ACTION_LABEL, KIND_LABEL, MOVE_LABEL, FIELD_LABEL,
    canSee, canWrite, typeLabel, statusLabel, fmtQty, signed, fmtDay, fmtDateTime, bangkokDay, ymd, normText, decodeTable, decodeSnapshot,
    balanceRow, quantityIn, quantityOf, isBelowMinimum, belowMinimumRows, negativeRows, reorderSuggestion, duplicateGoods, searchGoods, scanHit,
    effects, validateDocument, parseError, errorText, errorCode,
  };
  if (isNode) module.exports = api;
  else root.MNP_STOCK_RULES = api;
})(typeof window !== "undefined" ? window : globalThis);
