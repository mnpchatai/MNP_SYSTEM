// แถบเลือกแบบ: สลับแบบโดยไม่โหลดหน้าใหม่ (งานที่กดค้างไว้ยังอยู่) เลือกหน้าจอ ดูจอมือถือ และเทียบกับหน้าปัจจุบัน
const ABOUT = {
  0: "หน้าตาที่ใช้อยู่ตอนนี้ ไว้เทียบ",
  1: "ทั้งหน้าเป็นสีของโมดูลที่เปิด รู้ทันทีว่าอยู่ที่ไหน · ข้อแลก: สีเปลี่ยนทั้งจอเมื่อข้ามโมดูล",
  2: "เหมือนฟอร์มกระดาษ มีช่องลงชื่อบอกใครอนุมัติเมื่อไหร่ · ข้อแลก: เส้นเยอะ ดูทางการ",
  3: "แยกงานตามความเร่ง เมนูแคบ พื้นที่งานกว้าง · ข้อแลก: ต่างจากเดิมมากสุด ต้องปรับตัว",
};
const SCREENS = [
  ["#/dashboard", "หน้าหลัก: งานของคุณ"],
  ["#/request?id=req-mt-0412", "ใบแจ้งซ่อม รออนุมัติ"],
  ["#/requests?type=all", "เลือกประเภทคำร้อง"],
  ["#/requests?type=t-mt", "รายการใบแจ้งซ่อม MT"],
  ["#/requests?mode=create&createType=t-mt", "ฟอร์มแจ้งซ่อม MT"],
  ["#/ncr", "ทะเบียน NCR"],
  ["#/mt-dashboard", "แดชบอร์ด MT"],
  ["#/gr", "โรงงาน: แปรรูปยาง (GR)", "sandbox"],
  ["#/rubberflow", "โรงงาน: RubberFlow (RB)", "sandbox"],
  ["#/st", "โรงงาน: คลังวัตถุดิบ (ST)", "sandbox"],
];
const $ = (id) => document.getElementById(id);
const frames = { old: $("old").querySelector("iframe"), new: $("new").querySelector("iframe") };
const start = new URLSearchParams(location.search);
let look = /^[0-3]$/.test(start.get("look") ?? "") ? start.get("look") : "1";
let screen = SCREENS[0];
let phone = start.has("phone");
let compare = start.has("compare");

for (const [index, [, label]] of SCREENS.entries()) $("screen").add(new Option(label, index));

const srcOf = (which) => `./app.html?rd=${which}${screen[2] ? "&sandbox=1&flowscale=80" : ""}${screen[0]}`;
const modeOf = (frame) => frame.dataset.mode ?? "";
function open(frame, which) {
  const mode = screen[2] ?? "live";
  if (modeOf(frame) === mode) return frame.contentWindow.postMessage({ kind: "rd", look: which, hash: screen[0] }, "*");
  frame.dataset.mode = mode;
  // เปลี่ยนเฉพาะ #… ไม่โหลดหน้าใหม่ แต่ที่นี่ query เปลี่ยนด้วยเสมอ (โหมดทดสอบ) จึงโหลดใหม่
  frame.src = srcOf(which);
}
const paint = (frame, which) => { if (modeOf(frame)) frame.contentWindow.postMessage({ kind: "rd", look: which }, "*"); };

// เทียบข้างกัน: กรอบละครึ่งจอแคบเกินหน้าจอคอม จึงย่อหน้ากว้าง 1280 ลงให้พอดี
function fit() {
  for (const frame of Object.values(frames)) {
    const box = frame.parentElement;
    const scale = !phone && compare && box.clientWidth ? Math.min(1, box.clientWidth / 1280) : 1;
    frame.style.width = `${100 / scale}%`;
    frame.style.height = `${100 / scale}%`;
    frame.style.transform = scale < 1 ? `scale(${scale})` : "";
  }
}
function layout() {
  document.body.classList.toggle("is-phone", phone);
  $("phone").setAttribute("aria-pressed", phone);
  $("compare").setAttribute("aria-pressed", compare);
  $("old").hidden = !compare;
  $("new-name").hidden = !compare;
  $("new-name").textContent = document.querySelector(`[name=look][value="${look}"]`).nextElementSibling.textContent;
  $("about").textContent = ABOUT[look];
  if (compare) open(frames.old, "0");
  fit();
}
document.querySelectorAll("[name=look]").forEach((radio) => {
  radio.checked = radio.value === look;
  radio.addEventListener("change", () => { look = radio.value; paint(frames.new, look); layout(); });
});
$("screen").addEventListener("change", (event) => { screen = SCREENS[event.target.value]; open(frames.new, look); layout(); });
$("phone").addEventListener("click", () => { phone = !phone; layout(); });
$("compare").addEventListener("click", () => { compare = !compare; layout(); });
window.addEventListener("resize", fit);
// กดลิงก์ในหน้า → รายการหน้าจอด้านบนตามไปด้วย และกรอบ "ปัจจุบัน" เปิดหน้าเดียวกัน
window.addEventListener("message", (event) => {
  if (event.source !== frames.new.contentWindow || event.data?.kind !== "rd-at" || typeof event.data.hash !== "string") return;
  const mode = modeOf(frames.new);
  const index = SCREENS.findIndex(([hash, , kind]) => hash === event.data.hash && (kind ?? "live") === mode);
  $("screen").value = index < 0 ? "" : String(index);
  screen = [event.data.hash, "", mode === "sandbox" ? "sandbox" : undefined];
  if (compare) open(frames.old, "0");
});
if (start.has("screen") && SCREENS[start.get("screen")]) { screen = SCREENS[start.get("screen")]; $("screen").value = start.get("screen"); }
open(frames.new, look);
layout();
