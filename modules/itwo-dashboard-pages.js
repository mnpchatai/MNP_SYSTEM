// ใบสั่งงาน IT — HTML ของแท็บ "แดชบอร์ด" (สตริงล้วน ไม่มี DOM/Supabase · เทสต์ที่ scripts/tests/itwo-dashboard.test.mjs)
// ข้อมูลมาจาก app_itwo_dashboard (สัญญา docs/office-dashboards-contract.md) · ตัวช่วยกราฟ/ตัวกรองช่วงเวลา/การ์ดอยู่ที่ modules/office-dashboard.js (ใช้ร่วมกับใบแจ้งซ่อม)
// การเรียก RPC และการผูกฟอร์มกำหนดเอง/กราฟอยู่ที่ modules/module-itwo.js · ไฟล์นี้โหลดหลัง office-dashboard.js และ itwo-model.js
// หน้าตา (itwo 1.22): การ์ดภาพรวม (ใบเข้า/จบงาน + กราฟเส้นโค้ง + ตัวเลขย่อย 4 ช่อง) · โดนัทแยกประเภทงาน · การ์ดไล่สี 4 ใบ (ผลงาน IT / การแก้ไข / การถาม-ตอบ)
// · ไทม์ไลน์แผนก · ตารางสถิติตามประเภทงาน — ใช้เฉพาะข้อมูลที่ app_itwo_dashboard คืนมา (ไม่มีข้อมูลกิจกรรมล่าสุดจึงไม่แสดง)
(function (root) {
  "use strict";

  const OD = root.MNP_OFFICE_DASHBOARD;
  const model = root.MNP_ITWO_MODEL;
  const esc = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  const num = (value) => Number(value) || 0;
  const MAX_DEPARTMENTS = 8; // ไทม์ไลน์แสดงแผนกมากสุดกี่แถว (ที่เหลือดูได้ในตารางสำรองใต้การ์ด)

  // ลำดับประเภทตามฐานข้อมูล (ครบ 3 ประเภทเสมอ) · ประเภทเดิม system_access ยังแสดงชื่อได้ถ้ามีใบเก่า
  const typeName = (key) => model.requestTypeText(key, null) || String(key);
  const seriesOf = (data, key) => (Array.isArray(data?.series) ? data.series : []).map((item) => num(item[key]));
  const showTime = (minutes) => (minutes === null || minutes === undefined ? "—" : model.formatWorkMinutes(Math.round(num(minutes))) || "—");

  // การ์ดภาพรวม: ใบเข้า + จบงาน · กราฟ "ใบเข้า เทียบ จบงาน" · ตัวเลขย่อย กำลังทำ / รออนุมัติ / งานด่วน / ส่งงานตรงเวลา
  function overviewCard(data, range, width, filter) {
    const totals = data?.totals ?? {};
    const status = totals.by_status ?? {};
    const perf = data?.performance ?? {};
    const judged = num(perf.on_time) + num(perf.late);
    const series = Array.isArray(data?.series) ? data.series : [];
    const points = OD.seriesPoints(series, range.bucket, ["created", "delivered", "received"]);
    const any = series.some((item) => num(item.created) + num(item.delivered) + num(item.received) > 0);
    const chart = any
      ? OD.curveChart({
        width,
        points,
        series: [{ key: "created", label: "ใบเข้า" }, { key: "received", label: "จบงาน" }],
        label: `จำนวนใบสั่งงานตามช่วงเวลา (${OD.BUCKET_NAMES[range.bucket]})`,
      }) + OD.dataTable({
        summary: "ดูตัวเลขของกราฟเป็นตาราง",
        columns: [{ label: "ช่วง" }, { label: "ใบเข้า", align: "right" }, { label: "IT ส่งงาน", align: "right" }, { label: "จบงาน", align: "right" }],
        rows: points.map((point) => [point.title, OD.formatCount(point.values.created), OD.formatCount(point.values.delivered), OD.formatCount(point.values.received)]),
      })
      : OD.emptyNote();
    return OD.heroCard({
      hint: `${OD.rangeLabel(range)} · "ใบเข้า" นับตามวันที่แจ้ง · "จบงาน" นับตามวันที่ผู้แจ้งยืนยันรับ`,
      filter,
      figures: [
        { label: "ใบเข้า", value: OD.formatCount(totals.created), note: "ใบที่สร้างในช่วงนี้" },
        { label: "จบงาน", value: OD.formatCount(totals.received_in_range), note: `IT ส่งงาน ${OD.formatCount(totals.delivered_in_range)} ใบ` },
      ],
      chart,
      subs: [
        { icon: "clock", tone: "sky", label: "กำลังทำ", value: OD.formatCount(status.in_progress) },
        { icon: "hourglass", tone: "amber", label: "รออนุมัติ", value: OD.formatCount(totals.waiting_approval) },
        { icon: "flame", tone: "pink", label: "งานด่วน", value: OD.formatCount(totals.urgent) },
        { icon: "check", tone: "purple", label: judged > 0 ? `ส่งงานตรงเวลา (${OD.formatCount(perf.on_time)} ใบ)` : "ส่งงานตรงเวลา", value: judged > 0 ? OD.formatPercent(perf.on_time, judged) : "—" },
      ],
    });
  }

  // โดนัทแยกตามประเภทงาน (เปอร์เซ็นต์ 3 ช่อง) + ตารางสำรองเลขจริงทุกประเภท
  function typeDonutCard(data) {
    const types = (Array.isArray(data?.by_type) ? data.by_type : []).map((row) => ({ label: typeName(row.key), value: num(row.count) }));
    const total = types.reduce((sum, row) => sum + row.value, 0);
    const body = total > 0
      ? OD.donut({ rows: types, centerLabel: "ใบทั้งหมด", label: "สัดส่วนใบตามประเภทงาน", unit: "ใบ" })
      : OD.emptyNote();
    return OD.panel({ title: "แยกตามประเภทงาน", hint: "ใบที่สร้างในช่วงนี้", body, className: "od-donut-panel" });
  }

  // 1.20: ผู้แจ้งขยายเวลา (กำหนดที่ใช้ตัดสิน "เกินกำหนด" เป็นกำหนดหลังขยายแล้ว) · ไม่มีคีย์/ศูนย์ = ไม่แสดง
  function extendedNote(data) {
    const orders = num(data?.extensions?.orders);
    return orders > 0 ? ` · ผู้แจ้งขยายเวลา ${OD.formatCount(orders)} ใบ` : "";
  }

  // การ์ดไล่สี 4 ใบ: ผลงานของ IT (เวลาทำงานเฉลี่ย/เกินกำหนด) และการแก้ไขงาน/ถาม-ตอบ · กราฟจิ๋วเป็นลายแสดงแนวโน้มของช่วงนี้
  function gradientRow(data) {
    const perf = data?.performance ?? {};
    const rework = data?.rework ?? {};
    const questions = data?.questions ?? {};
    const withTime = num(perf.with_work_minutes);
    const judged = num(perf.on_time) + num(perf.late);
    return OD.gradientCards([
      {
        tone: "pink", icon: "timer", label: "เวลาทำงานเฉลี่ย", textValue: true,
        value: withTime > 0 ? showTime(perf.avg_work_minutes) : "—",
        note: withTime > 0 ? `มัธยฐาน ${showTime(perf.median_work_minutes)} · จาก ${OD.formatCount(withTime)} ใบ` : "ยังไม่มีใบที่ส่งงานในช่วงนี้",
        chart: { type: "bars", values: seriesOf(data, "delivered") }, chartNote: "แนวโน้มใบส่งงาน",
      },
      {
        tone: "purple", icon: "alert", label: "ส่งงานเกินกำหนด",
        value: judged > 0 ? `${OD.formatCount(perf.late)} ใบ` : "—",
        note: (judged > 0 ? `${OD.formatPercent(perf.late, judged)} ของใบที่ส่งงาน` : "ยังไม่มีใบที่ส่งงานในช่วงนี้") + extendedNote(data),
        chart: { type: "spark", values: seriesOf(data, "delivered") }, chartNote: "แนวโน้มใบส่งงาน",
      },
      {
        tone: "sky", icon: "edit", label: "รอบขอแก้ไขงาน",
        value: `${OD.formatCount(rework.rounds)} รอบ`,
        note: `จาก ${OD.formatCount(rework.orders)} ใบ`,
        chart: { type: "wave", values: seriesOf(data, "created") }, chartNote: "แนวโน้มใบเข้า",
      },
      {
        tone: "amber", icon: "chat", label: "ถามผู้แจ้ง",
        value: `${OD.formatCount(questions.asked)} ครั้ง`,
        note: `ผู้แจ้งตอบแล้ว ${OD.formatCount(questions.answered)} · จาก ${OD.formatCount(questions.orders)} ใบ`,
        chart: { type: "spark", values: seriesOf(data, "created") }, chartNote: "แนวโน้มใบเข้า",
      },
    ]);
  }

  // ไทม์ไลน์แผนก (เรียงมากไปน้อยตามที่ฐานข้อมูลส่งมา) + ตารางสำรองทุกแผนก
  function departmentCard(data) {
    const all = (Array.isArray(data?.by_department) ? data.by_department : []).map((row) => ({
      label: row.name_th || row.code || "-",
      sub: row.code ? `(${row.code})` : "",
      value: num(row.count),
      finished: num(row.finished),
      text: `${OD.formatCount(row.count)} ใบ`,
      icon: "users",
    }));
    const shown = all.slice(0, MAX_DEPARTMENTS);
    const more = all.length > shown.length ? `<p class="muted small">แสดง ${shown.length} จาก ${all.length} แผนก · ดูครบในตารางด้านล่าง</p>` : "";
    const table = all.length > shown.length
      ? OD.dataTable({
        summary: "ดูทุกแผนกเป็นตาราง",
        columns: [{ label: "แผนก" }, { label: "ใบ", align: "right" }, { label: "จบแล้ว", align: "right" }],
        rows: all.map((row) => [`${row.label} ${row.sub}`.trim(), OD.formatCount(row.value), OD.formatCount(row.finished)]),
      })
      : "";
    return OD.panel({ title: "แยกตามแผนก", hint: "แผนกของผู้แจ้ง · ใบที่สร้างในช่วงนี้", body: OD.timelineList({ rows: shown, label: "จำนวนใบตามแผนก" }) + more + table });
  }

  // ป้ายสีของสถานะ (สรุปสถานะของใบในช่วงนี้)
  const STATUS_TONE = Object.freeze({ received: "good", it_closed: "good", approved: "info", in_progress: "info", pending_dept: "warn", pending_it_mgr: "warn", need_info: "warn", rejected: "bad", cancelled: "muted" });

  // ตารางสถิติตามประเภทงาน (ใบ / จบแล้ว / อัตราจบ) + แถวป้ายสถานะสี
  function typeTableCard(data) {
    const rows = (Array.isArray(data?.by_type) ? data.by_type : []).map((row) => {
      const count = num(row.count);
      const rate = count > 0 ? Math.round((num(row.finished) / count) * 100) : null;
      const tone = rate === null ? "muted" : rate >= 70 ? "good" : rate >= 40 ? "warn" : "bad";
      return [typeName(row.key), OD.formatCount(count), OD.formatCount(row.finished), { html: OD.pill(rate === null ? "—" : `${rate}%`, tone) }];
    });
    const byStatus = data?.totals?.by_status ?? {};
    const pills = Object.keys(byStatus).filter((key) => num(byStatus[key]) > 0)
      .map((key) => `<li>${OD.pill(`${model.statusLabel(key)} ${OD.formatCount(byStatus[key])}`, STATUS_TONE[key] ?? "muted")}</li>`).join("");
    const body = OD.statTable({
      label: "สถิติใบสั่งงานตามประเภทงาน",
      columns: [{ label: "ประเภทงาน" }, { label: "ใบ", align: "right" }, { label: "จบแล้ว", align: "right" }, { label: "อัตราจบ" }],
      rows,
    }) + (pills ? `<h3 class="od-sub-heading">สถานะของใบในช่วงนี้</h3><ul class="od-pill-row">${pills}</ul>` : "");
    return OD.panel({ title: "สถิติตามประเภทงาน", hint: "อัตราจบ = ใบที่ผู้แจ้งยืนยันรับแล้ว ÷ ใบทั้งหมดของประเภทนั้น", body });
  }

  // ทั้งหน้า · data = ผลของ app_itwo_dashboard · error = ข้อความเมื่อโหลดไม่สำเร็จ (แทนเนื้อหา แถบตัวกรองยังอยู่) · hrefOf(query) = ลิงก์ของแท็บนี้พร้อมคีย์ช่วงเวลา
  function dashboardPage({ data = null, error = "", range, today, hrefOf, width }) {
    if (error) {
      const filter = OD.filterBar({ range, today, hrefOf });
      return `${filter}<section class="card od-card"><div class="form-message error" role="alert">${esc(error)}</div><button class="btn secondary" type="button" id="itwo-retry">ลองอีกครั้ง</button></section>`;
    }
    const filter = OD.filterBar({ range, today, hrefOf, embedded: true });
    const testNote = data?.range?.is_test ? '<p class="form-message warning" role="status">โหมดทดสอบ: ตัวเลขนี้นับเฉพาะใบทดสอบ ไม่ปนใบจริง</p>' : "";
    return `<div class="od-board">${testNote}
      <div class="od-row od-row-top">${overviewCard(data, range, width, filter)}${typeDonutCard(data)}</div>
      ${gradientRow(data)}
      <div class="od-row od-row-bottom">${departmentCard(data)}${typeTableCard(data)}</div>
      <p class="muted small od-footnote">วันที่และเวลานับตามเขตเวลาไทย · "ใบเข้า" นับใบที่สร้างในช่วงที่เลือก ส่วนผลงาน การขอแก้ไข และการถาม-ตอบนับตามวันที่เกิดขึ้นจริงในช่วงนั้น · เวลาทำงานสุทธิ = เฉพาะเวลาทำการ (จ.–ส. วันละ 8 ชม. หักพักเที่ยง วันหยุดบริษัท และช่วงที่รอผู้แจ้งตอบ รวมทุกรอบแก้ไข) นับเฉพาะใบที่ IT ส่งงานครั้งแรกในช่วงนี้ · ตรงเวลา = ส่งงานไม่เกินวันที่ผู้แจ้งต้องการ</p>
    </div>`;
  }

  const api = { overviewCard, typeDonutCard, gradientRow, departmentCard, typeTableCard, dashboardPage };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MNP_ITWO_DASHBOARD_PAGES = Object.freeze(api);
})(typeof window !== "undefined" ? window : globalThis);
