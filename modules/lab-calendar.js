// ปฏิทินของแอปสำหรับช่องวันที่ของกราฟแรงบิด MDR (แทนปฏิทินของเบราว์เซอร์ที่เลื่อนล้อเมาส์แล้วเดือนไม่เปลี่ยน — เจ้าของเลือก 4/12/2026)
// หัวปฏิทิน = ‹ + ตัวเลือกเดือน/ปี พ.ศ. (<select> ของเบราว์เซอร์) + › · เลื่อนล้อเมาส์หรือปัดบนตารางวัน = เดือนก่อน/ถัดไป (ครั้งละหนึ่งเดือนต่อหนึ่งจังหวะ)
// สัปดาห์เริ่มวันจันทร์ · วันที่มีผลทดสอบตัวหนา + จุด · ก่อนวันทดสอบแรก/หลังวันล่าสุดเลือกไม่ได้ · วันของเดือนอื่นจาง · วันที่เลือกทึบ · วันนี้มีขอบ
// คณิตวันที่ใช้ของ modules/date-picker.js (MNP_DATE_PICKER: UTC ไม่เลื่อนตามเขตเวลา) ส่วน HTML และการเลื่อนเดือนเป็นฟังก์ชันล้วน ทดสอบที่ scripts/tests/lab-calendar.test.mjs
// popup ใส่ data-popup อยู่ในกรอบเดียวกับปุ่มที่เปิด ปิดด้วย closePopup ของ app.js (แตะ/โฟกัสนอกกรอบ) หรือ Esc ห้ามปิดจาก blur (AGENTS.md: iPhone)
(function (root) {
  "use strict";

  const dates = () => root.MNP_DATE_PICKER;
  const esc = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  const WEEKDAYS = Object.freeze(["จ", "อ", "พ", "พฤ", "ศ", "ส", "อา"]);
  const WEEKDAYS_FULL = Object.freeze(["จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์", "อาทิตย์"]);
  const WHEEL_GAP_MS = 250; // ล้อเมาส์/ทัชแพดเงียบนานกว่านี้ = จังหวะใหม่
  const SWIPE_MIN_PX = 40;
  const ICONS = Object.freeze({
    "-1": `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>`,
    1: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>`,
  });

  const monthOf = (iso) => String(iso).slice(0, 7);
  // 0 = จันทร์ … 6 = อาทิตย์
  const mondayIndex = (iso) => (dates().weekday(iso) + 6) % 7;
  const clampDay = (iso, first, last) => (first && iso < first ? first : last && iso > last ? last : iso);

  // เดือนทั้งหมดตั้งแต่เดือนของ first ถึงเดือนของ last ("YYYY-MM" เรียงเก่า → ใหม่ รวมเดือนที่ไม่มีผลทดสอบ)
  function monthsBetween(first, last) {
    const out = [];
    if (!first || !last || first > last) return out;
    for (let day = `${monthOf(first)}-01`; monthOf(day) <= monthOf(last); day = dates().shiftMonths(day, 1)) out.push(monthOf(day));
    return out;
  }

  // 6 สัปดาห์เสมอ (ความสูงไม่กระโดดเมื่อเปลี่ยนเดือน) เริ่มวันจันทร์ก่อนหรือตรงวันที่ 1
  function matrix(month) {
    const first = `${month}-01`;
    const start = dates().shiftDays(first, -mondayIndex(first));
    return Array.from({ length: 6 }, (_, week) => Array.from({ length: 7 }, (__, index) => {
      const iso = dates().shiftDays(start, week * 7 + index);
      return { iso, inMonth: monthOf(iso) === month };
    }));
  }

  // วันที่โฟกัสหลังเปลี่ยนเดือน step เดือน: วันที่เดียวกัน (31 → วันสุดท้ายของเดือนสั้น) ไม่ออกนอกช่วง first … last · ไปต่อไม่ได้ = null
  function stepMonth(focus, step, first, last) {
    const month = monthOf(dates().shiftMonths(`${monthOf(focus)}-01`, step));
    if ((first && month < monthOf(first)) || (last && month > monthOf(last))) return null;
    return clampDay(dates().shiftMonths(focus, step), first, last);
  }
  // ไปเดือน month ที่เลือกจากรายการ (วันที่เดียวกันของเดือนนั้น)
  function toMonth(focus, month, first, last) {
    const [year, mon] = month.split("-").map(Number);
    const [fy, fm] = monthOf(focus).split("-").map(Number);
    return stepMonth(focus, (year - fy) * 12 + (mon - fm), first, last);
  }

  // แป้นในตารางวัน: ลูกศร = วัน/สัปดาห์ (ข้ามเดือนได้) · PageUp/PageDown = เดือน · Home/End = ต้น/ท้ายสัปดาห์ (จันทร์ … อาทิตย์) · แป้นอื่น = null
  function keyTarget(focus, key, first, last) {
    const shifts = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -mondayIndex(focus), End: 6 - mondayIndex(focus) };
    if (key in shifts) return clampDay(dates().shiftDays(focus, shifts[key]), first, last);
    if (key === "PageUp" || key === "PageDown") return stepMonth(focus, key === "PageUp" ? -1 : 1, first, last) ?? focus;
    return null;
  }

  // ล้อเมาส์: หนึ่งเดือนต่อหนึ่งจังหวะ (ทัชแพดส่ง wheel ต่อเนื่องหลายสิบครั้ง ไม่ให้วิ่งหลายเดือน) ลง/ขวา = เดือนถัดไป
  // gate = { last, moved } ของจังหวะปัจจุบัน · คืน { step: -1 | 0 | 1, gate } ใหม่ ไม่แก้ค่าเดิม
  function wheelStep(gate, { deltaX = 0, deltaY = 0, timeStamp = 0 } = {}) {
    const fresh = !gate || timeStamp - gate.last > WHEEL_GAP_MS;
    const moved = fresh ? false : gate.moved;
    const delta = Math.abs(deltaY) >= Math.abs(deltaX) ? deltaY : deltaX;
    if (moved || Math.abs(delta) < 2) return { step: 0, gate: { last: timeStamp, moved } };
    return { step: Math.sign(delta), gate: { last: timeStamp, moved: true } };
  }

  // ปัดด้วยนิ้ว (ระยะจากจุดแตะถึงจุดยก): ปัดซ้ายหรือปัดขึ้น = เดือนถัดไป (เหมือนเลื่อนรายการ) · สั้นกว่า SWIPE_MIN_PX = แตะ (0)
  function swipeStep(dx, dy) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_MIN_PX) return 0;
    return Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 1 : -1) : (dy < 0 ? 1 : -1);
  }

  const monthTitle = (month) => dates().monthTitle(`${month}-01`);

  // แถวของตารางวัน · view = { focus, selected, today, first, last, tests (Set ของ "YYYY-MM-DD") }
  function bodyHtml(view) {
    const month = monthOf(view.focus);
    return matrix(month).map((week) => `<tr>${week.map(({ iso, inMonth }) => {
      const blocked = (view.first && iso < view.first) || (view.last && iso > view.last);
      const tested = view.tests?.has(iso);
      const classes = ["lab-cal-day", inMonth ? "" : "is-outside", tested ? "is-test" : "", iso === view.today ? "is-today" : ""].filter(Boolean).join(" ");
      const notes = [tested ? "มีผลทดสอบ" : "", iso === view.today ? "วันนี้" : "", blocked ? "ไม่มีผลทดสอบในช่วงนี้" : ""].filter(Boolean);
      const name = `${dates().fullLabel(iso)}${notes.length ? ` (${notes.join(", ")})` : ""}`;
      return `<td><button type="button" class="${classes}" data-date="${iso}" tabindex="${iso === view.focus ? 0 : -1}" aria-pressed="${iso === view.selected}"${iso === view.today ? ' aria-current="date"' : ""}${blocked ? " disabled" : ""} aria-label="${esc(name)}"${tested ? ' title="มีผลทดสอบ"' : ""}>${Number(iso.slice(8))}</button></td>`;
    }).join("")}</tr>`).join("");
  }

  const navDisabled = (view, step) => stepMonth(view.focus, step, view.first, view.last) === null;

  // ปฏิทินทั้งอัน: หัว (‹ เดือน/ปี ›) + ตารางวัน · ตัวเลือกเดือนมีทุกเดือนตั้งแต่เดือนแรกถึงเดือนล่าสุดที่มีผลทดสอบ
  function html(view) {
    const month = monthOf(view.focus);
    const options = monthsBetween(view.first, view.last).map((item) => `<option value="${item}"${item === month ? " selected" : ""}>${esc(monthTitle(item))}</option>`).join("");
    const nav = (step) => `<button type="button" class="lab-cal-nav" data-month-step="${step}" aria-label="${step < 0 ? "เดือนก่อนหน้า" : "เดือนถัดไป"}" title="${step < 0 ? "เดือนก่อนหน้า" : "เดือนถัดไป"}"${navDisabled(view, step) ? " disabled" : ""}>${ICONS[step]}</button>`;
    // data-cal-live: ประกาศเดือนใหม่ให้โปรแกรมอ่านหน้าจอเมื่อเปลี่ยนด้วยปุ่ม ‹ › ตัวเลือก ล้อเมาส์ หรือการปัด (ว่างตอนเปิด)
    return `<div class="lab-cal-head">${nav(-1)}<select class="select lab-cal-month" data-native-select aria-label="เดือนและปี">${options}</select>${nav(1)}<span class="sr-only" aria-live="polite" data-cal-live></span></div>`
      + `<table class="lab-cal-grid" role="grid" aria-label="${esc(monthTitle(month))}" title="เลื่อนล้อเมาส์หรือปัดเพื่อเปลี่ยนเดือน">`
      + `<thead><tr>${WEEKDAYS.map((day, index) => `<th scope="col" abbr="${WEEKDAYS_FULL[index]}">${day}</th>`).join("")}</tr></thead>`
      + `<tbody>${bodyHtml(view)}</tbody></table>`;
  }

  // ป้ายบนปุ่มช่องวันที่ เช่น "1 ธ.ค. 2569"
  const label = (iso) => dates().label(iso);

  /* ---------- DOM ---------- */

  // button = ปุ่มช่องวันที่ (aria-expanded) · popup = div[data-popup] ในกรอบเดียวกัน
  // state() = { value, first, last, tests } ณ ตอนนั้น · onPick(iso) = ผู้ใช้เลือกวัน (ปฏิทินปิดแล้ว)
  function attach({ button, popup, state, onPick }) {
    let view = null;
    let gate = null;
    let touch = null; // { id, x, y } ของนิ้วที่แตะตารางวันอยู่
    let swiped = false; // ปัดเปลี่ยนเดือนแล้ว: click ที่ตามมาไม่ใช่การเลือกวัน

    const isOpen = () => !popup.hidden && view !== null;
    // preventScroll: โฟกัสวันไม่เลื่อนหน้าเอง (ปฏิทินสูงราว 340px บนมือถือ)
    const focusDay = () => popup.querySelector(`[data-date="${view.focus}"]`)?.focus?.({ preventScroll: true });
    const inside = () => Boolean(root.document?.activeElement && popup.contains?.(root.document.activeElement));

    function open() {
      const now = state();
      view = { ...now, focus: clampDay(now.value || now.last, now.first, now.last), selected: now.value, today: dates().todayIso() };
      gate = null;
      popup.innerHTML = html(view);
      popup.hidden = false;
      button.setAttribute("aria-expanded", "true");
      focusDay();
    }
    function close(restore) {
      if (popup.hidden) return;
      if (typeof root.closePopup === "function") root.closePopup(popup);
      else { popup.hidden = true; button.setAttribute("aria-expanded", "false"); }
      view = null;
      if (restore) button.focus?.();
    }

    // วาดเฉพาะส่วนที่เปลี่ยน (ตาราง ชื่อตาราง ตัวเลือกเดือน ปุ่ม ‹ ›): ตัวเลือกเดือน/ปุ่มที่โฟกัสอยู่ไม่ถูกแทนที่
    // เดือนเดิม = ย้าย tabindex อย่างเดียว · keepFocus = ย้ายโฟกัสไปวันใหม่ (แป้นพิมพ์ หรือโฟกัสอยู่ในตารางอยู่แล้ว)
    function move(next, keepFocus) {
      if (!next || !isOpen()) return;
      const sameMonth = monthOf(next) === monthOf(view.focus);
      const before = popup.querySelector(`[data-date="${view.focus}"]`);
      const after = popup.querySelector(`[data-date="${next}"]`);
      view = { ...view, focus: next };
      if (sameMonth && before && after && before !== after) {
        before.tabIndex = -1;
        after.tabIndex = 0;
      } else if (!sameMonth) {
        const body = popup.querySelector("tbody");
        if (body) body.innerHTML = bodyHtml(view);
        popup.querySelector(".lab-cal-grid")?.setAttribute("aria-label", monthTitle(monthOf(next)));
        const select = popup.querySelector(".lab-cal-month");
        if (select) select.value = monthOf(next);
        popup.querySelectorAll("[data-month-step]").forEach((nav) => { nav.disabled = navDisabled(view, Number(nav.dataset.monthStep)); });
        // โฟกัสอยู่ที่วัน = ชื่อวันบอกเดือนอยู่แล้ว ไม่ประกาศซ้ำ
        const live = popup.querySelector("[data-cal-live]");
        if (live) live.textContent = keepFocus ? "" : monthTitle(monthOf(next));
      }
      if (keepFocus) focusDay();
    }

    function pick(iso) {
      const now = state();
      if ((now.first && iso < now.first) || (now.last && iso > now.last)) return;
      close(true);
      onPick(iso);
    }

    button.addEventListener("click", () => (isOpen() ? close(false) : open()));
    popup.addEventListener("click", (event) => {
      if (!isOpen()) return;
      const nav = event.target.closest?.("[data-month-step]");
      if (nav) {
        if (!nav.disabled) move(stepMonth(view.focus, Number(nav.dataset.monthStep), view.first, view.last), false);
        // ไปสุดทางแล้วปุ่มถูกปิด: โฟกัสไปที่วันแทน ไม่ค้างอยู่บนปุ่มที่กดไม่ได้
        if (nav.disabled) focusDay();
        return;
      }
      const day = event.target.closest?.("[data-date]");
      if (!day || day.disabled) return;
      if (swiped) { swiped = false; return; }
      pick(day.dataset.date);
    });
    popup.addEventListener("change", (event) => {
      if (!isOpen() || !event.target.matches?.(".lab-cal-month")) return;
      move(toMonth(view.focus, event.target.value, view.first, view.last), false);
    });
    // Esc บนปุ่มเปิด (Shift+Tab กลับมาที่ปุ่ม) ก็ปิดปฏิทิน
    button.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !isOpen()) return;
      event.preventDefault();
      event.stopPropagation?.();
      close(false);
    });
    popup.addEventListener("keydown", (event) => {
      if (!isOpen()) return;
      swiped = false; // แป้นพิมพ์ (Enter/Space บนวัน) ไม่ใช่ click ที่ตามการปัดมา
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation?.();
        close(true);
        return;
      }
      if (!event.target.matches?.("[data-date]")) return;
      const next = keyTarget(view.focus, event.key, view.first, view.last);
      if (next === null) return;
      event.preventDefault();
      move(next, true);
    });
    // ไม่ passive: preventDefault กันหน้าเลื่อนตามล้อเมาส์ขณะอยู่บนปฏิทิน
    popup.addEventListener("wheel", (event) => {
      if (!isOpen()) return;
      event.preventDefault();
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
      const result = wheelStep(gate, { deltaX: event.deltaX * scale, deltaY: event.deltaY * scale, timeStamp: event.timeStamp });
      gate = result.gate;
      if (result.step) move(stepMonth(view.focus, result.step, view.first, view.last), inside());
    }, { passive: false });
    // ปัด: ตารางวันมี touch-action: none (styles.css) หน้าจึงไม่เลื่อนตามนิ้วขณะอยู่ในปฏิทิน
    popup.addEventListener("pointerdown", (event) => {
      swiped = false;
      touch = event.pointerType !== "mouse" && event.target.closest?.(".lab-cal-grid") ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
    });
    popup.addEventListener("pointerup", (event) => {
      if (!touch || event.pointerId !== touch.id || !isOpen()) { touch = null; return; }
      const step = swipeStep(event.clientX - touch.x, event.clientY - touch.y);
      touch = null;
      if (!step) return;
      swiped = true;
      move(stepMonth(view.focus, step, view.first, view.last), inside());
    });
    popup.addEventListener("pointercancel", () => { touch = null; });

    return {
      // ป้ายบนปุ่มตามค่าปัจจุบัน (เรียกทุกครั้งที่แถบวาดใหม่) · ปฏิทินที่เปิดค้างอยู่วาดตามค่าใหม่
      paint() {
        const now = state();
        const text = button.querySelector?.(".lab-date-value");
        if (text) text.textContent = now.value ? label(now.value) : "";
        button.value = now.value ?? "";
        // วาดซ้ำเฉพาะเมื่อค่าหรือช่วงเปลี่ยน: แถบวาดใหม่บ่อย (อ่านกราฟเสร็จ) ไม่ทิ้งเดือนที่ผู้ใช้เลื่อนไปและโฟกัสในปฏิทิน
        if (isOpen() && (view.selected !== now.value || view.first !== now.first || view.last !== now.last || view.tests !== now.tests)) {
          view = { ...view, ...now, selected: now.value, focus: clampDay(view.focus, now.first, now.last) };
          popup.innerHTML = html(view);
        }
      },
      close: () => close(false),
      isOpen,
    };
  }

  const api = { WEEKDAYS, WHEEL_GAP_MS, SWIPE_MIN_PX, monthsBetween, matrix, mondayIndex, clampDay, stepMonth, toMonth, keyTarget, wheelStep, swipeStep, bodyHtml, html, label, monthTitle, attach };
  root.MNP_LAB_CALENDAR = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
