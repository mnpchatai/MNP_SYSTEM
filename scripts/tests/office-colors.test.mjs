// ระบบสำนักงานมีสีสัน (เจ้าของสั่ง 2026-12-01): แต่ละโมดูลมีจานสีของตัวเอง · ป้าย "*จำเป็น" ตัวหนาสีแดง · กฎ CSS ใหม่ต้องจำกัดอยู่ในหน้าของระบบสำนักงานเท่านั้น
// (contrast ของเฉดทุกจานสีตรวจใน color-system.test.mjs อยู่แล้ว เพราะอ่านทุกกฎ [data-module] ที่มี --m700 · ที่นี่ตรวจเฉพาะส่วนที่เพิ่มใหม่)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
const css = read("styles.css").replace(/\r\n/g, "\n");

const MODULES = [
  ["itwo", "ใบสั่งงาน", "น้ำเงิน"], ["itrp", "ใบแจ้งซ่อม", "ส้ม"], ["itar", "ใบขอสิทธิ์", "ม่วง"], ["itas", "ทะเบียนอุปกรณ์", "เขียวอมฟ้า"], ["itua", "ทะเบียนสิทธิ์", "เขียว"],
];

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (high + 0.05) / (low + 0.05); };
const rampOf = (name) => {
  const rule = css.match(new RegExp(`\\[data-module="${name}"\\] \\{([^}]*)\\}`));
  assert.ok(rule, `palette ${name} exists in styles.css`);
  return Object.fromEntries([...rule[1].matchAll(/(--[\w-]+):(#[0-9a-f]{6})/gi)].map((match) => [match[1], match[2]]));
};

test("every office module has its own palette: pages and menu cards use the same name, and the five colours differ", () => {
  const sections = require("../../modules/office-sections.js");
  const cardPalette = Object.fromEntries(sections.IT_SUPPORT_CARDS.map((card) => [card.key, card.palette]));
  const byKey = { itwo: "work-order", itrp: "repair", itar: "access-request", itas: "assets", itua: "access" };
  for (const [name] of MODULES) {
    assert.match(read(`modules/${name}-pages.js`), new RegExp(`const PALETTE = "${name}";`), `${name} page uses its own palette`);
    assert.equal(cardPalette[byKey[name]], name, `${name} menu card uses the same palette`);
    const ramp = rampOf(name);
    for (const step of ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"]) assert.match(ramp[`--m${step}`] ?? "", /^#[0-9a-f]{6}$/i, `${name} --m${step}`);
  }
  assert.equal(new Set(MODULES.map(([name]) => rampOf(name)["--m700"])).size, MODULES.length, "five different main colours");
  const hr = sections.SECTIONS.find((section) => section.key === "hr");
  assert.equal(hr.palette, "pk", "HR stays pink");
  assert.ok(css.includes('[data-module="pk"]'));
});

test("primary buttons and status chips keep white text at 4.5:1 or better on every office palette", () => {
  for (const [name] of MODULES) {
    const ramp = rampOf(name);
    for (const step of ["--m700", "--m800"]) assert.ok(contrast("#ffffff", ramp[step]) >= 4.5, `${name} white on ${step} = ${contrast("#ffffff", ramp[step]).toFixed(2)}`);
  }
  assert.ok(contrast("#ffffff", "#6d28d9") >= 4.5, "violet chip (sent, waiting for the requester)");
  assert.ok(contrast("#ffffff", "#5b6678") >= 4.5, "grey chip (cancelled)");
  assert.match(css, /\.badge\.pending_verify \{ background: #6d28d9; \}/);
  assert.match(css, /\.badge\.cancelled \{ background: #5b6678; \}/);
});

test("the required mark is a bold red '*จำเป็น' for sighted users and still reads '(จำเป็น)' to a screen reader, in every office module", () => {
  const mark = '<span class="field-required office-required"><span aria-hidden="true">*จำเป็น</span><span class="sr-only">(จำเป็น)</span></span>';
  for (const file of ["itwo", "itrp", "itar", "itas", "itua", "itrp-history"]) {
    const source = read(`modules/${file}-pages.js`);
    assert.ok(source.includes(`const REQUIRED = '${mark}';`), `${file} marker`);
    assert.doesNotMatch(source, /class="field-required">\(จำเป็น\)/, `${file} has no old marker`);
  }
  // ข้อความช่องกรอก (placeholder) ใส่สีไม่ได้ ใช้คำเดียวกัน "*จำเป็น"
  assert.doesNotMatch(read("modules/itrp-pages.js") + read("modules/itua-pages.js"), /placeholder="[^"]*\(จำเป็น\)/);
  // สี: แดงที่อ่านออกทั้งสองธีม (ธีมสว่างบนพื้นขาว · ธีมมืดบน --paper มืด)
  assert.match(css, /\.field-required\.office-required \{[^}]*color: var\(--danger-ink\)[^}]*font-weight: 800/);
  assert.ok(contrast("#a3352d", "#ffffff") >= 4.5, "light theme danger-ink on white");
  assert.ok(contrast("#ff8276", "#08111f") >= 4.5, "dark theme danger on dark paper");
});

test("the new rules only reach the office pages (office menu or one of the five module pages), never the other modules", () => {
  const start = css.indexOf("/* ---------- ระบบสำนักงานมีสีสัน");
  const end = css.indexOf("/* ---------- ทะเบียนอุปกรณ์ IT (itas) · modules/itas-pages.js ---------- */");
  assert.ok(start > 0 && end > start, "block markers");
  const block = css.slice(start, end).replace(/\/\*[\s\S]*?\*\//g, "");
  const selectors = [...block.matchAll(/([^{}]+)\{[^{}]*\}/g)].map((match) => match[1].trim().replace(/\s+/g, " "));
  assert.ok(selectors.length >= 15, "the block has the rules");
  const scoped = /^(:root(:not\(\[data-theme="dark"\]\)|\[data-theme="dark"\]) )?(:is|:where)\(\.(office-page|itwo-page|itrp-page|itar-page|itas-page|itua-page)/;
  const allowed = [
    /^\.field-required\.office-required$/, /^\.view-tab :is\(\.itwo-tab-count, \.itrp-tab-count, \.itar-tab-count\)$/,
    /^\.itas-page\[data-module\]$/, /^\.itua-page \.itua-tab(:hover|\.is-current)$/,
  ];
  for (const selector of selectors) assert.ok(scoped.test(selector) || allowed.some((pattern) => pattern.test(selector)), `scoped to the office pages: ${selector}`);
  // ใบพิมพ์ไม่โดนกฎกลุ่มนี้ (ทุกกฎอยู่นอก .itrp-sheet/.itwo-sheet/.itar-sheet และไม่ใช้ @media print)
  assert.doesNotMatch(block, /@media print|\.itrp-sheet|\.itwo-sheet|\.itar-sheet/);
});

test("the menu pages carry the office-page class so the card glow stays out of the LAB and request pages", () => {
  const sections = require("../../modules/office-sections.js");
  assert.match(sections.chooserPage({}), /^<div class="lab-page office-page office-chooser-page">/);
  assert.match(sections.itSupportPage({}), /^<div class="lab-page office-page">/);
  assert.match(sections.notReadyPage("hr"), /^<div class="lab-page office-page">/);
  assert.doesNotMatch(read("modules/lab-sections.js"), /office-page/);
});
