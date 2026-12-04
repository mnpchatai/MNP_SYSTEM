import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";

// เมนู "ระบบสำนักงาน" (modules/office-sections.js + module-office.js): หน้าเลือกระบบ 2 ชั้น การซ่อนการ์ดใบแจ้งซ่อม IT จากภาพรวมคำร้อง และสิทธิ์แผนก
const require = createRequire(import.meta.url);
// ไฟล์ของ Pilot อ้างชุดไอคอนกลางผ่าน globalThis (เบราว์เซอร์โหลด ui-icons.js ก่อนเสมอ)
globalThis.MNP_UI_ICONS = require("../../modules/ui-icons.js");
const sections = require("../../modules/office-sections.js");
const requestCenter = require("../../modules/request-center.js");
const departmentAccess = require("../../modules/department-access.js");
const labOnly = require("../../modules/lab-only-access.js");

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
const params = (query) => new URLSearchParams(query);
const count = (text, pattern) => (text.match(pattern) ?? []).length;
const visibleText = (html) => html.replace(/<[^>]+>/g, " ");
const flush = () => new Promise((resolve) => setImmediate(resolve));

/* ---------- หน้าเลือกระบบ (ชั้นที่ 1) ---------- */
test("the office chooser has IT support, HR and administration (AD) in that order with their Thai names, and each names an existing palette", () => {
  assert.deepEqual(sections.SECTIONS.map((section) => [section.key, section.label]), [["it-support", "ไอทีซัพพอร์ต (IT)"], ["hr", "ทรัพยากรบุคคล (HR)"], ["ad", "ธุรการ (AD)"]]);
  const css = read("styles.css");
  for (const section of sections.SECTIONS) assert.ok(css.includes(`[data-module="${section.palette}"]`), `${section.key} palette exists`);
  for (const card of sections.IT_SUPPORT_CARDS) assert.ok(css.includes(`[data-module="${card.palette}"]`));
  assert.ok(Object.isFrozen(sections.SECTIONS));
});

