import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.116.0";
// @ts-types="npm:@types/web-push@3.6.4"
import webpush from "npm:web-push@3.6.7";
import {
  classifySendError,
  isAllowedPushEndpoint,
  PAUSED_ERROR,
  pauseDigestPayload,
  pausedEmployeeSet,
  pushBody,
  pushTitle,
  pushUrlFor,
  settleRow,
  type PushRow,
  type SendOutcome,
} from "./payload.ts";

// ตัวส่ง Web Push ของ pilot web — ทำงานเป็น "คิว" เหมือน notify-email
//
// แถวใน public.notifications ถูก insert โดย RPC (ตรวจสิทธิ์และเลือกผู้รับไว้แล้ว) ฟังก์ชันนี้ไม่คำนวณ "ใครควรได้รับ" ซ้ำ
// pg_cron เรียกทุกนาทีผ่าน private.drain_pending_push_notifications() (เฉพาะเมื่อมีแถว pending) ด้วย service role key
//   1) จองแถวด้วย public.app_claim_push_notifications() — ฐานข้อมูลกันสองรอบจองแถวเดียวกันและนับจำนวนครั้งให้
//   2) ส่งไปทุกเครื่อง (push_subscriptions) ของผู้รับ: 404/410 ลบเครื่องนั้นทิ้ง, สำเร็จเครื่องใดเครื่องหนึ่ง = sent
//   3) ล้มชั่วคราว = กลับเป็น pending (ลองใหม่หลังหมดเวลาเช่า 10 นาที) ครบ 3 ครั้งเป็น failed
//
// สิทธิ์: service role key เท่านั้น (ไม่มีผู้ใช้เรียกเอง จึงไม่มี CORS) ตอบเฉพาะตัวเลขสรุป
// ไม่คืนเนื้อหาแจ้งเตือน endpoint หรือรายชื่อผู้รับกลับไป และไม่ log ค่าเหล่านั้น
//
// พักแจ้งเตือน (public.push_pauses, migration 20261210010000_push_pause.sql)
//   - ผู้รับที่กำลังพัก: ไม่ส่ง ปิดแถวเป็น skipped / PAUSED (อีเมลและกระดิ่งไม่เกี่ยว ทำงานตามปกติ)
//   - โหมด {"mode":"pause-digest"} (pg_cron เรียกเมื่อมีแถวพักที่หมดเวลา): จองแถวพักที่หมดเวลาแล้วส่ง Push สรุป 1 ครั้ง
//     ("แจ้งเตือนที่คุณพลาดระหว่างพัก") ถ้ายังมีแจ้งเตือนที่ถูกข้ามและยังไม่อ่าน แล้วลบแถวพัก — ส่งตรงจากที่นี่ ไม่สร้างแถว notifications
//     (ไม่ซ้ำกับอีเมล ไม่ทำให้ตัวเลขกระดิ่งเพี้ยน) · body ว่าง/mode อื่น = ไล่คิวปกติเหมือนเดิม
//
// Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (base64url จาก `npx web-push generate-vapid-keys`), VAPID_SUBJECT (mailto:… หรือ https://…)
// ยังตั้งไม่ครบ = ตอบ configured=false โดยไม่แตะคิว

const MAX_ATTEMPTS = 3;
const BATCH_LIMIT = 50;
const ROW_CONCURRENCY = 10;
const SEND_TIMEOUT_MS = 10_000;
// เวลาทำงานนานสุดของหนึ่งรอบ ≈ ceil(50 แถว / 10 พร้อมกัน) × (ส่ง 10 วินาที + อัปเดตฐานข้อมูล) ≈ 1–2 นาที ต่ำกว่าเพดาน wall-clock ของ Edge Function (ราว 400 วินาที)
// มาก และเวลาเช่าของแถวที่จอง (10 นาทีใน app_claim_push_notifications) ยาวกว่าเพดานนั้นอีก จึงไม่มีรอบอื่นจองแถวที่รอบนี้ยังส่งอยู่
// push ที่ค้างที่ push service เกิน 12 ชั่วโมงไม่มีประโยชน์ ปล่อยให้หมดอายุเอง
const PUSH_TTL_SECONDS = 12 * 60 * 60;

