// หน้าเลือกระบบสำนักงาน + ฟอนต์ Kanit + หน้าตาหน้าแรก (เจ้าของสั่ง 2026-12-02): ตรวจว่าฟอนต์โฮสต์เองและถูกจำกัดขอบเขต,
// กฎ CSS ใหม่ไม่รั่วไปหน้าอื่น, สีอ่านออก (4.5:1) ทั้งสองธีม, และหน้าแรกเปลี่ยนแค่หน้าตา (markup เดิมคงอยู่ มีแค่ data-module / data-age / ไอคอนสถานะว่างเพิ่ม)
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const css = read("styles.css");
const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
const app = read("app.js");

/* ---------- ฟอนต์ Kanit ---------- */
test("Kanit is self-hosted (CSP font-src 'self'), every file exists, the licence is shipped, and the weights are 400/500/600/700 for Thai and Latin", () => {
  const html = read("index.html");
  assert.match(html, /font-src 'self';/, "the CSP only allows our own fonts, so Google Fonts cannot be used");
  assert.doesNotMatch(css, /fonts\.googleapis|fonts\.gstatic/);
  const faces = [...css.matchAll(/@font-face \{\s*font-family: "Kanit";[^}]*?font-weight: (\d+);[^}]*?url\("\.\/fonts\/(kanit-(thai|latin)-\d+\.woff2)"\)/g)];
  assert.equal(faces.length, 8);
  assert.deepEqual([...new Set(faces.map((face) => face[1]))].sort(), ["400", "500", "600", "700"]);
  for (const face of faces) assert.ok(existsSync(new URL(`../../fonts/${face[2]}`, import.meta.url)), `${face[2]} exists`);
  assert.ok(faces.every((face) => face[0].includes("font-display: swap")), "text shows at once with the fallback while the font loads");
  assert.match(read("fonts/OFL-Kanit.txt"), /SIL OPEN FONT LICENSE Version 1\.1/);
  // ไฟล์ woff2 จริง (ขึ้นต้น wOF2) ไม่ใช่หน้า error ที่ดาวน์โหลดมาผิด
  for (const face of faces) assert.equal(readFileSync(new URL(`../../fonts/${face[2]}`, import.meta.url)).subarray(0, 4).toString("latin1"), "wOF2");
});

