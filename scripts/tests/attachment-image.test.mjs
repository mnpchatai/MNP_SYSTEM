// ทดสอบตรรกะล้วนของ modules/attachment-image.js (ตัวเตรียมรูปแนบ) รันด้วย `npm run test:unit`
// ส่วนที่ต้องใช้เบราว์เซอร์ (ถอดรหัส/วาด canvas) ไม่ได้ทดสอบที่นี่ — ดูวิธีทดสอบในเบราว์เซอร์ใน README หัวข้อ "รูปแนบจากโทรศัพท์"
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const attachmentImage = createRequire(import.meta.url)("../../modules/attachment-image.js");
const {
  sniffImageType, detectImageKind, planAction, fitWithin, jpegName, withExtension, SAFE_BYTES,
  COMPRESS_BYTES, MAX_EDGE, checkBatch, describeBatch, normalizeAttachment, normalizeAttachments, MAX_BATCH_FILES, MAX_BATCH_BYTES, MAX_FILE_BYTES, MESSAGES, HINT,
} = attachmentImage;

function bytes(...parts) {
  const out = [];
  for (const part of parts) {
    if (typeof part === "string") for (const char of part) out.push(char.charCodeAt(0));
    else out.push(...part);
  }
  return Uint8Array.from(out);
}

// กล่อง ftyp: ขนาด 4 ไบต์ + "ftyp" + major brand + minor version + compatible brands
function ftyp(major, ...compatible) {
  const size = 16 + compatible.length * 4;
  return bytes([0, 0, 0, size], "ftyp", major, [0, 0, 0, 0], ...compatible);
}

test("sniffImageType recognises phone photo formats from file content", () => {
  assert.equal(sniffImageType(bytes([0xff, 0xd8, 0xff, 0xe1], "Exif")), "jpeg");
  assert.equal(sniffImageType(bytes([0x89], "PNG", [0x0d, 0x0a, 0x1a, 0x0a])), "png");
  assert.equal(sniffImageType(bytes("RIFF", [1, 2, 3, 4], "WEBPVP8 ")), "webp");
  assert.equal(sniffImageType(bytes("GIF89a")), "gif");
  assert.equal(sniffImageType(bytes("BM", [0, 0, 0, 0])), "bmp");
  assert.equal(sniffImageType(bytes("II", [0x2a, 0])), "tiff");
  assert.equal(sniffImageType(bytes("MM", [0, 0x2a])), "tiff");
});

test("sniffImageType tells HEIC and AVIF apart, including the shared mif1 brand", () => {
  assert.equal(sniffImageType(ftyp("heic", "mif1", "heic")), "heic"); // iPhone
  assert.equal(sniffImageType(ftyp("heix", "mif1")), "heic");
  assert.equal(sniffImageType(ftyp("mif1", "heic")), "heic");
  assert.equal(sniffImageType(ftyp("avif", "mif1", "miaf")), "avif");
  assert.equal(sniffImageType(ftyp("mif1", "miaf", "avif")), "avif"); // major brand mif1 แต่เป็น AVIF
  assert.equal(sniffImageType(ftyp("isom", "mp41")), null); // วิดีโอ MP4 ไม่ใช่ภาพ
});

test("sniffImageType returns null for non-images and tiny input", () => {
  assert.equal(sniffImageType(bytes("%PDF-1.4")), null);
  assert.equal(sniffImageType(bytes("PK", [3, 4])), null); // DOCX/XLSX เป็น zip
  assert.equal(sniffImageType(new Uint8Array(0)), null);
  assert.equal(sniffImageType(bytes([0xff])), null);
});

test("detectImageKind trusts content over a wrong MIME type or extension", () => {
  const jpegBytes = bytes([0xff, 0xd8, 0xff, 0xe0]);
  assert.equal(detectImageKind({ name: "image", type: "" }, jpegBytes), "jpeg"); // รูปที่เซฟจาก LINE
  assert.equal(detectImageKind({ name: "photo.png", type: "image/png" }, jpegBytes), "jpeg");
  assert.equal(detectImageKind({ name: "IMG_1.HEIC", type: "" }, ftyp("heic", "mif1")), "heic");
});

