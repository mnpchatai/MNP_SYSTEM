import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

// ตัวอ่านภาพกล้องของ dialog สแกน RubberFlow (modules/rubberflow-scanner.js): Code 39 ไล่เส้นแนวนอน + jsQR ที่ vendor ไว้ + เลือกตัวอ่านของเบราว์เซอร์
function load(extra = {}, { jsqr = true } = {}) {
  const context = vm.createContext({ escapeHtml: (value) => String(value ?? ""), URL, URLSearchParams, ...extra });
  context.window = context;
  for (const file of ["vendor/qrcode-generator/qrcode.js", ...(jsqr ? ["vendor/jsqr/jsQR.js"] : []), "modules/rubberflow-ui.js", "modules/rubberflow-scanner.js"]) {
    vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
  }
  return context;
}

// วาด Code 39 แบบเดียวกับ ui.barcode (แคบ 1 กว้าง 2.6 ช่องระหว่างตัว 1) เป็นแถวความสว่าง unit พิกเซลต่อแท่งแคบ
function code39Row(context, text, { unit = 3, quiet = 30, blur = false, dark = 30, light = 220 } = {}) {
  const table = context.MNP_RUBBERFLOW_UI.CODE39;
  const widths = [];
  for (const [index, char] of ["*", ...text, "*"].entries()) {
    if (index > 0) widths.push([false, 1]);
    [...table[char]].forEach((size, at) => widths.push([at % 2 === 0, size === "w" ? 2.6 : 1]));
  }
  const row = [];
  for (let i = 0; i < quiet; i += 1) row.push(light);
  let x = 0;
  const end = widths.reduce((sum, [, width]) => sum + width, 0) * unit;
  const darkAt = (pos) => { let acc = 0; for (const [isDark, width] of widths) { acc += width * unit; if (pos < acc) return isDark; } return false; };
  for (x = 0; x < end; x += 1) row.push(darkAt(x + 0.5) ? dark : light);
  for (let i = 0; i < quiet; i += 1) row.push(light);
  if (!blur) return Uint8ClampedArray.from(row);
  return Uint8ClampedArray.from(row.map((value, i) => Math.round(((row[i - 1] ?? value) + value * 2 + (row[i + 1] ?? value)) / 4)));
}
// แถวเดียวกันซ้ำเป็นภาพ RGBA สูง height (บาร์โค้ดอยู่ช่วง top..bottom ส่วนที่เหลือสีขาว)
function imageOf(row, height, top = 0, bottom = height) {
  const width = row.length;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = top; y < bottom; y += 1) for (let x = 0; x < width; x += 1) data.set([row[x], row[x], row[x], 255], (y * width + x) * 4);
  return { data, width, height };
}

test("Code 39 drawn like the traveler tag is read back from one image row, at several sizes and when blurred", () => {
  const context = load();
  const { decodeCode39Row } = context.MNP_RUBBERFLOW_SCANNER;
  for (const code of ["FG-2412-0001", "MX-241209-01", "RM-NBR-001", "WO 1/2+3$%."]) {
    for (const unit of [2, 3, 5]) assert.equal(decodeCode39Row(code39Row(context, code, { unit })), code, `${code} @${unit}px`);
    assert.equal(decodeCode39Row(code39Row(context, code, { unit: 4, blur: true })), code, `${code} blurred`);
  }
});

test("a label held upside down (row read right to left) still gives the code in the right order", () => {
  const context = load();
  const row = code39Row(context, "FG-2412-0001");
  assert.equal(context.MNP_RUBBERFLOW_SCANNER.decodeCode39Row(Uint8ClampedArray.from([...row].reverse())), "FG-2412-0001");
});

test("plain, low-contrast or broken rows give no code instead of a wrong one", () => {
  const context = load();
  const { decodeCode39Row } = context.MNP_RUBBERFLOW_SCANNER;
  assert.equal(decodeCode39Row(new Uint8ClampedArray(400).fill(200)), null, "blank");
  assert.equal(decodeCode39Row(code39Row(context, "FG-1", { dark: 120, light: 150 })), null, "too little contrast");
  const row = code39Row(context, "FG-2412-0001");
  assert.equal(decodeCode39Row(row.slice(0, Math.floor(row.length * 0.6))), null, "stop character cut off");
  const noise = Uint8ClampedArray.from({ length: 900 }, (_, i) => ((i * 7919) % 13 < 6 ? 20 : 230));
  assert.equal(decodeCode39Row(noise), null, "random stripes");
});

test("a camera frame needs the same text on two rows, so one lucky row is not enough", () => {
  const context = load();
  const { decodeCode39Image } = context.MNP_RUBBERFLOW_SCANNER;
  const row = code39Row(context, "MX-241209-01");
  assert.equal(decodeCode39Image(imageOf(row, 240, 90, 150)), "MX-241209-01");
  assert.equal(decodeCode39Image(imageOf(row, 480, 240, 241)), null, "a single row out of 480");
  assert.equal(decodeCode39Image({ data: new Uint8ClampedArray(0), width: 0, height: 0 }), null);
});

test("the vendored jsQR reads the QR the traveler tag prints (full scan link), and scanCodeOf turns it into the code", () => {
  const context = load();
  const link = "https://pilot.example/MNP_SYSTEM/#/rubberflow?scan=FG-2412-0001";
  const qr = context.qrcode(0, "M");
  qr.addData(link);
  qr.make();
  const cell = 4;
  const margin = 4;
  const modules = qr.getModuleCount();
  const size = (modules + margin * 2) * cell;
  const data = new Uint8ClampedArray(size * size * 4).fill(255);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const row = Math.floor(y / cell) - margin;
      const col = Math.floor(x / cell) - margin;
      if (row >= 0 && col >= 0 && row < modules && col < modules && qr.isDark(row, col)) data.set([0, 0, 0, 255], (y * size + x) * 4);
    }
  }
  const found = context.jsQR(data, size, size, { inversionAttempts: "dontInvert" });
  assert.equal(found?.data, link);
  vm.runInContext(fs.readFileSync("modules/rubberflow-derive.js", "utf8"), context, { filename: "modules/rubberflow-derive.js" });
  assert.equal(context.MNP_RUBBERFLOW_DERIVE.scanCodeOf(found.data), "FG-2412-0001");
});

