// ใบสั่งงาน IT — HTML ของแท็บ "แดชบอร์ด" (สตริงล้วน ไม่มี DOM/Supabase · เทสต์ที่ scripts/tests/itwo-dashboard-pages.test.mjs)
// ข้อมูลมาจาก app_itwo_dashboard (สัญญา docs/office-dashboards-contract.md) · ตัวช่วยกราฟ/ตัวกรองช่วงเวลา/การ์ดตัวเลขอยู่ที่ modules/office-dashboard.js (ใช้ร่วมกับใบแจ้งซ่อม)
// การเรียก RPC และการผูกฟอร์มกำหนดเองอยู่ที่ modules/module-itwo.js · ไฟล์นี้โหลดหลัง office-dashboard.js และ itwo-model.js
(function (root) {
  "use strict";

  const OD = root.MNP_OFFICE_DASHBOARD;
  const model = root.MNP_ITWO_MODEL;
  const esc = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  const num = (value) => Number(value) || 0;

  // ลำดับประเภทตามฐานข้อมูล (ครบ 3 ประเภทเสมอ) · ประเภทเดิม system_access ยังแสดงชื่อได้ถ้ามีใบเก่า
  const typeName = (key) => model.requestTypeText(key, null) || String(key);

  // การ์ดตัวเลขบนสุด: ใบเข้า / จบงาน / กำลังทำ / รออนุมัติ / งานด่วน
  function summaryCards(data) {
    const totals = data?.totals ?? {};
    const status = totals.by_status ?? {};
    return OD.statCards([
      { label: "ใบเข้า", value: OD.formatCount(totals.created), note: "ใบที่สร้างในช่วงนี้" },
      { label: "จบงาน", value: OD.formatCount(totals.received_in_range), note: `IT ส่งงาน ${OD.formatCount(totals.delivered_in_range)} ใบ`, tone: "good" },
      { label: "กำลังทำ", value: OD.formatCount(status.in_progress), note: "ใบในช่วงนี้ที่ IT กำลังทำ" },
      { label: "รออนุมัติ", value: OD.formatCount(totals.waiting_approval), note: "รอผู้จัดการแผนก/หัวหน้า IT", tone: num(totals.waiting_approval) > 0 ? "warn" : "" },
      { label: "งานด่วน", value: OD.formatCount(totals.urgent), note: "ใบที่ผู้แจ้งติ๊กด่วน", tone: num(totals.urgent) > 0 ? "bad" : "" },
    ]);
  }

  // กราฟแนวโน้ม: ใบเข้า เทียบ ส่งงาน/จบงาน ตามช่วงเวลา
  function trendCard(data, range, width) {
    const series = Array.isArray(data?.series) ? data.series : [];
    const points = OD.seriesPoints(series, range.bucket, ["created", "delivered", "received"]);
    const any = series.some((item) => num(item.created) + num(item.delivered) + num(item.received) > 0);
    const body = any
      ? OD.lineChart({
        width,
        points,
        series: [{ key: "created", label: "ใบเข้า" }, { key: "delivered", label: "IT ส่งงาน" }, { key: "received", label: "จบงาน" }],
        label: `จำนวนใบสั่งงานตามช่วงเวลา (${OD.BUCKET_NAMES[range.bucket]})`,
      }) + OD.dataTable({
        summary: "ดูตัวเลขของกราฟเป็นตาราง",
        columns: [{ label: "ช่วง" }, { label: "ใบเข้า", align: "right" }, { label: "IT ส่งงาน", align: "right" }, { label: "จบงาน", align: "right" }],
        rows: points.map((point) => [point.title, OD.formatCount(point.values.created), OD.formatCount(point.values.delivered), OD.formatCount(point.values.received)]),
      })
      : OD.emptyNote();
    return OD.card({ title: "แนวโน้มใบสั่งงาน", hint: `${OD.BUCKET_NAMES[range.bucket]} · "ใบเข้า" นับตามวันที่แจ้ง · "ส่งงาน/จบงาน" นับตามวันที่ IT ส่งงาน / ผู้แจ้งยืนยันรับ`, body });
  }

  // แยกตามประเภทงาน (ครบทุกประเภทเสมอ) และตามแผนก (เรียงจากมากไปน้อย)
  function breakdownCards(data) {
    const typeRows = (Array.isArray(data?.by_type) ? data.by_type : []).map((row) => ({
      label: typeName(row.key),
      value: num(row.count),
      text: `${OD.formatCount(row.count)} ใบ`,
      sub: num(row.count) > 0 ? `จบแล้ว ${OD.formatCount(row.finished)}` : "",
    }));
    const deptRows = (Array.isArray(data?.by_department) ? data.by_department : []).map((row) => ({
      label: row.name_th || row.code || "-",
      sub: row.code ? `(${row.code})` : "",
      value: num(row.count),
      text: `${OD.formatCount(row.count)} ใบ`,
    }));
    const anyType = typeRows.some((row) => row.value > 0);
    return `<div class="od-grid-2">
      ${OD.card({ title: "แยกตามประเภทงาน", hint: "ใบที่สร้างในช่วงนี้", body: anyType ? OD.rankedBars({ rows: typeRows, label: "จำนวนใบตามประเภทงาน" }) : OD.emptyNote() })}
      ${OD.card({ title: "แยกตามแผนก", hint: "แผนกของผู้แจ้ง · ใบที่สร้างในช่วงนี้", body: OD.rankedBars({ rows: deptRows, label: "จำนวนใบตามแผนก" }) })}
    </div>`;
  }

  // เวลาทำงานสุทธิ (ใช้ตัวจัดรูปแบบเดิมของโมดูล: 1 วัน = 8 ชม.) และตรงเวลา/เกินกำหนด
  function performanceCard(data) {
    const perf = data?.performance ?? {};
    const withTime = num(perf.with_work_minutes);
    const timed = withTime > 0;
    const showTime = (minutes) => (minutes === null || minutes === undefined ? "—" : model.formatWorkMinutes(Math.round(num(minutes))) || "—");
    const judged = num(perf.on_time) + num(perf.late);
    const cards = OD.statCards([
      { label: "เวลาทำงานเฉลี่ย", value: timed ? showTime(perf.avg_work_minutes) : "—", note: timed ? `จาก ${OD.formatCount(withTime)} ใบ` : "ยังไม่มีใบที่ส่งงานในช่วงนี้" },
      { label: "เวลาทำงานมัธยฐาน", value: timed ? showTime(perf.median_work_minutes) : "—", note: "ค่ากลาง ไม่ถูกดึงด้วยใบที่ใช้เวลานานผิดปกติ" },
      { label: "ส่งงานตรงเวลา", value: judged > 0 ? `${OD.formatCount(perf.on_time)} ใบ` : "—", note: judged > 0 ? `${OD.formatPercent(perf.on_time, judged)} ของใบที่ส่งงาน` : "", tone: "good" },
      { label: "ส่งงานเกินกำหนด", value: judged > 0 ? `${OD.formatCount(perf.late)} ใบ` : "—", note: judged > 0 ? `${OD.formatPercent(perf.late, judged)} ของใบที่ส่งงาน` : "", tone: num(perf.late) > 0 ? "bad" : "" },
    ]);
    const note = `<p class="muted small">เวลาทำงานสุทธิ = เฉพาะเวลาทำการ (จ.–ส. วันละ 8 ชม. หักพักเที่ยง วันหยุดบริษัท และช่วงที่รอผู้แจ้งตอบ รวมทุกรอบแก้ไข) นับเฉพาะใบที่ IT ส่งงานครั้งแรกในช่วงนี้ · ตรงเวลา = ส่งงานไม่เกินวันที่ผู้แจ้งต้องการ</p>`;
    return OD.card({ title: "ผลงานของ IT", hint: "ใบที่ IT ส่งงานในช่วงนี้", body: judged > 0 || timed ? cards + note : OD.emptyNote("ยังไม่มีใบที่ IT ส่งงานในช่วงนี้") });
  }

  // รอบแก้ไขงาน และการถาม-ตอบ
  function interactionCard(data) {
    const rework = data?.rework ?? {};
    const questions = data?.questions ?? {};
    const quiet = num(rework.rounds) + num(questions.asked) + num(questions.answered) === 0;
    const body = quiet
      ? OD.emptyNote("ไม่มีการขอแก้ไขงานหรือการถาม-ตอบในช่วงนี้")
      : OD.statCards([
        { label: "รอบขอแก้ไขงาน", value: OD.formatCount(rework.rounds), note: `จาก ${OD.formatCount(rework.orders)} ใบ` },
        { label: "ถามผู้แจ้ง", value: OD.formatCount(questions.asked), note: `จาก ${OD.formatCount(questions.orders)} ใบ` },
        { label: "ผู้แจ้งตอบแล้ว", value: OD.formatCount(questions.answered), note: "ข้อความตอบกลับ" },
      ]);
    return OD.card({ title: "การแก้ไขงานและการถาม-ตอบ", hint: "นับตามวันที่เกิดเหตุการณ์ในช่วงนี้", body });
  }

  // ทั้งหน้า · data = ผลของ app_itwo_dashboard · error = ข้อความเมื่อโหลดไม่สำเร็จ (แทนเนื้อหา แถบตัวกรองยังอยู่) · hrefOf(query) = ลิงก์ของแท็บนี้พร้อมคีย์ช่วงเวลา
  function dashboardPage({ data = null, error = "", range, today, hrefOf, width }) {
    const filter = OD.filterBar({ range, today, hrefOf });
    if (error) {
      return `${filter}<section class="card od-card"><div class="form-message error" role="alert">${esc(error)}</div><button class="btn secondary" type="button" id="itwo-retry">ลองอีกครั้ง</button></section>`;
    }
    const testNote = data?.range?.is_test ? '<p class="form-message warning" role="status">โหมดทดสอบ: ตัวเลขนี้นับเฉพาะใบทดสอบ ไม่ปนใบจริง</p>' : "";
    return `${filter}${testNote}${summaryCards(data)}${trendCard(data, range, width)}${breakdownCards(data)}${performanceCard(data)}${interactionCard(data)}
      <p class="muted small od-footnote">วันที่และเวลานับตามเขตเวลาไทย · "ใบเข้า" นับใบที่สร้างในช่วงที่เลือก ส่วนผลงาน การขอแก้ไข และการถาม-ตอบนับตามวันที่เกิดขึ้นจริงในช่วงนั้น</p>`;
  }

  const api = { summaryCards, trendCard, breakdownCards, performanceCard, interactionCard, dashboardPage };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MNP_ITWO_DASHBOARD_PAGES = Object.freeze(api);
})(typeof window !== "undefined" ? window : globalThis);
