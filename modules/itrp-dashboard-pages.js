// ใบแจ้งซ่อม — HTML ของแท็บ "แดชบอร์ด" (สตริงล้วน ไม่มี DOM/Supabase · เทสต์ที่ scripts/tests/itrp-dashboard.test.mjs)
// ข้อมูลมาจาก app_itrp_dashboard (สัญญา docs/office-dashboards-contract.md) · ตัวช่วยกราฟ/ตัวกรองช่วงเวลา/การ์ดตัวเลขอยู่ที่ modules/office-dashboard.js (ใช้ร่วมกับใบสั่งงาน IT)
// การเรียก RPC ผูกฟอร์มค้นหาเครื่อง และรายการแนะนำรหัสเครื่องอยู่ที่ modules/module-itrp.js · ไฟล์นี้โหลดหลัง office-dashboard.js และ itrp-model.js
(function (root) {
  "use strict";

  const OD = root.MNP_OFFICE_DASHBOARD;
  const model = root.MNP_ITRP_MODEL;
  const esc = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  const num = (value) => Number(value) || 0;
  const labelOf = (list, value) => list.find((item) => item.value === value)?.label ?? String(value ?? "");
  // สถานะของอุปกรณ์ในทะเบียนอุปกรณ์ IT (itas) ที่ฐานข้อมูลคืนมา
  const ITAS_STATUS = Object.freeze({ in_use: "ใช้งาน", spare: "สำรอง", broken: "ชำรุด", retired: "ยกเลิกการใช้งาน" });

  /* ---------- ตัวกรองเครื่อง ---------- */
  // ช่องพิมพ์รหัสเครื่อง (datalist เติมทีหลังโดย module-itrp.js ถ้าอ่านรายการแนะนำได้ · อ่านไม่ได้ = พิมพ์รหัสเองได้เหมือนเดิม)
  function deviceBar({ deviceCode, clearHref }) {
    return `<section class="card od-card od-device-bar" aria-label="กรองตามเครื่อง">
        <form class="od-toolbar" id="od-device-form" novalidate>
          <div class="field" data-field="device"><label for="od-device-code">ดูเฉพาะเครื่อง (รหัสเครื่อง)</label><input class="input" id="od-device-code" name="device" list="od-device-list" maxlength="${model.MAX_DEVICE_CODE}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="เช่น COM05 · เว้นว่าง = ทุกเครื่อง" value="${esc(deviceCode)}"><datalist id="od-device-list"></datalist></div>
          <button type="submit" class="btn is-primary">ดูเครื่องนี้</button>
          ${deviceCode ? `<a class="btn secondary" id="od-device-clear" href="${esc(clearHref)}">ดูทุกเครื่อง</a>` : ""}
        </form>
        <p class="od-device-message form-message error" id="od-device-message" role="alert" hidden></p>
      </section>`;
  }

  // ข้อมูลเครื่องที่กรองอยู่ (จากทะเบียนอุปกรณ์ IT และทะเบียนเครื่องอย่างย่อ) + ตัวเลขตลอดอายุ + ปุ่มไปประวัติการซ่อม (เฉพาะผู้ที่เห็นแท็บประวัติ)
  function deviceCard(data, { historyHref = "" } = {}) {
    const device = data?.device;
    if (!device) return "";
    const itas = device.itas;
    const register = device.register;
    const facts = [];
    const add = (label, value) => { if (value !== null && value !== undefined && String(value).trim() !== "") facts.push(`<div class="definition"><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`); };
    if (itas) {
      add("ชนิด", itas.type_name);
      add("ชื่อ", itas.name);
      add("ยี่ห้อ / รุ่น", [itas.vendor, itas.model].filter(Boolean).join(" "));
      add("วันที่ซื้อ", itas.purchase_date ? OD.formatDate(itas.purchase_date) : "");
      add("ราคา", itas.price === null || itas.price === undefined ? "" : OD.formatBaht(itas.price));
      add("สถานะ (ทะเบียนอุปกรณ์ IT)", itas.status ? labelOf(Object.entries(ITAS_STATUS).map(([value, label]) => ({ value, label })), itas.status) : "");
      add("สถานที่", itas.place);
    }
    if (register) {
      add("ประเภท (ทะเบียนเครื่อง)", register.kind ? model.deviceKindLabel(register.kind) : "");
      add("ผู้ใช้", register.user_name);
      add("แผนก / ส่วนงาน", register.division);
      add("Processor", register.cpu_name);
      add("เริ่มใช้วันที่", register.started_on ? OD.formatDate(register.started_on) : "");
      add("สถานะ (ทะเบียนเครื่อง)", register.status ? model.deviceStatusLabel(register.status) : "");
    }
    const lifetime = data?.lifetime;
    const lifeCards = lifetime
      ? OD.statCards([
        { label: "ซ่อมตลอดอายุเครื่อง", value: `${OD.formatCount(lifetime.repairs)} ครั้ง`, note: "นับทั้งหมด ไม่ขึ้นกับช่วงเวลาที่เลือก" },
        { label: "ต้นทุนซ่อมตลอดอายุ", value: OD.formatBaht(lifetime.cost) },
        { label: "ซ่อมครั้งแรก / ล่าสุด", value: lifetime.first_done_on ? `${OD.formatDate(lifetime.first_done_on)} – ${OD.formatDate(lifetime.last_done_on)}` : "—" },
      ])
      : "";
    const body = facts.length
      ? `<dl class="definition-grid od-device-facts">${facts.join("")}</dl>`
      : '<p class="muted">ไม่พบเครื่องนี้ในทะเบียนอุปกรณ์ IT หรือทะเบียนเครื่องอย่างย่อ · ยังดูตัวเลขจากใบแจ้งซ่อมและประวัติของรหัสนี้ได้</p>';
    const button = historyHref ? `<p><a class="btn secondary" id="od-device-history" href="${esc(historyHref)}">ดูประวัติการซ่อมเครื่องนี้</a></p>` : "";
    return OD.card({ title: `เครื่อง ${device.code}`, hint: "ข้อมูลจากทะเบียน (ไม่แสดงรหัสผ่านหรือข้อมูลลับใด ๆ)", body: `${lifeCards}${body}${button}`, id: "od-device-card" });
  }

  /* ---------- ตัวเลขและกราฟ ---------- */
  function summaryCards(data) {
    const requests = data?.requests ?? {};
    const repairs = data?.repairs ?? {};
    const cost = data?.cost ?? {};
    return OD.statCards([
      { label: "ครั้งซ่อม", value: OD.formatCount(repairs.count), note: `จากใบ ${OD.formatCount(repairs.from_requests)} · จากประวัติ ${OD.formatCount(repairs.from_history)}` },
      { label: "ใบแจ้งซ่อม", value: OD.formatCount(requests.created), note: `ค้างอยู่ ${OD.formatCount(requests.open)} · ด่วน ${OD.formatCount(requests.urgent)}` },
      { label: "ต้นทุนรวม", value: OD.formatBaht(cost.total), note: cost.avg_per_repair === null || cost.avg_per_repair === undefined ? "" : `เฉลี่ย ${OD.formatBaht(cost.avg_per_repair)} ต่อครั้ง`, tone: "warn" },
      { label: "ค่าอะไหล่", value: OD.formatBaht(cost.parts), note: "จากบันทึกการซ่อมของใบ" },
      { label: "ค่าบริการ", value: OD.formatBaht(cost.service), note: "ซ่อมภายนอก/ค่าบริการ" },
    ]);
  }

  function costCard(data, range, width) {
    const series = Array.isArray(data?.series) ? data.series : [];
    const cost = data?.cost ?? {};
    const anyCost = series.some((item) => num(item.cost_total) > 0);
    const points = OD.seriesPoints(series, range.bucket, ["cost_parts", "cost_service", "cost_history"]);
    const body = anyCost
      ? OD.stackedBarChart({
        width,
        points,
        series: [{ key: "cost_parts", label: "ค่าอะไหล่" }, { key: "cost_service", label: "ค่าบริการ" }, { key: "cost_history", label: "จากประวัติ" }],
        label: `ต้นทุนการซ่อมตามช่วงเวลา (${OD.BUCKET_NAMES[range.bucket]})`,
      }) + OD.dataTable({
        summary: "ดูตัวเลขของกราฟเป็นตาราง",
        columns: [{ label: "ช่วง" }, { label: "ค่าอะไหล่", align: "right" }, { label: "ค่าบริการ", align: "right" }, { label: "จากประวัติ", align: "right" }, { label: "รวม", align: "right" }],
        rows: series.map((item, index) => [points[index].title, OD.formatBaht(item.cost_parts), OD.formatBaht(item.cost_service), OD.formatBaht(item.cost_history), OD.formatBaht(item.cost_total)]),
      })
      : OD.emptyNote("ไม่มีค่าใช้จ่ายในช่วงนี้");
    const hint = `${OD.BUCKET_NAMES[range.bucket]} · นับตามวันที่ส่งงาน (ใบ) หรือวันที่ซ่อมเสร็จ (ประวัติ) · "จากประวัติ" ${OD.formatBaht(cost.history)} คือค่าใช้จ่ายที่ลงไว้ในประวัติย้อนหลัง/นำเข้า`;
    return OD.card({ title: "ต้นทุนการซ่อม", hint, body });
  }

  function trendCard(data, range, width) {
    const series = Array.isArray(data?.series) ? data.series : [];
    const points = OD.seriesPoints(series, range.bucket, ["requests_created", "repairs"]);
    const any = series.some((item) => num(item.requests_created) + num(item.repairs) > 0);
    const body = any
      ? OD.lineChart({ width, points, series: [{ key: "requests_created", label: "ใบแจ้งซ่อม" }, { key: "repairs", label: "ครั้งซ่อม" }], label: `จำนวนใบแจ้งซ่อมและครั้งซ่อมตามช่วงเวลา (${OD.BUCKET_NAMES[range.bucket]})` })
        + OD.dataTable({
          summary: "ดูตัวเลขของกราฟเป็นตาราง",
          columns: [{ label: "ช่วง" }, { label: "ใบแจ้งซ่อม", align: "right" }, { label: "ครั้งซ่อม", align: "right" }],
          rows: points.map((point) => [point.title, OD.formatCount(point.values.requests_created), OD.formatCount(point.values.repairs)]),
        })
      : OD.emptyNote();
    return OD.card({ title: "แนวโน้มการแจ้งซ่อม", hint: `${OD.BUCKET_NAMES[range.bucket]} · "ครั้งซ่อม" = ใบที่ IT ส่งงานครั้งแรก + ประวัติย้อนหลัง/นำเข้า`, body });
  }

  // แยกตามประเภทคำขอ / สาเหตุ / วิธีซ่อม / แผนก (ค่าศูนย์ไม่แสดง ยกเว้นทั้งหมดเป็นศูนย์ = ข้อความว่าง)
  function pairRows(map, list, countOnly = true) {
    return list.map((item) => ({ label: item.label, value: num(map?.[item.value]), text: `${OD.formatCount(map?.[item.value])} ${countOnly ? "ใบ" : "ครั้ง"}` })).filter((row) => row.value > 0);
  }
  function breakdownCards(data) {
    const requests = data?.requests ?? {};
    const repairs = data?.repairs ?? {};
    const kindRows = pairRows(requests.by_kind, model.REQUEST_KINDS);
    const targetRows = pairRows(requests.by_target, model.REPAIR_TARGETS);
    const causeRows = pairRows(repairs.by_cause_kind, model.CAUSE_KINDS, false);
    const methodRows = pairRows(repairs.by_repair_method, model.REPAIR_METHODS, false);
    const deptRows = (Array.isArray(requests.by_department) ? requests.by_department : []).map((row) => ({
      label: row.name_th || row.code || "-", sub: row.code ? `(${row.code})` : "", value: num(row.count), text: `${OD.formatCount(row.count)} ใบ`,
    }));
    const ranked = (rows, label) => OD.rankedBars({ rows, label });
    return `<div class="od-grid-2">
      ${OD.card({ title: "แยกตามประเภทคำขอ", hint: "ใบที่สร้างในช่วงนี้", body: ranked(kindRows, "จำนวนใบตามประเภทคำขอ") })}
      ${OD.card({ title: "แยกตามอุปกรณ์ที่แจ้ง", hint: "ใบที่สร้างในช่วงนี้", body: ranked(targetRows, "จำนวนใบตามอุปกรณ์ที่แจ้ง") })}
      ${OD.card({ title: "แยกตามสาเหตุ", hint: "เฉพาะครั้งซ่อมจากใบแจ้งซ่อม (ประวัติเก่าไม่มีสาเหตุ)", body: ranked(causeRows, "จำนวนครั้งซ่อมตามสาเหตุ") })}
      ${OD.card({ title: "แยกตามวิธีซ่อม", hint: "เฉพาะครั้งซ่อมจากใบแจ้งซ่อม", body: ranked(methodRows, "จำนวนครั้งซ่อมตามวิธีซ่อม") })}
    </div>
    ${OD.card({ title: "แยกตามแผนกผู้แจ้ง", hint: "ใบที่สร้างในช่วงนี้", body: ranked(deptRows, "จำนวนใบตามแผนก") })}`;
  }

  // เวลาซ่อมเฉลี่ย/มัธยฐาน (ตัวจัดรูปแบบเดิมของโมดูล: 1 วัน = 8 ชม.) เฉพาะครั้งซ่อมจากใบ
  function durationCard(data) {
    const repairs = data?.repairs ?? {};
    const fromRequests = num(repairs.from_requests);
    const show = (minutes) => (minutes === null || minutes === undefined ? "—" : model.formatWorkMinutes(Math.round(num(minutes))) || "—");
    const body = fromRequests > 0
      ? OD.statCards([
        { label: "เวลาทำงานเฉลี่ยต่อใบ", value: show(repairs.avg_work_minutes), note: `จาก ${OD.formatCount(fromRequests)} ใบที่ส่งงานในช่วงนี้` },
        { label: "เวลาทำงานมัธยฐาน", value: show(repairs.median_work_minutes), note: "ค่ากลาง" },
      ]) + '<p class="muted small">เวลาทำงานสุทธิ = เฉพาะเวลาทำการ (จ.–ส. วันละ 8 ชม. หักพักเที่ยง วันหยุดบริษัท และช่วงที่รอผู้แจ้งตอบ)</p>'
      : OD.emptyNote("ยังไม่มีใบแจ้งซ่อมที่ส่งงานในช่วงนี้");
    return OD.card({ title: "ระยะเวลาซ่อม", hint: "เฉพาะครั้งซ่อมจากใบแจ้งซ่อม", body });
  }

  // 10 เครื่องที่ซ่อมบ่อยที่สุด · กดรหัสเพื่อกรองดูเครื่องนั้น (hrefFor(code) = ลิงก์แดชบอร์ดของเครื่องนั้นพร้อมช่วงเวลาเดิม)
  function topDevicesCard(data, { hrefFor, showHint = true }) {
    const rows = Array.isArray(data?.top_devices) ? data.top_devices : [];
    if (!rows.length) return OD.card({ title: "เครื่องที่ซ่อมบ่อยที่สุด", hint: showHint ? "10 อันดับแรก" : "", body: OD.emptyNote() });
    const body = rows.map((row, index) => {
      const what = [row.type_name, row.name, row.model].filter(Boolean).join(" · ");
      return `<tr><th scope="row">${index + 1}</th>
        <td data-label="รหัสเครื่อง"><a href="${esc(hrefFor(row.device_code))}">${esc(row.device_code)}</a></td>
        <td data-label="ชนิด / ชื่อ">${esc(what) || "—"}</td>
        <td data-label="ครั้งซ่อม" class="od-num">${esc(OD.formatCount(row.repairs))}</td>
        <td data-label="ต้นทุน" class="od-num">${esc(OD.formatBaht(row.cost))}</td></tr>`;
    }).join("");
    const table = `<div class="table-wrap"><table class="od-table od-top-table" aria-label="เครื่องที่ซ่อมบ่อยที่สุด"><thead><tr><th scope="col">#</th><th scope="col">รหัสเครื่อง</th><th scope="col">ชนิด / ชื่อ</th><th scope="col" class="od-num">ครั้งซ่อม</th><th scope="col" class="od-num">ต้นทุน</th></tr></thead><tbody>${body}</tbody></table></div>`;
    return OD.card({ title: "เครื่องที่ซ่อมบ่อยที่สุด", hint: "10 อันดับแรก เรียงตามครั้งซ่อม แล้วตามต้นทุน · ใบที่ซ่อมหลายเครื่องแบ่งต้นทุนเท่ากันต่อเครื่อง · กดรหัสเพื่อดูเฉพาะเครื่องนั้น", body: table });
  }

  // ทั้งหน้า · data = ผลของ app_itrp_dashboard · error = ข้อความเมื่อโหลดไม่สำเร็จ (แทนเนื้อหา แถบตัวกรองยังอยู่)
  // hrefOf(query) = ลิงก์ของแท็บนี้พร้อมคีย์ช่วงเวลา (ฟังก์ชันนี้เติมคีย์ device เองเมื่อกรองเครื่อง) · historyHref(code) = ลิงก์ประวัติการซ่อม (null/ไม่ส่ง = ผู้ใช้นี้ไม่เห็นแท็บประวัติ ไม่แสดงปุ่ม)
  function dashboardPage({ data = null, error = "", range, today, hrefOf, width, deviceCode = "", historyHref = null }) {
    const withDevice = (query, code = deviceCode) => hrefOf(code ? { ...query, device: code } : query);
    const filter = OD.filterBar({ range, today, hrefOf: (query) => withDevice(query) });
    const deviceBar_ = deviceBar({ deviceCode, clearHref: hrefOf(OD.rangeQuery(range, today)) });
    if (error) {
      return `${filter}${deviceBar_}<section class="card od-card"><div class="form-message error" role="alert">${esc(error)}</div><button class="btn secondary" type="button" id="itrp-retry">ลองอีกครั้ง</button></section>`;
    }
    const testNote = data?.range?.is_test ? '<p class="form-message warning" role="status">โหมดทดสอบ: ตัวเลขนี้นับเฉพาะข้อมูลทดสอบ ไม่ปนข้อมูลจริง</p>' : "";
    const undated = num(data?.repairs?.history_undated);
    const undatedNote = undated > 0 ? `<p class="muted small od-footnote">มีรายการประวัติ ${OD.formatCount(undated)} รายการที่ไม่มีวันที่แจ้งหรือวันที่ซ่อมเสร็จ จึงไม่ถูกนับในช่วงเวลาใดเลย (ตัวเลขด้านบนไม่รวมรายการเหล่านี้)</p>` : "";
    const queryNow = OD.rangeQuery(range, today);
    const card = deviceCode ? deviceCard(data, { historyHref: historyHref ? historyHref(deviceCode) : "" }) : "";
    return `${filter}${deviceBar_}${testNote}${card}${summaryCards(data)}${costCard(data, range, width)}${trendCard(data, range, width)}${breakdownCards(data)}${durationCard(data)}
      ${deviceCode ? "" : topDevicesCard(data, { hrefFor: (code) => withDevice(queryNow, code) })}
      ${undatedNote}
      <p class="muted small od-footnote">วันที่และเวลานับตามเขตเวลาไทย · "ใบแจ้งซ่อม" นับใบที่สร้างในช่วงที่เลือก ส่วน "ครั้งซ่อม" และต้นทุนนับตามวันที่ส่งงาน (ใบ) หรือวันที่ซ่อมเสร็จ (ประวัติ) ไม่นับซ้ำกัน</p>`;
  }

  const api = { deviceBar, deviceCard, summaryCards, costCard, trendCard, breakdownCards, durationCard, topDevicesCard, dashboardPage };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MNP_ITRP_DASHBOARD_PAGES = Object.freeze(api);
})(typeof window !== "undefined" ? window : globalThis);
