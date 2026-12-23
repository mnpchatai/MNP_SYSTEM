// เซิร์ฟเวอร์ localhost สำหรับลองโมดูลโหมดทดสอบของ Pilot Web (RubberFlow, BOM รายแผนก) โดยไม่ต้องล็อกอิน Supabase
//
//   npm run pilot:harness            → http://localhost:5181/harness/   (PORT=… เปลี่ยนพอร์ตได้)
//                                    → http://localhost:5181/pilot-shell.html   (หน้าหลักจริงของ app.js ด้วย Supabase จำลองใน scripts/pilot-harness-mock.mjs; ?empty=1 = ไม่มีงาน, ?sandbox=1 = admin ในโหมดทดสอบ เห็น RubberFlow/BOM; ?ncr=1&as=e5 = สถานการณ์ NCR อย่างเดียว เข้าระบบเป็นพนักงานจำลองคนนั้น)
//
// ฟังเฉพาะ loopback (127.0.0.1 และ ::1) เครื่องอื่นใน LAN ต่อไม่ได้ และเสิร์ฟเฉพาะไฟล์ชุดเดียวกับที่ scripts/build-pilot.mjs เผยแพร่
// (/styles.css, /modules/*.js …) ไฟล์อื่นของ repo (.git, package.json, .env*) ได้ 404 แล้วสร้างหน้า /harness/ ที่โหลดสไตล์ + สคริปต์โมดูลและไลบรารี vendor ทุกตัวตามลำดับใน
// index.html (ยกเว้น app.js) แล้วแทน app.js ด้วย stub ของ helper ที่โมดูลเรียก (state, app, shell, bindShell, renderNotFound,
// escapeHtml, showToast, friendlyError, confirmDialog, renderRoute, currentRoute) โดยถือว่าอยู่ในโหมดทดสอบเสมอ ข้อมูลของโมดูลอยู่ใน localStorage
// ของเบราว์เซอร์เหมือนของจริง ใช้เพื่อดู/ลองกดเท่านั้น ไม่ใช่ทางเข้าของผู้ใช้จริง และสคริปต์นี้ไม่ถูกเผยแพร่ (ดู scripts/build-pilot.mjs)
import http from "node:http";
import { readFile, readdir, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, extname, join, normalize, relative as relativePath, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { mockSupabaseScript } from "./pilot-harness-mock.mjs";
import { createStockBackend, STOCK_CLIENT_SCRIPT } from "./pilot-harness-stock.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.PORT) || 5181;
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".txt": "text/plain; charset=utf-8", ".mp3": "audio/mpeg", ".wav": "audio/wav",
};
// allowlist เดียวกับ scripts/build-pilot.mjs: ไฟล์ที่ราก + โฟลเดอร์ที่หน้าเว็บโหลดจริง
const STATIC_FILES = new Set(["index.html", "app.js", "styles.css", "favicon.ico", "manifest.webmanifest", "sw.js"]);
const STATIC_DIRS = new Set(["modules", "fonts", "vendor", "icons", "sounds"]);
// ต้นแบบหน้าตาใหม่ 3 แบบ (prototypes/redesign) เปิดได้เฉพาะ localhost ไม่ถูกเผยแพร่ (scripts/build-pilot.mjs ไม่มีโฟลเดอร์นี้)
const PROTOTYPE_PATH = "/prototypes/redesign/";
const PROTOTYPE_FILES = new Set(["index.html", "data.js", "proto.js"]);
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
// สต็อกสินค้า (#/stock): ฐานข้อมูลจริงใน PGlite เมื่อตั้ง STOCK_PGLITE_DIR (ดู pilot-harness-stock.mjs) · ไม่ตั้ง = null
const stockBackend = await createStockBackend({ root });

