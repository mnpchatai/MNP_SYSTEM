// NCR ↔ ผล Lab MDR ตามล็อตยาง (รอบ 1 · อ่านอย่างเดียว · เห็นเฉพาะผู้ดูแลระบบ)
//   parseLots: อ่านข้อความช่อง "ล็อต" และ "รายละเอียด" ของ NCR แบบผ่อนปรน → รายการล็อต { formula, production_date, mill, strand, raw }
//     รูปแบบที่เจ้าของงานยืนยัน (2026-12-08): รหัสสูตร-dd-mm-yy ลำดับโม่-ลำดับเส้น เช่น "B0005-19-11-26 1-2,3-1"
//     พนักงานพิมพ์ไม่เหมือนกัน จึงรับตัวคั่น/ช่องว่าง/วงเล็บแบบใดก็ได้ วันหรือเดือนหลักเดียว ปี 26 = 69 (พ.ศ. 2569) = 2026
//     เลขเดี่ยวที่ต่อท้ายวันที่ ("-1" ใน B0007-27-11-26-1(1-1)) ยังไม่ทราบความหมาย: ข้ามไป ไม่ใช้จับคู่ (ข้อความเดิมของ NCR ไม่ถูกแก้)
//     ล็อตที่ไม่มีโม่-เส้น จับคู่ระดับ สูตร + วันผลิต · ข้อความที่ไม่ใช่ล็อตยาง (รหัสสินค้า เลขที่เอกสาร) ไม่ได้ผลลัพธ์
//   cardHtml: การ์ด "ผล Lab ของล็อตนี้" จากคำตอบของ public.app_ncr_lab_lots (supabase/migrations/20270216010000_ncr_lab_lots.sql)
//   กติกาตรวจรายการล็อตตรงกับที่ RPC ตรวจซ้ำ (FORMULA_PATTERN · วันผลิต · โม่/เส้น 1–9 · ไม่เกิน MAX_LOTS)
(function (root) {
  "use strict";

  const MAX_LOTS = 30;
  const MAX_TEXT = 4000;
  // สูตร: ขึ้นต้นด้วยตัวอักษร ตามด้วยตัวอักษร/ตัวเลข รวม 2–12 ตัว (B0005, B0007) — ตรงกับ ^[A-Z][A-Z0-9]{1,11}$ ใน RPC
  const FORMULA_PATTERN = /^[A-Z][A-Z0-9]{1,11}$/;
  // ตัวอ่านเข้มกว่า RPC หนึ่งข้อ: สูตรต้องมีตัวเลขอย่างน้อยหนึ่งตัว — "PO 20/11/26", "LOT 19/11/26", "EXP 01/12/26" จึงไม่ใช่ล็อตยาง
  const FORMULA = "([A-Z](?=[A-Z0-9]*\\d)[A-Z0-9]{1,11})";
  const SEP = "[\\s\\-_/.]";
  // สูตร ตัวคั่น วัน ตัวคั่น เดือน ตัวคั่น ปี (2 หรือ 4 หลัก) — ตัวเลขต้องไม่ติดกับตัวเลขอื่น (B005-02-190-… จึงไม่ใช่วันที่)
  const HEAD = new RegExp(`(?<![A-Z0-9])${FORMULA}${SEP}+(\\d{1,2})${SEP}+(\\d{1,2})${SEP}+(\\d{4}|\\d{2})(?!\\d)`, "g");
  // รูปแบบป้ายล็อตของหน้า Lab: ddmmyy-สูตร[-โม่[-เส้น]] (เช่น 191126-B0005-1-2)
  const LAB_LABEL = new RegExp(`(?<![A-Z0-9])(\\d{2})(\\d{2})(\\d{2})-${FORMULA}(?:-([1-9])-([1-9]))?(?![A-Z0-9])`, "g");
  // คู่ โม่-เส้น ถัดจากวันที่: คั่นด้วยช่องว่าง จุลภาค วงเล็บ ขีด ฯลฯ · เลขที่สาม (ชิ้นทดสอบ) ถ้ามีถูกข้าม
  const PAIR = /^[\s,;()[\]/+&-]*([1-9])\s*-\s*([1-9])(?:\s*-\s*[1-9])?(?![\d-])/;
  // เลขเดี่ยวที่ต่อท้ายวันที่ทันที (ยังไม่ทราบความหมาย): "-1(" "-1 " "-2," หรือจบข้อความ · "-2-1-1" = เลขเดี่ยว 2 ตามด้วยคู่ 1-1
  const EXTRA = /^\s*-\s*\d(?=\s*-\s*[1-9]\s*-\s*[1-9](?![\d-])|[\s(,;]|$)/;

  function normalize(text) {
    return String(text ?? "").slice(0, MAX_TEXT).replace(/[‐‑–—−]/g, "-").toUpperCase();
  }

  // ปี 2 หลัก: 43–99 = พ.ศ. 25xx (69 → 2026) นอกนั้น ค.ศ. 20xx · ปี 4 หลัก: ตั้งแต่ 2400 = พ.ศ.
  function toYear(text) {
    const value = Number(text);
    if (text.length === 4) return value >= 2400 ? value - 543 : value;
    return value >= 43 ? 1957 + value : 2000 + value;
  }
  function toDate(day, month, yearText) {
    const d = Number(day);
    const m = Number(month);
    const y = toYear(String(yearText));
    if (!(y >= 2000 && y <= 2099) || m < 1 || m > 12 || d < 1) return null;
    const check = new Date(Date.UTC(y, m - 1, d));
    if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
    return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }

  const lotKey = (lot) => [lot.formula, lot.production_date, lot.mill ?? "", lot.strand ?? ""].join("|");

  // ล็อตของข้อความหนึ่งช่อง ตามลำดับที่พิมพ์
  function parseText(text) {
    const value = normalize(text);
    const heads = [];
    for (const match of value.matchAll(HEAD)) {
      const date = toDate(match[2], match[3], match[4]);
      if (date) heads.push({ at: match.index, end: match.index + match[0].length, formula: match[1], date });
    }
    const lots = [];
    heads.forEach((head, index) => {
      const stop = heads[index + 1]?.at ?? value.length;
      let rest = value.slice(head.end, stop);
      let used = head.end;
      const extra = EXTRA.exec(rest);
      if (extra) { rest = rest.slice(extra[0].length); used += extra[0].length; }
      const pairs = [];
      for (let pair = PAIR.exec(rest); pair && pairs.length < MAX_LOTS; pair = PAIR.exec(rest)) {
        pairs.push({ mill: Number(pair[1]), strand: Number(pair[2]) });
        rest = rest.slice(pair[0].length);
        used += pair[0].length;
      }
      const raw = value.slice(head.at, used).trim();
      if (!pairs.length) lots.push({ formula: head.formula, production_date: head.date, mill: null, strand: null, raw });
      pairs.forEach((pair) => lots.push({ formula: head.formula, production_date: head.date, mill: pair.mill, strand: pair.strand, raw }));
    });
    for (const match of value.matchAll(LAB_LABEL)) {
      const date = toDate(match[1], match[2], match[3]);
      // ป้ายของ Lab ที่ทับกับรูปแบบหลัก (สูตร-วัน-เดือน-ปี) ถูกอ่านไปแล้ว
      if (!date || heads.some((head) => match.index < head.end && match.index + match[0].length > head.at)) continue;
      lots.push({ formula: match[4], production_date: date, mill: match[5] ? Number(match[5]) : null, strand: match[6] ? Number(match[6]) : null, raw: match[0] });
    }
    return lots;
  }

  // ล็อตของ NCR หนึ่งใบ: ช่องล็อตก่อน แล้วรายละเอียด ไม่ซ้ำ · ล็อตระดับวันผลิตถูกตัดออกเมื่อสูตร+วันเดียวกันมีโม่-เส้นแล้ว
  function parseLots(lotNo, description) {
    const seen = new Set();
    const all = [];
    for (const lot of [...parseText(lotNo), ...parseText(description)]) {
      const key = lotKey(lot);
      if (seen.has(key)) continue;
      seen.add(key);
      all.push(lot);
    }
    const detailed = new Set(all.filter((lot) => lot.mill !== null).map((lot) => `${lot.formula}|${lot.production_date}`));
    return all.filter((lot) => lot.mill !== null || !detailed.has(`${lot.formula}|${lot.production_date}`)).slice(0, MAX_LOTS);
  }

  // รายการที่ส่งให้ RPC (ไม่มี raw)
  const payload = (lots) => lots.map((lot) => ({ formula: lot.formula, production_date: lot.production_date, mill: lot.mill, strand: lot.strand }));

  /* ---------- การ์ด "ผล Lab ของล็อตนี้" ---------- */
  const LEVELS = Object.freeze({
    match: Object.freeze({ label: "มีผล Lab", tone: "success" }),
    near: Object.freeze({ label: "ใกล้เคียง", tone: "warning" }),
    none: Object.freeze({ label: "ยังไม่มีผล Lab", tone: "muted" }),
  });
  const PART_LABELS = Object.freeze({ F1: "ทดสอบการสุกของยาง (F1)", F2: "ทดสอบการพองตัวของยาง (F2)" });
  const PART_UNITS = Object.freeze({ F1: "dNm", F2: "N.m" });

  const ddmmyy = (date) => `${date.slice(8, 10)}${date.slice(5, 7)}${date.slice(2, 4)}`;
  const pairText = (mill, strand) => `โม่ ${mill} เส้น ${strand}`;
  function lotText(lot, formatDate) {
    return [lot.formula, `ผลิต ${formatDate(lot.production_date)}`, lot.mill === null || lot.mill === undefined ? "" : pairText(lot.mill, lot.strand)].filter(Boolean).join(" · ");
  }
  const number = (value) => (value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value));

  // ลิงก์ไปกราฟของล็อตในหน้า Lab (#/lab?module=mdr&part=…&formula=…&lot=ddmmyy-สูตร[-โม่-เส้น]) · ใกล้เคียง = ระดับวันผลิต
  function labUrl(item, routeUrl) {
    if (typeof routeUrl !== "function" || item.level === "none" || !item.lab_formula || (item.level === "near" && item.near?.kind !== "lots")) return "";
    const exact = item.level === "match" && item.mill !== null && item.mill !== undefined;
    const lot = [ddmmyy(item.production_date), item.lab_formula, ...(exact ? [item.mill, item.strand] : [])].join("-");
    const part = (item.parts ?? []).find((row) => row.tests > 0)?.part ?? "F1";
    return routeUrl({ part, formula: item.lab_formula, lot });
  }

  function partHtml(row, context) {
    const { escapeHtml, formatTorque, formatClock } = context;
    const ml = number(row.ml);
    const mh = number(row.mh);
    const unit = PART_UNITS[row.part] ?? "";
    const skipped = Number(row.not_cured ?? 0) + Number(row.no_swell ?? 0);
    const flags = [
      Number(row.not_cured) > 0 ? `ยางไม่สุก ${row.not_cured} ครั้ง` : "",
      Number(row.no_swell) > 0 ? `ยางไม่พองตัว ${row.no_swell} ครั้ง` : "",
    ].filter(Boolean);
    const values = [
      ["ML", formatTorque(ml, row.part)],
      ["MH", formatTorque(mh, row.part)],
      [`MH−ML (${unit})`, formatTorque(ml === null || mh === null ? null : mh - ml, row.part)],
      ["t90 (นาที:วินาที)", formatClock(number(row.t90_s))],
    ];
    return `<div class="ncr-lab-part">
        <p class="ncr-lab-part-title">${escapeHtml(PART_LABELS[row.part] ?? row.part)} <span class="muted">· เฉลี่ย ${escapeHtml(String(row.tests))} ครั้ง</span>${flags.length ? ` <span class="ncr-lab-flag"${skipped ? ' title="ครั้งเหล่านี้ไม่นับใน t90 เหมือนหน้า Lab"' : ""}>${escapeHtml(flags.join(" · "))}</span>` : ""}</p>
        <dl class="ncr-lab-values">${values.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl>
      </div>`;
  }

  function nearText(item) {
    if (item.near?.kind === "formula") {
      const close = (item.near.formulas ?? []).map((found) => `${found.formula} (${Number(found.tests) > 0 ? `วันผลิตนี้มีผล ${found.tests} ครั้ง` : "วันผลิตนี้ยังไม่มีผล"})`);
      return `Lab ไม่มีสูตร ${item.formula} · สูตรที่ใกล้เคียง: ${close.join(", ")} · ระบบไม่แก้ข้อความให้ กรุณาตรวจกับผู้ออก NCR`;
    }
    const lots = (item.near?.lots ?? []).map((lot) => pairText(lot.mill, lot.strand));
    return lots.length
      ? `วันผลิตนี้ Lab มีผลของ ${lots.join(", ")} แต่ไม่มี ${pairText(item.mill, item.strand)}`
      : `วันผลิตนี้ Lab มีผล ${item.near?.tests ?? 0} ครั้ง แต่ยังไม่ระบุโม่-เส้น`;
  }

  function itemHtml(item, context) {
    const { escapeHtml, formatDate, routeUrl } = context;
    const level = LEVELS[item.level] ?? LEVELS.none;
    const url = labUrl(item, routeUrl);
    const body = item.level === "match"
      ? (item.parts ?? []).filter((row) => row.tests > 0).map((row) => partHtml(row, context)).join("")
      : item.level === "near" ? `<p class="ncr-lab-note">${escapeHtml(nearText(item))}</p>` : "";
    return `<li class="ncr-lab-lot" data-level="${escapeHtml(item.level)}">
        <div class="ncr-lab-lot-head">
          <span class="ncr-lab-chip">${escapeHtml(lotText(item, formatDate))}</span>
          <span class="badge ncr-lab-status ncr-lab-status--${level.tone}">${escapeHtml(level.label)}</span>
          ${url ? `<a class="ncr-lab-link" href="${escapeHtml(url)}">${item.level === "match" ? "เปิดกราฟใน Lab" : "เปิดผลของวันผลิตนี้ใน Lab"} ›</a>` : ""}
        </div>${body}
      </li>`;
  }

  // items = คำตอบของ app_ncr_lab_lots (ลำดับเดียวกับที่ส่ง) · ไม่มีล็อต = ไม่มีการ์ด
  function cardHtml(items, context) {
    if (!Array.isArray(items) || !items.length) return "";
    return `<h2>ผล Lab ของล็อตนี้ <span class="badge ncr-lab-admin" title="รอบทดลอง: เห็นเฉพาะผู้ดูแลระบบ (Admin) ผู้ใช้อื่นเห็น NCR เหมือนเดิม">เฉพาะ Admin</span></h2>
      <p class="ncr-lab-intro muted">ล็อตที่ระบบอ่านได้จากช่องล็อตและรายละเอียด (ข้อความเดิมของ NCR ไม่ถูกแก้)</p>
      <ul class="ncr-lab-lots">${items.map((item) => itemHtml(item, context)).join("")}</ul>`;
  }

  const api = { MAX_LOTS, FORMULA_PATTERN, LEVELS, parseText, parseLots, payload, lotKey, lotText, labUrl, nearText, cardHtml };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MNP_NCR_LAB_LOTS = api;
})(typeof window !== "undefined" ? window : globalThis);