test("IT support is a link, HR is a plain card saying the system is under development, and AD is a plain card saying coming soon", () => {
  const page = sections.chooserPage();
  assert.match(page, /<h1>เลือกระบบ<\/h1>/);
  assert.equal(count(page, /class="type-card request-type-card lab-module-card/g), 3);
  assert.match(page, /<a class="type-card request-type-card lab-module-card" href="#\/office\?module=it-support" data-module="it"/);
  assert.doesNotMatch(page, /href="#\/office\?module=hr"/, "HR cannot be opened");
  assert.match(page, /<div class="type-card request-type-card lab-module-card is-off" data-module="pk">/);
  assert.equal(count(visibleText(page), /ระบบกำลังพัฒนา/g), 1, "the status is said once");
  assert.equal(count(visibleText(page), /ไอทีซัพพอร์ต \(IT\)/g), 1);
  assert.equal(count(visibleText(page), /ทรัพยากรบุคคล \(HR\)/g), 1);
  // ธุรการ (AD): ไม่เป็นลิงก์ ป้าย "เร็วๆ นี้" สีเหลืองอำพันของตัวเอง (adm) · ชื่อเดิมของระบบ (IT SUPPORT / HR เฉย ๆ) ไม่ขึ้นหน้าจออีก
  assert.doesNotMatch(page, /href="#\/office\?module=ad"/, "AD cannot be opened yet");
  assert.match(page, /<div class="type-card request-type-card lab-module-card is-off" data-module="adm">/);
  assert.equal(count(visibleText(page), /ธุรการ \(AD\)/g), 1);
  assert.equal(count(visibleText(page), /เร็วๆ นี้/g), 1);
  assert.doesNotMatch(visibleText(page), /IT SUPPORT/);
  assert.match(page, /class="lab-page office-page office-chooser-page"/, "the taller cards apply to the chooser only");
  assert.match(page, /class="type-grid request-type-grid lab-module-grid office-chooser-grid"/);
  assert.doesNotMatch(page, /style="|aria-disabled/);
});

test("?module= selects the system: none is the chooser, unknown values are not found", () => {
  assert.equal(sections.readSection(params("")), sections.HOME);
  assert.equal(sections.readSection(params("module=")), sections.HOME);
  assert.equal(sections.readSection(null), sections.HOME);
  assert.equal(sections.readSection(params("module=it-support")), "it-support");
  assert.equal(sections.readSection(params("module=hr")), "hr");
  assert.equal(sections.readSection(params("module=ad")), "ad");
  for (const key of ["IT-SUPPORT", "it", "REPAIR", "constructor", "__proto__"]) assert.equal(sections.readSection(params(`module=${key}`)), null);
  // หน้าย่อยของ IT SUPPORT: ใบแจ้งซ่อม IT (itrp) กับใบสั่งงาน IT (itwo)
  assert.equal(sections.readSection(params("module=repair")), "repair");
  assert.equal(sections.readSection(params("module=work-order")), "work-order");
  assert.equal(sections.sectionUrl("repair"), "#/office?module=repair");
  assert.equal(sections.sectionUrl("work-order"), "#/office?module=work-order");
  assert.equal(sections.sectionUrl("it-support"), "#/office?module=it-support");
  assert.equal(sections.sectionUrl("nope"), "#/office");
});

test("the HR page opened by URL is a static not-ready page", () => {
  const page = sections.notReadyPage("hr");
  assert.match(page, /<a class="request-back-link" href="#\/office">‹ เลือกระบบ<\/a>/);
  assert.match(page, /lab-module-header is-off" data-module="pk"/);
  assert.equal(count(visibleText(page), /ระบบกำลังพัฒนา/g), 1);
  assert.match(page, /<h1>ทรัพยากรบุคคล \(HR\)<\/h1>/);
});

test("the AD page opened by URL is the same static not-ready page, in its own colour", () => {
  const page = sections.notReadyPage("ad");
  assert.match(page, /<a class="request-back-link" href="#\/office">‹ เลือกระบบ<\/a>/);
  assert.match(page, /lab-module-header is-off" data-module="adm"/);
  assert.match(page, /<h1>ธุรการ \(AD\)<\/h1>/);
  assert.equal(count(visibleText(page), /ระบบกำลังพัฒนา/g), 1);
});

/* ---------- IT SUPPORT (ชั้นที่ 2) ---------- */
test("IT SUPPORT shows the IT repair card, the IT work-order card, the access-request card, the asset-register card and the user-access card, all as links to their own pages", () => {
  const page = sections.itSupportPage();
  assert.match(page, /<h1>ไอทีซัพพอร์ต \(IT\)<\/h1>/);
  assert.match(page, /<a class="request-back-link" href="#\/office">‹ เลือกระบบ<\/a>/);
  assert.equal(count(page, /class="type-card request-type-card lab-module-card/g), 5);
  assert.match(page, /<a class="type-card request-type-card lab-module-card" href="#\/office\?module=access-request" data-module="itar"/);
  assert.equal(count(visibleText(page), /ใบขอสิทธิ์ IT/g), 1);
  assert.ok(page.indexOf("module=work-order") < page.indexOf("module=access-request") && page.indexOf("module=access-request") < page.indexOf("module=assets"), "the access-request card sits right after the work order");
  assert.match(page, /<a class="type-card request-type-card lab-module-card" href="#\/office\?module=assets" data-module="itas"/);
  assert.match(page, /<a class="type-card request-type-card lab-module-card" href="#\/office\?module=access" data-module="itua"/);
  assert.match(page, /<a class="type-card request-type-card lab-module-card" href="#\/office\?module=repair" data-module="itrp"/);
  assert.match(page, /<a class="type-card request-type-card lab-module-card" href="#\/office\?module=work-order" data-module="itwo"/);
  assert.ok(page.indexOf("module=repair") < page.indexOf("module=work-order") && page.indexOf("module=work-order") < page.indexOf("module=assets") && page.indexOf("module=assets") < page.indexOf('module=access"'), "the repair card comes first, then the work order, the asset register and the user-access register last");
  assert.equal(count(visibleText(page), /ทะเบียนสิทธิ์ผู้ใช้/g), 1);
  assert.equal(count(visibleText(page), /ทะเบียนอุปกรณ์ IT/g), 1);
  assert.equal(count(visibleText(page), /ใบแจ้งซ่อม IT/g), 1);
  assert.equal(count(visibleText(page), /ใบสั่งงาน IT/g), 1);
  assert.doesNotMatch(page, /is-off/, "both cards are open");
  assert.doesNotMatch(page, /#\/requests/, "the repair card no longer opens the shared request list");
  assert.doesNotMatch(visibleText(page), /กำลังย้ายระบบ/);
  assert.equal(count(page, /<a class="type-card/g), 5, "every card is a link");
  assert.doesNotMatch(page, /style="/);
});
test("a card the department may not open is left out, and a card that declares nothing shows no badge", () => {
  const noRepair = sections.itSupportPage({ allowed: (code) => code !== "IT_COMPUTER_REPAIR" && code !== "IT_ASSET_REGISTER" && code !== "IT_USER_ACCESS" && code !== "IT_ACCESS_REQUEST" });
  assert.doesNotMatch(noRepair, /ใบแจ้งซ่อม IT/);
  assert.equal(count(noRepair, /<a class="type-card/g), 1, "only the work-order card is left, and it is a link");
  assert.match(noRepair, /href="#\/office\?module=work-order"/);
  const noWork = sections.itSupportPage({ allowed: (code) => code !== "IT_WORK_ORDER" && code !== "IT_ASSET_REGISTER" && code !== "IT_USER_ACCESS" && code !== "IT_ACCESS_REQUEST" });
  assert.doesNotMatch(noWork, /ใบสั่งงาน IT/);
  assert.match(noWork, /href="#\/office\?module=repair"/);
  assert.doesNotMatch(sections.itSupportPage(), /request-type-count|request-type-version/, "nothing declared = no badge and no version");
  assert.equal(sections.itSupportPage({}), sections.itSupportPage());
});

/* ---------- ซ่อนการ์ดใบแจ้งซ่อม IT จากภาพรวมคำร้อง ---------- */
const MODULES = { MT_REPAIR: {}, MANAGEMENT: {}, NCR_CAR: {}, IT_REPAIR: { hideFromOverview: true } };
const TYPES = ["MT_REPAIR", "MANAGEMENT", "NCR_CAR", "IT_REPAIR"].map((code) => ({ id: `id-${code}`, code }));

test("the request overview keeps MT, MG and NC and hides only the types whose module sets hideFromOverview", () => {
  const shown = requestCenter.overviewTypes(TYPES, (code) => MODULES[code] ?? null);
  assert.deepEqual(shown.map((type) => type.code), ["MT_REPAIR", "MANAGEMENT", "NCR_CAR"]);
  assert.equal(TYPES.length, 4, "the list the pages use for selecting a type is untouched");
  assert.deepEqual(requestCenter.overviewTypes(TYPES, () => null).map((type) => type.code), TYPES.map((type) => type.code), "no flag, no hiding");
  assert.deepEqual(requestCenter.overviewTypes(undefined, () => null), []);
  assert.deepEqual(requestCenter.overviewTypes([{ code: "X" }], () => ({ hideFromOverview: "yes" })).map((type) => type.code), ["X"], "only an explicit true hides");
});

test("IT_REPAIR stays a normal request module: not standalone, flagged hidden from the overview, with its old behaviour intact", () => {
  const context = vm.createContext({ window: {} });
  vm.runInContext(read("modules/module-it.js"), context);
  const it = context.window.MNP_REQUEST_MODULES.IT_REPAIR;
  assert.equal(it.enabled, true);
  assert.notEqual(it.standalone, true, "standalone would drop it out of the shared request center");
  assert.equal(it.hideFromOverview, true);
  assert.equal(it.palette, "it");
  assert.equal(it.label, "ใบแจ้งซ่อม IT");
  assert.equal(typeof it.renderFields, "function");
  assert.equal(it.navPath, "office");
  assert.equal(it.parentLink.href, "#/office?module=it-support");
  assert.equal(it.nav, undefined, "no menu entry of its own");
});

test("app.js: the overview filters the card, but every other IT_REPAIR path stays", () => {
  const app = read("app.js");
  assert.match(app, /const overviewTypes = window\.MNP_REQUEST_CENTER\.overviewTypes\(types, requestModule\);/);
  assert.match(app, /requestTypeCounts\(overviewTypes, mineOnly\)/);
  assert.match(app, /requestCenterHeader\(overviewTypes, params, counts,/);
  // ส่วนอื่นของ flow IT_REPAIR ต้องคงเดิม
  assert.match(app, /NOTIFICATION_TYPE_BY_PREFIX = Object\.freeze\(\{ MT: "MT_REPAIR", MG: "MANAGEMENT", IT: "IT_REPAIR" \}\)/);
  assert.match(app, /IT_REPAIR: "สร้างใบแจ้งซ่อม IT"/);
  assert.match(app, /const ORIGINAL_FORM_TYPES = new Set\(\["IT_REPAIR"\]\)/);
  assert.match(app, /const REQUEST_MODULE_CODES = \["MT_REPAIR", "MANAGEMENT", "NCR_CAR"\];/);
  // รายการ/สร้าง/รายละเอียดยังใช้ types ครบ (activeRequestModuleCodes) ไม่ใช่ overviewTypes
  assert.equal(count(app, /\.in\("code", activeRequestModuleCodes\(\)\)/g), 2);
  assert.doesNotMatch(read("modules/module-it.js"), /standalone: true/);
});

test("pages of the hidden-card module highlight the office menu and go back to IT SUPPORT; other modules are unchanged", () => {
  const app = read("app.js");
  assert.match(app, /function requestNavFor\(typeCode\) \{\s+const entry = requestModule\(typeCode\);\s+return entry\?\.hideFromOverview && entry\.navPath \? entry\.navPath : "requests";/);
  assert.match(app, /shell\(content, requestNavFor\(selected\?\.code\), "คำร้อง", selected \?/, "status board");
  assert.match(app, /shell\(content, requestNavFor\(selected\.code\), "คำร้อง", requestTypeLabel\(selected\)\)/, "module list");
  assert.match(app, /requestNavFor\(selected\?\.code\), "คำร้อง \/ สร้างคำร้อง"/, "create form");
  assert.match(app, /shell\(content, requestNavFor\(type\?\.code\), type \? requestTypeLabel\(type\)/, "request detail");
  assert.match(app, /const parentLink = requestModule\(selected\.code\)\?\.hideFromOverview \? requestModule\(selected\.code\)\.parentLink : null;/);
  assert.match(app, /const backLabel = parentLink\?\.label \?\? "เลือกโมดูล";/);
  // ภาพรวมคำร้องเองยังไฮไลต์เมนู "คำร้อง"
  assert.match(app, /\$\{counts \? `\$\{counts\.get\(type\.id\) \?\? 0\} ยังไม่จบ` : "ดูสถานะ"\}/);
  assert.match(app, /countScope: mineOnly \? "ที่คุณแจ้ง" : "ที่คุณมีสิทธิ์ดู" \}\)\}\$\{statusList\}`, "requests", "คำร้อง"\)/);
});

/* ---------- สิทธิ์แผนก / บัญชี lab-only / โหมดทดสอบ ---------- */
const indesign = { department: { code: "ID" }, role: { code: "employee" } };
const mt = { department: { code: "MT" }, role: { code: "employee" } };

test("department ID still reaches the IT repair flow through the office menu, and nothing else is opened up", () => {
  assert.equal(departmentAccess.moduleAllowed(indesign, "OFFICE"), true, "menu entry");
  assert.equal(departmentAccess.routeAllowed(indesign, "office", "OFFICE"), true, "#/office page");
  assert.equal(departmentAccess.moduleAllowed(indesign, "IT_REPAIR"), true);
  assert.equal(departmentAccess.routeAllowed(indesign, "requests"), true, "the repair list is a shared page");
  for (const code of ["MANAGEMENT", "NCR_CAR", "MNP_LAB", "MASTER", "BOM"]) assert.equal(departmentAccess.moduleAllowed(indesign, code), false, `${code} stays hidden`);
  assert.equal(departmentAccess.routeAllowed(indesign, "lab", "MNP_LAB"), false);
  assert.equal(departmentAccess.routeAllowed(indesign, "admin"), false);
});

test("other departments see the office menu; lab-only accounts do not", () => {
  assert.equal(departmentAccess.moduleAllowed(mt, "OFFICE"), true);
  assert.equal(departmentAccess.routeAllowed(mt, "office", "OFFICE"), true);
  assert.equal(labOnly.moduleAllowed("OFFICE"), false, "the side menu keeps only MNP LAB for lab-only accounts");
  assert.equal(labOnly.routeAllowed("office"), false, "typing #/office sends a lab-only account back to LAB");
});

test("the office module is standalone with a menu entry, sandbox for the repair and work-order pages only, and loads right after MNP LAB and before app.js", () => {
  const html = read("index.html");
  const scripts = [...html.matchAll(/<script defer src="\.\/([^"?]+)/g)].map((match) => match[1]);
  const at = (file) => scripts.indexOf(file);
  assert.ok(at("modules/office-sections.js") >= 0 && at("modules/module-office.js") >= 0);
  assert.ok(at("modules/office-sections.js") < at("modules/module-office.js"));
  assert.equal(at("modules/module-office.js"), at("modules/module-lab.js") + 2, "menu order follows load order: LAB, then office");
  assert.ok(at("modules/module-office.js") < at("app.js"));
  assert.ok(at("modules/ui-icons.js") < at("modules/office-sections.js"));

  const source = read("modules/module-office.js");
  assert.match(source, /standalone: true,/);
  assert.match(source, /nav: \[\{ path: PATH, label: TITLE, icon: NAV_ICON \}\]/);
  assert.match(source, /const TITLE = "ระบบสำนักงาน";/);
  assert.match(source, /sandbox: true,/, "test mode keeps the menu for the work-order pages (modeAllowed hides the rest)");
  assert.match(source, /const isGated = \(code\) => code === sections\.ASSET_CODE \|\| code === sections\.ACCESS_CODE;\r?\n  const modeAllowed = \(code\) => deptModuleAllowed\(code\)\r?\n    && \(code !== sections\.LEAVE_CODE \|\| leaveEnabled\(\)\)\r?\n    && \(!inSandbox\(\) \|\| code === sections\.WORK_ORDER_CODE \|\| code === sections\.REPAIR_CODE \|\| code === sections\.ACCESS_REQUEST_CODE \|\| isGated\(code\) \|\| \(\(code === "HR" \|\| code === sections\.LEAVE_CODE\) && leaveEnabled\(\)\)\)\r?\n    && \(!isGated\(code\) \|\| Boolean\(window\.MNP_ITAS\?\.hasAccess\?\.\(\)\)\);/);
  // ไฟล์ของทะเบียนอุปกรณ์ IT (itas) โหลดหลัง module-office.js และก่อน app.js ตามลำดับ model → vault → pages → module
  assert.ok(at("modules/itas-model.js") < at("modules/itas-vault.js") && at("modules/itas-vault.js") < at("modules/itas-pages.js") && at("modules/itas-pages.js") < at("modules/module-itas.js"));
  assert.ok(at("modules/module-office.js") < at("modules/module-itas.js") && at("modules/module-itas.js") < at("app.js"));
  // ไฟล์ของทะเบียนสิทธิ์ผู้ใช้ (itua) โหลดหลัง module-itas.js (ใช้ผลสิทธิ์ของ itas) และก่อน app.js ตามลำดับ model → pages → module
  assert.ok(at("modules/itua-model.js") < at("modules/itua-pages.js") && at("modules/itua-pages.js") < at("modules/module-itua.js"));
  assert.ok(at("modules/module-itas.js") < at("modules/itua-model.js") && at("modules/module-itua.js") < at("app.js"));
  // ไฟล์ของใบแจ้งซ่อม IT (itrp) โหลดหลัง module-office.js และก่อน app.js ตามลำดับ model → pages → module เช่นกัน
  assert.ok(at("modules/itrp-model.js") < at("modules/itrp-pages.js") && at("modules/itrp-pages.js") < at("modules/itrp-history-pages.js") && at("modules/itrp-history-pages.js") < at("modules/module-itrp.js"));
  assert.ok(at("modules/module-office.js") < at("modules/module-itrp.js") && at("modules/module-itrp.js") < at("app.js"));
  // ไฟล์ของใบสั่งงาน IT โหลดหลัง module-office.js และก่อน app.js ตามลำดับ model → pages → module
  assert.ok(at("modules/itwo-model.js") < at("modules/itwo-pages.js") && at("modules/itwo-pages.js") < at("modules/module-itwo.js"));
  assert.ok(at("modules/module-office.js") < at("modules/module-itwo.js") && at("modules/module-itwo.js") < at("app.js"));
});

/* ---------- ทดลองรันโมดูลจริงใน vm: ลงทะเบียน เมนู และหน้า ---------- */
function setup({ employee, repairSummary = { openCount: 5, badge: "", title: "" }, repairVersion = "1.00", itwoSummary = null, itwoVersion, declare = true, sandbox = false, repairInDevelopment = false, itas = null, deptAllowed = null } = {}) {
  const queries = [];
  // ทะเบียนอุปกรณ์ IT (ตัวแทน): สิทธิ์มาจาก app_itas_my_access (resolveAccess) · hasAccess ตอบได้หลัง resolveAccess แล้วเท่านั้น · itas = { allowed, fail } หรือ null = ไม่มีโมดูลนี้
  // itas.gate = promise ที่ต้องรอก่อน resolveAccess จะเสร็จ (ทดสอบว่าหน้าไม่ต้องรอ/ไม่วาดทับหน้าเก่า) · accessStatus: unknown ก่อนตรวจ, error เมื่อตรวจล้ม
  const itasState = { resolved: false, resolves: 0, rendered: [], failed: false };
  const itasStub = itas ? {
    resolveAccess: async () => { itasState.resolves += 1; if (itas.gate) await itas.gate; itasState.resolved = !itas.fail; itasState.failed = Boolean(itas.fail); return !itas.fail && Boolean(itas.allowed); },
    hasAccess: () => itasState.resolved && Boolean(itas.allowed),
    accessStatus: () => (itasState.failed ? "error" : itasState.resolved ? (itas.allowed ? "allowed" : "denied") : "unknown"),
    render: async (query) => { itasState.rendered.push(String(query)); },
  } : null;
  const painted = { itwoRendered: [], itrpRendered: [], itarRendered: [], ituaRendered: [], html: "", active: null, title: null, notFound: 0, loading: 0, zooms: 0, queued: [], went: [] };
  // หน้าจริงของใบสั่งงาน IT / ใบแจ้งซ่อม IT อยู่ที่ module-itwo.js / module-itrp.js (ทดสอบที่ itwo-module.test.mjs / itrp-module.test.mjs) ที่นี่ใช้ตัวแทนที่บันทึกการเรียกและคืนตัวเลขบนการ์ด
  const itwo = { render: async (query) => { painted.itwoRendered.push(String(query)); }, loadCardSummary: async () => (itwoSummary instanceof Error ? Promise.reject(itwoSummary) : itwoSummary), version: itwoVersion };
  const itrp = { render: async (query) => { painted.itrpRendered.push(String(query)); }, loadCardSummary: async () => (repairSummary instanceof Error ? Promise.reject(repairSummary) : repairSummary), version: repairVersion };
  // โมดูลประกาศตัวเองให้การ์ด (window.MNP_OFFICE_CARDS[รหัสโมดูล]) · declare: false = โมดูลที่ไม่ประกาศ
  const window = {
    MNP_ITWO: itwo, MNP_ITRP: itrp, MNP_ITAR: { render: async (query) => { painted.itarRendered.push(String(query)); } }, ...(itasStub ? { MNP_ITAS: itasStub, MNP_ITUA: { render: async (query) => { painted.ituaRendered.push(String(query)); } } } : {}),
    MNP_OFFICE_CARDS: declare ? { IT_WORK_ORDER: { version: itwoVersion, loadCardSummary: itwo.loadCardSummary }, IT_COMPUTER_REPAIR: { version: repairVersion, inDevelopment: repairInDevelopment, loadCardSummary: itrp.loadCardSummary } } : {},
  };
  const context = vm.createContext({
    window, console, URLSearchParams, Map, Set, isSandboxMode: () => sandbox,
    location: { hash: "#/office?module=it-support" },
    document: { querySelectorAll: () => [] },
    state: { employee },
    app: { set innerHTML(value) { painted.html = value; }, get innerHTML() { return painted.html; } },
    // หน้าระบบสำนักงานไม่ต้องอ่านฐานข้อมูลเองแล้ว (ตัวเลขบนการ์ดมาจากตัวประกาศของโมดูล) ถ้ามีใครเรียก sb / requestTypeCounts จะถูกบันทึกลง queries
    sb: { from: (table) => { queries.push({ table }); throw new Error("the office page must not query the database"); } },
    shell: (html, active, title) => { painted.active = active; painted.title = title; return html; },
    bindShell() {}, loadingShell() { painted.loading += 1; }, renderNotFound() { painted.notFound += 1; }, go(path) { painted.went.push(path); },
    zoomIntoContent() { painted.zooms += 1; }, queueModuleZoom(hash) { painted.queued.push(hash); },
    requestTypeCounts: async () => { queries.push({ counted: true }); return new Map(); },
    deptModuleAllowed: (code) => (deptAllowed ? deptAllowed(code) : departmentAccess.moduleAllowed(context.state.employee, code)),
  });
  for (const file of ["ui-icons.js", "request-center.js", "module-it.js", "office-sections.js", "module-office.js"]) vm.runInContext(read(`modules/${file}`), context);
  if (itasStub && window.MNP_OFFICE_CARDS) window.MNP_OFFICE_CARDS.IT_ASSET_REGISTER = { version: "1.00", inDevelopment: true };
  if (itasStub && window.MNP_OFFICE_CARDS) window.MNP_OFFICE_CARDS.IT_USER_ACCESS = { version: "1.00", inDevelopment: true };
  return { context, window, queries, painted, itasState, open: (query = "") => window.MNP_REQUEST_MODULES.OFFICE.pages.office(params(query)) };
}
test("module-office registers a standalone menu entry visible to any signed-in user", () => {
  const { window } = setup({ employee: mt });
  const office = window.MNP_REQUEST_MODULES.OFFICE;
  assert.equal(office.code, "OFFICE");
  assert.equal(office.enabled, true);
  assert.equal(office.standalone, true);
  assert.equal(office.sandbox, true);
  assert.deepEqual(JSON.parse(JSON.stringify(office.nav.map((item) => [item.path, item.label]))), [["office", "ระบบสำนักงาน"]]);
  assert.match(office.nav[0].icon, /<svg/);
  assert.equal(office.navAllowed(mt), true);
  assert.equal(office.navAllowed(null), false);
  assert.equal(typeof office.pages.office, "function");
  assert.ok(window.MNP_REQUEST_MODULES.IT_REPAIR, "the repair module is registered next to it");
  assert.notEqual(window.MNP_REQUEST_MODULES.IT_REPAIR.standalone, true);
});

test("opening #/office paints the chooser without touching the database", async () => {
  const app = setup({ employee: mt });
  await app.open("");
  assert.equal(app.painted.active, "office");
  assert.match(app.painted.html, /เลือกระบบ/);
  assert.deepEqual(app.queries, []);
});

test("opening IT SUPPORT paints the two cards with their own links, the repair card's count and version, and makes no database lookup", async () => {
  const app = setup({ employee: mt });
  await app.open("module=it-support");
  assert.deepEqual(app.queries, [], "the card numbers come from the modules' own summaries");
  assert.match(app.painted.html, /href="#\/office\?module=repair"/);
  assert.match(app.painted.html, />5 ยังไม่จบ<\/span>/);
  assert.match(app.painted.html, />V1\.00<\/span>/);
  assert.match(app.painted.html, /href="#\/office\?module=work-order"/);
  assert.doesNotMatch(app.painted.html, /#\/requests|กำลังย้ายระบบ/);
  assert.equal(app.painted.active, "office");
  assert.equal(app.painted.title, "ไอทีซัพพอร์ต (IT)");
});

test("a card whose module is in development shows the 'กำลังพัฒนา' tag next to the count and version, and is still a link", () => {
  const modules = { IT_COMPUTER_REPAIR: { version: "1.00", openCount: 2, waiting: "1 รอคุณ", inDevelopment: true }, IT_WORK_ORDER: { version: "1.04", openCount: 3 } };
  const page = sections.itSupportPage({ modules });
  const repair = page.split("<a ").find((card) => card.includes("module=repair"));
  const work = page.split("<a ").find((card) => card.includes("module=work-order"));
  assert.match(repair, /<span class="request-type-count request-type-dev">กำลังพัฒนา<\/span>/);
  assert.equal(count(page, /request-type-dev/g), 1, "only the card whose module declares it");
  assert.doesNotMatch(work, /กำลังพัฒนา/);
  assert.match(repair, /^class="type-card request-type-card lab-module-card" href="#\/office\?module=repair"/, "still an open link, not a disabled card");
  assert.doesNotMatch(page, /is-off/);
  // ป้ายอยู่ในคอลัมน์ป้ายเดียวกับตัวเลขและเลขเวอร์ชัน เรียงก่อนกัน ไม่ซ้อนทับ
  const order = [">กำลังพัฒนา<", ">2 ยังไม่จบ<", ">1 รอคุณ<", ">V1.00<"].map((text) => repair.indexOf(text));
  assert.ok(order.every((index) => index > 0) && order.every((index, position) => position === 0 || index > order[position - 1]), "tag, count, waiting, version in order");
  // ถอดธง = ป้ายหาย
  const off = sections.itSupportPage({ modules: { IT_COMPUTER_REPAIR: { version: "1.00", openCount: 2, inDevelopment: false } } });
  assert.doesNotMatch(off, /กำลังพัฒนา|request-type-dev/);
  // ไม่มีป้ายตัวเลข/เวอร์ชันเลยก็ยังขึ้นป้ายได้
  assert.match(sections.itSupportPage({ modules: { IT_COMPUTER_REPAIR: { inDevelopment: true } } }), /request-type-side"><span class="request-type-count request-type-dev">กำลังพัฒนา<\/span><\/span>/);
});

test("the real office module passes the module's development flag to the card", async () => {
  const on = setup({ employee: mt, repairInDevelopment: true });
  await on.open("module=it-support");
  assert.equal(count(on.painted.html, /request-type-dev">กำลังพัฒนา</g), 1);
  assert.match(on.painted.html, /href="#\/office\?module=repair"/);
  const off = setup({ employee: mt });
  await off.open("module=it-support");
  assert.doesNotMatch(off.painted.html, /กำลังพัฒนา/);
});

test("?module=repair hands the page to the repair module; the old request-center IT_REPAIR module is still registered but has no card", async () => {
  const app = setup({ employee: mt });
  await app.open("module=repair&view=new");
  assert.deepEqual(app.painted.itrpRendered, ["module=repair&view=new"]);
  assert.deepEqual(app.painted.itwoRendered, []);
  assert.equal(app.painted.html, "", "the office module paints nothing itself");
  assert.deepEqual(app.painted.went, []);
  assert.ok(app.window.MNP_REQUEST_MODULES.IT_REPAIR, "the central IT_REPAIR module is not removed");
  assert.equal(sections.IT_SUPPORT_CARDS.some((card) => card.code === "IT_REPAIR"), false, "but no card points at it");
});
test("a department without IT_COMPUTER_REPAIR gets no repair card and nothing is asked for it", async () => {
  let asked = 0;
  const restricted = setup({ employee: { department: { code: "ID" } } });
  restricted.context.deptModuleAllowed = (code) => code !== "IT_COMPUTER_REPAIR";
  restricted.window.MNP_OFFICE_CARDS.IT_COMPUTER_REPAIR.loadCardSummary = async () => { asked += 1; return { openCount: 1 }; };
  await restricted.open("module=it-support");
  assert.doesNotMatch(restricted.painted.html, /ใบแจ้งซ่อม IT/);
  assert.match(restricted.painted.html, /ใบสั่งงาน IT/, "the other card of the page is still there");
  assert.equal(asked, 0, "no summary is read for a card that is not shown");
  assert.deepEqual(restricted.queries, []);
  await restricted.open("module=repair");
  assert.deepEqual(restricted.painted.went, ["dashboard"], "typing the URL is turned back before anything is rendered");
  assert.deepEqual(restricted.painted.itrpRendered, []);
});
test("department ID, which is restricted, still gets the repair card and can open the repair module (but not the work-order module)", async () => {
  const app = setup({ employee: indesign });
  await app.open("module=it-support");
  assert.match(app.painted.html, /href="#\/office\?module=repair"/);
  assert.doesNotMatch(app.painted.html, /module=work-order/);
  await app.open("module=repair");
  assert.equal(app.painted.itrpRendered.length, 1);
  assert.deepEqual(app.painted.went, []);
  await app.open("module=work-order");
  assert.deepEqual(app.painted.went, ["dashboard"]);
  assert.deepEqual(app.painted.itwoRendered, []);
  assert.equal(departmentAccess.moduleAllowed(indesign, "IT_COMPUTER_REPAIR"), true);
  assert.equal(departmentAccess.moduleAllowed(indesign, "IT_WORK_ORDER"), false);
});
/* ---------- แผนก ID: การ์ดในเมนูกรองตามรหัสโมดูลของแต่ละการ์ด ---------- */
const allowedFor = (employee) => (code) => departmentAccess.moduleAllowed(employee, code);

test("every card has its own module code, and the IT SUPPORT hub has none of its own", () => {
  assert.deepEqual(sections.IT_SUPPORT_CARDS.map((card) => [card.key, card.code]), [["repair", "IT_COMPUTER_REPAIR"], ["work-order", "IT_WORK_ORDER"], ["access-request", "IT_ACCESS_REQUEST"], ["assets", "IT_ASSET_REGISTER"], ["access", "IT_USER_ACCESS"]]);
  const hr = sections.SECTIONS.find((section) => section.key === "hr");
  assert.equal(hr.code, "HR");
  const ad = sections.SECTIONS.find((section) => section.key === "ad");
  assert.equal(ad.code, "AD", "AD is filtered by department with its own module code, like HR");
  const hub = sections.SECTIONS.find((section) => section.key === "it-support");
  assert.equal(hub.code, undefined);
  assert.equal(hub.cards, sections.IT_SUPPORT_CARDS);
});

test("an unrestricted department sees every system and every card, exactly as before", () => {
  const allowed = allowedFor(mt);
  assert.deepEqual(sections.visibleSections(allowed).map((section) => section.key), ["it-support", "hr", "ad"]);
  assert.deepEqual(sections.visibleCards(allowed).map((card) => card.key), ["repair", "work-order", "access-request", "assets", "access"]);
  assert.equal(sections.hasVisibleSection(allowed), true);
  assert.equal(sections.chooserPage({ allowed }), sections.chooserPage(), "no allowed callback = the same page");
  assert.equal(sections.itSupportPage({ allowed }), sections.itSupportPage());
  assert.equal(count(sections.chooserPage({ allowed }), /class="type-card request-type-card lab-module-card/g), 3);
});

test("department ID sees the office menu and only IT SUPPORT, and in it only the IT repair card", () => {
  const allowed = allowedFor(indesign);
  assert.equal(departmentAccess.moduleAllowed(indesign, "OFFICE"), true, "OFFICE stays in the allowlist only to open the menu and hub");
  assert.equal(departmentAccess.moduleAllowed(indesign, "HR"), false);
  assert.equal(departmentAccess.moduleAllowed(indesign, "AD"), false, "AD is not in department ID's allowlist, like HR");
  assert.equal(departmentAccess.moduleAllowed(indesign, "IT_WORK_ORDER"), false);
  assert.equal(departmentAccess.routeAllowed(indesign, "office", "OFFICE"), true, "the hub page opens");
  assert.equal(sections.hasVisibleSection(allowed), true, "the menu is shown");
  assert.deepEqual(sections.visibleSections(allowed).map((section) => section.key), ["it-support"]);
  assert.deepEqual(sections.visibleCards(allowed).map((card) => card.key), ["repair"]);

  const chooser = sections.chooserPage({ allowed });
  assert.equal(count(chooser, /class="type-card request-type-card lab-module-card/g), 1);
  assert.match(chooser, /href="#\/office\?module=it-support"/);
  assert.doesNotMatch(visibleText(chooser), /HR|AD/);
  assert.doesNotMatch(chooser, /ระบบกำลังพัฒนา/);

  const hub = sections.itSupportPage({ modules: { IT_COMPUTER_REPAIR: { version: "1.00", openCount: 2 } }, allowed });
  assert.match(hub, /ใบแจ้งซ่อม IT/);
  assert.match(hub, /2 ยังไม่จบ/);
  assert.doesNotMatch(hub, /ใบสั่งงาน IT/);
  assert.doesNotMatch(hub, /กำลังย้ายระบบ/);
  assert.equal(count(hub, /class="type-card request-type-card lab-module-card/g), 1);
});

test("a department left with no card at all has no office menu and no system to open", () => {
  const allowed = () => false;
  assert.deepEqual(sections.visibleSections(allowed), []);
  assert.equal(sections.hasVisibleSection(allowed), false);
  // ระบบที่มีการ์ดลูกเห็นได้เมื่อมีการ์ดลูกใบเดียวพอ แม้ระบบเองไม่มีรหัส
  assert.equal(sections.hasVisibleSection((code) => code === "IT_WORK_ORDER"), true);
  assert.equal(sections.hasVisibleSection((code) => code === "HR"), true);
  assert.equal(sections.hasVisibleSection((code) => code === "OFFICE"), false, "OFFICE alone opens nothing");
});

test("department ID in the real module: menu shown, hub shows only IT SUPPORT, the repair card shows only the repair card", async () => {
  const app = setup({ employee: indesign });
  const office = app.window.MNP_REQUEST_MODULES.OFFICE;
  assert.equal(office.navAllowed(indesign), true);

  await app.open("");
  assert.deepEqual(app.painted.went, []);
  assert.match(app.painted.html, /ไอทีซัพพอร์ต \(IT\)/);
  assert.doesNotMatch(app.painted.html, /HR/);

  await app.open("module=it-support");
  assert.deepEqual(app.painted.went, []);
  assert.match(app.painted.html, /href="#\/office\?module=repair"/);
  assert.doesNotMatch(app.painted.html, /ใบสั่งงาน IT|กำลังย้ายระบบ/);
});

test("department ID typing #/office?module=hr is sent home like any other module it may not open, with nothing painted or fetched", async () => {
  const app = setup({ employee: indesign });
  await app.open("module=hr");
  assert.deepEqual(app.painted.went, ["dashboard"]);
  assert.equal(app.painted.html, "");
  assert.equal(app.painted.notFound, 0);
  assert.deepEqual(app.queries, []);
  // ระบบที่ไม่มีจริงยังเป็นหน้า "ไม่พบ" เหมือนทุกคน
  await app.open("module=unknown");
  assert.equal(app.painted.notFound, 1);
  assert.deepEqual(app.painted.went, ["dashboard"]);
});

test("a department that may open nothing in the office has no menu entry and is sent home from every office URL", async () => {
  const app = setup({ employee: indesign });
  app.context.deptModuleAllowed = () => false;
  assert.equal(app.window.MNP_REQUEST_MODULES.OFFICE.navAllowed(indesign), false);
  await app.open("");
  await app.open("module=it-support");
  assert.deepEqual(app.painted.went, ["dashboard", "dashboard"]);
  assert.equal(app.painted.html, "");
  assert.deepEqual(app.queries, []);
});

test("other departments still see the whole office menu through the real module", async () => {
  const app = setup({ employee: mt });
  await app.open("");
  assert.match(app.painted.html, /ไอทีซัพพอร์ต \(IT\)/);
  assert.match(app.painted.html, /HR/);
  assert.deepEqual(app.painted.went, []);
  await app.open("module=hr");
  assert.match(app.painted.html, /ระบบกำลังพัฒนา/);
  assert.deepEqual(app.painted.went, []);
});

test("the IT SUPPORT system uses a wrench icon that already exists in the shared icon set, and the back link reads with a space", () => {
  const hub = sections.SECTIONS.find((section) => section.key === "it-support");
  assert.equal(hub.icon, "wrench");
  assert.notEqual(globalThis.MNP_UI_ICONS.icon("wrench"), "");
  assert.notEqual(globalThis.MNP_UI_ICONS.icon("wrench"), globalThis.MNP_UI_ICONS.icon("settings"));
  assert.match(read("app.js"), /aria-label="ย้อนกลับไป \$\{escapeHtml\(backLabel\)\}"/);
  assert.match(read("modules/office-sections.js"), /scripts\/tests\/office-menu\.test\.mjs/);
  assert.doesNotMatch(read("modules/office-sections.js"), /office-sections\.test/);
});

test("a card summary that fails does not break the page, HR opens a static page, and an unknown module is not found", async () => {
  const app = setup({ employee: mt, repairSummary: new Error("boom") });
  await app.open("module=it-support");
  assert.match(app.painted.html, /ดูสถานะ/);
  assert.match(app.painted.html, /href="#\/office\?module=repair"/);

  const other = setup({ employee: mt });
  await other.open("module=hr");
  assert.match(other.painted.html, /ระบบกำลังพัฒนา/);
  assert.deepEqual(other.queries, []);
  await other.open("module=unknown");
  assert.equal(other.painted.notFound, 1);
});
test("a slow IT SUPPORT page does not repaint over a page opened after it", async () => {
  const app = setup({ employee: mt });
  let release;
  app.window.MNP_OFFICE_CARDS.IT_COMPUTER_REPAIR.loadCardSummary = () => new Promise((resolve) => { release = resolve; });
  const slow = app.open("module=it-support");
  await flush();
  await app.open("");
  const chooser = app.painted.html;
  release({ openCount: 99 });
  await slow;
  assert.equal(app.painted.html, chooser);
});
/* ---------- ใบสั่งงาน IT: การ์ด เส้นทาง และสิทธิ์แผนก/โหมดทดสอบ ---------- */
test("the work-order card shows the count of work waiting for me, and a failing count leaves the card open", async () => {
  const withCount = setup({ employee: mt, itwoSummary: { badge: "3 รอคุณ", title: "รออนุมัติ 2 · งาน IT ค้าง 1" } });
  await withCount.open("module=it-support");
  assert.match(withCount.painted.html, /href="#\/office\?module=work-order"[^>]*title="รออนุมัติ 2 · งาน IT ค้าง 1"/);
  assert.match(withCount.painted.html, /3 รอคุณ/);

  for (const itwoSummary of [new Error("boom"), null]) {
    const app = setup({ employee: mt, itwoSummary });
    await app.open("module=it-support");
    assert.match(app.painted.html, /href="#\/office\?module=work-order"/, "still a link");
    assert.doesNotMatch(app.painted.html, /รอคุณ/);
    assert.match(app.painted.html, /5 ยังไม่จบ/, "the repair card is not affected");
  }
});

test("?module=work-order hands the page to the work-order module; department ID is sent home before anything is read", async () => {
  const app = setup({ employee: mt });
  await app.open("module=work-order&view=new");
  assert.deepEqual(app.painted.itwoRendered, ["module=work-order&view=new"]);
  assert.equal(app.painted.html, "", "the office module paints nothing itself");
  assert.deepEqual(app.painted.went, []);

  const restricted = setup({ employee: indesign });
  await restricted.open("module=work-order");
  assert.deepEqual(restricted.painted.went, ["dashboard"]);
  assert.deepEqual(restricted.painted.itwoRendered, []);
  assert.deepEqual(restricted.queries, []);
});

test("in test mode the work-order pages open normally and an HR page sends the admin back to the chooser without any lookup", async () => {
  const sandbox = setup({ employee: mt, sandbox: true });
  await sandbox.open("module=work-order");
  assert.equal(sandbox.painted.itwoRendered.length, 1);
  assert.deepEqual(sandbox.painted.went, []);
  // หน้าเลือกระบบ/ไอทีซัพพอร์ต \(IT\)/HR ในโหมดทดสอบไม่มีอะไรให้เปิดนอกจากใบสั่งงาน IT → พากลับหน้าเลือกระบบ (office) ไม่ใช่ dashboard
  await sandbox.open("module=hr");
  assert.deepEqual(sandbox.painted.went, ["office"]);
  assert.deepEqual(sandbox.queries, [], "the repair type is never looked up in test mode");
});

test("in test mode the repair and work-order pages open normally, and IT SUPPORT shows both cards with no HR and no database lookup", async () => {
  const sandbox = setup({ employee: mt, sandbox: true });
  await sandbox.open("module=repair");
  assert.equal(sandbox.painted.itrpRendered.length, 1);
  assert.deepEqual(sandbox.painted.went, []);
  await sandbox.open("module=it-support");
  assert.match(sandbox.painted.html, /href="#\/office\?module=repair"/);
  assert.match(sandbox.painted.html, /href="#\/office\?module=work-order"/);
  assert.doesNotMatch(sandbox.painted.html, /href="#\/requests/);
  assert.deepEqual(sandbox.painted.went, []);
  assert.deepEqual(sandbox.queries, []);

  await sandbox.open("");
  assert.match(visibleText(sandbox.painted.html), /ไอทีซัพพอร์ต \(IT\)/);
  assert.doesNotMatch(visibleText(sandbox.painted.html), /HR/);
  assert.equal(count(sandbox.painted.html, /class="type-card request-type-card lab-module-card/g), 1);
  assert.deepEqual(sandbox.queries, []);
});
/* ---------- ป้ายบนการ์ด (รุ่น 1.03): เลขเวอร์ชัน · ยังไม่จบ · รอคุณ — กลไกกลางของโมดูลที่ประกาศตัวเอง ---------- */
const workOrderCard = (page) => page.slice(page.indexOf('href="#/office?module=work-order"'));
const repairCard = (page) => page.slice(page.indexOf('href="#/office?module=repair"'), page.indexOf('href="#/office?module=work-order"'));

test("a card shows, top to bottom at its right: the open count, the waiting badge and the module version, for a module that declares them", () => {
  const page = sections.itSupportPage({ modules: { IT_WORK_ORDER: { version: "1.03", openCount: 4, waiting: "2 รอคุณ", title: "รออนุมัติ 2" } } });
  const card = workOrderCard(page);
  assert.match(card, /<span class="request-type-side"><span class="request-type-count">4 ยังไม่จบ<\/span><span class="request-type-count request-type-count-2">2 รอคุณ<\/span><span class="request-type-version" title="เวอร์ชัน 1\.03">V1\.03<\/span><\/span>/);
  assert.match(page, /href="#\/office\?module=work-order"[^>]*title="รออนุมัติ 2"/);
  assert.equal(count(page, /request-type-version/g), 1, "one version on the page");
  assert.equal(count(visibleText(page), /V1\.03/g), 1);
});

test("the open-count badge sits in the same element, place and wording on the repair card and the work-order card", () => {
  const page = sections.itSupportPage({ modules: { IT_COMPUTER_REPAIR: { version: "1.00", openCount: 3 }, IT_WORK_ORDER: { version: "1.03", openCount: 0 } } });
  assert.match(repairCard(page), /<span class="request-type-top"><span class="type-card-badge">[\s\S]*?<\/span><span class="request-type-side"><span class="request-type-count">3 ยังไม่จบ<\/span><span class="request-type-version"/);
  assert.match(workOrderCard(page), /<span class="request-type-top"><span class="type-card-badge">[\s\S]*?<\/span><span class="request-type-side"><span class="request-type-count">0 ยังไม่จบ<\/span><span class="request-type-version"/, "a real zero is shown as 0, first in the column");
});
test("an open count that could not be read shows 'ดูสถานะ' (like the repair card), and a module without a count shows no main badge", () => {
  const unreadable = workOrderCard(sections.itSupportPage({ modules: { IT_WORK_ORDER: { version: "1.03", openCount: null, waiting: "", title: "" } } }));
  assert.match(unreadable, /<span class="request-type-count">ดูสถานะ<\/span>/);
  assert.doesNotMatch(unreadable, /ยังไม่จบ/);
  const versionOnly = workOrderCard(sections.itSupportPage({ modules: { IT_WORK_ORDER: { version: "1.03" } } }));
  assert.doesNotMatch(versionOnly, /request-type-count/, "the module declares no count: no badge to make up");
  assert.match(versionOnly, /request-type-version/);
  const repair = sections.itSupportPage({ modules: { IT_COMPUTER_REPAIR: { version: "1.00", openCount: null } } });
  assert.match(repairCard(repair), /<span class="request-type-count">ดูสถานะ<\/span>/);
});

test("a module that does not declare anything shows no version and no badge, and the markup is unchanged for it", () => {
  const page = sections.itSupportPage({ modules: { IT_WORK_ORDER: { version: "1.03", openCount: 1 } } });
  assert.doesNotMatch(repairCard(page), /request-type-version|request-type-side|request-type-count/, "the repair card declares nothing here");
  const none = sections.itSupportPage();
  assert.doesNotMatch(none, /request-type-version|request-type-side/);
  assert.equal(sections.itSupportPage({ modules: {} }), sections.itSupportPage());
  assert.equal(count(workOrderCard(none), /request-type-count/g), 0, "not declared: no badge");
  // ตัวประกาศของโมดูลอื่น (รหัสไม่ตรงกับการ์ดใด) ไม่ทำให้การ์ดใดแสดงอะไร
  assert.equal(sections.itSupportPage({ modules: { SOME_FUTURE_MODULE: { version: "9.99", openCount: 9 } } }), sections.itSupportPage());
});
test("an unsafe version, count text or title is escaped", () => {
  const page = sections.itSupportPage({ modules: { IT_WORK_ORDER: { version: "<img src=x onerror=1>", openCount: 1, waiting: "<b>x</b>", title: '"><script>alert(1)</script>' } } });
  assert.doesNotMatch(page, /<img|<b>|<script/);
});

test("module-office reads every declared module's version and open count and passes them to the card", async () => {
  const withVersion = setup({ employee: mt, itwoVersion: "1.03", itwoSummary: { openCount: 5, badge: "2 รอคุณ", title: "รออนุมัติ 2" } });
  await withVersion.open("module=it-support");
  const card = workOrderCard(withVersion.painted.html);
  assert.match(card, />5 ยังไม่จบ<\/span>/);
  assert.match(card, />2 รอคุณ<\/span>/);
  assert.match(card, />V1\.03<\/span>/);
  assert.equal(count(withVersion.painted.html, /request-type-version/g), 2, "each declaring card shows its own version");
  assert.match(repairCard(withVersion.painted.html), />V1\.00<\/span>/);
  assert.match(repairCard(withVersion.painted.html), />5 ยังไม่จบ<\/span>/, "the repair card keeps its own count");
  const without = setup({ employee: mt, declare: false });
  await without.open("module=it-support");
  assert.doesNotMatch(without.painted.html, /request-type-version/);
  assert.doesNotMatch(without.painted.html, /request-type-count/, "a module that does not declare has no badge");
});

test("module-office: a summary that is null, throws or has no number leaves the card open with 'ดูสถานะ'; a count of 0 shows 0", async () => {
  for (const itwoSummary of [null, new Error("boom"), { badge: "", title: "" }, { openCount: "7" }]) {
    const app = setup({ employee: mt, itwoVersion: "1.03", itwoSummary });
    await app.open("module=it-support");
    const card = workOrderCard(app.painted.html);
    assert.match(card, /<span class="request-type-count">ดูสถานะ<\/span>/);
    assert.match(card, /V1\.03/, "the version still shows");
    assert.match(repairCard(app.painted.html), /5 ยังไม่จบ/, "the repair card is not affected");
  }
  const zero = setup({ employee: mt, itwoVersion: "1.03", itwoSummary: { openCount: 0, badge: "", title: "" } });
  await zero.open("module=it-support");
  assert.match(workOrderCard(zero.painted.html), />0 ยังไม่จบ<\/span>/);
  assert.doesNotMatch(workOrderCard(zero.painted.html), /รอคุณ/);
});

test("module-office: a declared module is read only for a card the user may see (department list and test mode)", async () => {
  // แผนกที่จำกัด (ID) ไม่เห็นการ์ดใบสั่งงาน IT จึงไม่เรียกตัวประกาศของมันเลย
  let calls = 0;
  const restricted = setup({ employee: { ...mt, department: { code: "ID" } }, itwoVersion: "1.03", itwoSummary: { openCount: 1, badge: "", title: "" } });
  restricted.context.window.MNP_OFFICE_CARDS.IT_WORK_ORDER.loadCardSummary = async () => { calls += 1; return { openCount: 1 }; };
  await restricted.open("module=it-support");
  assert.doesNotMatch(restricted.painted.html, /ใบสั่งงาน IT/);
  assert.equal(count(restricted.painted.html, /request-type-version/g), 1, "only the repair card (which department ID may open) shows a version");
  assert.equal(calls, 0);
  // โหมดทดสอบ: ทั้งสองการ์ดยังเห็น และนับจากตัวประกาศของตัวเอง (ฐานข้อมูลแยกข้อมูลทดสอบ)
  const sandbox = setup({ employee: mt, sandbox: true, itwoVersion: "1.03", itwoSummary: { openCount: 2, badge: "", title: "" } });
  await sandbox.open("module=it-support");
  assert.match(workOrderCard(sandbox.painted.html), />2 ยังไม่จบ<\/span>/);
  assert.match(repairCard(sandbox.painted.html), />5 ยังไม่จบ<\/span>/);
  assert.deepEqual(sandbox.queries, []);
});

test("the stylesheet places the badge column at the top right of the card and styles the version as a solid, bordered badge", () => {
  const css = read("styles.css");
  assert.match(css, /\.request-type-side \{[^}]*flex-direction: column;[^}]*align-items: flex-end;/);
  assert.match(css, /\.request-type-top:has\(\.request-type-side\) \{ align-items: flex-start; \}/);
  const version = css.match(/\.request-type-version \{([^}]*)\}/)[1];
  assert.match(version, /color: var\(--mod-btn-ink\)/);
  assert.match(version, /background: var\(--mod-btn\)/);
  assert.match(version, /border: 1px solid var\(--mod-btn-edge\)/);
  assert.doesNotMatch(version, /opacity/, "no fading: it must be readable");
  assert.match(version, /font-size: var\(--text-meta\)/, "13px or larger on a phone");
});

test("the way for a new module to declare its card is written at the top of office-sections.js and in the README", () => {
  const source = read("modules/office-sections.js");
  assert.match(source, /MNP_OFFICE_CARDS/);
  assert.match(source, /openCount/);
  assert.match(read("README.md"), /MNP_OFFICE_CARDS/);
  assert.match(read("modules/module-itwo.js"), /MNP_OFFICE_CARDS \?\?= \{\}\)\.IT_WORK_ORDER/);
  assert.match(read("modules/module-itrp.js"), /MNP_OFFICE_CARDS \?\?= \{\}\)\.IT_COMPUTER_REPAIR/);
});

/* ---------- ทะเบียนอุปกรณ์ IT (itas): การ์ดขึ้นเฉพาะเมื่อ app_itas_my_access ยืนยันสิทธิ์ ---------- */
test("the asset-register card is hidden unless app_itas_my_access allowed it (and it is hidden without the module or when the check fails)", async () => {
  const allowed = setup({ employee: mt, itas: { allowed: true } });
  await allowed.open("module=it-support");
  assert.match(allowed.painted.html, /href="#\/office\?module=assets"/);
  assert.match(allowed.painted.html, /ทะเบียนอุปกรณ์ IT/);
  assert.match(allowed.painted.html, /กำลังพัฒนา/, "the card carries the development badge from the module's declaration");
  assert.equal(allowed.itasState.resolves, 1);
  for (const [label, options] of [["not allowed", { itas: { allowed: false } }], ["check failed", { itas: { fail: true } }], ["module absent", { itas: null }]]) {
    const app = setup({ employee: mt, ...options });
    await app.open("module=it-support");
    assert.doesNotMatch(app.painted.html, /module=assets|ทะเบียนอุปกรณ์ IT/, label);
    assert.match(app.painted.html, /href="#\/office\?module=repair"/, `${label}: the other cards stay`);
  }
});

test("typing #/office?module=assets without access is sent home before anything else is called; with access the module renders", async () => {
  const denied = setup({ employee: mt, itas: { allowed: false } });
  await denied.open("module=assets");
  assert.deepEqual(denied.painted.went, ["dashboard"]);
  assert.deepEqual(denied.itasState.rendered, []);
  assert.equal(denied.itasState.resolves, 1, "only the access check ran");
  assert.deepEqual(denied.queries, []);
  assert.equal(denied.painted.html, "");
  // ตรวจสิทธิ์ล้มชั่วคราว (เน็ตหลุด): ไม่เด้งกลับเงียบ ๆ ให้โมดูลแสดง "ตรวจสิทธิ์ไม่ได้ ลองใหม่" (module-itas.js)
  const failed = setup({ employee: mt, itas: { fail: true } });
  await failed.open("module=assets");
  assert.deepEqual(failed.painted.went, []);
  assert.deepEqual(failed.itasState.rendered, ["module=assets"]);
  const absent = setup({ employee: mt, itas: null });
  await absent.open("module=assets");
  assert.deepEqual(absent.painted.went, ["dashboard"]);
  const granted = setup({ employee: mt, itas: { allowed: true } });
  await granted.open("module=assets");
  assert.deepEqual(granted.painted.went, []);
  assert.deepEqual(granted.itasState.rendered, ["module=assets"]);
});

test("the access check runs only for IT SUPPORT and the assets page (not the chooser, which has no asset card), and never for department ID (which may not open the card)", async () => {
  const app = setup({ employee: mt, itas: { allowed: true } });
  await app.open("");
  assert.equal(app.itasState.resolves, 0, "the chooser lists systems only and other systems exist, so it neither waits for nor asks the access check");
  await app.open("module=repair");
  await app.open("module=work-order");
  assert.equal(app.itasState.resolves, 0, "the repair and work-order pages do not ask");
  await app.open("module=it-support");
  assert.equal(app.itasState.resolves, 1);
  await app.open("module=assets");
  assert.equal(app.itasState.resolves, 2);
  const restricted = setup({ employee: { ...mt, department: { code: "ID" } }, itas: { allowed: true } });
  await restricted.open("module=it-support");
  await restricted.open("module=assets");
  assert.equal(restricted.itasState.resolves, 0, "department ID: no lookup at all");
  assert.doesNotMatch(restricted.painted.html, /module=assets/);
  assert.deepEqual(restricted.painted.went, ["dashboard"]);
});

test("in test mode the asset-register card and page open for a persona that has access (and only through the access check)", async () => {
  const sandbox = setup({ employee: mt, sandbox: true, itas: { allowed: true } });
  await sandbox.open("module=it-support");
  assert.match(sandbox.painted.html, /module=assets/);
  await sandbox.open("module=assets");
  assert.deepEqual(sandbox.itasState.rendered, ["module=assets"]);
  assert.deepEqual(sandbox.painted.went, []);
  const noAccess = setup({ employee: mt, sandbox: true, itas: { allowed: false } });
  await noAccess.open("module=assets");
  assert.deepEqual(noAccess.painted.went, ["office"], "test mode sends the user back to the chooser, like the HR page");
});

/* ---------- ทะเบียนสิทธิ์ผู้ใช้ (itua): ใช้ผลสิทธิ์ชุดเดียวกับทะเบียนอุปกรณ์ IT (app_itas_my_access) ---------- */
test("the user-access card follows the same access check as the asset register: shown only when allowed, one lookup for both cards", async () => {
  const allowed = setup({ employee: mt, itas: { allowed: true } });
  await allowed.open("module=it-support");
  assert.match(allowed.painted.html, /href="#\/office\?module=access"/);
  assert.match(allowed.painted.html, /ทะเบียนสิทธิ์ผู้ใช้/);
  assert.match(allowed.painted.html, /href="#\/office\?module=assets"/);
  assert.equal(allowed.itasState.resolves, 1, "both cards share one lookup");
  for (const [label, options] of [["not allowed", { itas: { allowed: false } }], ["check failed", { itas: { fail: true } }], ["module absent", { itas: null }]]) {
    const app = setup({ employee: mt, ...options });
    await app.open("module=it-support");
    assert.doesNotMatch(app.painted.html, /module=access(?!-)|ทะเบียนสิทธิ์ผู้ใช้/, label);
    assert.match(app.painted.html, /href="#\/office\?module=repair"/, label + ": the other cards stay");
  }
});

test("typing #/office?module=access without access is sent home before anything else; with access (or a failed check) the user-access module renders", async () => {
  const denied = setup({ employee: mt, itas: { allowed: false } });
  await denied.open("module=access");
  assert.deepEqual(denied.painted.went, ["dashboard"]);
  assert.deepEqual(denied.painted.ituaRendered, []);
  assert.equal(denied.itasState.resolves, 1, "only the access check ran");
  assert.deepEqual(denied.queries, []);
  const failed = setup({ employee: mt, itas: { fail: true } });
  await failed.open("module=access");
  assert.deepEqual(failed.painted.went, []);
  assert.deepEqual(failed.painted.ituaRendered, ["module=access"], "the module itself shows 'cannot check, retry'");
  const absent = setup({ employee: mt, itas: null });
  await absent.open("module=access");
  assert.deepEqual(absent.painted.went, ["dashboard"]);
  const granted = setup({ employee: mt, itas: { allowed: true } });
  await granted.open("module=access&view=matrix");
  assert.deepEqual(granted.painted.went, []);
  assert.deepEqual(granted.painted.ituaRendered, ["module=access&view=matrix"]);
  assert.deepEqual(granted.painted.itwoRendered, []);
});

test("the access-request page opens for an unrestricted department, in test mode, and is closed to department ID with the card hidden", async () => {
  const open = setup({ employee: mt });
  await open.open("module=access-request&view=order&id=abc");
  assert.deepEqual(open.painted.itarRendered, ["module=access-request&view=order&id=abc"]);
  assert.deepEqual(open.painted.itrpRendered, [], "the repair module is not touched");
  assert.deepEqual(open.painted.ituaRendered, [], "the user-access register is not touched");
  const sandbox = setup({ employee: mt, sandbox: true });
  await sandbox.open("module=access-request");
  assert.deepEqual(sandbox.painted.itarRendered, ["module=access-request"], "test mode keeps the page");
  await sandbox.open("module=it-support");
  assert.match(sandbox.painted.html, /href="#\/office\?module=access-request"/, "and the card");
  const restricted = setup({ employee: { ...mt, department: { code: "ID" } } });
  await restricted.open("module=it-support");
  assert.doesNotMatch(restricted.painted.html, /module=access-request/);
  await restricted.open("module=access-request");
  assert.deepEqual(restricted.painted.itarRendered, []);
  assert.deepEqual(restricted.painted.went, ["dashboard"]);
});

test("the user-access page and card are closed to department ID (no lookup) and open in test mode only for a persona with access", async () => {
  const restricted = setup({ employee: { ...mt, department: { code: "ID" } }, itas: { allowed: true } });
  await restricted.open("module=it-support");
  await restricted.open("module=access");
  assert.equal(restricted.itasState.resolves, 0, "department ID: no lookup at all");
  assert.doesNotMatch(restricted.painted.html, /module=access/);
  assert.deepEqual(restricted.painted.went, ["dashboard"]);
  const sandbox = setup({ employee: mt, sandbox: true, itas: { allowed: true } });
  await sandbox.open("module=it-support");
  assert.match(sandbox.painted.html, /module=access/);
  await sandbox.open("module=access");
  assert.deepEqual(sandbox.painted.ituaRendered, ["module=access"]);
  const noAccess = setup({ employee: mt, sandbox: true, itas: { allowed: false } });
  await noAccess.open("module=access");
  assert.deepEqual(noAccess.painted.went, ["office"], "test mode sends the user back to the chooser, like the asset register");
});

/* ---------- ทะเบียนอุปกรณ์ IT: ไม่ทำงานกับหน้าที่ผู้ใช้ออกไปแล้ว + ไม่ต่อคิวรอสิทธิ์ ---------- */
const gateOf = () => { let open; const promise = new Promise((resolve) => { open = resolve; }); return { promise, open }; };

test("a slow access check does not act on a page the user already left: nothing renders, no redirect, no paint over the newer page", async () => {
  const gate = gateOf();
  const app = setup({ employee: mt, itas: { allowed: true, gate: gate.promise } });
  const slowAssets = app.open("module=assets"); // รอผลสิทธิ์อยู่
  await app.open("module=work-order"); // ผู้ใช้ไปหน้าอื่นแล้ว
  assert.deepEqual(app.painted.itwoRendered, ["module=work-order"]);
  gate.open();
  await slowAssets;
  assert.deepEqual(app.itasState.rendered, [], "ไม่เปิดหน้าทะเบียนทับ");
  assert.deepEqual(app.painted.went, [], "ไม่เด้งไปหน้าอื่น");
  // หน้า IT SUPPORT ที่ช้าก็ไม่วาดทับหน้าที่ใหม่กว่า
  const gate2 = gateOf();
  const second = setup({ employee: mt, itas: { allowed: true, gate: gate2.promise } });
  const slowSupport = second.open("module=it-support");
  await second.open("module=work-order");
  gate2.open();
  await slowSupport;
  assert.equal(second.painted.html, "", "หน้า IT SUPPORT ที่ช้าไม่วาดทับ");
  // ไม่มีสิทธิ์จริงแต่ผู้ใช้ออกไปแล้ว: ไม่เด้งกลับหน้าหลักมาทับหน้าที่เขาอยู่
  const gate3 = gateOf();
  const third = setup({ employee: mt, itas: { allowed: false, gate: gate3.promise } });
  const slowDenied = third.open("module=assets");
  await third.open("module=repair");
  gate3.open();
  await slowDenied;
  assert.deepEqual(third.painted.went, []);
});

test("IT SUPPORT asks for access in parallel with the card summaries (not in front of them), and paints once with the asset card", async () => {
  const app = setup({ employee: mt, itas: { allowed: true } });
  const askedBeforeSummary = [];
  app.window.MNP_OFFICE_CARDS.IT_COMPUTER_REPAIR.loadCardSummary = async () => { askedBeforeSummary.push(app.itasState.resolves); return { openCount: 2, badge: "", title: "" }; };
  await app.open("module=it-support");
  assert.deepEqual(askedBeforeSummary, [1], "the access request was already on its way when the summaries started");
  assert.match(app.painted.html, /href="#\/office\?module=assets"/);
  assert.match(app.painted.html, /V1\.00/, "the asset card carries its version although it was declared before the answer came");
  // ไม่มีสิทธิ์: ข้อมูลของการ์ดทะเบียนถูกเตรียมไว้แต่ไม่แสดง
  const denied = setup({ employee: mt, itas: { allowed: false } });
  await denied.open("module=it-support");
  assert.doesNotMatch(denied.painted.html, /module=assets/);
});

test("the chooser waits for the access answer only when the asset register would be the only thing a department can open", async () => {
  const onlyAssets = (code) => code === "IT_ASSET_REGISTER" || code === "OFFICE";
  const allowed = setup({ employee: mt, itas: { allowed: true }, deptAllowed: onlyAssets });
  await allowed.open("");
  assert.equal(allowed.itasState.resolves, 1);
  assert.match(allowed.painted.html, /ไอทีซัพพอร์ต \(IT\)/, "the answer decides whether there is any system to show");
  assert.deepEqual(allowed.painted.went, []);
  const denied = setup({ employee: mt, itas: { allowed: false }, deptAllowed: onlyAssets });
  await denied.open("");
  assert.deepEqual(denied.painted.went, ["dashboard"]);
});

/* ---------- ปลดระวางการสร้างใบแจ้งซ่อม IT เดิม (IT_REPAIR) · เจ้าของสั่ง 03/12/2026 ---------- */
const RETIRING_MODULES = { MT_REPAIR: {}, MANAGEMENT: {}, NCR_CAR: {}, IT_REPAIR: { hideFromOverview: true, retired: true, retiredTo: "#/office?module=repair" } };
const retiringModuleOf = (code) => RETIRING_MODULES[code] ?? null;

test("IT_REPAIR is retired for new requests only: module flags point at the office repair module and nothing else is retired", () => {
  const context = vm.createContext({ window: {} });
  vm.runInContext(read("modules/module-it.js"), context);
  const it = context.window.MNP_REQUEST_MODULES.IT_REPAIR;
  assert.equal(it.retired, true);
  assert.equal(it.retiredTo, "#/office?module=repair");
  assert.equal(it.enabled, true, "old requests keep working: the module stays enabled");
  assert.equal(typeof it.renderFields, "function");
  const others = readdirSync(new URL("../../modules/", import.meta.url)).filter((file) => /^module-.*\.js$/.test(file) && file !== "module-it.js");
  for (const file of others) assert.doesNotMatch(read(`modules/${file}`), /\bretired:\s*true/, `${file} is untouched`);
});

test("the create page drops retired types and sends a retired createType to the replacement module; other types behave as before", () => {
  assert.deepEqual(requestCenter.creatableTypes(TYPES, retiringModuleOf).map((type) => type.code), ["MT_REPAIR", "MANAGEMENT", "NCR_CAR"]);
  assert.deepEqual(requestCenter.creatableTypes(TYPES, () => null).map((type) => type.code), TYPES.map((type) => type.code), "no flag, no change");
  assert.deepEqual(requestCenter.creatableTypes(undefined, retiringModuleOf), []);
  assert.equal(requestCenter.retiredCreateTarget(TYPES, "id-IT_REPAIR", retiringModuleOf), "#/office?module=repair");
  assert.equal(requestCenter.retiredCreateTarget(TYPES, "id-MT_REPAIR", retiringModuleOf), null);
  assert.equal(requestCenter.retiredCreateTarget(TYPES, "", retiringModuleOf), null);
  assert.equal(requestCenter.retiredCreateTarget(TYPES, "id-unknown", retiringModuleOf), null);
  assert.equal(requestCenter.retiredCreateTarget(TYPES, "id-IT_REPAIR", () => ({ retired: true })), null, "no retiredTo = no redirect");
  assert.equal(requestCenter.retiredCreateTarget(TYPES, "id-IT_REPAIR", () => ({ retired: true, retiredTo: "https://evil.example" })), null, "only in-app hash targets");
  assert.equal(requestCenter.retiredCreateTarget(TYPES, "id-IT_REPAIR", () => ({ retiredTo: "#/office?module=repair" })), null, "retiredTo alone does nothing");
});

test("app.js: create page filters retired types and redirects; the list, detail, approval and notification paths of IT_REPAIR stay", () => {
  const app = read("app.js");
  assert.match(app, /retiredCreateTarget\(allTypes, params\.get\("createType"\), requestModule\)/);
  assert.match(app, /location\.replace\(retiredTarget\)/);
  assert.match(app, /const creatableTypes = window\.MNP_REQUEST_CENTER\.creatableTypes\(allTypes, requestModule\);/);
  // รายการ/รายละเอียดยังใช้ประเภทครบ ไม่กรอง retired
  assert.equal(count(app, /\.in\("code", activeRequestModuleCodes\(\)\)/g), 2);
  assert.doesNotMatch(app, /creatableTypes\(types/, "the list page types are not filtered");
  assert.match(app, /NOTIFICATION_TYPE_BY_PREFIX = Object\.freeze\(\{ MT: "MT_REPAIR", MG: "MANAGEMENT", IT: "IT_REPAIR" \}\)/);
  assert.match(app, /retiredTo \? `<a class="btn" id="create-request-button" href="\$\{escapeHtml\(retiredTo\)\}"/, "the list header button points at the office module");
});