// deno-lint-ignore no-explicit-any
type Admin = SupabaseClient<any>;

type ClaimedRow = PushRow & {
  id: string;
  recipient_id: string;
  title: string;
  push_attempts: number;
};

type Subscription = { id: string; employee_id: string; endpoint: string; p256dh: string; auth: string; failure_count: number };

function reply(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

// เทียบแบบเวลาคงที่ (hash ก่อนเทียบ) กันเดาคีย์จากเวลาตอบ
async function sameSecret(actual: string, expected: string) {
  const encode = new TextEncoder();
  const [a, b] = await Promise.all([actual, expected].map(async (value) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", encode.encode(value)))));
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a[index] ^ b[index];
  return difference === 0;
}

let vapidReady: boolean | undefined;

function configureVapid(): boolean {
  if (vapidReady !== undefined) return vapidReady;
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY")?.trim();
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY")?.trim();
  const subject = Deno.env.get("VAPID_SUBJECT")?.trim();
  if (!publicKey || !privateKey || !subject) {
    vapidReady = false;
    return vapidReady;
  }
  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapidReady = true;
  } catch {
    // รูปแบบกุญแจหรือ subject ผิด — ไม่ log ค่าใด ๆ
    console.warn("notify-push: VAPID_INVALID");
    vapidReady = false;
  }
  return vapidReady;
}

async function sendToSubscription(subscription: Subscription, payload: string): Promise<SendOutcome> {
  // endpoint ที่ไม่ใช่ push service จริง (ผู้ใช้บันทึกผ่าน RPC ได้) ไม่ถูกเรียก และถูกลบทิ้ง
  if (!isAllowedPushEndpoint(subscription.endpoint)) return { outcome: "gone", code: "ENDPOINT_NOT_ALLOWED" };
  try {
    await webpush.sendNotification(
      { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
      payload,
      { TTL: PUSH_TTL_SECONDS, urgency: "high", timeout: SEND_TIMEOUT_MS },
    );
    return { outcome: "sent" };
  } catch (error) {
    return classifySendError(error);
  }
}

// ส่งไปทุกเครื่องของผู้รับพร้อมกัน (สูงสุด 10 เครื่อง) แล้วอัปเดตสถานะเครื่อง: หมดอายุ (404/410) ลบทิ้ง, สำเร็จล้างตัวนับล้ม, ล้มชั่วคราวนับเพิ่ม
// ใช้ทั้งการไล่คิวปกติและ Push สรุปหลังพัก
async function deliverToSubscriptions(
  admin: Admin,
  subscriptions: Subscription[],
  payload: string,
  onRemoved: () => void,
): Promise<SendOutcome[]> {
  return await Promise.all(subscriptions.map(async (subscription) => {
    const result = await sendToSubscription(subscription, payload);
    if (result.outcome === "gone") {
      await admin.from("push_subscriptions").delete().eq("id", subscription.id);
      onRemoved();
    } else {
      await admin.from("push_subscriptions").update(
        result.outcome === "sent"
          ? { last_success_at: new Date().toISOString(), failure_count: 0 }
          // นับครั้งที่ล้มเพื่อวินิจฉัย (ไม่ลบเครื่องเพียงเพราะล้มชั่วคราว)
          : { failure_count: subscription.failure_count + 1 },
      ).eq("id", subscription.id);
    }
    return result;
  }));
}

// ส่งหลายรายการพร้อมกันแต่จำกัดจำนวน — ผู้รับต่างคนไม่ต้องรอกัน แต่ไม่ยิง push service ถล่ม
async function runLimited<T>(items: T[], worker: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(ROW_CONCURRENCY, queue.length) }, async () => {
    for (let item = queue.shift(); item; item = queue.shift()) await worker(item);
  }));
}

