// ตัวเตรียมรูปแนบให้แนบจากโทรศัพท์ได้ทุกรุ่น — Pilot Web และ Next.js ใช้ไฟล์นี้ไฟล์เดียวกัน
//
// ปัญหาเดิม: ฟอร์มรับรูปแค่ JPEG/PNG/WebP และไม่เกิน 10 MB แต่รูปจากโทรศัพท์จริงมักไม่เข้าเกณฑ์
// - iPhone เก็บรูปเป็น HEIC/HEIF (ถ้าเลือกจากแอป Files หรือใช้เบราว์เซอร์อื่นบนคอมพิวเตอร์)
// - เบราว์เซอร์/ตัวเลือกไฟล์บางตัวส่งชนิดไฟล์ว่าง หรือไฟล์ไม่มีนามสกุล (เช่นรูปที่เซฟจาก LINE)
// - กล้องความละเอียดสูงให้ไฟล์เกิน 10 MB ได้ง่าย
//
// วิธีแก้: แปลงในเบราว์เซอร์ตอนผู้ใช้เลือกไฟล์ ให้ได้ JPEG ที่ระบบรับอยู่แล้ว ฝั่ง server และ bucket
// ยังตรวจชนิด/ขนาดเข้มเท่าเดิมทุกอย่าง (ไม่เชื่อสิ่งที่เบราว์เซอร์ส่งมา) จึงไม่ต้องแก้ฐานข้อมูล
//
// หลักการ:
// - ตัดสินชนิดจาก "เนื้อไฟล์" (magic bytes) ก่อน แล้วค่อยดู MIME และนามสกุล ไม่งั้นไฟล์ที่ชนิดว่างจะแปลงไม่ได้
// - JPEG/PNG/WebP ที่ไม่ใหญ่เกิน COMPRESS_BYTES ส่งต่อตามเดิม (ไม่บีบซ้ำ ภาพหน้าจอจะได้ไม่เบลอ)
// - JPEG/PNG/WebP ที่ใหญ่กว่า COMPRESS_BYTES แต่ไม่เกิน SAFE_BYTES ลองบีบเป็น JPEG ด้านยาวไม่เกิน MAX_EDGE
//   ถ้าบีบไม่ได้หรือได้ไฟล์ไม่เล็กลง ใช้ไฟล์เดิม (ไฟล์เดิมระบบรับได้อยู่แล้ว)
//   เหตุผล: รูปจากกล้องโทรศัพท์ 2–4 MB ถูกเปิดดูซ้ำหลายรอบ เป็นต้นเหตุหลักของ Egress ใน Supabase
// - ภาพชนิดอื่น (HEIC, AVIF, GIF, BMP, TIFF) และภาพที่ใหญ่เกิน SAFE_BYTES ต้องแปลงเป็น JPEG ด้านยาวไม่เกิน MAX_EDGE
// - HEIC: ลองให้เบราว์เซอร์ถอดรหัสเองก่อน (Safari ทำได้) ถ้าไม่ได้ค่อยโหลด libheif-js มาถอดรหัสแทน
//   ใช้ build แบบ JavaScript ล้วน (ไม่มี eval/WebAssembly/worker) จึงใช้ได้ภายใต้ CSP เดิมของ index.html โดยไม่ต้องผ่อน
// - ไฟล์ที่ไม่ใช่ภาพ (PDF, DOCX ฯลฯ) ผ่านไปตามเดิม ให้การตรวจชนิดเดิมของแต่ละหน้าจัดการต่อ
//
// SAFE_BYTES (ขีดย่อรูป) ตั้งที่ 4 MB ไม่ใช่เพดานไฟล์ 20 MB เพราะ Next.js บน Vercel รับ body ของ Server Action ได้ราว 4.5 MB
//
// แนบได้หลายไฟล์พร้อมกัน: ช่องที่มี `multiple` เตรียมทุกไฟล์ทีละไฟล์ (ทีละไฟล์เพื่อไม่ให้เบราว์เซอร์มือถือถอดรหัสหลายรูปพร้อมกันจนหน่วยความจำหมด)
// แล้วตรวจจำนวน (MAX_BATCH_FILES) และ "ขนาดรวมหลังเตรียมแล้ว" (MAX_BATCH_BYTES = 20 MB) ซึ่งเป็นขนาดที่อัปโหลดจริง
// ขีดจำกัดรวมนี้เป็นการตรวจฝั่งเบราว์เซอร์ ส่วนขีดจำกัดจริงต่อไฟล์ (MAX_FILE_BYTES = 20 MB, ชนิดไฟล์) บังคับที่
// check constraint ของตาราง, bucket, RPC และ server action — ตัวเลขนี้ต้องตรงกับ migration 20261003000000 ทุกครั้งที่เปลี่ยน
// MAX_FILE_BYTES เท่ากับ MAX_BATCH_BYTES โดยตั้งใจ: ไฟล์เดียวใช้เพดาน 20 MB เต็มได้ (ภาพถูกบีบให้ไม่เกิน SAFE_BYTES อยู่แล้ว)
//
// Pilot Web: โหลดไฟล์นี้ก่อน app.js (ดู index.html) แล้ว app.js เรียก bindFileInputs() หนเดียว
// ช่องไฟล์ที่ไม่ใช่ไฟล์แนบ (เช่น ไฟล์ข้อมูล .ini ของ MDR ที่เลือกทั้งโฟลเดอร์ได้หลายสิบไฟล์) ใส่ data-attachment-skip บน <input type="file">
// bindFileInputs จะไม่แตะช่องนั้นเลย (ไม่แปลงรูป ไม่ตรวจจำนวน/ขนาดรวม ไม่ล้างช่อง ไม่แสดงสถานะ/ตัวอย่าง) หน้าของช่องนั้นจัดการไฟล์เอง
// Next.js: คอมโพเนนต์ src/components/attachment-input.tsx เรียก normalizeAttachment() โดยส่งตัวโหลด
// libheif-js ของตัวเองเข้ามา — ไลบรารีนี้คัดลอกไว้ที่ vendor/libheif/ สำหรับ Pilot (ดู README ในโฟลเดอร์นั้น)
(function defineAttachmentImage(root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.MNP_ATTACHMENT_IMAGE = api;
})(typeof self !== "undefined" ? self : globalThis, function attachmentImageFactory(root) {
  const SAFE_BYTES = 4 * 1024 * 1024;
  const COMPRESS_BYTES = 1024 * 1024;
  const MAX_FILE_BYTES = 20 * 1024 * 1024;
  const MAX_BATCH_FILES = 10;
  const MAX_BATCH_BYTES = MAX_FILE_BYTES;
  const MAX_EDGE = 1920;
  const HEIC_TIMEOUT_MS = 60000; // โหลดไลบรารี/ถอดรหัสบนเครื่องช้าอาจใช้เวลาหลายวินาที ตั้งไว้เผื่อ
  // ภาพย่อที่อัปโหลดคู่กับไฟล์จริง (รูป และหน้าแรกของ PDF) เก็บที่ <storage_path>.thumb.jpg ในโฟลเดอร์เดียวกัน
  // แกลเลอรีโหลดภาพย่อนี้แทนไฟล์เต็ม (ไฟล์เต็มโหลดเฉพาะตอนกดเปิด/ดาวน์โหลด) ลด Storage Egress ของ Supabase
  // อยู่โฟลเดอร์เดียวกับไฟล์จริง จึงใช้นโยบาย RLS ของ bucket เดิมได้ทันที ไม่ต้องแก้ฐานข้อมูล
  // ไฟล์เก่าที่ไม่มีภาพย่อ แกลเลอรีกลับไปใช้ไฟล์จริงเหมือนเดิม
  const THUMBNAIL_SUFFIX = ".thumb.jpg";
  const THUMBNAIL_EDGE = 360;
  const MAX_THUMBNAIL_BYTES = 200 * 1024; // ตรงกับที่ uploadAttachmentAction (Next.js) ตรวจ
  const CANONICAL_TYPES = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
  const CANONICAL_EXTENSIONS = { jpeg: "jpg", png: "png", webp: "webp" };
  const KIND_BY_MIME = {
    "image/jpeg": "jpeg", "image/jpg": "jpeg", "image/pjpeg": "jpeg",
    "image/png": "png", "image/x-png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/bmp": "bmp", "image/x-ms-bmp": "bmp",
    "image/heic": "heic", "image/heif": "heic", "image/heic-sequence": "heic", "image/heif-sequence": "heic",
    "image/avif": "avif",
    "image/tiff": "tiff",
  };
  const KIND_BY_EXTENSION = {
    jpg: "jpeg", jpeg: "jpeg", jpe: "jpeg", jfif: "jpeg",
    png: "png", webp: "webp", gif: "gif", bmp: "bmp",
    heic: "heic", heif: "heic", hif: "heic", avif: "avif", tif: "tiff", tiff: "tiff",
  };
  const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1"]);
  const AVIF_BRANDS = new Set(["avif", "avis"]);
  const MESSAGES = {
    preparing: "กำลังเตรียมรูป กรุณารอสักครู่",
    convertFailed: "แปลงรูปไม่สำเร็จ กรุณาบันทึกหรือถ่ายรูปเป็น JPG แล้วแนบใหม่",
    tooLarge: "รูปมีขนาดใหญ่เกินไป กรุณาลดขนาดรูปแล้วแนบใหม่",
    tooManyFiles: `แนบได้ครั้งละไม่เกิน ${MAX_BATCH_FILES} ไฟล์ กรุณาเลือกใหม่`,
    batchTooLarge: `ขนาดไฟล์รวมกันเกิน ${MAX_BATCH_BYTES / 1048576} MB กรุณาลดจำนวนไฟล์แล้วเลือกใหม่`,
    fileTooLarge: `ไฟล์มีขนาดเกิน ${MAX_FILE_BYTES / 1048576} MB กรุณาลดขนาดไฟล์แล้วเลือกใหม่`, // ใช้เฉพาะช่องที่จำกัดต่อไฟล์ (perFile)
  };
  // ข้อความใต้ช่องแนบไฟล์ทุกหน้า
  const HINT = `แนบได้หลายไฟล์พร้อมกัน (ไม่เกิน ${MAX_BATCH_FILES} ไฟล์ ขนาดรวมไม่เกิน ${MAX_BATCH_BYTES / 1048576} MB) · ` +
    "รูปจากโทรศัพท์ทุกรุ่น (JPG, PNG, HEIC, WebP) ระบบแปลงให้อัตโนมัติ · PDF, TXT, DOCX, XLSX";
  // ใต้ช่องแสดงข้อความสั้นนี้แบบเดียวทุกหน้า ข้อความเต็ม (HINT) อยู่ใน title ของปุ่ม "ถ่ายรูป / เลือกไฟล์"
  const HINT_SHORT = `ไม่เกิน ${MAX_BATCH_FILES} ไฟล์ รวม ${MAX_BATCH_BYTES / 1048576} MB · รูปจากโทรศัพท์ใช้ได้ทุกแบบ`;

  // ---- ฟังก์ชันล้วน (ไม่แตะเบราว์เซอร์ ทดสอบได้ใน Node: scripts/tests/attachment-image.test.mjs) ----

  function thumbnailPath(storagePath) {
    return `${storagePath}${THUMBNAIL_SUFFIX}`;
  }

  // แปลง data URL (base64) เป็น Blob เอง ไม่ใช้ fetch(dataUrl) เพราะ CSP connect-src ของ Pilot ไม่อนุญาต data:
  function dataUrlToBlob(dataUrl) {
    const match = /^data:([^;,]+);base64,(.*)$/.exec(String(dataUrl ?? ""));
    if (!match) return null;
    const binary = atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return new Blob([bytes], { type: match[1] });
  }

  function ascii(bytes, start, end) {
    let text = "";
    for (let index = start; index < end && index < bytes.length; index += 1) text += String.fromCharCode(bytes[index]);
    return text;
  }

  // ดูชนิดภาพจาก magic bytes ของไฟล์ ต้องส่งอย่างน้อย 64 ไบต์แรกมา คืน null ถ้าไม่ใช่ภาพที่รู้จัก
  function sniffImageType(bytes) {
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
    if (ascii(bytes, 1, 4) === "PNG" && bytes[0] === 0x89) return "png";
    if (ascii(bytes, 0, 4) === "GIF8") return "gif";
    if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return "webp";
    if (ascii(bytes, 0, 2) === "BM") return "bmp";
    if ((ascii(bytes, 0, 2) === "II" && bytes[2] === 0x2a && bytes[3] === 0) ||
        (ascii(bytes, 0, 2) === "MM" && bytes[2] === 0 && bytes[3] === 0x2a)) return "tiff";
    if (ascii(bytes, 4, 8) === "ftyp") {
      // กล่อง ftyp: major brand ที่ไบต์ 8-11 ตามด้วย compatible brands ทีละ 4 ไบต์ไปจนจบกล่อง
      // AVIF บางไฟล์ใช้ major brand เป็น mif1 เหมือน HEIC จึงต้องไล่ดู compatible brands ด้วย
      const boxEnd = Math.min(bytes.length, ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0);
      const brands = [ascii(bytes, 8, 12)];
      for (let offset = 16; offset + 4 <= boxEnd; offset += 4) brands.push(ascii(bytes, offset, offset + 4));
      if (brands.some((brand) => AVIF_BRANDS.has(brand))) return "avif";
      if (brands.some((brand) => HEIC_BRANDS.has(brand))) return "heic";
    }
    return null;
  }

  function extensionOf(name) {
    const match = /\.([A-Za-z0-9]+)$/.exec(String(name ?? ""));
    return match ? match[1].toLowerCase() : "";
  }

  // เนื้อไฟล์ก่อน แล้ว MIME แล้วนามสกุล คืน null = ไม่ใช่ภาพที่รู้จัก (ปล่อยผ่านให้การตรวจเดิมจัดการ)
  function detectImageKind(file, headBytes) {
    const sniffed = headBytes ? sniffImageType(headBytes) : null;
    if (sniffed) return sniffed;
    const mime = String(file?.type ?? "").toLowerCase();
    if (KIND_BY_MIME[mime]) return KIND_BY_MIME[mime];
    return KIND_BY_EXTENSION[extensionOf(file?.name)] ?? null;
  }

  // skip = ไม่ใช่ภาพ, keep = ใช้ไฟล์เดิม, retype = เนื้อไฟล์ถูกแต่ชนิด/นามสกุลผิด, convert = ต้องแปลงเป็น JPEG
  // compress = ลองบีบเป็น JPEG ถ้าไม่สำเร็จหรือไม่เล็กลงให้ใช้ไฟล์เดิม (แก้ชนิดให้ถูกเหมือน retype)
  function planAction(kind, size, mimeType) {
    if (!kind) return "skip";
    if (!CANONICAL_TYPES[kind]) return "convert";
    if (size > SAFE_BYTES) return "convert";
    if (size > COMPRESS_BYTES) return "compress";
    return String(mimeType ?? "") === CANONICAL_TYPES[kind] ? "keep" : "retype";
  }

  function fitWithin(width, height, maxEdge) {
    const scale = Math.min(1, maxEdge / Math.max(width, height));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
  }

  function baseName(name) {
    const base = String(name ?? "").replace(/^.*[\\/]/, "").replace(/\.[A-Za-z0-9]+$/, "").trim();
    return base || "photo";
  }

  function jpegName(name) {
    return `${baseName(name)}.jpg`;
  }

  // ใช้เมื่อเนื้อไฟล์เป็นภาพถูกชนิดแต่ไม่มีนามสกุลที่ตรงกัน (เช่นรูปที่เซฟจาก LINE ไม่มีนามสกุล)
  function withExtension(name, kind) {
    const wanted = CANONICAL_EXTENSIONS[kind];
    const current = KIND_BY_EXTENSION[extensionOf(name)];
    return current === kind ? String(name) : `${baseName(name)}.${wanted}`;
  }

  // ตรวจจำนวนและขนาดรวมของไฟล์ชุดเดียวกัน (ส่งไฟล์ที่เตรียมแล้วมา เพราะเป็นขนาดที่ถูกอัปโหลดจริง) คืนข้อความ error หรือ null
  //
  // ทางเลือก (options.perFile = true): ใช้เพดาน "ต่อไฟล์" (MAX_FILE_BYTES) แทนเพดานรวม — สำหรับช่องที่ฐานข้อมูลบังคับต่อไฟล์ (เช่นใบสั่งงาน IT)
  // จำนวนไฟล์ยังจำกัดที่ MAX_BATCH_FILES · ถ้าไม่ส่งทางเลือก ทำงานเหมือนเดิมทุกอย่าง (โมดูลอื่นไม่เปลี่ยน)
  // ช่องไฟล์ในหน้าเว็บเลือกโหมดนี้ด้วย data-attachment-limit="per-file" (ดู ATTACHMENT_LIMIT_PER_FILE)
  function checkBatch(files, options = {}) {
    const list = Array.from(files ?? []);
    if (list.length > MAX_BATCH_FILES) return MESSAGES.tooManyFiles;
    if (options.perFile) {
      const oversize = list.find((file) => (file?.size ?? 0) > MAX_FILE_BYTES);
      return oversize ? `${oversize.name ? `${oversize.name}: ` : ""}${MESSAGES.fileTooLarge}` : null;
    }
    const total = list.reduce((sum, file) => sum + (file?.size ?? 0), 0);
    return total > MAX_BATCH_BYTES ? MESSAGES.batchTooLarge : null;
  }

  // ข้อความสรุปใต้ช่องแนบไฟล์หลายไฟล์: จำนวน ขนาดรวมเทียบเพดาน และจำนวนไฟล์ที่ระบบปรับให้
  // (โหมด perFile ไม่เทียบขนาดรวมกับเพดาน เพราะเพดานเป็นของแต่ละไฟล์)
  function describeBatch(prepared, originals, options = {}) {
    const total = prepared.reduce((sum, file) => sum + file.size, 0);
    const adjusted = prepared.filter((file, index) => file !== originals[index]).length;
    const sizeText = (total / 1048576).toFixed(1);
    const summary = options.perFile
      ? `เลือก ${prepared.length} ไฟล์ · รวม ${sizeText} MB`
      : `เลือก ${prepared.length} ไฟล์ · รวม ${sizeText} จาก ${MAX_BATCH_BYTES / 1048576} MB`;
    return adjusted ? `${summary} · เตรียมรูปให้ระบบรับได้แล้ว ${adjusted} ไฟล์` : summary;
  }

  // ช่องไฟล์ที่ต้องการเพดานต่อไฟล์ ใส่ data-attachment-limit="per-file" บน <input type="file"> (ไม่ใส่ = เพดานรวมเหมือนเดิม)
  const ATTACHMENT_LIMIT_PER_FILE = "per-file";
  function limitOptionsOf(input) {
    return { perFile: input?.dataset?.attachmentLimit === ATTACHMENT_LIMIT_PER_FILE };
  }

  // ---- แนบหลายครั้งแบบสะสม (ช่องที่ใส่ data-attachment-accumulate) ----
  // ปัญหาเดิม: ช่อง <input type="file" multiple> ของเบราว์เซอร์ "แทนที่" ชุดไฟล์ทุกครั้งที่เลือกใหม่ (เลือกรูปที่ 2 แล้วรูปที่ 1 หาย)
  // ช่องที่ใส่ data-attachment-accumulate จึงต่อไฟล์ใหม่ท้ายชุดเดิม ไม่ใส่ซ้ำ (ชื่อ+ขนาด+วันแก้ไขเดียวกัน) และไม่เกิน MAX_BATCH_FILES
  // ไม่ใส่ attribute นี้ = ทำงานเหมือนเดิมทุกอย่าง (หน้าของโมดูลอื่นไม่เปลี่ยน)
  const ATTACHMENT_ACCUMULATE_ATTRIBUTE = "data-attachment-accumulate";
  const FILES_CHANGED_EVENT = "mnp:files-changed"; // ชื่อเดียวกับที่ removeSelectedFile ยิง (ปุ่มอัปโหลดใน app.js ฟังชื่อนี้)

  // กุญแจระบุไฟล์ที่เลือกซ้ำ: ใช้ไฟล์ "ต้นฉบับ" ที่ผู้ใช้เลือก (ไฟล์ที่ระบบแปลงเป็น JPG แล้วชื่อ/ขนาดเปลี่ยน แต่กุญแจยังเป็นของต้นฉบับ)
  function fileKey(file) {
    return `${file?.name ?? ""}|${file?.size ?? 0}|${file?.lastModified ?? 0}`;
  }

  // รวมไฟล์ที่เลือกใหม่ (incoming) เข้ากับชุดเดิม (entries = [{ key, file }]) · คืนชุดใหม่ + รายการที่เพิ่ม + จำนวนซ้ำ + จำนวนที่เกินเพดานแล้วถูกตัด
  // ไม่แก้ entries เดิม (ผู้เรียกเอาชุดใหม่ไปใช้เอง) ไฟล์ที่ซ้ำกันเองภายในการเลือกครั้งเดียวก็นับเป็นซ้ำ
  function mergeSelection(entries, incoming, maxFiles = MAX_BATCH_FILES) {
    const keys = new Set(entries.map((entry) => entry.key));
    const next = entries.slice();
    const added = [];
    let duplicates = 0;
    let dropped = 0;
    for (const file of Array.from(incoming ?? [])) {
      const key = fileKey(file);
      if (keys.has(key)) { duplicates += 1; continue; }
      if (next.length >= maxFiles) { dropped += 1; continue; }
      keys.add(key);
      const entry = { key, file };
      next.push(entry);
      added.push(entry);
    }
    return { entries: next, added, duplicates, dropped };
  }

  // ข้อความสรุปของช่องแบบสะสม: "เลือก N/10 ไฟล์ · รวม X MB" (นับเทียบเพดานจำนวนไฟล์ให้ผู้ใช้เห็นว่าเหลือที่อีกเท่าไร)
  function describeAccumulated(files, options = {}) {
    const total = files.reduce((sum, file) => sum + (file?.size ?? 0), 0);
    const sizeText = (total / 1048576).toFixed(1);
    return options.perFile
      ? `เลือก ${files.length}/${MAX_BATCH_FILES} ไฟล์ · รวม ${sizeText} MB`
      : `เลือก ${files.length}/${MAX_BATCH_FILES} ไฟล์ · รวม ${sizeText} จาก ${MAX_BATCH_BYTES / 1048576} MB`;
  }

  // ---- ส่วนที่ต้องใช้เบราว์เซอร์ ----

  const ownScript = typeof document !== "undefined" ? document.currentScript : null;
  let heicDecoderPromise = null;

  // Pilot Web: libheif-js (build JavaScript ล้วน) คัดลอกไว้ที่ vendor/libheif/ เพราะ CSP กำหนดให้สคริปต์ต้อง same-origin
  // ใช้ ?v= ชุดเดียวกับไฟล์นี้เพื่อให้ cache ขาดตามกันทุกครั้งที่เลื่อนรุ่นใน index.html
  // สคริปต์ประกาศตัวแปร libheif เป็นฟังก์ชันสร้างอินสแตนซ์ (ใน Node ต้อง require(...)() เช่นกัน)
  function libheifInstance() {
    const exported = root.libheif;
    return typeof exported === "function" ? exported() : exported;
  }

  function loadVendoredHeicDecoder() {
    if (!heicDecoderPromise) {
      heicDecoderPromise = new Promise((resolve, reject) => {
        if (root.libheif) return resolve(libheifInstance());
        if (!ownScript || !ownScript.src) return reject(new Error("HEIC_DECODER_UNAVAILABLE"));
        const url = new URL("../vendor/libheif/libheif.js", ownScript.src);
        url.search = new URL(ownScript.src).search;
        const script = document.createElement("script");
        script.src = url.href;
        script.onload = () => (root.libheif ? resolve(libheifInstance()) : reject(new Error("HEIC_DECODER_UNAVAILABLE")));
        script.onerror = () => reject(new Error("HEIC_DECODER_UNAVAILABLE"));
        document.head.appendChild(script);
      }).catch((error) => {
        heicDecoderPromise = null; // โหลดไม่สำเร็จ (เช่นเน็ตหลุด) ให้ลองใหม่ได้ในครั้งหน้า
        throw error;
      });
    }
    return heicDecoderPromise;
  }

  // คืน { source, width, height, close } หรือ null ถ้าเบราว์เซอร์ถอดรหัสไฟล์นี้ไม่ได้
  async function decodeImage(blob) {
    if (typeof root.createImageBitmap === "function") {
      try {
        // ระบุให้หมุนตาม EXIF ชัดเจน: canvas ตัด EXIF ทิ้ง ถ้าเบราว์เซอร์รุ่นเก่าไม่หมุนให้ รูปที่บีบแล้วจะตะแคงถาวร
        const bitmap = await root.createImageBitmap(blob, { imageOrientation: "from-image" });
        return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
      } catch {
        // ถอดรหัสแบบ bitmap ไม่ได้ ลองผ่าน <img> ต่อ
      }
    }
    if (typeof document === "undefined") return null;
    const url = URL.createObjectURL(blob);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      return { source: image, width: image.naturalWidth, height: image.naturalHeight, close: () => URL.revokeObjectURL(url) };
    } catch {
      URL.revokeObjectURL(url);
      return null;
    }
  }

  function drawToJpeg(source, width, height, quality) {
    if (typeof document === "undefined") return Promise.resolve(null);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return Promise.resolve(null);
    // JPEG ไม่มีความโปร่งใส ถ้าไม่ลงพื้นขาวก่อน พื้นโปร่งใสของ PNG/GIF จะกลายเป็นสีดำ
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(source, 0, 0, width, height);
    return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  }

  // ภาพย่อ (data URL ของ JPEG) สำหรับแสดงตัวอย่างก่อนอัปโหลด คืน null ถ้าถอดรหัสไม่ได้
  // ทำทีละไฟล์ผ่านคิว: รูปจากโทรศัพท์ถอดรหัสแล้วกินหน่วยความจำหลายสิบ MB ต่อใบ ถอดหลายใบพร้อมกันเครื่องอาจค้าง
  let thumbnailQueue = Promise.resolve();

  async function buildThumbnail(file, maxEdge) {
    const image = await decodeImage(file);
    if (!image) return null;
    try {
      const { width, height } = fitWithin(image.width, image.height, maxEdge);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) return null;
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
      context.drawImage(image.source, 0, 0, width, height);
      return canvas.toDataURL("image/jpeg", 0.8);
    } finally {
      image.close();
    }
  }

  function createThumbnail(file, maxEdge = 360) {
    const job = thumbnailQueue.then(() => buildThumbnail(file, maxEdge));
    thumbnailQueue = job.catch(() => {});
    return job;
  }

  // ภาพย่อ JPEG (Blob) สำหรับอัปโหลดคู่กับไฟล์จริง: รูป = ย่อเหลือ THUMBNAIL_EDGE, PDF = หน้าแรกจาก options.renderPdf(file)
  // (คืน data URL — Pilot และ Next.js มีตัวเรนเดอร์ pdf.js ของตัวเอง) ไฟล์ชนิดอื่น สร้างไม่ได้ หรือใหญ่เกิน คืน null
  // ไม่โยน error: ภาพย่อเป็นของเสริม การแนบไฟล์ต้องสำเร็จได้แม้สร้างภาพย่อไม่ได้
  async function createUploadThumbnail(file, options = {}) {
    try {
      const type = String(file?.type ?? "").toLowerCase();
      const name = String(file?.name ?? "").toLowerCase();
      let dataUrl = null;
      if (type.startsWith("image/")) dataUrl = await createThumbnail(file, THUMBNAIL_EDGE);
      else if ((type === "application/pdf" || name.endsWith(".pdf")) && options.renderPdf) dataUrl = await options.renderPdf(file);
      const blob = dataUrl ? dataUrlToBlob(dataUrl) : null;
      return blob && blob.type === "image/jpeg" && blob.size > 0 && blob.size <= MAX_THUMBNAIL_BYTES ? blob : null;
    } catch {
      return null;
    }
  }

  async function encodeWithinLimit(image, options) {
    const maxEdge = options.maxEdge ?? MAX_EDGE;
    const attempts = [[maxEdge, 0.8], [maxEdge, 0.7], [1600, 0.7], [1280, 0.6]];
    for (const [edge, quality] of attempts) {
      const { width, height } = fitWithin(image.width, image.height, edge);
      const blob = await drawToJpeg(image.source, width, height, quality);
      if (blob && blob.size <= SAFE_BYTES) return blob;
    }
    throw new Error(MESSAGES.tooLarge);
  }

  // กันค้าง: ถ้าโหลดไลบรารีหรือถอดรหัสไม่เสร็จในเวลา ให้แจ้งผู้ใช้ ไม่งั้นช่องแนบไฟล์ค้างที่ "กำลังเตรียมรูป"
  // และฟอร์มส่งไม่ได้อีกเลย
  function withTimeout(promise, milliseconds) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("HEIC_TIMEOUT")), milliseconds);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }

  // ถอดรหัส HEIC/HEIF ด้วย libheif แล้ววาดลง canvas — คืนในรูปเดียวกับ decodeImage()
  async function decodeHeic(file, loadDecoder) {
    try {
      const libheif = await withTimeout(loadDecoder(), HEIC_TIMEOUT_MS);
      const images = new libheif.HeifDecoder().decode(new Uint8Array(await file.arrayBuffer()));
      const heif = images && images[0];
      if (!heif) throw new Error("HEIF_EMPTY");
      const width = heif.get_width();
      const height = heif.get_height();
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      const pixels = context.createImageData(width, height);
      await withTimeout(new Promise((resolve, reject) => {
        heif.display(pixels, (result) => (result ? resolve() : reject(new Error("HEIF_DISPLAY_FAILED"))));
      }), HEIC_TIMEOUT_MS);
      context.putImageData(pixels, 0, 0);
      return { source: canvas, width, height, close() {} };
    } catch {
      throw new Error(MESSAGES.convertFailed);
    }
  }

  async function convertToJpeg(file, kind, options) {
    let image = await decodeImage(file);
    try {
      // เบราว์เซอร์ส่วนใหญ่ (ยกเว้นตระกูล WebKit/Safari) ถอดรหัส HEIC เองไม่ได้ ใช้ libheif แทน
      if (!image && kind === "heic") image = await decodeHeic(file, options.loadHeicDecoder ?? loadVendoredHeicDecoder);
      if (!image) throw new Error(MESSAGES.convertFailed);
      const blob = await encodeWithinLimit(image, options);
      return new File([blob], jpegName(file.name), { type: "image/jpeg", lastModified: file.lastModified });
    } finally {
      if (image) image.close();
    }
  }

  // คืนไฟล์เดิมถ้าไม่ต้องแก้อะไร ไม่งั้นคืนไฟล์ใหม่ที่ระบบรับได้ ถ้าแปลงไม่ได้จะโยน Error ข้อความไทย
  async function normalizeAttachment(file, options = {}) {
    if (!file || typeof file.size !== "number" || file.size === 0) return file;
    const head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
    const kind = detectImageKind(file, head);
    const action = planAction(kind, file.size, file.type);
    if (action === "skip" || action === "keep") return file;
    const retyped = () => file.type === CANONICAL_TYPES[kind]
      ? file
      : new File([file], withExtension(file.name, kind), { type: CANONICAL_TYPES[kind], lastModified: file.lastModified });
    if (action === "retype") return retyped();
    if (action === "compress") {
      try {
        const compressed = await convertToJpeg(file, kind, options);
        return compressed.size < file.size ? compressed : retyped();
      } catch {
        return retyped();
      }
    }
    return convertToJpeg(file, kind, options);
  }

  // เตรียมหลายไฟล์ทีละไฟล์ คืนอาร์เรย์ตามลำดับเดิม (ไฟล์ที่ไม่ต้องแก้คืนอ็อบเจ็กต์เดิม) ถ้ามีไฟล์ใดแปลงไม่ได้ หรือจำนวน/ขนาดรวมเกิน
  // จะโยน Error ข้อความไทยโดยไม่คืนไฟล์บางส่วน (ผู้เรียกล้างการเลือกทั้งชุด กันส่งไฟล์ไม่ครบโดยไม่รู้ตัว)
  // options.onProgress(done, total) ถูกเรียกก่อนเริ่มแต่ละไฟล์ ให้ผู้เรียกแสดงความคืบหน้า
  async function normalizeAttachments(files, options = {}) {
    const list = Array.from(files ?? []);
    // นับก่อนแปลง: เลือกรูปมาเป็นร้อยใบจะได้ไม่เสียเวลาถอดรหัสทีละใบจนเครื่องค้าง
    if (list.length > MAX_BATCH_FILES) throw new Error(MESSAGES.tooManyFiles);
    const prepared = [];
    for (const [index, file] of list.entries()) {
      if (options.onProgress) options.onProgress(index + 1, list.length);
      try {
        prepared.push(await normalizeAttachment(file, options));
      } catch (error) {
        const message = error instanceof Error && error.message ? error.message : MESSAGES.convertFailed;
        // หลายไฟล์ต้องบอกว่าไฟล์ไหนมีปัญหา ไม่งั้นผู้ใช้ต้องเดาเอง
        throw new Error(list.length > 1 ? `${file?.name || "ไฟล์ที่เลือก"}: ${message}` : message);
      }
    }
    const batchError = checkBatch(prepared, options);
    if (batchError) throw new Error(batchError);
    return prepared;
  }

  // ---- Pilot Web: ดักทุก <input type="file"> ทั้งหน้าด้วย listener เดียว ----

  function showStatus(input, state, text) {
    let node = input.nextElementSibling;
    if (!node || !node.classList.contains("attachment-status")) {
      if (!text) return;
      node = document.createElement("small");
      node.className = "attachment-status";
      node.setAttribute("role", "status");
      input.insertAdjacentElement("afterend", node);
    }
    node.textContent = text;
    node.classList.toggle("error", state === "error");
    node.hidden = !text;
  }

  // สถานะของช่องแบบสะสม: entries = [{ key, file }] ตามลำดับเดียวกับ input.files · pending = จำนวนชุดที่ยังเตรียมไม่เสร็จ · queue = คิวเตรียมไฟล์ทีละชุด
  const accumulatedInputs = new WeakMap();
  function accumulationOf(input) {
    let state = accumulatedInputs.get(input);
    if (!state) {
      state = { entries: [], pending: 0, queue: Promise.resolve() };
      accumulatedInputs.set(input, state);
    }
    return state;
  }
  const isAccumulating = (input) => Boolean(input?.multiple && input.hasAttribute?.(ATTACHMENT_ACCUMULATE_ATTRIBUTE));

  // เขียนชุดไฟล์กลับลง input.files (เบราว์เซอร์แทนที่ชุดทุกครั้งที่เลือกใหม่ เราจึงเขียนชุดสะสมคืนเอง)
  function writeInputFiles(input, files) {
    const transfer = new DataTransfer();
    files.forEach((file) => transfer.items.add(file));
    input.files = transfer.files;
  }

  // ลบไฟล์หนึ่งไฟล์ (ตามลำดับใน input.files) ออกจากชุดที่เลือก — ใช้กับปุ่ม × ในตัวอย่าง (modules/attachment-preview.js)
  // เขียนชุดที่เหลือกลับลง input.files (ไฟล์ที่ผู้ใช้ลบจึงไม่ถูกส่งจริง ไม่ใช่แค่หายจากหน้าจอ) และปรับข้อความสรุปใต้ช่อง
  // คืนไฟล์ที่เหลือ ไม่เรียก onSelection: ตัวอย่างลบกระเบื้องของไฟล์นั้นเอง ไม่ต้องวาดทั้งชุดใหม่ (ไม่ถอดรหัสรูปซ้ำ)
  // ชุดที่เหลือเป็นส่วนย่อยของชุดที่ผ่านการตรวจแล้ว จึงผ่านเพดานจำนวน/ขนาดรวมเสมอ
  function removeSelectedFile(input, index) {
    const files = Array.from(input.files ?? []);
    if (!Number.isInteger(index) || index < 0 || index >= files.length) return files;
    files.splice(index, 1);
    const transfer = new DataTransfer();
    files.forEach((file) => transfer.items.add(file));
    input.files = transfer.files;
    // ช่องแบบสะสม: ชุดที่จำไว้ต้องตามลำดับเดียวกับ input.files เสมอ (ไม่งั้นไฟล์ที่ลบแล้วจะกลับมาตอนเลือกครั้งถัดไป)
    const accumulated = accumulatedInputs.get(input);
    if (accumulated) {
      if (accumulated.entries.length === files.length + 1) accumulated.entries.splice(index, 1);
      else accumulated.entries = [];
    }
    // ยังเตรียมไฟล์ค้างอยู่ (ช่องแบบสะสม) ให้ตัวเตรียมไฟล์เป็นคนปลดล็อกการส่งฟอร์มเอง
    if (!accumulated || accumulated.pending === 0) input.setCustomValidity("");
    if (files.length && input.multiple) showStatus(input, "done", accumulated ? describeAccumulated(files, limitOptionsOf(input)) : describeBatch(files, files, limitOptionsOf(input)));
    else showStatus(input, "idle", "");
    // ไม่ยิง change (จะเตรียมรูปและวาดตัวอย่างใหม่ทั้งชุด) แต่บอกผู้ฟังว่าชุดไฟล์เปลี่ยน เช่น ปุ่มอัปโหลดใน app.js
    input.dispatchEvent(new Event("mnp:files-changed", { bubbles: true }));
    return files;
  }

  function bindFileInputs(options = {}) {
    if (typeof document === "undefined" || root.__mnpAttachmentImageBound) return;
    root.__mnpAttachmentImageBound = true;
    const notify = options.notify ?? (() => {});
    // onSelection(input, files): ไฟล์ที่เตรียมแล้วและจะถูกส่งจริง ([] = ไม่มีไฟล์/เลือกใหม่/ผิดพลาด) ใช้แสดงตัวอย่างก่อนอัปโหลด
    const onSelection = options.onSelection ?? (() => {});
    const latest = new WeakMap();

    // ช่องแบบสะสม (data-attachment-accumulate): ไฟล์ที่เลือกครั้งใหม่ต่อท้ายชุดเดิม ไม่แทนที่ (ดู mergeSelection)
    // ตอนที่ change ยิงมา input.files มีแค่ไฟล์ที่เพิ่งเลือก ชุดสะสมอยู่ใน accumulationOf(input) เราเขียนกลับลง input.files เอง
    // รวมชุดแบบ synchronous ทันที (ไฟล์ที่ยังไม่เตรียมก็อยู่ในชุดแล้ว) แล้วเตรียมไฟล์ใหม่ทีละชุดตามคิว จึงเลือกต่อเนื่องหลายครั้งได้โดยไม่ทับกัน
    const handleAccumulating = (input) => {
      const state = accumulationOf(input);
      const limit = limitOptionsOf(input);
      const incoming = Array.from(input.files ?? []);
      // กดยกเลิกหน้าต่างเลือกไฟล์: บางเบราว์เซอร์ล้างรายการแล้วยิง change มาด้วย → คืนชุดเดิม ไม่ให้ไฟล์ที่เลือกไว้หาย
      if (!incoming.length) {
        if (state.entries.length) writeInputFiles(input, state.entries.map((entry) => entry.file));
        return;
      }
      const merged = mergeSelection(state.entries, incoming, MAX_BATCH_FILES);
      state.entries = merged.entries;
      writeInputFiles(input, state.entries.map((entry) => entry.file));
      const notes = [];
      if (merged.duplicates) notes.push(`ข้ามไฟล์ซ้ำ ${merged.duplicates} ไฟล์`);
      if (merged.dropped) {
        const message = `แนบได้ไม่เกิน ${MAX_BATCH_FILES} ไฟล์ ตัดไฟล์ส่วนเกิน ${merged.dropped} ไฟล์ออก`;
        notes.push(message);
        notify(message, "error");
      }
      const withNotes = (text) => [text, ...notes].join(" · ");
      if (!merged.added.length) {
        if (state.pending === 0) showStatus(input, merged.dropped ? "error" : "done", withNotes(describeAccumulated(state.entries.map((entry) => entry.file), limit)));
        return;
      }
      const batch = merged.added;
      state.pending += 1;
      input.setCustomValidity(MESSAGES.preparing); // กันกดส่งฟอร์มระหว่างแปลง (ดูช่องไฟล์เดียวด้านล่าง)
      showStatus(input, "busy", MESSAGES.preparing);
      state.queue = state.queue.then(async () => {
        let failure = null;
        try {
          const onProgress = (done, total) => { if (total > 1) showStatus(input, "busy", `${MESSAGES.preparing} (${done}/${total})`); };
          const prepared = await normalizeAttachments(batch.map((entry) => entry.file), { ...options, ...limit, onProgress });
          batch.forEach((entry, index) => { entry.file = prepared[index]; });
          // ช่องที่ใช้เพดานขนาดรวม ต้องตรวจทั้งชุดสะสม ไม่ใช่เฉพาะชุดที่เพิ่งเลือก
          const batchError = checkBatch(state.entries.map((entry) => entry.file), limit);
          if (batchError) throw new Error(batchError);
        } catch (error) {
          failure = error instanceof Error && error.message ? error.message : MESSAGES.convertFailed;
          // ทิ้งเฉพาะชุดที่เพิ่งเลือกซึ่งเตรียมไม่ได้ ไฟล์ที่แนบไว้ก่อนหน้ายังอยู่ครบ
          state.entries = state.entries.filter((entry) => !batch.includes(entry));
        }
        state.pending -= 1;
        const files = state.entries.map((entry) => entry.file);
        writeInputFiles(input, files);
        if (state.pending === 0) {
          input.setCustomValidity("");
          if (failure) showStatus(input, "error", files.length ? `${failure} · ${describeAccumulated(files, limit)}` : failure);
          else showStatus(input, "done", withNotes(describeAccumulated(files, limit)));
        }
        if (failure) notify(failure, "error");
        onSelection(input, files);
        input.dispatchEvent(new Event(FILES_CHANGED_EVENT, { bubbles: true }));
      });
    };
    // ฟอร์ม reset ล้างช่องไฟล์เอง ต้องล้างชุดสะสมตามไปด้วย
    document.addEventListener("reset", (event) => {
      const form = event.target;
      if (typeof form?.querySelectorAll !== "function") return;
      form.querySelectorAll(`input[type="file"][${ATTACHMENT_ACCUMULATE_ATTRIBUTE}]`).forEach((input) => accumulatedInputs.delete(input));
    }, true);

    document.addEventListener("change", async (event) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || input.type !== "file") return;
      if (input.hasAttribute("data-attachment-skip")) return; // ไม่ใช่ไฟล์แนบ หน้าของช่องนั้นจัดการไฟล์เอง (ดูหัวไฟล์)
      if (isAccumulating(input)) { handleAccumulating(input); return; }
      const originals = Array.from(input.files ?? []);
      const sequence = (latest.get(input) ?? 0) + 1;
      latest.set(input, sequence);
      onSelection(input, []); // เลือกใหม่หรือยกเลิก: ล้างตัวอย่างเดิมทันที ไม่ให้ค้างคนละชุดกับไฟล์ที่จะส่ง
      if (!originals.length) {
        input.setCustomValidity("");
        showStatus(input, "idle", "");
        return;
      }
      // กันกดส่งฟอร์มระหว่างแปลง: ช่องที่ setCustomValidity ค้างอยู่ทำให้ฟอร์มส่งไม่ได้ (เบราว์เซอร์เตือนเอง)
      input.setCustomValidity(MESSAGES.preparing);
      showStatus(input, "busy", MESSAGES.preparing);
      const onProgress = (done, total) => {
        if (total > 1 && latest.get(input) === sequence) showStatus(input, "busy", `${MESSAGES.preparing} (${done}/${total})`);
      };
      try {
        // ช่องไฟล์เดียวทำงานเหมือนเดิมทุกอย่าง (ไม่ตรวจขนาดรวม) ช่อง multiple เตรียมทั้งชุดและตรวจจำนวน/ขนาดรวม
        const prepared = input.multiple
          ? await normalizeAttachments(originals, { ...options, ...limitOptionsOf(input), onProgress })
          : [await normalizeAttachment(originals[0], options)];
        if (latest.get(input) !== sequence) return;
        const changed = prepared.some((file, index) => file !== originals[index]);
        if (changed) {
          const transfer = new DataTransfer();
          prepared.forEach((file) => transfer.items.add(file));
          input.files = transfer.files;
        }
        if (input.multiple) showStatus(input, "done", describeBatch(prepared, originals, limitOptionsOf(input)));
        else if (changed) showStatus(input, "done", `เตรียมรูปเป็น JPG แล้ว (${(prepared[0].size / 1048576).toFixed(1)} MB)`);
        else showStatus(input, "idle", "");
        onSelection(input, prepared);
      } catch (error) {
        if (latest.get(input) !== sequence) return;
        input.value = "";
        input.dispatchEvent(new Event("mnp:files-changed", { bubbles: true }));
        const message = error instanceof Error && error.message ? error.message : MESSAGES.convertFailed;
        showStatus(input, "error", message);
        notify(message, "error");
      } finally {
        if (latest.get(input) === sequence) input.setCustomValidity("");
      }
    }, true);
  }

  return {
    SAFE_BYTES, COMPRESS_BYTES, MAX_EDGE, MAX_FILE_BYTES, MAX_BATCH_FILES, MAX_BATCH_BYTES, MESSAGES, HINT, HINT_SHORT, ATTACHMENT_LIMIT_PER_FILE,
    sniffImageType, detectImageKind, planAction, fitWithin, jpegName, withExtension,
    checkBatch, describeBatch, createThumbnail,
    ATTACHMENT_ACCUMULATE_ATTRIBUTE, fileKey, mergeSelection, describeAccumulated,
    THUMBNAIL_SUFFIX, THUMBNAIL_EDGE, MAX_THUMBNAIL_BYTES, thumbnailPath, dataUrlToBlob, createUploadThumbnail,
    normalizeAttachment, normalizeAttachments, bindFileInputs, removeSelectedFile,
  };
});