test("Kanit is used only inside the office pages and the home page; the A4 sheets keep the old font and the rest of the app is untouched", () => {
  assert.match(css, /--office-font: "Kanit", "Anuphan",/);
  assert.match(css, /:is\(\.office-page, \.itwo-page, \.itrp-page, \.itar-page, \.itas-page, \.itua-page, \.hrlv-page\) \{ font-family: var\(--office-font\); \}/);
  assert.match(css, /:is\(\.itwo-sheet, \.itrp-sheet, \.itas-sheet, \.itua-sheet, \.hrlv-sheet\) \{ font-family: var\(--office-sheet-font\); \}/);
  assert.match(css, /--office-sheet-font: "Anuphan",/);
  assert.match(css, /:is\(\.home-heading, \.home-queue, \.home-mine, \.home-track, \.home-heading ~ \.empty-state\) \{ font-family: var\(--office-font\); \}/);
  // body ยังเป็น Anuphan และไม่มีกฎ Kanit ที่ไม่ได้ขึ้นต้นด้วยคลาสของหน้าเหล่านี้
  assert.match(css, /\nbody \{[^}]*font-family: "Anuphan"/);
  const users = [...cssNoComments.matchAll(/([^{}]+)\{[^{}]*font-family: var\(--office-font\)[^{}]*\}/g)].map((match) => match[1].trim().replace(/\s+/g, " "));
  assert.equal(users.length, 2, "only the two scoped rules use it");
  for (const selector of users) assert.match(selector, /^:is\((\.office-page|\.home-heading)/);
});

test("the service worker does not cache fonts, so there is no cache list to update for Kanit", () => {
  assert.doesNotMatch(read("sw.js"), /woff|fonts\//);
});

/* ---------- ขอบเขตของ CSS ใหม่ ---------- */
const blockOf = (start, end) => {
  const from = css.indexOf(start);
  assert.ok(from > 0, `marker ${start}`);
  const to = end ? css.indexOf(end, from) : css.length;
  return css.slice(from, to).replace(/\/\*[\s\S]*?\*\//g, "");
};
const selectorsOf = (block) => {
  const flat = block.replace(/@media[^{]*\{/g, "").replace(/\}\s*\}/g, "}");
  return [...flat.matchAll(/([^{}]+)\{[^{}]*\}/g)].map((match) => match[1].trim().replace(/\s+/g, " "));
};

test("every rule of the chooser/Kanit block is scoped to the office pages, and the home block to the home classes", () => {
  const chooser = selectorsOf(blockOf("/* ---------- ระบบสำนักงาน: ฟอนต์ Kanit", "/* ---------- หน้าแรก \"งานของคุณวันนี้\""));
  assert.ok(chooser.length >= 10);
  for (const selector of chooser) assert.match(selector, /^(:root|:is\(\.office-page|:is\(\.itwo-sheet|\.office-chooser-page)/, selector);
  const home = selectorsOf(blockOf("/* ---------- หน้าแรก \"งานของคุณวันนี้\""));
  assert.ok(home.length >= 25);
  for (const selector of home) for (const part of selector.split(",").map((item) => item.trim())) assert.match(part, /^(:root\[data-theme="dark"\] )?(:is\(\.home-|\.home-)/, part);
});

/* ---------- สี ---------- */
const hex = (value) => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
const lum = (rgb) => { const [r, g, b] = rgb.map((channel) => { const c = channel / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const mix = (a, weight, b) => a.map((channel, i) => channel * weight + b[i] * (1 - weight)); // color-mix(in srgb, a weight%, b)

test("AD has its own amber palette (not blue/pink of IT/HR) with a full ramp, and white text on it reads at 4.5:1", () => {
  const rule = css.match(/\[data-module="adm"\] \{([^}]*)\}/);
  assert.ok(rule, "adm palette exists");
  const ramp = Object.fromEntries([...rule[1].matchAll(/(--[\w-]+):(#[0-9a-f]{6})/gi)].map((match) => [match[1], match[2]]));
  for (const step of ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"]) assert.match(ramp[`--m${step}`] ?? "", /^#[0-9a-f]{6}$/i);
  const others = ["it", "pk"].map((name) => css.match(new RegExp(`\\[data-module="${name}"\\][^{]*\\{[^}]*--m700:(#[0-9a-f]{6})`))[1]);
  assert.ok(!others.includes(ramp["--m700"]), "different from IT blue and HR pink");
  for (const step of ["--m700", "--m800"]) assert.ok(ratio(hex("#ffffff"), hex(ramp[step])) >= 4.5, step);
});

test("home page accents: the count badges (white on the dark accent) and the section titles on their tinted bands read at 4.5:1 in both themes", () => {
  const accent = { mine: { c500: "#3b82f6", c700: "#1d4ed8", ink: "#1e3a8a", darkInk: "#bfdbfe" }, queue: { c500: "#f97316", c700: "#c2410c", ink: "#7c2d12", darkInk: "#fed7aa" } };
  assert.match(css, /\.home-mine \{ --home-500: #3b82f6; --home-700: #1d4ed8; --home-ink: #1e3a8a; \}/);
  assert.match(css, /\.home-queue \{ --home-500: #f97316; --home-700: #c2410c; --home-ink: #7c2d12; \}/);
  assert.match(css, /:root\[data-theme="dark"\] \.home-mine \{ --home-ink: #bfdbfe; \}/);
  assert.match(css, /:root\[data-theme="dark"\] \.home-queue \{ --home-ink: #fed7aa; \}/);
  const lightPaper = hex("#ffffff");
  const darkPaper = hex("#08111f");
  for (const [name, a] of Object.entries(accent)) {
    assert.ok(ratio(hex("#ffffff"), hex(a.c700)) >= 4.5, `${name} badge`);
    // พื้นหัวส่วน: สีเน้น 15% ผสมพื้นกระดาษ (ฝั่งที่เข้มที่สุดของไล่เฉด)
    assert.ok(ratio(hex(a.ink), mix(hex(a.c500), 0.15, lightPaper)) >= 4.5, `${name} title, light`);
    assert.ok(ratio(hex(a.darkInk), mix(hex(a.c500), 0.15, darkPaper)) >= 4.5, `${name} title, dark`);
  }
});

test("age chips: yellow from 2 days and red from 5 use the warning/danger ink on their soft backgrounds, readable in both themes", () => {
  assert.match(css, /\.queue-item-age\[data-age="warn"\] \{ color: var\(--warning-ink\); background: var\(--warning-soft\);/);
  assert.match(css, /\.queue-item-age\[data-age="late"\] \{ color: var\(--danger-ink\); background: var\(--danger-soft\);/);
  assert.match(css, /\.queue-item-task\.is-decide \{ color: var\(--warning-ink\); background: var\(--warning-soft\);/);
  const pairs = { light: [["#8a5206", "#fff3dc"], ["#a3352d", "#fff0ee"], ["#1257c0", "#e8f1ff"]], dark: [["#efb348", "#38290e"], ["#ff8276", "#3b1d21"], ["#8ab4ff", "#122c50"]] };
  for (const [theme, list] of Object.entries(pairs)) for (const [foreground, background] of list) assert.ok(ratio(hex(foreground), hex(background)) >= 4.5, `${theme} ${foreground} on ${background}`);
});

/* ---------- หน้าแรก: เปลี่ยนแค่หน้าตา ---------- */
test("the home page keeps its structure and data: same sections, order, links and buttons; the markup only gained data-module, data-age and the empty-state icons", () => {
  const dashboard = app.slice(app.indexOf("async function renderDashboard"), app.indexOf("function formatTimeOnly"));
  assert.match(dashboard, /<h1>งานของคุณวันนี้<\/h1><p>\$\{formatDate\(new Date\(\), false\)\}<\/p>/);
  assert.match(dashboard, /<a class="btn home-create\$\{items\.length \? "" : " is-wide"\}" href="#\/new">/);
  // งานที่กำลังติดตาม (เฉพาะผู้ดูแลงาน IT) แทรกระหว่างต้องจัดการกับใบของฉัน · ไม่มีส่วนติดตามก็เรียงเหมือนเดิม
  assert.match(dashboard, /items\.length \|\| trackSection \? `\$\{queueSection\}\$\{trackSection\}\$\{mineSection\}` : `\$\{mineSection\}\$\{queueSection\}`/, "the order rule: queue, tracking (only when there are rows), mine");
  assert.match(dashboard, /<h2 id="home-queue-title">ต้องจัดการ/);
  assert.match(dashboard, /<h2 id="home-mine-title">ใบของฉันที่ยังไม่จบ/);
  assert.match(dashboard, /<span>ไม่มีงานค้าง งานที่ส่งมาถึงคุณจะแสดงที่นี่<\/span>/);
  assert.match(dashboard, /<span>ไม่มีใบที่คุณแจ้งค้างอยู่<\/span>/);
  assert.match(dashboard, /<a class="home-mine-row" data-module="\$\{requestPalette\(row\.request_type\?\.code\)\}" href="#\/request\?id=/);
  assert.match(dashboard, /<a class="home-mine-row" data-module="ncr" href=/);
  const row = app.slice(app.indexOf("function homeQueueItemHtml"), app.indexOf("// แถวในรายการแสดงเลขที่ ประเภท ผู้แจ้ง"));
  assert.match(row, /const palette = escapeHtml\(item\.palette \?\? requestPalette\(type\?\.code\)\);/);
  assert.match(row, /<li class="queue-item is-task" data-module="\$\{palette\}"/);
  assert.match(row, /data-request-id="\$\{escapeHtml\(item\.id\)\}" data-module="\$\{palette\}"/);
  assert.match(row, /data-age="\$\{rules\.waitingTier\(waitedDays\)\}"/);
  assert.match(row, /const age = rules\.waitingLabel\(waitedDays\);/, "the text of the age is unchanged");
});

test("the changed page names are used everywhere the user sees them, while the internal keys and codes are unchanged", () => {
  const sections = read("modules/office-sections.js");
  assert.match(sections, /key: "it-support", label: "ไอทีซัพพอร์ต \(IT\)"/);
  assert.match(sections, /key: "hr", label: "ทรัพยากรบุคคล \(HR\)"[^}]*code: "HR"/);
  assert.match(sections, /key: "ad", label: "ธุรการ \(AD\)"[^}]*code: "AD"/);
  for (const file of ["module-it", "module-office", "itwo-pages", "itrp-pages", "itar-pages", "itas-pages", "itua-pages"]) {
    const source = read(`modules/${file}.js`).split("\n").filter((line) => !/^\s*(\/\/|\/\*)/.test(line)).join("\n");
    assert.doesNotMatch(source.replace(/\/\/.*$/gm, ""), /IT SUPPORT/, `${file} shows the new name`);
  }
  assert.match(read("modules/module-it.js"), /href: "#\/office\?module=it-support", label: "ไอทีซัพพอร์ต \(IT\)"/, "the URL key stays it-support");
});
