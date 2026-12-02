// อบรมการทำงาน — HTML ของหน้าเลือกหัวข้อ บทเรียนการตอบ NCR และหน้าฝึกตอบใบจำลอง (HTML ล้วน ไม่มี DOM/Supabase)
// เทสต์ที่ scripts/tests/training-module.test.mjs · เนื้อหาและตัวตรวจอยู่ที่ modules/training-ncr.js · การเชื่อมต่ออยู่ที่ modules/module-training.js
//
// URL (path เดียว #/training เหมือน #/office):
//   #/training                    = เลือกหัวข้อ (ตอนนี้มีหัวข้อเดียว: การตอบ NCR)
//   #/training?topic=ncr[&dept=RB] = บทเรียน + รายการใบจำลองของแผนก (RB GR PT BG PK · ไม่ระบุ = แผนกของผู้ใช้ ถ้าไม่ใช่ 5 แผนกนี้ = RB)
//   #/training?topic=ncr&case=<id> = ฝึกตอบใบจำลอง (หน้าตาเหมือนส่วนที่ 1 และฟอร์มส่วนที่ 3 ของใบ NCR จริง)
//
// หน้าตาใช้คลาสที่มีอยู่แล้ว: การ์ดเลือกหัวข้อ = .type-card .lab-module-card (เหมือนหน้าเลือกระบบของระบบสำนักงาน)
// ใบจำลอง = .ncr-detail-part / .ncr-fact / .ncr-checks ของหน้า NCR · ไม่มีระบบดีไซน์ใหม่ เพิ่มเฉพาะ CSS พิมพ์และแถวผลตรวจท้าย styles.css
(function (root) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const content = root.MNP_TRAINING_NCR ?? (typeof require === "function" ? require("./training-ncr.js") : null);
  const esc = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  const iconOf = (name) => root.MNP_UI_ICONS?.icon(name) ?? "";
  const REQUIRED = '<span class="field-required">(จำเป็น)</span>';
  const PATH = "training";
  const number = (value) => Number(value).toLocaleString("th-TH");

  const topicUrl = (key, dept = "") => `#/${PATH}?topic=${encodeURIComponent(key)}${dept ? `&dept=${encodeURIComponent(dept)}` : ""}`;
  const caseUrl = (id) => `#/${PATH}?topic=ncr&case=${encodeURIComponent(id)}`;

  // อ่าน URL: { topic: null | "ncr", caseId: null | id, dept: null | รหัสแผนก } · ค่าที่ไม่มีจริง = null (หน้า "ไม่พบ")
  // dept ใช้กับหน้าบทเรียนเท่านั้น (เลือกแท็บแผนกของรายการใบจำลอง) · หน้าฝึกตอบรู้แผนกจากใบเอง
  function readRoute(params) {
    const topic = params?.get?.("topic") || "";
    const caseId = params?.get?.("case") || "";
    const dept = params?.get?.("dept") || "";
    if (!topic) return caseId || dept ? null : { topic: null, caseId: null, dept: null };
    if (!content.TOPICS.some((item) => item.key === topic)) return null;
    if (dept && (caseId || !content.findDept(dept))) return null;
    if (!caseId) return { topic, caseId: null, dept: dept || null };
    return content.findCase(caseId) ? { topic, caseId, dept: null } : null;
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

  // done = Set ของ id ใบที่ผู้ฝึกกดตรวจแล้วในรอบนี้ (อยู่ในหน่วยความจำของหน้าเท่านั้น)
  // ใบจำลองแยกตามแผนก (แต่ละแผนกเจอปัญหาไม่เหมือนกัน) · แท็บเป็นลิงก์ ?dept= เพื่อให้ลิงก์ส่งต่อและปุ่มย้อนกลับใช้ได้
  function deptTabsHtml(selected) {
    return `<nav class="training-dept-tabs" aria-label="แผนก">${content.DEPARTMENTS.map((item) => `<a href="${esc(topicUrl("ncr", item.code))}"${item.code === selected ? ' aria-current="page"' : ""} title="${esc(item.label)} · ${content.casesOf(item.code).length} ใบ">${esc(item.code)}</a>`).join("")}</nav>`;
  }

  function caseListHtml(done = new Set(), dept = content.DEPARTMENTS[0].code) {
    const current = content.findDept(dept) ?? content.DEPARTMENTS[0];
    return `<section class="card training-card" aria-labelledby="training-cases-title">
      <h2 id="training-cases-title">ฝึกตอบใบจำลอง</h2>
      ${deptTabsHtml(current.code)}
      <h3 class="training-dept-name">แผนก${esc(current.label)}</h3>
      <ul class="training-case-list">${content.casesOf(current.code).map((item) => `<li><a href="${esc(caseUrl(item.id))}">
          <span class="request-no">${esc(item.no)}</span>
          <strong>${esc(item.defect)}</strong>
          <small class="muted">${esc(item.product)}</small>
          ${done.has(item.id) ? '<span class="badge approved">ตรวจแล้ว</span>' : ""}
        </a></li>`).join("")}</ul>
    </section>`;
  }

  function ncrTopicPage({ done = new Set(), dept } = {}) {
    return `<div class="lab-page training-page">
      ${topicHead()}
      <div class="page-heading request-module-header lab-module-header" data-module="ncr">
        <div class="request-module-title"><span class="type-card-badge">${iconOf("clipboard-check")}</span><h1>การตอบ NCR</h1></div>
      </div>
      <div class="detail-grid training-grid">
        <div class="stack">${lessonFieldsHtml()}${fiveWhyHtml()}${examplesHtml()}</div>
        <aside class="stack">${caseListHtml(done, dept)}</aside>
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

  function caseHeadHtml(item) {
    const facts = [["ข้อบกพร่อง", item.defect], ["แผนกที่ตอบ", content.findDept(item.dept)?.label ?? item.dept], ["แหล่งที่พบ", content.SOURCES[item.source] ?? item.source], ["%NG จากการสุ่ม", ngPercent(item.qty)]];
    return `<header class="request-detail-head request-module-header ncr-detail-head" data-module="ncr">
        <div class="request-detail-kicker"><span class="eyebrow"><span class="nowrap">ใบจำลองสำหรับฝึก</span><span class="eyebrow-sep"> · </span><span class="nowrap">${esc(item.no)}</span></span></div>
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

  // ฟอร์มเดียวกับส่วนที่ 3 ของใบจริง (ชื่อช่อง ป้าย ความยาวสูงสุด) แต่ไม่ส่งไปไหน: ปุ่มหลักคือ "ตรวจคำตอบ"
  function answerFormHtml(answer = {}) {
    return `${partOpening(3, "ผู้รับเรื่องดำเนินการ", "วิเคราะห์สาเหตุ แก้ไข และป้องกันการเกิดซ้ำ")}
        <form class="ncr-action training-answer" novalidate>
          <fieldset class="field ncr-fieldset" data-field="causes"><legend>เกิดจาก (4M+E) ${REQUIRED}</legend>${checksHtml(answer.causes ?? [])}</fieldset>
          <div class="field" data-field="root_cause"><label for="training-root-cause">สาเหตุของปัญหา ${REQUIRED}</label><textarea class="textarea" id="training-root-cause" name="root_cause" maxlength="5000">${esc(answer.root_cause ?? "")}</textarea></div>
          <div class="form-grid">
            <div class="field full" data-field="correction"><label for="training-correction">แนวทางการแก้ไขปัญหา ${REQUIRED}</label><textarea class="textarea" id="training-correction" name="correction" maxlength="5000">${esc(answer.correction ?? "")}</textarea></div>
            <div class="field full" data-field="prevention"><label for="training-prevention">แนวทางการป้องกันไม่ให้เกิดซ้ำ (ถ้ามี)</label><textarea class="textarea" id="training-prevention" name="prevention" maxlength="5000">${esc(answer.prevention ?? "")}</textarea></div>
          </div>
          <div class="form-actions no-print">
            <button class="btn" type="submit">ตรวจคำตอบ</button>
            <button class="btn secondary" type="button" data-training-clear>ล้างคำตอบ</button>
            <button class="btn secondary" type="button" data-training-print title="พิมพ์ใบจำลองพร้อมช่องคำตอบสำหรับฝึกบนกระดาษ">พิมพ์ใบฝึก</button>
          </div>
        </form>
      </section>`;
  }

  const STATUS_BADGE = { ok: "approved", warn: "pending_approval", missing: "rejected", self: "more_info" };

  // ผลตรวจ: review = ผลของ reviewAnswer หรือ null (ยังไม่กดตรวจ = แสดงเกณฑ์ที่จะตรวจเฉย ๆ) · ticks = Set ของเกณฑ์ที่ผู้ฝึกติ๊กว่าตรวจเองแล้ว
  function reviewHtml(caseItem, review = null, ticks = new Set()) {
    const items = review ?? content.reviewAnswer(caseItem, {}).map((item) => ({ ...item, status: null, note: "" }));
    const rows = items.map((item) => `<li class="training-check-row">
        <label class="training-check-tick"><input type="checkbox" data-training-tick="${esc(item.id)}"${ticks.has(item.id) ? " checked" : ""}${review ? "" : " disabled"} aria-label="ฉันตรวจข้อนี้เองแล้ว: ${esc(item.label)}"><span>${esc(item.label)}</span></label>
        ${item.status ? `<span class="badge ${STATUS_BADGE[item.status]}">${esc(content.STATUS_LABELS[item.status])}</span>` : ""}
        ${item.note ? `<small class="muted">${esc(item.note)}</small>` : ""}
      </li>`).join("");
    return `<section class="card training-card no-print" aria-labelledby="training-review-title" tabindex="-1" data-training-review title="ตรวจจากคำที่เขียนเท่านั้น ไม่ใช่การให้คะแนน · ติ๊กแต่ละข้อเมื่อเทียบกับคำตอบตัวอย่างเองแล้ว">
      <h2 id="training-review-title">${review ? "ผลตรวจเบื้องต้น" : "เกณฑ์ที่ใช้ตรวจ"}</h2>
      <ul class="training-checks">${rows}</ul>
    </section>`;
  }

  function modelAnswerHtml(caseItem) {
    const model = caseItem.model;
    return `<section class="card ncr-card training-card training-model no-print" data-module="ncr" aria-labelledby="training-model-title">
      <h2 id="training-model-title">คำตอบตัวอย่าง</h2>
      <dl class="definition-grid">
        ${fact("เกิดจาก (4M+E)", esc(model.causes.map((code) => content.CAUSES[code]).join(", ")), { full: true, icon: "inspect" })}
        ${fact("ถามทำไม 5 ครั้ง (5-Why)", `<ol class="training-whys">${model.whys.map((why) => `<li>${esc(why)}</li>`).join("")}</ol>`, { full: true, icon: "inspect" })}
        ${fact("สาเหตุของปัญหา", esc(model.root_cause), { full: true, icon: "inspect", narrative: true })}
        ${fact("แนวทางการแก้ไขปัญหา", esc(model.correction), { full: true, icon: "action", narrative: true })}
        ${fact("แนวทางการป้องกันไม่ให้เกิดซ้ำ", esc(model.prevention), { full: true, icon: "shield", narrative: true })}
      </dl>
    </section>`;
  }

  // ส่วนขวา (ผลตรวจ + คำตอบตัวอย่าง) วาดแยกเพื่อให้กดตรวจซ้ำโดยไม่วาดฟอร์มใหม่ (ไม่เสียตำแหน่งเคอร์เซอร์)
  function resultAsideHtml(caseItem, { review = null, ticks = new Set() } = {}) {
    return `${reviewHtml(caseItem, review, ticks)}${review ? modelAnswerHtml(caseItem) : ""}`;
  }

  function casePage(caseItem, { answer = {}, review = null, ticks = new Set() } = {}) {
    return `<div class="lab-page training-page training-sheet">
      ${topicHead({ href: topicUrl("ncr", caseItem.dept), label: "การตอบ NCR" })}
      ${caseHeadHtml(caseItem)}
      <div class="detail-grid ncr-detail-grid training-grid">
        <div class="stack">${casePartOneHtml(caseItem)}${answerFormHtml(answer)}</div>
        <aside class="stack" data-training-aside>${resultAsideHtml(caseItem, { review, ticks })}</aside>
      </div>
    </div>`;
  }

  const api = { PATH, readRoute, topicUrl, caseUrl, chooserPage, ncrTopicPage, casePage, resultAsideHtml };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MNP_TRAINING_PAGES = api;
})(typeof window !== "undefined" ? window : globalThis);
