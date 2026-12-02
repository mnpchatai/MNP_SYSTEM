// อัปเดตหน้าเว็บอัตโนมัติแบบปลอดภัย (ต่อยอด checkForNewVersion ใน app.js): ตัดสินว่า "เมื่อพบรุ่นใหม่ ควรรีโหลดเงียบๆ หรือแสดงปุ่มให้กดเอง"
// หลักการ: รีโหลดเงียบได้เฉพาะ "จังหวะที่ผู้ใช้ไม่เสียอะไร" และเฉพาะเมื่อไม่มีงานค้าง · ถ้าไม่แน่ใจ = ไม่รีโหลด แสดงปุ่มแทน (ผิดฝั่งปลอดภัย)
//
// จังหวะที่รีโหลดเงียบได้ (ทั้งหมดต้องผ่าน isSafeToReload):
//   1) ผู้ใช้เปลี่ยนหน้า (hashchange) — กำลังจะโหลดหน้าใหม่อยู่แล้ว รีโหลดไปที่ URL ใหม่เลย
//   2) กลับมาที่แท็บหลังซ่อนนาน (≥ longHiddenMs) และยังไม่แตะหน้าจอ — ไม่ใช่การเปิดกล้อง/ตัวเลือกไฟล์ (ซ่อนแค่ไม่กี่วินาที)
// จังหวะที่ "ไม่" รีโหลดเงียบ: ตอนแท็บถูกซ่อนทันที (มือถือซ่อนแท็บตอนเปิดกล้อง/ตัวเลือกไฟล์ รีโหลดตอนนั้นรูปที่กำลังถ่ายจะหาย)
//   และระหว่างผู้ใช้กำลังดู/กรอกหน้าอยู่
// กันวน: รีโหลดอัตโนมัติไม่เกิน 1 ครั้งต่อรุ่น (token) ต่อ session (จำใน sessionStorage) ถ้ารีโหลดแล้วยังได้รุ่นเดิม (cache) ให้ขึ้นปุ่มแทน
// (ทดสอบใน scripts/tests/safe-update.test.mjs)
(function (root) {
  "use strict";

  const MIN_GAP_MS = 60 * 1000; // เช็กไม่ถี่กว่านี้
  const POLL_MS = 5 * 60 * 1000; // เช็กเป็นระยะขณะแท็บมองเห็น
  const LONG_HIDDEN_MS = 10 * 60 * 1000; // ซ่อนนานกว่านี้ถึงถือว่า "ออกไปนานแล้วกลับมา"

  // ส่วนของหน้าที่แปลว่า "กำลังทำอะไรอยู่": กำลังส่ง/โหลด (ทั้งฟอร์มและปุ่มใช้ aria-busy เดียวกัน), หน้าต่างยืนยัน/ภาพขยาย/เมนูลอยเปิดอยู่,
  // ข้อความแจ้งผล (toast) ยังแสดง (รีโหลดตอนนี้ผู้ใช้จะไม่เห็นผลที่เพิ่งกด)
  const BUSY_SELECTOR = '[aria-busy]:not([aria-busy="false"]), dialog[open], .attachment-lightbox, [data-popup]:not([hidden]), .step-confirm, #toast.show';
  const TEXT_FIELD_SELECTOR = 'textarea, input:not([type="hidden"]):not([type="file"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="range"]):not([type="color"])';

  // หน้าตอนนี้ "ไม่ว่าง" หรือไม่ (ตรวจจาก DOM ล้วนๆ จึงครอบทุกโมดูลโดยไม่ต้องให้แต่ละโมดูลรายงาน)
  function isPageBusy(doc) {
    if (doc.querySelector(BUSY_SELECTOR)) return true;
    // ไฟล์ที่เลือกแล้วแต่ยังไม่ส่ง (รวมรูปที่เพิ่งถ่ายจากกล้องมือถือ)
    if ([...doc.querySelectorAll('input[type="file"]')].some((input) => (input.files?.length ?? 0) > 0)) return true;
    // ช่องข้อความที่มีค่าต่างจากตอนวาดหน้า (พิมพ์ค้าง) — ตัวนับของแต่ละโมดูลใน leaveWarningPending ไม่ครอบทุกฟอร์ม จึงเช็กซ้ำแบบกว้าง
    return [...doc.querySelectorAll(TEXT_FIELD_SELECTOR)].some((field) => String(field.value ?? "") !== String(field.defaultValue ?? ""));
  }

  // env: { appVersion, doc, storage, fetchLatest(), hasUnsavedWork(), reload(), showBanner(), hasBanner(), now(), isHidden() }
  function createSafeUpdater(env) {
    const { appVersion, doc, storage, fetchLatest, hasUnsavedWork, reload, showBanner, hasBanner, now = Date.now, isHidden } = env;
    const reloadKey = env.reloadKey ?? "mnp-version-reload";
    const longHiddenMs = env.longHiddenMs ?? LONG_HIDDEN_MS;
    let lastCheck = 0;
    let latestSeen = null; // รุ่นใหม่ที่พบแล้วแต่ยังไม่ได้โหลด (ใช้ตอน hashchange โดยไม่ต้อง fetch ซ้ำ)
    let hiddenAt = null;
    let interacted = false; // ผู้ใช้แตะ/พิมพ์ตั้งแต่จังหวะที่กำลังตัดสินอยู่หรือไม่

    const isSafeToReload = () => !hasUnsavedWork() && !isPageBusy(doc);

    // อ่าน/จดว่ารุ่นนี้เคยรีโหลดอัตโนมัติแล้ว · true = ห้ามรีโหลดอีก (เคยลองแล้ว หรืออ่าน/เขียนไม่ได้ เช่นโหมดส่วนตัว)
    function markTried(latest) {
      try {
        const already = storage.getItem(reloadKey) === latest;
        storage.setItem(reloadKey, latest);
        return already;
      } catch {
        return true;
      }
    }
    function wasTried(latest) {
      try { return storage.getItem(reloadKey) === latest; } catch { return true; }
    }

    // รีโหลดเงียบถ้าผ่านทุกเงื่อนไข · คืน true ถ้าสั่งรีโหลดแล้ว
    function tryReloadSilently() {
      // เช็กซ้ำตอนนี้: แท็บอาจถูกซ่อนระหว่างรอ fetch (มือถือเปิดกล้อง) จึงห้ามรีโหลดเด็ดขาด
      if (!latestSeen || isHidden() || !isSafeToReload() || wasTried(latestSeen)) return false;
      if (markTried(latestSeen)) return false;
      reload();
      return true;
    }

    // silent: อนุญาตรีโหลดเงียบ (เฉพาะจังหวะปลอดภัย) · autoReload: ตอนเปิดหน้าครั้งแรก (ยังไม่มีอะไรให้เสีย) รีโหลดครั้งเดียวต่อรุ่น
    async function check({ autoReload = false, silent = false } = {}) {
      if (isHidden() || now() - lastCheck < MIN_GAP_MS || hasBanner()) return;
      lastCheck = now();
      let latest;
      try {
        latest = await fetchLatest();
      } catch {
        return; // ออฟไลน์/เครือข่ายสะดุด — รอเช็กรอบถัดไป
      }
      if (!latest || !appVersion || latest === appVersion) return;
      latestSeen = latest;
      if (autoReload) {
        // ตอนเปิดหน้า: รีโหลดเฉพาะเมื่อผู้ใช้ยังไม่แตะอะไร/ไม่มีงานค้าง (กันกำลังพิมพ์ username/รหัสผ่านระหว่างรอ fetch) และแท็บยังมองเห็น
        // ถ้าข้ามเพราะเหตุเหล่านี้ ยังไม่จด markTried เพื่อให้จังหวะเปลี่ยนหน้าลองได้อีกครั้ง
        if (!interacted && !isHidden() && isSafeToReload() && !markTried(latest)) return reload();
      } else if (silent && !interacted && tryReloadSilently()) {
        return;
      }
      showBanner();
    }

    return {
      check,
      isSafeToReload,
      get latestSeen() { return latestSeen; },
      // ผู้ใช้เปลี่ยนหน้า: ถ้ารู้อยู่แล้วว่ามีรุ่นใหม่ รีโหลดทันที (ก่อนหน้าใหม่ถูกวาด) · ถ้ายัง เช็กแล้วรีโหลดเฉพาะเมื่อผู้ใช้ยังไม่แตะอะไรในหน้าใหม่
      onHashChange() {
        interacted = false;
        if (latestSeen) {
          if (!tryReloadSilently() && !hasBanner()) showBanner();
          return;
        }
        check({ silent: true });
      },
      // แท็บซ่อน/แสดง: ตอนซ่อน "ไม่ทำอะไร" (อาจเป็นการเปิดกล้อง) · ตอนแสดงเช็กรุ่น และรีโหลดเงียบได้เฉพาะเมื่อซ่อนนานแล้วยังไม่แตะหน้าจอ
      onVisibilityChange() {
        if (isHidden()) {
          hiddenAt = now();
          return;
        }
        const wasLong = hiddenAt !== null && now() - hiddenAt >= longHiddenMs;
        hiddenAt = null;
        interacted = false;
        if (latestSeen && wasLong && tryReloadSilently()) return;
        check({ silent: wasLong });
      },
      // เช็กเป็นระยะ: ขณะแท็บซ่อนไม่ทำ · พบรุ่นใหม่แค่แสดงปุ่ม (ไม่รีโหลดกลางหน้าที่ผู้ใช้กำลังดู)
      onPoll() {
        if (isHidden()) return;
        check();
      },
      noteInteraction() { interacted = true; },
    };
  }

  const api = Object.freeze({ createSafeUpdater, isPageBusy, BUSY_SELECTOR, POLL_MS, MIN_GAP_MS, LONG_HIDDEN_MS });
  root.MNP_SAFE_UPDATE = api;
})(typeof window !== "undefined" ? window : globalThis);