test("jsQR is vendored unchanged with its Apache-2.0 licence and is not loaded on every page", () => {
  assert.match(fs.readFileSync("vendor/jsqr/LICENSE", "utf8"), /Apache License\s+Version 2\.0/);
  const readme = fs.readFileSync("vendor/jsqr/README.md", "utf8");
  assert.match(readme, /1\.4\.0/);
  // ไฟล์ตรงกับ dist/jsQR.js ของ npm (hash ใน README · checkout บน Windows เป็น CRLF จึงเทียบแบบ LF)
  const sha = createHash("sha256").update(fs.readFileSync("vendor/jsqr/jsQR.js", "utf8").replace(/\r\n/g, "\n")).digest("hex");
  assert.ok(readme.includes(sha), `jsQR.js sha256 ${sha} is the one in README`);
  const html = fs.readFileSync("index.html", "utf8");
  assert.doesNotMatch(html, /vendor\/jsqr/, "loaded only when the camera is opened");
  const scanner = html.indexOf("modules/rubberflow-scanner.js");
  assert.ok(scanner > html.indexOf("modules/rubberflow-ui.js") && scanner < html.indexOf("modules/rubberflow-documents.js"), "after the CODE39 table, before the scan dialog");
});

test("jsQR is fetched next to the modules folder with the page's ?v=, so the harness and the live site both find it", () => {
  const context = load();
  const { jsQrUrl } = context.MNP_RUBBERFLOW_SCANNER;
  assert.equal(jsQrUrl("https://pilot.example/MNP_SYSTEM/modules/rubberflow-scanner.js?v=abc"), "https://pilot.example/MNP_SYSTEM/vendor/jsqr/jsQR.js?v=abc");
  assert.equal(jsQrUrl("http://localhost:5181/modules/rubberflow-scanner.js"), "http://localhost:5181/vendor/jsqr/jsQR.js");
  assert.equal(jsQrUrl(""), "./vendor/jsqr/jsQR.js");
});

test("the browser's BarcodeDetector is used only when it can read QR; otherwise jsQR then Code 39 read a canvas frame", async () => {
  const frames = [];
  // canvas จำลอง: drawImage ไม่วาดจริง (บันทึกขนาด) · getImageData คืนส่วนของภาพตั้งต้น (นอกภาพ = สีขาว)
  const canvasFor = (image) => ({
    width: 0, height: 0,
    getContext: () => ({
      drawImage: (...args) => frames.push(args.slice(1)),
      getImageData: (left, top, width, height) => {
        const data = new Uint8ClampedArray(width * height * 4).fill(255);
        for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
          if (top + y < image.height && left + x < image.width) data.set(image.data.subarray(((top + y) * image.width + left + x) * 4, ((top + y) * image.width + left + x) * 4 + 4), (y * width + x) * 4);
        }
        return { data, width, height };
      },
    }),
  });
  // ตัวอ่านของเบราว์เซอร์ที่อ่าน QR ได้
  class Native {
    static async getSupportedFormats() { return ["qr_code", "code_39"]; }
    constructor(options) { Native.formats = options.formats; }
    async detect() { return [{ rawValue: "FROM-NATIVE" }]; }
  }
  const native = load({ BarcodeDetector: Native });
  const nativeDetector = await native.MNP_RUBBERFLOW_SCANNER.createDetector();
  assert.equal(nativeDetector.native, true);
  assert.deepEqual([...Native.formats], ["qr_code", "code_39"]);
  assert.equal(await nativeDetector.detect({}), "FROM-NATIVE");

  // Chrome บน Windows: มี BarcodeDetector แต่ไม่รองรับรูปแบบใดเลย → jsQR (โหลดไว้แล้ว) + Code 39
  class Empty { static async getSupportedFormats() { return []; } }
  const context = load({ BarcodeDetector: Empty });
  const row = code39Row(context, "RM-NBR-001");
  context.document = { createElement: () => canvasFor(imageOf(row, 1080, 400, 700)) };
  const fallback = await context.MNP_RUBBERFLOW_SCANNER.createDetector();
  assert.equal(fallback.native, false);
  assert.equal(await fallback.detect({ videoWidth: 0, videoHeight: 0 }), null, "video not ready yet");
  assert.equal(await fallback.detect({ videoWidth: 1920, videoHeight: 1080 }), "RM-NBR-001");
  assert.deepEqual(frames.at(-1).slice(2), [960, 540], "frame scaled down before decoding");

  // jsQR โหลดไม่ได้ (เช่น ออฟไลน์) = ยังอ่าน Code 39 ได้ ไม่ throw
  const offline = load({}, { jsqr: false });
  const scripts = [];
  offline.document = {
    head: { append: (script) => { scripts.push(script); script.onerror(); } },
    createElement: (tag) => (tag === "script" ? { remove() {} } : canvasFor(imageOf(code39Row(offline, "FG-1"), 480, 100, 300))),
  };
  const noQr = await offline.MNP_RUBBERFLOW_SCANNER.createDetector();
  assert.equal(scripts.length, 1);
  assert.match(scripts[0].src, /vendor\/jsqr\/jsQR\.js$/);
  assert.equal(await noQr.detect({ videoWidth: 640, videoHeight: 480 }), "FG-1");
});
