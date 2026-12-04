// ใบแจ้งซ่อม — HTML ของแท็บ "แดชบอร์ด" (สตริงล้วน ไม่มี DOM/Supabase · เทสต์ที่ scripts/tests/itrp-dashboard.test.mjs)
// ข้อมูลมาจาก app_itrp_dashboard (สัญญา docs/office-dashboards-contract.md) · ตัวช่วยกราฟ/ตัวกรองช่วงเวลา/การ์ดอยู่ที่ modules/office-dashboard.js (ใช้ร่วมกับใบสั่งงาน IT)
// การเรียก RPC ผูกฟอร์มค้นหาเครื่อง/กราฟ และรายการแนะนำรหัสเครื่องอยู่ที่ modules/module-itrp.js · ไฟล์นี้โหลดหลัง office-dashboard.js และ itrp-model.js
// หน้าตา (itrp 2.15): การ์ดภาพรวม (ต้นทุนรวม/ครั้งซ่อม + กราฟเส้นโค้ง + ตัวเลขย่อย 4 ช่อง) · โดนัทแยกสาเหตุ · การ์ดไล่สี 4 ใบ · ไทม์ไลน์แผนก · ตาราง 10 เครื่องที่ซ่อมบ่อย · รายละเอียดเพิ่มเติม (แท่งอันดับ)
// ใช้เฉพาะข้อมูลที่ app_itrp_dashboard คืนมา (ไม่มีข้อมูลกิจกรรมล่าสุดจึงไม่แสดง)
(function (root) {
  "use strict";

  const OD = root.MNP_OFFICE_DASHBOARD;
  const model = root.MNP_ITRP_MODEL;
  const esc = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  const num = (value) => Number(value) || 0;
  const labelOf = (list, value) => list.find((item) => item.value === value)?.label ?? String(value ?? "");
  const MAX_DEPARTMENTS = 8; // ไทม์ไลน์แสดงแผนกมากสุดกี่แถว (ที่เหลือดูได้ในตารางสำรองใต้การ์ด)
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
  const seriesOf = (data, key) => (Array.isArray(data?.series) ? data.series : []).map((item) => num(item[key]));
  const showTime = (minutes) => (minutes === null || minutes === undefined ? "—" : model.formatWorkMinutes(Math.round(num(minutes))) || "—");

  // แยกตามประเภทคำขอ / อุปกรณ์ที่แจ้ง / สาเหตุ / วิธีซ่อม (ค่าศูนย์ไม่แสดง ยกเว้นทั้งหมดเป็นศูนย์ = ข้อความว่าง)
  function pairRows(map, list, countOnly = true) {
    return list.map((item) => ({ label: item.label, value: num(map?.[item.value]), text: `${OD.formatCount(map?.[item.value])} ${countOnly ? "ใบ" : "ครั้ง"}` })).filter((row) => row.value > 0);
  }

  // การ์ดภาพรวม: ต้นทุนรวม + ครั้งซ่อม · กราฟ "ค่าอะไหล่ เทียบ ค่าบริการ" (มีเส้นที่สามเมื่อมีค่าใช้จ่ายจากประวัติ) · ตัวเลขย่อย ค่าอะไหล่ / ค่าบริการ / ประวัติเดิม / เวลาซ่อมเฉลี่ย
  function overviewCard(data, range, width, filter) {
    const repairs = data?.repairs ?? {};
    const cost = data?.cost ?? {};
    const series = Array.isArray(data?.series) ? data.series : [];
    const anyCost = series.some((item) => num(item.cost_total) > 0);
    const hasHistoryCost = series.some((item) => num(item.cost_history) > 0);
    const points = OD.seriesPoints(series, range.bucket, ["cost_parts", "cost_service", "cost_history"]);
    const lines = [{ key: "cost_parts", label: "ค่าอะไหล่" }, { key: "cost_service", label: "ค่าบริการ" }, ...(hasHistoryCost ? [{ key: "cost_history", label: "จากประวัติ" }] : [])];
    const chart = anyCost
      ? OD.curveChart({ width, points, series: lines, integer: false, formatY: OD.formatBahtAxis, label: `ต้นทุนการซ่อมตามช่วงเวลา (${OD.BUCKET_NAMES[range.bucket]})` })
        + OD.dataTable({
          summary: "ดูตัวเลขของกราฟเป็นตาราง",
          columns: [{ label: "ช่วง" }, { label: "ค่าอะไหล่", align: "right" }, { label: "ค่าบริการ", align: "right" }, { label: "จากประวัติ", align: "right" }, { label: "รวม", align: "right" }],
          rows: series.map((item, index) => [points[index].title, OD.formatBaht(item.cost_parts), OD.formatBaht(item.cost_service), OD.formatBaht(item.cost_history), OD.formatBaht(item.cost_total)]),
        })
      : OD.emptyNote("ไม่มีค่าใช้จ่ายในช่วงนี้");
    // ตารางสำรอง (พับไว้): จำนวนใบแจ้งซ่อมที่เข้า เทียบกับครั้งซ่อมในแต่ละช่วงเวลา
    const anyCount = series.some((item) => num(item.requests_created) + num(item.repairs) > 0);
    const countTable = anyCount
      ? OD.dataTable({
        summary: "ดูตัวเลขใบแจ้งซ่อม เทียบกับครั้งซ่อม ตามช่วงเวลา",
        columns: [{ label: "ช่วง" }, { label: "ใบแจ้งซ่อม", align: "right" }, { label: "ครั้งซ่อม", align: "right" }],
        rows: series.map((item, index) => [points[index].title, OD.formatCount(item.requests_created), OD.formatCount(item.repairs)]),
      })
      : "";
    const fromRequests = num(repairs.from_requests);
    return OD.heroCard({
      hint: `${OD.rangeLabel(range)} · ต้นทุนนับตามวันที่ส่งงาน (ใบ) หรือวันที่ซ่อมเสร็จ (ประวัติ)`,
      filter,
      figures: [
        { label: "ต้นทุนรวม", value: OD.formatBaht(cost.total), note: cost.avg_per_repair === null || cost.avg_per_repair === undefined ? "" : `เฉลี่ย ${OD.formatBaht(cost.avg_per_repair)} ต่อครั้ง` },
        { label: "ครั้งซ่อม", value: OD.formatCount(repairs.count), note: `จากใบ ${OD.formatCount(repairs.from_requests)} · จากประวัติ ${OD.formatCount(repairs.from_history)}` },
      ],
      chart: chart + countTable,
      subs: [
        { icon: "coin", tone: "sky", label: "ค่าอะไหล่", value: OD.formatBaht(cost.parts) },
        { icon: "wrench", tone: "amber", label: "ค่าบริการ", value: OD.formatBaht(cost.service) },
        { icon: "archive", tone: "purple", label: "ประวัติเดิม", value: OD.formatBaht(cost.history) },
        { icon: "timer", tone: "pink", label: "เวลาซ่อมเฉลี่ย", value: fromRequests > 0 ? showTime(repairs.avg_work_minutes) : "—" },
      ],
    });
  }

  // โดนัทแยกตามสาเหตุ (เฉพาะครั้งซ่อมจากใบ — ประวัติเก่าไม่มีสาเหตุ) · หมวดเกิน 3 รวมเป็น "อื่นๆ"
  function causeDonutCard(data) {
    const rows = pairRows(data?.repairs?.by_cause_kind, model.CAUSE_KINDS, false).map((row) => ({ label: row.label, value: row.value }));
    const body = rows.length
      ? OD.donut({ rows, centerLabel: "ระบุสาเหตุ", label: "สัดส่วนครั้งซ่อมตามสาเหตุ", unit: "ครั้ง" })
      : OD.emptyNote("ไม่มีครั้งซ่อมจากใบแจ้งซ่อมที่ระบุสาเหตุในช่วงนี้");
    return OD.panel({ title: "แยกตามสาเหตุ", hint: "เฉพาะครั้งซ่อมจากใบแจ้งซ่อม (ประวัติเก่าไม่มีสาเหตุ)", body, className: "od-donut-panel" });
  }

  // การ์ดไล่สี 4 ใบ: ใบแจ้งซ่อม / ต้นทุนเฉลี่ยต่อครั้ง / ครั้งซ่อมจากใบ / ใบที่ยังไม่จบ · กราฟจิ๋วเป็นลายแสดงแนวโน้มของช่วงนี้
  function gradientRow(data) {
    const requests = data?.requests ?? {};
    const repairs = data?.repairs ?? {};
    const cost = data?.cost ?? {};
    const hasAverage = cost.avg_per_repair !== null && cost.avg_per_repair !== undefined;
    return OD.gradientCards([
      {
        tone: "pink", icon: "doc", label: "ใบแจ้งซ่อม",
        value: OD.formatCount(requests.created), note: `ค้างอยู่ ${OD.formatCount(requests.open)} · ด่วน ${OD.formatCount(requests.urgent)}`,
        chart: { type: "bars", values: seriesOf(data, "requests_created") }, chartNote: "แนวโน้มใบแจ้งซ่อม",
      },
      {
        tone: "purple", icon: "coin", label: "ต้นทุนเฉลี่ยต่อครั้ง", textValue: true,
        value: hasAverage ? OD.formatBaht(cost.avg_per_repair) : "—", note: "ต้นทุนรวม ÷ ครั้งซ่อม",
        chart: { type: "wave", values: seriesOf(data, "cost_total") }, chartNote: "แนวโน้มต้นทุนรวม",
      },
      {
        tone: "sky", icon: "wrench", label: "ครั้งซ่อมจากใบ",
        value: OD.formatCount(repairs.from_requests), note: `ครั้งซ่อมจากประวัติ ${OD.formatCount(repairs.from_history)}`,
        chart: { type: "spark", values: seriesOf(data, "repairs_from_requests") }, chartNote: "แนวโน้มครั้งซ่อมจากใบ",
      },
      {
        tone: "amber", icon: "hourglass", label: "ใบที่ยังไม่จบ",
        value: OD.formatCount(requests.open), note: `รออนุมัติ ${OD.formatCount(requests.waiting_approval)}`,
        chart: { type: "spark", values: seriesOf(data, "requests_created") }, chartNote: "แนวโน้มใบแจ้งซ่อม",
      },
    ]);
  }

  // ไทม์ไลน์แผนกผู้แจ้ง + ตารางสำรองเมื่อมีหลายแผนก
  function departmentCard(data) {
    const all = (Array.isArray(data?.requests?.by_department) ? data.requests.by_department : []).map((row) => ({
      label: row.name_th || row.code || "-", sub: row.code ? `(${row.code})` : "", value: num(row.count), text: `${OD.formatCount(row.count)} ใบ`, icon: "users",
    }));
    const shown = all.slice(0, MAX_DEPARTMENTS);
    const more = all.length > shown.length ? `<p class="muted small">แสดง ${shown.length} จาก ${all.length} แผนก · ดูครบในตารางด้านล่าง</p>` : "";
    const table = all.length > shown.length
      ? OD.dataTable({ summary: "ดูทุกแผนกเป็นตาราง", columns: [{ label: "แผนก" }, { label: "ใบ", align: "right" }], rows: all.map((row) => [`${row.label} ${row.sub}`.trim(), OD.formatCount(row.value)]) })
      : "";
    return OD.panel({ title: "แยกตามแผนกผู้แจ้ง", hint: "ใบที่สร้างในช่วงนี้", body: OD.timelineList({ rows: shown, label: "จำนวนใบตามแผนก" }) + more + table });
  }

  // 10 เครื่องที่ซ่อมบ่อยที่สุด · กดรหัสเพื่อกรองดูเครื่องนั้น (hrefFor(code) = ลิงก์แดชบอร์ดของเครื่องนั้นพร้อมช่วงเวลาเดิม)
  // ป้ายสีจำนวนครั้ง: ตั้งแต่ 5 ครั้ง = แดง · 3–4 = เหลือง · น้อยกว่านั้น = ฟ้า
  function topDevicesCard(data, { hrefFor, showHint = true }) {
    const rows = Array.isArray(data?.top_devices) ? data.top_devices : [];
    const title = "เครื่องที่ซ่อมบ่อยที่สุด";
    if (!rows.length) return OD.panel({ title, hint: showHint ? "10 อันดับแรก" : "", body: OD.emptyNote() });
    const body = OD.statTable({
      label: title,
      columns: [{ label: "รหัสเครื่อง" }, { label: "ชนิด / ชื่อ" }, { label: "ครั้งซ่อม" }, { label: "ต้นทุน", align: "right" }],
      rows: rows.map((row) => {
        const what = [row.type_name, row.name, row.model].filter(Boolean).join(" · ");
        const count = num(row.repairs);
        const tone = count >= 5 ? "bad" : count >= 3 ? "warn" : "info";
        return [{ html: `<a href="${esc(hrefFor(row.device_code))}">${esc(row.device_code)}</a>` }, what || "—", { html: OD.pill(`${OD.formatCount(row.repairs)} ครั้ง`, tone) }, OD.formatBaht(row.cost)];
      }),
    });
    return OD.panel({ title, hint: "10 อันดับแรก เรียงตามครั้งซ่อม แล้วตามต้นทุน · ใบที่ซ่อมหลายเครื่องแบ่งต้นทุนเท่ากันต่อเครื่อง · กดรหัสเพื่อดูเฉพาะเครื่องนั้น", body });
  }

  // รายละเอียดเพิ่มเติม: ประเภทคำขอ / อุปกรณ์ที่แจ้ง / สาเหตุ (ครบทุกหมวด) / วิธีซ่อม
  function moreCards(data) {
    const requests = data?.requests ?? {};
    const repairs = data?.repairs ?? {};
    const ranked = (rows, label) => OD.rankedBars({ rows, label });
    return `<div class="od-grid-2 od-more">
      ${OD.panel({ title: "แยกตามประเภทคำขอ", hint: "ใบที่สร้างในช่วงนี้", body: ranked(pairRows(requests.by_kind, model.REQUEST_KINDS), "จำนวนใบตามประเภทคำขอ") })}
      ${OD.panel({ title: "แยกตามอุปกรณ์ที่แจ้ง", hint: "ใบที่สร้างในช่วงนี้", body: ranked(pairRows(requests.by_target, model.REPAIR_TARGETS), "จำนวนใบตามอุปกรณ์ที่แจ้ง") })}
      ${OD.panel({ title: "สาเหตุ (ทุกหมวด)", hint: "เฉพาะครั้งซ่อมจากใบแจ้งซ่อม", body: ranked(pairRows(repairs.by_cause_kind, model.CAUSE_KINDS, false), "จำนวนครั้งซ่อมตามสาเหตุ") })}
      ${OD.panel({ title: "แยกตามวิธีซ่อม", hint: "เฉพาะครั้งซ่อมจากใบแจ้งซ่อม", body: ranked(pairRows(repairs.by_repair_method, model.REPAIR_METHODS, false), "จำนวนครั้งซ่อมตามวิธีซ่อม") })}
    </div>`;
  }

  // ทั้งหน้า · data = ผลของ app_itrp_dashboard · error = ข้อความเมื่อโหลดไม่สำเร็จ (แทนเนื้อหา แถบตัวกรองยังอยู่)
  // hrefOf(query) = ลิงก์ของแท็บนี้พร้อมคีย์ช่วงเวลา (ฟังก์ชันนี้เติมคีย์ device เองเมื่อกรองเครื่อง) · historyHref(code) = ลิงก์ประวัติการซ่อม (null/ไม่ส่ง = ผู้ใช้นี้ไม่เห็นแท็บประวัติ ไม่แสดงปุ่ม)
  function dashboardPage({ data = null, error = "", range, today, hrefOf, width, deviceCode = "", historyHref = null }) {
    const withDevice = (query, code = deviceCode) => hrefOf(code ? { ...query, device: code } : query);
    const deviceBox = deviceBar({ deviceCode, clearHref: hrefOf(OD.rangeQuery(range, today)) });
    if (error) {
      const filter = OD.filterBar({ range, today, hrefOf: (query) => withDevice(query) });
      return `${filter}${deviceBox}<section class="card od-card"><div class="form-message error" role="alert">${esc(error)}</div><button class="btn secondary" type="button" id="itrp-retry">ลองอีกครั้ง</button></section>`;
    }
    const filter = OD.filterBar({ range, today, hrefOf: (query) => withDevice(query), embedded: true });
    const testNote = data?.range?.is_test ? '<p class="form-message warning" role="status">โหมดทดสอบ: ตัวเลขนี้นับเฉพาะข้อมูลทดสอบ ไม่ปนข้อมูลจริง</p>' : "";
    const undated = num(data?.repairs?.history_undated);
    const undatedNote = undated > 0 ? `<p class="muted small od-footnote">มีรายการประวัติ ${OD.formatCount(undated)} รายการที่ไม่มีวันที่แจ้งหรือวันที่ซ่อมเสร็จ จึงไม่ถูกนับในช่วงเวลาใดเลย (ตัวเลขด้านบนไม่รวมรายการเหล่านี้)</p>` : "";
    const queryNow = OD.rangeQuery(range, today);
    const card = deviceCode ? deviceCard(data, { historyHref: historyHref ? historyHref(deviceCode) : "" }) : "";
    const topDevices = deviceCode ? "" : topDevicesCard(data, { hrefFor: (code) => withDevice(queryNow, code) });
    const median = num(data?.repairs?.from_requests) > 0 ? ` · มัธยฐาน ${showTime(data?.repairs?.median_work_minutes)}` : "";
    return `${deviceBox}${testNote}${card}<div class="od-board">
      <div class="od-row od-row-top">${overviewCard(data, range, width, filter)}${causeDonutCard(data)}</div>
      ${gradientRow(data)}
      <div class="od-row od-row-bottom${deviceCode ? " is-single" : ""}">${departmentCard(data)}${topDevices}</div>
      ${moreCards(data)}
      ${undatedNote}
      <p class="muted small od-footnote">วันที่และเวลานับตามเขตเวลาไทย · "ใบแจ้งซ่อม" นับใบที่สร้างในช่วงที่เลือก ส่วน "ครั้งซ่อม" และต้นทุนนับตามวันที่ส่งงาน (ใบ) หรือวันที่ซ่อมเสร็จ (ประวัติ) ไม่นับซ้ำกัน · เวลาซ่อม = เวลาทำงานสุทธิ เฉพาะเวลาทำการ (จ.–ส. วันละ 8 ชม. หักพักเที่ยง วันหยุดบริษัท และช่วงที่รอผู้แจ้งตอบ) นับเฉพาะครั้งซ่อมจากใบ${esc(median)}</p>
    </div>`;
  }

  const api = { deviceBar, deviceCard, overviewCard, causeDonutCard, gradientRow, departmentCard, topDevicesCard, moreCards, dashboardPage };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MNP_ITRP_DASHBOARD_PAGES = Object.freeze(api);
})(typeof window !== "undefined" ? window : globalThis);