// ผลตั้งต้นของรายงานทดสอบ MDR (MNP LAB): MDR_SAMPLE_DIR=<โฟลเดอร์ที่มีโฟลเดอร์ของวัน เช่น MDRbbb> → อ่านทุกไฟล์ .ini ด้วยตัวอ่านเดียวกับหน้าเว็บ
// (modules/lab-mdr-model.js) แล้วส่งให้ Supabase จำลองเป็น globalThis.MNP_HARNESS_MDR_SEED · ไม่ตั้ง = เริ่มว่าง (ลองอัปโหลดเองได้)
// ไฟล์กราฟ F2 (`<ชื่อ>$<ID>.ini` ไม่มีหัวไฟล์) ได้วันที่จากชื่อโฟลเดอร์ใน path ที่ส่งให้ตัวอ่าน จึงส่ง path สัมพัทธ์ของแต่ละไฟล์ แล้วแนบกับผล F2 ที่ตรงกัน (MNP_HARNESS_MDR_CURVES)
// ไฟล์รายงานทดสอบ (xlsx แม้ชื่อ .xls) ในโฟลเดอร์เดียวกันอ่านด้วยตัวอ่านเดียวกับหน้าเว็บ แล้วตั้งล็อตให้ผลที่ตรงกัน (MNP_HARNESS_MDR_LOTS)
// ไฟล์จริงอยู่นอก repo เสมอ สคริปต์นี้อ่านอย่างเดียว
let mdrSeed = null;
async function mdrSeedScript() {
  const dir = process.env.MDR_SAMPLE_DIR;
  if (!dir) return "globalThis.MNP_HARNESS_MDR_SEED = [];\nglobalThis.MNP_HARNESS_MDR_CURVES = [];\nglobalThis.MNP_HARNESS_MDR_LOTS = [];\n";
  if (!mdrSeed) {
    const requireModule = createRequire(import.meta.url);
    const model = requireModule("../modules/lab-mdr-model.js");
    const files = [];
    const others = [];
    const walk = async (folder, depth) => {
      for (const entry of await readdir(folder, { withFileTypes: true })) {
        const full = join(folder, entry.name);
        if (entry.isDirectory() && depth < 2) await walk(full, depth + 1);
        else if (entry.isFile()) {
          const size = (await stat(full)).size;
          const name = relativePath(dir, full).split(sep).join("/");
          if (!/\.ini$/i.test(entry.name)) {
            // ไม่ดูนามสกุล: zip ที่ไม่เกิน 2 MB = รายงานทดสอบ (เหมือน lab-mdr-page.js)
            const bytes = size <= model.REPORT_MAX_BYTES ? await readFile(full) : null;
            const kind = bytes ? model.fileKind(bytes.subarray(0, 4)) : "other";
            others.push({ name, size, kind, buffer: kind === "zip" ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) : null });
            continue;
          }
          const modified = (await stat(full)).mtimeMs;
          files.push({ name, size, modified, text: size <= model.MAX_FILE_BYTES ? await readFile(full, "latin1") : null });
        }
      }
    };
    await walk(dir, 0);
    const { accepted, curves, skipped } = model.classifyFiles(files);
    const { reports, skipped: notReports } = await model.classifyReportFiles(others, requireModule("../modules/bom-xlsx.js"));
    const plan = model.planLots(reports);
    console.log(`Pilot harness: MDR seed ${accepted.length} tests, ${curves.length} F2 curve files and ${plan.items.length} lot rows from ${dir} (${skipped.length + notReports.length} files skipped)`);
    mdrSeed = `globalThis.MNP_HARNESS_MDR_SEED = ${JSON.stringify(accepted.map((item) => item.test))};\nglobalThis.MNP_HARNESS_MDR_CURVES = ${JSON.stringify(curves.map(model.curvePayload))};\nglobalThis.MNP_HARNESS_MDR_LOTS = ${JSON.stringify(plan.items.map(model.lotPayload))};\n`;
  }
  return mdrSeed;
}

function servable(relative) {
  const parts = relative.split(sep);
  if (parts.includes("..")) return false;
  return parts.length === 1 ? STATIC_FILES.has(parts[0]) : STATIC_DIRS.has(parts[0]) && parts.at(-1) !== "";
}

async function moduleScripts() {
  const html = await readFile(join(root, "index.html"), "utf8");
  return [...html.matchAll(/<script defer src="\.\/((?:modules|vendor)\/[^"?]+)(?:\?v=[^"]*)?"><\/script>/g)].map((match) => match[1]);
}

