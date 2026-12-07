// การเข้าถึงระดับ shell ของ Pilot Web: โฟกัสหลังเปลี่ยนหน้า ชื่อแท็บ ลิงก์ข้ามไปเนื้อหา และเป้ากด 44px
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
const app = read("app.js");
const css = read("styles.css").replace(/\/\*[\s\S]*?\*\//g, "");

// ดึง focusRouteStart และ focusPageStart จาก app.js มารันจริงกับ DOM จำลอง
function loadFocusFunctions(document) {
  const start = app.indexOf("function focusRouteStart(");
  const end = app.indexOf("\n}", app.indexOf("function focusPageStart(")) + 2;
  assert.ok(start >= 0 && end > start, "focus functions found in app.js");
  const context = vm.createContext({ document });
  vm.runInContext(`${app.slice(start, end)}\nthis.api = { focusRouteStart, focusPageStart };`, context);
  return context.api;
}

function fakeDom({ withContent = true, withHeading = true, extra = [] } = {}) {
  const document = { body: { id: "" }, activeElement: null };
  document.activeElement = document.body;
  const element = (id, { visible = true } = {}) => {
    const node = {
      id,
      isConnected: true,
      attributes: new Map(),
      focus() { document.activeElement = node; },
      getClientRects: () => (visible ? [{}] : []),
      hasAttribute: (name) => node.attributes.has(name),
      setAttribute: (name, value) => node.attributes.set(name, value),
    };
    return node;
  };
  const heading = withHeading ? element("") : null;
  const content = withContent ? Object.assign(element("main-content"), { querySelector: (selector) => (selector === "h1" ? heading : null) }) : null;
  const byId = new Map(extra.map(({ id, visible }) => [id, element(id, { visible })]));
  document.querySelector = (selector) => (selector === "#main-content" ? content : null);
  document.getElementById = (id) => byId.get(id) ?? null;
  return { document, heading, content, byId, element };
}

test("a new page moves focus to its heading, which becomes focusable without entering the tab order", () => {
  const dom = fakeDom();
  const { focusRouteStart } = loadFocusFunctions(dom.document);
  focusRouteStart({ samePath: false, beforeId: "" });
  assert.equal(dom.document.activeElement, dom.heading);
  assert.equal(dom.heading.attributes.get("tabindex"), "-1");
});

test("a page that already placed focus keeps it", () => {
  const dom = fakeDom();
  const { focusRouteStart } = loadFocusFunctions(dom.document);
  const ownTarget = dom.element("queue-detail-title");
  dom.document.activeElement = ownTarget;
  focusRouteStart({ samePath: false, beforeId: "" });
  assert.equal(dom.document.activeElement, ownTarget);
});

test("a filter change on the same page returns focus to the redrawn control", () => {
  const dom = fakeDom({ extra: [{ id: "request-filter-status", visible: true }] });
  const { focusRouteStart } = loadFocusFunctions(dom.document);
  focusRouteStart({ samePath: true, beforeId: "request-filter-status" });
  assert.equal(dom.document.activeElement, dom.byId.get("request-filter-status"));
});

test("the same control on another page, or a hidden one, does not hold focus", () => {
  const other = fakeDom({ extra: [{ id: "request-filter-status", visible: true }] });
  loadFocusFunctions(other.document).focusRouteStart({ samePath: false, beforeId: "request-filter-status" });
  assert.equal(other.document.activeElement, other.heading, "another page starts at its heading");

  const hidden = fakeDom({ extra: [{ id: "request-filter-status", visible: false }] });
  loadFocusFunctions(hidden.document).focusRouteStart({ samePath: true, beforeId: "request-filter-status" });
  assert.equal(hidden.document.activeElement, hidden.heading, "a control that is no longer shown is skipped");
});

test("a page without a heading focuses the content region, and pages outside the shell are left alone", () => {
  const noHeading = fakeDom({ withHeading: false });
  loadFocusFunctions(noHeading.document).focusRouteStart({ samePath: false, beforeId: "" });
  assert.equal(noHeading.document.activeElement, noHeading.content);

  const signIn = fakeDom({ withContent: false });
  loadFocusFunctions(signIn.document).focusRouteStart({ samePath: false, beforeId: "" });
  assert.equal(signIn.document.activeElement, signIn.document.body);
});

test("the shell names the tab, offers a skip link and marks the content as the focus target", () => {
  assert.match(app, /document\.title = `\$\{tabTitle\} · MNP Workspace`;/);
  assert.match(app, /document\.title = "เข้าสู่ระบบ · MNP Workspace";/, "signing out does not leave the last page's name on the tab");
  // เป็นปุ่ม ไม่ใช่ <a href="#main-content">: ระบบใช้ # เป็นเส้นทาง ลิงก์ที่เปิดในแท็บใหม่จะกลายเป็นหน้าไม่พบข้อมูล
  assert.match(app, /<div class="app-shell">\s*<button class="skip-link" type="button" data-skip-link>ข้ามไปเนื้อหาหลัก<\/button>\s*<button class="mobile-nav-toggle"/, "the skip control is the first stop in the shell");
  assert.match(app, /const beforeId = before\?\.matches\?\.\("select, input"\) \? before\.id : "";/, "only form controls such as filters keep focus across a same-page change");
  assert.match(app, /<div class="content" id="main-content" tabindex="-1">/);
  assert.match(app, /window\.addEventListener\("hashchange", navigateRoute\);/);
  assert.doesNotMatch(app, /addEventListener\("hashchange", renderRoute\)/, "page changes go through navigateRoute, which moves focus");
  assert.match(app, /if \(seq !== routeSeq\) return;/, "only the latest page change moves focus");
});

test("the request detail page attaches files with the same Thai picker as the forms", () => {
  const form = app.match(/<form id="attachment-form">[\s\S]*?<\/form>/)?.[0] ?? "";
  // คำแนะนำไฟล์แนบอยู่ใน title ของปุ่ม (ไม่ใช่ข้อความถาวรใต้ปุ่ม)
  assert.match(form, /<label class="btn secondary file-pick" for="attachment-file" title="\$\{escapeHtml\(ATTACHMENT_HINT\)\}">\$\{uiIcon\("camera"\)\} ถ่ายรูป \/ เลือกไฟล์<\/label>/);
  assert.match(form, /<input class="file-pick-input" id="attachment-file" name="file" type="file"/);
  assert.doesNotMatch(form, /\brequired\b/, "the visually hidden input must not show the browser's English required bubble");
  // ช่องแนบไฟล์ของการกระทำในหน้ารายละเอียด (มอบหมาย เลื่อนกำหนด บันทึกผล ตรวจรับ ตัดสินใจ) ใช้ตัวช่วยเดียวกัน
  const helper = app.match(/function extraFilesFieldHtml\([\s\S]*?\n\}/)?.[0] ?? "";
  // กติกาไฟล์ฉบับเต็มอยู่ใน title ของปุ่ม ใต้ช่องเป็นข้อความสั้นแบบเดียวทุกหน้า
  assert.match(helper, /<label class="btn secondary file-pick" for="\$\{id\}" title="\$\{escapeHtml\(ATTACHMENT_HINT\)\}">\$\{uiIcon\("camera"\)\} ถ่ายรูป \/ เลือกไฟล์<\/label><input class="file-pick-input" id="\$\{id\}" name="extra_files" type="file"/);
  assert.match(helper, /<small>\$\{ATTACHMENT_HINT_SHORT\}<\/small>/);
  const mt = read("modules/module-mt.js");
  // ฟอร์มจบงานมีช่องไฟล์เดียว (รูปใบเสร็จ + ไฟล์เพิ่มเติม) ที่ส่งพร้อมปุ่มบันทึกข้อมูล/เสร็จสิ้นงาน ไม่มีช่องใบเสร็จแยกที่ต้องกดแนบเอง
  assert.doesNotMatch(mt, /finish-parts-file/);
  // ฟอร์ม novalidate ไม่ถูกเบราว์เซอร์กันส่งระหว่างเตรียมรูป ตัวอ่านไฟล์กลางจึงกันเอง
  assert.match(app, /if \(input\.validity\?\.customError\) throw new Error\(input\.validationMessage\);/, "actions wait until a picked photo is ready");
  assert.match(mt, /\$\{extraFilesFieldHtml\("finish-files", "รูปใบเสร็จ \/ ไฟล์เพิ่มเติม \(ถ้ามี\)", \{ accumulate: true \}\)\}/);
});

function minHeight(selector) {
  let found = null;
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectors.split(",").map((part) => part.trim().replace(/\s+/g, " ")).includes(selector)) continue;
    const value = body.match(/(?:^|;)\s*min-height:\s*([^;]+)/)?.[1];
    if (value) found = value.trim();
  }
  return found;
}

test("touch targets the critique flagged reach 44px (gloves on the factory floor)", () => {
  for (const selector of [".date-pick-day", ".date-pick-foot .btn", ".confirm-dialog-actions .btn", ".attachment-upload", ".skip-link"]) {
    assert.equal(minHeight(selector), "44px", `${selector} min-height`);
  }
});
