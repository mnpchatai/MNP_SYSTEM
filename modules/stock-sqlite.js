// สต็อกสินค้า (โหมดทดสอบ) — ตัวอ่านไฟล์ SQLite แบบอ่านอย่างเดียว ไม่ใช้ไลบรารี (ไฟล์สำรอง .bp2 ของ StoDo เป็น SQLite ธรรมดา)
// อ่านเฉพาะส่วนที่ต้องใช้: หัวไฟล์ · sqlite_master · เดินต้นไม้ b-tree ของตาราง (หน้าใน หน้าใบ หน้า overflow) · varint · serial type ทุกชนิด · INTEGER PRIMARY KEY = rowid
// ชื่อคอลัมน์มาจากข้อความ CREATE TABLE · คอลัมน์ที่เพิ่มด้วย ALTER TABLE (แถวเก่าสั้นกว่า) ได้ค่า DEFAULT ของคอลัมน์หรือ null
// ปฏิเสธด้วยข้อความไทย: ไม่ใช่ SQLite · โหมด WAL ที่ข้อมูลอาจไม่อยู่ในไฟล์ · ไฟล์ขาด · ใหญ่เกิน 64 MB · รูปแบบที่ไม่รองรับ
// ทำงานได้ทั้งในเบราว์เซอร์ (window.MNP_STOCK_SQLITE) และ node (require) · ข้อมูลที่อ่านอยู่ในหน่วยความจำของหน้าเท่านั้น
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports;
  const MAX_BYTES = 64 * 1024 * 1024;
  const MAGIC = "SQLite format 3\0";
  const MAX_DEPTH = 40;

  class SqliteError extends Error {
    constructor(code, message) {
      super(message);
      this.name = "SqliteError";
      this.code = code;
    }
  }
  const fail = (code, message) => { throw new SqliteError(code, message); };
  const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

  // ---------- ข้อความ CREATE TABLE → คอลัมน์ ----------
  // แยกด้วยจุลภาคระดับนอกสุด (ไม่นับในวงเล็บและเครื่องหมายคำพูด)
  function splitTop(text) {
    const parts = [];
    let depth = 0;
    let quote = "";
    let start = 0;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (quote) { if (ch === quote) quote = ""; continue; }
      if (ch === "'" || ch === '"' || ch === "`") quote = ch;
      else if (ch === "[") quote = "]";
      else if (ch === "(") depth += 1;
      else if (ch === ")") depth -= 1;
      else if (ch === "," && depth === 0) { parts.push(text.slice(start, i)); start = i + 1; }
    }
    parts.push(text.slice(start));
    return parts.map((part) => part.trim()).filter(Boolean);
  }
  function unquote(name) {
    const text = name.trim();
    const open = text[0];
    if ("\"'`".includes(open) && text.endsWith(open)) return text.slice(1, -1).replaceAll(open + open, open);
    if (open === "[" && text.endsWith("]")) return text.slice(1, -1);
    return text;
  }
  function parseDefault(definition) {
    const match = /\bDEFAULT\s+(?:'((?:[^']|'')*)'|"((?:[^"]|"")*)"|([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(NULL)\b)/i.exec(definition);
    if (!match) return null;
    if (match[1] !== undefined) return match[1].replaceAll("''", "'");
    if (match[2] !== undefined) return match[2].replaceAll('""', '"');
    if (match[3] !== undefined) return Number(match[3]);
    return null;
  }
  function parseColumns(sql) {
    const open = sql.indexOf("(");
    const close = sql.lastIndexOf(")");
    if (open < 0 || close < open) fail("UNSUPPORTED", "อ่านโครงสร้างตารางในไฟล์ไม่ได้");
    const columns = [];
    for (const part of splitTop(sql.slice(open + 1, close))) {
      if (/^(PRIMARY|UNIQUE|CHECK|FOREIGN|CONSTRAINT)\b/i.test(part)) continue;
      const nameMatch = /^("(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]|'(?:[^']|'')*'|[^\s]+)\s*(.*)$/s.exec(part);
      if (!nameMatch) continue;
      const rest = nameMatch[2];
      columns.push({
        name: unquote(nameMatch[1]),
        // INTEGER PRIMARY KEY (ชนิดต้องเป็น INTEGER ตรงตัว) = ชื่ออื่นของ rowid: ในแถวเก็บเป็น NULL
        rowid: /^INTEGER\b/i.test(rest) && /\bPRIMARY\s+KEY\b/i.test(rest),
        default: parseDefault(rest),
      });
    }
    return columns;
  }

  // ---------- ตัวอ่านไฟล์ ----------
  function openDatabase(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (bytes.length > MAX_BYTES) fail("TOO_LARGE", `ไฟล์ใหญ่ ${mb(bytes.length)} เกิน ${mb(MAX_BYTES)} ที่อ่านในเบราว์เซอร์ได้`);
    if (bytes.length < 100 || String.fromCharCode(...bytes.subarray(0, 16)) !== MAGIC) fail("NOT_SQLITE", "ไฟล์นี้ไม่ใช่ไฟล์สำรองของ StoDo (ไม่ใช่ไฟล์ SQLite)");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const rawPageSize = view.getUint16(16);
    const pageSize = rawPageSize === 1 ? 65536 : rawPageSize;
    if (pageSize < 512 || pageSize > 65536 || (pageSize & (pageSize - 1)) !== 0) fail("CORRUPT", "ไฟล์เสียหาย (ขนาดหน้าข้อมูลไม่ถูกต้อง)");
    const usable = pageSize - bytes[20];
    // ขนาดฐานข้อมูลในหัวไฟล์เชื่อได้เมื่อตัวนับการเปลี่ยนแปลง (24) ตรงกับ version-valid-for (92)
    const headerValid = view.getUint32(24) === view.getUint32(92) && view.getUint32(28) > 0;
    const walMode = bytes[18] === 2 || bytes[19] === 2;
    if (walMode && !headerValid) fail("WAL", "ไฟล์นี้เป็นฐานข้อมูลโหมด WAL ที่ข้อมูลล่าสุดอาจยังอยู่ในไฟล์ -wal ซึ่งไม่ได้รวมมา ให้สำรองข้อมูลใหม่จาก StoDo แล้วเลือกไฟล์ใหม่");
    // encoding 0 = ฐานข้อมูลที่ยังไม่เคยเขียนข้อมูล (ในโหมด WAL ข้อมูลทั้งหมดอยู่ในไฟล์ -wal) · อย่างอื่นนอกจาก UTF-8 / UTF-16LE อ่านไม่ได้
    if (view.getUint32(56) === 0 && walMode) fail("WAL", "ไฟล์นี้เป็นฐานข้อมูลโหมด WAL ที่ข้อมูลยังอยู่ในไฟล์ -wal ซึ่งไม่ได้รวมมา ให้สำรองข้อมูลใหม่จาก StoDo แล้วเลือกไฟล์ใหม่");
    const encoding = view.getUint32(56) || 1;
    if (![1, 2].includes(encoding)) fail("UNSUPPORTED", "ไฟล์นี้ใช้รหัสตัวอักษรที่ระบบอ่านไม่ได้ (รองรับ UTF-8 และ UTF-16)");
    const decoder = new TextDecoder(encoding === 2 ? "utf-16le" : "utf-8");
    const pageCount = headerValid ? view.getUint32(28) : Math.floor(bytes.length / pageSize);
    if (bytes.length < pageCount * pageSize || bytes.length % pageSize !== 0 || pageCount < 1) fail("TRUNCATED", "ไฟล์ไม่ครบ (ถูกตัดหรือคัดลอกไม่เสร็จ) ให้สำรองข้อมูลใหม่แล้วเลือกไฟล์อีกครั้ง");

    const pageStart = (page) => {
      if (!Number.isInteger(page) || page < 1 || page > pageCount) fail("TRUNCATED", "ไฟล์ไม่ครบ (อ้างหน้าข้อมูลที่ไม่มีในไฟล์)");
      return (page - 1) * pageSize;
    };
    const varint = (at) => {
      let value = 0n;
      for (let i = 0; i < 9; i += 1) {
        if (at + i >= bytes.length) fail("CORRUPT", "ไฟล์เสียหาย (อ่านเลขไม่จบ)");
        const byte = bytes[at + i];
        if (i === 8) return { value: (value << 8n) | BigInt(byte), size: 9 };
        value = (value << 7n) | BigInt(byte & 0x7f);
        if (!(byte & 0x80)) return { value, size: i + 1 };
      }
      return { value, size: 9 };
    };
    const small = (big) => {
      if (big > BigInt(Number.MAX_SAFE_INTEGER) || big < 0n) fail("CORRUPT", "ไฟล์เสียหาย (ขนาดข้อมูลผิดปกติ)");
      return Number(big);
    };
    const intOf = (big) => (big >= BigInt(Number.MIN_SAFE_INTEGER) && big <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(big) : big);

    // ประกอบ payload ของหนึ่งเซลล์ (ส่วนในหน้า + หน้า overflow ต่อกัน)
    function payloadOf(cellStart, payloadSize, isIndex) {
      const maxLocal = isIndex ? ((usable - 12) * 64 / 255 | 0) - 23 : usable - 35;
      const minLocal = ((usable - 12) * 32 / 255 | 0) - 23;
      let local = payloadSize;
      if (payloadSize > maxLocal) {
        const candidate = minLocal + ((payloadSize - minLocal) % (usable - 4));
        local = candidate <= maxLocal ? candidate : minLocal;
      }
      if (cellStart + local + (local < payloadSize ? 4 : 0) > bytes.length) fail("TRUNCATED", "ไฟล์ไม่ครบ (เซลล์ข้อมูลเกินท้ายไฟล์)");
      if (local === payloadSize) return bytes.subarray(cellStart, cellStart + local);
      const out = new Uint8Array(payloadSize);
      out.set(bytes.subarray(cellStart, cellStart + local));
      let filled = local;
      let next = view.getUint32(cellStart + local);
      const seen = new Set();
      while (filled < payloadSize) {
        if (!next || seen.has(next)) fail("CORRUPT", "ไฟล์เสียหาย (สายหน้า overflow ไม่ถูกต้อง)");
        seen.add(next);
        const start = pageStart(next);
        const take = Math.min(usable - 4, payloadSize - filled);
        out.set(bytes.subarray(start + 4, start + 4 + take), filled);
        filled += take;
        next = view.getUint32(start);
      }
      return out;
    }

    // แถวหนึ่ง (record) → ค่าต่อคอลัมน์
    function decodeRecord(payload) {
      const pv = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
      const varintIn = (at) => {
        let value = 0n;
        for (let i = 0; i < 9; i += 1) {
          if (at + i >= payload.length) fail("CORRUPT", "ไฟล์เสียหาย (หัวแถวไม่ครบ)");
          const byte = payload[at + i];
          if (i === 8) return { value: (value << 8n) | BigInt(byte), size: 9 };
          value = (value << 7n) | BigInt(byte & 0x7f);
          if (!(byte & 0x80)) return { value, size: i + 1 };
        }
        return { value, size: 9 };
      };
      const header = varintIn(0);
      const headerSize = small(header.value);
      if (headerSize > payload.length) fail("CORRUPT", "ไฟล์เสียหาย (หัวแถวยาวเกินแถว)");
      const types = [];
      for (let at = header.size; at < headerSize;) {
        const t = varintIn(at);
        types.push(small(t.value));
        at += t.size;
      }
      let at = headerSize;
      const need = (length) => { if (at + length > payload.length) fail("CORRUPT", "ไฟล์เสียหาย (ข้อมูลแถวไม่ครบ)"); };
      return types.map((type) => {
        if (type === 0) return null;
        if (type === 8) return 0;
        if (type === 9) return 1;
        if (type >= 1 && type <= 6) {
          const length = [0, 1, 2, 3, 4, 6, 8][type];
          need(length);
          let value;
          if (type === 1) value = pv.getInt8(at);
          else if (type === 2) value = pv.getInt16(at);
          else if (type === 3) value = (pv.getInt8(at) * 65536) + pv.getUint16(at + 1);
          else if (type === 4) value = pv.getInt32(at);
          else if (type === 5) value = (pv.getInt16(at) * 4294967296) + pv.getUint32(at + 2);
          else value = intOf(pv.getBigInt64(at));
          at += length;
          return value;
        }
        if (type === 7) { need(8); const value = pv.getFloat64(at); at += 8; return value; }
        if (type === 10 || type === 11) fail("CORRUPT", "ไฟล์เสียหาย (ชนิดข้อมูลที่สงวนไว้)");
        const length = type % 2 === 0 ? (type - 12) / 2 : (type - 13) / 2;
        need(length);
        const slice = payload.subarray(at, at + length);
        at += length;
        return type % 2 === 0 ? slice.slice() : decoder.decode(slice);
      });
    }

    // เดินต้นไม้ b-tree ของตาราง (ซ้ายไปขวา) ส่งแถวเรียงตาม rowid: [rowid, record[]]
    function walkTable(rootPage, visit) {
      const seen = new Set();
      const walk = (page, depth) => {
        if (depth > MAX_DEPTH || seen.has(page)) fail("CORRUPT", "ไฟล์เสียหาย (โครงสร้างต้นไม้ข้อมูลวนซ้ำ)");
        seen.add(page);
        const start = pageStart(page);
        const base = page === 1 ? start + 100 : start;
        const kind = bytes[base];
        const cells = view.getUint16(base + 3);
        if (kind === 0x0d) {
          for (let i = 0; i < cells; i += 1) {
            const cell = start + view.getUint16(base + 8 + i * 2);
            const size = varint(cell);
            const rowid = varint(cell + size.size);
            const payload = payloadOf(cell + size.size + rowid.size, small(size.value), false);
            visit(intOf(BigInt.asIntN(64, rowid.value)), decodeRecord(payload));
          }
        } else if (kind === 0x05) {
          for (let i = 0; i < cells; i += 1) {
            const cell = start + view.getUint16(base + 12 + i * 2);
            walk(view.getUint32(cell), depth + 1);
          }
          walk(view.getUint32(base + 8), depth + 1);
        } else fail("UNSUPPORTED", "พบโครงสร้างข้อมูลที่ระบบอ่านไม่ได้ (ไม่ใช่ตารางธรรมดา)");
      };
      walk(rootPage, 0);
    }

    // sqlite_master อยู่ที่หน้า 1: [type, name, tbl_name, rootpage, sql]
    const tables = new Map();
    walkTable(1, (rowid, record) => {
      const [type, name, , rootPage, sql] = record;
      if (type !== "table" || typeof sql !== "string" || !rootPage || /^\s*CREATE\s+VIRTUAL/i.test(sql)) return;
      if (/\bWITHOUT\s+ROWID\b/i.test(sql)) return;
      tables.set(name, { name, rootPage, columns: parseColumns(sql) });
    });

    const info = (name) => tables.get(name) ?? fail("NO_TABLE", `ไม่พบตาราง ${name} ในไฟล์ (ไม่ใช่ไฟล์สำรองของ StoDo)`);
    return {
      pageSize, encoding: encoding === 2 ? "utf-16le" : "utf-8", pageCount, walMode,
      tableNames: () => [...tables.keys()],
      hasTable: (name) => tables.has(name),
      columns: (name) => info(name).columns.map((column) => column.name),
      // แถวทั้งหมดของตาราง เป็นออบเจ็กต์ { ชื่อคอลัมน์: ค่า } · แถวที่สั้นกว่าจำนวนคอลัมน์ (เพิ่มด้วย ALTER TABLE) ได้ค่า DEFAULT หรือ null
      rows(name) {
        const table = info(name);
        const out = [];
        walkTable(table.rootPage, (rowid, record) => {
          const row = {};
          table.columns.forEach((column, index) => {
            if (column.rowid) row[column.name] = rowid;
            else row[column.name] = index < record.length ? record[index] : column.default;
          });
          out.push(row);
        });
        return out;
      },
    };
  }

  // ทุกตาราง { ชื่อตาราง: แถว[] } ในครั้งเดียว (ตัวผูกของ harness ฝั่ง node ใช้แบบเรียกตรง)
  function readTables(input) {
    const db = openDatabase(input);
    return Object.fromEntries(db.tableNames().map((name) => [name, db.rows(name)]));
  }

  const api = { MAX_BYTES, SqliteError, openDatabase, readTables, parseColumns };
  if (isNode) module.exports = api;
  else root.MNP_STOCK_SQLITE = api;
})(typeof window !== "undefined" ? window : globalThis);