async function loadRequestNumbers(admin: Admin, rows: ClaimedRow[]) {
  const ids = [...new Set(rows.map((row) => row.request_id).filter((id): id is string => Boolean(id)))];
  const numbers = new Map<string, string>();
  if (!ids.length) return numbers;
  const { data, error } = await admin.from("requests").select("id, request_no").in("id", ids);
  // เลขที่เอกสารเป็นของเสริม: ดึงไม่ได้ก็ยังส่งได้ด้วยหัวเรื่องอย่างเดียว
  if (error) {
    console.warn("notify-push: request numbers unavailable");
    return numbers;
  }
  for (const item of (data ?? []) as { id: string; request_no: string | null }[]) {
    if (item.request_no) numbers.set(item.id, item.request_no);
  }
  return numbers;
}

// เนื้อหาของแจ้งเตือน (body) — app_claim_push_notifications ไม่คืนคอลัมน์นี้ จึงดึงแยกที่นี่ (ไม่ต้องแก้ฟังก์ชันในฐานข้อมูล)
// เป็นของเสริมเหมือนเลขที่เอกสาร: ดึงไม่ได้ก็ยังส่งได้ด้วยหัวข้ออย่างเดียว
async function loadBodies(admin: Admin, rows: ClaimedRow[]) {
  const bodies = new Map<string, string>();
  const { data, error } = await admin.from("notifications").select("id, body").in("id", rows.map((row) => row.id));
  if (error) {
    console.warn("notify-push: notification bodies unavailable");
    return bodies;
  }
  for (const item of (data ?? []) as { id: string; body: string | null }[]) {
    if (item.body) bodies.set(item.id, item.body);
  }
  return bodies;
}

