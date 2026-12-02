// อบรมการทำงาน — HTML ของหน้าเลือกหัวข้อ บทเรียนการตอบ NCR หน้าฝึกตอบใบจำลอง และหน้าผู้ตรวจ (HTML ล้วน ไม่มี DOM/Supabase)
// เทสต์ที่ scripts/tests/training-module.test.mjs · เนื้อหาและตัวตรวจอยู่ที่ modules/training-ncr.js · การเชื่อมต่อ/RPC อยู่ที่ modules/module-training.js
//
// URL (path เดียว #/training เหมือน #/office):
//   #/training                              = เลือกหัวข้อ (ตอนนี้มีหัวข้อเดียว: การตอบ NCR)
//   #/training?topic=ncr[&dept=RB]           = บทเรียน + รายการใบจำลองของแผนก (RB GR PT BG PK · ไม่ระบุ = แผนกของผู้ใช้ ถ้าไม่ใช่ 5 แผนกนี้ = RB)
//   #/training?topic=ncr&case=<id>           = ฝึกตอบใบจำลอง แล้วกดส่ง (หน้าตาเหมือนส่วนที่ 1 และฟอร์มส่วนที่ 3 ของใบ NCR จริง) + คำตอบที่ส่งแล้วกับความเห็นของผู้ตรวจ
//   #/training?topic=ncr&view=review         = ผู้ตรวจ: คำตอบของทุกคน กรองตามผู้ส่ง / แผนก / ใบฝึก
//   #/training?topic=ncr&view=review&sub=<id> = ผู้ตรวจ: คำตอบหนึ่งครั้งคู่กับคำตอบตัวอย่าง + เขียนความเห็น
//
// ผู้ฝึกไม่เห็นคำตอบตัวอย่าง (5-Why ของใบ) และเกณฑ์ตรวจเบื้องต้น เห็นแค่ "ส่งแล้ว" กับความเห็นของผู้ตรวจ (เจ้าของระบบกำหนด 2026-12-02)
// หน้าตาใช้คลาสที่มีอยู่แล้ว: การ์ดเลือกหัวข้อ = .type-card .lab-module-card · ใบจำลอง = .ncr-detail-part / .ncr-fact / .ncr-checks ของหน้า NCR
(function (root) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const content = root.MNP_TRAINING_NCR ?? (typeof require === "function" ? require("./training-ncr.js") : null);
  const esc = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  const iconOf = (name) => root.MNP_UI_ICONS?.icon(name) ?? "";
  const REQUIRED = '<span class="field-required">(จำเป็น)</span>';
  const PATH = "training";
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const number = (value) => Number(value).toLocaleString("th-TH");
  // เวลาไทย (เหมือน formatDate(value, true) ของ app.js)
  const when = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" }).format(date);
  };

  const topicUrl = (key, dept = "") => `#/${PATH}?topic=${encodeURIComponent(key)}${dept ? `&dept=${encodeURIComponent(dept)}` : ""}`;
  const caseUrl = (id) => `#/${PATH}?topic=ncr&case=${encodeURIComponent(id)}`;
  const reviewUrl = (sub = "") => `#/${PATH}?topic=ncr&view=review${sub ? `&sub=${encodeURIComponent(sub)}` : ""}`;

  // อ่าน URL: { topic, caseId, dept, view, sub } (ค่าที่ไม่ใช้ = null) · ค่าที่ไม่มีจริง/ผสมกันผิด = null (หน้า "ไม่พบ")
  // dept ใช้กับหน้าบทเรียนเท่านั้น · view=review ใช้ได้กับหัวข้อเท่านั้น (ไม่มี case/dept) · sub ต้องเป็น uuid และมากับ view=review
  function readRoute(params) {
    const get = (key) => params?.get?.(key) || "";
    const [topic, caseId, dept, view, sub] = ["topic", "case", "dept", "view", "sub"].map(get);
    const none = { topic: null, caseId: null, dept: null, view: null, sub: null };
    if (!topic) return caseId || dept || view || sub ? null : none;
    if (!content.TOPICS.some((item) => item.key === topic)) return null;
    if (view) {
      if (view !== "review" || caseId || dept || (sub && !UUID.test(sub))) return null;
      return { ...none, topic, view, sub: sub ? sub.toLowerCase() : null };
    }
    if (sub) return null;
    if (dept && (caseId || !content.findDept(dept))) return null;
    if (!caseId) return { ...none, topic, dept: dept || null };
    return content.findCase(caseId) ? { ...none, topic, caseId } : null;
  }

  function topicCard(topic) {
    const mark = `<span class="type-card-badge">${iconOf(topic.icon)}</span>`;
    return `<a class="type-card request-type-card lab-module-card" href="${esc(topicUrl(topic.key))}" data-module="${esc(topic.palette)}">
        <span class="request-type-top">${mark}<span class="request-type-count">${content.CASES.length} ใบฝึก</span></span>
        <span class="type-card-body"><strong>${esc(topic.label)}</strong><small>${esc(topic.action)}</small></span>
        <span class="type-card-wm" aria-hidden="true">${iconOf(topic.icon)}</span>
      </a>`;
  }

  // หน้าแรก #/training: ชื่อโมดูลอยู่ที่เมนูข้างแล้ว หัวหน้าจึงเป็น "เลือกหัวข้อ" (แบบเดียวกับหน้าเลือกระบบของระบบสำนักงาน)
  function chooserPage() {
    return `<div class="lab-page office-page office-chooser-page training-page">
      <div class="request-type-heading"><h1>เลือกหัวข้อ</h1></div>
      <nav class="type-grid request-type-grid lab-module-grid office-chooser-grid" aria-label="หัวข้ออบรม">${content.TOPICS.map(topicCard).join("")}</nav>
    </div>`;
  }

  function topicHead(back = { href: `#/${PATH}`, label: "เลือกหัวข้อ" }) {
    return `<a class="request-back-link no-print" href="${esc(back.href)}">‹ ${esc(back.label)}</a>`;
  }

  // ---------- บทเรียน ----------
  function lessonFieldsHtml() {
    return `<section class="card training-card" aria-labelledby="training-fields-title">
      <h2 id="training-fields-title">คำตอบ NCR ต้องมี 4 ช่อง</h2>
      <dl class="definition-grid training-lesson-grid">${content.LESSON_FIELDS.map((field) => `<div class="definition full">
          <dt>${esc(field.label)}</dt><dd><strong>${esc(field.what)}</strong><br><span class="muted">${esc(field.tip)}</span></dd>
        </div>`).join("")}</dl>
    </section>`;
  }

  function fiveWhyHtml() {
    const example = content.FIVE_WHY_EXAMPLE;
    return `<section class="card training-card" aria-labelledby="training-why-title">
      <h2 id="training-why-title">ถามทำไม 5 ครั้ง (5-Why)</h2>
      <p>ปัญหา: <strong>${esc(example.problem)}</strong></p>
      <ol class="training-whys">${example.whys.map((why) => `<li>${esc(why)}</li>`).join("")}</ol>
      <p class="training-root">สาเหตุของปัญหา: <strong>${esc(example.rootCause)}</strong></p>
    </section>`;
  }

  function examplesHtml() {
    return `<section class="card training-card" aria-labelledby="training-examples-title">
      <h2 id="training-examples-title">คำตอบอ่อน กับ คำตอบที่ดี</h2>
      <div class="table-wrap"><table class="training-examples">
        <thead><tr><th scope="col">ช่อง</th><th scope="col">คำตอบอ่อน</th><th scope="col">คำตอบที่ดี</th></tr></thead>
        <tbody>${content.EXAMPLES.map((item) => `<tr>
          <th scope="row">${esc(item.field)}</th>
          <td data-label="คำตอบอ่อน">“${esc(item.weak)}”<br><small class="muted">${esc(item.weakWhy)}</small></td>
          <td data-label="คำตอบที่ดี">“${esc(item.strong)}”<br><small class="muted">${esc(item.strongWhy)}</small></td>
        </tr>`).join("")}</tbody>
      </table></div>
    </section>`;
  }

  // สรุปคำตอบของฉันต่อใบ: Map(case_id → { sent, comments }) จากรายการของ app_training_my_submissions
  function mineByCase(list = []) {
    const map = new Map();
    for (const row of list ?? []) {
      const entry = map.get(row.case_id) ?? { sent: 0, comments: 0 };
      entry.sent += 1;
      entry.comments += Array.isArray(row.comments) ? row.comments.length : 0;
      map.set(row.case_id, entry);
    }
    return map;
  }

  const sentBadges = (entry) => (entry?.sent
    ? `<span class="training-case-badges"><span class="badge approved">ส่งแล้ว ${number(entry.sent)} ครั้ง</span>${entry.comments ? `<span class="badge more_info">ความเห็น ${number(entry.comments)}</span>` : ""}</span>`
    : "");

  // ใบจำลองแยกตามแผนก (แต่ละแผนกเจอปัญหาไม่เหมือนกัน) · แท็บเป็นลิงก์ ?dept= เพื่อให้ลิงก์ส่งต่อและปุ่มย้อนกลับใช้ได้
  function deptTabsHtml(selected) {
    return `<nav class="training-dept-tabs" aria-label="แผนก">${content.DEPARTMENTS.map((item) => `<a href="${esc(topicUrl("ncr", item.code))}"${item.code === selected ? ' aria-current="true"' : ""} title="${esc(item.label)} · ${content.casesOf(item.code).length} ใบ">${esc(item.code)}</a>`).join("")}</nav>`;
  }

  // mine = ผลของ mineByCase (Map) หรือ null ระหว่างโหลด · mineError = โหลดคำตอบของฉันไม่ได้ (รายการใบยังใช้ได้)
  function caseListHtml({ mine = new Map(), dept = content.DEPARTMENTS[0].code, mineError = false } = {}) {
    const current = content.findDept(dept) ?? content.DEPARTMENTS[0];
    return `<section class="card training-card" aria-labelledby="training-cases-title">
      <h2 id="training-cases-title">ฝึกตอบใบจำลอง</h2>
      ${deptTabsHtml(current.code)}
      <h3 class="training-dept-name">แผนก${esc(current.label)}</h3>
      ${mineError ? '<p class="form-message error" role="alert">โหลดคำตอบที่ส่งแล้วไม่ได้ ใบฝึกยังเปิดตอบได้</p>' : ""}
      <ul class="training-case-list">${content.casesOf(current.code).map((item) => `<li><a href="${esc(caseUrl(item.id))}">
          <span class="request-no">${esc(item.no)}</span>
          <strong>${esc(item.defect)}</strong>
          <small class="muted">${esc(item.product)}</small>
          ${sentBadges(mine?.get(item.id))}
        </a></li>`).join("")}</ul>
    </section>`;
  }

  // reviewer = แสดงลิงก์ไปหน้าผู้ตรวจ (ผู้ตรวจจริงตัดสินที่ฐานข้อมูล)
  function ncrTopicPage({ mine = new Map(), dept, reviewer = false, mineError = false } = {}) {
    return `<div class="lab-page training-page">
      ${topicHead()}
      <div class="page-heading request-module-header lab-module-header" data-module="ncr">
        <div class="request-module-title"><span class="type-card-badge">${iconOf("clipboard-check")}</span><h1>การตอบ NCR</h1></div>
        ${reviewer ? `<a class="btn secondary" href="${esc(reviewUrl())}">ตรวจคำตอบของพนักงาน (Review)</a>` : ""}
      </div>
      <div class="detail-grid training-grid">
        <div class="stack">${lessonFieldsHtml()}${fiveWhyHtml()}${examplesHtml()}</div>
        <aside class="stack" data-training-cases>${caseListHtml({ mine, dept, mineError })}</aside>
      </div>
    </div>`;
  }

  // ---------- หน้าฝึกตอบ ----------
  const FACT_ICONS = {
    product: '<path d="m12 3 9 5v8l-9 5-9-5V8l9-5Zm0 9v9M3 8l9 4 9-4M8 5l9 5"/>',
    document: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm0 0v6h6M8 12h8M8 16h6"/>',
    inspect: '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6M7 10h6M10 7v6"/>',
    action: '<path d="m9 11 3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
    shield: '<path d="m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6Zm-4 9 3 3 5-5"/>',
  };
  // valueHtml ต้อง escape มาแล้ว
  const fact = (label, valueHtml, { full = false, icon = "document", narrative = false } = {}) => `<div class="definition ncr-fact${full ? " full" : ""}${narrative ? " ncr-fact--narrative" : ""}">
      <dt><svg class="ncr-fact-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${FACT_ICONS[icon]}</svg>${esc(label)}</dt><dd>${valueHtml}</dd>
    </div>`;

  const partOpening = (num, title, description) => `<section class="card ncr-card ncr-detail-part ncr-detail-part--${num}" data-module="ncr" aria-labelledby="training-part-${num}-title">
      <header class="ncr-part-heading">
        <span class="ncr-part-number" aria-hidden="true">0${num}</span>
        <div class="ncr-part-heading-copy">
          <h2 id="training-part-${num}-title"><span class="ncr-part-eyebrow">ส่วนที่ ${num}</span> ${esc(title)}</h2>
          <p>${esc(description)}</p>
        </div>
      </header>`;

  const ngPercent = (qty) => (qty.sampled > 0 ? `${(qty.defect / qty.sampled * 100).toLocaleString("th-TH", { maximumFractionDigits: 1 })}%` : "—");

  function caseHeadHtml(item, { kicker = "ใบจำลองสำหรับฝึก" } = {}) {
    const facts = [["ข้อบกพร่อง", item.defect], ["แผนกที่ตอบ", content.findDept(item.dept)?.label ?? item.dept], ["แหล่งที่พบ", content.SOURCES[item.source] ?? item.source], ["%NG จากการสุ่ม", ngPercent(item.qty)]];
    return `<header class="request-detail-head request-module-header ncr-detail-head" data-module="ncr">
        <div class="request-detail-kicker"><span class="eyebrow"><span class="nowrap">${esc(kicker)}</span><span class="eyebrow-sep"> · </span><span class="nowrap">${esc(item.no)}</span></span></div>
        <h1>${esc(item.product)}</h1>
        <dl class="ncr-head-facts">${facts.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl>
      </header>`;
  }

  function casePartOneHtml(item) {
    const quantities = `<div class="definition full ncr-quantity-summary"><dt>จำนวน <span class="ncr-quantity-unit">หน่วย: ${esc(item.unit)}</span></dt>
        <dd><dl class="ncr-quantity-values">${[["ทั้งหมด", item.qty.total], ["สุ่ม", item.qty.sampled], ["พบปัญหา", item.qty.defect]]
          .map(([label, value], index) => `<div${index === 2 ? ' class="ncr-quantity-defect"' : ""}><dt>${label}</dt><dd>${number(value)}</dd></div>`).join("")}</dl></dd>
      </div>`;
    return `${partOpening(1, "ผู้รายงาน/ผู้ตรวจสอบ", "ข้อมูลสินค้าและรายละเอียดความไม่สอดคล้อง")}
        <dl class="definition-grid">
          ${fact("รหัสสินค้า", esc(item.productCode), { icon: "product" })}
          ${fact("ล็อต", esc(item.lot))}
          ${quantities}
          ${fact("รายละเอียด (ปัญหา สเปค และค่าที่วัดได้จริง)", esc(item.description), { full: true })}
        </dl>
      </section>`;
  }

  const checksHtml = (selected = []) => `<div class="ncr-checks">${Object.entries(content.CAUSES).map(([value, label]) => `<label class="ncr-check"><input type="checkbox" name="causes" value="${esc(value)}"${selected.includes(value) ? " checked" : ""}><span>${esc(label)}</span></label>`).join("")}</div>`;

  // ฟอร์มเดียวกับส่วนที่ 3 ของใบจริง (ชื่อช่อง ป้าย ความยาวสูงสุด) · ปุ่มหลัก "ส่งคำตอบ" ส่งเข้าฐานข้อมูล (app_training_submit)
  function answerFormHtml(answer = {}) {
    return `${partOpening(3, "ผู้รับเรื่องดำเนินการ", "วิเคราะห์สาเหตุ แก้ไข และป้องกันการเกิดซ้ำ")}
        <form class="ncr-action training-answer" id="training-answer" novalidate>
          <fieldset class="field ncr-fieldset" data-field="causes"><legend>เกิดจาก (4M+E) ${REQUIRED}</legend>${checksHtml(answer.causes ?? [])}</fieldset>
          <div class="field" data-field="root_cause"><label for="training-root-cause">สาเหตุของปัญหา ${REQUIRED}</label><textarea class="textarea" id="training-root-cause" name="root_cause" maxlength="5000">${esc(answer.root_cause ?? "")}</textarea></div>
          <div class="form-grid">
            <div class="field full" data-field="correction"><label for="training-correction">แนวทางการแก้ไขปัญหา ${REQUIRED}</label><textarea class="textarea" id="training-correction" name="correction" maxlength="5000">${esc(answer.correction ?? "")}</textarea></div>
            <div class="field full" data-field="prevention"><label for="training-prevention">แนวทางการป้องกันไม่ให้เกิดซ้ำ (ถ้ามี)</label><textarea class="textarea" id="training-prevention" name="prevention" maxlength="5000">${esc(answer.prevention ?? "")}</textarea></div>
          </div>
          <div class="form-actions no-print">
            <button class="btn" type="submit" title="ส่งคำตอบให้ผู้ตรวจ ส่งใบเดิมซ้ำได้ ทุกครั้งเก็บไว้พร้อมเวลา">ส่งคำตอบ</button>
            <button class="btn secondary" type="button" data-training-clear>ล้างคำตอบ</button>
            <button class="btn secondary" type="button" data-training-print title="พิมพ์ใบจำลองพร้อมช่องคำตอบสำหรับฝึกบนกระดาษ">พิมพ์ใบฝึก</button>
          </div>
        </form>
      </section>`;
  }

  // คำตอบหนึ่งครั้ง (ช่องเดียวกับฟอร์ม) — ใช้ทั้งหน้าผู้ฝึก (รายการที่ส่งแล้ว) และหน้าผู้ตรวจ
  function answerFactsHtml(answer) {
    const causes = (answer?.causes ?? []).map((code) => content.CAUSES[code] ?? code).join(", ");
    return `<dl class="definition-grid">
        ${fact("เกิดจาก (4M+E)", esc(causes || "—"), { full: true, icon: "inspect" })}
        ${fact("สาเหตุของปัญหา", esc(answer?.root_cause ?? "—"), { full: true, icon: "inspect", narrative: true })}
        ${fact("แนวทางการแก้ไขปัญหา", esc(answer?.correction ?? "—"), { full: true, icon: "action", narrative: true })}
        ${fact("แนวทางการป้องกันไม่ให้เกิดซ้ำ", esc(answer?.prevention || "—"), { full: true, icon: "shield", narrative: true })}
      </dl>`;
  }

  // ความเห็นของผู้ตรวจ เก่าสุดก่อน (ตามที่ฐานข้อมูลเรียง)
  function commentsHtml(comments = []) {
    if (!comments?.length) return "";
    return `<ol class="training-comments">${comments.map((item) => `<li>
        <p>${esc(item.body)}</p>
        <small class="muted">${esc(item.author_name || "ผู้ตรวจ")} · ${esc(when(item.created_at))}</small>
      </li>`).join("")}</ol>`;
  }

  // ส่วนขวาของหน้าฝึกตอบ: คำตอบที่ฉันส่งแล้วของใบนี้ (ใหม่สุดก่อน) พร้อมความเห็นของผู้ตรวจ — ไม่มีคำตอบตัวอย่างและเกณฑ์ตรวจ
  // list = แถวของ app_training_my_submissions ของใบนี้ · status = "loading" | "error" | "ready" · justSent = id ที่เพิ่งส่ง (เปิดดูได้ทันที)
  function mySubmissionsHtml(list = [], { status = "ready", justSent = null } = {}) {
    let body;
    if (status === "loading") body = '<p class="muted">กำลังโหลด…</p>';
    else if (status === "error") body = '<p class="form-message error" role="alert">โหลดคำตอบที่ส่งแล้วไม่ได้ ลองเปิดหน้านี้ใหม่</p>';
    else if (!list.length) body = '<p class="muted">ยังไม่ได้ส่งคำตอบของใบนี้</p>';
    else {
      body = `<ol class="training-sent-list">${list.map((row) => `<li class="training-sent${row.id === justSent ? " is-new" : ""}">
          <div class="training-sent-head"><span class="badge approved">ส่งแล้ว</span><time datetime="${esc(row.created_at)}">${esc(when(row.created_at))}</time></div>
          ${commentsHtml(row.comments)}
          <details${row.id === justSent ? " open" : ""}><summary>ดูคำตอบที่ส่ง</summary>${answerFactsHtml(row)}</details>
        </li>`).join("")}</ol>`;
    }
    return `<section class="card training-card no-print" aria-labelledby="training-sent-title" tabindex="-1" data-training-sent>
      <h2 id="training-sent-title">คำตอบที่ส่งแล้ว</h2>
      ${body}
    </section>`;
  }

  function casePage(caseItem, { answer = {}, mine = [], status = "ready", justSent = null } = {}) {
    return `<div class="lab-page training-page training-sheet">
      ${topicHead({ href: topicUrl("ncr", caseItem.dept), label: "การตอบ NCR" })}
      ${caseHeadHtml(caseItem)}
      <div class="detail-grid ncr-detail-grid training-grid">
        <div class="stack">${casePartOneHtml(caseItem)}${answerFormHtml(answer)}</div>
        <aside class="stack" data-training-aside>${mySubmissionsHtml(mine, { status, justSent })}</aside>
      </div>
    </div>`;
  }

  // ---------- หน้าผู้ตรวจ ----------
  const STATUS_BADGE = { ok: "approved", warn: "pending_approval", missing: "rejected", self: "more_info" };

  // ตรวจเบื้องต้นอัตโนมัติ (reviewAnswer) ให้ผู้ตรวจใช้ประกอบ ไม่ใช่คะแนน
  function autoCheckHtml(caseItem, answer) {
    const rows = content.reviewAnswer(caseItem, answer).map((item) => `<li class="training-check-row">
        <span class="training-check-label">${esc(item.label)}</span>
        <span class="badge ${STATUS_BADGE[item.status]}">${esc(content.STATUS_LABELS[item.status])}</span>
        ${item.note ? `<small class="muted">${esc(item.note)}</small>` : ""}
      </li>`).join("");
    return `<section class="card training-card" aria-labelledby="training-auto-title" title="ตรวจจากคำที่เขียนเท่านั้น ไม่ใช่การให้คะแนน">
      <h2 id="training-auto-title">ตรวจเบื้องต้นอัตโนมัติ (Auto check)</h2>
      <ul class="training-checks">${rows}</ul>
    </section>`;
  }

  function modelAnswerHtml(caseItem) {
    const model = caseItem.model;
    return `<section class="card ncr-card training-card training-model" data-module="ncr" aria-labelledby="training-model-title">
      <h2 id="training-model-title">คำตอบตัวอย่าง (Model answer)</h2>
      <dl class="definition-grid">
        ${fact("เกิดจาก (4M+E)", esc(model.causes.map((code) => content.CAUSES[code]).join(", ")), { full: true, icon: "inspect" })}
        ${fact("ถามทำไม 5 ครั้ง (5-Why)", `<ol class="training-whys">${model.whys.map((why) => `<li>${esc(why)}</li>`).join("")}</ol>`, { full: true, icon: "inspect" })}
        ${fact("สาเหตุของปัญหา", esc(model.root_cause), { full: true, icon: "inspect", narrative: true })}
        ${fact("แนวทางการแก้ไขปัญหา", esc(model.correction), { full: true, icon: "action", narrative: true })}
        ${fact("แนวทางการป้องกันไม่ให้เกิดซ้ำ", esc(model.prevention), { full: true, icon: "shield", narrative: true })}
      </dl>
    </section>`;
  }

  const personLabel = (row) => `${row.employee_name || "—"}${row.employee_no ? ` (${row.employee_no})` : ""}`;
  const caseLabel = (caseId) => {
    const item = content.findCase(caseId);
    return item ? `${item.no} · ${item.defect}` : caseId;
  };

  // ตัวกรองของหน้าผู้ตรวจ: { person: employee_id, dept: department_code, caseId } ค่าว่าง = ทั้งหมด
  function filterRows(rows = [], filter = {}) {
    return rows.filter((row) => (!filter.person || row.employee_id === filter.person)
      && (!filter.dept || (row.department_code ?? "") === filter.dept)
      && (!filter.caseId || row.case_id === filter.caseId));
  }

  // ตัวเลือกของตัวกรองมาจากแถวที่มีอยู่จริง (ไม่มีชื่อคนที่ไม่เคยส่ง)
  function filterOptions(rows = []) {
    const people = new Map();
    const depts = new Map();
    for (const row of rows) {
      if (!people.has(row.employee_id)) people.set(row.employee_id, personLabel(row));
      const code = row.department_code ?? "";
      if (!depts.has(code)) depts.set(code, code ? `${row.department_name ?? code} (${code})` : "ไม่ระบุแผนก");
    }
    const sorted = (map) => [...map].sort((a, b) => a[1].localeCompare(b[1], "th"));
    return { people: sorted(people), depts: sorted(depts) };
  }

  const option = (value, label, selected) => `<option value="${esc(value)}"${value === selected ? " selected" : ""}>${esc(label)}</option>`;

  function reviewFiltersHtml(rows, filter = {}) {
    const { people, depts } = filterOptions(rows);
    const caseGroups = content.DEPARTMENTS.map((dept) => `<optgroup label="${esc(dept.label)}">${content.casesOf(dept.code).map((item) => option(item.id, caseLabel(item.id), filter.caseId ?? "")).join("")}</optgroup>`).join("");
    return `<form class="form-grid training-review-filters" data-training-filters aria-label="ตัวกรองคำตอบ">
        <div class="field"><label for="training-filter-person">ผู้ส่ง (Person)</label><select class="select" id="training-filter-person" name="person">${option("", "ทุกคน", filter.person ?? "")}${people.map(([value, label]) => option(value, label, filter.person ?? "")).join("")}</select></div>
        <div class="field"><label for="training-filter-dept">แผนกผู้ส่ง (Department)</label><select class="select" id="training-filter-dept" name="dept">${option("", "ทุกแผนก", filter.dept ?? "")}${depts.map(([value, label]) => option(value, label, filter.dept ?? "")).join("")}</select></div>
        <div class="field"><label for="training-filter-case">ใบฝึก (Case)</label><select class="select" id="training-filter-case" name="caseId">${option("", "ทุกใบ", filter.caseId ?? "")}${caseGroups}</select></div>
      </form>`;
  }

  // ตารางคำตอบ (กรองแล้ว) — แถวเป็นลิงก์ไปหน้าคำตอบนั้น
  function reviewTableHtml(rows, filter = {}) {
    const shown = filterRows(rows, filter);
    if (!rows.length) return '<p class="muted">ยังไม่มีพนักงานส่งคำตอบ</p>';
    if (!shown.length) return '<p class="muted">ไม่มีคำตอบตามตัวกรองนี้</p>';
    return `<div class="table-wrap"><table class="training-review-table">
        <caption class="muted">${number(shown.length)} คำตอบ ใหม่สุดก่อน</caption>
        <thead><tr><th scope="col">ส่งเมื่อ</th><th scope="col">ผู้ส่ง</th><th scope="col">แผนก</th><th scope="col">ใบฝึก</th><th scope="col">ความเห็น</th></tr></thead>
        <tbody>${shown.map((row) => `<tr>
          <td data-label="ส่งเมื่อ"><a href="${esc(reviewUrl(row.id))}">${esc(when(row.created_at))}</a></td>
          <td data-label="ผู้ส่ง">${esc(personLabel(row))}</td>
          <td data-label="แผนก">${esc(row.department_code ?? "—")}</td>
          <td data-label="ใบฝึก">${esc(caseLabel(row.case_id))}</td>
          <td data-label="ความเห็น">${Number(row.comment_count) > 0 ? `<span class="badge more_info">${number(row.comment_count)}</span>` : '<span class="badge pending_approval">ยังไม่มี</span>'}</td>
        </tr>`).join("")}</tbody>
      </table></div>`;
  }

  // rows = ผลของ app_training_review_list · status = "loading" | "error" | "ready"
  function reviewListPage({ rows = [], filter = {}, status = "ready" } = {}) {
    let body;
    if (status === "loading") body = '<p class="muted">กำลังโหลด…</p>';
    else if (status === "error") body = '<p class="form-message error" role="alert">โหลดคำตอบไม่ได้ ลองเปิดหน้านี้ใหม่</p>';
    else body = `${reviewFiltersHtml(rows, filter)}<div data-training-review-table>${reviewTableHtml(rows, filter)}</div>`;
    return `<div class="lab-page training-page">
      ${topicHead({ href: topicUrl("ncr"), label: "การตอบ NCR" })}
      <div class="page-heading request-module-header lab-module-header" data-module="ncr">
        <div class="request-module-title"><span class="type-card-badge">${iconOf("clipboard-check")}</span><h1>ตรวจคำตอบของพนักงาน</h1></div>
      </div>
      <section class="card training-card">${body}</section>
    </div>`;
  }

  // ความเห็น + ฟอร์มเขียนความเห็นของผู้ตรวจ (วาดใหม่ทั้งกล่องหลังส่ง)
  function reviewCommentsHtml(comments = []) {
    return `<section class="card training-card" aria-labelledby="training-comments-title" data-training-comments>
      <h2 id="training-comments-title">ความเห็นถึงผู้ฝึก</h2>
      ${comments.length ? commentsHtml(comments) : '<p class="muted">ยังไม่มีความเห็น</p>'}
      <form class="training-comment-form" id="training-comment" novalidate>
        <div class="field" data-field="body"><label for="training-comment-body">เขียนความเห็น ${REQUIRED}</label><textarea class="textarea" id="training-comment-body" name="body" maxlength="2000" rows="3" title="ผู้ฝึกเห็นความเห็นนี้ใต้คำตอบของตน · ส่งแล้วแก้หรือลบไม่ได้"></textarea></div>
        <div class="form-actions"><button class="btn" type="submit">ส่งความเห็น</button></div>
      </form>
    </section>`;
  }

  // sub = ผลของ app_training_review_detail · คำตอบ (ซ้าย) คู่กับคำตอบตัวอย่าง (ขวา)
  function reviewDetailPage(sub) {
    const caseItem = content.findCase(sub.case_id);
    const attempt = Number(sub.attempts) > 1 ? ` · ครั้งที่ ${number(sub.attempt)} จาก ${number(sub.attempts)}` : "";
    const who = `<p class="training-review-who"><strong>${esc(personLabel(sub))}</strong> · ${esc(sub.department_name ? `${sub.department_name} (${sub.department_code})` : (sub.department_code ?? "ไม่ระบุแผนก"))} · ส่งเมื่อ ${esc(when(sub.created_at))}${esc(attempt)}</p>`;
    const answer = `<section class="card ncr-card training-card" data-module="ncr" aria-labelledby="training-answer-title">
        <h2 id="training-answer-title">คำตอบของผู้ฝึก</h2>
        ${who}
        ${answerFactsHtml(sub)}
      </section>`;
    const head = caseItem
      ? caseHeadHtml(caseItem, { kicker: "ตรวจคำตอบ" })
      : `<header class="request-detail-head request-module-header" data-module="ncr"><h1>${esc(sub.case_id)}</h1><p class="muted">ใบฝึกนี้ไม่มีในหน้าเว็บแล้ว จึงไม่มีคำตอบตัวอย่างให้เทียบ</p></header>`;
    return `<div class="lab-page training-page">
      ${topicHead({ href: reviewUrl(), label: "คำตอบของพนักงาน" })}
      ${head}
      <div class="detail-grid ncr-detail-grid training-grid">
        <div class="stack">${answer}${reviewCommentsHtml(sub.comments ?? [])}${caseItem ? casePartOneHtml(caseItem) : ""}</div>
        <aside class="stack">${caseItem ? `${modelAnswerHtml(caseItem)}${autoCheckHtml(caseItem, sub)}` : ""}</aside>
      </div>
    </div>`;
  }

  const api = {
    PATH, readRoute, topicUrl, caseUrl, reviewUrl, chooserPage, ncrTopicPage, caseListHtml, mineByCase, casePage, mySubmissionsHtml,
    reviewListPage, reviewTableHtml, filterRows, filterOptions, reviewDetailPage, reviewCommentsHtml,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MNP_TRAINING_PAGES = api;
})(typeof window !== "undefined" ? window : globalThis);
