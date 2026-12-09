// RubberFlow MES — ตัวอ่าน QR / บาร์โค้ดจากภาพกล้อง ให้ dialog สแกน (modules/rubberflow-documents.js) ใช้ได้ทุกเบราว์เซอร์
// มี BarcodeDetector ที่อ่าน QR ได้ (Android Chrome, macOS) = ใช้ของเบราว์เซอร์ · ไม่มี (iPhone Safari, Chrome/Edge บน Windows) =
// อ่าน QR ด้วย vendor/jsqr (โหลดเมื่อกดเปิดกล้องครั้งแรก) แล้วอ่าน Code 39 บนป้าย (ui.barcode · modules/rubberflow-ui.js) ด้วยการไล่เส้นแนวนอนของภาพ
// โหลดหลัง modules/rubberflow-ui.js (ใช้ตาราง CODE39 ตัวเดียวกับที่วาดบาร์โค้ด) · ลงทะเบียนใน window.MNP_RUBBERFLOW_SCANNER
(function (root) {
  const NATIVE_FORMATS = ["qr_code", "code_39", "code_128", "ean_13"];
  // jsQR อ่านภาพที่ย่อด้านยาวไม่เกิน QR_SIDE (เร็วพอบนมือถือ) · Code 39 อ่านแถวจากภาพเต็มไม่เกิน FULL_SIDE
  // (ย่อภาพแล้วแท่งแคบเหลือ 1–2 px ขอบเบลอจนแยกแคบ/กว้างไม่ออก ลองกับป้ายจริงใน harness 2026-12-09)
  const QR_SIDE = 960;
  const FULL_SIDE = 1920;
  // jsQR อยู่โฟลเดอร์ vendor ข้างโฟลเดอร์ของไฟล์นี้ ใช้ ?v= เดียวกับไฟล์นี้ (index.html) · ใช้ได้ทั้งหน้าเว็บจริงและ harness ที่หน้าอยู่คนละ path
  const OWN_SRC = (() => { try { return root.document?.currentScript?.src ?? ""; } catch { return ""; } })();
  function jsQrUrl(ownSrc = OWN_SRC) {
    if (!ownSrc) return "./vendor/jsqr/jsQR.js";
    const own = new URL(ownSrc);
    const url = new URL("../vendor/jsqr/jsQR.js", own);
    const version = own.searchParams.get("v");
    if (version) url.searchParams.set("v", version);
    return url.href;
  }

  // ---------- Code 39 ----------
  const tables = {};
  // แบบแท่ง (n/w ของ 5 แท่ง 4 ช่อง) → ตัวอักษร จากตาราง CODE39 ที่ใช้วาดป้าย · reversed = แบบแท่งที่อ่านจากขวาไปซ้าย (ป้ายกลับหัว)
  function patternTable(reversed) {
    const key = reversed ? "reversed" : "forward";
    tables[key] ??= new Map(Object.entries(root.MNP_RUBBERFLOW_UI?.CODE39 ?? {}).map(([char, pattern]) => [reversed ? [...pattern].reverse().join("") : pattern, char]));
    return tables[key];
  }
  // แถวความสว่าง (0–255) → ช่วงมืด/สว่างต่อเนื่อง · ภาพที่ต่างระหว่างมืดสุดกับสว่างสุดน้อยเกินไป = ไม่มีบาร์โค้ด
  function runsOf(row) {
    let min = 255;
    let max = 0;
    for (const value of row) { if (value < min) min = value; if (value > max) max = value; }
    if (max - min < 48) return null;
    const threshold = (min + max) / 2;
    const runs = [];
    let dark = row[0] < threshold;
    let width = 0;
    for (const value of row) {
      const isDark = value < threshold;
      if (isDark === dark) width += 1;
      else { runs.push({ dark, width }); dark = isDark; width = 1; }
    }
    runs.push({ dark, width });
    return runs;
  }
  // ตัวอักษร 1 ตัว = 9 ช่วงเริ่มที่แท่งมืด กว้าง 3 แคบ 6 · คืน { char, unit: ความกว้างเฉลี่ยของช่วงแคบ } หรือ null
  function charAt(runs, index, reversed) {
    if (index < 0 || index + 9 > runs.length || !runs[index].dark) return null;
    const widths = runs.slice(index, index + 9).map((run) => run.width);
    const sorted = [...widths].sort((a, b) => a - b);
    const widestNarrow = sorted[5];
    const narrowestWide = sorted[6];
    if (narrowestWide < widestNarrow * 1.5) return null; // แยกแคบ/กว้างไม่ออก
    if (sorted[8] > narrowestWide * 2 || widestNarrow > sorted[0] * 2.5) return null; // ความกว้างแกว่งเกินไป
    const cut = (widestNarrow + narrowestWide) / 2;
    const char = patternTable(reversed).get(widths.map((width) => (width > cut ? "w" : "n")).join(""));
    if (!char) return null;
    return { char, unit: sorted.slice(0, 6).reduce((sum, width) => sum + width, 0) / 6 };
  }
  function decodeRuns(runs, reversed = false) {
    for (let index = 0; index < runs.length; index += 1) {
      const start = charAt(runs, index, reversed);
      if (start?.char !== "*") continue;
      // ขอบว่างหน้าบาร์โค้ด (หรือขอบภาพ) ต้องกว้างกว่าแท่งแคบหลายเท่า กันการเริ่มอ่านกลางลายอื่น
      if (index > 0 && runs[index - 1].width < start.unit * 4) continue;
      let text = "";
      let next = index + 10;
      while (next + 9 <= runs.length) {
        const gap = runs[next - 1].width;
        if (gap > start.unit * 3) break; // ช่องระหว่างตัวอักษรต้องแคบ
        const found = charAt(runs, next, reversed);
        if (!found || found.unit > start.unit * 1.6 || found.unit < start.unit / 1.6) break;
        if (found.char === "*") { if (text) return reversed ? [...text].reverse().join("") : text; break; }
        text += found.char;
        next += 10;
      }
    }
    return null;
  }
  // แถวความสว่างหนึ่งแถว → ข้อความใน Code 39 (อ่านได้ทั้งสองทิศ ป้ายกลับหัวก็อ่านได้) หรือ null
  function decodeCode39Row(row) {
    const runs = runsOf(row);
    if (!runs) return null;
    return decodeRuns(runs) ?? decodeRuns(runs, true);
  }
  // ImageData (RGBA) → ข้อความ Code 39 ที่อ่านได้ตรงกันอย่างน้อย 2 แถว (กันอ่านผิดจากแถวเดียว) หรือ null
  function decodeCode39Image(image) {
    const { data, width, height } = image;
    if (!width || !height) return null;
    return decodeCode39Lines((y) => data.subarray(y * width * 4, (y + 1) * width * 4), width, height);
  }
  // readRow(y) → RGBA ของแถว y (กว้าง width) · ไล่แถวช่วงกลางภาพ 15–85% ราว 48 แถว
  function decodeCode39Lines(readRow, width, height) {
    const counts = new Map();
    const row = new Uint8ClampedArray(width);
    const step = Math.max(1, Math.floor(height / 48));
    for (let y = Math.floor(height * 0.15); y < height * 0.85; y += step) {
      const rgba = readRow(y);
      for (let x = 0; x < width; x += 1) {
        const at = x * 4;
        row[x] = (rgba[at] * 77 + rgba[at + 1] * 150 + rgba[at + 2] * 29) >> 8;
      }
      const text = decodeCode39Row(row);
      if (!text) continue;
      const count = (counts.get(text) ?? 0) + 1;
      if (count >= 2) return text;
      counts.set(text, count);
    }
    return null;
  }

  // ---------- jsQR (โหลดเมื่อใช้ครั้งแรก) ----------
  let loading = null;
  function loadJsQr() {
    if (typeof root.jsQR === "function") return Promise.resolve(root.jsQR);
    if (loading) return loading;
    loading = new Promise((resolve, reject) => {
      const script = root.document.createElement("script");
      script.src = jsQrUrl();
      script.async = true;
      script.onload = () => {
        if (typeof root.jsQR === "function") resolve(root.jsQR);
        else { loading = null; reject(new Error("jsQR not loaded")); }
      };
      script.onerror = () => { loading = null; script.remove(); reject(new Error("jsQR not loaded")); };
      root.document.head.append(script);
    });
    return loading;
  }

  // ตัวอ่านของเบราว์เซอร์ เฉพาะเมื่ออ่าน QR ได้ (Chrome บางรุ่นมี BarcodeDetector แต่ไม่รองรับรูปแบบใดเลย)
  async function nativeDetector() {
    const Native = root.BarcodeDetector;
    if (typeof Native !== "function") return null;
    try {
      const supported = typeof Native.getSupportedFormats === "function" ? await Native.getSupportedFormats() : NATIVE_FORMATS;
      const formats = NATIVE_FORMATS.filter((format) => supported.includes(format));
      if (!formats.includes("qr_code")) return null;
      const detector = new Native({ formats });
      return { native: true, detect: async (video) => (await detector.detect(video))[0]?.rawValue ?? null };
    } catch {
      return null;
    }
  }

  // คืน { native, detect(video) → ข้อความหรือ null } · ไม่ throw: jsQR โหลดไม่ได้ = ยังอ่าน Code 39 ได้
  async function createDetector() {
    const native = await nativeDetector();
    if (native) return native;
    const jsQR = await loadJsQr().catch(() => null);
    const full = root.document.createElement("canvas");
    const fullGraphics = full.getContext("2d", { willReadFrequently: true });
    const small = root.document.createElement("canvas");
    const smallGraphics = small.getContext("2d", { willReadFrequently: true });
    const fit = (canvas, sourceWidth, sourceHeight, side) => {
      const scale = Math.min(1, side / Math.max(sourceWidth, sourceHeight));
      const width = Math.round(sourceWidth * scale);
      const height = Math.round(sourceHeight * scale);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      return [width, height];
    };
    return {
      native: false,
      detect: async (video) => {
        const sourceWidth = video.videoWidth;
        const sourceHeight = video.videoHeight;
        if (!fullGraphics || !smallGraphics || !sourceWidth || !sourceHeight) return null;
        const [width, height] = fit(full, sourceWidth, sourceHeight, FULL_SIDE);
        fullGraphics.drawImage(video, 0, 0, width, height);
        if (jsQR) {
          const [qrWidth, qrHeight] = fit(small, width, height, QR_SIDE);
          smallGraphics.drawImage(full, 0, 0, qrWidth, qrHeight);
          const image = smallGraphics.getImageData(0, 0, qrWidth, qrHeight);
          const qr = jsQR(image.data, image.width, image.height, { inversionAttempts: "dontInvert" });
          if (qr?.data) return qr.data;
        }
        return decodeCode39Lines((y) => fullGraphics.getImageData(0, y, width, 1).data, width, height);
      },
    };
  }

  root.MNP_RUBBERFLOW_SCANNER = { createDetector, decodeCode39Row, decodeCode39Image, jsQrUrl };
})(typeof window !== "undefined" ? window : globalThis);