async function drainQueue(admin: Admin) {
  const { data, error } = await admin.rpc("app_claim_push_notifications", { p_limit: BATCH_LIMIT });
  if (error) throw new Error("CLAIM_FAILED");
  const rows = (data ?? []) as ClaimedRow[];
  const summary = { claimed: rows.length, sent: 0, skipped: 0, retry: 0, failed: 0, removedSubscriptions: 0 };
  if (!rows.length) return summary;

  const recipientIds = [...new Set(rows.map((row) => row.recipient_id))];
  const [requestNumbers, bodies, employeesResult, subscriptionsResult, pausesResult] = await Promise.all([
    loadRequestNumbers(admin, rows),
    loadBodies(admin, rows),
    admin.from("employees").select("id, is_active").in("id", recipientIds),
    admin.from("push_subscriptions").select("id, employee_id, endpoint, p256dh, auth, failure_count").in("employee_id", recipientIds),
    // คิวรีเดียวต่อรอบ (ไม่ใช่ต่อแถว) · ใช้ดัชนี primary key ของ employee_id
    admin.from("push_pauses").select("employee_id, paused_until").in("employee_id", recipientIds).gt("paused_until", new Date().toISOString()),
  ]);
  if (employeesResult.error || subscriptionsResult.error) throw new Error("LOOKUP_FAILED");
  // lookup การพักล้ม = ถือว่าไม่มีใครพักรอบนี้ (fail-open, log เตือนครั้งเดียว) ไม่ throw — ดูเหตุผลใน payload.ts
  // lookup ของ employees/push_subscriptions ด้านบนยังเป็น throw ตามเดิม
  const pausedEmployees = pausedEmployeeSet(pausesResult, Date.now(), (message) => console.warn(message));

  const activeEmployees = new Set(
    ((employeesResult.data ?? []) as { id: string; is_active: boolean }[]).filter((item) => item.is_active).map((item) => item.id),
  );
  const subscriptionsByEmployee = new Map<string, Subscription[]>();
  for (const item of (subscriptionsResult.data ?? []) as Subscription[]) {
    const list = subscriptionsByEmployee.get(item.employee_id) ?? [];
    list.push(item);
    subscriptionsByEmployee.set(item.employee_id, list);
  }

  // ปิดผลเฉพาะเมื่อแถวยังเป็น "การจองครั้งนี้" (ยัง pending และ push_attempts เท่าตอนจอง) — ถ้าเวลาเช่าหมดระหว่างส่งและรอบอื่นจองไปแล้ว
  // (push_attempts เพิ่ม) รอบนี้ต้องไม่เขียนทับผลของรอบนั้น
  const settle = async (row: ClaimedRow, status: "sent" | "skipped" | "pending" | "failed", pushError: string | null) => {
    const { data: updated, error: updateError } = await admin.from("notifications").update({
      push_status: status,
      push_error: pushError,
      push_attempted_at: new Date().toISOString(),
    }).eq("id", row.id).eq("push_status", "pending").eq("push_attempts", row.push_attempts).select("id");
    if (updateError) {
      // ปิดผลไม่สำเร็จ = แถวคงสถานะ pending ที่ถูกเช่าอยู่ จะถูกจองซ้ำหลังหมดเวลาเช่า (อาจส่งซ้ำได้หนึ่งครั้ง ดีกว่าหายไป)
      console.error("notify-push: settle failed", { notificationId: row.id });
    } else if (!updated?.length) {
      console.warn("notify-push: claim lost, result discarded", { notificationId: row.id });
      return;
    }
    if (status === "pending") summary.retry++;
    else summary[status]++;
  };

  const handle = async (row: ClaimedRow) => {
    try {
      if (!activeEmployees.has(row.recipient_id)) return await settle(row, "skipped", "RECIPIENT_INACTIVE");
      const subscriptions = subscriptionsByEmployee.get(row.recipient_id) ?? [];
      if (!subscriptions.length) return await settle(row, "skipped", "NO_SUBSCRIPTION");
      // พักแจ้งเตือนอยู่ = ไม่ส่งทุกเครื่อง · ตรวจหลัง NO_SUBSCRIPTION: คนที่ไม่มีเครื่องรับอยู่แล้วไม่นับเป็น "แจ้งเตือนที่พลาด"
      // (ไม่ลองซ้ำ ไม่กลับเป็น pending — ตอนครบเวลาฐานข้อมูลนับแถว PAUSED ที่ยังไม่อ่านไปส่ง Push สรุปให้แทน)
      if (pausedEmployees.has(row.recipient_id)) return await settle(row, "skipped", PAUSED_ERROR);

      const title = pushTitle(row.title, row.request_id ? requestNumbers.get(row.request_id) : null, bodies.get(row.id));
      const body = pushBody(bodies.get(row.id), title);
      const payload = JSON.stringify({
        title,
        ...(body ? { body } : {}),
        url: pushUrlFor(row),
        // tag ผูกกับแถวแจ้งเตือน: แจ้งเตือนคนละเรื่องไม่ทับกันบนหน้าจอ แต่ส่งซ้ำแถวเดิมไม่ขึ้นสองอัน
        tag: `n-${row.id}`,
      });

      // ส่งทุกเครื่องของผู้รับพร้อมกัน เพื่อให้เวลาต่อแถวไม่เกินเวลา timeout ของการส่งหนึ่งครั้ง
      const results = await deliverToSubscriptions(admin, subscriptions, payload, () => summary.removedSubscriptions++);
      const settlement = settleRow(results, row.push_attempts, MAX_ATTEMPTS);
      await settle(row, settlement.status, settlement.error);
    } catch {
      // ข้อผิดพลาดที่ไม่คาดคิดนับเป็นการล้มชั่วคราว ไม่ log เนื้อหา
      console.error("notify-push: unexpected error", { notificationId: row.id });
      await settle(row, row.push_attempts >= MAX_ATTEMPTS ? "failed" : "pending", "UNEXPECTED");
    }
  };

  await runLimited(rows, handle);
  return summary;
}

type DigestRow = { employee_id: string; missed_count: number; digest_attempts: number; digest_claim_id: string };

