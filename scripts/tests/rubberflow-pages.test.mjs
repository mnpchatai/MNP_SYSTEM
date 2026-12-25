import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

// โหลดโมดูล RubberFlow ทั้งชุด (modules/rubberflow-*.js + module-rubberflow.js, script ธรรมดาใน browser) เข้า context จำลองที่มี helper ของ app.js
// แบบ stub และ localStorage จำลอง แล้ววาดทุกหน้า × ทุกบทบาท เรียก dialog ทุกตัว และยิงฟอร์ม/ปุ่มผ่านกติกา data-rf-* ของไฟล์หลัก
const FILES = [
  "vendor/qrcode-generator/qrcode.js",
  "modules/ui-icons.js",
  "modules/department-access.js",
  "modules/rubberflow-rules.js",
  "modules/rubberflow-derive.js",
  "modules/rubberflow-actions.js",
  "modules/rubberflow-seed.js",
  "modules/rubberflow-store.js",
  "modules/rubberflow-ui.js",
  "modules/rubberflow-scanner.js",
  "modules/rubberflow-pages-standards.js",
  "modules/rubberflow-pages-plan.js",
  "modules/rubberflow-floor.js",
  "modules/rubberflow-pages-floor.js",
  "modules/rubberflow-pages-line.js",
  "modules/rubberflow-pages-quality.js",
  "modules/rubberflow-documents.js",
  "modules/module-rubberflow.js",
];
const escapeHtml = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
const XSS = "<script>alert(1)</script>";
// quality / spc / trace moved to the QA module (#/qa · modules/qa-pages.js): the old links redirect (tested below) · "ncr" = the page where RB answers the open NCRs
const PAGES = ["dashboard", "work", "orders", "recipes", "requisition", "mixing", "extrusion", "curing", "finishing", "wip", "ncr", "warehouse", "molds", "audit"];

