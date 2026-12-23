// แบบจำลองหน้าตาใหม่ของ Pilot Web (ใช้ตัดสินใจเลือกแบบ ไม่ใช่ของที่เผยแพร่)
//
//   node prototypes/redesign/serve.mjs                  → http://localhost:5190/   (PORT=… เปลี่ยนพอร์ตได้)
//   node prototypes/redesign/serve.mjs --export <dir>   → เขียนชุดไฟล์ที่เปิดเองได้ (มีตัวเปิดของ Windows) ลงโฟลเดอร์ว่าง
//
// หน้าแอปในกรอบคือ index.html + app.js + modules/ ตัวจริงกับ Supabase จำลอง (scripts/pilot-harness-mock.mjs)
// แบบ 1–3 เป็นไฟล์ redesign.css + redesign.js ที่ครอบทับเท่านั้น ไม่แก้ไฟล์ของ Pilot Web เลย
import http from "node:http";
import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHandler } from "./static-server.mjs";
import { mockSupabaseScript } from "../../scripts/pilot-harness-mock.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const OWN = ["redesign.css", "redesign.js", "viewer.css", "viewer.js"];
const APP_FILES = ["app.js", "styles.css", "favicon.ico"];
const APP_DIRS = ["modules", "fonts", "vendor", "icons"];

// index.html ตัวจริง: เปลี่ยนไลบรารี Supabase เป็นตัวจำลอง ใส่ไฟล์ของแบบจำลอง และตัด CSP/manifest ออกเพื่อให้เปิดจากไฟล์ในเครื่อง (file://) ได้
async function appPage() {
  let html = await readFile(join(root, "index.html"), "utf8");
  const swap = (pattern, value) => {
    if (!pattern.test(html)) throw new Error(`index.html changed: ${pattern} not found`);
    html = html.replace(pattern, value);
  };
  swap(/<script defer src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase[^"]*"><\/script>/, '<script defer src="./mock-supabase.js"></script>');
  swap(/<meta\s+http-equiv="Content-Security-Policy"[\s\S]*?\/>/, "");
  swap(/<link rel="manifest"[^>]*>/, "");
  swap(/<\/head>/, '<link rel="stylesheet" href="./redesign.css" /><script src="./redesign.js"></script></head>');
  return html;
}

const generated = {
  "index.html": () => readFile(join(here, "viewer.html"), "utf8"),
  "app.html": appPage,
  "mock-supabase.js": async () => mockSupabaseScript(),
};

async function exportTo(dir) {
  await mkdir(dir, { recursive: true });
  if ((await readdir(dir)).length) throw new Error(`${dir} is not empty`);
  const site = join(dir, "site");
  await mkdir(site);
  for (const [name, make] of Object.entries(generated)) await writeFile(join(site, name), await make());
  for (const name of OWN) await cp(join(here, name), join(site, name));
  for (const name of APP_FILES) await cp(join(root, name), join(site, name));
  for (const name of APP_DIRS) await cp(join(root, name), join(site, name), { recursive: true, filter: (path) => !path.endsWith(".d.ts") });
  await cp(join(here, "static-server.mjs"), join(dir, "static-server.mjs"));
  await cp(join(here, "start.bat"), join(dir, "start.bat"));
  await cp(join(here, "README.txt"), join(dir, "README.txt"));
  console.log(`Redesign demo written to ${dir}`);
}

const exportAt = process.argv.indexOf("--export");
if (exportAt > 0) {
  if (!process.argv[exportAt + 1]) throw new Error("--export needs a folder");
  await exportTo(resolve(process.argv[exportAt + 1]));
} else {
  const port = Number(process.env.PORT) || 5190;
  const locate = (name) => {
    const [top] = name.split("/");
    if (OWN.includes(name)) return join(here, name);
    if (APP_FILES.includes(name) || APP_DIRS.includes(top)) return join(root, name);
    return null;
  };
  http.createServer(createHandler({ locate, generated })).listen(port, "127.0.0.1", () => console.log(`Redesign demo: http://localhost:${port}/`));
}
