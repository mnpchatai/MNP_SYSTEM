// ส่วนในกรอบ: ตั้งแบบที่เลือก (<html data-rd="0|1|2|3">) และเติมส่วนที่ CSS ทำเองไม่ได้ โดยอ่านจากหน้าที่ app.js วาดแล้วเท่านั้น
//   ทุกแบบ : จานสีของโมดูลที่เปิดอยู่ → --rd-50 … --rd-950 บน <html> (เปลือกของหน้าใช้สีนี้)
//   แบบ 2  : ช่องลงชื่อของสายอนุมัติ อ่านจากประวัติเอกสารของใบนั้น
//   แบบ 3  : หัวช่องของกระดานงาน จัดใบตามป้ายด่วนและอายุงาน (data-age) ที่ app.js คำนวณไว้
(() => {
  const html = document.documentElement;
  const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
  const HOME = ["#eef4ff", "#dbe8ff", "#bcd3ff", "#8db4ff", "#558bf7", "#2f6fe8", "#1a5bd6", "#1550bd", "#143f94", "#132f6b", "#0b1d45"];
  let look = new URLSearchParams(location.search).get("rd") || "0";
  let queued = false;

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  };

  function paintModule() {
    const page = document.querySelector("#main-content :is(.request-module-header, .rf-page, .nd, .office-page)[data-module], #main-content > [data-module], #main-content form [data-module]");
    const styles = page && getComputedStyle(page);
    const key = page?.dataset.module ?? "home";
    if (html.dataset.rdModule !== key) html.dataset.rdModule = key;
    SHADES.forEach((shade, index) => {
      const value = styles?.getPropertyValue(`--m${shade}`).trim() || HOME[index];
      if (html.style.getPropertyValue(`--rd-${shade}`) !== value) html.style.setProperty(`--rd-${shade}`, value);
    });
  }

  // แบบ 1: แถบสีด้านบนสูงเท่าหัวหน้าจริง (ชื่อเรื่องยาวหลายบรรทัด ปุ่มขึ้นบรรทัดใหม่) ตัวหนังสือสีขาวจึงไม่หลุดออกนอกแถบ
  function fitBand() {
    const main = document.getElementById("main-content");
    const shell = document.querySelector(".app-shell");
    if (look !== "1" || !main || !shell) return;
    const parts = [...main.querySelectorAll(".page-heading, .rf-pagehead, .request-detail-head, .view-tabs")].filter((node) => node.offsetParent);
    const top = shell.getBoundingClientRect().top;
    const bottom = Math.max(96, ...parts.slice(0, 3).map((node) => node.getBoundingClientRect().bottom - top));
    // หน้าที่มีแท็บ: แถบจบใต้แท็บพอดี หน้าอื่นให้แผ่นขาวแผ่นแรกซ้อนขึ้นมาบนแถบ
    const height = `${Math.round(bottom + (main.querySelector(".view-tabs, .nd, .rf-page") ? 10 : 34))}px`;
    if (html.style.getPropertyValue("--rd-band") !== height) html.style.setProperty("--rd-band", height);
  }

  // ประวัติของใบ → ช่องลงชื่อ: ผู้แจ้ง · ขั้นที่ลงชื่อแล้ว · ขั้นที่รออยู่
  function signatures() {
    const boxes = [];
    document.querySelectorAll(".detail-history .timeline-item").forEach((item) => {
      const detail = item.querySelector(".timeline-item-detail")?.textContent.trim() ?? "";
      const when = item.querySelector("time")?.textContent.trim() ?? "";
      const created = detail.match(/^(?:สร้าง|ยื่น|ส่ง)\S*\s+โดย\s+(.+)$/);
      const signed = detail.match(/^(.+?)\s+(อนุมัติ|รับทราบ)ขั้น\s*(.+?)\s*แล้ว/);
      if (created && !boxes.length) boxes.push({ role: "ผู้แจ้ง", name: created[1], when });
      if (signed) boxes.push({ role: signed[3], name: signed[1], when });
    });
    const waiting = document.querySelector(".request-detail-head .badge.pending_approval .badge-step")?.textContent.replace(/[()]/g, "").trim();
    if (waiting) boxes.push({ role: waiting });
    return boxes;
  }

  function drawSignatures() {
    const head = document.querySelector(".request-detail-head.request-module-header");
    const old = document.querySelector(".rd-sign");
    const boxes = look === "2" && head ? signatures() : [];
    const key = JSON.stringify(boxes);
    if (old && old.dataset.key === key && old.previousElementSibling === head) return;
    old?.remove();
    if (boxes.length < 2) return;
    const strip = el("ol", "rd-sign");
    strip.dataset.key = key;
    strip.setAttribute("aria-label", "ช่องลงชื่อ");
    boxes.forEach(({ role, name, when }) => {
      const box = el("li", name ? "rd-sign-box" : "rd-sign-box is-open");
      box.append(el("span", "rd-sign-name", name || "รอลงชื่อ"), el("span", "rd-sign-role", role));
      if (when) box.append(el("time", "rd-sign-when", when));
      strip.append(box);
    });
    head.after(strip);
  }

  const LANES = [["late", "ด่วน / ค้างนาน"], ["warn", "เริ่มค้าง"], ["new", "เพิ่งเข้ามา"]];
  function drawBoard() {
    const list = document.querySelector(".home-queue .queue-list");
    if (!list) return;
    if (look !== "3") {
      list.querySelectorAll(".rd-lane").forEach((node) => node.remove());
      return;
    }
    const count = { late: 0, warn: 0, new: 0 };
    list.querySelectorAll(":scope > .queue-item").forEach((item) => {
      const age = item.querySelector(".queue-item-age")?.dataset.age;
      const lane = item.querySelector(".urgent-flag") || age === "late" ? "late" : age === "warn" ? "warn" : "new";
      if (item.dataset.rdLane !== lane) item.dataset.rdLane = lane;
      if (!item.hidden) count[lane] += 1;
      const row = String(count[lane] + 1);
      if (item.style.getPropertyValue("--rd-row") !== row) item.style.setProperty("--rd-row", row);
    });
    LANES.forEach(([lane, label]) => {
      let head = list.querySelector(`.rd-lane[data-lane="${lane}"]`);
      if (!head) {
        head = el("li", "rd-lane");
        head.dataset.lane = lane;
        head.append(el("span", "", label), el("b", ""));
        list.append(head);
      }
      const number = head.querySelector("b");
      if (number.textContent !== String(count[lane])) number.textContent = String(count[lane]);
      if (head.classList.contains("is-empty") !== !count[lane]) head.classList.toggle("is-empty", !count[lane]);
    });
  }

  function apply() {
    queued = false;
    if (html.dataset.rd !== look) html.dataset.rd = look;
    // แบบใหม่ยังออกแบบเฉพาะธีมสว่าง
    if (look !== "0" && html.dataset.theme === "dark") html.dataset.theme = "light";
    paintModule();
    drawSignatures();
    drawBoard();
    fitBand();
  }
  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(apply); } };

  html.dataset.rd = look;
  document.addEventListener("DOMContentLoaded", () => {
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "data-age"] });
    new MutationObserver(schedule).observe(html, { attributes: true, attributeFilter: ["data-theme"] });
    // ขนาดหน้าเปลี่ยนโดย DOM ไม่เปลี่ยน (ฟอนต์มา หมุนจอ)
    new ResizeObserver(schedule).observe(document.body);
    schedule();
  });

  // คุยกับแถบเลือกแบบ (หน้านอกกรอบ): file:// เข้าถึงกันตรง ๆ ไม่ได้ จึงใช้ postMessage
  window.addEventListener("message", (event) => {
    if (event.source !== window.parent || !event.data || event.data.kind !== "rd") return;
    if (/^[0-3]$/.test(event.data.look)) look = event.data.look;
    if (typeof event.data.hash === "string" && event.data.hash.startsWith("#/") && event.data.hash !== location.hash) location.hash = event.data.hash;
    schedule();
  });
  const report = () => { if (window.parent !== window) window.parent.postMessage({ kind: "rd-at", hash: location.hash }, "*"); };
  window.addEventListener("hashchange", report);
  window.addEventListener("load", report);
})();
