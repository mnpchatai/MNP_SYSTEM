// ตัวช่วยกลางของ "แดชบอร์ด" ระบบสำนักงาน (ใบสั่งงาน IT / ใบแจ้งซ่อม ใช้ร่วมกัน · โมดูลสำนักงานอื่นในอนาคตเรียกใช้ต่อได้) — ไม่มี DOM/Supabase เทสต์ที่ scripts/tests/office-dashboard.test.mjs
// ไม่ผูกชื่อโมดูลใด ๆ: ผู้เรียกส่งป้ายข้อความ ตัวจัดรูปแบบ และตัวสร้างลิงก์ (hrefOf) มาเอง · ไม่เรียกจนกว่าโมดูลจะเรียก → หน้าเดิมของใครไม่เปลี่ยนพฤติกรรม
//
// วิธีใช้ (สั้น ๆ)
//   1) ช่วงเวลา:  const range = OD.readRange(params, today)            // อ่านจาก URL (?range=month&at=2026-12-03 หรือ range=custom&from=&to=) · ไม่ถูกต้อง = เดือนปัจจุบัน + range.notice
//                 OD.rpcArgs(range) → { p_from, p_to, p_bucket }        // ส่งให้ RPC แดชบอร์ด (bucket เลือกอัตโนมัติตามความยาวช่วง ดู bucketFor)
//                 OD.rangeQuery(range, today) → { range, at? | from,to } // คีย์สำหรับสร้าง URL (ช่วงปัจจุบันไม่ใส่ at เพื่อให้ลิงก์ตามวันนี้เสมอ)
//   2) แถบตัวกรอง: OD.filterBar({ range, today, hrefOf }) → HTML   hrefOf(query) ต้องคืนลิงก์ (#/…) ของหน้านั้นพร้อมคีย์ช่วงเวลาที่ได้รับ (ผู้เรียกเติมคีย์ของตัวเอง เช่น device)
//                 ปุ่ม "กำหนดเอง" แสดงฟอร์ม 2 วันที่ (id od-custom-form) · หลังวาดหน้าเรียก OD.bindCustomForm(document, { hrefOf, go }) (ตรวจช่วงด้วย validateCustom แล้ว go(href))
//   3) ตัวเลข/กราฟ: OD.statCards([...]) · OD.lineChart({...}) · OD.stackedBarChart({...}) · OD.rankedBars({...}) · OD.dataTable({...}) · OD.card({...})
//      กราฟเป็น SVG ที่ประกอบเป็นสตริง (ไม่ใช้ไลบรารี) รับ width จากผู้เรียก (ปกติอ่านจากความกว้างหน้าจอ) · สีมาจาก CSS (.od-s1 .od-s2 .od-s3 ใช้จานสี --m500 ของโมดูล)
// วันที่ทั้งหมดเป็น YYYY-MM-DD ตามเวลาไทย (Asia/Bangkok) ใช้เครื่องคิดวันของ MNP_DATE_PICKER (modules/date-picker.js) ตัวเดียวกับทั้งระบบ
(function (root) {
  "use strict";

  const picker = () => root.MNP_DATE_PICKER;
  const esc = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  const pad = (value) => String(value).padStart(2, "0");
  const BE_OFFSET = 543;

  // ขอบเขตที่ฐานข้อมูลรับ (ตรงกับ private.office_dashboard_check_range): ตั้งแต่ 1990-01-01 ถึงไม่เกิน 2100-01-01 และยาวไม่เกิน 15 ปี (5,480 วัน)
  const MIN_DATE = "1990-01-01";
  const MAX_DATE = "2100-01-01";
  const MAX_DAYS = 5480;

  const PRESETS = Object.freeze([
    { key: "day", label: "วัน" },
    { key: "week", label: "สัปดาห์" },
    { key: "month", label: "เดือน" },
    { key: "quarter", label: "ไตรมาส" },
    { key: "year", label: "ปี" },
    { key: "custom", label: "กำหนดเอง" },
  ]);
  const PRESET_KEYS = PRESETS.map((preset) => preset.key);
  const DEFAULT_PRESET = "month";
  const INVALID_RANGE_NOTICE = "ช่วงวันที่ในลิงก์ไม่ถูกต้อง จึงแสดงเดือนปัจจุบันแทน";

  /* ---------- วันที่ ---------- */
  const isRealDate = (value) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ""));
    if (!match) return false;
    const [year, month, day] = match.slice(1).map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  };
  const inBounds = (value) => isRealDate(value) && value >= MIN_DATE && value <= MAX_DATE;
  const dayNumber = (iso) => Date.parse(`${iso}T00:00:00Z`) / 86400000;
  const daysBetween = (from, to) => Math.round(dayNumber(to) - dayNumber(from));
  const lengthDays = (from, to) => daysBetween(from, to) + 1;
  const todayIso = () => picker().todayIso();
  const isoParts = (iso) => {
    const [year, month, day] = String(iso).split("-").map(Number);
    return { year, month, day };
  };
  // วว/ดด/ปปปป (พ.ศ.)
  function formatDate(iso) {
    if (!isRealDate(iso)) return iso ? String(iso) : "—";
    const { year, month, day } = isoParts(iso);
    return `${pad(day)}/${pad(month)}/${year + BE_OFFSET}`;
  }

  /* ---------- ช่วงเวลา ---------- */
  // ช่วงของ preset ที่มีวัน at อยู่ข้างใน (สัปดาห์เริ่มวันจันทร์ ตรงกับ bucket week ของฐานข้อมูล · ไตรมาส ม.ค./เม.ย./ก.ค./ต.ค.)
  function periodOf(preset, at) {
    const p = picker();
    const { year, month } = isoParts(at);
    if (preset === "day") return { from: at, to: at };
    if (preset === "week") {
      const monday = p.shiftDays(at, -((p.weekday(at) + 6) % 7));
      return { from: monday, to: p.shiftDays(monday, 6) };
    }
    if (preset === "month") {
      const first = `${year}-${pad(month)}-01`;
      return { from: first, to: p.shiftDays(p.shiftMonths(first, 1), -1) };
    }
    if (preset === "quarter") {
      const first = `${year}-${pad(Math.floor((month - 1) / 3) * 3 + 1)}-01`;
      return { from: first, to: p.shiftDays(p.shiftMonths(first, 3), -1) };
    }
    return { from: `${year}-01-01`, to: `${year}-12-31` }; // year
  }
  // หน่วยของกราฟเลือกอัตโนมัติจากความยาวช่วง (จุดบนกราฟไม่เกิน ~45): ≤45 วัน = รายวัน · ≤190 = รายสัปดาห์ · ≤1,100 = รายเดือน · ≤2,200 = รายไตรมาส · เกินนั้น = รายปี
  // ผลที่ได้: วัน/สัปดาห์/เดือน → รายวัน · ไตรมาส → รายสัปดาห์ · ปี → รายเดือน (ฐานข้อมูลไม่รับ bucket วันเกิน 400 วัน จึงไม่เคยเลือกรายวันเกิน 45)
  function bucketFor(from, to) {
    const days = lengthDays(from, to);
    if (days <= 45) return "day";
    if (days <= 190) return "week";
    if (days <= 1100) return "month";
    if (days <= 2200) return "quarter";
    return "year";
  }
  function makeRange(preset, at, today) {
    const { from, to } = periodOf(preset, at);
    return { preset, from, to, bucket: bucketFor(from, to), isCurrent: from <= today && today <= to, notice: "" };
  }
  function makeCustom(from, to, today) {
    return { preset: "custom", from, to, bucket: bucketFor(from, to), isCurrent: from <= today && today <= to, notice: "" };
  }
  // ตรวจช่วงกำหนดเอง (ข้อความตรงกับฐานข้อมูล) · null = ใช้ได้
  function validateCustom(from, to) {
    if (!from || !to) return "กรุณาเลือกวันที่เริ่มและวันที่สิ้นสุด";
    if (!isRealDate(from) || !isRealDate(to) || from < MIN_DATE || to > MAX_DATE) return "ช่วงวันที่ไม่ถูกต้อง";
    if (from > to) return "วันที่เริ่มต้องไม่หลังวันที่สิ้นสุด";
    if (lengthDays(from, to) > MAX_DAYS) return "ช่วงวันที่ยาวเกินไป (ดูได้ไม่เกิน 15 ปีต่อครั้ง)";
    return null;
  }
  // อ่านช่วงจาก URL (params = URLSearchParams) · ไม่ใส่/ไม่ถูกต้อง = เดือนปัจจุบัน (ช่วงกำหนดเองที่ผิด มีข้อความแจ้งใน range.notice)
  function readRange(params, today = todayIso()) {
    const preset = params?.get?.("range") ?? "";
    if (preset === "custom") {
      const from = params.get("from") ?? "";
      const to = params.get("to") ?? "";
      if (validateCustom(from, to) === null) return makeCustom(from, to, today);
      return { ...makeRange(DEFAULT_PRESET, today, today), notice: INVALID_RANGE_NOTICE };
    }
    const key = PRESET_KEYS.includes(preset) ? preset : DEFAULT_PRESET;
    const at = params?.get?.("at") ?? "";
    return makeRange(key, inBounds(at) ? at : today, today);
  }
  // คีย์ใน URL ของช่วงนี้ · ช่วงที่มีวันนี้อยู่ไม่ใส่ at (ลิงก์ที่จดไว้จะตามช่วงปัจจุบันเสมอ) · ช่วงอื่นใส่วันแรกของช่วง
  function rangeQuery(range, today = todayIso()) {
    if (range.preset === "custom") return { range: "custom", from: range.from, to: range.to };
    const query = { range: range.preset };
    if (!(range.from <= today && today <= range.to)) query.at = range.from;
    return query;
  }
  const rpcArgs = (range) => ({ p_from: range.from, p_to: range.to, p_bucket: range.bucket });
  // เลื่อนช่วงไปก่อนหน้า (-1) / ถัดไป (+1) · คืน null ถ้าพ้นขอบเขตที่ฐานข้อมูลรับ · ช่วงกำหนดเองเลื่อนทีละเท่าความยาวของช่วง
  function shiftRange(range, direction, today = todayIso()) {
    const p = picker();
    if (range.preset === "custom") {
      const length = lengthDays(range.from, range.to);
      const from = p.shiftDays(range.from, direction * length);
      const to = p.shiftDays(range.to, direction * length);
      return from >= MIN_DATE && to <= MAX_DATE ? makeCustom(from, to, today) : null;
    }
    const steps = { day: ["days", 1], week: ["days", 7], month: ["months", 1], quarter: ["months", 3], year: ["months", 12] }[range.preset];
    const [unit, amount] = steps;
    const at = unit === "days" ? p.shiftDays(range.from, direction * amount) : p.shiftMonths(range.from, direction * amount);
    if (!inBounds(at)) return null;
    const next = makeRange(range.preset, at, today);
    return next.from >= MIN_DATE && next.to <= MAX_DATE ? next : null;
  }
  // ป้ายช่วงที่แสดงกลางแถบเลื่อน
  function rangeLabel(range) {
    const p = picker();
    if (range.preset === "day") return `วันที่ ${formatDate(range.from)}`;
    if (range.preset === "week") return `สัปดาห์ ${formatDate(range.from)} – ${formatDate(range.to)}`;
    if (range.preset === "month") return p.monthTitle(range.from);
    if (range.preset === "quarter") return `ไตรมาส ${Math.floor((isoParts(range.from).month - 1) / 3) + 1} ปี ${isoParts(range.from).year + BE_OFFSET}`;
    if (range.preset === "year") return `ปี ${isoParts(range.from).year + BE_OFFSET}`;
    return `${formatDate(range.from)} – ${formatDate(range.to)}`;
  }

  /* ---------- ป้ายแกนเวลา ---------- */
  // ป้ายสั้นใต้แกน: รายวัน/สัปดาห์ = d/m · รายเดือน = "ธ.ค. 69" · รายไตรมาส = "ไตร.4/69" · รายปี = "2569"
  function bucketLabel(start, bucket) {
    const { year, month, day } = isoParts(start);
    const yy = String((year + BE_OFFSET) % 100).padStart(2, "0");
    if (bucket === "day" || bucket === "week") return `${day}/${month}`;
    if (bucket === "month") return `${picker().label(start).split(" ")[1]} ${yy}`;
    if (bucket === "quarter") return `ไตร.${Math.floor((month - 1) / 3) + 1}/${yy}`;
    return String(year + BE_OFFSET);
  }
  // ป้ายเต็มตอนเอาเมาส์ชี้/อ่านออกเสียง
  function bucketTitle(start, end, bucket) {
    const { year, month } = isoParts(start);
    if (bucket === "day") return formatDate(start);
    if (bucket === "week") return `สัปดาห์ ${formatDate(start)} – ${formatDate(end)}`;
    if (bucket === "month") return picker().monthTitle(start);
    if (bucket === "quarter") return `ไตรมาส ${Math.floor((month - 1) / 3) + 1} ปี ${year + BE_OFFSET}`;
    return `ปี ${year + BE_OFFSET}`;
  }
  const BUCKET_NAMES = Object.freeze({ day: "รายวัน", week: "รายสัปดาห์", month: "รายเดือน", quarter: "รายไตรมาส", year: "รายปี" });

  /* ---------- ตัวเลข ---------- */
  const finite = (value) => (value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value));
  const formatCount = (value) => (finite(value) === null ? "—" : Math.round(finite(value)).toLocaleString("en-US"));
  // เงินบาท "฿1,234.50" (ไม่มีค่า = "—")
  const formatBaht = (value) => (finite(value) === null ? "—" : `฿${finite(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  // แกนตั้งของกราฟเงิน: เต็มบาทไม่มีทศนิยม
  const formatBahtAxis = (value) => (finite(value) === null ? "" : finite(value).toLocaleString("en-US", { maximumFractionDigits: 0 }));
  // สัดส่วนเป็นเปอร์เซ็นต์ (ส่วนหารศูนย์ = "—")
  const formatPercent = (part, whole) => (Number(whole) > 0 ? `${Math.round((Number(part) / Number(whole)) * 100)}%` : "—");

  /* ---------- แถบตัวกรองช่วงเวลา ---------- */
  // range = ผลของ readRange · hrefOf(query) = ลิงก์ของหน้านั้นพร้อมคีย์ช่วงเวลา (ผู้เรียกเติมคีย์ของตัวเอง) · today ฉีดได้เพื่อเทสต์
  function filterBar({ range, today = todayIso(), hrefOf }) {
    const link = (query, text, { active = false, label = "", className = "od-chip" } = {}) => `<a class="${className}${active ? " is-active" : ""}" href="${esc(hrefOf(query))}"${active ? ' aria-current="true"' : ""}${label ? ` aria-label="${esc(label)}"` : ""}>${text}</a>`;
    // เปลี่ยน preset: ช่วงปัจจุบันที่มีวันนี้อยู่ → ไปที่ช่วงปัจจุบันของ preset ใหม่ · ช่วงอื่น → ช่วงที่ครอบวันแรกของช่วงเดิม
    const anchor = range.from <= today && today <= range.to ? today : range.from;
    const presets = PRESETS.map((preset) => {
      const active = preset.key === range.preset;
      const query = preset.key === "custom"
        ? { range: "custom", from: range.from, to: range.to }
        : rangeQuery(makeRange(preset.key, anchor, today), today);
      return link(query, esc(preset.label), { active });
    }).join("");
    const prev = shiftRange(range, -1, today);
    const next = shiftRange(range, 1, today);
    const nextOpen = next && next.from <= today; // ไม่เลื่อนไปช่วงที่ยังไม่เริ่ม
    const arrow = (target, symbol, name) => (target
      ? link(rangeQuery(target, today), symbol, { className: "od-step", label: `${name} (${rangeLabel(target)})` })
      : `<span class="od-step is-disabled" aria-hidden="true">${symbol}</span>`);
    const custom = range.preset === "custom"
      ? `<form class="od-custom" id="od-custom-form" novalidate>
          <div class="field" data-field="from"><label for="od-from">ตั้งแต่วันที่</label><input class="input" type="date" id="od-from" name="from" value="${esc(range.from)}" min="${MIN_DATE}" max="${MAX_DATE}"></div>
          <div class="field" data-field="to"><label for="od-to">ถึงวันที่</label><input class="input" type="date" id="od-to" name="to" value="${esc(range.to)}" min="${MIN_DATE}" max="${MAX_DATE}"></div>
          <button type="submit" class="btn is-primary small">ดูช่วงนี้</button>
          <p class="od-custom-message form-message error" id="od-custom-message" role="alert" hidden></p>
        </form>`
      : "";
    return `<section class="card od-filter" aria-label="เลือกช่วงเวลา">
        <nav class="od-presets" aria-label="ช่วงเวลา">${presets}</nav>
        <div class="od-stepper">
          ${arrow(prev, "◀", "ช่วงก่อนหน้า")}
          <strong class="od-range-label" aria-live="polite">${esc(rangeLabel(range))}</strong>
          ${arrow(nextOpen ? next : null, "▶", "ช่วงถัดไป")}
          ${range.isCurrent || range.preset === "custom" ? "" : link(rangeQuery(makeRange(range.preset, today, today), today), "ช่วงปัจจุบัน", { className: "od-now" })}
        </div>
        <p class="od-bucket-note muted small">กราฟแสดง${BUCKET_NAMES[range.bucket]} · เวลาตามเขตเวลาไทย</p>
        ${range.notice ? `<p class="form-message warning" role="status">${esc(range.notice)}</p>` : ""}
        ${custom}
      </section>`;
  }

  /* ---------- การ์ดตัวเลข ---------- */
  // items = [{ label, value (ข้อความ), note?, tone? ("good" | "warn" | "bad") }]
  function statCards(items) {
    return `<ul class="od-stats">${items.map((item) => `<li class="od-stat${item.tone ? ` is-${esc(item.tone)}` : ""}"><span class="od-stat-label">${esc(item.label)}</span><strong class="od-stat-value">${esc(item.value)}</strong>${item.note ? `<span class="od-stat-note">${esc(item.note)}</span>` : ""}</li>`).join("")}</ul>`;
  }
  // กรอบหัวข้อ + เนื้อหา · hint = คำอธิบายสั้นใต้หัวข้อ
  function card({ title, hint = "", body, id = "" }) {
    return `<section class="card od-card"${id ? ` id="${esc(id)}"` : ""}><h2>${esc(title)}</h2>${hint ? `<p class="muted small">${esc(hint)}</p>` : ""}${body}</section>`;
  }
  const emptyNote = (text = "ไม่มีข้อมูลในช่วงนี้") => `<p class="od-empty muted">${esc(text)}</p>`;
  // ตารางตัวเลขสำรองใต้กราฟ (อ่านด้วยโปรแกรมอ่านจอ/มือถือได้ละเอียด) · columns = [{ label, align? }] rows = [[ข้อความ...]]
  function dataTable({ summary, columns, rows }) {
    if (!rows.length) return "";
    const head = columns.map((column) => `<th scope="col"${column.align === "right" ? ' class="od-num"' : ""}>${esc(column.label)}</th>`).join("");
    const body = rows.map((row) => `<tr>${row.map((cell, index) => `<${index === 0 ? 'th scope="row"' : "td"}${columns[index]?.align === "right" ? ' class="od-num"' : ""}>${esc(cell)}</${index === 0 ? "th" : "td"}>`).join("")}</tr>`).join("");
    return `<details class="od-table-details"><summary>${esc(summary)}</summary><div class="table-wrap"><table class="od-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div></details>`;
  }

  /* ---------- กราฟ SVG ---------- */
  // สเกลแกนตั้ง: ขั้น 1/2/2.5/5 × 10^n ให้ได้ ~4 ช่อง · integer = ขั้นเป็นจำนวนเต็ม (กราฟนับใบ)
  function niceScale(max, integer = false) {
    if (!(max > 0)) return { top: 4, step: 1, ticks: [0, 1, 2, 3, 4] };
    const raw = max / 4;
    const magnitude = 10 ** Math.floor(Math.log10(raw));
    let step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((candidate) => candidate >= raw) ?? 10 * magnitude;
    if (integer) step = Math.max(1, Math.ceil(step));
    const top = step * Math.ceil(max / step - 1e-9);
    const ticks = [];
    for (let value = 0; value <= top + step / 1000; value += step) ticks.push(Number(value.toFixed(6)));
    return { top, step, ticks };
  }
  const n1 = (value) => Number(value.toFixed(1));
  // โครงกราฟ: แกน เส้นกริด ป้ายแกน + พื้นที่วาด · คืนฟังก์ชันแปลงพิกัดและตัวช่วยชั้นต่าง ๆ
  function plotFrame({ width, height, points, scale, formatY }) {
    const labels = scale.ticks.map((tick) => formatY(tick));
    const left = Math.max(34, 12 + Math.max(...labels.map((text) => text.length)) * 7);
    const right = 14;
    const top = 12;
    const bottom = height - 30;
    const plotWidth = width - left - right;
    const plotHeight = bottom - top;
    const count = points.length;
    const slot = plotWidth / Math.max(1, count);
    const xOf = (index) => n1(left + slot * (index + 0.5)); // กึ่งกลางช่องของแต่ละ bucket (กราฟเส้นและกราฟแท่งใช้ร่วม)
    const yOf = (value) => n1(bottom - (value / scale.top) * plotHeight);
    const grid = scale.ticks.map((tick, index) => `<line class="${index === 0 ? "od-axis" : "od-grid"}" x1="${left}" x2="${width - right}" y1="${yOf(tick)}" y2="${yOf(tick)}"/><text class="od-tick" x="${left - 6}" y="${n1(yOf(tick) + 4)}" text-anchor="end">${esc(labels[index])}</text>`).join("");
    const maxLabels = Math.max(2, Math.floor(plotWidth / 54));
    const every = Math.ceil(count / maxLabels);
    const xLabels = points.map((point, index) => (index % every === 0 ? `<text class="od-tick" x="${xOf(index)}" y="${bottom + 18}" text-anchor="middle">${esc(point.label)}</text>` : "")).join("");
    return { left, right, top, bottom, plotWidth, plotHeight, slot, xOf, yOf, grid, xLabels };
  }
  const svgOpen = (width, height, label) => `<svg class="od-svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}" focusable="false">`;
  const legend = (series) => `<ul class="od-legend">${series.map((item, index) => `<li><span class="od-swatch od-s${index + 1}" aria-hidden="true"></span>${esc(item.label)}</li>`).join("")}</ul>`;
  // ข้อความที่แสดงตอนชี้จุด: "ป้าย · ชุดที่ 1 4 · ชุดที่ 2 2"
  const tipOf = (point, series, format) => `${point.title} · ${series.map((item) => `${item.label} ${format(point.values[item.key] ?? 0)}`).join(" · ")}`;

  // กราฟเส้น (นับใบตามเวลา) · points = [{ label, title, values: { <key>: number } }] · series = [{ key, label }] (ชุดที่ 1–3 ใช้สี/ลายเส้นต่างกัน)
  function lineChart({ width = 640, height = 220, points, series, formatY = formatCount, integer = true, label }) {
    const max = Math.max(0, ...points.flatMap((point) => series.map((item) => Number(point.values[item.key]) || 0)));
    const scale = niceScale(max, integer);
    const frame = plotFrame({ width, height, points, scale, formatY });
    const lines = series.map((item, index) => {
      const coords = points.map((point, i) => `${frame.xOf(i)},${frame.yOf(Number(point.values[item.key]) || 0)}`);
      const dots = points.length <= 40 ? points.map((point, i) => `<circle class="od-dot od-s${index + 1}" cx="${frame.xOf(i)}" cy="${frame.yOf(Number(point.values[item.key]) || 0)}" r="3"/>`).join("") : "";
      return `<polyline class="od-line od-s${index + 1}" points="${coords.join(" ")}" fill="none"/>${dots}`;
    }).join("");
    const hits = points.map((point, i) => `<rect class="od-hit" x="${n1(frame.xOf(i) - frame.slot / 2)}" y="${frame.top}" width="${n1(frame.slot)}" height="${n1(frame.plotHeight)}"><title>${esc(tipOf(point, series, formatY))}</title></rect>`).join("");
    return `<figure class="od-chart">${svgOpen(width, height, label)}${frame.grid}${lines}${frame.xLabels}${hits}</svg>${legend(series)}</figure>`;
  }

  // กราฟแท่งซ้อน (เงินตามเวลา) · รูปแบบข้อมูลเหมือน lineChart · แท่งแรก (ชุดที่ 1) อยู่ล่างสุด
  function stackedBarChart({ width = 640, height = 220, points, series, formatY = formatBahtAxis, formatTip = formatBaht, label }) {
    const totals = points.map((point) => series.reduce((sum, item) => sum + (Number(point.values[item.key]) || 0), 0));
    const scale = niceScale(Math.max(0, ...totals), false);
    const frame = plotFrame({ width, height, points, scale, formatY });
    const barWidth = Math.max(3, Math.min(36, frame.slot * 0.68));
    const bars = points.map((point, i) => {
      let base = 0;
      return series.map((item, index) => {
        const value = Number(point.values[item.key]) || 0;
        if (value <= 0) return "";
        const y = frame.yOf(base + value);
        const h = n1(frame.yOf(base) - y);
        base += value;
        return `<rect class="od-bar-seg od-s${index + 1}" x="${n1(frame.xOf(i) - barWidth / 2)}" y="${y}" width="${n1(barWidth)}" height="${h}"/>`;
      }).join("");
    }).join("");
    const hits = points.map((point, i) => `<rect class="od-hit" x="${n1(frame.xOf(i) - frame.slot / 2)}" y="${frame.top}" width="${n1(frame.slot)}" height="${n1(frame.plotHeight)}"><title>${esc(`${tipOf(point, series, formatTip)} · รวม ${formatTip(totals[i])}`)}</title></rect>`).join("");
    return `<figure class="od-chart">${svgOpen(width, height, label)}${frame.grid}${bars}${frame.xLabels}${hits}</svg>${legend(series)}</figure>`;
  }

  // รายการเรียงอันดับพร้อมแท่ง (แยกตามประเภท/แผนก/สาเหตุ ฯลฯ) · rows = [{ label, sub?, value (ความยาวแท่ง), text (ตัวเลขที่แสดงขวา), href? }]
  // แท่งเป็น SVG เล็ก ๆ ยืดเต็มความกว้าง (preserveAspectRatio none) ความยาวเทียบกับค่าสูงสุดของรายการ
  function rankedBars({ rows, emptyText = "ไม่มีข้อมูลในช่วงนี้", label = "" }) {
    if (!rows.length) return emptyNote(emptyText);
    const max = Math.max(0, ...rows.map((row) => Number(row.value) || 0));
    return `<ol class="od-rank"${label ? ` aria-label="${esc(label)}"` : ""}>${rows.map((row) => {
      const percent = max > 0 ? n1(((Number(row.value) || 0) / max) * 100) : 0;
      const name = row.href ? `<a href="${esc(row.href)}">${esc(row.label)}</a>` : esc(row.label);
      return `<li class="od-rank-row"><div class="od-rank-top"><span class="od-rank-name">${name}${row.sub ? ` <small class="muted">${esc(row.sub)}</small>` : ""}</span><strong class="od-rank-value">${esc(row.text)}</strong></div><svg class="od-rank-bar" viewBox="0 0 100 6" width="100%" height="6" preserveAspectRatio="none" aria-hidden="true" focusable="false"><rect class="od-rank-bg" width="100" height="6"/><rect class="od-rank-fg" width="${percent}" height="6"/></svg></li>`;
    }).join("")}</ol>`;
  }

  // ผูกฟอร์ม "กำหนดเอง" (id od-custom-form): ใช้ตัวเลือกวันที่ไทยของ MNP_DATE_PICKER · ตรวจช่วงด้วย validateCustom แล้วเรียก go(href) · ผิด = แสดงข้อความใต้ฟอร์ม ไม่เปลี่ยนหน้า
  // root = ส่วนของหน้าที่มีฟอร์มนี้ (document ก็ได้) · hrefOf เหมือน filterBar · ไม่มีฟอร์ม (ไม่ได้เลือกกำหนดเอง) = ไม่ทำอะไร
  function bindCustomForm(root_, { hrefOf, go }) {
    const form = root_?.querySelector?.("#od-custom-form");
    if (!form) return;
    form.querySelectorAll('input[type="date"]').forEach((input) => picker()?.enhance?.(input));
    const message = form.querySelector("#od-custom-message");
    const show = (text) => { if (message) { message.textContent = text ?? ""; message.hidden = !text; } };
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const from = form.querySelector('[name="from"]')?.value ?? "";
      const to = form.querySelector('[name="to"]')?.value ?? "";
      const problem = validateCustom(from, to);
      if (problem) { show(problem); return; }
      show("");
      go(hrefOf({ range: "custom", from, to }));
    });
  }

  // จุดกราฟจากอนุกรมของฐานข้อมูล: series = [{ bucket_start, bucket_end, ... }] → [{ label, title, values }] (values เลือกคีย์ที่ต้องใช้ด้วย keys)
  function seriesPoints(series, bucket, keys) {
    return (Array.isArray(series) ? series : []).map((item) => ({
      label: bucketLabel(item.bucket_start, bucket),
      title: bucketTitle(item.bucket_start, item.bucket_end, bucket),
      values: Object.fromEntries(keys.map((key) => [key, Number(item[key]) || 0])),
    }));
  }
  // ความกว้างกราฟที่เหมาะกับหน้าจอ: เว้นขอบการ์ด · ไม่แคบกว่า 280 ไม่กว้างกว่า 880
  const chartWidth = (available) => Math.max(280, Math.min(880, Math.floor((Number(available) || 640) - 56)));

  const api = {
    PRESETS, MIN_DATE, MAX_DATE, MAX_DAYS, INVALID_RANGE_NOTICE, BUCKET_NAMES,
    isRealDate, formatDate, periodOf, bucketFor, makeRange, validateCustom, readRange, rangeQuery, rpcArgs, shiftRange, rangeLabel, bucketLabel, bucketTitle,
    formatCount, formatBaht, formatBahtAxis, formatPercent,
    filterBar, bindCustomForm, statCards, card, emptyNote, dataTable, niceScale, lineChart, stackedBarChart, rankedBars, seriesPoints, chartWidth,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MNP_OFFICE_DASHBOARD = Object.freeze(api);
})(typeof window !== "undefined" ? window : globalThis);
