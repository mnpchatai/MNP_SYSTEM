// ส่วนที่เป็นกติกาล้วน ๆ ของ notify-push (ไม่แตะเครือข่าย/ฐานข้อมูล) แยกไว้ให้ทดสอบด้วย node ได้
// (scripts/tests/notify-push-payload.test.mjs) — index.ts ประกอบส่วนนี้เข้ากับ Supabase และไลบรารี Web Push

export type PushRow = {
  request_id: string | null;
  action_url: string | null;
  kind: string | null;
  digest: unknown;
};

// ปลายทางเมื่อกดแจ้งเตือน เป็น hash route "สัมพัทธ์" กับ scope ของ service worker (sw.js แปลงเป็น URL เต็มเอง)
// เพราะ Pilot เปิดจากทั้ง GitHub Pages (/MNP_SYSTEM/) และ Cloudflare Workers (/) จึงห้ามใส่ host หรือ path
// กติกาตรงกับ notificationHref() ใน app.js (กดในระฆังแล้วไปหน้าเดียวกับกดจาก push) ต่างกันแค่แจ้งเตือนที่ไม่มีหน้าปลายทาง
// ในแอปซึ่งที่นี่พาไปหน้าการแจ้งเตือนแทนที่จะไม่มีลิงก์
export function pushUrlFor(row: PushRow): string {
  if (row.request_id) return `#/request?id=${encodeURIComponent(row.request_id)}`;
  const action = row.action_url ?? "";
  if (action === "/admin") return "#/admin";
  if (action === "/profile") return "#/profile";
  if (action.startsWith("/ncr/")) return `#/ncr?id=${encodeURIComponent(action.slice(5))}`;
  // ใบสั่งงาน IT (ระบบสำนักงาน) เปิดหน้ารายละเอียดของใบนั้นตรง ๆ
  if (action.startsWith("/office/work-order/")) return `#/office?module=work-order&view=order&id=${encodeURIComponent(action.slice("/office/work-order/".length))}`;
  // ใบแจ้งซ่อม IT (โมดูล itrp) เปิดหน้ารายละเอียดของใบนั้นตรง ๆ เช่นกัน
  if (action.startsWith("/office/repair/")) return `#/office?module=repair&view=order&id=${encodeURIComponent(action.slice("/office/repair/".length))}`;
  // ใบขอสิทธิ์ IT (โมดูล itar) เปิดหน้ารายละเอียดของใบนั้นตรง ๆ เช่นกัน
  if (action.startsWith("/office/access/")) return `#/office?module=access-request&view=order&id=${encodeURIComponent(action.slice("/office/access/".length))}`;
  // แจ้งเตือนแผนผลิต (ใบเลยกำหนด วัตถุดิบไม่พอ เครื่องเกินกำลัง ย้ายคิว/งานด่วน) เปิดหน้าแผนผลิตของ PP
  if (action === "/pp/gantt") return "#/pp?p=gantt";
  // แจ้งเตือนแผนผลิตของฝ่ายขาย (ใบเลยกำหนด / กลับมาทัน) เปิดหน้าใบของฝ่ายขาย · สรุปเช้าเปิดรายการใบของฝ่ายขาย
  if (action.startsWith("/sa/order/") && action.length > "/sa/order/".length) return `#/sa?order=${encodeURIComponent(action.slice("/sa/order/".length))}`;
  if (action === "/sa/orders") return "#/sa?tab=orders";
  // สัญญาณแนวโน้มของรายงานทดสอบ MDR (MNP LAB) เปิดหน้าสูตรนั้น (/lab/mdr/<F1|F2>/<สูตร>)
  const labMdr = /^\/lab\/mdr\/(F[12])\/([A-Za-z0-9][A-Za-z0-9._-]{0,38})$/.exec(action);
  if (labMdr) return `#/lab?module=mdr&part=${labMdr[1]}&formula=${encodeURIComponent(labMdr[2])}`;
  if (action === "/") {
    // สรุปงานค้าง (reminder) ที่มีงานเดียวพาไปที่งานนั้นเลย (สำเนาถึงหัวหน้า kind=escalation ไปหน้าหลักเสมอ เพราะอาจไม่มีสิทธิ์เปิดเอกสาร)
    const items = Array.isArray(row.digest) ? row.digest : [];
    const only = items.length === 1 ? items[0] as { item_type?: unknown; item_id?: unknown } : null;
    if (row.kind === "reminder" && only && typeof only.item_id === "string") {
      if (only.item_type === "ncr") return `#/ncr?id=${encodeURIComponent(only.item_id)}`;
      if (only.item_type === "request") return `#/request?id=${encodeURIComponent(only.item_id)}`;
    }
    return "#/dashboard";
  }
  return "#/notifications";
}