test("detectImageKind falls back to MIME type then extension when content is unreadable", () => {
  const unknown = bytes("????????");
  assert.equal(detectImageKind({ name: "x", type: "image/heif" }, unknown), "heic");
  assert.equal(detectImageKind({ name: "x", type: "image/jpg" }, unknown), "jpeg");
  assert.equal(detectImageKind({ name: "IMG_1.HEIC", type: "" }, unknown), "heic");
  assert.equal(detectImageKind({ name: "a.JPEG", type: "application/octet-stream" }, unknown), "jpeg");
  assert.equal(detectImageKind({ name: "report.pdf", type: "application/pdf" }, bytes("%PDF")), null);
  assert.equal(detectImageKind({ name: "noext", type: "" }, unknown), null);
});

test("planAction keeps small supported images and converts everything else", () => {
  assert.equal(planAction(null, 1000, "application/pdf"), "skip");
  assert.equal(planAction("jpeg", 1000, "image/jpeg"), "keep");
  assert.equal(planAction("png", 1000, "image/png"), "keep");
  assert.equal(planAction("webp", 1000, "image/webp"), "keep");
  assert.equal(planAction("jpeg", 1000, ""), "retype");
  assert.equal(planAction("png", 1000, "image/x-png"), "retype");
  assert.equal(planAction("jpeg", COMPRESS_BYTES, "image/jpeg"), "keep");
  assert.equal(planAction("jpeg", COMPRESS_BYTES + 1, "image/jpeg"), "compress");
  assert.equal(planAction("png", COMPRESS_BYTES + 1, ""), "compress");
  assert.equal(planAction("webp", SAFE_BYTES, "image/webp"), "compress");
  assert.equal(planAction("jpeg", SAFE_BYTES + 1, "image/jpeg"), "convert");
  assert.equal(planAction("png", SAFE_BYTES + 1, "image/png"), "convert");
  for (const kind of ["heic", "avif", "gif", "bmp", "tiff"]) assert.equal(planAction(kind, 1000, `image/${kind}`), "convert");
});

// รูปจากกล้องโทรศัพท์ (2–4 MB) ต้องถูกบีบก่อนอัปโหลด เพื่อลด Storage และ Egress ของ Supabase
test("phone photos above 1 MB are compressed to at most 1920 px", () => {
  assert.equal(COMPRESS_BYTES, 1024 * 1024);
  assert.ok(COMPRESS_BYTES < SAFE_BYTES);
  assert.equal(MAX_EDGE, 1920);
});

// ใน Node วาด canvas ไม่ได้ จึงบีบไม่สำเร็จ ซึ่งตรงกับกรณีเบราว์เซอร์ถอดรหัสรูปไม่ได้: ต้องคืนไฟล์เดิม ไม่ใช่โยน Error
test("a compressible image that cannot be re-encoded falls back to the original file", async () => {
  const jpegHead = bytes([0xff, 0xd8, 0xff, 0xe0]);
  const body = new Uint8Array(COMPRESS_BYTES + 1);
  body.set(jpegHead);
  const original = new File([body], "photo.jpg", { type: "image/jpeg" });
  assert.equal(await normalizeAttachment(original), original);
  const untyped = new File([body], "photo", { type: "" });
  const retyped = await normalizeAttachment(untyped);
  assert.equal(retyped.type, "image/jpeg");
  assert.equal(retyped.name, "photo.jpg");
  assert.equal(retyped.size, untyped.size);
});

test("fitWithin shrinks the long edge, keeps the ratio and never upscales", () => {
  assert.deepEqual(fitWithin(6000, 4000, 2560), { width: 2560, height: 1707 });
  assert.deepEqual(fitWithin(3000, 4000, 2560), { width: 1920, height: 2560 });
  assert.deepEqual(fitWithin(800, 600, 2560), { width: 800, height: 600 });
  assert.deepEqual(fitWithin(10000, 1, 2560), { width: 2560, height: 1 });
});

