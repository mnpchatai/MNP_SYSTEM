// สต็อกสินค้า (โหมดทดสอบ) — แปลงตารางของไฟล์สำรอง StoDo เป็น p_payload ของ app_stk_import_stodo และแปลงชีต Excel เป็นแถวของ app_stk_save_goods
// ฟังก์ชันล้วน ไม่แตะ DOM / เครือข่าย · ตัวเลข expected นับจากตารางต้นทางโดยตรง (ไม่นับจากข้อมูลที่แปลงแล้ว) เพื่อให้ฐานข้อมูลตรวจกลับได้
// ไม่ใส่ URL ของ Firebase และอีเมลเจ้าของเอกสารลงใน payload (ไม่อ่านคอลัมน์ image_file / file_path / owner เลย)
// ค่า id ของฐานข้อมูล = md5('stodo:<ชนิด>:' || cloud_id) เป็น uuid (ตรงกับฝั่งเซิร์ฟเวอร์) ใช้จับคู่รูปภาพกับสินค้าตอนนำเข้ารูปเป็นโฟลเดอร์
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports;

  // ---------- md5 (ใช้ทำ id ของสินค้าจาก cloud_id) ----------
  const K = new Uint32Array(64).map((_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0);
  const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  function md5Hex(text) {
    const data = new TextEncoder().encode(String(text));
    const length = data.length;
    const padded = new Uint8Array(((length + 8) >> 6 << 6) + 64);
    padded.set(data);
    padded[length] = 0x80;
    const view = new DataView(padded.buffer);
    view.setUint32(padded.length - 8, (length << 3) >>> 0, true);
    view.setUint32(padded.length - 4, Math.floor(length / 536870912), true);
    let a0 = 0x67452301; let b0 = 0xefcdab89; let c0 = 0x98badcfe; let d0 = 0x10325476;
    for (let offset = 0; offset < padded.length; offset += 64) {
      const m = new Uint32Array(16).map((_, i) => view.getUint32(offset + i * 4, true));
      let a = a0; let b = b0; let c = c0; let d = d0;
      for (let i = 0; i < 64; i += 1) {
        let f; let g;
        if (i < 16) { f = (b & c) | (~b & d); g = i; }
        else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
        else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
        else { f = c ^ (b | ~d); g = (7 * i) % 16; }
        const sum = (a + f + K[i] + m[g]) >>> 0;
        const shift = S[(i >> 4) * 4 + (i % 4)];
        a = d; d = c; c = b;
        b = (b + ((sum << shift) | (sum >>> (32 - shift)))) >>> 0;
      }
      a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
    }
    const out = new Uint8Array(16);
    const outView = new DataView(out.buffer);
    [a0, b0, c0, d0].forEach((word, i) => outView.setUint32(i * 4, word, true));
    return [...out].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  const uuidOf = (hex) => `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  // id ของระเบียนที่นำเข้า: kind = goods | store | tag | partner | document | line
  const importedId = (kind, cloudId) => uuidOf(md5Hex(`stodo:${kind}:${cloudId}`));
  // id ของสินค้าจาก tovars._id → cloud_id (ใช้กับโฟลเดอร์รูป: manifest.json ใช้ _id ของ SQLite)
  const goodsIdOf = (cloudId) => importedId("goods", cloudId);

  // ---------- ตัวช่วย ----------
  const text = (value) => (value === null || value === undefined ? "" : String(value).trim());
  const num = (value) => { const n = Number(value); return Number.isFinite(n) ? Math.round(n * 10000) / 10000 : 0; };
  // สีของ StoDo = จำนวนเต็ม ARGB ของ Android (ติดลบได้) · -1 = ไม่ได้ตั้งสี (ค่าตั้งต้นของตาราง) · เอาเฉพาะ RGB
  function colorHex(value) {
    if (value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) || Number(value) === -1) return null;
    const rgb = (Number(value) >>> 0) & 0xffffff;
    return `#${rgb.toString(16).padStart(6, "0")}`;
  }
  const DOC_TYPES = Object.freeze({ 0: "count", 1: "in", 2: "out", 3: "transfer" });
  const REQUIRED_TABLES = Object.freeze(["documents", "doc_lines", "tovars", "stores", "stock", "contragents", "tags", "tovar_tags", "backup_tovars"]);
  const fail = (message) => { throw new Error(message); };

  // วันที่สำรองจากชื่อไฟล์ (stodo_backup_2026-12-17.bp2) · ไม่มีในชื่อ = วันที่ล่าสุดของเอกสาร
  function backupDateOf(fileName, documents = []) {
    const named = /(\d{4}-\d{2}-\d{2})/.exec(String(fileName ?? ""));
    if (named) return named[1];
    return documents.map((doc) => text(doc.doc_date).slice(0, 10)).filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day)).sort().at(-1) ?? null;
  }

  // ---------- ไฟล์สำรอง StoDo → payload ----------
  // db = { rows(table), hasTable(table) } (modules/stock-sqlite.js) · คืน { payload, summary }
  function mapStodo(db, { fileName = "", backupDate = null } = {}) {
    const missing = REQUIRED_TABLES.filter((name) => !db.hasTable(name));
    if (missing.length) fail(`ไฟล์นี้ไม่ใช่ไฟล์สำรองของ StoDo (ไม่พบตาราง ${missing.join(", ")})`);
    const src = Object.fromEntries(REQUIRED_TABLES.map((name) => [name, db.rows(name)]));
    const byNo = (rows) => new Map(rows.map((row) => [row._id, row]));
    const goodsByNo = byNo(src.tovars);
    const storeByNo = byNo(src.stores);
    const tagByNo = byNo(src.tags);
    const partnerByNo = byNo(src.contragents);
    const docByNo = byNo(src.documents);
    const previousByLine = new Map(src.backup_tovars.filter((row) => row.doc_line_id !== null && row.doc_line_id !== undefined).map((row) => [row.doc_line_id, num(row.store_quantity)]));
    const cloud = (row) => text(row.cloud_id) || fail("พบข้อมูลที่ไม่มีรหัสคลาวด์ (cloud_id) ไฟล์สำรองนี้อาจไม่ครบ");

    const unknownType = src.documents.filter((doc) => !(doc.doc_type in DOC_TYPES)).length;
    if (unknownType) fail(`พบเอกสารชนิดที่ไม่รู้จัก ${unknownType} ใบ (ระบบรองรับ นับสต็อก รับเข้า จ่ายออก โอน)`);
    const orphanLines = src.doc_lines.filter((line) => !docByNo.has(line.doc_id) || !goodsByNo.has(line.tovar_id)).length;
    if (orphanLines) fail(`พบรายการในเอกสาร ${orphanLines} รายการที่อ้างเอกสารหรือสินค้าที่ไม่มีในไฟล์`);
    const orphanStock = src.stock.filter((row) => !goodsByNo.has(row.tovar_id) || !storeByNo.has(row.store_id)).length;
    if (orphanStock) fail(`พบยอดคงเหลือ ${orphanStock} แถวที่อ้างสินค้าหรือคลังที่ไม่มีในไฟล์`);

    // ป้ายของสินค้า: ข้ามแถวที่ชี้ไปสินค้าหรือป้ายที่ถูกลบแล้ว (นับไว้รายงาน)
    const goodsTags = [];
    let skippedTagLinks = 0;
    for (const link of src.tovar_tags) {
      const goods = goodsByNo.get(link.tovar_id);
      const tag = tagByNo.get(link.tag_id);
      if (!goods || !tag) skippedTagLinks += 1;
      else goodsTags.push([cloud(goods), cloud(tag)]);
    }

    const storeCloud = (id) => (id !== null && id !== undefined && storeByNo.has(id) ? cloud(storeByNo.get(id)) : null);
    const missingStore = src.documents.filter((doc) => doc.doc_type !== 3 ? !storeByNo.has(doc.doc_store_id) : !storeByNo.has(doc.doc_store_id) || !storeByNo.has(doc.doc_dest_store_id)).length;
    if (missingStore) fail(`พบเอกสาร ${missingStore} ใบที่อ้างคลังที่ไม่มีในไฟล์`);

    const linesOf = new Map();
    for (const line of [...src.doc_lines].sort((a, b) => a._id - b._id)) {
      if (!linesOf.has(line.doc_id)) linesOf.set(line.doc_id, []);
      linesOf.get(line.doc_id).push(line);
    }
    const documents = src.documents.map((doc) => [
      cloud(doc), DOC_TYPES[doc.doc_type], text(doc.doc_num), text(doc.doc_date).slice(0, 10), storeCloud(doc.doc_store_id),
      doc.doc_type === 3 ? storeCloud(doc.doc_dest_store_id) : null,
      partnerByNo.has(doc.doc_contras_id) ? cloud(partnerByNo.get(doc.doc_contras_id)) : null,
      text(doc.doc_state) === "dsPaid", Number(doc.doc_stock_state) === 2, text(doc.doc_description), Number(doc.modified_time) || 0,
    ]);
    const lines = [];
    for (const doc of src.documents) {
      (linesOf.get(doc._id) ?? []).forEach((line, index) => {
        const isCount = doc.doc_type === 0;
        lines.push([cloud(line), cloud(doc), index + 1, cloud(goodsByNo.get(line.tovar_id)), num(line.decimal_quantity), isCount ? (previousByLine.get(line._id) ?? null) : null, isCount ? num(line.stock_diff) : null]);
      });
    }

    const count = (type) => src.documents.filter((doc) => doc.doc_type === type).length;
    const expected = {
      goods: src.tovars.length, stores: src.stores.length, partners: src.contragents.length, tags: src.tags.length,
      documents: src.documents.length, incoming: count(1), outgoing: count(2), counts: count(0), transfers: count(3),
      drafts: src.documents.filter((doc) => Number(doc.doc_stock_state) === 2).length,
      lines: src.doc_lines.length, stockRows: src.stock.length,
      totalQuantity: num(src.stock.reduce((sum, row) => sum + Number(row.decimal_quantity || 0), 0)),
      negative: src.stock.filter((row) => Number(row.decimal_quantity) < 0).length,
    };
    const payload = {
      fileName: String(fileName ?? ""), backupDate: backupDate || backupDateOf(fileName, src.documents), skippedTagLinks, expected,
      stores: src.stores.map((row) => [cloud(row), row._id, text(row.name), colorHex(row.color)]),
      tags: src.tags.map((row) => [cloud(row), text(row.name), colorHex(row.color)]),
      partners: src.contragents.map((row) => [cloud(row), Number(row.cont_type) === 1 ? "customer" : "supplier", text(row.cont_name), text(row.cont_phone), text(row.cont_remark)]),
      goods: src.tovars.map((row) => [cloud(row), row._id, text(row.name), text(row.sku), text(row.barcode), text(row.description), text(row.measure), num(row.min_quantity)]),
      goodsTags,
      stock: src.stock.map((row) => [cloud(goodsByNo.get(row.tovar_id)), cloud(storeByNo.get(row.store_id)), num(row.decimal_quantity), num(row.min_quantity)]),
      documents, lines,
    };
    return { payload, summary: summaryOf(payload) };
  }

  // ตารางที่อ่านครบแล้ว { ชื่อ: แถว[] } (readTables ของ stock-sqlite.js) → p_payload · ใช้โดย harness ฝั่ง node
  const buildPayload = (tables, options = {}) => mapStodo({ hasTable: (name) => Array.isArray(tables?.[name]), rows: (name) => tables[name] }, options).payload;

  // สรุปก่อนกดนำเข้า: จำนวนที่พบ + คำเตือน (ข้อมูลซ้ำ ยอดติดลบ ป้ายที่ข้าม ไม่มีหน่วย เอกสารไม่มีรายการ)
  function summaryOf(payload) {
    const group = (values) => {
      const seen = new Map();
      for (const value of values) if (value) seen.set(value, (seen.get(value) ?? 0) + 1);
      return [...seen.values()].filter((n) => n > 1);
    };
    const withLines = new Set(payload.lines.map((line) => line[1]));
    return {
      ...payload.expected,
      skippedTagLinks: payload.skippedTagLinks,
      duplicateNames: group(payload.goods.map((row) => row[2].toLowerCase())).length,
      duplicateBarcodes: group(payload.goods.map((row) => row[4])).length,
      withoutUnit: payload.goods.filter((row) => !row[6]).length,
      documentsWithoutLines: payload.documents.filter((doc) => !withLines.has(doc[0])).length,
    };
  }

  // ---------- นำเข้าสินค้าจาก Excel ----------
  const norm = (value) => text(value).toLowerCase().replace(/[\s_.\-/]+/g, "");
  const HEADERS = Object.freeze({
    id: ["รหัสระบบ", "systemid", "goodsid", "id"],
    name: ["ชื่อสินค้า", "ชื่อ", "name", "productname", "goodsname"],
    sku: ["sku", "รหัสสินค้า"],
    barcode: ["บาร์โค้ด", "barcode"],
    description: ["รายละเอียด", "description"],
    unit: ["หน่วย", "unit"],
    minQuantity: ["ขั้นต่ำ", "minimum", "min", "minquantity", "จำนวนขั้นต่ำ"],
    tags: ["แท็ก", "ป้าย", "tags", "tag"],
  });
  const QUANTITY_HEADERS = Object.freeze(["จำนวน", "คงเหลือ", "ยอดคงเหลือ", "quantity", "qty", "stock", "balance"]);
  const FIELD_KEYS = Object.freeze(["name", "sku", "barcode", "description", "unit", "minQuantity", "tags"]);
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  // ตำแหน่งหัวตาราง: แถวแรก (ใน 20 แถวแรก) ที่มีหัวคอลัมน์ที่รู้จักอย่างน้อยหนึ่งช่อง และมีช่องชื่อสินค้าหรือรหัสระบบ
  function readSheet(rows) {
    const aliasOf = new Map(Object.entries(HEADERS).flatMap(([key, names]) => names.map((name) => [norm(name), key])));
    for (let index = 0; index < Math.min(rows.length, 20); index += 1) {
      const columns = {};
      const quantityColumns = [];
      (rows[index] ?? []).forEach((cell, column) => {
        const key = aliasOf.get(norm(cell));
        if (key && columns[key] === undefined) columns[key] = column;
        else if (QUANTITY_HEADERS.map(norm).includes(norm(cell))) quantityColumns.push(text(cell));
      });
      if (columns.name !== undefined || columns.id !== undefined) return { columns, quantityColumns, first: index + 1 };
    }
    return null;
  }

  const sameSet = (a, b) => a.length === b.length && a.every((value) => b.includes(value));
  // goods ที่มี = [{ id, revision, name, sku, barcode, description, unit, minQuantity, tagIds, isActive }] · tags = [{ id, name }]
  // makeId() สร้าง uuid ของสินค้าใหม่ (ทดสอบส่งตัวสร้างเอง) · คืน { rows (พร้อมส่ง app_stk_save_goods), items (พรีวิวต่อแถว), counts, quantityColumns, error? }
  function mapGoodsSheet(sheetRows, existing, tags = [], { makeId = () => globalThis.crypto.randomUUID() } = {}) {
    const sheet = readSheet(sheetRows);
    if (!sheet) return { rows: [], items: [], counts: { new: 0, changed: 0, unchanged: 0, problem: 0 }, quantityColumns: [], error: "ไม่พบหัวตาราง ต้องมีคอลัมน์ ชื่อสินค้า (หรือ รหัสระบบ) เป็นอย่างน้อย" };
    const { columns } = sheet;
    const bySku = new Map();
    const byBarcode = new Map();
    const byId = new Map();
    for (const goods of existing) {
      byId.set(goods.id, goods);
      if (text(goods.sku)) bySku.set(text(goods.sku), [...(bySku.get(text(goods.sku)) ?? []), goods]);
      if (text(goods.barcode)) byBarcode.set(text(goods.barcode), [...(byBarcode.get(text(goods.barcode)) ?? []), goods]);
    }
    const tagByName = new Map(tags.map((tag) => [norm(tag.name), tag.id]));
    const cell = (row, key) => (columns[key] === undefined ? undefined : text(row[columns[key]]));
    const items = [];
    const rows = [];
    const claimed = new Map(); // goods id ที่ถูกแถวก่อนหน้าใช้แล้ว → เลขแถว
    const newKeys = new Map(); // SKU / บาร์โค้ดของสินค้าใหม่ที่ซ้ำกันในไฟล์
    for (let at = sheet.first; at < sheetRows.length; at += 1) {
      const row = sheetRows[at] ?? [];
      if (row.every((value) => !text(value))) continue;
      const line = at + 1;
      const input = Object.fromEntries(FIELD_KEYS.map((key) => [key, cell(row, key)]).filter(([, value]) => value !== undefined));
      const item = { line, name: input.name ?? "", status: "problem", reason: "", warnings: [], changes: [] };
      items.push(item);
      let minQuantity;
      if (input.minQuantity !== undefined && input.minQuantity !== "") {
        minQuantity = Number(input.minQuantity.replaceAll(",", ""));
        if (!Number.isFinite(minQuantity) || minQuantity < 0) { item.reason = "ขั้นต่ำต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป"; continue; }
      } else if (input.minQuantity === "") minQuantity = 0;
      // จับคู่: รหัสระบบ → SKU ที่เป็นของสินค้าเดียว → บาร์โค้ดที่เป็นของสินค้าเดียว → ใหม่
      let match = null;
      const idText = cell(row, "id");
      if (idText) {
        if (!UUID.test(idText) || !byId.has(idText.toLowerCase())) { item.reason = "ไม่พบรหัสระบบนี้ในสินค้า"; continue; }
        match = byId.get(idText.toLowerCase());
      } else {
        const skuHits = input.sku ? bySku.get(input.sku) ?? [] : [];
        const barHits = input.barcode ? byBarcode.get(input.barcode) ?? [] : [];
        if (skuHits.length > 1 || barHits.length > 1) { item.reason = `SKU หรือบาร์โค้ดนี้ตรงกับสินค้า ${Math.max(skuHits.length, barHits.length)} รายการ แยกไม่ได้`; continue; }
        if (skuHits.length === 1 && barHits.length === 1 && skuHits[0].id !== barHits[0].id) { item.reason = "SKU กับบาร์โค้ดตรงกับสินค้าคนละรายการ"; continue; }
        match = skuHits[0] ?? barHits[0] ?? null;
      }
      const tagIds = [];
      if (input.tags) {
        for (const name of input.tags.split(/[,;|/、]+/).map((part) => part.trim()).filter(Boolean)) {
          const id = tagByName.get(norm(name));
          if (id) { if (!tagIds.includes(id)) tagIds.push(id); } else item.warnings.push(`ไม่พบแท็ก "${name}" (ข้าม)`);
        }
      }
      if (match) {
        if (claimed.has(match.id)) { item.reason = `สินค้านี้ซ้ำกับแถว ${claimed.get(match.id)} ในไฟล์เดียวกัน`; continue; }
        claimed.set(match.id, line);
        item.name = input.name || match.name;
        if (input.name === "") { item.reason = "ชื่อสินค้าว่างไม่ได้"; continue; }
        const patch = {};
        const want = { name: input.name, sku: input.sku, barcode: input.barcode, description: input.description, unit: input.unit, minQuantity };
        for (const [key, value] of Object.entries(want)) {
          if (value === undefined) continue;
          const old = key === "minQuantity" ? Number(match.minQuantity ?? 0) : text(match[key]);
          if (old !== value) patch[key] = value;
        }
        if (input.tags !== undefined && !sameSet(tagIds, match.tagIds ?? [])) patch.tagIds = tagIds;
        item.status = Object.keys(patch).length ? "changed" : "unchanged";
        item.changes = Object.keys(patch);
        if (item.status === "changed") rows.push({ id: match.id, revision: match.revision, ...patch });
      } else {
        if (!input.name) { item.reason = "สินค้าใหม่ต้องมีชื่อสินค้า"; continue; }
        if (!input.unit) { item.reason = "สินค้าใหม่ต้องมีหน่วย"; continue; }
        const keys = [input.sku ? `sku:${input.sku}` : "", input.barcode ? `barcode:${input.barcode}` : ""].filter(Boolean);
        const repeated = keys.find((key) => newKeys.has(key));
        if (repeated) { item.reason = `${repeated.startsWith("sku") ? "SKU" : "บาร์โค้ด"} ซ้ำกับแถว ${newKeys.get(repeated)} ในไฟล์เดียวกัน`; continue; }
        for (const key of keys) newKeys.set(key, line);
        item.status = "new";
        rows.push({ id: makeId(), revision: null, name: input.name, sku: input.sku ?? "", barcode: input.barcode ?? "", description: input.description ?? "", unit: input.unit, minQuantity: minQuantity ?? 0, isActive: true, tagIds });
      }
    }
    const counts = { new: 0, changed: 0, unchanged: 0, problem: 0 };
    items.forEach((item) => { counts[item.status] += 1; });
    return { rows, items, counts, quantityColumns: sheet.quantityColumns };
  }

  const api = { md5Hex, uuidOf, importedId, goodsIdOf, colorHex, DOC_TYPES, REQUIRED_TABLES, backupDateOf, mapStodo, buildPayload, summaryOf, readSheet, mapGoodsSheet };
  if (isNode) module.exports = api;
  else root.MNP_STOCK_IMPORT = api;
})(typeof window !== "undefined" ? window : globalThis);
