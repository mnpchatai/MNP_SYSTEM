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
//   4) หน้าตาแบบแดชบอร์ด (รุ่นการ์ดมีสีสัน · ทุกอย่างเป็นสตริง HTML/SVG ส่งข้อความผ่าน esc ทั้งหมด):
//        OD.heroCard({ title, hint, filter, figures:[{label,value,note}], chart, subs:[{icon,tone,label,value}] })   การ์ดใหญ่: ตัวกรอง + ตัวเลขใหญ่ + กราฟ + ตัวเลขย่อย
//             ใส่ตัวกรองในการ์ดด้วย OD.filterBar({ range, today, hrefOf, embedded: true }) แล้วส่งเป็น filter
//        OD.curveChart({ width, points, series, formatY, integer, label })   กราฟเส้นโค้ง (monotone cubic ไม่พุ่งเกินข้อมูล) พื้นไล่สีจางลง · จุดสูงสุดของชุดที่ 1 มีวงไฮไลต์ · points/series เหมือน lineChart
//        OD.donut({ rows:[{label,value}], centerValue, centerLabel, label, unit })   โดนัท + เปอร์เซ็นต์ 3 ช่อง (มากกว่า 3 หมวด = 2 อันดับแรก + "อื่นๆ" ดู mergeTop)
//        OD.gradientCards([{ label, value, note, icon, tone: "pink"|"purple"|"sky"|"amber", textValue?, chart:{ type:"bars"|"spark"|"wave", values:[…] } }])   การ์ดไล่สีตัวหนังสือขาว + กราฟจิ๋ว
//        OD.timelineList({ rows:[{label,sub,value,text,href,icon}], emptyText, label })   รายการวงกลมสีเรียงลงมา + แถบสัดส่วน
//        OD.statTable({ label, columns:[{label,align}], rows:[[ข้อความ | { html } …]] })   ตารางหัวกรมท่า แถวสลับสี · ป้ายสี = OD.pill(text, tone) (tone: good|warn|bad|info|muted) ส่งเป็น { html: OD.pill(...) }
//        OD.panel({ title, hint, body, id }) กรอบการ์ดสีขาวมุมโค้ง · OD.miniChart({ type, values }) กราฟจิ๋ว · OD.icon(name) ไอคอนเส้น
//   5) หลังวาดหน้าเรียก OD.bindCharts(document) เพื่อให้ชี้/แตะจุดบนกราฟแล้วขึ้นค่า (ไม่เรียก = ยังมี tooltip ของเบราว์เซอร์จาก <title>)
//      ความกว้างกราฟของการ์ดใหญ่: OD.heroChartWidth(window.innerWidth)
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
  // embedded = true: คืน <div> ไม่มีกรอบการ์ด (ผู้เรียกวางไว้ในการ์ดใหญ่ของตัวเอง เช่น OD.heroCard) · ค่าเริ่มต้น = การ์ดแยกเหมือนเดิม
  function filterBar({ range, today = todayIso(), hrefOf, embedded = false }) {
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
    const open = embedded ? '<div class="od-filter is-embedded" role="group" aria-label="เลือกช่วงเวลา">' : '<section class="card od-filter" aria-label="เลือกช่วงเวลา">';
    const close = embedded ? "</div>" : "</section>";
    return `${open}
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
      ${close}`;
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
  // edge = true (กราฟเส้นโค้ง): จุดแรกอยู่ชิดแกน จุดสุดท้ายชิดขอบขวา · ปกติ = กึ่งกลางช่องของแต่ละ bucket
  function plotFrame({ width, height, points, scale, formatY, edge = false }) {
    const labels = scale.ticks.map((tick) => formatY(tick));
    const left = Math.max(34, 12 + Math.max(...labels.map((text) => text.length)) * 7);
    const right = edge ? 20 : 14;
    const top = 12;
    const bottom = height - 30;
    const plotWidth = width - left - right;
    const plotHeight = bottom - top;
    const count = points.length;
    const slot = edge ? (count > 1 ? plotWidth / (count - 1) : plotWidth) : plotWidth / Math.max(1, count);
    const xOf = edge
      ? (index) => n1(count > 1 ? left + slot * index : left + plotWidth / 2)
      : (index) => n1(left + slot * (index + 0.5)); // กึ่งกลางช่องของแต่ละ bucket (กราฟเส้นและกราฟแท่งใช้ร่วม)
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

  /* ---------- หน้าตาแบบแดชบอร์ด (การ์ดมีสีสัน) ---------- */
  // ไอคอนเส้น 24x24 (currentColor) · ชื่อที่ไม่รู้จัก = วงกลมว่าง
  const ICONS = Object.freeze({
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/>',
    hourglass: '<path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9"/>',
    flame: '<path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-6 1-9z"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
    coin: '<circle cx="12" cy="12" r="9"/><path d="M14.5 9c-.6-1-1.5-1.3-2.5-1.3-1.5 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1 0-2-.4-2.5-1.3M12 6v1.5M12 16.5V18"/>',
    wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
    archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10h14V9M10 13h4"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    doc: '<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h6M9 17h6"/>',
    alert: '<path d="M12 3 2 20h20zM12 10v4M12 17v.5"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-6 6.5-6s6.5 2.5 6.5 6M16 5a3.5 3.5 0 0 1 0 7M21.5 20c0-2.5-1.5-4.5-4-5.5"/>',
    monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    trend: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
  });
  const icon = (name) => `<svg class="od-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name] ?? '<circle cx="12" cy="12" r="9"/>'}</svg>`;

  let uidSeq = 0;
  const nextUid = () => `od${(uidSeq += 1)}`; // รหัส gradient/clip ของ SVG ต้องไม่ซ้ำกันในหน้าเดียว
  const sum = (values) => values.reduce((total, value) => total + (Number(value) || 0), 0);

  // เส้นโค้ง monotone cubic (Fritsch–Carlson): ผ่านทุกจุดและไม่พุ่งเกินค่าสูง/ต่ำสุดของข้อมูล (พื้นที่ใต้เส้นจึงไม่ทะลุเส้นฐาน)
  // coords = [[x, y], ...] x ต้องเรียงจากน้อยไปมาก · คืนสตริง path ("M…C…")
  function smoothPath(coords) {
    const count = coords.length;
    if (!count) return "";
    if (count === 1) return `M${coords[0][0]},${coords[0][1]}`;
    const dx = [];
    const slope = [];
    for (let i = 0; i < count - 1; i += 1) {
      dx.push(coords[i + 1][0] - coords[i][0] || 1);
      slope.push((coords[i + 1][1] - coords[i][1]) / dx[i]);
    }
    const tangent = [slope[0]];
    for (let i = 1; i < count - 1; i += 1) tangent.push(slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2);
    tangent.push(slope[count - 2]);
    for (let i = 0; i < count - 1; i += 1) {
      if (slope[i] === 0) { tangent[i] = 0; tangent[i + 1] = 0; continue; }
      const a = tangent[i] / slope[i];
      const b = tangent[i + 1] / slope[i];
      const length = a * a + b * b;
      if (length > 9) {
        const tau = 3 / Math.sqrt(length);
        tangent[i] = tau * a * slope[i];
        tangent[i + 1] = tau * b * slope[i];
      }
    }
    let path = `M${coords[0][0]},${coords[0][1]}`;
    for (let i = 0; i < count - 1; i += 1) {
      const [x0, y0] = coords[i];
      const [x1, y1] = coords[i + 1];
      path += `C${n1(x0 + dx[i] / 3)},${n1(y0 + (tangent[i] * dx[i]) / 3)},${n1(x1 - dx[i] / 3)},${n1(y1 - (tangent[i + 1] * dx[i]) / 3)},${x1},${y1}`;
    }
    return path;
  }

  // กราฟเส้นโค้งพื้นไล่สี (การ์ดใหญ่) · points = [{ label, title, values }] · series = [{ key, label }] (1–3 ชุด)
  // ชี้/แตะแต่ละช่วงเวลา = ขึ้นค่าของทุกชุด (data-tip + <title>) · จุดสูงสุดของชุดที่ 1 มีวงไฮไลต์ถาวร · ไม่มีข้อมูลสักจุด = ยังวาดกรอบ ไม่ error
  function curveChart({ width = 560, height = 240, points, series, formatY = formatCount, integer = true, label, uid = "" }) {
    const id = uid || nextUid();
    const valueOf = (point, item) => Number(point.values[item.key]) || 0;
    const max = Math.max(0, ...points.flatMap((point) => series.map((item) => valueOf(point, item))));
    const scale = niceScale(max, integer);
    const frame = plotFrame({ width, height, points, scale, formatY, edge: true });
    const defs = series.map((item, index) => `<linearGradient id="${id}-g${index + 1}" x1="0" y1="0" x2="0" y2="1"><stop class="od-fade-a od-s${index + 1}" offset="0"/><stop class="od-fade-b od-s${index + 1}" offset="1"/></linearGradient>`).join("");
    const layers = series.map((item, index) => {
      const coords = points.map((point, i) => [frame.xOf(i), frame.yOf(valueOf(point, item))]);
      const line = smoothPath(coords);
      const area = coords.length > 1 ? `${line}L${coords[coords.length - 1][0]},${frame.bottom}L${coords[0][0]},${frame.bottom}Z` : "";
      return `${area ? `<path class="od-area od-s${index + 1}" d="${area}" fill="url(#${id}-g${index + 1})"/>` : ""}<path class="od-curve-line od-s${index + 1}" d="${line}" fill="none"/>`;
    }).join("");
    // จุดสูงสุดของชุดที่ 1 (ต้องมีค่ามากกว่าศูนย์)
    let peak = -1;
    if (series.length && max > 0) {
      let best = 0;
      points.forEach((point, i) => { const value = valueOf(point, series[0]); if (value > best) { best = value; peak = i; } });
    }
    const peakMark = peak >= 0 && valueOf(points[peak], series[0]) > 0
      ? `<circle class="od-peak-halo od-s1" cx="${frame.xOf(peak)}" cy="${frame.yOf(valueOf(points[peak], series[0]))}" r="9"/><circle class="od-peak od-s1" cx="${frame.xOf(peak)}" cy="${frame.yOf(valueOf(points[peak], series[0]))}" r="4.5"/>`
      : "";
    const half = Math.max(4, frame.slot / 2);
    const columns = points.map((point, i) => {
      const x = frame.xOf(i);
      const x0 = Math.max(frame.left, n1(x - half));
      const x1 = Math.min(width - frame.right, n1(x + half));
      const tip = tipOf(point, series, formatY);
      const dots = series.map((item, index) => `<circle class="od-dot od-s${index + 1}" cx="${x}" cy="${frame.yOf(valueOf(point, item))}" r="4"/>`).join("");
      return `<g class="od-col" data-tip="${esc(tip)}"><rect class="od-hit" x="${x0}" y="${frame.top}" width="${n1(Math.max(1, x1 - x0))}" height="${n1(frame.plotHeight)}"><title>${esc(tip)}</title></rect><line class="od-guide" x1="${x}" x2="${x}" y1="${frame.top}" y2="${frame.bottom}"/>${dots}</g>`;
    }).join("");
    return `<figure class="od-chart od-curve">${legend(series)}${svgOpen(width, height, label)}<defs>${defs}</defs>${frame.grid}${layers}${peakMark}${frame.xLabels}${columns}</svg></figure>`;
  }

  // รวมหมวดสำหรับโดนัท: ตัดค่าศูนย์ เรียงมากไปน้อย · เกิน max หมวด = เหลือ max-1 อันดับแรก + "อื่นๆ" (รวมที่เหลือ เก็บชื่อที่รวมไว้ใน merged)
  function mergeTop(rows, max = 3) {
    const list = (Array.isArray(rows) ? rows : []).map((row) => ({ ...row, value: Number(row.value) || 0 })).filter((row) => row.value > 0).sort((a, b) => b.value - a.value);
    if (list.length <= max) return list;
    const head = list.slice(0, max - 1);
    const rest = list.slice(max - 1);
    return [...head, { label: "อื่นๆ", value: sum(rest.map((row) => row.value)), merged: rest.map((row) => row.label) }];
  }
  // เปอร์เซ็นต์เป็นจำนวนเต็มที่รวมกันได้ 100 พอดี (วิธีเศษมากสุด) · ค่าที่มีแต่ปัดเหลือ 0 แสดง "<1%" (ไม่หักเศษของหมวดอื่นให้มัน)
  function sharesOf(values) {
    const list = (Array.isArray(values) ? values : []).map((value) => Math.max(0, Number(value) || 0));
    const total = sum(list);
    if (!(total > 0)) return list.map(() => 0);
    const exact = list.map((value) => (value / total) * 100);
    const base = exact.map((value) => Math.floor(value));
    let left = 100 - sum(base);
    exact.map((value, index) => ({ index, rest: value - base[index] })).sort((a, b) => b.rest - a.rest || a.index - b.index).forEach((item) => {
      if (left > 0 && list[item.index] > 0) { base[item.index] += 1; left -= 1; }
    });
    return base;
  }
  const percentLabel = (share, value) => (value > 0 && share < 1 ? "<1%" : `${share}%`);
  // โดนัท + เปอร์เซ็นต์ใต้วง · rows = [{ label, value }] · unit = หน่วยในคำอธิบายตอนชี้ ("ใบ" / "ครั้ง") · ไม่มีค่า = ข้อความว่าง
  function donut({ rows, centerValue = null, centerLabel = "ทั้งหมด", label = "", unit = "ใบ", max = 3, emptyText = "ไม่มีข้อมูลในช่วงนี้" }) {
    const parts = mergeTop(rows, max);
    const total = sum(parts.map((part) => part.value));
    if (!(total > 0)) return emptyNote(emptyText);
    const radius = 15.9155; // เส้นรอบวงพอดี 100 หน่วย: ความยาวเส้นขีดเท่ากับเปอร์เซ็นต์ตรง ๆ
    let used = 0;
    const shares = sharesOf(parts.map((part) => part.value));
    const segments = parts.map((part, index) => {
      const share = (part.value / total) * 100;
      const tip = `${part.merged ? `${part.label} (${part.merged.join(", ")})` : part.label} · ${formatCount(part.value)} ${unit} (${percentLabel(shares[index], part.value)})`;
      const piece = `<circle class="od-seg od-p${index + 1}" cx="21" cy="21" r="${radius}" fill="none" stroke-width="6" stroke-dasharray="${share.toFixed(3)} ${(100 - share).toFixed(3)}" stroke-dashoffset="${(25 - used).toFixed(3)}" data-tip="${esc(tip)}"><title>${esc(tip)}</title></circle>`;
      used += share;
      return piece;
    }).join("");
    const middle = centerValue === null ? formatCount(total) : String(centerValue);
    const legendRows = parts.map((part, index) => `<li><span class="od-sw od-p${index + 1}" aria-hidden="true"></span><strong class="od-pct">${esc(percentLabel(shares[index], part.value))}</strong><span class="od-pct-label">${esc(part.label)}</span></li>`).join("");
    return `<figure class="od-chart od-donut"><svg class="od-donut-svg" viewBox="0 0 42 42" width="176" height="176" role="img" aria-label="${esc(label)}" focusable="false"><circle class="od-seg-bg" cx="21" cy="21" r="${radius}" fill="none" stroke-width="6"/>${segments}<text class="od-donut-total" x="21" y="21.6" text-anchor="middle">${esc(middle)}</text><text class="od-donut-sub" x="21" y="26.4" text-anchor="middle">${esc(centerLabel)}</text></svg><ul class="od-pcts">${legendRows}</ul></figure>`;
  }

  // กราฟจิ๋วในการ์ดไล่สี · values = ตัวเลขตามช่วงเวลา (ยาวเกินจะรวมเป็นกลุ่มให้พอดี) · type: bars | spark | wave · ลายประกอบ (ซ่อนจากโปรแกรมอ่านจอ)
  function downsample(values, size) {
    const list = (Array.isArray(values) ? values : []).map((value) => Number(value) || 0);
    if (list.length <= size) return list;
    const out = [];
    for (let i = 0; i < size; i += 1) out.push(sum(list.slice(Math.floor((i * list.length) / size), Math.floor(((i + 1) * list.length) / size))));
    return out;
  }
  function miniChart({ type = "bars", values, uid = "" }) {
    const id = uid || nextUid();
    const width = 140;
    const height = 46;
    const list = downsample(values, type === "bars" ? 14 : 24);
    const max = Math.max(0, ...list);
    const open = `<svg class="od-mini" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" aria-hidden="true" focusable="false">`;
    if (!list.length) return `${open}<line class="od-mini-line" x1="4" x2="${width - 4}" y1="${height - 6}" y2="${height - 6}"/></svg>`;
    if (type === "bars") {
      const slot = (width - 8) / list.length;
      const barWidth = Math.max(3, slot * 0.58);
      const bars = list.map((value, i) => {
        const h = max > 0 ? Math.max(3, (value / max) * (height - 10)) : 3;
        return `<rect class="od-mini-bar${value > 0 ? "" : " is-zero"}" x="${n1(4 + slot * i + (slot - barWidth) / 2)}" y="${n1(height - 5 - h)}" width="${n1(barWidth)}" height="${n1(h)}" rx="${n1(Math.min(3, barWidth / 2))}"/>`;
      }).join("");
      return `${open}${bars}</svg>`;
    }
    const step = list.length > 1 ? (width - 12) / (list.length - 1) : 0;
    const coords = list.map((value, i) => [n1(list.length > 1 ? 6 + step * i : width / 2), n1(height - 6 - (max > 0 ? (value / max) * (height - 16) : 0))]);
    const line = smoothPath(coords);
    const last = coords[coords.length - 1];
    if (type === "wave" && coords.length > 1) {
      return `${open}<defs><linearGradient id="${id}-w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><path d="${line}L${last[0]},${height - 2}L${coords[0][0]},${height - 2}Z" fill="url(#${id}-w)"/><path class="od-mini-line" d="${line}" fill="none"/></svg>`;
    }
    return `${open}<path class="od-mini-line" d="${line}" fill="none"/><circle class="od-mini-end" cx="${last[0]}" cy="${last[1]}" r="3.2"/></svg>`;
  }

  // แถวการ์ดไล่สี (ตัวหนังสือขาว) · tone: pink | purple | sky | amber · textValue = ค่าเป็นข้อความยาว (เช่น "0 วัน 4 ชม.") ใช้ตัวอักษรเล็กลง
  function gradientCards(items) {
    const cards = items.map((item) => {
      const tone = ["pink", "purple", "sky", "amber"].includes(item.tone) ? item.tone : "sky";
      return `<li class="od-gcard is-${tone}"><div class="od-gcard-main"><span class="od-gcard-label">${icon(item.icon)}${esc(item.label)}</span><strong class="od-gcard-value${item.textValue ? " is-text" : ""}">${esc(item.value)}</strong></div><div class="od-gcard-foot"><span class="od-gcard-note">${esc(item.note ?? "")}</span>${item.chart ? `<span class="od-mini-wrap">${miniChart(item.chart)}${item.chartNote ? `<span class="od-mini-cap">${esc(item.chartNote)}</span>` : ""}</span>` : ""}</div></li>`;
    }).join("");
    return `<ul class="od-gcards">${cards}</ul>`;
  }

  // การ์ดสีขาวมุมโค้งของแดชบอร์ด (เหมือน card() แต่ใช้สไตล์ใหม่)
  function panel({ title, hint = "", body, id = "", className = "" }) {
    return `<section class="card od-panel${className ? ` ${esc(className)}` : ""}"${id ? ` id="${esc(id)}"` : ""}><h2>${esc(title)}</h2>${hint ? `<p class="muted small">${esc(hint)}</p>` : ""}${body}</section>`;
  }

  // การ์ดใหญ่: หัว "ภาพรวม" + ตัวกรอง (HTML ที่ได้จาก filterBar แบบ embedded) + ตัวเลขใหญ่ซ้าย + กราฟขวา + ตัวเลขย่อยเรียงล่าง
  // figures = [{ label, value, note? }] · subs = [{ icon, tone: "pink"|"purple"|"sky"|"amber", label, value }] · chart = HTML ของกราฟ (หรือข้อความว่าง)
  function heroCard({ title = "ภาพรวม", hint = "", filter = "", figures, chart, subs = [] }) {
    const big = figures.map((item) => `<div class="od-figure"><span class="od-figure-label">${esc(item.label)}</span><strong class="od-figure-value">${esc(item.value)}</strong>${item.note ? `<span class="od-figure-note">${esc(item.note)}</span>` : ""}</div>`).join("");
    const small = subs.length
      ? `<ul class="od-subs">${subs.map((item) => `<li class="od-sub"><span class="od-sub-icon is-${esc(item.tone || "sky")}">${icon(item.icon)}</span><span class="od-sub-text"><strong class="od-sub-value">${esc(item.value)}</strong><span class="od-sub-label">${esc(item.label)}</span></span></li>`).join("")}</ul>`
      : "";
    return `<section class="card od-panel od-hero" aria-label="${esc(title)}"><header class="od-hero-head"><h2>${esc(title)}</h2>${hint ? `<p class="muted small">${esc(hint)}</p>` : ""}</header>${filter}<div class="od-hero-body"><div class="od-figures">${big}</div><div class="od-hero-chart">${chart}</div></div>${small}</section>`;
  }

  // รายการไทม์ไลน์: วงกลมสีเรียงลงมา (เส้นเชื่อม) + ชื่อ + ตัวเลข + แถบสัดส่วน · rows = [{ label, sub?, value, text, href?, icon? }] · ไม่ใส่ icon = เลขลำดับ
  function timelineList({ rows, emptyText = "ไม่มีข้อมูลในช่วงนี้", label = "" }) {
    if (!rows.length) return emptyNote(emptyText);
    const max = Math.max(0, ...rows.map((row) => Number(row.value) || 0));
    return `<ol class="od-timeline"${label ? ` aria-label="${esc(label)}"` : ""}>${rows.map((row, index) => {
      const percent = max > 0 ? n1(((Number(row.value) || 0) / max) * 100) : 0;
      const name = row.href ? `<a href="${esc(row.href)}">${esc(row.label)}</a>` : esc(row.label);
      return `<li class="od-tl-item"><span class="od-tl-dot is-c${(index % 6) + 1}" aria-hidden="true">${row.icon ? icon(row.icon) : index + 1}</span><div class="od-tl-body"><div class="od-tl-top"><span class="od-tl-name">${name}${row.sub ? ` <small class="muted">${esc(row.sub)}</small>` : ""}</span><strong class="od-tl-value">${esc(row.text)}</strong></div><span class="od-tl-bar" aria-hidden="true"><span class="od-tl-fill is-c${(index % 6) + 1}" style="width:${percent}%"></span></span></div></li>`;
    }).join("")}</ol>`;
  }

  // ป้ายสีแบบ pill · tone: good | warn | bad | info | muted
  const pill = (text, tone = "muted") => `<span class="od-pill is-${["good", "warn", "bad", "info", "muted"].includes(tone) ? tone : "muted"}">${esc(text)}</span>`;
  // ตารางหัวกรมท่า · cell เป็นข้อความ (escape ให้) หรือ { html } (ผู้เรียกต้อง escape เอง เช่นจาก pill()/ลิงก์) · คอลัมน์แรกเป็นหัวแถว
  function statTable({ label = "", columns, rows, emptyText = "ไม่มีข้อมูลในช่วงนี้" }) {
    if (!rows.length) return emptyNote(emptyText);
    const cellHtml = (cell) => (cell && typeof cell === "object" && "html" in cell ? cell.html : esc(cell));
    const head = columns.map((column) => `<th scope="col"${column.align === "right" ? ' class="od-num"' : ""}>${esc(column.label)}</th>`).join("");
    const body = rows.map((row) => `<tr>${row.map((cell, index) => {
      const cls = columns[index]?.align === "right" ? ' class="od-num"' : "";
      const dataLabel = ` data-label="${esc(columns[index]?.label ?? "")}"`;
      return index === 0 ? `<th scope="row"${cls}${dataLabel}>${cellHtml(cell)}</th>` : `<td${cls}${dataLabel}>${cellHtml(cell)}</td>`;
    }).join("")}</tr>`).join("");
    return `<div class="od-stat-wrap"><div class="table-wrap od-stat-table"><table class="od-table"${label ? ` aria-label="${esc(label)}"` : ""}><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div></div>`;
  }

  // ความกว้างกราฟในการ์ดใหญ่ตามหน้าจอ (พิกัด SVG ≈ ความกว้างจริง ตัวอักษรบนแกนจึงไม่ถูกย่อ)
  // ประมาณความกว้างเนื้อหาจากโครงของเว็บ: เมนูข้าง 230px (จอเกิน 1040) / 68px (ถึง 1040) / ไม่มี (ถึง 760) · เนื้อหากว้างสุด 1420 ขอบข้าง 35px (มือถือ 15px) · เปลี่ยนเลขนี้ถ้าโครงเว็บเปลี่ยน
  // เนื้อหากว้าง ≥ 900: การ์ดใหญ่กิน 2/3 แล้วแบ่งตัวเลขใหญ่ 235px ที่เหลือเป็นกราฟ · แคบกว่านั้น: ตัวเลขอยู่เหนือกราฟ กราฟกินเต็มการ์ด (ตรงกับ @container ใน styles.css)
  function heroChartWidth(innerWidth) {
    const screen = Number(innerWidth) || 1024;
    const shell = Math.min(screen, 1640);
    const content = screen > 1040 ? Math.min(shell - 230, 1420) - 70 : screen > 760 ? shell - 68 - 70 : screen - 30;
    const padding = content >= 600 ? 44 : 32;
    const width = content >= 900 ? Math.floor(((content - 16) * 2) / 3 - padding - 235) : Math.floor(content - padding);
    return Math.max(280, Math.min(760, width));
  }

  // ชี้เมาส์/แตะจุดบนกราฟ (กราฟเส้นโค้ง/โดนัท) แล้วขึ้นกล่องค่า · ผูกครั้งเดียวต่อกราฟ (เรียกซ้ำหลังวาดใหม่ได้) · ไม่มี DOM = ไม่ทำอะไร
  // เงาขอบขวาของตารางที่เลื่อนได้ (มือถือ): ขึ้นเมื่อยังมีส่วนที่ซ่อนอยู่ทางขวา
  function bindScrollHints(scope) {
    scope?.querySelectorAll?.(".od-stat-wrap").forEach((wrap) => {
      const scroller = wrap.querySelector(".od-stat-table");
      if (!scroller || wrap.dataset.odHint) return;
      wrap.dataset.odHint = "1";
      const update = () => wrap.classList.toggle("is-more", scroller.scrollWidth > scroller.clientWidth + scroller.scrollLeft + 2);
      scroller.addEventListener("scroll", update, { passive: true });
      const view = wrap.ownerDocument?.defaultView;
      view?.addEventListener?.("resize", update);
      update();
    });
  }
  function bindCharts(scope) {
    bindScrollHints(scope);
    const charts = scope?.querySelectorAll?.(".od-chart");
    if (!charts || !charts.length) return;
    const hideAll = () => {
      scope.querySelectorAll(".od-tip").forEach((tip) => { tip.hidden = true; });
      scope.querySelectorAll(".od-col.is-on").forEach((column) => column.classList.remove("is-on"));
    };
    charts.forEach((chart) => {
      if (chart.dataset.odBound) return;
      chart.dataset.odBound = "1";
      const tip = chart.ownerDocument.createElement("div");
      tip.className = "od-tip";
      tip.setAttribute("role", "status");
      tip.hidden = true;
      chart.appendChild(tip);
      const show = (event) => {
        const target = event.target?.closest?.("[data-tip]");
        if (!target || !chart.contains(target)) { tip.hidden = true; return; }
        chart.querySelectorAll(".od-col.is-on").forEach((column) => column.classList.remove("is-on"));
        if (target.classList.contains("od-col")) target.classList.add("is-on");
        tip.textContent = target.getAttribute("data-tip") ?? "";
        tip.hidden = false;
        const box = chart.getBoundingClientRect();
        const spot = target.getBoundingClientRect();
        const center = spot.left + spot.width / 2 - box.left;
        const half = tip.offsetWidth / 2;
        tip.style.left = `${Math.max(half + 4, Math.min(box.width - half - 4, center))}px`;
        tip.style.top = `${Math.max(0, spot.top - box.top - tip.offsetHeight - 6)}px`;
      };
      chart.addEventListener("pointermove", show);
      chart.addEventListener("pointerdown", show);
      chart.addEventListener("pointerleave", (event) => { if (event.pointerType === "mouse") { tip.hidden = true; chart.querySelectorAll(".od-col.is-on").forEach((column) => column.classList.remove("is-on")); } });
    });
    // แตะนอกกราฟ = ปิดกล่องค่า (ผูกครั้งเดียวต่อหน้าต่าง)
    const view = scope.defaultView ?? scope.ownerDocument?.defaultView;
    if (view && !view.__odOutside) {
      view.__odOutside = true;
      view.addEventListener("pointerdown", (event) => { if (!event.target?.closest?.(".od-chart")) hideAll(); });
    }
  }

  const api = {
    PRESETS, MIN_DATE, MAX_DATE, MAX_DAYS, INVALID_RANGE_NOTICE, BUCKET_NAMES,
    isRealDate, formatDate, periodOf, bucketFor, makeRange, validateCustom, readRange, rangeQuery, rpcArgs, shiftRange, rangeLabel, bucketLabel, bucketTitle,
    formatCount, formatBaht, formatBahtAxis, formatPercent,
    filterBar, bindCustomForm, statCards, card, emptyNote, dataTable, niceScale, lineChart, stackedBarChart, rankedBars, seriesPoints, chartWidth,
    icon, smoothPath, curveChart, mergeTop, donut, miniChart, gradientCards, panel, heroCard, timelineList, pill, statTable, heroChartWidth, bindCharts, sharesOf,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MNP_OFFICE_DASHBOARD = Object.freeze(api);
})(typeof window !== "undefined" ? window : globalThis);