// หัวข้อบนหน้าจอ = หัวเรื่องของแจ้งเตือน + เลขที่เอกสาร (ถ้ามีคำร้อง และเนื้อหายังไม่มีเลขที่นั้น) · รายละเอียดอยู่ใน pushBody() ด้านล่าง
// ไม่ใส่ซ้ำถ้าหัวเรื่องมีเลขที่นั้นอยู่แล้ว และตัดความยาวไว้ไม่ให้ payload เกินขีดจำกัด ~4 KB ของ Web Push
const MAX_TITLE_LENGTH = 180;

export function pushTitle(
  title: string | null | undefined,
  requestNo: string | null | undefined,
  body?: string | null,
): string {
  const base = String(title ?? "").replace(/\s+/g, " ").trim();
  const number = String(requestNo ?? "").trim();
  // เนื้อหาที่แสดงใต้หัวข้อมีเลขที่อยู่แล้ว (บรรทัดแรกของ body หลายบรรทัด) ไม่ต้องต่อเลขที่ท้ายหัวข้อซ้ำ
  const bodyHasNumber = !!number && String(body ?? "").split(/\r?\n/, 1)[0].includes(number);
  const text = number && !bodyHasNumber && !base.includes(number) ? `${base} · ${number}` : base;
  const fallback = text || "มีการแจ้งเตือนใหม่";
  return fallback.length > MAX_TITLE_LENGTH ? `${fallback.slice(0, MAX_TITLE_LENGTH - 1)}…` : fallback;
}

// เนื้อหาของแจ้งเตือน (notifications.body) ใต้หัวข้อ — เจ้าของระบบเลือก 2026-12-21 ให้แสดงเนื้อหาเต็มบนหน้าจอล็อกได้
// คงการขึ้นบรรทัดใหม่ไว้ (ระบบปฏิบัติการแสดงหลายบรรทัดเมื่อขยาย) ยุบช่องว่างซ้ำ ตัดบรรทัดว่างเกิน
// ไม่ใส่ถ้าว่างหรือซ้ำกับหัวข้อ · ตัดที่ 600 ตัวอักษร: ภาษาไทย 3 ไบต์/ตัว ≈ 1.8 KB + หัวข้อ ≤ 540 ไบต์ ยังต่ำกว่า ~4 KB ของ Web Push
const MAX_BODY_LENGTH = 600;

export function pushBody(body: string | null | undefined, title: string): string {
  const text = String(body ?? "")
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t\u00a0]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!text || text === title.trim()) return "";
  return text.length > MAX_BODY_LENGTH ? `${text.slice(0, MAX_BODY_LENGTH - 1)}…` : text;
}

