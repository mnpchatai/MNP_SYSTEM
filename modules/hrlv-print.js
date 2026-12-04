// ใบลาออนไลน์ — ใบพิมพ์ A4 แนวนอนตามฟอร์มเดิม HR-FM17 (ทะเบียนรายปีต่อพนักงาน) เป็น HTML ล้วน ไม่มี DOM/Supabase (เทสต์ที่ scripts/tests/hrlv-print.test.mjs)
// พิมพ์แยก 2 แบบตามฟอร์มกระดาษเดิม (เจ้าของตัดสิน 04/12/2026): "ใบลาหยุดงาน" = เฉพาะลา+ (ไม่หักเงิน) · "ใบบันทึกหยุดงาน" = เฉพาะลา− (หักเงิน) + ช่องเอกสารเลขที่
// ฉบับรายวัน/รายเดือนต่างกันที่หัวฟอร์ม (ติ๊กประเภทพนักงาน) · คอลัมน์ของประเภทลาสร้างจากประเภทที่ใช้งานอยู่แบบอัตโนมัติ (ไม่ฮาร์ดโค้ดชื่อประเภท)
// แผ่นละ 15 แถว ขึ้นแผ่นใหม่อัตโนมัติ · ลายเซ็น 4 ช่อง (ผู้ลา · หัวหน้า/ผจก.แผนก · ทรัพยากรบุคคล · ผู้อนุมัติ) แสดงชื่อพร้อมวันเวลาที่กดในระบบ · ขั้นที่ข้ามเขียน "ข้าม"
// ข้อมูลมาจาก app_hrlv_ledger = เฉพาะใบที่ "อนุมัติครบแล้ว" ของปีนั้น (ใบที่รออนุมัติ/ไม่อนุมัติ/ยกเลิกไม่ขึ้นในใบพิมพ์)
// แบบเดียวกับใบพิมพ์ของใบสั่งงาน IT: พื้นขาว ตัวดำ color-scheme light · CSS อยู่ที่ styles.css หมวด "ใบลาออนไลน์"
(function (root) {
  "use strict";

  const model = root.MNP_HRLV_MODEL; // ในเทสต์ Node ตั้ง globalThis.MNP_HRLV_MODEL ก่อนโหลดไฟล์นี้
  if (!model) return;
  const esc = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  const box = (checked) => `<span class="hrlv-box" aria-hidden="true">${checked ? "☑" : "☐"}</span>`;

  // เซลล์ วัน / ช.ม. ของประเภทลาหนึ่ง (ไม่ใช่ประเภทของแถวนี้ = ว่าง)
  const unitCells = (cell) => `<td class="hrlv-num">${esc(cell?.days ?? "")}</td><td class="hrlv-num">${esc(cell?.hours ?? "")}</td>`;
  const signCell = (sign) => (sign.skipped
    ? '<td class="hrlv-sign is-skipped"><span class="hrlv-sign-name">ข้าม</span></td>'
    : `<td class="hrlv-sign"><span class="hrlv-sign-name">${esc(sign.name)}</span>${sign.at ? `<span class="hrlv-sign-time">${esc(sign.at)}</span>` : ""}</td>`);

  function rowHtml(row, columns, withDocNo) {
    return `<tr>
      <td class="hrlv-date">${esc(row.writtenOn)}</td>
      <td class="hrlv-period">${esc(row.period)}</td>
      ${columns.map((column) => unitCells(column.id === row.typeId ? row.cell : null)).join("")}
      <td class="hrlv-reason">${esc(row.reason)}</td>
      ${withDocNo ? `<td class="hrlv-docno">${esc(row.docNo)}</td>` : ""}
      ${signCell(row.signs.employee)}${signCell(row.signs.dept)}${signCell(row.signs.hr)}${signCell(row.signs.final)}
    </tr>`;
  }
  function blankRow(columns, withDocNo) {
    const empty = '<td class="hrlv-blank"></td>';
    return `<tr class="hrlv-blank-row">${empty}${empty}${columns.map(() => `${empty}${empty}`).join("")}${empty}${withDocNo ? empty : ""}${empty}${empty}${empty}${empty}</tr>`;
  }
  function totalsRow(label, totals, columns, withDocNo) {
    const tail = 1 + (withDocNo ? 1 : 0) + 4; // เหตุผล + (เอกสารเลขที่) + ลายเซ็น 4 ช่อง
    return `<tr class="hrlv-total-row"><th scope="row" colspan="2">${esc(label)}</th>${columns.map((column) => unitCells(totals[column.id])).join("")}<td colspan="${tail}"></td></tr>`;
  }

  // ความกว้างคอลัมน์กำหนดด้วย colgroup (ตารางแบบ table-layout: fixed อ่านความกว้างจากแถวแรกของหัวตาราง ซึ่งมีเซลล์รวมคอลัมน์ จึงต้องบอกแยกทุกคอลัมน์) · เหตุผลรับส่วนที่เหลือ
  const colgroup = (columns, withDocNo) => `<colgroup><col class="hrlv-col-date"><col class="hrlv-col-period">${columns.map(() => '<col class="hrlv-col-num"><col class="hrlv-col-num">').join("")}<col class="hrlv-col-reason">${withDocNo ? '<col class="hrlv-col-docno">' : ""}<col class="hrlv-col-sign"><col class="hrlv-col-sign"><col class="hrlv-col-sign"><col class="hrlv-col-sign"></colgroup>`;

  // แผ่นเดียวของฟอร์ม · sheets = model.ledgerSheets(...) · employmentType = ประเภทพนักงาน (ติ๊กช่อง รายเดือน/รายวัน)
  function sheetHtml({ sheets, sheet, head, balanceText, employmentType, isTest }) {
    const { columns, group, doc } = sheets;
    const withDocNo = group === "minus";
    const last = sheet.no === sheets.sheetCount;
    const typeHead = columns.map((column) => `<th colspan="2" class="hrlv-type-head">${esc(column.name)}</th>`).join("");
    const unitHead = columns.map(() => '<th class="hrlv-num">วัน</th><th class="hrlv-num">ช.ม.</th>').join("");
    const body = `${sheet.rows.map((row) => rowHtml(row, columns, withDocNo)).join("")}${Array.from({ length: sheet.blanks }, () => blankRow(columns, withDocNo)).join("")}`;
    const yearRow = last && sheets.yearTotals ? totalsRow("รวมทั้งปี (ทุกแผ่น)", sheets.yearTotals, columns, withDocNo) : "";
    return `<article class="hrlv-sheet${isTest ? " is-test" : ""}" aria-label="${esc(doc.title)} แผ่นที่ ${sheet.no}">
      ${isTest ? '<div class="hrlv-watermark" aria-hidden="true">ทดสอบ</div>' : ""}
      <header class="hrlv-sheet-title">
        <img class="hrlv-sheet-logo" src="./icons/icon-192.png" alt="">
        <div class="hrlv-sheet-heading"><div class="hrlv-company">${esc(head.company)}</div><h1>${esc(model.ledgerTitle(group, employmentType))}</h1></div>
        <div class="hrlv-docbox"><span>รหัสฟอร์ม</span><strong>${esc(head.formCode)}</strong></div>
      </header>
      ${isTest ? '<p class="hrlv-test-note">ใบทดสอบ — ไม่ใช่เอกสารจริง</p>' : ""}
      <table class="hrlv-info"><tbody>
        <tr><th scope="row">ชื่อ-นามสกุล</th><td>${esc(head.employeeName)}</td><td class="hrlv-type-check">${box(employmentType === "monthly")} รายเดือน &nbsp; ${box(employmentType === "daily")} รายวัน</td><th scope="row">วันที่เข้างาน</th><td>${esc(head.startDate)}</td></tr>
        <tr><th scope="row">แผนก</th><td>${esc(head.department)}</td><th scope="row">รหัสพนักงาน</th><td>${esc(head.employeeNo)}</td><td class="hrlv-yearbox"><span>ปี</span> <strong>${esc(head.year)}</strong> &nbsp; <span>แผ่นที่</span> <strong>${sheet.no}/${sheets.sheetCount}</strong></td></tr>
        ${balanceText ? `<tr><th scope="row">สิทธิการลา</th><td colspan="4">${esc(balanceText)}</td></tr>` : ""}
      </tbody></table>
      <table class="hrlv-table">
        ${colgroup(columns, withDocNo)}
        <thead>
          <tr><th rowspan="2" class="hrlv-date">วันที่เขียนใบลา</th><th rowspan="2" class="hrlv-period">วันที่ลา</th>${typeHead}<th rowspan="2" class="hrlv-reason">เหตุผล</th>${withDocNo ? '<th rowspan="2" class="hrlv-docno">เอกสารเลขที่</th>' : ""}<th colspan="4" class="hrlv-signs-head">ลายเซ็น</th></tr>
          <tr>${unitHead}<th class="hrlv-sign">พนักงานผู้ลา</th><th class="hrlv-sign">หัวหน้า / ผู้จัดการแผนก</th><th class="hrlv-sign">ทรัพยากรบุคคล</th><th class="hrlv-sign">${esc(model.finalApproverLabel(employmentType))}</th></tr>
        </thead>
        <tbody>${body}${totalsRow("รวมวันหยุดที่ใช้ไป", sheet.totals, columns, withDocNo)}${yearRow}</tbody>
      </table>
      <ol class="hrlv-notes">${model.LEDGER_NOTES.map((note) => `<li>${esc(note)}</li>`).join("")}</ol>
      <p class="hrlv-sheet-note">ลงนามอิเล็กทรอนิกส์ผ่านระบบ (ชื่อและวันเวลาตามที่กดในระบบ) · ${esc(sheets.doc.note)} · เฉพาะใบที่อนุมัติครบแล้ว</p>
    </article>`;
  }

  // ทุกแผ่นของใบพิมพ์หนึ่งแบบ (group = plus | minus) · ledger = app_hrlv_ledger · types = app_hrlv_list_leave_types
  function sheetsHtml({ ledger, types, group, isTest = false }) {
    const sheets = model.ledgerSheets(ledger, types, group);
    const head = model.ledgerHead(ledger);
    const employmentType = ledger?.employee?.employment_type ?? null;
    const balanceText = model.entitlementText(ledger?.balance, group);
    return sheets.sheets.map((sheet) => sheetHtml({ sheets, sheet, head, balanceText, employmentType, isTest })).join("");
  }

  // หน้าพิมพ์ทั้งหน้า (ครอบด้วย .hrlv-page เหมือนหน้าอื่น) · backHref = กลับไปทะเบียน
  function printPage({ ledger, types, group, isTest = false, backHref = model.leaveUrl("mine"), pageWrap = (inner) => inner }) {
    return pageWrap(`<div class="hrlv-print-toolbar no-print">
        <a class="btn secondary" href="${esc(backHref)}">‹ กลับ</a>
        <button type="button" class="btn is-primary" id="hrlv-print-button">พิมพ์ (A4 แนวนอน)</button>
      </div>
      ${sheetsHtml({ ledger, types, group, isTest })}`);
  }

  const api = { sheetsHtml, sheetHtml, printPage, rowHtml, blankRow, totalsRow };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MNP_HRLV_PRINT = Object.freeze(api);
})(typeof window !== "undefined" ? window : globalThis);