async function harnessPage() {
  // Supabase จำลองต้องโหลดก่อนโมดูล: module-bom.js ดูว่ามี window.supabase หรือไม่เพื่อเลือกเก็บข้อมูลหลักในฐานข้อมูล (จำลอง) แทน localStorage
  const scripts = ["harness-mdr-seed.js", "harness-mock-sandbox.js", ...(await moduleScripts())].map((path) => `  <script defer src="/${path}"></script>`).join("\n");
  return `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Pilot harness</title>
  <link rel="stylesheet" href="/styles.css" />
  <style>
    body { margin: 0; }
    .h-shell { display: grid; grid-template-columns: 240px minmax(0, 1fr); min-height: 100vh; }
    .h-side { padding: 12px; background: #0b1f3a; color: #fff; }
    .h-side a { color: #fff; }
    .h-side > div { margin-top: 10px; }
    /* margin: 0 = ยืดเต็มช่องของกริดเหมือน .main ของ app.js (margin auto ของ .content ใน styles.css ทำให้กว้างตามเนื้อหาจนล้นจอมือถือ) */
    .content { margin: 0; padding: 16px; min-width: 0; }
    .h-toast { position: fixed; right: 12px; bottom: 12px; padding: 10px 14px; background: #222; color: #fff; border-radius: 8px; max-width: 420px; z-index: 99; }
    .h-toast.error { background: #b3261e; }
    .h-note { font-size: 12px; opacity: .75; }
    @media (max-width: 760px) { .h-shell { grid-template-columns: minmax(0, 1fr); } .h-side { display: none; } }
  </style>
  <script>
    // stub ของ app.js: โมดูลอ้างเป็น global และ root.escapeHtml จึงต้องเป็น property ของ window
    window.MNP_REQUEST_MODULES = {};
    // บัญชีทดสอบ (persona) แบบ admin: BOM เทียบกับตำแหน่ง/แผนกนี้เพื่อให้เขียนข้อมูลหลักได้ (เหมือน persona ของ /pilot-shell.html?sandbox=1)
    // state.sandbox = admin ตัวจริงอยู่ในโหมดทดสอบ (ปุ่ม "ล้างข้อมูล BOM ทดสอบ" ของ BOM เห็นเฉพาะกรณีนี้) · persona เลือกได้ที่แถบข้าง "ทำหน้าที่เป็น" (โหลดจาก app_sandbox_status ของ Supabase จำลอง)
    // labAccess: เปิด MNP LAB (#/lab) ได้ เหมือนบัญชี admin ที่ app_lab_access ตอบ true
    const state = { employee: { isSandbox: true, labAccess: true, id: "persona-1", employee_no: "E001", first_name: "ปกรณ์", last_name: "ศรีวัฒนา", display_name: "harness", role: { code: "admin" }, department: { code: "MT" } }, sandbox: { active: true } };
    // ?as=qa-manager | ?as=rb-staff (ใส่ก่อน #): ผู้ดู MNP LAB แบบดูอย่างเดียวตามกติกา private.is_lab_rule_viewer (20270219010000)
    // labWrite false = app_lab_can_write ตอบ false หน้าเว็บจึงซ่อนปุ่มอัปโหลด / รับทราบ / ตั้งช่วงอ้างอิง (Supabase จำลองไม่ตรวจสิทธิ์เขียนเอง)
    const labViewers = {
      "qa-manager": { first_name: "ผู้จัดการ", last_name: "QA (จำลอง)", role: { code: "department_manager" }, department: { code: "QA" }, labAccess: true, labWrite: false },
      "rb-staff": { first_name: "พนักงาน", last_name: "RB (จำลอง)", role: { code: "staff" }, department: { code: "RB" }, labAccess: true, labWrite: false },
    };
    const labViewer = labViewers[new URLSearchParams(location.search).get("as")] || null;
    if (labViewer) Object.assign(state.employee, labViewer);
    // sb ของ app.js: RPC ข้อมูลหลัก BOM ไปที่ Supabase จำลองตัวเดียวกับ /pilot-shell.html (สคริปต์ /harness-mock-sandbox.js) ข้อมูลเก็บใน localStorage ของพอร์ตนี้
    // from = อ่านตาราง (เช่น company_holidays ของ working-time.js · แผนผลิตส่งสถานะแจ้งเตือนหลังโหลดวันหยุดแล้วเท่านั้น)
    const sb = { rpc: (name, args) => window.supabase.createClient().rpc(name, args), from: (table) => window.supabase.createClient().from(table) };
${stockBackend ? STOCK_CLIENT_SCRIPT : ""}
    let personas = [];
    async function loadPersonas() {
      const { data } = await sb.rpc("app_sandbox_status");
      if (!data || !data.persona) return;
      personas = data.personas || [];
      state.employee = { ...data.persona, isSandbox: true, labAccess: true, ...(labViewer || {}) };
    }
    let app = null;
    const escapeHtml = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
    const showToast = (message, kind = "ok") => {
      const node = document.createElement("div");
      node.className = "h-toast" + (kind === "error" ? " error" : "");
      node.textContent = message;
      document.body.appendChild(node);
      setTimeout(() => node.remove(), 3500);
    };
    const friendlyError = (error) => String(error && error.message ? error.message : error);
    const currentRoute = () => {
      const raw = location.hash.replace(/^#\\/?/, "");
      const [path, query = ""] = raw.split("?");
      return { path, params: new URLSearchParams(query) };
    };
    // เมนูเหมือน requestModuleNavLinks ของ app.js: ซ่อนตาม navAllowed ของบัญชีที่ทำหน้าที่อยู่ และเรียงรายการของกลุ่ม "โรงงาน" ตามผังงาน (MNP_FACTORY.orderNavItems)
    const navItems = () => window.MNP_FACTORY.orderNavItems(Object.values(window.MNP_REQUEST_MODULES).filter((entry) => { try { return !entry.navAllowed || entry.navAllowed(state.employee); } catch { return false; } }).flatMap((entry) => entry.nav || []));
    const shell = (content, path, title) => {
      document.title = title;
      let group = null;
      const nav = navItems().map((item) => {
        const heading = item.group && item.group !== group ? "<div class=\\"h-note\\">" + escapeHtml(item.group) + "</div>" : "";
        group = item.group || null;
        return heading + "<div><a href=\\"#/" + item.path + "\\">" + escapeHtml(item.label) + "</a>" + ((item.subnav && item.subnav(path)) || "") + "</div>";
      }).join("");
      const picker = personas.length ? "<div><label class=\\"h-note\\" for=\\"h-persona\\">ทำหน้าที่เป็น</label><select id=\\"h-persona\\" style=\\"width:100%\\">" + personas.map((persona) => "<option value=\\"" + escapeHtml(persona.id) + "\\"" + (persona.id === state.employee.id ? " selected" : "") + ">" + escapeHtml((persona.job_title || persona.first_name) + " · " + ((persona.department && persona.department.code) || "")) + "</option>").join("") + "</select></div>" : "";
      return "<div class=\\"h-shell\\"><aside class=\\"h-side\\"><strong>Pilot harness</strong><div class=\\"h-note\\">โหมดทดสอบจำลอง ไม่มี Supabase</div>" + (labViewer ? "<div class=\\"h-note\\">ดู MNP LAB ในนาม " + escapeHtml(state.employee.first_name + " " + state.employee.last_name) + " · ดูอย่างเดียว</div>" : picker) + nav + "</aside><main class=\\"content\\">" + content + "</main></div>";
    };
    const bindShell = () => {};
    const loadingShell = () => {};
    const renderNotFound = () => { app.innerHTML = "<p>not found</p>"; };
    async function renderRoute() {
      const { path, params } = currentRoute();
      const entry = Object.values(window.MNP_REQUEST_MODULES).find((item) => item.pages && typeof item.pages[path] === "function");
      if (!entry) {
        const links = navItems().map((item) => "<a href=\\"#/" + item.path + "\\">" + escapeHtml(item.label) + "</a>").join(" · ");
        app.innerHTML = shell("<p>เลือกโมดูล: " + links + "</p>", "", "Pilot harness");
        return;
      }
      await entry.pages[path](params);
      bindPersonaPicker();
    }
    // เลือกบัญชีทดสอบ: บอก Supabase จำลอง (app_sandbox_enter) แล้ววาดหน้าใหม่ด้วยบัญชีนั้น · ข้อมูล BOM เป็นของฐานข้อมูลจำลองเดียวกัน จึงเห็นข้อมูลชุดเดิมแต่ปุ่มตามสิทธิ์ของบัญชี
    function bindPersonaPicker() {
      const picker = document.getElementById("h-persona");
      if (!picker || picker.dataset.bound) return;
      picker.dataset.bound = "1";
      picker.addEventListener("change", async () => {
        picker.disabled = true;
        await sb.rpc("app_sandbox_enter", { p_persona_id: picker.value });
        await loadPersonas();
        renderRoute();
      });
    }
    // กฎกลางของ popup (สำเนาจาก app.js): ปิดเมื่อแตะ/ย้าย focus ออกนอกกรอบของ popup ไม่ใช้ blur
    function closePopup(popup) {
      popup.hidden = true;
      const owner = popup.parentElement.querySelector("[aria-expanded]");
      if (owner) { owner.setAttribute("aria-expanded", "false"); owner.removeAttribute("aria-activedescendant"); }
      popup.dispatchEvent(new CustomEvent("popup-close"));
    }
    const closePopupsOutside = (event) => document.querySelectorAll("[data-popup]:not([hidden])").forEach((popup) => { if (!popup.parentElement.contains(event.target)) closePopup(popup); });
    document.addEventListener("pointerdown", closePopupsOutside);
    document.addEventListener("focusin", closePopupsOutside);
    // กล่องยืนยัน (ย่อจาก confirmDialog ของ app.js): markup/class เดียวกัน ยืนยัน = true · ยกเลิก/Esc/เปลี่ยนหน้า = false
    function confirmDialog({ title, message = "", confirmLabel, danger = false }) {
      return new Promise((resolve) => {
        const dialog = document.createElement("dialog");
        dialog.className = "confirm-dialog";
        dialog.innerHTML = "<form method=\\"dialog\\"><h2></h2>" + (message ? "<p></p>" : "") + "<div class=\\"confirm-dialog-actions\\"><button class=\\"btn secondary\\" value=\\"cancel\\">ยกเลิก</button><button class=\\"btn" + (danger ? " danger-solid" : "") + "\\" value=\\"confirm\\"></button></div></form>";
        dialog.querySelector("h2").textContent = title;
        if (message) dialog.querySelector("p").textContent = message;
        dialog.querySelector("[value=confirm]").textContent = confirmLabel;
        let settled = false;
        const finish = (confirmed) => {
          if (settled) return;
          settled = true;
          window.removeEventListener("hashchange", cancelOnLeave);
          if (dialog.open) dialog.close();
          dialog.remove();
          resolve(confirmed);
        };
        const cancelOnLeave = () => finish(false);
        window.addEventListener("hashchange", cancelOnLeave, { once: true });
        dialog.querySelector("form").addEventListener("submit", (event) => { event.preventDefault(); finish(Boolean(event.submitter && event.submitter.value === "confirm")); });
        dialog.addEventListener("cancel", (event) => { event.preventDefault(); finish(false); });
        document.body.appendChild(dialog);
        dialog.showModal();
        dialog.querySelector("[value=cancel]").focus();
      });
    }
    Object.assign(window, { escapeHtml, showToast, friendlyError, currentRoute, shell, bindShell, loadingShell, renderNotFound, renderRoute, closePopup, confirmDialog });
    window.addEventListener("DOMContentLoaded", async () => {
      app = document.getElementById("app");
      window.addEventListener("hashchange", renderRoute);
      await loadPersonas();
      renderRoute();
    });
  </script>
${scripts}
</head>
<body><div id="app"></div></body>
</html>
`;
}