test("jpegName and withExtension keep the base name and fix the extension", () => {
  assert.equal(jpegName("IMG_0001.HEIC"), "IMG_0001.jpg");
  assert.equal(jpegName("รูปหน้างาน.heic"), "รูปหน้างาน.jpg");
  assert.equal(jpegName("image"), "image.jpg");
  assert.equal(jpegName(""), "photo.jpg");
  assert.equal(jpegName("C:\\fakepath\\a.b.png"), "a.b.jpg");
  assert.equal(withExtension("image", "jpeg"), "image.jpg");
  assert.equal(withExtension("photo.JPEG", "jpeg"), "photo.JPEG");
  assert.equal(withExtension("photo.dat", "png"), "photo.png");
});

// ---- แนบหลายไฟล์พร้อมกัน (ขนาดรวมไม่เกิน 20 MB) ----
// ใช้ไฟล์ PDF จำลองเพราะไม่ใช่ภาพ จึงผ่านตัวเตรียมรูปโดยไม่ต้องใช้เบราว์เซอร์ (ไฟล์ภาพที่ต้องแปลงต้องทดสอบในเบราว์เซอร์)

const pdfFile = (name, size) => new File([new Uint8Array(size)], name, { type: "application/pdf" });
const MB = 1024 * 1024;

test("the combined limit is 20 MB and the hint tells users about it", () => {
  assert.equal(MAX_BATCH_BYTES, 20 * MB);
  assert.match(HINT, /20 MB/);
  assert.match(MESSAGES.batchTooLarge, /20 MB/);
});

test("a single file may use the full 20 MB (the per-file limit equals the combined limit)", async () => {
  assert.equal(MAX_FILE_BYTES, 20 * MB);
  assert.equal(MAX_FILE_BYTES, MAX_BATCH_BYTES);
  assert.doesNotMatch(HINT, /10 MB/); // ข้อความเดิม "ไฟล์ละไม่เกิน 10 MB" ต้องไม่หลงเหลือ
  const exactly = pdfFile("big.pdf", 20 * MB);
  assert.deepEqual(await normalizeAttachments([exactly]), [exactly]);
  await assert.rejects(normalizeAttachments([pdfFile("too-big.pdf", 20 * MB + 1)]), { message: MESSAGES.batchTooLarge });
});

test("checkBatch accepts a total up to exactly 20 MB and rejects anything above", () => {
  assert.equal(checkBatch([]), null);
  assert.equal(checkBatch([{ size: 10 * MB }, { size: 10 * MB }]), null);
  assert.equal(checkBatch([{ size: 10 * MB }, { size: 10 * MB + 1 }]), MESSAGES.batchTooLarge);
  assert.equal(checkBatch(undefined), null);
});

test("checkBatch limits the number of files", () => {
  const files = (count) => Array.from({ length: count }, () => ({ size: 1 }));
  assert.equal(checkBatch(files(MAX_BATCH_FILES)), null);
  assert.equal(checkBatch(files(MAX_BATCH_FILES + 1)), MESSAGES.tooManyFiles);
});

test("normalizeAttachments keeps order and returns untouched files as the same objects", async () => {
  const files = [pdfFile("a.pdf", 5 * MB), pdfFile("b.pdf", 5 * MB), pdfFile("c.pdf", 5 * MB)];
  const progress = [];
  const prepared = await normalizeAttachments(files, { onProgress: (done, total) => progress.push([done, total]) });
  assert.equal(prepared.length, 3);
  prepared.forEach((file, index) => assert.equal(file, files[index]));
  assert.deepEqual(progress, [[1, 3], [2, 3], [3, 3]]);
});

test("normalizeAttachments rejects a combined size over 20 MB", async () => {
  const files = [pdfFile("a.pdf", 8 * MB), pdfFile("b.pdf", 8 * MB), pdfFile("c.pdf", 8 * MB)];
  await assert.rejects(normalizeAttachments(files), { message: MESSAGES.batchTooLarge });
});

