// เซิร์ฟเวอร์ไฟล์ขนาดเล็กของแบบจำลอง ฟังเฉพาะเครื่องนี้ (127.0.0.1) ใช้ได้ทั้งจาก serve.mjs และจากชุดไฟล์ที่ส่งออก (start.bat)
import http from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2", ".wasm": "application/wasm",
};
const LOOPBACK = new Set(["localhost", "127.0.0.1"]);

// locate(name) คืน path ของไฟล์ที่อนุญาต หรือ null · generated = ไฟล์ที่สร้างตอนขอ
export function createHandler({ locate, generated = {} }) {
  return async (request, response) => {
    const send = (status, type, body) => { response.writeHead(status, { "content-type": type, "cache-control": "no-store" }); response.end(body); };
    try {
      const host = new URL(`http://${request.headers.host ?? ""}`).hostname;
      if (!LOOPBACK.has(host)) return send(403, "text/plain", "forbidden");
      const name = decodeURIComponent(new URL(request.url, "http://localhost").pathname).replace(/^\/+/, "") || "index.html";
      if (name.includes("\\") || name.split("/").some((part) => part.startsWith("."))) return send(404, "text/plain", "not found");
      const type = TYPES[extname(name)] ?? "application/octet-stream";
      if (Object.hasOwn(generated, name)) return send(200, type, await generated[name]());
      const file = locate(name);
      return file ? send(200, type, await readFile(file)) : send(404, "text/plain", "not found");
    } catch (error) {
      if (error?.code !== "ENOENT") console.error(error);
      return send(error?.code === "ENOENT" ? 404 : 500, "text/plain", "error");
    }
  };
}

// เรียกตรง (node static-server.mjs) = เสิร์ฟโฟลเดอร์ site/ ข้างไฟล์นี้
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const site = join(dirname(fileURLToPath(import.meta.url)), "site");
  const port = Number(process.env.PORT) || 5190;
  http.createServer(createHandler({ locate: (name) => join(site, name) }))
    .on("error", (error) => { console.error(error.code === "EADDRINUSE" ? `Port ${port} is already in use. Open http://localhost:${port}/ or close the other window.` : error.message); process.exitCode = 1; })
    .listen(port, "127.0.0.1", () => console.log(`Redesign demo: http://localhost:${port}/  (close this window to stop)`));
}