async function shellPage() {
  const html = await readFile(join(root, "index.html"), "utf8");
  const cdn = /<script defer src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase[^"]*"><\/script>/;
  if (!cdn.test(html)) throw new Error("supabase script tag not found in index.html");
  // CSP ของ index.html ห้าม inline script จึงโหลด mock เป็นไฟล์จาก origin เดียวกัน (defer ตามลำดับ ก่อนโมดูลและ app.js)
  return html.replace(cdn, '<script defer src="/harness-mock-supabase.js"></script>');
}

async function handle(request, response) {
  try {
    // Host ต้องเป็น loopback ด้วย กันหน้าเว็บภายนอกที่ใช้ DNS rebinding ชี้ชื่อของตัวเองมาที่ 127.0.0.1
    let host = "";
    try { host = new URL(`http://${request.headers.host ?? ""}`).hostname; } catch { host = ""; }
    if (!LOOPBACK_HOSTS.has(host)) { response.writeHead(403); response.end("forbidden"); return; }
    const url = new URL(request.url, `http://localhost:${port}`);
    if (url.pathname === "/" || url.pathname === "/harness" || url.pathname === "/harness/") {
      response.writeHead(200, { "content-type": TYPES[".html"], "cache-control": "no-store" });
      response.end(await harnessPage());
      return;
    }
    if (stockBackend && await stockBackend.handle(request, response, url)) return;
    if (url.pathname === "/harness-mdr-seed.js") {
      response.writeHead(200, { "content-type": TYPES[".js"], "cache-control": "no-store" });
      response.end(await mdrSeedScript());
      return;
    }
    if (url.pathname === "/harness-mock-supabase.js") {
      response.writeHead(200, { "content-type": TYPES[".js"], "cache-control": "no-store" });
      response.end(mockSupabaseScript());
      return;
    }
    // หน้า /harness/ ไม่มี ?sandbox=1 ใน URL จึงได้ Supabase จำลองที่เปิดโหมดทดสอบไว้เลย
    if (url.pathname === "/harness-mock-sandbox.js") {
      response.writeHead(200, { "content-type": TYPES[".js"], "cache-control": "no-store" });
      response.end(mockSupabaseScript({ sandbox: true }));
      return;
    }
    if (url.pathname === "/pilot-shell.html") {
      response.writeHead(200, { "content-type": TYPES[".html"], "cache-control": "no-store" });
      response.end(await shellPage());
      return;
    }
    if (url.pathname.startsWith(PROTOTYPE_PATH)) {
      const file = url.pathname.slice(PROTOTYPE_PATH.length) || "index.html";
      if (!PROTOTYPE_FILES.has(file)) { response.writeHead(404); response.end("not found"); return; }
      const page = await readFile(join(root, "prototypes", "redesign", file));
      response.writeHead(200, { "content-type": TYPES[extname(file)], "cache-control": "no-store" });
      response.end(page);
      return;
    }
    const relative = normalize(decodeURIComponent(url.pathname)).replace(/^[\\/]+/, "");
    if (!servable(relative)) { response.writeHead(404); response.end("not found"); return; }
    const data = await readFile(join(root, relative));
    response.writeHead(200, { "content-type": TYPES[extname(relative)] ?? "application/octet-stream", "cache-control": "no-store" });
    response.end(data);
  } catch (error) {
    response.writeHead(error?.code === "ENOENT" ? 404 : 500);
    response.end(error?.code === "ENOENT" ? "not found" : "error");
  }
}

// สองเซิร์ฟเวอร์ใช้ handler เดียวกัน: localhost อาจถูก resolve เป็น ::1 (เช่น browser pane ของ Claude desktop) หรือ 127.0.0.1
// เครื่องที่ปิด IPv6 จะฟังได้แค่ 127.0.0.1 ซึ่งยังใช้ได้ ข้อผิดพลาดอื่น (เช่น EADDRINUSE) ทำให้จบด้วย exit code 1
const IPV6_UNAVAILABLE = new Set(["EADDRNOTAVAIL", "EAFNOSUPPORT", "EINVAL"]);
for (const address of ["127.0.0.1", "::1"]) {
  http.createServer(handle)
    .on("error", (error) => {
      if (address === "::1" && IPV6_UNAVAILABLE.has(error.code)) {
        console.warn(`Pilot harness: IPv6 loopback unavailable (${error.code}), listening on 127.0.0.1 only`);
        return;
      }
      console.error(`Pilot harness: listen on ${address}:${port} failed (${error.code ?? error.message})`);
      process.exit(1);
    })
    .listen(port, address, () => {
      if (address === "127.0.0.1") console.log(`Pilot harness: http://localhost:${port}/harness/  (ฝ่ายวางแผน: #/pp · ฝ่ายขาย: #/sa · RubberFlow: #/rubberflow) · shell: /pilot-shell.html`);
    });
}