// endpoint ต้องมาจาก push service ของเบราว์เซอร์จริงเท่านั้น: ผู้ใช้ที่ล็อกอินแล้วบันทึก endpoint อะไรก็ได้ผ่าน RPC
// ฟังก์ชันนี้ถูกเซิร์ฟเวอร์ POST ไปหา endpoint ทุกอันจึงต้องกันไม่ให้ใช้เป็นช่อง SSRF ไปยัง host ภายใน/อื่น
// ฐานข้อมูลตรวจรายการเดียวกันตอนบันทึก (app_save_push_subscription ใน supabase/migrations/20261026010000_web_push_notifications.sql
// ซึ่งเข้มกว่าเล็กน้อย: ไม่รับพอร์ต) — เพิ่ม host ใหม่ต้องแก้ทั้งสองที่ให้ตรงกัน (ที่นี่ + migration ใหม่ที่ create or replace ฟังก์ชันนั้น)
//   FCM (Chrome/Edge/Opera/Brave/Samsung บน Android)  fcm.googleapis.com
//   Firefox                                           updates.push.services.mozilla.com
//   Safari/iOS                                        web.push.apple.com
//   Edge รุ่นเก่า/Windows                             *.notify.windows.com
const PUSH_HOST_SUFFIXES = [
  "fcm.googleapis.com",
  "android.googleapis.com",
  "push.services.mozilla.com",
  "push.apple.com",
  "notify.windows.com",
];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

// ผลการส่งไปที่เครื่องหนึ่ง
//   sent       push service รับแล้ว (2xx)
//   gone       เครื่องนี้ใช้ไม่ได้อีกแล้ว (404/410 หรือ endpoint ไม่อยู่ในรายการที่อนุญาต) ลบทิ้ง ไม่ลองซ้ำ
//   transient  ล้มเหลวชั่วคราว (เครือข่าย, 5xx, 429, กุญแจ VAPID ไม่ตรง ฯลฯ) ลองใหม่ได้
export type SendOutcome = { outcome: "sent" } | { outcome: "gone"; code: string } | { outcome: "transient"; code: string };

// เก็บเฉพาะ "รหัส" สั้น ๆ ลงฐานข้อมูล/log ไม่เก็บข้อความ error ดิบ เพราะมี endpoint (ที่อยู่ลับของเครื่อง) ติดมาได้
export function classifySendError(error: unknown): SendOutcome {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  if (status === 404 || status === 410) return { outcome: "gone", code: `HTTP_${status}` };
  if (typeof status === "number") return { outcome: "transient", code: `HTTP_${status}` };
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === "string" && /^[A-Z0-9_]{2,40}$/.test(code)) return { outcome: "transient", code: `NET_${code}` };
  return { outcome: "transient", code: "SEND_ERROR" };
}

// ---------- พักแจ้งเตือน (migration 20261210010000_push_pause.sql) ----------
// ผู้รับที่กดพักไว้ (public.push_pauses) ไม่ได้ Web Push: แถวถูกปิดเป็น skipped ด้วยรหัสนี้ เพื่อให้ฐานข้อมูลนับ "แจ้งเตือนที่พลาด"
// ได้ตอนครบเวลา (private.push_pause_missed_count ใช้ค่าเดียวกัน — แก้ที่หนึ่งต้องแก้อีกที่)
export const PAUSED_ERROR = "PAUSED";

// Push สรุปตอนครบเวลาพัก: ส่งตรงจาก Edge Function ไม่มีแถวใน notifications (ไม่ซ้ำกับอีเมล และไม่เพิ่มตัวเลขกระดิ่งที่ยังไม่อ่าน)
// body เป็นข้อความตัวเลขล้วน ไม่มีรายละเอียดของเอกสาร · url พาไปหน้าการแจ้งเตือน (hash route สัมพัทธ์เหมือน pushUrlFor)
// tag = พนักงาน + วันที่ (เวลาไทย): ส่งซ้ำภายในวันเดียวกัน (รอบก่อนล้มหลังส่ง) ขึ้นทับอันเดิม ไม่เป็นสองอัน
// แต่คนละวันต้องเป็นคนละ tag — sw.js ไม่ใส่ renotify ถ้า tag ซ้ำกับสรุปเมื่อวานที่ยังค้างในถาด สรุปวันนี้จะทับแบบเงียบ (ไม่มีเสียง/ไม่เด้ง)
// หน้าเว็บเช็กแค่ prefix "pause-digest-" ต่อท้ายเปลี่ยนได้
export type PauseDigestPayload = { title: string; body: string; url: string; tag: string };

