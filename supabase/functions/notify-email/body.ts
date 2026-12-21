// ส่วนที่เป็นกติกาล้วน ๆ ของ notify-email เกี่ยวกับ "เนื้อหา" (notifications.body) แยกไว้ให้ทดสอบด้วย node ได้
// (scripts/tests/notify-email-body.test.mjs) — ไม่มี import ไม่แตะเครือข่าย/ฐานข้อมูล
//
// body ของแจ้งเตือนใบคำร้อง/MT หลายบรรทัด (migration notification_body_details):
//   บรรทัดแรก = "<เลขที่> · <เรื่อง>" หรือ "<เลขที่> เปลี่ยนเป็น <สถานะ>" ตามด้วยบรรทัดข้อเท็จจริงเป็น "ป้าย: ค่า"

// enum ในฐานข้อมูลเป็นภาษาอังกฤษ ผู้รับอีเมลอ่านไม่รู้เรื่อง แปลที่นี่แทนการไปแก้ RPC ทุกตัว
// (ชุดคำแปลตรงกับ statusLabels/priorityLabels ใน app.js เพื่อให้เว็บกับอีเมลพูดตรงกัน)
export const statusLabels: Record<string, string> = {
  draft: "ฉบับร่าง",
  pending_approval: "รออนุมัติ",
  approved: "อนุมัติแล้ว",
  in_progress: "กำลังดำเนินการ",
  more_info: "ขอข้อมูลเพิ่ม",
  completed: "เสร็จแล้ว",
  rejected: "ไม่อนุมัติ",
  cancelled: "ยกเลิก",
  pending_assign: "รอมอบหมายช่าง",
  assigned: "รอดำเนินการ",
  pending_verify: "รอผู้แจ้งตรวจสอบ",
  acknowledged: "รับทราบข้อมูล",
};

/** สถานะใหม่จาก body ของ trigger ("<เลขที่> เปลี่ยนเป็น <รหัสหรือคำไทย>") — ใช้ค่าตอนเกิดเหตุการณ์
 *  ไม่ใช่สถานะปัจจุบันของคำร้อง เพราะคิวอาจส่งช้ากว่า และคำร้องอาจเปลี่ยนสถานะต่อไปแล้ว
 *  แจ้งเตือนอื่นใช้ body รูป "<เลขที่> · <เรื่อง>" จึงไม่ตรงรูปนี้ */
export function statusFromBody(body: string | null | undefined): string | null {
  // body อาจมีหลายบรรทัด (notification_body_details) สถานะอยู่บรรทัดแรกเสมอ
  const value = /^\S+ เปลี่ยนเป็น (.+?)\s*$/.exec((body ?? "").split(/\r?\n/, 1)[0])?.[1];
  if (!value) return null;
  if (Object.hasOwn(statusLabels, value)) return value;
  return Object.keys(statusLabels).find((code) => statusLabels[code] === value) ?? null;
}

/** แทนรหัสสถานะอังกฤษที่ RPC ใส่ไว้ใน body ด้วยคำไทย เช่น "เปลี่ยนเป็น approved"
 *  แปลเฉพาะบรรทัดแรก (บรรทัดที่ระบบเขียน) บรรทัดถัดไปมีข้อความที่ผู้ใช้พิมพ์เอง (เหตุผล/ความเห็น) ห้ามแตะ */
export function localizeStatuses(text: string): string {
  const newline = text.search(/\r?\n/);
  const first = newline === -1 ? text : text.slice(0, newline);
  const rest = newline === -1 ? "" : text.slice(newline);
  return first.replace(
    /\b(draft|pending_approval|approved|in_progress|more_info|completed|rejected|cancelled|pending_assign|assigned|pending_verify|acknowledged)\b/g,
    (code) => statusLabels[code] ?? code,
  ) + rest;
}

// ชื่อเรื่อง/คำอธิบายคำร้องเป็นข้อความที่ผู้ใช้พิมพ์เอง ต้อง escape ก่อนวางลง HTML เสมอ
export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** body หลายบรรทัดลง HTML: escape ก่อนเสมอ แล้วค่อยแปลงการขึ้นบรรทัดเป็น <br> (ลำดับนี้ห้ามสลับ) */
export function bodyToHtml(body: string): string {
  return escapeHtml(body).replace(/\r?\n/g, "<br>");
}

export type BodyDedupeOptions = {
  /** เลขที่คำร้องจาก requests.request_no (ใช้จับบรรทัดแรก "<เลขที่> · <เรื่อง>") */
  requestNo: string | null | undefined;
  /** อีเมลมีตารางข้อมูล (เลขที่ ประเภท เรื่อง ผู้ขอ หน่วยงาน เครื่องจักร ต้องการภายใน) อยู่แล้ว */
  hasFields: boolean;
  /** อีเมลมีกล่อง "สิ่งที่ต้องทำต่อ" อยู่แล้ว */
  hasNext: boolean;
};

const FIELD_LINE_LABELS = ["ผู้ยื่น:", "ต้องการภายใน:", "เรื่อง:"];

/** ตัดบรรทัดของ body ที่ซ้ำกับสิ่งที่อีเมลแสดงอยู่แล้ว (ตารางข้อมูล + กล่อง "สิ่งที่ต้องทำต่อ")
 *  เก็บเฉพาะที่อีเมลไม่มี: โดย เหตุผล ความเห็น คำตอบ ขั้น/ขั้นก่อนหน้า รายละเอียด หมายเหตุ ฯลฯ
 *  body บรรทัดเดียว (แถวเก่าก่อน migration) ไม่แตะเลย เพราะส่วนท้ายของบรรทัดอาจเป็นข้อความเสริมที่ไม่มีที่อื่น */
export function dedupeBodyForEmail(body: string | null | undefined, options: BodyDedupeOptions): string {
  const text = String(body ?? "");
  if (!/\r?\n/.test(text)) return text;
  const requestNo = String(options.requestNo ?? "").trim();
  const lines = text.split(/\r?\n/);
  const kept: string[] = [];
  lines.forEach((line, index) => {
    let current = line;
    if (options.hasFields) {
      if (index === 0 && requestNo && current.startsWith(`${requestNo} · `)) return;
      if (FIELD_LINE_LABELS.some((label) => current.startsWith(label))) return;
      if (current.startsWith("ประเภท:")) {
        // "ประเภท: <ประเภท> · ขั้น: <ขั้น>" — ประเภทอยู่ในตารางแล้ว แต่ขั้นไม่มีในตาราง
        const rest = current.split(" · ").slice(1).join(" · ").trim();
        if (!rest) return;
        current = rest;
      }
    }
    if (options.hasNext && current.startsWith("สิ่งที่ต้องทำ:")) return;
    if (current.trim() === "") return;
    kept.push(current);
  });
  return kept.join("\n");
}