function load({ sandbox = true, route = "", storage = new Map() } = {}) {
  const context = vm.createContext({});
  const app = { innerHTML: "" };
  const log = { toasts: [], renders: 0, notFound: 0, hash: `#/rubberflow${route ? `?${route}` : ""}`, dialogs: [], confirms: [], confirmAnswer: true, replaced: [] };
  const fakes = {};
  const node = () => ({
    handlers: {}, dataset: {}, value: "", disabled: false, hidden: false, textContent: "", innerHTML: "", tagName: "DIV", classList: { toggle() {} },
    addEventListener(type, handler) { this.handlers[type] = handler; }, querySelector: (selector) => fakes[selector]?.[0] ?? null, querySelectorAll: (selector) => fakes[selector] ?? [],
    focus() {}, dispatchEvent() {}, close() {}, remove() {}, showModal() {},
    insertAdjacentHTML(_, html) { log.dialogs.push(html); this.lastElementChild = { ...generic(), tagName: "DIALOG", innerHTML: html }; },
  });
  // ใน dialog ทุก selector คืน node ว่าง ๆ (bind ของ dialog ผูก event กับช่องที่มีจริงในเบราว์เซอร์)
  const generic = () => ({ ...node(), querySelector: () => generic(), querySelectorAll: () => [], addEventListener() {} });
  const root = node();
  const localStorage = { getItem: (key) => (storage.has(key) ? storage.get(key) : null), setItem: (key, value) => storage.set(key, String(value)), removeItem: (key) => storage.delete(key) };
  Object.assign(context, {
    window: context, escapeHtml, showToast: (message, kind) => log.toasts.push([message, kind ?? "ok"]), friendlyError: (error) => String(error?.message ?? error),
    renderRoute: async () => { log.renders += 1; }, confirmDialog: async (options) => { log.confirms.push(options); return log.confirmAnswer; }, URLSearchParams, Intl, Date, structuredClone, setInterval: () => 0, requestAnimationFrame: () => 0,
    location: { origin: "https://pilot.example", pathname: "/MNP_SYSTEM/", search: "", get hash() { return log.hash; }, set hash(value) { log.hash = value.startsWith("#") ? value : `#${value}`; }, replace(value) { log.replaced.push(value); log.hash = value.slice(value.indexOf("#")); } },
    app, state: { employee: { isSandbox: sandbox, role: { code: "admin" }, department: { code: "PP" } } }, // โรงงานขั้น 6: เห็นหน้า RubberFlow = แผนก RB · PP · ผู้จัดการ (ตัวช่วยนี้ใช้ admin ของแผนก PP)
    shell: (content, path, title) => `<shell path="${path}" title="${escapeHtml(title)}">${content}</shell>`,
    bindShell() {}, loadingShell() {}, renderNotFound: () => { log.notFound += 1; app.innerHTML = "<notfound></notfound>"; },
    currentRoute: () => { const raw = log.hash.replace(/^#\/?/, ""); const [path, query = ""] = raw.split("?"); return { path, params: new URLSearchParams(query) }; },
    document: { querySelector: () => root, querySelectorAll: () => [], body: root, activeElement: null },
    localStorage,
    FormData: class { constructor(form) { this.values = form?.__values ?? {}; } entries() { return Object.entries(this.values).flatMap(([key, value]) => (Array.isArray(value) ? value.map((item) => [key, item]) : [[key, value]])); } get(key) { return this.values[key] ?? null; } },
    MNP_REQUEST_MODULES: {},
  });
  context.window.MNP_REQUEST_MODULES = context.MNP_REQUEST_MODULES;
  for (const file of FILES) vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
  const registered = context.MNP_REQUEST_MODULES.RUBBERFLOW;
  const render = async (query = route) => {
    log.hash = `#/rubberflow${query ? `?${query}` : ""}`;
    app.innerHTML = "";
    await registered.pages.rubberflow(new URLSearchParams(query));
    return app.innerHTML;
  };
  const ctx = (query = "") => context.MNP_RUBBERFLOW.context(new URLSearchParams(query));
  return { context, app, log, fakes, root, storage, module: registered, store: context.MNP_RUBBERFLOW.store, render, ctx };
}
const text = (html) => String(html).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
// ตารางใบสั่งซื้อ + ปุ่มสั่งซื้อเคมี (หน้าใบสั่งซื้อของโมดูล ST วาดด้วยตัวนี้ · 20261220010000) · q = คำค้น
const poPage = (env, q = "", ctx = env.ctx()) => `${env.context.MNP_RUBBERFLOW_VIEWS.purchaseButton(ctx)}${env.context.MNP_RUBBERFLOW_VIEWS.purchaseOrderTable(ctx, { q })}`;

test("the module registers a sandbox-only standalone page, refuses users outside the sandbox and shows the role chooser first", async () => {
  const env = load();
  assert.equal(env.module.enabled, true);
  assert.equal(env.module.sandbox, true);
  assert.equal(env.module.standalone, true);
  assert.equal(env.module.nav[0].path, "rubberflow");
  assert.equal(env.module.nav[0].sandboxOnly, true);
  assert.equal(env.module.nav[0].subnav("factory"), "", "no sub-menu under other modules");
  assert.equal(env.module.nav[0].subnav("rubberflow"), "", "no sub-menu before a persona is chosen");
  const html = await env.render();
  assert.match(html, /<shell path="rubberflow" title="RubberFlow MES">/);
  assert.match(html, /<h1>RubberFlow MES<\/h1>/, "the intro card is the page's single h1");
  assert.equal((html.match(/<h1>/g) ?? []).length, 1);
  // D1: เลือกบทบาทจากช่องในแถบเครื่องมือ ไม่มีหน้าตารางบทบาทเต็มจอ และยังไม่มีสแกน/แจ้งเตือนก่อนรู้บทบาท
  assert.match(html, /<select[^>]*data-rf-user/, "the role is picked from the toolbar select");
  assert.equal((html.match(/<option value="[^"]+"/g) ?? []).length, 9, "nine demo roles besides the empty placeholder");
  assert.doesNotMatch(html, /data-rf-user-pick|rf-role-grid/, "no full-page role grid");
  assert.doesNotMatch(html, /data-rf-scan|data-rf-reset/, "scan, alerts and reset wait for a persona");
  assert.equal(env.module.nav[0].group, "โรงงาน", "listed under the factory group in the side menu (test mode)");
  assert.equal(env.module.nav[0].flowNo, 4, "RB is step 4 of the work tree");
  const outside = load({ sandbox: false });
  await outside.render();
  assert.equal(outside.log.notFound, 1);
  assert.match(outside.app.innerHTML, /<notfound>/);
});

test("every page renders for every persona without undefined/NaN, with the sidebar sub-menu and denial where the role has no access", async () => {
  const env = load();
  for (const user of env.store.data().users) {
    env.store.setUser(user.id);
    const sub = env.module.nav[0].subnav("rubberflow");
    assert.match(sub, /class="nav-sub rf-nav"/);
    for (const page of PAGES) {
      const html = await env.render(page === "dashboard" ? "" : `p=${page}`);
      const allowed = env.context.MNP_RUBBERFLOW_STORE.canSee(user, page);
      assert.equal(sub.includes(`href="#/rubberflow${page === "dashboard" ? "" : `?p=${page}`}"`), allowed, `${user.role} menu ${page}`);
      assert.doesNotMatch(html, /undefined|NaN/, `${user.role} ${page}`);
      assert.match(html, /rf-toolbar/);
      assert.match(html, new RegExp(`<option value="${user.id}" selected>`), "persona select shows the chosen role");
      if (allowed) {
        assert.doesNotMatch(html, /ไม่มีสิทธิ์เข้าถึงโมดูลนี้/, `${user.role} ${page}`);
        assert.equal((html.match(/<h1>/g) ?? []).length, 1, `${user.role} ${page}: exactly one h1`);
      } else { assert.match(html, /<h1>ไม่มีสิทธิ์เข้าถึงโมดูลนี้<\/h1>/, `${user.role} ${page}`); assert.equal((html.match(/<h1>/g) ?? []).length, 1); }
    }
  }
  env.store.setUser("U01");
  const unknown = await env.render("p=nope");
  assert.equal(unknown, "", "an unknown page redirects to the role's home instead of drawing");
  assert.equal(env.log.hash, "#/rubberflow");
});

test("a mixing lot that finishes resting within five minutes re-renders the page when it is ready, so the Send button shows without waiting for the minute tick (after skipping the rest the server's readyAt can be a few seconds ahead of this clock); a longer rest waits for the tick", async () => {
  const env = load();
  env.store.setUser("U01");
  const timers = [];
  env.context.setTimeout = (fn, ms) => {
    const timer = { ms, cleared: false };
    timer.fn = () => { timer.cleared = true; fn(); }; // a timer that fired is no longer live, like a real one
    timers.push(timer);
    return timers.length;
  };
  env.context.clearTimeout = (id) => { if (timers[id - 1]) timers[id - 1].cleared = true; };
  env.context.document.querySelector = (selector) => (selector === "dialog[open]" ? null : env.root);
  const live = () => timers.filter((timer) => !timer.cleared);
  const resting = env.store.data().lots.find((lot) => lot.stage === "mixing" && lot.readyAt > Date.now());
  assert.ok(resting.readyAt - Date.now() > 5 * 60000, "the seed batch still rests for hours");
  await env.render("p=mixing");
  assert.equal(live().length, 0, "a long rest is left to the minute tick");
  resting.readyAt = Date.now() + 3000;
  await env.render("p=mixing");
  assert.equal(live().length, 1, "one timer for the next lot that becomes ready");
  assert.ok(live()[0].ms >= 3000 && live()[0].ms <= 3400, `fires just after readyAt (${live()[0].ms} ms)`);
  await env.render("p=mixing");
  assert.equal(live().length, 1, "rendering again replaces the timer instead of adding one");
  const before = env.log.renders;
  live()[0].fn();
  assert.equal(env.log.renders, before + 1, "the timer re-renders the page");
  assert.equal(live().length, 0, "the fired timer is spent");
  resting.readyAt = Date.now() + 2000;
  await env.render("p=mixing");
  assert.equal(live().length, 1, "the next lot close to ready gets a new timer");
  assert.ok(live()[0].ms >= 2000 && live()[0].ms <= 2400, `the new timer fires just after its readyAt (${live()[0].ms} ms)`);
  env.context.document.querySelector = () => env.root; // a dialog is open
  live()[0].fn();
  assert.equal(env.log.renders, before + 1, "not while a dialog is open (the minute tick tries again)");
});

test("the dashboard, stations and quality pages show the prototype's facts from the seed", async () => {
  const env = load();
  env.store.setUser("U01");
  const dashboard = text(await env.render());
  assert.match(dashboard, /อัตราได้ของดีรวม 4 ขั้นตอน/);

  // โรงงานขั้น 6: หน้าภาพรวมเป็นของแผนก RB อย่างเดียว · การ์ดสินค้าพร้อมส่งในคลัง (ของ WH) ถูกแทนด้วยล็อตรอส่งมอบ WIP · ชื่อหน้า = "ภาพรวม RB"
  assert.match(dashboard, /ภาพรวม RB/);
  assert.doesNotMatch(dashboard, /ภาพรวมโรงงาน|สินค้าพร้อมส่งในคลัง|รอ WH รับเข้า/, "no finished-goods box counts on the RB overview");
  // สายการผลิตนำหน้า (ผู้ใช้เลือก 2026-12-24): 4 สถานีเรียงกัน งานค้างเฉพาะที่ไม่เป็นศูนย์ กดแล้วเข้าสถานี · การแจ้งเตือนอยู่ที่ปุ่มบนแถบเครื่องมือที่เดียว
  assert.match(dashboard, /1\. ผสมยาง[\s\S]*4\. ส่งมอบและบรรจุ/);
  assert.match(dashboard, /1 กักรอตัดสิน/, "the held extrusion lot shows on the line");
  const line = (await env.render()).match(/<ol class="card rf-line"[\s\S]*?<\/ol>/)[0];
  assert.deepEqual([...line.matchAll(/<a class="rf-line-link" href="([^"]*)"/g)].map((match) => match[1]), ["mixing", "extrusion", "curing", "finishing"].map((stage) => `#/rubberflow?p=${stage}`));
  assert.doesNotMatch(line, /<strong>0<\/strong>/, "a zero is not printed");
  assert.doesNotMatch(await env.render(), /<h2>การแจ้งเตือน<\/h2>/);
  assert.match(await env.render(), /rf-chart-area[\s\S]*rf-chart-bar/, "both SVG charts are drawn");
  const mixing = await env.render("p=mixing");
  assert.match(mixing, /สถานีที่ 1 · ผสมยาง/);
  assert.match(mixing, /ตากอีก/, "the batch mixed 1.5 hours ago shows its rest timer");
  assert.match(mixing, /data-rf-open="skipRest"/, "admin may skip the rest in demo mode (through the reason dialog)");
  const gated = await env.render("p=extrusion");
  assert.match(gated, /กักรอตัดสิน/);
  assert.match(gated, /ไม่มีงานพร้อมทำที่สถานีนี้/, "the only mixing lot is still resting");
  assert.match(gated, /ยังทำไม่ได้[\s\S]*ตากอีก/);
  // ข้ามเวลาตาก → ล็อตขึ้นโต๊ะงานของสถานีฉีดทันที ไม่ต้องส่งมอบและรับมอบ
  const resting = env.store.data().lots.find((lot) => lot.stage === "mixing" && lot.readyAt > Date.now());
  env.store.run("endRest", { lotId: resting.id, reason: "ทดสอบเร่งด่วน" });
  const extrusion = await env.render("p=extrusion");
  assert.match(extrusion, new RegExp(`data-row="lot:${resting.id}\\|extrude"`), "the lot itself is the source");
  assert.doesNotMatch(extrusion, /data-rf-form="recordExtrusion"|ด่านรับมอบ/);
  // ช่วงของขนาดมาจากใบมาตรฐานของรหัสยาง อยู่ที่หัวตาราง · ช่องขนาดว่างให้วัดจริง · น้ำหนักต่อเมตรไม่อยู่ในใบ จึงไม่อยู่ในตาราง
  assert.match(extrusion, /ความหนา <small>mm<\/small><small class="rff-range">2\.5 ± 0\.12<\/small>/);
  for (const key of ["rpm", "thickness", "width", "goodQty"]) assert.match(extrusion, new RegExp(`data-k="${key}"[^>]*value=""`), `${key} starts empty`);
  assert.doesNotMatch(extrusion, /\(m\/pcs\)/);
  // .rf-hint ตั้ง display:block จึงต้องมีกฎ [hidden] ของตัวเอง ไม่งั้น attribute hidden ไม่ซ่อนข้อความจริง
  assert.match(fs.readFileSync("styles.css", "utf8"), /\.rf-hint\[hidden\]\s*\{\s*display:\s*none;?\s*\}/, "a hidden spec hint is really hidden");
  const finishing = await env.render("p=finishing");
  assert.doesNotMatch(finishing, /ด่านรับมอบ|data-rf-form="recordFinishing"/);
  // the quality bodies are shared views (one implementation): the QA module (#/qa) draws them, RubberFlow keeps only the NCR answer page (p=ncr)
  const quality = env.context.MNP_RUBBERFLOW_VIEWS.quality;
  const qctx = env.ctx();
  assert.equal(quality.qcRecordsTable(qctx).includes("<table"), true);
  const ncrAnswer = await env.render("p=ncr");
  assert.match(ncrAnswer, /<h1>NCR ที่ RB ต้องตอบ<\/h1>/);
  assert.match(ncrAnswer, /วิเคราะห์ทำไม 5 ครั้ง \(5-Why\)/);
  assert.doesNotMatch(ncrAnswer, /data-rf-form="closeNcr"/, "RB answers the NCR; QA closes it in #/qa");
  const ncr = quality.ncrList(qctx, { canClose: true });
  assert.match(ncr, /data-rf-form="closeNcr"/, "the open NCR has a close form for QC (in the QA module)");
  const spc = quality.spc(env.ctx("ch=cu.temp.oven.RB-DM04-05-BK01-2000-2.5-18"));
  assert.match(spc.html, /แผนภูมิควบคุม · อบ · อุณหภูมิอบ/);
  assert.match(spc.html, /rf-spc-chart/);
  assert.match(spc.picker, /<option value="cu\.temp\.oven\.RB-DM04-05-BK01-2000-2\.5-18" selected>/);
  const trace = quality.trace(env.ctx(`q=${env.store.data().fgBoxes[0].id}`)).html;
  assert.match(trace, /ย้อนกลับไปต้นทาง/);
  assert.match(trace, /rf-node is-hit/);
  const wip = text(await env.render("p=wip"));
  assert.match(wip, /รอรับมอบ/);
  assert.doesNotMatch(wip, /เป้า \d+%/, "only the handover facts, no yield");
  // the finished-goods tab is gone (step 6): the old link tab=fg gets one line when the account cannot open the WH module (the redirect for those who can is tested in factory-menu.test.mjs)
  const warehouse = await env.render("p=warehouse&tab=fg");
  assert.doesNotMatch(warehouse, /data-rf-form="shipBoxes"|name="ids\[\]"|data-rf-ship|rf-ship/);
  assert.match(warehouse, /สินค้าสำเร็จรูปอยู่ที่โมดูลคลังสินค้าสำเร็จรูป \(WH\)/);
  assert.doesNotMatch(warehouse, /สินค้าพร้อมส่ง/, "the boxes ready to ship are counted at the warehouse, not repeated here");
  const warehousePage = await env.render("p=warehouse");
  assert.match(warehousePage, /<h1>คลังเคมี RB<\/h1>/, "the page head says what the page is");
  assert.doesNotMatch(warehousePage, /สินค้าสำเร็จรูป/, "no finished-goods tab or word on the RB chemical store page");
  const requisition = await env.render("p=requisition");
  assert.match(requisition, /<th class="right">จ่าย \(kg\)<\/th>/, "the detail lists the kilos that were issued");
  assert.match(requisition, /จ่ายครบ รอผสม/, "the status badge says it once; no extra callout repeats it");
  assert.doesNotMatch(requisition, /จ่ายวัตถุดิบครบแล้ว รอห้องผสมนำไปผสม/);
  assert.doesNotMatch(requisition, /<th>สถานะ<\/th>|จ่ายแล้ว<\/span>/, "a requisition that was issued says so once: no status on every line");
  assert.doesNotMatch(requisition, /data-rf-form="weighLine"|data-rf-sim|สถานีชั่ง|data-rf-action="issueRequisition"/, "no weighing station and nothing to issue: the seed has no requisition left on the scale");
  // an old requisition that is still on the scale gets one button for the whole slip
  const old = env.store.data().requisitions.find((row) => row.status === "issued");
  old.status = "weighing";
  old.lines.forEach((line) => { line.actualKg = null; line.weighedAt = null; });
  const legacy = await env.render(`p=requisition&sel=${old.id}`);
  assert.match(legacy, /data-rf-action="issueRequisition"/);
  assert.match(legacy, /เบิกทั้งใบ/);
  assert.match(legacy, /data-rf-action="issueRequisition"[^>]*data-rf-confirm="เบิกทั้งใบ [^"]+"|data-rf-confirm="เบิกทั้งใบ [^"]+"[^>]*data-rf-action="issueRequisition"/, "issuing the whole slip draws the stock down, so it asks first");
  assert.match(legacy, /รอจ่าย/);
  assert.match(legacy, /<th>สถานะ<\/th>/, "the per-line status stays for a slip that is not fully issued");
  assert.doesNotMatch(legacy, /data-rf-form="weighLine"|data-rf-sim|สถานีชั่ง/);
});

test("text from the data is escaped on every page that shows it", async () => {
  const env = load();
  env.store.setUser("U01");
  const now = Date.now();
  const result = env.store.run("createOrder", { recipeId: "RC-EPDM-DS01", customer: XSS, customerPo: XSS, targetQty: 5, startDate: now, dueDate: now + 86400000, note: XSS });
  assert.equal(result.ok, true);
  env.store.run("setOrderStatus", { id: result.result, status: "released" });
  env.store.run("createNcr", { title: XSS, lotId: env.store.data().lots[0].id, stage: "curing", whys: [XSS], containment: XSS });
  const lotNo = env.store.run("receiveMaterial", { materialCode: "ZNO", qtyKg: 1, expiry: now + 86400000, supplier: XSS, location: XSS }).result;
  // ล็อตวัตถุดิบ (ผู้ขาย ที่เก็บ) แสดงที่โมดูล ST แล้ว (ทดสอบใน st-module.test.mjs) · หน้าคลังของ RubberFlow เหลือรายการวัตถุดิบ
  for (const page of ["dashboard", "orders", "ncr", "audit"]) {
    const html = await env.render(page === "dashboard" ? "" : `p=${page}`);
    assert.doesNotMatch(html, /<script>/, page);
    assert.match(html, /&lt;script&gt;/, page);
  }
  // the QA module draws these shared views (modules/qa-pages.js): the same escaping
  const quality = env.context.MNP_RUBBERFLOW_VIEWS.quality;
  for (const html of [quality.ncrList(env.ctx(), { canClose: true }), quality.trace(env.ctx(`q=${lotNo}`)).html]) {
    assert.doesNotMatch(html, /<script>/);
    assert.match(html, /&lt;script&gt;/);
  }
  const scan = env.context.MNP_RUBBERFLOW_DIALOGS.scan(env.ctx(), { code: result.result });
  assert.doesNotMatch(scan.html, /<script>/);
  const tag = env.context.MNP_RUBBERFLOW_DIALOGS.tag(env.ctx(), { kind: "order", id: result.result });
  assert.doesNotMatch(tag.html, /<script>/);
  assert.match(tag.html, /&lt;script&gt;/);
});

test("the requisition dialog cuts the RB chemical store: a shortage there offers a request to ST (the request dialog opens with what is short), not a purchase (20261220010000)", () => {
  const env = load();
  env.store.setUser("U03");
  const data = env.store.data();
  const rules = env.context.MNP_RUBBERFLOW_RULES;
  // the dialog lists only WOs with batches left: take the first of them; its batch count comes from the WO (not typed)
  const recipeOfOrder = (row) => rules.recipeOf(data.recipes, row.recipeId, row.recipeRevision);
  const order = data.orders.find((row) => ["released", "in_progress"].includes(row.status) && rules.nextRequisitionBatches(row, recipeOfOrder(row), data.requisitions) > 0);
  const recipe = recipeOfOrder(order);
  const batches = rules.nextRequisitionBatches(order, recipe, data.requisitions);
  assert.ok(batches >= 1);
  const [first] = rules.recipeLines(recipe);
  const need = rules.recipeLines(recipe).filter((line) => line.materialCode === first.materialCode).reduce((sum, line) => sum + line.kgPerBatch * batches, 0);
  const open = () => {
    const opened = [];
    const nodes = {
      "[data-rf-order]": { value: order.id, addEventListener() {} }, "[data-rf-batches]": { value: "" }, "[data-rf-submit]": { disabled: false },
      "[data-rf-recipe-line]": {}, "[data-rf-preview]": {}, "[data-rf-shortage]": { innerHTML: "", handlers: {}, addEventListener(type, handler) { this.handlers[type] = handler; } },
    };
    env.context.MNP_RUBBERFLOW_DIALOGS.createRequisition(env.ctx()).bind({ querySelector: (selector) => nodes[selector] }, { openDialog: (name, args) => opened.push([name, args]) });
    return { nodes, opened };
  };
  // คลัง ST มีเต็ม แต่คลัง RB ไม่มีของวัตถุดิบนี้: ขาด = ทั้งหมดที่ใบเบิกต้องใช้
  for (const lot of data.materialLots) if (lot.materialCode === first.materialCode) lot.rbKg = 0;
  const { nodes, opened } = open();
  assert.match(nodes["[data-rf-shortage]"].innerHTML, /คลังเคมี RB มีพร้อมใช้ไม่พอ[\s\S]*data-rf-po-short>ขอเบิกจาก ST</, "the planner may request from ST");
  assert.equal(nodes["[data-rf-submit]"].disabled, true, "the requisition cannot be sent while the RB store is short");
  assert.match(nodes["[data-rf-preview]"].innerHTML, new RegExp(`${first.materialCode}[\\s\\S]*ขาด`), "the preview reads the RB store");
  nodes["[data-rf-shortage]"].handlers.click({ target: { closest: (selector) => (selector === "[data-rf-po-short]" ? {} : null) } });
  const [name, args] = opened.at(-1);
  assert.equal(name, "chemRequest");
  const row = args.rows.find((entry) => entry.materialCode === first.materialCode);
  assert.ok(Math.abs(row.qtyKg - need) < 1e-6, "the request starts at what the RB store lacks for this requisition");
  // the request dialog puts the short material first, prefilled
  const dialog = env.context.MNP_RUBBERFLOW_DIALOGS.chemRequest(env.ctx(), { rows: args.rows }).html;
  assert.match(dialog, new RegExp(`class="rf-po-need"><td><span class="rf-mono">${first.materialCode}</span>`));
  assert.match(dialog, /data-rf-form="requestChemicals"/);
  // คลัง RB มีพอ: ไม่ขาด ส่งใบเบิกได้
  for (const lot of data.materialLots) if (lot.materialCode === first.materialCode && rules.lotState(lot, Date.now(), "ST") === "available") lot.rbKg = need + 100;
  const enough = open();
  assert.doesNotMatch(enough.nodes["[data-rf-shortage]"].innerHTML, new RegExp(first.materialCode));
});

test("the requisition dialog lists only work orders with batches left, fills the batch count from the WO (read-only, shown once) and shows an empty state when every WO is covered", () => {
  const env = load();
  env.store.setUser("U03");
  const data = env.store.data();
  const rules = env.context.MNP_RUBBERFLOW_RULES;
  const recipeOfOrder = (row) => rules.recipeOf(data.recipes, row.recipeId, row.recipeRevision);
  const open = data.orders.filter((row) => ["released", "in_progress"].includes(row.status));
  const left = (row) => rules.nextRequisitionBatches(row, recipeOfOrder(row), data.requisitions);
  const covered = open.filter((row) => left(row) === 0);
  const listed = open.filter((row) => left(row) > 0);
  assert.ok(covered.length >= 1 && listed.length >= 1, "the demo has a WO whose requisitions cover it and a WO with batches left");
  const build = () => env.context.MNP_RUBBERFLOW_DIALOGS.createRequisition(env.ctx());
  const html = build().html;
  for (const row of covered) assert.doesNotMatch(html, new RegExp(`value="${row.id}"`), `${row.id} is covered: not listed`);
  for (const row of listed) assert.match(html, new RegExp(`value="${row.id}"`), `${row.id} has batches left: listed`);
  assert.match(html, /data-rf-batches readonly/, "the batch count is not typed");
  assert.equal((html.match(/name="batches"/g) ?? []).length, 1, "shown once");
  // bind: the field shows the WO's remaining batches and follows the selection
  const nodes = {
    "[data-rf-order]": { value: listed[0].id, addEventListener() {} }, "[data-rf-batches]": { value: "" }, "[data-rf-submit]": { disabled: false },
    "[data-rf-recipe-line]": {}, "[data-rf-preview]": {}, "[data-rf-shortage]": { innerHTML: "", addEventListener() {} },
  };
  build().bind({ querySelector: (selector) => nodes[selector] }, {});
  assert.equal(nodes["[data-rf-batches]"].value, String(left(listed[0])));
  // every WO covered: an empty state instead of an empty select, and no submit
  for (const row of data.orders) row.status = "completed";
  const empty = build();
  assert.match(empty.html, /ไม่มีใบสั่งผลิตที่รอเบิกเคมี/);
  assert.doesNotMatch(empty.html, /data-rf-order/);
  assert.match(empty.html, /data-rf-submit[^>]*disabled/);
  empty.bind({ querySelector: () => null }, {});
});

test("every dialog of the prototype builds from the seed, with print documents carrying a Code 39 barcode", () => {
  const env = load();
  env.store.setUser("U01");
  const ctx = env.ctx();
  const dialogs = env.context.MNP_RUBBERFLOW_DIALOGS;
  const data = env.store.data();
  const inTransit = data.transfers.find((transfer) => transfer.status === "in_transit");
  const finishing = data.lots.find((lot) => lot.stage === "finishing");
  const cases = [
    ["createOrder", {}, /data-rf-form="createOrder"/], ["createRecipe", {}, /data-rf-form="createRecipe"/], ["receiveMaterial", {}, /data-rf-form="receiveMaterial"/],
    ["createRequisition", {}, /data-rf-form="createRequisition"[^>]*data-rf-success="เบิก \{result\} แล้ว"[\s\S]*data-rf-submit[^>]*>เบิก<\/button>/], ["receive", { id: inTransit.id }, /data-rf-form="receiveTransfer"/],
    ["qcRecord", { lotId: data.lots[0].id }, /data-rf-form="addQcRecord"[\s\S]*name="values\.hardness"/], ["ncr", {}, /data-rf-form="createNcr"[\s\S]*name="whys\[\]"/],
    ["scan", { code: data.fgBoxes[0].id }, /กล่องสินค้าสำเร็จรูป/], ["alerts", {}, /การแจ้งเตือน/],
    ["tag", { kind: "lot", id: data.lots[0].id }, /rf-barcode/], ["tag", { kind: "box", id: data.fgBoxes[0].id }, /ป้ายติดตามงาน/], ["tag", { kind: "material", id: data.materialLots[0].lotNo }, /ล็อตวัตถุดิบ/],
    ["tag", { kind: "requisition", id: data.requisitions[0].id }, /ใบเบิกวัตถุดิบ/], ["tag", { kind: "transfer", id: data.transfers[0].id }, /ใบส่งมอบ WIP/], ["tag", { kind: "order", id: data.orders[0].id }, /ใบสั่งผลิต/],
    ["coa", { lotId: finishing.id }, /CERTIFICATE OF ANALYSIS[\s\S]*rf-barcode/],
  ];
  for (const [name, args, pattern] of cases) {
    const built = dialogs[name](ctx, args);
    assert.ok(built?.html, name);
    assert.match(built.html, /<dialog class="rf-modal/, name);
    assert.match(built.html, pattern, name);
    assert.doesNotMatch(built.html, /undefined|NaN/, name);
  }
  assert.equal(dialogs.tag(ctx, { kind: "lot", id: "nope" }), null);
  assert.equal(dialogs.coa(ctx, { lotId: "nope" }), null);
  const barcode = env.context.MNP_RUBBERFLOW_UI.barcode("MX-1");
  assert.match(barcode, /aria-label="บาร์โค้ด MX-1"/);
  assert.ok((barcode.match(/<rect/g) ?? []).length >= 5 * 6, "start, 4 characters and stop, 5 bars each");
});

test("forms and buttons submit through the data-rf-* contract: success saves, toasts and redraws; a broken rule toasts and keeps the state", async () => {
  const env = load();
  env.store.setUser("U03");
  const form = { ...env.root, dataset: { rfForm: "createOrder", rfSuccess: "เปิดใบสั่งผลิต {result} แล้ว" }, handlers: {}, __values: { customer: "ลูกค้า", customerPo: "", recipeId: "RC-EPDM-DS01", targetQty: "12", color: "ดำ", priority: "normal", startDate: "2026-11-01", dueDate: "2026-11-10", note: "" } };
  form.addEventListener = (type, handler) => { form.handlers[type] = handler; };
  env.fakes["form[data-rf-form]"] = [form];
  await env.render("p=orders");
  const before = env.store.data().orders.length;
  await form.handlers.submit({ preventDefault() {} });
  assert.equal(env.store.data().orders.length, before + 1);
  assert.equal(env.store.data().orders[0].startDate, new Date(2026, 10, 1).getTime(), "dates are converted from the input");
  assert.equal(env.log.renders, 1);
  assert.match(env.log.toasts.at(-1)[0], /^เปิดใบสั่งผลิต WO-/);
  assert.equal(JSON.parse(env.storage.get("mnp-rubberflow-v1")).orders.length, before + 1, "persisted in localStorage");
  form.__values = { ...form.__values, targetQty: "" };
  await form.handlers.submit({ preventDefault() {} });
  assert.equal(env.store.data().orders.length, before + 1, "nothing saved");
  assert.deepEqual(env.log.toasts.at(-1), ["กรุณาระบุจำนวนเป้าหมาย", "error"]);
  assert.equal(env.log.renders, 1, "no redraw after a refused action");

  // ปุ่ม action พร้อม confirm และ args
  const button = { ...env.root, dataset: { rfAction: "cleanMold", rfArgs: JSON.stringify({ id: "DIE-DS-01" }), rfConfirm: "ยืนยันว่าได้ทำความสะอาด DIE-DS-01 แล้ว? นับรอบใหม่จากศูนย์" }, textContent: " บันทึกล้างแล้ว ", handlers: {} };
  button.addEventListener = (type, handler) => { button.handlers[type] = handler; };
  env.fakes["[data-rf-action]"] = [button];
  delete env.fakes["form[data-rf-form]"];
  await env.render("p=molds");
  const usage = env.store.data().molds[0].usageSinceClean;
  env.log.confirmAnswer = false;
  await button.handlers.click();
  assert.equal(env.store.data().molds[0].usageSinceClean, usage, "a cancelled dialog runs nothing");
  assert.equal(env.log.renders, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(env.log.confirms.at(-1))), { title: "ยืนยันว่าได้ทำความสะอาด DIE-DS-01 แล้ว?", message: "นับรอบใหม่จากศูนย์", confirmLabel: "บันทึกล้างแล้ว", danger: false });
  env.log.confirmAnswer = true;
  await button.handlers.click();
  assert.equal(env.store.data().molds[0].usageSinceClean, 0);
  assert.equal(env.log.renders, 2);

  // ฟอร์มค้นหาใส่ q= ลง URL ของหน้าเดิมโดยคงแท็บ
  const search = { ...env.root, handlers: {}, __values: { q: "SMC" } };
  search.addEventListener = (type, handler) => { search.handlers[type] = handler; };
  env.fakes["form[data-rf-search]"] = [search];
  await env.render("p=orders&tab=released");
  search.handlers.submit({ preventDefault() {} });
  assert.equal(env.log.hash, "#/rubberflow?p=orders&tab=released&q=SMC");
  const filtered = text(await env.render("p=orders&q=SMC"));
  assert.match(filtered, /Siam Motor Components/);
  assert.doesNotMatch(filtered, /อีสเทิร์นไฮดรอลิก/);
});

test("switching the persona redraws or leaves for the role's home, the scan form opens the scan dialog, and reset rebuilds the demo", async () => {
  const env = load();
  env.store.setUser("U01");
  const select = { ...env.root, handlers: {} };
  select.addEventListener = (type, handler) => { select.handlers[type] = handler; };
  env.fakes["[data-rf-user]"] = [select];
  await env.render("p=audit");
  select.handlers.change({ target: { value: "U05" } });
  assert.equal(env.store.user().role, "mixer");
  assert.equal(env.log.hash, "#/rubberflow", "a mixer cannot see the audit page, so it goes home");
  assert.equal(env.log.renders, 0);
  select.handlers.change({ target: { value: "U01" } });
  assert.equal(env.log.renders, 1, "a persona that may stay on the page just redraws");

  const scan = { ...env.root, handlers: {}, __values: { code: " mx-1 " }, reset() { this.wasReset = true; } };
  scan.addEventListener = (type, handler) => { scan.handlers[type] = handler; };
  env.fakes["[data-rf-scan]"] = [scan];
  await env.render();
  scan.handlers.submit({ preventDefault() {}, currentTarget: scan });
  assert.equal(scan.wasReset, true);
  assert.match(env.log.dialogs.at(-1), /data-rf-dialog="scan"/);
  assert.match(env.log.dialogs.at(-1), /ไม่พบรหัส “mx-1”/);

  const reset = { ...env.root, handlers: {} };
  reset.addEventListener = (type, handler) => { reset.handlers[type] = handler; };
  env.fakes["[data-rf-reset]"] = [reset];
  env.store.run("cleanMold", { id: "DIE-DS-01" });
  await env.render("p=molds");
  env.log.confirmAnswer = false;
  await reset.handlers.click();
  assert.equal(env.store.data().molds[0].usageSinceClean, 0, "a cancelled reset keeps the data");
  assert.equal(env.log.confirms.at(-1).danger, true);
  env.log.confirmAnswer = true;
  await reset.handlers.click();
  assert.ok(env.store.data().molds[0].usageSinceClean > 0);
  assert.deepEqual(env.log.toasts.at(-1), ["รีเซ็ตข้อมูลสาธิตเรียบร้อย", "ok"]);
});

test("pages carry their module hue, and the side menu, page head and callouts use the shared line icon set", async () => {
  const env = load();
  env.store.setUser("U01");
  const html = await env.render("p=mixing");
  const svg = (name) => env.context.MNP_UI_ICONS.icon(name).replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  assert.match(html, /<div class="rf-page" data-module="rf" data-rf-mod="mixing">/);
  assert.match(html, new RegExp(`<header class="rf-pagehead"><div class="rf-pagehead-main"><span class="rf-mod-ico" aria-hidden="true"><span class="rf-ico" aria-hidden="true">${svg("mix")}</span></span><div><h1>`), "the page head shows the module icon before its single h1");
  assert.equal((html.match(/<h1>/g) ?? []).length, 1);
  assert.doesNotMatch(html, /data-rf-design/, "no design switcher any more");
  const sub = env.module.nav[0].subnav("rubberflow");
  assert.match(sub, new RegExp(`class="rf-nav-item" data-rf-mod="orders" [^>]*><span class="rf-nav-ico" aria-hidden="true"><span class="rf-ico" aria-hidden="true">${svg("clipboard")}</span></span><span class="rf-nav-text">ใบสั่งผลิต</span>`));
  assert.doesNotMatch(await env.render("p=extrusion"), /rf-gate|rf-callout is-warn/, "nothing to do is a quiet empty state, not a warning");
  assert.match(env.context.MNP_RUBBERFLOW_UI.callout("warn", "x"), new RegExp(`<div class="rf-callout is-warn" role="note"><span class="rf-callout-ico" aria-hidden="true"><span class="rf-ico" aria-hidden="true">${svg("warning")}</span></span><div class="rf-callout-body">x`));
  assert.match(await env.render(), /<div class="rf-page" data-module="rf" data-rf-mod="dashboard">/);
  env.store.setUser(null);
});

test("RubberFlow and BOM go live: real employees by role, every persona in test mode, test-only tools stay in test mode", async () => {
  // ผู้ใช้เปิดใช้จริง 2026-11-18 (20261130010000): เมนูและหน้าเปิดตาม usesRubberFlow / usesBom · หัวกลุ่ม "โรงงาน" เฉพาะโหมดทดสอบ "การผลิต" เมื่อใช้งานจริง
  const { readFileSync } = await import("node:fs");
  // ตัดบรรทัดที่เป็นคอมเมนต์ทิ้งก่อน: โค้ดที่ถูกคอมเมนต์ออกต้องไม่นับว่ายังป้องกันอยู่
  const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "");
  const app = read("app.js");
  assert.match(app, /\.filter\(\(item\) => !item\.sandboxOnly \|\| isSandboxMode\(\)\)/, "the side menu drops sandboxOnly items outside test mode");
  assert.match(app, /\.filter\(\(item\) => !item\.realOnly \|\| !isSandboxMode\(\)\)/, "and realOnly items inside test mode");
  assert.match(app, /if \(state\.employee\?\.role\?\.code !== "admin" \|\| state\.employee\.labOnly\) return;/, "only an admin can enter test mode");
  for (const [file, gate] of [["modules/module-rubberflow.js", "canOpenRubberFlowPage"], ["modules/module-bom.js", "usesBom"]]) {
    const source = read(file);
    assert.ok(source.includes(`if (!storeApi.${gate}(state.employee)) return renderNotFound();`), `${file} refuses a typed URL from someone the module is not for`);
    // BOM = ฝ่ายวางแผน (โรงงานขั้น 8): ประตูเดียวกัน แล้วในโหมดทดสอบจำกัดเมนูเพิ่มเป็น PP + ผู้จัดการ
    assert.ok(source.includes(`navAllowed: (employee) => storeApi.${gate}(employee)`), `${file} hides its menu from the same people`);
    assert.doesNotMatch(source, /isSandbox\) return renderNotFound/, `${file} no longer refuses every real employee`);
    // ล้างข้อมูลทดสอบ: ปุ่มมีเฉพาะ admin ตัวจริงที่อยู่ในโหมดทดสอบ (state.sandbox.active) ฐานข้อมูลตรวจซ้ำ
    assert.match(source, /const canPurge = \(\) => store\.isRemote\(\) && Boolean\(state\.sandbox\?\.active\);/, `${file} keeps the purge button test-mode only`);
  }
  const env = load();
  assert.deepEqual(JSON.parse(JSON.stringify(env.module.nav.map((item) => [item.sandboxOnly ?? false, item.realOnly ?? false, item.group]))), [[true, false, "โรงงาน"], [false, true, "การผลิต"]],
    "one menu entry per mode: the factory group in test mode, the production group in real use");
  const employee = (dept, role = "staff", extra = {}) => ({ role: { code: role }, department: { code: dept }, ...extra });
  const allowed = (person) => env.module.navAllowed(person);
  // ผู้ใช้สั่ง 2026-11-18: เฉพาะโหมดทดสอบ นอกโหมดทดสอบไม่มีใครเห็น รวม admin (REAL_STAFF_OPEN = false)
  for (const dept of ["PP", "RB", "ST", "QA", "SR", "WH", "GR", "MT"]) assert.equal(allowed(employee(dept)), false, `real ${dept} staff do not see RubberFlow yet`);
  for (const role of ["assistant_factory_manager", "factory_manager", "general_manager", "department_manager"]) assert.equal(allowed(employee("RB", role)), false, `a real ${role} does not see RubberFlow yet`);
  assert.equal(allowed(employee("MT", "admin")), false, "the admin does not see RubberFlow outside test mode");
  // โรงงานขั้น 6: ในโหมดทดสอบเห็นเฉพาะแผนก RB (ทุกตำแหน่ง) แผนก PP และผู้จัดการ · ข้อมูลของ store ที่โมดูลอื่นอ่านใช้ประตู usesRubberFlow ซึ่งเปิดทุกบัญชีทดสอบเหมือนเดิม
  for (const [dept, role, shown] of [["RB", "staff", true], ["RB", "department_manager", true], ["RB", "assistant_department_manager", true], ["PP", "staff", true], ["MT", "admin", true], ["MT", "general_manager", true], ["MT", "factory_manager", true], ["MT", "assistant_factory_manager", true],
    ["ST", "staff", false], ["ST", "department_manager", false], ["SR", "staff", false], ["WH", "department_manager", false], ["QA", "staff", false], ["QA", "department_manager", false], ["GR", "staff", false], ["MT", "staff", false], ["ID", "admin", false], ["ID", "staff", false]]) {
    const person = employee(dept, role, { isSandbox: true });
    assert.equal(allowed(person), shown, `${dept} ${role} in test mode`);
    assert.equal(env.context.MNP_RUBBERFLOW_STORE.usesRubberFlow(person), true, `${dept} ${role}: the data gate is open to every persona, so ST SR WH QA and BOM keep reading the RubberFlow data`);
  }
  assert.equal(allowed(null), false, "nobody signed in");
  const admin = load({ sandbox: false });
  admin.context.state.employee = employee("MT", "admin");
  await admin.render();
  assert.equal(admin.log.notFound, 1, "the admin outside test mode gets not found for a typed URL");
  // พิมพ์ URL เอง: ST / WH / QA / SR (และหัวหน้า) ในโหมดทดสอบได้ not found เหมือนโมดูลแผนกอื่น
  for (const [dept, role] of [["ST", "staff"], ["ST", "department_manager"], ["WH", "staff"], ["QA", "department_manager"], ["SR", "staff"], ["ID", "admin"]]) {
    const other = load();
    other.context.state.employee = employee(dept, role, { isSandbox: true });
    await other.render();
    assert.equal(other.log.notFound, 1, `${dept} ${role} typing #/rubberflow gets not found`);
  }
  for (const [dept, role] of [["RB", "staff"], ["PP", "staff"], ["MT", "factory_manager"]]) {
    const own = load();
    own.context.state.employee = employee(dept, role, { isSandbox: true });
    await own.render();
    assert.equal(own.log.notFound, 0, `${dept} ${role} opens the page`);
  }
  const rbStaff = load({ sandbox: false });
  rbStaff.context.state.employee = employee("RB");
  await rbStaff.render();
  assert.equal(rbStaff.log.notFound, 1, "a real RB staff gets not found for a typed URL until the owner opens it");
});

test("two-stage recipe: the recipe form and the mixing station have six stage inputs, the forms send stages, and no recipe or product name is shown", async () => {
  const env = load();
  env.store.setUser("U01");
  // ฟอร์มสูตร: กลุ่มละส่วนเหมือนสถานีผสม · ขั้น 1 และ 2 บังคับ เตรียมวัตถุดิบ (เวลาอย่างเดียว) และขั้น 3 ไม่บังคับ
  const stageInputs = (html) => {
    const groups = [...html.matchAll(/<fieldset class="rf-mix-part">([\s\S]*?)<\/fieldset>/g)].map((group) => group[1]);
    assert.equal(groups.length, 4, "one group per part");
    assert.ok(groups[0].startsWith("<legend>เตรียมวัตถุดิบ<span> (ไม่บังคับ)</span></legend>"));
    assert.match(groups[0], /เวลาเตรียม \(นาที\)[\s\S]*name="mixMin0"/);
    assert.doesNotMatch(groups[0], /mixerTemp|dumpTemp| required/);
    for (const stage of [1, 2, 3]) {
      assert.ok(groups[stage].startsWith(`<legend>ผสมขั้น ${stage}${stage === 3 ? "<span> (ไม่บังคับ)</span>" : ""}</legend>`), `legend ${stage}`);
      for (const key of ["mixerTemp", "dumpTemp", "mixMin"]) assert.match(groups[stage], new RegExp(`name="${key}${stage}"`), `${key}${stage}`);
      for (const label of ["อุณหภูมิเครื่องผสม (°C)", "อุณหภูมิปล่อยยาง (°C)", "เวลาผสม (นาที)"]) assert.ok(groups[stage].includes(label), label);
      assert.match(groups[stage], new RegExp(`ตากหลังขั้นนี้[\\s\\S]*name="restHours${stage}"`), "the rest of each step sits with the step");
      assert.equal((groups[stage].match(/ required/g) ?? []).length, stage === 3 ? 0 : 4, `required fields of part ${stage}`);
    }
    assert.doesNotMatch(html, /name="mixSec"|name="name"|name="productName"|เวลาผสม \(s\)/);
  };
  // dialog สร้างสูตร: ช่องของสองขั้น + เลือกขั้นต่อบรรทัดวัตถุดิบ ไม่มีชื่อสูตร/ชื่อสินค้า
  // (ฟอร์มสูตรเดิมแบบ PHR ของ RC-EPDM-DS01 ยังมีครบทุกช่อง · ฟอร์มสูตรแบบน้ำหนักมีแค่รหัสสูตรกับวัตถุดิบ ทดสอบแยก)
  const built = env.context.MNP_RUBBERFLOW_DIALOGS.recipeEdit(env.ctx(), { id: "RC-EPDM-DS01" });
  stageInputs(built.html);
  assert.match(built.html, /name="stage\[\]"/, "each material line has a stage select");
  assert.match(built.html, /name="productCode"/);
  // สถานีผสม: กรอกทีละขั้น ช่องของขั้นที่ถึงคิวเท่านั้น
  const mixing = await env.render("p=mixing");
  assert.deepEqual([...new Set([...mixing.matchAll(/data-k="([^"]+)"/g)].map((match) => match[1]))].filter((key) => key !== "machine"), ["mixerTemp", "dumpTemp", "mixMin"], "step 1 asks for its three values, no weight yet");
  for (const label of ["อุณหภูมิเครื่องผสม", "อุณหภูมิปล่อยยาง", "เวลาผสม"]) assert.ok(mixing.includes(`<th scope="col">${label} `), label);
  assert.doesNotMatch(mixing, /name="mixSec"|name="name"|name="productName"|เวลาผสม \(s\)/);
  assert.match(mixing, /ขั้น 1: ปล่อยยาง [\d.]+°C · [\d.]+ นาที/);
  assert.doesNotMatch(mixing, /undefined|NaN/);
  // หน้าสูตร/ใบสั่งผลิต: รหัสสูตร (+ รหัสสินค้า) ไม่มีชื่อ
  const recipes = text(await env.render("p=recipes&sel=RC-EPDM-DS01"));
  assert.match(recipes, /RC-EPDM-DS01 · DS-1825/);
  assert.match(recipes, /ขั้น 1[\s\S]*ขั้น 2/);
  assert.doesNotMatch(recipes, /ซีลยางประตูรถยนต์|EPDM ซีลประตูรถยนต์/);
  const orders = text(await env.render("p=orders"));
  assert.match(orders, /RC-EPDM-DS01 · DS-1825/);
  assert.doesNotMatch(orders, /ซีลยางประตูรถยนต์/);

  // ฟอร์มสูตรส่ง stages และขั้นของบรรทัดผ่าน TRANSFORMS
  const form = { ...env.root, dataset: { rfForm: "createRecipe", rfSuccess: "ok" }, handlers: {}, __values: {
    id: "RC-FORM-01", productCode: "", uom: "m", batchKg: "50", yieldPerKg: "6", restHours: "4", dumpTol: "5",
    mixerTemp1: "80", dumpTemp1: "110", mixMin1: "3", mixerTemp2: "90", dumpTemp2: "130", mixMin2: "2",
    "materialCode[]": ["ZNO", "S-80"], "phr[]": ["5", "2"], "stage[]": ["1", "2"],
  } };
  form.addEventListener = (type, handler) => { form.handlers[type] = handler; };
  env.fakes["form[data-rf-form]"] = [form];
  await env.render("p=recipes");
  await form.handlers.submit({ preventDefault() {} });
  const made = env.store.data().recipes.find((row) => row.id === "RC-FORM-01");
  assert.deepEqual(JSON.parse(JSON.stringify(made.stages)), [{ stage: 1, mixerTemp: 80, dumpTemp: 110, mixMin: 3 }, { stage: 2, mixerTemp: 90, dumpTemp: 130, mixMin: 2 }]);
  assert.deepEqual(JSON.parse(JSON.stringify(made.items)), [{ materialCode: "ZNO", phr: 5, stage: 1 }, { materialCode: "S-80", phr: 2, stage: 2 }]);
  assert.equal(made.productCode, "");

  // ฟอร์มผสมส่งหกค่า: ขั้น 2 หลุดช่วง → QC Hold
  const req = env.store.data().requisitions.find((row) => row.status === "issued");
  const recipe = env.store.data().recipes.find((row) => row.id === req.recipeId);
  const mixForm = { ...env.root, dataset: { rfForm: "recordMixing", rfSuccess: "บันทึก {result} แล้ว" }, handlers: {}, __values: {
    reqId: req.id, batchNo: "1", machine: "BM-02 Banbury 110L", shift: "D", outputKg: "10", scrapKg: "", scrapReason: "",
    mixerTemp1: "80", dumpTemp1: String(recipe.stages[0].dumpTemp), mixMin1: "3",
    mixerTemp2: "90", dumpTemp2: String(recipe.stages[1].dumpTemp + recipe.dumpTol + 2), mixMin2: "2",
  } };
  mixForm.addEventListener = (type, handler) => { mixForm.handlers[type] = handler; };
  env.fakes["form[data-rf-form]"] = [mixForm];
  await env.render("p=mixing");
  await mixForm.handlers.submit({ preventDefault() {} });
  const lot = env.store.data().lots.find((row) => row.stage === "mixing" && row.sources[0].id === req.id);
  assert.equal(lot.qc, "hold");
  assert.match(lot.holdReasons.join(" "), /Dump temp ขั้น 2/);
  assert.doesNotMatch(lot.holdReasons.join(" "), /ขั้น 1/);
  assert.equal(lot.params.stages.length, 2);
});

test("molds can be added and edited from the page (escaped, validated by the action), NCRs offer the corrective / preventive form while open, and the audit page names every action", async () => {
  const env = load();
  env.store.setUser("U01");
  let html = await env.render("p=molds");
  assert.match(html, /data-rf-open="moldEdit"/, "the page offers the add button");
  assert.match(html, /aria-label="แก้ไข DIE-DS-01"/, "and one edit button per mold");
  const dialogs = env.context.MNP_RUBBERFLOW_DIALOGS;
  const add = dialogs.moldEdit(env.ctx());
  assert.match(add.html, /data-rf-form="saveMold"[\s\S]*name="id"[\s\S]*name="name"[\s\S]*name="kind"[\s\S]*name="unit"[\s\S]*name="perCycle"[\s\S]*name="cleanEvery"[\s\S]*name="pmLimit"/);
  assert.doesNotMatch(add.html, /name="usageSinceClean"|name="totalUsage"/, "usage is counted from production, never typed");
  const edit = dialogs.moldEdit(env.ctx(), { id: "DIE-DS-01" });
  assert.match(edit.html, /name="id" value="DIE-DS-01" readonly/);
  assert.match(edit.html, /แก้ไข DIE-DS-01/);
  // the action behind the form (demo mode has no right check; the XSS name is escaped on the page)
  const saved = env.store.run("saveMold", { id: "DIE-X", name: XSS, kind: "die", unit: "m", perCycle: "1", cleanEvery: "100", pmLimit: "1000" });
  assert.equal(saved.ok, true, saved.error?.message);
  html = await env.render("p=molds");
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(env.store.run("saveMold", { id: "DIE-X", name: "x", kind: "nope", unit: "m", perCycle: 1, cleanEvery: 1, pmLimit: 1 }).error.message, /ชนิด/);

  // an open NCR carries the fill form (the close form stays with the QC decision); a closed one is read-only text
  const lot = env.store.data().lots[0];
  const ncr = env.store.run("createNcr", { title: "ผิวหยาบ", lotId: lot.id, stage: lot.stage, whys: ["ก"], containment: "ข" }).result;
  // RB answers on its own page (p=ncr: open NCRs only, no close form) · QA's list in #/qa draws the same card with the close form (shared view)
  html = await env.render("p=ncr");
  assert.match(html, /data-rf-form="updateNcr"[^>]*>[\s\S]*name="corrective"[\s\S]*name="preventive"/);
  assert.doesNotMatch(html, /data-rf-form="closeNcr"/, "the close form stays with QA");
  assert.match(env.context.MNP_RUBBERFLOW_VIEWS.quality.ncrList(env.ctx(), { canClose: true }), /data-rf-form="closeNcr"/);
  assert.equal(env.store.run("updateNcr", { id: ncr, corrective: "ล้างแม่พิมพ์", preventive: "เพิ่มรอบล้าง" }).ok, true);
  assert.equal(env.store.run("closeNcr", { id: ncr, verification: "ok" }).ok, true);
  html = await env.render("p=ncr");
  assert.doesNotMatch(html, new RegExp(ncr), "a closed NCR leaves the RB answer page: only open NCRs are asked");
  html = env.context.MNP_RUBBERFLOW_VIEWS.quality.ncrList(env.ctx(), { canClose: true });
  assert.doesNotMatch(html.split("<section").find((part) => part.includes(ncr)) ?? "", /data-rf-form="updateNcr"/, "a closed NCR has no form");
  assert.match(html, /ล้างแม่พิมพ์/);
  assert.match(env.store.run("updateNcr", { id: ncr, corrective: "x" }).error.message, /ปิดแล้ว/);
  assert.match(env.store.run("updateNcr", { id: "NCR-NOPE", corrective: "x" }).error.message, /ไม่พบ/);

  // the audit page of the database mode has a Thai label for every action the database whitelists
  const source = fs.readFileSync("modules/rubberflow-pages-plan.js", "utf8");
  for (const action of ["receiveMaterial", "setMaterialLotStatus", "createRequisition", "weighLine", "issueRequisition", "recordMixing", "endRest", "recordExtrusion", "recordCuring", "recordFinishing", "createTransfer", "receiveTransfer", "shipBoxes", "addQcRecord", "createNcr", "updateNcr", "closeNcr", "cleanMold", "saveMold"]) {
    assert.match(source, new RegExp(`\\b${action}: "`), action);
  }
  assert.match(source, /molds: "แม่พิมพ์"/);
});

test("the closing dialog of a work order asks for a produced quantity in the demo only; the database counts it from the finishing lots", async () => {
  const env = load();
  env.store.setUser("U01");
  const order = env.store.data().orders.find((row) => row.status === "in_progress");
  const demo = env.context.MNP_RUBBERFLOW_DIALOGS.closeOrder(env.ctx("p=orders"), { id: order.id });
  assert.match(demo.html, /name="producedQty"/);
  // a store that says it is on the database (stub of the three methods the dialog reads)
  const remoteCtx = { ...env.ctx("p=orders"), store: { isRemote: () => true } };
  const remote = env.context.MNP_RUBBERFLOW_DIALOGS.closeOrder(remoteCtx, { id: order.id });
  assert.doesNotMatch(remote.html, /name="producedQty"/);
  assert.match(remote.html, /data-rf-form="setOrderStatus"/);
});

test("purchasing screens: the check opens one dialog (escaped, safety stock and order quantity editable), the form creates the order, the warehouse tab lists it and the receive dialog closes a line", async () => {
  const env = load();
  env.store.setUser("U03");
  const DAY = 86400000;
  const now = Date.now();
  const { MNP_RUBBERFLOW: module, MNP_RUBBERFLOW_DIALOGS: dialogs } = env.context;
  const big = env.store.run("createOrder", { recipeId: "RC-EPDM-DS01", customer: "ลูกค้า", targetQty: 600000, startDate: now, dueDate: now + DAY });
  assert.equal(big.ok, true, big.error?.message);

  // auto check with a shortage opens the dialog; the PI number is escaped
  const opened = await module.checkMaterials({ woIds: [big.result], sourcePi: XSS, skippedJobs: 2, auto: true });
  assert.equal(opened.opened, true);
  const html = env.log.dialogs.at(-1);
  assert.match(html, /data-rf-dialog="purchase"/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /data-rf-form="createPurchaseOrder"/);
  assert.match(html, /ไม่ได้นับ 2 งานที่ยังไม่มี WO หรือไม่มีสูตร/);
  for (const name of ["materialCode[]", "needKg[]", "availableKg[]", "shortageKg[]", "safetyKg[]", "qtyKg[]"]) assert.ok(html.includes(`name="${name}"`), name);
  for (const code of ["EPDM-55", "CB-N550", "ZNO"]) assert.ok(html.includes(`>${code}<`) || html.includes(`value="${code}"`), code);
  assert.match(html, /สต็อกขั้นต่ำ \(kg\)/);
  assert.match(html, />สั่งซื้อ<\/button>/);
  assert.doesNotMatch(html, /undefined|NaN/);
  assert.equal(env.log.toasts.length, 0, "no toast when the dialog opens");

  // the dialog factory used directly: nothing to check shows the empty note and no order button
  const empty = dialogs.purchase(env.ctx(), { woIds: ["WO-NONE"] });
  assert.match(empty.html, /ไม่มีวัตถุดิบให้ตรวจ/);
  assert.doesNotMatch(empty.html, /form="rf-purchase"/);
  // rows from a requisition shortage: the safety stock comes from the material, the default order is shortage + safety
  env.store.run("saveMaterial", { code: "ZNO", name: "ซิงค์ออกไซด์", safetyKg: "4" });
  const fromRequisition = dialogs.purchase(env.ctx(), { rows: [{ materialCode: "ZNO", needKg: 10, availableKg: 6, shortageKg: 4 }], note: "ขาดจากใบเบิก" });
  assert.match(fromRequisition.html, /name="safetyKg\[\]"[^>]*value="4"/);
  assert.match(fromRequisition.html, /name="qtyKg\[\]"[^>]*value="8"/);
  assert.match(fromRequisition.html, /ขาดจากใบเบิก/);
  assert.match(fromRequisition.html, /<td class="right muted">-<\/td>/, "a part the requisition shortage does not know is shown as a dash");
  // the stock status is separate columns (need, on hand, reserved, on order) + shortage; the signed "available" is not a column any more
  // opened from a PI the columns are named like step 2 of the order page (มีในคลัง · สั่งแล้วรอรับ · รวมทุกใบขาด); without a PI the shortage is plain "ขาด"
  for (const label of ["ต้องใช้ (kg)", "มีในคลัง (kg)", "จองแล้ว (kg)", "สั่งแล้วรอรับ (kg)", "รวมทุกใบขาด (kg)"]) assert.ok(html.includes(`>${label}</th>`), label);
  assert.doesNotMatch(html, /คงเหลือในคลัง|สั่งค้างรับ|>ขาด \(kg\)/);
  assert.ok(fromRequisition.html.includes(">ขาด (kg)</th>") && !fromRequisition.html.includes("รวมทุกใบขาด"), "no PI: the shortage column keeps its plain name");
  assert.doesNotMatch(html, /พร้อมใช้ \(kg\)/);
  // "จองแล้ว" says it includes earlier drafts only when opened from a draft order (draftOrders given); a released PI or a requisition counts no drafts
  assert.ok(!html.includes("ใบร่างที่คำนวณวัตถุดิบก่อนใบนี้") && !fromRequisition.html.includes("ใบร่างที่คำนวณวัตถุดิบก่อนใบนี้"), "not from a draft: no draft note on the reserved column");
  const fromDraft = dialogs.purchase(env.ctx(), { rows: [{ materialCode: "ZNO", needKg: 10, availableKg: 6, shortageKg: 4 }], sourcePi: "DEMO-1", draftOrders: [{ id: "DEMO-1" }] });
  assert.match(fromDraft.html, /<th class="right" title="[^"]*\+ ใบร่างที่คำนวณวัตถุดิบก่อนใบนี้">จองแล้ว \(kg\)<\/th>/, "opened from a draft order, the reserved column says it includes earlier drafts");
  // reserved by old open requisitions and by other open WOs is one column with the split in a tooltip; the signed balance (on hand − reserved + on order) stays stored for the order line
  const crowded = dialogs.purchase(env.ctx(), { rows: [{ materialCode: "ZNO", needKg: 225.598, onHandKg: 100, reservedKg: 260.787, requisitionKg: 5, otherNeedKg: 255.787, onOrderKg: 0, availableKg: -160.787, shortageKg: 386.385 }] });
  assert.ok(crowded.html.includes('<td class="right rf-mono">100.000</td>'), "on hand");
  assert.match(crowded.html, /<td class="right rf-mono" title="ใบเบิกเก่าที่ค้างจ่าย 5\.000 \+ WO อื่นที่ยังไม่ได้เบิก 255\.787">260\.787<\/td>/);
  assert.ok(crowded.html.includes('name="availableKg[]" value="-160.787"'), "signed value stored");
  assert.ok(!crowded.html.includes(">-160.787</td>"), "and not shown as a column");

  // submitting the form: lines, the safety stock to the material, the PI number from the form args
  const form = { ...env.root, dataset: { rfForm: "createPurchaseOrder", rfSuccess: "สั่งซื้อ {result} แล้ว", rfArgs: JSON.stringify({ sourcePi: "PI-9", sourceRequisition: "", note: "" }) }, handlers: {}, __values: {
    "materialCode[]": ["EPDM-55", "ZNO"], "needKg[]": ["50", "10"], "availableKg[]": ["10", "6"], "shortageKg[]": ["40", "4"], "safetyKg[]": ["20", "4"], "qtyKg[]": ["60", "0"],
  } };
  form.addEventListener = (type, handler) => { form.handlers[type] = handler; };
  env.fakes["form[data-rf-form]"] = [form];
  await env.render("p=warehouse&tab=po");
  await form.handlers.submit({ preventDefault() {} });
  assert.deepEqual(env.log.toasts.filter(([, kind]) => kind === "error"), []);
  const [po] = env.store.data().purchaseOrders;
  assert.match(po.id, /^PO-\d{8}-01$/);
  assert.equal(JSON.stringify(po.lines.map((line) => [line.materialCode, line.qtyKg, line.safetyKg, line.shortageKg])), JSON.stringify([["EPDM-55", 60, 20, 40]]), "the zero quantity is not ordered");
  assert.equal(po.sourcePi, "PI-9");
  assert.equal(env.store.data().materials.find((row) => row.code === "EPDM-55").safetyKg, 20, "the safety stock goes to the material");
  assert.match(env.log.toasts.at(-1)[0], /^สั่งซื้อ PO-\d{8}-01 แล้ว$/);
  delete env.fakes["form[data-rf-form]"];

  // the warehouse tab: the open order first with its receive button and cancel button, the tab counts open orders
  let page = poPage(env);
  assert.equal((page.match(/rf-badge is-warn">รอรับเข้า</g) ?? []).length, 2, "the new order and the demo order that is still waiting");
  assert.ok(page.includes(po.id));
  assert.match(page, /data-rf-open="receivePurchase"/);
  assert.match(page, /data-rf-action="cancelPurchaseOrder"/);
  assert.match(page, /data-rf-open="receivePurchase"[^>]*>รับเข้าคลังวัตถุดิบ \(ST\)</, "the line receive button names the store");
  assert.doesNotMatch(page, /undefined|NaN/);
  // the buttons follow the rights of the account (the database decides for real)
  const wh = poPage(env, "", { ...env.ctx(), can: (right) => right !== "receiveMaterial" && right !== "cancelPurchase" });
  assert.doesNotMatch(wh, /data-rf-open="receivePurchase"|cancelPurchaseOrder/);
  assert.ok(wh.includes(po.id), "read-only accounts still see the order");
  // the chemical check button (the variant without a shortage too) is cut at render time for accounts that cannot order, not removed afterwards by applyRights
  assert.match(page, /data-rf-open="purchase"[^>]*>(สั่งซื้อเคมีที่ขาด \d+ รายการ|ตรวจเคมีของใบสั่งผลิตที่เปิดอยู่)</, "an account that can order sees one of the two variants");
  const noOrder = poPage(env, "", { ...env.ctx(), can: (right) => right !== "purchase" });
  assert.doesNotMatch(await env.render("p=warehouse&tab=po"), /data-rf-open="receivePurchase"|cancelPurchaseOrder/, "the RubberFlow purchase-order tab is one link to the ST module");
  assert.doesNotMatch(noOrder, /data-rf-open="purchase"|ตรวจเคมีของใบสั่งผลิตที่เปิดอยู่|สั่งซื้อเคมีที่ขาด/);
  assert.ok(noOrder.includes(po.id), "the orders stay visible");
  // the materials tab and the material form carry the new fields
  page = await env.render("p=warehouse&tab=materials");
  assert.match(page, /สต็อกขั้นต่ำ \(kg\)/);
  assert.match(page, /อายุการเก็บ \(วัน\)/);
  const material = dialogs.materialEdit(env.ctx(), { code: "EPDM-55" }).html;
  assert.match(material, /name="safetyKg"[^>]*value="20"/);
  assert.match(material, /name="shelfLifeDays"[^>]*value="180"/);

  // the receive dialog: ordered quantity, expiry = today + shelf life
  env.store.run("saveMaterial", { code: "EPDM-55", name: "ยาง EPDM", shelfLifeDays: "90" });
  const receive = dialogs.receivePurchase(env.ctx(), { id: po.id, materialCode: "EPDM-55" });
  assert.match(receive.html, /data-rf-form="receivePurchaseLine"/);
  assert.match(receive.html, /name="qtyKg"[^>]*value="60"/);
  assert.match(receive.html, new RegExp(`name="expiry"[^>]*value="${env.context.MNP_RUBBERFLOW_RULES.toInputDate(now + 90 * DAY)}"`));
  assert.ok(receive.html.includes('title="ตั้งต้น = วันนี้ + อายุการเก็บ 90 วัน"'),"the starting point of the expiry is a tooltip");
  // each fact once: the order number is the title only (no row, no placeholder), the ordered quantity is the field's value, no permanent hint text
  assert.ok(receive.html.includes(`ตรวจสอบรับเข้า · ${po.id}`), "the title carries the order number");
  assert.ok(!receive.html.includes(`>${po.id}<`), "no visible row repeats the order number");
  assert.doesNotMatch(receive.html, /สั่งไว้|rf-hint|placeholder|>ใบสั่งซื้อ</);
  assert.match(receive.html, /name="supplier"[^>]*title="เว้นว่าง = ใช้เลขใบสั่งซื้อ"/);
  assert.equal(dialogs.receivePurchase(env.ctx(), { id: po.id, materialCode: "ZNO" }), null, "a material that is not on the order");
  assert.equal(dialogs.receivePurchase(env.ctx(), { id: "PO-NOPE", materialCode: "ZNO" }), null);
  // รับเกินยอดค้างรับ (N9 · ผู้ใช้ตัดสิน 2026-11-18): คำเตือนพร้อมช่องติ๊กซ่อนอยู่จนกว่าจะกรอกเกิน ปุ่มรับเข้ากดได้เมื่อติ๊กแล้ว
  assert.match(receive.html, /class="rf-callout is-warn bom-compound-change" role="note" data-rf-over hidden>[\s\S]*name="overConfirm" value="1" data-rf-over-confirm/);
  const overNode = () => ({ value: "", hidden: false, checked: false, disabled: false, textContent: "", handlers: {}, addEventListener(type, handler) { this.handlers[type] = handler; } });
  const overNodes = { '[name="qtyKg"]': overNode(), "[data-rf-over]": overNode(), "[data-rf-over-confirm]": overNode(), "[data-rf-over-text]": overNode(), 'button[type="submit"][form="rf-receive-po"]': overNode() };
  overNodes['[name="qtyKg"]'].value = "60";
  receive.bind({ querySelector: (selector) => overNodes[selector] ?? null });
  assert.deepEqual([overNodes["[data-rf-over]"].hidden, overNodes['button[type="submit"][form="rf-receive-po"]'].disabled], [true, false], "the ordered quantity needs no tick");
  overNodes['[name="qtyKg"]'].value = "65";
  overNodes['[name="qtyKg"]'].handlers.input();
  assert.deepEqual([overNodes["[data-rf-over]"].hidden, overNodes['button[type="submit"][form="rf-receive-po"]'].disabled], [false, true], "5 kg over: the warning shows and the button waits for the tick");
  assert.equal(overNodes["[data-rf-over-text]"].textContent, "ยืนยันรับเกินยอดที่ค้างรับ 5.00 kg");
  overNodes["[data-rf-over-confirm]"].checked = true;
  overNodes["[data-rf-over-confirm]"].handlers.change();
  assert.equal(overNodes['button[type="submit"][form="rf-receive-po"]'].disabled, false, "ticked: the receipt can be sent");
  const receiveForm = { ...env.root, dataset: { rfForm: "receivePurchaseLine", rfSuccess: "รับเข้าล็อต {result} แล้ว", rfArgs: JSON.stringify({ id: po.id, materialCode: "EPDM-55" }) }, handlers: {}, __values: { qtyKg: "58", expiry: "2027-06-30", supplier: "" } };
  receiveForm.addEventListener = (type, handler) => { receiveForm.handlers[type] = handler; };
  env.fakes["form[data-rf-form]"] = [receiveForm];
  await env.render("p=warehouse&tab=po");
  await receiveForm.handlers.submit({ preventDefault() {} });
  const lot = env.store.data().materialLots.find((row) => row.supplier === po.id);
  assert.deepEqual([lot.materialCode, lot.qtyKg, lot.expiry], ["EPDM-55", 58, new Date(2027, 5, 30).getTime()]);
  assert.match(env.log.toasts.at(-1)[0], /^รับเข้าล็อต RM-EPDM-55-\d{8}-\d\d แล้ว$/);
  delete env.fakes["form[data-rf-form]"];
  // รับไม่ครบ (58 จาก 60 · 20261128020000): ใบยังรอรับ ส่วนที่เหลือค้างรับ รับเพิ่มได้ (ตั้งต้น = ยอดค้าง) หรือปิดยอดที่เหลือพร้อมเหตุผล
  assert.equal(env.store.data().purchaseOrders[0].status, "ordered", "the 2 kg not delivered stay on order");
  page = text(poPage(env, po.id));
  assert.match(page, /58\.00 kg\s*ค้างรับ 2\.00/);
  assert.ok(page.includes(lot.lotNo));
  const again = dialogs.receivePurchase(env.ctx(), { id: po.id, materialCode: "EPDM-55" }).html;
  assert.match(again, /name="qtyKg"[^>]*value="2"/, "the second receipt starts at what is still due");
  assert.match(again, /รับแล้ว[\s\S]*58\.00 จาก 60\.00 kg/);
  const closeDialog = dialogs.closePurchase(env.ctx(), { id: po.id, materialCode: "EPDM-55" }).html;
  assert.match(closeDialog, /data-rf-form="closePurchaseLine"/);
  assert.match(closeDialog, /name="reason"[^>]*required[^>]*minlength="3" maxlength="300"/);
  assert.match(closeDialog, /เหตุผล <span class="field-required">\(จำเป็น\)<\/span>/);
  assert.doesNotMatch(closeDialog, /undefined|NaN/);
  assert.equal(env.store.run("closePurchaseLine", { id: po.id, materialCode: "EPDM-55", reason: "ผู้ขายแจ้งว่าไม่มีของส่งเพิ่ม" }).ok, true);
  assert.equal(env.store.data().purchaseOrders[0].status, "received");
  assert.equal(dialogs.closePurchase(env.ctx(), { id: po.id, materialCode: "EPDM-55" }), null, "a closed line has no close dialog");
  page = text(poPage(env, po.id));
  assert.match(page, /รับครบแล้ว/);
  assert.ok(page.includes(lot.lotNo));
  assert.match(page, /ปิดยอดที่เหลือ 2\.00 kg: ผู้ขายแจ้งว่าไม่มีของส่งเพิ่ม/);
  assert.doesNotMatch(page, /รอรับ|ค้างรับ/, "no open line is left");

  // enough stock: only a short note, no dialog
  for (const row of env.store.data().materials) env.store.run("receiveMaterial", { materialCode: row.code, qtyKg: 1e7, expiry: now + 365 * DAY });
  const small = env.store.run("createOrder", { recipeId: "RC-EPDM-DS01", customer: "ลูกค้า", targetQty: 6, startDate: now, dueDate: now + DAY });
  const dialogsBefore = env.log.dialogs.length;
  const quiet = await module.checkMaterials({ woIds: [small.result], sourcePi: "PI-OK", auto: true });
  assert.equal(quiet.opened, false);
  assert.equal(env.log.dialogs.length, dialogsBefore, "no dialog when nothing is short");
  assert.equal(env.log.toasts.at(-1)[0], "เคมีพอสำหรับ WO ที่เปิด");
  // the button of the PI page opens it anyway
  const manual = await module.checkMaterials({ woIds: [small.result], sourcePi: "PI-OK", auto: false });
  assert.equal(manual.opened, true);
  assert.match(env.log.dialogs.at(-1), /สั่งซื้อวัตถุดิบ · PI-OK/);
});

test("the material check refuses accounts that may not order, and says nothing when no WO can be counted", async () => {
  const env = load();
  const { MNP_RUBBERFLOW: module } = env.context;
  assert.equal((await module.checkMaterials({ woIds: ["WO-1"], auto: true })).reason, "rights", "no persona chosen");
  env.store.setUser("U03");
  const before = env.log.toasts.length;
  const none = await module.checkMaterials({ woIds: ["WO-NONE"], sourcePi: "PI-0", auto: true });
  assert.equal(none.opened, false);
  assert.equal(env.log.toasts.length, before, "nothing countable: no 'enough' claim");
});

test("purchasing with purchased parts: the dialog adds a part table after the chemicals (unit shown, same form), a part order line is listed with its unit and received by quantity only", async () => {
  const env = load();
  env.store.setUser("U03");
  const { MNP_RUBBERFLOW_DIALOGS: dialogs } = env.context;
  const parts = { rows: [
    { itemCode: "P-BOX-01", name: "กล่องนอก <b>", uom: "box", needQty: 7, onHandQty: 5, reservedQty: 0, onOrderQty: 0, shortage: 2, safetyQty: 10, orderQty: 12 },
    { itemCode: "P-STK-01", name: "สติ๊กเกอร์", uom: "pcs", needQty: 120, onHandQty: 400, reservedQty: 0, onOrderQty: 0, shortage: 0, safetyQty: 0, orderQty: 0 },
  ], anyShort: true };
  const ctx = { ...env.ctx("p=orders"), bomPartNeeds: (pi) => (pi === "PI-9" ? parts : null) };
  const dialog = dialogs.purchase(ctx, { woIds: [], sourcePi: "PI-9" }).html;
  assert.match(dialog, /สั่งซื้อวัตถุดิบและของซื้อ · PI-9/);
  assert.doesNotMatch(dialog, /ไม่มีวัตถุดิบให้ตรวจ/, "parts alone are enough to order");
  assert.match(dialog, /ของซื้อ \(ตามหน่วยของชิ้น\)/);
  assert.match(dialog, /กล่องนอก &lt;b&gt; · box/, "the name is escaped and the unit is next to it (the code when the BOM rules are not loaded)");
  assert.ok(dialog.includes('name="source[]" value="bom"') && dialog.includes('name="uom[]" value="box"'), "part rows post their source and unit");
  assert.ok(dialog.includes('name="availableKg[]" value="5"'), "the stored availability of a part is on hand - reserved + on order");
  assert.match(dialog, /name="qtyKg\[\]"[^>]*value="12"/, "the default quantity is the shortage plus the safety stock");
  assert.doesNotMatch(dialog, /undefined|NaN/);
  assert.equal((dialog.match(/data-rf-po-row/g) ?? []).length, 2, "both parts are rows of the one form");
  const plannerDialog = dialogs.purchase({ ...ctx, user: { ...ctx.user, planner: true } }, { woIds: [], sourcePi: "PI-9" }).html;
  assert.doesNotMatch(plannerDialog, /name="safetyKg\[\]"[^>]*readonly/, "a planner edits the safety stock of a part");
  assert.ok(dialog.includes('name="storedSafetyKg[]" value="10"'), "the stored value travels with the row");
  // สมาชิก RB: สต็อกขั้นต่ำของซื้อแก้ไม่ได้ (ช่องอ่านอย่างเดียว) · ของเคมียังแก้ได้
  assert.equal((dialog.match(/name="safetyKg\[\]"[^>]*readonly/g) ?? []).length, 2, "both part rows are read-only for an RB member (the test account is not a planner)");
  // ไม่มีข้อมูลของซื้อ (BOM ไม่ได้โหลด) หรือเปิดจากใบเบิก: ไม่มีตารางของซื้อ
  assert.doesNotMatch(dialogs.purchase(ctx, { woIds: [], sourcePi: "PI-OTHER" }).html, /ของซื้อ \(ตามหน่วยของชิ้น\)/);
  assert.doesNotMatch(dialogs.purchase(ctx, { rows: [{ materialCode: "ZNO", needKg: 1, availableKg: 0, shortageKg: 1 }], sourcePi: "PI-9" }).html, /ของซื้อ \(ตามหน่วยของชิ้น\)/);

  // the form posts chemicals and parts together
  const posted = env.store.run("createPurchaseOrder", {
    lines: [{ materialCode: "ZNO", needKg: 10, availableKg: 6, shortageKg: 4, qtyKg: 5 }, { materialCode: "P-BOX-01", source: "bom", uom: "box", needKg: 7, availableKg: 5, shortageKg: 2, safetyKg: 10, qtyKg: 12 }],
    safety: { ZNO: 4, "P-BOX-01": 10 }, sourcePi: "PI-9",
  });
  assert.equal(posted.ok, true, posted.error?.message);

  // the order list shows the unit and no lot line for the part, the receive dialog asks the quantity only
  const po = env.store.data().purchaseOrders[0];
  const list = text(poPage(env));
  assert.match(list, /P-BOX-01[^]*12\.00 box/);
  assert.match(list, /ZNO[^]*5\.00 kg/);
  const receive = dialogs.receivePurchase(env.ctx("p=warehouse&tab=po"), { id: po.id, materialCode: "P-BOX-01" }).html;
  assert.match(receive, /ปริมาณที่รับจริง \(box\)/);
  assert.doesNotMatch(receive, /name="expiry"|name="supplier"/, "no expiry or supplier for a part");
  assert.match(receive, /data-rf-success="รับเข้า \{result\} แล้ว"/);
  const chem = dialogs.receivePurchase(env.ctx("p=warehouse&tab=po"), { id: po.id, materialCode: "ZNO" }).html;
  assert.match(chem, /name="expiry"/, "a chemical line still asks the expiry");
  const received = env.store.run("receivePurchaseLine", { id: po.id, materialCode: "P-BOX-01", qtyKg: 11 });
  assert.equal(received.ok, true, received.error?.message);
  assert.match(text(poPage(env)), /11\.00 box/);
  // รับไม่ครบ (11 จาก 12): ยังรับเพิ่มได้ ตั้งต้น = ยอดที่ค้าง · ปิดยอดที่เหลือแล้วไม่มีหน้าต่างรับอีก
  assert.match(dialogs.receivePurchase(env.ctx("p=warehouse&tab=po"), { id: po.id, materialCode: "P-BOX-01" }).html, /name="qtyKg"[^>]*value="1"/);
  assert.equal(env.store.run("closePurchaseLine", { id: po.id, materialCode: "P-BOX-01", reason: "ผู้ขายส่งไม่ครบ" }).ok, true);
  assert.equal(dialogs.receivePurchase(env.ctx("p=warehouse&tab=po"), { id: po.id, materialCode: "P-BOX-01" }), null, "a closed line has no receive dialog");
});

test("purchase dialog: rows to order come first and together, chemicals and parts in one table, the rest keep their order; the posted fields follow the row order", async () => {
  const env = load();
  env.store.setUser("U03");
  const { MNP_RUBBERFLOW_DIALOGS: dialogs } = env.context;
  const part = (itemCode, orderQty, shortage = orderQty) => ({ itemCode, name: `ชื่อ ${itemCode}`, uom: "pcs", needQty: 5, onHandQty: 1, reservedQty: 0, onOrderQty: 0, shortage, safetyQty: 0, orderQty });
  const parts = { rows: [part("P-A", 0), part("P-B", 3), part("P-C", 0), part("P-D", 2)], anyShort: true };
  const ctx = { ...env.ctx("p=orders"), bomPartNeeds: () => parts };
  const codesOf = (html) => [...html.matchAll(/name="materialCode\[\]" value="([^"]+)"/g)].map((match) => match[1]);
  const needOf = (html) => [...html.matchAll(/<tr data-rf-po-row data-short="[^"]*"( class="rf-po-need")?>/g)].map((match) => Boolean(match[1]));
  // เฉพาะของซื้อ: แถวที่ต้องสั่งขึ้นก่อน ลำดับในแต่ละกลุ่มคงเดิม
  const only = dialogs.purchase(ctx, { woIds: [], sourcePi: "PI-9" }).html;
  assert.deepEqual(codesOf(only), ["P-B", "P-D", "P-A", "P-C"]);
  assert.deepEqual(needOf(only), [true, true, false, false]);
  assert.deepEqual(codesOf(dialogs.purchase({ ...ctx, bomPartNeeds: () => ({ rows: [part("P-X", 0), part("P-Y", 0)], anyShort: false }) }, { woIds: [], sourcePi: "PI-9" }).html), ["P-X", "P-Y"], "nothing to order: the order is untouched");
  // เคมี (ใบสั่งผลิตที่เปิดอยู่ทั้งหมด) ร่วมกับของซื้อ: ตารางเดียว แถวที่ต้องสั่งของสองชนิดอยู่บนสุดด้วยกัน
  for (const lot of env.store.data().materialLots) if (["CBS", "OIL-PAR"].includes(lot.materialCode)) { lot.qtyKg = 0; lot.rbKg = 0; } // two chemicals run short (in neither store), in the middle of the code order
  env.store.data().purchaseOrders.length = 0; // ใบสั่งซื้อสาธิตที่ค้างรับ CBS 30 kg จะทำให้ CBS ไม่ขาด
  const chemOnly = dialogs.purchase(env.ctx("p=orders"), { allOpen: true }).html;
  const chemCodes = codesOf(chemOnly);
  const chemNeed = needOf(chemOnly);
  assert.ok(chemCodes.length >= 2, "the demo has open work orders with chemicals");
  assert.deepEqual(chemCodes.filter((_, at) => chemNeed[at]), ["CBS", "OIL-PAR"], "the short chemicals are the highlighted ones");
  assert.ok(chemNeed.every((flag, at) => at === 0 || flag <= chemNeed[at - 1]), "chemicals alone: rows to order first");
  const mixed = dialogs.purchase(ctx, { allOpen: true, sourcePi: "PI-9" }).html;
  assert.equal((mixed.match(/<table/g) ?? []).length, 1, "one table when both kinds are listed");
  const flags = needOf(mixed);
  const firstRest = flags.indexOf(false);
  assert.ok(firstRest === -1 || flags.slice(firstRest).every((flag) => !flag), "every row to order sits above every other row");
  const codes = codesOf(mixed);
  const needCodes = codes.filter((_, at) => flags[at]);
  assert.deepEqual(needCodes.slice(-2), ["P-B", "P-D"], "parts to order follow the chemicals to order, in their own order");
  const restCodes = codes.filter((_, at) => !flags[at]);
  assert.deepEqual(restCodes.slice(-2), ["P-A", "P-C"], "and the other parts follow the other chemicals");
  assert.deepEqual(restCodes.slice(0, restCodes.length - 2), chemCodes.filter((_, at) => !chemNeed[at]), "the chemicals that need nothing keep their order");
  assert.deepEqual(needCodes.slice(0, needCodes.length - 2), chemCodes.filter((_, at) => chemNeed[at]), "the chemicals to order keep their order");
  assert.equal(codes.length, chemCodes.length + 4, "no row is lost");
  assert.match(mixed, /ชื่อ P-B[^<]* · pcs/, "the unit of a part is under its name");
  assert.match(mixed, / · kg<\/div>/, "and the unit of a chemical, since the column heads carry no unit");
  assert.doesNotMatch(mixed, /\(kg\)/, "no unit in the column heads of the one table");
  assert.equal((mixed.match(/name="qtyKg\[\]"/g) ?? []).length, codes.length, "one quantity field per row, in the same order");
});

test("a purchase order line shows the part name next to its code (list and receive dialog), loads the BOM data when it is missing, and shows the code alone when no name is known", async () => {
  const env = load();
  env.store.setUser("U03");
  const { MNP_RUBBERFLOW_DIALOGS: dialogs } = env.context;
  const posted = env.store.run("createPurchaseOrder", {
    lines: [{ materialCode: "ZNO", needKg: 10, availableKg: 6, shortageKg: 4, qtyKg: 5 }, { materialCode: "P-BOX-01", source: "bom", uom: "box", needKg: 7, availableKg: 5, shortageKg: 2, safetyKg: 10, qtyKg: 12 }, { materialCode: "P-NONE-01", source: "bom", uom: "pcs", needKg: 1, availableKg: 0, shortageKg: 1, safetyKg: 0, qtyKg: 1 }],
    safety: { ZNO: 4, "P-BOX-01": 10, "P-NONE-01": 0 }, sourcePi: "PI-9",
  });
  assert.equal(posted.ok, true, posted.error?.message);
  const po = env.store.data().purchaseOrders[0];
  const material = env.store.data().materials.find((row) => row.code === "ZNO");
  const withNames = { ...env.ctx("p=warehouse&tab=po"), bomItems: () => [{ code: "P-BOX-01", name: "กล่องนอก <b>" }] };
  const list = poPage(env, "", withNames);
  assert.match(list, /<td><span class="rf-mono">P-BOX-01<\/span><div class="small muted">กล่องนอก &lt;b&gt;<\/div><\/td>/, "the BOM item name is under the part code, escaped");
  assert.match(list, new RegExp(`ZNO</span><div class="small muted">${material.name}</div>`), "a chemical keeps the name from the RubberFlow materials");
  assert.match(list, /P-NONE-01<\/span><div class="small muted"><\/div>/, "a part the BOM does not know shows the code alone");
  assert.equal((list.match(/กล่องนอก/g) ?? []).length, 1, "the name is not repeated");
  assert.match(dialogs.receivePurchase(withNames, { id: po.id, materialCode: "P-BOX-01" }).html, /P-BOX-01 · กล่องนอก &lt;b&gt;/, "the receive dialog names the part");
  assert.doesNotMatch(dialogs.receivePurchase(withNames, { id: po.id, materialCode: "P-NONE-01" }).html, /P-NONE-01 ·/, "no dangling separator without a name");
  assert.doesNotMatch(poPage(env, "", { ...env.ctx("p=warehouse&tab=po"), bomItems: () => null }), /กล่องนอก/, "BOM data not loaded: code only");
  // BOM ยังไม่ได้โหลด (เปิด RubberFlow ก่อนหน้า BOM): สั่งโหลดให้ครั้งเดียวแล้วเติมชื่อเมื่อพร้อม
  let loads = 0;
  let status = "idle";
  env.context.MNP_BOM = { store: { isRemote: () => true, status: () => status, data: () => ({ items: [{ code: "P-BOX-01", name: "กล่องนอก" }], orders: [] }), ensureLoaded: () => { loads += 1; status = "ready"; return Promise.resolve(); } } };
  const first = poPage(env);
  assert.doesNotMatch(first, /กล่องนอก/, "nothing yet while the BOM loads");
  assert.equal(loads, 1, "the BOM load is requested by the page");
  await Promise.resolve();
  assert.match(poPage(env), /P-BOX-01<\/span><div class="small muted">กล่องนอก<\/div>/, "the name appears once the BOM is ready");
  assert.equal(loads, 1, "no second load");
});

// ---------- ฟอร์ม RubberFlow/BOM: novalidate + ข้อความไทยใต้ช่อง ----------
// กล่องจำลองแค่พอให้ ui.formErrors อ่านได้: ช่อง (input/select) อยู่ใน .field ที่มี label
const fakeForm = (specs) => {
  const controls = specs.map(({ tag = "INPUT", type = "text", name = "x", value = "", required = false, attrs = {}, label = "", srOnly = "", marked = false, badInput = false, disabled = false, readOnly = false, role = null, hiddenAncestor = false }) => {
    const container = { dataset: {}, querySelector: (selector) => (selector === "label" ? (label ? { textContent: label, querySelector: (inner) => (inner === ".sr-only" && srOnly ? { textContent: srOnly } : null) } : null) : selector === ".field-required" && marked ? {} : null) };
    const all = { ...attrs, ...(role ? { role } : {}) };
    return { tagName: tag, type, name, value, required, disabled, readOnly, validity: { badInput }, getAttribute: (key) => (key in all ? all[key] : null), closest: (selector) => (selector === ".field" ? container : null), parentElement: { closest: () => (hiddenAncestor ? {} : null) }, container };
  });
  return { dataset: {}, controls, querySelectorAll: () => controls, addEventListener() {} };
};
const plain = (value) => JSON.parse(JSON.stringify(value));
const withSteps = () => {
  const env = load();
  vm.runInContext(fs.readFileSync("modules/form-steps.js", "utf8"), env.context, { filename: "modules/form-steps.js" });
  return env;
};

test("every form of RubberFlow and BOM is novalidate, so the browser never shows its English bubble", () => {
  const files = ["modules/rubberflow-pages-standards.js", "modules/rubberflow-pages-plan.js", "modules/rubberflow-floor.js", "modules/rubberflow-pages-floor.js", "modules/rubberflow-pages-line.js", "modules/rubberflow-pages-quality.js", "modules/rubberflow-documents.js", "modules/module-rubberflow.js", "modules/factory-kit.js", "modules/bom-pages.js", "modules/bom-hub.js", "modules/module-bom.js"];
  let count = 0;
  for (const file of files) {
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
      if (/^\s*\/\//.test(line)) continue;
      for (const tag of line.match(/<form\b[^>]*/g) ?? []) {
        count += 1;
        assert.match(tag, /\bnovalidate\b/, `${file}: ${tag.slice(0, 80)}`);
      }
    }
  }
  assert.ok(count > 40, "the scan found the forms");
  const env = load();
  assert.match(env.context.MNP_RUBBERFLOW_DIALOGS.createOrder(env.ctx()).html, /<form novalidate data-rf-form="createOrder"/);
});

test("form checks: Thai messages for required, number, range and step, one per field, every field at once, in screen order", () => {
  const env = withSteps();
  const { MNP_RUBBERFLOW_UI: ui } = env.context;
  const errors = (specs) => plain(ui.formErrors(fakeForm(specs)));
  const messages = (specs) => errors(specs).map((error) => error.message);

  assert.deepEqual(messages([{ name: "customer", required: true, label: "ลูกค้า (จำเป็น)" }]), ["กรุณาระบุลูกค้า"]);
  assert.deepEqual(messages([{ tag: "SELECT", name: "recipeId", required: true, label: "สินค้า / สูตร (เฉพาะสูตรที่อนุมัติแล้ว) (จำเป็น)" }]), ["กรุณาเลือกสินค้า / สูตร"]);
  assert.deepEqual(messages([{ name: "customer", required: true, value: "   ", label: "ลูกค้า" }]), ["กรุณาระบุลูกค้า"], "blanks are empty");
  // ตัวเลข: ว่าง / ไม่ใช่ตัวเลข / ต่ำกว่า min / เกิน max / ไม่ลงขั้น
  const number = (value, extra = {}) => ({ type: "number", name: "n", label: "จำนวนเป้าหมาย (m) (จำเป็น)", required: true, value, attrs: { min: "1", max: "1000", step: "any" }, ...extra });
  assert.deepEqual(messages([number("")]), ["กรุณาระบุจำนวนเป้าหมาย"]);
  assert.deepEqual(messages([number("", { badInput: true })]), ["จำนวนเป้าหมายต้องเป็นตัวเลข"]);
  assert.deepEqual(messages([number("0")]), ["จำนวนเป้าหมายต้องไม่น้อยกว่า 1"]);
  assert.deepEqual(messages([number("1001")]), ["จำนวนเป้าหมายต้องไม่เกิน 1000"]);
  assert.deepEqual(messages([number("12.5")]), [], "step any takes decimals");
  assert.deepEqual(messages([number("12.5", { attrs: { min: "1" } })]), ["จำนวนเป้าหมายต้องเป็นจำนวนเต็ม"], "no step attribute = whole numbers, as the browser did");
  assert.deepEqual(messages([number("2", { attrs: { min: "1", step: "1" } })]), []);
  assert.deepEqual(messages([number("0.00005", { attrs: { min: "0.0001", step: "any" } })]), ["จำนวนเป้าหมายต้องไม่น้อยกว่า 0.0001"]);
  assert.deepEqual(messages([{ type: "number", name: "m", label: "อายุการเก็บ", value: "" }]), [], "an empty optional number is fine");
  // ช่องไม่ต้องตรวจ: ปิดใช้ / อ่านอย่างเดียว / ตัวแทนของ select ค้นหาได้ / อยู่ในส่วนที่ซ่อน / ซ่อนด้วยปฏิทินแต่เป็นวันที่ที่ label ระบุจำเป็น
  assert.deepEqual(messages([{ name: "a", required: true, disabled: true }, { name: "b", required: true, readOnly: true }, { name: "c", required: true, role: "combobox" }, { name: "d", required: true, hiddenAncestor: true }]), []);
  assert.deepEqual(messages([{ type: "date", name: "startDate", label: "วันเริ่มผลิต (จำเป็น)", marked: true }]), ["กรุณาเลือกวันเริ่มผลิต"], "the Thai calendar drops required, the (จำเป็น) mark still counts");
  assert.deepEqual(messages([{ type: "date", name: "due", label: "วันกำหนดส่ง" }]), [], "a date without the mark stays optional");
  // ช่องที่ไม่มี label (ช่องในตาราง): ใช้ aria-label แล้วข้อความกลาง ๆ
  assert.deepEqual(messages([{ type: "number", name: "qty[]", value: "-1", attrs: { min: "0", step: "any", "aria-label": "สต็อกขั้นต่ำ B25" } }]), ["สต็อกขั้นต่ำ B25 ต้องไม่น้อยกว่า 0"], "a name ending in a code is spaced from the rule");
  assert.deepEqual(messages([{ type: "number", name: "qty[]", value: "9", attrs: { max: "5", step: "any", "aria-label": "จำนวนที่รับเข้าคลัง FG-1" } }]), ["จำนวนที่รับเข้าคลัง FG-1 ต้องไม่เกิน 5"], "the over-max message from an aria-label reads as separate words");
  // label ที่มีข้อความซ่อน + หน่วยข้างช่อง (ช่องจำนวนรับเข้าคลัง): ชื่อช่องมาจากข้อความซ่อนเท่านั้น ไม่พ่วงหน่วย
  assert.deepEqual(messages([{ type: "number", name: "qty[]", value: "9", label: "จำนวนที่รับเข้าคลัง FG-1set", srOnly: "จำนวนที่รับเข้าคลัง FG-1", attrs: { max: "5", step: "any" } }]), ["จำนวนที่รับเข้าคลัง FG-1 ต้องไม่เกิน 5"], "the unit next to the box is not part of its name");
  assert.deepEqual(messages([{ name: "z", required: true }]), ["กรุณาระบุข้อมูลในช่องนี้"]);

  // ทุกช่องพร้อมกัน เรียงตามหน้าจอ ช่องละข้อความเดียว (ผิดทั้งว่างและเกินช่วงก็บอกข้อแรก)
  const all = errors([{ name: "customer", required: true, label: "ลูกค้า" }, number("", { name: "targetQty", label: "จำนวน" }), number("5000", { label: "ปริมาณ" }), { name: "ok", value: "x", required: true, label: "ผ่าน" }]);
  assert.deepEqual(all.map((error) => error.message), ["กรุณาระบุลูกค้า", "กรุณาระบุจำนวน", "ปริมาณต้องไม่เกิน 1000"]);
  const form = fakeForm([{ name: "a", required: true, label: "ก" }, { name: "b", required: true, label: "ข" }]);
  assert.deepEqual(plain(ui.formErrors(form)).map((error) => error.name), form.controls.map((control) => control.container.dataset.field), "each message targets its field box");
});

test("submit check: a bad form shows the errors under the fields and focuses the first; a good form clears them and goes on to the action", () => {
  const env = withSteps();
  const { MNP_RUBBERFLOW_UI: ui } = env.context;
  const calls = [];
  const real = env.context.MNP_FORM_STEPS;
  const focus = [];
  const target = { focus: (options) => focus.push(options), closest: () => null };
  env.context.MNP_FORM_STEPS = { ...real, showFieldErrors: (form, errors) => { calls.push(["show", errors.map((error) => error.message)]); return target; }, clearFieldErrors: () => calls.push(["clear"]), clearFieldError: (form, name) => calls.push(["clearOne", name]) };
  const handlers = {};
  const form = { ...fakeForm([{ name: "customer", required: true, label: "ลูกค้า" }]), addEventListener: (type, handler) => { handlers[type] = handler; } };
  assert.equal(ui.validateForm(form), false);
  assert.deepEqual(plain(calls), [["show", ["กรุณาระบุลูกค้า"]]]);
  assert.deepEqual(plain(focus), [{ preventScroll: true }], "the first invalid field gets the focus");
  // แก้ช่องแล้วข้อความของช่องนั้นหาย
  handlers.input({ target: { closest: () => ({ dataset: { field: "rf-field-1" } }) } });
  assert.deepEqual(plain(calls.at(-1)), ["clearOne", "rf-field-1"]);
  form.controls[0].value = "ลูกค้า";
  calls.length = 0;
  assert.equal(ui.validateForm(form), true);
  assert.deepEqual(plain(calls), [["clear"]]);
  // ไม่มีตัวช่วยกลาง (ไม่ได้โหลด form-steps.js): ไม่ขวาง action ที่ตรวจเองอยู่แล้ว
  env.context.MNP_FORM_STEPS = undefined;
  assert.equal(ui.validateForm(fakeForm([{ name: "customer", required: true }])), true);
});

test("the RubberFlow orders page has no button to open or release an order: a planned order says it waits for planning, everything the RB department does stays", async () => {
  const env = load();
  env.store.setUser("U01");
  const data = env.store.data();
  assert.ok(data.orders.some((order) => order.status === "planned"), "the demo has a planned order");
  const html = await env.render("p=orders");
  assert.doesNotMatch(html, /data-rf-open="createOrder"|เปิดใบสั่งผลิต</, "no open button, not even for the admin");
  assert.doesNotMatch(html, /data-rf-args="[^"]*released[^"]*"/, "no release button");
  assert.match(html, /<span title="ฝ่ายวางแผนปล่อยผลิตที่โมดูล BOM[^"]*"><span class="rf-badge[^"]*">รอฝ่ายวางแผนปล่อย<\/span><\/span>/, "a planned order shows who it waits for");
  assert.match(html, /data-rf-open="closeOrder"|data-rf-args="[^"]*on_hold[^"]*"/, "hold and close stay on the page");
  // the rights table: only the planner group opens and releases (the dialog stays for the BOM module to reuse)
  const rfStore = env.context.MNP_RUBBERFLOW_STORE;
  for (const permission of ["createOrder", "releaseOrder"]) {
    assert.equal(rfStore.can({ db: true, planner: false, rb: true, rbHead: true, role: "rb" }, permission), false, `an RB head is refused ${permission}`);
    assert.equal(rfStore.can({ db: true, planner: true, rb: false, rbHead: false, role: "planner" }, permission), true);
  }
  assert.equal(typeof env.context.MNP_RUBBERFLOW_DIALOGS.createOrder, "function", "the order dialog is kept: BOM opens it through the RubberFlow binder");
});

test("an empty overview points at the first step; the station gates and the mixing station lead to the page that unblocks them", async () => {
  const env = load();
  env.store.setUser("U01");
  const { MNP_RUBBERFLOW_PAGES: pages } = env.context;
  const base = env.ctx("p=dashboard");
  const html = (ctx) => pages.dashboard(ctx).html;
  assert.doesNotMatch(html(base), /data-rf-open="createOrder"/, "with orders on the page there is no start button");
  const empty = (extra = {}) => ({ ...base, data: { ...base.data, orders: [], lots: [], transfers: [], ...extra } });
  assert.doesNotMatch(html(empty()), /data-rf-open="createOrder"/, "no orders yet: RB does not open orders here (planning opens them in BOM)");
  assert.match(html(empty({ recipes: [] })), /href="[^"]*recipes[^"]*"[^>]*>สร้างสูตรยาง</, "no approved recipe: go and make one first");
  assert.doesNotMatch(html(empty({ recipes: [] })), /data-rf-open="createOrder"/);

  // สถานีที่ไม่มีงาน: บอกว่าไม่มีงาน · ห้องผสมที่ไม่มีใบเบิกจ่าย: ไปหน้าเบิกเคมี
  const idle = pages.extrusion({ ...base, data: { ...base.data, lots: [], transfers: [] } }).html;
  assert.match(idle, /ไม่มีงานพร้อมทำที่สถานีนี้/);
  const mixing = pages.mixing({ ...base, data: { ...base.data, requisitions: [] } }).html;
  assert.match(mixing, /ไม่มีงานพร้อมทำที่สถานีนี้[\s\S]*href="[^"]*requisition[^"]*"[^>]*>ไปหน้าเบิกเคมี</);
});

test("the order form: no approved recipe = an explanation, a link to the recipes and a disabled save; otherwise the recipe select is required", () => {
  const env = load();
  env.store.setUser("U01");
  const { MNP_RUBBERFLOW_DIALOGS: dialogs } = env.context;
  const base = env.ctx("p=orders");
  const withRecipes = dialogs.createOrder(base).html;
  assert.match(withRecipes, /<select[^>]*name="recipeId"[^>]*\brequired\b/, "the recipe select is required (the form check turns an empty choice into a Thai field error)");
  assert.match(withRecipes, /<option value="">เลือกสินค้า \/ สูตร<\/option>/, "an empty choice exists so the required rule can fire");
  assert.doesNotMatch(withRecipes, /ยังไม่มีสูตรที่อนุมัติ/);
  assert.doesNotMatch(withRecipes, /type="submit"[^>]*\bdisabled\b/);
  // ไม่มีสูตรที่อนุมัติ: ไม่มีช่องเลือกที่ว่างเปล่า
  const none = { ...base, data: { ...base.data, recipes: base.data.recipes.filter((recipe) => recipe.status !== "approved") } };
  const html = dialogs.createOrder(none).html;
  assert.doesNotMatch(html, /name="recipeId"/, "no empty select");
  assert.match(html, /ยังไม่มีสูตรที่อนุมัติ/);
  assert.match(html, /href="[^"]*recipes[^"]*" data-rf-close>ไปที่สูตรยาง</, "a link to the recipe page that closes the dialog first");
  assert.match(html, /<button[^>]*type="submit"[^>]*\bdisabled\b[^>]*>บันทึกใบสั่งผลิต</, "the save button is disabled");
});

test("list empty states: nothing yet says so and offers the first step, a search that finds nothing says not found", () => {
  const env = load();
  env.store.setUser("U01");
  const { MNP_RUBBERFLOW_PAGES: pages } = env.context;
  const base = env.ctx("p=orders");
  const orders = (ctx) => pages.orders(ctx).html;
  const noOrders = { ...base, data: { ...base.data, orders: [] } };
  const empty = orders(noOrders);
  assert.match(empty, /ยังไม่มีใบสั่งผลิต/);
  assert.doesNotMatch(empty, /ไม่พบใบสั่งผลิต/);
  assert.doesNotMatch(empty, /data-rf-open="createOrder"/, "step 6: no button to open an order on the RubberFlow orders page");
  assert.match(empty, /class="empty-state"><p>ยังไม่มีใบสั่งผลิต<\/p><small>ฝ่ายวางแผนเปิดใบสั่งผลิตและปล่อยผลิตที่โมดูล BOM<\/small>/, "the empty state says who opens the orders");
  // ค้นหาแล้วไม่เจอ (มีใบอยู่): ไม่พบ · ปุ่มเปิดใบอยู่ที่หัวหน้า
  const searched = orders(env.ctx("p=orders&q=zzzz-no-match"));
  assert.match(searched, /ไม่พบใบสั่งผลิต/);
  assert.doesNotMatch(searched, /ยังไม่มีใบสั่งผลิต/);
  assert.doesNotMatch(searched, /data-rf-open="createOrder"/);
  // ผู้ที่เปิดใบไม่ได้ไม่เห็นปุ่มในสถานะว่าง
  env.store.setUser("U06");
  const viewer = env.ctx("p=orders");
  const viewerHtml = orders({ ...viewer, data: { ...viewer.data, orders: [] } });
  assert.match(viewerHtml, /ยังไม่มีใบสั่งผลิต/);
  assert.doesNotMatch(viewerHtml, /data-rf-open="createOrder"|สร้างสูตรยาง/);
  // คลัง: ค้นหาไม่เจอ = ไม่พบ · ยังว่างเฉยๆ = ยังไม่มี
  env.store.setUser("U01");
  const warehouse = (query, data = {}) => { const ctx = env.ctx(query); return pages.warehouse({ ...ctx, data: { ...ctx.data, ...data } }).html; };
  // หน้าคลังเปิดที่แท็บคลังเคมี RB (ตั้งต้น) · ล็อตวัตถุดิบและใบสั่งซื้อ (ST) ไม่มีแท็บที่นี่แล้ว: tab=raw / po ลิงก์เก่าเปิดแท็บตั้งต้น
  const home = warehouse("p=warehouse");
  assert.match(home, /<a class="rf-tab is-active"[^>]*>คลังเคมี RB<\/a>/, "the chemical store of RB is the first and default tab");
  assert.match(home, /รายการวัตถุดิบ<\/a>/, "the materials master tab stays");
  assert.doesNotMatch(home, /สินค้าสำเร็จรูป/, "no finished-goods tab: the warehouse module owns the products");
  assert.match(home, /data-rf-open="chemRequest"/, "the RB store's own buttons sit on this tab");
  for (const old of ["raw", "po"]) assert.equal(warehouse(`p=warehouse&tab=${old}`), home, `the old ${old} tab opens the default tab`);
  assert.doesNotMatch(home, />ล็อตวัตถุดิบ<|>ใบสั่งซื้อ<|data-rf-open="tag"|setMaterialLotStatus/, "no lot list, purchase-order tab, label or hold button here");
  assert.match(warehouse("p=warehouse&view=requests"), /ใบขอเบิกจาก ST[\s\S]*<table/, "the RB store's own sub-tabs use ?view=");
  // บทบาทที่ไม่มีคลังเคมี RB (เจ้าหน้าที่คลัง): เริ่มที่รายการวัตถุดิบ ไม่มีแท็บคลังเคมี RB
  env.store.setUser("U04");
  const keeper = warehouse("p=warehouse");
  assert.doesNotMatch(keeper, /<a class="rf-tab[^"]*"[^>]*>คลังเคมี RB<\/a>|chemRequest/, "a store keeper has no RB chemical store tab");
  assert.match(keeper, /<a class="rf-tab is-active"[^>]*>รายการวัตถุดิบ<\/a>/);
  assert.equal(warehouse("p=warehouse&tab=rb"), keeper, "a link to the RB tab opens the materials tab for them");
  env.store.setUser("U01");
  assert.match(warehouse("p=warehouse&tab=materials&q=zzzz-no-match"), /ไม่พบวัตถุดิบ/);
  assert.equal(warehouse("p=warehouse&tab=fg"), warehouse("p=warehouse"), "tab=fg is not a tab any more: the page shows the default tab (the module redirects the old link)");
});

test("the RB chemical store has no menu entry: its old links p=rbstore (and its sub-tab) open the warehouse page", async () => {
  const env = load();
  for (const user of ["U01", "U03", "U05"]) {
    env.store.setUser(user);
    assert.doesNotMatch(await env.render("p=warehouse"), /p=rbstore/, `${user} has no rbstore link`);
  }
  for (const [old, now] of [["p=rbstore", "#/rubberflow?p=warehouse"], ["p=rbstore&tab=requests", "#/rubberflow?p=warehouse&view=requests"], ["p=rbstore&tab=usage&days=90", "#/rubberflow?p=warehouse&view=usage&days=90"], ["p=rbstore&tab=stock&q=NR", "#/rubberflow?p=warehouse&q=NR"]]) {
    await env.render(old);
    assert.equal(env.log.hash, now, old);
  }
});

test("skipping the rest opens a reason dialog for the manager and QC only (the rubber head or QA in the database), and the lot row says who skipped it and why (20261128010000)", async () => {
  const env = load();
  const resting = env.store.data().lots.find((lot) => lot.stage === "mixing" && lot.readyAt > Date.now());
  const dialogs = env.context.MNP_RUBBERFLOW_DIALOGS;
  env.store.setUser("U05");
  // โหมดสาธิตจำกัดที่หน้าจอ (ฐานข้อมูลตรวจสิทธิ์จริง: rubberflow-remote / pgTAP)
  assert.doesNotMatch(await env.render("p=mixing"), /data-rf-open="skipRest"/, "the mixer may not skip the rest");
  env.store.setUser("U02");
  assert.match(await env.render("p=mixing"), /data-rf-open="skipRest"/);
  env.store.setUser("U09");
  assert.ok(env.ctx().can("skipRest"), "QC holds the right in demo mode, as QA does in the database");
  const dialog = dialogs.skipRest(env.ctx(), { lotId: resting.id }).html;
  assert.match(dialog, /data-rf-form="endRest"/);
  assert.match(dialog, /field-required/);
  assert.equal(env.store.run("endRest", { lotId: resting.id }).ok, false, "a reason is required");
  assert.equal(env.store.run("endRest", { lotId: resting.id, reason: "ab" }).ok, false, "at least three characters");
  assert.equal(env.store.run("endRest", { lotId: resting.id, reason: "เร่งส่ง <ลูกค้า>" }).ok, true);
  const lot = env.store.data().lots.find((row) => row.id === resting.id);
  assert.equal((lot.params.stages.at(-1).skipRest ?? lot.params.skipRest).reason, "เร่งส่ง <ลูกค้า>");
  env.store.setUser("U02");
  const html = await env.render("p=mixing");
  assert.match(html, /ข้ามเวลาตากโดย [^:<]+: เร่งส่ง &lt;ลูกค้า&gt;/, "who and why, escaped");
});

test("a requisition of a cancelled WO waits for the store to take the chemicals back once, is not offered for mixing, and shows what came back (20261128010000)", async () => {
  const env = load();
  const data = () => env.store.data();
  const requisition = data().requisitions.find((row) => row.status === "issued" && row.lines.some((line) => line.actualKg > 0));
  assert.ok(requisition, "the seed has an issued requisition");
  const rulesApi = env.context.MNP_RUBBERFLOW_RULES;
  assert.ok(rulesApi.mixableRequisitions(data()).some((row) => row.id === requisition.id));
  data().orders.find((order) => order.id === requisition.orderId).status = "cancelled";
  // ใบเบิกรุ่นก่อนแยกคลังเคมี (คลัง ST · 20261220010000): ST รับคืนเข้าคลัง ST เหมือนเดิม · ใบของคลัง RB ตรวจใน scripts/tests/st-rb-chemical-store.test.mjs
  requisition.store = "ST";
  // ห้องปฏิบัติการ: ให้ล็อตมีที่ว่างพอรับคืน (ยอดสองคลัง + ที่คืนไม่เกินยอดที่รับเข้าคลัง)
  for (const line of requisition.lines) {
    const lot = data().materialLots.find((row) => row.lotNo === line.lotNo);
    if (lot) lot.initialKg = Number(lot.qtyKg) + Number(lot.rbKg ?? 0) + 1000;
  }
  assert.ok(!rulesApi.mixableRequisitions(data()).some((row) => row.id === requisition.id), "no longer offered for mixing");
  assert.equal(rulesApi.returnableRequisitions(data()).map((row) => row.id).join(","), requisition.id);
  env.store.setUser("U04");
  let html = await env.render(`p=requisition&sel=${requisition.id}`);
  assert.match(html, /WO ถูกยกเลิก · รอ ST รับคืน/);
  assert.match(html, /data-rf-open="returnRequisition"/);
  const dialog = env.context.MNP_RUBBERFLOW_DIALOGS.returnRequisition(env.ctx(), { id: requisition.id }).html;
  assert.match(dialog, /data-rf-form="returnRequisition"/);
  assert.match(dialog, /name="returnedKg\[\]"/);
  env.store.setUser("U05");
  assert.doesNotMatch(await env.render(`p=requisition&sel=${requisition.id}`), /data-rf-open="returnRequisition"/, "the mixer only reads");
  env.store.setUser("U04");
  const before = requisition.lines.map((line) => Number(data().materialLots.find((row) => row.lotNo === line.lotNo)?.qtyKg));
  assert.equal(env.store.run("returnRequisition", { id: requisition.id, kgs: requisition.lines.map(() => 0) }).ok, false, "a short return needs a reason");
  const kgs = requisition.lines.map((line) => line.actualKg ?? 0);
  const sent = env.store.run("returnRequisition", { id: requisition.id, kgs });
  assert.equal(sent.ok, true, sent.error?.message);
  const after = data().requisitions.find((row) => row.id === requisition.id);
  after.lines.forEach((line, index) => {
    assert.equal(line.returnedKg, kgs[index]);
    const lot = data().materialLots.find((row) => row.lotNo === line.lotNo);
    if (lot && kgs[index] > 0 && after.lines.filter((other) => other.lotNo === line.lotNo).length === 1) assert.equal(Number(lot.qtyKg), +(before[index] + kgs[index]).toFixed(6), `${line.lotNo} gets its kilos back`);
  });
  assert.equal(env.store.run("returnRequisition", { id: requisition.id, kgs }).ok, false, "only once per requisition");
  html = await env.render(`p=requisition&sel=${requisition.id}`);
  assert.match(html, /รับคืนแล้ว/);
  assert.match(html, /ผู้รับคืน/);
  assert.match(html, /รับคืน \(kg\)/);
  assert.doesNotMatch(html, /data-rf-open="returnRequisition"/);
});

test("the RB count dialog says to return a waiting requisition first, and the return dialog says when its lot was counted after the issue", async () => {
  const env = load();
  env.store.setUser("U01");
  const data = env.store.data();
  const dialogs = env.context.MNP_RUBBERFLOW_DIALOGS;
  const requisition = data.requisitions.find((row) => row.status === "issued" && row.lines.some((line) => line.actualKg > 0));
  requisition.store = "RB";
  const lots = [...new Set(requisition.lines.map((line) => line.lotNo))].map((lotNo) => data.materialLots.find((row) => row.lotNo === lotNo));
  for (const lot of lots) Object.assign(lot, { rbKg: 5, initialKg: Number(lot.initialKg) + 1000 });
  data.chemDocs = (data.chemDocs ?? []).filter((doc) => doc.kind !== "count");
  // ผู้มีสิทธิ์ทุกอย่าง ยกเว้นที่ระบุ
  const ctx = (denied = []) => ({ ...env.ctx(), can: (right) => !denied.includes(right) });
  const countHtml = (denied) => dialogs.rbCount(ctx(denied), {}).html;
  const returnHtml = () => dialogs.returnRequisition(ctx(), { id: requisition.id }).html;
  const badges = (html, label) => html.split(`<span class="rf-badge is-warn">${label}`).length - 1;

  // WO ยังเปิด: ไม่มีคำเตือน
  assert.doesNotMatch(countHtml(), /รอคืน|บวกสองครั้ง|data-rf-open="returnRequisition"/);
  data.orders.find((order) => order.id === requisition.orderId).status = "cancelled";
  const html = countHtml();
  assert.equal(html.split(`>${requisition.id}<`).length - 1, 1, "the requisition is named once");
  assert.match(html, /คืนเคมีของใบเบิกต่อไปนี้เข้าคลัง RB ก่อน แล้วค่อยนับล็อตที่มีป้าย “รอคืน”/);
  assert.equal(badges(html, "รอคืน"), lots.length, "one badge per lot of the requisition, none on the other lots");
  assert.match(html, /<button data-rf-right="requestChem" [^>]*data-rf-open="returnRequisition"[^>]*>คืนเข้าคลัง RB</);
  assert.match(html, /data-rf-form="countRbStock"[\s\S]*type="submit"/, "a warning only: the count can still be saved");
  assert.doesNotMatch(countHtml(["requestChem"]), /data-rf-open="returnRequisition"/, "no button without the right");

  // ปุ่มคืนในหน้าต่างนับ: มีค่าที่กรอกไว้ถามก่อน ไม่มีปล่อยให้ตัวเปิด dialog กลางทำงาน
  const opened = [];
  let click;
  let typed = "";
  dialogs.rbCount(ctx(), {}).bind({ addEventListener: (type, handler, capture) => { assert.ok(type === "click" && capture === true); click = handler; }, querySelectorAll: () => [{ value: "" }, { value: typed }] }, { openDialog: (...args) => opened.push(args) });
  const press = async () => {
    let stopped = false;
    await click({ target: { closest: () => ({ dataset: { rfArgs: JSON.stringify({ id: requisition.id }) } }) }, stopPropagation: () => { stopped = true; } });
    return stopped;
  };
  const confirms = env.log.confirms.length;
  assert.equal(await press(), false);
  assert.equal(env.log.confirms.length, confirms, "nothing typed: no question");
  typed = "12";
  env.log.confirmAnswer = false;
  assert.equal(await press(), true);
  assert.equal(env.log.confirms.length, confirms + 1);
  assert.equal(opened.length, 0, "keeps the count dialog and its values");
  env.log.confirmAnswer = true;
  await press();
  assert.deepEqual(JSON.parse(JSON.stringify(opened)), [["returnRequisition", { id: requisition.id }]]);

  // ยังไม่ถูกนับหลังจ่าย: หน้าต่างคืนไม่เตือน
  assert.doesNotMatch(returnHtml(), /นับแล้ว|บวกสองครั้ง/);
  const line = { lotNo: lots[0].lotNo, materialCode: lots[0].materialCode, beforeKg: 5, countedKg: 9 };
  data.chemDocs.unshift({ id: "CC-1", kind: "count", status: "done", createdAt: requisition.issuedAt - 1, lines: [line] });
  assert.doesNotMatch(returnHtml(), /นับแล้ว|บวกสองครั้ง/, "counted before the issue");
  data.chemDocs.unshift({ id: "CC-2", kind: "count", status: "done", createdAt: requisition.issuedAt + 60000, lines: [line] });
  const warned = returnHtml();
  assert.match(warned, /ยอดนับอาจรวมเคมีกองนี้แล้ว ถ้ารวมแล้วให้คืน 0 และระบุเหตุผล/);
  assert.equal(badges(warned, "นับแล้ว"), requisition.lines.filter((row) => row.lotNo === lots[0].lotNo).length, "only the counted lot");
  assert.equal(warned.split("เมื่อ ").length - 1, 1, "one count: its time is said once, in the warning");
  data.chemDocs.unshift({ id: "CC-3", kind: "count", status: "done", createdAt: requisition.issuedAt + 7200000, lines: [{ ...line, lotNo: lots[1].lotNo, materialCode: lots[1].materialCode }] });
  assert.equal(returnHtml().split('<div class="small muted">เมื่อ ').length - 1, requisition.lines.filter((row) => [lots[0].lotNo, lots[1].lotNo].includes(row.lotNo)).length, "two counts: each lot says its own time");
  requisition.store = "ST";
  assert.doesNotMatch(returnHtml(), /นับแล้ว|บวกสองครั้ง/, "a return into the ST store");
  assert.doesNotMatch(countHtml(), /รอคืน|บวกสองครั้ง/);
});

test("a mold card status also follows the PM life, the return dialog names the field once, and the work-order table writes a space before the colour (7a 7d 7h)", async () => {
  const env = load();
  env.store.setUser("U01");
  const molds = env.store.data().molds;
  const mold = molds[0];
  for (const row of molds) { row.usageSinceClean = 0; row.totalUsage = row.pmLimit * 0.5; }
  let html = await env.render("p=molds");
  assert.doesNotMatch(html, /ใกล้ถึงรอบ PM|เกินรอบ PM/);
  mold.totalUsage = mold.pmLimit * 0.98;
  html = await env.render("p=molds");
  assert.match(html, /ใกล้ถึงรอบ PM/, "98% of the PM life is not 'ปกติ'");
  mold.totalUsage = mold.pmLimit * 1.02;
  html = await env.render("p=molds");
  assert.match(html, /เกินรอบ PM/);
  assert.doesNotMatch(await env.render("p=requisition"), /ระเบิด/, "no jargon on the requisition page");
  assert.doesNotMatch(env.context.MNP_RUBBERFLOW_DIALOGS.createRequisition(env.ctx("p=requisition"), {}).html, /ระเบิด/);
  const orders = await env.render("p=orders");
  assert.doesNotMatch(orders, /สี[A-Z]{2}\d{2}/, "a space between 'สี' and the colour code");
});

test("the extrusion spec left the recipe: no recipe form asks for it, a recipe that still has one shows it for its old lots, and SPC charts old lots by recipe and new lots by sheet", async () => {
  const env = load();
  env.store.setUser("U01");
  const dialogs = env.context.MNP_RUBBERFLOW_DIALOGS;
  // ฟอร์มสูตรทุกแบบไม่ถามขนาดยางดิบแล้ว (อยู่ในใบมาตรฐาน)
  const doorSeal = env.store.data().recipes.find((row) => row.id === "RC-EPDM-DS01");
  for (const id of ["RC-NBR-OR02", "RC-EPDM-DS01", "DEMO-W01"]) assert.doesNotMatch(dialogs.recipeEdit(env.ctx(), { id }).html, /extrusionSpec|สเปกมิติ/, id);
  // หน้าสูตร: สูตรที่มีสเปกเดิมบอกว่าใช้กับล็อตเดิม · สูตรที่ไม่มีไม่พูดถึง
  assert.doesNotMatch(await env.render("p=recipes&sel=RC-EPDM-DS01"), /สเปกมิติการฉีด/);
  doorSeal.extrusionSpec = { thickness: { target: 2.5, tol: 0.1 }, weightPerM: { target: 160, tol: 6 } };
  assert.match(text(await env.render("p=recipes&sel=RC-EPDM-DS01")), /สเปกมิติการฉีด \(ล็อตเดิม\) ความหนา 2.5 ± 0.1 mm · น้ำหนักต่อเมตร 160 ± 6 g\/m/);
  // คำสั่งบันทึกสูตรยังรับสเปกเดิมได้ (หน้าเว็บรุ่นก่อนหน้านี้ที่เปิดค้างอยู่) และตรวจเหมือนเดิม
  const submit = async (values) => {
    const form = { ...env.root, dataset: { rfForm: "createRecipe", rfSuccess: "ok" }, handlers: {}, __values: {
      productCode: "", uom: "m", batchKg: "50", yieldPerKg: "6", restHours: "4", dumpTol: "5",
      mixerTemp1: "80", dumpTemp1: "110", mixMin1: "3", mixerTemp2: "90", dumpTemp2: "130", mixMin2: "2", "materialCode[]": ["ZNO"], "phr[]": ["5"], "stage[]": ["1"], ...values,
    } };
    form.addEventListener = (type, handler) => { form.handlers[type] = handler; };
    env.fakes["form[data-rf-form]"] = [form];
    await env.render("p=recipes");
    await form.handlers.submit({ preventDefault() {} });
    delete env.fakes["form[data-rf-form]"];
  };
  await submit({ id: "RC-SPEC-1", "extrusionSpec.thickness.target": "3.2", "extrusionSpec.thickness.tol": "0.1", "extrusionSpec.width.target": "", "extrusionSpec.width.tol": "" });
  assert.deepEqual(JSON.parse(JSON.stringify(env.store.data().recipes.find((row) => row.id === "RC-SPEC-1").extrusionSpec)), { thickness: { target: 3.2, tol: 0.1 } });
  await submit({ id: "RC-SPEC-2", "extrusionSpec.width.target": "18" });
  assert.equal(env.store.data().recipes.some((row) => row.id === "RC-SPEC-2"), false);
  assert.match(env.log.toasts.at(-1)[0], /กรอกความกว้างทั้งค่ามาตรฐานและค่าเผื่อ/);
  await submit({ id: "RC-SPEC-3" });
  assert.equal("extrusionSpec" in env.store.data().recipes.find((row) => row.id === "RC-SPEC-3"), false, "no spec typed = no spec");
  // SPC: ล็อตใหม่แยกกราฟตามรหัสยางด้วยช่วงที่ล็อตเก็บไว้ · ล็อตเก่า (ไม่มีใบ) แยกตามสูตรด้วยสเปกของสูตร · ล็อตโอริงไม่มีทั้งสองอย่าง จึงไม่มีกราฟ
  const quality = env.context.MNP_RUBBERFLOW_VIEWS.quality;
  const spc = (query = "") => { const built = quality.spc(env.ctx(query)); return `${built.picker}${built.html}`; };
  assert.match(spc(), /<option value="ex\.thickness\.RB-DM04-05-BK01-2000-2\.5-18" selected>ฉีด · ความหนา · RB-DM04-05-BK01-2000-2\.5-18<\/option>/, "the first chart is the Door Seal thickness");
  assert.match(spc(), /สเปก 2.5 ± 0.12 mm/);
  assert.doesNotMatch(spc(), /value="ex\.[a-zA-Z]+\.RC-/, "no lot from before the sheets");
  const before = env.store.data().lots.filter((lot) => lot.stage === "extrusion" && lot.params.std).slice(0, 2);
  for (const lot of before) delete lot.params.std;
  assert.match(spc("ch=ex.thickness.RC-EPDM-DS01"), /<option value="ex\.thickness\.RC-EPDM-DS01" selected>[\s\S]*n = 2 · สเปก 2.5 ± 0.1 mm/, "old lots keep the recipe's own spec");
  assert.doesNotMatch(spc(), /ex\.[a-zA-Z]+\.RC-NBR-OR02/, "the O-ring lots have neither, so no extrusion chart");
});

test("receiving a WIP hand-over belongs to the RB department and the planning group, not to SR; the hand-over page stays in RubberFlow and names no SR receiver", async () => {
  const env = load();
  const api = env.context.MNP_RUBBERFLOW_STORE;
  const person = (dept, role = "staff") => api.personaUser({ id: `${dept}-${role}`, department: { code: dept }, role: { code: role }, first_name: dept, last_name: role });
  for (const [dept, role, allowed] of [["RB", "staff", true], ["PP", "staff", true], ["MT", "admin", true], ["SR", "staff", false], ["QA", "staff", false], ["WH", "staff", false], ["ST", "staff", false], ["GR", "staff", false]]) {
    assert.equal(api.can(person(dept, role), "receiveTransfer"), allowed, `${dept}/${role} receiveTransfer`);
  }
  // the page and its dialogs: SR is read-only here, the module page does not name it as the receiver
  const wip = text(await env.render("p=wip"));
  assert.doesNotMatch(wip, /SR รับ|รับมอบ[^.]{0,20}SR|ผู้รับมอบ[^.]{0,10}SR/, "the hand-over page names no SR receiver");
  const source = ["modules/rubberflow-pages-line.js", "modules/rubberflow-actions.js", "modules/rubberflow-store.js"].map((file) => fs.readFileSync(file, "utf8")).join("\n");
  assert.match(source, /receiveTransfer: \(user\) => Boolean\(user\.planner \|\| user\.rb\)/, "the right is planner or RB");
  assert.match(source, /รับมอบ WIP ได้โดยพนักงานแผนก RB หรือฝ่ายวางแผน/);
  // wording: the rods the finishing form sends to the SR store are ยางเส้นยาว, never แท่ง, in the page text
  const lineSource = fs.readFileSync("modules/rubberflow-pages-line.js", "utf8").split(/\r?\n/).filter((line) => !line.trimStart().startsWith("//")).join("\n");
  assert.doesNotMatch(lineSource, /แท่ง/);
  assert.match(lineSource, /ส่งเข้าคลังยางเส้นยาว \(SR\)/);
});

test("the finishing lots of a BOM-linked work order show where the SR store has the lot; without BOM data the old text stays", async () => {
  const env = load();
  env.store.setUser("U01");
  const ctx = env.ctx("p=finishing");
  const lot = ctx.data.lots.find((row) => row.stage === "finishing");
  ctx.data.orders.find((row) => row.id === lot.orderId).sourceJobId = "J-LINKED";
  lot.boxes = 0;
  const finishing = (bomRodLot) => { ctx.bomRodLot = bomRodLot; return env.context.MNP_RUBBERFLOW_PAGES.finishing(ctx).html; };
  const base = `ส่งคลังยางเส้นยาว (SR) · เกรด ${lot.grade}`;
  // ไม่มีข้อมูล BOM (ยังไม่โหลด / โหมดในเครื่อง / ไม่มีล็อตของ SR): ข้อความเดิม ไม่มีป้ายสถานะ
  for (const none of [undefined, () => null]) {
    const html = finishing(none);
    assert.ok(text(html).includes(base), "today's text");
    assert.doesNotMatch(html, /data-rf-sr-state/);
  }
  const stateOf = (found) => { const html = finishing(() => found); assert.ok(text(html).includes(base), "the old text is kept"); return text(html.match(/<div class="small" data-rf-sr-state>[\s\S]*?<\/div>/)?.[0] ?? ""); };
  assert.match(stateOf({ status: "pending", location: "", href: null }), /รอ SR รับเข้า/);
  assert.match(stateOf({ status: "stored", location: "A-02", href: null }), /SR รับแล้ว · ตำแหน่ง A-02/);
  assert.match(stateOf({ status: "stored", location: "", href: null }), /^\s*SR รับแล้ว\s*$/, "no location typed: no dangling separator");
  assert.match(stateOf({ status: "held", location: "H-01", href: null }), /กักรอ QA/);
  assert.match(stateOf({ status: "returned", location: "", href: null }), /QA คืนให้แก้ไข/);
  assert.match(stateOf({ status: "scrapped", location: "", href: null }), /QA สั่งทิ้ง/);
  assert.doesNotMatch(finishing(() => ({ status: "pending", location: "", href: null })), /href="#\/sr/, "no link without the right to open the SR module");
  assert.match(finishing(() => ({ status: "stored", location: "A-02", href: "#/sr?lot=abc&x=1" })), /<a href="#\/sr\?lot=abc&amp;x=1" title="[^"]*"><span[^>]*>SR รับแล้ว · ตำแหน่ง A-02<\/span><\/a>/, "the badge opens the lot in SR, escaped");
  // ล็อตที่ไม่ได้ส่งคลัง SR (มีกล่อง) ไม่มีป้าย
  lot.boxes = 3;
  assert.doesNotMatch(finishing(() => ({ status: "stored", location: "A-02", href: null })), /data-rf-sr-state/);
});

test("the RubberFlow context reads the SR lot of a finishing lot from the loaded BOM store only", () => {
  const env = load();
  env.store.setUser("U01");
  const source = fs.readFileSync("modules/module-rubberflow.js", "utf8");
  assert.match(source, /bomRodLot: \(lotNo\) => \{/);
  assert.match(source, /entry\.lotNo === lotNo/, "matched on the lot number the SR lot shares with the finishing lot");
  // BOM ไม่โหลด (ไม่มี store ระยะไกล): null ไม่ error
  assert.equal(env.ctx("p=finishing").bomRodLot("FN-X"), null);
  assert.equal(env.ctx("p=finishing").bomRodLot(""), null);
});

// งาน QA ย้ายไปโมดูล QA (#/qa · โรงงานขั้น 5): ลิงก์เก่า p=quality / p=spc / p=trace พาไปแท็บเดียวกัน · ผู้ที่เปิดโมดูล QA ไม่ได้เห็นข้อความบรรทัดเดียว (รูปแบบเดียวกับ p=rbstore → p=warehouse)
test("the old quality, spc and trace links redirect to the matching #/qa tab; roles that cannot open #/qa get one line instead of a second copy of the page", async () => {
  const env = load();
  env.store.setUser("U01");
  const routeUrl = (route, query = {}) => { const params = new URLSearchParams(); for (const [key, value] of Object.entries(query)) if (value !== null && value !== undefined && value !== "") params.set(key, String(value)); const textOf = params.toString(); return `#/${route}${textOf ? `?${textOf}` : ""}`; };
  env.context.MNP_FACTORY = { canOpenDeptModule: (_employee, dept, code) => dept === "QA" && code === "FACTORY_QA", routeUrl };
  const cases = [["p=quality", "#/qa"], ["p=quality&tab=hold", "#/qa"], ["p=quality&tab=records", "#/qa?tab=records"], ["p=quality&tab=ncr", "#/qa?tab=ncr"], ["p=quality&tab=coa", "#/qa?tab=coa"],
    ["p=spc", "#/qa?tab=spc"], ["p=spc&ch=cu.temp", "#/qa?tab=spc&ch=cu.temp"], ["p=trace", "#/qa?tab=trace"], ["p=trace&q=FN-1", "#/qa?tab=trace&q=FN-1"]];
  for (const [query, target] of cases) {
    assert.equal(await env.render(query), "", `${query} draws nothing here`);
    assert.equal(env.log.hash, target, query);
  }
  // not allowed to open #/qa: one line that says where the work went, no table, no form, no button, no redirect
  env.context.MNP_FACTORY = { canOpenDeptModule: () => false, routeUrl };
  for (const query of ["p=quality", "p=spc", "p=trace&q=FN-1"]) {
    const html = await env.render(query);
    assert.match(html, /อยู่ที่โมดูลตรวจคุณภาพ \(QA\)/, query);
    assert.doesNotMatch(html, /<table|data-rf-form|data-rf-open="qcRecord"|rf-spc/, query);
    assert.equal(env.log.hash, `#/rubberflow?${query}`, `${query} stays where it is`);
  }
  // the menu has no entry for them any more, and an ordinary unknown page still goes home
  const sub = env.module.nav[0].subnav("rubberflow");
  assert.doesNotMatch(sub, /p=quality|p=spc|p=trace/);
  assert.match(sub, /p=ncr/);
  env.store.setUser("U05");
  assert.doesNotMatch(env.module.nav[0].subnav("rubberflow"), /p=ncr/, "a mixer does not answer NCRs");
});

test("the NCR page for RB lists only the open NCRs (cause and corrective / preventive form, no close form, no open button) and its menu number counts them", async () => {
  const env = load();
  const planner = env.store.data().users.find((row) => row.role === "planner");
  env.store.setUser(planner.id);
  const rb = env.store.user();
  assert.equal(env.context.MNP_RUBBERFLOW_STORE.canSee(rb, "ncr"), true, `${rb.role} sees the page`);
  const lot = env.store.data().lots[0];
  const open = env.store.run("createNcr", { title: "ผิวหยาบ", lotId: lot.id, stage: lot.stage, whys: ["ก"], containment: "ข" }).result;
  const closed = env.store.run("createNcr", { title: "ปิดแล้ว", lotId: lot.id, stage: lot.stage, whys: ["ก"], containment: "ข", corrective: "แก้", preventive: "กัน" }).result;
  assert.equal(env.store.run("closeNcr", { id: closed, verification: "ok" }).ok, true);
  const html = await env.render("p=ncr");
  assert.match(html, new RegExp(open));
  assert.doesNotMatch(html, new RegExp(closed));
  assert.match(html, /data-rf-form="updateNcr"/);
  assert.doesNotMatch(html, /data-rf-form="closeNcr"|data-rf-open="ncr"|data-rf-open="qcRecord"/);
  const count = env.module.nav[0].subnav("rubberflow").match(/p=ncr"[^>]*>[\s\S]*?<span class="rf-nav-count"[^>]*>(\d+)<\/span>/)?.[1];
  assert.equal(Number(count), env.store.data().ncrs.filter((ncr) => ncr.status === "open").length, "the number on the menu = the open NCRs");
  env.store.setUser("U01");
  assert.match(await env.render("p=ncr"), /ไม่มี NCR ที่รอ RB ตอบ|data-rf-form="updateNcr"/);
});

test("finishing page: the CoA button becomes a link to #/qa?tab=coa&lot= for roles that open the QA module and disappears for the others", async () => {
  const env = load();
  env.store.setUser("U01");
  const routeUrl = (route, query = {}) => `#/${route}?${new URLSearchParams(query).toString()}`;
  env.context.MNP_FACTORY = { canOpenDeptModule: () => true, routeUrl };
  const lot = env.store.data().lots.find((row) => row.stage === "finishing");
  const withLink = await env.render("p=finishing");
  assert.ok(withLink.includes(`href="#/qa?tab=coa&amp;lot=${lot.id}"`), "a link to the CoA of that lot in #/qa");
  assert.match(withLink, /<th[^>]*>CoA<\/th>/, "the CoA column exists for a user who can open QA");
  assert.doesNotMatch(withLink, /data-rf-open="coa"/, "no CoA dialog on the finishing page");
  env.context.MNP_FACTORY = { canOpenDeptModule: () => false, routeUrl };
  const without = await env.render("p=finishing");
  assert.doesNotMatch(without, /tab=coa|data-rf-open="coa"/, "RB sees the QC badge of the lot but no CoA");
  assert.doesNotMatch(without, /<th[^>]*>CoA<\/th>/, "and no empty CoA column");
});

test("weight recipes on the pages: the form is by weight for new recipes and weight recipes, a PHR recipe keeps its PHR form, the view groups lines by part with subtotals, and the requisition shows the four parts", async () => {
  const env = load();
  env.store.setUser("U01");
  const dialogs = env.context.MNP_RUBBERFLOW_DIALOGS;
  const blank = dialogs.createRecipe(env.ctx(), {}).html;
  assert.match(blank, /name="amount\[\]"[^>]*required/, "the amount of every line is required");
  assert.match(blank, /name="unit\[\]"/);
  assert.match(blank, /<option value="0" selected>ขั้นเตรียมวัตถุดิบ<\/option>[\s\S]*<option value="3">ขั้น 3<\/option>/, "four parts to choose from");
  assert.match(blank, /data-rf-batch-out/, "the batch weight is a read-out");
  assert.doesNotMatch(blank, /name="batchKg"|name="phr\[\]"/, "no typed batch weight and no PHR column");
  const phrEdit = dialogs.recipeEdit(env.ctx(), { id: "RC-EPDM-DS01" }).html;
  assert.match(phrEdit, /name="phr\[\]"/);
  assert.match(phrEdit, /name="batchKg"/);
  // ฉบับแก้ไขใหม่ของสูตร PHR: PHR ยังเป็นค่าตั้งต้น ส่วนแบบน้ำหนักซ่อนและปิดอยู่ (ไม่ถูกส่ง) จนกว่าจะเลือก (ทดสอบแยกด้านล่าง)
  assert.match(phrEdit, /<fieldset class="rf-mode-part" data-rf-mode-part="phr">[\s\S]*name="phr\[\]"[\s\S]*<\/fieldset><fieldset class="rf-mode-part" data-rf-mode-part="weight" hidden disabled>[\s\S]*name="amount\[\]"/, "an existing PHR recipe keeps the PHR form by default");
  const weightEdit = dialogs.recipeEdit(env.ctx(), { id: "DEMO-W01" }).html;
  assert.match(weightEdit, /name="amount\[\]"[^>]*value="350"[\s\S]*<option value="g" selected>g<\/option>/, "DM-CH-01 is shown as 350 g");
  assert.match(weightEdit, /name="amount\[\]"[^>]*value="11"/);
  assert.match(weightEdit, /ออกฉบับแก้ไขใหม่ของสูตร DEMO-W01/);
  // หน้าสูตร: ตารางต่อส่วนพร้อมผลรวม น้ำหนักในหน่วยที่กรอก บรรทัด 0 = ไม่ใส่
  const view = text(await env.render("p=recipes&sel=DEMO-W01"));
  assert.match(view, /ขั้นเตรียมวัตถุดิบ รวม 71 kg/);
  assert.match(view, /ขั้น 1 รวม 1.51 kg \(1,510 g\)/);
  assert.match(view, /ขั้น 2 รวม 2.68 kg \(2,680 g\)/);
  assert.match(view, /ขั้น 3 รวม 0.41 kg \(410 g\)/);
  assert.match(view, /DM-CH-01 เคมีสาธิต 01 [^ ]* ?350 g/);
  assert.match(view, /DM-CH-06 เคมีสาธิต 06[\s\S]*?ไม่ใส่/);
  assert.match(view, /น้ำหนักต่อชุดผสม 75.6 kg/);
  assert.doesNotMatch(view, /PHR รวม|undefined|NaN/);
  assert.match(text(await env.render("p=recipes&sel=RC-EPDM-DS01")), /PHR รวม/, "a PHR recipe page is unchanged");
  // ฟอร์มสูตรแบบน้ำหนักส่ง amount[] unit[] ผ่าน TRANSFORMS เป็น kg (g ÷ 1000)
  const form = { ...env.root, dataset: { rfForm: "createRecipe", rfSuccess: "ok" }, handlers: {}, __values: {
    id: "B-FORM-01", productCode: "", uom: "m", yieldPerKg: "6", restHours: "4", dumpTol: "5",
    mixerTemp1: "80", dumpTemp1: "110", mixMin1: "3", mixerTemp2: "90", dumpTemp2: "130", mixMin2: "2",
    "materialCode[]": ["ZNO", "S-80", "STA"], "stage[]": ["0", "1", "3"], "amount[]": ["5", "200", "0"], "unit[]": ["kg", "g", "g"],
  } };
  form.addEventListener = (type, handler) => { form.handlers[type] = handler; };
  env.fakes["form[data-rf-form]"] = [form];
  await env.render("p=recipes");
  await form.handlers.submit({ preventDefault() {} });
  const made = env.store.data().recipes.find((row) => row.id === "B-FORM-01");
  assert.deepEqual(JSON.parse(JSON.stringify(made.items)), [
    { materialCode: "ZNO", stage: 0, kg: 5, unit: "kg", phr: 5 }, { materialCode: "S-80", stage: 1, kg: 0.2, unit: "g", phr: 0.2 }, { materialCode: "STA", stage: 3, kg: 0, unit: "g", phr: 0 },
  ]);
  assert.equal(made.batchKg, 5.2);
  assert.equal(made.stages.length, 2);
  delete env.fakes["form[data-rf-form]"];
  // ใบเบิกของ DEMO-W01: ตัวอย่างในหน้าต่างและรายละเอียดใบเบิกเรียกส่วนด้วยชื่อ บรรทัดไม่ใส่ไม่ถูกเบิก
  const now = Date.now();
  const open = (targetKg) => {
    const created = env.store.run("createOrder", { recipeId: "DEMO-W01", customer: "ลูกค้าทดสอบ", customerPo: "PO-W01", targetQty: 100, targetKg, startDate: now, dueDate: now + 86400000 });
    assert.equal(created.ok, true, created.error);
    assert.equal(env.store.run("setOrderStatus", { id: created.result, status: "released" }).ok, true);
    return created.result;
  };
  const previewOrder = open(75.6);
  const nodes = { "[data-rf-order]": { value: previewOrder, addEventListener() {} }, "[data-rf-batches]": { value: "" }, "[data-rf-submit]": { disabled: false }, "[data-rf-recipe-line]": {}, "[data-rf-preview]": {}, "[data-rf-shortage]": { innerHTML: "", addEventListener() {} } };
  dialogs.createRequisition(env.ctx()).bind({ querySelector: (selector) => nodes[selector] }, { openDialog() {} });
  assert.match(nodes["[data-rf-recipe-line]"].innerHTML, /น้ำหนักรวม 75.60 kg/);
  assert.match(nodes["[data-rf-preview]"].innerHTML, /DM-RUB-A[\s\S]*ขั้นเตรียมวัตถุดิบ/);
  assert.match(nodes["[data-rf-preview]"].innerHTML, /DM-CH-13[\s\S]*ขั้น 3/);
  assert.doesNotMatch(nodes["[data-rf-preview]"].innerHTML, /DM-CH-06|DM-CH-07/, "zero lines are not previewed");
  const made2 = env.store.run("createRequisition", { orderId: previewOrder });
  assert.equal(made2.ok, true, made2.error);
  const detail = await env.render(`p=requisition&sel=${made2.result}`);
  assert.match(text(detail), /ขั้นเตรียมวัตถุดิบ[\s\S]*ขั้น 1[\s\S]*ขั้น 2[\s\S]*ขั้น 3/);
  assert.doesNotMatch(detail, /DM-CH-06|ขั้น undefined|NaN/);
});

test("the weight recipe form asks only for the recipe code and the materials: new recipes get the default standards, a new revision carries the previous standards, and the standards dialog edits them without touching the items", async () => {
  const env = load();
  env.store.setUser("U01");
  const dialogs = env.context.MNP_RUBBERFLOW_DIALOGS;
  const plain = (value) => JSON.parse(JSON.stringify(value));
  const REMOVED = ["productCode", "uom", "batchKg", "yieldPerKg", "restHours", "dumpTol", "mixerTemp1", "dumpTemp1", "mixMin1", "mixerTemp2", "dumpTemp2", "mixMin2", "extrusionSpec", "phr[]"];
  const onlyCodeAndMaterials = (html) => {
    for (const name of REMOVED) assert.equal(html.includes(`name="${name}`), false, `no ${name} field`);
    assert.doesNotMatch(html, /รหัสสินค้า|หน่วยสินค้า|ผลผลิตต่อ|เวลาตาก|อุณหภูมิ|เวลาผสม|สเปกมิติ|ค่าเผื่อ/, "none of the removed labels");
    assert.match(html, /name="id"/);
    for (const name of ["materialCode[]", "stage[]", "amount[]", "unit[]"]) assert.ok(html.includes(`name="${name}"`), name);
    assert.match(html, /<strong[^>]*data-rf-batch-out><\/strong>/, "the batch weight is a read-out, not an input");
    assert.doesNotMatch(html, /<input[^>]*data-rf-batch-out/);
    assert.match(html, /data-rf-total/, "per-part totals sit under the table");
  };
  // สร้างใหม่: แค่รหัสสูตรกับวัตถุดิบ
  onlyCodeAndMaterials(dialogs.createRecipe(env.ctx(), {}).html);
  const submit = async (values, dataset = {}) => {
    const form = { ...env.root, dataset: { rfForm: values.rfForm ?? "createRecipe", rfSuccess: "ok", ...dataset }, handlers: {}, __values: { ...values } };
    delete form.__values.rfForm;
    form.addEventListener = (type, handler) => { form.handlers[type] = handler; };
    env.fakes["form[data-rf-form]"] = [form];
    await env.render("p=recipes");
    await form.handlers.submit({ preventDefault() {} });
    delete env.fakes["form[data-rf-form]"];
  };
  const recipe = (id, revision) => env.store.data().recipes.find((row) => row.id === id && (revision === undefined || row.revision === revision));
  await submit({ id: "RC-ONLY-01", "materialCode[]": ["ZNO", "S-80"], "stage[]": ["0", "2"], "amount[]": ["5", "300"], "unit[]": ["kg", "g"] });
  const made = recipe("RC-ONLY-01");
  assert.ok(made, env.log.toasts.at(-1)?.[0]);
  assert.equal(made.batchKg, 5.3, "the batch weight is computed from the materials");
  assert.deepEqual(plain(made.items), [{ materialCode: "ZNO", stage: 0, kg: 5, unit: "kg", phr: 5 }, { materialCode: "S-80", stage: 2, kg: 0.3, unit: "g", phr: 0.3 }]);
  assert.deepEqual([made.productCode, made.uom, made.yieldPerKg, made.restHours, made.dumpTol], ["", "m", 6, 4, 5]);
  assert.deepEqual(plain(made.stages), [{ stage: 1, mixerTemp: 80, dumpTemp: 110, mixMin: 3, restHours: 0 }, { stage: 2, mixerTemp: 90, dumpTemp: 130, mixMin: 2, restHours: 4 }]);
  assert.equal("extrusionSpec" in made, false);
  assert.equal(made.status, "draft");

  // ฉบับแก้ไขใหม่ของสูตรที่อนุมัติแล้ว (DEMO-W01: ค่ามาตรฐานไม่ใช่ค่าเริ่มต้น): ฟอร์มมีแค่รหัสสูตรกับวัตถุดิบ และค่ามาตรฐานตามฉบับเดิมทุกค่า
  const approved = recipe("DEMO-W01");
  const revisionHtml = dialogs.recipeEdit(env.ctx(), { id: "DEMO-W01" }).html;
  onlyCodeAndMaterials(revisionHtml);
  assert.match(revisionHtml, /ออกฉบับแก้ไขใหม่ของสูตร DEMO-W01/);
  await submit({ rfForm: "saveRecipe", id: "DEMO-W01", "materialCode[]": ["DM-RUB-A", "DM-CH-01"], "stage[]": ["0", "1"], "amount[]": ["12", "400"], "unit[]": ["kg", "g"] });
  const next = recipe("DEMO-W01", approved.revision + 1);
  assert.ok(next, env.log.toasts.at(-1)?.[0]);
  assert.equal(next.status, "draft");
  assert.equal(next.batchKg, 12.4);
  assert.deepEqual(plain(next.stages), plain(approved.stages).map((row, index, all) => ({ ...row, restHours: index === all.length - 1 ? approved.restHours : 0 })), "stage standards carried over");
  assert.deepEqual([next.productCode, next.uom, next.yieldPerKg, next.restHours, next.dumpTol], [approved.productCode, approved.uom, approved.yieldPerKg, approved.restHours, approved.dumpTol]);
  assert.equal(next.dumpTol, 6, "not the default");
  assert.equal(recipe("DEMO-W01", approved.revision).status, "approved", "the approved revision is untouched");

  // แก้ร่างต่อ: ค่ามาตรฐานของร่างเองคงเดิม (ไม่กลับเป็นค่าเริ่มต้น)
  await submit({ rfForm: "saveRecipe", id: "DEMO-W01", "materialCode[]": ["DM-RUB-A"], "stage[]": ["0"], "amount[]": ["20"], "unit[]": ["kg"] });
  assert.equal(recipe("DEMO-W01", approved.revision + 1).batchKg, 20);
  assert.deepEqual(plain(recipe("DEMO-W01", approved.revision + 1).stages), plain(next.stages));

  // ปุ่ม "ค่ามาตรฐานการผสม": เฉพาะร่างสูตรแบบน้ำหนักของผู้แก้สูตรได้
  assert.doesNotMatch(await env.render("p=recipes&sel=DEMO-W01"), /data-rf-open="recipeStandards"/, "the approved revision has no standards button");
  const draftView = await env.render(`p=recipes&sel=DEMO-W01&rev=${approved.revision + 1}`);
  assert.match(draftView, /data-rf-open="recipeStandards"[^>]*>[^<]*ค่ามาตรฐานการผสม</);
  assert.doesNotMatch(await env.render("p=recipes&sel=RC-EPDM-DS01"), /data-rf-open="recipeStandards"/, "no button on an approved or PHR recipe");
  assert.equal(dialogs.recipeStandards(env.ctx(), { id: "RC-EPDM-DS01" }), null);
  const standards = dialogs.recipeStandards(env.ctx(), { id: "DEMO-W01" }).html;
  for (const name of ["productCode", "uom", "yieldPerKg", "dumpTol", "mixerTemp1", "dumpTemp1", "mixMin1", "restHours1", "mixerTemp2", "dumpTemp2", "mixMin2", "restHours2"]) assert.ok(standards.includes(`name="${name}"`), name);
  for (const name of ["materialCode[]", "amount[]", "batchKg", "id", "extrusionSpec.thickness.target"]) assert.equal(standards.includes(`name="${name}"`), false, `${name} is not in the standards dialog`);
  assert.match(standards, /name="dumpTemp1"[^>]*value="115"/);
  assert.match(standards, /\(จำเป็น\)/, "required marks stay");
  const args = JSON.parse(standards.match(/data-rf-args="([^"]*)"/)[1].replaceAll("&quot;", '"'));
  const before = plain(recipe("DEMO-W01", approved.revision + 1).items);
  await submit({ rfForm: "saveRecipe", productCode: "FG-77", uom: "pcs", yieldPerKg: "7.5", restHours: "6", dumpTol: "3", mixerTemp1: "82", dumpTemp1: "118", mixMin1: "4", mixerTemp2: "92", dumpTemp2: "141", mixMin2: "3" }, { rfArgs: JSON.stringify(args) });
  const edited = recipe("DEMO-W01", approved.revision + 1);
  assert.deepEqual([edited.productCode, edited.uom, edited.yieldPerKg, edited.restHours, edited.dumpTol], ["FG-77", "pcs", 7.5, 6, 3]);
  assert.deepEqual(plain(edited.stages), [{ stage: 1, mixerTemp: 82, dumpTemp: 118, mixMin: 4 }, { stage: 2, mixerTemp: 92, dumpTemp: 141, mixMin: 3 }]);
  assert.deepEqual(plain(edited.items), before, "the items are untouched");
  assert.equal(edited.batchKg, 20);
  assert.equal(edited.revision, approved.revision + 1, "same draft, no new revision");
  assert.equal(edited.status, "draft");
  // ค่าที่ผิดช่วงยังถูก action ปฏิเสธ (ไม่ผ่อนกติกา)
  await submit({ rfForm: "saveRecipe", productCode: "", uom: "m", yieldPerKg: "9", restHours: "4", dumpTol: "5", mixerTemp1: "80", dumpTemp1: "", mixMin1: "3", mixerTemp2: "90", dumpTemp2: "130", mixMin2: "2" }, { rfArgs: JSON.stringify(args) });
  assert.match(env.log.toasts.at(-1)[0], /อุณหภูมิปล่อยยาง ขั้น 1/);
  assert.equal(recipe("DEMO-W01", approved.revision + 1).yieldPerKg, 7.5);
});

test("a new revision of a PHR recipe can switch to the weight form: one choice outside the form, starting weights converted from PHR, standards carried over, and weight never goes back to PHR", async () => {
  const env = load();
  env.store.setUser("U01");
  const dialogs = env.context.MNP_RUBBERFLOW_DIALOGS;
  const plain = (value) => JSON.parse(JSON.stringify(value));
  const recipe = (id, revision) => env.store.data().recipes.find((row) => row.id === id && (revision === undefined || row.revision === revision));
  // ฉบับแก้ไขใหม่ของ RC-EPDM-DS01 (PHR รวม 280 · ชุดผสม 60 kg): ตัวเลือกรูปแบบสูตรอยู่นอกฟอร์ม PHR เลือกไว้ก่อน
  const html = dialogs.recipeEdit(env.ctx(), { id: "RC-EPDM-DS01" }).html;
  const choice = html.slice(0, html.indexOf("<form"));
  assert.match(choice, /<legend>รูปแบบสูตร<\/legend>/);
  assert.match(choice, /name="rfRecipeMode" value="phr" checked> <span>PHR \(เดิม\)<\/span>/);
  assert.match(choice, /name="rfRecipeMode" value="weight"> <span>น้ำหนักต่อชุดผสม<\/span>/);
  assert.equal((html.match(/name="rfRecipeMode"/g) ?? []).length, 2, "the choice is outside the form, so it is never sent with the recipe");
  // ส่วนแบบน้ำหนักเริ่มจาก kg = phr ÷ 280 × 60 (ขั้นเดิม · หน่วย kg) ให้แก้ต่อแทนพิมพ์ใหม่
  const weightPart = html.slice(html.indexOf('data-rf-mode-part="weight"'));
  const amounts = [...weightPart.matchAll(/name="amount\[\]"[^>]*value="([^"]*)"/g)].map((match) => match[1]);
  assert.deepEqual(amounts, ["21.4286", "19.2857", "10.7143", "6.4286", "1.0714", "0.2143", "0.3214", "0.2143", "0.3214"]);
  assert.doesNotMatch(weightPart, /<option value="g" selected>/, "every converted line is in kg");
  assert.match(weightPart, /<option value="2" selected>ขั้น 2<\/option>/, "the stage is kept");
  assert.doesNotMatch(weightPart, /name="phr\[\]"|name="batchKg"/);

  // เลือก "น้ำหนักต่อชุดผสม": ส่วนแบบน้ำหนักเปิด ส่วน PHR ซ่อนและปิด · บรรทัดแปลงจาก PHR ที่กรอกอยู่ตอนนั้น (แก้ PHR แล้วค่อยเปลี่ยนก็ได้ค่าใหม่)
  const el = (extra = {}) => ({ handlers: {}, hidden: false, disabled: false, value: "", textContent: "", innerHTML: "", addEventListener(type, handler) { (this.handlers[type] ??= []).push(handler); }, ...extra });
  const phrRow = (code, stage, phr) => {
    const cells = { 'select[name="materialCode[]"]': el({ value: code }), 'select[name="stage[]"]': el({ value: String(stage) }), 'input[name="phr[]"]': el({ value: String(phr) }), "[data-rf-kg]": el(), "[data-rf-remove]": el() };
    return el({ querySelector: (selector) => cells[selector] ?? null });
  };
  const phrRows = [phrRow("EPDM-55", 1, 100), phrRow("ZNO", 1, 20), phrRow("S-80", 2, 0)];
  const scope = (nodes, extra) => el({ querySelector: (selector) => nodes[selector] ?? null, ...extra });
  const phrNodes = { "[data-rf-items]": el({ querySelectorAll: () => phrRows }), "[data-rf-total]": el(), "[data-rf-batch]": el({ value: "48" }), "[data-rf-add]": el() };
  const weightBody = el({ querySelectorAll: () => [] });
  const weightNodes = { "[data-rf-items]": weightBody, "[data-rf-total]": el(), "[data-rf-batch-out]": el(), "[data-rf-add]": el() };
  const parts = { phr: scope(phrNodes), weight: scope(weightNodes, { hidden: true, disabled: true }) };
  const radios = [el({ value: "phr", checked: true }), el({ value: "weight", checked: false })];
  const dialog = { querySelector: (selector) => (selector === '[data-rf-mode-part="phr"]' ? parts.phr : selector === '[data-rf-mode-part="weight"]' ? parts.weight : null), querySelectorAll: (selector) => (selector === 'input[name="rfRecipeMode"]' ? radios : []) };
  dialogs.recipeEdit(env.ctx(), { id: "RC-EPDM-DS01" }).bind(dialog);
  const choose = (index) => { radios.forEach((radio, at) => { radio.checked = at === index; }); radios[index].handlers.change.forEach((handler) => handler()); };
  choose(1);
  assert.deepEqual([parts.weight.hidden, parts.weight.disabled, parts.phr.hidden, parts.phr.disabled], [false, false, true, true]);
  // PHR รวม 120 · ชุดผสม 48 kg: EPDM-55 40 kg · ZNO 8 kg · S-80 (PHR 0) ไม่ยกมา
  assert.deepEqual([...weightBody.innerHTML.matchAll(/name="amount\[\]"[^>]*value="([^"]*)"/g)].map((match) => match[1]), ["40", "8"]);
  assert.doesNotMatch(weightBody.innerHTML, /S-80" selected/);
  choose(0);
  assert.deepEqual([parts.weight.hidden, parts.weight.disabled, parts.phr.hidden, parts.phr.disabled], [true, true, false, false], "back to PHR before saving is still possible");

  // บันทึกเป็นแบบน้ำหนัก: ฉบับใหม่เป็นร่างแบบน้ำหนัก ค่ามาตรฐานการผสมและรหัสสินค้าตามฉบับเดิม · ฉบับเดิมไม่ถูกแตะ
  const approved = plain(recipe("RC-EPDM-DS01"));
  const form = { ...env.root, dataset: { rfForm: "saveRecipe", rfSuccess: "ok" }, handlers: {}, __values: { id: "RC-EPDM-DS01", "materialCode[]": ["EPDM-55", "CB-N550", "S-80"], "stage[]": ["0", "1", "3"], "amount[]": ["21.4286", "19.2857", "320"], "unit[]": ["kg", "kg", "g"] } };
  form.addEventListener = (type, handler) => { form.handlers[type] = handler; };
  env.fakes["form[data-rf-form]"] = [form];
  await env.render("p=recipes");
  await form.handlers.submit({ preventDefault() {} });
  delete env.fakes["form[data-rf-form]"];
  const next = recipe("RC-EPDM-DS01", approved.revision + 1);
  assert.ok(next, env.log.toasts.at(-1)?.[0]);
  assert.equal(env.context.MNP_RUBBERFLOW_RULES.isWeightRecipe(next), true, "the new revision is in weight mode");
  assert.equal(next.status, "draft");
  assert.equal(next.batchKg, 41.0343);
  assert.deepEqual([next.productCode, next.uom, next.yieldPerKg, next.restHours, next.dumpTol], [approved.productCode, approved.uom, approved.yieldPerKg, approved.restHours, approved.dumpTol]);
  assert.deepEqual(plain(next.stages), approved.stages.map((row, index) => ({ ...row, restHours: index === approved.stages.length - 1 ? approved.restHours : 0 })), "the single rest of the old recipe is the rest after its last step");
  assert.equal(env.context.MNP_RUBBERFLOW_RULES.isWeightRecipe(recipe("RC-EPDM-DS01", approved.revision)), false, "the approved PHR revision is untouched");
  // ร่างแบบน้ำหนักแก้ต่อเป็นน้ำหนัก ไม่มีตัวเลือกรูปแบบ (ไม่มีทางกลับเป็น PHR) · ฉบับแก้ไขใหม่ของสูตรแบบน้ำหนักก็ไม่มี
  for (const id of ["RC-EPDM-DS01", "DEMO-W01"]) {
    const edit = dialogs.recipeEdit(env.ctx(), { id }).html;
    assert.doesNotMatch(edit, /rfRecipeMode|data-rf-mode-part|name="phr\[\]"/, `${id}: weight never goes back to PHR`);
    assert.match(edit, /name="amount\[\]"/);
  }
  // ร่างของสูตร PHR แก้ต่อเป็น PHR (ไม่มีตัวเลือก) · สร้างสูตรใหม่ไม่มีตัวเลือก
  const phrDraft = { ...env.root, dataset: { rfForm: "saveRecipe", rfSuccess: "ok" }, handlers: {}, __values: { id: "RC-NBR-OR02", productCode: "OR-4030", uom: "pcs", batchKg: "40", yieldPerKg: "240", restHours: "4", dumpTol: "5", mixerTemp1: "80", dumpTemp1: "110", mixMin1: "3", mixerTemp2: "90", dumpTemp2: "130", mixMin2: "2", "materialCode[]": ["NBR-33", "ZNO"], "phr[]": ["100", "5"], "stage[]": ["1", "1"] } };
  phrDraft.addEventListener = (type, handler) => { phrDraft.handlers[type] = handler; };
  env.fakes["form[data-rf-form]"] = [phrDraft];
  await env.render("p=recipes");
  await phrDraft.handlers.submit({ preventDefault() {} });
  delete env.fakes["form[data-rf-form]"];
  assert.ok(env.store.data().recipes.some((row) => row.id === "RC-NBR-OR02" && row.status === "draft"), env.log.toasts.at(-1)?.[0]);
  const draftEdit = dialogs.recipeEdit(env.ctx(), { id: "RC-NBR-OR02" }).html;
  assert.match(draftEdit, /แก้ร่างสูตร RC-NBR-OR02/);
  assert.match(draftEdit, /name="phr\[\]"/);
  assert.doesNotMatch(draftEdit, /rfRecipeMode|name="amount\[\]"/, "editing a PHR draft keeps PHR");
  assert.doesNotMatch(dialogs.createRecipe(env.ctx(), {}).html, /rfRecipeMode/);
});

// ---------- batch 1: แก้ไข / ยกเลิกรายการที่บันทึกแล้ว และงานเก็บกวาดต้นแบบ ----------
test("batch 1: the RB head sees แก้ไข / ยกเลิก in the existing action area of station lots, transfers and requisitions; others see nothing new; cancelled rows are struck through and out of totals and pickers", async () => {
  const env = load();
  env.store.setUser("U01"); // โหมดสาธิต: ผู้ดูแล / ผู้จัดการแทนหัวหน้า RB (CAN.fixRecord)
  const A = env.context.MNP_RUBBERFLOW_ACTIONS;
  const R = env.context.MNP_RUBBERFLOW_RULES;
  const data = env.store.data();
  const sendable = data.lots.find((lot) => lot.stage === "extrusion" && A.transferableQty(lot, Date.now()) > 0) ?? data.lots.find((lot) => A.transferableQty(lot, Date.now()) > 0);
  const transferId = env.store.run("createTransfer", { lotId: sendable.id, qty: A.transferableQty(sendable, Date.now()) }).result;
  const page = await env.render(`p=${sendable.stage}`);
  assert.match(page, new RegExp(`data-rf-open="lotFix" data-rf-args="${escapeHtml(JSON.stringify({ lotId: sendable.id })).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`), "edit sits in the lot's own action area");
  assert.match(page, new RegExp(`disabled title="ทำรายการไม่ได้ เพราะใบส่งมอบ ${transferId} ใช้ล็อตนี้อยู่`), "cancel is disabled with the reason in its title when a transfer uses the lot");
  const wipBefore = await env.render("p=wip&tab=all");
  assert.match(wipBefore, /data-rf-open="transferFix"/);
  assert.ok(env.store.run("cancelTransfer", { id: transferId, reason: "ส่งผิด" }).ok);
  const wip = await env.render("p=wip&tab=all");
  assert.match(wip, new RegExp(`<s><span class="rf-mono">${transferId}</span></s>`), "a cancelled transfer is struck through");
  assert.match(wip, /title="ยกเลิกโดย [^"]*: ส่งผิด"/, "the cancel reason is in the title");
  assert.match(wip, /<summary>ยกเลิกแล้ว<\/summary>/, "the cancel note sits in the row's fold-out history");
  assert.equal(R.activeData(env.store.data()).transfers.some((row) => row.id === transferId), false);
  assert.equal(env.ctx().data.transfers.some((row) => row.id === transferId), false, "pages read the active data");
  assert.equal(env.ctx().allData.transfers.some((row) => row.id === transferId), true, "the struck-through list reads all data");
  // ล็อตที่ถูกยกเลิก: ขีดฆ่า ไม่มีปุ่ม ไม่อยู่ในยอดสะสมของสถานี
  const lot = env.store.data().lots.find((row) => row.id === sendable.id);
  const before = env.ctx().data.lots.filter((row) => row.stage === lot.stage).reduce((sum, row) => sum + row.goodQty, 0);
  assert.ok(env.store.run("cancelLot", { lotId: lot.id, reason: "บันทึกซ้ำ" }).ok, "nothing uses the lot after its transfer was cancelled");
  const after = env.ctx().data.lots.filter((row) => row.stage === lot.stage).reduce((sum, row) => sum + row.goodQty, 0);
  assert.ok(Math.abs(before - lot.goodQty - after) < 1e-6, "the stage total drops by the cancelled lot");
  const station = await env.render(`p=${lot.stage}`);
  assert.match(station, new RegExp(`<s><span class="rf-mono">${lot.id}</span></s>`));
  assert.doesNotMatch(station, new RegExp(`data-rf-open="transfer" data-rf-args="[^"]*${lot.id}`), "no send button on a cancelled lot");
  // ใบเบิก: ยกเลิกอย่างเดียว (ไม่มีแก้ไข)
  const issued = env.store.data().requisitions.find((row) => row.status === "issued");
  const requisition = await env.render(`p=requisition&sel=${issued.id}`);
  assert.match(requisition, /data-rf-open="requisitionCancel"/);
  assert.doesNotMatch(requisition, /data-rf-open="requisitionFix"/);
  // พนักงานผสมยาง (ไม่ใช่หัวหน้า): ไม่มีปุ่มใหม่เลย
  env.store.setUser("U05");
  for (const query of ["p=mixing", `p=requisition&sel=${issued.id}`, "p=wip&tab=all"]) assert.doesNotMatch(await env.render(query), /data-rf-open="(lotFix|lotCancel|transferFix|transferCancel|requisitionCancel)"|>ยกเลิก<\/button>/, query);
});

test("batch 1: prototype leftovers are gone (silent machine / shift defaults, fake company lines, the fixed SPC recipe, metres-only output) and the finishing form asks for the scrap reason", async () => {
  const env = load();
  env.store.setUser("U01");
  // เครื่องเติมให้ตามขั้น (เจ้าของ 2026-12-25) ชื่อตรงกับใบมาตรฐาน ไม่ใช่เครื่องสมมติของต้นแบบ
  const mixing = await env.render("p=mixing");
  assert.match(mixing, /<select[^>]*data-k="machine"[^>]*><option value="">[^<]*<\/option><option value="เครื่องตียาง Auto" selected>เครื่องตียาง Auto<\/option><option value="Auto เล็ก">Auto เล็ก<\/option><option value="2 ลูกกลิ้ง">2 ลูกกลิ้ง<\/option><\/select>/);
  // ป้ายและ CoA ไม่พิมพ์ชื่อบริษัทสมมติ
  const tag = env.context.MNP_RUBBERFLOW_DIALOGS.tag(env.ctx(), { kind: "lot", id: env.store.data().lots[0].id });
  assert.doesNotMatch(tag?.html ?? "", /รับเบอร์โฟลว์|นิคมอุตสาหกรรมตัวอย่าง/);
  assert.doesNotMatch(fs.readFileSync("modules/rubberflow-documents.js", "utf8"), /รับเบอร์โฟลว์ อินดัสทรี|นิคมอุตสาหกรรมตัวอย่าง/);
  // SPC การผสม: หนึ่งกราฟต่อสูตรที่มีล็อตผสม สเปก = ค่าที่ล็อตใช้ ± dumpTol ของสูตรนั้น (ไม่ผูกสูตรตัวอย่าง) · ใบไม่ให้ขั้น 2 = ขั้น 1
  const R = env.context.MNP_RUBBERFLOW_RULES;
  const data = env.ctx().data;
  const chars = env.context.MNP_RUBBERFLOW_VIEWS.quality.spcChars(R, data).filter((row) => row.id.startsWith("mx.dump"));
  const mixed = [...new Set(data.lots.filter((lot) => lot.stage === "mixing").map((lot) => lot.recipeId))];
  assert.ok(chars.length >= 1);
  assert.deepEqual([...new Set(chars.map((row) => row.id.split(".")[2]))].sort(), mixed.sort());
  for (const row of chars) {
    const recipe = R.currentRecipe(data.recipes, row.id.split(".")[2]);
    assert.equal(row.spec.tol, recipe.dumpTol);
    assert.ok(row.label.includes(recipe.id));
  }
  // ผลผลิตรายวันแยกหน่วย: ทุกหน่วยของล็อตตกแต่ง ไม่ใช่เฉพาะเมตร · ล็อตที่ยกเลิกไม่นับ
  const DAY = R.DAY;
  const start = new Date(2026, 10, 1).getTime();
  const lots = [
    { stage: "finishing", uom: "m", goodQty: 10, createdAt: start + 1 }, { stage: "finishing", uom: "pcs", goodQty: 30, createdAt: start + 2 },
    { stage: "finishing", uom: "rod", goodQty: 5, createdAt: start + DAY + 1 }, { stage: "finishing", uom: "pcs", goodQty: 99, createdAt: start + 3, cancelled: { reason: "x" } },
    { stage: "curing", uom: "m", goodQty: 50, createdAt: start + 4 },
  ];
  const out = JSON.parse(JSON.stringify(R.dailyOutputByUnit(lots, [start, start + DAY])));
  assert.deepEqual(out.units, ["pcs", "m", "rod"]);
  assert.deepEqual(out.byUnit, { m: [10, 0], pcs: [30, 0], rod: [0, 5] });
  const dashboard = await env.render("");
  assert.match(dashboard, /ผลผลิตสำเร็จรูปและอัตราได้ของดีรายวัน/);
  assert.doesNotMatch(dashboard, /ผลผลิตสำเร็จรูป \(เมตร\)/);
});

// ---------- QR บนป้าย: ลิงก์ …#/rubberflow?scan=<รหัส> (ดูอย่างเดียว) ----------
test("the traveler tag carries a QR of the scan link next to the Code 39 barcode", () => {
  const env = load();
  env.store.setUser("U01");
  const box = env.store.data().fgBoxes[0].id;
  const html = env.context.MNP_RUBBERFLOW_DIALOGS.tag(env.ctx(), { kind: "box", id: box }).html;
  assert.match(html, /<div class="rf-tag-qr"><svg[^>]*>[\s\S]*<\/svg><\/div>/, "QR from vendor/qrcode-generator");
  assert.match(html, /<div class="rf-tag-barcode"><svg class="rf-barcode"/, "Code 39 stays for handheld scanners");
  // QR เก็บลิงก์เต็มของหน้านี้ (ต้นทาง + path + #/rubberflow?scan=<รหัส>)
  const made = [];
  const real = env.context.qrcode;
  env.context.qrcode = (type, level) => { const qr = real(type, level); const add = qr.addData.bind(qr); qr.addData = (text) => { made.push([text, level]); add(text); }; return qr; };
  env.context.MNP_RUBBERFLOW_DIALOGS.tag(env.ctx(), { kind: "box", id: box });
  env.context.qrcode = real;
  assert.deepEqual(made, [[`https://pilot.example/MNP_SYSTEM/#/rubberflow?scan=${encodeURIComponent(box)}`, "M"]]);
});

test("a scan link opens the scan dialog once for RubberFlow users and drops scan= from the history entry", async () => {
  const env = load();
  env.store.setUser("U01");
  const box = env.store.data().fgBoxes[0].id;
  await env.render(`scan=${encodeURIComponent(box)}`);
  assert.equal(env.log.replaced.length, 1, "location.replace: Back does not return to the scan link");
  assert.equal(env.log.hash, "#/rubberflow");
  await env.module.pages.rubberflow(new URLSearchParams(""));
  const scans = env.log.dialogs.filter((html) => html.includes('data-rf-dialog="scan"'));
  assert.equal(scans.length, 1, "opened once, not on every repaint");
  assert.match(scans[0], new RegExp(`value="${box}"`));
  assert.match(scans[0], /กล่องสินค้าสำเร็จรูป/);
  await env.module.pages.rubberflow(new URLSearchParams(""));
  assert.equal(env.log.dialogs.filter((html) => html.includes('data-rf-dialog="scan"')).length, 1);
});

test("a pending scan is dropped when the user has moved to another page", async () => {
  const env = load();
  env.store.setUser("U01");
  await env.render(`scan=${encodeURIComponent(env.store.data().fgBoxes[0].id)}`);
  await env.render("p=orders"); // ไปหน้าอื่นก่อนที่ dialog จะเปิด
  await env.render("");
  assert.equal(env.log.dialogs.filter((html) => html.includes('data-rf-dialog="scan"')).length, 0);
});

test("staff who cannot open RubberFlow go to the record in their own module, or get a message", async () => {
  const routeUrl = (path, query) => { const text = new URLSearchParams(Object.entries(query ?? {}).filter(([, value]) => value)).toString(); return `#/${path}${text ? `?${text}` : ""}`; };
  const asDept = (dept) => {
    const env = load();
    env.context.state.employee = { isSandbox: true, role: { code: "staff" }, department: { code: dept } };
    env.context.MNP_FACTORY = { routeUrl, canOpenDeptModule: (employee, target) => String(employee?.department?.code) === target };
    return env;
  };
  const data = load().store.data();
  const box = data.fgBoxes[0];
  const wh = asDept("WH");
  await wh.render(`scan=${encodeURIComponent(box.id)}`);
  assert.equal(wh.log.hash, routeUrl("wh", { lot: box.lotId }), "box → WH lot page");
  assert.equal(wh.log.replaced.length, 1);
  const lot = data.lots[0];
  const qa = asDept("QA");
  await qa.render(`scan=${encodeURIComponent(lot.id)}`);
  assert.equal(qa.log.hash, routeUrl("qa", { tab: "trace", q: lot.id }), "lot → QA trace");
  // SR เปิดหน้าของล็อตในโมดูลอื่นไม่ได้ / รหัสที่ไม่มี: ข้อความ ไม่พาไปไหน
  const messages = [];
  const sr = asDept("SR");
  sr.context.renderNotFound = (message) => { messages.push(message); };
  await sr.render(`scan=${encodeURIComponent(lot.id)}`);
  await sr.render("scan=NOPE-1");
  await sr.render(`scan=${encodeURIComponent(XSS)}`);
  assert.deepEqual(messages, [`บัญชีนี้เปิดรายการ ${lot.id} ไม่ได้`, "ไม่พบรหัส “NOPE-1” ในระบบ", `ไม่พบรหัส “${XSS}” ในระบบ`], "renderNotFound escapes the message itself");
  assert.equal(sr.log.replaced.length, 0);
});

test("after login the app keeps a deep link the user opened, except the home page and the password setup page", () => {
  const app = fs.readFileSync("app.js", "utf8").replace(/\r\n/g, "\n");
  const start = app.indexOf("function keepsDeepLinkAfterLogin(");
  const source = app.slice(start, app.indexOf("\n}\n", start) + 2);
  const context = vm.createContext({});
  vm.runInContext(`${source}\nthis.keep = keepsDeepLinkAfterLogin;`, context);
  for (const hash of ["#/rubberflow?scan=BOX-1", "#/wh?lot=FN-1", "#/requests?id=5"]) assert.equal(context.keep(hash), true, hash);
  for (const hash of ["", "#", "#/", "#/dashboard", "#/dashboard?x=1", "#/set-password?token=abc", "#//evil.example", "#/?x"]) assert.equal(context.keep(hash), false, hash);
  assert.match(app, /if \(!keepsDeepLinkAfterLogin\(location\.hash\)\) go\(homePath\(\)\);\s*await renderRoute\(\);\s*focusRouteStart\(/);
});

// ---------- กล้องในหน้าต่างสแกน: ทุกเบราว์เซอร์ (BarcodeDetector หรือ jsQR + Code 39 · modules/rubberflow-scanner.js) ----------
// dialog สแกนที่ผูก event แล้ว กับช่องที่ bind ใช้จริง · click() = กดปุ่มเปิดกล้อง
function scanDialog(env, code = "") {
  const made = env.context.MNP_RUBBERFLOW_DIALOGS.scan(env.ctx(), { code });
  const el = (extra = {}) => ({ handlers: {}, hidden: false, innerHTML: "", textContent: "", value: "", addEventListener(type, handler) { this.handlers[type] = handler; }, querySelectorAll: () => [], querySelector: () => null, ...extra });
  const video = el({ srcObject: null, played: 0, async play() { this.played += 1; }, videoWidth: 640, videoHeight: 480 });
  const cameraBox = el({ hidden: true, querySelector: (selector) => (selector === "video" ? video : null) });
  const input = el({ value: code });
  const form = el({ querySelector: (selector) => (selector === '[name="code"]' ? input : null) });
  const result = el();
  const camera = el({ textContent: "เปิดกล้อง" });
  const parts = { "[data-rf-scan-form]": form, "[data-rf-scan-result]": result, "[data-rf-camera-box]": cameraBox, "[data-rf-camera]": camera };
  const dialog = el({ isConnected: true, open: true, close() { this.open = false; this.handlers.close?.(); }, querySelector: (selector) => parts[selector] ?? null });
  made.bind(dialog, env.ctx());
  return { made, dialog, input, result, cameraBox, camera, video, form, click: () => camera.handlers.click({ currentTarget: camera }) };
}
// สตรีมกล้องจำลอง: นับว่าปิดทุก track แล้วหรือยัง
function fakeStream() {
  const track = { stopped: false, stop() { this.stopped = true; } };
  return { track, getTracks: () => [track] };
}

test("the scan dialog always offers เปิดกล้อง, even where the browser has no BarcodeDetector, and opens no camera by itself", () => {
  const env = load();
  env.store.setUser("U01");
  let asked = 0;
  env.context.navigator = { mediaDevices: { getUserMedia: async () => { asked += 1; return fakeStream(); } } };
  assert.equal(typeof env.context.BarcodeDetector, "undefined");
  const scan = scanDialog(env);
  assert.match(scan.made.html, /<button class="btn rf-btn secondary" type="button" data-rf-camera title="[^"]+">เปิดกล้อง<\/button>/);
  assert.match(scan.made.html, /<div data-rf-camera-box hidden><\/div>/);
  assert.equal(asked, 0, "the camera opens only when the button is pressed (owner, 2026-12-09)");
});

test("no camera API or a refused permission shows the existing warning and leaves no camera running", async () => {
  const env = load();
  env.store.setUser("U01");
  env.context.navigator = {};
  const none = scanDialog(env);
  await none.click();
  assert.match(none.cameraBox.innerHTML, /เปิดกล้องไม่ได้ \(ไม่ได้รับอนุญาตหรือไม่มีกล้อง\)/);
  assert.equal(none.camera.textContent, "เปิดกล้อง");

  env.context.navigator = { mediaDevices: { getUserMedia: async () => { throw Object.assign(new Error("denied"), { name: "NotAllowedError" }); } } };
  const denied = scanDialog(env);
  await denied.click();
  assert.match(denied.cameraBox.innerHTML, /เปิดกล้องไม่ได้/);
  assert.equal(denied.camera.textContent, "เปิดกล้อง");
});

test("a QR scanned by the browser's BarcodeDetector fills the box with the code from the link and shows the same result as typing it", async () => {
  const env = load();
  env.store.setUser("U01");
  const box = env.store.data().fgBoxes[0].id;
  const stream = fakeStream();
  env.context.navigator = { mediaDevices: { getUserMedia: async (constraints) => { assert.equal(constraints.video.facingMode, "environment"); return stream; } } };
  env.context.BarcodeDetector = class {
    static async getSupportedFormats() { return ["qr_code", "code_39"]; }
    async detect() { return [{ rawValue: `https://pilot.example/MNP_SYSTEM/#/rubberflow?scan=${encodeURIComponent(box)}` }]; }
  };
  const scan = scanDialog(env);
  await scan.click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(scan.input.value, box);
  const typed = scanDialog(env, box);
  assert.ok(scan.result.innerHTML.length > 0 && typed.made.html.includes(`<div data-rf-scan-result>${scan.result.innerHTML}</div>`), "same lookup as the text box");
  assert.match(scan.result.innerHTML, /กล่องสินค้าสำเร็จรูป/);
  assert.equal(stream.track.stopped, true, "camera closed after a hit");
  assert.equal(scan.cameraBox.hidden, true);
  assert.equal(scan.camera.textContent, "เปิดกล้อง");
});

test("without BarcodeDetector (iPhone Safari, Windows Edge) the frame is read by jsQR, and closing the dialog stops the camera", async () => {
  const env = load();
  env.store.setUser("U01");
  const lot = env.store.data().lots.find((row) => row.stage === "mixing").id;
  env.context.document.createElement = (tag) => {
    assert.equal(tag, "canvas");
    return { width: 0, height: 0, getContext: () => ({ drawImage() {}, getImageData: (x, y, width, height) => ({ data: new Uint8ClampedArray(width * height * 4), width, height }) }) };
  };
  let reads = 0;
  env.context.jsQR = (data, width, height) => { reads += 1; assert.equal(data.length, width * height * 4); return { data: `https://pilot.example/MNP_SYSTEM/#/rubberflow?scan=${lot}` }; };
  const stream = fakeStream();
  env.context.navigator = { mediaDevices: { getUserMedia: async () => stream } };
  const scan = scanDialog(env);
  await scan.click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(reads, 1);
  assert.equal(scan.input.value, lot);
  assert.match(scan.result.innerHTML, /ล็อตงานระหว่างผลิต/);
  assert.equal(stream.track.stopped, true);

  // ยังไม่เจอรหัส: ปิด dialog = ปิดกล้อง และกดปุ่มอีกครั้ง = ปิดกล้อง
  env.context.jsQR = () => null;
  env.context.setTimeout = () => 0;
  const idle = fakeStream();
  env.context.navigator = { mediaDevices: { getUserMedia: async () => idle } };
  const open = scanDialog(env);
  await open.click();
  assert.equal(open.camera.textContent, "ปิดกล้อง");
  assert.equal(open.video.played, 1);
  open.dialog.close();
  assert.equal(idle.track.stopped, true);
  const again = fakeStream();
  env.context.navigator = { mediaDevices: { getUserMedia: async () => again } };
  const toggle = scanDialog(env);
  await toggle.click();
  await toggle.click();
  assert.equal(again.track.stopped, true);
  assert.equal(toggle.camera.textContent, "เปิดกล้อง");
  assert.equal(toggle.cameraBox.hidden, true);
});

test("asks for a sharp picture, and a video that will not play shows the warning and lets the next press try again", async () => {
  const env = load();
  env.store.setUser("U01");
  const asked = [];
  env.context.BarcodeDetector = class { static async getSupportedFormats() { return ["qr_code"]; } async detect() { return []; } };
  env.context.navigator = { mediaDevices: { getUserMedia: async (constraints) => { const stream = fakeStream(); asked.push([constraints, stream]); return stream; } } };
  const scan = scanDialog(env);
  scan.video.play = async () => { throw new Error("NotAllowedError"); };
  await scan.click();
  assert.equal(asked[0][0].video.width.ideal, 1920);
  assert.equal(asked[0][0].video.height.ideal, 1080);
  assert.equal(asked[0][1].track.stopped, true);
  assert.match(scan.cameraBox.innerHTML, /เปิดกล้องไม่ได้/);
  assert.equal(scan.camera.textContent, "เปิดกล้อง");
  await scan.click();
  assert.equal(asked.length, 2, "the second press opens the camera again");
});

test("pressing เปิดกล้อง twice while the permission prompt is open asks for one camera only", async () => {
  const env = load();
  env.store.setUser("U01");
  let asked = 0;
  let grant;
  env.context.BarcodeDetector = class { static async getSupportedFormats() { return ["qr_code"]; } async detect() { return []; } };
  env.context.navigator = { mediaDevices: { getUserMedia: () => { asked += 1; return new Promise((resolve) => { grant = resolve; }); } } };
  const scan = scanDialog(env);
  const first = scan.click();
  await new Promise((resolve) => setImmediate(resolve));
  await scan.click();
  assert.equal(asked, 1);
  const stream = fakeStream();
  grant(stream);
  await first;
  assert.equal(scan.camera.textContent, "ปิดกล้อง");
  scan.dialog.close();
  assert.equal(stream.track.stopped, true);
});

// ---------- หนึ่งล็อตผสมต่อหนึ่งชุดผสม ----------
test("a completed work order's RB requisition waits to come back as closed, and once returned the mixing lot's cancel button says why it is off", async () => {
  const env = load();
  env.store.setUser("U01");
  const data = () => env.store.data();
  const req = data().requisitions.find((row) => row.status === "issued" && row.lines.some((line) => line.actualKg > 0));
  const dialogs = env.context.MNP_RUBBERFLOW_DIALOGS;
  data().orders.find((row) => row.id === req.orderId).status = "completed";
  req.store = "RB";
  for (const line of req.lines) data().materialLots.find((lot) => lot.lotNo === line.lotNo).initialKg += 10000;
  const page = () => env.render(`p=requisition&sel=${req.id}`);
  const button = /<button [^>]*class="([^"]*)"[^>]*data-rf-open="returnRequisition"/;

  // ยังไม่ผสมเลย: คืนได้ (ปุ่มหลัก) และยกเลิกใบได้ตามเดิม (ปุ่มรอง)
  let html = await page();
  assert.equal(button.exec(html)?.[1], "btn rf-btn small");
  assert.match(html, /<button class="btn rf-btn secondary small"[^>]*data-rf-open="requisitionCancel"/);

  req.batches = 3;
  data().lots.push({ id: "MX-TEST-1", stage: "mixing", orderId: req.orderId, recipeId: req.recipeId, uom: "kg", sources: [{ type: "requisition", id: req.id }], params: { batchNo: 1, batches: 1, stages: [] }, goodQty: 10, scrapQty: 0, qc: "pass", holdReasons: [], transferredQty: 0, createdAt: 1, readyAt: 1 });
  html = await page();
  assert.match(html, /WO ปิดแล้ว · รอคืนเข้าคลัง RB/);
  assert.match(text(html), new RegExp(`WO ${req.orderId} ปิดแล้ว ผสมแล้ว 1/3 ชุด เคมีของชุดที่ยังไม่ผสม คืนเข้าคลังเคมี RB ล็อตเดิม`));
  assert.doesNotMatch(html, new RegExp(`WO ${req.orderId} ถูกยกเลิก`));
  assert.match(dialogs.returnRequisition(env.ctx(), { id: req.id }).html, /data-rf-form="returnRequisition"/);
  // ใบคลัง ST ของ WO ที่ปิดแล้วไม่มีงานรับคืน
  req.store = "ST";
  assert.doesNotMatch(await page(), /data-rf-open="returnRequisition"|รอ ST รับคืน|รอคืนเข้าคลัง RB/);
  assert.equal(dialogs.returnRequisition(env.ctx(), { id: req.id }), null);
  req.store = "RB";

  const share = req.lines.map((line) => env.context.MNP_RUBBERFLOW_RULES.returnableKgOf(req, line, data().lots));
  const sent = env.store.run("returnRequisition", { id: req.id, kgs: share });
  assert.equal(sent.ok, true, sent.error?.message);
  const why = `ใบเบิก ${req.id} คืนเคมีเข้าคลังแล้ว ยกเลิกล็อตผสมไม่ได้`;
  const dialog = dialogs.lotCancel(env.ctx(), { lotId: "MX-TEST-1" }).html;
  assert.ok(dialog.includes(why));
  assert.match(dialog, /type="submit" form="rf-lot-cancel" disabled/);
  assert.match(await env.render("p=mixing"), new RegExp(`disabled title="${why}" aria-label="ยกเลิก MX-TEST-1`));
  assert.ok(dialogs.lotFix(env.ctx(), { lotId: "MX-TEST-1" }), "the lot can still be corrected");
});

test("one mixing record per batch: the form offers only waiting batches, keeps the chosen requisition, and every screen says which batches are mixed", async () => {
  const env = load();
  env.store.setUser("U01");
  const data = env.store.data();
  const first = data.requisitions.find((row) => row.status === "issued");
  // ใบเบิกใบที่สองอยู่หลังใบแรกในตัวเลือก: สามชุด
  const req = { ...structuredClone(first), id: `${first.id}-B`, batches: 3 };
  data.requisitions.push(req);
  const recipe = env.context.MNP_RUBBERFLOW_RULES.recipeOf(data.recipes, req.recipeId, req.recipeRevision);
  const perBatch = req.lines.reduce((sum, line) => sum + line.actualKg, 0) / 3;
  const rows = (page) => [...page.matchAll(/data-row="(mx:[^"]+)"/g)].map((match) => match[1]);
  let html = await env.render("p=mixing");
  assert.deepEqual(rows(html).sort(), [`mx:${first.id}:1|mix1`, ...[1, 2, 3].map((n) => `mx:${req.id}:${n}|mix1`)].sort(), "every batch waits as its own row");
  assert.match(html, new RegExp(`<small>ชุดที่ 2/3 · ${req.id}</small>`));
  const saved = env.store.run("recordMixing", { reqId: req.id, batchNo: "2", machine: "BM-02 Banbury 110L", shift: "D", outputKg: String(+(perBatch - 1).toFixed(2)), stages: recipe.stages });
  assert.equal(saved.ok, true, saved.error?.message);
  const lot = env.store.data().lots.find((row) => row.stage === "mixing" && row.sources[0].id === req.id);
  assert.deepEqual([lot.params.batchNo, lot.params.batches, lot.params.stages.length], [2, 1, 2]);

  // วาดใหม่: ชุดที่เหลือคือ 1 กับ 3
  html = await env.render("p=mixing");
  assert.deepEqual(rows(html).filter((key) => key.includes(req.id)).sort(), [`mx:${req.id}:1|mix1`, `mx:${req.id}:3|mix1`]);
  assert.match(html, /<strong>ชุดที่ 2<\/strong>/, "the lot list names the batch");

  const requisitions = await env.render(`p=requisition&sel=${req.id}`);
  assert.match(requisitions, /ผสมแล้ว 1\/3 ชุด/);
  assert.match(requisitions, new RegExp(`${lot.id}[\\s\\S]{0,80}ชุดที่ 2`), "the requisition names the lot of each batch");
  assert.match(requisitions, new RegExp(`disabled title="[^"]*${lot.id}[^"]*" aria-label="ยกเลิก ${req.id}`), "a partly mixed requisition cannot be cancelled");

  const dialogs = env.context.MNP_RUBBERFLOW_DIALOGS;
  assert.match(dialogs.requisitionCancel(env.ctx(), { id: req.id }).html, new RegExp(lot.id));
  assert.match(dialogs.lotCancel(env.ctx(), { lotId: lot.id }).html, new RegExp(`ชุดที่ 2 ของใบเบิก ${req.id} กลับไปรอผสม`));
  const fix = dialogs.lotFix(env.ctx(), { lotId: lot.id }).html;
  assert.deepEqual([...fix.matchAll(/<fieldset class="rf-mix-part"><legend>([^<]*)/g)].map((match) => match[1]), ["เตรียมวัตถุดิบ", "ผสมขั้น 1", "ผสมขั้น 2", "ผสมขั้น 3"]);
  for (const name of ["params.stage0.mixMin", "params.stage1.dumpTemp", "params.stage3.mixerTemp"]) assert.ok(fix.includes(`name="${name}"`), name);
  assert.match(dialogs.tag(env.ctx(), { kind: "lot", id: lot.id }).html, /ชุดผสมที่<\/td><td><strong>2</);

  // สูตรที่มีค่ามาตรฐานเตรียมวัตถุดิบและขั้น 3: หน้าสูตรแสดงสองแถวนั้นด้วย (ข้อมูลของ store เปลี่ยนชุดหลังบันทึก อ่านใหม่)
  const live = env.store.data();
  const standards = env.context.MNP_RUBBERFLOW_RULES.recipeOf(live.recipes, req.recipeId, req.recipeRevision);
  standards.stages = [{ stage: 0, mixMin: 12 }, ...standards.stages, { stage: 3, mixerTemp: 60, dumpTemp: 95, mixMin: 2 }];
  const view = text(await env.render(`p=recipes&sel=${recipe.id}&rev=${recipe.revision}`));
  assert.match(view, /เตรียมวัตถุดิบ — — 12/);
  assert.match(view, /ขั้น 3 60 95 ± \d+ 2/);

  // WO ถูกยกเลิก: หน้าต่างรับคืนกรอกไว้แค่ส่วนของสองชุดที่ยังไม่ผสม
  live.orders.find((row) => row.id === req.orderId).status = "cancelled";
  const back = dialogs.returnRequisition(env.ctx(), { id: req.id }).html;
  assert.match(back, /ผสมแล้ว 1\/3 ชุด คืนได้เฉพาะส่วนของชุดที่ยังไม่ผสม และคืนแล้วจะยกเลิกล็อตผสมของใบนี้ไม่ได้/);
  const line = req.lines[0];
  const most = Math.round((Math.round(line.actualKg * 1e4) * 2) / 3) / 1e4;
  assert.ok(back.includes(`name="issuedKg[]" value="${most}"`));
  assert.ok(back.includes(`value="${+most.toFixed(3)}"`));

  // WO ที่ยกเลิกหรือปิดแล้วผสมใหม่ไม่ได้: หน้าต่างยกเลิกล็อตบอกแค่ว่ากลับเป็นยังไม่ผสม (ทั้งล็อตต่อชุดและล็อตเดิมทั้งใบ)
  const liveLot = live.lots.find((row) => row.id === lot.id);
  const cancelText = () => text(dialogs.lotCancel(env.ctx(), { lotId: lot.id }).html);
  for (const status of ["cancelled", "completed"]) {
    live.orders.find((row) => row.id === req.orderId).status = status;
    liveLot.params.batchNo = 2;
    assert.match(cancelText(), new RegExp(`ชุดที่ 2 ของใบเบิก ${req.id} กลับเป็นยังไม่ผสม`), status);
    assert.doesNotMatch(cancelText(), /ผสมใหม่ได้|รอผสม/, status);
    delete liveLot.params.batchNo;
    assert.match(cancelText(), new RegExp(`ใบเบิก ${req.id} กลับเป็นยังไม่ผสม`), status);
    assert.doesNotMatch(cancelText(), /ผสมใหม่ได้|รอผสม|ชุดที่ 2 ของใบเบิก/, status);
  }
});

// ---------- ใบมาตรฐานการผลิต (modules/rubberflow-pages-standards.js) ----------
// ผูก event ของหน้ากับ node จำลอง แล้วยิงเหมือนในเบราว์เซอร์
function standardsPage(env, query = "p=recipes&view=std") {
  env.log.hash = `#/rubberflow?${query}`;
  const setHash = (_, __, href) => { env.log.hash = href.slice(href.indexOf("#")); };
  env.context.history = { replaceState: setHash, pushState: setHash };
  const node = { handlers: {}, isConnected: true, innerHTML: "", addEventListener(type, handler) { this.handlers[type] = handler; }, querySelector: () => null, querySelectorAll: () => [], contains: () => false };
  const ctx = env.ctx(query);
  const view = env.context.MNP_RUBBERFLOW_STANDARDS.view(ctx);
  view.bind({ querySelector: () => node });
  const settle = () => new Promise((resolve) => { setImmediate(resolve); });
  const at = (selector, dataset, form) => ({ closest: (asked) => (asked === selector ? { dataset, parentElement: form } : null) });
  return {
    view, node,
    click: async (selector, dataset = {}, extra = {}) => {
      const target = { closest: (asked) => (asked === selector ? { dataset, parentElement: { querySelector: () => ({ value: extra.value ?? "" }) } } : asked === "[data-rfs-form]" && extra.form ? { dataset: { rfsForm: extra.form } } : null) };
      await node.handlers.click({ target });
      await settle();
    },
    type: (key, path, value) => {
      const field = { value, dataset: { rfsF: path }, matches: (selector) => selector === "[data-rfs-f]", closest: (selector) => (selector === "[data-rfs-form]" ? { dataset: { rfsForm: key } } : null), removeAttribute() {} };
      node.handlers.input({ target: field });
    },
    toggleHcm: (key, checked) => {
      const target = { checked, dataset: {}, matches: (selector) => selector === "[data-rfs-hcm]", closest: (selector) => (selector === "[data-rfs-form]" ? { dataset: { rfsForm: key } } : null) };
      node.handlers.change({ target });
    },
    submit: async (key) => { node.handlers.submit({ preventDefault() {}, target: { dataset: { rfsForm: key } } }); await settle(); },
    at,
  };
}
const DOOR_STD = "RB-DM04-05-2000-2.5-18";

test("standard sheets on screen: the recipes tab lists them with their state, a sheet reads in production order, and only the right people get buttons", async () => {
  const env = load();
  const dialogs = () => env.context.MNP_RUBBERFLOW_DIALOGS;
  env.store.setUser("U02"); // manager
  assert.match(await env.render("p=recipes"), /href="#\/rubberflow\?p=recipes&amp;view=std">มาตรฐานการผลิต<\/a>/);
  const list = await env.render("p=recipes&view=std");
  assert.match(list, /data-rfs-st="fix"[^>]*>ต้องแก้ <b>1<\/b>/);
  assert.match(list, /data-rfs-st="ready"[^>]*>รออนุมัติ <b>2<\/b>/);
  assert.match(list, /data-rfs-st="approved"[^>]*>ใช้งาน <b>4<\/b>/, "a retired revision is not in the list");
  assert.match(list, /data-rf-open="standardTols"/);
  assert.match(list, /สร้างใบมาตรฐาน<\/a>/);
  assert.doesNotMatch(list, /undefined|NaN|type="checkbox"/);
  assert.equal(await env.render("p=recipes&view=cure"), list, "the old link opens the same page");
  assert.match(await env.render("p=recipes&view=std&q=zzz"), /ไม่พบใบที่ตรงกับ “zzz”/);
  assert.match(await env.render("p=recipes&view=std&st=ready"), /data-rfs-pick=/, "ticks only on sheets that wait for approval");

  const id = env.store.data().standards.find((row) => row.itemCode === DOOR_STD && row.status === "approved").id;
  const html = await env.render(`p=recipes&view=std&sel=${id}`);
  const sheet = text(html.slice(html.indexOf("rfs-flow")));
  assert.match(sheet, /ผสมขั้น 1–2[\s\S]*ขั้นที่ 3 ก่อนฉีด[\s\S]*ฉีดยาง[\s\S]*ตู้อบ \(Oven\)[\s\S]*HCM[\s\S]*ประวัติ Rev\./);
  assert.match(sheet, /ความหนา 2\.5 ± 0\.12 mm กักล็อต/);
  assert.match(sheet, /รอบเครื่อง 540 หรือ 600 RPM บันทึก/);
  assert.match(sheet, /ตู้ 1 88 ± 5 °C กักล็อต สายพาน 4\.2/, "the department's tolerance fills the sheet's gap");
  assert.match(sheet, /ขั้น 2 อุณหภูมิเครื่องผสม ไม่เกิน 95 °C กักล็อต/, "above the limit holds the lot");
  assert.match(sheet, /ใช้ของสูตร RC-EPDM-DS01 Rev\.\d+: ขั้น 1 เวลาตาก · ขั้น 2 เวลาตาก/, "what the sheet leaves out comes from the recipe");
  assert.match(html, /data-rfs-edit="rev:/, "an approved sheet is changed by a new revision");

  const ready = env.store.data().standards.find((row) => row.status === "draft" && env.context.MNP_RUBBERFLOW_RULES.standardState(row) === "ready");
  assert.match(dialogs().standardApprove(env.ctx(), { ids: [ready.id] }).html, /ใบแรกของรหัสนี้[\s\S]*ยังไม่มีค่าเผื่อ จึงบันทึกได้แต่ไม่กักล็อต/);
  assert.match(dialogs().standardTols(env.ctx()).html, /name="tols\.hcmLow"[^>]*value="5"/);
  assert.match(dialogs().standardSheet(env.ctx(), { id }).html, /ใบมาตรฐาน RB-DM04-05-2000-2\.5-18 · BK01 Rev\.2/);

  env.store.setUser("U03"); // planning: reads and drafts, cannot approve or set a tolerance
  const reader = await env.render(`p=recipes&view=std&sel=${ready.id}`);
  assert.match(reader, /rfs-flow/);
  assert.match(reader, /data-rfs-edit=/);
  assert.doesNotMatch(reader, /data-rf-open="standard(Approve|Tols)"/);
  assert.equal(dialogs().standardApprove(env.ctx(), { ids: [ready.id] }), null);
  assert.equal(dialogs().standardTols(env.ctx()), null);
});

test("standard sheets: text from the data is escaped everywhere, also in the dialogs and in a half-typed form", async () => {
  const env = load();
  env.store.setUser("U02");
  const sheet = env.store.data().standards.find((row) => row.itemCode === DOOR_STD && row.status === "approved");
  Object.assign(sheet, { customer: XSS, source: XSS, approvedBy: XSS });
  sheet.values.mix.notes = [XSS];
  sheet.values.oven.tray = XSS;
  sheet.values.hcm.exitSize = XSS;
  const draft = env.store.data().standards.find((row) => row.status === "draft");
  Object.assign(draft, { issues: [{ path: "oven.min", text: XSS }], source: XSS, customer: XSS });
  for (const query of [`sel=${sheet.id}`, `sel=${draft.id}`, "st=fix", "sel=new"]) assert.doesNotMatch(await env.render(`p=recipes&view=std&${query}`), /<script>alert/, query);
  const dialogs = env.context.MNP_RUBBERFLOW_DIALOGS;
  assert.doesNotMatch(dialogs.standardSheet(env.ctx(), { id: sheet.id }).html, /<script>alert/);
  draft.issues = [];
  assert.doesNotMatch(dialogs.standardApprove(env.ctx(), { ids: [draft.id] }).html, /<script>alert/);
  const page = standardsPage(env, `p=recipes&view=std&sel=${draft.id}`);
  await page.click("[data-rfs-edit]", { rfsEdit: draft.id });
  assert.match(page.node.innerHTML, /data-rfs-form=/);
  page.type(draft.id, "oven.temp", XSS);
  await page.submit(draft.id);
  assert.match(page.node.innerHTML, /aria-invalid="true"/);
  assert.doesNotMatch(page.node.innerHTML, /<script>alert/);
});

test("standard sheet form: a new revision starts from the approved values, an error is named at its field, and what was typed survives", async () => {
  const env = load();
  env.store.setUser("U02");
  const sheets = () => env.store.data().standards.filter((row) => row.itemCode === DOOR_STD);
  const used = sheets().find((row) => row.status === "approved");
  const key = `rev:${used.id}`;
  const page = standardsPage(env, `p=recipes&view=std&sel=${used.id}`);
  await page.click("[data-rfs-edit]", { rfsEdit: key });
  assert.match(page.node.innerHTML, /data-rfs-f="oven\.temp"[^>]*value="92"/);
  await page.submit(key);
  assert.match(text(page.node.innerHTML), /ยังไม่ได้แก้ค่าไหน/);
  assert.equal(sheets().length, 2, "nothing changed, nothing saved");
  page.type(key, "oven.temp", "เก้าสิบ");
  await page.submit(key);
  assert.match(page.node.innerHTML, /data-rfs-f="oven\.temp"[^>]*value="เก้าสิบ"[^>]*aria-invalid="true"|aria-invalid="true"[^>]*data-rfs-f="oven\.temp"/, "the typed text stays with its error");
  page.type(key, "oven.temp", "95");
  await page.submit(key);
  const draft = sheets().find((row) => row.status === "draft");
  assert.ok(draft, env.log.toasts.at(-1)?.[0]);
  assert.deepEqual([draft.rev, draft.values.oven.temp.target, draft.values.oven.temp.tol, draft.values.hcm.cabinets.length], [3, 95, 5, 4]);
  assert.equal(sheets().find((row) => row.id === used.id).status, "approved", "the sheet in use stays in use until the new one is approved");
  const approve = env.context.MNP_RUBBERFLOW_DIALOGS.standardApprove(env.ctx(), { ids: [draft.id] }).html;
  assert.match(text(approve), /แทนที่ Rev\.2 ที่ใช้งานอยู่[\s\S]*อุณหภูมิ[\s\S]*92[\s\S]*95/);
  assert.equal(env.store.run("approveStandards", { ids: [draft.id] }).ok, true);
  assert.deepEqual(JSON.parse(JSON.stringify(sheets().map((row) => [row.rev, row.status]).sort())), [[1, "retired"], [2, "retired"], [3, "approved"]]);
});

test("standard sheet form: a sheet approved or replaced while someone types keeps what was typed and goes on as the next revision", async () => {
  const env = load();
  env.store.setUser("U02");
  const sheets = () => env.store.data().standards.filter((row) => row.itemCode === DOOR_STD);
  const [used, other] = [sheets().find((row) => row.status === "approved"), env.store.data().standards.find((row) => row.itemCode !== DOOR_STD && row.status === "approved")];
  const page = standardsPage(env, `p=recipes&view=std&sel=${used.id}`);
  await page.click("[data-rfs-edit]", { rfsEdit: `rev:${used.id}` });
  page.type(`rev:${used.id}`, "oven.temp", "95");
  await page.submit(`rev:${used.id}`);
  const draft = sheets().find((row) => row.status === "draft");
  // ร่างถูกอนุมัติระหว่างที่อีกคนแก้ร่างนั้นอยู่
  const second = standardsPage(env, `p=recipes&view=std&sel=${draft.id}`);
  await second.click("[data-rfs-edit]", { rfsEdit: draft.id });
  second.type(draft.id, "oven.temp", "97");
  assert.equal(env.store.run("approveStandards", { ids: [draft.id] }).ok, true);
  assert.match(await env.render("p=recipes&view=std&sel=" + other.id), /แก้ค้างไว้/, "the list still marks the sheet that has typed values");
  env.log.hash = `#/rubberflow?p=recipes&view=std&sel=${draft.id}`;
  await second.submit(draft.id);
  assert.match(text(second.node.innerHTML), /Rev\.3 เพิ่งถูกอนุมัติโดย [\s\S]*ช่องที่คุณแก้ย้ายมาแล้วแต่ยังไม่ได้บันทึก[\s\S]*ร่าง Rev\.4/);
  assert.match(second.node.innerHTML, /data-rfs-f="oven\.temp"[^>]*value="97"/);
  assert.equal(sheets().some((row) => row.status === "draft"), false, "nothing is saved before the person checks it");
  await second.submit(`rev:${draft.id}`);
  const next = sheets().find((row) => row.status === "draft");
  assert.deepEqual([next.rev, next.values.oven.temp.target], [4, 97], env.log.toasts.at(-1)?.[0]);
  // เปิดฟอร์มไว้เฉยๆ ไม่มีอะไรต้องเก็บ: กลับไปหน้าอ่าน
  const idle = standardsPage(env, `p=recipes&view=std&sel=${next.id}`);
  await idle.click("[data-rfs-edit]", { rfsEdit: next.id });
  assert.equal(env.store.run("approveStandards", { ids: [next.id] }).ok, true);
  assert.doesNotMatch(await env.render(`p=recipes&view=std&sel=${next.id}`), /data-rfs-form=/);
});

// อีกคนออก Rev. ใหม่ของใบที่ใช้งานอยู่แล้วอนุมัติ (แก้เฉพาะช่องที่ให้มา) · draftId = แก้ร่างนั้นแล้วอนุมัติ
function approveNext(env, itemCode, change, draftId = "") {
  const rules = env.context.MNP_RUBBERFLOW_RULES;
  const back = env.store.user().id;
  env.store.setUser("U02");
  const base = env.store.data().standards.find((row) => (draftId ? row.id === draftId : row.itemCode === itemCode && row.status === "approved"));
  const saved = env.store.run("saveStandard", { ...rules.standardPayload({ ...rules.standardForm(base), ...change }), ...(draftId ? { id: draftId } : {}) });
  assert.equal(saved.ok, true, saved.error?.message);
  const id = saved.result;
  assert.equal(env.store.run("approveStandards", { ids: [id] }).ok, true);
  env.store.setUser(back);
  return id;
}
const alertOf = (html) => text(html.match(/<div class="rfs-alert[\s\S]*?<\/div>/)?.[0] ?? "").trim();

test("standard sheet form: only the fields the person changed move to the sheet approved meanwhile, and a field both changed is named", async () => {
  for (const mode of ["replaced", "same draft"]) {
    const env = load();
    env.store.setUser("U02");
    const rules = env.context.MNP_RUBBERFLOW_RULES;
    const sheets = () => env.store.data().standards.filter((row) => row.itemCode === DOOR_STD);
    let id = sheets().find((row) => row.status === "approved").id;
    let key = `rev:${id}`;
    if (mode === "same draft") key = id = env.store.run("saveStandard", rules.standardPayload({ ...rules.standardForm(sheets().find((row) => row.id === id)), "oven.temp": "95" })).result;
    const page = standardsPage(env, `p=recipes&view=std&sel=${id}`);
    await page.click("[data-rfs-edit]", { rfsEdit: key });
    page.type(key, "mix.notes", "ข้อความใหม่");
    page.type(key, "hcm.1.speed", "7");
    const live = approveNext(env, DOOR_STD, { "oven.temp": "110", "hcm.1.temp": "99", "hcm.1.speed": "9" }, mode === "same draft" ? id : "");
    await page.submit(key);
    const alert = alertOf(page.node.innerHTML);
    assert.match(alert, /แก้ช่องเดียวกับคุณ ฟอร์มนี้ใช้ค่าที่คุณกรอก: [^,]*สายพาน[^,]*\(Rev\.3 ใช้ 9\)$/, mode);
    assert.doesNotMatch(alert, /Oven/, "a field only the other person changed is not a clash");
    await page.submit(`rev:${live}`);
    const { values, rev } = sheets().find((row) => row.status === "draft");
    assert.deepEqual([rev, values.oven.temp.target, values.hcm.cabinets[0].temp.target, values.hcm.cabinets[0].speed, plain(values.mix.notes)], [4, 110, 99, 7, ["ข้อความใหม่"]], mode);
  }
});

test("standard sheet form: a tolerance set by the QA head moves alone, and HCM values are named when the new revision has no HCM", async () => {
  const env = load();
  env.store.setUser("U09");
  const sheets = () => env.store.data().standards.filter((row) => row.itemCode === DOOR_STD);
  const used = sheets().find((row) => row.status === "approved");
  const page = standardsPage(env, `p=recipes&view=std&sel=${used.id}`);
  await page.click("[data-rfs-edit]", { rfsEdit: `rev:${used.id}` });
  page.type(`rev:${used.id}`, "oven.temp.tol", "7");
  page.type(`rev:${used.id}`, "hcm.1.temp.tol", "3");
  const live = approveNext(env, DOOR_STD, { "oven.temp": "110", "hcm.on": false });
  await page.submit(`rev:${used.id}`);
  assert.match(alertOf(page.node.innerHTML), /ค่า HCM ที่คุณกรอกไม่ได้ใช้ เพราะ Rev\.3 ไม่มีขั้น HCM/);
  await page.submit(`rev:${live}`);
  const draft = sheets().find((row) => row.status === "draft");
  assert.deepEqual([plain(draft.values.oven.temp), draft.values.hcm], [{ target: 110, tol: 7 }, undefined]);
});

test("standard sheet form: values typed in two drafts of one code are both accounted for, and a changed colour is not dropped silently", async () => {
  const env = load();
  env.store.setUser("U02");
  const rules = env.context.MNP_RUBBERFLOW_RULES;
  const all = env.store.data().standards;
  const ready = all.find((row) => row.status === "draft" && rules.standardState(row) === "ready");
  all.push({ ...structuredClone(ready), id: "STD-TWIN" });
  const type = async (id, values) => {
    const page = standardsPage(env, `p=recipes&view=std&sel=${id}`);
    await page.click("[data-rfs-edit]", { rfsEdit: id });
    for (const [path, value] of Object.entries(values)) page.type(id, path, value);
  };
  await type(ready.id, { "mix.notes": "NOTE-A", color: "GN09" });
  await type("STD-TWIN", { "mix.notes": "NOTE-B", "step3.note": "NOTE-C" });
  assert.equal(env.store.run("approveStandards", { ids: [ready.id] }).ok, true);
  for (const sel of [ready.id, "STD-TWIN"]) {
    const html = await env.render(`p=recipes&view=std&sel=${sel}`);
    assert.match(html, new RegExp(`data-rfs-form="rev:${ready.id}"`), "both links lead to the form that holds the values");
    assert.match(html, /<textarea[^>]*data-rfs-f="mix\.notes"[^>]*>NOTE-A</);
    assert.match(html, /data-rfs-f="step3\.note"[^>]*value="NOTE-C"/);
    assert.match(alertOf(html), /ไม่ได้ย้ายสีที่แก้เป็น GN09 เพราะ Rev\. ใหม่ใช้รหัสยาง สี และลูกค้าเดิม[\s\S]*จึงไม่ได้ย้ายค่าเหล่านี้มา: [^,]*NOTE-B$/);
  }
});

test("standard sheet form: what could not move is told until the person deals with it, also after another approval", async () => {
  const env = load();
  env.store.setUser("U02");
  const rules = env.context.MNP_RUBBERFLOW_RULES;
  const ready = env.store.data().standards.find((row) => row.status === "draft" && rules.standardState(row) === "ready");
  const page = standardsPage(env, `p=recipes&view=std&sel=${ready.id}`);
  await page.click("[data-rfs-edit]", { rfsEdit: ready.id });
  page.type(ready.id, "color", "GN09");
  assert.equal(env.store.run("approveStandards", { ids: [ready.id] }).ok, true);
  const other = env.store.data().standards.find((row) => row.itemCode === DOOR_STD && row.status === "approved");
  assert.match(await env.render(`p=recipes&view=std&sel=${other.id}`), /แก้ค้างไว้/, "the list marks the sheet although no field differs");
  const live = approveNext(env, ready.itemCode, { "oven.temp": "150" });
  await env.render(`p=recipes&view=std&sel=${other.id}`);
  const html = await env.render(`p=recipes&view=std&sel=${ready.id}`);
  assert.match(html, new RegExp(`data-rfs-form="rev:${live}"`));
  assert.match(alertOf(html), /ถูกแทนด้วย Rev\.2 [\s\S]*ไม่ได้ย้ายสีที่แก้เป็น GN09/);
  assert.doesNotMatch(alertOf(html), /ช่องที่คุณแก้ย้ายมาแล้ว/, "no field moved");
});

test("standard sheet form: the same values as the approved sheet leave nothing to save, and the reason a value is not used is the true one", async () => {
  const open = async (user, change) => {
    const env = load();
    env.store.setUser(user);
    const used = env.store.data().standards.find((row) => row.itemCode === DOOR_STD && row.status === "approved");
    const key = `rev:${used.id}`;
    const page = standardsPage(env, `p=recipes&view=std&sel=${used.id}`);
    await page.click("[data-rfs-edit]", { rfsEdit: key });
    for (const [path, value] of Object.entries(change)) page.type(key, path, value);
    return { env, page, key, draft: () => env.store.data().standards.find((row) => row.itemCode === DOOR_STD && row.status === "draft") };
  };
  const same = await open("U02", { "oven.temp": "110" });
  approveNext(same.env, DOOR_STD, { "oven.temp": "110" });
  await same.page.submit(same.key);
  assert.doesNotMatch(same.page.node.innerHTML, /data-rfs-form=/);
  assert.match(text(same.page.node.innerHTML), /ไม่มีค่าที่ต่างจากใบที่ใช้งานอยู่ จึงไม่ได้บันทึก/);

  // ค่าเผื่อของค่าที่ใบใหม่ให้เป็นช่วง
  const tol = await open("U09", { "oven.temp.tol": "7", "oven.min.tol": "9" });
  const live = approveNext(tol.env, DOOR_STD, { "oven.temp": "100-120", "oven.temp.tol": "" });
  await tol.page.submit(tol.key);
  assert.match(alertOf(tol.page.node.innerHTML), /ค่าที่คุณกรอกไม่ได้ใช้ เพราะ Rev\.3 ให้ค่านั้นเป็นช่วงแล้ว: ค่าเผื่อ Oven อุณหภูมิ[^,]* 7$/);
  await tol.page.submit(`rev:${live}`);
  assert.deepEqual([plain(tol.draft().values.oven.temp), tol.draft().values.oven.min.tol], [{ min: 100, max: 120 }, 9]);

  // ผู้ใช้ปิด HCM เอง ขณะที่ใบใหม่ยังมีและแก้ค่าของตู้
  const off = await open("U02", { "hcm.1.speed": "7" });
  off.page.toggleHcm(off.key, false);
  approveNext(off.env, DOOR_STD, { "hcm.1.temp": "99" });
  await off.page.submit(off.key);
  assert.match(alertOf(off.page.node.innerHTML), /Rev\.3 แก้ค่า HCM ด้วย แต่ฟอร์มนี้ไม่มีขั้น HCM ตามที่คุณเลือก$/);
});

test("standard sheet for a customer who already has one: staff without the tolerance right are sent to that sheet", async () => {
  const env = load();
  env.store.setUser("U02");
  const rules = env.context.MNP_RUBBERFLOW_RULES;
  const general = env.store.data().standards.find((row) => row.itemCode === DOOR_STD && row.status === "approved");
  approveNext(env, DOOR_STD, { customer: "ลูกค้าทดสอบ ก" });
  const count = env.store.data().standards.length;
  env.store.setUser("U05");
  const key = `for:${general.id}`;
  const page = standardsPage(env, `p=recipes&view=std&sel=${general.id}`);
  await page.click("[data-rfs-edit]", { rfsEdit: key });
  page.type(key, "customer", "ลูกค้าทดสอบ  ก");
  page.type(key, "oven.temp", "97");
  await page.submit(key);
  assert.match(text(page.node.innerHTML), /มีใบ RB-DM04-05-2000-2\.5-18 · BK01 · ลูกค้าทดสอบ ก Rev\.1 ใช้งานอยู่แล้ว ให้เปิดใบนั้นแล้วกดออก Rev\. ใหม่/);
  assert.equal(env.store.data().standards.length, count, "nothing is sent");
  // ออก Rev. ใหม่จากใบของลูกค้ารายนั้นได้ ค่าเผื่อเดิมอยู่ครบ
  const own = env.store.data().standards.find((row) => row.customer === "ลูกค้าทดสอบ ก");
  const next = standardsPage(env, `p=recipes&view=std&sel=${own.id}`);
  await next.click("[data-rfs-edit]", { rfsEdit: `rev:${own.id}` });
  next.type(`rev:${own.id}`, "oven.temp", "97");
  await next.submit(`rev:${own.id}`);
  assert.deepEqual(plain(rules.standardRevs(env.store.data(), own).find((row) => row.status === "draft")?.values.oven.temp), { target: 97, tol: 5 });
});

test("standard sheet for one customer: staff who may not set tolerances start without them and can save, the head keeps them", async () => {
  const env = load();
  env.store.setUser("U02");
  const used = env.store.data().standards.find((row) => row.itemCode === DOOR_STD && row.status === "approved");
  const key = `for:${used.id}`;
  const tolOf = (html) => html.match(/data-rfs-f="oven\.temp\.tol"[^>]*value="([^"]*)"/)[1];
  const open = async () => { const page = standardsPage(env, `p=recipes&view=std&sel=${used.id}`); await page.click("[data-rfs-edit]", { rfsEdit: key }); return page; };
  const head = await open();
  assert.equal(tolOf(head.node.innerHTML), "5");
  await head.click("[data-rfs-cancel]", {}, { form: key });
  env.store.setUser("U05");
  const page = await open();
  assert.equal(tolOf(page.node.innerHTML), "");
  assert.match(text(page.node.innerHTML), /ใบนี้จึงเริ่มโดยไม่มีค่าเผื่อของใบเดิม/);
  page.type(key, "customer", "ลูกค้าทดสอบ ก");
  await page.submit(key);
  const saved = env.store.data().standards.find((row) => row.customer === "ลูกค้าทดสอบ ก");
  assert.deepEqual([saved?.status, plain(saved?.values.oven.temp)], ["draft", { target: 92 }], text(page.node.innerHTML).slice(0, 400));
});

test("standard sheets: a missing value is filled in place and the sheet moves to waiting for approval", async () => {
  const env = load();
  env.store.setUser("U02");
  const rules = env.context.MNP_RUBBERFLOW_RULES;
  const sheet = () => env.store.data().standards.find((row) => row.itemCode === "RB-DM02-02-225-3-20");
  assert.equal(rules.standardState(sheet()), "fix");
  const page = standardsPage(env, `p=recipes&view=std&sel=${sheet().id}`);
  await page.click("[data-rfs-fill-ok]", { rfsFillOk: "extrusion.plate" }, { value: " " });
  assert.match(text(page.node.innerHTML), /กรุณากรอกค่าก่อน/);
  assert.equal(rules.standardState(sheet()), "fix");
  await page.click("[data-rfs-fill-ok]", { rfsFillOk: "extrusion.plate" }, { value: "19.8" });
  assert.deepEqual([sheet().values.extrusion.plate, rules.standardState(sheet())], ["19.8", "ready"]);
});

test("a lot recorded before the sheets keeps its old text and its old form, a new HCM lot shows four cabinets", async () => {
  const env = load();
  env.store.setUser("U02");
  const curing = await env.render("p=curing");
  assert.match(curing, /<h1>สถานีที่ 3 · อบยาง<\/h1>/);
  assert.match(curing, /HCM · [\d.]+ \/ [\d.]+ \/ [\d.]+ \/ [\d.]+ °C · สายพาน 4\.2 \/ 4\.4 \/ 4\.6 \/ 4\.7/);
  const lots = env.store.data().lots.filter((row) => row.stage === "curing" && row.params.steps?.length === 2);
  const dialog = (lot) => env.context.MNP_RUBBERFLOW_DIALOGS.lotFix(env.ctx("p=curing"), { lotId: lot.id }).html;
  assert.equal((dialog(lots[0]).match(/name="params\.hcm\.c\d\.temp"/g) ?? []).length, 4);
  const old = lots[1];
  old.params = { method: "hcm", temp: 200, time: 150, pressure: 150 };
  assert.match(await env.render("p=curing"), /HCM · 200 °C · 150 วินาที · 150 bar/);
  const form = dialog(old);
  assert.match(form, /name="params\.pressure"/);
  assert.doesNotMatch(form, /params\.hcm\.c/);
});

test("an extra requisition on screen: the button is the head's, the dialog asks for batches and a reason, and the requisition says it is beyond the work order", async () => {
  const env = load();
  const dialogs = () => env.context.MNP_RUBBERFLOW_DIALOGS;
  env.store.setUser("U05"); // mixer: no extra button, no dialog
  assert.doesNotMatch(await env.render("p=requisition"), /data-rf-open="extraRequisition"/);
  assert.equal(dialogs().extraRequisition(env.ctx()), null);

  env.store.setUser("U02");
  const data = env.store.data();
  assert.match(await env.render("p=requisition"), /data-rf-open="extraRequisition">เบิกเกินใบสั่งผลิต<\/button>/);
  const form = dialogs().extraRequisition(env.ctx()).html;
  assert.match(form, /data-rf-form="createRequisition" data-rf-right="extraRequisition"/);
  assert.match(form, /จำนวนชุดผสม <span class="field-required">\(จำเป็น\)<\/span><\/label><input[^>]*name="batches"[^>]*min="1" max="10"[^>]*required/);
  assert.match(form, /เหตุผล <span class="field-required">\(จำเป็น\)<\/span><\/label><input[^>]*name="extra\.reason"[^>]*required/);
  assert.match(form, /เลือกใบสั่งผลิต…/);

  const order = data.orders.find((row) => ["released", "in_progress"].includes(row.status));
  const id = env.store.run("createRequisition", { orderId: order.id, batches: "1", extra: { reason: XSS } });
  assert.equal(id.ok, true, id.error?.message);
  const html = await env.render(`p=requisition&sel=${id.result}`);
  assert.match(text(html), /เกินใบสั่งผลิต/);
  assert.match(text(html), /เหตุผลที่เบิกเกิน &lt;script&gt;/);
  assert.doesNotMatch(html, /<script>alert/);
  const tag = dialogs().tag(env.ctx(), { kind: "requisition", id: id.result }).html;
  assert.match(tag, /<td>เหตุผลที่เบิกเกิน<\/td><td><strong>&lt;script&gt;/);
});

test("curing on the floor without a sheet: the way of curing is asked first (Oven, HCM or Oven then HCM), and nothing holds the lot", async () => {
  const env = load();
  env.store.setUser("U02");
  const floor = env.context.MNP_RUBBERFLOW_FLOOR;
  const data = env.store.data();
  const lot = data.lots.find((row) => row.stage === "extrusion" && row.qc === "hold");
  Object.assign(lot, { qc: "pass", holdReasons: [] });
  const order = data.orders.find((row) => row.id === lot.orderId);
  const { code } = env.context.MNP_RUBBERFLOW_RULES.stdCode(env.context.MNP_RUBBERFLOW_RULES.orderItemCode(order));
  const all = data.standards;
  data.standards = all.filter((row) => row.itemCode !== code);
  const ENV = { shift: "D", machine: () => "" };
  const job = () => floor.jobsOf(env.ctx().data, Date.now()).find((row) => row.sourceLot === lot.id);
  const draft = floor.emptyDraft();
  const fields = () => JSON.parse(JSON.stringify(floor.fieldsOf(job(), draft, env.ctx().data, ENV)));
  const SETTINGS = ["route", "temp", "time", "t1", "s1", "t4", "s4", "pressure"];
  const keys = () => fields().map((field) => field.k).filter((key) => SETTINGS.includes(key));
  assert.deepEqual(keys(), ["route"], "the choice comes first: its fields wait for it");
  assert.deepEqual(fields().find((row) => row.k === "route").options.map((row) => row.label), ["Oven", "HCM", "Oven ต่อด้วย HCM"]);
  assert.equal(floor.check(job(), draft, env.ctx().data, ENV).k, "route");
  floor.setValue(draft, "route", "oven");
  assert.deepEqual(keys(), ["route", "temp", "time"], "Oven has no pressure and no cabinets");
  assert.equal(fields().some((row) => row.k === "goodQty"), true);
  floor.setValue(draft, "temp", "999");
  assert.equal(floor.outFields(job(), draft, env.ctx().data, ENV).length, 0, "no sheet, no range");
  floor.setValue(draft, "route", "hcm");
  assert.deepEqual(keys(), ["route", "t1", "s1", "t4", "s4"], "time and pressure of HCM are not asked any more");
  floor.setValue(draft, "route", "oven_hcm");
  assert.deepEqual(keys(), ["route", "temp", "time"]);
  assert.equal(fields().some((row) => row.k === "goodQty"), false, "the Oven step of two asks for no yield");
  // มีใบแล้ว: ไม่ถามวิธีอบ ใบบอกเอง
  data.standards = all;
  assert.deepEqual([job().label, keys()], ["อบ Oven", ["temp", "time"]]);
});

// ---------- หน้าเครื่อง: ฟอร์มของขั้นหนึ่งต้องไม่บันทึกลงขั้นถัดไป ----------
// ผูก event ของหน้ากับช่องจำลอง แล้วยิง submit / ปุ่มบันทึกของตารางเหมือนในเบราว์เซอร์
function floorPage(env, query) {
  env.log.hash = `#/rubberflow?${query}`;
  env.context.history = { replaceState: (_, __, href) => { env.log.hash = href.slice(href.indexOf("#")); }, pushState: (_, __, href) => { env.log.hash = href.slice(href.indexOf("#")); } };
  const node = { handlers: {}, isConnected: true, innerHTML: "", addEventListener(type, handler) { this.handlers[type] = handler; }, querySelector: () => null, querySelectorAll: () => [], contains: () => false };
  const ctx = env.ctx(query);
  const page = env.context.MNP_RUBBERFLOW_PAGES[ctx.params.get("p")](ctx);
  page.bind({ querySelector: () => node, querySelectorAll: () => [] }, { ...ctx, fresh: () => env.ctx(env.log.hash.split("?")[1] ?? "") });
  const settle = () => new Promise((resolve) => { setImmediate(resolve); });
  const save = () => ({ closest: (selector) => (selector === "[data-rff-save]" ? { dataset: {} } : null) });
  return {
    html: page.html, node,
    submit: async (key) => { node.handlers.submit({ preventDefault() {}, target: { dataset: { rffForm: key } } }); await settle(); },
    pick: (key) => node.handlers.change({ target: { matches: (selector) => selector === "[data-rff-pick]", dataset: { rffPick: key }, checked: true } }),
    saveTable: async () => { node.handlers.click({ target: save() }); await settle(); },
  };
}
// ชุดผสมที่ขั้น 1 ไม่ต้องตาก: บันทึกขั้น 1 แล้วขั้น 2 พร้อมทำทันที (จังหวะที่ฟอร์มเก่าเคยไปโดนขั้นถัดไป)
function floorJob({ batches = 1 } = {}) {
  const env = load();
  env.store.setUser("U01");
  const data = env.store.data();
  const req = data.requisitions.find((row) => row.status === "issued");
  req.batches = batches;
  const recipe = env.context.MNP_RUBBERFLOW_RULES.recipeOf(data.recipes, req.recipeId, req.recipeRevision);
  recipe.stages = [1, 2, 3].map((stage) => ({ stage, mixerTemp: 80, dumpTemp: 115, mixMin: 3, restHours: 0 }));
  env.storage.set("mnp_rf_floor_device", "{}");
  const key = (step, batch = 1) => `mx:${req.id}:${batch}|mix${step}`;
  const stagesOf = () => env.store.data().lots.concat(env.store.data().openLots ?? []).filter((lot, index, all) => lot.stage === "mixing" && lot.sources?.[0]?.id === req.id && all.findIndex((row) => row.id === lot.id) === index).map((lot) => [lot.params.batchNo, lot.params.stages.map((row) => row.stage)]).sort();
  const byOther = (step, batch = 1) => {
    const lot = env.store.data().lots.concat(env.store.data().openLots ?? []).find((row) => row.stage === "mixing" && row.sources?.[0]?.id === req.id && Number(row.params.batchNo) === batch);
    const saved = env.store.run("recordMixing", { reqId: req.id, batchNo: String(batch), ...(lot ? { lotId: lot.id } : {}), machine: "BM-02 Banbury 110L", shift: "D", stages: [{ ...recipe.stages[step - 1] }] });
    assert.equal(saved.ok, true, saved.error?.message);
  };
  return { env, key, stagesOf, byOther };
}

test("two people on one step: the form of step 1 never saves into step 2, it closes and says someone recorded the step", async () => {
  const { env, key, stagesOf, byOther } = floorJob();
  const page = floorPage(env, `p=work&job=${encodeURIComponent(key(1))}`);
  assert.ok(page.html.includes(`data-rff-form="${key(1)}"`), "the form belongs to one step");
  byOther(1);
  const before = JSON.stringify(stagesOf());
  assert.equal(before, "[[1,[1]]]");
  await page.submit(key(1));
  assert.equal(JSON.stringify(stagesOf()), before, "step 2 is not recorded from the form of step 1");
  assert.match(env.log.toasts.at(-1).join(), /ขั้นนี้มีคนบันทึกแล้ว ค่าที่กรอกไม่ได้ถูกบันทึก,error/);
  const closed = (html) => {
    assert.match(html, /role="alert">ขั้นนี้มีคนบันทึกแล้ว</);
    assert.doesNotMatch(html, /data-rff-form=/, "no other form opens by itself in its place");
  };
  closed(page.node.innerHTML);
  // ข้อมูลใหม่เข้ามาเองขณะเปิดฟอร์มขั้น 1: หน้าไม่สลับไปเปิดฟอร์มขั้น 2 เงียบ ๆ
  const late = floorPage(env, `p=work&job=${encodeURIComponent(key(1))}`);
  closed(late.html);
  assert.ok(late.html.includes(`data-rff-open="${key(2)}"`), "step 2 waits in the list");
});

test("a job that left the queue while its form was open says so instead of doing nothing", async () => {
  const { env, key, stagesOf } = floorJob();
  const page = floorPage(env, `p=work&job=${encodeURIComponent(key(1))}`);
  env.store.data().requisitions.find((row) => key(1).startsWith(`mx:${row.id}:`)).status = "cancelled";
  await page.submit(key(1));
  assert.equal(stagesOf().length, 0);
  assert.match(env.log.toasts.at(-1).join(), /งานนี้ไม่อยู่ในคิวแล้ว ค่าที่กรอกไม่ได้ถูกบันทึก,error/);
});

test("a form still open on a step that is already stored records nothing, however often it is sent", async () => {
  const { env, key, stagesOf, byOther } = floorJob();
  const page = floorPage(env, `p=work&job=${encodeURIComponent(key(1))}`);
  byOther(1); // ฐานข้อมูลรับไปแล้ว ข้อมูลล่าสุดมาถึง แต่ฟอร์มเดิมยังเปิดอยู่
  await page.submit(key(1));
  await page.submit(key(1));
  assert.equal(JSON.stringify(stagesOf()), "[[1,[1]]]");
});

test("the head's table: a ticked row that someone recorded first stops the save, and the other rows are not saved quietly", async () => {
  const { env, key, stagesOf, byOther } = floorJob({ batches: 2 });
  const page = floorPage(env, "p=mixing");
  assert.ok(page.html.includes(`data-row="${key(1, 1)}"`) && page.html.includes(`data-row="${key(1, 2)}"`));
  page.pick(key(1, 1));
  page.pick(key(1, 2));
  byOther(1, 1);
  await page.saveTable();
  assert.equal(JSON.stringify(stagesOf()), "[[1,[1]]]", "nothing was saved: not step 2 of batch 1, not batch 2");
  assert.match(page.node.innerHTML, /1 ล็อตที่ติ๊กไว้มีคนบันทึกแล้วหรือทำต่อไม่ได้ เอาออกจากรายการที่จะบันทึกแล้ว/);
  assert.match(page.node.innerHTML, new RegExp(`data-rff-pick="${key(1, 2).replace("|", "\\|")}" checked`), "the other row stays ticked");
  assert.doesNotMatch(page.node.innerHTML, new RegExp(`data-rff-pick="${key(2, 1).replace("|", "\\|")}" checked`), "step 2 is not ticked by itself");
});

test("the head's table says so when a redraw takes a ticked row away before save is pressed", async () => {
  const { env, key, stagesOf, byOther } = floorJob({ batches: 2 });
  const page = floorPage(env, "p=mixing");
  page.pick(key(1, 1));
  page.pick(key(1, 2));
  byOther(1, 1);
  const redrawn = floorPage(env, "p=mixing").html; // ข้อมูลใหม่เข้ามา หน้าวาดใหม่เอง
  assert.match(redrawn, /data-rff-problem>1 ล็อตที่ติ๊กไว้มีคนบันทึกแล้วหรือทำต่อไม่ได้/);
  assert.match(redrawn, /บันทึก 1 ล็อต/);
  assert.equal(JSON.stringify(stagesOf()), "[[1,[1]]]");
});

test("typing in a table row whose step someone recorded says so instead of ignoring the value", () => {
  const { env, key, byOther } = floorJob({ batches: 2 });
  const page = floorPage(env, "p=mixing");
  byOther(1, 1);
  const input = { dataset: { job: key(1, 1), k: "mixerTemp" }, value: "81" };
  page.node.handlers.input({ target: { closest: () => input } });
  assert.match(page.node.innerHTML, /data-rff-problem>ขั้นนี้มีคนบันทึกแล้ว</);
});

test("a lost row is reported at its own station only, after the reason of a refused save, and a message of an earlier save does not hide a lost job", async () => {
  const { env, key, byOther } = floorJob({ batches: 2 });
  const ui = env.context.MNP_RUBBERFLOW_FLOOR_UI.state;
  const page = floorPage(env, "p=mixing");
  page.pick(key(1, 1));
  byOther(1, 1);
  assert.doesNotMatch(floorPage(env, "p=finishing").html, /data-rff-problem/, "nothing was ticked at this station");
  ui.error = { key: null, table: "mixing", text: "ยางยังตากไม่ครบเวลา" };
  assert.match(floorPage(env, "p=mixing").html, /data-rff-problem>ยางยังตากไม่ครบเวลา · 1 ล็อตที่ติ๊กไว้/);
  const work = () => floorPage(env, `p=work&job=${encodeURIComponent(key(1, 1))}`).html;
  ui.done = { lots: ["MX-1"], keys: ["mx:OTHER:1|mix1"], text: "บันทึกแล้ว" };
  assert.match(work(), /role="alert">ขั้นนี้มีคนบันทึกแล้ว</);
  ui.done = { lots: ["MX-1"], keys: [key(1, 1)], text: "บันทึกแล้ว" };
  assert.doesNotMatch(work(), /ขั้นนี้มีคนบันทึกแล้ว/, "no false alarm for the user's own save");
});

// ใบสั่งผลิตสมมติที่ยังเปิดอยู่ (ค่าอื่นมาจากใบสั่งผลิตในชุดสาธิต)
function addOrder(env, id, itemCode, days, extra = {}) {
  const { DAY } = env.context.MNP_RUBBERFLOW_RULES;
  const base = env.store.data().orders[0];
  env.store.data().orders.push({ ...structuredClone(base), id, itemCode, demoItemCode: undefined, status: "released", customer: "ลูกค้าตัวอย่าง ก", color: "ดำ", dueDate: Date.now() + days * DAY, ...extra });
}
const needRows = (html) => html.match(/<li class="rfs-need[\s\S]*?<\/li>/g) ?? [];

test("codes on order without a sheet: listed by delivery date, a draft leads to that draft, and the new-sheet form opens with the code", async () => {
  const env = load();
  env.store.setUser("U02");
  const drafts = env.store.data().standards.filter((row) => row.status === "draft");
  addOrder(env, "WO-T-1", "RB-DM08-01-RD02-300-0-50", 9);
  addOrder(env, "WO-T-2", "RB-DM08-01-RD02-300-0-50", -3);
  addOrder(env, "WO-T-3", "RB-DM09-01-300-0-50", -2);
  addOrder(env, "WO-T-4", drafts[0].itemCode, 4);
  const all = await env.render("p=recipes&view=std");
  assert.match(text(all), /สั่งผลิตแล้ว ยังไม่มีใบ ?4/, "three codes here and one demo order");
  const html = await env.render("p=recipes&view=std&st=none");
  const rows = needRows(html).map((row) => text(row).replace(/\s+/g, " ").trim());
  assert.equal(rows.length, 4);
  assert.match(html, /class="rfs-page is-alone"/, "no sheet beside a list of codes that have none");
  assert.match(rows[0], /RB-DM08-01-300-0-50 .*RD02 ?เลยกำหนดส่ง .* WO-T-2 และอีก 1 ใบสั่งผลิต ?สร้างใบ/);
  assert.match(rows[1], /RB-DM09-01-300-0-50 ?เลยกำหนดส่ง .* WO-T-3 ?สร้างใบ/);
  assert.match(rows.find((row) => row.includes("WO-T-4")), /มีร่างแล้ว รออนุมัติ ?เปิดร่าง$/, "no second sheet for a code that has a draft");
  assert.match(rows.find((row) => row.includes("OR-4030")), /รหัสไม่ใช่รูปแบบ RB- ออกใบมาตรฐานไม่ได้$/);
  assert.doesNotMatch(rows.join(), /ดำ/, "the order's colour is not shown as a fact");
  assert.doesNotMatch(html, /undefined|NaN|Infinity/);
  assert.equal(needRows(await env.render("p=recipes&view=std&st=none&q=WO-T-3")).length, 1);
  assert.match(await env.render("p=recipes&view=std&st=none&q=zzz"), /ไม่พบใบที่ตรงกับ “zzz”/);

  const page = standardsPage(env, "p=recipes&view=std&st=none");
  await page.click("[data-rfs-new]", { rfsNew: "RB-DM08-01-RD02-300-0-50" });
  assert.match(page.node.innerHTML, /data-rfs-f="itemCode"[^>]*value="RB-DM08-01-300-0-50"/);
  assert.match(page.node.innerHTML, /data-rfs-f="color"[^>]*value="RD02"/);
  const bare = standardsPage(env, "p=recipes&view=std&st=none");
  await bare.click("[data-rfs-new]", { rfsNew: "RB-DM09-01-300-0-50" });
  assert.match(bare.node.innerHTML, /data-rfs-f="itemCode"[^>]*value="RB-DM09-01-300-0-50"/);
  assert.doesNotMatch(bare.node.innerHTML, /data-rfs-f="color"[^>]*value="[^"]/, "the colour is asked, not guessed");
  const open = standardsPage(env, "p=recipes&view=std&st=none");
  await open.click("[data-rfs-open]", { rfsOpen: drafts[0].id });
  assert.match(env.log.hash, new RegExp(`st=none.*sel=${drafts[0].id}`));
  assert.match(open.node.innerHTML, /rfs-flow/);
});

test("codes on order without a sheet: what is typed for one code stays with that code, and saving makes a draft of it", async () => {
  const env = load();
  env.store.setUser("U02");
  addOrder(env, "WO-T-1", "RB-DM08-01-RD02-300-0-50", 9);
  addOrder(env, "WO-T-2", "RB-DM09-01-300-0-50", 5);
  const key = "new:RB-DM08-01-RD02-300-0-50";
  const page = standardsPage(env, "p=recipes&view=std&st=none");
  await page.click("[data-rfs-new]", { rfsNew: "RB-DM08-01-RD02-300-0-50" });
  assert.doesNotMatch(await env.render("p=recipes&view=std&st=none"), /กรอกต่อ/, "opening the form is not an edit");
  env.log.hash = `#/rubberflow?p=recipes&view=std&st=none&sel=${encodeURIComponent(key)}`;
  page.type(key, "oven.temp", "150");
  const rows = needRows(await env.render("p=recipes&view=std&st=none"));
  assert.match(rows.find((row) => row.includes("WO-T-1")), />กรอกต่อ</);
  assert.match(rows.find((row) => row.includes("WO-T-2")), />สร้างใบ</);
  await page.submit(key);
  const made = env.store.data().standards.find((row) => row.itemCode === "RB-DM08-01-300-0-50");
  assert.deepEqual([made?.color, made?.status, made?.values.oven.temp.target], ["RD02", "draft", 150], env.log.toasts.at(-1)?.[0]);
  assert.match(text(needRows(await env.render("p=recipes&view=std&st=none")).find((row) => row.includes("WO-T-1"))), /มีร่างแล้ว ต้องแก้\s*เปิดร่าง/);
});

test("codes on order without a sheet: people who cannot draft see the list without the button, and a full set of sheets hides the bar", async () => {
  const env = load();
  env.store.setUser("U02");
  addOrder(env, "WO-T-1", "RB-DM08-01-RD02-300-0-50", 9);
  const ctx = env.ctx("p=recipes&view=std&st=none");
  const reader = env.context.MNP_RUBBERFLOW_STANDARDS.view({ ...ctx, can: () => false });
  assert.match(reader.html, /WO-T-1/);
  assert.doesNotMatch(reader.html, /data-rfs-new|data-rfs-pick/);
  env.store.data().orders = env.store.data().orders.filter((order) => order.id !== "WO-T-1" && env.context.MNP_RUBBERFLOW_RULES.orderItemCode(order).startsWith("RB-"));
  assert.doesNotMatch(await env.render("p=recipes&view=std"), /rfs-needbar/);
  assert.match(await env.render("p=recipes&view=std&st=none"), /ใบสั่งผลิตที่เปิดอยู่มีใบมาตรฐานใช้งานครบแล้ว/);
  env.store.data().standards = [];
  addOrder(env, "WO-T-2", "RB-DM08-01-RD02-300-0-50", 9);
  assert.match(await env.render("p=recipes&view=std&st=none"), /WO-T-2/, "the list works before the first sheet exists");
});

test("sheets that need a fix can be narrowed by cause, and the cause chosen is the one the row names first", async () => {
  const env = load();
  env.store.setUser("U02");
  const base = env.store.data().standards.find((row) => row.status === "draft" && env.context.MNP_RUBBERFLOW_RULES.standardState(row) === "ready");
  const add = (id, extra) => env.store.data().standards.push({ ...structuredClone(base), id, color: id, ...extra });
  add("CODE", { unknownCode: true });
  add("BOTH", { unknownCode: true, issues: [{ path: "oven.min", text: "อ่านได้สองค่า" }] });
  add("NOTE", { issues: [{ path: "", text: "หมายเหตุจากใบเดิม" }] });
  const fix = await env.render("p=recipes&view=std&st=fix");
  const chips = text(fix.match(/<div class="rfs-whys"[\s\S]*?<\/div>/)[0]).replace(/\s+/g, " ");
  assert.match(chips, /รหัสยาง 2.*ขาดค่า 1.*ปัญหาจากใบเดิม 2/);
  assert.doesNotMatch(await env.render("p=recipes&view=std"), /rfs-whys/, "only under the state it explains");
  const list = (html) => [...html.matchAll(/data-rfs-open="([^"]+)"/g)].map((match) => match[1]);
  const note = await env.render("p=recipes&view=std&st=fix.note");
  assert.deepEqual(list(note).sort(), ["BOTH", "NOTE"]);
  assert.match(note.slice(note.indexOf('data-rfs-open="BOTH"')), /^[\s\S]*?<small[^>]*>อ่านได้สองค่า/);
  assert.deepEqual(list(await env.render("p=recipes&view=std&st=fix.code")).sort(), ["BOTH", "CODE"]);
  assert.equal(list(await env.render("p=recipes&view=std&st=fix.zzz")).length, 4, "an unknown cause shows every sheet that needs a fix");
  const page = standardsPage(env, "p=recipes&view=std&st=fix");
  await page.click("[data-rfs-why]", { rfsWhy: "code" });
  assert.match(env.log.hash, /st=fix\.code/);
  await page.click("[data-rfs-why]", { rfsWhy: "code" });
  assert.match(env.log.hash, /st=fix(&|$)/, "a second tap shows every cause again");
});

test("bulk approval: every value that holds a lot is shown with its tolerance, and sheets with an open tolerance come apart", async () => {
  const env = load();
  env.store.setUser("U02");
  const { data } = env.store;
  const rules = env.context.MNP_RUBBERFLOW_RULES;
  const base = data().standards.find((row) => row.itemCode === DOOR_STD && row.status === "approved");
  const closed = { ...structuredClone(base), id: "STD-CLOSED", status: "draft", rev: 3 };
  closed.values.oven = { ...closed.values.oven, temp: { target: 92, tol: 5 }, min: { target: 40, tol: 2 } };
  closed.values.raw = Object.fromEntries(Object.entries(closed.values.raw).map(([id, pair]) => [id, { ...pair, tol: 0.1 }]));
  const open = { ...structuredClone(closed), id: "STD-OPEN", color: "RD02", rev: 1, customer: "ลูกค้าตัวอย่าง ก" };
  open.values.oven.min = { target: 45 };
  data().standards.push(closed, open);
  data().standardTols = data().standardTols.map((row) => (row.id === "ovenMin" ? { ...row, tol: null } : row));
  assert.deepEqual([rules.standardOpenTols(closed.values, rules.standardTols(data())).length > 0, rules.standardOpenTols(open.values, rules.standardTols(data())).length > 0], [false, true]);
  const dialog = env.context.MNP_RUBBERFLOW_DIALOGS.standardApprove(env.ctx(), { ids: ["STD-CLOSED", "STD-OPEN"] }).html;
  const [first, second] = dialog.match(/<section class="rfs-bulk">[\s\S]*?<\/section>/g);
  assert.match(text(first), /^\s*ยังมีค่าที่ไม่กักล็อต 1 ใบ[\s\S]*RD02[\s\S]*ลูกค้าตัวอย่าง ก[\s\S]*Rev\.1/);
  assert.match(first, /<b class="is-off">45<\/b>/);
  assert.match(text(second), /^\s*กักล็อตได้ทุกค่า 1 ใบ[\s\S]*Rev\.3 แทน Rev\.2/);
  assert.match(second, /<b>92 ?± ?5<\/b>/);
  assert.match(second, /<b>40 ?± ?2<\/b>/);
  assert.match(second, /<b>88 ?± ?5<\/b>/, "the department's tolerance is the one that will be used");
  assert.doesNotMatch(second, /is-off/);
  assert.match(text(dialog), /แทนที่ใบที่ใช้งานอยู่ 1 ใบ มีผลกับล็อตที่บันทึกหลังจากนี้/);
  assert.match(dialog, /data-rf-args='[^']*STD-CLOSED[^']*STD-OPEN/);
  assert.doesNotMatch(env.context.MNP_RUBBERFLOW_DIALOGS.standardApprove(env.ctx(), { ids: ["STD-OPEN"] }).html, /rfs-bulk/, "one sheet keeps its own dialog");
});

test("a sheet with a second draft says in its row why it cannot be ticked, and the new parts escape text from the data", async () => {
  const env = load();
  env.store.setUser("U02");
  const all = env.store.data().standards;
  const ready = all.filter((row) => row.status === "draft" && env.context.MNP_RUBBERFLOW_RULES.standardState(row) === "ready");
  all.push({ ...structuredClone(ready[0]), id: "STD-TWIN" });
  const html = await env.render("p=recipes&view=std&st=ready");
  assert.match(html, /data-rfs-pick="STD-TWIN" disabled aria-describedby="rfs-twin-STD-TWIN"/);
  assert.match(html, /<small id="rfs-twin-STD-TWIN">มีร่างซ้ำ เปิดใบแล้วอนุมัติทีละใบ<\/small>/);
  assert.doesNotMatch(html, new RegExp(`id="rfs-twin-${ready[1].id}"`));
  env.store.setUser("U03");
  assert.doesNotMatch(await env.render("p=recipes&view=std&st=ready"), /rfs-twin-/, "people who cannot approve have no box to explain");

  env.store.setUser("U02");
  addOrder(env, XSS, "RB-DM08-01-300-0-50", 2, { customer: XSS });
  addOrder(env, "WO-T-9", `RB-${XSS}`, 1);
  all.push({ ...structuredClone(ready[1]), id: "STD-X", color: XSS, customer: XSS });
  for (const query of ["st=none", "st=ready", `st=none&sel=${encodeURIComponent(`new:${XSS}`)}`, `st=${encodeURIComponent(`fix.${XSS}`)}`]) assert.doesNotMatch(await env.render(`p=recipes&view=std&${query}`), /<script>alert/i, query);
  assert.doesNotMatch(env.context.MNP_RUBBERFLOW_DIALOGS.standardApprove(env.ctx(), { ids: [ready[1].id, "STD-X"] }).html, /<script>alert/i);
});

test("the alert for waiting sheets reaches the approver only and opens the list that waits", async () => {
  const env = load();
  env.store.setUser("U02");
  const count = (html) => Number(/แจ้งเตือน \((\d+)\)/.exec(text(html))?.[1]);
  const head = count(await env.render("p=recipes&view=std"));
  const alerts = env.context.MNP_RUBBERFLOW_DIALOGS.alerts(env.ctx());
  assert.match(alerts.html ?? alerts, /ใบมาตรฐานรออนุมัติ 2 ใบ[\s\S]*?href="#\/rubberflow\?p=recipes&amp;view=std&amp;st=ready"/);
  env.store.setUser("U03");
  assert.equal(count(await env.render("p=recipes&view=std")), head - 1);
  const other = env.context.MNP_RUBBERFLOW_DIALOGS.alerts(env.ctx());
  assert.doesNotMatch(other.html ?? other, /ใบมาตรฐานรออนุมัติ/);
});