test("normalizeAttachments rejects too many files before preparing any of them", async () => {
  const files = Array.from({ length: MAX_BATCH_FILES + 1 }, (_, index) => pdfFile(`f${index}.pdf`, 10));
  let started = 0;
  await assert.rejects(normalizeAttachments(files, { onProgress: () => { started += 1; } }), { message: MESSAGES.tooManyFiles });
  assert.equal(started, 0);
});

test("normalizeAttachments names the file that cannot be prepared and returns nothing partial", async () => {
  // HEIC ที่ไม่มีตัวถอดรหัส (ใน Node ไม่มี canvas/libheif) แปลงไม่ได้ — ต้องบอกชื่อไฟล์ ไม่ใช่แค่ข้อความรวม
  const heic = new File([Uint8Array.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0, 0x6d, 0x69, 0x66, 0x31, 0x68, 0x65, 0x69, 0x63])], "IMG_0002.HEIC", { type: "" });
  const files = [pdfFile("a.pdf", 10), heic];
  await assert.rejects(
    normalizeAttachments(files, { loadHeicDecoder: () => Promise.reject(new Error("no decoder")) }),
    { message: `IMG_0002.HEIC: ${MESSAGES.convertFailed}` },
  );
});

test("normalizeAttachments does not prefix the file name when only one file is given", async () => {
  const heic = new File([Uint8Array.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0, 0x6d, 0x69, 0x66, 0x31, 0x68, 0x65, 0x69, 0x63])], "IMG_0002.HEIC", { type: "" });
  await assert.rejects(
    normalizeAttachments([heic], { loadHeicDecoder: () => Promise.reject(new Error("no decoder")) }),
    { message: MESSAGES.convertFailed },
  );
});

test("describeBatch summarises count, total size against the limit and adjusted files", () => {
  const a = pdfFile("a.pdf", 3 * MB);
  const b = pdfFile("b.pdf", 5 * MB);
  assert.equal(describeBatch([a, b], [a, b]), "เลือก 2 ไฟล์ · รวม 8.0 จาก 20 MB");
  const converted = new File([new Uint8Array(1 * MB)], "b.jpg", { type: "image/jpeg" });
  assert.equal(describeBatch([a, converted], [a, b]), "เลือก 2 ไฟล์ · รวม 4.0 จาก 20 MB · เตรียมรูปให้ระบบรับได้แล้ว 1 ไฟล์");
});

/* ---------- โหมดเพดานต่อไฟล์ (perFile) สำหรับช่องที่ฐานข้อมูลบังคับต่อไฟล์ เช่นใบสั่งงาน IT · ค่าเริ่มต้นต้องไม่เปลี่ยน ---------- */
test("checkBatch with perFile limits each file to 20 MB (not the total) and still limits the count", () => {
  assert.equal(checkBatch([{ size: 15 * MB }, { size: 15 * MB }], { perFile: true }), null, "30 MB in total is fine when every file is below 20 MB");
  assert.equal(checkBatch([{ size: 20 * MB }, { size: 20 * MB }], { perFile: true }), null, "exactly 20 MB per file is accepted");
  assert.equal(checkBatch([{ size: 1 }, { size: 20 * MB + 1, name: "big.pdf" }], { perFile: true }), `big.pdf: ${MESSAGES.fileTooLarge}`, "one oversized file is named");
  assert.equal(checkBatch([{ size: 20 * MB + 1 }], { perFile: true }), MESSAGES.fileTooLarge, "no name: only the message");
  assert.match(MESSAGES.fileTooLarge, /20 MB/);
  const files = (count) => Array.from({ length: count }, () => ({ size: 1 }));
  assert.equal(checkBatch(files(MAX_BATCH_FILES), { perFile: true }), null);
  assert.equal(checkBatch(files(MAX_BATCH_FILES + 1), { perFile: true }), MESSAGES.tooManyFiles, "ten files at most per submission");
});

