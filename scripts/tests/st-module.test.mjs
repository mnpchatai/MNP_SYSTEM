import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

// โมดูลคลังวัตถุดิบ (ST) #/st · modules/st-pages.js (โรงงาน ขั้น 3 · 20261220010000) และคลังเคมีของ RB (แท็บแรกของ RubberFlow p=warehouse)
// เมนู · ใครเปิดหน้าไหนได้ (ST / PP / ผู้จัดการ เต็ม · RB ดูเคมีอย่างเดียว · WH ดูและนับของซื้อ · คนอื่นไม่พบหน้า) · ในคลังไม่แสดงของที่ยอด 0 · ตัวกรองชนิด · ทีละ 100 แถว
// · การเปลี่ยนที่อยู่ของ BOM p=stock · งานของฉัน (ใบขอเบิก ใบคืน ใบสั่งซื้อ) · หน้าต่างจ่ายเคมีแสดงล็อต FEFO · ถ้อยคำที่บอกชื่อคลัง
const FILES = [
  "vendor/qrcode-generator/qrcode.js", "modules/ui-icons.js", "modules/department-access.js",
  "modules/rubberflow-rules.js", "modules/rubberflow-derive.js", "modules/rubberflow-actions.js", "modules/rubberflow-seed.js", "modules/rubberflow-store.js",
  "modules/rubberflow-ui.js", "modules/factory-kit.js", "modules/rubberflow-pages-standards.js", "modules/rubberflow-pages-plan.js", "modules/rubberflow-floor.js", "modules/rubberflow-pages-floor.js", "modules/rubberflow-pages-line.js", "modules/rubberflow-pages-quality.js", "modules/rubberflow-documents.js", "modules/module-rubberflow.js",
  "modules/bom-rules.js", "modules/bom-xlsx.js", "modules/bom-actions.js", "modules/bom-seed.js", "modules/bom-store.js", "modules/bom-pages.js", "modules/bom-hub.js", "modules/module-bom.js",
  "modules/st-pages.js", "modules/module-st.js", "modules/module-sr.js", "modules/qa-pages.js", "modules/module-qa.js", "modules/gr-pages.js", "modules/dept-pages.js", "modules/module-gr.js", "modules/module-pt.js", "modules/module-bg.js", "modules/module-pk.js", "modules/wh-pages.js", "modules/module-wh.js",
];
const escapeHtml = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
const read = (file) => fs.readFileSync(file, "utf8");
const emp = (dept, role = "employee", extra = {}) => ({ department: { code: dept }, role: { code: role }, isSandbox: true, ...extra });
const h1Of = (html) => (html.match(/<h1>([^<]*)<\/h1>/) ?? [])[1] ?? "";
const cardsOf = (html) => html.match(/<article class="card rf-card bom-job[\s\S]*?<\/article>/g) ?? [];
const rowsOf = (html) => (html.match(/<tbody>([\s\S]*?)<\/tbody>/) ?? [])[1]?.split("<tr").slice(1) ?? [];
const XSS = "<script>alert(1)</script>";

function load({ employee = emp("ST"), bomUser = "B08", rfUser = "U04" } = {}) {
  const context = vm.createContext({});
  const app = { innerHTML: "" };
  const log = { renders: 0, notFound: 0, hash: "#/st", toasts: [] };
  const fakes = {};
  const node = () => ({
    handlers: {}, dataset: {}, value: "", disabled: false, textContent: "", innerHTML: "", tagName: "DIV", classList: { toggle() {}, add() {}, remove() {} }, files: [],
    addEventListener(type, handler) { this.handlers[type] = handler; }, querySelector: (selector) => fakes[selector]?.[0] ?? null, querySelectorAll: (selector) => fakes[selector] ?? [],
    focus() {}, dispatchEvent() {}, close() {}, remove() {}, showModal() {},
  });
  const generic = () => ({ ...node(), querySelector: () => generic(), querySelectorAll: () => [], addEventListener() {} });
  const root = node();
  const storage = new Map();
  Object.assign(context, {
    window: context, addEventListener() {}, escapeHtml, showToast: (message, kind) => log.toasts.push([message, kind ?? "ok"]), friendlyError: (error) => String(error?.message ?? error),
    renderRoute: async () => { log.renders += 1; }, confirmDialog: async () => true, URLSearchParams, Intl, Date, structuredClone, setInterval: () => 0, setTimeout: () => 0, encodeURIComponent,
    location: { get hash() { return log.hash; }, set hash(value) { log.hash = value.startsWith("#") ? value : `#${value}`; }, replace(value) { log.hash = value; } },
    app, state: { employee },
    shell: (content, path, title) => `<shell path="${path}" title="${escapeHtml(title)}">${content}</shell>`,
    bindShell() {}, loadingShell() {}, renderNotFound: () => { log.notFound += 1; app.innerHTML = "<notfound></notfound>"; },
    currentRoute: () => { const raw = log.hash.replace(/^#\/?/, ""); const [path, query = ""] = raw.split("?"); return { path, params: new URLSearchParams(query) }; },
    document: { querySelector: () => root, querySelectorAll: () => [], body: root, activeElement: null, createElement: () => generic(), addEventListener() {} },
    localStorage: { getItem: (key) => (storage.has(key) ? storage.get(key) : null), setItem: (key, value) => storage.set(key, String(value)), removeItem: (key) => storage.delete(key) },
    FormData: class { constructor(form) { this.values = form?.__values ?? {}; } entries() { return Object.entries(this.values).flatMap(([key, value]) => (Array.isArray(value) ? value.map((item) => [key, item]) : [[key, value]])); } get(key) { return this.values[key] ?? null; } },
    MNP_REQUEST_MODULES: {}, TextDecoder, Uint8Array, DataView,
  });
  for (const file of FILES) vm.runInContext(read(file), context, { filename: file });
  const modules = context.MNP_REQUEST_MODULES;
  const bom = context.MNP_BOM.store;
  if (bomUser) bom.setUser(bomUser);
  const rf = context.MNP_RUBBERFLOW;
  if (rfUser) rf.store.setUser(rfUser);
  const open = async (query = "") => {
    log.hash = `#/st${query ? `?${query}` : ""}`;
    app.innerHTML = "";
    await modules.FACTORY_ST.pages.st(new URLSearchParams(query));
    return app.innerHTML;
  };
  const rfOpen = async (query) => {
    log.hash = `#/rubberflow?${query}`;
    app.innerHTML = "";
    await modules.RUBBERFLOW.pages.rubberflow(new URLSearchParams(query));
    return app.innerHTML;
  };
  const bomOpen = async (query) => {
    log.hash = `#/pp?${query}`;
    app.innerHTML = "";
    await modules.BOM.pages.pp(new URLSearchParams(query));
    return app.innerHTML;
  };
  return { context, app, log, fakes, modules, bom, rf, open, rfOpen, bomOpen, setEmployee: (next) => { context.state.employee = next; } };
}
const navOf = (env) => {
  const item = env.modules.FACTORY_ST.nav[0];
  return [...item.subnav(item.path).matchAll(/<a class="rf-nav-item( is-active)?" href="([^"]*)"[^>]*>[\s\S]*?<span class="rf-nav-text">([^<]*)<\/span>(?:<span class="rf-nav-count"[^>]*>(\d+)<\/span>)?<\/a>/g)]
    .map((match) => ({ label: match[3], href: match[2], active: Boolean(match[1]), count: match[4] ? Number(match[4]) : 0 }));
};

test("menu: งานของฉัน first (with the count of the cards), then ในคลัง, วัตถุดิบที่กัก, ใบสั่งซื้อ, จ่ายออก, รับคืน, นับสต็อก; the item and lot pages belong to ในคลัง", async () => {
  const env = load();
  const html = await env.open();
  assert.equal(h1Of(html), "งานของฉัน");
  const items = navOf(env);
  assert.deepEqual(items.map((item) => [item.label, item.href]), [["งานของฉัน", "#/st"], ["ในคลัง", "#/st?tab=stock"], ["วัตถุดิบที่กัก", "#/st?tab=hold"], ["ใบสั่งซื้อ", "#/st?tab=po"], ["จ่ายออก", "#/st?tab=issue"], ["รับคืน", "#/st?tab=returns"], ["นับสต็อก", "#/st?tab=count"], ["แผนผลิต", "#/st?tab=gantt"]]);
  assert.equal(items[0].count, cardsOf(html).length, "the menu number is the number of cards on the page");
  assert.ok(items[0].count > 0, "the demo has work for the store");
  for (const [tab, label] of [["stock", "ในคลัง"], ["hold", "วัตถุดิบที่กัก"], ["po", "ใบสั่งซื้อ"], ["issue", "จ่ายออก"], ["returns", "รับคืน"], ["count", "นับสต็อก"]]) assert.equal(h1Of(await env.open(`tab=${tab}`)), label, tab);
  const lotNo = env.rf.store.data().materialLots.find((lot) => lot.qtyKg > 0).lotNo;
  await env.open(`lot=${encodeURIComponent(lotNo)}`);
  assert.equal(navOf(env).find((item) => item.active)?.label, "ในคลัง", "a lot page sits under ในคลัง");
});

test("who opens #/st: ST staff and head, PP and the managers see the module; RB and WH only reach their pages by link; QA works in #/qa; everyone else gets not found", async () => {
  const { modules, context } = load();
  const allowed = [emp("ST"), emp("ST", "department_manager"), emp("PP"), emp("AD", "admin"), emp("PP", "factory_manager"), emp("OFFICE", "general_manager")];
  const hidden = [emp("RB"), emp("RB", "department_manager"), emp("WH"), emp("QA"), emp("QA", "department_manager"), emp("GR"), emp("SR", "department_manager"), emp("ID"), emp("HR"), { ...emp("ST"), isSandbox: false }];
  for (const employee of allowed) assert.equal(modules.FACTORY_ST.navAllowed(employee), true, JSON.stringify(employee));
  for (const employee of hidden) assert.equal(modules.FACTORY_ST.navAllowed(employee), false, `${JSON.stringify(employee)} has no menu entry`);
  const pages = context.MNP_ST_PAGES;
  assert.deepEqual([emp("RB"), emp("WH"), emp("QA"), emp("QA", "department_manager"), emp("GR"), emp("ST")].map(pages.guest), ["rb", "wh", null, null, null, null], "the guest modes by department (QA is no guest since step 5)");
  for (const employee of [emp("GR"), emp("SR"), emp("ID"), emp("HR"), emp("GR", "department_manager"), emp("QA"), emp("QA", "department_manager"), { ...emp("RB"), isSandbox: false }, { ...emp("QA"), isSandbox: false }]) {
    const env = load({ employee, bomUser: null });
    await env.open("tab=stock");
    assert.equal(env.log.notFound, 1, `${JSON.stringify(employee)} is refused`);
  }
});

test("RB sees the chemicals of the ST store read-only: one list of lots, no filter, no button, no other page", async () => {
  const env = load({ employee: emp("RB"), bomUser: "B04", rfUser: "U05" });
  const html = await env.open("tab=stock");
  assert.equal(env.log.notFound, 0);
  assert.equal(h1Of(html), "ในคลัง");
  const rows = rowsOf(html);
  assert.ok(rows.length > 0, "the demo ST store holds chemical lots");
  assert.ok(rows.every((row) => /href="#\/st\?lot=/.test(row)), "only chemical lots");
  assert.doesNotMatch(html, /data-rf-open|data-rf-action|data-rf-form|data-st-filter|data-rf-scope/, "read-only: no button, form or filter");
  for (const tab of ["po", "issue", "returns", "count", ""]) assert.equal(h1Of(await env.open(tab ? `tab=${tab}` : "")), "ในคลัง", `RB on ${tab || "work"} sees ในคลัง`);
  const part = env.bom.data().items.find((item) => item.kind === "PURCHASED");
  assert.equal(h1Of(await env.open(`part=${encodeURIComponent(part.code)}`)), "ในคลัง", "no purchased-part page for RB");
  const lotNo = env.rf.store.data().materialLots.find((lot) => lot.qtyKg > 0).lotNo;
  const lot = await env.open(`lot=${encodeURIComponent(lotNo)}`);
  assert.match(lot, /คลัง ST[\s\S]*คลัง RB/, "the lot page shows both stores");
  assert.doesNotMatch(lot, /data-rf-open|data-rf-action|data-rf-scope/, "no label or hold button for RB");
});

test("QA is no guest of #/st any more: hold and release of chemical lots moved to #/qa?tab=material; the RubberFlow warehouse tab points QA there", async () => {
  const env = load({ employee: emp("QA"), bomUser: "B12", rfUser: "U09" });
  for (const query of ["tab=stock", "tab=po", "tab=count", ""]) {
    await env.open(query);
    assert.equal(env.log.notFound > 0, true, `QA gets not found on #/st${query ? `?${query}` : ""}`);
    env.log.notFound = 0;
  }
  const lotNo = env.rf.store.data().materialLots.find((row) => row.qtyKg > 0).lotNo;
  await env.open(`lot=${encodeURIComponent(lotNo)}`);
  assert.equal(env.log.notFound, 1, "a lot link of the old QA guest page is gone: QA works in #/qa");
  // the stock rights of a QA account are unchanged (hold yes, the rest no) and the release is the head's
  const rfApi = env.context.MNP_RUBBERFLOW_STORE;
  const qa = rfApi.personaUser({ ...emp("QA"), id: "qa" });
  assert.deepEqual(["holdMaterial", "issueChem", "requestChem", "countRb", "purchase", "receiveMaterial", "qaRelease"].map((right) => rfApi.can(qa, right)), [true, false, false, false, false, false, false]);
  const head = rfApi.personaUser({ ...emp("QA", "department_manager"), id: "qah" });
  assert.equal(rfApi.can(head, "qaRelease"), true, "the QA head releases");
  // step 6: RubberFlow is for RB, planning and the managers: QA gets not found on its warehouse page (the held chemicals are in #/qa?tab=material)
  const before = env.log.notFound;
  await env.rfOpen("p=warehouse");
  assert.equal(env.log.notFound, before + 1, "QA staff cannot open the RubberFlow warehouse page");
});

test("the lot page of #/st: the hold button needs the hold right, the release button needs the QA-head right (the demo QC role has both, a planner neither); a database ST account never releases", async () => {
  const env = load({ rfUser: "U09" });
  const lot = env.rf.store.data().materialLots.find((row) => row.qtyKg > 0 && row.status !== "hold" && row.expiry > Date.now());
  const page = await env.open(`lot=${encodeURIComponent(lot.lotNo)}`);
  assert.match(page, /data-rf-action="setMaterialLotStatus"[^>]*>กักกัน</, "the hold button");
  assert.equal(env.rf.runAction("setMaterialLotStatus", { lotNo: lot.lotNo, status: "hold" }, "ok"), true, JSON.stringify(env.log.toasts));
  const held = await env.open(`lot=${encodeURIComponent(lot.lotNo)}`);
  assert.match(held, /data-rf-action="setMaterialLotStatus"[^>]*>ปลดกักกัน</, "the demo QC role releases");
  assert.doesNotMatch(held, />กักกัน</);
  env.rf.store.setUser(env.rf.store.data().users.find((row) => row.role === "planner").id);
  const planner = await env.open(`lot=${encodeURIComponent(lot.lotNo)}`);
  assert.doesNotMatch(planner, /ปลดกักกัน</, "no release button without the QA-head right");
  const rfApi = env.context.MNP_RUBBERFLOW_STORE;
  assert.equal(rfApi.can(rfApi.personaUser({ ...emp("ST"), id: "st" }), "qaRelease"), false);
  assert.equal(rfApi.can(rfApi.personaUser({ ...emp("ST", "department_manager"), id: "sth" }), "qaRelease"), false, "an ST head is no QA head");
  assert.equal(rfApi.can(rfApi.personaUser({ ...emp("ST"), id: "st" }), "holdMaterial"), true, "but ST still holds");
  assert.equal(rfApi.can(rfApi.personaUser({ ...emp("PP", "factory_manager"), id: "fm" }), "qaRelease"), true);
  // releasing a held chemical lot (owner order 2026-11-24): the ST head (manager or assistant manager) may, ST staff may not; the QA head and the managers still may
  const releases = (employee) => rfApi.can(rfApi.personaUser({ ...employee, id: "x" }), "releaseMaterial");
  assert.deepEqual([emp("ST"), emp("ST", "department_manager"), emp("ST", "assistant_department_manager"), emp("QA"), emp("QA", "department_manager"), emp("PP"), emp("RB", "department_manager"), emp("PP", "factory_manager")].map(releases),
    [false, true, true, false, true, false, false, true]);
  // a database account: the lot page shows the release button to the ST head only (same button as the held-material page)
  for (const [employee, shown] of [[emp("ST", "department_manager", { id: "sth" }), true], [emp("ST", "staff", { id: "st" }), false]]) {
    env.setEmployee(employee);
    env.context.MNP_RUBBERFLOW.store.user = () => rfApi.personaUser(employee);
    const html = await env.open(`lot=${encodeURIComponent(lot.lotNo)}`);
    assert.equal(/data-rf-right="releaseMaterial"[^>]*>ปลดกักกัน</.test(html), shown, `${employee.role.code}: release button ${shown ? "shown" : "hidden"}`);
  }
});

test("วัตถุดิบที่กัก (#/st?tab=hold): the held chemical lots in ST too, one implementation with #/qa?tab=material; the ST head releases, ST staff hold and read the rule once", async () => {
  const env = load();
  const rfApi = env.context.MNP_RUBBERFLOW_STORE;
  const asDb = (employee) => { env.setEmployee(employee); env.context.MNP_RUBBERFLOW.store.user = () => rfApi.personaUser(employee); };
  const data = env.rf.store.data();
  const material = data.materialLots.find((lot) => lot.status === "hold");
  assert.ok(material, "the demo seed holds a chemical lot");
  const available = data.materialLots.find((lot) => lot.status !== "hold" && lot.qtyKg > 0);
  const rule = "ปลดกักกันวัตถุดิบได้เฉพาะหัวหน้า QA หัวหน้า ST หรือผู้จัดการโรงงาน/ผู้ดูแลระบบ";
  // ST staff: the held lot is listed, no release button, the rule once above the table; a search offers the hold
  asDb(emp("ST", "staff", { id: "st" }));
  const staff = await env.open("tab=hold");
  assert.equal(h1Of(staff), "วัตถุดิบที่กัก");
  assert.ok(staff.includes(escapeHtml(material.lotNo)), "the held lot is listed");
  assert.doesNotMatch(staff, /ปลดกักกัน</, "ST staff cannot release");
  assert.equal(staff.split(rule).length - 1, 1, "the rule is said once");
  const found = await env.open(`tab=hold&q=${encodeURIComponent(available.lotNo)}`);
  assert.match(found, /data-rf-action="setMaterialLotStatus"[^>]*>กักกัน</, "ST staff hold an available lot from here as well");
  assert.equal(cardsOf(await env.open("")).filter((card) => card.includes("วัตถุดิบที่กักรอปลดกักกัน")).length, 0, "no held-chemical card on งานของฉัน for staff who cannot release");
  // ST head: the release button on each held lot, and one card on งานของฉัน that leads to the page
  for (const head of [emp("ST", "department_manager", { id: "sth" }), emp("ST", "assistant_department_manager", { id: "stah" })]) {
    asDb(head);
    const html = await env.open("tab=hold");
    assert.match(html, /data-rf-right="releaseMaterial"[^>]*data-rf-action="setMaterialLotStatus"|data-rf-action="setMaterialLotStatus"[^>]*data-rf-right="releaseMaterial"/, `${head.role.code} releases`);
    assert.ok(!html.includes(rule), "no rule sentence for someone who may release");
    const work = await env.open("");
    const card = cardsOf(work).find((entry) => entry.includes("วัตถุดิบที่กักรอปลดกักกัน")) ?? "";
    assert.ok(card.includes(escapeHtml(material.lotNo)) && card.includes('href="#/st?tab=hold"'), "one card lists the held lots and leads to the page");
    assert.equal(navOf(env)[0].count, cardsOf(work).length, "the menu number counts the card");
  }
  // many held lots: the card shows five and says how many more (the card pattern of the store)
  for (const lot of data.materialLots) lot.status = "hold";
  const many = cardsOf(await env.open("")).find((entry) => entry.includes("วัตถุดิบที่กักรอปลดกักกัน")) ?? "";
  assert.equal((many.match(/<li>/g) ?? []).length, 5);
  // งานนับเฉพาะล็อตที่ยังมียอด (ST + RB) · ล็อตที่หมดแล้วยังอยู่ในตารางหน้าวัตถุดิบที่กัก
  const R = env.context.MNP_RUBBERFLOW_RULES;
  const withStock = data.materialLots.filter((lot) => R.lotKg(lot, "ST") + R.lotKg(lot, "RB") > 0.0001).length;
  assert.ok(withStock < data.materialLots.length, "the seed has an empty lot, so the rule is exercised");
  assert.match(many, new RegExp(`วัตถุดิบที่กักรอปลดกักกัน ${withStock} ล็อต`));
  assert.match(many, new RegExp(`อีก ${withStock - 5} ล็อต`));
  // the actions say the same as the page (and the database): ST head releases, ST staff are refused in Thai, ST staff still hold
  const A = env.context.MNP_RUBBERFLOW_ACTIONS;
  const base = structuredClone(env.rf.store.data());
  const ctxOf = (employee) => ({ now: Date.now(), remote: true, user: rfApi.personaUser({ ...employee, id: "x" }) });
  assert.doesNotThrow(() => A.setMaterialLotStatus(structuredClone(base), { lotNo: material.lotNo, status: "available" }, ctxOf(emp("ST", "department_manager"))));
  assert.throws(() => A.setMaterialLotStatus(structuredClone(base), { lotNo: material.lotNo, status: "available" }, ctxOf(emp("ST", "staff"))), (error) => error.message.includes(rule));
  const fresh = structuredClone(base);
  fresh.materialLots[0].status = "available";
  assert.doesNotThrow(() => A.setMaterialLotStatus(fresh, { lotNo: fresh.materialLots[0].lotNo, status: "hold" }, ctxOf(emp("ST", "staff"))));
  // the Thai refusal of the database code
  const mapped = rfApi.mapRemoteError({ code: "RF_MATERIAL_RELEASE_HEAD_ONLY", message: "RF_MATERIAL_RELEASE_HEAD_ONLY" });
  assert.equal(mapped.code, "RF_MATERIAL_RELEASE_HEAD_ONLY");
  assert.equal(mapped.message, rule);
  // one implementation: the table, the release button and the rule live in factory-kit.js; both pages only call it
  const kit = read("modules/factory-kit.js");
  for (const file of ["modules/st-pages.js", "modules/qa-pages.js"]) {
    const source = read(file);
    assert.match(source, /F\.heldMaterialView\(ctx, rf\.data, \{ release: rfCan\([^)]*"releaseMaterial"\)/, `${file} calls the shared page`);
    for (const copied of ["ไม่มีล็อตวัตถุดิบที่กัก", "ค้นหาล็อตหรือวัตถุดิบที่จะกักกัน", 'status: "available"']) assert.ok(!source.includes(copied), `${file} has no copy of ${copied}`);
  }
  for (const piece of ["ไม่มีล็อตวัตถุดิบที่กัก", "ค้นหาล็อตหรือวัตถุดิบที่จะกักกัน", 'data-rf-right="releaseMaterial"']) assert.equal(kit.split(piece).length - 1, 1, `factory-kit.js holds ${piece} once`);
  assert.doesNotMatch(read("modules/st-pages.js"), /qaRelease/, "ST no longer asks the QA-head right");
});

test("WH sees the purchased parts of the ST store and counts them (no safety stock, no chemicals, no other page)", async () => {
  const env = load({ employee: emp("WH"), bomUser: "B09", rfUser: null });
  const data = env.bom.data();
  const part = data.items.find((item) => item.kind === "PURCHASED");
  data.stock = [{ itemCode: part.code, qty: 9, safetyQty: 3 }];
  const html = await env.open("tab=stock");
  assert.equal(h1Of(html), "ในคลัง");
  assert.ok(rowsOf(html).every((row) => /href="#\/st\?part=/.test(row)), "only purchased parts");
  assert.match(html, /<nav class="rf-tabs"[\s\S]*ในคลัง[\s\S]*นับสต็อก/, "in-page tabs (no side menu for a guest)");
  const count = await env.open("tab=count");
  assert.equal(h1Of(count), "นับสต็อก");
  assert.match(count, /data-rf-form="countPartStock"/);
  assert.match(count, /name="qty\[\]"/);
  assert.doesNotMatch(count, /name="safetyQty\[\]"/, "WH cannot set the safety stock");
  assert.equal(h1Of(await env.open("tab=po")), "ในคลัง", "no purchase orders for WH");
  const lotNo = env.rf.store.data().materialLots.find((lot) => lot.qtyKg > 0).lotNo;
  assert.equal(h1Of(await env.open(`lot=${encodeURIComponent(lotNo)}`)), "ในคลัง", "no chemical lot page for WH");
  const page = await env.open(`part=${encodeURIComponent(part.code)}`);
  assert.equal(h1Of(page), part.code);
  assert.match(page, /data-rf-form="countPartStock"/);
  assert.doesNotMatch(page, /name="safetyQty\[\]"[^>]*type="number"/);
});

test("ในคลัง: one list of purchased parts and chemical lots with stock only; ~900 zero-stock parts never show; filter by type, search by code, name or lot, 100 rows a page", async () => {
  const env = load();
  const data = env.bom.data();
  for (let n = 0; n < 900; n += 1) data.items.push({ code: `Z-ZERO-${String(n).padStart(3, "0")}`, kind: "PURCHASED", name: `ของซื้อยอดศูนย์ ${n}`, uom: "pcs", active: true });
  for (let n = 0; n < 150; n += 1) {
    const code = `A-STOCK-${String(n).padStart(3, "0")}`;
    data.items.push({ code, kind: "PURCHASED", name: `ของซื้อมีของ ${n}`, uom: "pcs", active: true });
    data.stock.push({ itemCode: code, qty: n + 1, safetyQty: n === 0 ? 5 : 0 });
  }
  const html = await env.open("tab=stock");
  assert.doesNotMatch(html, /Z-ZERO-/, "zero-stock parts are not listed");
  assert.equal(rowsOf(html).length, 100, "100 rows a page");
  assert.match(html, /href="#\/st\?tab=stock&amp;n=200"[^>]*>แสดงเพิ่ม \(อีก \d+\)/);
  const parts = await env.open("tab=stock&kind=part&n=500");
  assert.ok(rowsOf(parts).every((row) => /href="#\/st\?part=/.test(row)) && rowsOf(parts).some((row) => row.includes("A-STOCK-149")));
  assert.doesNotMatch(parts, /Z-ZERO-/);
  assert.equal((rowsOf(parts).filter((row) => row.includes("ต่ำกว่าขั้นต่ำ")).filter((row) => row.includes("A-STOCK-"))).length, 1, "the part under its safety stock is flagged");
  const chem = await env.open("tab=stock&kind=chem");
  const lots = env.rf.store.data().materialLots.filter((lot) => lot.qtyKg > 0.0001);
  assert.equal(rowsOf(chem).length, lots.length, "one row per chemical lot with ST stock");
  assert.ok(rowsOf(chem).every((row) => /href="#\/st\?lot=/.test(row)));
  assert.ok(!env.rf.store.data().materialLots.filter((lot) => !(lot.qtyKg > 0.0001)).some((lot) => chem.includes(`lot=${encodeURIComponent(lot.lotNo)}"`)), "a lot with nothing left in ST is not listed");
  const lot = lots[0];
  const found = await env.open(`tab=stock&q=${encodeURIComponent(lot.lotNo)}`);
  assert.equal(rowsOf(found).length, 1, "search by lot number");
  assert.match(await env.open("tab=stock&q=ZZZ-NONE"), /ไม่พบรายการที่ค้นหา/);
  assert.match(await env.open("tab=stock&q=Z-ZERO-001"), /ไม่พบรายการที่ค้นหา/, "the store view does not search the zero-stock register (นับสต็อก does)");
  assert.match(await env.open("tab=count&q=Z-ZERO-001"), /name="itemCode\[\]" value="Z-ZERO-001"/, "the count tab reaches the whole register");
  // ล้างคำค้นในมุมมองในคลัง = ยังอยู่ในคลัง
  const form = { handlers: {}, dataset: {}, __values: { q: "" }, addEventListener(type, handler) { this.handlers[type] = handler; } };
  env.fakes["form[data-rf-search]"] = [form];
  await env.open("tab=stock&kind=chem&q=abc");
  form.handlers.submit({ preventDefault() {} });
  assert.equal(env.log.hash, "#/st?tab=stock&kind=chem");
});

test("BOM p=stock moves to #/st?tab=stock for the ST module and WH, and to BOM home for anyone else", async () => {
  for (const [employee, bomUser, target] of [[emp("ST"), "B08", "#/st?tab=stock"], [emp("WH"), "B09", "#/st?tab=stock"], [emp("PP"), "B03", "#/st?tab=stock"], [emp("RB"), "B04", "#/pp?p=orders"], [emp("GR"), "B05", "#/pp?p=orders"]]) {
    const env = load({ employee, bomUser });
    await env.bomOpen("p=stock");
    assert.equal(env.log.hash, target, `${employee.department.code}`);
  }
});

test("งานของฉัน: RB requests to issue, RB returns to receive and purchase orders to receive are cards with the store's own buttons (bound by RubberFlow)", async () => {
  const env = load();
  const rules = env.context.MNP_RUBBERFLOW_RULES;
  const rfData = env.rf.store.data();
  const html = await env.open();
  const cards = cardsOf(html);
  for (const doc of rules.chemRequestsToIssue(rfData)) assert.ok(cards.some((card) => card.includes(`จ่ายเคมีตามใบขอเบิก ${doc.id}`) && card.includes('data-rf-open="chemIssue"')), doc.id);
  for (const doc of rules.chemReturnsPending(rfData)) assert.ok(cards.some((card) => card.includes(`รับเคมีคืนจาก RB ใบ ${doc.id}`) && card.includes(">รับคืนเข้าคลังวัตถุดิบ (ST)<") && card.includes('data-rf-open="chemReject"')), doc.id);
  const po = rfData.purchaseOrders.find((row) => row.status === "ordered");
  assert.ok(cards.some((card) => card.includes(`รับเข้าตามใบสั่งซื้อ ${po.id}`) && new RegExp(`href="#/st\\?tab=po&amp;q=${po.id}"[^>]*>รับเข้าคลังวัตถุดิบ \\(ST\\)<`).test(card)), "the purchase order card names the store on its button");
  assert.match(html, /<div data-rf-scope="rubberflow">/, "the RubberFlow buttons sit in a part the RubberFlow binder owns");
  assert.ok(cards.length <= 60 && cards.every((card) => (card.match(/<li>/g) ?? []).length <= 5), "a card lists at most five lines");
  // ฝ่ายวางแผนเห็นงานเดียวกันแต่ไม่มีปุ่มของ ST (จ่ายเคมีและรับคืนเป็นของ ST)
  const planner = load({ employee: emp("PP"), bomUser: "B03", rfUser: null });
  const view = await planner.open();
  assert.ok(cardsOf(view).some((card) => card.includes("จ่ายเคมีตามใบขอเบิก")));
  assert.doesNotMatch(view, /data-rf-open="chemIssue"|receiveChemicalReturn/);
});

test("the issue dialog shows the lots FEFO picks from the ST store before confirming; a partial issue moves kilos from ST to RB, then ST closes the rest with a reason", async () => {
  const env = load();
  const rules = env.context.MNP_RUBBERFLOW_RULES;
  const dialogs = env.context.MNP_RUBBERFLOW_DIALOGS;
  const rfCtx = () => env.rf.context(new URLSearchParams());
  const doc = rules.chemRequestsToIssue(env.rf.store.data()).find((row) => row.status === "open");
  const preview = rules.chemIssuePreview(env.rf.store.data(), doc, undefined, rfCtx().now, { remote: false });
  const built = dialogs.chemIssue(rfCtx(), { id: doc.id });
  for (const row of preview) for (const pick of row.picks) assert.ok(built.html.includes(pick.lotNo), `${row.materialCode} shows its FEFO lot ${pick.lotNo}`);
  assert.match(built.html, /data-rf-form="issueChemicals"/);
  assert.match(built.html, />จ่ายจากคลังวัตถุดิบ \(ST\)</);
  // จ่ายครึ่งเดียวของบรรทัดแรก: ส่วนที่เหลือค้าง · ยอดย้ายจาก ST ไป RB
  const first = doc.lines[0];
  const lot = env.rf.store.data().materialLots.find((row) => row.lotNo === preview[0].picks[0].lotNo);
  const [stBefore, rbBefore] = [lot.qtyKg, lot.rbKg ?? 0];
  const half = Math.min(first.qtyKg / 2, preview[0].picks[0].kg);
  const ok = env.rf.runAction("issueChemicals", env.rf.transforms.issueChemicals({ id: doc.id, issueKg: doc.lines.map((_, index) => (index === 0 ? String(half) : "0")) }), "ok");
  assert.equal(ok, true, JSON.stringify(env.log.toasts));
  const moved = env.rf.store.data().materialLots.find((row) => row.lotNo === lot.lotNo);
  assert.ok(Math.abs(moved.qtyKg - (stBefore - half)) < 1e-6 && Math.abs(moved.rbKg - (rbBefore + half)) < 1e-6, "the kilos moved from ST to RB");
  const after = rules.chemDocsOf(env.rf.store.data()).find((row) => row.id === doc.id);
  assert.equal(after.status, "partial");
  const close = dialogs.chemClose(rfCtx(), { id: doc.id }).html;
  assert.match(close, /data-rf-form="closeChemicalRequest"/);
  assert.match(close, /name="reason"[^>]*required[^>]*minlength="3"/);
  assert.equal(env.rf.runAction("closeChemicalRequest", { id: doc.id, reason: "RB ใช้เท่าที่จ่าย" }, "ok"), true);
  assert.equal(rules.chemDocsOf(env.rf.store.data()).find((row) => row.id === doc.id).status, "closed");
  assert.equal(dialogs.chemIssue(rfCtx(), { id: doc.id }), null, "a closed request has no issue dialog");
});

test("returns: ST receives an RB return whole or rejects it with a reason; the old ST-store requisition returns are listed on the same page", async () => {
  const env = load();
  const rules = env.context.MNP_RUBBERFLOW_RULES;
  const html = await env.open("tab=returns");
  const pending = rules.chemReturnsPending(env.rf.store.data());
  assert.ok(pending.length > 0);
  assert.match(html, /ใบคืนเคมีจาก RB/);
  assert.match(html, /data-rf-action="receiveChemicalReturn"[^>]*>รับคืนเข้าคลังวัตถุดิบ \(ST\)</);
  const reject = env.context.MNP_RUBBERFLOW_DIALOGS.chemReject(env.rf.context(new URLSearchParams()), { id: pending[0].id }).html;
  assert.match(reject, /data-rf-form="rejectChemicalReturn"/);
  assert.match(reject, /เหตุผล <span class="field-required">\(จำเป็น\)<\/span>/);
  assert.equal(env.rf.runAction("receiveChemicalReturn", { id: pending[0].id }, "ok"), true);
  assert.match(await env.open("tab=returns"), /ST รับคืนแล้ว/, "the handled return moves to the recent list");
});

test("purchase orders: the RubberFlow table and dialogs, the store-named receive button, and the RubberFlow warehouse tabs point here", async () => {
  const env = load();
  // step 6: the ST staff do not open RubberFlow at all (the purchase orders live here)
  await env.rfOpen("p=warehouse");
  assert.equal(env.log.notFound, 1, "ST staff get not found on the RubberFlow warehouse page");
  const html = await env.open("tab=po");
  assert.match(html, /data-rf-open="receiveMaterial"[^>]*>รับเข้าคลังวัตถุดิบ \(ST\)</);
  assert.match(html, /data-rf-open="receivePurchase"[^>]*>รับเข้าคลังวัตถุดิบ \(ST\)</, "the line receive button names the store");
  assert.doesNotMatch(html, /ตรวจสอบรับเข้า</);
  assert.match(html, /data-rf-open="closePurchase"/);
  assert.match(html, /data-rf-scope="rubberflow"/);
  const po = env.rf.store.data().purchaseOrders[0];
  assert.match(await env.open(`tab=po&q=${po.id}`), new RegExp(po.id));
  const rb = load({ employee: emp("RB"), bomUser: "B04", rfUser: "U05" });
  const raw = await rb.rfOpen("p=warehouse");
  assert.doesNotMatch(raw, />ล็อตวัตถุดิบ<|>ใบสั่งซื้อ<|setMaterialLotStatus|data-rf-open="tag"/, "no lot list or purchase-order tab left in RubberFlow");
  assert.equal(await rb.rfOpen("p=warehouse&tab=po"), raw, "the old purchase-order tab link opens the default tab");
});

test("จ่ายออก: parts per order open the BOM issue / return / undo dialogs; ?order= narrows to one order", async () => {
  const env = load();
  const html = await env.open("tab=issue");
  assert.match(html, /เคมีตามใบขอเบิกของ RB/);
  assert.match(html, /data-rf-open="issueParts"/);
  const orderId = /data-rf-open="issueParts" data-rf-args="\{&quot;orderId&quot;:&quot;([^&]+)&quot;\}"/.exec(html)[1];
  const one = await env.open(`tab=issue&order=${orderId}`);
  assert.match(one, new RegExp(`เฉพาะใบ ${orderId}`));
  assert.doesNotMatch(one, /เคมีตามใบขอเบิกของ RB/, "the chemical requests are not part of one order");
  assert.ok(env.context.MNP_BOM_DIALOGS.issueParts(env.context.MNP_BOM.context(new URLSearchParams()), { orderId }), "the dialog is the BOM one");
});

test("the lot page: both stores, the label and hold buttons for whoever may hold, text from the data is escaped", async () => {
  const env = load({ employee: emp("AD", "admin"), bomUser: "B01", rfUser: "U01" });
  const rfData = env.rf.store.data();
  const lot = rfData.materialLots.find((row) => row.qtyKg > 0 && row.status !== "hold" && row.expiry > Date.now());
  lot.supplier = XSS;
  rfData.materials.find((row) => row.code === lot.materialCode).name = XSS;
  const html = await env.open(`lot=${encodeURIComponent(lot.lotNo)}`);
  assert.equal(h1Of(html), `ล็อต ${lot.lotNo}`);
  assert.match(html, /data-rf-open="tag"[^>]*>พิมพ์ป้าย</);
  assert.match(html, /data-rf-action="setMaterialLotStatus"[^>]*>กักกัน</);
  assert.doesNotMatch(html, /<script>/);
  const searched = await env.open(`tab=hold&q=${encodeURIComponent(lot.lotNo)}`);
  assert.ok(searched.includes(escapeHtml(XSS)), "the held-material page lists the searched lot with its escaped name");
  for (const page of ["tab=stock", "", "tab=issue", "tab=returns", "tab=hold", `lot=${encodeURIComponent(lot.lotNo)}`]) assert.doesNotMatch(await env.open(page), /<script>/, page);
});

test("RubberFlow คลังเคมี RB: RB lots, requests and returns with their status, the count only for the RB head and planning, the usage table and a link to the ST chemicals", async () => {
  const env = load({ employee: emp("RB"), bomUser: "B04", rfUser: "U05" });
  const rules = env.context.MNP_RUBBERFLOW_RULES;
  const rfData = env.rf.store.data();
  const html = await env.rfOpen("p=warehouse");
  assert.match(html, /<h1>คลังเคมี RB<\/h1>/, "the page is named for what it holds");
  assert.doesNotMatch(html, /สินค้าสำเร็จรูป/, "no finished-goods tab: that is the WH module");
  assert.match(html, /<a class="rf-tab is-active"[^>]*>คลังเคมี RB<\/a>/, "the chemical store of RB is the default tab");
  assert.doesNotMatch(html, /p=rbstore/, "no separate menu entry or link");
  assert.equal(rowsOf(html).length, rules.rbStockLots(rfData, Date.now()).length, "one row per lot the RB store holds");
  assert.match(html, /data-rf-open="chemRequest"[^>]*>ขอเบิกจาก ST</);
  assert.match(html, /data-rf-open="chemReturn"[^>]*>คืนให้ ST</);
  assert.match(html, /href="#\/st\?tab=stock&amp;kind=chem"[^>]*>ดูเคมีในคลัง ST</);
  const requests = await env.rfOpen("p=warehouse&view=requests");
  for (const doc of rules.chemDocsOf(rfData).filter((row) => row.kind === "request")) assert.ok(requests.includes(doc.id), doc.id);
  assert.match(requests, /รอ ST จ่าย/);
  assert.match(requests, /data-rf-action="cancelChemicalRequest"/, "a request not yet issued can be cancelled");
  assert.match(await env.rfOpen("p=warehouse&view=returns"), /รอ ST รับคืน/);
  assert.match(await env.rfOpen("p=warehouse&view=usage"), /ใช้ตามสูตร \(kg\)[\s\S]*รวม/);
  // ลิงก์เก่า p=rbstore เปลี่ยนทางไปแท็บคลังเคมี RB ของหน้าคลัง
  await env.rfOpen("p=rbstore");
  assert.equal(env.log.hash, "#/rubberflow?p=warehouse");
  await env.rfOpen("p=rbstore&tab=returns");
  assert.equal(env.log.hash, "#/rubberflow?p=warehouse&view=returns");
  assert.ok(!env.context.MNP_RUBBERFLOW_STORE.MODULES.some((entry) => entry.id === "rbstore"), "no menu entry of its own");
  const rbCtx = (user) => ({ ...env.rf.context(new URLSearchParams()), can: (permission) => env.context.MNP_RUBBERFLOW_STORE.can(user, permission) });
  const persona = (employee) => env.context.MNP_RUBBERFLOW_STORE.personaUser({ ...employee, id: "x" });
  assert.equal(env.context.MNP_RUBBERFLOW_DIALOGS.rbCount(rbCtx(persona(emp("RB"))), {}), null, "RB staff cannot count the RB store");
  assert.match(env.context.MNP_RUBBERFLOW_DIALOGS.rbCount(rbCtx(persona(emp("RB", "department_manager"))), {}).html, /data-rf-form="countRbStock"[\s\S]*name="reason"[^>]*required/, "the RB head counts with a reason");
  // หน้าต่างขอเบิก: ส่งเฉพาะแถวที่กรอก (ทะเบียนวัตถุดิบยาวได้ ใบหนึ่งไม่เกิน 100 รายการ)
  const payload = env.rf.transforms.requestChemicals({ materialCode: ["A", "B", "C"], qtyKg: ["", "5", " "], note: "" });
  assert.deepEqual(JSON.parse(JSON.stringify(payload.lines)), [{ materialCode: "B", qtyKg: "5" }]);
});

test("งานของฉัน: the parts issue card says which department receives the parts, grouped per department", async () => {
  const env = load();
  const html = await env.open();
  const card = cardsOf(html).find((entry) => entry.includes("เบิกของตามใบ"));
  assert.ok(card, "the demo has a parts issue card");
  assert.match(card, /<li class="bom-job-dept">ให้ [A-Z]{2} · [^<]+<\/li>/, "a heading names the receiving department (code and Thai name)");
  assert.ok(!(card.match(/<li><span>[^<]*<\/span><span class="nowrap">[^<]*<\/span><\/li>/g) ?? []).some((line) => /ให้ /.test(line)), "the department is not repeated on every line");
  // กฎเดียวกันที่ตารางจ่ายออก: ตารางของซื้อตามใบสั่งผลิตมีหัวข้อแผนกต่อกลุ่ม · ตารางเคมีบอกว่าให้แผนก RB คลังเคมี RB
  const issue = await env.open("tab=issue");
  assert.match(issue, /<li class="bom-job-dept">ให้ [A-Z]{2} · [^<]+<\/li>/, "the parts per order are grouped by receiving department");
  assert.match(issue, /ให้แผนก RB · คลังเคมี RB/, "the chemical requests say they go to the RB chemical store");
  // กลุ่ม: ของซื้อที่ใช้ในชิ้นของ PT และ PK = แผนกทั้งสองในรายการเดียว · ไม่รู้แผนก = ท้ายสุดไม่มีหัวข้อ
  const rules = env.context.MNP_BOM_RULES;
  const line = (itemCode, parentCode, level, kind, producerDept) => ({ fgCode: "F1", itemCode, parentCode, level, kind, producerDept });
  const order = { explosion: [line("F1", null, 0, "FG", "PK"), line("SE-1", "F1", 1, "PT", "PT"), line("P-1", "SE-1", 2, "PURCHASED", "ST"), line("P-2", "F1", 1, "PURCHASED", "ST"), line("P-3", "F1", 1, "PURCHASED", "ST"), line("P-3", "SE-1", 2, "PURCHASED", "ST")] };
  assert.deepEqual(JSON.parse(JSON.stringify([...rules.partReceivers(order)])), [["P-1", ["PT"]], ["P-2", ["PK"]], ["P-3", ["PT", "PK"]]]);
  const groups = rules.partReceiverGroups(order, [{ itemCode: "P-9" }, { itemCode: "P-2" }, { itemCode: "P-3" }, { itemCode: "P-1" }]);
  assert.deepEqual(JSON.parse(JSON.stringify(groups.map((group) => [group.depts.join("+"), group.lines.map((entry) => entry.itemCode).join(",")]))), [["PT", "P-1"], ["PT+PK", "P-3"], ["PK", "P-2"], ["", "P-9"]]);
  assert.deepEqual(JSON.parse(JSON.stringify(rules.partReceiverGroups({}, [{ itemCode: "P-1" }]).map((group) => group.depts.length))), [0], "an order without an explosion has no department");
  // หน้าต่างเบิกจ่าย: แต่ละบรรทัดบอกแผนกที่รับ
  const dialog = env.context.MNP_BOM_DIALOGS.issueParts(env.context.MNP_BOM.context(new URLSearchParams()), { orderId: /data-rf-open="issueParts" data-rf-args="\{&quot;orderId&quot;:&quot;([^&]+)&quot;\}"/.exec(issue)[1] }).html;
  assert.match(dialog, /<div class="small muted" title="[^"]*">ให้ [A-Z]{2}/, "the issue dialog names the receiving department on each line");
});

test("นับสต็อก: four number columns with exact headings, the count starts empty (the system balance is the placeholder), no reserved column, only typed rows are saved", async () => {
  const env = load();
  const data = env.bom.data();
  const part = data.items.find((item) => item.kind === "PURCHASED");
  data.stock = [{ itemCode: part.code, qty: 9, safetyQty: 3 }];
  const html = await env.open(`tab=count&q=${encodeURIComponent(part.code)}`);
  const heads = [...html.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((match) => match[1]);
  assert.deepEqual(heads, ["ของซื้อ", "ยอดคงเหลือในระบบ", "ยอดนับจริง", "สต็อกขั้นต่ำ", "รอรับเข้า"]);
  assert.doesNotMatch(html, /จองแล้ว/);
  const row = rowsOf(html).find((entry) => entry.includes(`value="${part.code}"`));
  assert.match(row, /<td class="right rf-mono">9 [^<]*<span class="small muted">[^<]+<\/span><\/td>/, "the system balance is text with the unit once");
  assert.match(row, /name="qty\[\]" type="number"[^>]*value=""[^>]*placeholder="9"/, "the counted quantity starts empty with the system balance as placeholder");
  assert.match(row, /name="safetyQty\[\]"[^>]*value="3"/, "the safety stock is an input for those who may set it");
  assert.equal((row.match(/<span class="small muted">/g) ?? []).length, 1, "the unit appears once in the row");
  // แถวที่ไม่ได้พิมพ์ไม่ถูกบันทึก (ส่งช่องว่างมาทุกแถว)
  const other = data.items.find((item) => item.kind === "PURCHASED" && item.code !== part.code);
  const outcome = env.bom.run("countPartStock", { counts: [{ itemCode: part.code, qty: "", safetyQty: "3" }, { itemCode: other.code, qty: "7", safetyQty: "0" }] });
  assert.equal(outcome.ok, true, JSON.stringify(outcome));
  assert.equal(env.bom.data().stock.find((entry) => entry.itemCode === part.code).qty, 9, "the empty row keeps its balance");
  assert.equal(env.bom.data().stock.find((entry) => entry.itemCode === other.code).qty, 7, "the typed row is counted");
  // ผู้ที่ตั้งสต็อกขั้นต่ำไม่ได้ (WH): ตัวเลขอย่างเดียว
  const wh = load({ employee: emp("WH"), bomUser: "B09", rfUser: null });
  const whData = wh.bom.data();
  whData.stock = [{ itemCode: part.code, qty: 9, safetyQty: 3 }];
  const whRow = rowsOf(await wh.open(`tab=count&q=${encodeURIComponent(part.code)}`)).find((entry) => entry.includes(`value="${part.code}"`));
  assert.doesNotMatch(whRow, /name="safetyQty\[\]"/, "read-only safety stock for WH");
  assert.match(whRow, /<td class="right">3<\/td>/);
});

test("wording: the store is named on its buttons, no rod word, and module-st.js only registers", () => {
  const source = read("modules/st-pages.js");
  assert.match(source, /รับเข้าคลังวัตถุดิบ \(ST\)/);
  assert.match(source, /รับคืนเข้าคลังวัตถุดิบ \(ST\)/);
  assert.match(source, /จ่ายจากคลังวัตถุดิบ \(ST\)/);
  for (const file of ["modules/st-pages.js", "modules/module-st.js"]) {
    const code = read(file).split(/\r?\n/).filter((line) => !line.trimStart().startsWith("//")).join("\n");
    assert.doesNotMatch(code, /แท่ง/, file);
    assert.doesNotMatch(code, /"รับเข้าคลัง"/, `${file}: never a bare "รับเข้าคลัง"`);
    assert.doesNotMatch(code, /"ตรวจสอบรับเข้า"|"รับวัตถุดิบเข้าคลัง"/, `${file}: a receive button names the store`);
  }
  assert.match(read("modules/module-st.js"), /registerDeptModule\(\{ code: "FACTORY_ST"[^}]*guest: pages\.guest/);
  const index = read("index.html");
  assert.ok(index.indexOf("modules/st-pages.js") > 0 && index.indexOf("modules/st-pages.js") < index.indexOf("modules/module-st.js"), "st-pages.js loads before module-st.js");
});

test("จ่ายออก: an order sales cancelled mid-way and awaiting planning's choice shows the reason instead of the issue button (returns and undo stay)", async () => {
  const env = load();
  const html = await env.open("tab=issue");
  const orderId = /data-rf-open="issueParts" data-rf-args="\{&quot;orderId&quot;:&quot;([^&]+)&quot;\}"/.exec(html)[1];
  const order = env.bom.data().orders.find((row) => row.id === orderId);
  Object.assign(order, { salesCancelAt: Date.now(), salesCancelBy: "สุนิสา ขายดี", salesCancelReason: "ลูกค้ายกเลิก" });
  const held = await env.open("tab=issue");
  assert.doesNotMatch(held, new RegExp(`data-rf-open="issueParts" data-rf-args="\{&quot;orderId&quot;:&quot;${orderId}&quot;`), "no issue button for that order");
  assert.match(held, /ฝ่ายขายยกเลิกใบ รอฝ่ายวางแผนตัดสิน ใบไม่รับงานใหม่/);
  order.salesCancelChoice = "continue";
  assert.match(await env.open("tab=issue"), new RegExp(`data-rf-open="issueParts" data-rf-args="\{&quot;orderId&quot;:&quot;${orderId}&quot;`), "decided: the button is back");
});
