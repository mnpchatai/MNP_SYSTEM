// รายงานทดสอบ MDR ของ MNP LAB — HTML ของหน้า ตาราง ผลการอัปโหลด และกราฟแรงบิด (SVG) ข้อความล้วน ไม่มี DOM/Supabase
// เทสต์ที่ scripts/tests/lab-mdr-views.test.mjs · ข้อมูล/สถิติอยู่ที่ lab-mdr-model.js · การเชื่อมต่อ/เหตุการณ์อยู่ที่ lab-mdr-page.js
//
// หน้าเดียวต่อชุดทดสอบ (#/lab?module=mdr&part=F1|F2): หัวโมดูลสี + ปุ่มอัปโหลด → แท็บชุดทดสอบ → รายการสูตร หรือหน้าสูตร
// หน้าสูตร: กราฟแรงบิดซ้อนกันทุกครั้งของช่วงวันที่เลือก (F1 และ F2 ใช้กราฟเดียวกัน F1 เริ่มที่วันล่าสุดวันเดียวเหมือนหน้าจอเครื่อง) พร้อมแถบช่วงวันของตัวเอง
// F2: กราฟมาจากไฟล์กราฟแยก (แนบทีหลัง) ครั้งที่ยังไม่มีกราฟอยู่ในตารางและกราฟแนวโน้มตามเดิม วาดตามค่าในไฟล์ (N.m แกน 0–5,000 เหมือนหน้าจอเครื่อง) เปิดมาซ้อนทุกวันของสูตร
// → กราฟแนวโน้มรายวัน (ทั้ง F1 และ F2) พร้อมแถบช่วงวันอีกอัน
// → ตารางผลทุกครั้งของวันในช่วงนั้น แบ่งตามวันและเงื่อนไข (เวลาทดสอบ · อุณหภูมิ) มีแถว AVG และ SD ใต้แต่ละกลุ่ม
// ค่า AVG/SD อยู่ในตารางที่เดียว (ไม่ซ้ำในหัวกราฟหรือสรุปแยก) กราฟไม่แสดงอุณหภูมิแม่พิมพ์ (T1/T2)
(function (root) {
  // โหลดหลัง lab-range.js, lab-mdr-model.js และ lab-sections.js (index.html) · เทสต์ใน Node ตั้งสองตัวหลังบน globalThis ก่อน require ไฟล์นี้
  const model = root.MNP_LAB_MDR;
  const sections = root.MNP_LAB_SECTIONS;
  const rangeKit = root.MNP_LAB_RANGE;

  const esc = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");

  // สีเส้นของแต่ละครั้งในวันเดียวกัน (ข้อมูลจริงมีถึง 15 ครั้งต่อวัน) สว่างพอบนพื้นกราฟสีเข้ม และเรียงให้สีติดกันต่างกันชัด
  const LINE_COLORS = Object.freeze(["#4ea8ff", "#ff8a3d", "#3ddc97", "#ff5c8a", "#ffd23f", "#b48cff", "#2ee6e6", "#ff6b4a", "#9be15d", "#f78fe0", "#7aa2ff", "#e6b35c", "#c9d4e3", "#00c2a8", "#ff9fb3", "#a3e635"]);
  // เกิน 16 (ช่วงหลายวันที่ยาว) ไม่วนกลับมาสีเดิม: หมุนเฉดสีทีละมุมทองคำ (~137.5°) สว่างพอบนพื้นเข้มเหมือนชุดแรก
  const lineColor = (index) => (index < LINE_COLORS.length ? LINE_COLORS[index] : `hsl(${Math.round((index * 137.508) % 360)} 85% 66%)`);

  /* ---------- โครงหน้า ---------- */

  const UPLOAD_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg>`;

  // data-attachment-skip: ไม่ใช่ไฟล์แนบ — ตัวจัดการไฟล์แนบของ app.js (attachment-image.js) ต้องไม่ตรวจ "ไม่เกิน 10 ไฟล์" หรือล้างช่องนี้
  // (โฟลเดอร์ของวันมีไฟล์ .ini หลายสิบไฟล์)
  // ปุ่มอัปโหลด: เมนูสองทาง (เลือกไฟล์ / เลือกทั้งโฟลเดอร์ของวัน) เป็น popup ใต้ปุ่ม (data-popup ในกรอบเดียวกับปุ่ม ปิดด้วย closePopup ของ app.js)
  function uploadControl() {
    return `<div class="lab-mdr-upload">
      <button class="btn lab-mdr-upload-btn" type="button" id="mdr-upload" aria-haspopup="menu" aria-expanded="false" aria-controls="mdr-upload-menu" aria-label="อัปโหลดไฟล์ MDR" title="ไฟล์ผลและกราฟจากเครื่อง MDR (.ini) หรือรายงานทดสอบของผู้ทดสอบ (.xlsx) เพื่อระบุล็อต">${UPLOAD_ICON}<span>อัปโหลด<span class="lab-mdr-upload-rest">ไฟล์ MDR</span></span></button>
      <div class="lab-mdr-menu" id="mdr-upload-menu" role="menu" data-popup hidden>
        <button type="button" role="menuitem" data-pick="files"><strong>เลือกไฟล์</strong><small>ผล .ini หรือรายงานทดสอบ .xlsx เลือกได้หลายไฟล์</small></button>
        <button type="button" role="menuitem" data-pick="folder"><strong>เลือกทั้งโฟลเดอร์</strong><small>เช่น โฟลเดอร์ของวัน 2026-11-02</small></button>
      </div>
      <input type="file" id="mdr-pick-files" accept=".ini,.xls,.xlsx" multiple hidden data-attachment-skip />
      <input type="file" id="mdr-pick-folder" webkitdirectory multiple hidden data-attachment-skip />
    </div>`;
  }

  // แท็บแบบแบ่งส่วน (segmented) บรรทัดเดียว: เป็นลิงก์ไปชุดทดสอบ (nav + aria-current) ไม่ใช่ tablist เพราะไม่มีแผงเนื้อหาในหน้าเดียวกัน
  function partTabs(active, formula, lot = "") {
    return `<nav class="lab-mdr-parts" aria-label="ชุดทดสอบ">${model.PARTS.map((part) => {
      const current = part.key === active;
      // แท็บที่เปิดอยู่ในหน้าสูตร = กลับไปรายการสูตรของชุดนี้ · แท็บอีกชุด = สูตรเดียวกัน (และล็อตเดียวกัน) ในชุดนั้น
      const href = model.routeUrl({ part: part.key, formula: current ? "" : formula, lot: current ? "" : lot });
      return `<a class="lab-mdr-part" href="${esc(href)}" data-part="${part.key}"${current ? ' aria-current="page"' : ""}><span>${esc(part.label)}</span><small>${part.key}</small></a>`;
    }).join("")}</nav>`;
  }

  // route = { part, formula, date } · body ถูกวาดทีหลังเมื่ออ่านข้อมูลแล้ว
  // canUpload: false = บัญชีดูอย่างเดียว ไม่มีปุ่มอัปโหลด
  // หน้าสูตร (route.formula) ใช้หัวแบบย่อ (is-compact ใน styles.css) ให้กราฟขึ้นในจอแรกของโทรศัพท์ · หน้ารายการสูตรใช้หัวเต็มเหมือนโมดูลอื่น
  function page(route, { canUpload = true } = {}) {
    return `<div class="lab-page lab-mdr${route.formula ? " is-compact" : ""}">
      ${sections.moduleHead("mdr", { extra: canUpload ? uploadControl() : "" })}
      ${partTabs(route.part, route.formula, route.lot)}
      <section class="card lab-mdr-result" id="mdr-result" role="status" aria-live="polite" hidden></section>
      <div id="mdr-body" aria-busy="true"><div class="card lab-mdr-loading">กำลังโหลด…</div></div>
    </div>`;
  }

  /* ---------- รายการสูตร ---------- */

  // canUpload: false = บัญชีดูอย่างเดียว ไม่บอกให้กดปุ่มอัปโหลดที่ไม่มี
  // คอลัมน์ "นอกช่วงอ้างอิง (30 วัน)": จำนวนครั้งใน 30 วันล่าสุดที่มีผลทดสอบ ที่ค่าในกราฟแนวโน้ม (MH−ML, ts2, t90) อยู่นอกช่วงอ้างอิง (model.referenceBand) ใช้กติกาเดียวกับกราฟ
  // หน้าเว็บอ่านผลของทุกสูตรครั้งเดียวจาก app_lab_mdr_out_of_range (กติกาเดียวกับ outOfRangeRuns คำนวณในฐานข้อมูล) หลังวาดรายการ แล้วใส่ผลลงช่อง
  // ฐานข้อมูลที่ยังไม่มีฟังก์ชันนั้น: อ่านฟีดทีละสูตรแล้วคำนวณด้วย outOfRangeRuns แบบเดิม
  // result: undefined = กำลังคำนวณ · { count } · { none } = ยังคำนวณช่วงอ้างอิงไม่ได้ · { failed } = อ่านผลของสูตรนี้ไม่สำเร็จ
  // คำอธิบายที่เจ้าของงานเลือก (2026-12-07): ช่วงอ้างอิงคิดจากผลทดสอบช่วงอ้างอิง ไม่ใช่สเปก (อยู่ใน title / aria ไม่ใช่ข้อความถาวร)
  const REF_NOT_SPEC = "คิดจากผลทดสอบช่วงอ้างอิง ไม่ใช่สเปก";
  const REF_RULE = `ช่วงอ้างอิง = AVG ± 2SD ของผลช่วงอ้างอิง (${REF_NOT_SPEC}) · อัตโนมัติ = วันทดสอบแรก ๆ จนครบ ${model.MIN_REF_DAYS} วันและ ${model.MIN_BAND_TESTS} ผล · ผู้เขียนของ LAB ตั้งช่วงวันที่เองได้`;
  const oorTitle = () => `จำนวนครั้งใน ${TREND_DEFAULT_DAYS} วันล่าสุดที่มีผลทดสอบ ที่ค่าใดค่าหนึ่งของกราฟแนวโน้ม (MH−ML, ts2, t90) ในเงื่อนไขการทดสอบใดก็ตาม อยู่นอกช่วงอ้างอิงของเงื่อนไขนั้น (เหมือนจุดสามเหลี่ยมสีแดงในกราฟ) นับหนึ่งครั้งต่อหนึ่งครั้งทดสอบ · ${REF_RULE}`;
  const OOR_NONE_TITLE = `ยังไม่มีช่วงอ้างอิง: ต้องมีผลอย่างน้อย ${model.MIN_BAND_TESTS} ครั้งใน ${model.MIN_REF_DAYS} วันทดสอบของเงื่อนไขเดียวกัน และค่าต้องไม่เท่ากันทุกครั้ง`;
  // สูตรที่มีผลน้อยกว่าเกณฑ์ของช่วงอ้างอิงไม่มีทางมีช่วงได้ ไม่ต้องอ่านผลรายครั้ง
  const outOfRangeKnown = (item) => (Number(item.tests) < model.MIN_BAND_TESTS || Number(item.days) < model.MIN_REF_DAYS ? { none: true } : undefined);
  // คำตอบของ app_lab_mdr_out_of_range (20270207010000) [{ formula, count }] → Map สูตร → result ของ outOfRangeCell
  // count = จำนวนเต็ม ≥ 0 → { count } · null → { none } · รูปแบบอื่นหรือสูตรว่าง = ข้าม (หน้าเว็บอ่านสูตรนั้นทีละสูตรแทน) · ไม่ใช่อาร์เรย์ = null
  function outOfRangeFromSummary(rows) {
    if (!Array.isArray(rows)) return null;
    const out = new Map();
    for (const row of rows) {
      const formula = typeof row?.formula === "string" ? row.formula : "";
      if (!formula) continue;
      if (row.count === null) out.set(formula, { none: true });
      else if (Number.isInteger(row.count) && row.count >= 0) out.set(formula, { count: row.count });
    }
    return out;
  }
  // "–" เป็นปุ่ม: แตะ/คลิกแล้วเหตุผลขึ้นในแถวใต้แถวนั้น (outOfRangeWhyRow, #mdr-oor-why ผูกที่ lab-mdr-page.js) เพราะ title ไม่ขึ้นบนจอสัมผัส · เมาส์ยังเห็น title
  const OOR_FAILED_TITLE = "อ่านผลของสูตรนี้ไม่สำเร็จ";
  const oorReason = (result) => (result?.failed ? OOR_FAILED_TITLE : result?.none ? OOR_NONE_TITLE : "");
  function outOfRangeCell(result) {
    if (!result) return `<span class="lab-mdr-oor-wait" title="กำลังคำนวณ">…</span>`;
    if (result.failed || result.none) {
      const reason = oorReason(result);
      return `<button type="button" class="lab-mdr-oor-na" data-oor-why="${result.failed ? "failed" : "none"}" aria-expanded="false" title="${esc(reason)}">–<span class="sr-only"> ${esc(reason)}</span></button>`;
    }
    return result.count > 0 ? `<span class="lab-mdr-oor-badge">${esc(result.count)}</span>` : `<span class="lab-mdr-oor-zero">0</span>`;
  }
  // เรียงรายการตามคอลัมน์ "นอกช่วง": มากก่อน · 0 · ยังคำนวณอยู่ · "–" ท้ายสุด · เท่ากัน = ลำดับเดิมของรายการ (ฐานข้อมูลเรียงมาแล้ว)
  // formulas = [ชื่อสูตร] ตามลำดับเดิม · results = Map สูตร → result ของ outOfRangeCell → [ชื่อสูตร] ลำดับใหม่
  const oorRank = (result) => (!result ? -1 : result.failed || result.none ? -2 : Number(result.count) || 0);
  const sortByRank = (formulas, results, rank) => formulas.map((formula, index) => ({ formula, index, rank: rank(results.get(formula)) }))
    .sort((a, b) => b.rank - a.rank || a.index - b.index)
    .map((item) => item.formula);
  const sortByOutOfRange = (formulas, results) => sortByRank(formulas, results, oorRank);
  // แถวเหตุผลใต้แถวของสูตรที่แตะ "–" (span = จำนวนคอลัมน์ของรายการ: 5 หรือ 6 เมื่อมีคอลัมน์ "แนวโน้ม") · ข้อความเป็นข้อความล้วน
  const outOfRangeWhyRow = (formula, reason, span = 5) => `<tr class="lab-mdr-oor-whyrow"><td colspan="${Number(span) || 5}" id="mdr-oor-why" role="status">${esc(formula)}: ${esc(reason)}</td></tr>`;
  // หัวคอลัมน์ "นอกช่วง" เป็นปุ่มเรียง (กดอีกครั้ง = กลับลำดับเดิม) · sorted = กำลังเรียงตามคอลัมน์นี้ (aria-sort บน th) · การกระทำของปุ่มบอกโปรแกรมอ่านหน้าจอด้วย sr-only
  const sortAction = (sorted) => (sorted ? "กลับลำดับเดิม" : "เรียงจากมากไปน้อย");
  function outOfRangeHead(sorted) {
    return `<th scope="col" class="num lab-mdr-oor-head"${sorted ? ` aria-sort="descending"` : ""}><button type="button" class="lab-mdr-sort" id="mdr-oor-sort" title="${esc(`${oorTitle()} · กดเพื่อ${sortAction(sorted)}`)}">นอกช่วงอ้างอิง (${TREND_DEFAULT_DAYS} วัน)<span class="lab-mdr-sort-mark" aria-hidden="true">${sorted ? "↓" : "↕"}</span><span class="sr-only lab-mdr-sort-sr"> กดเพื่อ${sortAction(sorted)}</span></button></th>`;
  }

  /* ---------- เงื่อนไขทดสอบ · t90 · นาทีที่กราฟนิ่ง (app_lab_mdr_cure_times · 20270214010000) ---------- */
  // สี่คอลัมน์ของรายการสูตร ให้เทียบ t90 และนาทีที่กราฟนิ่งกับเวลาทดสอบของทุกสูตรในหน้าเดียว พร้อมเวลาทดสอบแนะนำ (เจ้าของงานต้องการลดเวลาทดสอบ 2026-12-07)
  // หนึ่งแถว = เงื่อนไขที่ทดสอบล่าสุดของสูตร (วันเดียวกัน = ผลมากกว่า) ไม่รวมเงื่อนไขเข้าด้วยกัน · เงื่อนไขอื่นและเหตุผลของ "–" อยู่ในแถวใต้แถวนั้นเมื่อแตะ (cureDetailRow)
  // result: undefined = กำลังอ่าน · { rows } = แถวของสูตร (model.cureTimes เรียงแล้ว แถวแรก = ที่แสดง) · { failed } = อ่านไม่สำเร็จ
  const HOLD_MINUTES = model.PLATEAU_HOLD_S / 60;
  const COND_TITLE = "เวลาทดสอบและอุณหภูมิที่ตั้งไว้ของการทดสอบล่าสุดของสูตร · สูตรที่ทดสอบมากกว่าหนึ่งเงื่อนไข: แตะ +N เพื่อดูเงื่อนไขอื่น (ไม่นำค่ามารวมกัน)";
  const T90_TITLE = "t90 เฉลี่ย / สูงสุด ของทุกครั้งในเงื่อนไขที่แสดง (นาที:วินาที) · ไม่นับครั้งที่ไม่มีค่า ยางไม่สุก (F1) และยางไม่พองตัว (F2)";
  const PLATEAU_TITLE = `นาทีที่กราฟนิ่ง = นาทีแรกที่แรงบิดขึ้นถึง ${model.PLATEAU_PERCENT}% ของช่วง ML ถึง MH (หลังจุดนี้แรงบิดไม่สูงขึ้นอีกเกิน ${100 - model.PLATEAU_PERCENT}% จนจบการทดสอบ นับรวมกราฟที่ขึ้นถึงสูงสุดแล้วลดลง) · จุดนั้นอยู่ใน ${HOLD_MINUTES} นาทีสุดท้ายของการทดสอบ = ยังไม่นิ่งภายในเวลาทดสอบ · แสดงค่าเฉลี่ย / สูงสุด ของทุกครั้งในเงื่อนไขที่แสดง (นาที:วินาที)`;
  const CURE_FAILED_TITLE = "อ่านค่า t90 และนาทีที่กราฟนิ่งไม่สำเร็จ";
  // คอลัมน์ที่สี่ "เวลาทดสอบแนะนำ" (model.recommendedTestTime · เจ้าของงานยืนยัน 2026-12-07) คำนวณจากแถวเดียวกัน ไม่ถามฐานข้อมูลเพิ่ม · ไม่เรียงได้
  const REC_MARGIN_MINUTES = model.REC_MARGIN_S / 60;
  const REC_TITLE = `ค่าที่มากกว่าระหว่าง t90 สูงสุด × ${model.REC_T90_MULTIPLIER} กับ นาทีที่กราฟนิ่งช้าสุด + ${REC_MARGIN_MINUTES} นาที ปัดขึ้นทีละ ${model.REC_STEP_MIN} นาที ไม่ต่ำกว่า ${model.REC_FLOOR_MIN} นาที · ต้องมีผลที่กราฟนิ่งอย่างน้อย ${model.REC_MIN_TESTS} ครั้ง · เป็นคำแนะนำ ไม่เปลี่ยนค่าที่เครื่องหรือข้อมูล`;
  // ข้อความสั้นของคำแนะนำของหนึ่งเงื่อนไข ต่อท้ายบรรทัดของเงื่อนไขนั้นใน cureLine: บอกเฉพาะสิ่งที่บรรทัดยังไม่บอก
  // (ไม่ซ้ำเวลาที่ตั้ง จำนวนครั้ง ครั้งที่ยังไม่นิ่ง ยางไม่พองตัว ยางไม่สุก หรือไฟล์กราฟที่ยังไม่มี) · เหตุผลเต็ม (rec.reason) อยู่ในข้อความสำหรับโปรแกรมอ่านหน้าจอของปุ่ม "–"
  function recLine(row, rec = model.recommendedTestTime(row)) {
    const clock = model.formatClock;
    const figures = () => [rec.t90_s > 0 ? `t90 สูงสุด × ${model.REC_T90_MULTIPLIER} = ${clock(rec.t90_s)}` : "", `กราฟนิ่งช้าสุด + ${REC_MARGIN_MINUTES} นาที = ${clock(rec.plateau_s)}`].filter(Boolean).join(" · ");
    if (rec.kind === "shorten") return `เวลาทดสอบแนะนำ ${rec.minutes} นาที (${figures()})`;
    if (rec.kind === "keep") return `เวลาทดสอบแนะนำ: คงเดิม (${figures()})`;
    if (rec.kind === "not_flat") return "เวลาทดสอบแนะนำ: ยังไม่ควรลด";
    if (rec.cause === "few") return `ยังไม่แนะนำเวลาทดสอบ: ต้องมีผลที่กราฟนิ่งอย่างน้อย ${model.REC_MIN_TESTS} ครั้ง`;
    if (rec.cause === "no_swell" || rec.cause === "not_cured") return "ยังไม่แนะนำเวลาทดสอบ";
    return `ยังไม่แนะนำเวลาทดสอบ: ${rec.reason}`;
  }
  const countOrNull = (value) => (Number.isInteger(value) && value >= 0 ? value : null);
  const secondsOrNull = (value) => (Number.isFinite(value) && value >= 0 ? value : null);
  // แถวหนึ่งแถวของคำตอบ → รูปแบบที่หน้าเว็บใช้ (แถวที่รูปแบบผิด = null ข้ามไป)
  // not_cured (F1 ยางไม่สุก · 20270215010000) ไม่มีในคำตอบของฐานข้อมูลเก่า = 0
  function readCure(row) {
    if (!row || typeof row.formula !== "string" || !row.formula || !ISO_DATE.test(String(row.last_date ?? ""))) return null;
    const counts = Object.fromEntries(["tests", "t90_n", "plateau_n", "not_flat", "no_swell", "no_curve"].map((key) => [key, countOrNull(row[key])]));
    if (Object.values(counts).includes(null) || counts.tests < 1) return null;
    const notCured = row.not_cured === undefined ? 0 : countOrNull(row.not_cured);
    if (notCured === null) return null;
    const out = { formula: row.formula, set_minutes: finiteOrNull(row.set_minutes), temperature_c: finiteOrNull(row.temperature_c), last_date: String(row.last_date), ...counts, not_cured: notCured };
    for (const key of ["t90_avg", "t90_max", "plateau_avg", "plateau_max"]) out[key] = secondsOrNull(finiteOrNull(row[key]));
    if ((out.t90_n > 0 && (out.t90_avg === null || out.t90_max === null)) || (out.plateau_n > 0 && (out.plateau_avg === null || out.plateau_max === null))) return null;
    return out;
  }
  // คำตอบของ app_lab_mdr_cure_times → Map สูตร → [แถวของแต่ละเงื่อนไข] แถวแรก = เงื่อนไขที่แสดง · ไม่ใช่อาร์เรย์ = null (อ่านไม่สำเร็จ)
  function cureFromSummary(data) {
    if (!Array.isArray(data)) return null;
    const out = new Map();
    for (const row of data.map(readCure).filter(Boolean).sort(model.cureOrder)) {
      if (!out.has(row.formula)) out.set(row.formula, []);
      out.get(row.formula).push(row);
    }
    return out;
  }
  const cureResult = (summary, formula) => (summary?.get(formula)?.length ? { rows: summary.get(formula) } : { failed: true });
  // ข้อความของหนึ่งเงื่อนไข (แถวรายละเอียดและ title): ค่าพร้อมจำนวนครั้งที่ใช้คิด และครั้งที่ไม่นับพร้อมเหตุผล
  function cureLine(row) {
    const clock = model.formatClock;
    const from = (n) => (n !== row.tests ? ` จาก ${n} ครั้ง` : "");
    const parts = [`${model.formatCondition(row)} · ${row.tests} ครั้ง · ล่าสุด ${model.formatDate(row.last_date)}`];
    parts.push(row.t90_n > 0 ? `t90 เฉลี่ย ${clock(row.t90_avg)} สูงสุด ${clock(row.t90_max)}${from(row.t90_n)}` : "ไม่มีค่า t90");
    if (row.plateau_n > 0) parts.push(`กราฟนิ่ง เฉลี่ย ${clock(row.plateau_avg)} สูงสุด ${clock(row.plateau_max)}${from(row.plateau_n)}`);
    if (row.not_flat > 0) parts.push(`ยังไม่นิ่งภายในเวลาทดสอบ ${row.not_flat} ครั้ง (แรงบิดยังขึ้นอยู่ใน ${HOLD_MINUTES} นาทีสุดท้าย)`);
    if (row.no_swell > 0) parts.push(`ยางไม่พองตัว ${row.no_swell} ครั้ง (ไม่นับ)`);
    if (row.not_cured > 0) parts.push(`ยางไม่สุก ${row.not_cured} ครั้ง (ไม่นับ)`);
    if (row.no_curve > 0) parts.push(`ยังไม่มีไฟล์กราฟ ${row.no_curve} ครั้ง`);
    if (row.plateau_n + row.not_flat + row.no_swell + row.not_cured + row.no_curve === 0) parts.push("คิดนาทีที่กราฟนิ่งไม่ได้ (แรงบิดไม่ขึ้น)");
    parts.push(recLine(row));
    return parts.join(" · ");
  }
  const cureLines = (result) => (result?.rows ? result.rows.map(cureLine) : [CURE_FAILED_TITLE]);
  // ปุ่มที่เปิดแถวรายละเอียด (แตะได้บนจอสัมผัส · เมาส์เห็น title) · said = ข้อความสำหรับโปรแกรมอ่านหน้าจอ
  const cureButton = (result, label, { cls = "lab-mdr-oor-na", said = "" } = {}) => `<button type="button" class="${cls}" data-cure-why aria-expanded="false" title="${esc(cureLines(result).join("\n"))}">${esc(label)}${said ? `<span class="sr-only"> ${esc(said)}</span>` : ""}</button>`;
  const cureWait = `<span class="lab-mdr-cure-wait" title="กำลังอ่าน">…</span>`; // ไม่ใช้ชั้น lab-mdr-oor-wait: loadOutOfRange แทนที่ทุกช่องของชั้นนั้นเมื่ออ่านไม่สำเร็จ
  const cureCount = (n) => `<small class="lab-mdr-cure-n">${esc(n)} ครั้ง</small>`;
  const cureSpan = (avg, max) => `<span class="lab-mdr-cure-value">${esc(model.formatClock(avg))} / ${esc(model.formatClock(max))}</span>`;
  // ทุกครั้งของเงื่อนไขไม่ถูกนับเพราะยางไม่พองตัว (F2) / ยางไม่สุก (F1) → ข้อความนั้น · ไม่ใช่ = ""
  const allLeftOut = (row) => (row.no_swell === row.tests ? "ยางไม่พองตัวทุกครั้ง" : row.not_cured === row.tests ? "ยางไม่สุกทุกครั้ง" : "");
  // ช่องของหนึ่งสูตร · kind = cond | t90 | plateau | rec · item = แถวของรายการสูตร (จำนวนครั้งทั้งหมดของสูตร ใช้ตัดสินว่าต้องบอกจำนวนครั้งของเงื่อนไขหรือไม่)
  function cureCell(kind, result, item) {
    if (!result) return cureWait;
    if (result.failed) return cureButton(result, "–", { said: CURE_FAILED_TITLE });
    const [shown, ...others] = result.rows;
    if (kind === "cond") {
      const count = shown.tests !== Number(item?.tests) ? cureCount(shown.tests) : "";
      const more = others.length ? cureButton(result, `+${others.length}`, { cls: "lab-mdr-cure-more", said: "เงื่อนไขอื่น แตะเพื่อดู" }) : "";
      return `<span class="lab-mdr-cure-cond">${esc(model.formatCondition(shown))}</span>${count}${more}`;
    }
    if (kind === "t90") {
      if (shown.t90_n < 1) return cureButton(result, "–", { said: allLeftOut(shown) || "ไม่มีค่า t90" });
      return `${cureSpan(shown.t90_avg, shown.t90_max)}${shown.t90_n !== shown.tests ? cureCount(shown.t90_n) : ""}`;
    }
    // เวลาทดสอบแนะนำ: ตัวเลขอย่างเดียว (ไม่ซ้ำเวลาที่ตั้ง) · ทุกแบบเป็นปุ่มเปิดแถวรายละเอียด (ที่มาและเหตุผลแตะได้บนจอสัมผัส) ตัวเลขยังดูเหมือนค่าอื่นของตาราง
    if (kind === "rec") {
      const rec = model.recommendedTestTime(shown);
      if (rec.kind === "shorten") return cureButton(result, String(rec.minutes), { cls: "lab-mdr-cure-value lab-mdr-cure-rec", said: "แตะเพื่อดูที่มา" });
      if (rec.kind === "keep") return cureButton(result, "คงเดิม", { said: "แตะเพื่อดูเหตุผล" });
      if (rec.kind === "not_flat") return cureButton(result, "ยังไม่ควรลด", { cls: "lab-mdr-cure-rising", said: "แตะเพื่อดูเหตุผล" });
      return cureButton(result, "–", { said: `ยังไม่แนะนำเวลาทดสอบ: ${rec.reason}` });
    }
    const rising = shown.not_flat > 0 ? cureButton(result, shown.not_flat !== shown.tests ? `ยังไม่นิ่ง ${shown.not_flat}` : "ยังไม่นิ่ง", { cls: "lab-mdr-cure-rising", said: `ยังไม่นิ่งภายในเวลาทดสอบ ${shown.not_flat} ครั้ง แตะเพื่อดู` }) : "";
    if (shown.plateau_n < 1) return rising || cureButton(result, "–", { said: allLeftOut(shown) || (shown.no_curve > 0 ? "ยังไม่มีไฟล์กราฟ" : "ไม่มีค่านาทีที่กราฟนิ่ง") });
    return `${cureSpan(shown.plateau_avg, shown.plateau_max)}${shown.plateau_n + shown.not_flat !== shown.tests ? cureCount(shown.plateau_n) : ""}${rising}`;
  }
  // เรียงตาม t90 สูงสุด หรือนาทีที่กราฟนิ่งสูงสุด ของเงื่อนไขที่แสดง: มากก่อน (ยังไม่นิ่ง = ต้องใช้เวลานานที่สุด อยู่บนสุด · ยังไม่นิ่งทุกครั้งอยู่เหนือยังไม่นิ่งบางครั้ง) · กำลังอ่าน · "–" ท้ายสุด
  function cureRank(kind, result) {
    if (!result) return -1;
    const shown = result.rows?.[0];
    if (!shown) return -2;
    if (kind === "t90") return shown.t90_n > 0 ? shown.t90_max : -2;
    if (shown.not_flat > 0) return 1e9 + (shown.plateau_n > 0 ? shown.plateau_max : 1e6);
    return shown.plateau_n > 0 ? shown.plateau_max : -2;
  }
  const sortByCure = (formulas, results, kind) => sortByRank(formulas, results, (result) => cureRank(kind, result));
  const cureSortHead = (id, label, title, sorted) => `<th scope="col" class="num lab-mdr-cure-col lab-mdr-oor-head"${sorted ? ` aria-sort="descending"` : ""}><button type="button" class="lab-mdr-sort" id="${id}" title="${esc(`${title} · กดเพื่อ${sortAction(sorted)}`)}">${label}<span class="lab-mdr-sort-mark" aria-hidden="true">${sorted ? "↓" : "↕"}</span><span class="sr-only lab-mdr-sort-sr"> กดเพื่อ${sortAction(sorted)}</span></button></th>`;
  // sorted = "" | "t90" | "plateau"
  function cureHeads(sorted = "") {
    return `<th scope="col" class="lab-mdr-cure-col" title="${esc(COND_TITLE)}">เงื่อนไขทดสอบ</th>`
      + cureSortHead("mdr-t90-sort", `<span class="lab-mdr-cure-label">t90 <span class="lab-mdr-cure-unit">เฉลี่ย / สูงสุด</span></span>`, T90_TITLE, sorted === "t90")
      + cureSortHead("mdr-plateau-sort", `<span class="lab-mdr-cure-label">นาทีที่กราฟนิ่ง <span class="lab-mdr-cure-unit">เฉลี่ย / สูงสุด</span></span>`, PLATEAU_TITLE, sorted === "plateau")
      + `<th scope="col" class="num lab-mdr-cure-col" title="${esc(REC_TITLE)}"><span class="lab-mdr-cure-label">เวลาทดสอบแนะนำ <span class="lab-mdr-cure-unit">นาที</span></span></th>`;
  }
  const cureCells = (result, item) => ["cond", "t90", "plateau", "rec"].map((kind) => `
        <td class="${kind === "cond" ? "" : "num "}lab-mdr-cure-col" data-cure-cell="${kind}" data-cure-formula="${esc(item.formula)}">${cureCell(kind, result, item)}</td>`).join("");
  // แถวรายละเอียดใต้แถวของสูตร: ทุกเงื่อนไขของสูตร (แถวแรก = ที่แสดงในรายการ) พร้อมจำนวนครั้งและเหตุผลของครั้งที่ไม่นับ · ใช้ชั้นและ id เดียวกับแถวเหตุผลของ "–" · เนื้อหาอยู่ในกล่องที่เกาะขอบซ้ายของจอ (ตารางกว้างกว่าจอโทรศัพท์ ข้อความต้องอ่านได้โดยไม่เลื่อนข้าง)
  function cureDetailRow(formula, result, span = 9) {
    const lines = cureLines(result);
    const body = lines.length > 1 ? `<ul class="lab-mdr-cure-lines">${lines.map((line) => `<li>${esc(line)}</li>`).join("")}</ul>` : esc(lines[0]);
    return `<tr class="lab-mdr-oor-whyrow"><td colspan="${Number(span) || 9}" id="mdr-oor-why" role="status"><div class="lab-mdr-cure-detail">${esc(formula)}: ${body}</div></td></tr>`;
  }

  /* ---------- สัญญาณแนวโน้ม (SPC run rules) ---------- */
  // คอลัมน์ "แนวโน้ม" ของรายการสูตร และแถบสัญญาณของหน้าสูตร จาก app_lab_mdr_trend (20270211010000) · กติกา = model.trendSignals = private.lab_mdr_trend_signals
  // result: undefined = กำลังอ่าน · { alerts, count, unacked } = มีสัญญาณ · { ok, days } = ปกติ · { few, days, min } = ข้อมูลยังไม่พอ · { failed } = อ่านไม่สำเร็จ
  const TREND_TITLE = `สัญญาณแนวโน้มของค่าเฉลี่ยรายวัน (ML, MH, ts2, t90) ในแต่ละเงื่อนไขการทดสอบ: สูงหรือต่ำกว่าค่าอ้างอิง ${model.TREND_RUN.shift} วันทดสอบติดกัน · สูงขึ้นหรือต่ำลงต่อเนื่อง ${model.TREND_RUN.trend} วันทดสอบ · หรือ 2 ใน 3 วันทดสอบล่าสุดเกิน AVG ± 2SD ของวันก่อนหน้า (ต้องมีอย่างน้อย ${model.TREND_MIN_DAYS} วันทดสอบ)`;
  const TREND_FAILED_TITLE = "อ่านสัญญาณแนวโน้มไม่สำเร็จ";
  const trendFewReason = (days, min = model.TREND_MIN_DAYS) => `ข้อมูลยังไม่พอ: มี ${Number(days) || 0} วันทดสอบ ต้องมีอย่างน้อย ${min}`;
  const trendReason = (result) => (result?.few ? trendFewReason(result.days, result.min) : result?.failed ? TREND_FAILED_TITLE : "");
  const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
  const finiteOrNull = (value) => (value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value));
  // แถวสัญญาณหนึ่งแถวของคำตอบ → รูปแบบที่หน้าเว็บใช้ (แถวที่รูปแบบผิด = null ข้ามไป)
  function readAlert(row) {
    const id = Number(row?.id);
    if (!Number.isSafeInteger(id) || typeof row.formula !== "string" || !row.formula || !model.TREND_METRICS.includes(row.metric) || !model.TREND_RULES.includes(row.rule)
      || !["up", "down"].includes(row.direction) || !ISO_DATE.test(String(row.first_date ?? "")) || !ISO_DATE.test(String(row.last_date ?? ""))) return null;
    return {
      id, formula: row.formula, set_minutes: finiteOrNull(row.set_minutes), temperature_c: finiteOrNull(row.temperature_c), metric: row.metric, rule: row.rule, direction: row.direction,
      first_date: row.first_date, last_date: row.last_date, points: Number.isInteger(row.points) ? row.points : model.TREND_RUN[row.rule],
      ref_mean: finiteOrNull(row.ref_mean), ref_sd: finiteOrNull(row.ref_sd), ref_days: Number.isInteger(row.ref_days) ? row.ref_days : null,
      acknowledged: row.acknowledged === true, acknowledged_at: typeof row.acknowledged_at === "string" ? row.acknowledged_at : null,
      acknowledged_by_name: typeof row.acknowledged_by_name === "string" ? row.acknowledged_by_name : "", ack_note: typeof row.ack_note === "string" ? row.ack_note : "",
    };
  }
  // คำตอบของ app_lab_mdr_trend → { minDays, days: Map สูตร → จำนวนวันทดสอบ, alerts } · รูปแบบอื่น = null (อ่านไม่สำเร็จ)
  function trendFromSummary(data) {
    if (!data || typeof data !== "object" || !Array.isArray(data.formulas) || !Array.isArray(data.alerts)) return null;
    const minDays = Number.isInteger(data.min_days) && data.min_days > 0 ? data.min_days : model.TREND_MIN_DAYS;
    const days = new Map();
    for (const row of data.formulas) if (typeof row?.formula === "string" && row.formula && Number.isInteger(row.days) && row.days >= 0) days.set(row.formula, row.days);
    return { minDays, days, alerts: data.alerts.map(readAlert).filter(Boolean) };
  }
  // ผลของหนึ่งสูตร (trendFromSummary) สำหรับช่องในรายการและแถบของหน้าสูตร
  function trendResult(summary, formula) {
    if (!summary) return { failed: true };
    const alerts = summary.alerts.filter((alert) => alert.formula === formula);
    if (alerts.length) return { alerts, count: alerts.length, unacked: alerts.filter((alert) => !alert.acknowledged).length };
    const days = summary.days.get(formula) ?? 0;
    return days >= summary.minDays ? { ok: true, days } : { few: true, days, min: summary.minDays };
  }
  const alertWhen = (alert) => model.formatDateRange(alert.first_date, alert.last_date);
  const WARN_ICON = `<svg class="lab-mdr-trend-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5 15 14H1z"/><path class="lab-mdr-trend-icon-mark" d="M8 6v4M8 11.6v.4"/></svg>`;
  // ช่อง "แนวโน้ม": จำนวนสัญญาณ (ยังไม่รับทราบ = สีเข้ม · รับทราบแล้วทั้งหมด = สีอ่อน) · ปกติ · "–" เป็นปุ่มเหตุผลแบบเดียวกับคอลัมน์ "นอกช่วง"
  // ข้อความของสัญญาณอยู่ใน title (เมาส์) และหน้าสูตร (แตะชื่อสูตร) ไม่ซ้ำในรายการ
  function trendCell(result) {
    if (!result) return `<span class="lab-mdr-trend-wait" title="กำลังอ่าน">…</span>`;
    if (result.failed || result.few) {
      const reason = trendReason(result);
      return `<button type="button" class="lab-mdr-oor-na" data-trend-why="${result.failed ? "failed" : "few"}" aria-expanded="false" title="${esc(reason)}">–<span class="sr-only"> ${esc(reason)}</span></button>`;
    }
    if (result.ok) return `<span class="lab-mdr-trend-ok">ปกติ</span>`;
    const lines = result.alerts.map((alert) => `${model.trendAlertText(alert)} · ${alertWhen(alert)}${alert.acknowledged ? " (รับทราบแล้ว)" : ""}`);
    const said = result.unacked ? `สัญญาณ ยังไม่รับทราบ ${result.unacked}` : "สัญญาณ รับทราบแล้วทั้งหมด";
    return `<span class="lab-mdr-trend-badge ${result.unacked ? "is-new" : "is-acked"}" title="${esc(lines.join("\n"))}">${WARN_ICON}${esc(result.count)}<span class="sr-only"> ${esc(said)}</span></span>`;
  }
  // เรียงตาม "แนวโน้ม": ยังไม่รับทราบมากก่อน · จำนวนสัญญาณ · ปกติ · กำลังอ่าน · "–" ท้ายสุด · เท่ากัน = ลำดับเดิม
  const trendRank = (result) => (!result ? -1 : result.failed || result.few ? -2 : result.ok ? 0 : 1 + result.unacked * 1000 + result.count);
  const sortByTrend = (formulas, results) => sortByRank(formulas, results, trendRank);
  function trendHead(sorted) {
    return `<th scope="col" class="num lab-mdr-trend-col"${sorted ? ` aria-sort="descending"` : ""}><button type="button" class="lab-mdr-sort" id="mdr-trend-sort" title="${esc(`${TREND_TITLE} · กดเพื่อ${sortAction(sorted)}`)}">แนวโน้ม<span class="lab-mdr-sort-mark" aria-hidden="true">${sorted ? "↓" : "↕"}</span><span class="sr-only lab-mdr-sort-sr"> กดเพื่อ${sortAction(sorted)}</span></button></th>`;
  }

  // แถบสัญญาณของหน้าสูตร (เหนือกราฟ) · result = trendResult ของสูตรนี้ · ปกติ / อ่านไม่สำเร็จ / ข้อมูลยังไม่พอ = ไม่มีแถบ
  // (ข้อมูลยังไม่พอ บอกที่การ์ดกราฟแนวโน้มแทน ตามค่าและเงื่อนไขที่กราฟแสดง: trendFewText · เจ้าของงานไม่เห็นบรรทัดเดิมที่อยู่เหนือกราฟแรงบิด)
  // แตะสัญญาณ = กราฟแนวโน้มแสดงค่านั้นและเน้นช่วงที่เตือน (focused = id ที่เน้นอยู่) · ผู้เขียนของ LAB (canAck) กด "รับทราบ" แล้วพิมพ์สาเหตุในแถบเอง (ackOpen = id ที่เปิดช่องอยู่ ไม่มี popup)
  // conditions = จำนวนเงื่อนไขการทดสอบของสูตร: มากกว่าหนึ่ง = บอกเงื่อนไขของสัญญาณ (เงื่อนไขเดียวบอกในตารางแล้ว)
  const ACK_MIN = 3;
  const ACK_MAX = 500;
  // notice = ข้อความสถานะใต้แถบ (เช่น สัญญาณหายไประหว่างพิมพ์สาเหตุ) แสดงแม้ไม่มีแถบแล้ว
  function trendStrip(result, { canAck = false, conditions = 1, focused = null, ackOpen = null, notice = "" } = {}) {
    const noticeHtml = notice ? `<p class="lab-mdr-alerts-notice" role="status">${esc(notice)}</p>` : "";
    if (!result || result.failed || result.ok || result.few) return noticeHtml;
    const items = result.alerts.map((alert) => {
      const where = conditions > 1 ? ` · ${model.formatCondition(alert)}` : "";
      const main = `<button type="button" class="lab-mdr-alert-main" data-trend-alert="${esc(alert.id)}" aria-pressed="${focused === alert.id}" title="แตะเพื่อดูช่วงนี้ในกราฟแนวโน้ม (แตะซ้ำ = เลิกเน้น)"><span class="lab-mdr-alert-text">${esc(model.trendAlertText(alert))}</span><span class="lab-mdr-alert-when">${esc(alertWhen(alert) + where)}</span></button>`;
      let side;
      if (alert.acknowledged) {
        const at = alert.acknowledged_at ? new Date(alert.acknowledged_at) : null;
        const title = at && !Number.isNaN(at.getTime()) ? ` title="${esc(`รับทราบเมื่อ ${at.toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" })}`)}"` : "";
        side = `<p class="lab-mdr-alert-ack"${title}>รับทราบแล้ว โดย ${esc(alert.acknowledged_by_name || "–")} · ${esc(alert.ack_note)}</p>`;
      } else if (!canAck) {
        side = `<span class="lab-mdr-alert-state">ยังไม่รับทราบ</span>`;
      } else if (ackOpen === alert.id) {
        side = `<form class="lab-mdr-ack" data-ack-form="${esc(alert.id)}" novalidate>
          <label class="lab-mdr-ack-label" for="mdr-ack-note">สาเหตุ (จำเป็น)</label>
          <input class="input" id="mdr-ack-note" name="note" maxlength="${ACK_MAX}" autocomplete="off" enterkeyhint="done" aria-describedby="mdr-ack-msg" title="พิมพ์สาเหตุ ${ACK_MIN}–${ACK_MAX} ตัวอักษร เช่น เปลี่ยนล็อตสารตัวเร่ง" />
          <span class="lab-mdr-ack-actions"><button type="submit" class="btn">บันทึก</button><button type="button" class="btn secondary" data-ack-cancel>ยกเลิก</button></span>
          <p class="lab-mdr-ack-msg" id="mdr-ack-msg" role="alert" hidden></p>
        </form>`;
      } else {
        side = `<button type="button" class="btn secondary lab-mdr-ack-btn" data-trend-ack="${esc(alert.id)}" aria-expanded="false">รับทราบ</button>`;
      }
      return `<li class="lab-mdr-alert ${alert.acknowledged ? "is-acked" : "is-new"}" data-alert="${esc(alert.id)}">${main}${side}</li>`;
    }).join("");
    return `<section class="card lab-mdr-alerts" aria-labelledby="mdr-alerts-title">
      <h2 class="lab-mdr-alerts-title" id="mdr-alerts-title" title="${esc(TREND_TITLE)}">${WARN_ICON}สัญญาณแนวโน้ม</h2>
      <ul class="lab-mdr-alert-list">${items}</ul>
    </section>${noticeHtml}`;
  }
  // สาเหตุของการรับทราบ: ตัดช่องว่างหน้าหลัง แล้วต้องยาว 3–500 ตัวอักษร (นับแบบเดียวกับ char_length ของฐานข้อมูล)
  function ackNote(value) {
    const note = String(value ?? "").trim();
    const length = [...note].length;
    if (length < ACK_MIN) return { ok: false, message: `พิมพ์สาเหตุอย่างน้อย ${ACK_MIN} ตัวอักษร` };
    if (length > ACK_MAX) return { ok: false, message: `สาเหตุยาวได้ไม่เกิน ${ACK_MAX} ตัวอักษร` };
    return { ok: true, note };
  }
  // ข้อผิดพลาดของ app_lab_mdr_trend_ack → ข้อความสำหรับผู้ใช้ · refresh = อ่านสัญญาณใหม่ (สถานะเปลี่ยนไปแล้ว) · null = ใช้ friendlyError ของ app.js
  function ackError(error) {
    const text = String(error?.message ?? "");
    if (/LAB_MDR_TREND_INVALID_NOTE/.test(text)) return { message: `สาเหตุต้องยาว ${ACK_MIN}–${ACK_MAX} ตัวอักษร`, refresh: false };
    if (/LAB_MDR_TREND_ALREADY_ACKNOWLEDGED/.test(text)) return { message: "มีผู้รับทราบสัญญาณนี้แล้ว", refresh: true };
    if (/LAB_MDR_TREND_NOT_ACTIVE|LAB_MDR_TREND_NOT_FOUND/.test(text)) return { message: "สัญญาณนี้หายไปแล้ว (ผลใหม่ไม่เข้ากติกาแล้ว)", refresh: true };
    if (/SANDBOX_MODULE_UNSUPPORTED/.test(text)) return { message: "โหมดทดสอบรับทราบสัญญาณไม่ได้", refresh: false };
    if (/NOT_AUTHORIZED/.test(text)) return { message: "บัญชีนี้ดูได้อย่างเดียว รับทราบสัญญาณไม่ได้", refresh: false };
    return null;
  }

  // outOfRange = Map สูตร → result ที่รู้แล้ว (ที่เหลือแสดงว่ากำลังคำนวณ)
  // sorted = เรียงตามคอลัมน์ "นอกช่วง" (sortByOutOfRange ด้วยผลที่รู้แล้ว) · data-formula ให้หน้าเว็บเรียงแถวใหม่เมื่อผลมาทีหลัง
  // cure = Map สูตร → result ของ cureCell (null = ไม่มีสี่คอลัมน์ เงื่อนไขทดสอบ · t90 · นาทีที่กราฟนิ่ง · เวลาทดสอบแนะนำ: ฐานข้อมูลยังไม่มี app_lab_mdr_cure_times) · cureSorted = "" | "t90" | "plateau"
  // trend = Map สูตร → result ของ trendCell (null = ไม่มีคอลัมน์ "แนวโน้ม": ฐานข้อมูลยังไม่มี app_lab_mdr_trend) · trendSorted = เรียงตามคอลัมน์นั้น (เรียงได้ทีละคอลัมน์)
  function overview(partKey, formulas, { canUpload = true, outOfRange = new Map(), sorted = false, trend = null, trendSorted = false, cure = null, cureSorted = "" } = {}) {
    const part = model.findPart(partKey);
    if (!formulas.length) {
      const hint = canUpload ? { hint: "กด “อัปโหลดไฟล์ MDR” แล้วเลือกไฟล์หรือโฟลเดอร์ของวันจากเครื่อง MDR" } : {};
      return `<section class="card">${sections.emptyBlock(`ยังไม่มีผล${part.label}`, hint)}</section>`;
    }
    const resultOf = (item) => outOfRangeKnown(item) ?? outOfRange.get(item.formula);
    const known = new Map(formulas.map((item) => [item.formula, resultOf(item)]));
    const byName = new Map(formulas.map((item) => [item.formula, item]));
    const names = formulas.map((item) => item.formula);
    const byCure = cure && (cureSorted === "t90" || cureSorted === "plateau") ? cureSorted : "";
    const byTrend = !byCure && Boolean(trend && trendSorted);
    const ordered = byCure ? sortByCure(names, cure, byCure).map((name) => byName.get(name))
      : byTrend ? sortByTrend(names, trend).map((name) => byName.get(name))
      : sorted ? sortByOutOfRange(names, known).map((name) => byName.get(name)) : formulas;
    const rows = ordered.map((item) => `<tr data-formula="${esc(item.formula)}">
        <th scope="row" class="lab-name"><a href="${esc(model.routeUrl({ part: partKey, formula: item.formula }))}">${esc(item.formula)}</a></th>
        <td class="num">${esc(item.tests)}</td>
        <td class="num">${esc(item.days)}</td>
        <td>${esc(model.formatDate(item.last_date))}</td>${cure ? cureCells(cure.get(item.formula), item) : ""}
        <td class="num lab-mdr-oor" data-oor="${esc(item.formula)}">${outOfRangeCell(resultOf(item))}</td>${trend ? `
        <td class="num lab-mdr-trend-col" data-trend-cell="${esc(item.formula)}">${trendCell(trend.get(item.formula))}</td>` : ""}
      </tr>`).join("");
    return `<div class="lab-head lab-mdr-head">${lotForm()}</div>
    <section class="card flush lab-mdr-formulas">
      <div class="table-wrap"><table class="lab-table lab-mdr-overview"><caption class="sr-only">สูตรที่มีผล${esc(part.label)}</caption>
        <thead><tr><th scope="col">สูตร (Formula)</th><th scope="col" class="num">จำนวนครั้ง</th><th scope="col" class="num">จำนวนวัน</th><th scope="col">ทดสอบล่าสุด</th>${cure ? cureHeads(byCure) : ""}${outOfRangeHead(sorted && !byTrend && !byCure)}${trend ? trendHead(byTrend) : ""}</tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
    </section>`;
  }

  /* ---------- หน้าสูตร ---------- */

  function formulaSelect(formulas, selected) {
    const names = formulas.map((item) => item.formula);
    if (selected && !names.includes(selected)) names.push(selected);
    return names.map((name) => `<option value="${esc(name)}"${name === selected ? " selected" : ""}>${esc(name)}</option>`).join("");
  }

  // ค้นหาล็อต (Batch lot): ddmmyy-สูตร-โม่-เส้น · ข้อความที่อ่านไม่ได้ขึ้นใน #mdr-lot-msg (lab-mdr-page.js) รูปแบบอธิบายที่ title ไม่ใช่ข้อความถาวร
  function lotForm() {
    return `<form class="lab-mdr-lotform" id="mdr-lot-form" role="search" novalidate>
      <input class="input" type="search" id="mdr-lot" name="lot" maxlength="80" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="search" aria-label="ค้นหาล็อต (Batch lot)" aria-describedby="mdr-lot-msg" placeholder="ค้นหาล็อต (Batch lot)" title="รูปแบบ ddmmyy-สูตร-โม่-เส้น เช่น 051126-B0005-1-1 (โม่และเส้นไม่ต้องใส่ก็ได้)" />
      <button class="btn secondary" type="submit">ค้นหา</button>
      <p class="lab-mdr-lotmsg" id="mdr-lot-msg" role="status" hidden></p>
    </form>`;
  }
  // ตัวกรองล็อตที่ใช้อยู่ (ปุ่มลบ = ลิงก์กลับหน้าสูตรเดิมไม่มีล็อต)
  function lotChip(route) {
    return `<span class="lab-mdr-lotchip" role="group" aria-label="ตัวกรองล็อต"><span>ล็อต <b>${esc(route.lot)}</b></span><a class="lab-mdr-lotchip-x" href="${esc(model.routeUrl({ part: route.part, formula: route.formula, date: route.date }))}" aria-label="ล้างตัวกรองล็อต ${esc(route.lot)}" title="ล้างตัวกรองล็อต">×</a></span>`;
  }

  // หัวหน้าสูตร: ตัวเลือกสูตร (ชื่อสูตรแสดงที่นี่ที่เดียว) · ตัวกรองล็อต · ค้นหาล็อต · ช่วงวันของกราฟอยู่ในการ์ดของกราฟแต่ละอัน
  function formulaHead(route, formulas) {
    return `<div class="lab-head lab-mdr-head">
      <h2 class="lab-title"><label class="sr-only" for="mdr-formula">สูตร</label><select class="lab-title-select" id="mdr-formula">${formulaSelect(formulas, route.formula)}</select></h2>
      ${route.lot ? lotChip(route) : ""}${lotForm()}
    </div>`;
  }

  // zoom = ช่วงที่เลือกของกราฟแนวโน้ม (ดู trendRange) ตารางแสดงเฉพาะวันในช่วงนั้น
  // data.references = คำตอบของ app_lab_mdr_reference (referenceFromSummary) ไม่มี = ช่วงอ้างอิงอัตโนมัติทุกเงื่อนไข
  // curveZoom = ช่วงวันของกราฟแรงบิด F1 (ดู curveRange) วันในช่วงนั้นมีป้าย "ในกราฟแรงบิด" ในตาราง (หน้าเว็บแก้ป้ายตามวันที่วาดได้จริงหลังอ่านกราฟ)
  // condition = เงื่อนไขของกราฟแนวโน้ม (model.conditionKey) ไม่ระบุ/ไม่พบ = เงื่อนไขที่มีผลมากที่สุด
  function formulaBody(route, data, zoom, curveZoom = curveDefaultZoom(route.part), condition = null) {
    const part = model.findPart(route.part);
    const days = model.groupByDate(data.tests);
    if (!days.length) {
      // data.lot = { filter } เมื่อมีตัวกรองล็อต (หน้าวาด data.tests เฉพาะครั้งของล็อตนั้นแล้ว) filter = null เมื่อล็อตใน URL ไม่ใช่ล็อตของสูตรนี้
      const text = !route.lot ? `ไม่พบผล${part.label}ของสูตร “${route.formula}”`
        : data.lot?.filter ? `ไม่พบผล${part.label}ของสูตร “${route.formula}” ที่ระบุล็อต “${route.lot}”` : model.lotError({ error: "format" });
      return `${formulaHead(route, data.formulas)}<section class="card">${sections.emptyBlock(text)}</section>`;
    }
    const curveDates = part.hasCurve ? curveRangeDates(days, curveRange(curveZoom, days)) : [];
    const shownDays = rangeDays(days, trendRange(zoom, days));
    // #mdr-alerts = แถบสัญญาณแนวโน้ม (trendStrip) หน้าเว็บเติมหลังอ่าน app_lab_mdr_trend · ว่าง = ไม่มีแถบ
    return `${formulaHead(route, data.formulas)}
      <div class="lab-mdr-alerts-slot" id="mdr-alerts"></div>
      ${part.hasCurve ? curveCard(days, curveDates, data, route.part) : ""}${trendCard(route, days, trendCondition(data.tests, condition))}
      <section class="card flush lab-results-card" aria-labelledby="mdr-table-title">
        <div class="card-heading"><div class="lab-table-head"><h2 id="mdr-table-title" title="แสดงวันในช่วงเดียวกับกราฟแนวโน้ม (เลือกช่วงที่แถบของกราฟแนวโน้ม)">ผลทดสอบรายครั้ง<span class="sr-only"> ช่วงวันเดียวกับกราฟแนวโน้ม</span></h2></div></div>
        <div class="lab-table-scroll lab-mdr-scroll" id="mdr-table-scroll" tabindex="0" role="region" aria-labelledby="mdr-table-title">${resultsTable(route.part, shownDays, curveDates, days, data.references?.active ?? [])}</div>
      </section>`;
  }

  // เงื่อนไขของกราฟแนวโน้มที่ใช้จริง: ที่เลือกไว้ถ้ายังมีในผล ไม่อย่างนั้นเงื่อนไขของครั้งล่าสุด (ช่วงตั้งต้น = วันล่าสุด จึงไม่เปิดมาเจอกราฟว่าง)
  function trendCondition(tests, wanted) {
    const conditions = model.conditionsOf(tests);
    if (conditions.some((item) => item.key === wanted)) return wanted;
    const latest = tests.reduce((best, test) => (!best || `${test.test_date} ${test.test_time}` > `${best.test_date} ${best.test_time}` ? test : best), null);
    return latest ? model.conditionKey(latest) : null;
  }

  /* ---------- กราฟแรงบิด (F1) และช่วงวันของกราฟ ---------- */
  // หน่วยของช่วง = วันที่มีผลทดสอบ เหมือนกราฟแนวโน้ม · เริ่มที่วันล่าสุดวันเดียว (หน้าจอเครื่องของวันนี้) แคบสุด 1 วัน
  // หนึ่งวัน = หนึ่งเส้นต่อครั้ง สีต่อครั้ง ปุ่มเส้นต่อครั้ง (ID + เวลา) · หลายวัน = สีต่อวัน ปุ่มเส้นต่อวัน (วันที่ + จำนวนครั้ง) ป้าย = t90 เฉลี่ยของแต่ละวัน
  // ช่วงเริ่มต้น: F1 = วันล่าสุดวันเดียว · F2 = ทุกวันของสูตรซ้อนกันเหมือนหน้าจอเครื่อง (ปุ่ม "ทั้งหมด") · ?date= ในลิงก์ชนะค่าเริ่มต้น (หน้าเว็บตั้งที่ lab-mdr-page.js)
  const CURVE_DEFAULT_DAYS = 1;
  const CURVE_MIN_DAYS = 1;
  const curveDefaultZoom = (partKey) => (partKey === "F2" ? { kind: "all" } : { kind: "latest" });
  const curveRange = (zoom, days) => resolveRange(zoom, days, { latest: CURVE_DEFAULT_DAYS, min: CURVE_MIN_DAYS });
  // วันในช่วง เรียงเก่า → ใหม่ (ลำดับสีและปุ่มเส้นของหลายวัน)
  const curveRangeDates = (days, range) => oldestFirst(days).slice(range.start, range.end).map((day) => day.date);
  // ลิงก์ ?date= และปุ่ม "ดูกราฟ" ในตาราง = วันนั้นวันเดียว (วันล่าสุด = "วันล่าสุด" ซึ่งตามวันใหม่ที่อัปโหลดเข้ามา) ไม่พบวันนั้น = วันล่าสุด
  function curveZoomFor(days, date) {
    const index = oldestFirst(days).findIndex((day) => day.date === date);
    if (index < 0 || index === days.length - 1) return { kind: "latest" };
    return { kind: "dates", from: date, to: date };
  }

  /* ---------- ช่วงที่ผู้ใช้ซูม/เลื่อนเอง เก็บเป็นวันที่ ---------- */
  // lab-range.js เก็บช่วง custom เป็นตำแหน่งในรายการวัน อัปโหลดวันที่เก่ากว่าเข้ามาแล้วตำแหน่งเลื่อน (เปิด 10 พ.ย. อยู่ กลายเป็น 2 พ.ย.)
  // หน้านี้จึงเก็บช่วงที่ไม่ติดวันล่าสุดเป็น { kind: "dates", from, to } (วันที่ ISO) และแปลงเป็นตำแหน่งตอนวาดทุกครั้ง
  // ช่วงที่ติดวันล่าสุด (follow) คงเป็น custom ตามขนาด เพื่อเลื่อนตามวันใหม่ที่เข้ามาเหมือนเดิม
  const monthsOf = (days) => oldestFirst(days).map((day) => rangeKit.monthOf(day.date));
  function toDayZoom(zoom, days) {
    if (zoom?.kind !== "custom" || zoom.follow) return zoom;
    const list = oldestFirst(days);
    const from = list[zoom.start]?.date;
    const to = list[zoom.end - 1]?.date;
    return from && to ? { kind: "dates", from, to } : zoom;
  }
  // ช่วงวันที่ที่เก็บไว้ใช้ตามนั้นพอดี (เดือนที่มี 2 วันแล้วกดเลื่อน ‹ › ยังกว้าง 2 วัน ไม่ขยายถึง min) ตัวเลือกอื่นผ่าน lab-range.js
  function resolveRange(zoom, days, { latest, min }) {
    const exact = fromDayZoom(zoom, days);
    if (zoom?.kind === "dates" && exact.kind === "custom") return { start: exact.start, end: exact.end };
    return rangeKit.resolve(exact, monthsOf(days), { latest, min, exactMonths: true });
  }
  function fromDayZoom(zoom, days) {
    if (zoom?.kind !== "dates") return zoom;
    const dates = oldestFirst(days).map((day) => day.date);
    const start = dates.findIndex((date) => date >= zoom.from);
    const end = dates.findLastIndex((date) => date <= zoom.to) + 1;
    return start >= 0 && end > start ? { kind: "custom", start, end, follow: false } : { kind: "latest" };
  }

  // การ์ดกราฟแรงบิด: หัวการ์ด (ชื่อกราฟ + วันที่เมื่อแสดงวันเดียว) + แถบช่วงวันของกราฟนี้ → ปุ่มเส้น → กราฟ
  // ปุ่มเส้นและกราฟวาดที่ lab-mdr-page.js (กราฟหลายวันอ่านจาก app_lab_mdr_curves) · วันเดียวของ feed วาดปุ่มเส้นไว้เลย
  function curveCard(days, dates, data, partKey = "F1") {
    const bar = rangeKit.toolbar({
      ids: { bar: "mdr-curve-zoom", from: "mdr-curve-date-from", to: "mdr-curve-date-to" },
      titles: { latest: "วันล่าสุดที่มีผลทดสอบ", all: "ทุกวันที่มีผลทดสอบ" },
      latestLabel: "วันล่าสุด",
      label: "ช่วงวันของกราฟแรงบิด",
      picker: "dates",
    });
    const ready = dates.length === 1 && dates[0] === data.curveDate ? curveView(days, dates, data.curves, 1) : null;    const unitNote = model.findPart(partKey)?.curveUnitNote ?? "";
    return `<section class="card lab-chart-card lab-mdr-chart" aria-labelledby="mdr-curve-title">
        <div class="lab-mdr-chart-head">
          <h2 class="lab-mdr-chart-title" id="mdr-curve-title"${unitNote ? ` title="${esc(unitNote)}"` : ""}>กราฟแรงบิด<span class="lab-mdr-chart-when" id="mdr-curve-when">${esc(curveWhen(dates))}</span></h2>
          ${bar}
          <div class="lab-mdr-legend" id="mdr-legend" role="group" aria-label="${esc(legendLabel(dates))}">${ready?.legend ?? ""}</div>
        </div>
        <div class="lab-mdr-strip" id="mdr-strip"></div>
        <div class="lab-plot-wrap">
          <div class="lab-plot lab-mdr-plot" id="mdr-plot" tabindex="0" role="img" aria-label="${esc(plotLabel(dates, partKey))}"></div>
          <div class="lab-tip lab-mdr-tip" id="mdr-tip" hidden></div>
        </div>
        <p class="lab-mdr-trend-note" id="mdr-curve-note" aria-live="polite"></p>
        <p class="sr-only" id="mdr-curve-announce" aria-live="polite"></p>
      </section>`;
  }

  // ข้อความใต้กราฟแรงบิดของช่วงวัน dates: ทุกครั้งมีกราฟ = ไม่มีข้อความ · บางครั้งไม่มี (F2 ที่ยังไม่ได้อัปโหลดไฟล์กราฟ) = บอกจำนวนที่มี · ไม่มีเลย = บอกสั้น ๆ
  // shown = จำนวนเส้นที่วาด · canUpload = false (บัญชีดูอย่างเดียว) ไม่บอกให้อัปโหลด
  function curveNote(days, dates, shown, partKey = "F1", { canUpload = true } = {}) {
    const total = days.filter((day) => dates.includes(day.date)).reduce((sum, day) => sum + day.tests.length, 0);
    if (shown >= total && shown > 0) return "";
    if (shown > 0) return `มีกราฟ ${shown} จาก ${total} ครั้ง`;
    if (partKey === "F2") return canUpload ? "ยังไม่มีกราฟของครั้งเหล่านี้ — อัปโหลดไฟล์กราฟ (โฟลเดอร์ MDRf2)" : "ยังไม่มีกราฟของครั้งเหล่านี้";
    return "ไม่มีกราฟแรงบิดในช่วงวันที่เลือก";
  }

  // วันที่ในหัวการ์ดเฉพาะตอนแสดงวันเดียว (หลายวัน: วันที่อยู่บนปุ่มเส้นของแต่ละวันแล้ว ไม่ซ้ำ)
  const curveWhen = (dates) => (dates.length === 1 ? ` · ${model.formatDate(dates[0])}` : "");
  const legendLabel = (dates) => (dates.length > 1 ? "แสดงหรือซ่อนเส้นของแต่ละวัน" : "แสดงหรือซ่อนเส้นของแต่ละครั้ง");
  function plotLabel(dates, partKey = "F1") {
    const part = model.findPart(partKey);
    const unit = part?.curveUnit ? ` (${part.curveUnit})` : "";
    const note = part?.curveUnitNote ? ` ${part.curveUnitNote}` : "";
    if (dates.length > 1) return `กราฟแรงบิด${unit} ตามเวลา (นาที) ทุกครั้งของ ${dates.length} วัน ตั้งแต่ ${model.formatDate(dates[0])} ถึง ${model.formatDate(dates.at(-1))} สีตามวัน ชี้ที่กราฟหรือกดปุ่มลูกศรเพื่อดู t90 เฉลี่ยของแต่ละวัน${note}`;
    return `กราฟแรงบิด${unit} ตามเวลา (นาที) ทุกครั้งของวันที่ ${model.formatDate(dates[0] ?? "")} ชี้ที่กราฟหรือกดปุ่มลูกศรเพื่อดู t90 ของแต่ละครั้ง${note}`;
  }

  // เส้นของกราฟแรงบิดในช่วงวัน dates (เก่า → ใหม่) · curves = [{ id, curve }] จาก feed (ทุกวินาที) หรือ app_lab_mdr_curves (step วินาทีต่อจุด)
  // วันของแต่ละเส้นมาจากผลทดสอบ (days) ไม่ใช่จากกราฟ เส้นที่ไม่มีผลทดสอบคู่ หรืออยู่นอกช่วง ไม่วาด
  // คืน { multi, series: [{ id, day, color, curve, step, t90, t100, machineId }], legend } ลำดับเส้น = ลำดับตาราง (วันเก่าก่อนเมื่อหลายวัน)
  // ค่ากราฟตามไฟล์ทุกประการ ไม่แปลงค่า
  // fold = false (โทรศัพท์): ปุ่มเส้นทุกปุ่มอยู่ในแถวเลื่อนแนวนอนแถวเดียว ไม่พับไว้หลังปุ่มเปิด/ปิด
  function curveView(days, dates, curves, step = 1, { fold = true } = {}) {
    const byId = new Map(curves.filter((item) => Array.isArray(item?.curve)).map((item) => [String(item.id), item.curve]));
    const multi = dates.length > 1;
    const series = [];
    const groups = [];
    dates.forEach((date, dayIndex) => {
      const tests = (days.find((day) => day.date === date)?.tests ?? []).filter((test) => byId.has(String(test.id)));
      if (!tests.length) return;
      const dayColor = lineColor(dayIndex);
      groups.push({ date, color: dayColor, count: tests.length });
      tests.forEach((test) => series.push({
        id: String(test.id), day: date, color: multi ? dayColor : lineColor(series.length), curve: byId.get(String(test.id)), step,
        t90: test.t90_s ?? null, t100: test.t100_s ?? null, machineId: test.machine_id ?? "", label: model.lotLabel(test).text, time: test.test_time ?? "",
      }));
    });
    const keys = multi
      ? groups.map((group) => `<button type="button" class="lab-mdr-key" data-day="${esc(group.date)}" aria-pressed="true" title="${KEY_TITLE}" style="--line-color:${group.color}">
        <span class="lab-mdr-swatch" aria-hidden="true"></span><span>${esc(model.formatDate(group.date))}</span><small>${group.count} ครั้ง</small>
      </button>`).join("")
      : series.map((item) => `<button type="button" class="lab-mdr-key" data-test="${esc(item.id)}" aria-pressed="true" title="${KEY_TITLE}" style="--line-color:${item.color}">
        <span class="lab-mdr-swatch" aria-hidden="true"></span><span>${esc(item.label)}</span><small>${esc(item.time)}</small>
      </button>`).join("");
    // keys/count ให้หน้าวาดปุ่มเส้นใหม่เมื่อข้ามเส้นแบ่งโทรศัพท์ (หมุนจอ) โดยไม่อ่านกราฟซ้ำ
    const count = multi ? groups.length : series.length;
    return { multi, series, legend: fold ? legendHtml(keys, count, multi) : keys, keys, count };
  }

  // ปุ่มเส้นเกิน 8 ปุ่ม (วันละ 15 ครั้งเป็นปกติ) กินความสูงสามแถวเหนือกราฟ: พับไว้หลังปุ่มเดียว กดแล้วกางออก (ปุ่มเปิด/ปิดของเบราว์เซอร์ ไม่ใช่ popup)
  // สีของแต่ละเส้นยังอ่านได้จากป้าย t90 ตอนชี้/แตะกราฟ
  const KEYS_OPEN_MAX = 8;
  const KEY_TITLE = "กดเพื่อดูเฉพาะเส้นนี้ · กดเส้นอื่นเพื่อดูเพิ่ม · กดเส้นสุดท้ายที่แสดงอยู่เพื่อดูทุกเส้น";
  function legendHtml(keys, count, multi) {
    if (count <= KEYS_OPEN_MAX) return keys;
    const label = multi ? "เลือกวันที่แสดงในกราฟ" : "เลือกเส้นที่แสดงในกราฟ";
    return `<button type="button" class="lab-mdr-keys-toggle" id="mdr-keys-toggle" aria-expanded="false" aria-controls="mdr-legend-keys"><span>${label}</span><small id="mdr-keys-hidden"></small><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button><div class="lab-mdr-keys" id="mdr-legend-keys" hidden>${keys}</div>`;
  }

  // แถวป้ายของกราฟหลายวัน: t90 เฉลี่ยของเส้นที่แสดงอยู่ของแต่ละวัน (ครั้งที่ไม่ถึง 90% ไม่นับ) ลำดับวันเก่า → ใหม่
  function dayTipRows(series) {
    const byDay = new Map();
    series.forEach((item) => {
      if (!byDay.has(item.day)) byDay.set(item.day, { color: item.color, date: item.day, values: [] });
      if (Number.isFinite(item.t90)) byDay.get(item.day).values.push(item.t90);
    });
    return [...byDay.values()].map((row) => ({ color: row.color, date: row.date, t90: row.values.length ? Math.round(model.mean(row.values)) : null }));
  }

  // ป้ายไม่สูงเกินกราฟ (สูง 220–340px): แสดง 8 วันล่าสุดที่แสดงอยู่ ที่เหลือบอกเป็นจำนวน (ซ่อนวันด้วยปุ่มเส้นเพื่อดูวันที่เก่ากว่า)
  const TIP_DAYS = 8;
  function dayTipHtml(rows) {
    const more = Math.max(0, rows.length - TIP_DAYS);
    const items = rows.slice(more).map((row) => `<span class="lab-mdr-tip-row" style="--line-color:${row.color}"><span class="lab-mdr-swatch" aria-hidden="true"></span>${esc(model.formatDate(row.date))}<b>${esc(model.formatClock(row.t90))}</b></span>`).join("");
    return `<span class="lab-tip-when">t90 เฉลี่ย (นาที:วินาที)</span>${more ? `<span class="lab-mdr-tip-more">วันก่อนหน้าอีก ${more} วัน</span>` : ""}${items}`;
  }

  // กราฟแนวโน้มรายวัน (ทีละค่า สลับด้วยปุ่ม) + แถบช่วงวัน (lab-range.js) วาดและผูกที่ lab-mdr-page.js ด้วย trendSvg
  // การ์ดนี้เป็นมุมมองข้ามวันของทั้งสองชุด แถบของการ์ดนี้แยกจากแถบของกราฟแรงบิด (คนละการ์ด คนละช่วง)
  // condition = เงื่อนไขที่กราฟแสดง (trendCondition) · สูตรที่มีหลายเงื่อนไขมีช่องเลือกเงื่อนไข (<select> ของเบราว์เซอร์) เงื่อนไขเดียวไม่มีช่อง (บอกในตารางแล้ว)
  // ป้ายของจุดที่ชี้/แตะ (#mdr-trend-tip) และแถบเหนือกราฟของโทรศัพท์ (#mdr-trend-strip) ใช้กลไกเดียวกับกราฟแรงบิด (lab-mdr-page.js bindTrend)
  // #mdr-refset = ปุ่ม "ตั้งช่วงอ้างอิง" + popup (data-popup ในกรอบเดียวกับปุ่ม ปิดด้วย closePopup ของ app.js) หน้าเว็บแสดงเฉพาะผู้เขียนของ LAB เมื่อฐานข้อมูลมี app_lab_mdr_reference
  // #mdr-trend-few = ยังเตือนแนวโน้มไม่ได้ของค่าและเงื่อนไขที่กราฟแสดง (trendFewText) หน้าเว็บเติมหลังอ่าน app_lab_mdr_trend
  function trendCard(route, days, condition = null) {
    const modes = chartModes(days);
    const conditions = model.conditionsOf(days.flatMap((day) => day.tests));
    const picker = conditions.length > 1
      ? `<select class="select lab-month lab-mdr-cond" id="mdr-cond" data-native-select aria-label="เงื่อนไขการทดสอบของกราฟแนวโน้ม (เวลาทดสอบ · อุณหภูมิ)">${conditions.map((item) => `<option value="${esc(item.key)}"${item.key === condition ? " selected" : ""}>${esc(model.formatCondition(item))} (${item.n} ครั้ง)</option>`).join("")}</select>`
      : "";
    const bar = rangeKit.toolbar({
      ids: { bar: "mdr-zoom", from: "mdr-month-from", to: "mdr-month-to" },
      titles: { latest: `${TREND_DEFAULT_DAYS} วันล่าสุดที่มีผลทดสอบ`, all: "ทุกวันที่มีผลทดสอบ" },
      latestLabel: `ล่าสุด ${TREND_DEFAULT_DAYS} วัน`,
      label: "ช่วงวันของกราฟแนวโน้มและตาราง",
    });
    return `<section class="card lab-chart-card lab-mdr-trend" aria-labelledby="mdr-trend-title">
        <div class="lab-mdr-trend-head">
          <h2 class="sr-only" id="mdr-trend-title">กราฟแนวโน้มรายวัน</h2>
          <div class="lab-seg" role="group" aria-label="ค่าที่แสดงในกราฟ">${modes.map((mode, index) => `<button type="button" class="lab-seg-btn" data-trend="${mode.key}" aria-pressed="${index === 0}">${esc(mode.label)}</button>`).join("")}</div>
          ${picker}
          ${bar}
        </div>
        <div class="lab-mdr-strip" id="mdr-trend-strip"></div>
        <div class="lab-plot-wrap">
          <div class="lab-plot lab-mdr-trend-plot" id="mdr-trend" tabindex="0" role="img" aria-label="กราฟแนวโน้มรายวันของสูตร ${esc(route.formula)}"></div>
          <div class="lab-tip lab-mdr-tip" id="mdr-trend-tip" hidden></div>
        </div>
        <div class="lab-mdr-trend-foot">
          <p class="lab-mdr-trend-key"><span class="lab-mdr-k lab-mdr-k-dot"></span>แต่ละครั้ง<span class="lab-mdr-k lab-mdr-k-avg"></span>AVG รายวัน<span class="lab-mdr-key-band" id="mdr-centre-key" hidden><span class="lab-mdr-k lab-mdr-k-centre"></span><span title="${esc(`AVG ของผลช่วงอ้างอิง (${REF_NOT_SPEC})`)}">ค่าอ้างอิง (Reference)</span></span><span class="lab-mdr-key-band" id="mdr-band-key" hidden><span class="lab-mdr-k lab-mdr-k-band"></span><span title="${esc(`${REF_RULE} · ไม่เปลี่ยนตามช่วงวันที่เลือก`)}">ช่วงอ้างอิง (Reference range)</span><span class="lab-mdr-k lab-mdr-k-out"></span>นอกช่วง</span></p>
          <p class="lab-mdr-trend-note" id="mdr-trend-note" aria-live="polite"></p>
          <div class="lab-mdr-refset" id="mdr-refset" hidden>
            <button type="button" class="btn secondary small lab-mdr-refset-btn" id="mdr-refset-btn" aria-haspopup="dialog" aria-expanded="false" aria-controls="mdr-refset-pop" title="${esc(`เลือกช่วงวันที่ของผลที่ใช้เป็นช่วงอ้างอิงของเงื่อนไขที่กราฟแสดง (${REF_NOT_SPEC})`)}">ตั้งช่วงอ้างอิง</button>
            <div class="lab-mdr-refpop" id="mdr-refset-pop" role="dialog" aria-labelledby="mdr-refpop-title" data-popup hidden></div>
          </div>
        </div>
        <p class="lab-mdr-trend-few" id="mdr-trend-few" title="${esc(TREND_TITLE)}" hidden></p>
        <p class="sr-only" id="mdr-range-announce" aria-live="polite"></p>
      </section>`;
  }

  // คอลัมน์ของตาราง: ID เวลา แล้วค่าที่สรุป (และผลของเครื่องเมื่อมีครั้งที่ไม่ใช่ OK) · ts2 ของ F2 ไม่มีในไฟล์ จึงไม่แสดงคอลัมน์ที่ว่างทั้งคอลัมน์
  // curveDates = วันที่อยู่ในกราฟแรงบิดตอนนี้ (รายการ หรือวันเดียว) วันนั้นมีป้าย "ในกราฟแรงบิด" วันอื่นมีปุ่ม "ดูกราฟ"
  // เงื่อนไข (เวลาทดสอบ · อุณหภูมิ) บอกครั้งเดียวในที่ที่กว้างที่สุดที่ยังเหมือนกัน: ทั้งตาราง > ทั้งวัน (หัววัน) > กลุ่มในวัน (หัวกลุ่ม)
  // AVG/SD ต่อกลุ่มเงื่อนไขในวัน: วันที่มีสองเงื่อนไขมี AVG/SD สองชุด แต่ละชุดอยู่ใต้หัวกลุ่มของตัวเอง
  // allDays = ทุกวันของสูตร (ไม่ระบุ = days) ใช้คำนวณช่วงอ้างอิงแบบเดียวกับกราฟแนวโน้ม: ค่า (MH−ML, ts2, t90) ที่อยู่นอกช่วงของเงื่อนไขนั้นมีสีแดง + ▲/▼ + ข้อความสำหรับโปรแกรมอ่านหน้าจอ
  // references = ช่วงอ้างอิงที่ตั้งไว้ (active ของ app_lab_mdr_reference) ไม่มี = อัตโนมัติ
  function resultsTable(partKey, days, curveDates, allDays = days, references = []) {
    const charted = new Set(Array.isArray(curveDates) ? curveDates : curveDates ? [curveDates] : []);
    const { keys: bandKeys, bandFor } = bandLookup(allDays, references);
    const part = model.findPart(partKey);
    // ครั้งที่ยางไม่พองตัว (F2) / ยางไม่สุก (F1): คอลัมน์ t90 และ t100 (LEFT_OUT_RAW) คงไว้แม้ทุกครั้งไม่นับ (ไม่พองตัว = "–" · ไม่สุก = ค่าที่เครื่องวัดสีเทา พร้อมเหตุผล ไม่ใช่คอลัมน์หายไปเฉย ๆ)
    //   t100 คงไว้เฉพาะเมื่อมีค่าที่เครื่องวัดได้ (t100_raw): ฐานข้อมูลก่อน 20270217010000 ไม่มี t100 จึงไม่มีคอลัมน์ "–" ทั้งคอลัมน์
    const leftOutTests = days.flatMap((day) => day.tests.filter((test) => test.no_swell || test.not_cured));
    const noSwell = leftOutTests.some((test) => test.no_swell);
    const notCured = leftOutTests.some((test) => test.not_cured);
    const keptLeftOut = (key) => key in LEFT_OUT_RAW && leftOutTests.length > 0
      && (key === "t90_s" || leftOutTests.some((test) => Number.isFinite(test[LEFT_OUT_RAW[key]])));
    // เครื่องเขียน T100 0:00 (t100_s = 0 · 20270218010000): ไม่นับใน AVG/SD แต่คอลัมน์ t100 คงไว้แม้ทุกครั้งเป็น 0:00
    const noT100 = days.some((day) => day.tests.some(model.machineNoT100));
    // แรงบิดเริ่มต้นเหมือนคอลัมน์อื่น: ไม่มีค่าเลย (feed รุ่นเก่า / F2 ที่ยังไม่แนบกราฟ) = ไม่แสดงคอลัมน์ ส่วนแถวที่ไม่มีค่าในคอลัมน์ที่แสดงเป็น "–"
    const metrics = model.METRICS.filter((metric) => model.hasMetric(days, metric.key) || keptLeftOut(metric.key) || (metric.key === "t100_s" && noT100));
    const unit = part.unit ? ` (${part.unit})` : "";
    const conditions = model.conditionsOf(days.flatMap((day) => day.tests));
    const oneCondition = conditions.length === 1;
    const showResult = days.some((day) => day.tests.some((test) => notOk(test.result)));
    // หัวคอลัมน์: เวลา = (นาที:วินาที) · แรงบิดเริ่มต้น = หน่วยของกราฟ (F2 เป็น N.m ต่างจาก ML/MH ที่เป็นค่าไฟล์ผล 10 เท่า) คำอธิบายอยู่ที่ title ไม่ใช่ข้อความถาวร (ข้อความหัวคอลัมน์ยังเป็นชื่อที่โปรแกรมอ่านหน้าจอใช้)
    const headCell = (metric) => {
      if (metric.key !== START_KEY) return `<th scope="col" class="num">${esc(metric.label)}${metric.kind === "time" ? " (นาที:วินาที)" : esc(unit)}</th>`;
      const text = `${metric.label}${part.curveUnit ? ` (${part.curveUnit})` : ""}`;
      const note = [START_NOTE, part.curveUnitNote].filter(Boolean).join(" ");
      return `<th scope="col" class="num" title="${esc(note)}">${esc(text)}</th>`;
    };
    // อุณหภูมิทดสอบ (°C) ของแต่ละครั้งเป็นคอลัมน์เสมอ: สูตรเดียวทดสอบได้หลายอุณหภูมิ (เช่น SCR 150/160 °C · เจ้าของงานขอ 2026-12-17) ค่ามาจากไฟล์ของเครื่อง
    const head = `<tr><th scope="col" class="sticky">ล็อต (Batch lot)</th><th scope="col">เวลา</th><th scope="col" class="num" title="อุณหภูมิทดสอบจากไฟล์ของเครื่อง">อุณหภูมิ (°C)</th>${metrics.map(headCell).join("")}${showResult ? `<th scope="col">ผลของเครื่อง (Result)</th>` : ""}</tr>`;
    const span = 3 + metrics.length + (showResult ? 1 : 0);
    const heatCell = (test) => `<td class="num">${Number.isFinite(test.temperature_c) ? esc(String(test.temperature_c)) : "–"}</td>`;
    const cell = (metric, test) => {
      const value = model.metricValue(test, metric.key);
      if ((test.no_swell || test.not_cured) && metric.key in LEFT_OUT_RAW) {
        const note = test.no_swell ? NO_SWELL_NOTE : NOT_CURED_NOTE;
        // F1 ยางไม่สุก: แสดง t90 / t100 ที่เครื่องวัดได้ (t90_raw / t100_raw) เป็นสีเทา ให้รู้ว่าเครื่องได้ผลอะไร แต่ไม่นับ (เจ้าของงาน 2026-12-08) · ไม่มีค่า = "–"
        //   ป้าย "ยางไม่สุก" เฉพาะช่อง t90 (บอกครั้งเดียวต่อแถว) ช่อง t100 มีเหตุผลใน title และข้อความสำหรับโปรแกรมอ่านหน้าจอ
        const stored = test[LEFT_OUT_RAW[metric.key]];
        const raw = test.not_cured && Number.isFinite(stored) ? model.formatMetric(metric, stored, partKey) : "";
        if (raw) return `<td class="num lab-mdr-unmeasured" title="${esc(`${note} (${NOT_COUNTED})`)}">${esc(raw)}${metric.key === "t90_s" ? `<small class="lab-mdr-unmeasured-tag" aria-hidden="true">ยางไม่สุก</small>` : ""}<span class="sr-only"> ${esc(note)} · ${NOT_COUNTED}</span></td>`;
        return `<td class="num lab-mdr-unmeasured" title="${esc(note)}">–<span class="sr-only"> ${esc(note)}</span></td>`;
      }
      // เครื่องเขียน T100 0:00: แสดง "0:00" สีเทาแบบค่าที่ไม่นับ (เจ้าของงาน 2026-12-09)
      if (metric.key === "t100_s" && model.machineNoT100(test)) {
        return `<td class="num lab-mdr-unmeasured" title="${esc(`${NO_T100_NOTE} (${NOT_COUNTED})`)}">${esc(model.formatClock(0))}<span class="sr-only"> ${esc(NO_T100_NOTE)} · ${NOT_COUNTED}</span></td>`;
      }
      const text = model.formatMetric(metric, value, partKey);
      const band = value !== null && bandKeys.includes(metric.key) ? bandFor(metric.key, test) : null;
      if (band?.isOut(value)) {
        const below = value < band.low;
        const note = `${below ? "ต่ำกว่า" : "สูงกว่า"}ช่วงอ้างอิง (${model.formatMetric(metric, band.low, partKey)}–${model.formatMetric(metric, band.high, partKey)} ${REF_NOT_SPEC})`;
        return `<td class="num lab-mdr-out" title="${esc(note)}"><span class="lab-mdr-out-mark" aria-hidden="true">${below ? "▼" : "▲"}</span>${esc(text)}<span class="sr-only"> ${below ? "ต่ำกว่า" : "สูงกว่า"}ช่วงอ้างอิง</span></td>`;
      }
      return `<td class="num">${esc(text)}</td>`;
    };
    const result = (test) => (showResult ? (notOk(test.result) ? `<td class="lab-mdr-result-bad">${esc(test.result)}</td>` : `<td class="lab-mdr-result-ok">${esc(test.result ?? "–")}</td>`) : "");
    const body = days.map((day) => {
      const shown = charted.has(day.date);
      const mixed = day.groups.length > 1;
      const dayCondition = !oneCondition && !mixed ? `<span class="lab-mdr-day-cond">${esc(model.formatCondition(day.groups[0]))}</span>` : "";
      const dayHead = `<tr class="lab-mdr-day-row${shown ? " is-shown" : ""}"><th scope="rowgroup" colspan="${span}">
          <span class="lab-mdr-day-name">${esc(model.formatDate(day.date))}</span><span class="lab-mdr-day-count">${day.tests.length} ครั้ง</span>${dayCondition}
          ${part.hasCurve ? (shown ? `<span class="lab-mdr-day-flag">ในกราฟแรงบิด</span>` : `<button type="button" class="btn secondary small" data-show-date="${esc(day.date)}">ดูกราฟ</button>`) : ""}
        </th></tr>`;
      const blocks = day.groups.map((group) => {
        const name = model.formatCondition(group);
        const sub = mixed ? `<tr class="lab-mdr-cond-row"><th colspan="${span}">${esc(name)}<span class="lab-mdr-day-count">${group.tests.length} ครั้ง</span></th></tr>` : "";
        const label = mixed ? `<span class="sr-only"> ${esc(name)}</span>` : "";
        const rows = group.tests.map((test) => `<tr>${lotCell(test)}<td>${esc(test.test_time)}</td>${heatCell(test)}${metrics.map((metric) => cell(metric, test)).join("")}${result(test)}</tr>`).join("");
        const tail = showResult ? "<td></td>" : "";
        const avg = `<tr class="lab-mdr-stat"><th scope="row" class="sticky">AVG${label}</th><td></td><td></td>${metrics.map((metric) => `<td class="num">${esc(model.formatMetric(metric, group.stats[metric.key].avg, partKey))}</td>`).join("")}${tail}</tr>`;
        const sd = `<tr class="lab-mdr-stat lab-mdr-sd"><th scope="row" class="sticky">SD${label}</th><td></td><td></td>${metrics.map((metric) => `<td class="num">${esc(model.formatSd(metric, group.stats[metric.key].sd, partKey))}</td>`).join("")}${tail}</tr>`;
        return `${sub}${rows}${avg}${sd}`;
      }).join("");
      return `<tbody>${dayHead}${blocks}</tbody>`;
    }).join("");
    const all = oneCondition ? `<p class="lab-mdr-cond-all">ทุกครั้งทดสอบ ${esc(model.formatCondition(conditions[0]))}</p>` : "";
    // ชื่อคอลัมน์ที่ไม่นับซึ่งแสดงอยู่ (t90 หรือ t90 / t100) บอกครั้งเดียวในหมายเหตุเหนือตาราง
    const leftOutNames = metrics.filter((metric) => metric.key in LEFT_OUT_RAW).map((metric) => metric.label).join(" / ");
    // t100 "0:00" สีเทา: บอกในบรรทัดเดียวกัน เฉพาะเมื่อมีครั้งแบบนั้น (บนโทรศัพท์ไม่มี title ให้ชี้)
    const leftOut = [noSwell ? `${leftOutNames} “–” = ${NO_SWELL_NOTE}` : "", notCured ? `${leftOutNames} สีเทา = ${NOT_CURED_NOTE} เป็นค่าที่เครื่องวัดได้` : "",
      noT100 ? "t100 0:00 สีเทา = เครื่องไม่ได้ให้ค่า T100" : ""].filter(Boolean).join(" · ");
    const swellNote = leftOut ? `<p class="lab-mdr-cond-all lab-mdr-swell-note">${esc(leftOut)} (ไม่นับใน AVG/SD กราฟ และช่วงอ้างอิง)</p>` : "";
    return `${all}${swellNote}<table class="lab-table lab-mdr-table"><caption class="sr-only">ผล${esc(part.label)}รายครั้ง แบ่งตามวันและเงื่อนไขการทดสอบ พร้อมค่าเฉลี่ย (AVG) และส่วนเบี่ยงเบนมาตรฐาน (SD) ของแต่ละกลุ่ม</caption><thead>${head}</thead>${body}</table>`;
  }
  // คอลัมน์แรกของตาราง = ป้ายล็อตของครั้งนั้น (บรรทัดบน ล็อต · บรรทัดล่าง ชิ้นที่ หรือ ID ของเครื่อง) · ยังไม่มีล็อต = "ID …" กับป้ายเล็กใต้ (เฉพาะตาราง ครั้งละหนึ่งแถว)
  // ป้ายบอกเหตุผล ไม่ใช่แค่สถานะ: ล็อตมาจากไฟล์รายงานทดสอบเท่านั้น ครั้งที่ไม่มีล็อต = ยังไม่มีไฟล์รายงานที่มีแถวของครั้งนั้น (เจ้าของงาน 2026-12-03)
  // ID ในรายงานต่างจาก ID ของไฟล์เครื่อง = เครื่องหมาย ≠ (title/aria-label บอกทั้งสอง ID)
  const NO_LOT = "ยังไม่มีไฟล์รายงาน";
  // title ไม่ฟันธงว่ายังไม่ได้อัปโหลด: แถวอาจอยู่ในไฟล์ที่อัปโหลดแล้วแต่ตั้งล็อตไม่ได้ (หลายครั้งตรงกัน ชื่อไม่ตรง ส่งไม่สำเร็จ) เหตุผลรายแถวอยู่ในสรุปหลังอัปโหลด
  const NO_LOT_NOTE = "ยังไม่รู้วันผลิต: ไม่พบแถวในไฟล์รายงานทดสอบ (MDR test report) ที่ตรงกับครั้งนี้ (ชื่อ วันที่ทดสอบ เวลา) ถ้าอัปโหลดไฟล์แล้ว ดูเหตุผลในสรุปหลังอัปโหลด";
  function lotCell(test) {
    const label = model.lotLabel(test);
    const sub = label.kind === "none" ? `<small class="lab-mdr-nolot" title="${esc(NO_LOT_NOTE)}">${NO_LOT}</small>` : `<small class="lab-mdr-lotsub">${esc(label.sub)}</small>`;
    const note = idDiffersNote(test);
    const differs = model.idDiffers(test) ? `<span class="lab-mdr-iddiff" role="img" title="${esc(note)}" aria-label="${esc(note)}">≠</span>` : "";
    return `<th scope="row" class="sticky lab-mdr-lotcell"><span class="lab-mdr-lotline"><span class="lab-mdr-lotmain" title="${esc(label.text)}">${esc(label.main)}</span>${differs}</span>${sub}</th>`;
  }
  const idDiffersNote = (test) => `ID ในรายงานทดสอบ ${test.lot_report_id} ต่างจาก ID ของไฟล์เครื่อง ${test.machine_id}`;
  // ผลของเครื่องที่ควรเห็น: มีค่าและไม่ใช่ OK
  const notOk = (value) => value !== null && value !== undefined && String(value).trim() !== "" && String(value).trim().toUpperCase() !== "OK";
  const NO_SWELL_NOTE = "ยางไม่พองตัว: MH−ML น้อยกว่า 1% ของ ML หรือ t90 ถึงเวลาจบการทดสอบ";
  const NOT_CURED_NOTE = `ยางไม่สุก: MH−ML น้อยกว่า ${model.NOT_CURED_RISE} dNm`;
  const NOT_COUNTED = "ไม่นับใน AVG/SD";
  const NO_T100_NOTE = "เครื่องเขียน T100 เป็น 0:00 (ไม่มีค่า)";
  // ค่าเวลาที่ไม่นับเมื่อยางไม่พองตัว (F2) / ยางไม่สุก (F1) → ชื่อค่าเดิมที่ model.applyDisplayRules เก็บไว้ · ทั้งสองค่าใช้ช่องแบบเดียวกันในตาราง
  const LEFT_OUT_RAW = Object.freeze({ t90_s: "t90_raw", t100_s: "t100_raw" });
  const START_KEY = "start_torque";
  const START_NOTE = "แรงบิดที่วินาทีที่ 0 ของกราฟ";

  /* ---------- ผลการอัปโหลด ---------- */

  // summary = { added: {F1, F2}, duplicates, skipped: [{ reason, files }], failed: string|null, curves?: { sent, tally, unsupported, failed } }
  // curves = ผลการแนบไฟล์กราฟ F2 (ไม่มี = รอบนี้ไม่มีไฟล์กราฟ): sent = จำนวนไฟล์กราฟที่ส่งได้ · tally = model.newCurveTally() · unsupported = ฐานข้อมูลยังไม่มีฟังก์ชันแนบกราฟ
  const listFiles = (files) => `${files.slice(0, 30).map(esc).join(", ")}${files.length > 30 ? ` และอีก ${files.length - 30} ไฟล์` : ""}`;
  const CURVE_REASONS = Object.freeze([
    Object.freeze({ key: "no_result", text: "ยังไม่มีผลทดสอบของไฟล์นี้ อัปโหลดไฟล์ผลก่อน แล้วอัปโหลดไฟล์กราฟอีกครั้ง" }),
    Object.freeze({ key: "short", text: "กราฟสั้นกว่าเวลาทดสอบ (เครื่องหยุดก่อนครบเวลา)" }),
    Object.freeze({ key: "mismatch", text: "กราฟไม่ตรงกับผลทดสอบ (ค่าสูงสุดของกราฟไม่ตรงกับ MH)" }),
    Object.freeze({ key: "ambiguous", text: "มีผลทดสอบมากกว่าหนึ่งครั้งที่ชื่อ วันที่ และ ID เดียวกัน จึงไม่รู้ว่าแนบกับครั้งไหน" }),
  ]);
  function curveSummary(curves) {
    if (!curves) return { lines: "", problems: "" };
    const tally = curves.tally;
    const lines = curves.unsupported
      ? `<p class="lab-mdr-result-error">ยังบันทึกกราฟ F2 ไม่ได้ — ฐานข้อมูลยังไม่รองรับ (ไฟล์กราฟ ${curves.sent} ไฟล์ยังไม่ได้ส่ง ผลทดสอบบันทึกตามปกติ)</p>`
      : [
        `<p class="lab-mdr-result-main"><strong>แนบกราฟ ${tally.attached.length} ครั้ง</strong> <span>(${esc(model.findPart("F2").label)})</span></p>`,
        tally.already.length > 0 ? `<p>มีกราฟอยู่แล้ว ${tally.already.length} ครั้ง — ไม่ได้บันทึกซ้ำ</p>` : "",
        curves.failed ? `<p class="lab-mdr-result-error">${esc(curves.failed)}</p>` : "",
      ].join("");
    const groups = CURVE_REASONS.map((reason) => ({ reason: reason.text, files: tally[reason.key] })).filter((group) => group.files.length > 0);
    const total = groups.reduce((sum, group) => sum + group.files.length, 0);
    const problems = total > 0 ? `<details class="lab-mdr-skipped"><summary>กราฟที่ยังไม่ได้แนบ ${total} ไฟล์</summary><ul>${groups.map((group) => `<li><strong>${esc(group.reason)}</strong> · ${group.files.length} ไฟล์<small>${listFiles(group.files)}</small></li>`).join("")}</ul></details>` : "";
    return { lines, problems };
  }
  // ผลการตั้งล็อตจากไฟล์รายงานทดสอบ: lots = { sent, unsupported, failed, replacing?, plan, tally } (model.planLots / model.newLotTally) · สรุปจาก model.lotReport
  // ปุ่มแทนที่ (#mdr-lots-replace) อยู่ในส่วนวันผลิตที่ไม่ตรงกับที่เก็บไว้ ผูกที่ lab-mdr-page.js (ถามยืนยันก่อนส่งเฉพาะแถวเหล่านั้นด้วย p_replace)
  const LOT_PROBLEMS = Object.freeze({
    no_result: "ยังไม่มีผลทดสอบของแถวนี้ (ชื่อ วันที่ เวลา) อัปโหลดไฟล์ผล .ini ก่อน แล้วอัปโหลดรายงานอีกครั้ง",
    ambiguous: "มีผลทดสอบหลายครั้งที่ชื่อ วันที่ เวลาเดียวกัน และไม่มี ID ตรงกับรายงาน จึงไม่รู้ว่าเป็นครั้งไหน",
  });
  const LOT_WARNINGS = Object.freeze({
    after: "วันผลิตอยู่หลังวันทดสอบ ตรวจวัน-เดือน-ปีในชื่อไฟล์",
    old: `วันผลิตก่อนวันทดสอบเกิน ${model.LOT_OLD_DAYS} วัน`,
    id: "ID ในรายงานต่างจาก ID ของไฟล์เครื่อง",
    name: "ชื่อในไฟล์รายงานต่างจากชื่อไฟล์",
    bad: "แถวที่อ่าน ID วันที่ หรือเวลาไม่ได้ (ไม่ได้ส่ง)",
  });
  const lotGroups = (groups, texts) => groups.map((group) => `<li><strong>${esc(texts[group.key])}</strong> · ${group.count} แถว<small>${listFiles(group.entries)}</small></li>`).join("");
  function lotSummary(lots) {
    if (!lots) return { lines: "", conflicts: "", problems: "", warnings: "" };
    if (lots.unsupported) {
      return { lines: `<p class="lab-mdr-result-error">ยังบันทึกล็อตไม่ได้ — ฐานข้อมูลยังไม่รองรับ (รายงาน ${lots.sent} แถวยังไม่ได้ส่ง ผลทดสอบบันทึกตามปกติ)</p>`, conflicts: "", problems: "", warnings: "" };
    }
    const report = model.lotReport(lots);
    const lines = [
      `<p class="lab-mdr-result-main"><strong>ตั้งล็อต ${report.set} ครั้ง</strong></p>`,
      report.unchanged > 0 ? `<p>มีล็อตเดียวกันอยู่แล้ว ${report.unchanged} ครั้ง — ไม่ได้บันทึกซ้ำ</p>` : "",
      lots.failed ? `<p class="lab-mdr-result-error">${esc(lots.failed)}</p>` : "",
    ].join("");
    const conflicts = report.conflicts > 0
      ? `<div class="lab-mdr-lotconflict"><p><strong>วันผลิตไม่ตรงกับที่บันทึกไว้ ${report.conflicts} ครั้ง</strong> — ยังไม่ได้เปลี่ยน</p>
        <button type="button" class="btn secondary small" id="mdr-lots-replace"${lots.replacing ? " disabled" : ""}>${lots.replacing ? "กำลังแทนที่…" : "แทนที่ด้วยวันผลิตใหม่"}</button>
        <details class="lab-mdr-skipped"><summary>รายการที่ไม่ตรงกัน</summary><ul>${report.conflictLines.slice(0, 30).map((line) => `<li>${esc(line)}</li>`).join("")}</ul></details></div>`
      : "";
    const notSet = report.noTest + report.ambiguous;
    const problems = report.problems.length > 0 ? `<details class="lab-mdr-skipped"><summary>ตั้งล็อตไม่ได้ ${notSet} แถว</summary><ul>${lotGroups(report.problems, LOT_PROBLEMS)}</ul></details>` : "";
    const warnings = report.warnings.length > 0 ? `<details class="lab-mdr-skipped"><summary>ควรตรวจ ${report.warnings.length} เรื่อง</summary><ul>${lotGroups(report.warnings, LOT_WARNINGS)}</ul></details>` : "";
    return { lines, conflicts, problems, warnings };
  }
  function uploadResult(summary) {
    const addedTotal = summary.added.F1 + summary.added.F2;
    const parts = model.PARTS.filter((part) => summary.added[part.key] > 0).map((part) => `${part.label} ${summary.added[part.key]}`).join(" · ");
    const skippedTotal = summary.skipped.reduce((sum, group) => sum + group.files.length, 0);
    const curved = curveSummary(summary.curves);
    const lotted = lotSummary(summary.lots);
    // รอบที่เลือกแต่ไฟล์กราฟหรือรายงานทดสอบ: ไม่แสดง "เพิ่มผลใหม่ 0 ครั้ง" (ไม่เกี่ยวกับสิ่งที่เลือก)
    const showAdded = (!summary.curves && !summary.lots) || addedTotal > 0 || summary.duplicates > 0 || Boolean(summary.failed);
    const lines = [
      showAdded ? `<p class="lab-mdr-result-main"><strong>เพิ่มผลใหม่ ${addedTotal} ครั้ง</strong>${parts ? ` <span>(${esc(parts)})</span>` : ""}</p>` : "",
      summary.duplicates > 0 ? `<p>มีอยู่แล้ว ${summary.duplicates} ครั้ง — ไม่ได้บันทึกซ้ำ</p>` : "",
      summary.failed ? `<p class="lab-mdr-result-error">${esc(summary.failed)}</p>` : "",
      curved.lines,
      lotted.lines,
    ].join("");
    const skipped = skippedTotal > 0 ? `<details class="lab-mdr-skipped"><summary>ข้าม ${skippedTotal} ไฟล์</summary><ul>${summary.skipped.map((group) => `<li><strong>${esc(group.reason)}</strong> · ${group.files.length} ไฟล์<small>${listFiles(group.files)}</small></li>`).join("")}</ul></details>` : "";
    // ชื่อสูตรสั้นผิดปกติ (model.shortFormulaWarnings): บันทึกแล้ว แค่เตือนให้ตรวจ
    const short = Array.isArray(summary.nameWarnings) ? summary.nameWarnings : [];
    const names = short.length > 0 ? `<details class="lab-mdr-skipped"><summary>ควรตรวจชื่อสูตร ${short.length} สูตร</summary><ul>${short.map((entry) => `<li><strong>สูตร “${esc(entry.formula)}” ชื่อสั้นผิดปกติ (ไม่ถึง ${model.SHORT_FORMULA_CHARS} ตัว)</strong> · ${entry.files.length} ไฟล์ — บันทึกตามปกติแล้ว ตรวจว่าเป็นสูตรจริงหรือพิมพ์ชื่อผิดในเครื่อง MDR<small>${listFiles(entry.files)}</small></li>`).join("")}</ul></details>` : "";
    return `<div class="lab-mdr-result-body">${lines}${lotted.conflicts}${curved.problems}${lotted.problems}${lotted.warnings}${names}${skipped}</div><button type="button" class="btn secondary small lab-mdr-result-close" id="mdr-result-close" aria-label="ปิดผลการอัปโหลด">ปิด</button>`;
  }

  function uploadProgress(done, total) {
    return `<div class="lab-mdr-result-body"><p class="lab-mdr-result-main"><strong>กำลังอัปโหลด ${done}/${total} ครั้ง…</strong></p><progress max="${total}" value="${done}"></progress></div>`;
  }

  /* ---------- กราฟแนวโน้มรายวัน (F1 และ F2) ---------- */

  // โหมดของกราฟแนวโน้ม: ทีละค่า เพราะ MH−ML (หลักหมื่น) กับ t90 (นาที) ใช้แกนเดียวกันไม่ได้ · แสดงเฉพาะค่าที่สูตรนั้นมี (F2 ไม่มี ts2)
  const TREND_MODES = Object.freeze([
    Object.freeze({ key: "delta", label: "MH−ML" }),
    Object.freeze({ key: "ts2_s", label: "ts2" }),
    Object.freeze({ key: "t90_s", label: "t90" }),
  ]);
  const trendModes = (days) => {
    const present = TREND_MODES.filter((mode) => model.hasMetric(days, mode.key));
    return present.length ? present : TREND_MODES.slice(0, 1);
  };
  // ปุ่มของกราฟ = TREND_MODES แล้วต่อด้วย ML และ MH (ค่าที่สัญญาณแนวโน้มตรวจ) · ML/MH มีแค่เส้นค่าอ้างอิง ไม่มีช่วงอ้างอิงและไม่นับในคอลัมน์ "นอกช่วงอ้างอิง" หรือ ▲▼ ของตาราง
  // (trendModes ข้างบนยังเป็นชุดของช่วงอ้างอิง: bandLookup / outOfRangeRuns / app_lab_mdr_out_of_range ใช้ชุดเดียวกัน)
  const EXTRA_CHART_MODES = Object.freeze([
    Object.freeze({ key: "ml", label: "ML" }),
    Object.freeze({ key: "mh", label: "MH" }),
  ]);
  const CHART_MODES = Object.freeze([...TREND_MODES, ...EXTRA_CHART_MODES]);
  const chartModes = (days) => [...trendModes(days), ...EXTRA_CHART_MODES.filter((mode) => model.hasMetric(days, mode.key))];
  const hasNormalBand = (metricKey) => TREND_MODES.some((mode) => mode.key === metricKey);

  /* ---------- ช่วงวันของกราฟแนวโน้ม ---------- */
  // หน่วยของช่วง = วันที่มีผลทดสอบ (ไม่ใช่วันปฏิทิน) เรียงเก่า → ใหม่ · เริ่มที่ 30 วันล่าสุด (สูตรที่ทดสอบบ่อยมีราว 16 วันต่อเดือน) ซูมเข้าได้ถึง 3 วัน
  // zoom = { kind: "latest" | "all" } | { kind: "months", from, to } | { kind: "custom", start, end, follow } (ความหมายเดียวกับกราฟ Mooney)
  const TREND_DEFAULT_DAYS = 30;
  const TREND_MIN_DAYS = 3;
  const oldestFirst = (days) => [...days].reverse();
  // เลือกเดือน = เฉพาะวันของเดือนนั้นจริง แม้น้อยกว่า 3 วัน (exactMonths) · 3 วันจำกัดแค่การซูมเข้าด้วยปุ่ม +
  const trendRange = (zoom, days) => resolveRange(zoom, days, { latest: TREND_DEFAULT_DAYS, min: TREND_MIN_DAYS });
  // ครั้งทดสอบในช่วงเริ่มต้นของกราฟแนวโน้ม (ล่าสุด 30 วัน) ที่ค่าใดค่าหนึ่งที่กราฟมีปุ่มให้ดู (trendModes: F1 MH−ML ts2 t90 · F2 ตามที่สูตรนั้นมีค่า) อยู่นอกช่วงอ้างอิง
  // ช่วงอ้างอิงเป็นของแต่ละค่า × เงื่อนไข (conditionKey) จากผลช่วงอ้างอิงของสูตร ไม่ขึ้นกับช่วงวันที่เลือก เหมือน trendSvg ทุกประการ (model.referenceBand)
  // days = model.groupByDate (ล่าสุดก่อน) · references = ช่วงที่ตั้งไว้ (active ของ app_lab_mdr_reference) · คืน { count, runs } หรือ null เมื่อไม่มีครั้งไหนในช่วงที่มีช่วงอ้างอิงให้เทียบ
  // ช่วงอ้างอิงของแต่ละค่าในกราฟแนวโน้ม × เงื่อนไข จากทุกครั้งของสูตร (days = model.groupByDate ของทุกครั้ง ไม่ใช่เฉพาะช่วงที่แสดง)
  // คืน { keys, bandFor(key, test) } · ใช้ร่วมกันโดยคอลัมน์ "นอกช่วงอ้างอิง" ของรายการสูตร และเครื่องหมายนอกช่วงในตารางผลรายครั้ง
  function bandLookup(days, references = []) {
    const keys = trendModes(days).map((mode) => mode.key);
    const all = days.flatMap((day) => day.tests);
    const bands = new Map();
    const bandFor = (key, test) => {
      const condition = model.conditionKey(test);
      const id = `${key}|${condition}`;
      if (!bands.has(id)) bands.set(id, model.referenceOf(all, key, condition, references));
      return bands.get(id);
    };
    return { keys, bandFor };
  }
  function outOfRangeRuns(days, references = []) {
    const { keys, bandFor } = bandLookup(days, references);
    const range = trendRange({ kind: "latest" }, days);
    const shown = oldestFirst(days).slice(range.start, range.end).flatMap((day) => day.tests);
    let compared = false;
    let count = 0;
    for (const test of shown) {
      let out = false;
      for (const key of keys) {
        const value = model.metricValue(test, key);
        if (value === null) continue;
        const band = bandFor(key, test);
        if (!band.hasBand) continue;
        compared = true;
        if (band.isOut(value)) out = true;
      }
      if (out) count += 1;
    }
    return compared ? { count, runs: shown.length } : null;
  }
  // วันในช่วง เรียงแบบเดียวกับ days (ล่าสุดก่อน) สำหรับตาราง
  const rangeDays = (days, range) => oldestFirst(oldestFirst(days).slice(range.start, range.end));
  const formatMonth = (month) => model.formatDate(`${month}-01`).replace(/^\d+ /, "");
  // โทรศัพท์: ปี พ.ศ. 2 หลัก ("พ.ย. 69") ให้ช่องเดือนสองช่องกับปุ่มเลื่อน/ซูมอยู่แถวเดียวกันได้
  const formatMonthShort = (month) => formatMonth(month).replace(/ (\d{2})(\d{2})$/, " $2");
  // ข้อความสำหรับโปรแกรมอ่านหน้าจอเมื่อช่วงเปลี่ยน (ข้อความล้วน)
  function rangeAnnouncement(days, range) {
    const shown = oldestFirst(days).slice(range.start, range.end);
    if (!shown.length) return "";
    return `แสดง ${model.formatDate(shown[0].date)} ถึง ${model.formatDate(shown.at(-1).date)} ${shown.length} จาก ${days.length} วันที่ทดสอบ`;
  }

  // days = model.groupByDate (ล่าสุดก่อน) → กราฟเรียงเก่าไปใหม่ซ้ายไปขวา หนึ่งจุดต่อครั้ง เส้น AVG ต่อวัน · range = ช่วงวันที่วาด (ไม่ระบุ = ทุกวัน)
  // condition = model.conditionKey ของครั้งที่นำมาวาด (ไม่ระบุ = ทุกครั้ง) · ผลต่างเวลาทดสอบ/อุณหภูมิไม่เฉลี่ยรวมกัน
  // ช่วงอ้างอิง (model.referenceBand) ของค่านี้ในเงื่อนไขนั้น ไม่ขึ้นกับช่วงที่วาด (สถิติจากผลช่วงอ้างอิง ไม่ใช่สเปก): แถบ (MH−ML ts2 t90) และเส้นค่าอ้างอิงเสมอเมื่อมีช่วงอ้างอิง
  //   ML/MH มีแค่เส้นค่าอ้างอิง (ไม่มีแถบ ไม่มีจุดนอกช่วง) · วันทดสอบของช่วงอ้างอิงมีแถบบาง ๆ ใต้แกนวัน · จุดนอกแถบเป็นสามเหลี่ยมสีแดง
  // ป้ายบนกราฟ: AVG รายวันล่าสุดที่อยู่ข้างเดียวของค่าอ้างอิงติดกันตั้งแต่ 3 วันทดสอบ = วงเล็บเหนือ/ใต้วันเหล่านั้น (บอกอย่างเดียว ไม่แจ้งเตือน ไม่มีแถวสัญญาณ)
  //   · จุดนอกช่วงที่ไกลจากแถบที่สุดไม่เกิน 3 จุด = "ค่า · ล็อต" (ป้ายที่จะทับป้ายอื่นถูกข้าม)
  // แกนวัน: วันทดสอบติดกันในกราฟที่ห่างกันเกิน 7 วันปฏิทิน = รอยตัดบนแกน + "เว้น N วัน" และเส้น AVG ข้ามรอยตัดเป็นเส้นประ
  // แกนค่า: แกนหลัก = ขอบแถบ ค่าอ้างอิง AVG รายวัน (และเส้นของสัญญาณที่แตะ) · ผลเดี่ยวที่ออกนอกแกนหลักเกินครึ่งหนึ่งของความกว้างแกนหลัก
  //   (และเกินการกระจายปกติในวัน) = ลูกศรที่ขอบกราฟพร้อมค่าจริง
  //   แกนจึงครอบแกนหลักและผลที่ไม่ถูกตัด · ไม่มีแถบและมีวันเดียว = ไม่ตัด
  // คืน { svg, note, height, hasBand, hasCentre, highlighted, geometry } · geometry = { width, height, points } ให้ป้ายตอนชี้/แตะ (lab-mdr-page.js bindTrend)
  //   points[i] = { x, y, day, kind: "test" | "avg", date, value, test?, n?, sd?, out (−1 ต่ำกว่า · 0 · 1 สูงกว่าช่วงอ้างอิง), clipped ("top" | "bottom" | null) } = data-pt="i" ใน SVG
  //   ไม่มี <title> ที่จุด: ค่าของจุดขึ้นในป้ายของหน้าเว็บทันทีที่ชี้/แตะ
  // phone = { height } จาก phoneChartHeight: กราฟสูงตามจอ และแกนตั้งแคบเท่าที่ป้ายต้องใช้ (ป้ายแกน ≥ 11px)
  // highlight = สัญญาณแนวโน้มที่แตะในแถบ (trendStrip) ของค่านี้: พื้นช่วงวันที่เตือน วงรอบ AVG รายวันในช่วงนั้น เส้นค่าอ้างอิงของสัญญาณ (และเส้นขอบ AVG ± 2SD ของกติกา edge)
  //   ค่าอ้างอิงของสัญญาณมาจากฐานข้อมูล (AVG/SD ของค่าเฉลี่ยรายวันก่อนช่วงที่เตือน) ซึ่งเป็นกติกาของสัญญาณแนวโน้ม ไม่ใช่ช่วงอ้างอิงของกราฟ
  // options.references = ช่วงที่ตั้งไว้ (active ของ app_lab_mdr_reference) · options.referenceFailed = อ่านช่วงที่ตั้งไว้ไม่สำเร็จ (ใช้อัตโนมัติและบอกในข้อความใต้กราฟ)
  const GAP_DAYS = 7;
  const GAP_SLOTS = 0.8; // ความกว้างของรอยตัด (เท่าของช่องหนึ่งวัน)
  const RUN_MIN = 3;
  const OUT_LABELS = 3;
  const dayNumber = (iso) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86400000);
  // ความกว้างโดยประมาณของข้อความ 12px (ไม่วัดจาก DOM เพราะ SVG เป็นข้อความ): สระบน/ล่างและวรรณยุกต์ไทยไม่กินที่ ประมาณเผื่อไว้ ป้ายจึงไม่ทับกันจริง
  const textWidth = (text) => [...String(text)].filter((ch) => !/[ัิ-ฺ็-๎]/.test(ch)).length * 7.2;
  const overlaps = (a, b) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
  const fix = (value) => value.toFixed(1);
  function trendSvg(days, metricKey, width, partKey, range = null, condition = null, phone = null, highlight = null, { references = [], referenceFailed = false } = {}) {
    const metric = model.METRICS.find((item) => item.key === metricKey);
    const kept = (test) => !condition || model.conditionKey(test) === condition;
    const withValues = (list) => list.map((day) => ({ date: day.date, points: day.tests.filter(kept).map((test) => ({ test, value: model.metricValue(test, metricKey) })).filter((point) => point.value !== null) }))
      .filter((day) => day.points.length);
    const ordered = oldestFirst(days);
    const all = withValues(ordered);
    const series = range ? withValues(ordered.slice(range.start, range.end)) : all;
    // เตี้ยกว่ากราฟแรงบิด: ตารางผลรายครั้งใต้กราฟนี้ต้องเลื่อนถึงได้ไม่ไกล
    const height = phone ? Math.round(phone.height) : Math.round(Math.min(280, Math.max(180, width * 0.28)));
    // note = ข้อความใต้กราฟ (ช่วงอ้างอิง หรือเหตุที่ไม่มี) อยู่นอก role="img" ของกราฟ โปรแกรมอ่านหน้าจอจึงอ่านได้
    const empty = { svg: "", height, hasBand: false, hasCentre: false, highlighted: false, geometry: null };
    if (!all.length) return { ...empty, note: `ไม่มีค่า ${metric.label} ในผล${condition ? "ของเงื่อนไขนี้" : "ของสูตรนี้"}` };
    if (!series.length) return { ...empty, note: `ไม่มีค่า ${metric.label} ในช่วงวันที่เลือก` };
    const setting = condition ? model.referenceFor(references, condition) : null;
    const ref = model.referenceBand(all.flatMap((day) => day.points.map((point) => ({ date: day.date, value: point.value }))), setting);
    const banded = hasNormalBand(metricKey);
    const hasBand = banded && ref.hasBand;
    const hasCentre = ref.enough && Number.isFinite(ref.centre);
    const outOf = (value) => (hasBand && ref.isOut(value) ? (value < ref.low ? -1 : 1) : 0);
    const dayAvg = (day) => model.mean(day.points.map((point) => point.value));
    // รอยตัดของแกนวัน: gaps[i] = จำนวนวันปฏิทินจากวันก่อนหน้าในกราฟ
    const gaps = series.map((day, index) => (index > 0 ? dayNumber(day.date) - dayNumber(series[index - 1].date) : 0));
    const isBreak = (index) => gaps[index] > GAP_DAYS;
    const breaks = series.map((_, index) => index).filter(isBreak);
    const pad = phone ? { left: 50, right: 10, top: 16, bottom: breaks.length ? 48 : 34 } : { left: 62, right: 16, top: 16, bottom: breaks.length ? 48 : 34 };
    const gutter = phone ? 6 : 8;
    const plotW = Math.max(120, width - pad.left - pad.right);
    const plotH = height - pad.top - pad.bottom;
    const base = pad.top + plotH;
    // สัญญาณของค่านี้: เส้นค่าอ้างอิง (และขอบของ edge) ต้องอยู่ในแกนด้วย
    const signal = highlight && highlight.metric === metricKey && (!condition || model.conditionKey(highlight) === condition) ? highlight : null;
    const refLines = [];
    if (signal && Number.isFinite(signal.ref_mean)) {
      refLines.push({ value: signal.ref_mean, kind: "ref" });
      if (signal.rule === "edge" && Number.isFinite(signal.ref_sd)) refLines.push({ value: signal.ref_mean + (signal.direction === "up" ? 2 : -2) * signal.ref_sd, kind: "limit" });
    }
    // แกนหลัก แล้วผลที่ไม่ไกลเกินครึ่งความกว้างของแกนหลัก
    const averages = series.map(dayAvg);
    const core = [...averages, ...refLines.map((line) => line.value)];
    if (hasBand) core.push(ref.low, ref.high);
    if (hasCentre) core.push(ref.centre);
    const coreMin = Math.min(...core);
    const coreMax = Math.max(...core);
    const span = coreMax - coreMin;
    // ระยะที่ยังไม่ถือว่าไกล = ครึ่งหนึ่งของแกนหลัก แต่ไม่น้อยกว่าการกระจายปกติของผลในวันเดียวกัน (3 × 1.4826 × มัธยฐานของ |ผล − AVG ของวัน|)
    //   ไม่เช่นนั้นสองวันที่ AVG ใกล้กันมาก (ยังไม่มีแถบ) จะตัดผลปกติของวันนั้นเป็นลูกศร · มัธยฐานไม่ถูกผลที่ไกลจริงดึง
    const deviations = series.flatMap((day, index) => day.points.map((point) => Math.abs(point.value - averages[index]))).sort((a, b) => a - b);
    const middle = deviations.length ? (deviations[Math.floor((deviations.length - 1) / 2)] + deviations[Math.ceil((deviations.length - 1) / 2)]) / 2 : 0;
    const margin = Math.max(span / 2, 3 * 1.4826 * middle);
    const clipping = (hasBand || series.length >= 2) && span > 0;
    const far = (value) => clipping && (value > coreMax + margin || value < coreMin - margin);
    const near = series.flatMap((day) => day.points.map((point) => point.value)).filter((value) => !far(value));
    const min = Math.min(coreMin, ...near);
    const max = Math.max(coreMax, ...near);
    // เวลา: ขั้นแกนเป็นวินาทีที่อ่านง่าย (15 วิ, 30 วิ, 1 นาที, …) แทนตัวเลขกลม ๆ ของฐานสิบ
    const step = metric.kind === "time"
      ? [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800].find((candidate) => (max - min) / candidate <= 6) ?? 3600
      : niceStep(max - min || 1, 5);
    const yMin = Math.max(0, Math.floor(min / step) * step);
    const yMax = Math.ceil(max / step) * step;
    const clipOf = (value) => (value > yMax ? "top" : value < yMin ? "bottom" : null);
    // ตำแหน่งวัน: ช่องเท่ากันต่อวันทดสอบ รอยตัดกว้าง GAP_SLOTS ช่อง
    const shifts = [];
    let shift = 0;
    series.forEach((_, index) => { if (isBreak(index)) shift += GAP_SLOTS; shifts.push(shift); });
    const slot = plotW / (series.length + shift);
    const x = (index) => pad.left + slot * (index + 0.5 + shifts[index]);
    const y = (value) => pad.top + plotH - ((value - yMin) / (yMax - yMin || 1)) * plotH;
    const label = (value) => model.formatMetric(metric, value, partKey);
    const parts = [];
    for (let value = yMin; value <= yMax + step / 1000; value += step) {
      parts.push(`<line class="lab-grid" x1="${pad.left}" x2="${pad.left + plotW}" y1="${fix(y(value))}" y2="${fix(y(value))}"/><text class="lab-tick" x="${pad.left - gutter}" y="${fix(y(value) + 4)}" text-anchor="end">${esc(label(value))}</text>`);
    }
    if (hasBand) parts.push(`<rect class="lab-mdr-band" x="${pad.left}" width="${plotW}" y="${fix(y(ref.high))}" height="${fix(Math.max(0, y(ref.low) - y(ref.high)))}"/>`);
    // ช่วงวันที่เตือน (เฉพาะวันที่อยู่ในช่วงที่วาด) และเส้นค่าอ้างอิงของสัญญาณ
    const inRun = (day) => Boolean(signal) && day.date >= signal.first_date && day.date <= signal.last_date;
    const runIndexes = series.map((day, index) => (inRun(day) ? index : -1)).filter((index) => index >= 0);
    if (runIndexes.length) {
      const left = x(runIndexes[0]) - slot / 2;
      const right = x(runIndexes.at(-1)) + slot / 2;
      parts.push(`<rect class="lab-mdr-run" x="${fix(left)}" width="${fix(right - left)}" y="${pad.top}" height="${plotH}"><title>${esc(`${model.trendAlertText(signal)} · ${alertWhen(signal)}`)}</title></rect>`);
    }
    for (const line of refLines) {
      if (line.value < yMin || line.value > yMax) continue;
      const title = line.kind === "ref"
        ? `ค่าอ้างอิง ${metric.label} ${label(line.value)} (AVG รายวันของ ${signal.ref_days ?? "–"} วันทดสอบก่อนช่วงที่เตือน)`
        : `ขอบ${signal.direction === "up" ? "บน" : "ล่าง"} ${metric.label} ${label(line.value)} (AVG ${signal.direction === "up" ? "+" : "−"} 2SD ของวันทดสอบก่อนช่วงที่เตือน)`;
      parts.push(`<line class="lab-mdr-${line.kind}" x1="${pad.left}" x2="${pad.left + plotW}" y1="${fix(y(line.value))}" y2="${fix(y(line.value))}"><title>${esc(title)}</title></line>`);
    }
    // เส้นค่าอ้างอิง (Reference) ของช่วงอ้างอิง: เห็นเสมอเมื่อมีช่วงอ้างอิง
    if (hasCentre) parts.push(`<line class="lab-mdr-centre" x1="${pad.left}" x2="${pad.left + plotW}" y1="${fix(y(ref.centre))}" y2="${fix(y(ref.centre))}"/>`);
    // แกนวัน: เส้นแกนขาดที่รอยตัด + เครื่องหมาย // + เส้นจางตลอดความสูง · "เว้น N วัน" แถวที่สองใต้ป้ายวันที่ (ป้ายที่ชิดกันเกินไปถูกข้าม)
    const cuts = breaks.map((index) => ({ at: (x(index - 1) + x(index)) / 2, skipped: gaps[index] - 1 }));
    let axisFrom = pad.left;
    for (const cut of cuts) {
      parts.push(`<line class="lab-axis" x1="${fix(axisFrom)}" x2="${fix(cut.at - 7)}" y1="${base}" y2="${base}"/>`);
      axisFrom = cut.at + 7;
    }
    parts.push(`<line class="lab-axis" x1="${fix(axisFrom)}" x2="${pad.left + plotW}" y1="${base}" y2="${base}"/>`);
    let gapRight = -Infinity;
    for (const cut of cuts) {
      parts.push(`<line class="lab-mdr-gap" x1="${fix(cut.at)}" x2="${fix(cut.at)}" y1="${pad.top}" y2="${base}"/><path class="lab-mdr-break" d="M${fix(cut.at - 7)} ${base + 5}l4 -10M${fix(cut.at + 1)} ${base + 5}l4 -10"/>`);
      const text = `เว้น ${cut.skipped} วัน`;
      const half = textWidth(text) / 2;
      const at = Math.min(Math.max(cut.at, pad.left + half), pad.left + plotW - half);
      if (at - half < gapRight + 6) continue;
      gapRight = at + half;
      parts.push(`<text class="lab-tick lab-mdr-gap-label" x="${fix(at)}" y="${base + 36}" text-anchor="middle">${esc(text)}</text>`);
    }
    // วันทดสอบของช่วงอ้างอิงที่อยู่ในกราฟ: แถบบางใต้แกน (วันติดกันรวมเป็นแถบเดียว ไม่ข้ามรอยตัด)
    const refDays = new Set(hasCentre ? ref.dates : []);
    const refWhen = ref.manual ? model.formatDateRange(setting.ref_from, setting.ref_to) : model.formatDateRange(ref.from, ref.to);
    let refStart = -1;
    series.forEach((day, index) => {
      if (!refDays.has(day.date)) return;
      if (refStart < 0) refStart = index;
      const last = index === series.length - 1 || !refDays.has(series[index + 1].date) || isBreak(index + 1);
      if (!last) return;
      const left = x(refStart) - slot * 0.45;
      const right = x(index) + slot * 0.45;
      parts.push(`<rect class="lab-mdr-refday" x="${fix(left)}" width="${fix(right - left)}" y="${base + 3}" height="3"><title>${esc(`วันทดสอบของช่วงอ้างอิง (${refWhen})`)}</title></rect>`);
      refStart = -1;
    });
    // ป้ายวันที่: จอแคบหรือหลายวัน แสดงทุก n วัน นับถอยจากวันล่าสุด (วันล่าสุดมีป้ายเสมอ และไม่มีป้ายสองอันชิดกัน)
    const every = Math.max(1, Math.ceil(series.length / Math.max(1, Math.floor(plotW / 70))));
    series.forEach((day, index) => {
      if ((series.length - 1 - index) % every === 0) parts.push(`<text class="lab-tick" x="${fix(x(index))}" y="${base + 20}" text-anchor="middle">${esc(model.formatDate(day.date).replace(/ \d{4}$/, ""))}</text>`);
    });
    // เส้น AVG รายวัน: ช่วงที่ข้ามรอยตัดเป็นเส้นประแยก
    const avgPoints = series.map((day, index) => ({ cx: x(index), cy: y(averages[index]), day, index }));
    let solid = "";
    let dashed = "";
    avgPoints.forEach((point, index) => {
      const at = `${fix(point.cx)} ${fix(point.cy)}`;
      if (index && isBreak(index)) dashed += `M${fix(avgPoints[index - 1].cx)} ${fix(avgPoints[index - 1].cy)}L${at}`;
      solid += `${index && !isBreak(index) ? "L" : "M"}${at}`;
    });
    if (solid.includes("L")) parts.push(`<path class="lab-mdr-avg" d="${solid}"/>`);
    if (dashed) parts.push(`<path class="lab-mdr-avg is-gap" d="${dashed}"/>`);
    // จุด: ผลเดี่ยว (วงกลม · สามเหลี่ยมแดงเมื่อนอกช่วง · ลูกศรที่ขอบเมื่อถูกตัด) แล้ว AVG รายวันทับด้านบน
    const points = [];
    const spreadX = Math.min(slot * 0.32, 18);
    series.forEach((day, index) => {
      day.points.forEach((point, at) => {
        const offset = day.points.length > 1 ? (at / (day.points.length - 1) - 0.5) * 2 * spreadX : 0;
        const cx = x(index) + offset;
        const clipped = clipOf(point.value);
        const out = outOf(point.value);
        const id = points.length;
        if (clipped) {
          const tip = clipped === "top" ? pad.top : base;
          points.push({ x: cx, y: clipped === "top" ? tip + 6 : tip - 6, day: index, kind: "test", date: day.date, value: point.value, test: point.test, out, clipped });
          parts.push(`<path class="lab-mdr-clip${out ? " is-out" : ""}" data-pt="${id}" d="M${fix(cx)} ${tip}l6 ${clipped === "top" ? 10 : -10}h-12z"/>`);
          return;
        }
        const cy = y(point.value);
        points.push({ x: cx, y: cy, day: index, kind: "test", date: day.date, value: point.value, test: point.test, out, clipped: null });
        parts.push(out
          ? `<path class="lab-mdr-dot is-out" data-pt="${id}" d="M${fix(cx)} ${fix(cy - 5)}l5 9h-10z"/>`
          : `<circle class="lab-mdr-dot" data-pt="${id}" cx="${fix(cx)}" cy="${fix(cy)}" r="4"/>`);
      });
    });
    avgPoints.forEach((point) => {
      const id = points.length;
      const values = point.day.points.map((item) => item.value);
      points.push({ x: point.cx, y: point.cy, day: point.index, kind: "avg", date: point.day.date, value: averages[point.index], n: values.length, sd: model.sampleSd(values), out: 0, clipped: null });
      parts.push(`<circle class="lab-mdr-avg-pt${inRun(point.day) ? " is-run" : ""}" data-pt="${id}" cx="${fix(point.cx)}" cy="${fix(point.cy)}" r="${inRun(point.day) ? 7 : 5}"/>`);
    });
    // ป้ายบนกราฟ (ข้อความล้วนผ่าน esc) · boxes = กรอบของป้ายที่วางแล้ว ป้ายใหม่ที่ทับกรอบเดิมถูกข้าม (ลูกศรที่ถูกตัดขยับหาที่ว่างก่อน แล้ววางแม้ทับ)
    const boxes = [];
    const labels = [];
    // ป้ายต้องอยู่ในความกว้างของกราฟ (ไม่ล้นขอบขวาหรือทับแกนค่า) · force = วางแม้ทับป้ายอื่น แต่เลื่อนให้อยู่ในกราฟ
    const place = (text, ax, ay, anchor, kind, force = false) => {
      const w = textWidth(text);
      let x1 = anchor === "end" ? ax - w : anchor === "middle" ? ax - w / 2 : ax;
      const inside = x1 >= pad.left && x1 + w <= width - 2;
      if (!inside && !force) return false;
      if (!inside) {
        const moved = Math.min(Math.max(x1, pad.left), width - 2 - w);
        ax += moved - x1;
        x1 = moved;
      }
      const box = { x1, x2: x1 + w, y1: ay - 11, y2: ay + 3 };
      if (!force && boxes.some((other) => overlaps(box, other))) return false;
      boxes.push(box);
      labels.push(`<text class="lab-val lab-mdr-label is-${kind}" x="${fix(ax)}" y="${fix(ay)}" text-anchor="${anchor}">${esc(text)}</text>`);
      return true;
    };
    const right = pad.left + plotW;
    // ช่วง AVG รายวันล่าสุดที่อยู่ข้างเดียวของค่าอ้างอิง (นับจากวันล่าสุดของเงื่อนไข ไม่ใช่ของช่วงที่วาด) · เท่ากับค่าอ้างอิง = จบช่วง
    let run = 0;
    let side = 0;
    if (hasCentre) {
      for (let index = all.length - 1; index >= 0; index -= 1) {
        const average = dayAvg(all[index]);
        const now = average > ref.centre ? 1 : average < ref.centre ? -1 : 0;
        if (!now || (side && now !== side)) break;
        side = now;
        run += 1;
      }
    }
    const runDates = new Set(run >= RUN_MIN ? all.slice(-run).map((day) => day.date) : []);
    const runShown = series.map((day, index) => (runDates.has(day.date) ? index : -1)).filter((index) => index >= 0);
    let runText = "";
    if (runShown.length) {
      runText = `${side > 0 ? "สูงกว่า" : "ต่ำกว่า"}ค่าอ้างอิง ${run} วันทดสอบติดกัน`;
      const from = x(runShown[0]) - slot * 0.4;
      const to = x(runShown.at(-1)) + slot * 0.4;
      // ช่วงที่ต่ำ = ป้ายด้านบน (ที่ว่างเหนือจุดเหล่านั้น) · ช่วงที่สูง = ป้ายด้านล่าง
      const top = side < 0;
      const bar = top ? pad.top + 16 : base - 16;
      const lip = top ? 5 : -5;
      parts.push(`<path class="lab-mdr-runmark" d="M${fix(from)} ${bar + lip}V${bar}H${fix(to)}V${bar + lip}"/>`);
      const ay = top ? pad.top + 11 : base - 4;
      const w = textWidth(runText);
      if (to - w >= pad.left) place(runText, to, ay, "end", "run", true);
      else place(runText, Math.min(from, right - w), ay, "start", "run", true);
    }
    // จุดนอกช่วงที่ไกลจากแถบที่สุด (เฉพาะที่อยู่ในกราฟ) ป้าย "ค่า · ล็อต"
    const farthest = new Set(points.filter((point) => point.kind === "test" && point.out)
      .sort((a, b) => (b.out > 0 ? b.value - ref.high : ref.low - b.value) - (a.out > 0 ? a.value - ref.high : ref.low - a.value))
      .slice(0, OUT_LABELS));
    const pointText = (point) => (farthest.has(point) ? `${label(point.value)} · ${model.lotLabel(point.test).main}` : label(point.value));
    // ลูกศรที่ถูกตัดมีค่าจริงเสมอ: ขวาของลูกศร (ชิดขอบขวา = ซ้าย) เลื่อนลง/ขึ้นทีละบรรทัดหาที่ว่าง
    for (const point of points.filter((item) => item.clipped)) {
      const text = pointText(point);
      const w = textWidth(text);
      const anchor = point.x + 8 + w > right ? "end" : "start";
      const ax = anchor === "end" ? point.x - 8 : point.x + 8;
      const first = point.clipped === "top" ? pad.top + 10 : base - 2;
      const tries = [0, 1, 2, 3].map((line) => first + (point.clipped === "top" ? 13 : -13) * line);
      if (!tries.some((ay) => place(text, ax, ay, anchor, "clip"))) place(text, ax, first, anchor, "clip", true);
    }
    for (const point of [...farthest].filter((item) => !item.clipped)) {
      const text = pointText(point);
      const w = textWidth(text);
      const sides = point.x + 8 + w > right ? ["end", "start"] : ["start", "end"];
      sides.some((anchor) => place(text, anchor === "end" ? point.x - 8 : point.x + 8, point.y + 4, anchor, "out"));
    }
    parts.push(...labels);
    const svg = `<svg class="lab-svg lab-mdr-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${parts.join("")}</svg>`;
    // ข้อความใต้กราฟ: ช่วง (หรือค่า) อ้างอิง · จำนวนผลและวันทดสอบ · วันที่ของช่วงอ้างอิง · อัตโนมัติ หรือผู้ตั้ง วันที่ตั้ง และเหตุผล
    const n = ref.n;
    const setAt = setting?.set_at ? model.formatDate(String(setting.set_at).slice(0, 10)) : "";
    const source = ref.manual ? `ตั้งโดย ${setting.set_by_name || "–"}${setAt ? ` ${setAt}` : ""}${setting.note ? ` (${setting.note})` : ""}` : "อัตโนมัติ";
    const basis = `จาก ${n} ผล ${ref.days} วันทดสอบ ${refWhen} · ${source}`;
    let refNote;
    if (hasBand) refNote = `ช่วงอ้างอิง ${metric.label} ${label(ref.low)} – ${label(ref.high)} · ค่าอ้างอิง ${label(ref.centre)} · ${basis}`;
    else if (hasCentre && banded) refNote = `ค่าอ้างอิง ${metric.label} ${label(ref.centre)} · ยังคำนวณช่วงอ้างอิงไม่ได้: ทั้ง ${n} ผลได้ ${metric.label} เท่ากัน · ${basis}`;
    else if (hasCentre) refNote = `ค่าอ้างอิง ${metric.label} ${label(ref.centre)} · ${basis}`;
    else {
      const what = banded ? "ช่วงอ้างอิง" : "ค่าอ้างอิง";
      const inSet = ref.manual ? ` ในช่วงที่ตั้งไว้ ${refWhen} (${source})` : "";
      refNote = `ยังไม่มี${what}: ต้องมีผลอย่างน้อย ${model.MIN_BAND_TESTS} ผลใน ${model.MIN_REF_DAYS} วันทดสอบ มี ${n} ผล ${ref.days} วัน${inSet}`;
    }
    if (referenceFailed) refNote += " · อ่านช่วงอ้างอิงที่ตั้งไว้ไม่สำเร็จ จึงใช้แบบอัตโนมัติ";
    // สัญญาณที่เน้นอยู่แต่ช่วงวันที่เลือกไม่มีวันของช่วงนั้น: บอกให้รู้ (หน้าเว็บเลื่อนช่วงให้เองเมื่อแตะสัญญาณ)
    const runNote = signal && !runIndexes.length ? `ช่วงที่เตือน (${alertWhen(signal)}) อยู่นอกช่วงวันที่เลือก` : "";
    const note = [refNote, runNote].filter(Boolean).join(" · ");
    return { svg, note, height, hasBand, hasCentre, highlighted: runIndexes.length > 0, runText, geometry: { width, height, points } };
  }

  // ยังเตือนแนวโน้มไม่ได้ของค่าและเงื่อนไขที่กราฟแสดง: จำนวนวันทดสอบที่มีค่านั้น (ทุกวันของเงื่อนไข ไม่ใช่เฉพาะช่วงที่วาด) น้อยกว่า minDays · พอแล้ว = ""
  // (สัญญาณแนวโน้มตรวจ ML MH ts2 t90 · MH−ML มีวันเท่ากับ ML/MH จึงนับแบบเดียวกัน) · days = model.groupByDate
  function trendFewText(days, metricKey, condition = null, minDays = model.TREND_MIN_DAYS) {
    const count = days.filter((day) => day.tests.some((test) => (!condition || model.conditionKey(test) === condition) && model.metricValue(test, metricKey) !== null)).length;
    if (count >= minDays) return "";
    return `ยังเตือนแนวโน้มไม่ได้: ต้องมีผลอีก ${minDays - count} วันทดสอบ (มี ${count} จาก ${minDays})`;
  }

  /* ---------- ป้ายของจุดในกราฟแนวโน้ม (ชี้/แตะ) ---------- */
  // จุดที่ใกล้ตำแหน่งที่ชี้ที่สุดในรัศมี (หน่วยเดียวกับ geometry ของ trendSvg) · คืนลำดับใน points หรือ −1
  function nearestTrendPoint(points, at, radius = PICK_RADIUS) {
    if (!Array.isArray(points) || !Number.isFinite(at?.x) || !Number.isFinite(at?.y)) return -1;
    let best = -1;
    let distance = Infinity;
    points.forEach((point, index) => {
      const now = Math.hypot(point.x - at.x, point.y - at.y);
      if (now <= radius && now < distance) { best = index; distance = now; }
    });
    return best;
  }
  // ลำดับของแป้นลูกศร: ทีละวัน (เก่า → ใหม่) ในวัน AVG ก่อน แล้วผลเดี่ยวซ้ายไปขวา
  const trendPointOrder = (points) => points.map((_, index) => index)
    .sort((a, b) => points[a].day - points[b].day || (points[a].kind === "avg" ? 0 : 1) - (points[b].kind === "avg" ? 0 : 1) || points[a].x - points[b].x);
  const metricOf = (key) => model.METRICS.find((item) => item.key === key);
  // ค่าพร้อมหน่วย: แรงบิด = หน่วยของชุดทดสอบ (dNm / N.m) · เวลา = m:ss (หน่วยอยู่ในชื่อค่า)
  const metricValueText = (metric, value, partKey) => {
    const unit = metric.kind === "time" ? "" : model.findPart(partKey)?.unit ?? "";
    return `${model.formatMetric(metric, value, partKey)}${unit ? ` ${unit}` : ""}`;
  };
  const metricName = (metric) => (metric.kind === "time" ? `${metric.label} (นาที:วินาที)` : metric.label);
  const outText = (out) => (out > 0 ? "สูงกว่าช่วงอ้างอิง" : out < 0 ? "ต่ำกว่าช่วงอ้างอิง" : "");
  // ป้ายลอย (จอกว้าง): ผลเดี่ยว = วันที่ · เวลา / ล็อต / ค่าพร้อมหน่วย / สูงหรือต่ำกว่าช่วงอ้างอิง · AVG รายวัน = วันที่ / AVG / SD / จำนวนครั้ง
  function trendTipHtml(point, metricKey, partKey = "F1") {
    const metric = metricOf(metricKey);
    if (!point || !metric) return "";
    const row = (name, value) => `<span class="lab-mdr-tip-row">${name}<b>${value}</b></span>`;
    if (point.kind === "avg") {
      return `<span class="lab-tip-when">${esc(model.formatDate(point.date))}</span>`
        + row(`AVG ${esc(metricName(metric))}`, esc(metricValueText(metric, point.value, partKey)))
        + row("SD", esc(model.formatSd(metric, point.sd, partKey)))
        + row("จำนวน", `${esc(point.n)} ครั้ง`);
    }
    return `<span class="lab-tip-when">${esc(model.formatDate(point.date))} · ${esc(point.test?.test_time ?? "")}</span>`
      + `<span class="lab-mdr-tip-row"><span class="lab-mdr-lotname">${esc(model.lotLabel(point.test).text)}</span></span>`
      + row(esc(metricName(metric)), esc(metricValueText(metric, point.value, partKey)))
      + (point.out ? `<span class="lab-mdr-tip-out">${outText(point.out)}</span>` : "");
  }
  // แถบเหนือกราฟของโทรศัพท์ (สองบรรทัดเหมือนกราฟแรงบิด) · ไม่มีจุดที่แตะ = คำแนะนำ
  const TREND_STRIP_HINT = "แตะหรือชี้ที่จุดเพื่อดูค่า";
  function trendStripHtml(point, metricKey, partKey = "F1") {
    const metric = metricOf(metricKey);
    if (!point || !metric) return `<span class="lab-mdr-strip-hint">${TREND_STRIP_HINT}</span>`;
    const row = (name, value) => `<span class="lab-mdr-tip-row">${name}<b>${value}</b></span>`;
    // ปี พ.ศ. อยู่ใน .lab-mdr-year: จอแคบกว่า 380px ซ่อนด้วย CSS (ยังอ่านออกเสียงได้)
    const day = esc(model.formatDate(point.date)).replace(/ (\d{4})$/, ' <span class="lab-mdr-year">$1</span>');
    if (point.kind === "avg") {
      return `<span class="lab-mdr-strip-line"><span class="lab-mdr-tip-row">AVG รายวัน</span><span class="lab-tip-when">${day}</span></span>`
        + `<span class="lab-mdr-strip-line">${row(esc(metric.label), esc(metricValueText(metric, point.value, partKey)))}${row("SD", esc(model.formatSd(metric, point.sd, partKey)))}${row("จำนวน", `${esc(point.n)} ครั้ง`)}</span>`;
    }
    return `<span class="lab-mdr-strip-line"><span class="lab-mdr-tip-row"><span class="lab-mdr-lotname">${esc(model.lotLabel(point.test).text)}</span></span><span class="lab-tip-when">${day} · ${esc(point.test?.test_time ?? "")}</span></span>`
      + `<span class="lab-mdr-strip-line">${row(esc(metric.label), esc(metricValueText(metric, point.value, partKey)))}${point.out ? `<span class="lab-mdr-tip-out">${outText(point.out)}</span>` : ""}</span>`;
  }

  /* ---------- ตั้งช่วงอ้างอิง (app_lab_mdr_reference · app_lab_mdr_reference_set · 20270212010000) ---------- */
  const REF_NOTE_MIN = 3;
  const REF_NOTE_MAX = 500;
  const textOrEmpty = (value) => (typeof value === "string" ? value : "");
  // แถวหนึ่งของคำตอบ → รูปแบบที่หน้าเว็บใช้ (รูปแบบผิด = null)
  function readReference(row) {
    const id = Number(row?.id);
    if (!Number.isSafeInteger(id) || typeof row.formula !== "string" || !row.formula || !ISO_DATE.test(String(row.ref_from ?? "")) || !ISO_DATE.test(String(row.ref_to ?? ""))
      || finiteOrNull(row.set_minutes) === null || finiteOrNull(row.temperature_c) === null) return null;
    return {
      id, formula: row.formula, set_minutes: finiteOrNull(row.set_minutes), temperature_c: finiteOrNull(row.temperature_c), ref_from: row.ref_from, ref_to: row.ref_to,
      note: textOrEmpty(row.note), set_by_name: textOrEmpty(row.set_by_name), set_at: textOrEmpty(row.set_at), active: row.active === true,
      ended_at: textOrEmpty(row.ended_at), ended_by_name: textOrEmpty(row.ended_by_name), end_note: textOrEmpty(row.end_note),
    };
  }
  // คำตอบของ app_lab_mdr_reference → { active, history } (แถวที่รูปแบบผิดถูกข้าม) · รูปแบบอื่น = null (อ่านไม่สำเร็จ)
  function referenceFromSummary(data) {
    if (!data || typeof data !== "object" || !Array.isArray(data.active) || !Array.isArray(data.history)) return null;
    return { active: data.active.map(readReference).filter(Boolean), history: data.history.map(readReference).filter(Boolean) };
  }
  // ผลของเงื่อนไขในช่วงวันที่ที่เลือก (ก่อนบันทึก): ครั้งทดสอบที่มีค่าที่ใช้คิดช่วงอ้างอิงอย่างน้อยหนึ่งค่า และจำนวนวันทดสอบ
  function referenceCount(tests, condition, from, to) {
    const keys = TREND_MODES.map((mode) => mode.key);
    const inside = (Array.isArray(tests) ? tests : []).filter((test) => model.conditionKey(test) === condition && test.test_date >= from && test.test_date <= to
      && keys.some((key) => model.metricValue(test, key) !== null));
    return { n: inside.length, days: new Set(inside.map((test) => test.test_date)).size };
  }
  const referenceEnough = (count) => count.n >= model.MIN_BAND_TESTS && count.days >= model.MIN_REF_DAYS;
  const referenceCountText = (count) => (!count ? "" : `ในช่วงนี้มี ${count.n} ผล ${count.days} วันทดสอบ${referenceEnough(count) ? "" : ` — ยังไม่พอ: ต้องมีอย่างน้อย ${model.MIN_BAND_TESTS} ผลใน ${model.MIN_REF_DAYS} วันทดสอบ`}`);
  const stamp = (value) => {
    const at = value ? new Date(value) : null;
    return at && !Number.isNaN(at.getTime()) ? at.toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" }) : "–";
  };
  // ประวัติของเงื่อนไขนี้ (ใหม่ก่อน): ช่วง · ผู้ตั้ง เวลา เหตุผล · ใช้อยู่ / เลิกใช้เมื่อตั้งช่วงใหม่ / กลับไปใช้อัตโนมัติ (ผู้สั่ง เวลา เหตุผล)
  function referenceHistoryHtml(history) {
    if (!history.length) return "";
    const items = history.map((row) => {
      const state = row.active ? "ใช้อยู่"
        : row.end_note ? `กลับไปใช้อัตโนมัติ โดย ${row.ended_by_name || "–"} ${stamp(row.ended_at)} · ${row.end_note}`
          : `เลิกใช้ ${stamp(row.ended_at)} (ตั้งช่วงใหม่)`;
      return `<li><strong>${esc(model.formatDateRange(row.ref_from, row.ref_to))}</strong> · ตั้งโดย ${esc(row.set_by_name || "–")} ${esc(stamp(row.set_at))} · ${esc(row.note)}<small>${esc(state)}</small></li>`;
    }).join("");
    return `<details class="lab-mdr-skipped lab-mdr-refhist"><summary>ประวัติการตั้งช่วงอ้างอิง ${history.length} ครั้ง</summary><ul>${items}</ul></details>`;
  }
  // เนื้อหา popup (#mdr-refset-pop): ช่องวันที่สองช่อง (ปฏิทินของแอป lab-calendar.js เป็น popup ซ้อนในกรอบของช่อง) · จำนวนผลในช่วง · เหตุผล (จำเป็น)
  // บันทึก · กลับไปใช้อัตโนมัติ (เมื่อมีช่วงที่ตั้งไว้) · ยกเลิก · ประวัติ · conditionLabel = เงื่อนไข (เฉพาะสูตรที่มีหลายเงื่อนไข: เงื่อนไขเดียวบอกในตารางแล้ว)
  function referencePopup({ conditionLabel = "", count = null, active = null, history = [] } = {}) {
    const field = (id, name) => `<div class="lab-cal-field"><button type="button" class="input lab-date" id="${id}" aria-haspopup="dialog" aria-expanded="false" aria-controls="${id}-cal" title="${esc(name)} (เลือกจากปฏิทิน)"><span class="sr-only">${esc(name)} </span><span class="lab-date-value"></span></button><div class="lab-cal" id="${id}-cal" role="dialog" aria-label="ปฏิทิน${esc(name)}" data-popup hidden></div></div>`;
    const where = conditionLabel ? `<small>${esc(conditionLabel)}</small>` : "";
    const auto = active ? `<button type="button" class="btn secondary" data-ref-auto title="เลิกใช้ช่วงที่ตั้งไว้ กลับไปใช้วันทดสอบแรก ๆ จนครบ ${model.MIN_REF_DAYS} วันและ ${model.MIN_BAND_TESTS} ผล (ใช้เหตุผลในช่องเดียวกัน)">กลับไปใช้อัตโนมัติ</button>` : "";
    return `<form class="lab-mdr-refform" id="mdr-refform" novalidate>
      <h3 class="lab-mdr-refpop-title" id="mdr-refpop-title" title="${esc(REF_RULE)}">ตั้งช่วงอ้างอิงใหม่${where}</h3>
      <div class="lab-months lab-dates lab-mdr-refdates" role="group" aria-label="ช่วงวันที่ของผลที่ใช้เป็นช่วงอ้างอิง">${field("mdr-ref-from", "ตั้งแต่วันที่")}<span class="lab-month-to" aria-hidden="true">ถึง</span>${field("mdr-ref-to", "ถึงวันที่")}</div>
      <p class="lab-mdr-refcount" id="mdr-ref-count" role="status">${esc(referenceCountText(count))}</p>
      <label class="lab-mdr-ack-label" for="mdr-ref-note">เหตุผล (จำเป็น)</label>
      <input class="input" id="mdr-ref-note" name="note" maxlength="${REF_NOTE_MAX}" autocomplete="off" enterkeyhint="done" aria-describedby="mdr-ref-msg" title="พิมพ์เหตุผล ${REF_NOTE_MIN}–${REF_NOTE_MAX} ตัวอักษร เช่น เปลี่ยนสูตรตั้งแต่ 20 พ.ย." />
      <p class="lab-mdr-ack-msg" id="mdr-ref-msg" role="alert" hidden></p>
      <div class="lab-mdr-refpop-actions"><button type="submit" class="btn">บันทึก</button>${auto}<button type="button" class="btn secondary" data-ref-cancel>ยกเลิก</button></div>
      ${referenceHistoryHtml(history)}
    </form>`;
  }
  // เหตุผล: ตัดช่องว่างหน้าหลัง แล้วต้องยาว 3–500 ตัวอักษร (นับแบบ char_length ของฐานข้อมูล)
  function referenceNote(value) {
    const note = String(value ?? "").trim();
    const length = [...note].length;
    if (length < REF_NOTE_MIN) return { ok: false, message: `พิมพ์เหตุผลอย่างน้อย ${REF_NOTE_MIN} ตัวอักษร` };
    if (length > REF_NOTE_MAX) return { ok: false, message: `เหตุผลยาวได้ไม่เกิน ${REF_NOTE_MAX} ตัวอักษร` };
    return { ok: true, note };
  }
  // ข้อผิดพลาดของ app_lab_mdr_reference_set → ข้อความสำหรับผู้ใช้ · null = ใช้ friendlyError ของ app.js
  function referenceError(error) {
    const text = String(error?.message ?? "");
    if (/LAB_MDR_REF_TOO_FEW/.test(text)) return `ช่วงนี้มีผลไม่พอ: ต้องมีอย่างน้อย ${model.MIN_BAND_TESTS} ผลใน ${model.MIN_REF_DAYS} วันทดสอบ`;
    if (/LAB_MDR_REF_INVALID_NOTE/.test(text)) return `เหตุผลต้องยาว ${REF_NOTE_MIN}–${REF_NOTE_MAX} ตัวอักษร`;
    if (/LAB_MDR_REF_INVALID_RANGE/.test(text)) return "ช่วงวันที่ไม่ถูกต้อง: วันเริ่มต้องไม่หลังวันสุดท้าย และไม่เลยพรุ่งนี้";
    if (/LAB_MDR_REF_NO_TESTS/.test(text)) return "ไม่พบผลของเงื่อนไขนี้";
    if (/LAB_MDR_REF_NOT_ACTIVE/.test(text)) return "ไม่มีช่วงที่ตั้งไว้แล้ว (ใช้อัตโนมัติอยู่)";
    if (/SANDBOX_MODULE_UNSUPPORTED/.test(text)) return "โหมดทดสอบตั้งช่วงอ้างอิงไม่ได้";
    if (/NOT_AUTHORIZED/.test(text)) return "บัญชีนี้ดูได้อย่างเดียว ตั้งช่วงอ้างอิงไม่ได้";
    return null;
  }

  /* ---------- กราฟแรงบิด ---------- */

  function niceStep(span, ticks) {
    const raw = span / Math.max(1, ticks);
    const power = 10 ** Math.floor(Math.log10(raw));
    const scaled = raw / power;
    return (scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 2.5 ? 2.5 : scaled <= 5 ? 5 : 10) * power;
  }

  // series = [{ id, day?, color, curve, step?, t90 }] · step = วินาทีต่อจุดของ curve (ไม่ระบุ = 1; กราฟหลายวันจากฐานข้อมูล = 5)
  // width = ความกว้างพื้นที่กราฟ (px) · คืน { svg, geometry } ให้ตัวชี้ค่าใช้ตำแหน่งเดียวกัน
  // partKey = ชุดทดสอบ: F1 แกนเป็น dNm ทศนิยม · F2 แกนเป็น N.m ตามค่าในไฟล์กราฟ ค่าหลักพัน (ป้ายแกนกว้างกว่า มีจุลภาค ไม่มีทศนิยม)
  // แกนแรงบิด F2 = 0–5,000 เหมือนหน้าจอเครื่อง ขยายเป็นขั้นกลม ๆ เมื่อมีเส้นเกิน 5,000
  const F2_AXIS_MAX = 5000;

  // โทรศัพท์ = จอกว้างไม่เกิน 640px (ค่าเดียวกับ @media ของ .lab-mdr-* ใน styles.css) · กราฟสูงตามจอ 58% ของความสูง ไม่ต่ำกว่า 320 ไม่สูงกว่า 460
  // ช่องว่างซ้ายขวาในกรอบกราฟ (.lab-plot) บนโทรศัพท์ 4px ต่อข้าง (ที่อื่น 18px) ต้องตรงกับ styles.css
  const PHONE_QUERY = "(max-width: 640px)";
  const PLOT_PADDING = Object.freeze({ phone: 8, wide: 36 });
  const plotPadding = (phone) => (phone ? PLOT_PADDING.phone : PLOT_PADDING.wide);
  const phoneChartHeight = (viewportHeight) => Math.round(Math.min(460, Math.max(320, (Number.isFinite(viewportHeight) ? viewportHeight : 600) * 0.58)));

  // phone = { height } จาก phoneChartHeight: กราฟสูงตามจอ ช่องป้ายแกนซ้ายแคบเท่าที่ป้ายต้องใช้ (ตัวอักษรของป้ายไม่เล็กลง)
  function chartSvg(series, width, partKey = "F1", phone = null) {
    const part = model.findPart(partKey);
    const thousands = part?.key === "F2";
    const height = phone ? Math.round(phone.height) : Math.round(Math.min(340, Math.max(240, width * 0.38)));
    const pad = phone ? { left: thousands ? 44 : 36, right: 10, top: 22, bottom: 34 } : { left: thousands ? 58 : 46, right: 14, top: 22, bottom: 34 };
    const gutter = phone ? 6 : 8; // ระยะป้ายแกนถึงเส้นแกน
    const plotW = Math.max(120, width - pad.left - pad.right);
    const plotH = height - pad.top - pad.bottom;
    const every = (item) => (Number(item.step) >= 1 ? Number(item.step) : 1);
    const seconds = Math.max(60, ...series.map((item) => (item.curve.length - 1) * every(item)));
    const peak = Math.max(1, ...series.map((item) => Math.max(...item.curve)));
    const fixedAxis = thousands && peak <= F2_AXIS_MAX;
    const yStep = fixedAxis ? F2_AXIS_MAX / 5 : niceStep(peak, 5);
    const yMax = fixedAxis ? F2_AXIS_MAX : Math.ceil((peak * 1.04) / yStep) * yStep;
    const minutes = seconds / 60;
    const xStep = niceStep(minutes, Math.max(3, Math.floor(plotW / 90)));
    const x = (second) => pad.left + (second / seconds) * plotW;
    const y = (torque) => pad.top + plotH - (Math.max(0, torque) / yMax) * plotH;
    const grid = [];
    for (let value = 0; value <= yMax + 1e-9; value += yStep) {
      grid.push(`<line class="lab-grid" x1="${pad.left}" x2="${pad.left + plotW}" y1="${y(value).toFixed(1)}" y2="${y(value).toFixed(1)}"/><text class="lab-tick" x="${pad.left - gutter}" y="${(y(value) + 4).toFixed(1)}" text-anchor="end">${thousands ? model.formatTorque(value, partKey) : +value.toFixed(2)}</text>`);
    }
    for (let value = 0; value <= minutes + 1e-9; value += xStep) {
      grid.push(`<line class="lab-grid" y1="${pad.top}" y2="${pad.top + plotH}" x1="${x(value * 60).toFixed(1)}" x2="${x(value * 60).toFixed(1)}"/><text class="lab-tick" y="${pad.top + plotH + 18}" x="${x(value * 60).toFixed(1)}" text-anchor="middle">${+value.toFixed(2)}</text>`);
    }
    // จุดต่อพิกเซลไม่เกิน ~2 จุด: กราฟ 120 นาทียังวาดเร็ว ส่วนกราฟ 30 นาทีวันเดียวใช้ทุกวินาที
    const lines = series.map((item) => {
      const gap = every(item);
      const stride = Math.max(1, Math.floor(seconds / gap / (plotW * 2)));
      let path = "";
      for (let index = 0; index < item.curve.length; index += stride) path += `${index ? "L" : "M"}${x(index * gap).toFixed(1)} ${y(item.curve[index]).toFixed(1)}`;
      const last = item.curve.length - 1;
      if (last % stride) path += `L${x(last * gap).toFixed(1)} ${y(item.curve[last]).toFixed(1)}`;
      // t90 บนกราฟที่สุ่มทุก step วินาที: จุดที่ใกล้ t90 ที่สุด
      const at = Number.isInteger(item.t90) ? Math.round(item.t90 / gap) : -1;
      const mark = at >= 0 && at < item.curve.length
        ? `<circle class="lab-mdr-t90" cx="${x(at * gap).toFixed(1)}" cy="${y(item.curve[at]).toFixed(1)}" r="3.5"/>` : "";
      return `<g class="lab-mdr-line" data-test="${esc(item.id)}"${item.day ? ` data-day="${esc(item.day)}"` : ""} style="--line-color:${item.color}"><path d="${path}"/>${mark}</g>`;
    }).join("");
    const svg = `<svg class="lab-svg lab-mdr-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" aria-hidden="true">
      ${grid.join("")}
      <line class="lab-axis" x1="${pad.left}" x2="${pad.left + plotW}" y1="${pad.top + plotH}" y2="${pad.top + plotH}"/>
      <text class="lab-tick lab-mdr-axis-name" x="${pad.left + plotW}" y="${height - 2}" text-anchor="end">นาที</text>
      ${part?.curveUnit ? `<text class="lab-tick lab-mdr-axis-name" x="${pad.left - gutter}" y="${pad.top - 10}" text-anchor="end">${esc(part.curveUnit)}${part.curveUnitNote ? `<title>${esc(part.curveUnitNote)}</title>` : ""}</text>` : ""}
      ${lines}
    </svg>`;
    // top/plotH/yMax = แกนตั้ง (ให้ nearestCurve แปลงแรงบิดเป็นตำแหน่ง y เหมือนที่วาด)
    return { svg, geometry: { width, height, left: pad.left, plotW, seconds, top: pad.top, plotH, yMax } };
  }

  // จุดข้อมูลของเส้นที่ใกล้วินาทีที่ชี้ที่สุด (index = วินาที ÷ step) · { second, torque } หรือ null เมื่อเลยปลายเส้นหรือค่าไม่ใช่ตัวเลข
  const sampleGap = (item) => (Number(item.step) >= 1 ? Number(item.step) : 1);
  function curveSample(item, second) {
    const gap = sampleGap(item);
    const at = Math.round(second / gap);
    if (!(at >= 0 && at < item.curve.length)) return null;
    const torque = Number(item.curve[at]);
    return Number.isFinite(torque) ? { second: at * gap, torque } : null;
  }

  // เส้นที่ใกล้ตำแหน่งที่ชี้ที่สุด: point = { second, y } (second = วินาทีที่ชี้, y = ตำแหน่งแนวตั้งในหน่วยเดียวกับ geometry) · isVisible(item) = เส้นที่ไม่ได้ซ่อนด้วยปุ่มเส้น
  // ระยะจริงเป็นพิกเซลจากจุดที่ชี้ถึงเส้นที่วาด (ช่วงระหว่างจุดข้อมูลติดกัน ในพื้นที่ px เดียวกับตอนวาด) จึงเลือกถูกแม้เส้นชันและจุดที่ชี้เยื้องไปข้าง ๆ
  // ดูเฉพาะช่วงที่ x อยู่ภายใน ±radius ของจุดที่ชี้ ไม่ใช้ DOM · เส้นที่จบก่อนช่วงนั้น ข้าม · ไกลเกิน radius ทุกเส้น = null
  // คืน { index, item, second, torque, distance } · second/torque = จุดข้อมูลที่ใกล้ที่สุดบนเส้นที่เลือก (กราฟหลายวันเว้นทุก step วินาที) · index = ลำดับใน series
  const PICK_RADIUS = 24;
  // นิ้ว (และปากกา) แม่นน้อยกว่าเมาส์มาก: รัศมี 40 พิกเซลบนจอ · scale = หน่วยของกราฟต่อพิกเซลบนจอ (SVG ถูกย่อ/ขยายด้วย CSS = ความกว้างของ geometry ÷ ความกว้างบนจอ)
  // เมาส์ใช้ PICK_RADIUS เดิมในหน่วยกราฟเหมือนเดิม
  const TOUCH_PICK_RADIUS = 40;
  function pickRadius(pointerType, scale = 1) {
    if (pointerType !== "touch" && pointerType !== "pen") return PICK_RADIUS;
    return TOUCH_PICK_RADIUS * (Number.isFinite(scale) && scale > 0 ? scale : 1);
  }
  function nearestCurve(series, geometry, point, { isVisible = () => true, radius = PICK_RADIUS } = {}) {
    const { second, y } = point ?? {};
    if (!geometry || !Number.isFinite(second) || !Number.isFinite(y) || second < 0 || second > geometry.seconds) return null;
    const perSecond = geometry.plotW / geometry.seconds;
    const scale = geometry.plotH / geometry.yMax;
    const base = geometry.top + geometry.plotH;
    const toX = (at) => geometry.left + at * perSecond;
    const toY = (torque) => base - Math.max(0, torque) * scale;
    const px = toX(second);
    const reach = radius / perSecond; // ครึ่งความกว้างของช่วงที่ดู เป็นวินาที
    let best = null;
    for (let index = 0; index < series.length; index += 1) {
      const item = series[index];
      if (!isVisible(item)) continue;
      const gap = sampleGap(item);
      const last = item.curve.length - 1;
      const from = Math.max(0, Math.floor((second - reach) / gap));
      if (from > last) continue;
      const to = Math.min(last, Math.ceil((second + reach) / gap));
      for (let at = from; at <= to; at += 1) {
        const a = Number(item.curve[at]);
        if (!Number.isFinite(a)) continue;
        const ax = toX(at * gap);
        const ay = toY(a);
        const b = at < last ? Number(item.curve[at + 1]) : Number.NaN;
        let along = 0; // ตำแหน่งของจุดที่ชี้ที่ตกฉากบนช่วง a→b (0 = จุด a, 1 = จุด b)
        let distance;
        if (Number.isFinite(b)) {
          const dx = toX((at + 1) * gap) - ax;
          const dy = toY(b) - ay;
          along = Math.max(0, Math.min(1, ((px - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
          distance = Math.hypot(px - ax - along * dx, y - ay - along * dy);
        } else distance = Math.hypot(px - ax, y - ay);
        if (distance <= radius && (!best || distance < best.distance)) {
          const near = along >= 0.5;
          best = { index, item, second: (near ? at + 1 : at) * gap, torque: near ? b : a, distance };
        }
      }
    }
    return best;
  }

  // ป้ายของเส้นที่ชี้ (เส้นเดียว): วันที่ (เฉพาะกราฟหลายวัน: วันเดียวมีวันที่ที่หัวการ์ดแล้ว) · เวลาทดสอบ / ID ของเครื่อง / เวลาที่ชี้ / แรงบิด ณ วินาทีนั้นพร้อมหน่วยของกราฟ / t90 / t100 (ถ้ามี)
  // เวลาที่ชี้เป็นนาที:วินาทีนับจากเริ่มทดสอบ (ป้ายบอกหน่วยเหมือนป้าย t90) ไม่ให้อ่านปนกับเวลาทดสอบที่เป็นนาฬิกา
  // F1 = dNm 2 ตำแหน่ง · F2 = N.m 1 ตำแหน่งมีจุลภาคหลักพัน (ชื่อสูตรและหน่วยอยู่ที่หัวการ์ด/แกนแล้ว จึงไม่ซ้ำในป้ายนอกจากหน่วยของค่าแรงบิด)
  // แรงบิดเริ่มต้นของเส้น = จุดแรกของกราฟที่วาด (วินาทีที่ 0 ทั้งกราฟวันเดียวและกราฟหลายวันที่สุ่มทุก step วินาที) · "" เมื่อไม่มีค่า
  // narrowUnit = หน่วยอยู่ใน .lab-mdr-start-unit (แถบโทรศัพท์: จอแคบมากซ่อนด้วย CSS ยังอ่านออกเสียงได้)
  const startTorqueText = (item, partKey, { narrowUnit = false } = {}) => {
    const value = Array.isArray(item.curve) && item.curve.length > 0 && item.curve[0] !== null && item.curve[0] !== "" ? Number(item.curve[0]) : Number.NaN;
    if (!Number.isFinite(value)) return "";
    const unit = model.findPart(partKey)?.curveUnit ?? "";
    const unitText = unit ? (narrowUnit ? `<span class="lab-mdr-start-unit"> ${esc(unit)}</span>` : ` ${esc(unit)}`) : "";
    return `${esc(model.formatStartTorque(value, partKey))}${unitText}`;
  };
  // ป้ายของเส้น: ล็อต/ชิ้นที่ (curveView) · เส้นที่ไม่มีป้าย = ID ของเครื่อง
  const seriesLabel = (item) => item.label ?? `ID ${item.machineId ?? ""}`;
  function pickTipHtml(pick, partKey = "F1", { multi = false } = {}) {
    const { item } = pick;
    const unit = model.findPart(partKey)?.curveUnit ?? "";
    const when = [multi ? model.formatDate(item.day) : "", item.time].filter(Boolean).map(esc).join(" · ");
    const row = (label, value) => `<span class="lab-mdr-tip-row">${label}<b>${value}</b></span>`;
    const start = startTorqueText(item, partKey);
    return (when ? `<span class="lab-tip-when">${when}</span>` : "")
      + `<span class="lab-mdr-tip-row" style="--line-color:${item.color}"><span class="lab-mdr-swatch" aria-hidden="true"></span><span class="lab-mdr-lotname">${esc(seriesLabel(item))}</span></span>`
      + row("เวลา (นาที:วินาที)", esc(model.formatClock(pick.second)))
      + row("แรงบิด", `${esc(model.formatTorque(pick.torque, partKey, partKey === "F2" ? 1 : 0))}${unit ? ` ${esc(unit)}` : ""}`)
      + (start ? row("เริ่มต้น", start) : "")
      + (Number.isFinite(item.t90) ? row("t90", esc(model.formatClock(item.t90))) : "")
      + (Number.isFinite(item.t100) ? row("t100", esc(model.formatClock(item.t100))) : "");
  }

  // โทรศัพท์: แถบเหนือกราฟ (ความสูงคงที่ ไม่ลอยทับเส้น) แสดงเส้นที่ชี้ ไม่มีเส้นที่ชี้ = คำแนะนำสั้น ๆ · ไม่แสดงรายการ t90 ของทุกครั้ง (สูงเกินแถบ)
  const STRIP_HINT = "แตะหรือชี้ที่เส้นเพื่อดูว่าเป็นครั้งไหน";
  // "แรงบิด" ของแถบ: จอแคบกว่า 340px (320px) ซ่อนด้วย CSS (ยังอ่านออกเสียงได้) เพราะค่ามีหน่วย N.m / dNm กำกับอยู่แล้ว และบรรทัดที่ 2 ของเส้น F2 ไม่พอที่
  const TORQUE_LABEL = `<span class="lab-mdr-narrow-label">แรงบิด</span>`;
  // เส้นที่ชี้ = สองบรรทัดเสมอ: ① สีเส้น · ID · วันที่ (หลายวันเท่านั้น) · เวลาทดสอบ ② เวลาที่ชี้ · แรงบิดพร้อมหน่วย · t90 · t100 (ถ้ามี)
  // t100 อยู่ใน .lab-mdr-strip-t100: จอแคบกว่า 420px ไม่พอที่ในบรรทัดที่ 2 ซ่อนด้วย CSS (ยังอ่านออกเสียงได้ ค่าอยู่ในตารางผลรายครั้งแล้ว)
  // "(นาที:วินาที)" ของเวลาที่ชี้อยู่ใน .lab-mdr-unit: จอแคบมากซ่อนด้วย CSS (ยังอ่านออกเสียงได้) คำอธิบายเต็มอยู่ที่ title ของแถว
  function stripHtml(pick, partKey = "F1", { multi = false } = {}) {
    if (!pick) return `<span class="lab-mdr-strip-hint">${STRIP_HINT}</span>`;
    const { item } = pick;
    const unit = model.findPart(partKey)?.curveUnit ?? "";
    // ปี พ.ศ. ของวันที่ (หลายวัน) อยู่ใน .lab-mdr-year: จอแคบกว่า 375px ซ่อนด้วย CSS (ยังอ่านออกเสียงได้) เพื่อให้บรรทัดที่ 1 พอที่กับแรงบิดเริ่มต้น
    const day = multi ? esc(model.formatDate(item.day)).replace(/ (\d{4})$/, ' <span class="lab-mdr-year">$1</span>') : "";
    const when = [day, item.time ? esc(item.time) : ""].filter(Boolean).join(" · ");
    const row = (label, value, title = "") => `<span class="lab-mdr-tip-row"${title ? ` title="${esc(title)}"` : ""}>${label}<b>${value}</b></span>`;
    const start = startTorqueText(item, partKey, { narrowUnit: true });
    const first = `<span class="lab-mdr-strip-line"><span class="lab-mdr-tip-row" style="--line-color:${item.color}"><span class="lab-mdr-swatch" aria-hidden="true"></span><span class="lab-mdr-lotname">${esc(seriesLabel(item))}</span></span>${when ? `<span class="lab-tip-when">${when}</span>` : ""}${start ? row("เริ่มต้น", start, "แรงบิดเริ่มต้น (วินาทีที่ 0 ของกราฟ)") : ""}</span>`;
    const second = `<span class="lab-mdr-strip-line">`
      + row(`นาทีที่<span class="lab-mdr-unit"> (นาที:วินาที)</span>`, esc(model.formatClock(pick.second)), "เวลา (นาที:วินาที) นับจากเริ่มทดสอบ")
      + row(TORQUE_LABEL, `${esc(model.formatTorque(pick.torque, partKey, partKey === "F2" ? 1 : 0))}${unit ? ` ${esc(unit)}` : ""}`)
      + (Number.isFinite(item.t90) ? row("t90", esc(model.formatClock(item.t90)), "t90 (นาที:วินาที)") : "")
      + (Number.isFinite(item.t100) ? `<span class="lab-mdr-strip-t100">${row("t100", esc(model.formatClock(item.t100)), "t100 (นาที:วินาที)")}</span>` : "")
      + `</span>`;
    return first + second;
  }

  // แป้นพิมพ์ชี้เวลาโดยไม่เลือกเส้น (ไม่มีตำแหน่งแนวตั้ง): สองบรรทัดเหมือนเส้นที่ชี้ ① นาทีที่ชี้ ② จำนวนเส้นที่แสดงอยู่ ณ วินาทีนั้น · ช่วงแรงบิดต่ำสุด–สูงสุดของเส้นเหล่านั้น
  // series = เส้นที่ยังแสดงอยู่ · เส้นที่จบก่อนวินาทีนั้นไม่นับ · ไม่มีเส้นถึงวินาทีนั้น = บอกตรง ๆ ไม่แสดงช่วง
  function stripCursorHtml(series, second, partKey = "F1") {
    const unit = model.findPart(partKey)?.curveUnit ?? "";
    const extra = partKey === "F2" ? 1 : 0;
    const torques = series.map((item) => curveSample(item, second)).filter(Boolean).map((sample) => sample.torque);
    const row = (label, value, title = "") => `<span class="lab-mdr-tip-row"${title ? ` title="${esc(title)}"` : ""}>${label}<b>${value}</b></span>`;
    const range = torques.length
      ? (() => {
        const low = Math.min(...torques);
        const high = Math.max(...torques);
        const text = model.formatTorque(low, partKey, extra) === model.formatTorque(high, partKey, extra)
          ? model.formatTorque(low, partKey, extra)
          : `${model.formatTorque(low, partKey, extra)}–${model.formatTorque(high, partKey, extra)}`;
        return row(TORQUE_LABEL, `${esc(text)}${unit ? ` ${esc(unit)}` : ""}`);
      })()
      : `<span class="lab-mdr-tip-row">ไม่มีเส้นถึงนาทีนี้</span>`;
    return `<span class="lab-mdr-strip-line">${row(`นาทีที่<span class="lab-mdr-unit"> (นาที:วินาที)</span>`, esc(model.formatClock(second)), "เวลา (นาที:วินาที) นับจากเริ่มทดสอบ")}</span>`
      + `<span class="lab-mdr-strip-line">${torques.length ? row("เส้น", String(torques.length), "จำนวนเส้นที่แสดงอยู่ ณ นาทีนี้") : ""}${range}</span>`;
  }

  // ป้ายตอนชี้กราฟ: t90 ของแต่ละครั้งที่แสดงอยู่ (ผู้ใช้ขอ 2026-11-23) ไม่ขึ้นกับตำแหน่งที่ชี้ จึงไม่มีเส้นตั้งและเวลาที่ชี้
  // rows = [{ color, machineId, t90 }] · t90 = วินาที หรือ null (ไม่ถึง 90% ภายในเวลาทดสอบ)
  // ป้ายไม่สูงเกินกราฟ (สูงอย่างน้อย 240px): เกิน TIP_ROWS แถว (วันละ 15 ครั้ง) เรียงเป็นหลายคอลัมน์ เรียงลงก่อนแล้วขึ้นคอลัมน์ใหม่
  const TIP_ROWS = 8;
  function tipHtml(rows) {
    const items = rows.map((row) => `<span class="lab-mdr-tip-row" style="--line-color:${row.color}"><span class="lab-mdr-swatch" aria-hidden="true"></span><span class="lab-mdr-lotname">${esc(row.label ?? `ID ${row.machineId}`)}</span><b>${esc(model.formatClock(row.t90))}</b></span>`).join("");
    const perColumn = Math.ceil(rows.length / Math.max(1, Math.ceil(rows.length / TIP_ROWS)));
    return `<span class="lab-tip-when">t90 (นาที:วินาที)</span><span class="lab-mdr-tip-rows" style="--tip-rows:${perColumn}">${items}</span>`;
  }

  const api = {
    LINE_COLORS, TREND_MODES, TREND_DEFAULT_DAYS, TREND_MIN_DAYS, trendModes, trendRange, bandLookup, outOfRangeRuns, outOfRangeCell, oorReason, sortByOutOfRange, outOfRangeWhyRow, sortAction, outOfRangeKnown, outOfRangeFromSummary, trendCondition, rangeDays, formatMonth, formatMonthShort, rangeAnnouncement, trendCard, trendSvg, lineColor,
    CURVE_DEFAULT_DAYS, CURVE_MIN_DAYS, KEYS_OPEN_MAX, TIP_ROWS, curveDefaultZoom, curveRange, curveRangeDates, curveZoomFor, toDayZoom, fromDayZoom, curveView, legendHtml, curveWhen, legendLabel, plotLabel, dayTipRows, dayTipHtml, curveNote,
    page, partTabs, lotForm, lotChip, lotCell, lotSummary, overview, formulaBody, resultsTable, uploadResult, uploadProgress, chartSvg, tipHtml, niceStep, PICK_RADIUS, TOUCH_PICK_RADIUS, pickRadius, PHONE_QUERY, plotPadding, phoneChartHeight, STRIP_HINT, stripHtml, stripCursorHtml, curveSample, nearestCurve, pickTipHtml,
    GAP_DAYS, RUN_MIN, OUT_LABELS, trendFewText, nearestTrendPoint, trendPointOrder, trendTipHtml, TREND_STRIP_HINT, trendStripHtml,
    REF_NOT_SPEC, REF_NOTE_MIN, REF_NOTE_MAX, readReference, referenceFromSummary, referenceCount, referenceEnough, referenceCountText, referencePopup, referenceNote, referenceError,
    CHART_MODES, chartModes, hasNormalBand, TREND_TITLE, TREND_FAILED_TITLE, ACK_MIN, ACK_MAX, trendFewReason, trendReason, readAlert, trendFromSummary, trendResult, trendCell, sortByTrend, trendHead, trendStrip, ackNote, ackError,
    COND_TITLE, T90_TITLE, PLATEAU_TITLE, CURE_FAILED_TITLE, REC_TITLE, recLine, cureFromSummary, cureResult, cureLine, cureLines, cureCell, cureCells, cureRank, sortByCure, cureHeads, cureDetailRow,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MNP_LAB_MDR_VIEWS = api;
})(typeof window !== "undefined" ? window : globalThis);