test("the default mode (no options, perFile false) is unchanged: the combined 20 MB limit still applies", () => {
  assert.equal(checkBatch([{ size: 15 * MB }, { size: 15 * MB }]), MESSAGES.batchTooLarge);
  assert.equal(checkBatch([{ size: 15 * MB }, { size: 15 * MB }], {}), MESSAGES.batchTooLarge);
  assert.equal(checkBatch([{ size: 15 * MB }, { size: 15 * MB }], { perFile: false }), MESSAGES.batchTooLarge);
});

test("normalizeAttachments and describeBatch honour perFile and keep the old behaviour without it", async () => {
  const files = [pdfFile("a.pdf", 15 * MB), pdfFile("b.pdf", 15 * MB)];
  await assert.rejects(normalizeAttachments(files), { message: MESSAGES.batchTooLarge });
  assert.deepEqual(await normalizeAttachments(files, { perFile: true }), files);
  await assert.rejects(normalizeAttachments([pdfFile("huge.pdf", 20 * MB + 1)], { perFile: true }), { message: `huge.pdf: ${MESSAGES.fileTooLarge}` });
  assert.equal(describeBatch(files, files, { perFile: true }), "เลือก 2 ไฟล์ · รวม 30.0 MB", "no 'of 20 MB' because the limit is per file");
  assert.equal(describeBatch(files, files), "เลือก 2 ไฟล์ · รวม 30.0 จาก 20 MB", "default text unchanged");
});

test("a file input marked data-attachment-limit=\"per-file\" gets the per-file limit; any other input keeps the combined limit", async () => {
  assert.equal(attachmentImage.ATTACHMENT_LIMIT_PER_FILE, "per-file");
  class FakeInput {
    constructor(files, dataset, attributes = []) {
      this.attributes = new Set(attributes);
      this.type = "file";
      this.multiple = true;
      this.files = files;
      this.dataset = dataset;
      this.nextElementSibling = null;
      this.validity = "";
    }
    hasAttribute(name) { return this.attributes.has(name); }
    setCustomValidity(text) { this.validity = text; }
    dispatchEvent() {}
    insertAdjacentElement(_where, node) { this.nextElementSibling = node; }
  }
  let changeHandler = null;
  const saved = { document: globalThis.document, HTMLInputElement: globalThis.HTMLInputElement };
  globalThis.HTMLInputElement = FakeInput;
  globalThis.document = {
    addEventListener(type, handler) { if (type === "change") changeHandler = handler; },
    createElement: () => ({ classList: { contains: () => false, toggle() {} }, setAttribute() {}, className: "", textContent: "", hidden: false }),
  };
  try {
    const notices = [];
    attachmentImage.bindFileInputs({ notify: (message) => notices.push(message) });
    assert.equal(typeof changeHandler, "function");
    const pick = async (dataset, files, attributes = []) => {
      const input = new FakeInput(files, dataset, attributes);
      await changeHandler({ target: input });
      return { status: input.nextElementSibling?.textContent, notices: notices.splice(0) };
    };

    const perFile = await pick({ attachmentLimit: "per-file" }, [pdfFile("a.pdf", 15 * MB), pdfFile("b.pdf", 15 * MB)]);
    assert.equal(perFile.status, "เลือก 2 ไฟล์ · รวม 30.0 MB");
    assert.deepEqual(perFile.notices, []);

    const tooBig = await pick({ attachmentLimit: "per-file" }, [pdfFile("a.pdf", 1 * MB), pdfFile("huge.pdf", 20 * MB + 1)]);
    assert.equal(tooBig.status, `huge.pdf: ${MESSAGES.fileTooLarge}`);
    assert.deepEqual(tooBig.notices, [`huge.pdf: ${MESSAGES.fileTooLarge}`]);

    const plain = await pick({}, [pdfFile("a.pdf", 15 * MB), pdfFile("b.pdf", 15 * MB)]);
    assert.equal(plain.status, MESSAGES.batchTooLarge, "an input without the attribute keeps the combined 20 MB limit");
    assert.deepEqual(plain.notices, [MESSAGES.batchTooLarge]);

    // ช่องที่ไม่ใช่ไฟล์แนบ (data-attachment-skip เช่น ไฟล์ .ini ของ MDR ทั้งโฟลเดอร์): ไม่ตรวจ ไม่แจ้ง ไม่ล้าง ไม่แสดงสถานะ
    const dataFiles = Array.from({ length: 30 }, (_, index) => pdfFile(`A2004F1$${index}.ini`, 70 * 1024));
    const skipInput = new FakeInput(dataFiles, {}, ["data-attachment-skip"]);
    await changeHandler({ target: skipInput });
    assert.equal(skipInput.files, dataFiles, "the picked files stay as they are");
    assert.equal(skipInput.nextElementSibling, null, "no attachment status under the input");
    assert.equal(skipInput.validity, "");
    assert.deepEqual(notices.splice(0), [], "no 'at most 10 files' toast");
    const tooMany = await pick({}, dataFiles);
    assert.equal(tooMany.status, MESSAGES.tooManyFiles, "attachment inputs still allow at most 10 files");
  } finally {
    globalThis.document = saved.document;
    globalThis.HTMLInputElement = saved.HTMLInputElement;
    delete globalThis.__mnpAttachmentImageBound;
  }
});