// Push สรุปหลังครบเวลาพัก: ฐานข้อมูลจองเฉพาะแถวพักที่หมดเวลาและยังมีแจ้งเตือนที่ถูกข้ามและยังไม่อ่าน (missed_count > 0)
//   สำเร็จเครื่องใดเครื่องหนึ่ง / ไม่มีเครื่องรับ / เครื่องหมดอายุหมด = ลบแถวพัก (จบ)
//   ล้มชั่วคราว = คงแถวไว้ ฐานข้อมูลจองซ้ำได้หลังหมดเวลาเช่า 10 นาที จนครบ 3 ครั้งแล้วเลิก (ลบแถว)
// ลบเฉพาะเมื่อ digest_claim_id ยังตรงกับการจองครั้งนี้ — ถ้าพนักงานกดพักใหม่ระหว่างส่ง แถวใหม่ต้องไม่ถูกลบ
async function drainPauseDigests(admin: Admin) {
  const { data, error } = await admin.rpc("app_claim_push_pause_digests", { p_limit: BATCH_LIMIT });
  if (error) throw new Error("DIGEST_CLAIM_FAILED");
  const rows = (data ?? []) as DigestRow[];
  const summary = { claimed: rows.length, sent: 0, skipped: 0, retry: 0, failed: 0, removedSubscriptions: 0 };
  if (!rows.length) return summary;

  const subscriptionsResult = await admin.from("push_subscriptions")
    .select("id, employee_id, endpoint, p256dh, auth, failure_count")
    .in("employee_id", rows.map((row) => row.employee_id));
  if (subscriptionsResult.error) throw new Error("LOOKUP_FAILED");
  const subscriptionsByEmployee = new Map<string, Subscription[]>();
  for (const item of (subscriptionsResult.data ?? []) as Subscription[]) {
    const list = subscriptionsByEmployee.get(item.employee_id) ?? [];
    list.push(item);
    subscriptionsByEmployee.set(item.employee_id, list);
  }

  const handle = async (row: DigestRow) => {
    try {
      const subscriptions = subscriptionsByEmployee.get(row.employee_id) ?? [];
      const payload = JSON.stringify(pauseDigestPayload(row.employee_id, row.missed_count));
      const results = subscriptions.length
        ? await deliverToSubscriptions(admin, subscriptions, payload, () => summary.removedSubscriptions++)
        : [];
      // ไม่มีเครื่องรับเลย = skipped (ผล "ไม่มีที่ให้ส่ง") ลบแถวพักได้เลย
      const settlement = settleRow(results, row.digest_attempts, MAX_ATTEMPTS);
      if (settlement.status === "pending") {
        summary.retry++;
        return;
      }
      const { error: deleteError } = await admin.from("push_pauses").delete()
        .eq("employee_id", row.employee_id).eq("digest_claim_id", row.digest_claim_id);
      // ลบไม่สำเร็จ = แถวค้างและถูกจองซ้ำหลังหมดเวลาเช่า (อาจส่งสรุปซ้ำหนึ่งครั้ง ดีกว่าไม่ส่ง; tag เดิมทับกันบนหน้าจอ)
      if (deleteError) console.error("notify-push: pause digest cleanup failed");
      summary[settlement.status]++;
    } catch {
      // ข้อผิดพลาดที่ไม่คาดคิด: คงแถวไว้ให้จองซ้ำ ไม่ log เนื้อหา
      console.error("notify-push: pause digest unexpected error");
      summary.retry++;
    }
  };

  await runLimited(rows, handle);
  return summary;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return reply({ error: "METHOD_NOT_ALLOWED" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return reply({ error: "SERVER_MISCONFIGURED" }, 500);

  const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token || !(await sameSecret(token, serviceKey))) return reply({ error: "AUTH_REQUIRED" }, 401);

  // ยังไม่ตั้งกุญแจ VAPID = ไม่ใช่ความผิดของแถวไหน ไม่จองและไม่แตะคิว
  if (!configureVapid()) return reply({ ok: true, configured: false });

  // pg_cron ส่ง {} (ไล่คิวปกติ) หรือ {"mode":"pause-digest"} (ส่ง Push สรุปหลังครบเวลาพัก) · body อ่านไม่ได้ = ไล่คิวปกติ
  const body = await request.json().catch(() => ({})) as { mode?: unknown } | null;
  const mode = body && typeof body === "object" ? body.mode : undefined;
  if (mode !== undefined && mode !== "pause-digest") return reply({ error: "UNKNOWN_MODE" }, 400);

  try {
    const admin = createClient(supabaseUrl, serviceKey);
    const result = mode === "pause-digest" ? await drainPauseDigests(admin) : await drainQueue(admin);
    return reply({ ok: true, configured: true, ...result });
  } catch (processError) {
    console.error("notify-push: failed", { reason: processError instanceof Error ? processError.message : "UNKNOWN" });
    return reply({ error: "PUSH_FAILED" }, 500);
  }
});
