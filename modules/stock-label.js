// สต็อกสินค้า (โหมดทดสอบ) — ป้ายสินค้าสำหรับพิมพ์: บาร์โค้ด Code 128 (ตัวเลขล้วนใช้ชุด C ที่แน่นกว่า) และ QR ของ #/stock?goods=<id> สำหรับสินค้าที่ไม่มีบาร์โค้ด
// ขนาดป้าย 50×30 และ 60×40 มม. · พิมพ์ด้วย window.print() ผ่านกฎ @page แบบตั้งชื่อใน styles.css (stk-label-*) ที่ไม่กระทบโมดูลอื่น
// ตัวเข้ารหัสเป็นฟังก์ชันล้วน (ทดสอบที่ scripts/tests/stock-label.test.mjs) · QR ใช้ vendor/qrcode-generator เหมือนป้ายของ RubberFlow (ไม่มีไลบรารี = ไม่มี QR)
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports;

  // ความกว้างแท่ง/ช่องว่างสลับกัน (เริ่มที่แท่ง) ของสัญลักษณ์ 0–106 (103 = Start A · 104 = Start B · 105 = Start C · 106 = Stop 7 องค์ประกอบ)
  const PATTERNS = Object.freeze(("212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 "
    + "221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 "
    + "132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 "
    + "141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 "
    + "111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112").split(" "));
  const START_B = 104;
  const START_C = 105;
  const CODE_B = 100;
  const CODE_C = 99;
  const STOP = 106;

  // ข้อความ → รายการค่าสัญลักษณ์ (รวมตัวตรวจ mod 103 และ Stop) · อักขระนอก ASCII 32–126 แทนด้วย ?
  function encode128(input) {
    const text = Array.from(String(input ?? "")).map((ch) => (ch >= " " && ch <= "~" ? ch : "?")).join("");
    if (!text) return [];
    const values = [];
    const digitsOnly = /^\d+$/.test(text);
    if (digitsOnly && text.length >= 4) {
      // ตัวเลขล้วน: ชุด C สองหลักต่อหนึ่งสัญลักษณ์ · จำนวนหลักคี่ = หลักแรกใน B แล้วสลับไป C
      let at = 0;
      if (text.length % 2) { values.push(START_B, text.charCodeAt(0) - 32, CODE_C); at = 1; } else values.push(START_C);
      for (; at < text.length; at += 2) values.push(Number(text.slice(at, at + 2)));
    } else {
      values.push(START_B);
      for (const ch of text) values.push(ch.charCodeAt(0) - 32);
    }
    const sum = values.reduce((total, value, index) => total + value * (index === 0 ? 1 : index), 0);
    values.push(sum % 103, STOP);
    return values;
  }
  // ค่าสัญลักษณ์ → ลำดับความกว้างโมดูลสลับ แท่ง/ช่องว่าง
  const widthsOf = (values) => values.flatMap((value) => PATTERNS[value].split("").map(Number));
  // ถอดกลับเป็นข้อความ (ใช้ตรวจในเทสต์ว่าเข้ารหัสแล้วอ่านกลับได้และตัวตรวจถูก)
  function decode128(values) {
    if (values.at(-1) !== STOP) return null;
    const body = values.slice(0, -2);
    const check = values.at(-2);
    const sum = body.reduce((total, value, index) => total + value * (index === 0 ? 1 : index), 0);
    if (sum % 103 !== check) return null;
    let set = body[0] === START_C ? "C" : "B";
    let out = "";
    for (const value of body.slice(1)) {
      if (value === CODE_C) set = "C";
      else if (value === CODE_B) set = "B";
      else if (set === "C") out += String(value).padStart(2, "0");
      else out += String.fromCharCode(value + 32);
    }
    return out;
  }

  const attr = (value) => root.escapeHtml?.(value ?? "") ?? String(value ?? "").replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
  // SVG ของบาร์โค้ด: ขอบว่าง 10 โมดูลทั้งสองข้าง · กว้างเต็มกล่อง (preserveAspectRatio none) สูงตามกล่อง
  function barcodeSvg(text, { height = 40 } = {}) {
    const values = encode128(text);
    if (!values.length) return "";
    const quiet = 10;
    let x = quiet;
    const bars = [];
    widthsOf(values).forEach((width, index) => {
      if (index % 2 === 0) bars.push(`<rect x="${x}" y="0" width="${width}" height="${height}"/>`);
      x += width;
    });
    return `<svg class="stk-barcode" viewBox="0 0 ${x + quiet} ${height}" preserveAspectRatio="none" role="img" aria-label="${attr(`บาร์โค้ด ${text}`)}" shape-rendering="crispEdges"><g fill="#000">${bars.join("")}</g></svg>`;
  }
  function qrSvg(text) {
    try {
      if (typeof root.qrcode !== "function") return "";
      const qr = root.qrcode(0, "M");
      qr.addData(text);
      qr.make();
      return qr.createSvgTag({ cellSize: 4, margin: 1, scalable: true, title: "QR เปิดหน้าสินค้านี้" });
    } catch { return ""; }
  }

  const SIZES = Object.freeze({ "50x30": { width: 50, height: 30, label: "50 × 30 มม." }, "60x40": { width: 60, height: 40, label: "60 × 40 มม." } });
  // ลิงก์ที่ QR พาไป: หน้าสินค้าในโมดูลนี้ (กล้องมือถือเปิดได้เลย)
  const goodsLink = (goodsId, base = "") => `${base}#/stock?goods=${encodeURIComponent(goodsId)}`;
  // ป้ายหนึ่งดวง: ชื่อ · SKU · บาร์โค้ด (มี = Code 128 พร้อมตัวเลขใต้แท่ง · ไม่มี = QR)
  function labelHtml(goods, { size = "50x30", base = "" } = {}) {
    const box = SIZES[size] ?? SIZES["50x30"];
    const code = String(goods.barcode ?? "").trim();
    const mark = code ? `<div class="stk-label-code">${barcodeSvg(code)}<span class="stk-label-digits">${attr(code)}</span></div>` : `<div class="stk-label-qr">${qrSvg(goodsLink(goods.id, base))}</div>`;
    return `<div class="stk-label is-${attr(size)}" style="width:${box.width}mm;height:${box.height}mm"><div class="stk-label-name">${attr(goods.name)}</div>${goods.sku ? `<div class="stk-label-sku">${attr(goods.sku)}</div>` : ""}${mark}</div>`;
  }

  const api = { PATTERNS, SIZES, encode128, decode128, widthsOf, barcodeSvg, qrSvg, goodsLink, labelHtml };
  if (isNode) module.exports = api;
  else root.MNP_STOCK_LABEL = api;
})(typeof window !== "undefined" ? window : globalThis);