test("thumbnailPath keeps the thumbnail beside the original in the same folder", () => {
  const { thumbnailPath, THUMBNAIL_SUFFIX } = attachmentImage;
  assert.equal(THUMBNAIL_SUFFIX, ".thumb.jpg");
  assert.equal(thumbnailPath("req-1/uuid-a.pdf"), "req-1/uuid-a.pdf.thumb.jpg");
});

test("dataUrlToBlob decodes base64 data URLs and rejects anything else", async () => {
  const { dataUrlToBlob } = attachmentImage;
  const blob = dataUrlToBlob(`data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff]).toString("base64")}`);
  assert.equal(blob.type, "image/jpeg");
  assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())], [0xff, 0xd8, 0xff]);
  assert.equal(dataUrlToBlob("https://example.com/a.jpg"), null);
  assert.equal(dataUrlToBlob(null), null);
});

test("createUploadThumbnail renders PDFs through the given renderer and never throws", async () => {
  const { createUploadThumbnail, MAX_THUMBNAIL_BYTES } = attachmentImage;
  const jpeg = (size) => `data:image/jpeg;base64,${Buffer.alloc(size, 1).toString("base64")}`;
  const pdf = { name: "ใบเสนอราคา.PDF", type: "" };
  const made = await createUploadThumbnail(pdf, { renderPdf: async (file) => (file === pdf ? jpeg(2000) : "") });
  assert.equal(made.type, "image/jpeg");
  assert.equal(made.size, 2000);
  assert.equal(await createUploadThumbnail(pdf), null, "no renderer, no thumbnail");
  assert.equal(await createUploadThumbnail(pdf, { renderPdf: async () => jpeg(MAX_THUMBNAIL_BYTES + 1) }), null, "oversized");
  assert.equal(await createUploadThumbnail(pdf, { renderPdf: async () => "data:image/png;base64,AAAA" }), null, "not JPEG");
  assert.equal(await createUploadThumbnail(pdf, { renderPdf: async () => { throw new Error("broken pdf"); } }), null);
  assert.equal(await createUploadThumbnail({ name: "งบ.xlsx", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), null);
});

// ---- แนบหลายครั้งแบบสะสม (data-attachment-accumulate) ----

test("mergeSelection appends new files, skips duplicates (name+size+lastModified) and cuts the excess beyond 10 files", () => {
  const make = (name, size = 10, lastModified = 1) => new File([new Uint8Array(size)], name, { type: "application/pdf", lastModified });
  const first = attachmentImage.mergeSelection([], [make("a.pdf")]);
  assert.deepEqual(first.entries.map((entry) => entry.file.name), ["a.pdf"]);
  assert.equal(first.added.length, 1);
  const second = attachmentImage.mergeSelection(first.entries, [make("b.pdf"), make("a.pdf")]);
  assert.deepEqual(second.entries.map((entry) => entry.file.name), ["a.pdf", "b.pdf"], "the second pick is appended, not replaced");
  assert.equal(second.duplicates, 1, "the same name+size+lastModified is not added twice");
  assert.equal(attachmentImage.mergeSelection(second.entries, [make("a.pdf", 11)]).added.length, 1, "a different size is a different file");
  assert.equal(attachmentImage.mergeSelection(second.entries, [make("a.pdf", 10, 2)]).added.length, 1, "a different lastModified is a different file");
  assert.equal(second.entries.length, 2, "the previous entries array is not modified");
  const many = Array.from({ length: 12 }, (_, index) => make(`f${index}.pdf`));
  const capped = attachmentImage.mergeSelection(second.entries, many);
  assert.equal(capped.entries.length, MAX_BATCH_FILES);
  assert.equal(capped.dropped, 4, "2 existing + 8 of the 12 new ones = 10, the other 4 are cut");
  assert.equal(capped.entries[2].file.name, "f0.pdf", "the first files of the new pick are kept");
});

test("describeAccumulated shows N/10 files and the total size", () => {
  const files = [pdfFile("a.pdf", 1 * MB), pdfFile("b.pdf", 2 * MB)];
  assert.equal(attachmentImage.describeAccumulated(files, { perFile: true }), "เลือก 2/10 ไฟล์ · รวม 3.0 MB");
  assert.equal(attachmentImage.describeAccumulated(files), "เลือก 2/10 ไฟล์ · รวม 3.0 จาก 20 MB");
});

test("an input marked data-attachment-accumulate keeps earlier files across picks, ignores repeats, caps at 10, supports removing one file, and plain inputs still replace", async () => {
  class FakeInput {
    constructor(attributes) {
      this.attributes = new Set(attributes);
      this.type = "file";
      this.multiple = true;
      this.files = [];
      this.dataset = { attachmentLimit: "per-file" };
      this.nextElementSibling = null;
      this.validity = "";
    }
    hasAttribute(name) { return this.attributes.has(name); }
    setCustomValidity(text) { this.validity = text; }
    dispatchEvent() {}
    insertAdjacentElement(_where, node) { this.nextElementSibling = node; }
  }
  class FakeDataTransfer {
    constructor() { this.list = []; this.items = { add: (file) => this.list.push(file) }; }
    get files() { return this.list; }
  }
  const handlers = {};
  const saved = { document: globalThis.document, HTMLInputElement: globalThis.HTMLInputElement, DataTransfer: globalThis.DataTransfer, Event: globalThis.Event };
  globalThis.HTMLInputElement = FakeInput;
  globalThis.DataTransfer = FakeDataTransfer;
  globalThis.document = {
    addEventListener(type, handler) { handlers[type] = handler; },
    createElement: () => ({ classList: { contains: () => false, toggle() {} }, setAttribute() {}, className: "", textContent: "", hidden: false }),
  };
  try {
    const notices = [];
    const selections = [];
    attachmentImage.bindFileInputs({ notify: (message) => notices.push(message), onSelection: (_input, files) => selections.push(files.map((file) => file.name)) });
    // รอจนเตรียมไฟล์ทุกชุดเสร็จ (ช่องปลดล็อกการส่งฟอร์มเมื่อไม่มีชุดค้าง)
    const settle = async (input) => { for (let attempt = 0; attempt < 200 && input.validity !== ""; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 1)); };
    // เลียนเบราว์เซอร์: เลือกใหม่แล้ว input.files มีแค่ไฟล์ที่เพิ่งเลือก แล้วยิง change
    const pick = async (input, files) => { input.files = files; await handlers.change({ target: input }); await settle(input); };
    const names = (input) => Array.from(input.files).map((file) => file.name);
    const file = (name, size = 1000, lastModified = 1) => new File([new Uint8Array(size)], name, { type: "application/pdf", lastModified });

    const input = new FakeInput(["data-attachment-accumulate"]);
    await pick(input, [file("one.pdf")]);
    await pick(input, [file("two.pdf")]);
    assert.deepEqual(names(input), ["one.pdf", "two.pdf"], "the second pick does not replace the first");
    assert.equal(input.nextElementSibling.textContent, "เลือก 2/10 ไฟล์ · รวม 0.0 MB");
    assert.deepEqual(selections.at(-1), ["one.pdf", "two.pdf"], "the preview is drawn with the whole accumulated set");

    await pick(input, [file("two.pdf")]);
    assert.deepEqual(names(input), ["one.pdf", "two.pdf"], "picking the same file again does not add it twice");
    assert.match(input.nextElementSibling.textContent, /ข้ามไฟล์ซ้ำ 1 ไฟล์/);

    input.files = []; // กดยกเลิกหน้าต่างเลือกไฟล์ (Chrome ล้างรายการแล้วยิง change)
    await handlers.change({ target: input });
    assert.deepEqual(names(input), ["one.pdf", "two.pdf"], "cancelling the picker keeps the earlier files");

    attachmentImage.removeSelectedFile(input, 0);
    assert.deepEqual(names(input), ["two.pdf"], "the × button removes just that file");
    await pick(input, [file("three.pdf")]);
    assert.deepEqual(names(input), ["two.pdf", "three.pdf"], "a removed file does not come back on the next pick");

    await pick(input, Array.from({ length: 12 }, (_, index) => file(`bulk${index}.pdf`)));
    assert.equal(input.files.length, MAX_BATCH_FILES, "never more than 10 files");
    assert.deepEqual(names(input).slice(0, 2), ["two.pdf", "three.pdf"]);
    assert.ok(notices.some((message) => message.includes("ตัดไฟล์ส่วนเกิน 4 ไฟล์")), "tells the user about the cut files");

    // ชุดที่เตรียมไม่ได้ (เกิน 20 MB ต่อไฟล์) ถูกทิ้งทั้งชุด แต่ไฟล์ที่แนบไว้ก่อนหน้าไม่หาย
    const keep = new FakeInput(["data-attachment-accumulate"]);
    await pick(keep, [file("ok.pdf")]);
    await pick(keep, [file("huge.pdf", 20 * MB + 1)]);
    assert.deepEqual(names(keep), ["ok.pdf"]);
    assert.match(keep.nextElementSibling.textContent, /huge\.pdf/);

    // ช่องที่ไม่ใส่ attribute ยังแทนที่ชุดเดิมเหมือนเดิม
    const plain = new FakeInput([]);
    await pick(plain, [file("a.pdf")]);
    await pick(plain, [file("b.pdf")]);
    assert.deepEqual(names(plain), ["b.pdf"], "without the attribute the old replace behaviour stays");

    // เลือกสองครั้งติดกันโดยไม่รอเตรียมเสร็จ ก็ไม่ทับกัน
    const quick = new FakeInput(["data-attachment-accumulate"]);
    quick.files = [file("q1.pdf")];
    const firstPick = handlers.change({ target: quick });
    quick.files = [file("q2.pdf")];
    const secondPick = handlers.change({ target: quick });
    await Promise.all([firstPick, secondPick]);
    await settle(quick);
    assert.deepEqual(names(quick), ["q1.pdf", "q2.pdf"]);

    // ฟอร์ม reset ล้างชุดสะสม
    handlers.reset({ target: { querySelectorAll: () => [quick] } });
    await pick(quick, [file("after-reset.pdf")]);
    assert.deepEqual(names(quick), ["after-reset.pdf"]);
  } finally {
    globalThis.document = saved.document;
    globalThis.HTMLInputElement = saved.HTMLInputElement;
    globalThis.DataTransfer = saved.DataTransfer;
    delete globalThis.__mnpAttachmentImageBound;
  }
});
