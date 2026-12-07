// รายงานทดสอบ MDR ของ MNP LAB — การเชื่อมต่อของหน้า (#/lab?module=mdr): อ่านฟีด อัปโหลดไฟล์ .ini วาดกราฟ และผูกเหตุการณ์
// ข้อมูลล้วนที่ lab-mdr-model.js · HTML/SVG ที่ lab-mdr-views.js · module-lab.js ตัดสินสิทธิ์ของหน้า (labAccess) แล้วเรียก open()
//
// สิทธิ์จริงอยู่ที่ RPC: app_lab_mdr_feed, app_lab_mdr_curves และ app_lab_mdr_out_of_range ตรวจ private.can_access_lab ทุกครั้ง · app_lab_mdr_upload ตรวจ
// private.can_write_lab (admin และบัญชี lab-only อัปโหลดได้ · ID ในรายชื่อ private.lab_access_employee_nos ดูได้อย่างเดียว)
// เงื่อนไขทดสอบ · t90 · นาทีที่กราฟนิ่ง ของรายการสูตร (20270214010000): app_lab_mdr_cure_times อ่าน (can_access_lab)
// สัญญาณแนวโน้ม (20270211010000): app_lab_mdr_trend อ่าน (can_access_lab · หัวหน้าแผนก RB ดูได้อย่างเดียว) · app_lab_mdr_trend_ack รับทราบ (can_write_lab)
// ไฟล์กราฟของ F2 (`<ชื่อ>$<ID>.ini` ไม่มีหัวไฟล์) เลือกพร้อมไฟล์ผลได้ในครั้งเดียว: ส่งไฟล์ผลก่อน แล้วแนบกราฟกับผลที่มีอยู่ด้วย app_lab_mdr_attach_curves
// (20270119010000 · ถ้าฐานข้อมูลยังไม่มีฟังก์ชันนี้ ไฟล์ผลยังบันทึกตามปกติและสรุปบอกว่ายังบันทึกกราฟไม่ได้)
// ไฟล์รายงานทดสอบของผู้ทดสอบ (xlsx แม้นามสกุล .xls) เลือกพร้อมไฟล์อื่นได้ในครั้งเดียว: ดูไบต์แรกของไฟล์ที่ไม่ใช่ .ini แล้วอ่านด้วย bom-xlsx.js (window.MNP_BOM_XLSX)
// ส่งล็อตเข้า app_lab_mdr_set_lots หลังไฟล์ผลและไฟล์กราฟ (20270205010000 · ถ้าฐานข้อมูลยังไม่มีฟังก์ชันนี้ ทุกอย่างอื่นทำงานตามปกติและสรุปบอกว่ายังบันทึกล็อตไม่ได้)
// ไม่มีรีเฟรชอัตโนมัติ: ข้อมูลเปลี่ยนเมื่อมีคนอัปโหลดเท่านั้น หน้านี้อ่านใหม่หลังอัปโหลดของตัวเองและทุกครั้งที่เปิดหน้า
// เปลี่ยนสูตร = อ่านใหม่แล้ววาดเฉพาะเนื้อหา และแก้ URL ด้วย replaceState (ผลการอัปโหลดที่แสดงอยู่ไม่หาย)
// เปลี่ยนช่วงวันของกราฟแรงบิด = อ่านเฉพาะกราฟ (app_lab_mdr_curves; วันเดียวของ feed ไม่ต้องอ่านซ้ำ) URL มี date= เมื่อแสดงวันเดียวที่ต่างจากช่วงเริ่มต้น (F1 = วันล่าสุด · F2 = ทุกวัน)
// ไฟล์นี้โหลดก่อน app.js — เรียก helper ของ app.js (state, sb, app, shell, bindShell, loadingShell, closePopup, friendlyError) เฉพาะตอนเปิดหน้า/ผู้ใช้กด
(function registerLabMdrPage() {
  const model = window.MNP_LAB_MDR;
  const views = window.MNP_LAB_MDR_VIEWS;
  const rangeKit = window.MNP_LAB_RANGE;
  const calendarKit = window.MNP_LAB_CALENDAR;
  if (!model || !views || !rangeKit) return;

  const INVALID_TEST = "ข้อมูลในไฟล์ไม่ผ่านการตรวจของระบบ";
  const INVALID_LOT = "แถวในรายงานไม่ผ่านการตรวจของระบบ (แถวอื่นของไฟล์ส่งตามปกติ)";
  let version = 0;
  let current = null; // หน้าสูตร/รายการที่วาดอยู่: { route, data, observer, hidden:Set, mine, denied }
  let lastRoute = null;
  // route ล่าสุดที่ขอ (lastRoute: ใช้วาดใหม่หลังอัปโหลด แม้การอ่านครั้งก่อนล้มเหลว) · trendMode = ค่าที่ผู้ใช้เลือกให้กราฟแนวโน้มแสดง (views.CHART_MODES)
  let trendMode = "delta";
  // ช่วงวันของกราฟแนวโน้มและตาราง (views.trendRange) และของกราฟแรงบิด (views.curveRange) คงไว้เมื่อวาดสูตรเดิมใหม่ (หลังอัปโหลด)
  // เปลี่ยนสูตร/ชุดทดสอบ หรือเปิดหน้าใหม่ = เริ่มที่ล่าสุดใหม่ (กราฟแรงบิด: วันของ ?date= ถ้ามี)
  let trendZoom = { kind: "latest" };
  let curveZoom = { kind: "latest" };
  // เงื่อนไข (เวลาทดสอบ · อุณหภูมิ) ของกราฟแนวโน้ม (model.conditionKey) null = เงื่อนไขที่มีผลมากที่สุด · เริ่มใหม่เมื่อเปลี่ยนสูตร
  let trendCondition = null;
  let zoomOwner = "";
  // นับคำขอฟีด: เปลี่ยนสูตรเร็ว ๆ แล้วคำตอบของสูตรก่อนมาทีหลัง = ไม่วาดทับสูตรที่เลือกล่าสุด (แบบเดียวกับ request ของกราฟแรงบิด)
  let paintSeq = 0;
  // ผลของคอลัมน์ "นอกช่วง" ในรายการสูตร (views.outOfRangeRuns) ต่อ ชุด|สูตร|จำนวนครั้ง|วันล่าสุด — ผลเดิมใช้ต่อได้จนกว่าสูตรจะมีผลใหม่ · ล้างเมื่ออัปโหลดผลทดสอบใหม่สำเร็จ (ค่าอาจถูกแทนที่โดยจำนวนครั้งเท่าเดิม) กราฟและล็อตไม่เปลี่ยนค่า จึงไม่ล้าง
  const outOfRangeCache = new Map();
  const outOfRangeKey = (part, item) => `${part}|${item.formula}|${item.tests}|${item.last_date}`;
  const OUT_OF_RANGE_PARALLEL = 3;

  // โทรศัพท์ (จอกว้าง ≤ 640px: views.PHONE_QUERY ตรงกับ @media ใน styles.css): กราฟสูงตามจอ ป้ายอยู่ในแถบเหนือกราฟ ปุ่มเส้นเป็นแถวเลื่อน อ่านใหม่ทุกครั้งที่ใช้ (หมุนจอได้)
  const isPhone = () => Boolean(window.matchMedia?.(views.PHONE_QUERY)?.matches);
  const phoneShape = () => (isPhone() ? { height: views.phoneChartHeight(window.innerHeight) } : null);

  const isDenied = (error) => /NOT_AUTHORIZED|AUTH_REQUIRED|JWT expired/.test(String(error?.message ?? "")) || error?.code === "PGRST301";

  function release(entry) {
    entry?.observer?.disconnect();
    entry?.unwatch?.();
  }
  function dispose() {
    release(current);
    current = null;
  }
  window.addEventListener("hashchange", () => { version += 1; dispose(); });

  async function loadFeed(route) {
    const employee = state.employee;
    const { data, error } = await sb.rpc("app_lab_mdr_feed", { p_part: route.part, p_formula: route.formula || null, p_date: route.date || null });
    if (error) throw error;
    if (state.employee !== employee) throw new Error("AUTH_REQUIRED");
    if (!data || !Array.isArray(data.formulas) || !Array.isArray(data.tests) || !Array.isArray(data.curves)) throw new Error("LAB_FEED_UNREADABLE");
    return {
      formulas: data.formulas,
      // F2 ที่ยางไม่พองตัว: t50/t90 ไม่นับ (ใช้ตอนแสดงผล ไม่แก้ข้อมูลที่เก็บไว้)
      tests: model.applyDisplayRules(model.normalizeTests(data.tests, route.formula), route.part),
      curveDate: data.curve_date ? String(data.curve_date) : null,
      curves: data.curves.filter((item) => Array.isArray(item?.curve)).map((item) => ({ id: item.id, curve: item.curve.map(Number) })),
    };
  }

  /* ---------- เปิดหน้า ---------- */

  async function open(params, { denied, title, path }) {
    dispose();
    zoomOwner = ""; // เปิดหน้าใหม่ (ไม่ใช่ goTo ในหน้าเดิม) = ช่วงเริ่มที่ล่าสุดเสมอ
    const mine = ++version;
    const route = model.readRoute(params);
    // บัญชีดูอย่างเดียว (labWrite === false จาก app_lab_can_write) ไม่เห็นปุ่มอัปโหลด — ฐานข้อมูลปฏิเสธอยู่แล้ว นี่เป็น UX
    app.innerHTML = shell(views.page(route, { canUpload: state.employee?.labWrite !== false }), path, title);
    bindShell();
    bindUpload(mine, denied);
    await paint(route, mine, denied);
  }

  // อ่านฟีดของ route แล้ววาดเนื้อหา (หัวโมดูล แท็บ และผลการอัปโหลดไม่ถูกวาดใหม่)
  async function paint(route, mine, denied) {
    const body = document.querySelector("#mdr-body");
    if (!body) return;
    lastRoute = route;
    const ticket = ++paintSeq;
    body.setAttribute("aria-busy", "true");
    let data;
    try {
      // หน้าสูตร: ช่วงอ้างอิงที่ตั้งไว้อ่านพร้อมฟีด (กราฟแนวโน้มและ ▲▼ ของตารางวาดครั้งแรกด้วยช่วงที่ถูกต้อง) · loadReferences ไม่โยนข้อผิดพลาด
      const [feed, references] = await Promise.all([loadFeed(route), route.formula ? loadReferences(route.part, route.formula) : null]);
      data = references ? { ...feed, references } : feed;
    } catch (error) {
      if (mine !== version || ticket !== paintSeq) return;
      if (isDenied(error)) { denied(); return; }
      body.removeAttribute("aria-busy");
      body.innerHTML = `<section class="card">${window.MNP_LAB_SECTIONS.emptyBlock("อ่านผลทดสอบ MDR ไม่สำเร็จ", { hint: friendlyError(error) })}</section>`;
      return;
    }
    if (mine !== version || ticket !== paintSeq) return;
    release(current);
    // ล็อตใน URL = หน้าสูตรแสดงเฉพาะครั้งของล็อตนั้น (ทั้งตาราง กราฟแนวโน้ม และกราฟแรงบิด) · ล็อตที่ไม่ใช่ของสูตรนี้ = filter null ไม่มีครั้งไหนตรง
    const filter = route.formula && route.lot ? model.lotFilter(route.lot, route.formula) : null;
    if (route.formula && route.lot) data = { ...data, tests: data.tests.filter((test) => model.inLot(test, filter)), lot: { filter } };
    current = { route, data, observer: null, hidden: new Set(), mine, denied };
    body.removeAttribute("aria-busy");
    const owner = `${route.part}|${route.formula}|${route.lot || ""}`;
    if (owner !== zoomOwner) {
      zoomOwner = owner;
      trendZoom = { kind: "latest" };
      trendCondition = null;
      trendFocus = null;
      ackOpen = null;
      // ล็อตที่ไม่ระบุวัน = กราฟแรงบิดของวันทดสอบล่าสุดของล็อตนั้น (ไม่ใช่ค่าเริ่มต้นของชุด)
      curveZoom = route.date ? views.curveZoomFor(model.groupByDate(data.tests), route.date) : route.lot ? { kind: "latest" } : views.curveDefaultZoom(route.part);
    }
    const known = new Map(data.formulas.flatMap((item) => (outOfRangeCache.has(outOfRangeKey(route.part, item)) ? [[item.formula, outOfRangeCache.get(outOfRangeKey(route.part, item))]] : [])));
    // ผลที่รู้แล้วของคอลัมน์ "นอกช่วง" (สำหรับเรียงแถว): จาก cache และสูตรที่ผลน้อยเกินจะมีช่วงปกติ · loadOutOfRange เติมที่เหลือ
    for (const item of data.formulas) { const none = views.outOfRangeKnown(item); if (none) known.set(item.formula, none); }
    current.oor = known;
    // คอลัมน์ "แนวโน้ม": Map ว่าง = ทุกช่องรออ่าน (loadTrendList) · null = ฐานข้อมูลยังไม่มี app_lab_mdr_trend ไม่มีคอลัมน์
    current.trend = trendMissing ? null : new Map();
    current.trendResult = null;
    // สี่คอลัมน์ เงื่อนไขทดสอบ · t90 · นาทีที่กราฟนิ่ง · เวลาทดสอบแนะนำ: Map ว่าง = ทุกช่องรออ่าน (loadCureList) · null = ฐานข้อมูลยังไม่มี app_lab_mdr_cure_times ไม่มีคอลัมน์
    current.cure = cureMissing ? null : new Map();
    body.innerHTML = route.formula ? views.formulaBody(route, data, trendZoom, curveZoom, trendCondition)
      : views.overview(route.part, data.formulas, { canUpload: state.employee?.labWrite !== false, outOfRange: known, sorted: oorSorted, trend: current.trend, trendSorted, cure: current.cure, cureSorted });
    bindLotForm();
    if (route.formula) {
      // ถามสัญญาณก่อนผูกกราฟ (คำขอออกพร้อมกับกราฟแรงบิด) · คำตอบมาหลัง bindFormula เสมอ จึงวาดแถบและเน้นกราฟได้
      void loadTrendFormula(route, mine, ticket);
      bindFormula();
    } else {
      bindOverview();
      void loadOutOfRange(route, data.formulas, mine, ticket);
      void loadTrendList(route, data.formulas, mine, ticket);
      void loadCureList(route, data.formulas, mine, ticket);
    }
  }

  // รายการสูตร: ปุ่มเรียงตามคอลัมน์ "นอกช่วง" (จำไว้จนโหลดหน้าใหม่ ใช้กับทั้ง F1 และ F2) · ปุ่ม "–" แสดงเหตุผลในบรรทัดใต้ตาราง (แตะซ้ำ = ซ่อน)
  // ผลที่มาทีหลัง (loadOutOfRange) เรียงแถวใหม่ด้วย reorderOverview เมื่อกำลังเรียงอยู่
  let oorSorted = false;
  function reorderOverview() {
    const tbody = document.querySelector(".lab-mdr-overview tbody");
    if (!tbody || !current || current.route.formula) return;
    const rows = new Map([...tbody.querySelectorAll("tr[data-formula]")].map((row) => [row.dataset.formula, row]));
    const names = current.data.formulas.map((item) => item.formula);
    const order = cureSorted && current.cure ? views.sortByCure(names, current.cure, cureSorted) : trendSorted && current.trend ? views.sortByTrend(names, current.trend) : oorSorted ? views.sortByOutOfRange(names, current.oor) : names;
    // แถวเหตุผลที่เปิดอยู่ปิดก่อนเรียง (ไม่ค้างใต้แถวอื่น) · ย้ายเฉพาะเมื่อลำดับเปลี่ยน และคืนโฟกัส (appendChild ของโหนดที่โฟกัสอยู่ทำให้โฟกัสหลุด)
    const now = [...tbody.querySelectorAll("tr[data-formula]")].map((row) => row.dataset.formula);
    if (now.join("\n") === order.join("\n")) return;
    closeOorWhy(tbody);
    const focused = document.activeElement;
    for (const name of order) { const row = rows.get(name); if (row) tbody.appendChild(row); }
    if (focused && focused !== document.activeElement && tbody.contains?.(focused)) focused.focus?.();
  }
  function closeOorWhy(scope) {
    scope.querySelectorAll(".lab-mdr-oor-whyrow").forEach((row) => row.remove());
    scope.querySelectorAll("[data-oor-why], [data-trend-why], [data-cure-why]").forEach((button) => button.setAttribute("aria-expanded", "false"));
  }
  // สถานะของปุ่มเรียงบนหัวคอลัมน์ (aria-sort ที่ th · ลูกศร · คำบอกการกระทำ)
  function paintSort(button, on) {
    if (!button) return;
    const head = button.closest?.("th");
    if (on) head?.setAttribute("aria-sort", "descending"); else head?.removeAttribute("aria-sort");
    button.title = button.title.replace(/ · กดเพื่อ.*$/, ` · กดเพื่อ${views.sortAction(on)}`);
    const mark = button.querySelector(".lab-mdr-sort-mark");
    if (mark) mark.textContent = on ? "↓" : "↕";
    const said = button.querySelector(".lab-mdr-sort-sr");
    if (said) said.textContent = ` กดเพื่อ${views.sortAction(on)}`;
  }
  function bindOverview() {
    const section = document.querySelector(".lab-mdr-formulas");
    if (!section) return;
    section.addEventListener("click", (event) => {
      // เรียงได้ทีละคอลัมน์: กดคอลัมน์หนึ่ง = อีกคอลัมน์เลิกเรียง
      const sort = event.target.closest?.("#mdr-oor-sort, #mdr-trend-sort, #mdr-t90-sort, #mdr-plateau-sort");
      if (sort) {
        const kind = CURE_SORTS[sort.id];
        if (kind) { cureSorted = cureSorted === kind ? "" : kind; if (cureSorted) { oorSorted = false; trendSorted = false; } }
        else if (sort.id === "mdr-trend-sort") { trendSorted = !trendSorted; if (trendSorted) { oorSorted = false; cureSorted = ""; } }
        else { oorSorted = !oorSorted; if (oorSorted) { trendSorted = false; cureSorted = ""; } }
        paintSort(section.querySelector("#mdr-oor-sort"), oorSorted);
        paintSort(section.querySelector("#mdr-trend-sort"), trendSorted);
        paintSort(section.querySelector("#mdr-t90-sort"), cureSorted === "t90");
        paintSort(section.querySelector("#mdr-plateau-sort"), cureSorted === "plateau");
        reorderOverview();
        return;
      }
      // "–": เหตุผลขึ้นในแถวใต้แถวนั้นเอง (เห็นทันทีบนโทรศัพท์แม้รายการยาว) แตะซ้ำ = ซ่อน · เปิดได้ทีละแถว
      const dash = event.target.closest?.("[data-oor-why], [data-trend-why], [data-cure-why]");
      const row = dash?.closest("tr");
      if (!dash || !row) return;
      const open = dash.getAttribute("aria-expanded") === "true";
      closeOorWhy(section);
      if (open) return;
      dash.setAttribute("aria-expanded", "true");
      // ปุ่มของสี่คอลัมน์ t90/กราฟนิ่ง/เวลาทดสอบแนะนำ: ทุกเงื่อนไขของสูตรในแถวเดียว (views.cureDetailRow)
      if (dash.hasAttribute("data-cure-why")) {
        row.insertAdjacentHTML("afterend", views.cureDetailRow(row.dataset.formula ?? "", current?.cure?.get(row.dataset.formula ?? "") ?? { failed: true }, row.cells?.length || 9));
        return;
      }
      const reason = dash.dataset.trendWhy
        ? views.trendReason(current?.trend?.get(row.dataset.formula ?? "") ?? { failed: true })
        : views.oorReason({ [dash.dataset.oorWhy]: true });
      row.insertAdjacentHTML("afterend", views.outOfRangeWhyRow(row.dataset.formula ?? "", reason, row.cells?.length || 5));
    });
  }

  // คอลัมน์ "นอกช่วง" ของรายการสูตร: อ่านผลของทุกสูตรในชุดครั้งเดียวจาก app_lab_mdr_out_of_range (20270207010000) แล้วใส่ผลลงช่อง
  // ฐานข้อมูลที่ยังไม่มีฟังก์ชันนั้น (PGRST202/42883): จำไว้ไม่ถามอีกจนโหลดหน้าใหม่ แล้วอ่านทีละสูตรแบบเดิม (loadOutOfRangeEach)
  // สูตรที่คำตอบไม่มี (เพิ่งอัปโหลดหลังอ่านรายการ) ก็อ่านทีละสูตร · อ่านไม่สำเร็จด้วยเหตุอื่น = "–" ทุกช่องที่รอ (ไม่จำไว้ ลองใหม่เมื่อเปิดรายการอีกครั้ง)
  // สิทธิ์ถูกถอน = "–" ทุกช่องที่รอ · สูตรที่มีผลน้อยกว่าเกณฑ์ช่วงปกติไม่ต้องถาม (views.outOfRangeKnown) · เปลี่ยนหน้า/วาดใหม่ = หยุด
  let summaryMissing = false;
  async function loadOutOfRange(route, formulas, mine, ticket) {
    const todo = formulas.filter((item) => !views.outOfRangeKnown(item) && !outOfRangeCache.has(outOfRangeKey(route.part, item)));
    const alive = () => mine === version && ticket === paintSeq && !current?.route.formula;
    if (!todo.length) return;
    const fill = (item, result) => {
      current?.oor?.set(item.formula, result);
      document.querySelectorAll("[data-oor]").forEach((cell) => { if (cell.dataset.oor === item.formula) cell.innerHTML = views.outOfRangeCell(result); });
      if (oorSorted) reorderOverview();
    };
    const failWaiting = () => {
      document.querySelectorAll(".lab-mdr-oor-wait").forEach((wait) => {
        const formula = wait.closest?.("[data-oor]")?.dataset.oor;
        if (formula) current?.oor?.set(formula, { failed: true });
        wait.outerHTML = views.outOfRangeCell({ failed: true });
      });
      if (oorSorted) reorderOverview();
    };
    if (summaryMissing) return loadOutOfRangeEach(route, todo, alive, fill, failWaiting);
    const employee = state.employee;
    let summary = null;
    try {
      const { data, error } = await sb.rpc("app_lab_mdr_out_of_range", { p_part: route.part });
      if (error) throw error;
      if (state.employee !== employee) throw new Error("AUTH_REQUIRED");
      summary = views.outOfRangeFromSummary(data);
      if (!summary) throw new Error("LAB_OOR_UNREADABLE");
    } catch (error) {
      if (isMissingRpc(error)) {
        summaryMissing = true;
        if (alive()) await loadOutOfRangeEach(route, todo, alive, fill, failWaiting);
        return;
      }
      if (alive()) failWaiting();
      return;
    }
    if (!alive()) return;
    const rest = [];
    for (const item of todo) {
      const result = summary.get(item.formula);
      if (!result) { rest.push(item); continue; }
      outOfRangeCache.set(outOfRangeKey(route.part, item), result);
      fill(item, result);
    }
    if (rest.length) await loadOutOfRangeEach(route, rest, alive, fill, failWaiting);
  }

  // ทางเดิม (ก่อน 20270207010000): ฟีดของรายการไม่มีผลรายครั้ง จึงอ่านทีละสูตร (app_lab_mdr_feed ของสูตรนั้น ทีละ 3 สูตร) แล้วคำนวณด้วย views.outOfRangeRuns
  // อ่านไม่สำเร็จ = "–" เฉพาะสูตรนั้น
  // ช่วงอ้างอิงที่ตั้งไว้ของทั้งชุด (ถ้าฐานข้อมูลมี) อ่านครั้งเดียวก่อน ให้ผลตรงกับ app_lab_mdr_out_of_range
  async function loadOutOfRangeEach(route, todo, alive, fill, failWaiting) {
    const references = (await loadReferences(route.part, null)).active;
    if (!alive()) return;
    let next = 0;
    async function worker() {
      while (next < todo.length && alive()) {
        const item = todo[next];
        next += 1;
        let result;
        try {
          const feed = await loadFeed({ part: route.part, formula: item.formula });
          const runs = views.outOfRangeRuns(model.groupByDate(feed.tests), references.filter((row) => row.formula === item.formula));
          result = runs ? { count: runs.count } : { none: true };
          // ตรวจก่อนจำ: worker ที่หมดอายุ (อัปโหลดล้าง cache แล้ววาดใหม่) ต้องไม่เติม cache ด้วยผลเก่า
          if (alive()) outOfRangeCache.set(outOfRangeKey(route.part, item), result);
        } catch (error) {
          // สิทธิ์ถูกถอน: ช่องที่ยังรออยู่เป็น "–" (ไม่ค้าง "…") แล้วหยุดทุก worker
          if (isDenied(error)) {
            next = todo.length;
            if (alive()) failWaiting();
            return;
          }
          result = { failed: true };
        }
        if (!alive()) return;
        fill(item, result);
      }
    }
    await Promise.all(Array.from({ length: Math.min(OUT_OF_RANGE_PARALLEL, todo.length) }, worker));
  }

  /* ---------- สัญญาณแนวโน้ม (app_lab_mdr_trend · 20270211010000) ---------- */
  // ฐานข้อมูลที่ยังไม่มีฟังก์ชันนี้ (PGRST202/42883): จำไว้ไม่ถามอีกจนโหลดหน้าใหม่ · รายการไม่มีคอลัมน์ "แนวโน้ม" และหน้าสูตรไม่มีแถบสัญญาณ (ไม่มีข้อความเตือน)
  // อ่านไม่สำเร็จด้วยเหตุอื่น = ช่อง "–" (เหตุผล: อ่านไม่สำเร็จ) และไม่มีแถบ · ไม่เรียก denied(): ฟีดของหน้าเป็นตัวตัดสินสิทธิ์ของหน้า
  // trendSorted = เรียงรายการตามคอลัมน์ "แนวโน้ม" · trendFocus = id ของสัญญาณที่เน้นในกราฟแนวโน้ม · ackOpen = id ของสัญญาณที่เปิดช่องสาเหตุอยู่
  let trendMissing = false;
  let trendSorted = false;
  let trendFocus = null;
  let ackOpen = null;
  async function loadTrend(part, formula) {
    if (trendMissing) return { missing: true };
    const employee = state.employee;
    try {
      const { data, error } = await sb.rpc("app_lab_mdr_trend", { p_part: part, p_formula: formula || null });
      if (error) throw error;
      if (state.employee !== employee) throw new Error("AUTH_REQUIRED");
      const summary = views.trendFromSummary(data);
      return summary ? { summary } : { failed: true };
    } catch (error) {
      if (isMissingRpc(error)) {
        trendMissing = true;
        return { missing: true };
      }
      return { failed: true };
    }
  }

  async function loadTrendList(route, formulas, mine, ticket) {
    const alive = () => mine === version && ticket === paintSeq && !current?.route.formula;
    const answer = await loadTrend(route.part, null);
    if (!alive() || !current.trend) return;
    if (answer.missing) {
      current.trend = null;
      trendSorted = false;
      closeOorWhy(document);
      document.querySelectorAll(".lab-mdr-trend-col").forEach((cell) => cell.remove());
      reorderOverview();
      return;
    }
    for (const item of formulas) current.trend.set(item.formula, views.trendResult(answer.summary ?? null, item.formula));
    document.querySelectorAll("[data-trend-cell]").forEach((cell) => {
      const result = current.trend.get(cell.dataset.trendCell);
      if (result) cell.innerHTML = views.trendCell(result);
    });
    if (trendSorted) reorderOverview();
  }

  /* ---------- เงื่อนไขทดสอบ · t90 · นาทีที่กราฟนิ่ง ของรายการสูตร (app_lab_mdr_cure_times · 20270214010000) ---------- */
  // อ่านครั้งเดียวต่อการวาดรายการ (ไม่จำไว้: คำตอบเล็กและเปลี่ยนเมื่อมีคนอัปโหลด) · ฐานข้อมูลที่ยังไม่มีฟังก์ชันนี้ (PGRST202/42883): จำไว้ไม่ถามอีกจนโหลดหน้าใหม่ และสี่คอลัมน์หายไป
  // อ่านไม่สำเร็จด้วยเหตุอื่น หรือสูตรที่คำตอบไม่มี (เพิ่งอัปโหลดหลังอ่านรายการ) = "–" (เหตุผล: อ่านไม่สำเร็จ) · ไม่เรียก denied(): ฟีดของหน้าเป็นตัวตัดสินสิทธิ์ของหน้า
  // cureSorted = เรียงรายการตาม t90 สูงสุด ("t90") หรือนาทีที่กราฟนิ่งสูงสุด ("plateau") · "" = ไม่เรียงตามสองคอลัมน์นี้
  const CURE_SORTS = { "mdr-t90-sort": "t90", "mdr-plateau-sort": "plateau" };
  let cureMissing = false;
  let cureSorted = "";
  async function loadCureList(route, formulas, mine, ticket) {
    const alive = () => mine === version && ticket === paintSeq && !current?.route.formula;
    if (cureMissing || !current?.cure) return;
    const employee = state.employee;
    let summary = null;
    try {
      const { data, error } = await sb.rpc("app_lab_mdr_cure_times", { p_part: route.part });
      if (error) throw error;
      if (state.employee !== employee) throw new Error("AUTH_REQUIRED");
      summary = views.cureFromSummary(data);
    } catch (error) {
      if (isMissingRpc(error)) cureMissing = true;
    }
    if (!alive() || !current.cure) return;
    if (cureMissing) {
      current.cure = null;
      cureSorted = "";
      closeOorWhy(document);
      document.querySelectorAll(".lab-mdr-cure-col").forEach((cell) => cell.remove());
      reorderOverview();
      return;
    }
    const tests = new Map(formulas.map((item) => [item.formula, item]));
    for (const item of formulas) current.cure.set(item.formula, views.cureResult(summary, item.formula));
    document.querySelectorAll("[data-cure-cell]").forEach((cell) => {
      const result = current.cure.get(cell.dataset.cureFormula);
      if (result) cell.innerHTML = views.cureCell(cell.dataset.cureCell, result, tests.get(cell.dataset.cureFormula));
    });
    if (cureSorted) reorderOverview();
  }

  /* ---------- ช่วงอ้างอิงที่ตั้งไว้ (app_lab_mdr_reference · 20270212010000) ---------- */
  // คืน { active, history } · ฐานข้อมูลที่ยังไม่มีฟังก์ชันนี้ (PGRST202/42883) = { missing } จำไว้ไม่ถามอีกจนโหลดหน้าใหม่ · อ่านไม่สำเร็จด้วยเหตุอื่น = { failed }
  // ทั้งสองกรณี active ว่าง = ช่วงอ้างอิงอัตโนมัติทุกเงื่อนไข และไม่มีปุ่ม "ตั้งช่วงอ้างอิง" · formula = null คืนช่วงที่ใช้อยู่ของทุกสูตรในชุด (ไม่มีประวัติ)
  let referenceMissing = false;
  async function loadReferences(part, formula) {
    if (referenceMissing) return { active: [], history: [], missing: true };
    const employee = state.employee;
    try {
      const { data, error } = await sb.rpc("app_lab_mdr_reference", { p_part: part, p_formula: formula || null });
      if (error) throw error;
      if (state.employee !== employee) throw new Error("AUTH_REQUIRED");
      return views.referenceFromSummary(data) ?? { active: [], history: [], failed: true };
    } catch (error) {
      if (isMissingRpc(error)) {
        referenceMissing = true;
        return { active: [], history: [], missing: true };
      }
      return { active: [], history: [], failed: true };
    }
  }

  // หน้าสูตร: อ่านสัญญาณของสูตรนี้แล้ววาดแถบ (#mdr-alerts) · notice = ข้อความสถานะใต้แถบ (เช่น สัญญาณหายไประหว่างพิมพ์สาเหตุ)
  async function loadTrendFormula(route, mine, ticket, notice = "") {
    const alive = () => mine === version && ticket === paintSeq && current?.route.formula === route.formula;
    const answer = await loadTrend(route.part, route.formula);
    if (!alive()) return;
    current.trendResult = answer.summary ? views.trendResult(answer.summary, route.formula) : null;
    // จำนวนวันทดสอบขั้นต่ำของสัญญาณ (min_days): การ์ดกราฟแนวโน้มบอก "ยังเตือนแนวโน้มไม่ได้" ของค่าและเงื่อนไขที่แสดง · null = ไม่มีข้อมูลสัญญาณ (ฐานข้อมูลเก่า / อ่านไม่สำเร็จ)
    current.trendMinDays = answer.summary ? answer.summary.minDays : null;
    const alerts = current.trendResult?.alerts ?? [];
    if (trendFocus !== null && !alerts.some((alert) => alert.id === trendFocus)) trendFocus = null;
    if (ackOpen !== null && !alerts.some((alert) => alert.id === ackOpen && !alert.acknowledged)) ackOpen = null;
    paintAlerts(notice);
    current.trendView?.redraw();
  }
  function paintAlerts(notice = "") {
    const slot = document.querySelector("#mdr-alerts");
    if (!slot || !current) return;
    slot.innerHTML = views.trendStrip(current.trendResult, {
      canAck: state.employee?.labWrite !== false, conditions: model.conditionsOf(current.data.tests).length, focused: trendFocus, ackOpen, notice,
    });
  }
  const focusedAlert = () => current?.trendResult?.alerts?.find((alert) => alert.id === trendFocus) ?? null;
  // แตะสัญญาณ = กราฟแนวโน้มแสดงค่าและเงื่อนไขของสัญญาณนั้น เน้นช่วงที่เตือน แล้วเลื่อนกราฟเข้ามาในจอ · แตะซ้ำ = เลิกเน้น
  function focusAlert(id) {
    const alert = current?.trendResult?.alerts?.find((item) => item.id === id);
    if (!alert) return;
    trendFocus = trendFocus === id ? null : id;
    document.querySelectorAll("[data-trend-alert]").forEach((button) => button.setAttribute("aria-pressed", String(Number(button.dataset.trendAlert) === trendFocus)));
    if (trendFocus === null) current.trendView?.redraw();
    else current.trendView?.focus(alert);
  }
  // แถบสัญญาณ: ผูกครั้งเดียวต่อการวาดหน้าสูตร (แถบถูกวาดใหม่ภายในกล่องเดิม)
  function bindAlerts(route) {
    const slot = document.querySelector("#mdr-alerts");
    if (!slot) return;
    slot.addEventListener("click", (event) => {
      const main = event.target.closest?.("[data-trend-alert]");
      if (main) { focusAlert(Number(main.dataset.trendAlert)); return; }
      const open = event.target.closest?.("[data-trend-ack]");
      if (open) {
        ackOpen = Number(open.dataset.trendAck);
        paintAlerts();
        slot.querySelector("#mdr-ack-note")?.focus();
        return;
      }
      if (event.target.closest?.("[data-ack-cancel]")) {
        const id = ackOpen;
        ackOpen = null;
        paintAlerts();
        slot.querySelector(`[data-trend-ack="${id}"]`)?.focus();
      }
    });
    slot.addEventListener("submit", (event) => {
      const form = event.target.closest?.("[data-ack-form]");
      if (!form) return;
      event.preventDefault();
      void sendAck(form, route);
    });
  }
  // รับทราบ: ตรวจสาเหตุก่อนส่ง · สำเร็จ = อ่านสัญญาณใหม่ (ชื่อ เวลา และสาเหตุมาจากฐานข้อมูล) · ข้อผิดพลาดบอกใต้ช่อง
  // สถานะเปลี่ยนไปแล้ว (มีคนรับทราบก่อน / สัญญาณหายไป) = อ่านใหม่ แล้วบอกเหตุใต้แถบ
  async function sendAck(form, route) {
    const id = Number(form.dataset.ackForm);
    const input = form.querySelector("#mdr-ack-note");
    const message = form.querySelector("#mdr-ack-msg");
    const say = (text) => { if (message) { message.textContent = text; message.hidden = !text; } };
    const checked = views.ackNote(input?.value);
    if (!checked.ok) { say(checked.message); input?.focus(); return; }
    const buttons = [...form.querySelectorAll("button")];
    buttons.forEach((button) => { button.disabled = true; });
    say("");
    const self = current;
    let error = null;
    try {
      ({ error } = await sb.rpc("app_lab_mdr_trend_ack", { p_id: id, p_note: checked.note }));
    } catch (thrown) {
      error = thrown;
    }
    if (self !== current) return;
    if (error) {
      const known = views.ackError(error);
      if (known?.refresh) {
        ackOpen = null;
        await loadTrendFormula(route, self.mine, paintSeq, known.message);
        return;
      }
      buttons.forEach((button) => { button.disabled = false; });
      say(known?.message ?? friendlyError(error));
      return;
    }
    ackOpen = null;
    await loadTrendFormula(route, self.mine, paintSeq);
    document.querySelector(`[data-trend-alert="${id}"]`)?.focus();
  }

  // ค้นหาล็อต (Batch lot): อ่านข้อความเทียบกับสูตรของชุดทดสอบนี้ แล้วเปิดหน้าสูตรของล็อตนั้น (อ่านไม่ได้ = บอกใต้ช่อง ไม่เปลี่ยนหน้า)
  function bindLotForm() {
    const form = document.querySelector("#mdr-lot-form");
    if (!form) return;
    const { route, data } = current;
    const message = document.querySelector("#mdr-lot-msg");
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const found = model.parseLotQuery(document.querySelector("#mdr-lot")?.value, data.formulas);
      if (!found.ok) {
        if (message) { message.textContent = model.lotError(found, model.findPart(route.part)?.label ?? ""); message.hidden = false; }
        return;
      }
      if (message) { message.textContent = ""; message.hidden = true; }
      goTo({ part: route.part, formula: found.formula, lot: found.lot });
    });
  }

  // เปลี่ยนสูตรในหน้าเดียวกัน: URL ใหม่โดยไม่ผ่าน router (hashchange) แล้ววาดเนื้อหาใหม่
  function goTo(route) {
    const next = model.routeUrl(route);
    if (location.hash !== next) history.replaceState(history.state, "", next);
    // แท็บอีกชุดชี้ไปสูตรเดียวกัน ต้องตามสูตรที่เพิ่งเลือก
    document.querySelectorAll(".lab-mdr-part:not([aria-current])").forEach((link) => { link.href = model.routeUrl({ part: link.dataset.part, formula: route.formula, lot: route.lot }); });
    const { mine, denied } = current ?? {};
    if (mine === version) void paint(route, mine, denied);
  }

  /* ---------- หน้าสูตร ---------- */

  function bindFormula() {
    const { route, data } = current;
    document.querySelector("#mdr-formula")?.addEventListener("change", (event) => goTo({ part: route.part, formula: event.target.value }));
    const days = model.groupByDate(data.tests);
    const hasCurve = Boolean(model.findPart(route.part)?.hasCurve);
    const table = document.querySelector("#mdr-table-scroll");
    // ตาราง = วันในช่วงของกราฟแนวโน้ม · ป้าย "ในกราฟแรงบิด" = วันที่กราฟแรงบิดวาดอยู่จริง (bindChart ตั้ง drawn หลังอ่านกราฟ:
    // เกิน 1,000 กราฟ วันเก่าถูกตัด ไม่ได้ป้าย) ก่อนอ่านเสร็จ = วันในช่วงของกราฟแรงบิด (formulaBody วาดครั้งแรกด้วยช่วงเดียวกัน)
    let drawn = null;
    const curveDates = () => (hasCurve ? drawn ?? views.curveRangeDates(days, views.curveRange(curveZoom, days)) : []);
    // epoch = ช่วงอ้างอิงที่ตั้งไว้เปลี่ยน (บันทึกจากปุ่ม "ตั้งช่วงอ้างอิง"): ▲▼ ของตารางเปลี่ยน แต่แถวเดิม (ไม่เลื่อนกลับบนสุด)
    let tableEpoch = 0;
    const tableKey = () => { const range = views.trendRange(trendZoom, days); return [`${range.start}-${range.end}`, curveDates().join(","), tableEpoch]; };
    let tableShown = tableKey();
    function refreshTable(force = false) {
      if (force) tableEpoch += 1;
      const next = tableKey();
      if (!table || next.every((part, index) => part === tableShown[index])) return;
      const rowsChanged = next[0] !== tableShown[0];
      tableShown = next;
      table.innerHTML = views.resultsTable(route.part, views.rangeDays(days, views.trendRange(trendZoom, days)), curveDates(), days, data.references?.active ?? []);
      if (rowsChanged) table.scrollTop = 0;
    }
    const observers = [];
    const plot = hasCurve ? document.querySelector("#mdr-plot") : null;
    const chart = plot ? bindChart(plot, days, refreshTable, (dates) => { drawn = dates; refreshTable(); }) : null;
    if (chart) observers.push(chart);
    const trend = document.querySelector("#mdr-trend");
    if (trend) {
      current.trendView = bindTrend(trend, route.part, days, refreshTable);
      observers.push(current.trendView);
    }
    bindAlerts(route);
    // ปุ่ม "ดูกราฟ" ในตาราง = กราฟแรงบิดของวันนั้นวันเดียว (ผูกที่กล่องตาราง เพราะตารางถูกวาดใหม่เมื่อช่วงวันเปลี่ยน)
    table?.addEventListener("click", (event) => {
      const button = event.target.closest?.("[data-show-date]");
      if (!button || !chart) return;
      chart.showDay(button.dataset.showDate);
      plot.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    });
    // ResizeObserver ตัวเดียวต่อหน้า ดูทั้งสองกราฟ (dispose ตัดทิ้งเมื่อออกจากหน้า)
    if (observers.length && typeof ResizeObserver === "function") {
      current.observer = new ResizeObserver(() => observers.forEach((entry) => entry.draw()));
      observers.forEach((entry) => current.observer.observe(entry.plot));
    }
    // ข้ามเส้นแบ่งโทรศัพท์ (640px: หมุนจอ ซูมหน้า): ป้ายเดือน การพับปุ่มเส้น และกราฟต้องเปลี่ยนตามโหมดใหม่ (ไม่อ่านฐานข้อมูลซ้ำ)
    // ตัวฟังถอดตัวเองเมื่อหน้านี้ถูกแทนที่ (release) หรือเมื่อเกิดเหตุการณ์หลังถูกแทนที่
    const self = current;
    const media = observers.length ? window.matchMedia?.(views.PHONE_QUERY) : null;
    if (media) {
      const unwatch = () => {
        if (media.removeEventListener) media.removeEventListener("change", onPhoneChange);
        else media.removeListener?.(onPhoneChange);
      };
      const onPhoneChange = () => {
        if (self !== current) { unwatch(); return; }
        observers.forEach((entry) => entry.phoneChanged?.());
      };
      if (media.addEventListener) media.addEventListener("change", onPhoneChange);
      else media.addListener?.(onPhoneChange);
      self.unwatch = unwatch;
    }
  }

  // แถบช่วงวันของกราฟหนึ่งอัน (lab-range.js เหมือนกราฟ Mooney): ปุ่ม "ล่าสุด" / "ทั้งหมด" / เดือน … ถึง … / เลื่อน ‹ › / ซูม − +
  // ปุ่มและ <select> เป็นของเบราว์เซอร์ ใช้ได้ทั้งเมาส์ แป้นพิมพ์ และการแตะบน iPhone · ปฏิทินของช่องวันที่เป็น popup ตามกติกา closePopup ของ app.js
  // get/set = อ่าน/ตั้ง zoom ของกราฟนั้น · resolve(zoom) = ช่วงในรายการวัน (เก่า → ใหม่) · anchor(now) = จุดตรึงตอนซูม (1 = ขอบวันล่าสุด)
  // onChange() = วาดใหม่หลังผู้ใช้เปลี่ยนช่วง · ซูม/เลื่อนมาเอง: ติดขอบขวา (วันล่าสุด) อยู่ = ขยับตามเมื่อมีวันใหม่เข้ามา
  // datePicker = ช่องวันที่ (rangeKit.toolbar picker "dates") แทนช่องเดือน: monthFrom/monthTo เป็นปุ่ม calFrom/calTo เป็นปฏิทินของแอป (lab-calendar.js)
  // เลือกวันแล้วเก็บเป็น { kind: "dates" } ตามวันทดสอบแรก/สุดท้ายในช่วงที่เลือก
  function bindRangeBar({ bar, monthFrom, monthTo, calFrom, calTo, days, min, get, set, resolve, anchor, onChange, datePicker = false }) {
    const total = days.length;
    const months = [...new Set(days.map((day) => rangeKit.monthOf(day.date)).filter(Boolean))].sort();
    let monthsPainted = false;

    // ป้ายเดือนตามโหมดปัจจุบัน (โทรศัพท์ = ย่อ) คงเดือนที่เลือกอยู่ในช่อง
    function paintMonths(from, to) {
      const label = isPhone() ? views.formatMonthShort : views.formatMonth;
      monthFrom.innerHTML = rangeKit.monthOptions(months, from, label);
      monthTo.innerHTML = rangeKit.monthOptions(months, to, label);
    }
    // ข้ามเส้นแบ่งโทรศัพท์ (หมุนจอ): วาดป้ายเดือนใหม่ ไม่เรียกฐานข้อมูล
    function relabel() {
      if (datePicker || !monthFrom || !monthTo || !monthsPainted) return;
      paintMonths(monthFrom.value, monthTo.value);
    }

    function paint() {
      if (!bar) return;
      const zoom = get();
      const now = resolve(zoom);
      bar.hidden = total === 0;
      bar.querySelectorAll("[data-range]").forEach((button) => button.setAttribute("aria-pressed", String(zoom.kind === button.dataset.range)));
      if (datePicker) {
        paintDates(now);
        const limits = rangeKit.limits(now, total, min);
        bar.querySelectorAll("[data-step]").forEach((button) => { button.disabled = limits[button.dataset.step]; });
        return;
      }
      // เลือกเดือนไว้ = ช่องเดือนคงค่าที่ผู้ใช้เลือก (ไม่ตั้งจากช่วงที่คำนวณได้)
      const first = zoom.kind === "months" ? zoom.from : rangeKit.monthOf(days[total - 1 - now.start]?.date);
      const last = zoom.kind === "months" ? zoom.to : rangeKit.monthOf(days[total - now.end]?.date);
      // วาดตัวเลือกเดือนครั้งเดียวต่อหน้า ไม่วาดทุกครั้งที่เลื่อน (ไม่ปิดตัวเลือกของระบบที่เปิดค้างอยู่)
      if (monthFrom && monthTo && !monthsPainted) {
        monthsPainted = true;
        paintMonths(first, last);
      }
      if (monthFrom) monthFrom.value = first ?? "";
      if (monthTo) monthTo.value = last ?? "";
      const limits = rangeKit.limits(now, total, min);
      bar.querySelectorAll("[data-step]").forEach((button) => { button.disabled = limits[button.dataset.step]; });
    }

    // ช่องวันที่ (ปุ่ม + ปฏิทินของแอป lab-calendar.js): วันแรก/วันสุดท้ายของช่วงที่แสดง เลือกได้ตั้งแต่วันแรกถึงวันล่าสุดที่มีผลทดสอบ (days เรียงใหม่ → เก่า)
    // ตั้งค่าทุกครั้งที่วาด: ปุ่มตรงกับช่วงที่กราฟแสดงจริงเสมอ
    const shown = { from: "", to: "" }; // วันที่ที่ปุ่มสองช่องแสดงอยู่
    const oldest = days[total - 1]?.date ?? "";
    const newest = days[0]?.date ?? "";
    const testDays = new Set(days.map((day) => day.date));
    const calendars = datePicker && calendarKit ? [["from", monthFrom, calFrom], ["to", monthTo, calTo]].filter(([, button, popup]) => button && popup).map(([which, button, popup]) => calendarKit.attach({
      button, popup,
      state: () => ({ value: shown[which], first: oldest, last: newest, tests: testDays }),
      onPick: (iso) => { if (pickDates(which, iso)) onChange(); else paint(); },
    })) : [];
    function paintDates(now) {
      shown.from = days[total - 1 - now.start]?.date ?? "";
      shown.to = days[total - now.end]?.date ?? "";
      calendars.forEach((calendar) => calendar.paint());
    }

    // เลือกวันจากปฏิทิน: วันเริ่มหลังวันจบ = อีกช่องย้ายตามมา · ช่วงที่ไม่มีวันทดสอบเลย = วันทดสอบที่ใกล้วันที่เลือกที่สุดวันเดียว
    // value = วันที่เลือกในช่อง changed ("from" | "to") อีกช่องคงค่าที่แสดงอยู่ · ค่าที่ไม่ใช่วันที่ (ปีน้อยกว่า 2000) ไม่เปลี่ยนช่วง
    function pickDates(changed, value) {
      const valid = (date) => /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= "2000-01-01";
      let from = changed === "from" ? value : shown.from;
      let to = changed === "to" ? value : shown.to;
      if (!valid(value)) return false;
      if (!valid(from)) from = to;
      if (!valid(to)) to = from;
      if (from > to) { if (changed === "from") to = from; else from = to; }
      const inside = days.filter((day) => day.date >= from && day.date <= to).map((day) => day.date);
      if (inside.length) {
        // ช่วงที่เก็บ = วันทดสอบแรก/สุดท้ายในช่วงที่เลือก (ช่วงที่จบวันล่าสุดวันเดียวจึงเป็น "วันล่าสุด" ด้านล่าง)
        from = inside.at(-1);
        to = inside[0];
      } else {
        const time = (date) => Date.parse(`${date}T00:00:00Z`);
        const nearest = days.reduce((best, day) => (!best || Math.abs(time(day.date) - time(value)) < Math.abs(time(best.date) - time(value)) ? day : best), null);
        if (!nearest) return false;
        from = nearest.date;
        to = nearest.date;
      }
      // วันล่าสุดวันเดียว = "วันล่าสุด" (ตามวันใหม่ที่อัปโหลดเข้ามา) เหมือนปุ่ม "ดูกราฟ" ในตาราง (views.curveZoomFor)
      set(from === to && from === days[0]?.date ? { kind: "latest" } : { kind: "dates", from, to });
      return true;
    }

    // ช่วงที่ไม่ติดวันล่าสุดเก็บเป็นวันที่ (views.toDayZoom) อัปโหลดวันที่เก่ากว่าเข้ามาแล้วยังอยู่ที่วันเดิม
    function setRange(next, floor = min) {
      const normal = rangeKit.normalize(next, total, floor);
      if (rangeKit.same(normal, resolve(get()))) return;
      // ช่วงที่แคบกว่า min (เดือนที่มี 2 วัน) เก็บเป็นวันที่เสมอ แม้ติดวันล่าสุด: ช่วงที่ตามวันล่าสุด (follow) ถูกขยายถึง min ตอนคำนวณ
      const follow = normal.end >= total && normal.end - normal.start >= Math.min(min, total);
      set(views.toDayZoom({ kind: "custom", start: normal.start, end: normal.end, follow }, days));
    }

    bar?.addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (!button || button.disabled) return;
      const now = resolve(get());
      if (button.dataset.range) set({ kind: button.dataset.range });
      else if (button.dataset.step === "in") setRange(rangeKit.zoom(now, total, 2, anchor(now), min));
      else if (button.dataset.step === "out") setRange(rangeKit.zoom(now, total, 0.5, anchor(now), min));
      // เลื่อนช่วงที่แคบกว่า min (เดือนที่มี 2 วัน) คงความกว้างเดิม ไม่ขยายเอง
      else if (button.dataset.step === "back" || button.dataset.step === "forward") {
        const floor = Math.min(min, now.end - now.start);
        setRange(rangeKit.pan(now, total, rangeKit.panStep(now, button.dataset.step === "back" ? -0.5 : 0.5), floor), floor);
      }
      else return;
      onChange();
    });

    // เลือกเดือน: ทุกวันของเดือนแรกถึงเดือนสุดท้ายที่เลือก (รวมทั้งสองเดือน) เดือนเริ่มหลังเดือนจบ = อีกช่องย้ายตามมา
    bar?.addEventListener("change", (event) => {
      if (datePicker || (event.target !== monthFrom && event.target !== monthTo)) return;
      set({ kind: "months", ...rangeKit.pickMonths(monthFrom.value, monthTo.value, event.target === monthFrom ? "from" : "to") });
      onChange();
    });

    return { paint, relabel };
  }

  // กราฟแนวโน้มรายวัน (F1 และ F2): ปุ่มค่าสลับค่าในกราฟเดียว โหมดที่เลือกคงไว้เมื่อเปลี่ยนสูตร (trendMode) ถ้าสูตรนั้นมีค่านั้น
  // แถบช่วงวัน: เริ่มที่ล่าสุด 30 วัน ช่วงที่เลือกกำหนดทั้งวันที่วาดและแถวในตาราง
  // ป้ายของจุด: กลไกเดียวกับกราฟแรงบิด (bindChart) ชี้/แตะจุดใดก็ได้ (ผลเดี่ยว AVG รายวัน สามเหลี่ยมนอกช่วง ลูกศรที่ถูกตัด) ขึ้นทันที
  //   จุดที่ใกล้ที่สุดในรัศมี views.pickRadius · จอกว้าง = ป้ายลอย #mdr-trend-tip ข้างจุด · โทรศัพท์ = แถบ #mdr-trend-strip เหนือกราฟ
  //   ซ่อนเมื่อเมาส์ออกจากกราฟ กด Esc หรือแตะ/คลิกนอกกราฟ (ไม่ซ่อนจาก blur: iPhone ไม่ย้ายโฟกัสตอนแตะ) · แป้นลูกศร/Home/End เลื่อนทีละจุด (views.trendPointOrder)
  // refreshTable(force) = วาดตารางใหม่ (force = ช่วงอ้างอิงที่ตั้งไว้เปลี่ยน)
  function bindTrend(plot, partKey, days, refreshTable) {
    const self = current;
    const buttons = [...document.querySelectorAll("[data-trend]")];
    const modes = buttons.map((button) => button.dataset.trend);
    // ค่าที่ผู้ใช้เลือก (trendMode) ไม่ถูกเขียนทับ: สูตรที่ไม่มีค่านั้น (เช่น ts2 ของ F2) แสดงค่าแรกแทนชั่วคราว
    const shownMode = () => (modes.includes(trendMode) ? trendMode : modes[0] ?? "delta");
    const note = document.querySelector("#mdr-trend-note");
    const bandKey = document.querySelector("#mdr-band-key");
    const centreKey = document.querySelector("#mdr-centre-key");
    const few = document.querySelector("#mdr-trend-few");
    const tip = document.querySelector("#mdr-trend-tip");
    const strip = document.querySelector("#mdr-trend-strip");
    const picker = document.querySelector("#mdr-cond");
    const tests = days.flatMap((day) => day.tests);
    const condition = () => views.trendCondition(tests, trendCondition);
    const announcer = document.querySelector("#mdr-range-announce");
    const baseLabel = plot.getAttribute("aria-label");
    const resolve = (zoom) => views.trendRange(zoom, days);
    const stale = () => self !== current || self.mine !== version;
    let shape = ""; // ขนาดที่วาดอยู่ (ความกว้าง + โหมดโทรศัพท์ + ความสูง): เปลี่ยนเมื่อไรวาดใหม่
    let geometry = null; // views.trendSvg(...).geometry ของกราฟที่วาดอยู่
    let picked = -1; // ลำดับใน geometry.points ของจุดที่ชี้อยู่ · −1 = ไม่มี
    let frame = 0; // pointermove รวมเป็นหนึ่งครั้งต่อเฟรม
    let queued = null;
    let beforeTouch = null; // จุดที่ชี้ก่อน pointerdown ของนิ้ว/ปากกา: คืนเมื่อเบราว์เซอร์ยกเลิก (เริ่มเลื่อนหน้า)

    const bar = bindRangeBar({
      bar: document.querySelector("#mdr-zoom"), monthFrom: document.querySelector("#mdr-month-from"), monthTo: document.querySelector("#mdr-month-to"),
      days, min: views.TREND_MIN_DAYS, get: () => trendZoom, set: (zoom) => { trendZoom = zoom; }, resolve,
      // ซูมด้วยปุ่ม: ช่วงที่ติดวันล่าสุดซูมโดยตรึงขอบขวา (ยังเห็นวันล่าสุด) นอกนั้นตรึงกลางกราฟ
      anchor: (now) => (now.end >= days.length ? 1 : 0.5),
      onChange: () => {
        draw(true);
        if (announcer) announcer.textContent = views.rangeAnnouncement(days, resolve(trendZoom));
      },
    });

    function draw(force = false) {
      // สถานะปุ่มก่อน: แม้กราฟยังวาดไม่ได้ (กว้าง 0 เช่นแท็บซ่อน) ปุ่มก็ตรงกับค่าที่เลือก
      buttons.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.trend === shownMode())));
      const now = resolve(trendZoom);
      bar.paint();
      refreshTable();
      paintFew();
      paintRefset();
      const phone = phoneShape();
      const width = Math.floor(plot.clientWidth - views.plotPadding(Boolean(phone)));
      const next = `${width}|${phone?.height ?? ""}`;
      if (width <= 0 || (next === shape && !force)) return;
      shape = next;
      const highlight = focusedAlert();
      const references = self.data.references;
      const chart = views.trendSvg(days, shownMode(), width, partKey, now, condition(), phone, highlight, { references: references?.active ?? [], referenceFailed: Boolean(references?.failed) });
      plot.innerHTML = chart.svg;
      geometry = chart.geometry;
      hideTip();
      if (note) note.textContent = chart.note;
      if (bandKey) bandKey.hidden = !chart.hasBand;
      if (centreKey) centreKey.hidden = !chart.hasCentre;
      const mode = views.CHART_MODES.find((item) => item.key === shownMode());
      const focusLabel = chart.highlighted ? ` เน้นช่วงที่เตือน: ${model.trendAlertText(highlight)}` : "";
      const runLabel = chart.runText ? ` ${chart.runText}` : "";
      plot.setAttribute("aria-label", `${baseLabel} ค่า ${mode?.label ?? ""} รายครั้งและค่าเฉลี่ยรายวัน${runLabel}${focusLabel} ชี้หรือแตะจุดเพื่อดูค่า หรือกดปุ่มลูกศรเพื่อเลื่อนทีละจุด`);
    }

    // ยังเตือนแนวโน้มไม่ได้ (ค่าและเงื่อนไขที่แสดง) · ไม่มีข้อมูลสัญญาณ (ฐานข้อมูลเก่า / อ่านไม่สำเร็จ) = ไม่บอก
    function paintFew() {
      if (!few) return;
      const text = Number.isInteger(self.trendMinDays) ? views.trendFewText(days, shownMode(), condition(), self.trendMinDays) : "";
      few.textContent = text;
      few.hidden = !text;
    }

    /* ---------- ป้ายของจุด ---------- */
    function cancelFrame() {
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
      queued = null;
    }
    function markPicked(index) {
      plot.querySelectorAll?.(".lab-mdr-svg .is-picked").forEach((element) => element.classList.toggle("is-picked", false));
      if (index >= 0) plot.querySelector?.(`[data-pt="${index}"]`)?.classList?.toggle("is-picked", true);
      plot.classList.toggle("is-picking", index >= 0);
    }
    // โทรศัพท์: แถบเหนือกราฟแสดงจุดที่แตะ หรือคำแนะนำ · จอกว้าง/ไม่มีจุด = ว่าง (CSS ซ่อน)
    function paintStrip(point = null) {
      if (!strip) return;
      strip.innerHTML = isPhone() && geometry?.points?.length ? views.trendStripHtml(point, shownMode(), partKey) : "";
    }
    function hideTip() {
      cancelFrame();
      picked = -1;
      markPicked(-1);
      if (tip) tip.hidden = true;
      paintStrip(null);
    }
    function showPoint(index, { announce = false } = {}) {
      const point = geometry?.points?.[index];
      if (!point) { hideTip(); return; }
      picked = index;
      markPicked(index);
      if (isPhone()) {
        if (tip) tip.hidden = true;
        paintStrip(point);
        if (announce && announcer) announcer.textContent = strip?.textContent ?? "";
        return;
      }
      if (!tip) return;
      tip.innerHTML = views.trendTipHtml(point, shownMode(), partKey);
      tip.hidden = false;
      if (announce && announcer) announcer.textContent = tip.textContent ?? "";
      // ข้างจุด: ขวาของจุด ไม่พอที่ = ซ้าย · แนวตั้งกึ่งกลางที่จุด ไม่ล้นกรอบของกราฟ
      const box = plot.querySelector("svg")?.getBoundingClientRect?.();
      const wrap = plot.parentElement?.getBoundingClientRect?.();
      if (!box || !wrap || !box.width) return;
      const scale = box.width / geometry.width;
      const px = box.left - wrap.left + point.x * scale;
      const py = box.top - wrap.top + point.y * scale;
      const left = px + 14 + tip.offsetWidth > wrap.width - 4 ? px - 14 - tip.offsetWidth : px + 14;
      tip.style.left = `${Math.max(4, left)}px`;
      tip.style.top = `${Math.max(4, Math.min(wrap.height - tip.offsetHeight - 4, py - tip.offsetHeight / 2))}px`;
    }
    // ตำแหน่งบนจอ → หน่วยของ geometry (SVG ย่อ/ขยายด้วย CSS ทั้งสองแกนเท่ากัน) · scale = หน่วยกราฟต่อพิกเซลบนจอ
    function locate(clientX, clientY) {
      const box = plot.querySelector("svg")?.getBoundingClientRect?.();
      if (!box || !geometry || !box.width) return null;
      const scale = geometry.width / box.width;
      return { x: (clientX - box.left) * scale, y: (clientY - box.top) * scale, scale };
    }
    function pickAt(clientX, clientY, pointerType) {
      const at = locate(clientX, clientY);
      if (!at) return;
      const index = views.nearestTrendPoint(geometry.points, at, views.pickRadius(pointerType, at.scale));
      if (index < 0) hideTip();
      else if (index !== picked || (tip?.hidden && !isPhone())) showPoint(index);
    }
    plot.addEventListener("pointermove", (event) => {
      queued = { x: event.clientX, y: event.clientY, type: event.pointerType };
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const at = queued;
        queued = null;
        if (at && !stale()) pickAt(at.x, at.y, at.type);
      });
    });
    // แตะครั้งเดียวบน iPhone ไม่มี pointermove: pointerdown แสดงทันที · แตะที่ว่าง = ซ่อน
    plot.addEventListener("pointerdown", (event) => {
      cancelFrame();
      beforeTouch = event.pointerType === "mouse" ? null : { picked };
      pickAt(event.clientX, event.clientY, event.pointerType);
    });
    plot.addEventListener("pointerup", () => { beforeTouch = null; });
    plot.addEventListener("pointercancel", (event) => {
      if (event.pointerType === "mouse" || !beforeTouch) return;
      const saved = beforeTouch;
      beforeTouch = null;
      if (saved.picked >= 0) showPoint(saved.picked); else hideTip();
    });
    plot.addEventListener("pointerleave", (event) => { if (event.pointerType === "mouse") hideTip(); });
    plot.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { hideTip(); event.preventDefault(); return; }
      const order = geometry?.points?.length ? views.trendPointOrder(geometry.points) : [];
      if (!order.length) return;
      const at = order.indexOf(picked);
      let next;
      if (event.key === "ArrowRight") next = at < 0 ? 0 : Math.min(order.length - 1, at + 1);
      else if (event.key === "ArrowLeft") next = at < 0 ? order.length - 1 : Math.max(0, at - 1);
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = order.length - 1;
      else return;
      event.preventDefault();
      cancelFrame();
      showPoint(order[next], { announce: true });
    });
    // แตะ/คลิกที่อื่นของหน้า (นอกกราฟ) = ซ่อน · ตัวฟังอยู่ที่ document จึงถอดตัวเองเมื่อหน้านี้ถูกแทนที่
    const outside = (event) => {
      if (stale()) { document.removeEventListener("pointerdown", outside, true); return; }
      if (picked >= 0 && !plot.contains(event.target)) hideTip();
    };
    document.addEventListener("pointerdown", outside, true);

    /* ---------- ตั้งช่วงอ้างอิง (ผู้เขียนของ LAB · ฐานข้อมูลมี app_lab_mdr_reference) ---------- */
    const refset = document.querySelector("#mdr-refset");
    const refButton = document.querySelector("#mdr-refset-btn");
    const refPop = document.querySelector("#mdr-refset-pop");
    const refForm = { condition: "", from: "", to: "" };
    let refCalendars = [];
    // หน้าที่กรองล็อตเห็นผลแค่บางส่วนของสูตร จำนวนผลในช่วงที่นับได้จึงไม่ตรงกับฐานข้อมูล ตั้งช่วงอ้างอิงได้จากหน้าสูตรเต็มเท่านั้น
    const canSetReference = () => {
      if (self.data.lot) return false;
      const references = self.data.references;
      return Boolean(references && !references.missing && !references.failed && calendarKit && refButton && refPop) && state.employee?.labWrite !== false;
    };
    function paintRefset() {
      if (!refset) return;
      const can = canSetReference();
      refset.hidden = !can;
      if (!can && refPop?.hidden === false) closePopup(refPop);
    }
    function paintRefCount() {
      const count = refPop?.querySelector("#mdr-ref-count");
      if (count) count.textContent = views.referenceCountText(views.referenceCount(tests, refForm.condition, refForm.from, refForm.to));
      refCalendars.forEach((calendar) => calendar.paint());
    }
    // เลือกวันจากปฏิทิน: วันเริ่มหลังวันสุดท้าย = อีกช่องย้ายตามมา
    function pickRefDate(which, iso) {
      refForm[which] = iso;
      if (refForm.from > refForm.to) refForm[which === "from" ? "to" : "from"] = iso;
      paintRefCount();
    }
    function openRefset() {
      const cond = condition();
      if (!cond || !refPop) return;
      const references = self.data.references;
      const setting = model.referenceFor(references.active, cond);
      const ref = model.referenceOf(tests, shownMode(), cond, references.active);
      const dates = [...new Set(tests.filter((test) => model.conditionKey(test) === cond).map((test) => test.test_date))].sort();
      // ค่าเริ่มต้นของสองช่อง = ช่วงอ้างอิงที่ใช้อยู่ (ตั้งไว้ หรืออัตโนมัติของค่าที่แสดง)
      Object.assign(refForm, { condition: cond, from: setting?.ref_from ?? ref.from ?? dates[0] ?? "", to: setting?.ref_to ?? ref.to ?? dates.at(-1) ?? "" });
      const conditions = model.conditionsOf(tests);
      refPop.innerHTML = views.referencePopup({
        conditionLabel: conditions.length > 1 ? model.formatCondition(conditions.find((item) => item.key === cond)) : "",
        count: views.referenceCount(tests, cond, refForm.from, refForm.to),
        active: setting,
        history: references.history.filter((row) => model.referenceKey(row) === cond),
      });
      const testDays = new Set(dates);
      refCalendars = [["from", "#mdr-ref-from"], ["to", "#mdr-ref-to"]].map(([which, id]) => {
        const button = refPop.querySelector(id);
        const popup = refPop.querySelector(`${id}-cal`);
        return button && popup ? calendarKit.attach({ button, popup, state: () => ({ value: refForm[which], first: dates[0] ?? "", last: dates.at(-1) ?? "", tests: testDays }), onPick: (iso) => pickRefDate(which, iso) }) : null;
      }).filter(Boolean);
      refPop.hidden = false;
      refButton.setAttribute("aria-expanded", "true");
      paintRefCount();
      refPop.querySelector("#mdr-ref-from")?.focus();
    }
    function closeRefset(restore) {
      if (refPop?.hidden !== false) return;
      closePopup(refPop);
      if (restore) refButton?.focus();
    }
    // บันทึก (auto = กลับไปใช้อัตโนมัติ): ตรวจเหตุผลและจำนวนผลก่อนส่ง · สำเร็จ = อ่านช่วงที่ตั้งไว้ใหม่ แล้ววาดกราฟและตารางใหม่ · ข้อผิดพลาดบอกใต้ช่อง
    async function sendReference(auto) {
      const input = refPop.querySelector("#mdr-ref-note");
      const message = refPop.querySelector("#mdr-ref-msg");
      const say = (text) => { if (message) { message.textContent = text; message.hidden = !text; } };
      const checked = views.referenceNote(input?.value);
      if (!checked.ok) { say(checked.message); input?.focus(); return; }
      if (!auto && !views.referenceEnough(views.referenceCount(tests, refForm.condition, refForm.from, refForm.to))) {
        say(views.referenceError({ message: "LAB_MDR_REF_TOO_FEW" }));
        return;
      }
      const sample = tests.find((test) => model.conditionKey(test) === refForm.condition);
      if (!sample) return;
      const controls = [...refPop.querySelectorAll("button")];
      controls.forEach((button) => { button.disabled = true; });
      say("");
      let error = null;
      try {
        ({ error } = await sb.rpc("app_lab_mdr_reference_set", {
          p_part: partKey, p_formula: self.route.formula, p_set_minutes: sample.set_minutes, p_temperature_c: sample.temperature_c,
          p_from: auto ? null : refForm.from, p_to: auto ? null : refForm.to, p_note: checked.note,
        }));
      } catch (thrown) {
        error = thrown;
      }
      if (stale()) return;
      if (error) {
        controls.forEach((button) => { button.disabled = false; });
        say(views.referenceError(error) ?? friendlyError(error));
        return;
      }
      closeRefset(true);
      const answer = await loadReferences(partKey, self.route.formula);
      if (stale()) return;
      self.data.references = answer;
      outOfRangeCache.clear(); // คอลัมน์ "นอกช่วงอ้างอิง" ของรายการสูตรต้องคำนวณใหม่
      draw(true);
      refreshTable(true);
      if (announcer) announcer.textContent = auto ? "กลับไปใช้ช่วงอ้างอิงอัตโนมัติแล้ว" : "บันทึกช่วงอ้างอิงแล้ว";
    }
    refButton?.addEventListener("click", () => {
      if (refPop?.hidden === false) { closeRefset(false); return; }
      openRefset();
    });
    refPop?.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { event.preventDefault(); closeRefset(true); }
    });
    // ปิด popup (ปุ่ม ยกเลิก แตะนอกกรอบ Esc) = ปิดปฏิทินที่ซ้อนอยู่ด้วย
    refPop?.addEventListener("popup-close", () => { refCalendars.forEach((calendar) => calendar.close()); });
    refPop?.addEventListener("submit", (event) => {
      event.preventDefault();
      void sendReference(false);
    });
    refPop?.addEventListener("click", (event) => {
      if (event.target.closest?.("[data-ref-cancel]")) closeRefset(true);
      else if (event.target.closest?.("[data-ref-auto]")) void sendReference(true);
    });

    // สัญญาณที่แตะในแถบ: ค่า เงื่อนไข และช่วงวันของกราฟตามสัญญาณ (ช่วงที่เลือกไม่ครอบช่วงที่เตือน = ล่าสุด 30 วัน หรือทั้งหมดถ้ายังไม่ครอบ)
    function focus(alert) {
      if (modes.includes(alert.metric)) trendMode = alert.metric;
      const key = model.conditionKey(alert);
      if (model.conditionsOf(tests).some((item) => item.key === key)) {
        trendCondition = key;
        if (picker) picker.value = key;
      }
      const covers = (zoom) => {
        const range = resolve(zoom);
        const dates = [...days].reverse().slice(range.start, range.end).map((day) => day.date);
        return dates.length > 0 && dates[0] <= alert.first_date && dates.at(-1) >= alert.last_date;
      };
      if (!covers(trendZoom)) trendZoom = covers({ kind: "latest" }) ? { kind: "latest" } : { kind: "all" };
      draw(true);
      if (announcer) announcer.textContent = views.rangeAnnouncement(days, resolve(trendZoom));
      plot.closest?.(".lab-mdr-trend")?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    }

    buttons.forEach((button) => button.addEventListener("click", () => {
      trendMode = button.dataset.trend;
      draw(true);
    }));
    picker?.addEventListener("change", () => {
      trendCondition = picker.value;
      draw(true);
    });

    draw(true);
    return { plot, draw: () => draw(), redraw: () => draw(true), focus, phoneChanged: () => { bar.relabel(); draw(true); } };
  }

  // กราฟหลายวันจาก app_lab_mdr_curves (20261217010000): step = วินาทีต่อจุด (หลายวัน = 5) · truncated = เกิน 1,000 กราฟ ตัดวันเก่าออก (from = วันแรกที่ได้)
  async function loadCurves(route, from, to) {
    const employee = state.employee;
    const { data, error } = await sb.rpc("app_lab_mdr_curves", { p_part: route.part, p_formula: route.formula, p_from: from, p_to: to });
    if (error) throw error;
    if (state.employee !== employee) throw new Error("AUTH_REQUIRED");
    if (!data || !Array.isArray(data.curves)) throw new Error("LAB_FEED_UNREADABLE");
    const step = Number(data.step);
    return {
      step: Number.isInteger(step) && step >= 1 ? step : 1,
      curves: data.curves.filter((item) => Array.isArray(item?.curve)).map((item) => ({ id: item.id, curve: item.curve.map(Number) })),
      from: data.from ? String(data.from) : from,
      to: data.to ? String(data.to) : to,
      truncated: data.truncated === true,
    };
  }

  // กราฟแรงบิด (F1 และ F2) + แถบช่วงวันของตัวเอง: วันล่าสุดวันเดียวเริ่มต้น (กราฟจาก feed ไม่ต้องอ่านซ้ำ) ช่วงอื่นอ่านจาก app_lab_mdr_curves แล้วจำไว้ในหน้า
  // หนึ่งวัน = สีและปุ่มเส้นต่อครั้ง ป้าย t90 ต่อครั้ง · หลายวัน = สีและปุ่มเส้นต่อวัน ป้าย t90 เฉลี่ยต่อวัน (views.curveView)
  // onDrawn(dates) = วันที่วาดอยู่จริงหลังอ่านกราฟ (ป้าย "ในกราฟแรงบิด" ของตาราง)
  function bindChart(plot, days, refreshTable, onDrawn) {
    const self = current;
    const { route, data, hidden } = self;
    const tip = document.querySelector("#mdr-tip");
    const legend = document.querySelector("#mdr-legend");
    const note = document.querySelector("#mdr-curve-note");
    const when = document.querySelector("#mdr-curve-when");
    const announcer = document.querySelector("#mdr-curve-announce");
    const resolve = (zoom) => views.curveRange(zoom, days);
    const cache = new Map(); // "from|to" → ผลของ loadCurves
    if (data.curveDate) cache.set(`${data.curveDate}|${data.curveDate}`, { step: 1, curves: data.curves, from: data.curveDate, to: data.curveDate, truncated: false });
    let view = { multi: false, series: [], legend: "", keys: "", count: 0 };
    let legendPhone = false; // โหมดที่ปุ่มเส้นถูกวาดไว้ (โทรศัพท์ = แถวเดียวไม่พับ)
    let byKeyboard = false; // เคอร์เซอร์ถูกย้ายด้วยแป้นพิมพ์ (ไม่มีตำแหน่งแนวตั้ง): แถบบนโทรศัพท์แสดงสรุป ณ วินาทีนั้นแทนคำแนะนำ
    let beforeTouch = null; // ก่อน pointerdown ของนิ้ว/ปากกา: เส้นที่เลือกไว้เดิมและตำแหน่ง ไว้คืนเมื่อเบราว์เซอร์ยกเลิก (เลื่อนหน้า)
    let shownKey = null;
    let shownNote = ""; // ข้อความใต้กราฟของช่วงที่วาดอยู่
    let request = 0;
    let geometry = null;
    let cursor = null; // วินาทีที่ชี้อยู่
    let pointer = null; // ตำแหน่งเมาส์/นิ้วล่าสุดในหน่วยของ geometry ({ second, y }) ไว้หาเส้นที่ชี้อีกครั้งเมื่อซ่อน/แสดงเส้น · null = ไม่ได้ชี้ (แป้นพิมพ์) หรือหลังวาดใหม่ (geometry เปลี่ยน ค่าเก่าใช้ไม่ได้)
    let frame = 0; // คำขอ animation frame ที่รออยู่ (pointermove รวมเป็นหนึ่งครั้งต่อเฟรม)
    let queued = null; // ตำแหน่ง clientX/clientY ล่าสุดที่รอเฟรม
    let lineEls = []; // <g> ของแต่ละเส้น ลำดับเดียวกับ view.series (ย้ายลำดับใน DOM ได้ จึงไม่ใช้ querySelectorAll ลำดับ DOM)
    let pickedSecond = null; // วินาทีของจุดบนเส้นที่ชี้ (found.second) ไว้คืนเส้นที่ชี้ให้ตรงวินาทีเดิม
    let picked = -1; // ลำดับใน view.series ของเส้นที่ชี้อยู่ · -1 = ไม่มี
    let pickedNext = null; // พี่น้องถัดไปของเส้นที่ชี้ ก่อนย้ายไปบนสุด (ไว้คืนที่เดิม)
    let shape = ""; // ขนาดที่วาดอยู่ (ความกว้าง + โหมดโทรศัพท์ + ความสูง): เปลี่ยนเมื่อไรวาดใหม่ · "" = บังคับวาดใหม่
    const strip = document.querySelector("#mdr-strip"); // โทรศัพท์: แถบป้ายเหนือกราฟ (แทนป้ายลอยทับเส้น)

    const bar = bindRangeBar({
      bar: document.querySelector("#mdr-curve-zoom"), monthFrom: document.querySelector("#mdr-curve-date-from"), monthTo: document.querySelector("#mdr-curve-date-to"), datePicker: true,
      calFrom: document.querySelector("#mdr-curve-date-from-cal"), calTo: document.querySelector("#mdr-curve-date-to-cal"),
      days, min: views.CURVE_MIN_DAYS, get: () => curveZoom, set: (zoom) => { curveZoom = zoom; }, resolve,
      // − ขยาย + หด โดยตรึงวันล่าสุดของช่วงไว้เสมอ
      anchor: () => 1,
      onChange: () => changed(),
    });

    const stale = () => self !== current || self.mine !== version;
    const datesNow = () => views.curveRangeDates(days, resolve(curveZoom));

    // ลิงก์ของหน้า: วันเดียวที่ต่างจากช่วงเริ่มต้นของชุด (F1 = วันล่าสุด · F2 = ทุกวัน) = date=วันนั้น นอกนั้นไม่มี date (ช่วงหลายวันไม่อยู่ใน URL)
    // F2 ที่เลือกวันล่าสุดวันเดียวจึงมี date= (เปิดลิงก์แล้วได้วันนั้น ไม่ใช่ทุกวัน)
    function syncUrl(dates) {
      const date = dates.length === 1 && curveZoom.kind !== views.curveDefaultZoom(route.part).kind ? dates[0] : "";
      lastRoute = { ...route, date };
      const next = model.routeUrl(lastRoute);
      if (location.hash !== next) history.replaceState(history.state, "", next);
    }

    function changed() {
      const dates = datesNow();
      syncUrl(dates);
      if (announcer) announcer.textContent = views.rangeAnnouncement(days, resolve(curveZoom));
      void load();
    }

    function setBusy(on) {
      if (on) plot.setAttribute("aria-busy", "true"); else plot.removeAttribute("aria-busy");
      plot.classList.toggle("is-loading", on);
    }

    async function load() {
      bar.paint();
      refreshTable();
      const dates = datesNow();
      if (when) when.textContent = views.curveWhen(dates);
      legend?.setAttribute("aria-label", views.legendLabel(dates));
      plot.setAttribute("aria-label", views.plotLabel(dates, route.part));
      if (!dates.length) return;
      const key = `${dates[0]}|${dates.at(-1)}`;
      // นับคำขอก่อนเทียบกับช่วงที่วาดอยู่: กลับมาที่ช่วงเดิมระหว่างรออ่านช่วงอื่น = ยกเลิกคำขอนั้น (ผลที่มาทีหลังไม่วาดทับ)
      const mine = ++request;
      if (key === shownKey) {
        setBusy(false);
        if (note) note.textContent = shownNote;
        return;
      }
      let entry = cache.get(key);
      if (!entry) {
        setBusy(true);
        if (note) note.textContent = "กำลังโหลดกราฟ…";
        try {
          entry = await loadCurves(route, dates[0], dates.at(-1));
        } catch (error) {
          if (mine !== request || stale()) return;
          if (isDenied(error)) { self.denied(); return; }
          setBusy(false);
          shownKey = null;
          view = { multi: false, series: [], legend: "", keys: "", count: 0 };
          if (legend) legend.innerHTML = "";
          onDrawn([]);
          plot.innerHTML = "";
          geometry = null;
          if (tip) tip.hidden = true;
          paintStrip(null);
          if (note) note.textContent = `อ่านกราฟแรงบิดไม่สำเร็จ: ${friendlyError(error)}`;
          return;
        }
        if (stale()) return;
        cache.set(key, entry); // คำตอบของช่วงที่ผู้ใช้ทิ้งไปแล้วก็จำไว้ (กลับมาช่วงนั้นอีกไม่ต้องอ่านซ้ำ) แต่ไม่วาด
        if (mine !== request) return;
      }
      setBusy(false);
      shownKey = key;
      hidden.clear();
      view = views.curveView(days, dates, entry.curves, entry.step, { fold: !isPhone() });
      if (legend) legend.innerHTML = view.legend;
      bindKeys();
      legendPhone = isPhone();
      onDrawn([...new Set(view.series.map((item) => item.day))]);
      shownNote = entry.truncated
        ? `กราฟแสดงได้ไม่เกิน 1,000 ครั้ง — แสดงเฉพาะ ${model.formatDate(entry.from)} ถึง ${model.formatDate(entry.to)}`
        : views.curveNote(days, dates, view.series.length, route.part, { canUpload: state.employee?.labWrite !== false });
      if (note) note.textContent = shownNote;
      hide();
      shape = "";
      draw();
    }

    function draw() {
      const phone = phoneShape();
      const width = Math.floor(plot.clientWidth - views.plotPadding(Boolean(phone))); // ตรงกับ padding ซ้ายขวาของ .lab-plot (18px ต่อข้าง · โทรศัพท์ 4px)
      const next = `${width}|${phone?.height ?? ""}`;
      if (width <= 0 || next === shape) return;
      shape = next;
      plot.classList.toggle("is-multi", view.multi);
      // วาดใหม่ (เช่น หมุนจอ): ความกว้างและตำแหน่งบนจอเปลี่ยน จึงไม่ใช้พิกัดเมาส์/นิ้วเดิม · คืนเส้นที่ชี้ด้วยรหัสของครั้งทดสอบและวินาทีเดิม
      const keep = picked >= 0 ? view.series[picked]?.id ?? null : null;
      cancelFrame();
      pointer = null;
      picked = -1; // SVG ใหม่: เส้นเดิมหายไปแล้ว ไม่ต้องคืนที่
      pickedNext = null;
      plot.classList.toggle("is-picking", false);
      if (!view.series.length) { plot.innerHTML = ""; geometry = null; lineEls = []; paintStrip(null); return; }
      const chart = views.chartSvg(view.series, width, route.part, phone);
      geometry = chart.geometry;
      plot.innerHTML = chart.svg;
      lineEls = [...plot.querySelectorAll(".lab-mdr-line")];
      applyVisibility();
      paintStrip(null);
      if (cursor !== null) showAt(cursor, null, keep);
    }

    // โทรศัพท์: แถบเหนือกราฟแสดงเส้นที่ชี้ หรือคำแนะนำเมื่อไม่ได้ชี้เส้นใด · จอกว้าง/ไม่มีเส้น = แถบว่าง (CSS ซ่อน)
    // second = วินาทีที่แป้นพิมพ์ชี้ (ไม่มีเส้นที่ชี้): สรุปเส้นที่แสดงอยู่ ณ วินาทีนั้นแทนคำแนะนำ
    function paintStrip(found, second = null) {
      if (!strip) return;
      if (!isPhone() || !view.series.length) { strip.innerHTML = ""; return; }
      strip.innerHTML = found || second === null
        ? views.stripHtml(found, route.part, { multi: view.multi })
        : views.stripCursorHtml(view.series.filter((item) => !hidden.has(keyOf(item))), second, route.part);
    }

    // ข้ามเส้นแบ่งโทรศัพท์: ปุ่มเส้นวาดใหม่ตามโหมด (แถวเดียวไม่พับ / พับเมื่อเกิน KEYS_OPEN_MAX) คงปุ่มที่ปิดไว้และการกางที่เปิดอยู่
    function paintLegend() {
      if (!legend) return;
      const open = legend.querySelector("#mdr-keys-toggle")?.getAttribute("aria-expanded") === "true";
      legendPhone = isPhone();
      legend.innerHTML = legendPhone ? view.keys : views.legendHtml(view.keys, view.count, view.multi);
      bindKeys();
      legend.querySelectorAll(".lab-mdr-key").forEach((key) => key.setAttribute("aria-pressed", String(!hidden.has(view.multi ? key.dataset.day : key.dataset.test))));
      const toggle = legend.querySelector("#mdr-keys-toggle");
      const box = legend.querySelector("#mdr-legend-keys");
      if (toggle && box && open) { toggle.setAttribute("aria-expanded", "true"); box.hidden = false; }
      keysHiddenNote();
    }
    function phoneChanged() {
      bar.relabel();
      if (shownKey !== null && legendPhone !== isPhone()) paintLegend();
      shape = ""; // โหมดเปลี่ยน = วาดใหม่เสมอ (ความสูง ช่องว่าง และแถบป้าย)
      paintStrip(null);
      draw();
    }

    // ปุ่มเส้นของหนึ่งวัน = data-test (ต่อครั้ง) · หลายวัน = data-day (ต่อวัน) hidden เก็บค่าตามแบบที่แสดงอยู่
    const keyOf = (item) => (view.multi ? item.day : item.id);
    const lineKey = (line) => (view.multi ? line.dataset.day : line.dataset.test);
    function applyVisibility() {
      plot.querySelectorAll(".lab-mdr-line").forEach((line) => line.classList.toggle("is-off", hidden.has(lineKey(line))));
    }

    // เส้นที่ชี้: ขยายเส้นนั้น (ย้ายไปบนสุดของ SVG) และจางเส้นอื่น · เปลี่ยนเฉพาะเส้นที่สถานะเปลี่ยน ไม่วาด SVG ใหม่
    function setPick(index) {
      if (index === picked) return;
      const before = lineEls[picked];
      if (before) {
        before.classList.remove("is-picked");
        if (before.parentNode) before.parentNode.insertBefore(before, pickedNext && pickedNext.parentNode === before.parentNode ? pickedNext : null);
      }
      picked = index;
      pickedNext = null;
      const next = lineEls[index];
      if (next) {
        pickedNext = next.nextSibling;
        next.classList.add("is-picked");
        next.parentNode.appendChild(next);
      }
      plot.classList.toggle("is-picking", Boolean(next));
    }

    // second = วินาทีที่ชี้ · y = ตำแหน่งแนวตั้งที่ชี้ (หน่วยของ geometry) ไม่ระบุ (แป้นพิมพ์) = ไม่เลือกเส้น แสดงป้ายแบบเดิม
    // keepId = คืนเส้นของครั้งทดสอบนี้ที่วินาทีนั้น (หลังวาดใหม่ ไม่มีตำแหน่งแนวตั้ง) ถ้าเส้นนั้นซ่อนอยู่หรือสั้นกว่าวินาทีนั้น = ไม่เลือกเส้น
    // radius = รัศมีหาเส้น (หน่วยของ geometry) · นิ้วใช้รัศมีใหญ่กว่าเมาส์ (views.pickRadius)
    // โทรศัพท์: ป้ายอยู่ในแถบเหนือกราฟ (paintStrip) ไม่ลอยทับเส้น · ไม่มีเส้นที่ชี้ = คำแนะนำ ไม่ใช่รายการ t90
    function showAt(second, y = null, keepId = null, radius = views.PICK_RADIUS) {
      if (!geometry || !tip) return;
      const inside = second >= 0 && second <= geometry.seconds;
      cursor = Math.max(0, Math.min(geometry.seconds, Math.round(second)));
      const px = geometry.left + (cursor / geometry.seconds) * geometry.plotW;
      const visible = view.series.filter((item) => !hidden.has(keyOf(item)));
      if (!visible.length) { setPick(-1); tip.hidden = true; paintStrip(null); return; } // ซ่อนทุกเส้นแล้ว: ไม่มีอะไรให้แสดง
      let found = null;
      if (keepId !== null) {
        const index = view.series.findIndex((item) => item.id === keepId);
        const item = view.series[index];
        const sample = item && !hidden.has(keyOf(item)) ? views.curveSample(item, cursor) : null;
        if (sample) found = { index, item, ...sample, distance: 0 };
      } else if (inside && y !== null) found = views.nearestCurve(view.series, geometry, { second, y }, { isVisible: (item) => !hidden.has(keyOf(item)), radius });
      setPick(found ? found.index : -1);
      pickedSecond = found ? found.second : null;
      if (isPhone()) { tip.hidden = true; paintStrip(found, byKeyboard ? cursor : null); return; }
      // ไม่มีเส้นในระยะ: ป้ายแสดง t90 ของเส้นที่แสดงอยู่ (ไม่ใช่แรงบิด ณ วินาทีที่ชี้) ตำแหน่งที่ชี้ใช้แค่วางป้ายข้างเมาส์
      if (found) tip.innerHTML = views.pickTipHtml(found, route.part, { multi: view.multi });
      else tip.innerHTML = view.multi
        ? views.dayTipHtml(views.dayTipRows(visible))
        : views.tipHtml(visible.map((item) => ({ color: item.color, machineId: item.machineId, label: item.label, t90: item.t90 })));
      tip.hidden = false;
      const left = px + 18 + 14; // 18 = padding ของกราฟ
      const room = plot.clientWidth - tip.offsetWidth - 8;
      tip.style.left = `${Math.max(4, left > room ? px + 18 - tip.offsetWidth - 14 : left)}px`;
      tip.style.top = "12px";
    }

    function cancelFrame() {
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
      queued = null;
    }

    function hide() {
      cancelFrame(); // pointermove ที่รอเฟรมอยู่ ต้องไม่โผล่ป้ายกลับมาหลังซ่อน
      cursor = null;
      pointer = null;
      byKeyboard = false;
      setPick(-1);
      if (tip) tip.hidden = true;
      paintStrip(null);
    }

    // ปุ่มเส้นที่พับไว้ (เกิน views.KEYS_OPEN_MAX): ปุ่มเปิด/ปิด และบอกจำนวนเส้นที่ซ่อนอยู่ขณะพับ
    function keysHiddenNote() {
      const count = legend?.querySelector("#mdr-keys-hidden");
      if (count) count.textContent = hidden.size ? `ซ่อนอยู่ ${hidden.size}` : "";
    }
    // กดปุ่มเส้น: ทุกเส้นแสดงอยู่ = แสดงเฉพาะเส้นนั้น (ซ่อนเส้นอื่นทั้งหมด) · เส้นที่ซ่อนอยู่ = แสดงเพิ่ม
    // เส้นที่แสดงอยู่ = ซ่อน ยกเว้นเป็นเส้นสุดท้ายที่แสดงอยู่ = กลับมาแสดงทุกเส้น (กราฟไม่ว่างเปล่า)
    function pickKey(id) {
      const keys = legend ? [...legend.querySelectorAll(".lab-mdr-key")] : [];
      const idOf = (key) => (view.multi ? key.dataset.day : key.dataset.test);
      const ids = [...new Set(keys.map(idOf))];
      if (!hidden.size) ids.forEach((item) => { if (item !== id) hidden.add(item); });
      else if (hidden.has(id)) hidden.delete(id);
      else if (ids.filter((item) => !hidden.has(item)).length <= 1) hidden.clear();
      else hidden.add(id);
      keys.forEach((key) => key.setAttribute("aria-pressed", String(!hidden.has(idOf(key)))));
    }
    function bindKeys() {
      const toggle = legend?.querySelector("#mdr-keys-toggle");
      const box = legend?.querySelector("#mdr-legend-keys");
      toggle?.addEventListener("click", () => {
        const open = toggle.getAttribute("aria-expanded") !== "true";
        toggle.setAttribute("aria-expanded", String(open));
        if (box) box.hidden = !open;
      });
      legend?.querySelectorAll(".lab-mdr-key").forEach((key) => {
        const id = view.multi ? key.dataset.day : key.dataset.test;
        const attr = view.multi ? "data-day" : "data-test";
        key.addEventListener("click", () => {
          pickKey(id);
          keysHiddenNote();
          applyVisibility();
          // เส้นที่ซ่อนแล้วเป็นเส้นที่ชี้ไม่ได้: showAt เลือกเส้นใหม่จากเส้นที่ยังแสดง (ตำแหน่งที่ชี้ล่าสุด) หรือไม่เลือกเลย
          if (cursor !== null) {
            if (pointer) showAt(pointer.second, pointer.y, null, pointer.radius); else showAt(cursor);
          } else setPick(-1);
        });
        const hot = (on) => {
          plot.classList.toggle("is-focus", on);
          plot.querySelectorAll(`.lab-mdr-line[${attr}="${CSS.escape(id)}"]`).forEach((line) => line.classList.toggle("is-hot", on));
        };
        // เน้นเส้นตอนชี้ปุ่ม = เมาส์เท่านั้น (นิ้วแตะปุ่มเพื่อเปิด/ปิดเส้น ไม่ให้เส้นอื่นจางไปชั่วขณะ)
        key.addEventListener("pointerenter", (event) => { if (event?.pointerType !== "touch") hot(true); });
        key.addEventListener("pointerleave", () => hot(false));
        key.addEventListener("focus", () => hot(true));
        key.addEventListener("blur", () => hot(false));
      });
    }

    // ตำแหน่งบนจอ → { second, y, scale } ในหน่วยของ geometry (y = แนวตั้งของ SVG · scale = หน่วยกราฟต่อพิกเซลบนจอ เมื่อ SVG ถูกย่อ/ขยาย)
    function locate(clientX, clientY) {
      const box = plot.querySelector("svg")?.getBoundingClientRect();
      if (!box || !geometry || !box.width || !box.height) return null;
      const x = ((clientX - box.left) / box.width) * geometry.width;
      return { second: ((x - geometry.left) / geometry.plotW) * geometry.seconds, y: ((clientY - box.top) / box.height) * geometry.height, scale: geometry.width / box.width };
    }
    const pointAt = (clientX, clientY, pointerType) => {
      const at = locate(clientX, clientY);
      if (!at) return;
      const radius = views.pickRadius(pointerType, at.scale);
      byKeyboard = false;
      pointer = { second: at.second, y: at.y, radius };
      showAt(at.second, at.y, null, radius);
    };
    // pointermove เกิดถี่กว่าเฟรม (กราฟมีได้ถึง 1,000 เส้น): หาเส้นที่ชี้อย่างมากหนึ่งครั้งต่อเฟรม ด้วยตำแหน่งล่าสุด
    // นิ้วลากข้ามกราฟแนวนอน = pointermove ต่อเนื่อง (.lab-plot ตั้ง touch-action: pan-y: เบราว์เซอร์เลื่อนหน้าเฉพาะแนวตั้ง การลากแนวนอนมาถึงที่นี่)
    plot.addEventListener("pointermove", (event) => {
      queued = { x: event.clientX, y: event.clientY, type: event.pointerType };
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const at = queued;
        queued = null;
        if (at && !stale()) pointAt(at.x, at.y, at.type);
      });
    });
    // แตะครั้งเดียวบน iPhone ไม่มี pointermove: pointerdown แสดงป้ายและเลือกเส้นทันที ไม่รอเฟรม (ป้ายหายเมื่อกราฟเสียโฟกัส กด Esc หรือแตะนอกกราฟ เหมือนเดิม)
    // แตะที่ว่างห่างทุกเส้น = ไม่เลือกเส้น (เลือกเดิมหายไป)
    plot.addEventListener("pointerdown", (event) => {
      cancelFrame();
      // นิ้ว/ปากกา: จำสถานะก่อนแตะไว้ ถ้าเป็นการเริ่มเลื่อนหน้า เบราว์เซอร์จะส่ง pointercancel มา แล้วคืนสถานะเดิม (เมาส์ไม่มี cancel)
      beforeTouch = event.pointerType === "mouse" ? null : { id: picked >= 0 ? view.series[picked]?.id ?? null : null, cursor: picked >= 0 && pickedSecond !== null ? pickedSecond : cursor, pointer: pointer ? { ...pointer } : null, byKeyboard };
      pointAt(event.clientX, event.clientY, event.pointerType);
    });
    plot.addEventListener("pointerup", () => { beforeTouch = null; });
    plot.addEventListener("pointercancel", (event) => {
      if (event.pointerType === "mouse" || !beforeTouch) return;
      const saved = beforeTouch;
      beforeTouch = null;
      cancelFrame();
      if (saved.cursor === null) { hide(); return; }
      byKeyboard = saved.byKeyboard;
      showAt(saved.cursor, null, saved.id); // เส้นเดิม ณ วินาทีของจุดที่ชี้เดิม
      pointer = saved.pointer; // หลัง showAt (showAt ไม่แตะ pointer): ปุ่มเส้นหาเส้นที่ชี้ใหม่จากตำแหน่งเดิมได้
    });
    plot.addEventListener("pointerleave", (event) => { if (event.pointerType === "mouse") hide(); });
    plot.addEventListener("keydown", (event) => {
      const moves = { ArrowRight: 10, ArrowLeft: -10, PageUp: 60, PageDown: -60 };
      // แป้นพิมพ์ไม่มีตำแหน่งแนวตั้ง: ไม่เลือกเส้น (showAt ที่ไม่มี y) ป้ายเป็นแบบ t90 เดิม · โทรศัพท์: แถบแสดงนาทีที่ชี้และสรุปเส้น ณ นาทีนั้น
      if (event.key in moves || event.key === "Home" || event.key === "End") { cancelFrame(); pointer = null; }
      if (event.key in moves || event.key === "Home" || event.key === "End") byKeyboard = true;
      if (event.key in moves) showAt((cursor ?? 0) + moves[event.key]);
      else if (event.key === "Home") showAt(0);
      else if (event.key === "End") showAt(geometry?.seconds ?? 0);
      else if (event.key === "Escape") hide();
      else return;
      event.preventDefault();
    });
    plot.addEventListener("blur", hide);
    // แตะที่อื่นของหน้า (นอกกราฟ) = ซ่อนป้าย: บน iPhone การแตะไม่ย้ายโฟกัสเสมอ blur จึงอาจไม่เกิด (AGENTS.md: ปิดด้วย pointer down นอกกรอบ)
    // ตัวฟังอยู่ที่ document จึงถอดตัวเองเมื่อหน้านี้ถูกแทนที่แล้ว (เปลี่ยนสูตร ออกจากหน้า)
    const outside = (event) => {
      if (stale()) { document.removeEventListener("pointerdown", outside, true); return; }
      if (!plot.contains(event.target)) hide();
    };
    document.addEventListener("pointerdown", outside, true);

    void load();
    // showDay = ปุ่ม "ดูกราฟ" ในตาราง: ช่วงหนึ่งวันของวันนั้น
    return { plot, draw, phoneChanged, showDay: (date) => { curveZoom = views.curveZoomFor(days, date); changed(); } };
  }

  /* ---------- อัปโหลด ---------- */

  function bindUpload(mine, denied) {
    const button = document.querySelector("#mdr-upload");
    const menu = document.querySelector("#mdr-upload-menu");
    const inputs = { files: document.querySelector("#mdr-pick-files"), folder: document.querySelector("#mdr-pick-folder") };
    if (!button || !menu) return;
    button.addEventListener("click", () => {
      if (!menu.hidden) { closePopup(menu); return; }
      menu.hidden = false;
      button.setAttribute("aria-expanded", "true");
      menu.querySelector("button")?.focus();
    });
    menu.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { closePopup(menu); button.focus(); }
    });
    menu.querySelectorAll("[data-pick]").forEach((item) => item.addEventListener("click", () => {
      closePopup(menu);
      const input = inputs[item.dataset.pick];
      input.value = "";
      input.click();
    }));
    Object.values(inputs).forEach((input) => input?.addEventListener("change", () => {
      const files = [...(input.files ?? [])];
      if (files.length) void upload(files, mine, denied, button);
    }));
  }

  const isIni = (file) => /\.ini$/i.test(file.name);
  // .ini อ่านเป็นข้อความ · ไฟล์อื่นดูไบต์แรกก่อน (ไม่ดูนามสกุล) zip ที่ไม่เกิน 2 MB อ่านทั้งไฟล์เป็นรายงานทดสอบ
  async function readFiles(files) {
    return Promise.all(files.map(async (file) => {
      // modified = วันที่แก้ไขไฟล์ (ไฟล์กราฟ F2 ที่ไม่ได้อยู่ในโฟลเดอร์ชื่อวันที่ใช้วันนี้เป็นวันทดสอบ)
      const base = { name: file.webkitRelativePath || file.name, size: file.size, modified: file.lastModified };
      if (isIni(file)) return { ...base, text: file.size <= model.MAX_FILE_BYTES ? await file.text() : null };
      const kind = model.fileKind(await file.slice(0, 4).arrayBuffer());
      return { ...base, text: null, kind, buffer: kind === "zip" && file.size <= model.REPORT_MAX_BYTES ? await file.arrayBuffer() : null };
    }));
  }

  // ฐานข้อมูลยังไม่มีฟังก์ชัน (หน้าเว็บขึ้นก่อน migration): PostgREST ตอบ PGRST202 หรือ Postgres 42883
  const isMissingRpc = (error) => error?.code === "PGRST202" || error?.code === "42883" || /could not find the function/i.test(String(error?.message ?? ""));
  // ฐานข้อมูลปฏิเสธรายการที่ details = ลำดับ (นับจาก 1) ในชุด: ย้ายไฟล์นั้นไป "ข้าม" แล้วส่งชุดนั้นใหม่โดยไม่มีมัน
  const rejectedIndex = (error, code, size) => (new RegExp(code).test(String(error?.message ?? "")) && Number(error.details) >= 1 && Number(error.details) <= size ? Number(error.details) - 1 : -1);

  // ส่งไฟล์ผลทีละชุดแยกตามชุดทดสอบ (นับเพิ่มใหม่ต่อชุดได้ตรง) แล้วส่งไฟล์กราฟ F2 ทีละชุดเข้า app_lab_mdr_attach_curves (หลังไฟล์ผล: กราฟแนบกับผลที่มีอยู่)
  // แล้วส่งแถวของรายงานทดสอบเข้า app_lab_mdr_set_lots (ล็อตแนบกับผลที่มีอยู่ จึงอยู่ท้ายสุด)
  // รายการที่ฐานข้อมูลปฏิเสธถูกย้ายไป "ข้าม" แล้วส่งชุดนั้นใหม่โดยไม่มีมัน
  async function upload(files, mine, denied, button) {
    const result = document.querySelector("#mdr-result");
    button.disabled = true;
    result.hidden = false;
    result.innerHTML = views.uploadProgress(0, files.length);
    const summary = { added: { F1: 0, F2: 0 }, duplicates: 0, skipped: [], failed: null, curves: null };
    let done = 0;
    let total = files.length;
    let accepted = [];
    let curves = [];
    let skipped = [];
    let reports = [];
    let plan = null;
    const progress = () => { if (mine === version) result.innerHTML = views.uploadProgress(done, total); };
    try {
      // อ่านไฟล์อยู่ในตัวจับ error ด้วย: อ่านจากไดรฟ์แชร์ไม่ได้ (เครือข่ายหลุด ไฟล์ถูกย้าย) ต้องบอกผู้ใช้ ไม่ค้างที่ "กำลังอัปโหลด"
      const read = await readFiles(files);
      ({ accepted, skipped, curves } = model.classifyFiles(read.filter(isIni)));
      const others = await model.classifyReportFiles(read.filter((file) => !isIni(file)), window.MNP_BOM_XLSX);
      skipped.push(...others.skipped);
      reports = others.reports;
      plan = model.planLots(reports);
      total = accepted.length + curves.length + plan.items.length;
      for (const part of model.PARTS) {
        for (const batch of model.chunkGroups(accepted.filter((item) => item.part === part.key), (item) => `${item.formula}|${item.test.test_date}`)) {
          let pending = batch;
          while (pending.length) {
            if (mine !== version) return;
            const { data, error } = await sb.rpc("app_lab_mdr_upload", { p_tests: pending.map((item) => item.test) });
            const bad = rejectedIndex(error, "LAB_MDR_INVALID_TEST", pending.length);
            if (bad >= 0) {
              skipped.push({ file: pending[bad].file, reason: INVALID_TEST });
              pending = pending.filter((_, index) => index !== bad);
              total -= 1;
              continue;
            }
            if (error) throw error;
            summary.added[part.key] += Number(data?.inserted ?? 0);
            summary.duplicates += Number(data?.duplicates ?? 0);
            done += pending.length;
            progress();
            pending = [];
          }
        }
      }
    } catch (error) {
      if (mine !== version) return;
      if (isDenied(error)) { denied(); return; }
      summary.failed = accepted.length || skipped.length || curves.length || reports.length
        ? `อัปโหลดไม่สำเร็จ ${accepted.length - done} ครั้ง: ${friendlyError(error)} — เลือกไฟล์ชุดเดิมอีกครั้งได้ ผลที่บันทึกแล้วจะไม่ซ้ำ`
        : `อ่านไฟล์ที่เลือกไม่สำเร็จ (${files.length} ไฟล์): ${friendlyError(error)} — ตรวจว่ายังเปิดโฟลเดอร์ได้ แล้วเลือกใหม่อีกครั้ง`;
    }
    if (mine !== version) return;
    if (curves.length) {
      summary.curves = { sent: curves.length, tally: model.newCurveTally(), unsupported: false, failed: null };
      if (summary.failed) {
        summary.curves.failed = `ยังไม่ได้แนบกราฟ ${curves.length} ไฟล์ เพราะอัปโหลดไฟล์ผลไม่สำเร็จ — เลือกไฟล์ชุดเดิมอีกครั้งได้`;
      } else if (await attachCurves(curves, summary, skipped, () => { done += 1; progress(); }, mine, denied) === false) {
        return;
      }
    }
    if (reports.length) {
      summary.lots = { sent: plan.items.length, unsupported: false, failed: null, replacing: false, plan, tally: model.newLotTally() };
      if (plan.items.length && summary.failed) {
        summary.lots.failed = `ยังไม่ได้ตั้งล็อต ${plan.items.length} แถว เพราะอัปโหลดไฟล์ผลไม่สำเร็จ — เลือกไฟล์ชุดเดิมอีกครั้งได้`;
      } else if (plan.items.length && await sendLots(summary.lots, skipped, () => { done += 1; progress(); }, () => { total -= 1; }, mine, denied) === false) {
        return;
      }
    }
    if (mine !== version) return; // ออกจากหน้าระหว่างส่งชุดสุดท้าย: ไม่วาดผลทับหน้าใหม่
    summary.skipped = model.groupSkipped(skipped);
    // ไฟล์ที่ฐานข้อมูลปฏิเสธอยู่ใน skipped แล้ว ไม่ต้องเตือนชื่อซ้ำ
    const rejected = new Set(skipped.map((item) => item.file));
    summary.nameWarnings = summary.failed ? [] : model.shortFormulaWarnings(accepted.filter((item) => !rejected.has(item.file)));
    button.disabled = false;
    showResult(result, summary, () => replaceLots(result, summary, skipped, button, mine, denied));
    const attached = summary.curves?.tally.attached.length ?? 0;
    const lotted = summary.lots?.tally.set.length ?? 0;
    if (summary.added.F1 + summary.added.F2 + attached + lotted > 0 && lastRoute) {
      if (summary.added.F1 + summary.added.F2 > 0) outOfRangeCache.clear(); // ผลใหม่เปลี่ยนช่วงปกติ · กราฟและล็อตไม่เปลี่ยนค่า
      await paint(lastRoute, mine, denied);
    }
  }

  // การ์ดผลการอัปโหลด + ปุ่มปิด + ปุ่มแทนที่วันผลิตที่ไม่ตรง (วาดการ์ดใหม่ทุกครั้งที่สรุปเปลี่ยน ปุ่มต้องผูกใหม่)
  function showResult(result, summary, onReplace) {
    result.innerHTML = views.uploadResult(summary);
    result.querySelector("#mdr-result-close")?.addEventListener("click", () => { result.hidden = true; result.innerHTML = ""; });
    result.querySelector("#mdr-lots-replace")?.addEventListener("click", onReplace);
  }
  // แถวที่ฐานข้อมูลปฏิเสธเป็นของไฟล์ไหนก็นับไฟล์นั้นหนึ่งครั้งในรายการที่ข้าม
  const noteRejectedLot = (skipped, file) => { if (!skipped.some((item) => item.file === file && item.reason === INVALID_LOT)) skipped.push({ file, reason: INVALID_LOT }); };

  // แถวของรายงาน → app_lab_mdr_set_lots ทีละชุด · ผลต่อแถวเก็บใน lots.tally · คืน false เมื่อต้องหยุดทั้งหน้า (ออกจากหน้าแล้ว หรือไม่มีสิทธิ์)
  // ไม่มีฟังก์ชันในฐานข้อมูล = บอกว่ายังบันทึกล็อตไม่ได้ (ไฟล์ผลที่ส่งไปแล้วไม่เสียหาย)
  async function sendLots(lots, skipped, advance, dropOne, mine, denied) {
    try {
      for (const batch of model.chunk(lots.plan.items, model.LOT_BATCH)) {
        let pending = batch;
        while (pending.length) {
          if (mine !== version) return false;
          const { data, error } = await sb.rpc("app_lab_mdr_set_lots", { p_rows: pending.map(model.lotPayload), p_replace: false });
          if (error && isMissingRpc(error)) { lots.unsupported = true; return true; }
          const bad = rejectedIndex(error, "LAB_MDR_INVALID_LOT", pending.length);
          if (bad >= 0) {
            noteRejectedLot(skipped, pending[bad].file);
            pending = pending.filter((_, index) => index !== bad);
            lots.sent -= 1;
            dropOne();
            continue;
          }
          if (error) throw error;
          model.tallyLotOutcomes(lots.tally, pending, data);
          pending.forEach(advance);
          pending = [];
        }
      }
    } catch (error) {
      if (mine !== version) return false;
      if (isDenied(error)) { denied(); return false; }
      const handled = model.LOT_OUTCOMES.reduce((sum, key) => sum + lots.tally[key].length, 0);
      lots.failed = `ตั้งล็อตไม่สำเร็จ ${lots.sent - handled} แถว: ${friendlyError(error)} — เลือกไฟล์ชุดเดิมอีกครั้งได้ ล็อตที่บันทึกแล้วจะไม่ซ้ำ`;
    }
    return true;
  }

  // ปุ่ม "แทนที่ด้วยวันผลิตใหม่": ถามยืนยัน แล้วส่งเฉพาะแถวที่วันผลิตไม่ตรงกับที่เก็บไว้อีกครั้งด้วย p_replace (ฐานข้อมูลเก็บค่าเดิมไว้ในประวัติ)
  // แถวที่แทนที่แล้วย้ายจาก "ไม่ตรง" ไปตามผลใหม่ · ล้มกลางทาง = แถวที่เหลือยังเป็นวันผลิตเดิม
  async function replaceLots(result, summary, skipped, button, mine, denied) {
    const lots = summary.lots;
    const targets = lots?.tally.conflict.map((entry) => entry.item) ?? [];
    if (!targets.length || lots.replacing) return;
    const confirmed = await confirmDialog({
      title: `แทนที่วันผลิตเดิม ${targets.length} ครั้ง?`,
      message: "วันผลิตและ ID เดิมของผลทดสอบเหล่านี้จะถูกเก็บไว้ในประวัติ",
      confirmLabel: "แทนที่",
      danger: true,
    });
    if (!confirmed || mine !== version) return;
    lots.replacing = true;
    lots.failed = null;
    button.disabled = true;
    const again = () => { if (mine === version) showResult(result, summary, () => replaceLots(result, summary, skipped, button, mine, denied)); };
    again();
    let replaced = 0;
    try {
      for (const batch of model.chunk(targets, model.LOT_BATCH)) {
        let pending = batch;
        while (pending.length) {
          if (mine !== version) return;
          const { data, error } = await sb.rpc("app_lab_mdr_set_lots", { p_rows: pending.map(model.lotPayload), p_replace: true });
          const bad = rejectedIndex(error, "LAB_MDR_INVALID_LOT", pending.length);
          if (bad >= 0) {
            noteRejectedLot(skipped, pending[bad].file);
            const dropped = pending[bad];
            lots.tally.conflict = lots.tally.conflict.filter((entry) => entry.item !== dropped);
            pending = pending.filter((_, index) => index !== bad);
            continue;
          }
          if (error) throw error;
          const fresh = model.tallyLotOutcomes(model.newLotTally(), pending, data);
          lots.tally.conflict = lots.tally.conflict.filter((entry) => !pending.includes(entry.item));
          for (const key of model.LOT_OUTCOMES) lots.tally[key].push(...fresh[key]);
          replaced += fresh.set.length;
          pending = [];
        }
      }
    } catch (error) {
      if (mine !== version) return;
      if (isDenied(error)) { denied(); return; }
      lots.failed = `แทนที่ไม่สำเร็จ: ${friendlyError(error)} — แถวที่เหลือยังเป็นวันผลิตเดิม`;
    }
    lots.replacing = false;
    button.disabled = false;
    summary.skipped = model.groupSkipped(skipped);
    again();
    if (replaced > 0 && lastRoute && mine === version) await paint(lastRoute, mine, denied);
  }

  // ไฟล์กราฟ F2 → app_lab_mdr_attach_curves ทีละชุด · ผลต่อไฟล์เก็บใน summary.curves.tally · คืน false เมื่อต้องหยุดทั้งหน้า (ออกจากหน้าแล้ว หรือไม่มีสิทธิ์)
  // ไม่มีฟังก์ชันในฐานข้อมูล = บอกว่ายังบันทึกกราฟไม่ได้ (ไฟล์ผลที่ส่งไปแล้วไม่เสียหาย)
  async function attachCurves(curves, summary, skipped, advance, mine, denied) {
    const curveState = summary.curves;
    try {
      for (const batch of model.chunkCurves(curves)) {
        let pending = batch;
        while (pending.length) {
          if (mine !== version) return false;
          const { data, error } = await sb.rpc("app_lab_mdr_attach_curves", { p_curves: pending.map(model.curvePayload) });
          if (error && isMissingRpc(error)) { curveState.unsupported = true; return true; }
          const bad = rejectedIndex(error, "LAB_MDR_INVALID_CURVE", pending.length);
          if (bad >= 0) {
            skipped.push({ file: pending[bad].file, reason: INVALID_TEST });
            pending = pending.filter((_, index) => index !== bad);
            curveState.sent -= 1;
            continue;
          }
          if (error) throw error;
          model.tallyCurveOutcomes(curveState.tally, pending, data);
          pending.forEach(advance);
          pending = [];
        }
      }
    } catch (error) {
      if (mine !== version) return false;
      if (isDenied(error)) { denied(); return false; }
      const handled = Object.values(curveState.tally).reduce((sum, files) => sum + files.length, 0);
      curveState.failed = `แนบกราฟไม่สำเร็จ ${curveState.sent - handled} ไฟล์: ${friendlyError(error)} — เลือกไฟล์ชุดเดิมอีกครั้งได้ กราฟที่แนบแล้วจะไม่ซ้ำ`;
    }
    return true;
  }

  window.MNP_LAB_MDR_PAGE = { open };
})();