// วันที่ตามเวลาไทย (UTC+7 ไม่มีเวลาออมแสง) รูปแบบ YYYYMMDD
export function thaiDateStamp(now: Date): string {
  return new Date(now.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10).replace(/-/g, "");
}

export function pauseDigestPayload(employeeId: string, missedCount: number, now: Date = new Date()): PauseDigestPayload {
  const count = Number.isFinite(missedCount) ? Math.max(0, Math.trunc(missedCount)) : 0;
  return {
    title: "แจ้งเตือนที่คุณพลาดระหว่างพัก",
    body: `คุณมี ${count} แจ้งเตือนที่ยังไม่ได้อ่าน`,
    url: "#/notifications",
    tag: `pause-digest-${employeeId}-${thaiDateStamp(now)}`,
  };
}

// ผู้รับที่ยังพักอยู่ ณ ตอนส่ง? (pausedUntil มาจาก push_pauses.paused_until เป็น ISO) ไม่มีแถว/อ่านค่าไม่ได้ = ไม่ได้พัก
export function isPausedAt(pausedUntil: string | null | undefined, nowMs: number): boolean {
  if (!pausedUntil) return false;
  const until = Date.parse(pausedUntil);
  return Number.isFinite(until) && until > nowMs;
}

// ผู้รับที่กำลังพักแจ้งเตือน ณ ตอนนี้ (เซตของ employee_id) จากผล query push_pauses
// fail-open: ตารางยังไม่มี หรือ query ล้มด้วยเหตุอื่น = ถือว่ารอบนี้ไม่มีใครพัก ส่งตามปกติ + เตือน (warn) หนึ่งครั้งต่อรอบ
// เหตุผล: ถ้า throw หลังจองแถวแล้ว ทุกแถวจะเสียโควตา attempt และ Push ของทุกคนกลายเป็น failed ถาวรเมื่ออาการค้างนาน
// ราคาที่ยอมรับ: คนที่พักอยู่อาจได้ Push หลุดในรอบที่ lookup ล้ม · ไม่ใส่รายละเอียด error ใน log
export function pausedEmployeeSet(
  result: { data: unknown; error: { code?: string } | null },
  nowMs: number,
  warn: (message: string) => void,
): Set<string> {
  if (result.error) {
    const missingTable = result.error.code === "PGRST205" || result.error.code === "42P01";
    warn(missingTable
      ? "notify-push: push_pauses table not found, treating nobody as paused"
      : "notify-push: push_pauses lookup failed, treating nobody as paused for this round");
    return new Set();
  }
  return new Set(
    ((result.data ?? []) as { employee_id: string; paused_until: string }[])
      .filter((item) => isPausedAt(item.paused_until, nowMs))
      .map((item) => item.employee_id),
  );
}

export type RowSettlement ={ status: "sent" | "skipped" | "pending" | "failed"; error: string | null };

// สรุปผลของแถวแจ้งเตือนหนึ่งแถวจากผลของทุกเครื่องของผู้รับ
//   - สำเร็จที่เครื่องใดเครื่องหนึ่ง = sent
//   - ไม่สำเร็จเลยและมีเครื่องที่ล้มแบบชั่วคราว = กลับเป็น pending ให้รอบหน้า หรือ failed เมื่อใช้โควตาครบ
//     (attempts คือจำนวนครั้งที่ลองรวมครั้งนี้ ฐานข้อมูลนับให้ตอนจองแถว)
//   - ทุกเครื่องหมดอายุ = skipped (ไม่มีที่ให้ส่งแล้ว)
export function settleRow(results: SendOutcome[], attempts: number, maxAttempts: number): RowSettlement {
  if (results.some((result) => result.outcome === "sent")) return { status: "sent", error: null };
  const transient = results.find((result) => result.outcome === "transient");
  if (transient) {
    return { status: attempts >= maxAttempts ? "failed" : "pending", error: transient.code };
  }
  return { status: "skipped", error: "SUBSCRIPTIONS_EXPIRED" };
}
