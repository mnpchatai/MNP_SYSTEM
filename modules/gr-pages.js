// หน้าของโมดูลแปรรูปยาง (GR) #/gr — โหลดก่อน modules/module-gr.js (ดู index.html) · โรงงาน ขั้น 2 (20261216010000_bom_gr_module.sql) โหมดทดสอบเท่านั้น
// ชุดหน้าเดียวกันใช้กับแผนก PT / BG / PK ด้วย (โรงงาน ขั้น 7 · 20261224010000_bom_dept_steps.sql): แผนกมาจาก ctx.factory.dept (งานหรือแถวที่เปิด = แผนกของงานนั้น) · ส่วนเฉพาะ PT / BG / PK อยู่ใน modules/dept-pages.js
// เมนูข้าง: งานของฉัน (ค่าตั้งต้น · ตัวกรอง ?st=done = เสร็จแล้ว · พนักงานเห็นงานที่ได้รับมอบอยู่บนสุด) · มอบหมายงาน ?tab=assign (เฉพาะหัวหน้าของแผนกและฝ่ายวางแผน · ทุกแผนกที่มีขั้นตอน) · บันทึกผลรายวัน ?tab=log · ยางเส้นยาว ?tab=rods · ส่งให้ PK ?tab=pk · สรุปผล ?tab=summary
// · ตั้งค่าขั้นตอนและเป้า ?tab=settings (เฉพาะหัวหน้าแผนก GR และฝ่ายวางแผน) · หน้างาน ?job=<เลขงาน> (อยู่ใต้ "งานของฉัน")
// ข้อมูลและคำสั่งมาจาก store ของ BOM (grConfig grPlans grRecords grAssignments rodRequests grHandovers grWorkers · คำสั่งใน modules/bom-actions.js) · กฎกลางใน modules/bom-rules.js (gr*)
// การ์ด "รับจาก GR" ของโมดูล PK (pkCards) อยู่ที่นี่ด้วย (ข้อมูลชุดเดียวกัน) · การ์ดคำขอเบิกของ SR อยู่ใน modules/bom-hub.js (rodTasks)
// การซ่อน/แสดงปุ่มเป็นแค่ UX สิทธิ์จริงตัดสินที่ action และฐานข้อมูล · ไม่มีจำนวนเงินในรอบนี้ (คำตอบเจ้าของข้อ 4)
(function registerGrPages(root) {
  const F = root.MNP_FACTORY;
  const dialogs = (root.MNP_BOM_DIALOGS ??= {});
  // แผนกที่มีขั้นตอนรายวัน → path ของโมดูล · แผนกของหน้า = แผนกของโมดูลที่เปิดอยู่ (ไม่ระบุ = GR)
  const ROUTES = Object.freeze({ GR: "gr", PT: "pt", BG: "bg", PK: "pk" });
  const deptOf = (ctx) => (ROUTES[ctx.factory?.dept] ? ctx.factory.dept : "GR");
  const esc = (value) => root.escapeHtml(value);
  const attr = (value) => esc(value ?? "");
  const num = (value) => Number(value) || 0;
  const grUrl = (ctx, query = {}) => F.routeUrl(ROUTES[deptOf(ctx)], query);
  const jobHref = (ctx, jobId) => grUrl(ctx, { job: jobId });
  const logHref = (ctx, jobId) => grUrl(ctx, { tab: "log", j: jobId });
  const backLink = (href, text) => `<a class="request-back-link" href="${attr(href)}">${esc(text)}</a>`;
  const rowAttr = (href, extra = "") => { const names = [href ? "row-link" : "", extra].filter(Boolean).join(" "); return names ? ` class="${names}"` : ""; };
  const mainLink = (ctx, text, href, cls = "") => ctx.ui.link(text, href, [cls, "row-link-main"].filter(Boolean).join(" "));
  const dash = '<span class="muted">—</span>';
  const syncLine = () => `<span class="small muted" role="status" data-bom-sync>${esc(root.MNP_BOM?.syncText?.() ?? "")}</span>`;
  const LIVE = Object.freeze(["released", "in_progress", "completed"]);
  const ACTIVE = Object.freeze(["released", "in_progress"]);
  const READ_ONLY = '<p class="small muted">ดูอย่างเดียว บัญชีนี้ไม่มีสิทธิ์ดำเนินการ</p>';
  const uomText = (ctx, code) => ctx.rules.uomLabel(code);
  const orderOf = (ctx, id) => ctx.data.orders.find((order) => order.id === id) ?? null;
  const isActive = (ctx, job) => ACTIVE.includes(orderOf(ctx, job?.orderId)?.status);
  // วันที่ทำงาน YYYY-MM-DD → วันที่ไทย (เที่ยงวันเวลาไทย กันวันเลื่อน)
  const dayText = (ctx, day) => (day ? ctx.rules.fmtDate(Date.parse(`${day}T12:00:00+07:00`)) : "");

  // ---------- สิทธิ์ (UX เท่านั้น · ตัวช่วยเดียวกับ action) ----------
  // หัวหน้าแผนก (หรือฝ่ายวางแผน) / พนักงานแผนกที่บันทึกผลได้ · ของแผนกที่ระบุ (ค่าเริ่มต้น = แผนกของหน้า)
  const leadFor = (ctx, dept) => Boolean(ctx.helpers.canDeptLead?.(ctx.user, dept));
  const recordFor = (ctx, dept) => Boolean(ctx.helpers.canDeptRecord?.(ctx.user, dept));
  const canLead = (ctx) => leadFor(ctx, deptOf(ctx));
  const canRecord = (ctx) => recordFor(ctx, deptOf(ctx));
  // มอบหมายงาน (20270302010000 · PT / BG / PK 20270304010000): หัวหน้าของแผนกนั้น / ฝ่ายวางแผน · พนักงานลงจำนวนได้เฉพาะงาน × ขั้นที่ได้รับมอบ
  const canAssign = (ctx, dept = deptOf(ctx)) => Boolean(ctx.helpers.canDeptAssign?.(ctx.user, dept));
  const staffOnly = (ctx, dept = deptOf(ctx)) => !leadFor(ctx, dept);
  const todayOf = (ctx) => ctx.rules.grDay(ctx.now);
  const ic = (name) => root.MNP_UI_ICONS?.icon?.(name) ?? "";
  // ป้ายสถานะ: ไอคอน + ข้อความเสมอ (สีเป็นตัวช่วย)
  const tag = (tone, icon, text, title = "") => `<span class="gra-tag${tone ? ` is-${tone}` : ""}"${title ? ` title="${attr(title)}"` : ""}>${ic(icon)}<span>${esc(text)}</span></span>`;
  // ปลายทางของการส่งงาน: PK ส่งให้ WH · GR / PT / BG ส่งให้ PK
  const targetOf = (dept) => (dept === "PK" ? "WH" : "PK");

  // ---------- งานของ GR ----------
  // งานของใบที่ปล่อยผลิตแล้ว · ยังเปิด = งานที่ยังไม่เสร็จ หรือเสร็จแล้วแต่ยังมีของดีที่ยังไม่ได้ส่ง PK (ส่งได้อีก) · เสร็จแล้ว = ที่เหลือที่ปิดงานแล้ว
  // งาน PK ส่งให้ WH ได้ทั้งใบที่ปิดแล้ว (ส่วนที่ผลิตเกิน) จึงนับใบ completed ด้วย · GR / PT / BG ส่งให้ PK เฉพาะใบที่กำลังผลิต
  const canSendOrder = (ctx, job) => (job?.dept === "PK" ? LIVE : ACTIVE).includes(orderOf(ctx, job?.orderId)?.status);
  // ของดีที่ยังไม่ได้ส่งต่อ = ยอดดีของงาน − Σ ที่ส่งแล้ว (ไม่นับยกเลิก) · เพดานเดียวกับฐานข้อมูล (sendToPk / sendPkToWh)
  // ใบที่ WH รับเข้าก่อนมีการส่ง PK → WH ได้แถวส่งจาก migration 20261224010000 (ข้อ 7) แล้ว จึงไม่หักยอดรับของ WH ที่นี่
  const waitingOf = (ctx, job) => ctx.rules.deptHandoverSummary(ctx.data, job).waiting;
  function grJobs(ctx) {
    const { data } = ctx;
    const dept = deptOf(ctx);
    const all = data.jobs.filter((job) => job.dept === dept && LIVE.includes(orderOf(ctx, job.orderId)?.status));
    const unsent = (job) => canSendOrder(ctx, job) && waitingOf(ctx, job) > 0;
    const rank = (job) => (job.status === "in_progress" ? 0 : job.status === "hold" ? 2 : job.status === "done" ? 3 : 1);
    const sort = (list) => list.sort((a, b) => rank(a) - rank(b) || num(a.dueAt) - num(b.dueAt) || String(a.id).localeCompare(String(b.id)));
    return {
      all,
      open: sort(all.filter((job) => ctx.helpers.isOpenJob(data, job) || (job.status === "done" && unsent(job)))),
      done: sort(all.filter((job) => job.status === "done" && !unsent(job))),
    };
  }
  // PK: การ์ด "รับจาก GR / PT / BG" นับรวมในตัวเลขที่เมนู
  const workCount = (ctx) => grJobs(ctx).open.length + (deptOf(ctx) === "PK" ? pkCards(ctx).length : 0);
  // งานที่ผู้ใช้บันทึกผลได้ตอนนี้ (ตั้งขั้นตอนแล้ว และ grJobBlock ไม่มีเหตุห้าม)
  const recordableJobs = (ctx) => grJobs(ctx).all.filter((job) => ctx.helpers.isGrPlanned?.(ctx.data, job) && !ctx.helpers.grJobBlock?.(ctx.data, job, ctx.user));
  // ตั้งขั้นตอนได้: หัวหน้า GR / ฝ่ายวางแผน · ใบกำลังผลิต · งานยังไม่เสร็จ · ไม่เคยรายงานยอดแบบเดิม (ยกเว้นตั้งไว้แล้ว = แก้ได้)
  const canSetSteps = (ctx, job) => leadFor(ctx, job.dept) && isActive(ctx, job) && job.status !== "done"
    && (ctx.helpers.isGrPlanned?.(ctx.data, job) || !(num(job.qtyDone) > 0 || num(job.qtyReject) > 0));
  // ยางเส้นยาวของงาน: [{ code, need (rules.rodIssueNeeds ของใบ × รหัส หรือ null), open: คำขอที่ยังเปิดของงานนี้ }]
  function rodsOfJob(ctx, job) {
    const { data, rules } = ctx;
    if (job.dept !== "GR") return [];
    const order = orderOf(ctx, job.orderId);
    const needs = ACTIVE.includes(order?.status) ? rules.rodIssueNeeds(data, order.id) : [];
    const open = rules.grOpenRequests(data, { jobId: job.id });
    return rules.grRodCodesOf(order, job).map((code) => ({ code, need: needs.find((need) => need.itemCode === code) ?? null, open: open.filter((entry) => entry.request.itemCode === code) }));
  }
  const canRequestRods = (ctx, job) => job.dept === "GR" && recordFor(ctx, "GR") && isActive(ctx, job) && job.status !== "done";
  // ใบที่ฝ่ายขายยกเลิกกลางทางและรอฝ่ายวางแผนตัดสิน: ขอเบิกยางเส้นยาวไม่ได้ (ฐานข้อมูลปฏิเสธ) · แสดงเหตุผลแทนปุ่ม (ข้อความสั้นในตาราง ข้อความเต็มใน title)
  const rodsOnHold = (ctx, orderId) => Boolean(ctx.helpers.salesCancelPending?.(ctx.data.orders.find((row) => row.id === orderId)));
  const holdNote = (ctx, full) => `<span class="small muted" title="${attr(ctx.helpers.SALES_PENDING_TEXT)}">${esc(full ? ctx.helpers.SALES_PENDING_TEXT : ctx.helpers.SALES_PENDING_SHORT)}</span>`;

  // ---------- การ์ดงาน (การ์ดกลาง MNP_FACTORY.jobCard + ความคืบหน้ารายขั้น) ----------
  // ตั้งขั้นตอนแล้ว: บรรทัดยอดของการ์ดเป็นรายขั้น (ทำแล้ว/ต้องทำ) · ปุ่มหลัก "บันทึกผล" พาไปหน้าบันทึกผลรายวันพร้อมงานนี้
  // ปุ่มรอง: ขอเบิกยางเส้นยาว (ยังต้องใช้และยังไม่มีคำขอที่เปิดอยู่) · ส่งให้ PK (มีของดีที่ยังไม่ได้ส่ง) · ยังไม่ตั้งขั้นตอน = การ์ดกลางให้ปุ่ม "ตั้งขั้นตอน" เอง
  function stepList(ctx, progress) {
    const { rules } = ctx;
    const last = progress.steps.length - 1;
    return `<ul class="bom-job-parts gr-steps">${progress.steps.map((step, index) => `<li class="${step.done ? "is-done" : ""}" title="${attr(`${step.name}: เสีย ${rules.fmtQty(step.reject)} · ${rules.fmtNum(step.hours)} ชม.${index === last ? " · ขั้นสุดท้าย ยอดดีของขั้นนี้เป็นยอดของงาน" : ""}`)}"><span>${esc(step.name)}</span><span class="nowrap rf-mono">${esc(`${rules.fmtQty(step.good)}/${rules.fmtQty(step.qtyTarget)}`)}</span></li>`).join("")}</ul>`;
  }
  // พนักงานเห็นปุ่ม "บันทึกผล" เฉพาะงานที่ได้รับมอบ (ฐานข้อมูลตรวจซ้ำ) · หัวหน้า / ฝ่ายวางแผน / แผนกอื่น เห็นทุกงาน
  // ดัชนีมอบหมายสร้างครั้งเดียวต่อการวาดหน้า (ctx ใหม่ทุกครั้งที่วาด) · ผลรายวันหลักหมื่นแถวไม่ถูกสแกนซ้ำต่อการ์ด / ต่อคน
  const ixCache = new WeakMap();
  const ixOf = (ctx) => { let ix = ixCache.get(ctx); if (!ix) { ix = ctx.rules.grAssignmentIndex(ctx.data); ixCache.set(ctx, ix); } return ix; };
  const mayLog = (ctx, job) => !staffOnly(ctx, job.dept) || ixOf(ctx).openOf(ctx.user?.id).some((row) => row.jobId === job.id);
  // ปุ่มทำงานของงานหนึ่ง (การ์ด · หน้างาน): พนักงาน = แผงงานที่ได้รับมอบ (เริ่ม / พัก / ส่งงาน 20270303010000) · หัวหน้า / ฝ่ายวางแผน = ฟอร์มบันทึกผล
  const doLink = (ctx, job, className) => {
    const mine = staffOnly(ctx, job.dept) ? ixOf(ctx).openOf(ctx.user?.id).find((row) => row.jobId === job.id) : null;
    return mine ? ctx.ui.link("ทำงานนี้", grUrl(ctx, { a: mine.id }), className) : ctx.ui.link("บันทึกผล", logHref(ctx, job.id), className);
  };
  function grCard(ctx, job, show) {
    const { data, rules, ui } = ctx;
    const progress = rules.grJobProgress(data, job);
    const href = jobHref(ctx, job.id);
    const more = [];
    const rods = rodsOfJob(ctx, job);
    const wantRods = rods.some((row) => !row.open.length && (row.need?.remaining ?? 0) > 1e-9);
    if (canRequestRods(ctx, job) && wantRods) more.push(rodsOnHold(ctx, job.orderId) ? holdNote(ctx, true) : ui.openButton("ขอเบิกยางเส้นยาว", "grRodRequest", { jobId: job.id }, { className: "secondary small" }));
    const to = targetOf(job.dept);
    const waiting = waitingOf(ctx, job);
    if (leadFor(ctx, job.dept) && canSendOrder(ctx, job) && waiting > 0) more.push(ui.openButton(`ส่งให้ ${to}`, to === "WH" ? "pkSendWh" : "grSendPk", { jobId: job.id }, { className: "secondary small" }));
    const asked = rods.flatMap((row) => row.open).map((entry) => `<p class="small muted">${esc(`ขอเบิก ${entry.request.itemCode} รอ SR จ่าย ${rules.fmtQty(entry.remaining)}`)}</p>`).join("");
    const unsent = waiting > 0 ? `<p class="small muted" title="${attr(`ของดีที่ ${job.dept} ยังไม่ได้ส่งให้ ${to}`)}">${esc(`ยังไม่ได้ส่ง ${to} ${rules.fmtQty(waiting)} ${uomText(ctx, job.uom)}`)}</p>` : "";
    const ready = root.MNP_DEPT_PAGES?.cardExtra?.(ctx, job) ?? "";
    const opts = { planner: false, dept: job.dept, show, href, more, extra: `${asked}${unsent}${ready}` };
    if (progress.planned) {
      const block = ctx.helpers.grJobBlock?.(data, job, ctx.user);
      opts.body = stepList(ctx, progress);
      opts.main = !canRecord(ctx) || block || !mayLog(ctx, job) ? "" : doLink(ctx, job, "btn rf-btn bom-job-main");
    }
    return F.jobCard(ctx, job, opts);
  }
  function workView(ctx) {
    const { ui } = ctx;
    const show = ctx.params.get("st") === "done" ? "done" : "open";
    const jobs = grJobs(ctx);
    const list = show === "done" ? jobs.done : jobs.open;
    const dept = deptOf(ctx);
    // PK: การ์ด "รับจาก GR / PT / BG" ก่อนการ์ดงาน (หน้า "งานของฉัน" เท่านั้น)
    const receive = show === "open" && dept === "PK" ? pkCards(ctx) : [];
    const { shown, more } = F.limited(ctx, [...receive, ...list.map((job) => grCard(ctx, job, show))]);
    const cards = shown;
    const body = cards.length ? `<div class="bom-job-grid">${cards.join("")}</div>${more}` : ui.card(ui.empty(show === "done" ? "ยังไม่มีงานที่เสร็จ" : `ไม่มีงานของ ${dept} ค้างอยู่`));
    // ลิงก์ตัวกรองแทนรายการเมนู "เสร็จแล้ว" (เมนูข้างของ GR มีหกรายการแล้ว) · จำนวนงานที่ค้างอยู่ที่เมนูข้าง "งานของฉัน" แล้ว จึงไม่ซ้ำที่ลิงก์
    const head = show === "done"
      ? F.pageHead(ctx, "เสร็จแล้ว", `${ui.link("งานที่ยังไม่เสร็จ", grUrl(ctx), "btn rf-btn secondary small")}${syncLine()}`)
      : F.viewHead(ctx, `${canAssign(ctx) ? ui.link("มอบหมายงาน", grUrl(ctx, { tab: "assign" }), "btn rf-btn") : ""}${ui.link("เสร็จแล้ว", grUrl(ctx, { st: "done" }), "btn rf-btn secondary small")}`);
    // งานที่ได้รับมอบอยู่บนสุด (เฉพาะหน้า "งานของฉัน" ที่ยังไม่เสร็จ) · หัวหน้า / ฝ่ายวางแผนมีทางลัดไปหน้ามอบหมายงาน
    const mine = show === "open" ? `${closePanel(ctx)}${otPanel(ctx)}${myPanel(ctx)}` : "";
    const board = mine && cards.length ? `<h2 class="bom-h3">${esc("งานทั้งหมดของแผนก")}</h2>` : "";
    return `${head}${mine}${board}${body}`;
  }

  // ---------- ตารางผลรายวัน (หน้าบันทึกผล หน้างาน สรุปผล) ----------
  function recordHead({ showWorker = true, actions = true } = {}) {
    return ["วันที่", ...(showWorker ? ["ผู้ทำ"] : []), "ขั้นตอน", { label: "ชม.", className: "right", title: "ชั่วโมงทำงาน (จำนวนคนบอกใต้ตัวเลขเมื่อมากกว่า 1)" }, { label: "ดี", className: "right" }, { label: "เสีย", className: "right" },
      { label: "% สำเร็จ", className: "right", title: "ดี ÷ ต้องทำ · ต้องทำ = ชั่วโมง × เป้าชิ้นต่อชั่วโมง ที่ 100% (เฉพาะชิ้นงานและขั้นที่ตั้งเป้าไว้)" }, ...(actions ? [{ label: "", className: "right" }] : [])];
  }
  const percentCell = (ctx, percent) => (percent === null ? dash : percent >= 100 ? ctx.ui.badge("good", `${ctx.rules.fmtQty(percent)}%`) : esc(`${ctx.rules.fmtQty(percent)}%`));
  function recordRows(ctx, records, { showJob = true, showWorker = true, actions = true, dept = deptOf(ctx) } = {}) {
    const { ui, rules, data, user } = ctx;
    const config = rules.grConfig(data, dept);
    return records.map((record) => {
      const voided = record.status !== "active";
      const need = rules.grRequired(record.hours, rules.grTarget(config, record.itemCode, record.stepCode));
      const percent = voided ? null : rules.grPercent(record.good, need);
      const edits = (record.edits ?? []).filter((entry) => entry.kind === "edit");
      const last = edits.at(-1);
      const edited = edits.length ? `<div class="small muted" title="${attr(`แก้ไขล่าสุดโดย ${last.by ?? ""} ${rules.fmtDateTime(last.at)}: ${last.reason ?? ""}`)}">${esc(`แก้ไขแล้ว ${edits.length} ครั้ง`)}</div>` : "";
      const voidNote = voided ? `<div class="small muted">${esc(`ยกเลิก: ${record.voidReason ?? ""}`)}</div>` : "";
      const where = showJob ? `<div class="small muted">${ui.link(`${record.itemCode} · ใบ ${record.orderId}`, jobHref(ctx, record.jobId))}</div>` : "";
      const who = `${record.workDate} ${record.workerName ?? ""}`.trim();
      const buttons = actions && !ctx.helpers.grRecordBlock?.(data, user, record, ctx.now)
        ? `${ui.openButton("แก้ไข", "grRecordEdit", { recordId: record.id }, { className: "secondary small", ariaLabel: `แก้ไขผล ${who}` })}${ui.openButton("ยกเลิก", "grRecordVoid", { recordId: record.id }, { className: "secondary small", ariaLabel: `ยกเลิกผล ${who}` })}` : "";
      const qty = (value) => (voided ? `<s>${esc(rules.fmtQty(value))}</s>` : esc(rules.fmtQty(value)));
      return `<tr${voided ? ' class="muted"' : ""}><td class="nowrap small">${esc(dayText(ctx, record.workDate))}</td>${showWorker ? `<td>${esc(record.workerName || record.workerId)}</td>` : ""}<td>${esc(rules.grStepName(config, record.stepCode))}${voided ? ` ${ui.badge("", "ยกเลิกแล้ว")}` : ""}${where}${record.note ? `<div class="small muted">${esc(record.note)}</div>` : ""}${edited}${voidNote}</td>`
        + `<td class="right rf-mono">${esc(rules.fmtNum(record.hours))}${num(record.people) > 1 ? `<div class="small muted">${esc(`${record.people} คน`)}</div>` : ""}</td><td class="right rf-mono">${qty(record.good)}</td><td class="right rf-mono">${qty(record.reject)}${record.reason ? `<div class="small muted">${esc(record.reason)}</div>` : ""}</td><td class="right">${percentCell(ctx, percent)}</td>${actions ? `<td class="right nowrap">${buttons}</td>` : ""}</tr>`;
    });
  }
  const byNewest = (a, b) => String(b.workDate).localeCompare(String(a.workDate)) || num(b.createdAt) - num(a.createdAt) || String(b.id).localeCompare(String(a.id));
  const filterSelect = (ctx, name, label, options, value, placeholder) => `<div class="field rf-field sr-filter"><label class="sr-only" for="gr-${name}">${esc(label)}</label>${ctx.ui.select(name, options, { value, placeholder, id: `gr-${name}`, extra: `data-gr-filter title="${attr(label)}"` })}</div>`;

  // ---------- บันทึกผลรายวัน ----------
  // ฟอร์มใหญ่สำหรับมือถือ: วันที่ (ค่าเริ่ม วันนี้) · ผู้ทำ (พนักงาน = ตัวเอง · หัวหน้า / ฝ่ายวางแผนเลือกจากพนักงาน GR: ค่าเริ่ม = ตัวเองเฉพาะเมื่ออยู่ในรายชื่อ ไม่งั้นว่างและต้องเลือก) · งาน · ขั้นตอน (ของงานนั้น) · ชั่วโมง · คน (ค่าเริ่ม 1) · ดี · เสีย + เหตุผล (เมื่อมีของเสีย) · หมายเหตุ
  // เป้าของชิ้นงาน × ขั้น (ถ้ามี) บอกต้องทำและ % ขณะกรอก (bindRecordForm) · action ตรวจกติกาซ้ำทั้งหมด
  // ตัวเลือกผู้ทำ = พนักงานแผนก GR (grWorkers · ชุดเดียวกับที่ฐานข้อมูลตรวจ) + ผู้ทำเดิมของผลที่แก้ (คงไว้ได้โดยไม่ตรวจซ้ำ) · ผู้ใช้ที่ไม่อยู่ในรายชื่อไม่ถูกเติมเข้าไป
  // ชุด grWorkers / grRecords / grHandovers มีของแผนก PT / BG / PK ด้วยตั้งแต่ 20261224010000: หน้าของ GR อ่านเฉพาะของ GR (rules.stepWorkers / recordDept / handoverFrom)
  const grWorkerRows = (ctx, dept = deptOf(ctx)) => ctx.rules.stepWorkers(ctx.data, dept);
  const grRecordRows = (data, rules, dept = "GR") => (data.grRecords ?? []).filter((record) => rules.recordDept(data, record) === dept);
  // การส่งงานของแผนกหนึ่งให้ PK (GR / PT / BG) หรือให้ WH (PK) · from ไม่ระบุ = ทุกแผนกที่ส่งให้ PK
  const sendRowsOf = (data, rules, from = null) => (data.grHandovers ?? []).filter((row) => (from ? rules.handoverFrom(row) === from : rules.handoverTo(row) === "PK") && rules.handoverTo(row) === targetOf(rules.handoverFrom(row)));
  const isGrWorker = (ctx, id, dept = deptOf(ctx)) => grWorkerRows(ctx, dept).some((row) => row.id === id);
  function workerOptions(ctx, extra = null, dept = deptOf(ctx)) {
    const list = [...grWorkerRows(ctx, dept)];
    if (extra?.id && !list.some((row) => row.id === extra.id)) list.unshift({ id: extra.id, name: extra.name });
    return list.map((row) => ({ value: row.id, label: row.name || row.id }));
  }
  const planSteps = (ctx, job) => (ctx.rules.grPlanOf(ctx.data, job.id)?.steps ?? [])
    .map((step) => [step.code, ctx.rules.grStepName(ctx.rules.grConfig(ctx.data, job.dept), step.code)]);
  const targetMap = (ctx, jobs) => {
    const map = {};
    for (const job of jobs) {
      const config = ctx.rules.grConfig(ctx.data, job.dept);
      for (const [code] of planSteps(ctx, job)) { const per = ctx.rules.grTarget(config, job.itemCode, code); if (per) map[`${job.id}|${code}`] = per; }
    }
    return map;
  };
  const jobLabel = (job) => `${job.name} · ${job.itemCode} · ใบ ${job.orderId}`;
  function recordFields(ctx, { jobs, job, record = null }) {
    const { ui, rules } = ctx;
    const dept = job?.dept ?? deptOf(ctx);
    const config = rules.grConfig(ctx.data, dept);
    const lead = leadFor(ctx, dept);
    const today = rules.grDay(ctx.now);
    // พนักงานแก้ผลเดิมได้เฉพาะตัวเลข (ขั้นและวันที่ล็อก · ตรงกับ bom_gr_save_record) จึงเสนอเฉพาะขั้นของผลนั้น
    const fixedKeys = Boolean(record) && staffOnly(ctx, dept);
    const steps = job ? planSteps(ctx, job).filter(([code]) => !fixedKeys || code === record.stepCode) : [];
    const stepValue = record?.stepCode ?? (steps.length === 1 ? steps[0][0] : "");
    const reject = num(record?.reject);
    const prefix = record ? "gr-edit" : "gr-rec";
    // หน่วยตามงานที่เลือก (PK = ชุด) · ยังไม่เลือกงาน = ไม่บอกหน่วย · เปลี่ยนงานแล้ว bindRecordForm แก้ป้ายตาม
    const unit = job ? ` (${uomText(ctx, job.uom)})` : "";
    const jobField = record ? "" : ui.field("งาน", ui.select("jobId", jobs.map((row) => ({ value: row.id, label: jobLabel(row) })), { value: job?.id ?? "", placeholder: jobs.length === 1 ? null : "เลือกงาน", id: `${prefix}-job`, extra: "required data-gr-job" }), { id: `${prefix}-job`, required: true });
    const stepField = ui.field("ขั้นตอน", ui.select("stepCode", steps.map(([value, label]) => ({ value, label })), { value: stepValue, placeholder: "เลือกขั้นตอน", id: `${prefix}-step`, extra: "required data-gr-step" }), { id: `${prefix}-step`, required: true });
    const dateField = ui.field("วันที่ทำงาน", ui.input("workDate", { type: "date", value: record?.workDate ?? today, max: fixedKeys ? record.workDate : today, min: fixedKeys ? record.workDate : lead ? "" : rules.grDay(ctx.now, -1), id: `${prefix}-date`, required: true, extra: fixedKeys ? 'readonly title="พนักงานแก้วันที่ของผลที่บันทึกแล้วไม่ได้"' : `title="${attr(lead ? "ไม่เกินวันนี้" : "วันนี้หรือเมื่อวาน")}"` }), { id: `${prefix}-date`, required: true });
    const workerValue = record?.workerId ?? (isGrWorker(ctx, ctx.user?.id, dept) ? ctx.user.id : "");
    const workerField = lead ? ui.field("ผู้ทำ", ui.select("workerId", workerOptions(ctx, record ? { id: record.workerId, name: record.workerName } : null, dept), { value: workerValue, placeholder: workerValue ? null : "เลือกผู้ทำ", id: `${prefix}-worker`, extra: "required" }), { id: `${prefix}-worker`, required: true }) : "";
    const number = (name, label, value, opts) => ui.field(label, ui.input(name, { type: "number", value, id: `${prefix}-${name}`, ...opts }), { id: `${prefix}-${name}`, required: Boolean(opts.required) });
    const reasonField = `<div class="field rf-field" data-gr-reason${reject > 0 ? "" : " hidden"}><label for="${prefix}-reason">เหตุผลของเสีย <span class="field-required">(จำเป็น)</span></label>${ui.select("reason", config.reasons, { value: record?.reason ?? "", placeholder: "เลือกเหตุผล", id: `${prefix}-reason`, extra: "required" })}</div>`;
    return `<div class="rf-grid rf-g2 gr-record-grid">${jobField}${stepField}${dateField}${workerField}
      ${number("hours", "ชั่วโมงทำงาน", record?.hours ?? "", { step: "any", min: 0.01, max: rules.GR_LIMITS.hours, required: true, placeholder: "เช่น 8", extra: `data-gr-hours${fixedKeys ? ' readonly title="ชั่วโมงระบบนับจากเวลาเริ่มถึงพัก หัวหน้าแก้ได้"' : ""}` })}
      ${number("people", "จำนวนคน", record?.people ?? 1, { step: 1, min: 1, max: rules.GR_LIMITS.people, required: true })}
      ${number("good", `จำนวนดี${unit}`, record?.good ?? "", { step: 1, min: 0, max: rules.GR_LIMITS.qty, placeholder: "0", extra: "data-gr-good" })}
      ${number("reject", `จำนวนเสีย${unit}`, record ? reject : 0, { step: 1, min: 0, max: rules.GR_LIMITS.qty, extra: "data-gr-reject" })}
      ${reasonField}
      ${ui.field("หมายเหตุ", ui.input("note", { value: record?.note ?? "", id: `${prefix}-note`, placeholder: "ถ้ามี", extra: `maxlength="${rules.GR_LIMITS.note}"` }), { id: `${prefix}-note` })}</div>
      <p class="small muted gr-target-line" data-gr-target role="status" aria-live="polite"></p>`;
  }
  function recordForm(ctx) {
    const { ui } = ctx;
    // หัวหน้า / ฝ่ายวางแผนเท่านั้น · พนักงานลงจำนวนจากงานที่ได้รับมอบ (logView)
    const jobs = recordableJobs(ctx);
    if (!jobs.length) return ui.card(ui.empty("ยังไม่มีงานที่บันทึกผลได้ (งานต้องตั้งขั้นตอนก่อน และใบสั่งผลิตต้องอยู่ในสถานะผลิต)"));
    const job = jobs.find((row) => row.id === ctx.params.get("j")) ?? (jobs.length === 1 ? jobs[0] : null);
    const plans = Object.fromEntries(jobs.map((row) => [row.id, planSteps(ctx, row)]));
    return `<form novalidate class="card rf-card gr-record-form" data-rf-form="addGrRecord" data-rf-success="บันทึกผล {result} แล้ว" data-gr-plans="${attr(JSON.stringify(plans))}" data-gr-units="${attr(JSON.stringify(Object.fromEntries(jobs.map((row) => [row.id, uomText(ctx, row.uom)]))))}" data-gr-targets="${attr(JSON.stringify(targetMap(ctx, jobs)))}">
      <div class="rf-card-body">${recordFields(ctx, { jobs, job })}<div class="rf-row bom-step-next"><button class="btn rf-btn" type="submit">บันทึกผล</button></div></div></form>`;
  }
  function logView(ctx) {
    const { ui, data, rules, user } = ctx;
    const lead = canLead(ctx);
    const dept = deptOf(ctx);
    const all = grRecordRows(data, rules, dept).slice().sort(byNewest);
    if (!lead) {
      // พนักงาน: ผลของตัวเองวันนี้และเมื่อวาน (แก้ / ยกเลิกได้เฉพาะที่บันทึกวันนี้)
      const since = rules.grDay(ctx.now, -1);
      const mine = all.filter((record) => record.workerId === user?.id && (String(record.workDate) >= since || rules.grDay(record.createdAt) === rules.grDay(ctx.now)));
      const list = canRecord(ctx) ? ui.card(ui.table(recordHead({ showWorker: false }), recordRows(ctx, mine, { showWorker: false }), { emptyText: "ยังไม่มีผลของวันนี้และเมื่อวาน" }), { title: esc("ผลของฉัน วันนี้และเมื่อวาน"), flush: true }) : "";
      // พนักงานลงจำนวนจากแผง "งานของฉัน" ด้วย เริ่มงาน → ส่งงาน เท่านั้น (20270303010000 · PT / BG / PK 20270304010000) · แผนกอื่นดูอย่างเดียว
      const form = canRecord(ctx) ? ui.callout("info", `${esc("กด เริ่มงาน ในงานที่ได้รับมอบ แล้วลงจำนวนด้วยปุ่ม ส่งงาน ชั่วโมงระบบนับให้เอง")} ${ui.link("ไปที่งานของฉัน", grUrl(ctx), "btn rf-btn small")}`) : "";
      return `${form}${list}`;
    }
    // หัวหน้า / ฝ่ายวางแผน: ทุกผล ใหม่ก่อน กรองตามวัน ผู้ทำ ขั้นตอน · ทีละ 100 แถว
    const config = rules.grConfig(data, dept);
    const day = ctx.params.get("day") ?? "";
    const worker = ctx.params.get("w") ?? "";
    const step = ctx.params.get("s") ?? "";
    const list = all.filter((record) => (!day || record.workDate === day) && (!worker || record.workerId === worker) && (!step || record.stepCode === step));
    const { shown, more } = F.limited(ctx, list);
    const days = [...new Set(all.map((record) => record.workDate))].sort().reverse().map((value) => ({ value, label: dayText(ctx, value) }));
    const workers = [...new Map(all.map((record) => [record.workerId, record.workerName || record.workerId])).entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1]), "th")).map(([value, label]) => ({ value, label }));
    const steps = config.steps.map((row) => ({ value: row.code, label: row.name }));
    const filtered = Boolean(day || worker || step);
    const toolbar = `<div class="rf-row sr-toolbar">${filterSelect(ctx, "day", "วันที่ทำงาน", days, day, "ทุกวัน")}${filterSelect(ctx, "w", "ผู้ทำ", workers, worker, "ทุกคน")}${filterSelect(ctx, "s", "ขั้นตอน", steps, step, "ทุกขั้นตอน")}${filtered ? ui.link("ล้างตัวกรอง", grUrl(ctx, { tab: "log" }), "btn rf-btn secondary small") : ""}</div>`;
    const table = ui.card(`${ui.table(recordHead(), recordRows(ctx, shown), { emptyText: filtered ? "ไม่พบผลที่ตรงกับตัวกรอง" : "ยังไม่มีผลรายวัน" })}${more}`, { title: esc("ผลที่บันทึก"), flush: true });
    return `${recordForm(ctx)}${toolbar}${table}`;
  }

  // ---------- ยางเส้นยาว ----------
  // ต่อ ใบ × เส้นยาง ที่งาน GR ยังต้องใช้: ได้จาก SR / ต้องใช้ · ล็อตที่ได้ (rules.grLotsIssued) · ปุ่มขอเบิก (เมื่อยังไม่มีคำขอที่เปิดอยู่)
  // คำขอทั้งหมด (ทีละ 100 แถว) เป็นที่เดียวที่แสดงคำขอ: สถานะ (รอ SR จ่าย / จ่ายครบ / ยกเลิก) + ปุ่มยกเลิกคำขอที่ยังเปิด · ยางเส้นยาวในคลัง SR (ตารางเดียวกับโมดูล SR แบบอ่านอย่างเดียว · window.MNP_SR.stockView)
  const requestState = (ctx, request) => ctx.rules.grRequestState(ctx.data, request);
  const canCancelRequest = (ctx, request) => request.status === "open" && (canLead(ctx) || request.createdById === ctx.user?.id);
  function lotList(ctx, orderId, code, uom) {
    const lots = ctx.rules.grLotsIssued(ctx.data, orderId, code);
    if (!lots.length) return dash;
    return `<ul class="gr-lots">${lots.map((lot) => `<li class="rf-mono" title="${attr(`${ctx.rules.fmtQty(lot.qty)} ${uomText(ctx, uom)} · ${ctx.rules.fmtDateTime(lot.at)} · ${lot.by ?? ""}`)}">${esc(lot.lotNo || lot.lotId)}</li>`).join("")}</ul>`;
  }
  function rodsView(ctx) {
    const { ui, rules, data } = ctx;
    const record = canRecord(ctx);
    const needs = rules.rodIssueNeeds(data).sort((a, b) => num(Math.min(...a.grJobs.map((job) => num(job.dueAt)))) - num(Math.min(...b.grJobs.map((job) => num(job.dueAt)))) || String(a.order.id).localeCompare(String(b.order.id)) || a.itemCode.localeCompare(b.itemCode));
    const open = rules.grOpenRequests(data);
    const rows = needs.map((need) => {
      const unit = uomText(ctx, need.uom);
      const asked = open.some((entry) => entry.request.orderId === need.order.id && entry.request.itemCode === need.itemCode);
      const job = need.grJobs.find((entry) => entry.status !== "done") ?? need.grJobs[0];
      // มีคำขอที่เปิดอยู่แล้ว: สถานะและปุ่มยกเลิกอยู่ในตารางคำขอ (ไม่แสดงซ้ำที่นี่)
      const action = !asked && record && job && canRequestRods(ctx, job) && rodsOnHold(ctx, need.order.id) ? holdNote(ctx, false) : !asked && record && job && canRequestRods(ctx, job) ? ui.openButton("ขอเบิก", "grRodRequest", { jobId: job.id, itemCode: need.itemCode }, { className: "small", ariaLabel: `ขอเบิกยางเส้นยาว ${need.itemCode} ใบ ${need.order.id}` }) : "";
      const href = job ? jobHref(ctx, job.id) : null;
      return `<tr${rowAttr(href)}><td>${href ? mainLink(ctx, need.order.id, href, "rf-mono") : ui.mono(need.order.id)}<div class="small muted">${esc(need.order.customer ?? "")}</div></td><td>${ui.mono(need.itemCode)}${need.name ? `<div class="small muted">${esc(need.name)}</div>` : ""}</td>`
        + `<td class="right rf-mono">${esc(`${rules.fmtQty(need.issued)}/${rules.fmtQty(need.need)} ${unit}`)}</td><td>${lotList(ctx, need.order.id, need.itemCode, need.uom)}</td><td class="right">${action}</td></tr>`;
    });
    const needsCard = ui.card(ui.table(["ใบสั่งผลิต", "เส้นยาง", { label: "ได้จาก SR / ต้องใช้", className: "right", title: "ยางเส้นยาวที่คลังยางเส้นยาว (SR) จ่ายให้ใบนี้แล้ว เทียบกับที่งาน GR ของใบต้องใช้" }, { label: "ล็อตที่ได้", title: "ชี้ที่เลขล็อตเพื่อดูจำนวนและเวลาที่ SR จ่าย" }, { label: "", className: "right" }], rows, { emptyText: "ไม่มีใบที่งาน GR ยังต้องใช้ยางเส้นยาว" }), { title: esc("ยางเส้นยาวของงานที่เปิดอยู่"), flush: true });
    const history = (data.rodRequests ?? []).slice().sort((a, b) => num(b.createdAt) - num(a.createdAt) || String(b.id).localeCompare(String(a.id)));
    const { shown, more } = F.limited(ctx, history);
    const LABEL = rules.GR_REQUEST_STATUS_LABEL;
    const historyRows = shown.map((request) => {
      const state = requestState(ctx, request);
      const tone = state.status === "open" ? "warn" : state.status === "covered" ? "good" : "";
      const detail = state.status === "cancelled" ? `${request.cancelledBy ?? ""}: ${request.cancelReason ?? ""}` : state.status === "open" && state.issued > 0 ? `จ่ายแล้ว ${rules.fmtQty(state.issued)}` : "";
      const cancel = state.status === "open" && canCancelRequest(ctx, request) ? ui.openButton("ยกเลิกคำขอ", "grRodCancel", { requestId: request.id }, { className: "secondary small", ariaLabel: `ยกเลิกคำขอ ${request.itemCode} ใบ ${request.orderId}` }) : "";
      return `<tr${state.status === "cancelled" ? ' class="muted"' : ""}><td class="nowrap small">${esc(rules.fmtDateTime(request.createdAt))}</td><td>${ui.link(request.orderId, jobHref(ctx, request.jobId), "rf-mono")}</td><td>${ui.mono(request.itemCode)}${request.note ? `<div class="small muted">${esc(request.note)}</div>` : ""}</td><td class="right rf-mono">${esc(rules.fmtQty(request.qty))}</td><td>${ui.badge(tone, LABEL[state.status] ?? state.status)}${detail ? `<div class="small muted">${esc(detail)}</div>` : ""}</td><td class="small">${esc(request.createdBy ?? "")}</td><td class="right">${cancel}</td></tr>`;
    });
    const historyCard = ui.card(`${ui.table(["เวลาขอ", "ใบสั่งผลิต", "เส้นยาง", { label: "ขอ", className: "right" }, "สถานะ", "ผู้ขอ", { label: "", className: "right" }], historyRows, { emptyText: "ยังไม่เคยขอเบิกยางเส้นยาว" })}${more}`, { title: esc("คำขอเบิก"), flush: true });
    const stock = root.MNP_SR?.stockView?.(ctx, { readOnly: true });
    const stockPart = `<h2 class="bom-h3">${esc("ยางเส้นยาวในคลัง SR")}</h2>${stock?.html ?? ui.card(ui.empty("ไม่พบข้อมูลยางเส้นยาวในคลัง"))}`;
    return `${needsCard}${historyCard}${stockPart}`;
  }

  // ---------- ส่งให้ PK (GR / PT / BG) · ส่งให้ WH (PK) ----------
  // ต่องาน: ยอดดี (ขั้นสุดท้าย) · ส่งแล้ว (รอรับ + รับแล้ว · รายละเอียดที่ title) · ยังไม่ได้ส่ง (รอที่แผนก) · ปุ่มส่ง (หัวหน้าแผนก / ฝ่ายวางแผน)
  // รายการส่งทั้งหมด ใหม่ก่อน ทีละ 100 แถว: ยกเลิกการส่งที่ปลายทางยังไม่รับ (หัวหน้าแผนกผู้ส่ง / ฝ่ายวางแผน) · ย้อนการรับของ PK (หัวหน้า PK / ฝ่ายวางแผน)
  // การส่ง PK → WH: WH รับด้วยหน้ารับเข้าของ WH (แถวส่งไม่เปลี่ยนสถานะ) ยกเลิกได้เฉพาะส่วนที่ WH ยังไม่รับ
  const HANDOVER_TONE = Object.freeze({ sent: "warn", received: "good", cancelled: "" });
  const WH_STATUS_LABEL = Object.freeze({ sent: "ส่งให้ WH แล้ว", cancelled: "ยกเลิกแล้ว" });
  const handoverLabel = (rules, row) => (rules.handoverTo(row) === "WH" ? WH_STATUS_LABEL : rules.GR_HANDOVER_STATUS_LABEL)[row.status] ?? row.status;
  // ยกเลิกการส่งให้ WH ได้เมื่อส่วนที่เหลือที่ส่ง (ไม่นับแถวนี้) ยังไม่ต่ำกว่าที่ WH รับสุทธิแล้ว · ตรงกับ action cancelPkToWh
  function whCancelable(ctx, row) {
    const position = ctx.rules.pkToWhPosition(ctx.data, row.orderId, row.itemCode);
    return row.status === "sent" && position.received <= position.sent - num(row.qty) + 1e-9;
  }
  function handoverRows(ctx, rows, { showJob = true } = {}) {
    const { ui, rules, data, user } = ctx;
    const jobs = new Map(data.jobs.map((job) => [job.id, job]));
    return rows.map((row) => {
      const job = jobs.get(row.jobId);
      const toWh = rules.handoverTo(row) === "WH";
      const from = rules.handoverFrom(row);
      const active = (toWh ? LIVE : ACTIVE).includes(orderOf(ctx, row.orderId)?.status);
      const unit = uomText(ctx, job?.uom ?? "pcs");
      const detail = row.status === "received" ? `${row.receivedBy ?? ""} · ${rules.fmtDateTime(row.receivedAt)}` : row.status === "cancelled" ? `${row.cancelledBy ?? ""}: ${row.cancelReason ?? ""}` : "";
      let button = "";
      if (active && toWh) {
        if (row.status === "sent" && leadFor(ctx, "PK")) button = whCancelable(ctx, row) ? ui.openButton("ยกเลิกการส่ง", "pkWhCancel", { handoverId: row.id }, { className: "secondary small", ariaLabel: `ยกเลิกการส่งให้ WH ${row.itemCode} ${rules.fmtQty(row.qty)}` }) : `<span class="small muted" title="${attr("WH รับเข้าคลังแล้ว ให้ผู้จัดการ WH ย้อนรับเข้าก่อนจึงยกเลิกได้")}">WH รับแล้ว</span>`;
      } else if (active) {
        const dialog = "grHandoverCancel";
        button = row.status === "sent" && leadFor(ctx, from) ? ui.openButton("ยกเลิกการส่ง", dialog, { handoverId: row.id }, { className: "secondary small", ariaLabel: `ยกเลิกการส่ง ${row.itemCode} ${rules.fmtQty(row.qty)}` })
          : row.status === "received" && ctx.helpers.canReversePkReceipt?.(user) ? ui.openButton("ย้อนการรับ", dialog, { handoverId: row.id }, { className: "secondary small", ariaLabel: `ย้อนการรับ ${row.itemCode} ${rules.fmtQty(row.qty)}` }) : "";
      }
      const what = showJob ? `<td>${ui.link(job?.name ?? row.itemCode, jobHref(ctx, row.jobId))}<div class="small muted">${esc(`${row.itemCode} · ใบ ${row.orderId}`)}</div></td>` : "";
      return `<tr${row.status === "cancelled" ? ' class="muted"' : ""}><td class="nowrap small">${esc(rules.fmtDateTime(row.sentAt))}</td>${what}<td class="right rf-mono">${esc(`${rules.fmtQty(row.qty)} ${unit}`)}</td><td>${ui.badge(HANDOVER_TONE[row.status] ?? "", handoverLabel(rules, row))}${detail ? `<div class="small muted">${esc(detail)}</div>` : ""}${row.note ? `<div class="small muted">${esc(row.note)}</div>` : ""}</td><td class="small">${esc(row.sentBy ?? "")}</td><td class="right">${button}</td></tr>`;
    });
  }
  const handoverHead = (showJob = true) => ["เวลาส่ง", ...(showJob ? ["งาน"] : []), { label: "จำนวน", className: "right" }, "สถานะ", "ผู้ส่ง", { label: "", className: "right" }];
  function pkView(ctx) {
    const { ui, rules, data } = ctx;
    const dept = deptOf(ctx);
    const to = targetOf(dept);
    const jobs = grJobs(ctx).all.filter((job) => (num(job.qtyDone) > 0 || (data.grHandovers ?? []).some((row) => row.jobId === job.id)) && (dept !== "PK" || job.kind === "FG"));
    const rows = jobs.map((job) => {
      const sum = rules.deptHandoverSummary(data, job);
      const unit = uomText(ctx, job.uom);
      const send = to === "WH" ? "pkSendWh" : "grSendPk";
      const button = leadFor(ctx, job.dept) && canSendOrder(ctx, job) && sum.waiting > 0 ? ui.openButton(`ส่งให้ ${to}`, send, { jobId: job.id }, { className: "small", ariaLabel: `ส่งให้ ${to} ${job.itemCode}` }) : "";
      const sentTitle = to === "WH" ? `WH รับเข้าแล้ว ${rules.fmtQty(sum.received)} · รอ WH รับ ${rules.fmtQty(sum.pending)}` : `${to} รับแล้ว ${rules.fmtQty(sum.received)} · รอ ${to} รับ ${rules.fmtQty(sum.pending)}`;
      const received = to === "WH" ? `<td class="right rf-mono" title="${attr("ที่ WH รับเข้าคลังแล้ว (นับรวมทั้งใบของสินค้านี้)")}">${esc(rules.fmtQty(sum.received))}</td>` : "";
      return `<tr${rowAttr(jobHref(ctx, job.id))}><td>${mainLink(ctx, job.name, jobHref(ctx, job.id))}<div class="small muted">${esc(`${job.itemCode} · ใบ ${job.orderId}`)}</div></td><td class="right rf-mono">${esc(`${rules.fmtQty(job.qtyDone)} ${unit}`)}</td><td class="right rf-mono" title="${attr(sentTitle)}">${esc(rules.fmtQty(sum.sent))}</td>${received}<td class="right rf-mono">${sum.waiting > 0 ? `<strong>${esc(rules.fmtQty(sum.waiting))}</strong>` : esc("0")}</td><td class="right">${button}</td></tr>`;
    });
    const { shown: shownJobs, more: moreJobs } = F.limited(ctx, rows);
    const jobsCard = ui.card(`${ui.table(["งาน", { label: "ยอดดี", className: "right", title: "ยอดดีของขั้นสุดท้ายของงาน" }, { label: "ส่งแล้ว", className: "right", title: `รวมที่ ${to} รับแล้วและที่รอ ${to} รับ (ไม่นับที่ยกเลิก)` }, ...(to === "WH" ? [{ label: "WH รับแล้ว", className: "right" }] : []), { label: `รอที่ ${dept}`, className: "right", title: `ของดีที่ยังไม่ได้ส่งให้ ${to}` }, ""], shownJobs, { emptyText: "ยังไม่มีงานที่มีของดีให้ส่ง" })}${moreJobs}`, { title: esc("ของดีของแต่ละงาน"), flush: true });
    const sends = sendRowsOf(data, rules, dept).sort((a, b) => num(b.sentAt) - num(a.sentAt) || String(b.id).localeCompare(String(a.id)));
    const { shown, more } = F.limited(ctx, sends);
    const sendsCard = ui.card(`${ui.table(handoverHead(), handoverRows(ctx, shown), { emptyText: `ยังไม่เคยส่งให้ ${to}` })}${more}`, { title: esc("รายการส่ง"), flush: true });
    return `${jobsCard}${sendsCard}`;
  }

  // ---------- สรุปผล ----------
  // ตัวกรอง: เดือน (ค่าเริ่ม = เดือนนี้) ผู้ทำ ขั้นตอน ชิ้นงาน ลูกค้า ใบสั่งผลิต · ตารางต่อวัน ต่อขั้นตอน ต่อคน (ผลิตจริงเทียบต้องทำ) ของเสียตามเหตุผล · ตารางผลรายวันค้นหาได้ ทีละ 100 แถว · ไม่มีจำนวนเงิน
  const DAY_ROWS = 62;
  function groupTable(ctx, title, labelHead, groups, emptyText) {
    const { ui, rules } = ctx;
    const cell = (value) => `<td class="right rf-mono">${value === null ? dash : esc(rules.fmtQty(value))}</td>`;
    const rows = groups.map((row) => `<tr><td>${esc(row.label)}</td>${cell(row.hours)}${cell(row.good)}${cell(row.reject)}${cell(row.required)}<td class="right">${percentCell(ctx, row.percent)}</td></tr>`);
    const head = [labelHead, { label: "ชม.", className: "right", title: "ชั่วโมงทำงาน" }, { label: "ดี", className: "right" }, { label: "เสีย", className: "right" }, { label: "ต้องทำ", className: "right", title: "ชั่วโมง × เป้าชิ้นต่อชั่วโมง ที่ 100% รวมเฉพาะผลที่ตั้งเป้าไว้" }, { label: "% สำเร็จ", className: "right", title: "ดีของผลที่ตั้งเป้าไว้ ÷ ต้องทำ" }];
    return ui.card(ui.table(head, rows, { emptyText }), { title: esc(title), flush: true });
  }
  function summaryView(ctx) {
    const { ui, rules, data, q } = ctx;
    const dept = deptOf(ctx);
    const config = rules.grConfig(data, dept);
    const thisMonth = rules.grDay(ctx.now).slice(0, 7);
    const monthParam = ctx.params.get("m") ?? thisMonth;
    const month = monthParam === "all" ? "" : monthParam;
    const filters = { dept, month, workerId: ctx.params.get("w") ?? "", stepCode: ctx.params.get("s") ?? "", itemCode: ctx.params.get("item") ?? "", customer: ctx.params.get("cust") ?? "", orderId: ctx.params.get("ord") ?? "" };
    const sum = rules.grSummary(data, filters, config);
    const records = grRecordRows(data, rules, dept).filter((record) => record.status === "active");
    const orders = new Map(data.orders.map((order) => [order.id, order]));
    const distinct = (list) => [...new Set(list.filter(Boolean))];
    const months = distinct([thisMonth, ...records.map((record) => String(record.workDate ?? "").slice(0, 7))]).sort().reverse();
    const monthOptions = [{ value: "all", label: "ทุกเดือน" }, ...months.map((value) => ({ value, label: `${rules.fmtDate(Date.parse(`${value}-15T12:00:00+07:00`)).replace(/^\d+\s/, "")}` }))];
    const workers = [...new Map(records.map((record) => [record.workerId, record.workerName || record.workerId])).entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1]), "th")).map(([value, label]) => ({ value, label }));
    const toolbar = `<div class="rf-row sr-toolbar">
      ${filterSelect(ctx, "m", "เดือน", monthOptions, monthParam, null)}
      ${filterSelect(ctx, "w", "ผู้ทำ", workers, filters.workerId, "ทุกคน")}
      ${filterSelect(ctx, "s", "ขั้นตอน", config.steps.map((row) => ({ value: row.code, label: row.name })), filters.stepCode, "ทุกขั้นตอน")}
      ${filterSelect(ctx, "item", "ชิ้นงาน", distinct(records.map((record) => record.itemCode)).sort(), filters.itemCode, "ทุกชิ้นงาน")}
      ${filterSelect(ctx, "cust", "ลูกค้า", distinct(records.map((record) => orders.get(record.orderId)?.customer)).sort((a, b) => a.localeCompare(b, "th")), filters.customer, "ทุกลูกค้า")}
      ${filterSelect(ctx, "ord", "ใบสั่งผลิต", distinct(records.map((record) => record.orderId)).sort().reverse(), filters.orderId, "ทุกใบ")}
      ${[...Object.values(filters).slice(2), monthParam === thisMonth ? "" : "x"].some(Boolean) ? ui.link("ล้างตัวกรอง", grUrl(ctx, { tab: "summary" }), "btn rf-btn secondary small") : ""}</div>`;
    const days = sum.byDay.slice(0, DAY_ROWS).map((row) => ({ ...row, label: dayText(ctx, row.key) }));
    const dayTitle = sum.byDay.length > DAY_ROWS ? `ต่อวัน (${DAY_ROWS} วันล่าสุด)` : "ต่อวัน";
    const reasons = ui.card(ui.table(["เหตุผล", { label: "เสีย", className: "right" }], sum.byReason.map((row) => `<tr><td>${esc(row.label)}</td><td class="right rf-mono">${esc(rules.fmtQty(row.reject))}</td></tr>`), { emptyText: "ไม่มีของเสีย" }), { title: esc("ของเสียตามเหตุผล"), flush: true });
    const found = sum.records.filter((record) => F.includesText(`${record.workerName ?? ""} ${record.itemCode} ${record.orderId} ${rules.grStepName(config, record.stepCode)} ${record.reason ?? ""} ${record.note ?? ""}`, q));
    const { shown, more } = F.limited(ctx, found);
    const list = ui.card(`<div class="rf-row">${F.searchForm(ctx, "ค้นหาผู้ทำ ชิ้นงาน ใบ ขั้นตอน หรือเหตุผล")}</div>${ui.table(recordHead({ actions: false }), recordRows(ctx, shown, { actions: false }), { emptyText: q ? "ไม่พบผลที่ค้นหา" : "ไม่มีผลรายวันตามตัวกรอง" })}${more}`, { title: esc("ผลรายวัน"), flush: true });
    return `${toolbar}<div class="gr-summary">${groupTable(ctx, dayTitle, "วันที่", days, "ไม่มีผลรายวันตามตัวกรอง")}${groupTable(ctx, "ต่อขั้นตอน", "ขั้นตอน", sum.byStep, "ไม่มีผลรายวันตามตัวกรอง")}${groupTable(ctx, "ต่อคน", "ผู้ทำ", sum.byWorker, "ไม่มีผลรายวันตามตัวกรอง")}${reasons}</div>${list}`;
  }

  // ---------- ตั้งค่าขั้นตอนและเป้า (หัวหน้าแผนก GR และฝ่ายวางแผน) ----------
  // ขั้นตอน: ชื่อ ประเภท (สายหลัก / ขั้นเสริม) สถานะ เลื่อนขึ้นลง ลบ (ขั้นที่มีผลหรืออยู่ในขั้นตอนของงานลบไม่ได้ ตั้งไม่ใช้แทน) · เหตุผลของเสีย (บรรทัดละข้อ)
  // เป้าชิ้นต่อชั่วโมงที่ 100% ต่อชิ้นงาน × ขั้น พร้อมจำนวนคนที่ทำ (ต้นทุนเฟส 3 · ตั้งต้น 1) (ค้นหาในตารางได้ เพิ่ม/แก้/ลบ) · ส่งทั้งชุดครั้งเดียว (saveGrConfig)
  function stepRow(ctx, step, used) {
    const { ui } = ctx;
    const kinds = Object.entries(ctx.rules.GR_STEP_KIND_LABEL).map(([value, label]) => ({ value, label }));
    const name = step?.name ?? "";
    const remove = used ? "" : `<button class="btn rf-btn secondary small" type="button" data-gr-remove aria-label="${attr(`ลบขั้นตอน ${name || "ใหม่"}`)}">ลบ</button>`;
    return `<tr data-gr-row="step"${used ? ` title="${attr("มีผลบันทึกแล้วหรืออยู่ในขั้นตอนของงาน ลบไม่ได้ ตั้งเป็นไม่ใช้แทน")}"` : ""}><td class="nowrap"><span data-gr-seq></span><input type="hidden" name="step.code[]" value="${attr(step?.code ?? "")}">${step?.code ? `<div class="small muted rf-mono">${esc(step.code)}</div>` : ""}</td>`
      + `<td><label class="sr-only">ชื่อขั้นตอน</label>${ui.input("step.name[]", { value: name, required: true, placeholder: "ชื่อขั้นตอน", extra: `maxlength="${ctx.rules.GR_LIMITS.name}" aria-label="ชื่อขั้นตอน"` })}</td>`
      + `<td>${ui.select("step.kind[]", kinds, { value: step?.kind ?? "main", extra: 'aria-label="ประเภทขั้นตอน"' })}</td><td>${ui.select("step.active[]", [{ value: "1", label: "ใช้อยู่" }, { value: "0", label: "ไม่ใช้" }], { value: step?.active === false ? "0" : "1", extra: 'aria-label="สถานะขั้นตอน"' })}</td>`
      + `<td class="right nowrap"><button class="btn rf-btn secondary small" type="button" data-gr-move="up" aria-label="${attr(`เลื่อน ${name || "ขั้นตอนใหม่"} ขึ้น`)}">↑</button><button class="btn rf-btn secondary small" type="button" data-gr-move="down" aria-label="${attr(`เลื่อน ${name || "ขั้นตอนใหม่"} ลง`)}">↓</button>${remove}</td></tr>`;
  }
  function targetRow(ctx, target, steps) {
    const { ui } = ctx;
    return `<tr data-gr-row="target" data-gr-text="${attr(`${target?.itemCode ?? ""} ${steps.find((row) => row.code === target?.stepCode)?.name ?? ""}`.toLowerCase())}"><td>${ui.input("target.itemCode[]", { value: target?.itemCode ?? "", list: "gr-item-codes", required: true, placeholder: "รหัสชิ้นงาน", extra: 'aria-label="รหัสชิ้นงาน"' })}</td>`
      + `<td>${ui.select("target.stepCode[]", steps.map((row) => ({ value: row.code, label: row.name })), { value: target?.stepCode ?? "", placeholder: "เลือกขั้นตอน", extra: 'required aria-label="ขั้นตอน"' })}</td>`
      + `<td>${ui.input("target.perHour[]", { type: "number", value: target?.perHour ?? "", step: "any", min: 0.01, max: ctx.rules.GR_LIMITS.perHour, required: true, placeholder: "ชิ้น/ชม.", extra: 'aria-label="ชิ้นต่อชั่วโมง"' })}</td>`
      + `<td>${ui.input("target.people[]", { type: "number", value: String(target ? ctx.rules.grPeople(target.people) : 1), step: 1, min: 1, max: ctx.rules.GR_LIMITS.people, required: true, extra: 'aria-label="จำนวนคน"' })}</td>`
      + `<td class="right"><button class="btn rf-btn secondary small" type="button" data-gr-remove aria-label="ลบเป้า">ลบ</button></td></tr>`;
  }
  function settingsView(ctx) {
    const { ui, rules, data } = ctx;
    const dept = deptOf(ctx);
    if (!canLead(ctx)) return ui.card(ui.empty(`หน้านี้สำหรับหัวหน้าแผนก ${dept} และฝ่ายวางแผน`));
    const config = rules.grConfig(data, dept);
    const deptJobIds = new Set(data.jobs.filter((job) => job.dept === dept).map((job) => job.id));
    const used = new Set([...grRecordRows(data, rules, dept).map((record) => record.stepCode), ...(data.grPlans ?? []).filter((plan) => deptJobIds.has(plan.jobId)).flatMap((plan) => (plan.steps ?? []).map((step) => step.code))]);
    const codes = [...new Set([...data.jobs.filter((job) => job.dept === dept).map((job) => job.itemCode), ...config.targets.map((target) => target.itemCode)])].sort();
    const stepsCard = ui.card(`${ui.table(["ลำดับ", "ชื่อขั้นตอน", "ประเภท", "สถานะ", { label: "", className: "right" }], config.steps.map((step) => stepRow(ctx, step, used.has(step.code))), { className: "gr-settings-table" }).replace("<tbody>", '<tbody data-gr-rows="step">')}
      <template data-gr-template="step">${stepRow(ctx, null, false)}</template><div class="rf-row"><button class="btn rf-btn secondary" type="button" data-gr-add="step">เพิ่มขั้นตอน</button></div>`, { title: esc("ขั้นตอน") });
    const reasonsCard = ui.card(ui.field("เหตุผลของเสีย", `<textarea class="textarea rf-textarea" id="gr-reasons" name="reasons" rows="${Math.min(12, config.reasons.length + 2)}" required title="หนึ่งบรรทัดต่อหนึ่งเหตุผล" placeholder="หนึ่งบรรทัดต่อหนึ่งเหตุผล">${esc(config.reasons.join("\n"))}</textarea>`, { id: "gr-reasons", required: true }), { title: esc("เหตุผลของเสีย") });
    const search = `<div class="rf-row"><label class="sr-only" for="gr-target-search">ค้นหาเป้า</label><input class="input rf-input" id="gr-target-search" type="search" placeholder="ค้นหารหัสชิ้นงานหรือขั้นตอน" autocomplete="off" data-gr-target-search></div>`;
    const targetsCard = ui.card(`${search}${ui.table(["ชิ้นงาน", "ขั้นตอน", { label: "ชิ้น/ชม.", title: "เป้าที่ 100% · ต้องทำ = ชั่วโมง × เป้า" }, { label: "จำนวนคน", title: "คนที่ทำขั้นนี้พร้อมกันจนได้ตามเป้า ใช้คิดค่าแรงต่อชิ้นในโมดูลต้นทุน ไม่เปลี่ยนยอดต้องทำ" }, { label: "", className: "right" }], config.targets.map((target) => targetRow(ctx, target, config.steps)), { emptyText: "ยังไม่ได้ตั้งเป้า", className: "gr-settings-table" }).replace("<tbody>", '<tbody data-gr-rows="target">')}
      <template data-gr-template="target">${targetRow(ctx, null, config.steps)}</template><datalist id="gr-item-codes">${codes.map((code) => `<option value="${attr(code)}"></option>`).join("")}</datalist>
      <div class="rf-row"><button class="btn rf-btn secondary" type="button" data-gr-add="target">เพิ่มเป้า</button></div>`, { title: esc("เป้าชิ้นต่อชั่วโมง (ที่ 100%)"), flush: true });
    const note = config.stored ? "" : '<p class="small muted">ยังใช้ขั้นตอนและเหตุผลตั้งต้น บันทึกครั้งแรกแล้วแก้ได้ตามต้องการ</p>';
    return `<form novalidate class="gr-settings" data-rf-form="saveGrConfig"${dept === "GR" ? "" : ` data-rf-args="${attr(JSON.stringify({ dept }))}"`} data-rf-success="บันทึกตั้งค่าแล้ว {result}">${note}${stepsCard}${reasonsCard}${targetsCard}<div class="rf-row bom-step-next"><button class="btn rf-btn" type="submit">บันทึกตั้งค่า</button></div></form>`;
  }

  // ---------- หน้างาน (?job=) ----------
  function jobView(ctx, jobId) {
    const { ui, rules, data } = ctx;
    const dept = deptOf(ctx);
    const back = backLink(grUrl(ctx), "‹ งานของฉัน");
    const job = data.jobs.find((entry) => entry.id === jobId && entry.dept === dept);
    if (!job) return { html: `${back}${F.pageHead(ctx, `งานของ ${dept}`)}${ui.card(ui.empty("ไม่พบงานนี้ (อาจถูกลบหรือยังโหลดไม่เสร็จ)"))}` };
    const order = orderOf(ctx, job.orderId);
    const progress = rules.grJobProgress(data, job);
    const unit = uomText(ctx, job.uom);
    const to = targetOf(dept);
    const waiting = waitingOf(ctx, job);
    const tone = { in_progress: ["good", "กำลังทำ"], queued: ["", "รอคิว"], hold: ["bad", "พักงาน"], done: ["", "เสร็จ"] }[job.status] ?? ["", job.status];
    const facts = ui.kv([
      ["ชิ้นงาน", ui.mono(job.itemCode)],
      ["ใบสั่งผลิต", `${ui.link(job.orderId, ctx.url("orders", { sel: job.orderId }), "rf-mono")}${order?.customer ? ` <span class="small muted">${esc(order.customer)}</span>` : ""}`],
      ...(job.status === "done" ? [] : [["กำหนด", F.dueText(ctx, job.dueAt, false)]]),
      ...(progress.planned ? [] : [["แผน", esc(`${rules.fmtQty(job.qtyPlanned)} ${unit}`)]]),
      ["สถานะ", ui.badge(tone[0], tone[1])],
    ]);
    const block = ctx.helpers.grJobBlock?.(data, job, ctx.user);
    const rods = rodsOfJob(ctx, job);
    const buttons = [
      progress.planned && canRecord(ctx) && !block && mayLog(ctx, job) ? doLink(ctx, job, "btn rf-btn") : "",
      canSetSteps(ctx, job) ? ui.openButton(progress.planned ? "แก้ขั้นตอน" : "ตั้งขั้นตอน", "grSteps", { jobId: job.id }, { className: progress.planned ? "secondary" : "" }) : "",
      canRequestRods(ctx, job) && rods.length ? (rodsOnHold(ctx, job.orderId) ? holdNote(ctx, true) : ui.openButton("ขอเบิกยางเส้นยาว", "grRodRequest", { jobId: job.id }, { className: "secondary" })) : "",
      canLead(ctx) && canSendOrder(ctx, job) && waiting > 0 ? ui.openButton(`ส่งให้ ${to}`, to === "WH" ? "pkSendWh" : "grSendPk", { jobId: job.id }, { className: "secondary" }) : "",
    ].join("");
    const steps = progress.planned
      ? ui.card(ui.table(["ขั้นตอน", { label: "ทำแล้ว / ต้องทำ", className: "right" }, { label: "เสีย", className: "right" }, { label: "ชม.", className: "right", title: "ชั่วโมงทำงานรวม" }],
        progress.steps.map((step, index) => `<tr${index === progress.steps.length - 1 ? ` title="${attr("ขั้นสุดท้าย ยอดดีของขั้นนี้เป็นยอดของงาน")}"` : ""}><td>${esc(step.name)}${step.kind === "side" ? ` <span class="small muted">${esc(rules.GR_STEP_KIND_LABEL.side)}</span>` : ""}${ui.progress(step.good, step.qtyTarget, step.done ? "good" : "")}</td><td class="right rf-mono">${esc(`${rules.fmtQty(step.good)} / ${rules.fmtQty(step.qtyTarget)}`)}</td><td class="right rf-mono">${esc(rules.fmtQty(step.reject))}</td><td class="right rf-mono">${esc(rules.fmtNum(step.hours))}</td></tr>`)), { title: esc("ขั้นตอนของงาน"), flush: true })
      : ui.card(ui.callout("info", num(job.qtyDone) > 0 || num(job.qtyReject) > 0
        ? esc(`งานนี้รายงานยอดแบบเดิม ได้แล้ว ${rules.fmtQty(job.qtyDone)} จาก ${rules.fmtQty(job.qtyPlanned)} ${unit}${num(job.qtyReject) ? ` · เสีย ${rules.fmtQty(job.qtyReject)}` : ""} (ตั้งขั้นตอนไม่ได้)`)
        : esc(`ยังไม่ได้ตั้งขั้นตอน หัวหน้าแผนก ${dept} หรือฝ่ายวางแผนตั้งขั้นตอนก่อน แล้วจึงบันทึกผลรายวันได้`)), { title: esc("ขั้นตอนของงาน") });
    // ยางเส้นยาว: ต่อรหัส ได้จาก SR / ต้องใช้ และล็อตที่ได้ · คำขอของงานนี้ทั้งหมด (ยกเลิกได้ถ้ายังเปิด)
    const rodRows = rods.map((row) => `<tr><td>${ui.mono(row.code)}</td><td class="right rf-mono">${row.need ? esc(`${rules.fmtQty(row.need.issued)}/${rules.fmtQty(row.need.need)} ${uomText(ctx, row.need.uom)}`) : dash}</td><td>${lotList(ctx, job.orderId, row.code, row.need?.uom ?? "")}</td></tr>`);
    const requests = (data.rodRequests ?? []).filter((request) => request.jobId === job.id).sort((a, b) => num(b.createdAt) - num(a.createdAt));
    const requestRows = requests.map((request) => {
      const state = requestState(ctx, request);
      const cancel = canCancelRequest(ctx, request) && state.status === "open" ? ui.openButton("ยกเลิกคำขอ", "grRodCancel", { requestId: request.id }, { className: "secondary small" }) : "";
      return `<tr${state.status === "cancelled" ? ' class="muted"' : ""}><td class="nowrap small">${esc(rules.fmtDateTime(request.createdAt))}</td><td>${ui.mono(request.itemCode)}${request.note ? `<div class="small muted">${esc(request.note)}</div>` : ""}</td><td class="right rf-mono">${esc(rules.fmtQty(request.qty))}</td><td>${ui.badge(state.status === "open" ? "warn" : state.status === "covered" ? "good" : "", rules.GR_REQUEST_STATUS_LABEL[state.status] ?? state.status)}${state.status === "cancelled" && request.cancelReason ? `<div class="small muted">${esc(request.cancelReason)}</div>` : ""}</td><td class="small">${esc(request.createdBy ?? "")}</td><td class="right">${cancel}</td></tr>`;
    });
    const rodsCard = rods.length || requests.length
      ? ui.card(`${ui.table(["เส้นยาง", { label: "ได้จาก SR / ต้องใช้", className: "right" }, { label: "ล็อตที่ได้", title: "ชี้ที่เลขล็อตเพื่อดูจำนวนและเวลาที่ SR จ่าย" }], rodRows, { emptyText: "งานนี้ไม่มียางเส้นยาวใน BOM ของใบ" })}${requests.length ? ui.table(["เวลาขอ", "เส้นยาง", { label: "ขอ", className: "right" }, "สถานะ", "ผู้ขอ", ""], requestRows) : ""}`, { title: esc("ยางเส้นยาว"), flush: true })
      : "";
    const sends = (data.grHandovers ?? []).filter((row) => row.jobId === job.id).sort((a, b) => num(b.sentAt) - num(a.sentAt));
    // ยอดส่งแต่ละครั้งและสถานะอยู่ในตาราง จึงบอกเฉพาะส่วนที่ยังไม่ได้ส่ง (ไม่ซ้ำผลรวมของตาราง)
    const pkFacts = ui.kv([["ยังไม่ได้ส่ง", esc(`${rules.fmtQty(waiting)} ${unit}`)]]);
    const pkCard = progress.planned || num(job.qtyDone) > 0 || sends.length ? ui.card(`<div class="rf-card-pad">${pkFacts}</div>${sends.length ? ui.table(handoverHead(false), handoverRows(ctx, sends, { showJob: false })) : ""}`, { title: esc(`ส่งให้ ${to}`), flush: true }) : "";
    // PT / BG: วัตถุดิบที่ ST จ่ายให้ใบนี้ · PK: ความพร้อมของที่ต้องรับ (modules/dept-pages.js)
    const deptCards = root.MNP_DEPT_PAGES?.jobCards?.(ctx, job) ?? "";
    const records = (data.grRecords ?? []).filter((record) => record.jobId === job.id).sort(byNewest);
    const { shown, more } = F.limited(ctx, records);
    const recordsCard = progress.planned || records.length ? ui.card(`${ui.table(recordHead(), recordRows(ctx, shown, { showJob: false }), { emptyText: "ยังไม่มีผลรายวันของงานนี้" })}${more}`, { title: esc("ผลรายวันของงานนี้"), flush: true }) : "";
    return { html: `${back}${F.pageHead(ctx, job.name, `${buttons}${syncLine()}`)}<div class="sr-lot">${ui.card(facts, { className: "sr-lot-facts" })}${steps}</div>${deptCards}${rodsCard}${pkCard}${recordsCard}` };
  }

  // ---------- งานที่ได้รับมอบ: "งานของฉัน" ของพนักงานแผนก GR / PT / BG / PK (20270302010000_bom_gr_assignments.sql) ----------
  // อยู่บนสุดของหน้า "งานของฉัน": ทีละงาน (‹ › · ?a=<เลขมอบหมาย>) · เรียงเก่าก่อน (งานที่ยกมาจากวันก่อนขึ้นก่อน) · ผู้ทำรายงานได้เกินยอดที่มอบ (ทำเร็วกว่าเป้า)
  // บันทึกด้วย action addGrRecord เดิม (ผู้ทำ = ตัวเอง วันที่ = วันนี้) · ยอดที่ยังไม่ครบยกไปวันถัดไปกับผู้ทำคนเดิมจนครบยอดหรือหัวหน้ายกเลิก
  const hhmm = (ms) => { const d = new Date(Number(ms) || 0); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  // งานที่ได้รับมอบของฉัน (หน้าจอ "งานของฉัน" ของต้นแบบ A): เริ่มงาน / พักงาน → ส่งงาน (ดี / เสีย + เหตุผลแบบปุ่ม) · ชั่วโมงระบบนับจากเวลาเริ่มถึงพัก (20270303010000)
  // ส่งงานกดได้หลังกดเริ่มงานแล้วเท่านั้น · ส่งครบยอดที่มอบ = หยุดนับเวลาและรอหัวหน้ายืนยันปิด (แสดงต่อจนหัวหน้าปิด ไม่มีปุ่ม)
  const workState = (ctx, a, ix) => {
    const { rules } = ctx;
    if (ix.isWaiting(a)) return { key: "wait", tag: tag("good", "check", "ส่งครบแล้ว รอหัวหน้ายืนยันปิด") };
    if (rules.grWorkRunning(a)) {
      const five = rules.grWorkEnd(a.runSince);
      // ไม่ได้กดพัก: นาฬิกาหยุดเองที่ 17:00 (OT = เที่ยงคืน) · แถวยังไม่ปิดช่วงจนกว่าจะกดเริ่ม / ส่งงาน
      if (!rules.grWorkLive(a, ctx.now)) return { key: "pause", tag: tag("warn", "history", `หยุดเวลาอัตโนมัติ ${a.runOt ? "24:00" : "17:00"}`, "ไม่ได้กดพักงาน ระบบจึงหยุดนับเวลาให้") };
      if (ctx.now >= five) return { key: "run", tag: tag("info", "clock", `กำลังทำ OT ตั้งแต่ ${hhmm(Math.max(a.runSince, five))}`) };
      return { key: "run", tag: tag("info", "clock", `กำลังทำ ตั้งแต่ ${hhmm(a.runSince)}`) };
    }
    if (rules.grWorkStarted(a)) return { key: "pause", tag: tag("warn", "history", "พักงานอยู่") };
    return { key: "new", tag: tag("", "info", "ยังไม่เริ่มงาน") };
  };
  // เวลาทำงาน "0 วัน 1 ชม. 38 นาที 25 วินาที" (เจ้าของสั่ง 2026-12-23) · live = แถวมอบที่กำลังนับ: bindClocks เดินวินาทีให้
  const clockParts = (rules, seconds) => rules.grClockParts(seconds).map(([value, unit]) => `<span class="gra-clock-part"><b class="rf-mono">${esc(value)}</b> <small>${esc(unit)}</small></span>`).join(" ");
  const recordTime = (rules, record) => rules.grClock(Math.round(num(record.hours) * 3600));
  // OT ของพนักงานรายวัน (แถวมอบทุกสถานะของแผนกนี้): [{ date, sec, open: แถวที่มี OT และยังไม่ยืนยัน, confirmedBy }] เก่าก่อน
  function otOf(ctx, workerId, dept) {
    const { rules, data } = ctx;
    const days = new Map();
    for (const row of data.grAssignments ?? []) {
      if (row.workerId !== workerId || rules.grAssignmentDept(data, row) !== dept) continue;
      for (const day of rules.grOtDays(row, ctx.now)) {
        if (!(day.sec > 0) && !day.confirmedAt) continue; // กด ทำ OT ไว้ ยังไม่มีเวลา OT
        const entry = days.get(day.date) ?? { date: day.date, sec: 0, open: [], confirmedBy: "" };
        entry.sec += day.sec;
        if (day.confirmedAt) entry.confirmedBy = day.confirmedBy || entry.confirmedBy || "หัวหน้า";
        else if (day.sec > 0) entry.open.push(row);
        days.set(day.date, entry);
      }
    }
    return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
  }
  // ปุ่มยืนยัน OT หนึ่งคนหนึ่งวัน · วันนี้ = รวมงานที่เปิดอยู่ทุกงานของคนนั้น (ครอบคลุม OT ที่ยังไม่ได้ทำ)
  function otButton(ctx, person, date, openRows, dept) {
    const { ui, rules, data } = ctx;
    const today = todayOf(ctx);
    const rest = date === today ? (data.grAssignments ?? []).filter((row) => row.workerId === person.id && row.status === "open" && rules.grAssignmentDept(data, row) === dept
      && !openRows.includes(row) && !(row.otDays ?? []).some((day) => day.date === date && day.confirmedAt)) : [];
    const rows = [...openRows, ...rest].slice(0, 50).map((row) => ({ id: row.id, workDate: date }));
    if (!rows.length) return "";
    // OT ของหัวหน้าแผนกเอง: ผู้จัดการโรงงานยืนยัน (ctx.helpers.canConfirmGrOt)
    if (![...openRows, ...rest].every((row) => ctx.helpers.canConfirmGrOt(data, ctx.user, row))) return openRows.length ? tag("warn", "history", "รอผู้จัดการโรงงานยืนยัน") : "";
    const early = !openRows.length;
    return ui.button(early ? "ยืนยัน OT วันนี้ล่วงหน้า" : "ยืนยัน OT", { action: "confirmGrOt", args: { rows }, className: early ? "secondary small" : "small", success: "ยืนยัน OT ของ {result} แล้ว",
      confirmText: `ยืนยัน OT ของ ${person.name} ${early ? "วันนี้ล่วงหน้า" : `วันที่ ${dayText(ctx, date)}`}? ${date === today ? "ครอบคลุม OT ของงานที่เปิดอยู่ทั้งวันนี้" : "ยืนยันแล้วย้อนไม่ได้"}`, ariaLabel: `ยืนยัน OT ${person.name}` });
  }
  // หัวหน้า / ฝ่ายวางแผน: OT ที่ทำแล้วและยังไม่ยืนยัน ทุกคนทุกวันของแผนก
  function otPanel(ctx) {
    const { rules, data } = ctx;
    if (!canAssign(ctx)) return "";
    const dept = deptOf(ctx);
    const people = new Map((data.grAssignments ?? []).map((row) => [row.workerId, row.workerName || row.workerId]));
    const rows = [...people].flatMap(([id, name]) => otOf(ctx, id, dept).filter((day) => day.open.length).map((day) => ({ id, name, day })))
      .sort((a, b) => a.day.date.localeCompare(b.day.date) || a.name.localeCompare(b.name, "th"));
    if (!rows.length) return "";
    return `<section class="card rf-card gra-close" aria-label="OT ที่รอยืนยัน"><h2 class="bom-h3">${esc(`รอยืนยัน OT ${rows.length} รายการ`)}</h2><ul class="gra-list">${rows.map(({ id, name, day }) =>
      `<li><span><b>${esc(name)}</b><small>${esc(`${dayText(ctx, day.date)} · ${rules.grClock(day.sec)}`)}</small></span>${otButton(ctx, { id, name }, day.date, day.open, dept)}</li>`).join("")}</ul></section>`;
  }
  function myPanel(ctx) {
    const { ui, rules, data, user } = ctx;
    if (!user?.id) return "";
    const ix = ixOf(ctx);
    const dept = deptOf(ctx);
    const live = (row) => { const job = data.jobs.find((entry) => entry.id === row.jobId); return job && job.dept === dept && isActive(ctx, job); };
    const mine = [...rules.grOpenAssignments(data, user?.id, ix), ...ix.waitingOf(user.id)].filter(live);
    if (!mine.length) return staffOnly(ctx) && canRecord(ctx) ? ui.card(ui.empty(`วันนี้ยังไม่มีงานที่มอบหมายให้คุณ รอหัวหน้าแผนก ${dept} มอบหมาย`)) : "";
    const index = Math.max(0, mine.findIndex((row) => row.id === ctx.params.get("a")));
    const a = mine[index];
    const job = data.jobs.find((entry) => entry.id === a.jobId);
    const config = rules.grConfig(data, dept);
    const unit = uomText(ctx, job.uom);
    const today = todayOf(ctx);
    const per = rules.grTarget(config, job.itemCode, a.stepCode);
    const stepName = rules.grStepName(config, a.stepCode);
    const left = rules.grAssignmentLeft(data, a, ix);
    const good = rules.grAssignmentGood(data, a, ix);
    const state = workState(ctx, a, ix);
    const mineToday = rules.grActiveRecords(data, job.id).filter((record) => record.stepCode === a.stepCode && record.workerId === user.id && record.workDate === today).sort((x, y) => num(y.createdAt) - num(x.createdAt));
    const goodToday = mineToday.reduce((sum, record) => sum + num(record.good), 0);
    // จังหวะเทียบเป้า: ของดีวันนี้ ÷ เวลาทำงานจริงของวันนี้ (ชั่วโมงของผลที่ส่งแล้ว + ช่วงที่ยังไม่ได้ส่ง)
    const hoursToday = mineToday.reduce((sum, record) => sum + num(record.hours), 0) + rules.grBillSeconds(a, ctx.now) / 3600;
    const pace = hoursToday > 0 ? Math.round((goodToday / hoursToday) * 10) / 10 : 0;
    const paceTag = per && goodToday > 0 ? (pace >= per ? tag("good", "check", `ทำได้ ${rules.fmtQty(pace)}/ชม. ตามเป้า`) : tag("warn", "warning", `ทำได้ ${rules.fmtQty(pace)}/ชม. ต่ำกว่าเป้า`)) : "";
    // ของที่ขั้นก่อนส่งมาให้ทำตอนนี้ (บอกเฉย ๆ ไม่ห้ามรายงานเกิน · ขั้นแรกไม่มีขั้นก่อน)
    const progress = rules.grJobProgress(data, job);
    const at = progress.steps.findIndex((step) => step.code === a.stepCode);
    const ready = at > 0 ? Math.max(0, progress.steps[at - 1].good - progress.steps[at].good - progress.steps[at].reject) : null;
    const sofar = good > goodToday ? `ทำแล้วรวม ${rules.fmtQty(good)} ${unit} ตั้งแต่วันที่มอบ` : "";
    const nav = (to, label, arrow) => (to ? `<a class="gra-nav-btn" href="${attr(grUrl(ctx, { a: to.id }))}" aria-label="${attr(label)}">${arrow}</a>` : `<span class="gra-nav-btn is-off" aria-hidden="true">${arrow}</span>`);
    const together = rules.grAssignmentsOf(data, { jobId: job.id, stepCode: a.stepCode }).filter((row) => row.status === "open" && (rules.grAssignmentOpen(data, row, ix) || row.assignedDate === today));
    const crew = together.length > 1
      ? `<section class="gra-sec"><h3>${esc(`ทำร่วมกัน ${together.length} คน`)}</h3><ul class="gra-list">${together.map((row) => `<li><span>${esc(row.workerName || row.workerId)}${row.workerId === user.id ? ` <small>(ฉัน)</small>` : ""}</span><b class="rf-mono">${esc(`${rules.fmtQty(rules.grAssignmentGood(data, row, ix))}/${rules.fmtQty(row.qty)}`)}</b></li>`).join("")}</ul></section>` : "";
    const logs = mineToday.length
      ? `<section class="gra-sec"><h3>ที่ฉันส่งวันนี้</h3><ul class="gra-list">${mineToday.map((record) => {
        const who = `${hhmm(record.createdAt)} ${stepName}`;
        const buttons = ctx.helpers.grRecordBlock?.(data, user, record, ctx.now) ? "" : `${ui.openButton("แก้ไข", "grRecordEdit", { recordId: record.id }, { className: "secondary small", ariaLabel: `แก้ไขผล ${who}` })}${ui.openButton("ยกเลิก", "grRecordVoid", { recordId: record.id }, { className: "secondary small", ariaLabel: `ยกเลิกผล ${who}` })}`;
        return `<li><span class="rf-mono">${esc(hhmm(record.createdAt))}</span><span>${esc(`ดี ${rules.fmtQty(record.good)}`)}${num(record.reject) ? esc(` · เสีย ${rules.fmtQty(record.reject)}${record.reason ? ` (${record.reason})` : ""}`) : ""}</span><span class="rf-mono">${esc(recordTime(rules, record))}</span><span class="gra-row-actions">${buttons}</span></li>`;
      }).join("")}</ul></section>` : "";
    const kpi = (label, value, note = "") => `<div class="gra-kpi-tile"><small>${esc(label)}</small><b>${value}</b>${note ? `<small>${esc(note)}</small>` : ""}</div>`;
    const carried = rules.grAssignmentCarried(data, a, today, ix);
    // เริ่ม / พักงาน: ปุ่มเดียวสลับตามสถานะ · เวลาทำงานรวมของงานนี้ (ทุกวัน) อยู่ข้างปุ่ม
    const worked = rules.grWorkSeconds(a, ctx.now);
    const ticking = state.key === "run" ? ` data-gra-clock="${attr(JSON.stringify({ runSince: a.runSince, runOt: Boolean(a.runOt), workedSec: num(a.workedSec) }))}"` : "";
    const clock = rules.grWorkStarted(a) ? `<span class="gra-clock" role="timer" title="${attr("เวลาทำงานรวมของงานนี้ ไม่นับช่วงที่พักและพักเที่ยง 12:00–13:00 · 1 วัน = 8 ชม.ทำงาน")}">${ic("clock")}<span class="gra-clock-parts"${ticking}>${clockParts(rules, worked)}</span></span>` : "";
    // OT: ปุ่มเปิด OT ล่วงหน้าตั้งแต่ 16:00 (ไม่กด = นาฬิกาหยุดเองที่ 17:00) · เริ่มงานหลัง 17:00 = OT เอง
    const five = rules.grWorkEnd(ctx.now);
    const otToggle = state.key !== "run" || ctx.now >= five ? "" : a.runOt ? tag("info", "clock", "ทำ OT ต่อหลัง 17:00")
      : ctx.now >= five - 3600000 ? ui.button("ทำ OT ต่อหลัง 17:00", { action: "startGrOt", args: { id: a.id }, className: "secondary", success: "เปิด OT แล้ว นาฬิกาจะไม่หยุดที่ 17:00", ariaLabel: `ทำ OT ${stepName} ${job.name}` }) : "";
    const boss = ctx.helpers.isGrHeadWorker(data, a) ? "ผู้จัดการโรงงาน" : "หัวหน้า";
    const otLines = rules.grOtDays(a, ctx.now).filter((day) => (day.date === today && (day.sec > 0 || day.confirmedAt)) || (day.sec > 0 && !day.confirmedAt))
      .map((day) => `<div class="gra-ot"><span>${esc(`OT ${day.date === today ? "วันนี้" : dayText(ctx, day.date)}`)}</span>${day.sec > 0 ? `<span class="rf-mono"${ticking && day.date === today ? ` data-gra-ot="${attr(num((a.otDays ?? []).find((entry) => entry.date === today)?.sec))}"` : ""}>${esc(rules.grClock(day.sec))}</span>` : ""}${day.confirmedAt ? tag("good", "check", `${boss}ยืนยันแล้ว`) : tag("warn", "history", `รอ${boss}ยืนยัน`)}</div>`).join("");
    const toggle = state.key === "run"
      ? ui.button("พักงาน", { action: "pauseGrWork", args: { id: a.id }, className: "secondary gra-work-btn", success: "พักงานแล้ว", ariaLabel: `พักงาน ${stepName} ${job.name}` })
      : state.key === "wait" ? "" : ui.button(ctx.now >= five ? "เริ่มทำ OT" : "เริ่มงาน", { action: "startGrWork", args: { id: a.id }, className: "gra-work-btn", success: "เริ่มงานแล้ว", ariaLabel: `เริ่มงาน ${stepName} ${job.name}` });
    const workRow = `<div class="gra-work" data-gra-work="${attr(state.key)}">${state.tag}${clock}${otToggle}${toggle}${otLines}</div>`;
    // ส่งงาน: ดี / เสีย + เหตุผลแบบปุ่ม (เลือกได้หนึ่งข้อ เปิดเมื่อมีของเสีย) · ปิดไว้จนกว่าจะกดเริ่มงานครั้งแรก
    const started = rules.grWorkStarted(a);
    const reasonButtons = `<fieldset class="gra-why" data-gr-reason hidden><legend>เสียเพราะอะไร <span class="field-required">(จำเป็น)</span></legend><div class="gra-why-grid">${config.reasons.map((text, i) => `<label class="gra-why-opt"><input type="radio" name="reason" value="${attr(text)}" id="gra-why-${i}"><span>${esc(text)}</span></label>`).join("")}</div></fieldset>`;
    const form = state.key === "wait" ? `<p class="gra-done-note">${esc(`ส่งครบ ${rules.fmtQty(a.qty)} ${unit}แล้ว หัวหน้าแผนก ${dept} จะกดยืนยันปิดงานนี้`)}</p>`
      : `<form novalidate class="gra-report" data-rf-form="submitGrWork" data-rf-args="${attr(JSON.stringify({ id: a.id }))}" data-rf-success="ส่งงาน {result} แล้ว">
        <div class="gra-ent">${ui.field(`ดี (${unit})`, ui.input("good", { type: "number", step: 1, min: 0, max: rules.GR_LIMITS.qty, placeholder: "0", id: "gra-good", extra: `inputmode="numeric" autocomplete="off" data-gr-good${started ? "" : " disabled"}` }), { id: "gra-good" })}
          ${ui.field(`เสีย (${unit})`, ui.input("reject", { type: "number", step: 1, min: 0, max: rules.GR_LIMITS.qty, value: 0, id: "gra-reject", extra: `inputmode="numeric" autocomplete="off" data-gr-reject${started ? "" : " disabled"}` }), { id: "gra-reject" })}</div>
        ${reasonButtons}
        <div class="gra-save-row"><button class="btn rf-btn gra-save" type="submit"${started ? "" : " disabled"}>ส่งงาน</button>${started ? "" : `<small class="muted">กด เริ่มงาน ก่อน จึงส่งงานได้</small>`}${ready === null ? "" : `<small class="muted" title="${attr("ของที่ขั้นก่อนหน้าทำเสร็จแล้วแต่ขั้นนี้ยังไม่ได้บันทึก (ดีของขั้นก่อน − ดีและเสียของขั้นนี้) บอกให้ทราบ ไม่ได้จำกัดยอดที่ส่งได้")}">${esc(`มีของให้ทำตอนนี้ ${rules.fmtQty(ready)} ${unit}`)}</small>`}</div></form>`;
    return `<article class="card rf-card gra-panel" aria-label="${attr(`งานที่ได้รับมอบ ${stepName} ${job.name}`)}">
      <div class="gra-panel-top"><span class="gra-panel-due">${F.dueText(ctx, job.dueAt, false)}${carried ? tag("warn", "history", `ยกมาจาก ${dayText(ctx, a.assignedDate)}`, "ยังทำไม่ครบยอดที่มอบ ยกมาให้ทำต่อ") : ""}</span>
        <nav class="gra-nav" aria-label="สลับงานที่ได้รับมอบ">${nav(mine[index - 1], "งานก่อนหน้า", "‹")}<span class="gra-nav-text">${esc(`งาน ${index + 1} จาก ${mine.length}`)}</span>${nav(mine[index + 1], "งานถัดไป", "›")}</nav></div>
      <div class="gra-panel-title"><h2>${esc(stepName)}</h2><p>${esc(job.name)}</p><small>${esc(`${job.itemCode} · ใบ ${job.orderId}`)}</small></div>
      ${workRow}
      <div class="gra-kpi">${kpi("เป้าหมาย/ชม. (100%)", per ? esc(rules.fmtQty(per)) : '<span class="gra-na">ยังไม่ตั้งเป้า</span>')}${kpi("ต้องทำได้/วัน", esc(rules.fmtQty(left)), `จากที่มอบ ${rules.fmtQty(a.qty)}`)}${kpi("ทำแล้ววันนี้", esc(rules.fmtQty(goodToday)))}</div>
      <div class="gra-progress">${ui.progress(good, a.qty, good >= a.qty ? "good" : "")}${sofar || paceTag ? `<div class="gra-progress-line"><span>${esc(sofar)}</span>${paceTag}</div>` : ""}</div>
      ${form}
      ${crew}${logs}</article>`;
  }
  // รอหัวหน้ายืนยันปิด (หัวหน้าของแผนก / ฝ่ายวางแผน): งานที่พนักงานส่งครบยอดแล้ว · กดยืนยันปิดทีละงาน
  function closePanel(ctx) {
    const { ui, rules, data } = ctx;
    if (!canAssign(ctx)) return "";
    const ix = ixOf(ctx);
    const dept = deptOf(ctx);
    const config = rules.grConfig(data, dept);
    const rows = ix.waitingOf().map((row) => ({ row, job: data.jobs.find((entry) => entry.id === row.jobId) })).filter(({ job }) => job && job.dept === dept && isActive(ctx, job));
    if (!rows.length) return "";
    const items = rows.map(({ row, job }) => {
      const stepName = rules.grStepName(config, row.stepCode);
      const good = rules.grAssignmentGood(data, row, ix);
      const done = rules.grAssignmentDone(data, row, ix);
      return `<li><span><b>${esc(row.workerName || row.workerId)}</b> ${esc(`${stepName} · ${job.name}`)}<small>${esc(`ใบ ${job.orderId} · ดี ${rules.fmtQty(good)}${done > good ? ` เสีย ${rules.fmtQty(done - good)}` : ""} จากที่มอบ ${rules.fmtQty(row.qty)}`)}</small></span>${ui.button("ยืนยันปิด", { action: "closeGrAssignment", args: { id: row.id }, className: "small", success: "ปิดงาน {result} แล้ว", ariaLabel: `ยืนยันปิดงาน ${row.workerName} ${stepName} ${job.name}` })}</li>`;
    }).join("");
    return `<section class="card rf-card gra-close" aria-label="งานที่รอยืนยันปิด"><h2 class="bom-h3">${esc(`รอยืนยันปิด ${rows.length} งาน`)}</h2><ul class="gra-list">${items}</ul></section>`;
  }

  // ---------- มอบหมายงาน (?tab=assign · หัวหน้าของแผนก / ฝ่ายวางแผน · GR / PT / BG / PK) ----------
  // 1 สินค้า (Item = สินค้าสำเร็จรูปของใบ ค้นหาได้ ทีละ 100) → 2 ชิ้นงาน (Part = งานของแผนกในสินค้านั้น) → 3 ขั้นตอน (ของงานนั้น) → 4 คนทำ (เป้า/ชม. ของขั้น + หนึ่งคนขึ้นไปพร้อมจำนวนชิ้นรายคน)
  // เจ้าของสั่ง 2026-12-22: จำนวนรายคนหัวหน้ากรอก (เลือกคนเดียว = ระบบใส่ยอดที่ยังไม่ได้มอบให้ · หลายคน = ไม่ใส่ให้) เกินยอดของใบได้ (ทำเผื่อสต็อก)
  //   เป้า/ชม. หนึ่งค่าของขั้น ตั้งต้นจากเป้าในตั้งค่า หรือเป้าของการมอบครั้งก่อน (rules.grAssignTarget) แก้ได้ ไม่มี = ต้องกรอก · มอบแล้วเป็นเป้ามาตรฐานใหม่ของรหัสชิ้น × ขั้น
  //   ชั่วโมงตามแผนรายคน = จำนวน ÷ เป้า (ระบบคิด แสดงอย่างเดียว · rules.grAssignCheck ชุดเดียวกับ action) · เกิน 8 ชม./วันได้ (OT) แค่เตือน
  // ลิงก์เลือกขั้น 1-3 พา it / j / s ไปใน URL · ขั้น 4 เป็นฟอร์ม คำนวณสดด้วย bindAssign
  const fgCodesOf = (job) => (job.fgCodes?.length ? job.fgCodes : [job.itemCode]);
  const assignUrl = (ctx, query = {}) => grUrl(ctx, { tab: "assign", q: ctx.q || null, ...query });
  function assignBlock(ctx, job) {
    const { rules, data } = ctx;
    if (rodsOnHold(ctx, job.orderId)) return ctx.helpers.SALES_PENDING_SHORT;
    if (job.status === "hold") return "พักงาน";
    if (job.status === "done") return "เสร็จแล้ว";
    return planSteps(ctx, job).some(([code]) => (rules.grStepRemaining(data, job.id, code, ixOf(ctx)) ?? 0) >= 1) ? "" : "มอบครบทุกขั้นแล้ว";
  }
  function assignView(ctx) {
    const { ui, rules, data, q } = ctx;
    const dept = deptOf(ctx);
    if (!canAssign(ctx)) return ui.card(ui.empty(`หน้านี้สำหรับหัวหน้าแผนก ${dept} และฝ่ายวางแผน`));
    const config = rules.grConfig(data, dept);
    const jobs = data.jobs.filter((job) => job.dept === dept && ACTIVE.includes(orderOf(ctx, job.orderId)?.status) && rules.grPlanOf(data, job.id));
    const nameOf = (code) => ctx.helpers.itemOf?.(data, code)?.name ?? "";
    const byItem = new Map();
    for (const job of jobs) {
      for (const code of fgCodesOf(job)) {
        const row = byItem.get(code) ?? { code, jobs: [], due: Infinity };
        row.jobs.push(job);
        if (job.status !== "done" && job.status !== "hold") row.due = Math.min(row.due, num(job.dueAt) || Infinity);
        byItem.set(code, row);
      }
    }
    const picked = jobs.find((job) => job.id === ctx.params.get("j")) ?? null;
    const itemCode = ctx.params.get("it") || (picked ? fgCodesOf(picked)[0] : "");
    const job = picked && fgCodesOf(picked).includes(itemCode) ? picked : null;

    // 1. สินค้า
    const items = [...byItem.values()].filter((row) => row.code === itemCode || F.includesText(`${row.code} ${nameOf(row.code)} ${row.jobs.map((entry) => `${entry.name} ${entry.itemCode} ${entry.orderId}`).join(" ")}`, q))
      .sort((a, b) => (a.due === b.due ? 0 : a.due < b.due ? -1 : 1) || a.code.localeCompare(b.code));
    const itemChips = items.map((row) => {
      const on = row.code === itemCode;
      const open = row.jobs.filter((entry) => entry.status !== "done").length;
      return `<a class="gra-chip${on ? " is-on" : ""}" href="${attr(assignUrl(ctx, { it: row.code }))}"${on ? ' aria-current="true"' : ""}>${on ? ic("check") : ""}<span class="gra-chip-main rf-mono">${esc(row.code)}</span>${nameOf(row.code) ? `<small>${esc(nameOf(row.code))}</small>` : ""}<small>${esc(`${open} งานค้าง`)}</small></a>`;
    });
    const { shown: itemShown, more: itemMore } = F.limited(ctx, itemChips);
    const itemsSec = `<section class="gra-sec"><h3>1. สินค้า (Item)</h3>${F.searchForm(ctx, "ค้นหาสินค้า ชิ้นงาน หรือเลขใบ")}${itemShown.length ? `<div class="gra-chips">${itemShown.join("")}</div>${itemMore}` : `<p class="muted">${esc(q ? "ไม่พบสินค้าที่ค้นหา" : `ยังไม่มีงาน ${dept} ที่ตั้งขั้นตอนแล้วในใบที่กำลังผลิต`)}</p>`}</section>`;

    // 2. ชิ้นงาน
    let partsSec = "";
    if (itemCode && byItem.has(itemCode)) {
      const parts = byItem.get(itemCode).jobs.map((entry) => ({ entry, why: assignBlock(ctx, entry) }))
        .sort((a, b) => Number(Boolean(a.why)) - Number(Boolean(b.why)) || num(a.entry.dueAt) - num(b.entry.dueAt) || String(a.entry.id).localeCompare(String(b.entry.id)));
      const cards = parts.map(({ entry, why }) => {
        const on = job?.id === entry.id;
        const body = `<span class="gra-part-name">${on ? ic("check") : ""}<span>${esc(entry.name)}</span></span><small>${esc(`${entry.itemCode} · ใบ ${entry.orderId}`)}</small>${why ? tag("warn", "warning", why) : `<small>${F.dueText(ctx, entry.dueAt, false)}</small>`}`;
        return why ? `<span class="gra-part is-off" aria-disabled="true">${body}</span>` : `<a class="gra-part${on ? " is-on" : ""}" href="${attr(assignUrl(ctx, { it: itemCode, j: entry.id }))}"${on ? ' aria-current="true"' : ""}>${body}</a>`;
      });
      const { shown, more } = F.limited(ctx, cards);
      partsSec = `<section class="gra-sec"><h3>2. ชิ้นงาน (Part)</h3><div class="gra-parts">${shown.join("")}</div>${more}</section>`;
    }

    // 3. ขั้นตอน
    let stepsSec = "";
    let step = null;
    if (job) {
      const options = planSteps(ctx, job).map(([code, name]) => ({ code, name, left: rules.grStepRemaining(data, job.id, code, ixOf(ctx)) ?? 0, need: num(rules.grPlanOf(data, job.id)?.steps?.find((entry) => entry.code === code)?.qtyTarget), per: rules.grTarget(config, job.itemCode, code) }));
      step = options.find((row) => row.code === ctx.params.get("s") && row.left >= 1) ?? options.find((row) => row.left >= 1) ?? null;
      // มอบหมายเสร็จสิ้น (เฉพาะ GR · การเลือกขั้นของ PT / BG / PK รอเจ้าของกำหนด): มีขั้นที่มอบแล้วและขั้นที่ไม่เคยมอบ · ขั้นที่มอบบางส่วน (short) คงอยู่ บอกยอดที่ขาด มอบเพิ่มทีหลังได้
      const finish = assignBlock(ctx, job) ? null : rules.grFinishPlan(data, job, ixOf(ctx));
      const started = new Set((finish?.keep ?? []).map((entry) => entry.code));
      const finishButton = job.dept === "GR" && finish?.keep.length && finish.drop.length ? ui.openButton("มอบหมายเสร็จสิ้น", "grAssignFinish", { jobId: job.id }, { className: "secondary gra-finish" }) : "";
      stepsSec = `<section class="gra-sec"><h3>3. ขั้นตอน</h3><div class="gra-chips">${options.map((row) => {
        const on = row.code === step?.code;
        const off = row.left < 1;
        const body = `${on ? ic("check") : ""}<span class="gra-chip-main">${esc(row.name)}</span><small>${esc(off ? "มอบครบแล้ว" : `${started.has(row.code) ? `ยังขาด ${rules.fmtQty(row.left)} จาก ${rules.fmtQty(row.need)} ${uomText(ctx, job.uom)}` : `ยังไม่มอบ ${rules.fmtQty(row.left)} ${uomText(ctx, job.uom)}`} · ${row.per ? `เป้า ${rules.fmtQty(row.per)}/ชม.` : "ยังไม่ตั้งเป้า"}`)}</small>`;
        return off ? `<span class="gra-chip is-off" aria-disabled="true">${body}</span>` : `<a class="gra-chip${on ? " is-on" : ""}" href="${attr(assignUrl(ctx, { it: itemCode, j: job.id, s: row.code }))}"${on ? ' aria-current="true"' : ""}>${body}</a>`;
      }).join("")}${finishButton}</div></section>`;
    }

    // 4. คนทำ
    let peopleSec = "";
    if (job && step) {
      const unit = uomText(ctx, job.uom);
      const roster = rules.stepWorkers(data, dept);
      const load = Object.fromEntries(roster.map((worker) => [worker.id, rules.grWorkerHours(data, worker.id, ixOf(ctx))]));
      const day = rules.GR_DAY_HOURS;
      const stored = rules.grTarget(config, job.itemCode, step.code);
      const start = rules.grAssignTarget(data, config, job.itemCode, step.code);
      const people = roster.map((worker, index) => {
        const busy = rules.grAssignmentsOf(data, { workerId: worker.id, jobId: job.id, stepCode: step.code }).some((row) => rules.grAssignmentOpen(data, row, ixOf(ctx)));
        const id = `gra-w${index}`;
        return `<div class="gra-person" data-gra-person><label class="gra-pick${busy ? " is-off" : ""}" for="${id}"><input type="checkbox" id="${id}" data-gra-on${busy ? " disabled" : ""}><span class="gra-pick-name">${esc(worker.name || worker.id)}</span><small>${esc(busy ? "ทำขั้นนี้อยู่แล้ว" : `มีงาน ${rules.fmtQty(load[worker.id])}/${day} ชม.`)}</small></label>
          <div class="gra-fields" data-gra-fields hidden><input type="hidden" name="workerId[]" value="${attr(worker.id)}" disabled>
            ${ui.field(`จำนวน (${unit})`, ui.input("qty[]", { type: "number", step: 1, min: 1, max: rules.GR_LIMITS.qty, required: true, id: `${id}-q`, extra: 'disabled data-gra-qty inputmode="numeric" autocomplete="off"' }), { id: `${id}-q`, required: true })}
            <div class="gra-out"><small>ชั่วโมงตามแผน</small><output data-gra-h aria-live="polite" title="จำนวน ÷ เป้า/ชม. (ระบบคิด) · ชั่วโมงที่ทำจริงมาจากปุ่มเริ่ม / พักงาน">—</output></div><p class="gra-ot" data-gra-ot hidden>${ic("warning")}<span></span></p></div></div>`;
      });
      const perField = ui.field(`เป้า/ชม. (${unit} ที่ 100%)`, ui.input("perHour", { type: "number", step: "any", min: 0.01, max: rules.GR_LIMITS.perHour, required: true, value: start ?? "", id: "gra-per", placeholder: "เช่น 20",
        extra: `inputmode="decimal" autocomplete="off" data-gra-per title="${attr(`แก้แล้วมอบ = เป้ามาตรฐานใหม่ของ ${job.itemCode} ขั้น ${step.name} (ใช้คิดต้องทำ/วันและต้นทุนต่อชิ้น)`)}"` }), { id: "gra-per", required: true });
      peopleSec = `<section class="gra-sec"><h3>4. คนทำ เลือกได้มากกว่า 1 คน</h3>${stored ? "" : ui.callout("info", esc(start ? "ขั้นนี้ยังไม่มีเป้ามาตรฐาน ระบบใส่เป้าของการมอบครั้งก่อนให้ มอบแล้วเป้านี้จะเป็นเป้ามาตรฐานของชิ้นงานขั้นนี้" : "ขั้นนี้ยังไม่มีเป้า กรอกเป้า/ชม. ก่อนมอบ เป้านี้จะเป็นเป้ามาตรฐานของชิ้นงานขั้นนี้"))}
        <form novalidate class="gra-form" data-rf-form="assignGrWork" data-rf-args="${attr(JSON.stringify({ jobId: job.id, stepCode: step.code }))}" data-rf-success="มอบหมายงาน {result} แล้ว" data-gra-left="${attr(step.left)}" data-gra-load="${attr(JSON.stringify(load))}" data-gra-start="${attr(stored ?? "")}" data-gra-unit="${attr(unit)}">
          <div class="gra-target">${perField}<p class="gra-target-note" data-gra-per-note hidden>${ic("info")}<span>มอบแล้วเป้านี้เป็นเป้ามาตรฐานใหม่ของขั้นนี้</span></p></div>
          <div class="gra-people">${people.length ? people.join("") : `<p class="muted">${esc(`ยังไม่มีพนักงานแผนก ${dept}`)}</p>`}</div>
          <p class="gra-total" data-gra-total aria-live="polite">เลือกคนทำอย่างน้อย 1 คน</p>
          <p class="gra-error" data-gra-error role="alert" hidden></p>
          <button class="btn rf-btn gra-save" type="submit" data-gra-save>มอบหมายงาน</button></form></section>`;
    }
    const left = `<div class="card rf-card gra-assign"><div class="rf-card-body">${itemsSec}${partsSec}${stepsSec}${peopleSec}</div></div>`;
    return `<div class="gra-layout">${left}${teamSection(ctx)}</div>`;
  }

  // งานของทีมวันนี้: ต่อคน ชั่วโมงที่เหลืออยู่ของงานที่เปิด (เทียบ 8 ชม.) + แถวมอบหมายแต่ละงาน (ดี/ยอดที่มอบ) · ยกเลิกได้เมื่อผู้ทำยังไม่เริ่มบันทึก
  function teamSection(ctx) {
    const { ui, rules, data } = ctx;
    const dept = deptOf(ctx);
    const config = rules.grConfig(data, dept);
    const here = (row) => rules.grAssignmentDept(data, row) === dept;
    const today = todayOf(ctx);
    const day = rules.GR_DAY_HOURS;
    const people = new Map(rules.stepWorkers(data, dept).map((worker) => [worker.id, worker.name || worker.id]));
    const ix = ixOf(ctx);
    const opens = (data.grAssignments ?? []).filter((row) => (rules.grAssignmentOpen(data, row, ix) || ix.isWaiting(row)) && here(row));
    for (const row of opens) if (!people.has(row.workerId)) people.set(row.workerId, row.workerName || row.workerId);
    const cards = [...people].map(([id, name]) => ({ id, name, hours: rules.grWorkerHours(data, id, ix), list: [...rules.grOpenAssignments(data, id, ix), ...ix.waitingOf(id)].filter(here) }))
      .sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name, "th"))
      .map((person) => {
        const state = person.hours > day ? tag("warn", "warning", `${rules.fmtNum(person.hours)} ชม. เกิน ${day} (OT)`, "เกิน 8 ชม. ต่อวันทำได้ (OT) ระบบแค่เตือน")
          : person.hours > 0 ? tag("info", "clock", `${rules.fmtNum(person.hours)}/${day} ชม.`) : tag("", "info", "ยังไม่มีงาน");
        const rows = person.list.map((row) => {
          const job = data.jobs.find((entry) => entry.id === row.jobId);
          const good = rules.grAssignmentGood(data, row, ix);
          const stepName = rules.grStepName(config, row.stepCode);
          const carried = rules.grAssignmentCarried(data, row, today, ix);
          // สถานะการทำงาน (เริ่ม / พัก / รอยืนยันปิด) · ยกเลิกได้เมื่อยังไม่มีผล · ส่งครบแล้ว = ปุ่มยืนยันปิด
          const state = workState(ctx, row, ix);
          const action = state.key === "wait"
            ? ui.button("ยืนยันปิด", { action: "closeGrAssignment", args: { id: row.id }, className: "small", success: "ปิดงาน {result} แล้ว", ariaLabel: `ยืนยันปิดงาน ${person.name} ${stepName} ${job.name}` })
            : rules.grAssignmentCancelable(data, row, ix) && state.key === "new"
              ? ui.openButton("ยกเลิกงานนี้", "grAssignCancel", { assignmentId: row.id }, { className: "secondary small", ariaLabel: `ยกเลิกงาน ${person.name} ${stepName} ${job.name}` }) : "";
          return `<div class="gra-asg"><div class="gra-asg-top"><span>${esc(`${stepName} · ${job.name}`)}<small>${esc(`ใบ ${job.orderId}`)}</small></span><b class="rf-mono">${esc(`${rules.fmtQty(good)}/${rules.fmtQty(row.qty)}`)}</b></div>${ui.progress(good, row.qty, "")}<div class="gra-asg-meta">${state.tag}${carried ? tag("warn", "history", `ยกมาจาก ${dayText(ctx, row.assignedDate)}`) : ""}${action}</div></div>`;
        }).join("");
        // OT ของคนนี้: ที่รอยืนยันทุกวัน + ของวันนี้ · ยังไม่มี OT วันนี้ = ยืนยันล่วงหน้าได้
        const ot = otOf(ctx, person.id, dept);
        const early = ot.some((entry) => entry.date === today && entry.open.length) ? "" : otButton(ctx, person, today, [], dept);
        const otRows = ot.filter((entry) => entry.open.length || entry.date === today).map((entry) => `<div class="gra-ot"><span>${esc(`OT ${entry.date === today ? "วันนี้" : dayText(ctx, entry.date)}`)}</span>${entry.sec > 0 ? `<span class="rf-mono">${esc(rules.grClock(entry.sec))}</span>` : ""}${entry.open.length ? otButton(ctx, person, entry.date, entry.open, dept) : tag("good", "check", `ยืนยันแล้ว โดย ${entry.confirmedBy}`)}</div>`).join("");
        return `<article class="card rf-card gra-team-card"><div class="gra-team-top"><h3>${esc(person.name)}</h3>${state}</div>${rows}${otRows}${early ? `<div class="gra-ot">${early}</div>` : ""}</article>`;
      });
    const { shown, more } = F.limited(ctx, cards);
    return `<aside class="gra-team" aria-label="งานของทีมวันนี้"><h2>งานของทีมวันนี้</h2>${shown.length ? shown.join("") : ui.card(ui.empty(`ยังไม่มีพนักงานแผนก ${dept}`))}${more}</aside>`;
  }

  // ---------- dialog ----------
  // งานของแผนกที่มีขั้นตอน (GR / PT / BG / PK) ตามเลขงาน (dialog ใช้แผนกของงานเอง) · rodJobOf = งาน GR เท่านั้น (ยางเส้นยาว)
  const jobOf = (ctx, jobId) => ctx.data.jobs.find((entry) => entry.id === jobId && ROUTES[entry.dept]) ?? null;
  const rodJobOf = (ctx, jobId) => ctx.data.jobs.find((entry) => entry.id === jobId && entry.dept === "GR") ?? null;
  const reasonInput = (ctx, label, placeholder, id) => ctx.ui.field(label, ctx.ui.input("reason", { required: true, placeholder, id, extra: `minlength="${ctx.rules.GR_LIMITS.reasonMin}" maxlength="${ctx.rules.GR_LIMITS.reasonMax}"` }), { id, required: true });
  // ตั้งขั้นตอนของงาน: ลำดับในรายการ = ลำดับขั้นที่ส่ง (ขั้นสุดท้ายที่ติ๊ก = ขั้นที่นับเป็นยอดดีของงาน) · ติ๊กขั้นที่งานนี้ทำ + ต้องทำของแต่ละขั้น (ค่าเริ่ม = จำนวนแผนของงาน)
  // ลำดับเริ่มต้น: ขั้นของแผนเดิมตามลำดับแผน · ยังไม่ตั้ง = ขั้นสายหลักทุกขั้นตามลำดับในตั้งค่า (rules.grDefaultSteps) · แล้วขั้นที่เหลือที่ใช้อยู่ (ขั้นแยก) ตามลำดับในตั้งค่า
  // หัวหน้าเลื่อนขั้นขึ้น / ลงได้ (bindStepOrder) · ขั้นที่มีผลแล้วเอาออกไม่ได้ (ช่องติ๊กล็อกไว้ แต่เลื่อนได้)
  function stepOrder(ctx, job, config) {
    const { rules, data } = ctx;
    const plan = rules.grPlanOf(data, job.id);
    const first = plan?.steps ?? rules.grDefaultSteps(data, job, config);
    const chosen = new Map(first.map((step) => [step.code, step.qtyTarget]));
    const known = (code) => rules.grStepOf(config, code) ?? { code, name: code, kind: "main", active: false };
    const rest = config.steps.filter((step) => step.active !== false && !chosen.has(step.code));
    return { plan, chosen, steps: [...first.map((step) => known(step.code)), ...rest] };
  }
  dialogs.grSteps = (ctx, { jobId }) => {
    const { ui, rules, data } = ctx;
    const job = jobOf(ctx, jobId);
    if (!job || !canSetSteps(ctx, job)) return null;
    const config = rules.grConfig(data, job.dept);
    const { plan, chosen, steps } = stepOrder(ctx, job, config);
    const busy = new Set(rules.grActiveRecords(data, job.id).map((record) => record.stepCode));
    const ix = rules.grAssignmentIndex(data);
    const base = Math.max(1, Math.ceil(num(job.qtyPlanned)));
    const rows = steps.map((step) => {
      const on = chosen.has(step.code);
      const locked = busy.has(step.code) || (on && ix.isHeld(job.id, step.code));
      const id = `gr-step-${step.code}`;
      const box = locked
        ? `<input type="hidden" name="code[]" value="${attr(step.code)}"><input type="checkbox" id="${attr(id)}" checked disabled title="${busy.has(step.code) ? "มีผลบันทึกแล้ว เอาออกไม่ได้" : "มอบหมายไปแล้ว เอาออกไม่ได้ (ยกเลิกการมอบหมายก่อน)"}">`
        : `<input type="checkbox" id="${attr(id)}" name="code[]" value="${attr(step.code)}"${on ? " checked" : ""}>`;
      const move = (dir, arrow, word) => `<button class="btn rf-btn secondary small" type="button" data-gr-move="${dir}" aria-label="${attr(`เลื่อน ${step.name} ${word}`)}">${arrow}</button>`;
      return `<tr data-gr-row="plan"><td><label class="gr-check" for="${attr(id)}">${box}<span>${esc(step.name)}</span></label></td><td class="small muted">${esc(rules.GR_STEP_KIND_LABEL[step.kind] ?? step.kind)}</td><td>${ui.input(`qty.${step.code}`, { type: "number", value: chosen.get(step.code) ?? base, step: 1, min: 1, max: rules.GR_LIMITS.qty, extra: `aria-label="${attr(`ต้องทำของขั้น ${step.name}`)}"` })}</td><td class="right nowrap">${move("up", "↑", "ขึ้น")}${move("down", "↓", "ลง")}</td></tr>`;
    });
    const body = `<form novalidate id="gr-steps-form" data-rf-form="setGrJobSteps" data-rf-args="${attr(JSON.stringify({ jobId: job.id }))}" data-rf-success="ตั้งขั้นตอน {result} แล้ว">
      <p class="small muted">${esc(`${job.itemCode} · ใบ ${job.orderId}`)}</p>
      ${!plan ? ui.callout("info", esc("ติ๊กไว้ครบทุกขั้นสายหลัก เอาขั้นที่งานนี้ไม่ทำออก")) : ""}
      ${ui.table([{ label: "ขั้นตอน", title: "ลำดับในรายการ = ลำดับขั้นของงาน · ขั้นสุดท้ายที่ติ๊ก = ยอดดีของงาน" }, "ประเภท", { label: "ต้องทำ (ชิ้น)", title: "ขั้นสุดท้ายที่ติ๊ก = ยอดดีของงาน" }, { label: "", className: "right" }], rows)}</form>`;
    return { html: ui.dialog("grSteps", `${plan ? "แก้ขั้นตอน" : "ตั้งขั้นตอน"} · ${job.name}`, body, { wide: true, footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="gr-steps-form">บันทึกขั้นตอน</button>` }), bind: (dialog) => bindStepOrder(dialog.querySelector?.("form")) };
  };
  // แก้ผลรายวัน: ช่องเดียวกับฟอร์มบันทึก (ค่าเดิมเติมไว้) + เหตุผลที่แก้ (จำเป็น) · ประวัติการแก้เก็บที่ฐานข้อมูล
  dialogs.grRecordEdit = (ctx, { recordId }) => {
    const { ui, rules, data } = ctx;
    const record = (data.grRecords ?? []).find((row) => row.id === recordId);
    if (!record || ctx.helpers.grRecordBlock?.(data, ctx.user, record, ctx.now)) return null;
    const job = jobOf(ctx, record.jobId);
    if (!job) return null;
    const body = `<form novalidate id="gr-edit-form" data-rf-form="editGrRecord" data-rf-args="${attr(JSON.stringify({ recordId }))}" data-rf-success="แก้ไขผลแล้ว {result}" data-gr-targets="${attr(JSON.stringify(targetMap(ctx, [job])))}" data-gr-job-id="${attr(job.id)}" data-gr-units="${attr(JSON.stringify({ [job.id]: uomText(ctx, job.uom) }))}">
      <p class="small muted">${esc(jobLabel(job))}</p>
      ${recordFields(ctx, { jobs: [job], job, record })}
      ${ui.field("เหตุผลที่แก้", ui.input("editReason", { required: true, id: "gr-edit-why", placeholder: "เช่น พิมพ์จำนวนผิด", extra: `minlength="${rules.GR_LIMITS.reasonMin}" maxlength="${rules.GR_LIMITS.reasonMax}"` }), { id: "gr-edit-why", required: true })}</form>`;
    return { html: ui.dialog("grRecordEdit", `แก้ไขผล · ${dayText(ctx, record.workDate)} · ${record.workerName ?? ""}`, body, { wide: true, footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="gr-edit-form">บันทึกการแก้ไข</button>` }), bind: (dialog) => bindRecordForm(ctx, dialog.querySelector("form")) };
  };
  dialogs.grRecordVoid = (ctx, { recordId }) => {
    const { ui, rules, data } = ctx;
    const record = (data.grRecords ?? []).find((row) => row.id === recordId);
    if (!record || ctx.helpers.grRecordBlock?.(data, ctx.user, record, ctx.now)) return null;
    const job = jobOf(ctx, record.jobId);
    const config = rules.grConfig(data, job?.dept ?? deptOf(ctx));
    const facts = ui.kv([["วันที่", esc(dayText(ctx, record.workDate))], ["ผู้ทำ", esc(record.workerName ?? record.workerId)], ["ขั้นตอน", esc(`${rules.grStepName(config, record.stepCode)} · ${record.itemCode}`)], ["ผล", esc(`ดี ${rules.fmtQty(record.good)} · เสีย ${rules.fmtQty(record.reject)} · ${rules.fmtNum(record.hours)} ชม.`)]]);
    const body = `<form novalidate id="gr-void-form" data-rf-form="voidGrRecord" data-rf-args="${attr(JSON.stringify({ recordId }))}" data-rf-success="ยกเลิกผลแล้ว">
      ${facts}${ui.callout("warn", esc("ยอดของงานคำนวณใหม่ทันที ผลนี้ยังอยู่ในประวัติพร้อมเหตุผล ยกเลิกแล้วเปิดกลับไม่ได้ (บันทึกใหม่แทน)"))}
      ${reasonInput(ctx, "เหตุผลที่ยกเลิก", "เช่น บันทึกซ้ำ", "gr-void-why")}</form>`;
    return { html: ui.dialog("grRecordVoid", "ยกเลิกผลรายวัน", body, { footer: `${ui.closeButton("ไม่ยกเลิก")}<button class="btn rf-btn" type="submit" form="gr-void-form">ยกเลิกผล</button>` }) };
  };
  // ขอเบิกยางเส้นยาวจาก SR: เส้นยางของงานนี้ (rules.grRodCodesOf) · จำนวน (ค่าเริ่ม = ที่ยังต้องใช้ ปัดขึ้น) · หมายเหตุ · SR จ่ายด้วยการจ่ายตามใบเดิม
  dialogs.grRodRequest = (ctx, { jobId, itemCode = "" }) => {
    const { ui, rules } = ctx;
    const job = rodJobOf(ctx, jobId);
    if (!job || !canRequestRods(ctx, job) || rodsOnHold(ctx, job.orderId)) return null;
    const rods = rodsOfJob(ctx, job);
    if (!rods.length) return { html: ui.dialog("grRodRequest", "ขอเบิกยางเส้นยาว", ui.callout("info", esc("งานนี้ไม่มียางเส้นยาวใน BOM ของใบ")), { footer: ui.closeButton("ปิด") }) };
    const pick = rods.find((row) => row.code === itemCode) ?? rods.find((row) => !row.open.length && (row.need?.remaining ?? 0) > 0) ?? rods[0];
    const options = rods.map((row) => ({ value: row.code, label: row.need ? `${row.code} · ได้แล้ว ${rules.fmtQty(row.need.issued)}/${rules.fmtQty(row.need.need)}` : row.code }));
    const start = Math.max(1, Math.ceil(pick.need?.remaining ?? 1));
    const body = `<form novalidate id="gr-rod-form" data-rf-form="requestRods" data-rf-args="${attr(JSON.stringify({ jobId: job.id }))}" data-rf-success="ขอเบิก {result} แล้ว รอ SR จ่าย">
      <p class="small muted">${esc(jobLabel(job))}</p>
      ${ui.field("เส้นยาง", ui.select("itemCode", options, { value: pick.code, id: "gr-rod-code" }), { id: "gr-rod-code", required: true })}
      ${ui.field("จำนวนที่ขอ (เส้น)", ui.input("qty", { type: "number", value: start, step: 1, min: 1, max: rules.GR_LIMITS.requestQty, required: true, id: "gr-rod-qty" }), { id: "gr-rod-qty", required: true })}
      ${ui.field("หมายเหตุ", ui.input("note", { id: "gr-rod-note", placeholder: "ถ้ามี", extra: `maxlength="${rules.GR_LIMITS.note}"` }), { id: "gr-rod-note" })}</form>`;
    return { html: ui.dialog("grRodRequest", "ขอเบิกยางเส้นยาวจาก SR", body, { footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="gr-rod-form">ขอเบิก</button>` }) };
  };
  dialogs.grRodCancel = (ctx, { requestId }) => {
    const { ui, rules, data } = ctx;
    const request = (data.rodRequests ?? []).find((row) => row.id === requestId);
    if (!request || !canCancelRequest(ctx, request)) return null;
    const body = `<form novalidate id="gr-rod-cancel-form" data-rf-form="cancelRodRequest" data-rf-args="${attr(JSON.stringify({ requestId }))}" data-rf-success="ยกเลิกคำขอ {result} แล้ว">
      ${ui.kv([["คำขอ", esc(`${request.itemCode} × ${rules.fmtQty(request.qty)} · ใบ ${request.orderId}`)], ["ผู้ขอ", esc(`${request.createdBy ?? ""} · ${rules.fmtDateTime(request.createdAt)}`)]])}
      ${reasonInput(ctx, "เหตุผลที่ยกเลิก", "เช่น ได้ยางเส้นยาวครบแล้ว", "gr-rod-cancel-why")}</form>`;
    return { html: ui.dialog("grRodCancel", "ยกเลิกคำขอเบิกยางเส้นยาว", body, { footer: `${ui.closeButton("ไม่ยกเลิก")}<button class="btn rf-btn" type="submit" form="gr-rod-cancel-form">ยกเลิกคำขอ</button>` }) };
  };
  // ส่งให้ PK: จำนวน (ค่าเริ่ม = ของดีที่ยังไม่ได้ส่งทั้งหมด ไม่เกินนั้น) · ยืนยันแล้วส่งทันที · PK กดรับเองที่โมดูล PK
  // GR / PT / BG ส่งให้ PK (GR ใช้ action เดิม sendGrToPk · PT / BG ใช้ sendToPk) · PK ส่งให้ WH = dialog pkSendWh (modules/dept-pages.js)
  dialogs.grSendPk = (ctx, { jobId }) => {
    const { ui, rules } = ctx;
    const job = jobOf(ctx, jobId);
    if (!job || job.dept === "PK" || !leadFor(ctx, job.dept) || !isActive(ctx, job)) return null;
    const waitingAtGr = waitingOf(ctx, job);
    if (!(waitingAtGr > 0)) return null;
    const unit = uomText(ctx, job.uom);
    const body = `<form novalidate id="gr-send-form" data-rf-form="${job.dept === "GR" ? "sendGrToPk" : "sendToPk"}" data-rf-args="${attr(JSON.stringify({ jobId: job.id }))}" data-rf-success="ส่งให้ PK {result} แล้ว">
      <p class="small muted">${esc(jobLabel(job))}</p>
      ${ui.field(`จำนวนที่ส่ง (${unit})`, ui.input("qty", { type: "number", value: Math.floor(waitingAtGr), step: 1, min: 1, max: Math.floor(waitingAtGr), required: true, id: "gr-send-qty", extra: `title="${attr(`ไม่เกินของดีที่ยังไม่ได้ส่ง ${rules.fmtQty(waitingAtGr)} ${unit}`)}"` }), { id: "gr-send-qty", required: true })}
      ${ui.field("หมายเหตุ", ui.input("note", { id: "gr-send-note", placeholder: "ถ้ามี", extra: `maxlength="${rules.GR_LIMITS.note}"` }), { id: "gr-send-note" })}</form>`;
    const confirm = `ส่งงานให้ PK ตามจำนวนที่กรอก? PK กดรับเมื่อได้ของ ถ้าส่งผิด หัวหน้าแผนก ${job.dept} หรือฝ่ายวางแผนยกเลิกได้จนกว่า PK รับ`;
    return { html: ui.dialog("grSendPk", "ส่งให้ PK", body, { footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="gr-send-form" data-rf-confirm="${attr(confirm)}">ส่งให้ PK</button>` }) };
  };
  // ยกเลิกการส่ง (PK ยังไม่รับ: หัวหน้า GR / ฝ่ายวางแผน) หรือย้อนการรับ (PK รับแล้ว: หัวหน้า PK / ฝ่ายวางแผน → กลับเป็นรอ PK รับ) · เหตุผลจำเป็น
  dialogs.grHandoverCancel = (ctx, { handoverId }) => {
    const { ui, rules, data, user } = ctx;
    const row = (data.grHandovers ?? []).find((entry) => entry.id === handoverId);
    if (!row || rules.handoverTo(row) !== "PK" || !ACTIVE.includes(orderOf(ctx, row.orderId)?.status)) return null;
    const from = rules.handoverFrom(row);
    const reversing = row.status === "received";
    if (row.status === "cancelled" || (reversing ? !ctx.helpers.canReversePkReceipt?.(user) : !leadFor(ctx, from))) return null;
    const label = reversing ? "ย้อนการรับ" : "ยกเลิกการส่ง";
    const effect = reversing ? "รายการกลับเป็นรอ PK รับ แล้ว PK รับใหม่ได้" : `ของจำนวนนี้กลับเป็นของที่ยังไม่ได้ส่ง (รอที่ ${from}) แล้วส่งใหม่ได้`;
    const body = `<form novalidate id="gr-handover-form" data-rf-form="${from === "GR" ? "cancelGrHandover" : "cancelHandover"}" data-rf-args="${attr(JSON.stringify({ handoverId }))}" data-rf-success="${attr(`${label}แล้ว`)}">
      ${ui.kv([["รายการ", esc(`${row.itemCode} × ${rules.fmtQty(row.qty)} · ใบ ${row.orderId}`)], ["ส่งโดย", esc(`${row.sentBy ?? ""} · ${rules.fmtDateTime(row.sentAt)}`)]])}
      ${ui.callout("warn", esc(`${effect} · รายการเดิมยังอยู่ในประวัติ`))}
      ${reasonInput(ctx, "เหตุผล", reversing ? "เช่น รับผิดรายการ" : "เช่น ส่งจำนวนผิด", "gr-handover-why")}</form>`;
    return { html: ui.dialog("grHandoverCancel", label, body, { footer: `${ui.closeButton("ไม่ทำ")}<button class="btn rf-btn" type="submit" form="gr-handover-form">${esc(label)}</button>` }) };
  };

  // ยกเลิกการมอบหมาย (ผู้ทำยังไม่เริ่มบันทึกผลของงาน × ขั้นนี้): ยอดที่มอบกลับเป็นยอดที่ยังไม่ได้มอบ · เหตุผลจำเป็น 3-200
  // ยืนยันมอบหมายเสร็จสิ้น: บอกขั้นที่จะเอาออก ขั้นที่ทำ (ขั้นสุดท้าย = ยอดดีของงาน) และขั้นที่ยังมอบไม่ครบ · ยืนยัน = setGrJobSteps ที่เหลือแค่ขั้นที่มอบแล้ว
  dialogs.grAssignFinish = (ctx, { jobId }) => {
    const { ui, rules, data } = ctx;
    const job = rodJobOf(ctx, jobId);
    if (!job || !canAssign(ctx) || !canSetSteps(ctx, job) || assignBlock(ctx, job)) return null;
    const plan = rules.grFinishPlan(data, job);
    if (!plan?.keep.length || !plan.drop.length) return null;
    const config = rules.grConfig(data, "GR");
    const names = (steps, join) => esc(steps.map((step) => rules.grStepName(config, step.code)).join(join));
    const body = `<form novalidate id="gr-assign-finish-form" data-rf-form="setGrJobSteps" data-rf-args="${attr(JSON.stringify({ jobId: job.id, drop: plan.drop.map((step) => step.code) }))}" data-rf-success="มอบหมายเสร็จสิ้น {result}">
      ${ui.kv([["งาน", esc(`${job.name} · ใบ ${job.orderId}`)], ["ขั้นที่ทำ", names(plan.keep, " → ")], ["เอาออกจากงานนี้", names(plan.drop, ", ")],
        ...(plan.short.length ? [["ยังมอบไม่ครบ", esc(plan.short.map((row) => `${rules.grStepName(config, row.code)} ขาด ${rules.fmtQty(row.left)} ชิ้น`).join(", "))]] : [])])}
      ${plan.completes ? ui.callout("warn", esc("ขั้นสุดท้ายที่เหลือทำครบยอดแล้ว ยืนยันแล้วงานนี้เสร็จทันที มอบเพิ่มหรือเพิ่มขั้นกลับไม่ได้"))
        : `<p class="small muted">${esc(`${plan.short.length ? "ส่วนที่ขาดมอบเพิ่มทีหลังได้ · " : ""}ยอดดีของงานจะนับจากขั้น ${rules.grStepName(config, plan.keep.at(-1).code)} · ถ้าต้องใช้ขั้นที่เอาออก เพิ่มกลับที่ แก้ขั้นตอน ในหน้างาน (เลื่อนให้ตรงลำดับ) ก่อนขั้นนี้ครบยอด`)}</p>`}</form>`;
    return { html: ui.dialog("grAssignFinish", "ยืนยันมอบหมายเสร็จสิ้น", body, { footer: `${ui.closeButton("ยกเลิก")}<button class="btn rf-btn" type="submit" form="gr-assign-finish-form">ยืนยัน</button>` }) };
  };
  dialogs.grAssignCancel = (ctx, { assignmentId }) => {
    const { ui, rules, data } = ctx;
    const row = (data.grAssignments ?? []).find((entry) => entry.id === assignmentId);
    const job = row ? data.jobs.find((entry) => entry.id === row.jobId) : null;
    if (!row || !job || !canAssign(ctx, job.dept) || !rules.grAssignmentCancelable(data, row)) return null;
    const config = rules.grConfig(data, job.dept);
    const body = `<form novalidate id="gr-assign-cancel-form" data-rf-form="cancelGrAssignment" data-rf-args="${attr(JSON.stringify({ assignmentId }))}" data-rf-success="ยกเลิกการมอบหมายแล้ว">
      ${ui.kv([["ผู้ทำ", esc(row.workerName || row.workerId)], ["งาน", esc(`${rules.grStepName(config, row.stepCode)} · ${job.name} · ใบ ${job.orderId}`)], ["ที่มอบ", esc(`${rules.fmtQty(row.qty)} ${uomText(ctx, job.uom)} · ${rules.fmtNum(row.hours)} ชม. · ${dayText(ctx, row.assignedDate)}`)]])}
      ${ui.callout("info", esc("ยอดที่มอบกลับเป็นยอดที่ยังไม่ได้มอบ แล้วมอบใหม่ได้ · รายการเดิมยังอยู่ในประวัติพร้อมเหตุผล"))}
      ${reasonInput(ctx, "เหตุผลที่ยกเลิก", "เช่น มอบผิดคน", "gr-assign-cancel-why")}</form>`;
    return { html: ui.dialog("grAssignCancel", "ยกเลิกการมอบหมายงาน", body, { footer: `${ui.closeButton("ไม่ยกเลิก")}<button class="btn rf-btn" type="submit" form="gr-assign-cancel-form">ยกเลิกการมอบหมาย</button>` }) };
  };

  // ---------- การ์ด "รับจาก GR / PT / BG" ของโมดูล PK (#/pk งานของฉัน) ----------
  // หนึ่งการ์ดต่อรายการส่งที่ PK ยังไม่รับ (ใบที่ยังผลิตอยู่) เก่าก่อน · ปุ่ม "รับ" รับทั้งรายการ ยืนยันแล้วส่งทันที · แผนก PK หรือฝ่ายวางแผน (อื่น ๆ ดูอย่างเดียว)
  function pkCards(ctx) {
    const { ui, rules, data } = ctx;
    const jobs = new Map(data.jobs.map((job) => [job.id, job]));
    const can = Boolean(ctx.helpers.canReceiveAtPk?.(ctx.user));
    return sendRowsOf(data, rules).filter((row) => row.status === "sent" && ACTIVE.includes(orderOf(ctx, row.orderId)?.status))
      .sort((a, b) => num(a.sentAt) - num(b.sentAt) || String(a.id).localeCompare(String(b.id)))
      .map((row) => {
        const job = jobs.get(row.jobId);
        const order = orderOf(ctx, row.orderId);
        const qty = `${rules.fmtQty(row.qty)} ${uomText(ctx, job?.uom ?? "pcs")}`;
        const from = rules.handoverFrom(row);
        const action = can
          ? ui.button("รับ", { action: from === "GR" ? "receiveGrAtPk" : "receiveAtPk", args: { handoverId: row.id }, className: "bom-job-main", confirmText: `รับงานจาก ${from} ${row.itemCode} ทั้ง ${qty}? รับทั้งรายการในครั้งเดียว ถ้ารับผิด หัวหน้าแผนก PK หรือฝ่ายวางแผนย้อนได้`, success: `รับงานจาก ${from} {result} แล้ว`, ariaLabel: `รับจาก ${from} ${row.itemCode} ${qty}` })
          : READ_ONLY;
        return `<article class="card rf-card bom-job is-now"><div class="bom-job-top"><span class="bom-job-state">${esc(`รับจาก ${from}`)}</span><span class="muted">${esc(`ส่งเมื่อ ${rules.fmtDateTime(row.sentAt)}`)}</span></div>
          <h2>${esc(job?.name ?? row.itemCode)}</h2><p class="small muted"><span class="rf-mono">${esc(row.itemCode)}</span> · ใบ ${ui.link(row.orderId, ctx.url("orders", { sel: row.orderId }))}${order?.customer ? ` · ${esc(order.customer)}` : ""}</p>
          <div class="bom-job-amount"><span>${esc(qty)}</span></div><p class="small muted">${esc([`ส่งโดย ${row.sentBy ?? ""}`, row.note].filter(Boolean).join(" · "))}</p>${action}</article>`;
      });
  }

  // ---------- ตัวผูกของหน้า ----------
  // ฟอร์มบันทึก / แก้ผล: เลือกงานแล้วขั้นตอนเปลี่ยนตามงาน · เหตุผลของเสียแสดงเมื่อเสีย > 0 · ต้องทำและ % เมื่อชิ้นงาน × ขั้นนั้นมีเป้า
  function bindRecordForm(ctx, form) {
    if (!form?.querySelector) return;
    const { rules } = ctx;
    const job = form.querySelector("[data-gr-job]");
    const step = form.querySelector("[data-gr-step]");
    const hours = form.querySelector("[data-gr-hours]");
    const good = form.querySelector("[data-gr-good]");
    const reject = form.querySelector("[data-gr-reject]");
    const reason = form.querySelector("[data-gr-reason]");
    const line = form.querySelector("[data-gr-target]");
    let plans = {};
    let targets = {};
    let units = {};
    try { plans = JSON.parse(form.dataset.grPlans || "{}"); targets = JSON.parse(form.dataset.grTargets || "{}"); units = JSON.parse(form.dataset.grUnits || "{}"); } catch { /* ข้อมูลเสีย: ไม่มีตัวช่วย action ยังตรวจ */ }
    const jobId = () => job?.value || form.dataset.grJobId || "";
    const paint = () => {
      if (reason) reason.hidden = !(Number(reject?.value) > 0);
      if (!line) return;
      const per = targets[`${jobId()}|${step?.value ?? ""}`];
      if (!per) { line.textContent = ""; return; }
      const unit = units[jobId()] ?? "ชิ้น";
      const need = rules.grRequired(hours?.value, per);
      const percent = need ? rules.grPercent(good?.value, need) : null;
      line.textContent = [`เป้า ${rules.fmtQty(per)} ${unit}/ชม.`, need ? `ต้องทำ ${rules.fmtQty(need)} ${unit}` : "", percent !== null && Number(good?.value) > 0 ? `สำเร็จ ${rules.fmtQty(percent)}%` : ""].filter(Boolean).join(" · ");
    };
    job?.addEventListener("change", () => {
      const list = plans[job.value] ?? [];
      if (step) {
        step.innerHTML = `<option value="">เลือกขั้นตอน</option>${list.map(([code, name]) => `<option value="${attr(code)}">${esc(name)}</option>`).join("")}`;
        if (list.length === 1) step.value = list[0][0];
      }
      const unit = units[job.value] ? ` (${units[job.value]})` : "";
      for (const [node, name] of [[good, "จำนวนดี"], [reject, "จำนวนเสีย"]]) { const label = node?.labels?.[0]; if (label) label.textContent = `${name}${unit}`; }
      paint();
    });
    for (const node of [step, hours, good, reject]) node?.addEventListener(node === step ? "change" : "input", paint);
    paint();
  }
  // ฟอร์มมอบหมาย: ติ๊กคนทำแล้วช่องจำนวนชิ้นเปิดใต้ชื่อ · เลือกคนเดียว = ใส่ยอดที่ยังไม่ได้มอบให้ (ถ้าหัวหน้ายังไม่ได้พิมพ์เอง) · เลือกหลายคน = เอาค่าที่ใส่ให้ออก หัวหน้ากรอกเอง
  // ชั่วโมงตามแผนรายคน = จำนวน ÷ เป้า (rules.grAssignCheck ชุดเดียวกับ action) · เกิน 8 ชม./วัน (รวมงานเดิมที่ยังเหลือ) แค่เตือน (OT) · เกินยอดของใบได้ (บอกว่าเผื่อสต็อก)
  // ข้อผิดพลาด (ไม่มีเป้า จำนวนผิด ไม่มีคนเลือก) แสดงที่บรรทัด role=alert และกันการส่ง · ช่องว่าง/ผิดรูปแบบให้ ui.validateForm บอกใต้ช่อง
  function bindAssign(ctx, form) {
    if (!form?.querySelector) return;
    const { rules } = ctx;
    const left = Number(form.dataset.graLeft) || 0;
    // เป้ามาตรฐานที่เก็บอยู่ (ว่าง = ยังไม่มี · callout ของฟอร์มบอกแล้วว่าจะเป็นเป้ามาตรฐาน จึงไม่บอกซ้ำใต้ช่อง)
    const stored = Number(form.dataset.graStart) || 0;
    let load = {};
    try { load = JSON.parse(form.dataset.graLoad || "{}"); } catch { /* ไม่มีข้อมูลภาระเดิม: ไม่เตือน OT เพิ่ม */ }
    const people = [...form.querySelectorAll("[data-gra-person]")];
    const perInput = form.querySelector("[data-gra-per]");
    const perNote = form.querySelector("[data-gra-per-note]");
    const total = form.querySelector("[data-gra-total]");
    const errorLine = form.querySelector("[data-gra-error]");
    const save = form.querySelector("[data-gra-save]");
    const day = rules.GR_DAY_HOURS;
    const unit = form.dataset.graUnit || "ชิ้น";
    const MESSAGES = {
      none_left: "ขั้นนี้มอบครบแล้ว",
      no_target: "กรุณาระบุเป้า/ชม. ของขั้นนี้",
      bad_target: `เป้า/ชม. ต้องมากกว่า 0 และไม่เกิน ${rules.fmtQty(rules.GR_LIMITS.perHour)}`,
      bad_qty: "กรุณาระบุจำนวนของแต่ละคน (จำนวนเต็ม อย่างน้อย 1)",
      too_many: `ยอดรวมต้องไม่เกิน ${rules.fmtQty(rules.GR_LIMITS.qty)} ${unit}`,
      too_long: `ชั่วโมงตามแผนของคนใดคนหนึ่งเกิน ${rules.fmtQty(rules.GR_LIMITS.planHours)} ชม. ลดจำนวนหรือแบ่งให้หลายคน`,
    };
    let touched = false;
    let error = "";
    let check = null;
    const qtyOf = (person) => person.querySelector("[data-gra-qty]");
    // ค่าที่ระบบใส่ให้ (ไม่ใช่ที่หัวหน้าพิมพ์) ทำเครื่องหมาย data-gra-auto · หัวหน้าพิมพ์เอง = เอาเครื่องหมายออก
    form.addEventListener("input", (event) => { if (event.target?.matches?.("[data-gra-qty]")) delete event.target.dataset.graAuto; }, true);
    // ใส่ยอดที่เหลือให้เมื่อเลือกคนเดียว / เอาออกเมื่อเลือกหลายคน: ทำเฉพาะตอนเลือกคนเปลี่ยน ไม่ทำตอนพิมพ์จำนวน (ลบช่องเพื่อพิมพ์ใหม่ต้องว่างได้)
    const autofill = () => {
      const picked = people.filter((person) => person.querySelector("[data-gra-on]")?.checked);
      for (const person of people) {
        const qty = qtyOf(person);
        if (qty?.dataset.graAuto && !(picked.length === 1 && picked[0] === person)) { qty.value = ""; delete qty.dataset.graAuto; }
      }
      const only = picked.length === 1 ? qtyOf(picked[0]) : null;
      if (only && only.value === "" && left >= 1) { only.value = String(left); only.dataset.graAuto = "1"; }
    };
    const paint = () => {
      const picked = [];
      for (const person of people) {
        const on = Boolean(person.querySelector("[data-gra-on]")?.checked);
        person.classList.toggle("is-on", on);
        const fields = person.querySelector("[data-gra-fields]");
        if (fields) fields.hidden = !on;
        fields?.querySelectorAll("input").forEach((input) => { input.disabled = !on; });
        if (on) picked.push(person);
      }
      const per = perInput?.value ?? "";
      if (perNote) perNote.hidden = !(String(per).trim() !== "" && stored > 0 && Number(per) > 0 && Number(per) !== stored);
      check = rules.grAssignCheck(picked.map((person) => ({ qty: qtyOf(person)?.value ?? "" })), per, left);
      error = !picked.length ? "เลือกคนทำอย่างน้อย 1 คน" : MESSAGES[check.error] ?? "";
      picked.forEach((person, index) => {
        const hours = check.hours[index];
        const sum = Math.round(((load[person.querySelector('input[name="workerId[]"]')?.value] || 0) + (hours || 0)) * 100) / 100;
        const ot = person.querySelector("[data-gra-ot]");
        if (ot) { ot.hidden = !(hours > 0 && sum > day); ot.querySelector("span").textContent = `รวม ${rules.fmtQty(sum)} ชม. · เกิน ${day} (OT)`; }
        const out = person.querySelector("[data-gra-h]");
        if (out) out.textContent = hours > 0 ? `${rules.fmtNum(hours)} ชม.` : "—";
      });
      for (const person of people) if (!picked.includes(person)) { const ot = person.querySelector("[data-gra-ot]"); if (ot) ot.hidden = true; }
      if (total) {
        if (!picked.length) total.textContent = "เลือกคนทำอย่างน้อย 1 คน";
        else if (!check.total) total.textContent = `เลือก ${picked.length} คน · ยังไม่ได้มอบ ${rules.fmtQty(left)} ${unit} ใส่จำนวนของแต่ละคน`;
        else total.textContent = `รวม ${picked.length} คน ${rules.fmtQty(check.total)} ${unit} · ${check.over > 0 ? `เกินยอดของใบ ${rules.fmtQty(check.over)} ${unit} (ทำเผื่อสต็อก)` : `ยังเหลือไม่ได้มอบอีก ${rules.fmtQty(Math.max(0, left - check.total))} ${unit}`}`;
      }
      if (save) save.textContent = picked.length ? `มอบหมายงาน ${picked.length} คน` : "มอบหมายงาน";
      if (errorLine) { const show = touched && error && check?.error !== "none"; errorLine.hidden = !show; errorLine.textContent = show ? error : ""; }
    };
    form.addEventListener("input", () => { touched = true; paint(); });
    form.addEventListener("change", (event) => { touched = true; if (event.target?.matches?.("[data-gra-on]")) autofill(); paint(); });
    // ส่งไม่ได้เมื่อยอดผิด (ก่อน ui.validateForm ของ bindRoot) · ช่องชั่วโมงว่างปล่อยให้ validateForm บอกใต้ช่อง
    form.addEventListener("submit", (event) => {
      touched = true;
      paint();
      if (error && !errorLine?.hidden) { event.preventDefault(); event.stopImmediatePropagation(); errorLine.scrollIntoView?.({ block: "center" }); return; }
      if (error === "เลือกคนทำอย่างน้อย 1 คน") { event.preventDefault(); event.stopImmediatePropagation(); if (errorLine) { errorLine.hidden = false; errorLine.textContent = error; } }
    }, true);
    paint();
  }
  // ตั้งค่า: เลื่อน / ลบแถว (ผูกที่ฟอร์มครั้งเดียว แถวที่เพิ่มทีหลังใช้ได้ด้วย) · เพิ่มแถวจาก template · ค้นหาในตารางเป้า (ซ่อนแถว ค่าในแถวยังส่งตามเดิม)
  function bindSettings(form) {
    if (!form?.querySelector) return;
    const renumber = () => form.querySelectorAll('tr[data-gr-row="step"]').forEach((row, index) => { const seq = row.querySelector("[data-gr-seq]"); if (seq) seq.textContent = String(index + 1); });
    form.addEventListener("click", (event) => {
      const button = event.target?.closest?.("[data-gr-move], [data-gr-remove], [data-gr-add]");
      if (!button) return;
      if (button.dataset.grAdd) {
        const kind = button.dataset.grAdd;
        const template = form.querySelector(`template[data-gr-template="${kind}"]`);
        const body = form.querySelector(`[data-gr-rows="${kind}"]`);
        if (!template || !body) return;
        body.querySelector("td.empty")?.closest("tr")?.remove();
        body.append(template.content.cloneNode(true));
        body.lastElementChild?.querySelector("input:not([type=hidden]), select")?.focus?.();
      } else {
        const row = button.closest("tr");
        if (!row) return;
        if (button.dataset.grMove === "up" && row.previousElementSibling) row.parentElement.insertBefore(row, row.previousElementSibling);
        else if (button.dataset.grMove === "down" && row.nextElementSibling) row.parentElement.insertBefore(row.nextElementSibling, row);
        else if (button.dataset.grRemove !== undefined && !button.dataset.grMove) row.remove();
        button.focus?.();
      }
      renumber();
    });
    form.querySelector("[data-gr-target-search]")?.addEventListener("input", (event) => {
      const q = String(event.target.value ?? "").trim().toLowerCase();
      form.querySelectorAll('tr[data-gr-row="target"]').forEach((row) => {
        const text = `${row.dataset.grText ?? ""} ${[...row.querySelectorAll("input")].map((input) => input.value).join(" ")}`.toLowerCase();
        row.hidden = Boolean(q) && !text.includes(q);
      });
    });
    renumber();
  }
  // dialog ตั้งขั้นตอน: เลื่อนแถวขึ้น / ลง (ลำดับแถว = ลำดับ code[] ที่ส่ง) · โฟกัสคงอยู่ที่ปุ่มที่กด
  function bindStepOrder(form) {
    if (!form?.addEventListener) return;
    form.addEventListener("click", (event) => {
      const button = event.target?.closest?.("[data-gr-move]");
      const row = button?.closest?.("tr");
      if (!row?.parentElement) return;
      if (button.dataset.grMove === "up" && row.previousElementSibling) row.parentElement.insertBefore(row, row.previousElementSibling);
      else if (button.dataset.grMove === "down" && row.nextElementSibling) row.parentElement.insertBefore(row.nextElementSibling, row);
      button.focus?.();
    });
  }
  // เดินวินาทีของนาฬิกาที่กำลังนับ (ทุก 1 วินาที จนกว่าหน้านี้ถูกวาดใหม่) · ถึง 16:00 / 17:00 / เที่ยงคืน = วาดหน้าใหม่ให้ปุ่มและป้ายตรงสถานะ (รอถ้ากำลังกรอกฟอร์ม)
  function bindClocks(node, rules) {
    const clocks = [...node.querySelectorAll("[data-gra-clock]")].map((el) => { try { return { el, row: JSON.parse(el.dataset.graClock) }; } catch { return null; } }).filter(Boolean);
    if (!clocks.length || typeof root.setInterval !== "function") return;
    const phase = (row, now) => { const five = rules.grWorkEnd(row.runSince); return `${rules.grWorkLive(row, now)}|${now >= five}|${now >= five - 3600000}`; };
    const first = clocks.map(({ row }) => phase(row, Date.now()));
    const busy = () => Boolean(document.querySelector("dialog[open]")) || [...node.querySelectorAll('form[data-rf-form="submitGrWork"] input')].some((input) => input === document.activeElement || (input.type === "radio" ? input.checked !== input.defaultChecked : input.value !== input.defaultValue));
    const timer = root.setInterval(() => {
      if (!node.isConnected || !clocks[0].el.isConnected) { root.clearInterval(timer); return; }
      const now = Date.now();
      for (const { el, row } of clocks) {
        el.innerHTML = clockParts(rules, rules.grWorkSeconds(row, now));
        const ot = el.closest(".gra-work")?.querySelector("[data-gra-ot]");
        if (ot) ot.textContent = rules.grClock(num(ot.dataset.graOt) + rules.grWorkSpan(row, now).ot);
      }
      if (clocks.some(({ row }, index) => phase(row, now) !== first[index]) && !busy()) { root.clearInterval(timer); root.renderRoute?.(); }
    }, 1000);
  }
  function bindPage(node, pageCtx) {
    bindClocks(node, pageCtx.rules);
    node.querySelectorAll("[data-gr-filter]").forEach((select) => select.addEventListener("change", () => { location.hash = pageCtx.pageUrl({ [select.name]: select.value || null, n: null }); }));
    node.querySelectorAll('form[data-rf-form="addGrRecord"], form[data-rf-form="submitGrWork"]').forEach((form) => bindRecordForm(pageCtx, form));
    node.querySelectorAll('form[data-rf-form="saveGrConfig"]').forEach((form) => bindSettings(form));
    node.querySelectorAll('form[data-rf-form="assignGrWork"]').forEach((form) => bindAssign(pageCtx, form));
    pageCtx.ui?.enhanceDates?.(node);
  }

  // ---------- หน้าแรกของโมดูล ----------
  function landing(ctx) {
    const jobId = ctx.params.get("job");
    if (jobId) return { ...jobView(ctx, jobId), bind: bindPage, actions: true };
    const id = ctx.view?.id;
    const head = (extra = "") => F.viewHead(ctx, extra);
    if (id === "log") return { html: `${head()}${logView(ctx)}`, bind: bindPage, actions: true };
    // ยางเส้นยาว: ตารางคลัง SR ใช้ตัวกรองของโมดูล SR (data-sr-filter → ctx.pageUrl ของหน้านี้)
    // ?tab=materials / incoming / wh = หน้าเฉพาะ PT / BG / PK (modules/dept-pages.js)
    const own = root.MNP_DEPT_PAGES?.view?.(ctx, id);
    if (own) return { html: `${head()}${own}`, bind: bindPage, actions: true };
    if (id === "rods" && deptOf(ctx) === "GR") return { html: `${head()}${rodsView(ctx)}`, bind: (node, pageCtx) => { bindPage(node, pageCtx); root.MNP_SR?.bindPage?.(node, pageCtx); }, actions: true };
    if ((id === "pk" && deptOf(ctx) !== "PK") || (id === "wh" && deptOf(ctx) === "PK")) return { html: `${head()}${pkView(ctx)}`, bind: bindPage, actions: true };
    if (id === "summary") return { html: `${head()}${summaryView(ctx)}`, bind: bindPage, actions: true };
    if (id === "settings") return { html: `${head()}${settingsView(ctx)}`, bind: bindPage, actions: true };
    if (id === "assign") return { html: `${head()}${assignView(ctx)}`, bind: bindPage, actions: true };
    return { html: workView(ctx), bind: bindPage, actions: true };
  }

  const MENU = Object.freeze([
    Object.freeze({ ...F.workItem(workCount), owns: ["job"] }),
    Object.freeze({ id: "assign", label: "มอบหมายงาน", icon: "approve", params: { tab: "assign" }, when: (user) => Boolean(root.MNP_BOM_ACTIONS?.helpers?.canGrAssign?.(user)) }),
    Object.freeze({ id: "log", label: "บันทึกผลรายวัน", icon: "clipboard", params: { tab: "log" } }),
    // ?tab=rods คงไว้: ลิงก์ "ยางเส้นยาว" ของ BOM (module-bom.js rodsRedirect) ชี้มาที่นี่
    Object.freeze({ id: "rods", label: "ยางเส้นยาว", icon: "ruler", params: { tab: "rods" } }),
    Object.freeze({ id: "pk", label: "ส่งให้ PK", icon: "box", params: { tab: "pk" } }),
    Object.freeze({ id: "summary", label: "สรุปผล", icon: "chart", params: { tab: "summary" } }),
    Object.freeze({ id: "settings", label: "ตั้งค่าขั้นตอนและเป้า", icon: "settings", params: { tab: "settings" }, when: (user) => Boolean(root.MNP_BOM_ACTIONS?.helpers?.canGrLead?.(user)) }),
  ]);
  const KEEP = Object.freeze(["own", "loc", "day", "w", "s", "m", "item", "cust", "ord", "a", "it", "j"]);

  // ชิ้นส่วนที่ modules/dept-pages.js (หน้าเฉพาะ PT / BG / PK) ใช้ร่วม
  const kit = Object.freeze({ ROUTES, deptOf, grUrl, jobHref, logHref, leadFor, recordFor, targetOf, grJobs, canSendOrder, waitingOf, handoverRows, handoverHead, sendRowsOf, whCancelable, backLink, rowAttr, mainLink, orderOf, uomText, isActive, dash, num, ACTIVE, LIVE, READ_ONLY, dayText, bindAssign });
  root.MNP_GR_PAGES = Object.freeze({ landing, MENU, KEEP, grJobs, workCount, pkCards, recordRows, kit });
})(window);
