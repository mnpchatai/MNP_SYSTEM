// BOM รายแผนก (โหมดทดสอบ) — หน้าและ dialog ทั้งหมด: ภาพรวม · สร้าง BOM (จุดเดียว: เลือกสินค้า 3 ช่อง แก้ต้นไม้ทุกชั้นในตารางเดียว บันทึกแล้วใช้ได้ทันที) ·
// ค้นหาชิ้นงาน/ประวัติ BOM (ดูอย่างเดียว) · สูตรยาง ↔ RubberFlow · นำเข้าจาก Excel · ใบสั่งผลิต (PI) · งานของแผนก · บันทึกการใช้งาน
// ทุกหน้าคืน { html, bind?(root, ctx) } ลงทะเบียนใน window.MNP_BOM_PAGES / _DIALOGS ใช้ชิ้นส่วน HTML ของ RubberFlow (ctx.ui) และกติกา event data-rf-* ที่ modules/module-bom.js ผูกให้
(function (root) {
  const pages = (root.MNP_BOM_PAGES ??= {});
  const dialogs = (root.MNP_BOM_DIALOGS ??= {});
  const esc = (value) => root.escapeHtml(value);
  const attr = (value) => esc(value ?? "");
  const includes = (haystack, q) => !q || String(haystack).toLowerCase().includes(q.toLowerCase());

  // ไอคอนของแต่ละหน้า = ชื่อไอคอนใน MNP_UI_ICONS.PATHS (modules/ui-icons.js ชุดเดียวกับระบบหลัก อ้างตอนวาด)
  const ICONS = Object.freeze({ dashboard: "dashboard", build: "layers", items: "search", product: "factory", structure: "tree", variants: "palette", compounds: "flask", import: "download", check: "check", orders: "clipboard", customers: "building", count: "hash", stock: "warehouse", jobs: "wrench", audit: "history", find: "box", work: "wrench", setup: "settings", gantt: "calendar" });
  pages.icon = (id) => (ICONS[id] ? `<span class="rf-ico" aria-hidden="true">${root.MNP_UI_ICONS.icon(ICONS[id])}</span>` : "");
  // หัวหน้าแบบเดียวกับ RubberFlow: คำอธิบายของหน้าอยู่หลังปุ่ม ⓘ ท้ายชื่อหน้า (ctx.ui.headingWithNote)
  // ctx.embed = หน้านี้ถูกวางเป็นแท็บในหน้าสินค้า (modules/bom-hub.js): ไม่มีหัวหน้าและช่องเลือกสินค้าของตัวเอง
  const head = (ctx, title, desc = "", actionsHtml = "") => ctx.embed ? "" : `<header class="rf-pagehead"><div class="rf-pagehead-main">${ICONS[ctx.page] ? `<span class="rf-mod-ico" aria-hidden="true">${pages.icon(ctx.page)}</span>` : ""}<div>${ctx.ui.headingWithNote(title, desc)}</div></div>${actionsHtml ? `<div class="rf-row">${actionsHtml}</div>` : ""}</header>`;

  // คำอธิบายที่ไม่ต้องอ่านทุกครั้งอยู่หลังปุ่ม ⓘ (modules/dashboard-notes.js ตัวเดียวกับหัวหน้า) · ไม่มีตัวช่วย (เทสต์) = ย่อหน้าธรรมดา · html ต้อง escape แล้ว
  const noteOf = (label, html) => (root.MNP_NOTES ? root.MNP_NOTES.toggle(label, html) : { button: "", body: html });
  const noteLine = (label, html) => { const note = noteOf(label, `<p class="small muted">${html}</p>`); return `${note.button ? `<div class="rf-row">${note.button}</div>` : ""}${note.body}`; };
  const noteCard = (ui, label, noteHtml, body, opts = {}) => { const note = noteOf(label, noteHtml); return ui.card(`${note.body}${body}`, { ...opts, actions: `${opts.actions ?? ""}${note.button}` }); };

  const STATUS = Object.freeze({
    approved: ["good", "ใช้งาน"], superseded: ["", "ถูกแทนแล้ว"],
    draft: ["", "ร่าง"], released: ["info", "ปล่อยผลิต"], in_progress: ["info", "กำลังผลิต"], completed: ["good", "เสร็จสิ้น"], cancelled: ["", "ยกเลิก"],
    queued: ["", "รอคิว"], done: ["good", "เสร็จ"], hold: ["warn", "พักงาน"],
    EX: ["info", "ต่างประเทศ"], SA: ["", "ในประเทศ"],
  });
  const status = (ctx, value) => { const [tone, label] = STATUS[value] ?? ["", String(value ?? "")]; return ctx.ui.badge(tone, label); };
  // สถานะของใบสำหรับแสดง: ใบที่ปิดแล้วบอกการส่งมอบ (คำนวณจากประวัติรับเข้า/ส่งมอบ ไม่มีสถานะเก็บแยก) · ปิดแล้วแต่ไม่มีของให้ส่ง (ไม่ได้รับเข้าเลย) ใช้ป้ายปิดแล้วตามเดิม
  const orderStatus = (ctx, order) => {
    if (order.status !== "completed") return status(ctx, order.status);
    const position = ctx.rules.fgPosition(ctx.data, order);
    return position.fullyDelivered ? ctx.ui.badge("good", "ส่งมอบแล้ว") : position.waitingDelivery ? ctx.ui.badge("info", "รอส่งมอบ") : status(ctx, order.status);
  };
  const deptBadge = (ctx, dept) => ctx.ui.badge("", dept);
  // ชนิดพร้อมหมวด เช่น "WIP · ชิ้นยาง (เจียร์แปรรูป)" · "สินค้า · สินค้าสำเร็จรูป"
  const kindLabel = (ctx, kind) => [ctx.rules.categoryOf(kind)?.label, ctx.rules.KINDS[kind]?.label ?? kind].filter(Boolean).join(" · ");
  const uomText = (ctx, code) => ctx.rules.uomLabel(code);
  const searchForm = (ctx, placeholder) => `<form novalidate class="rf-search" data-rf-search role="search"><label class="sr-only" for="bom-q">ค้นหา</label>${ctx.ui.input("q", { id: "bom-q", type: "search", value: ctx.q, placeholder })}<button class="btn rf-btn secondary" type="submit">ค้นหา</button></form>`;
  const itemOf = (ctx, code) => ctx.helpers.itemOf(ctx.data, code);
  const approvedBomOf = (ctx, code) => ctx.helpers.approvedBomOf(ctx.data, code);
  const whereUsed = (ctx, code) => ctx.data.boms.filter((bom) => bom.status === "approved" && bom.lines.some((line) => line.childCode === code)).map((bom) => bom.itemCode);
  const myDept = (ctx) => (ctx.rules.DEPTS.includes(ctx.user?.dept) ? ctx.user.dept : "PK");
  const jobProgress = (ctx, job) => `${ctx.ui.progress(job.qtyDone, job.qtyPlanned, job.status === "hold" ? "bad" : "")}<div class="small muted">${esc(`${ctx.rules.fmtQty(job.qtyDone)} / ${ctx.rules.fmtQty(job.qtyPlanned)} ${uomText(ctx, job.uom)}${job.qtyReject ? ` · เสีย ${ctx.rules.fmtQty(job.qtyReject)}` : ""}`)}</div>`;
  // งานที่ยังต้องทำ = helpers.isOpenJob (บรรทัดของซื้อของใบที่ปิดแล้วไม่ค้างและไม่เลยกำหนด) · สถานะของบรรทัดนั้นเป็น "ใบปิดแล้ว" แทนสถานะงานที่ดูเหมือนยังรอ
  const late = (ctx, job) => ctx.helpers.isOpenJob(ctx.data, job) && job.dueAt < ctx.now;
  const jobStatus = (ctx, job) => (job.status !== "done" && !ctx.helpers.isOpenJob(ctx.data, job)
    ? ctx.ui.badge("", ctx.data.orders.find((order) => order.id === job.orderId)?.status === "cancelled" ? "ใบยกเลิกแล้ว" : "ใบปิดแล้ว") : status(ctx, job.status));
  // งานที่ฝ่ายวางแผนปิดโดยไม่รายงานยอดเพิ่ม: ผู้ปิดและเหตุผล (จากรายการรายงานยอด 0 ล่าสุดของงาน) ใต้สถานะ · งานที่พักอยู่: ผู้พักและเหตุผล (รายการ kind = hold ล่าสุด)
  const jobClosedLine = (ctx, job) => {
    const closed = ctx.helpers.jobCloseNote?.(job);
    const held = closed ? null : ctx.helpers.jobHoldNote?.(job);
    return closed ? `<div class="small muted">${esc(`ปิดงานโดย ${closed.by}: ${closed.reason}`)}</div>`
      : held ? `<div class="small muted">${esc(`พักโดย ${held.by}: ${held.reason}`)}</div>` : "";
  };
  // ปุ่มพัก / ทำต่อของงาน: พักต้องมีเหตุผล (dialog jobHold) · งานที่พักแล้วมียอดกลับเป็น "กำลังทำ" (ทำต่อ) ไม่มียอดกลับไปรอคิว (คืนคิว)
  // งานที่มีผลรายวันของ GR แล้วนับว่ามียอด (คืนคิวไม่ได้ · 20261216010000)
  const resumes = (ctx, job) => (Number(job.qtyDone) || 0) > 0 || Boolean(ctx.helpers.hasGrRecords?.(ctx.data, job));
  const holdButton = (ctx, job) => (job.status === "hold"
    ? ctx.ui.button(resumes(ctx, job) ? "ทำต่อ" : "คืนคิว", { action: "setJobStatus", args: { jobId: job.id, status: resumes(ctx, job) ? "in_progress" : "queued" }, className: "secondary small" })
    : ctx.ui.openButton("พักงาน", "jobHold", { jobId: job.id }, { className: "secondary small" }));
  // งานที่ผูก WO ของ RubberFlow: ยอดมาจากแท่งที่คลังแท่งยาว (SR) รับเข้าคลังและผ่านตรวจขนาด (20261202010000 · เดิม = ล็อตตกแต่งที่ผ่าน QC) ไม่มีปุ่มรายงานผล · บอกครั้งเดียวในที่ของปุ่ม
  const LINKED_NOTE = '<span class="small muted" title="ยอดของงานนี้เพิ่มเองเมื่อคลังยางเส้นยาว (SR) รับยางเส้นยาวจากล็อตตกแต่งของ WO เข้าคลังและผ่านตรวจขนาด">ยอดมาจากการรับเข้าคลัง SR</span>';
  const treeRows = (ctx, code, qty = 1) => ctx.rules.explode(code, qty, { itemOf: (c) => itemOf(ctx, c), approvedBomOf: (c) => approvedBomOf(ctx, c) }).lines;
  const levelCell = (level, text) => `<span class="bom-lv bom-lv-${Math.min(level, 6)}">${text}</span>`;
  const buildUrl = (ctx, code) => ctx.url("build", { code });
  // ชิ้นที่เลิกใช้ (active:false): ไม่อยู่ในตัวเลือกของบรรทัด BOM / สินค้าในใบสั่งผลิตใหม่ แต่ BOM และใบเดิมที่ใช้ยังใช้ได้
  const inactiveMark = '<span class="small muted">เลิกใช้</span>';

  // ลากเพื่อเรียงแถว: กดค้างที่ด้ามจับ ⋮⋮ แล้วลากขึ้น/ลง (เมาส์เริ่มลากได้ทันที นิ้วต้องกดค้างก่อน จึงยังเลื่อนหน้าได้ตามปกติ)
  // หรือโฟกัสด้ามจับแล้วกดลูกศรขึ้น/ลง · ย้ายได้เฉพาะในกลุ่มพี่น้องเดียวกัน แถวลูกหลาน (blockOf) ติดไปด้วย
  // ใช้ pointer events จึงใช้ได้ทั้งเมาส์และนิ้วบน iPhone
  const dragHandle = (label) => `<span class="bom-drag" data-drag-handle role="button" tabindex="0" aria-label="${attr(label)}" title="กดค้างแล้วลากขึ้น/ลง (หรือกดลูกศรขึ้น/ลง)">⋮⋮</span>`;
  // ลากแถวในตารางสร้าง BOM แบบอิสระ (ไม่ติดเป็นก้อน): ใช้ตอนคัดลอกโครงสร้างมาแล้วสลับบางขั้น/บางชิ้น
  // · ลากขึ้น/ลงข้ามกลุ่มได้: วางก่อนแถวไหน = เป็นพี่น้องของแถวนั้น · วางต่อจากแถวที่มีลูก = เป็นลูกตัวแรกของแถวนั้น
  // · ปล่อยมือตอนลากไปทางขวา/ซ้ายเกิน 40 px = ย่อเข้า (เป็นลูกของแถวพี่ข้างบน) / ดึงออก (ขึ้นไปอยู่ชั้นของพ่อ)
  // · ลูกเดิมของแถวที่ย้ายเลื่อนขึ้นไปอยู่กับพ่อเดิม (ไม่ติดไปด้วย) เว้นแต่ติ๊ก "ลากพร้อมส่วนประกอบข้างใต้"
  // · คีย์บอร์ดที่ด้ามจับ: ↑/↓ ย้าย · →/← ย่อเข้า/ดึงออก · ชิ้นที่มี BOM ไม่ได้ (ของซื้อ เส้นยาง) รับลูกไม่ได้
  function treeRowsDrag(tbody, { rows, descendants, withChildren = () => false, canHaveChildren = () => true }) {
    const HOLD_MS = 250;
    const rowById = (id) => rows().find((tr) => tr.dataset.row === id) ?? null;
    const setLevel = (tr, level) => {
      tr.dataset.level = String(level);
      const span = tr.querySelector(".bom-lv");
      if (span) span.className = `bom-lv bom-lv-${Math.min(level, 6)}`;
    };
    const setParent = (tr, parentId, level) => {
      const delta = level - Number(tr.dataset.level);
      const subtree = descendants(tr.dataset.row);
      tr.dataset.parent = parentId;
      const hidden = tr.querySelector('input[name="parentId[]"]');
      if (hidden) hidden.value = parentId;
      setLevel(tr, level);
      if (delta) subtree.forEach((row) => setLevel(row, Number(row.dataset.level) + delta));
    };
    // ปลดลูกตรงของแถวขึ้นไปอยู่กับพ่อเดิม (ตำแหน่งในตารางคงเดิม)
    const releaseChildren = (tr) => rows().filter((row) => row.dataset.parent === tr.dataset.row).forEach((child) => setParent(child, tr.dataset.parent, Number(tr.dataset.level)));
    const blockOf = (tr) => [tr, ...descendants(tr.dataset.row)];
    const move = (tr, target, after) => {
      if (!withChildren()) releaseChildren(tr);
      const block = withChildren() ? blockOf(tr) : [tr];
      if (block.includes(target)) return false;
      const next = target.nextElementSibling;
      if (after && next && next.dataset.parent === target.dataset.row && !block.includes(next)) {
        target.after(...block);
        setParent(tr, target.dataset.row, Number(target.dataset.level) + 1);
      } else if (after) {
        blockOf(target).filter((row) => !block.includes(row)).at(-1).after(...block);
        setParent(tr, target.dataset.parent, Number(target.dataset.level));
      } else {
        target.before(...block);
        setParent(tr, target.dataset.parent, Number(target.dataset.level));
      }
      return true;
    };
    const indent = (tr) => {
      const siblings = rows().filter((row) => row.dataset.parent === tr.dataset.parent);
      const above = siblings[siblings.indexOf(tr) - 1];
      if (!above || !canHaveChildren(above)) return false;
      if (!withChildren()) releaseChildren(tr);
      setParent(tr, above.dataset.row, Number(above.dataset.level) + 1);
      return true;
    };
    const outdent = (tr) => {
      const parent = rowById(tr.dataset.parent);
      if (!parent) return false;
      if (!withChildren()) releaseChildren(tr);
      const block = blockOf(tr);
      const parentEnd = blockOf(parent).filter((row) => !block.includes(row)).at(-1);
      parentEnd.after(...block);
      setParent(tr, parent.dataset.parent, Number(parent.dataset.level));
      return true;
    };
    tbody.addEventListener("contextmenu", (event) => { if (event.target.closest?.("[data-drag-handle]")) event.preventDefault(); });
    tbody.addEventListener("keydown", (event) => {
      const handle = event.target.closest?.("[data-drag-handle]");
      if (!handle || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      const tr = handle.closest("tr");
      if (event.key === "ArrowRight") indent(tr);
      else if (event.key === "ArrowLeft") outdent(tr);
      else {
        const all = rows();
        const skip = withChildren() ? blockOf(tr) : [tr];
        const index = all.indexOf(tr);
        const target = event.key === "ArrowUp" ? all.slice(0, index).reverse().find((row) => !skip.includes(row)) : all.slice(index + 1).find((row) => !skip.includes(row));
        if (target) move(tr, target, event.key === "ArrowDown");
      }
      handle.focus();
    });
    tbody.addEventListener("pointerdown", (event) => {
      const handle = event.target.closest?.("[data-drag-handle]");
      if (!handle || event.button > 0) return;
      const tr = handle.closest("tr");
      const startX = event.clientX;
      const startY = event.clientY;
      let active = false;
      let timer = null;
      const mark = (on) => (withChildren() ? blockOf(tr) : [tr]).forEach((row) => row.classList.toggle("is-dragging", on));
      const start = () => { active = true; mark(true); };
      const onMove = (ev) => {
        if (!active) { if (Math.abs(ev.clientY - startY) > 8) end(); return; }
        const all = rows();
        const skip = withChildren() ? blockOf(tr) : [tr];
        const index = all.indexOf(tr);
        for (const [at, row] of all.entries()) {
          if (skip.includes(row)) continue;
          const rect = row.getBoundingClientRect();
          if (ev.clientY < rect.top || ev.clientY > rect.bottom) continue;
          const mid = (rect.top + rect.bottom) / 2;
          if (at > index && ev.clientY > mid) move(tr, row, true);
          else if (at < index && ev.clientY < mid) move(tr, row, false);
          break;
        }
      };
      const end = (ev) => {
        clearTimeout(timer);
        if (active && ev?.type === "pointerup") {
          const dx = ev.clientX - startX;
          if (dx > 40) indent(tr);
          else if (dx < -40) outdent(tr);
        }
        mark(false);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", end);
        window.removeEventListener("pointercancel", end);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", end);
      window.addEventListener("pointercancel", end);
      if (event.pointerType === "mouse") { event.preventDefault(); start(); } else timer = setTimeout(start, HOLD_MS);
    });
  }

  function sortableRows(container, { rows, parentOf = () => "", blockOf = (tr) => [tr], onChange = () => {} }) {
    const HOLD_MS = 250;
    const siblingsOf = (tr) => rows().filter((row) => parentOf(row) === parentOf(tr));
    const place = (tr, target, after) => {
      const block = blockOf(tr);
      if (block.includes(target)) return;
      if (after) blockOf(target).at(-1).after(...block);
      else target.before(...block);
      onChange(tr);
    };
    container.addEventListener("contextmenu", (event) => { if (event.target.closest?.("[data-drag-handle]")) event.preventDefault(); });
    container.addEventListener("keydown", (event) => {
      const handle = event.target.closest?.("[data-drag-handle]");
      if (!handle || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
      event.preventDefault();
      const tr = handle.closest("tr");
      const siblings = siblingsOf(tr);
      const index = siblings.indexOf(tr);
      const target = siblings[index + (event.key === "ArrowUp" ? -1 : 1)];
      if (target) { place(tr, target, event.key === "ArrowDown"); handle.focus(); }
    });
    container.addEventListener("pointerdown", (event) => {
      const handle = event.target.closest?.("[data-drag-handle]");
      if (!handle || event.button > 0) return;
      const tr = handle.closest("tr");
      const startY = event.clientY;
      let active = false;
      let timer = null;
      // ฟัง pointermove/up ที่ window จึงไม่ต้อง setPointerCapture (ซึ่ง throw ถ้านิ้วถูกยกเลิกไปก่อนครบเวลากดค้าง)
      const start = () => { active = true; blockOf(tr).forEach((row) => row.classList.add("is-dragging")); };
      const move = (ev) => {
        if (!active) { if (Math.abs(ev.clientY - startY) > 8) end(); return; }
        const siblings = siblingsOf(tr);
        const index = siblings.indexOf(tr);
        for (const [at, sib] of siblings.entries()) {
          if (sib === tr) continue;
          const block = blockOf(sib);
          const top = block[0].getBoundingClientRect().top;
          const bottom = block.at(-1).getBoundingClientRect().bottom;
          if (ev.clientY < top || ev.clientY > bottom) continue;
          const mid = (top + bottom) / 2;
          if (at > index && ev.clientY > mid) place(tr, sib, true);
          else if (at < index && ev.clientY < mid) place(tr, sib, false);
          break;
        }
      };
      const end = () => {
        clearTimeout(timer);
        blockOf(tr).forEach((row) => row.classList.remove("is-dragging"));
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", end);
        window.removeEventListener("pointercancel", end);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", end);
      window.addEventListener("pointercancel", end);
      if (event.pointerType === "mouse") { event.preventDefault(); start(); } else timer = setTimeout(start, HOLD_MS);
    });
  }

  // ---------- ภาพรวม ----------
  pages.dashboard = (ctx) => {
    const { data, ui, rules, user } = ctx;
    const openOrders = data.orders.filter((order) => ["draft", "released", "in_progress"].includes(order.status));
    const openJobs = data.jobs.filter((job) => ctx.helpers.isOpenJob(data, job));
    const lateJobs = openJobs.filter((job) => late(ctx, job));
    const myJobs = openJobs.filter((job) => job.dept === user.dept || (job.dept === "PK" && user.role === "planner"));
    const byKind = rules.CATEGORIES.map((category) => [category.label, data.items.filter((item) => category.kinds.includes(item.kind)).length]).filter(([, n]) => n);
    const recent = data.boms.filter((bom) => bom.status === "approved").sort((a, b) => b.approvedAt - a.approvedAt).slice(0, 8);
    const statsHtml = ui.stats([
      { label: "ชิ้นงานในทะเบียน", value: rules.fmtQty(data.items.length), sub: byKind.map(([name, n]) => `${name} ${n}`).join(" · ") },
      { label: "สินค้า (FG) ที่มี BOM", value: String(data.items.filter((item) => item.kind === "FG" && approvedBomOf(ctx, item.code)).length), sub: `จาก ${data.items.filter((item) => item.kind === "FG").length} รายการ` },
      { label: "ใบสั่งผลิตที่เปิดอยู่", value: String(openOrders.length), sub: `${data.orders.filter((order) => order.status === "draft").length} ร่าง · ${openOrders.length - data.orders.filter((order) => order.status === "draft").length} กำลังผลิต` },
      { label: "งานค้าง", value: String(openJobs.length), sub: lateJobs.length ? `เลยกำหนด ${lateJobs.length}` : "ไม่มีงานเลยกำหนด", tone: lateJobs.length ? "bad" : "" },
    ]);
    const jobRows = [...openJobs].sort((a, b) => a.dueAt - b.dueAt).slice(0, 10).map((job) => `<tr${late(ctx, job) ? ' class="is-late"' : ""}><td class="nowrap">${esc(rules.fmtDate(job.dueAt))}</td><td>${deptBadge(ctx, job.dept)}</td><td>${ui.mono(job.itemCode)}<div class="small muted">${esc(job.name)}</div></td><td>${ui.link(job.orderId, ctx.url("orders", { sel: job.orderId }))}</td><td class="rf-progress-cell">${jobProgress(ctx, job)}</td><td>${status(ctx, job.status)}</td></tr>`);
    const recentRows = recent.map((bom) => `<tr><td>${ui.link(bom.itemCode, ctx.url("items", { sel: bom.itemCode }), "rf-mono")}<div class="small muted">${esc(itemOf(ctx, bom.itemCode)?.name ?? "")}</div></td><td class="nowrap">Rev.${esc(String(bom.revision))}</td><td class="small">${esc(bom.changeLog.at(-1)?.text ?? "")}</td><td class="nowrap small">${esc(bom.approvedBy)}<div class="muted">${esc(rules.fmtDateTime(bom.approvedAt))}</div></td></tr>`);
    const html = `${head(ctx, "ภาพรวม BOM", `สวัสดี ${user.name} (${ctx.roleLabel(user.role)}) · งานของแผนกคุณที่ยังค้าง ${myJobs.length} รายการ`, ctx.canSee("build") ? ui.link("สร้าง BOM", ctx.url("build"), "btn rf-btn") : "")}
      ${statsHtml}
      <div class="rf-grid rf-g2">
        ${ui.card(ui.table(["กำหนด", "แผนก", "ชิ้นงาน", "ใบ PI", "ความคืบหน้า", "สถานะ"], jobRows, { emptyText: "ไม่มีงานค้าง" }), { title: "งานใกล้กำหนด", flush: true, actions: ui.link("ดูทั้งหมด", ctx.url("jobs"), "btn rf-btn secondary small") })}
        ${ui.card(ui.table(["ชิ้นงาน", "Rev", "สิ่งที่เปลี่ยน", "โดย"], recentRows, { emptyText: "ยังไม่มี BOM" }), { title: "BOM ที่บันทึกล่าสุด", flush: true })}
      </div>`;
    return { html };
  };

  // ---------- สร้าง BOM (จุดเดียว) ----------
  // แถวของตารางแก้ไข: { id, parentId, level, code, kind, name, uom, qty, step, scrapPct, note, weightG, rubber, existing, usedIn }
  // counter: id ของแถวไม่ซ้ำกันแน่นอน (ถ้าใช้ hash ชนกันได้แล้วลูกจะไปผูกผิดแถว)
  function editorRowsOf(ctx, parentCode, parentId = "", level = 1, seen = new Set(), counter = { n: 0 }) {
    const bom = approvedBomOf(ctx, parentCode);
    if (!bom) return [];
    const rows = [];
    for (const line of bom.lines) {
      const child = itemOf(ctx, line.childCode);
      if (!child) continue;
      counter.n += 1;
      const id = `r${counter.n}`;
      rows.push({ id, parentId, level, code: child.code, kind: child.kind, name: child.name, uom: child.uom, qty: line.qty, step: line.step || "", scrapPct: line.scrapPct || 0, note: line.note || "", weightG: child.weightG || "", rubber: child.rubber ?? {}, existing: true, usedIn: whereUsed(ctx, child.code).length, inactive: child.active === false });
      if (!ctx.helpers.NO_BOM_KINDS.includes(child.kind) && !seen.has(child.code) && level < 6) {
        seen.add(child.code);
        rows.push(...editorRowsOf(ctx, child.code, id, level + 1, seen, counter));
      }
    }
    return rows;
  }
  // เลือกชนิดชิ้นงานแบ่งตามหมวด (สินค้า / WIP / วัตถุดิบ / สูตรยาง) ด้วย optgroup ของ select ปกติ
  // (data-native-select: ตัวค้นหาของ searchable-select แบนกลุ่มทิ้ง จึงใช้ dropdown ของเบราว์เซอร์)
  const kindSelect = (ctx, name, value, { className = "", extra = "" } = {}) => `<select class="select rf-select${className ? ` ${className}` : ""}" name="${attr(name)}" data-native-select${extra ? ` ${extra}` : ""}>${ctx.rules.CATEGORIES.map((category) => `<optgroup label="${attr(category.long)}">${category.kinds.map((kind) => `<option value="${attr(kind)}"${kind === value ? " selected" : ""}>${esc(kind.length <= 3 ? `${kind} · ${ctx.rules.KINDS[kind].label}` : ctx.rules.KINDS[kind].label)}</option>`).join("")}</optgroup>`).join("")}</select>`;
  const UOM_OPTIONS = (ctx) => Object.entries(ctx.rules.UOMS).map(([value, meta]) => ({ value, label: meta.label }));
  // แถวหนึ่งของตารางแก้ไข (ใช้ทั้งแถวจริงและ template ที่ JS clone เมื่อกด "+ ลูก")
  function editorRowHtml(ctx, row) {
    const { ui, rules } = ctx;
    const r = row.rubber ?? {};
    const isRb = row.kind === "RB";
    const noBom = ctx.helpers.NO_BOM_KINDS.includes(row.kind);
    const suggestion = isRb ? rules.rbPerSe({ pcsPerRoll: r.pcsPerRoll, sePerGr: r.sePerGr, uom: row.uom, weightG: row.weightG }) : 0;
    return `<tr class="bom-row${row.existing ? "" : " is-new"}${row.focus ? " is-focus" : ""}" data-row="${attr(row.id)}" data-parent="${attr(row.parentId)}" data-level="${attr(String(row.level))}">
      <td class="bom-cell-code">${levelCell(row.level, `${dragHandle("ย้ายแถวนี้และส่วนประกอบข้างใต้")}<input type="hidden" name="rowId[]" value="${attr(row.id)}"><input type="hidden" name="parentId[]" value="${attr(row.parentId)}">${ui.input("childCode[]", { value: row.code, list: "bom-item-list", placeholder: "รหัสชิ้นงาน", className: "bom-code", extra: 'data-bom-code autocapitalize="characters"' })}`)}${row.focus ? '<button class="btn rf-btn small bom-focus-add" type="button" data-bom-focus-add>+ เพิ่มส่วนประกอบใต้ชิ้นนี้</button>' : ""}<div class="small muted" data-bom-flag>${esc([row.existing ? (row.usedIn > 1 ? `ใช้ร่วมกับสินค้าอื่น ${row.usedIn - 1} รายการ (แก้แล้วมีผลทุกสินค้า)` : "") : "ชิ้นใหม่", row.inactive ? "เลิกใช้" : ""].filter(Boolean).join(" · "))}</div></td>
      <td>${ui.input("name[]", { value: row.name, placeholder: "ชื่อชิ้นงาน", className: "bom-name" })}</td>
      <td>${kindSelect(ctx, "kind[]", row.kind || "PURCHASED", { className: "bom-kind", extra: 'data-bom-kind aria-label="หมวดและชนิดชิ้นงาน"' })}</td>
      <td>${ui.select("uom[]", UOM_OPTIONS(ctx), { value: row.uom || "pcs", className: "bom-uom", extra: 'data-native-select aria-label="หน่วยนับ"' })}</td>
      <td>${ui.input("qty[]", { type: "number", step: "any", min: 0, value: row.qty === "" || row.qty === undefined ? "" : String(Number(Number(row.qty).toPrecision(10))), className: "bom-qty", extra: 'data-bom-qty aria-label="ปริมาณต่อ 1 พ่อ"' })}<small class="rf-hint" data-bom-hint>${esc(isRb && suggestion ? `จากการตัด ${rules.fmtQty(suggestion)}` : "")}</small></td>
      <td>${ui.input("lineStep[]", { type: "number", step: "1", min: 1, max: 20, value: row.step ?? "", placeholder: "1", className: "bom-step", extra: 'aria-label="ขั้นที่ของพ่อที่ชิ้นนี้เข้า (ว่าง = ขั้นแรก)"' })}</td>
      <td>${ui.input("scrapPct[]", { type: "number", step: "any", min: 0, value: row.scrapPct ?? 0, className: "bom-scrap", extra: 'aria-label="% เผื่อเสีย"' })}</td>
      <td>${ui.input("lineNote[]", { value: row.note ?? "", className: "bom-note", extra: 'aria-label="หมายเหตุของบรรทัด"' })}</td>
      <td class="bom-cell-rubber${isRb ? "" : " is-hidden"}" data-bom-rubber>
        <div class="bom-rubber-grid">
          <label>สูตร${ui.input("compound[]", { value: r.compound ?? "", list: "bom-compound-list", className: "bom-mini" })}</label>
          <label>ตัด ซม.${ui.input("cutLengthCm[]", { type: "number", step: "any", value: r.cutLengthCm ?? "", className: "bom-mini", extra: "data-bom-cut" })}</label>
          <label>ชิ้น/เส้น${ui.input("pcsPerRoll[]", { type: "number", step: "any", value: r.pcsPerRoll ?? "", className: "bom-mini", extra: "data-bom-cut" })}</label>
          <label>SE/GR${ui.input("sePerGr[]", { type: "number", step: "any", value: r.sePerGr ?? "", className: "bom-mini", extra: "data-bom-cut" })}</label>
          <label>กก./เส้น${ui.input("kgPerRoll[]", { type: "number", step: "any", value: r.kgPerRoll ?? "", className: "bom-mini" })}</label>
          <label>กรัม/หน่วย${ui.input("weightG[]", { type: "number", step: "any", value: row.weightG ?? "", className: "bom-mini", extra: "data-bom-cut" })}</label>
        </div>
      </td>
      <td class="nowrap"><button class="btn rf-btn secondary small${noBom ? " is-hidden" : ""}" type="button" data-bom-add-child title="เพิ่มส่วนประกอบใต้ชิ้นนี้">+ ลูก</button> <button class="btn rf-btn secondary small" type="button" data-bom-remove aria-label="ลบบรรทัด">ลบ</button></td>
    </tr>`;
  }

  // ข้อความบอกที่มาของแถวในตาราง (แสดงครั้งเดียวใต้ปุ่ม "ตั้งต้นจาก") ใช้ทั้งตอนตั้งต้นจากสินค้าพี่น้องและตอนเลือก "ตั้งต้นจาก" เอง
  const sourceNoteOf = (source, code) => `ตั้งต้นจาก ${source.code} (${source.name}) แก้แล้วบันทึกเป็น ${code} โดยไม่กระทบตัวต้นแบบ`;
  // "ตั้งต้นจาก": แถวของต้นไม้ทั้งก้อนของ srcCode ที่จะใส่ในตารางของ targetCode (ชนิด targetKind) · ไม่เขียนข้อมูล บันทึกเมื่อกด "บันทึก BOM"
  // คืน { error } หรือ { rows, note, retired } · retired = ชิ้นที่เลิกใช้แล้วที่ saveBom จะปฏิเสธจริง: เป็นบรรทัดชั้นแรกใหม่ใต้ targetCode ที่ BOM ปัจจุบันของมันยังไม่มี
  // (ชิ้นเลิกใช้ที่อยู่ลึกกว่านั้นมาจาก BOM เดิมของพ่อของมันเอง บันทึกซ้ำได้)
  function copyPlan(ctx, srcCode, targetCode, targetKind, counter = { n: 0 }) {
    const code = ctx.rules.canonicalCode(srcCode);
    const source = itemOf(ctx, code);
    if (!code) return { error: "พิมพ์หรือเลือกรหัสที่จะใช้เป็นต้นแบบก่อน" };
    if (!source) return { error: `ไม่พบชิ้นงาน ${code}` };
    if (source.code === targetCode) return { error: "ตั้งต้นจากชิ้นงานเดียวกับที่กำลังสร้างไม่ได้" };
    if (source.active === false) return { error: `${source.code} เลิกใช้แล้ว เลือกเป็นต้นแบบไม่ได้` };
    if (ctx.helpers.NO_BOM_KINDS.includes(source.kind) || !approvedBomOf(ctx, source.code)) return { error: `${source.code} ยังไม่มี BOM ที่ใช้งาน` };
    const rows = editorRowsOf(ctx, source.code, "", 1, new Set([source.code]), counter);
    for (const row of rows.filter((entry) => entry.level === 1)) {
      const kindError = ctx.rules.childKindError(targetKind, row.kind);
      if (kindError) return { error: `${targetCode} รับ ${row.code} ไม่ได้: ${kindError}` };
    }
    if (rows.some((row) => row.code === targetCode)) return { error: `โครงสร้างของ ${source.code} มี ${targetCode} อยู่ข้างใต้ จะเป็นวงจร` };
    const targetLines = approvedBomOf(ctx, targetCode)?.lines ?? [];
    const refused = rows.filter((row) => row.level === 1 && row.inactive && !targetLines.some((line) => line.childCode === row.code)).map((row) => row.code);
    return { rows, note: sourceNoteOf(source, targetCode), retired: [...new Set(refused)] };
  }
  // "วางจาก Excel": อ่านข้อความ (rules.parseBomPaste) แล้วตรวจกับทะเบียนชิ้นงานว่าแต่ละบรรทัดเป็นชิ้นเดิม (known) ชิ้นใหม่ที่ต้องกรอกชื่อต่อ (new) หรือผิด (error)
  // parentKind = ชนิดของพ่อที่จะเพิ่มลูกใต้ · ancestors = รหัสของพ่อและบรรพบุรุษ (กันวงจร) · siblings = รหัสที่มีใต้พ่อนั้นในตารางแล้ว
  // compoundsUnder = จำนวนบรรทัดสูตรยาง (CP) ที่มีใต้พ่อนั้นในตารางแล้ว (ใช้เตือนเมื่อเส้นยางจะมีเกินหนึ่งสูตร)
  function pastePlan(ctx, text, { parentKind, ancestors = [], siblings = [], compoundsUnder = 0 }) {
    const { rules } = ctx;
    const parsed = rules.parseBomPaste(text, { isKnownCode: (code) => Boolean(itemOf(ctx, code)) });
    const above = new Set(ancestors);
    const present = new Set(siblings);
    const rows = parsed.rows.map((entry) => {
      const bad = (error) => ({ ...entry, status: "error", kind: "", warn: "", error });
      if (entry.error) return bad(entry.error);
      if (above.has(entry.code)) return bad("เป็นพ่อของแถวที่เพิ่มใต้ จะเป็นวงจร");
      if (present.has(entry.code)) return bad("มีในตารางแล้วใต้พ่อเดียวกัน");
      // ชิ้นที่ BOM ของมันมีพ่อ/บรรพบุรุษอยู่ข้างใต้ในชั้นใดก็ได้ จะเป็นวงจรเหมือนกัน (ตอนบันทึก normalizeLines ปฏิเสธด้วยกติกาเดียวกัน)
      const cycleAt = rules.reachedFrom(entry.code, above, (code) => approvedBomOf(ctx, code));
      if (cycleAt) return bad(`มี ${cycleAt} อยู่ข้างใต้ จะเป็นวงจร`);
      const item = itemOf(ctx, entry.code);
      if (item) {
        if (item.active === false) return bad("เลิกใช้แล้ว เพิ่มเป็นบรรทัดใหม่ไม่ได้");
        const kindError = rules.childKindError(parentKind, item.kind);
        if (kindError) return bad(kindError);
        return { ...entry, status: "known", item, kind: item.kind, uom: item.uom, name: item.name, error: "", warn: entry.uom && entry.uom !== item.uom ? `หน่วยในข้อมูล ${uomText(ctx, entry.uom)} ต่างจากชิ้นงาน ใช้ ${uomText(ctx, item.uom)}` : "" };
      }
      // รหัสที่ยังไม่มี: เดาชนิดเหมือนพิมพ์รหัสในตาราง (รหัสในรายการสูตรยางหรือใต้เส้นยาง = สูตรยาง) ผู้ใช้กรอกชื่อ/แก้ชนิดต่อในตาราง
      const compound = ctx.data.compounds.find((row) => row.code === entry.code);
      const guess = rules.kindOf({ code: entry.code, deptKind: "", pair: "" });
      const kind = compound || parentKind === "RB" ? "CP" : guess === "FG" ? "PURCHASED" : guess;
      const kindError = rules.childKindError(parentKind, kind);
      if (kindError) return bad(kindError);
      return { ...entry, status: "new", kind, uom: kind === "CP" ? "kg" : entry.uom || "pcs", name: entry.name || compound?.name || "", error: "", warn: "" };
    });
    // เส้นยางใช้สูตรยางได้สูตรเดียว (saveBom ปฏิเสธเมื่อบันทึก) จึงเตือนตั้งแต่ตอนดูตัวอย่าง
    const compounds = compoundsUnder + rows.filter((row) => row.status !== "error" && row.kind === "CP").length;
    const warning = parentKind === "RB" && compounds > 1 ? (compoundsUnder ? "เส้นยางนี้มีสูตรยางอยู่แล้ว ใช้ได้สูตรเดียว บันทึกไม่ผ่านถ้ามีหลายบรรทัด ลบบรรทัดเดิมหรือข้ามบรรทัดที่วางมา" : "เส้นยางใช้สูตรยางได้สูตรเดียว แต่วางสูตรยางมาหลายบรรทัด บันทึกไม่ผ่านจนกว่าจะเหลือบรรทัดเดียว") : "";
    return { header: parsed.header, truncated: parsed.truncated, rows, warning, addable: rows.filter((row) => row.status !== "error").length };
  }
  const pasteTableHtml = (ctx, plan) => {
    const { ui } = ctx;
    const badges = { known: ui.badge("good", "ชิ้นเดิม"), new: ui.badge("warn", "ชิ้นใหม่") };
    const body = plan.rows.map((row) => `<tr><td class="right">${esc(String(row.line))}</td><td>${ui.mono(row.code || "—")}</td><td>${row.status === "error" ? `${ui.badge("bad", "ข้าม")} <span class="small">${esc(row.error)}</span>` : `${badges[row.status]}${row.warn ? ` <span class="small muted">${esc(row.warn)}</span>` : ""}`}</td><td class="right">${esc(ctx.rules.fmtQty(row.qty))}</td><td class="nowrap">${esc(row.status === "error" ? "" : uomText(ctx, row.uom))}</td><td class="right">${esc(String(row.scrapPct || ""))}</td><td class="small">${esc(row.note)}</td></tr>`);
    return `${plan.header ? '<p class="small muted">ข้ามบรรทัดที่ 1 (ถือเป็นหัวตาราง)</p>' : ""}${plan.warning ? ui.callout("warn", plan.warning) : ""}${ui.table(["บรรทัด", "รหัส", "ผลการตรวจ", { label: "ปริมาณ", className: "right" }, "หน่วย", { label: "% เผื่อเสีย", className: "right" }, "หมายเหตุ"], body, { emptyText: "ยังไม่มีบรรทัดที่อ่านได้" })}${plan.truncated ? '<p class="small muted">อ่านเฉพาะ 500 บรรทัดแรก</p>' : ""}`;
  };
  pages.tools = { rbNoWoNote, editorRowsOf, copyPlan, pastePlan, purchaseOrdersOf: (ctx) => rfPurchaseOrdersOf(ctx), rfRecipes: (ctx) => rfRecipes(ctx), rfReady: (ctx) => rfReady(ctx), rfWake: (ctx) => rfWake(ctx) };

  pages.build = (ctx) => {
    const { data, ui, rules, user, params } = ctx;
    const canEdit = ctx.helpers.canPlan(user);
    const fgs = data.items.filter((item) => item.kind === "FG");
    const parsed = fgs.map((item) => ({ item, ...rules.parseFgCode(item.code) }));
    const bases = [...new Set(parsed.filter((entry) => entry.item.active !== false).map((entry) => entry.base))].sort();
    const base = String(params.get("base") ?? "").trim();
    const pkg = String(params.get("pkg") ?? "").trim().toUpperCase();
    const cs = String(params.get("cs") ?? "").trim().toUpperCase();
    const code = params.get("code") ? rules.canonicalCode(params.get("code")) : base ? rules.buildFgCode(base, pkg, cs) : "";
    const pkgOptions = [...new Set([...rules.PACKAGES, ...parsed.map((entry) => entry.pkg).filter(Boolean)])].map((value) => ({ value, label: `(${value})` }));
    const colorOptions = [...new Set([...rules.COLOR_SETS, ...parsed.map((entry) => entry.colorSet).filter(Boolean)])].map((value) => ({ value, label: value }));
    const current = code ? rules.parseFgCode(code) : { base, pkg, colorSet: cs };
    // หมวด / ชนิดของชิ้นที่จะสร้าง: ชิ้นที่มีอยู่แล้วใช้ชนิดของมัน · ชิ้นใหม่ตาม ?kind= (ไม่ระบุ = สินค้า FG)
    // สินค้าเลือกด้วยฐานรหัส + แพ็กเกจ + ชุดสี (ชีต ;}o) · ชนิดอื่นพิมพ์รหัสตรง ๆ ช่องเดียว
    const kindParam = String(params.get("kind") ?? "").trim().toUpperCase();
    const rootKind = (code ? itemOf(ctx, code)?.kind : null) ?? (rules.KINDS[kindParam] ? kindParam : "FG");
    const isFg = rootKind === "FG";
    const others = data.items.filter((entry) => entry.kind !== "FG" && entry.active !== false).sort((a, b) => a.code.localeCompare(b.code));
    const fgField = (label, control, opts = {}) => ui.field(label, control, { ...opts, className: `bom-pick-fg${isFg ? "" : " is-hidden"}` });
    const picker = ui.card(`<form novalidate class="bom-pick" data-bom-pick>
        <div class="rf-grid rf-g4">
          ${ui.field("หมวด / ชนิด", kindSelect(ctx, "kind", rootKind, { extra: 'data-bom-pick-kind aria-label="หมวดและชนิดของชิ้นที่จะสร้าง"' }), { required: true })}
          ${fgField("ฐานรหัสสินค้า", ui.input("base", { value: isFg ? current.base : "", list: "bom-base-list", required: isFg, placeholder: "เลือกหรือพิมพ์รหัสใหม่ เช่น MEGA-ST-01", extra: `autocapitalize="characters"${isFg ? "" : " disabled"}` }), { hint: esc(`มีอยู่ ${bases.length} ฐานรหัส พิมพ์รหัสใหม่เพื่อสร้างสินค้าใหม่`), required: true })}
          ${fgField("แพ็กเกจ", ui.select("pkg", pkgOptions, { value: isFg ? current.pkg : "", placeholder: "ไม่ระบุ", extra: isFg ? "" : "disabled" }))}
          ${fgField("ชุดสี", ui.select("cs", colorOptions, { value: isFg ? current.colorSet : "", placeholder: "ไม่ระบุ", extra: isFg ? "" : "disabled" }))}
          ${ui.field("รหัสชิ้นงาน", ui.input("code", { value: isFg ? "" : code, list: "bom-code-list", required: !isFg, placeholder: "เลือกหรือพิมพ์รหัสใหม่ เช่น SE-TP01-OR01-100-18-65", extra: `autocapitalize="characters"${isFg ? " disabled" : ""}` }), { className: `bom-pick-code${isFg ? " is-hidden" : ""}`, required: true })}
        </div>
        <datalist id="bom-base-list">${bases.map((value) => `<option value="${attr(value)}">${esc(parsed.find((entry) => entry.base === value).item.name.slice(0, 50))}</option>`).join("")}</datalist>
        <datalist id="bom-code-list">${others.map((entry) => `<option value="${attr(entry.code)}">${esc(`${rules.KINDS[entry.kind]?.label ?? entry.kind} · ${entry.name.slice(0, 50)}`)}</option>`).join("")}</datalist>
        <div class="rf-row"><button class="btn rf-btn" type="submit">เปิด</button></div>
      </form>`, { title: "1. เลือกหมวดและรหัส" });
    const bindPick = (rootNode) => {
      const form = rootNode.querySelector("[data-bom-pick]");
      if (!form) return;
      // สลับช่องตามหมวด: สินค้า = ฐานรหัส/แพ็กเกจ/ชุดสี · อื่น ๆ = รหัสชิ้นงาน (ช่องที่ซ่อนถูกปิด จึงไม่ติด required และไม่ถูกส่ง)
      const sync = () => {
        const fg = form.querySelector("[data-bom-pick-kind]")?.value === "FG";
        form.querySelectorAll(".bom-pick-fg").forEach((node) => node.classList.toggle("is-hidden", !fg));
        form.querySelectorAll(".bom-pick-code").forEach((node) => node.classList.toggle("is-hidden", fg));
        form.querySelectorAll(".bom-pick-fg input, .bom-pick-fg select").forEach((input) => { input.disabled = !fg; });
        const codeInput = form.querySelector('input[name="code"]');
        if (codeInput) { codeInput.disabled = fg; codeInput.required = !fg; }
        const baseInput = form.querySelector('input[name="base"]');
        if (baseInput) baseInput.required = fg;
      };
      form.querySelector("[data-bom-pick-kind]")?.addEventListener("change", sync);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (!ui.validateForm(event.currentTarget)) return;
        const values = new FormData(event.currentTarget);
        const kind = String(values.get("kind") ?? "FG");
        location.hash = kind === "FG"
          ? ctx.url("build", { base: String(values.get("base") ?? "").trim(), pkg: String(values.get("pkg") ?? ""), cs: String(values.get("cs") ?? "") })
          : ctx.url("build", { code: String(values.get("code") ?? "").trim(), kind });
      });
    };
    if (!code) {
      const recent = data.boms.filter((bom) => bom.status === "approved" && itemOf(ctx, bom.itemCode)?.kind === "FG").sort((a, b) => b.approvedAt - a.approvedAt).slice(0, 8);
      const html = `${head(ctx, "สร้าง BOM", "เลือกสินค้าแล้วแก้ส่วนประกอบทุกชั้นในตารางเดียว (SE → RB, PT → เม็ดพลาสติก, BG → ผ้า/ซิป, ของซื้อ) กด “บันทึก BOM” แล้วใช้ในใบสั่งผลิตได้ทันที ไม่ต้องอนุมัติ")}${picker}
        ${ui.card(ui.table(["สินค้า", "Rev", "บันทึกล่าสุด", ""], recent.map((bom) => `<tr><td>${ui.mono(bom.itemCode)}<div class="small muted">${esc(itemOf(ctx, bom.itemCode)?.name ?? "")}</div></td><td>Rev.${esc(String(bom.revision))}</td><td class="small">${esc(rules.fmtDateTime(bom.approvedAt))} ${esc(bom.approvedBy)}</td><td>${ui.link("เปิด", buildUrl(ctx, bom.itemCode), "btn rf-btn secondary small")}</td></tr>`), { emptyText: "ยังไม่มีสินค้าที่มี BOM" }), { title: "สินค้าที่แก้ล่าสุด", flush: true })}`;
      return { html, bind: bindPick };
    }
    const item = itemOf(ctx, code);
    const pageHead = head(ctx, "สร้าง BOM", "เลือกหมวดและรหัส → แก้ส่วนประกอบทุกชั้นในตารางเดียว → บันทึก ใช้ได้ทันที (เก็บเป็นฉบับแก้ไขย้อนดูได้)");
    const defaultUom = { FG: "set", RB: "rod", CP: "kg" }[rootKind] ?? "pcs";
    // วัตถุดิบ / สูตรยาง ไม่มีส่วนประกอบ: หน้านี้บันทึกเป็นชิ้นงานอย่างเดียว (ชิ้นที่มีแล้วแก้ได้ที่หน้าต่างชิ้นงาน)
    if (ctx.helpers.NO_BOM_KINDS.includes(rootKind)) {
      const label = rules.categoryOf(rootKind)?.label ?? rootKind; // หัวการ์ดบอกหมวด ชนิดอยู่ในช่องเลือกของขั้นที่ 1 แล้ว
      const body = item
        ? `<p>${ui.mono(item.code)} ${esc(item.name)} <span class="muted">· ${esc(uomText(ctx, item.uom))}</span></p>
           <div class="rf-row">${canEdit ? ui.openButton("แก้ข้อมูลชิ้นงาน", "itemEdit", { code: item.code }) : ""}${canEdit && rootKind === "CP" ? ui.openButton("ผูกสูตร RubberFlow", "compoundLink", { code: item.code }) : ""}${ui.link("ใช้ที่ไหนบ้าง / ประวัติ", ctx.url("items", { sel: item.code }), "btn rf-btn secondary")}</div>`
        : canEdit ? `<form novalidate id="bom-leaf-form" data-rf-form="saveItem" data-rf-success="บันทึกชิ้นงาน {result}" data-rf-args='{"create":true}'>
            <input type="hidden" name="code" value="${attr(code)}"><input type="hidden" name="kind" value="${attr(rootKind)}">
            <div class="rf-grid rf-g3">
              ${ui.field("รหัส", `<input class="input rf-input rf-mono" value="${attr(code)}" readonly>`)}
              ${ui.field("ชื่อ", ui.input("name", { required: true }), { required: true })}
              ${ui.field("หน่วยนับ", ui.select("uom", UOM_OPTIONS(ctx), { value: defaultUom, extra: "data-native-select" }))}
            </div>
            <div class="rf-row"><button class="btn rf-btn" type="submit">บันทึกชิ้นงาน</button></div>
          </form>` : ui.callout("warn", "บทบาทนี้ดูได้อย่างเดียว การสร้างชิ้นงานทำโดยฝ่ายวางแผนหรือผู้จัดการ");
      const note = rootKind === "CP" ? "สูตรยางไม่มีส่วนประกอบในระบบนี้ สูตร PHR อยู่ที่ RubberFlow · ใช้เป็นบรรทัดใต้เส้นยาง" : "วัตถุดิบไม่มีส่วนประกอบ · ใช้เป็นบรรทัดใน BOM ของสินค้าหรือ WIP";
      return { html: `${pageHead}${picker}${ui.card(`<p class="small muted">${esc(note)}</p>${body}`, { title: `2. ${esc(label)}` })}`, bind: bindPick };
    }
    let rows = [];
    let sourceNote = "";
    if (item) rows = editorRowsOf(ctx, item.code);
    else if (isFg) {
      const siblings = ctx.helpers.siblingsOf(data, current.base);
      const source = ctx.helpers.pickSibling(siblings, current.pkg, current.colorSet);
      if (source) { rows = editorRowsOf(ctx, source.code); sourceNote = sourceNoteOf(source, code); }
    }
    // เส้นยางมีส่วนประกอบได้เฉพาะสูตรยาง: แถวแรกตั้งเป็นสูตรยาง หน่วย กก.
    // มาจากปุ่มชิ้นที่ยังไม่มี BOM ของขั้นปล่อยผลิต (?focus=รหัสชิ้น&order=ใบ): ทำแถบสีที่แถวของชิ้นนั้น และบอกว่าชิ้นนี้อยู่ในสินค้าไหนของใบ (ตามลำดับรายการ) กดสลับได้
    const focus = params.get("focus") ? rules.canonicalCode(params.get("focus")) : "";
    // บันทึกแล้ว (ชิ้นนั้นมี BOM แล้ว) แถบสีหายไป เหลือลิงก์กลับไปคำนวณใหม่ที่ใบ
    const focusDone = Boolean(focus) && Boolean(approvedBomOf(ctx, focus));
    // แถบสีเฉพาะแถวแรกของชิ้นนั้น: ชิ้นเดียวกันที่อยู่หลายที่ในต้นไม้ต้องมีส่วนประกอบชุดเดียว ตารางขยายลูกไว้ที่แถวแรกอย่างเดียวอยู่แล้ว
    const focusRow = focus && !focusDone && canEdit ? rows.find((row) => row.code === focus) : null;
    if (focusRow) focusRow.focus = true;
    const focusOrder = focus ? data.orders.find((entry) => entry.id === params.get("order")) : null;
    const focusFgs = focusOrder ? rules.noBomInOrder(focusOrder).find((entry) => entry.code === focus)?.fgs ?? [] : [];
    // ลิงก์ของการ์ดนี้ (สลับสินค้า กลับไปใบ เปิดตารางของชิ้น) เปิดหน้าอื่น: ถ้าตารางมีการแก้ที่ยังไม่บันทึก ถามก่อน (bind ข้างล่าง)
    const navLink = (...args) => ui.link(...args).replace("<a", "<a data-bom-build-nav");
    const focusCard = focusDone && focusOrder ? ui.callout("good", `<strong class="rf-mono">${esc(focus)}</strong> มี BOM แล้ว · ${navLink(`กลับไปคำนวณใหม่ที่ขั้น 2 ของใบ ${focusOrder.id}`, ctx.url("orders", { sel: focusOrder.id }))}`) : focus && canEdit && !focusDone && !focusRow ? ui.callout("warn", `ไม่พบ <strong class="rf-mono">${esc(focus)}</strong> ในตารางของ ${esc(code)} (ชั้นลึกเกินที่ตารางแสดง หรือ BOM ถูกแก้หลังคำนวณ) · ${navLink(`เปิดตารางของ ${focus}`, buildUrl(ctx, focus))}`) : focusRow ? ui.callout("info",`<div><strong class="rf-mono">${esc(focus)}</strong> ยังไม่มี BOM แถวของชิ้นนี้ในตารางข้างล่างมีแถบสี กด “+ เพิ่มส่วนประกอบใต้ชิ้นนี้” ที่แถวนั้น แล้วกดบันทึก BOM</div>${focusFgs.length > 1 ? `<div class="rf-row bom-nobom-links"><span>ชิ้นนี้อยู่ในสินค้าของใบ ${esc(focusOrder.id)}:</span>${focusFgs.map((entry) => (entry.fgCode === code ? `<span class="btn rf-btn small rf-mono" aria-current="page">${esc(`${entry.itemNo}. ${entry.fgCode}`)}</span>` : navLink(`${entry.itemNo}. ${entry.fgCode}`, ctx.url("build", { code: entry.fgCode, focus, order: focusOrder.id }), "btn rf-btn secondary small rf-mono"))).join("")}</div>` : ""}${focusOrder ? `<div class="bom-nobom-links">${navLink(`← กลับไปใบสั่งผลิต ${focusOrder.id}`, ctx.url("orders", { sel: focusOrder.id, step: "3" }))}</div>` : ""}`) : "";
    if (!rows.length) rows = [{ id: "r1", parentId: "", level: 1, code: "", kind: rootKind === "RB" ? "CP" : "PURCHASED", name: "", uom: rootKind === "RB" ? "kg" : "pcs", qty: "", scrapPct: 0, note: "", weightG: "", rubber: {}, existing: false, usedIn: 0 }];
    const bom = item ? approvedBomOf(ctx, item.code) : null;
    const noun = isFg ? "สินค้า" : "ชิ้นงาน";
    const itemCard = ui.card(`<input type="hidden" name="itemKind" value="${attr(rootKind)}">
      <div class="rf-grid rf-g3">
        ${ui.field(`รหัส${noun}`, `<input class="input rf-input rf-mono" value="${attr(code)}" readonly>`)}
        ${ui.field(`ชื่อ${noun}`, ui.input("itemName", { value: item?.name ?? "", required: true, placeholder: isFg ? "เช่น ตอปิโดยาง TP-01 แพ็กถุง ชุดสี Y" : "" }), { required: true })}
        ${ui.field(isFg ? "หน่วยขาย" : "หน่วยนับ", ui.select("itemUom", UOM_OPTIONS(ctx), { value: item?.uom ?? defaultUom, extra: "data-native-select" }))}
      </div>
      ${item ? `<div class="small muted">${esc(`แผนกเจ้าของ ${item.ownerDept}${bom ? ` · BOM ปัจจุบัน Rev.${bom.revision} บันทึก ${rules.fmtDateTime(bom.approvedAt)} โดย ${bom.approvedBy}` : " · ยังไม่มี BOM"}`)} · ${ui.link("ประวัติฉบับแก้ไข", ctx.url("items", { sel: item.code }))}</div>` : ui.callout("info", `<strong>${esc(code)}</strong> ยังไม่มีในทะเบียน บันทึกแล้วระบบสร้าง${esc(noun)}ใหม่ให้`)}`, { title: `2. ${noun}`, className: "bom-item-card" });
    const tableHead = `<thead><tr><th>ชั้น / รหัส</th><th>ชื่อ</th><th title="สินค้า · WIP (ชิ้นที่ผลิตเองระหว่างทาง) · วัตถุดิบ (ของซื้อ) · สูตรยาง (ใส่ใต้เส้นยาง หน่วย กก.)">หมวด / ชนิด</th><th>หน่วย</th><th>ปริมาณต่อ 1 พ่อ</th><th title="ขั้นผลิตของพ่อที่ชิ้นนี้เข้า 1–20 (ว่าง = ขั้นแรก) · มุมมองลำดับผลิตของหน้าโครงสร้างสินค้าเรียงวัตถุดิบตามเลขนี้">ขั้นที่</th><th>% เผื่อเสีย</th><th>หมายเหตุ</th><th>ข้อมูลยาง (RB)</th><th></th></tr></thead>`;
    const templateRow = editorRowHtml(ctx, { id: "__ID__", parentId: "__PARENT__", level: 1, code: "", kind: "PURCHASED", name: "", uom: "pcs", qty: "", scrapPct: 0, note: "", weightG: "", rubber: {}, existing: false, usedIn: 0 });
    // ตั้งต้นจากชิ้นอื่น (สินค้า/WIP ใดก็ได้ที่มี BOM ที่ใช้งาน) และวางหลายบรรทัดจาก Excel: ช่องที่ไม่มี name ไม่ถูกส่งไปกับฟอร์ม
    const withBom = new Set(data.boms.filter((entry) => entry.status === "approved").map((entry) => entry.itemCode));
    const copyable = data.items.filter((entry) => entry.code !== code && entry.active !== false && !ctx.helpers.NO_BOM_KINDS.includes(entry.kind) && withBom.has(entry.code)).sort((a, b) => a.code.localeCompare(b.code));
    const toolsHtml = canEdit ? `<datalist id="bom-copy-list">${copyable.map((entry) => `<option value="${attr(entry.code)}">${esc(`${rules.KINDS[entry.kind]?.label ?? entry.kind} · ${entry.name.slice(0, 50)}`)}</option>`).join("")}</datalist>
        <div class="rf-row bom-tools">
          <label class="small" for="bom-copy-src">ตั้งต้นจาก</label>
          <input class="input rf-input bom-copy-src" id="bom-copy-src" list="bom-copy-list" placeholder="รหัสสินค้า/ชิ้นงานที่มี BOM" autocapitalize="characters" autocomplete="off" data-bom-copy-src>
          <button class="btn rf-btn secondary small" type="button" data-bom-copy>โหลดโครงสร้าง</button>
          <button class="btn rf-btn secondary small" type="button" data-bom-paste-toggle aria-expanded="false" aria-controls="bom-paste-panel">วางจาก Excel</button>
        </div>
        <div class="small muted" data-bom-source>${esc(sourceNote)}</div>
        <div class="bom-paste is-hidden" id="bom-paste-panel" data-bom-paste>
          <textarea class="textarea rf-textarea bom-paste-text" rows="5" data-bom-paste-text aria-label="วางข้อมูลจาก Excel: รหัส ปริมาณ หน่วย % เผื่อเสีย หมายเหตุ (มีแถวหัวหรือไม่ก็ได้)" placeholder="วางที่นี่ (คัดลอกเซลล์จาก Excel): รหัส | ปริมาณ | หน่วย | % เผื่อเสีย | หมายเหตุ"></textarea>
          <label class="small">เพิ่มใต้ <select class="select rf-select bom-paste-parent" data-bom-paste-parent data-native-select aria-label="เพิ่มเป็นส่วนประกอบใต้แถวไหน"></select></label>
          <div data-bom-paste-preview></div>
          <div class="rf-row"><button class="btn rf-btn small" type="button" data-bom-paste-add disabled>เพิ่มในตาราง</button><button class="btn rf-btn secondary small" type="button" data-bom-paste-close>ปิด</button></div>
        </div>` : "";
    const editor = `<form novalidate id="bom-tree-form" class="bom-editor" data-rf-form="saveBomTree" data-rf-success="{result}">
      <input type="hidden" name="code" value="${attr(code)}">
      <datalist id="bom-item-list">${data.items.filter((entry) => entry.code !== code && entry.active !== false && entry.kind !== "FG").map((entry) => `<option value="${attr(entry.code)}">${esc(`${rules.KINDS[entry.kind]?.label ?? entry.kind} · ${entry.name.slice(0, 50)}`)}</option>`).join("")}</datalist>
      <datalist id="bom-compound-list">${data.compounds.map((entry) => `<option value="${attr(entry.code)}">${esc(entry.name)}</option>`).join("")}</datalist>
      ${itemCard}
      ${noteCard(ui, "วิธีใส่ปริมาณและลำดับบรรทัด", `<p class="small muted">ปริมาณ = จำนวนลูกต่อ 1 หน่วยของพ่อ (ชั้นแรกต่อ 1 ${esc(uomText(ctx, item?.uom ?? defaultUom))} ของ${esc(noun)}) · RB ใต้ SE: ใส่ข้อมูลการตัดแล้วระบบแนะนำอัตราส่วน 1/(ชิ้นต่อเส้น × SE ต่อ GR) · สูตรยางใต้ RB: ปริมาณเป็น กก. ต่อเส้น (ว่าง = ใช้ กก./เส้น ของเส้นยาง) · บันทึกตามลำดับในตาราง (ลากย้ายข้ามแผนกได้) · พิมพ์รหัสที่ยังไม่มี = สร้างชิ้นใหม่ (ระบุชนิด ชื่อ หน่วย)</p>`, `
        ${toolsHtml}
        <div class="table-wrap"><table class="rf-table bom-tree-table">${tableHead}<tbody data-bom-rows>${rows.map((row) => editorRowHtml(ctx, row)).join("")}</tbody></table></div>
        <template data-bom-row>${templateRow}</template>
        <div class="rf-row"><button class="btn rf-btn secondary small" type="button" data-bom-add-root>+ เพิ่มส่วนประกอบชั้นแรก</button><label class="small bom-drag-option" title="ปิดไว้ = ย้ายเฉพาะแถวนั้น ลูกเดิมขึ้นไปอยู่กับพ่อเดิม · ลาก ⋮⋮ ไปทางขวา/ซ้ายแล้วปล่อย = ย่อเข้าเป็นลูกของแถวบน / ดึงออกหนึ่งชั้น"><input type="checkbox" data-drag-with-children> ลากพร้อมส่วนประกอบข้างใต้</label></div>
        ${ui.field("หมายเหตุของการแก้ครั้งนี้", ui.input("note", { placeholder: "เช่น เปลี่ยนความยาวตัดลูกตอปิโด" }))}`, { title: "3. ส่วนประกอบทุกชั้น" })}
      <div class="rf-row bom-actions">${canEdit ? '<button class="btn rf-btn" type="submit" form="bom-tree-form">บันทึก BOM</button>' : ui.callout("warn", "บทบาทนี้ดูได้อย่างเดียว การสร้าง/แก้ BOM ทำโดยฝ่ายวางแผนหรือผู้จัดการ")}${isFg && item && bom && canEdit ? ui.openButton("ใช้ในใบสั่งผลิต", "useInOrder", { code: item.code }) : ""}${item ? ui.link("ดูต้นไม้ทุกชั้น", ctx.url("items", { sel: item.code }), "btn rf-btn secondary") : ""}</div>
    </form>`;
    const html = `${pageHead}${picker}${focusCard}${editor}`;
    const bind = (rootNode) => {
      bindPick(rootNode);
      const focused = rootNode.querySelector("tr.bom-row.is-focus");
      if (focused) requestAnimationFrame(() => focused.scrollIntoView({ block: "center", behavior: "auto" }));
      // ปุ่ม "+ ลูก" อยู่คอลัมน์ขวาสุดของตารางกว้าง: ปุ่มที่ช่องรหัสของแถวที่มีแถบสีกดแทนกันได้
      rootNode.querySelectorAll("[data-bom-focus-add]").forEach((button) => button.addEventListener("click", () => button.closest("tr")?.querySelector("[data-bom-add-child]")?.click()));
      // สลับไปสินค้าอื่นของใบ / กลับไปใบ: ตารางที่ต่างจากตอนเปิด (ค่า แถวที่เพิ่ม ลบ หรือย้าย) ยังไม่บันทึก = ถามก่อนทิ้ง
      // หยุดการเปิดลิงก์ทันที (ตัดสินหลัง await ไม่ได้) แล้วไปเองเมื่อยืนยัน · ไม่ใช้ blur (กติกา iPhone)
      const treeForm = rootNode.querySelector("#bom-tree-form");
      const treeState = () => JSON.stringify([...(treeForm?.querySelectorAll("input[name], select[name], textarea[name]") ?? [])].map((field) => [field.name, field.type === "checkbox" ? field.checked : field.value]));
      const openedState = treeState();
      rootNode.querySelectorAll("[data-bom-build-nav]").forEach((link) => link.addEventListener("click", async (event) => {
        if (treeState() === openedState) return;
        event.preventDefault();
        const href = link.getAttribute("href");
        if (await confirmDialog({ title: "ทิ้งการแก้ไขที่ยังไม่บันทึก?", message: "ตาราง BOM มีการแก้ที่ยังไม่ได้บันทึก ถ้าเปิดหน้าอื่นตอนนี้การแก้จะหายไป (กด “บันทึก BOM” ก่อนถ้าต้องการเก็บไว้)", confirmLabel: "ทิ้งการแก้ไข", danger: true })) location.hash = href;
      }));
      const tbody = rootNode.querySelector("[data-bom-rows]");
      const template = rootNode.querySelector("template[data-bom-row]");
      if (!tbody) return;
      let seq = 0;
      const rowsOf = () => [...tbody.querySelectorAll("tr[data-row]")];
      const descendants = (id) => {
        const all = rowsOf();
        const parentOf = Object.fromEntries(all.map((tr) => [tr.dataset.row, tr.dataset.parent]));
        return all.filter((tr) => { let p = tr.dataset.parent; while (p) { if (p === id) return true; p = parentOf[p] ?? ""; } return false; });
      };
      const rowById = (id) => (id ? rowsOf().find((row) => row.dataset.row === id) ?? null : null);
      const paintRow = (tr) => {
        const kind = tr.querySelector("[data-bom-kind]")?.value;
        tr.querySelector("[data-bom-rubber]")?.classList.toggle("is-hidden", kind !== "RB");
        tr.querySelector("[data-bom-add-child]")?.classList.toggle("is-hidden", ctx.helpers.NO_BOM_KINDS.includes(kind));
        // สูตรยางใต้เส้นยาง: ปริมาณตั้งต้น = กก./เส้น ของเส้นยางพ่อ (ช่องว่างเท่านั้น ไม่ทับค่าที่กรอก)
        if (kind === "CP") {
          const parent = rowById(tr.dataset.parent);
          const kgPerRod = parent?.querySelector("[data-bom-kind]")?.value === "RB" ? Number(parent.querySelector('input[name="kgPerRoll[]"]')?.value) || 0 : 0;
          const hint = tr.querySelector("[data-bom-hint]");
          const qty = tr.querySelector("[data-bom-qty]");
          if (hint) hint.textContent = kgPerRod ? `จาก กก./เส้น ${rules.fmtQty(kgPerRod)}` : "";
          if (qty && !qty.value && kgPerRod) qty.value = String(kgPerRod);
          return;
        }
        if (kind === "RB") {
          const num = (selector) => Number(tr.querySelector(selector)?.value) || 0;
          const suggested = rules.rbPerSe({ pcsPerRoll: num('input[name="pcsPerRoll[]"]'), sePerGr: num('input[name="sePerGr[]"]') || 1, uom: tr.querySelector('select[name="uom[]"]')?.value, weightG: num('input[name="weightG[]"]') });
          const hint = tr.querySelector("[data-bom-hint]");
          const qty = tr.querySelector("[data-bom-qty]");
          if (hint) hint.textContent = suggested ? `จากการตัด ${rules.fmtQty(suggested)}` : "";
          if (qty && !qty.value && suggested) qty.value = String(Math.round(suggested * 1e6) / 1e6);
        }
      };
      const wire = (tr) => {
        tr.querySelector("[data-bom-code]")?.addEventListener("change", (event) => {
          const found = itemOf(ctx, event.target.value);
          const flag = tr.querySelector("[data-bom-flag]");
          if (found) {
            event.target.value = found.code;
            tr.querySelector('input[name="name[]"]').value = found.name;
            tr.querySelector('select[name="kind[]"]').value = found.kind;
            tr.querySelector('select[name="uom[]"]').value = found.uom;
            tr.querySelector('input[name="weightG[]"]').value = found.weightG || "";
            const r = found.rubber ?? {};
            for (const key of ["compound", "cutLengthCm", "pcsPerRoll", "sePerGr", "kgPerRoll"]) { const input = tr.querySelector(`input[name="${key}[]"]`); if (input) input.value = r[key] ?? ""; }
            tr.classList.remove("is-new");
            const used = whereUsed(ctx, found.code).length;
            if (flag) flag.textContent = used ? `ใช้ร่วมกับสินค้าอื่น ${used} รายการ (แก้แล้วมีผลทุกสินค้า)` : "";
          } else if (event.target.value.trim()) {
            tr.classList.add("is-new");
            // รหัสที่อยู่ในรายการสูตรยาง = สูตรยาง (ชื่อตามรายการ หน่วย กก.) · อื่น ๆ เดาจากรหัสเหมือนตอนนำเข้า
            const compound = data.compounds.find((entry) => entry.code === rules.canonicalCode(event.target.value));
            const guess = compound ? "CP" : rules.kindOf({ code: event.target.value, deptKind: "", pair: "" });
            tr.querySelector('select[name="kind[]"]').value = guess === "FG" ? "PURCHASED" : guess;
            if (compound) {
              const name = tr.querySelector('input[name="name[]"]');
              if (name && !name.value) name.value = compound.name;
              tr.querySelector('select[name="uom[]"]').value = "kg";
            }
            if (flag) flag.textContent = "ชิ้นใหม่";
          }
          // เปลี่ยนรหัสของแถว = เปลี่ยนชิ้น: ลูกเดิมเป็นของชิ้นเก่า จึงแทนด้วยส่วนประกอบของชิ้นใหม่ (ถ้ามี) ไม่ปล่อยให้ลูกเก่าไปเขียนทับ BOM ของชิ้นใหม่
          replaceChildren(tr, found);
          paintRow(tr);
        });
        tr.querySelector("[data-bom-kind]")?.addEventListener("change", (event) => {
          // เปลี่ยนเป็นสูตรยางในแถวใหม่: หน่วยตั้งต้นเป็นกิโลกรัม
          if (event.target.value === "CP" && tr.classList.contains("is-new")) tr.querySelector('select[name="uom[]"]').value = "kg";
          paintRow(tr);
        });
        tr.querySelectorAll("[data-bom-cut], select[name=\"uom[]\"]").forEach((input) => input.addEventListener("input", () => paintRow(tr)));
        // กก./เส้น ของเส้นยางเปลี่ยน: แถวสูตรยางข้างใต้คำนวณคำแนะนำใหม่
        tr.querySelector('input[name="kgPerRoll[]"]')?.addEventListener("input", () => descendants(tr.dataset.row).forEach((row) => { if (row.querySelector("[data-bom-kind]")?.value === "CP") paintRow(row); }));
        tr.querySelector("[data-bom-remove]")?.addEventListener("click", () => { descendants(tr.dataset.row).forEach((row) => row.remove()); tr.remove(); if (!rowsOf().length) addRow("", 1); });
        tr.querySelector("[data-bom-add-child]")?.addEventListener("click", () => addRow(tr.dataset.row, Number(tr.dataset.level) + 1, tr));
      };
      const replaceChildren = (tr, item) => {
        descendants(tr.dataset.row).forEach((row) => row.remove());
        if (!item || ctx.helpers.NO_BOM_KINDS.includes(item.kind) || !approvedBomOf(ctx, item.code)) return;
        seq += 1;
        const rows = editorRowsOf(ctx, item.code, tr.dataset.row, Number(tr.dataset.level) + 1, new Set([item.code]), { n: seq * 1000 });
        if (!rows.length) return;
        tr.insertAdjacentHTML("afterend", rows.map((row) => editorRowHtml(ctx, { ...row, id: `c${row.id}`, parentId: row.parentId === tr.dataset.row ? row.parentId : `c${row.parentId}` })).join(""));
        let node = tr.nextElementSibling;
        for (let i = 0; i < rows.length && node; i += 1, node = node.nextElementSibling) wire(node);
      };
      const addRow = (parentId, level, afterRow = null) => {
        if (!template) return;
        seq += 1;
        const id = `n${Date.now().toString(36)}${seq}`;
        const html = template.innerHTML.replaceAll("__ID__", id).replaceAll("__PARENT__", parentId).replace('data-level="1"', `data-level="${level}"`).replace("bom-lv bom-lv-1", `bom-lv bom-lv-${Math.min(level, 6)}`);
        const anchor = afterRow ? (descendants(afterRow.dataset.row).at(-1) ?? afterRow) : null;
        if (anchor) anchor.insertAdjacentHTML("afterend", html); else tbody.insertAdjacentHTML("beforeend", html);
        const tr = anchor ? anchor.nextElementSibling : tbody.lastElementChild;
        if (!tr) return;
        wire(tr);
        // ลูกของเส้นยางเป็นได้แค่สูตรยาง: ตั้งชนิดและหน่วยให้เลย
        if (afterRow?.querySelector("[data-bom-kind]")?.value === "RB") {
          tr.querySelector('select[name="kind[]"]').value = "CP";
          tr.querySelector('select[name="uom[]"]').value = "kg";
          paintRow(tr);
        }
        tr.querySelector("[data-bom-code]")?.focus?.();
      };
      rowsOf().forEach(wire);
      const withChildren = rootNode.querySelector("[data-drag-with-children]");
      treeRowsDrag(tbody, { rows: rowsOf, descendants, withChildren: () => Boolean(withChildren?.checked), canHaveChildren: (tr) => !ctx.helpers.NO_BOM_KINDS.includes(tr.querySelector("[data-bom-kind]")?.value) });
      rootNode.querySelector("[data-bom-add-root]")?.addEventListener("click", () => addRow("", 1));

      // ---------- ตั้งต้นจากชิ้นอื่น: โหลดต้นไม้ทั้งก้อนลงตาราง (ยังไม่บันทึก) ----------
      const sourceNode = rootNode.querySelector("[data-bom-source]");
      const copySrc = rootNode.querySelector("[data-bom-copy-src]");
      const nameOf = (tr) => String(tr.querySelector('input[name="name[]"]')?.value ?? "").trim();
      const hasContent = () => rowsOf().some((tr) => String(tr.querySelector("[data-bom-code]")?.value ?? "").trim() || nameOf(tr));
      const copyFrom = async () => {
        seq += 1;
        const plan = copyPlan(ctx, copySrc?.value, code, rootKind, { n: seq * 1000 });
        if (plan.error) { showToast(plan.error, "error"); return; }
        const from = rules.canonicalCode(copySrc?.value);
        if (hasContent() && !(await confirmDialog({ title: `แทนที่แถวในตารางด้วยโครงสร้างของ ${from}?`, message: "แถวที่อยู่ในตารางตอนนี้จะหายไป ยังไม่มีอะไรถูกบันทึกจนกว่าจะกด “บันทึก BOM”", confirmLabel: "แทนที่" }))) return;
        tbody.innerHTML = plan.rows.map((row) => editorRowHtml(ctx, row)).join("");
        rowsOf().forEach(wire);
        if (sourceNode) sourceNode.textContent = plan.note;
        if (copySrc) copySrc.value = "";
        if (plan.retired.length) showToast(`โหลดแล้ว แต่ ${plan.retired.join(", ")} เลิกใช้แล้ว เพิ่มเป็นบรรทัดใหม่ของ ${code} ไม่ได้ ต้องลบบรรทัดนั้นก่อนบันทึก`, "error");
        else showToast(`โหลดโครงสร้างของ ${from} แล้ว ยังไม่ได้บันทึก`);
      };
      rootNode.querySelector("[data-bom-copy]")?.addEventListener("click", copyFrom);
      // Enter ในช่องนี้ = โหลด (ไม่ให้ฟอร์มส่งบันทึกทั้งหน้า)
      copySrc?.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); copyFrom(); } });

      // ---------- วางจาก Excel: ตรวจและดูตัวอย่างก่อนเพิ่มเป็นแถวในตาราง ----------
      const panel = rootNode.querySelector("[data-bom-paste]");
      const pasteText = rootNode.querySelector("[data-bom-paste-text]");
      const pasteParent = rootNode.querySelector("[data-bom-paste-parent]");
      const pastePreview = rootNode.querySelector("[data-bom-paste-preview]");
      const pasteAdd = rootNode.querySelector("[data-bom-paste-add]");
      const toggle = rootNode.querySelector("[data-bom-paste-toggle]");
      const codeOf = (tr) => rules.canonicalCode(tr.querySelector("[data-bom-code]")?.value);
      const kindOfRow = (tr) => tr.querySelector("[data-bom-kind]")?.value ?? "";
      // พ่อที่เลือก: ว่าง = ชั้นแรกของชิ้นที่กำลังสร้าง · ไม่ว่าง = แถวนั้น (เพิ่มเป็นลูก ต่อท้ายลูกเดิม)
      const parentOptions = () => {
        const keep = pasteParent?.value ?? "";
        const options = [`<option value="">ชั้นแรก (ใต้ ${esc(code)})</option>`, ...rowsOf().filter((tr) => !ctx.helpers.NO_BOM_KINDS.includes(kindOfRow(tr))).map((tr) => `<option value="${attr(tr.dataset.row)}">${esc(`${"· ".repeat(Math.max(0, Number(tr.dataset.level) - 1))}${codeOf(tr) || "(แถวใหม่)"}`)}</option>`)];
        if (pasteParent) { pasteParent.innerHTML = options.join(""); if (rowById(keep)) pasteParent.value = keep; }
      };
      const pasteContext = () => {
        const parent = rowById(pasteParent?.value ?? "");
        const ancestors = [code];
        for (let node = parent; node; node = rowById(node.dataset.parent)) ancestors.push(codeOf(node));
        const siblings = rowsOf().filter((tr) => tr.dataset.parent === (parent?.dataset.row ?? "")).map(codeOf).filter(Boolean);
        const compoundsUnder = rowsOf().filter((tr) => tr.dataset.parent === (parent?.dataset.row ?? "") && kindOfRow(tr) === "CP").length;
        return { parent, parentKind: parent ? kindOfRow(parent) : rootKind, ancestors, siblings, compoundsUnder };
      };
      let pasted = null;
      const paintPreview = () => {
        const text = String(pasteText?.value ?? "");
        const base = pasteContext();
        pasted = text.trim() ? { ...base, plan: pastePlan(ctx, text, base) } : null;
        if (pastePreview) pastePreview.innerHTML = pasted ? pasteTableHtml(ctx, pasted.plan) : "";
        if (pasteAdd) {
          pasteAdd.disabled = !pasted || !pasted.plan.addable;
          const skipped = pasted ? pasted.plan.rows.length - pasted.plan.addable : 0;
          pasteAdd.textContent = pasted?.plan.addable ? `เพิ่ม ${pasted.plan.addable} แถวในตาราง${skipped ? ` (ข้าม ${skipped})` : ""}` : "เพิ่มในตาราง";
        }
      };
      const setPanel = (open) => {
        panel?.classList.toggle("is-hidden", !open);
        toggle?.setAttribute("aria-expanded", String(open));
        if (open) { parentOptions(); paintPreview(); pasteText?.focus?.(); }
      };
      toggle?.addEventListener("click", () => setPanel(panel?.classList.contains("is-hidden") ?? false));
      rootNode.querySelector("[data-bom-paste-close]")?.addEventListener("click", () => setPanel(false));
      pasteText?.addEventListener("input", paintPreview);
      pasteParent?.addEventListener("change", paintPreview);
      pasteAdd?.addEventListener("click", () => {
        if (!pasted?.plan.addable) return;
        // ตารางอาจเปลี่ยนตั้งแต่วาดตัวอย่าง (ลบแถวพ่อ แก้รหัส/ชนิด): ตรวจพ่อกับกฎวงจร/ชนิดกับตารางตอนนี้ ถ้าต่างจากที่แสดง วาดตัวอย่างใหม่ให้ดูก่อน ไม่แทรกลงแถวที่ไม่อยู่แล้ว
        const shown = pasted;
        const signature = (entry) => JSON.stringify(entry.plan.rows.map((row) => [row.code, row.status, row.error]));
        const parentGone = Boolean(shown.parent) && !rowsOf().includes(shown.parent);
        const fresh = parentGone ? null : (() => { const base = pasteContext(); return { ...base, plan: pastePlan(ctx, String(pasteText?.value ?? ""), base) }; })();
        if (!fresh || fresh.parent !== shown.parent || signature(fresh) !== signature(shown)) {
          showToast(parentGone ? "แถวที่เลือกถูกลบไปแล้ว ตรวจรายการและเลือกแถวใหม่อีกครั้ง" : "ตารางเปลี่ยนไปตั้งแต่ตรวจรายการ ตรวจรายการใหม่อีกครั้งก่อนเพิ่ม", "error");
          parentOptions();
          paintPreview();
          return;
        }
        pasted = fresh;
        const { parent, plan } = fresh;
        const level = parent ? Number(parent.dataset.level) + 1 : 1;
        const parentId = parent?.dataset.row ?? "";
        // แถวว่างที่ไม่มีลูก (เช่นแถวตั้งต้นของชิ้นใหม่) ไม่ต้องเก็บไว้ · ลบก่อนหาตำแหน่งแทรก
        rowsOf().filter((tr) => parent !== tr && !codeOf(tr) && !nameOf(tr) && !descendants(tr.dataset.row).length).forEach((tr) => tr.remove());
        const htmlRows = [];
        for (const entry of plan.rows.filter((row) => row.status !== "error")) {
          seq += 1;
          const id = `p${Date.now().toString(36)}${seq}`;
          const item = entry.item;
          htmlRows.push(editorRowHtml(ctx, { id, parentId, level, code: entry.code, kind: entry.kind, name: entry.name, uom: entry.uom, qty: entry.qty, step: "", scrapPct: entry.scrapPct, note: entry.note, weightG: item?.weightG || "", rubber: item?.rubber ?? {}, existing: Boolean(item), usedIn: item ? whereUsed(ctx, item.code).length : 0, inactive: false }));
          // ชิ้นเดิมที่มี BOM: ลูกของมันตามมาในตารางเหมือนพิมพ์รหัสเอง
          if (item && !ctx.helpers.NO_BOM_KINDS.includes(item.kind) && approvedBomOf(ctx, item.code)) {
            const children = editorRowsOf(ctx, item.code, id, level + 1, new Set([item.code, ...fresh.ancestors]), { n: seq * 1000 });
            children.forEach((row) => htmlRows.push(editorRowHtml(ctx, { ...row, id: `c${id}${row.id}`, parentId: row.parentId === id ? id : `c${id}${row.parentId}` })));
          }
        }
        const before = new Set(rowsOf());
        const anchor = parent ? (descendants(parent.dataset.row).at(-1) ?? parent) : null;
        if (anchor) anchor.insertAdjacentHTML("afterend", htmlRows.join("")); else tbody.insertAdjacentHTML("beforeend", htmlRows.join(""));
        const added = rowsOf().filter((tr) => !before.has(tr));
        added.forEach(wire);
        added.forEach(paintRow);
        const created = plan.rows.filter((row) => row.status === "new").length;
        showToast(`เพิ่ม ${plan.addable} แถว${parent ? ` ใต้ ${codeOf(parent) || "แถวที่เลือก"}` : "เป็นส่วนประกอบชั้นแรก"}${created ? ` · ชิ้นใหม่ ${created} แถว กรอกชื่อและตรวจชนิดก่อนบันทึก` : ""} ยังไม่ได้บันทึก`);
        if (pasteText) pasteText.value = "";
        setPanel(false);
        added[0]?.scrollIntoView?.({ block: "center" });
      });
    };
    return { html, bind };
  };

  // dialog: ใส่สินค้าที่เพิ่งบันทึกลงใบสั่งผลิตที่ยังเป็นร่าง
  dialogs.useInOrder = (ctx, { code }) => {
    const { ui, data } = ctx;
    const item = itemOf(ctx, code);
    if (!item) return null;
    const drafts = data.orders.filter((order) => order.status === "draft");
    const body = drafts.length ? `<form novalidate id="bom-use-form" data-rf-form="addOrderItem" data-rf-args="${attr(JSON.stringify({ fgCode: item.code }))}" data-rf-success="${attr(`เพิ่ม ${item.code} ในใบแล้ว`)}">
      ${ui.field("ใบสั่งผลิต (ร่าง)", ui.select("orderId", drafts.map((order) => ({ value: order.id, label: `${order.id} · ${order.customer} (${order.items.length} สินค้า)` })), {}), { required: true })}
      ${ui.field("จำนวนสั่ง", ui.input("qty", { type: "number", step: "any", min: 1, required: true }), { required: true })}
    </form>` : ui.callout("warn", `ยังไม่มีใบสั่งผลิตที่เป็นร่าง ${ui.link("เปิดใบใหม่ที่เมนูใบสั่งผลิต", ctx.url("orders"))}`);
    return { html: ui.dialog("useInOrder", `ใช้ ${item.code} ในใบสั่งผลิต`, body, { footer: `${ui.closeButton()}${drafts.length ? '<button class="btn rf-btn" type="submit" form="bom-use-form">เพิ่มในใบ</button>' : ""}` }) };
  };

  // ---------- ค้นหาชิ้นงาน / ประวัติ BOM (ดูอย่างเดียว) ----------
  pages.items = (ctx) => {
    const { data, ui, rules, user, params } = ctx;
    const sel = params.get("sel") ? rules.canonicalCode(params.get("sel")) : "";
    const dept = [...rules.DEPTS, "ALL"].includes(params.get("dept")) ? params.get("dept") : "ALL";
    const canEdit = ctx.helpers.canPlan(user);
    const list = data.items.filter((item) => (dept === "ALL" || item.ownerDept === dept) && includes(`${item.code} ${item.name} ${item.legacyCodes.join(" ")}`, ctx.q)).sort((a, b) => a.code.localeCompare(b.code));
    const tabs = ui.tabs([{ id: "ALL", label: `ทั้งหมด (${data.items.length})` }, ...rules.DEPTS.map((code) => ({ id: code, label: `${code} (${data.items.filter((item) => item.ownerDept === code).length})` }))], dept, (id) => ctx.url("items", { dept: id, q: ctx.q || null }));
    const rows = list.slice(0, 300).map((item) => {
      const approved = approvedBomOf(ctx, item.code);
      return `<tr${item.code === sel ? ' class="is-selected"' : ""}><td>${ui.link(item.code, ctx.url("items", { dept, sel: item.code, q: ctx.q || null }), "rf-mono")}${item.active === false ? ` ${inactiveMark}` : ""}${item.legacyCodes.length ? `<div class="small muted" title="รหัสสะกดเดิมในชีต">เดิม: ${esc(item.legacyCodes.join(", "))}</div>` : ""}</td><td>${esc(item.name)}<div class="small muted">${esc(kindLabel(ctx, item.kind))} · ${esc(item.ownerDept)}</div></td><td class="nowrap">${esc(uomText(ctx, item.uom))}</td><td class="nowrap">${approved ? `Rev.${approved.revision}` : rules.MANUFACTURED.includes(item.kind) && !["RB", "SUBPART"].includes(item.kind) ? ui.badge("warn", "ไม่มี BOM") : '<span class="muted">—</span>'}</td><td class="right">${esc(String(whereUsed(ctx, item.code).length))}</td></tr>`;
    });
    const listCard = ui.card(`${searchForm(ctx, "ค้นหารหัส ชื่อ หรือรหัสเดิม…")}${ui.table(["รหัส", "ชื่อ", "หน่วย", "BOM", { label: "ใช้ใน", className: "right" }], rows, { emptyText: ctx.q ? "ไม่พบชิ้นงาน" : "ยังไม่มีชิ้นงาน" })}${list.length > 300 ? `<p class="small muted">แสดง 300 จาก ${list.length} รายการ ใช้ช่องค้นหาเพื่อกรอง</p>` : ""}`,
      { title: dept === "ALL" ? "ชิ้นงานทั้งหมด" : `ชิ้นงานของแผนก ${esc(dept)} <span class="muted">${esc(rules.DEPT_LABEL[dept])}</span>`, actions: canEdit ? ui.openButton("เพิ่มชิ้นงานเดี่ยว", "itemEdit", {}, { className: "secondary" }) : "" });
    const selected = sel ? itemOf(ctx, sel) : null;
    let detail = "";
    if (selected) {
      const approved = approvedBomOf(ctx, selected.code);
      const revisions = data.boms.filter((bom) => bom.itemCode === selected.code).sort((a, b) => b.revision - a.revision);
      const tree = treeRows(ctx, selected.code, 1).slice(1);
      const treeHtml = ui.table(["ชั้น / ชิ้นงาน", "ชื่อ", "แผนกผลิต", { label: `ต่อ 1 ${uomText(ctx, selected.uom)}`, className: "right" }, "หน่วย", "Rev"],
        tree.map((line) => `<tr><td>${levelCell(line.level, ui.link(line.itemCode, ctx.url("items", { sel: line.itemCode }), "rf-mono"))}</td><td>${esc(line.name)}${line.noBom ? ` ${ui.badge("warn", "ไม่มี BOM")}` : ""}</td><td>${deptBadge(ctx, line.producerDept)}</td><td class="right rf-mono">${esc(rules.fmtQty(line.qtyPerFg))}</td><td>${esc(uomText(ctx, line.uom))}</td><td class="small muted">${line.revision ? `Rev.${line.revision}` : ""}</td></tr>`),
        { emptyText: selected.kind === "RB" ? "ยังไม่มีบรรทัดสูตรยาง (ใส่ได้ที่ “สร้าง BOM”) สูตรคอมปาวด์อยู่ที่ RubberFlow" : selected.kind === "PURCHASED" ? "ของซื้อไม่มีส่วนประกอบ" : selected.kind === "CP" ? "สูตรยางไม่มีส่วนประกอบในระบบนี้ สูตร PHR อยู่ที่ RubberFlow" : "ยังไม่มี BOM" });
      const rubber = selected.rubber;
      const facts = ui.kv([
        ["ชนิด", esc(kindLabel(ctx, selected.kind))], ["แผนกเจ้าของ (ใช้แยกงาน)", esc(`${selected.ownerDept} · ${rules.DEPT_LABEL[selected.ownerDept] ?? ""}`)], ["หน่วย", esc(uomText(ctx, selected.uom))],
        selected.weightG ? ["น้ำหนัก", esc(`${rules.fmtQty(selected.weightG)} กรัม`)] : null,
        rubber?.compound ? ["สูตรยาง", `${ui.link(rubber.compound, ctx.url("compounds", { q: rubber.compound }), "rf-mono")} ${data.compounds.find((c) => c.code === rubber.compound)?.recipeId ? ui.badge("good", "ผูก RubberFlow แล้ว") : ui.badge("warn", "ยังไม่ผูกสูตร RubberFlow")}`] : null,
        pages.restDaysFact(ctx, selected),
        rubber && selected.kind === "RB" ? ["การตัด (GR)", esc(`ตัด ${rubber.cutLengthCm || "-"} ซม. · ${rubber.pcsPerRoll || "-"} ชิ้น/เส้น · ${rubber.sePerGr || 1} SE ต่อ 1 GR · ${rubber.kgPerRoll || "-"} กก./เส้น → ${rules.fmtQty(rules.rbPerSe({ pcsPerRoll: rubber.pcsPerRoll, sePerGr: rubber.sePerGr, uom: selected.uom, weightG: selected.weightG }))} เส้นต่อ 1 SE`)] : null,
        ["ใช้ใน", whereUsed(ctx, selected.code).length ? whereUsed(ctx, selected.code).map((code) => ui.link(code, ctx.url("items", { sel: code }), "rf-mono")).join(", ") : '<span class="muted">ไม่มีพ่อ</span>'],
        selected.legacyCodes.length ? ["รหัสเดิมในชีต", esc(selected.legacyCodes.join(", "))] : null,
        selected.clonedFrom ? ["สร้างจาก", esc(selected.clonedFrom)] : null,
      ]);
      const revRows = revisions.map((bom) => `<tr><td class="nowrap">Rev.${esc(String(bom.revision))}</td><td>${status(ctx, bom.status)}</td><td>${esc(String(bom.lines.length))} บรรทัด${bom.note ? `<div class="small muted">${esc(bom.note)}</div>` : ""}</td><td class="small">${bom.changeLog.map((entry) => `<div>${esc(`${rules.fmtDateTime(entry.at)} ${entry.by}: ${entry.text}`)}</div>`).join("")}</td></tr>`);
      const editable = canEdit && !ctx.helpers.NO_BOM_KINDS.includes(selected.kind);
      detail = ui.card(`${facts}
        <h3 class="bom-h3">ส่วนประกอบ${approved ? ` (Rev.${approved.revision} บันทึก ${esc(rules.fmtDate(approved.approvedAt))} โดย ${esc(approved.approvedBy)})` : ""}</h3>${treeHtml}
        <h3 class="bom-h3">ประวัติฉบับแก้ไข</h3>${ui.table(["ฉบับ", "สถานะ", "เนื้อหา", "การเปลี่ยนแปลง"], revRows, { emptyText: "ยังไม่มี revision" })}`,
        { title: `${esc(selected.code)} <span class="muted">${esc(selected.name)}</span>${selected.active === false ? ` ${inactiveMark}` : ""}`, actions: `${selected.kind === "FG" && approved ? ui.link("งานทุกแผนก", ctx.url("product", { code: selected.code }), "btn rf-btn secondary") : ""}${canEdit ? ui.openButton("แก้ข้อมูลชิ้นงาน", "itemEdit", { code: selected.code }, { className: "secondary" }) : ""}${editable ? ui.link(approved ? "แก้ BOM" : "สร้าง BOM", buildUrl(ctx, selected.code), "btn rf-btn") : ""}` });
    }
    const html = `${head(ctx, "ค้นหาชิ้นงาน / ประวัติ BOM", "ดูต้นไม้ทุกชั้น ใช้ที่ไหนบ้าง และประวัติฉบับแก้ไข · การแก้ทำที่หน้า “สินค้า”")}${tabs}
      <div class="bom-split">${listCard}${detail}</div>`;
    return { html };
  };

  // ---------- สินค้า 1 ตัว → งานทุกแผนก (ดูอย่างเดียว) ----------
  // เลือก FG หนึ่งตัว + จำนวน → ระเบิด BOM แล้วจัดเป็นการ์ดต่อแผนกเรียงต้นน้ำ → ปลายน้ำ (RB → GR → PT → BG → ST → PK)
  // แต่ละการ์ดบอกว่าแผนกนั้นต้องทำอะไร เท่าไร จากอะไร และส่งต่อให้ใคร แทนการอ่าน BOMSHEET แล้วกรองธง P/O ทีละสถานีในไฟล์ Excel
  const DEPT_WORK = Object.freeze({ RB: "ต้องรีด", GR: "ต้องเจียร์แปรรูป", PT: "ต้องฉีด", BG: "ต้องเย็บ", ST: "ต้องเบิก/สั่งซื้อ", PK: "ต้องประกอบ/บรรจุ" });
  // ขนาดของชิ้นยาง: ความยาวพร้อมหน่วยที่เก็บคู่กับตัวเลข (rules.lengthUnitOf: ไม่มี = RB ซม. SE มม.) · รู/หนา และวงนอกเป็น มม. เสมอ
  const rubberSize = (rubber, item = null) => {
    if (!(rubber && (rubber.lengthMm || rubber.odMm))) return "";
    const rules = root.MNP_BOM_RULES;
    const unit = rules.lengthUnitOf(item ? { ...item, rubber } : { rubber });
    return `${rubber.type ? `แบบ ${rubber.type} · ` : ""}สี ${rubber.color || "-"} · ยาว ${rubber.lengthMm ? rules.lengthText(rubber.lengthMm, unit) : "-"} × รู ${rubber.holeMm ?? "-"} × วงนอก ${rubber.odMm || "-"} มม.`;
  };
  const cutText = (rubber) => (rubber && (rubber.cutLengthCm || rubber.pcsPerRoll) ? `ตัด ${rubber.cutLengthCm || "-"} ซม. · ${rubber.pcsPerRoll || "-"} ชิ้น/เส้น · ${rubber.sePerGr || 1} SE ต่อ GR` : "");
  const rbKg = (item, qty) => (!item ? 0 : item.uom === "kg" ? qty : item.rubber?.kgPerRoll ? qty * Number(item.rubber.kgPerRoll) : item.weightG ? qty * Number(item.weightG) / 1000 : 0);
  pages.product = (ctx) => {
    const { data, ui, rules, user, params } = ctx;
    const canEdit = ctx.helpers.canPlan(user);
    const parsed = data.items.filter((item) => item.kind === "FG").map((item) => ({ item, ...rules.parseFgCode(item.code) }));
    const bases = [...new Set(parsed.map((entry) => entry.base))].sort();
    const base = String(params.get("base") ?? "").trim();
    const pkg = String(params.get("pkg") ?? "").trim().toUpperCase();
    const cs = String(params.get("cs") ?? "").trim().toUpperCase();
    const code = params.get("code") ? rules.canonicalCode(params.get("code")) : base ? rules.buildFgCode(base, pkg, cs) : "";
    const qty = Math.max(Number(params.get("qty")) || 0, 0) || 1;
    const current = code ? rules.parseFgCode(code) : { base, pkg, colorSet: cs };
    const pkgOptions = [...new Set([...rules.PACKAGES, ...parsed.map((entry) => entry.pkg).filter(Boolean)])].map((value) => ({ value, label: `(${value})` }));
    const colorOptions = [...new Set([...rules.COLOR_SETS, ...parsed.map((entry) => entry.colorSet).filter(Boolean)])].map((value) => ({ value, label: value }));
    const picker = ctx.embed ? "" : ui.card(`<form novalidate class="bom-pick" data-bom-pick>
        <div class="rf-grid rf-g4">
          ${ui.field("ฐานรหัสสินค้า", ui.input("base", { value: current.base, list: "bom-product-base-list", required: true, placeholder: "เช่น MEGA-ST-01", extra: 'autocapitalize="characters"' }), { required: true })}
          ${ui.field("แพ็กเกจ", ui.select("pkg", pkgOptions, { value: current.pkg, placeholder: "ไม่ระบุ" }))}
          ${ui.field("ชุดสี", ui.select("cs", colorOptions, { value: current.colorSet, placeholder: "ไม่ระบุ" }))}
          ${ui.field("จำนวนสั่ง", ui.input("qty", { type: "number", step: "any", min: "0.0001", value: String(qty) }))}
        </div>
        <datalist id="bom-product-base-list">${bases.map((value) => `<option value="${attr(value)}">${esc(parsed.find((entry) => entry.base === value).item.name.slice(0, 50))}</option>`).join("")}</datalist>
        <div class="rf-row"><button class="btn rf-btn" type="submit">แสดงงานทุกแผนก</button></div>
      </form>`, { title: "เลือกสินค้า (ฐานรหัส + แพ็กเกจ + ชุดสี) และจำนวน" });
    const bindPick = (rootNode) => {
      rootNode.querySelector("[data-bom-pick]")?.addEventListener("submit", (event) => {
        event.preventDefault();
        if (!ui.validateForm(event.currentTarget)) return;
        const form = new FormData(event.currentTarget);
        location.hash = ctx.url("product", { base: String(form.get("base") ?? "").trim(), pkg: String(form.get("pkg") ?? ""), cs: String(form.get("cs") ?? ""), qty: String(form.get("qty") ?? "") });
      });
    };
    const pageHead = head(ctx, "สินค้า 1 ตัว → งานทุกแผนก", "แต่ละแผนกต้องทำอะไร เท่าไร จากอะไร ตาม BOM ปัจจุบัน (ยังไม่หักคงคลัง)");
    if (!code) {
      const withBom = parsed.filter((entry) => approvedBomOf(ctx, entry.item.code)).sort((a, b) => a.item.code.localeCompare(b.item.code));
      const html = `${pageHead}${picker}
        ${ui.card(`${ui.table(["สินค้า", "BOM", ""], withBom.slice(0, 100).map((entry) => `<tr><td>${ui.mono(entry.item.code)}<div class="small muted">${esc(entry.item.name)}</div></td><td class="nowrap">Rev.${esc(String(approvedBomOf(ctx, entry.item.code).revision))}</td><td>${ui.link("ดูงานทุกแผนก", ctx.url("product", { code: entry.item.code }), "btn rf-btn secondary small")}</td></tr>`), { emptyText: "ยังไม่มีสินค้าที่มี BOM" })}${withBom.length > 100 ? `<p class="small muted">แสดง 100 จาก ${withBom.length} รายการ ใช้ช่องเลือกข้างบน</p>` : ""}`, { title: "สินค้าที่มี BOM", flush: true })}`;
      return { html, bind: bindPick };
    }
    const item = itemOf(ctx, code);
    if (!item) {
      const html = `${pageHead}${picker}${ui.callout("warn", `ไม่พบสินค้า <strong>${esc(code)}</strong> ในทะเบียนชิ้นงาน${canEdit ? ` · ${ui.link("สร้าง BOM ของสินค้านี้", buildUrl(ctx, code))}` : ""}`)}`;
      return { html, bind: bindPick };
    }
    const { lines, missing } = rules.explode(item.code, qty, { itemOf: (c) => itemOf(ctx, c), approvedBomOf: (c) => approvedBomOf(ctx, c) });
    const net = rules.netRequirements(lines);
    const byCode = new Map(net.map((entry) => [entry.itemCode, entry]));
    const perFg = new Map();
    for (const line of lines) perFg.set(line.itemCode, (perFg.get(line.itemCode) ?? 0) + line.qtyPerFg);
    const approved = approvedBomOf(ctx, item.code);
    const noBom = [...new Set(lines.filter((line) => line.noBom).map((line) => line.itemCode))];
    const maxLevel = Math.max(...lines.map((line) => line.level));
    const facts = ui.kv([
      ["BOM", approved ? esc(`Rev.${approved.revision} บันทึก ${rules.fmtDate(approved.approvedAt)} โดย ${approved.approvedBy} · ลึกสุด ${maxLevel} ชั้น`) : ui.badge("warn", "ยังไม่มี BOM")],
    ]);
    const warnings = [
      missing.length ? ui.callout("warn", `คำนวณไม่ครบ ไม่พบชิ้นงาน: ${esc(missing.join(", "))}`) : "",
      noBom.length ? ui.callout("warn", `ชิ้นที่ต้องผลิตแต่ยังไม่มี BOM (แผนกนั้นยังไม่รู้ว่าทำจากอะไร): ${noBom.map((c) => ui.link(c, canEdit ? buildUrl(ctx, c) : ctx.url("items", { sel: c }), "rf-mono")).join(", ")}`) : "",
    ].join("");
    const codeCell = (entry) => `${ui.link(entry.itemCode, ctx.url("items", { sel: entry.itemCode }), "rf-mono")}<div class="small muted">${esc(entry.name)}</div>`;
    const refList = (refs, detail = () => "") => (refs.length ? refs.map((ref) => `<div>${ui.link(ref.code, ctx.url("items", { sel: ref.code }), "rf-mono")}${detail(ref)}</div>`).join("") : '<span class="muted">—</span>');
    const usedBy = (entry) => refList(entry.parents, (ref) => (byCode.get(ref.code) ? ` ${deptBadge(ctx, byCode.get(ref.code).dept)}` : ""));
    const madeFrom = (entry) => refList(entry.children, (ref) => `<span class="small muted"> × ${esc(rules.fmtQty(ref.qtyPerParent))} ${esc(uomText(ctx, byCode.get(ref.code)?.uom))}</span>`);
    const qtyCells = (entry) => `<td class="right rf-mono">${esc(rules.fmtQty(perFg.get(entry.itemCode) ?? 0))}</td><td class="right rf-mono"><strong>${esc(rules.fmtQty(entry.required))}</strong></td><td class="nowrap">${esc(uomText(ctx, entry.uom))}</td>`;
    const QTY_HEAD = (work) => [{ label: "ใช้ : 1 FG", className: "right" }, { label: work, className: "right" }, "หน่วย"];
    const TABLES = {
      RB: { head: ["เส้นยาง", "สูตรยาง", "ขนาด", "ตัดเป็น (GR)", ...QTY_HEAD(DEPT_WORK.RB), { label: "กก. โดยประมาณ", className: "right" }], row: (entry) => {
        const rb = itemOf(ctx, entry.itemCode);
        const compound = rb?.rubber?.compound ? data.compounds.find((c) => c.code === rb.rubber.compound) : null;
        const kg = rbKg(rb, entry.required);
        return `<td>${codeCell(entry)}</td><td>${rb?.rubber?.compound ? `${ui.link(rb.rubber.compound, ctx.url("compounds", { q: rb.rubber.compound }), "rf-mono")}<div class="small">${compound?.recipeId ? ui.badge("good", "ผูก RubberFlow แล้ว") : ui.badge("warn", "ยังไม่ผูกสูตร")}</div>` : '<span class="muted">—</span>'}</td><td class="small bom-size">${esc(rubberSize(rb?.rubber, rb)) || '<span class="muted">—</span>'}</td><td>${refList(entry.parents)}<div class="small muted">${esc(cutText(rb?.rubber))}</div></td>${qtyCells(entry)}<td class="right rf-mono">${kg ? esc(rules.fmtQty(kg, 2)) : '<span class="muted">—</span>'}</td>`;
      } },
      GR: { head: ["ชิ้นยาง (SE)", "ตัดจากเส้นยาง", "การตัด", "ใช้ใน", ...QTY_HEAD(DEPT_WORK.GR)], row: (entry) => {
        const cuts = entry.children.map((ref) => cutText(itemOf(ctx, ref.code)?.rubber)).filter(Boolean);
        return `<td>${codeCell(entry)}</td><td>${madeFrom(entry)}</td><td class="small bom-size">${cuts.length ? cuts.map((text) => `<div>${esc(text)}</div>`).join("") : '<span class="muted">—</span>'}</td><td>${usedBy(entry)}</td>${qtyCells(entry)}`;
      } },
      PT: { head: ["ชิ้นพลาสติก", "วัสดุ (ต่อ 1 ชิ้น)", "ใช้ใน", ...QTY_HEAD(DEPT_WORK.PT), { label: "น้ำหนัก/ชิ้น (ก.)", className: "right" }], row: (entry) => `<td>${codeCell(entry)}</td><td>${madeFrom(entry)}</td><td>${usedBy(entry)}</td>${qtyCells(entry)}<td class="right rf-mono">${itemOf(ctx, entry.itemCode)?.weightG ? esc(rules.fmtQty(itemOf(ctx, entry.itemCode).weightG)) : '<span class="muted">—</span>'}</td>` },
      BG: { head: ["ชิ้นงานเย็บ", "วัสดุ (ต่อ 1 ชิ้น)", "ใช้ใน", ...QTY_HEAD(DEPT_WORK.BG)], row: (entry) => `<td>${codeCell(entry)}</td><td>${madeFrom(entry)}</td><td>${usedBy(entry)}</td>${qtyCells(entry)}` },
      ST: { head: ["ของซื้อ / วัตถุดิบ", "เบิกให้", ...QTY_HEAD(DEPT_WORK.ST)], row: (entry) => `<td>${codeCell(entry)}</td><td>${usedBy(entry)}</td>${qtyCells(entry)}` },
      PK: { head: ["ชิ้นงาน", "ประกอบจาก (ชั้นแรก) / ใช้ใน", ...QTY_HEAD(DEPT_WORK.PK)], row: (entry) => `<td>${codeCell(entry)}${entry.kind === "FG" ? ` ${ui.badge("info", "สินค้าสำเร็จรูป")}` : ""}</td><td>${entry.children.length ? madeFrom(entry) : usedBy(entry)}</td>${qtyCells(entry)}` },
    };
    const generic = { head: ["ชิ้นงาน", "ใช้ใน", ...QTY_HEAD("ต้องการ")], row: (entry) => `<td>${codeCell(entry)}</td><td>${usedBy(entry)}</td>${qtyCells(entry)}` };
    // สูตรยาง (CP) แยกการ์ดของตัวเองก่อนการ์ดแผนก: เป็นกิโลกรัมคอมปาวด์ที่ RB ต้องผสม/สั่งผ่าน RubberFlow ไม่ใช่เส้นยาง
    const compoundEntries = net.filter((entry) => entry.kind === "CP").sort((a, b) => a.itemCode.localeCompare(b.itemCode));
    const compoundCard = compoundEntries.length ? ui.card(ui.table(["สูตรยาง", "สูตร PHR ใน RubberFlow", "ใช้ในเส้นยาง", ...QTY_HEAD("ต้องใช้")], compoundEntries.map((entry) => {
      const link = data.compounds.find((row) => row.code === entry.itemCode);
      return `<tr><td>${codeCell(entry)}</td><td>${link?.recipeId ? `${ui.mono(link.recipeId)} ${ui.badge("good", "ผูกแล้ว")}` : ui.badge("warn", "ยังไม่ผูกสูตร")}</td><td>${usedBy(entry)}</td>${qtyCells(entry)}</tr>`;
    })), { title: `สูตรยาง <span class="muted">ผสมโดย RB ตามสูตรใน RubberFlow</span>`, flush: true, className: "bom-dept-card" }) : "";
    const cards = approved ? compoundCard + rules.groupByDept(net.filter((entry) => entry.kind !== "CP")).map((group) => {
      const spec = TABLES[group.dept] ?? generic;
      const rows = group.entries.sort((a, b) => a.itemCode.localeCompare(b.itemCode)).map((entry) => `<tr>${spec.row(entry)}</tr>`);
      return ui.card(ui.table(spec.head, rows), { title: `${esc(group.dept)} <span class="muted">${esc(rules.DEPT_LABEL[group.dept]?.replace(/^\w+ · /, "") ?? "")}</span>`, flush: true, className: "bom-dept-card" });
    }).join("") : ui.callout("info", `สินค้านี้ยังไม่มี BOM จึงยังไม่มีงานของแผนกใด${canEdit ? ` · ${ui.link("สร้าง BOM", buildUrl(ctx, item.code))}` : ""}`);
    const actions = [
      canEdit ? ui.link(approved ? "แก้ BOM" : "สร้าง BOM", buildUrl(ctx, item.code), "btn rf-btn secondary") : "",
      canEdit && approved ? ui.openButton("ใช้ในใบสั่งผลิต", "useInOrder", { code: item.code }, { className: "" }) : "",
      ui.link("ประวัติฉบับแก้ไข", ctx.url("items", { sel: item.code }), "btn rf-btn secondary"),
    ].join("");
    // วางเป็นแท็บในหน้าสินค้า: รหัส ชื่อ ฉบับ BOM และปุ่มอยู่ที่หัวของหน้านั้นแล้ว เหลือแค่คำเตือนกับการ์ดรายแผนก
    const html = ctx.embed ? `${warnings}<div class="bom-dept-grid">${cards}</div>`
      : `${pageHead}${picker}${ui.card(`${facts}${warnings}`, { title: `${esc(item.code)} <span class="muted">${esc(item.name)}</span> × ${esc(rules.fmtQty(qty))} ${esc(uomText(ctx, item.uom))}`, actions })}<div class="bom-dept-grid">${cards}</div>`;
    return { html, bind: bindPick };
  };

  // ---------- โครงสร้างสินค้า (จำลอง): ลำดับผลิต (ขั้นแรกอยู่บน) และขั้นตอนตามลำดับ · ไม่มีตัวเลขเงิน (ต้นทุนต่อชิ้นอยู่ที่ #/cost?item=) ----------
  // แนวคิดจากเมนู "โครงสร้าง" ของ ERP เดิม: ส่วนประกอบ (BOM) กับขั้นตอนผลิต (routing นาที/ชิ้น และวัตถุดิบที่เข้าแต่ละขั้น) คำนวณโดย rules.structureTree
  // ต่างจากของเดิมโดยตั้งใจ: ชิ้นย่อยอ้างอิง BOM/routing ของตัวเอง (ไม่คัดลอกทั้งกิ่ง) และ WIP ไม่ต้องตั้งรหัสเป็นชิ้นงาน — มุมมองลำดับผลิตสร้างจากข้อมูลชุดเดียวกัน
  const structureDeps = (ctx) => ({ itemOf: (c) => itemOf(ctx, c), approvedBomOf: (c) => approvedBomOf(ctx, c), routingOf: (c) => ctx.helpers.routingOf(ctx.data, c), processOf: (c) => ctx.helpers.processOf(ctx.data, c) });
  const picture = (node, size = "") => (node.image
    ? `<img class="bom-pic${size}" src="${attr(node.image)}" alt="${attr(node.itemCode)}">`
    : `<span class="bom-pic${size} is-empty" aria-hidden="true">${esc({ PURCHASED: "ซื้อ", SUBPART: "ชิ้นทำ" }[node.kind] ?? node.kind)}</span>`);
  const qtyText = (ctx, node) => `× ${esc(ctx.rules.fmtQty(node.qtyPerParent))} ${esc(uomText(ctx, node.uom))}${node.scrapPct ? ` +${esc(ctx.rules.fmtNum(node.scrapPct))}%` : ""}`;
  const flowArrow = '<div class="bom-flow-arrow" aria-hidden="true">▼</div>';
  function flowHtml(ctx, node, canEdit) {
    const { ui, rules } = ctx;
    // ไม่มีตัวเลขเงินในมุมมองนี้สำหรับทุกคน (ต้นทุนเฟส 3): ต้นทุนต่อชิ้นอยู่ที่โมดูลต้นทุนการผลิต
    const { feeds, stages } = rules.flowOf(node);
    const fed = new Set(feeds.map((feed) => feed.itemCode));
    const lanes = feeds.length ? `<div class="bom-flow-feeds">${feeds.map((feed) => `<details class="bom-flow-lane" open><summary>${ui.mono(feed.itemCode)} <span class="small muted">${qtyText(ctx, feed)}</span></summary>${flowHtml(ctx, feed, canEdit)}</details>`).join("")}</div>${flowArrow}` : "";
    // คอมปาวด์จากช่องสูตรของเส้นยาง แสดงเฉพาะเมื่อยังไม่มีบรรทัดสูตรยางใน BOM (มีแล้วบรรทัดนั้นแสดงพร้อมปริมาณอยู่แล้ว)
    const compound = node.kind === "RB" && !node.children.some((child) => child.kind === "CP") ? itemOf(ctx, node.itemCode)?.rubber?.compound : null;
    const parts = stages.map((stage, index) => {
      // วัตถุดิบแสดงรหัส + ชื่อ + ปริมาณ · ชิ้นที่มาจากสายด้านบนแสดงแค่รหัส เพราะชื่ออยู่ในการ์ดของสายนั้นแล้ว
      const inputs = stage.inputs.map((child) => {
        const isFed = fed.has(child.itemCode);
        const name = !isFed && child.name && child.name !== child.itemCode ? ` <span class="bom-flow-input-name">${esc(child.name)}</span>` : "";
        const note = isFed ? ' <span class="muted">(จากสายด้านบน)</span>' : child.kind === "CP" ? ' <span class="muted">(สูตรอยู่ที่ RubberFlow)</span>' : "";
        return `<li class="bom-flow-input${isFed ? " is-fed" : ""}" data-bom-menu="${attr(child.itemCode)}" data-bom-menu-parent="${attr(node.itemCode)}">${picture(child, " is-mini")}<span>${ui.mono(child.itemCode)}${name} <span class="muted nowrap">${qtyText(ctx, child)}</span>${note}</span></li>`;
      });
      // คอมปาวด์ของเส้นยาง: ถ้ามีชิ้นงานรหัสเดียวกันที่มี BOM (เช่น สูตรเคมีที่นำเข้ามา) ลิงก์ไปดูโครงสร้างของมัน ไม่กางซ้อนในต้นไม้นี้
      const recipe = compound && approvedBomOf(ctx, rules.canonicalCode(compound)) ? ui.link("ดูสูตร", ctx.url("structure", { code: compound }), "small") : '<span class="muted">(สูตรอยู่ที่ RubberFlow)</span>';
      if (compound && index === 0) inputs.unshift(`<li class="bom-flow-input"><span class="bom-pic is-mini is-empty" aria-hidden="true">RF</span><span>คอมปาวด์ ${ui.mono(compound)} ${recipe}</span></li>`);
      const list = inputs.length ? `<ul class="bom-flow-inputs">${inputs.join("")}</ul>` : "";
      // หลายขั้น: ใส่เลขขั้นให้ตรงกับช่อง "ขั้นที่" ของหน้าสร้าง BOM · มีขั้นตอนผลิต = เลขอยู่ในกล่องขั้นตอนที่ตามหลังวัตถุดิบ
      // ไม่มีขั้นตอนผลิต = เลขเป็นหัวข้อเหนือวัตถุดิบของขั้นนั้น
      const no = stages.length > 1 ? `<span class="bom-flow-step-no">ขั้นที่ ${esc(String(stage.no))}</span>` : "";
      if (!stage.step) return list && no ? `<div class="bom-flow-stage-head">${no}</div>${list}` : list;
      // แผนกของขั้นตอนแสดงเฉพาะเมื่อต่างจากแผนกที่รับผิดชอบชิ้นนี้ (ป้ายบนการ์ด)
      const stepDept = stage.step.dept === node.dept ? "" : `<span class="bom-flow-dept">${esc(stage.step.dept)}</span>`;
      const step = `<div class="bom-flow-step" title="${attr(`${stage.step.name} · ${rules.DEPT_LABEL[stage.step.dept] ?? stage.step.dept}`)}">${no}${stepDept}<span class="bom-flow-step-name">${esc(stage.step.name)} <span class="muted rf-mono">${esc(stage.step.processCode)}</span></span><span class="nowrap">${esc(rules.fmtNum(stage.step.minutesPerPc))} นาที</span></div>`;
      return [list, step].filter(Boolean).join(list ? flowArrow : "");
    }).filter(Boolean);
    const tools = canEdit ? `<div class="rf-row">${ctx.helpers.NO_BOM_KINDS.includes(node.kind) ? "" : ui.openButton(node.steps.length ? "ขั้นตอน" : "+ ขั้นตอน", "routingEdit", { code: node.itemCode }, { className: "secondary small", ariaLabel: `ขั้นตอนผลิตของ ${node.itemCode}` })}${ui.openButton("รูป", "itemImage", { code: node.itemCode }, { className: "secondary small", ariaLabel: `รูปของ ${node.itemCode}` })}</div>` : "";
    // ป้ายบนการ์ด: ลำดับในผังงานบริษัท (rules.PROCESS_FLOW ตามแผนกเจ้าของ) และแผนกที่รับผิดชอบ (ownerDept ของชิ้นงาน)
    const deptName = rules.DEPT_LABEL[node.dept] ?? node.dept;
    const tags = `<div class="bom-flow-tags"><span class="bom-flow-order" title="${attr(ORDER_TITLE)}">ลำดับ ${esc(String(node.order))}</span><span class="bom-flow-dept" title="แผนกที่รับผิดชอบ">${esc(deptName)}</span></div>`;
    // การ์ด focus ได้ เพื่อเปิดเมนูคำสั่งด้วยปุ่ม Menu/Shift+F10 (บทบาทที่ดูอย่างเดียวไม่มีปุ่มในการ์ดให้ focus)
    const card = `<div class="bom-flow-item${node.level === 0 ? " is-root" : ""}" data-bom-menu="${attr(node.itemCode)}" tabindex="0" role="group" aria-label="${attr(`ลำดับ ${node.order} · ${deptName} · ${node.itemCode} ${node.name} — คลิกขวา กดค้าง หรือปุ่ม Menu เพื่อดูคำสั่ง`)}">${picture(node)}<div class="bom-flow-item-body">${tags}${ui.mono(node.itemCode)}<div class="small">${esc(node.name)}</div>${tools}</div></div>`;
    // ตามผังงานของบริษัท (rules.PROCESS_FLOW): ราก (สินค้าที่เปิด) เริ่มจากฝ่ายขาย → วางแผน → ST สั่งวัตถุดิบ · เส้นยางที่ป้อนชิ้นอื่นผ่าน
    // SR รับเข้าคลัง (5) และ QA ตรวจขนาด (6) ก่อน GR เบิกไปแปรรูป · สินค้าสำเร็จรูปจบที่ WH รับเข้าคลัง (11)
    const head = node.level === 0 ? rules.PROCESS_FLOW.filter((step) => step.no <= 3).map((step) => flowStepHtml(ctx, step)).join(flowArrow) : "";
    const after = node.kind === "RB" && node.level > 0 ? rules.PROCESS_FLOW.filter((step) => step.dept === "SR" || step.dept === "QA") : node.level === 0 && node.kind === "FG" ? rules.PROCESS_FLOW.filter((step) => step.dept === "WH") : [];
    return `<div class="bom-flow-node">${head ? `${head}${flowArrow}` : ""}${lanes}${[...parts, card, ...after.map((step) => flowStepHtml(ctx, step))].filter(Boolean).join(flowArrow)}</div>`;
  }
  const ORDER_TITLE = "ลำดับตามผังงานบริษัท: 1 ฝ่ายขาย · 2 วางแผน · 3 ST · 4 RB · 5 SR · 6 QA · 7 GR · 8 PT · 9 BG · 10 PK · 11 WH";
  // กล่องขั้นตอนของผังงานที่ไม่ใช่ชิ้นงาน (ฝ่ายขาย วางแผน ST SR QA WH) ในมุมมองลำดับผลิต
  const flowStepHtml = (ctx, step) => `<div class="bom-flow-step is-flow" title="${attr(step.detail ? `${step.title} · ${step.detail}` : step.title)}"><span class="bom-flow-order" title="${attr(ORDER_TITLE)}">ลำดับ ${esc(String(step.no))}</span><span class="bom-flow-dept">${esc(ctx.rules.DEPT_LABEL[step.dept] ?? step.dept)}</span><span class="bom-flow-step-name">${esc(step.title)}</span></div>`;
  // เมนูคลิกขวา (กดค้างบนมือถือ) ของหน้าโครงสร้าง: คำสั่งของชิ้นที่ชี้ เป็นกลุ่ม แก้ไข · ไปที่ · คัดลอก
  // target = { code, parent (พ่อเมื่อชี้แถววัตถุดิบ ว่างเมื่อชี้การ์ด), root (สินค้าที่เปิดอยู่) } · บทบาทที่แก้ไม่ได้เห็นเฉพาะไปที่/คัดลอก
  // คืน [[{ label, open?, args?, go?, copy? }]] ทุกคำสั่งมีทางอื่นในหน้าอยู่แล้ว (ปุ่มในการ์ด dialog ขั้นตอน) เมนูเป็นทางลัด
  function structureMenu(ctx, { code, parent = "", root = "" }) {
    const item = itemOf(ctx, code);
    if (!item) return [];
    const canEdit = ctx.helpers.canPlan(ctx.user);
    const hasBom = Boolean(approvedBomOf(ctx, item.code));
    const makesBom = !ctx.helpers.NO_BOM_KINDS.includes(item.kind);
    const parentItem = parent ? itemOf(ctx, parent) : null;
    const edit = canEdit ? [
      parentItem ? { label: `เข้าที่ขั้นไหน… (ขั้นตอนของ ${parentItem.code})`, open: "routingEdit", args: { code: parentItem.code } }
        : ctx.helpers.NO_BOM_KINDS.includes(item.kind) ? null : { label: "ขั้นตอนผลิต…", open: "routingEdit", args: { code: item.code } },
      { label: "รูป…", open: "itemImage", args: { code: item.code } },
    ] : [];
    const go = [
      item.code !== root && (hasBom || makesBom) ? { label: `เปิดโครงสร้างของ ${item.code}`, go: ctx.url("structure", { code: item.code }) } : null,
      canEdit && parentItem ? { label: `แก้บรรทัดนี้ใน BOM ของ ${parentItem.code}`, go: buildUrl(ctx, parentItem.code) } : null,
      canEdit && !parentItem && makesBom ? { label: "แก้ส่วนประกอบ (สร้าง BOM)", go: buildUrl(ctx, item.code) } : null,
      { label: "ประวัติ BOM / ใช้ในสินค้าไหน", go: ctx.url("items", { sel: item.code }) },
    ];
    const copy = [{ label: "คัดลอกรหัส", copy: item.code }, { label: "คัดลอกรหัส + ชื่อ (วางใน Excel ได้ 2 ช่อง)", copy: copyCodeAndName(item.code, item.name) }];
    return [edit, go, copy].map((group) => group.filter(Boolean)).filter((group) => group.length);
  }

  // ตัวช่วยล้วนของเมนู (เทสต์ได้โดยไม่มี DOM)
  // Shift+คลิกขวาด้วยเมาส์ (button 2) = เมนูของเบราว์เซอร์ · Shift+F10 จากคีย์บอร์ดส่ง contextmenu ที่ button 0 จึงยังเปิดเมนูของเรา
  const browserMenuWanted = (event) => Boolean(event.shiftKey) && event.button === 2;
  // วางเมนูที่จุดคลิกแต่ไม่ให้ล้นจอ (เว้นขอบ 4px) · เมนูสูงกว่าจอใช้ max-height + เลื่อนในเมนูเอง (CSS)
  const menuPosition = (x, y, width, height, viewWidth, viewHeight) => ({
    left: Math.max(4, Math.min(x, viewWidth - width - 4)),
    top: Math.max(4, Math.min(y, viewHeight - height - 4)),
  });
  // รหัส + ชื่อ คั่นด้วย tab (วางใน Excel ได้ 2 ช่อง) · tab/ขึ้นบรรทัดในชื่อที่นำเข้าจาก Excel กลายเป็นช่องว่าง ไม่ให้แตกช่อง
  const copyCodeAndName = (code, name) => `${code}\t${String(name ?? "").replace(/[\t\r\n]+/g, " ").trim()}`;

  // ผูกเมนูกับมุมมองลำดับผลิต: คลิกขวา / ปุ่ม Menu หรือ Shift+F10 (การ์ด focus ได้) / กดค้าง 0.55 วินาทีบนจอสัมผัส · Shift+คลิกขวา = เมนูของเบราว์เซอร์
  // เมนูเป็น data-popup ลูกคนเดียวของกรอบ .bom-ctx-host (ต่อท้าย .bom-flow) จึงใช้กฎกลาง closePopup ของ app.js:
  // แตะ/คลิกหรือย้าย focus ที่ใดก็ตามนอกเมนู (รวมส่วนอื่นของการ์ดเดิม) = ปิด · ไม่ปิดด้วย blur
  function bindStructureMenu(ctx, flow, rootCode) {
    const host = document.createElement("div");
    host.className = "bom-ctx-host";
    const menu = document.createElement("div");
    menu.className = "bom-ctx-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("data-popup", "");
    menu.hidden = true;
    host.append(menu);
    flow.append(host);
    let entries = [];
    let openFor = null;
    let returnFocus = null;
    const close = () => { if (!menu.hidden) closePopup(menu); };
    // เมนูติดจอ: เลื่อนหน้าแล้วจะไม่ตรงกับชิ้นที่ชี้ จึงปิด · เลื่อนภายในเมนูเอง (เมนูยาว) ไม่ปิด
    const onScroll = (event) => { if (!menu.contains(event.target)) close(); };
    menu.addEventListener("popup-close", () => { window.removeEventListener("scroll", onScroll, true); openFor = null; });
    const items = () => [...menu.querySelectorAll("[role=menuitem]")];
    const open = (target, x, y) => {
      if (!menu.hidden && openFor === target) return; // Android ส่ง contextmenu ระหว่างกดค้างด้วย ไม่เปิดซ้ำ
      const groups = structureMenu(ctx, { code: target.dataset.bomMenu, parent: target.dataset.bomMenuParent ?? "", root: rootCode });
      entries = groups.flat();
      if (!entries.length) return;
      let index = 0;
      menu.innerHTML = groups.map((group) => group.map((entry) => `<button type="button" role="menuitem" class="bom-ctx-item" tabindex="-1" data-i="${index++}">${esc(entry.label)}</button>`).join("")).join('<div class="bom-ctx-sep" role="separator"></div>');
      menu.setAttribute("aria-label", `คำสั่งของ ${target.dataset.bomMenu}`);
      const active = document.activeElement;
      returnFocus = active && active !== document.body && !menu.contains(active) ? active : null;
      openFor = target;
      menu.style.left = "0px";
      menu.style.top = "0px";
      menu.hidden = false;
      const at = menuPosition(x, y, menu.offsetWidth, menu.offsetHeight, window.innerWidth, window.innerHeight);
      menu.style.left = `${at.left}px`;
      menu.style.top = `${at.top}px`;
      window.addEventListener("scroll", onScroll, true);
      items()[0]?.focus({ preventScroll: true });
    };
    const run = async (entry) => {
      close();
      if (entry.open) ctx.openDialog(entry.open, entry.args);
      else if (entry.go) location.hash = entry.go;
      else if (entry.copy !== undefined) {
        try { await navigator.clipboard.writeText(entry.copy); showToast("คัดลอกแล้ว"); } catch { showToast("คัดลอกไม่ได้ เบราว์เซอร์ไม่อนุญาตให้เขียนคลิปบอร์ด", "error"); }
      }
    };
    menu.addEventListener("click", (event) => {
      const button = event.target.closest?.("[data-i]");
      if (button) run(entries[Number(button.dataset.i)]);
    });
    menu.addEventListener("keydown", (event) => {
      const list = items();
      const at = list.indexOf(document.activeElement);
      const move = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: list.length - 1 }[event.key];
      if (move !== undefined) { event.preventDefault(); list[(move + list.length) % list.length]?.focus(); }
      else if (event.key === "Escape" || event.key === "Tab") {
        // คืน focus ให้สิ่งที่เปิดเมนู: Escape อยู่ที่นั่น · Tab ไปต่อจากตรงนั้น (ไม่หลุดไปท้ายหน้า)
        if (event.key === "Escape") event.preventDefault();
        const back = returnFocus;
        close();
        back?.focus?.();
      }
    });
    let press = null;
    flow.addEventListener("contextmenu", (event) => {
      if (browserMenuWanted(event)) return;
      if (menu.contains(event.target)) { event.preventDefault(); return; }
      const target = event.target.closest?.("[data-bom-menu]");
      if (!target) return;
      event.preventDefault();
      if (press) { clearTimeout(press.timer); press.fired = true; } // Android เปิดจาก contextmenu แล้ว ตัวจับเวลากดค้างไม่ต้องเปิดอีก
      let { clientX: x, clientY: y } = event;
      if (!x && !y) { const rect = event.target.getBoundingClientRect(); x = rect.left; y = rect.bottom; } // จากคีย์บอร์ด: ไม่มีพิกัด เปิดใต้สิ่งที่ focus
      open(target, x, y);
    });
    // กดค้างบนจอสัมผัส (iPhone ไม่ส่ง contextmenu): ขยับนิ้วเกิน 10px หรือยกนิ้วก่อนเวลา = ยกเลิก · นิ้วอื่นที่แตะซ้อนไม่ยุ่งกับการกดค้างที่กำลังนับ
    // กดค้างแล้วไม่ให้ click ที่ตามมาไปกดปุ่มในการ์ด
    flow.addEventListener("pointerdown", (event) => {
      if (event.pointerType !== "touch" || menu.contains(event.target) || press) return;
      const target = event.target.closest?.("[data-bom-menu]");
      if (!target) return;
      const { clientX: x, clientY: y, pointerId } = event;
      press = { pointerId, x, y, fired: false, timer: setTimeout(() => { press.fired = true; open(target, x, y); }, 550) };
    });
    flow.addEventListener("pointermove", (event) => {
      if (press && event.pointerId === press.pointerId && !press.fired && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) { clearTimeout(press.timer); press = null; }
    });
    const release = (event) => {
      if (!press || event.pointerId !== press.pointerId) return;
      clearTimeout(press.timer);
      if (press.fired) {
        // mouse event สังเคราะห์ที่ตามการยกนิ้ว (ถ้ามี) มาทันที: กันทั้ง mousedown (จะ focus การ์ดแล้วกฎกลางปิดเมนู) และ click
        // รวมถึง click ที่ตกบนเมนู (เมนูถูกดันเข้าจอจนอยู่ใต้นิ้ว ไม่ให้สั่งคำสั่งเองตอนยกนิ้ว) · กันแค่ 400ms ไม่ให้กลืนการแตะครั้งถัดไป
        const block = (mouseEvent) => { mouseEvent.preventDefault(); mouseEvent.stopPropagation(); };
        for (const type of ["mousedown", "click"]) {
          flow.addEventListener(type, block, { capture: true, once: true });
          setTimeout(() => flow.removeEventListener(type, block, { capture: true }), 400);
        }
      }
      press = null;
    };
    flow.addEventListener("pointerup", release);
    flow.addEventListener("pointercancel", release);
  }
  Object.assign(structureMenu, { browserMenuWanted, menuPosition, copyCodeAndName });

  pages.structure = (ctx) => {
    const { data, ui, rules, user, params } = ctx;
    const canEdit = ctx.helpers.canPlan(user);
    const code = params.get("code") ? rules.canonicalCode(params.get("code")) : "";
    const qty = Math.max(Number(params.get("qty")) || 0, 0) || 1;
    // ไม่มีตัวเลขเงินในหน้านี้สำหรับทุกคน (ต้นทุนเฟส 3 · เจ้าของสั่ง 2026-11-27): ต้นทุนต่อชิ้นอยู่ที่โมดูลต้นทุนการผลิต (#/cost?item=)
    // ผู้เห็นต้นทุน (helpers.canSeeCost: ผู้จัดการทั่วไป ผู้จัดการโรงงาน admin แผนก PP) ได้ลิงก์ "ต้นทุนของชิ้นนี้" หนึ่งลิงก์ · ลิงก์เก่า view=table = มุมมองลำดับผลิต
    const seesCost = ctx.helpers.canSeeCost(user) && Boolean(root.MNP_COST_PAGES);
    const view = params.get("view") === "steps" ? "steps" : "flow";
    const roots = data.items.filter((item) => item.kind === "FG" || approvedBomOf(ctx, item.code)).sort((a, b) => a.code.localeCompare(b.code));
    const picker = ctx.embed ? "" : ui.card(`<form novalidate class="bom-pick" data-bom-pick>
        <div class="rf-grid rf-g4">
          ${ui.field("รหัสสินค้า/ชิ้นงาน", ui.input("code", { value: code, list: "bom-structure-list", required: true, placeholder: "เช่น DEMO-TP-01(P)-Y", extra: 'autocapitalize="characters"' }), { required: true })}
          ${ui.field("จำนวนสั่ง", ui.input("qty", { type: "number", step: "any", min: "0.0001", value: String(qty) }))}
        </div>
        <datalist id="bom-structure-list">${roots.map((item) => `<option value="${attr(item.code)}">${esc(item.name.slice(0, 50))}</option>`).join("")}</datalist>
        <div class="rf-row"><button class="btn rf-btn" type="submit">แสดงโครงสร้าง</button></div>
      </form>`, { title: "เลือกสินค้าและจำนวน" });
    const bind = (rootNode) => {
      rootNode.querySelector("[data-bom-pick]")?.addEventListener("submit", (event) => {
        event.preventDefault();
        if (!ui.validateForm(event.currentTarget)) return;
        const form = new FormData(event.currentTarget);
        location.hash = ctx.url("structure", { code: String(form.get("code") ?? "").trim(), qty: String(form.get("qty") ?? ""), view });
      });
      const flow = rootNode.querySelector(".bom-flow");
      if (flow && code) bindStructureMenu(ctx, flow, code);
    };
    const pageHead = head(ctx, "โครงสร้างสินค้า (จำลอง)", "ลำดับผลิตจากขั้นแรกจนเป็นสินค้า และเวลาที่แต่ละแผนกใช้");
    if (!code) {
      const rows = roots.filter((item) => item.kind === "FG").map((item) => {
        const tree = rules.structureTree(item.code, structureDeps(ctx));
        return `<tr><td><div class="bom-flow-pick">${picture(tree.root, " is-mini")}<span>${ui.mono(item.code)}<div class="small muted">${esc(item.name)}</div></span></div></td><td>${ui.link("ดูโครงสร้าง", ctx.url("structure", { code: item.code }), "btn rf-btn secondary small")}</td></tr>`;
      });
      return { html: `${pageHead}${picker}${ui.card(ui.table(["สินค้า", ""], rows, { emptyText: "ยังไม่มีสินค้า" }), { title: "สินค้าสำเร็จรูป", flush: true })}`, bind };
    }
    const item = itemOf(ctx, code);
    if (!item) return { html: `${pageHead}${picker}${ui.callout("warn", `ไม่พบ <strong>${esc(code)}</strong> ในทะเบียนชิ้นงาน`)}`, bind };
    const tree = rules.structureTree(item.code, structureDeps(ctx));
    const views = `<nav class="rf-pagenav" aria-label="มุมมองโครงสร้าง">${[["flow", "ลำดับผลิต (ขั้นแรกอยู่บน)"], ["steps", "ขั้นตอนตามลำดับ (ใช้อะไร ได้อะไร)"]].map(([id, label]) => `<a class="filter${id === view ? " active" : ""}" href="${attr(ctx.url("structure", { code: item.code, qty: String(qty), view: id }))}"${id === view ? ' aria-current="page"' : ""}>${esc(label)}</a>`).join("")}</nav>`;
    let body;
    if (view === "flow") {
      body = `<div class="bom-flow">${flowHtml(ctx, tree.root, canEdit)}</div>`;
    } else if (view === "steps") {
      // ขั้นตอนตามลำดับ (ผังงานบริษัท 11 ลำดับ: ฝ่ายขาย → วางแผน → ST → RB → SR → QA → GR → PT → BG → PK → WH): แถวละงาน เรียงจากลำดับ 1
      // ส่วนประกอบที่ต้องผลิตก่อนบอกลำดับที่พร้อมใช้ และไม่ซ้ำชื่อ เพราะชื่ออยู่ในแถวของลำดับนั้นแล้ว · ของซื้อมาจากแถว ST
      const from = (order) => `<span class="bom-flow-order is-quiet">จากลำดับ ${esc(String(order))}</span>`;
      const amount = (n, uom) => `${esc(rules.fmtQty(n * qty))} ${esc(uomText(ctx, uom))}`;
      const rows = rules.productionSteps(tree).map((step) => {
        const badge = `<span class="bom-flow-order" title="${attr(ORDER_TITLE)}">ลำดับ ${esc(String(step.order))}</span>`;
        const dept = `<td class="nowrap">${esc(rules.DEPT_LABEL[step.dept] ?? step.dept)}</td>`;
        if (["sales", "plan", "purchase"].includes(step.type)) {
          const list = step.inputs.length ? `<ul class="bom-step-inputs">${step.inputs.map((input) => `<li>${ui.mono(input.itemCode)} <span class="small">${esc(input.name)}</span> <span class="muted nowrap">รวม ${amount(input.qtyPerRoot, input.uom)}</span></li>`).join("")}</ul>` : "";
          return `<tr><td>${badge}</td>${dept}<td>${esc(step.name)}${step.detail ? `<div class="small muted">${esc(step.detail)}</div>` : ""}</td><td></td><td>${list}</td></tr>`;
        }
        const what = { receive: "รับยางเส้นยาวเข้าคลัง", inspect: "ตรวจเช็คขนาดยางขณะรับเข้าคลัง", store: "รับสินค้าจาก PK เข้าคลัง" }[step.type];
        const work = `${ui.mono(step.itemCode)}<div class="small">${esc(what ?? step.name)}</div>${step.steps.length ? `<div class="small muted">${step.steps.map((s) => esc(s.name)).join(" → ")}</div>` : ""}`;
        let inputs;
        if (step.type !== "make") inputs = from(step.fromOrder); // ชิ้นเดียวกับคอลัมน์งาน ไม่ซ้ำรหัส
        else if (step.inputs.length) inputs = `<ul class="bom-step-inputs">${step.inputs.map((input) => `<li>${input.from === null ? `${ui.mono(input.itemCode)} <span class="small">${esc(input.name)}</span> <span class="muted nowrap">${qtyText(ctx, input)}</span>` : `${ui.mono(input.itemCode)} <span class="muted nowrap">${qtyText(ctx, input)}</span> <span class="bom-flow-order is-quiet">จากลำดับ ${esc(String(input.from))}</span>`}</li>`).join("")}</ul>`;
        else inputs = itemOf(ctx, step.itemCode)?.rubber?.compound ? `คอมปาวด์ ${ui.mono(itemOf(ctx, step.itemCode).rubber.compound)} <span class="muted">(สูตรอยู่ที่ RubberFlow)</span>` : '<span class="muted">ยังไม่มี BOM</span>';
        return `<tr><td>${badge}</td>${dept}<td>${work}</td><td class="num nowrap">${amount(step.qtyPerRoot, step.uom)}</td><td>${inputs}</td></tr>`;
      });
      body = ui.table(["ลำดับ", "แผนก", "งาน", `จำนวน (สำหรับ ${rules.fmtNum(qty)} หน่วย)`, "ใช้"], rows);
    }
    const depts = rules.FLOW_DEPTS.filter((dept) => tree.minutesByDept[dept]);
    const minutesRows = depts.map((dept) => `<tr><td>${esc(rules.DEPT_LABEL[dept] ?? dept)}</td><td class="num">${rules.fmtNum(tree.minutesByDept[dept])}</td><td class="num">${rules.fmtNum(tree.minutesByDept[dept] * qty / 60, 1)}</td></tr>`);
    if (depts.length > 1) minutesRows.push(`<tr><td><strong>รวม</strong></td><td class="num"><strong>${rules.fmtNum(tree.totalMinutes)}</strong></td><td class="num"><strong>${rules.fmtNum(tree.totalMinutes * qty / 60, 1)}</strong></td></tr>`);
    const warnings = tree.missing.length ? ui.callout("bad", `ไม่พบในทะเบียนชิ้นงานหรือเป็นวงจร: ${tree.missing.map((entry) => esc(entry)).join(", ")}`) : "";
    // ลิงก์ไปต้นทุนต่อชิ้นของโมดูลต้นทุน (ไม่ใช่ของซื้อหรือสูตรยาง ซึ่งไม่มีหน้าต้นทุนต่อชิ้น)
    const costLink = seesCost && !ctx.helpers.NO_BOM_KINDS.includes(item.kind) ? ui.link("ต้นทุนของชิ้นนี้", `#/cost?item=${encodeURIComponent(item.code)}`, "btn rf-btn secondary small") : "";
    const html = `${pageHead}${picker}${warnings}${views}
      ${ctx.embed ? ui.card(body, { flush: view !== "flow" }) : ui.card(body, { title: `${esc(item.code)} — ${esc(item.name)}`, actions: canEdit ? ui.link("แก้ส่วนประกอบ (สร้าง BOM)", buildUrl(ctx, item.code), "btn rf-btn secondary small") : "", flush: view !== "flow" })}
      ${ui.card(ui.table(["แผนก", "นาที ต่อ 1 หน่วย", `ชั่วโมง สำหรับ ${rules.fmtNum(qty)} หน่วย`], minutesRows, { emptyText: "ยังไม่มีขั้นตอนผลิตในโครงสร้างนี้" }), { title: "เวลาผลิตต่อแผนก", actions: costLink, flush: true })}`;
    return { html, bind };
  };
  pages.structure.menu = structureMenu; // ให้เทสต์ตรวจรายการคำสั่งได้โดยไม่ต้องมี DOM
  // dialog: ขั้นตอนผลิตของชิ้นงาน (เพิ่ม/ลบ/เลื่อนขึ้นลง และเลือกว่าวัตถุดิบแต่ละตัวเข้าที่ขั้นไหน แล้วบันทึกเป็น revision ใหม่)
  dialogs.routingEdit = (ctx, { code = "" }) => {
    const { ui, data, rules } = ctx;
    const item = itemOf(ctx, code);
    if (!item) return null;
    const routing = ctx.helpers.routingOf(data, item.code);
    // ขั้นตอนของแผนกที่เป็นเจ้าของชิ้นงานเท่านั้น (ไม่ต้องกวาดรายการของทุกแผนก) · ขั้นที่เลือกอยู่แล้วในลำดับปัจจุบันยังอยู่แม้เป็นของแผนกอื่น (ติดชื่อแผนกไว้) · แผนกที่ไม่มีขั้นตอนมาตรฐานเลย = แสดงทั้งหมดเหมือนเดิม
    const allProcesses = ctx.helpers.processesOf(data);
    const ownDept = allProcesses.filter((process) => process.dept === item.ownerDept);
    const chosen = new Set((routing?.steps ?? []).map((step) => step.processCode));
    const options = ownDept.length
      ? allProcesses.filter((process) => process.dept === item.ownerDept || chosen.has(process.code)).map((process) => ({ value: process.code, label: process.dept === item.ownerDept ? `${process.code} ${process.name}` : `${process.code} ${process.name} (${process.dept})` }))
      : allProcesses.map((process) => ({ value: process.code, label: `${process.code} ${process.name} (${process.dept})` }));
    const stepRow = (step = {}) => `<tr data-step><td><div class="bom-step-cell">${dragHandle("ย้ายขั้นตอนนี้")}${ui.select("processCode[]", options, { value: step.processCode ?? "", placeholder: "เลือกขั้นตอน" })}</div></td><td>${ui.input("minutesPerPc[]", { type: "number", step: "any", min: "0", value: step.minutesPerPc ?? "" })}</td><td class="nowrap"><button class="btn rf-btn secondary small" type="button" data-step-remove aria-label="ลบขั้นตอน">✕</button></td></tr>`;
    const steps = routing?.steps ?? [];
    const lines = approvedBomOf(ctx, item.code)?.lines ?? [];
    const stepOfInput = (childCode) => steps.find((step) => (step.inputs ?? []).includes(childCode))?.processCode ?? "";
    // ไม่เลือกขั้นตอน = ใช้ "ขั้นที่" ของบรรทัด BOM (ถ้ามี) ไม่เช่นนั้นขั้นแรก · เลือกขั้นตอนที่นี่ชนะเลขในบรรทัด BOM
    const stepChoices = (selected, line) => `<option value="">${line.step ? `ตาม BOM: ขั้นที่ ${esc(String(line.step))}` : "ขั้นแรก"}</option>${steps.map((step) => `<option value="${attr(step.processCode)}"${step.processCode === selected ? " selected" : ""}>${esc(step.processCode)}</option>`).join("")}`;
    const inputRows = lines.map((line) => `<tr><td>${ui.mono(line.childCode)}<input type="hidden" name="inputCode[]" value="${attr(line.childCode)}"><div class="small muted">${esc(itemOf(ctx, line.childCode)?.name ?? "")}</div></td><td class="nowrap">${esc(rules.fmtQty(line.qty))} ${esc(uomText(ctx, line.uom))}</td><td><select class="select rf-select" name="inputStep[]" data-input-step aria-label="${attr(`ขั้นที่ ${line.childCode} เข้า`)}">${stepChoices(stepOfInput(line.childCode), line)}</select></td></tr>`);
    const body = `<form novalidate id="bom-routing-form" data-rf-form="saveRouting" data-rf-args="${attr(JSON.stringify({ itemCode: item.code }))}" data-rf-success="บันทึกขั้นตอนผลิต {result}">
      <p class="small muted">${esc(item.name)} · ${esc(rules.DEPT_LABEL[item.ownerDept] ?? item.ownerDept)}${routing ? ` · ใช้อยู่ Rev.${routing.revision} โดย ${esc(routing.createdBy)}` : ""}</p>
      ${ui.table(["ขั้นตอน (เรียงจากขั้นแรก)", "นาที/ชิ้น", ""], (steps.length ? steps : [{}]).map(stepRow), { className: "bom-routing-table" })}
      <template data-step-template>${stepRow()}</template>
      <div class="rf-row"><button class="btn rf-btn secondary small" type="button" data-step-add>+ เพิ่มขั้นตอน</button></div>
      ${inputRows.length ? `<h4 class="bom-dialog-sub">วัตถุดิบเข้าที่ขั้นไหน</h4>${ui.table(["ส่วนประกอบใน BOM", "ต่อหน่วย", "เข้าที่ขั้น"], inputRows)}` : ""}
      <p class="small muted">บันทึกเป็นฉบับแก้ไขใหม่ · แถวที่ไม่เลือกขั้นตอนถูกข้าม</p>
    </form>`;
    const bind = (dialog) => {
      const tbody = dialog.querySelector(".bom-routing-table tbody");
      const template = dialog.querySelector("[data-step-template]");
      // ตัวเลือก "เข้าที่ขั้น" ตามขั้นตอนที่อยู่ในตารางตอนนี้ (ขั้นที่ถูกลบ/ยังไม่เลือก กลับเป็น ขั้นแรก)
      const refresh = () => {
        const codes = [...tbody.querySelectorAll('select[name="processCode[]"]')].map((select) => select.value).filter(Boolean);
        dialog.querySelectorAll("[data-input-step]").forEach((select) => {
          const keep = codes.includes(select.value) ? select.value : "";
          select.innerHTML = `<option value="">ขั้นแรก</option>${codes.map((value) => `<option value="${attr(value)}">${esc(value)}</option>`).join("")}`;
          select.value = keep;
        });
      };
      dialog.querySelector("[data-step-add]")?.addEventListener("click", () => { tbody.insertAdjacentHTML("beforeend", template.innerHTML); refresh(); });
      tbody.addEventListener("change", refresh);
      tbody.addEventListener("click", (event) => {
        const row = event.target.closest("button[data-step-remove]")?.closest("tr[data-step]");
        if (!row) return;
        row.remove();
        refresh();
      });
      sortableRows(tbody, { rows: () => [...tbody.querySelectorAll("tr[data-step]")], onChange: refresh });
    };
    return { html: ui.dialog("routingEdit", `ขั้นตอนผลิต ${item.code}`, body, { wide: true, footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="bom-routing-form">บันทึก</button>` }), bind };
  };
  // dialog: รูปชิ้นงาน — เบราว์เซอร์ย่อรูปเหลือด้านยาวไม่เกิน 240 px (JPEG) ก่อนเก็บ
  dialogs.itemImage = (ctx, { code = "" }) => {
    const { ui } = ctx;
    const item = itemOf(ctx, code);
    if (!item) return null;
    const body = `<form novalidate id="bom-image-form" data-rf-form="setItemImage" data-rf-args="${attr(JSON.stringify({ code: item.code }))}" data-rf-success="บันทึกรูป {result}">
      <p class="small muted">${esc(item.name)}</p>
      <div class="bom-image-edit">${picture({ itemCode: item.code, kind: item.kind, image: item.image ?? null }, " is-large")}
        ${ui.field("", ui.filePick("bom-image-file", "", "เลือกรูป", { icon: "camera", accept: "image/png,image/jpeg,image/webp", title: `PNG JPEG หรือ WEBP · ย่อรูปในเบราว์เซอร์ก่อนบันทึก (${ctx.store.isRemote() ? "เก็บรูปย่อไว้กับรายการชิ้นงานในฐานข้อมูล" : "เก็บในเบราว์เซอร์นี้"})`, extra: "data-image-file" }))}</div>
      <input type="hidden" name="image" value="${attr(item.image ?? "")}">
    </form>`;
    const bind = (dialog) => {
      const file = dialog.querySelector("[data-image-file]");
      const hidden = dialog.querySelector('input[name="image"]');
      file?.addEventListener("change", () => {
        const chosen = file.files?.[0];
        if (!chosen || typeof FileReader === "undefined") return;
        const reader = new FileReader();
        reader.onload = () => {
          const img = new Image();
          img.onload = () => {
            const scale = Math.min(1, 240 / Math.max(img.width, img.height));
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
            hidden.value = canvas.toDataURL("image/jpeg", 0.8);
            const preview = dialog.querySelector(".bom-pic");
            preview?.insertAdjacentHTML("afterend", `<img class="bom-pic is-large" src="${attr(hidden.value)}" alt="${attr(item.code)}">`);
            preview?.remove();
          };
          img.src = String(reader.result);
        };
        reader.readAsDataURL(chosen);
      });
    };
    const remove = item.image ? ui.button("ลบรูป", { action: "setItemImage", args: { code: item.code, image: "" }, confirmText: `ลบรูปของ ${item.code}?` }) : "";
    return { html: ui.dialog("itemImage", `รูปชิ้นงาน ${item.code}`, body, { footer: `${remove}${ui.closeButton()}<button class="btn rf-btn" type="submit" form="bom-image-form">บันทึก</button>` }), bind };
  };

  // ---------- ชุดสี / แพ็กเกจ (นิยามต่อฐานรหัส ใช้ตอนสร้างรุ่นสินค้าใหม่ แทนการแก้สีมือในชีต Edit DATA) ----------
  // สีที่เลือกได้ = สีที่ลงทะเบียน ∪ สีที่พบในชิ้น SE/RB ∪ แม่สีมาตรฐานเฉด 01
  const colorOptionsOf = (ctx) => {
    const { data, rules } = ctx;
    const codes = new Set([...(data.colors ?? []).map((color) => color.code), ...data.items.map((item) => String(item.rubber?.color ?? "").toUpperCase()).filter((code) => rules.parseColorCode(code)), ...Object.keys(rules.COLOR_MASTERS).filter((master) => master !== "XX").map((master) => `${master}01`)]);
    return [...codes].sort().map((code) => ({ value: code, label: `${code} · ${rules.colorName(code, data.colors ?? [])}` }));
  };
  const swatch = (ctx, code) => (code ? `<span class="bom-swatch rf-mono" data-color="${attr(String(code).slice(0, 2))}" title="${attr(ctx.rules.colorName(code, ctx.data.colors ?? []))}">${esc(code)}</span>` : '<span class="muted">—</span>');
  // ข้อมูลของฐานรหัสหนึ่ง: สินค้าที่มี (พร้อมช่องสีที่เรียนรู้) ชุดสีที่นิยาม แพ็กเกจที่นิยาม และกุญแจช่องสีทั้งหมดเรียงตามต้นแบบ
  function baseFacts(ctx, base) {
    const { data, rules } = ctx;
    const siblings = ctx.helpers.siblingsOf(data, base).map((item) => ({ item, ...rules.parseFgCode(item.code), slots: rules.colorSlotsOf(item.code, { itemOf: (c) => itemOf(ctx, c), approvedBomOf: (c) => approvedBomOf(ctx, c) }) })).sort((a, b) => a.item.code.localeCompare(b.item.code));
    const definedSets = (data.colorSets ?? []).filter((entry) => entry.base === base).sort((a, b) => a.code.localeCompare(b.code));
    const packages = (data.packages ?? []).filter((entry) => entry.base === base).sort((a, b) => a.code.localeCompare(b.code));
    const slotKeys = [];
    for (const key of [...definedSets.flatMap((set) => set.slots.map((slot) => slot.key)), ...siblings.flatMap((entry) => entry.slots.map((slot) => slot.key))]) if (!slotKeys.includes(key)) slotKeys.push(key);
    // ชื่อตัวอย่างของแต่ละช่อง (ชิ้นแรกที่พบในสินค้าที่มี)
    const slotNames = Object.fromEntries(slotKeys.map((key) => [key, siblings.flatMap((entry) => entry.slots).find((slot) => slot.key === key)?.itemCode ?? ""]));
    const setCodes = [...new Set([...definedSets.map((set) => set.code), ...siblings.map((entry) => entry.colorSet).filter(Boolean)])].sort();
    const pkgCodes = [...new Set([...packages.map((entry) => entry.code), ...siblings.map((entry) => entry.pkg)])].sort();
    return { siblings, definedSets, packages, slotKeys, slotNames, setCodes, pkgCodes };
  }
  // สีของช่อง (ตามลำดับที่พบ) จากรายการช่อง: ช่องซ้ำกุญแจเดียวกันใช้ตัวที่ n
  const slotColors = (slots, key) => slots.filter((slot) => slot.key === key).map((slot) => slot.color);
  pages.variants = (ctx) => {
    const { data, ui, rules, user, params } = ctx;
    const canEdit = ctx.helpers.canPlan(user);
    const fgs = data.items.filter((item) => item.kind === "FG" && approvedBomOf(ctx, item.code)).map((item) => ({ item, ...rules.parseFgCode(item.code) }));
    const bases = [...new Set(fgs.map((entry) => entry.base))].sort();
    const base = params.get("base") ? rules.canonicalCode(params.get("base")) : "";
    const picker = ui.card(`<form novalidate class="bom-pick" data-bom-pick><div class="rf-grid rf-g2">
        ${ui.field("ฐานรหัสสินค้า", ui.input("base", { value: base, list: "bom-variant-base-list", placeholder: "เช่น MEGA-ST-01", extra: 'autocapitalize="characters"' }))}
        <div class="field rf-field"><label>&nbsp;</label><button class="btn rf-btn" type="submit">เปิด</button></div></div>
        <datalist id="bom-variant-base-list">${bases.map((value) => `<option value="${attr(value)}">${esc(fgs.find((entry) => entry.base === value).item.name.slice(0, 50))}</option>`).join("")}</datalist></form>`, { title: "ฐานรหัสสินค้า" });
    const bindPick = (rootNode) => {
      rootNode.querySelector("[data-bom-pick]")?.addEventListener("submit", (event) => {
        event.preventDefault();
        location.hash = ctx.url("variants", { base: String(new FormData(event.currentTarget).get("base") ?? "").trim() });
      });
    };
    const pageHead = head(ctx, "ชุดสี / แพ็กเกจ", "นิยามต่อฐานรหัส ใช้เมื่อสร้างรุ่นสินค้าใหม่", canEdit ? ui.openButton("เพิ่ม/แก้สี", "colorEdit", {}, { className: "secondary" }) : "");
    if (!base) {
      const rows = bases.map((value) => {
        const facts = baseFacts(ctx, value);
        return `<tr><td>${ui.link(value, ctx.url("variants", { base: value }), "rf-mono")}<div class="small muted">${esc(fgs.find((entry) => entry.base === value).item.name)}</div></td><td class="right">${esc(String(facts.siblings.length))}</td><td>${facts.definedSets.length ? facts.definedSets.map((set) => swatchSet(ctx, set)).join(" ") : '<span class="muted">—</span>'}</td><td>${facts.packages.length ? facts.packages.map((entry) => ui.mono(entry.code)).join(" ") : '<span class="muted">—</span>'}</td></tr>`;
      });
      const colorRows = colorOptionsOf(ctx).map((option) => `<tr><td>${swatch(ctx, option.value)}</td><td>${esc(rules.colorName(option.value, data.colors ?? []))}${(data.colors ?? []).some((color) => color.code === option.value) ? "" : ' <span class="small muted">(ยังไม่ลงทะเบียน)</span>'}</td><td class="right">${esc(String(data.items.filter((item) => String(item.rubber?.color ?? "").toUpperCase() === option.value).length))}</td></tr>`);
      const html = `${pageHead}${picker}
        ${ui.card(ui.table(["ฐานรหัส", { label: "รุ่นที่มี", className: "right" }, "ชุดสีที่นิยาม", "แพ็กเกจที่นิยาม"], rows, { emptyText: "ยังไม่มีสินค้าที่มี BOM" }), { title: "ฐานรหัสที่มี BOM", flush: true })}
        ${ui.card(ui.table(["สี", "ชื่อ", { label: "ใช้ใน SE/RB", className: "right" }], colorRows), { title: "สี (แม่สี + เฉด)", flush: true })}`;
      return { html, bind: bindPick };
    }
    const facts = baseFacts(ctx, base);
    if (!facts.siblings.length) {
      return { html: `${pageHead}${picker}${ui.callout("warn", `ไม่มีฐานรหัส <strong>${esc(base)}</strong> ที่มี BOM${canEdit ? ` · ${ui.link("สร้าง BOM", ctx.url("build", { base }))}` : ""}`)}`, bind: bindPick };
    }
    // การ์ดชุดสี: แถว = ช่องสี คอลัมน์ = ชุดสี (นิยามแล้ว หรือเรียนรู้จากสินค้าที่มี)
    const setColumns = facts.setCodes.map((code) => {
      const defined = facts.definedSets.find((set) => set.code === code) ?? null;
      const sample = facts.siblings.find((entry) => entry.colorSet === code) ?? null;
      return { code, defined, sample, slots: defined ? defined.slots : sample?.slots ?? [] };
    });
    const setHead = ["ช่องสี (รหัสถอดสี)", ...setColumns.map((column) => ({ label: `ชุด ${column.code}${column.defined ? "" : " (จากสินค้า)"}`, className: "center" }))];
    const setRows = facts.slotKeys.map((key) => {
      const maxDup = Math.max(1, ...setColumns.map((column) => slotColors(column.slots, key).length));
      return Array.from({ length: maxDup }, (_, dupIndex) => `<tr><td>${ui.mono(key)}${dupIndex === 0 && facts.slotNames[key] ? `<div class="small muted">${esc(itemOf(ctx, facts.slotNames[key])?.name ?? "")}</div>` : ""}${maxDup > 1 ? `<div class="small muted">ช่องที่ ${dupIndex + 1}</div>` : ""}</td>${setColumns.map((column) => `<td class="center">${swatch(ctx, slotColors(column.slots, key)[dupIndex] ?? "")}</td>`).join("")}</tr>`).join("");
    });
    const setActions = setColumns.map((column) => {
      if (!canEdit) return "";
      if (column.defined) return `<span class="bom-set-actions">${ui.openButton(`แก้ชุด ${column.code}`, "colorSetEdit", { base, code: column.code }, { className: "secondary small" })}${ui.button("ลบ", { action: "removeColorSet", args: { base, code: column.code }, className: "secondary small", confirmText: `ลบนิยามชุดสี ${column.code} ของ ${base}?`, ariaLabel: `ลบชุดสี ${column.code}` })}</span>`;
      return `<span class="bom-set-actions">${ui.button(`บันทึกชุด ${column.code} จากสินค้า`, { action: "learnColorSet", args: { fgCode: column.sample.item.code }, className: "secondary small", confirmText: "" })}</span>`;
    }).filter(Boolean).join(" ");
    const setCard = ui.card(`${ui.table(setHead, setRows, { emptyText: "สินค้านี้ไม่มีชิ้น SE/RB ที่ระบุสีในชั้นแรก" })}${setActions ? `<div class="rf-row bom-set-row">${setActions}</div>` : ""}`,
      { title: "ชุดสี", flush: true, actions: canEdit && facts.slotKeys.length ? ui.openButton("+ ชุดสีใหม่", "colorSetEdit", { base }, { className: "" }) : "" });
    // การ์ดแพ็กเกจ
    const pkgRows = facts.packages.map((entry) => `<tr><td>${ui.mono(entry.code)}<div class="small muted">${esc(entry.name || "")}</div></td><td>${entry.lines.map((line) => `<div>${ui.link(line.childCode, ctx.url("items", { sel: line.childCode }), "rf-mono")} <span class="small muted">× ${esc(rules.fmtQty(line.qty))} ${esc(uomText(ctx, itemOf(ctx, line.childCode)?.uom))}</span></div>`).join("")}</td><td class="nowrap">${canEdit ? `${ui.openButton("แก้", "packageEdit", { base, code: entry.code }, { className: "secondary small" })} ${ui.button("ลบ", { action: "removePackage", args: { base, code: entry.code }, className: "secondary small", confirmText: `ลบนิยามแพ็กเกจ ${entry.code} ของ ${base}?` })}` : ""}</td></tr>`);
    const undefinedPkgs = facts.pkgCodes.filter((code) => code && !facts.packages.some((entry) => entry.code === code));
    const pkgCard = ui.card(`${ui.table(["แพ็กเกจ", "บรรจุภัณฑ์ต่อ 1 FG", ""], pkgRows, { emptyText: "ยังไม่มีนิยามแพ็กเกจ: รุ่นใหม่จะใช้บรรจุภัณฑ์ของต้นแบบ" })}${undefinedPkgs.length && canEdit ? `<div class="rf-row bom-set-row"><span class="small muted">มีสินค้าแพ็กเกจ ${esc(undefinedPkgs.join(", "))} แต่ยังไม่นิยาม:</span> ${undefinedPkgs.map((code) => ui.openButton(`นิยาม ${code} จากสินค้า`, "packageEdit", { base, code, fromFg: facts.siblings.find((entry) => entry.pkg === code)?.item.code ?? "" }, { className: "secondary small" })).join(" ")}</div>` : ""}`,
      { title: "แพ็กเกจ", flush: true, actions: canEdit ? ui.openButton("+ แพ็กเกจใหม่", "packageEdit", { base, fromFg: facts.siblings[0]?.item.code ?? "" }, { className: "" }) : "" });
    // การ์ดรุ่นสินค้า: แพ็กเกจ × ชุดสี
    const matrixHead = ["แพ็กเกจ \\ ชุดสี", ...facts.setCodes.map((code) => ({ label: code, className: "center" }))];
    const matrixRows = facts.pkgCodes.map((pkg) => `<tr><td>${pkg ? ui.mono(pkg) : '<span class="muted">ไม่ระบุ</span>'}${facts.packages.some((entry) => entry.code === pkg) ? "" : pkg ? ' <span class="small muted">(ไม่มีนิยาม)</span>' : ""}</td>${facts.setCodes.map((set) => {
      const code = rules.buildFgCode(base, pkg, set);
      const existing = itemOf(ctx, code);
      if (existing) return `<td class="center">${ui.link(code, ctx.url("product", { code }), "rf-mono")}</td>`;
      return `<td class="center">${canEdit ? ui.button("สร้าง", { action: "createVariant", args: { base, pkg, colorSet: set }, className: "secondary small", confirmText: `สร้าง ${code} จากต้นแบบของฐานนี้ โดยใช้นิยามชุดสี ${set}${pkg ? ` และแพ็กเกจ ${pkg}` : ""}?` }) : '<span class="muted">—</span>'}</td>`;
    }).join("")}</tr>`);
    const matrixCard = ui.card(ui.table(matrixHead, matrixRows, { className: "bom-matrix" }), { title: "รุ่นสินค้า (แพ็กเกจ × ชุดสี)", flush: true });
    const html = `${pageHead}${picker}<div class="bom-dept-grid">${setCard}${pkgCard}${matrixCard}</div>`;
    return { html, bind: bindPick };
  };
  const swatchSet = (ctx, set) => `<span class="bom-setchip" title="${attr(set.slots.map((slot) => `${slot.key}=${slot.color}`).join(" · "))}">${esc(set.code)}: ${set.slots.map((slot) => esc(slot.color)).join(" ")}</span>`;
  // dialog: นิยาม/แก้ชุดสี — select สีต่อช่อง (ค่าเริ่มต้น: นิยามเดิม หรือสีของสินค้าต้นแบบตัวแรก)
  dialogs.colorSetEdit = (ctx, { base = "", code = "" }) => {
    const { ui } = ctx;
    const key = ctx.rules.canonicalCode(base);
    const facts = baseFacts(ctx, key);
    if (!facts.slotKeys.length) return null;
    const defined = code ? facts.definedSets.find((set) => set.code === code) : null;
    const template = defined?.slots ?? facts.siblings[0]?.slots ?? [];
    const options = colorOptionsOf(ctx);
    const rows = facts.slotKeys.flatMap((slotKey) => {
      const count = Math.max(1, slotColors(template, slotKey).length);
      return Array.from({ length: count }, (_, index) => `<tr><td>${ui.mono(slotKey)}${count > 1 ? `<div class="small muted">ช่องที่ ${index + 1}</div>` : ""}<div class="small muted">${esc(itemOf(ctx, facts.slotNames[slotKey])?.name ?? "")}</div><input type="hidden" name="slotKey[]" value="${attr(slotKey)}"></td><td>${ui.select("slotColor[]", options, { value: slotColors(template, slotKey)[index] ?? "", placeholder: "ใช้สีของต้นแบบ" })}</td></tr>`);
    });
    const body = `<form novalidate id="bom-colorset-form" data-rf-form="saveColorSet" data-rf-args="${attr(JSON.stringify({ base: key }))}" data-rf-success="บันทึกชุดสี {result}">
      <div class="rf-grid rf-g2">
        ${ui.field("รหัสชุดสี", defined ? `<input class="input rf-input" name="code" value="${attr(defined.code)}" readonly>` : ui.input("code", { required: true, placeholder: "เช่น A", list: "bom-colorset-codes", extra: 'autocapitalize="characters" maxlength="1" pattern="[A-Za-z]" title="ตัวอักษร A–Z ตัวเดียว ตามท้ายรหัสสินค้า"' }), { required: true })}
        ${ui.field("ชื่อ/คำอธิบาย", ui.input("name", { value: defined?.name ?? "", placeholder: "เช่น แดง-ดำ" }))}
      </div>
      <datalist id="bom-colorset-codes">${ctx.rules.COLOR_SETS.filter((value) => !facts.definedSets.some((set) => set.code === value)).map((value) => `<option value="${attr(value)}"></option>`).join("")}</datalist>
      ${ui.table(["ช่องสี", "สี"], rows)}
      <p class="small muted">ช่องที่ไม่เลือกใช้สีของสินค้าต้นแบบ · RB ใต้ SE เปลี่ยนสีตาม SE</p>
    </form>`;
    return { html: ui.dialog("colorSetEdit", defined ? `แก้ชุดสี ${defined.code} ของ ${key}` : `ชุดสีใหม่ของ ${key}`, body, { wide: true, footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="bom-colorset-form">บันทึก</button>` }) };
  };
  // dialog: นิยาม/แก้แพ็กเกจ — 8 แถว (รหัสชิ้น + ปริมาณต่อ 1 FG) ค่าเริ่มต้นจากนิยามเดิม หรือบรรทัดของซื้อชั้นแรกของสินค้าต้นแบบ
  dialogs.packageEdit = (ctx, { base = "", code = "", fromFg = "" }) => {
    const { ui, data, rules } = ctx;
    const key = rules.canonicalCode(base);
    const defined = code ? ctx.helpers.packageOf(data, key, String(code).toUpperCase()) : null;
    const source = !defined && fromFg ? approvedBomOf(ctx, rules.canonicalCode(fromFg)) : null;
    const prefill = defined?.lines ?? (source ? source.lines.filter((line) => itemOf(ctx, line.childCode)?.kind === "PURCHASED").map((line) => ({ childCode: line.childCode, qty: line.qty })) : []);
    const ROWS = Math.max(8, prefill.length + 2);
    const rows = Array.from({ length: ROWS }, (_, index) => `<tr><td>${ui.input("childCode[]", { value: prefill[index]?.childCode ?? "", list: "bom-pkg-items", placeholder: index === 0 ? "รหัสบรรจุภัณฑ์" : "", className: "rf-mono", extra: 'autocapitalize="characters"' })}</td><td>${ui.input("qty[]", { type: "number", step: "any", min: 0, value: prefill[index]?.qty ?? "" })}</td></tr>`);
    const body = `<form novalidate id="bom-package-form" data-rf-form="savePackage" data-rf-args="${attr(JSON.stringify({ base: key }))}" data-rf-success="บันทึกแพ็กเกจ {result}">
      <div class="rf-grid rf-g2">
        ${ui.field("รหัสแพ็กเกจ", defined ? `<input class="input rf-input" name="code" value="${attr(defined.code)}" readonly>` : ui.input("code", { value: String(code ?? "").toUpperCase(), required: true, placeholder: "เช่น P", list: "bom-package-codes", extra: 'autocapitalize="characters" maxlength="4"' }), { required: true })}
        ${ui.field("ชื่อ/คำอธิบาย", ui.input("name", { value: defined?.name ?? "", placeholder: "เช่น ถุง + ลังรวม 40 ชุด" }))}
      </div>
      <datalist id="bom-package-codes">${rules.PACKAGES.map((value) => `<option value="${attr(value)}"></option>`).join("")}</datalist>
      <datalist id="bom-pkg-items">${data.items.filter((item) => item.kind === "PURCHASED" && item.active !== false).map((item) => `<option value="${attr(item.code)}">${esc(item.name.slice(0, 50))}</option>`).join("")}</datalist>
      ${ui.table(["บรรจุภัณฑ์ (ชิ้น)", "ปริมาณต่อ 1 FG"], rows)}
      ${noteLine("วิธีใช้แพ็กเกจกับรุ่นใหม่", `${source ? `ตั้งต้นจากของซื้อชั้นแรกของ ${esc(source.itemCode)} ลบแถวที่ไม่ใช่บรรจุภัณฑ์ (เช่น สติ๊กเกอร์) ออก · ` : ""}ตอนสร้างรุ่นใหม่ ระบบถอดบรรทัดที่อยู่ในแพ็กเกจใดก็ตามของฐานนี้ออกจากต้นแบบ แล้วใส่บรรทัดของแพ็กเกจที่เลือกแทน`)}
    </form>`;
    return { html: ui.dialog("packageEdit", defined ? `แก้แพ็กเกจ ${defined.code} ของ ${key}` : `แพ็กเกจใหม่ของ ${key}`, body, { wide: true, footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="bom-package-form">บันทึก</button>` }) };
  };
  dialogs.colorEdit = (ctx, { code = "" }) => {
    const { ui, data, rules } = ctx;
    const color = (data.colors ?? []).find((entry) => entry.code === String(code).toUpperCase()) ?? null;
    const body = `<form novalidate id="bom-color-form" data-rf-form="saveColor" data-rf-success="บันทึกสี {result}">
      <div class="rf-grid rf-g2">
        ${ui.field("รหัสสี (แม่สี + เฉด)", ui.input("code", { value: color?.code ?? String(code).toUpperCase(), required: true, placeholder: "เช่น OR01", list: "bom-color-codes", extra: 'autocapitalize="characters" maxlength="4"' }), { required: true })}
        ${ui.field("ชื่อ", ui.input("name", { value: color?.name ?? "", placeholder: "เช่น ส้ม" }))}
      </div>
      <datalist id="bom-color-codes">${colorOptionsOf(ctx).map((option) => `<option value="${attr(option.value)}">${esc(option.label)}</option>`).join("")}</datalist>
      <p class="small muted">แม่สีที่รู้จัก: ${esc(Object.entries(rules.COLOR_MASTERS).filter(([master]) => master !== "XX").map(([master, name]) => `${master} ${name}`).join(" · "))}</p>
    </form>`;
    return { html: ui.dialog("colorEdit", color ? `แก้สี ${color.code}` : "เพิ่ม/แก้สี", body, { footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="bom-color-form">บันทึก</button>` }) };
  };

  // dialog: เพิ่ม/แก้ชิ้นงานเดี่ยว (ชิ้นที่ไม่อยู่ในต้นไม้ไหน เช่น ของซื้อที่เตรียมไว้ก่อน)
  dialogs.itemEdit = (ctx, { code = "" }) => {
    const { ui, rules, data } = ctx;
    const item = code ? itemOf(ctx, code) : null;
    const kind = item?.kind ?? "PURCHASED";
    const rubber = item?.rubber ?? {};
    const deptOptions = rules.DEPTS.map((value) => ({ value, label: rules.DEPT_LABEL[value] }));
    const body = `<form novalidate id="bom-item-form" data-rf-form="saveItem" data-rf-success="บันทึกชิ้นงาน {result}"${item ? "" : ' data-rf-args=\'{"create":true}\''}>
      <div class="rf-grid rf-g2">
        ${ui.field("รหัสชิ้นงาน", item ? `<input class="input rf-input" name="code" value="${attr(item.code)}" readonly>` : ui.input("code", { required: true, placeholder: "เช่น B25-1520" }), { required: true })}
        ${ui.field("หมวด / ชนิด", kindSelect(ctx, "kind", kind), { required: true })}
      </div>
      ${ui.field("ชื่อชิ้นงาน", ui.input("name", { value: item?.name ?? "", required: true }), { required: true })}
      <div class="rf-grid rf-g3">
        ${ui.field("แผนกเจ้าของ (ใช้แยกงาน)", ui.select("ownerDept", deptOptions, { value: item?.ownerDept ?? rules.ownerDeptOf(kind), extra: item ? "" : 'title="ชิ้นใหม่: ตามชนิดที่เลือก แก้ทับได้"' }))}
        ${ui.field("หน่วยนับ", ui.select("uom", UOM_OPTIONS(ctx), { value: item?.uom ?? "pcs" }), { required: true })}
        ${ui.field("น้ำหนัก (กรัม/หน่วย)", ui.input("weightG", { type: "number", step: "any", min: 0, value: item?.weightG ?? "" }))}
      </div>
      <fieldset class="bom-fieldset"><legend>ข้อมูลยาง (เฉพาะ RB / SE)</legend>
        <div class="rf-grid rf-g3">
          ${ui.field("รหัสสูตรยาง (RB)", ui.input("rubber.compound", { value: rubber.compound ?? "", list: "bom-compound-list-dialog", extra: item?.kind === "RB" && rubber.compound ? 'readonly title="เปลี่ยนสูตรยางที่ปุ่ม “แก้ข้อมูลเส้นยาง” ในหน้าของเส้นยาง"' : "" }))}<datalist id="bom-compound-list-dialog">${data.compounds.map((entry) => `<option value="${attr(entry.code)}"></option>`).join("")}</datalist>
          ${ui.field("ประเภท (01 ตัน / 02 มีรู / 03 แผ่น)", ui.input("rubber.type", { value: rubber.type ?? "" }))}
          ${ui.field("สี (แม่สี+เฉด)", ui.input("rubber.color", { value: rubber.color ?? "", placeholder: "OR01" }))}
          ${ui.field("ความยาว", `<div class="bom-length-pair">${ui.input("rubber.lengthMm", { type: "number", step: "any", value: rubber.lengthMm ?? "", extra: 'aria-label="ความยาว (ตัวเลข)"' })}${ui.select("rubber.lengthUnit", Object.entries(rules.LENGTH_UNITS).map(([value, label]) => ({ value, label })), { value: rules.lengthUnitOf(item ? { ...item, kind: item.kind } : { kind: "RB" }), extra: 'aria-label="หน่วยความยาว" title="หน่วยของตัวเลขความยาว (ชิ้นเดิมที่ยังไม่เคยตั้ง: เส้นยาง RB เป็นซม. ชิ้นยาง SE เป็นมม.)"' })}</div>`)}
          ${ui.field("รู/ความหนา (มม.)", ui.input("rubber.holeMm", { type: "number", step: "any", value: rubber.holeMm ?? "" }))}
          ${ui.field("วงนอก (มม.)", ui.input("rubber.odMm", { type: "number", step: "any", value: rubber.odMm ?? "" }))}
          ${ui.field("กก. ต่อเส้น/ม้วน (RB)", ui.input("rubber.kgPerRoll", { type: "number", step: "any", value: rubber.kgPerRoll ?? "" }))}
          ${ui.field("ความยาวตัด (ซม.) (RB)", ui.input("rubber.cutLengthCm", { type: "number", step: "any", value: rubber.cutLengthCm ?? "" }))}
          ${ui.field("ชิ้นที่ตัดได้ต่อเส้น (RB)", ui.input("rubber.pcsPerRoll", { type: "number", step: "any", value: rubber.pcsPerRoll ?? "" }))}
          ${ui.field("SE ที่ได้ต่อ 1 GR (RB)", ui.input("rubber.sePerGr", { type: "number", step: "any", value: rubber.sePerGr ?? "" }))}
        </div>
      </fieldset>
    </form>`;
    // ชิ้นใหม่: เปลี่ยนชนิด → แผนกเจ้าของตามชนิดนั้น (เดิมค้างเป็นค่าแรก ทำให้ SE/RB ที่เพิ่มทางนี้กลายเป็นงานของแผนกผิดตอนปล่อยผลิต)
    // ชิ้นเดิมคงแผนกที่บันทึกไว้ (เช่น SUBPART ของแผนกอื่น) ให้ผู้ใช้แก้เอง
    const bind = (dialog) => {
      if (item) return bindToggle(dialog);
      const kindSelect = dialog.querySelector('select[name="kind"]');
      const deptSelect = dialog.querySelector('select[name="ownerDept"]');
      if (!kindSelect || !deptSelect) return;
      const unitSelect = dialog.querySelector('select[name="rubber.lengthUnit"]');
      let unitTouched = Boolean(item?.rubber?.lengthUnit);
      unitSelect?.addEventListener("change", () => { unitTouched = true; });
      kindSelect.addEventListener("change", () => {
        deptSelect.value = rules.ownerDeptOf(kindSelect.value);
        if (unitSelect && !unitTouched) unitSelect.value = rules.lengthUnitOf({ kind: kindSelect.value });
      });
    };
    // ปุ่มเลิกใช้/เปิดใช้: ส่งเรคคอร์ดที่เก็บอยู่ตอนกด (จาก store) พลิกเฉพาะ active ไม่ส่งชื่อ/หน่วยที่ค้างมาตั้งแต่เปิด dialog จึงไม่ทับการเปลี่ยนชื่อของคนอื่น ·
    // ถ้าฟอร์มมีค่าที่แก้ไว้แต่ยังไม่บันทึก ถามก่อนว่าจะทิ้ง (ปุ่มนี้ไม่บันทึกค่าในฟอร์ม) · ถ้าสถานะเปลี่ยนไปแล้วตั้งแต่เปิด dialog ไม่ทำต่อ
    const bindToggle = (dialog) => {
      const button = dialog.querySelector("[data-bom-item-toggle]");
      if (!button) return;
      const form = dialog.querySelector("#bom-item-form");
      const snapshot = () => JSON.stringify([...(form?.querySelectorAll("input[name], select[name]") ?? [])].map((field) => [field.name, field.value]));
      const opened = snapshot();
      button.addEventListener("click", async () => {
        const stored = ctx.store.data().items.find((row) => row.code === item.code);
        if (!stored) { showToast(`ไม่พบชิ้นงาน ${item.code} แล้ว`, "error"); return; }
        if ((stored.active === false) !== retired) { showToast(`สถานะของ ${item.code} ถูกเปลี่ยนไปแล้ว ปิดหน้าต่างนี้แล้วเปิดใหม่`, "error"); return; }
        if (snapshot() !== opened && !(await confirmDialog({ title: "ทิ้งการแก้ไขที่ยังไม่บันทึก?", message: `ค่าที่แก้ในฟอร์มยังไม่ได้บันทึก และ${toggleText}จะไม่บันทึกค่าเหล่านั้น (กด “บันทึก” ก่อนถ้าต้องการเก็บไว้)`, confirmLabel: "ทิ้งการแก้ไข", danger: true }))) return;
        if (!(await confirmDialog(ui.confirmOptions(button)))) return;
        if (!ctx.runAction("saveItem", { code: stored.code, kind: stored.kind, name: stored.name, uom: stored.uom, active: retired }, button.dataset.rfSuccess)) return;
        dialog.close?.();
        renderRoute();
      });
    };
    // เลิกใช้ = ซ่อนจากตัวเลือกบรรทัด BOM / สินค้าในใบสั่งผลิตใหม่ / ตั้งต้นจาก · BOM และใบสั่งผลิตเดิมที่ใช้ชิ้นนี้ยังใช้ได้ · ส่งผ่าน saveItem (ชื่อ action ที่ฐานข้อมูลรับอยู่แล้ว)
    const retired = item?.active === false;
    const toggleText = retired ? "เปิดใช้อีกครั้ง" : "เลิกใช้ชิ้นงาน";
    const toggle = item && ctx.helpers.canPlan(ctx.user)
      ? `<button class="btn rf-btn secondary" type="button" data-bom-item-toggle data-rf-confirm="${attr(retired ? `เปิดใช้ ${item.code} อีกครั้ง? ชิ้นงานจะกลับมาอยู่ในตัวเลือกตามปกติ` : `เลิกใช้ ${item.code}? ชิ้นงานจะไม่แสดงในตัวเลือกเมื่อเพิ่มส่วนประกอบหรือสินค้าในใบสั่งผลิตใหม่ ส่วน BOM และใบสั่งผลิตเดิมที่ใช้ชิ้นนี้ยังใช้ได้ตามปกติ`)}" data-rf-success="${attr(retired ? `เปิดใช้ ${item.code} อีกครั้งแล้ว` : `เลิกใช้ ${item.code} แล้ว`)}">${toggleText}</button>`
      : "";
    return { html: ui.dialog("itemEdit", item ? `แก้ข้อมูล ${item.code}${retired ? " (เลิกใช้)" : ""}` : "เพิ่มชิ้นงานเดี่ยว", body, { wide: true, footer: `${toggle}${ui.closeButton()}<button class="btn rf-btn" type="submit" form="bom-item-form">บันทึก</button>` }), bind };
  };

  // ---------- วันพักยางก่อน QA ปล่อย (แผนผลิต · app_gantt_settings / app_gantt_rest_days_save ของ 20270220010000) ----------
  // เฉพาะเส้นยาง (RB) · ค่าจากฐานข้อมูลผ่าน modules/gantt-data.js (โหลดครั้งแรกแล้ววาดหน้าใหม่) · ไม่ตั้ง = ค่าตั้งต้น (4 วันตามปฏิทิน)
  // แก้ได้: ผู้จัดการแผนก QA / RB · ฝ่ายวางแผน · ผู้จัดการโรงงาน · ผู้ช่วยผู้จัดการโรงงาน · admin (rights.restDays จากฐานข้อมูล ซ่อนแค่ปุ่ม สิทธิ์จริงตัดสินที่ฐานข้อมูล)
  // ทุกการแก้ต้องมีเหตุผล · ประวัติของชิ้นนี้อยู่ในหน้าต่างแก้ · ฐานข้อมูลยังไม่มี RPC / โหลดไม่สำเร็จ / ยังโหลดไม่เสร็จ = ไม่มีแถวและปุ่ม
  // force = หลังบันทึกจากหน้าต่างนี้ (ล้างสถานะกำลังแก้ของหน้า BOM ก่อน ไม่เช่นนั้นการพิมพ์ในหน้าต่างทำให้หน้าไม่ถูกวาดใหม่) · ไม่ force = โหลดเสร็จครั้งแรก (ไม่วาดทับฟอร์มที่แก้ค้าง)
  const restRepaint = (force = false) => {
    try {
      if (typeof renderRoute !== "function") return;
      if (force) root.MNP_BOM?.clearEditing?.();
      else if (root.MNP_BOM?.isEditing?.()) return;
      renderRoute();
    } catch { /* ออกจากหน้าแล้ว */ }
  };
  function ganttSettingsNow() {
    const D = root.MNP_GANTT_DATA;
    if (typeof D?.settings !== "function") return null;
    try {
      if (D.needsSettings()) D.loadSettings().then((state) => { if (state?.status === "ready") restRepaint(); }, () => {});
      const state = D.settings();
      return state.status === "ready" && state.data ? state.data : null;
    } catch { return null; }
  }
  const restDaysOf = (settings, code) => (Object.hasOwn(settings.restDays, code) ? settings.restDays[code] : null);
  // แถว [ป้าย, HTML] ของรายการข้อเท็จจริง (ui.kv) · ไม่ใช่เส้นยาง / ยังไม่มีค่า = null
  pages.restDaysFact = (ctx, item) => {
    if (!item || item.kind !== "RB") return null;
    const settings = ganttSettingsNow();
    if (!settings) return null;
    const own = restDaysOf(settings, item.code);
    const text = own === null ? `${settings.defaultRestDays} วัน (ค่าตั้งต้น)` : `${own} วัน`;
    const edit = settings.rights.restDays ? ` ${ctx.ui.openButton("แก้", "restDaysEdit", { code: item.code }, { className: "secondary small", ariaLabel: `แก้วันพักยางของ ${item.code}` })}` : "";
    return ["พักยางก่อน QA ปล่อย", `${esc(text)}${edit}`];
  };
  // ข้อความค่าวันพักในประวัติ (null = ค่าตั้งต้น)
  const restText = (value, settings) => (value === null || value === undefined ? `ค่าตั้งต้น ${settings.defaultRestDays} วัน` : `${value} วัน`);
  dialogs.restDaysEdit = (ctx, { code = "" }) => {
    const { ui, rules } = ctx;
    const settings = ganttSettingsNow();
    const item = code ? itemOf(ctx, code) : null;
    if (!settings?.rights.restDays || !item || item.kind !== "RB") return null;
    const own = restDaysOf(settings, item.code);
    const history = settings.history.filter((row) => row.kind === "rest_days" && row.itemCode === item.code);
    const historyHtml = history.length
      ? `<ol class="bom-rest-history">${history.map((row) => `<li><span class="small muted">${esc(`${rules.fmtDateTime(row.at)} · ${row.actorName}`)}</span><div>${esc(`${restText(row.oldValue, settings)} → ${restText(row.newValue, settings)}`)}</div><div class="small">${esc(row.reason)}</div></li>`).join("")}</ol>`
      : '<p class="small muted">ยังไม่เคยแก้</p>';
    const body = `<form novalidate id="bom-rest-form" data-bom-rest-form>
      ${ui.field("วันพักยาง (วันตามปฏิทิน 0–30)", ui.input("restDays", { type: "number", step: "1", min: "0", max: "30", value: String(own ?? settings.defaultRestDays), required: true, extra: 'inputmode="numeric"' }), { required: true, hint: own === null ? esc(`ยังไม่ได้ตั้ง ใช้ค่าตั้งต้น ${settings.defaultRestDays} วัน`) : "" })}
      ${own === null ? "" : `<label class="bom-confirm-line"><input type="checkbox" name="useDefault" data-bom-rest-default> กลับไปใช้ค่าตั้งต้น ${esc(String(settings.defaultRestDays))} วัน</label>`}
      ${ui.field("เหตุผล", `<textarea class="textarea rf-textarea" name="reason" rows="2" maxlength="500" required></textarea>`, { required: true })}
      <p class="bom-rest-error" role="alert" data-bom-rest-error hidden></p>
    </form>
    <h4 class="bom-h3">ประวัติการแก้</h4>${historyHtml}`;
    const bind = (dialog) => {
      const form = dialog.querySelector("[data-bom-rest-form]");
      const input = form?.querySelector('input[name="restDays"]');
      const reset = form?.querySelector("[data-bom-rest-default]");
      const error = form?.querySelector("[data-bom-rest-error]");
      const show = (message) => { if (!error) return; error.textContent = message; error.hidden = !message; };
      reset?.addEventListener("change", () => { if (input) input.disabled = reset.checked; });
      form?.addEventListener("submit", async (event) => {
        event.preventDefault();
        const D = root.MNP_GANTT_DATA;
        const useDefault = reset?.checked === true;
        const raw = String(input?.value ?? "").trim();
        const days = useDefault ? null : Number(raw);
        if (!useDefault && (raw === "" || !Number.isInteger(days) || days < 0 || days > 30)) { show("กรอกวันพักยางเป็นจำนวนเต็ม 0–30"); input?.focus?.(); return; }
        if (!useDefault && days === own) { show("ค่าเท่าเดิม ไม่มีอะไรต้องบันทึก"); return; }
        const reason = String(form.querySelector('[name="reason"]')?.value ?? "");
        const clean = D?.cleanReason ? D.cleanReason(reason) : reason.trim();
        if (!clean) { show("กรุณาระบุเหตุผล 3–500 ตัวอักษร"); form.querySelector('[name="reason"]')?.focus?.(); return; }
        if (typeof D?.saveRestDays !== "function") { show("บันทึกไม่ได้ในหน้านี้"); return; }
        const buttons = [...dialog.querySelectorAll('button[type="submit"]')];
        buttons.forEach((button) => { button.disabled = true; });
        const saved = await D.saveRestDays({ itemCode: item.code, restDays: days, reason: clean });
        buttons.forEach((button) => { button.disabled = false; });
        if (!saved.ok) { show(saved.message); return; }
        showToast(`บันทึกวันพักยางของ ${item.code} แล้ว`);
        dialog.close?.();
        restRepaint(true);
      });
    };
    return { html: ui.dialog("restDaysEdit", `วันพักยางก่อน QA ปล่อย · ${item.code}`, body, { footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="bom-rest-form">บันทึก</button>` }), bind };
  };

  // ---------- สูตรยาง ↔ RubberFlow ----------
  // สูตรของ RubberFlow ที่หน้า BOM อ่าน: หนึ่งรหัสสูตรหนึ่งแถว (revision ที่อนุมัติแล้ว ไม่มีก็ร่างล่าสุด) · โหมดฐานข้อมูล RubberFlow อาจยังไม่ได้โหลด (เปิดจากหน้า BOM ก่อน)
  // จึงสั่งโหลดให้และวาดหน้า BOM ใหม่เมื่อเสร็จ ระหว่างนั้นยังไม่มีรายการ
  const rfStore = (ctx) => { try { return ctx.rubberflow()?.store ?? null; } catch { return null; } };
  const rfRemote = (ctx) => Boolean(rfStore(ctx)?.isRemote?.());
  const rfReady = (ctx) => { const store = rfStore(ctx); return Boolean(store) && (!store.isRemote?.() || store.status() === "ready"); };
  // RubberFlow ยังไม่ได้โหลดหรือกำลังโหลดจากฐานข้อมูล (เช่น กลับมาจาก #/rubberflow ระหว่างโหลด): สั่งโหลดให้ครั้งเดียว (ตะขอเดียวต่อรอบ) แล้ววาดหน้า BOM ใหม่เมื่อเสร็จถ้ายังอยู่หน้านี้
  // คืน true = ข้อมูลยังไม่พร้อม (ผู้เรียกแสดงสถานะกำลังโหลดแทนการเงียบ) · ใช้ร่วมกันทุกทางที่อ่าน RubberFlow (สูตร ใบสั่งซื้อ WO งานของคลัง)
  let rfWakeHooked = false;
  const rfWake = (ctx) => {
    const store = rfStore(ctx);
    if (!store?.isRemote?.() || !["idle", "loading"].includes(store.status())) return false;
    if (!rfWakeHooked) {
      rfWakeHooked = true;
      // ผู้ใช้กำลังแก้ฟอร์มหรือเปิด dialog อยู่ (MNP_BOM.isEditing): ไม่วาดทับสิ่งที่พิมพ์ค้าง ข้อมูลเคมีแสดงเมื่อหน้าวาดครั้งถัดไป
      // หน้าของโมดูลแผนก (#/sa ฯลฯ) ที่ใช้ตัวช่วยของหน้านี้ (เช่น orderEditState ของหน้าใบของฝ่ายขาย) วาดใหม่ด้วย (MNP_FACTORY.onDeptRoute)
      const done = () => { rfWakeHooked = false; try { if ((currentRoute().path === "pp" || root.MNP_FACTORY?.onDeptRoute?.()) && !root.MNP_BOM?.isEditing?.()) renderRoute(); } catch { /* ออกจากหน้า BOM แล้ว */ } };
      store.ensureLoaded().then(done, done);
    }
    return true;
  };
  // WO ของ RubberFlow ที่โหลดจากฐานข้อมูลแล้ว (null = ยังไม่โหลด หรือโหมดในเครื่อง) · สั่งโหลดให้เมื่อยังไม่ได้โหลด (เหมือน rfRecipes) เพื่อรู้ว่างานที่ผูก WO เริ่มแล้วหรือยัง
  const rfOrdersOf = (ctx) => {
    const store = rfStore(ctx);
    if (!store?.isRemote?.()) return null;
    rfWake(ctx);
    if (!rfReady(ctx)) return null;
    try { return store.data().orders ?? null; } catch { return null; }
  };
  // ---------- ใบสั่งผลิตยาง (WO) ของฝ่ายวางแผน (โรงงานขั้น 6) ----------
  // เปิดใบสั่งผลิตยางเองและปล่อยผลิต WO (planned → released) ทำที่นี่โดยฝ่ายวางแผน แผนก RB เริ่มงานได้หลังปล่อยแล้ว (ที่ #/rubberflow) · ใช้ dialog และคำสั่งของ RubberFlow ชุดเดียวกัน (ปุ่มอยู่ใน [data-rf-scope] ผูกด้วยตัวผูกของ RubberFlow)
  // WO ที่ BOM เปิดให้ตอนปล่อยผลิตใบ PI อยู่ในสถานะวางแผนรอปล่อยผลิตเช่นกัน · ฐานข้อมูลตัดสินสิทธิ์จริง (เปิดใหม่และปล่อยผลิต = กลุ่มวางแผนเท่านั้น)
  const rfCanDo = (ctx, permission) => { try { return Boolean(ctx.rubberflow()?.can?.(permission)); } catch { return false; } };
  const rfScopeOf = (html) => (html ? `<span data-rf-scope="rubberflow">${html}</span>` : "");
  const woReleaseButton = (ctx, woId) => {
    const wo = (rfOrdersOf(ctx) ?? []).find((row) => row.id === woId);
    if (!wo || wo.status !== "planned" || !rfCanDo(ctx, "releaseOrder")) return "";
    return rfScopeOf(ctx.ui.button("ปล่อยผลิต", { action: "setOrderStatus", args: { id: wo.id, status: "released" }, className: "small", confirmText: `ปล่อยผลิต ${wo.id}? แผนก RB จะเริ่มงานได้`, ariaLabel: `ปล่อยผลิต ${wo.id}` }));
  };
  const woOpenButton = (ctx) => (rfOrdersOf(ctx) && rfCanDo(ctx, "createOrder") ? rfScopeOf(ctx.ui.openButton("เปิดใบสั่งผลิตยาง", "createOrder", {}, { className: "secondary" })) : "");
  // WO ของงาน RB: เลขเป็นลิงก์ไปใบสั่งผลิตใน RubberFlow เฉพาะผู้ที่เปิดหน้านั้นได้ (คนอื่นเห็นเป็นข้อความ) · ตามด้วยปุ่มปล่อยผลิตเมื่อ WO ยังรอปล่อย
  const woRef = (ctx, woId, label = woId) => {
    const href = root.MNP_FACTORY?.rfOrderHref?.(woId) ?? null;
    return `${href ? ctx.ui.link(label, href) : esc(label)}${woReleaseButton(ctx, woId)}`;
  };
  // ตาราง WO ที่รอฝ่ายวางแผนปล่อยผลิต (หน้ารายการใบ PI ของฝ่ายวางแผน) · ไม่มีใบรอ = ไม่มีการ์ด
  function woWaitingCard(ctx) {
    const waiting = (rfOrdersOf(ctx) ?? []).filter((wo) => wo.status === "planned");
    if (!waiting.length || !rfCanDo(ctx, "releaseOrder")) return "";
    const { ui, rules, data } = ctx;
    const rows = waiting.map((wo) => {
      const job = wo.sourceJobId ? data.jobs.find((entry) => entry.id === wo.sourceJobId) : null;
      const origin = job ? ui.link(job.orderId, ctx.url("orders", { sel: job.orderId, tab: "jobs" })) : '<span class="muted">เปิดเอง</span>';
      return `<tr><td>${root.MNP_FACTORY?.rfOrderHref?.(wo.id) ? ui.link(wo.id, root.MNP_FACTORY.rfOrderHref(wo.id), "rf-mono") : ui.mono(wo.id)}</td><td>${esc(wo.customer ?? "")}<div class="small muted rf-mono">${esc(wo.productCode || wo.recipeId || "")}</div></td><td class="right rf-mono">${esc(`${rules.fmtQty(wo.targetQty)} ${uomText(ctx, wo.uom)}`)}</td><td class="nowrap">${esc(rules.fmtDate(wo.dueDate))}</td><td>${origin}</td><td class="right">${woReleaseButton(ctx, wo.id)}</td></tr>`;
    });
    return ui.card(ui.table(["WO", "ลูกค้า / สินค้า", { label: "จำนวน", className: "right" }, "กำหนดส่ง", "ใบ PI", ""], rows), { title: `ใบสั่งผลิตยางที่รอปล่อยผลิต (${waiting.length})`, flush: true });
  }
  // ผูกปุ่มของ RubberFlow ที่อยู่ใน [data-rf-scope] ของหน้า BOM (ctx ของ RubberFlow: dialog เปิดใบสั่งผลิต และคำสั่งปล่อยผลิต)
  function bindRfScopes(ctx, node) {
    const slots = [...(node?.querySelectorAll?.("[data-rf-scope]") ?? [])];
    if (!slots.length || typeof root.MNP_RUBBERFLOW_BIND !== "function") return;
    let rfCtx = null;
    try { rfCtx = ctx.rubberflow()?.context?.(new URLSearchParams()) ?? null; } catch { rfCtx = null; }
    if (rfCtx) slots.forEach((slot) => root.MNP_RUBBERFLOW_BIND(slot, rfCtx));
  }
  // เหตุผลที่ฐานข้อมูลยังเปิด WO ให้งาน RB นี้ไม่ได้ตอนปล่อยผลิต (เช็กชุดเดียวกับ dialog jobRubberflow และกฎของฐานข้อมูล) · ว่าง = เปิดได้ แต่ยังไม่มี WO (เช่น ปล่อยผลิตก่อนมีระบบนี้ หรือ WO ถูกยกเลิก)
  function rbJobWoReason(ctx, job) {
    const item = itemOf(ctx, job.itemCode);
    const code = item?.rubber?.compound;
    if (!code) return "ไม่มีรหัสสูตรยาง";
    const compound = ctx.data.compounds.find((entry) => entry.code === code);
    if (!compound?.recipeId) return "ยังไม่ผูกสูตร RubberFlow";
    if (!rfReady(ctx)) return "กำลังโหลดข้อมูล RubberFlow";
    const recipe = rfRecipes(ctx).find((row) => row.id === compound.recipeId);
    if (recipe?.status !== "approved") return `สูตร ${compound.recipeId} ยังไม่อนุมัติ`;
    if (Number(job.qtyPlanned) - Number(job.qtyDone || 0) <= 0) return "ไม่มียอดให้ผลิต";
    if (!ctx.helpers.rbJobKg(job, item, { scrapPct: 5, bom: approvedBomOf(ctx, item.code) })) return "คำนวณกิโลกรัมไม่ได้";
    return "";
  }
  // งาน RB ของใบที่ปล่อยผลิตแล้วที่ยังไม่มี WO ใน RubberFlow พร้อมเหตุผล (โหมดฐานข้อมูลเท่านั้น: ปล่อยผลิตแล้วฐานข้อมูลเปิด WO ให้งาน RB เอง) · งานที่มี WO แสดงเลข WO ในตารางงานอยู่แล้ว
  // แสดงครั้งเดียวที่หน้าใบ (pages.orderSteps วางใต้แถบขั้นตอน เห็นทุกแท็บและทุกขั้น) ไม่ซ้ำในแท็บงาน · คืนค่าว่างเมื่อไม่มีอะไรต้องเตือน
  function rbNoWoNote(ctx, order) {
    const { ui } = ctx;
    if (!order || !ctx.store?.isRemote?.() || !["released", "in_progress"].includes(order.status)) return "";
    const noWo = ctx.data.jobs.filter((job) => job.orderId === order.id && job.dept === "RB" && job.status !== "done" && !job.externalRef).map((job) => ({ job, reason: rbJobWoReason(ctx, job) }));
    if (!noWo.length) return "";
    return ui.callout("warn", `<div><strong>งาน RB ที่ยังไม่มี WO ใน RubberFlow</strong></div>${noWo.map(({ job, reason }) => `<div>${ui.mono(job.id)} ${esc(job.itemCode)}${reason ? ` — ${esc(reason)}` : ""}</div>`).join("")}<div class="small muted">แก้เหตุผลแล้วสร้างเองได้ที่เมนูงานของแผนก RB (ปุ่ม “สร้าง WO ใน RubberFlow”)${ctx.canSee("jobs") ? ` ${ui.link("ไปที่งานของแผนก", ctx.url("jobs"), "btn rf-btn secondary small")}` : ""}</div>`);
  }
  const rfRecipes = (ctx) => {
    const store = rfStore(ctx);
    if (!store) return [];
    rfWake(ctx);
    if (!rfReady(ctx)) return [];
    try {
      const all = store.data().recipes ?? [];
      const byId = new Map();
      for (const recipe of all) {
        const prev = byId.get(recipe.id);
        const rank = (row) => (row.status === "approved" ? 2 : row.status === "draft" ? 1 : 0);
        if (!prev || rank(recipe) > rank(prev) || (rank(recipe) === rank(prev) && Number(recipe.revision) > Number(prev.revision))) byId.set(recipe.id, recipe);
      }
      return [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    } catch { return []; }
  };
  pages.compounds = (ctx) => {
    const { data, ui, user } = ctx;
    const recipes = rfRecipes(ctx);
    // โหมดฐานข้อมูล: ฐานข้อมูลให้ผูกสูตรยางได้เฉพาะผู้แก้ข้อมูลหลัก (ฝ่ายวางแผน ผู้จัดการ admin) หัวหน้า RB ผูกได้เฉพาะโหมดสาธิตในเบราว์เซอร์
    const canLink = ctx.helpers.canPlan(user) || (user.role === "rb" && !ctx.store?.isRemote?.());
    const rows = data.compounds.filter((entry) => includes(`${entry.code} ${entry.name} ${entry.recipeId ?? ""}`, ctx.q)).sort((a, b) => a.code.localeCompare(b.code)).map((entry) => {
      const uses = data.items.filter((item) => item.kind === "RB" && item.rubber?.compound === entry.code);
      const recipe = recipes.find((row) => row.id === entry.recipeId);
      return `<tr><td>${ui.mono(entry.code)}<div class="small muted">${esc(entry.name)}</div></td><td>${entry.recipeId ? `${ui.mono(entry.recipeId)}<div class="small muted">${esc(recipe?.productCode ?? "")}</div>${recipe ? (recipe.status === "approved" ? ui.badge("good", "สูตรอนุมัติแล้ว") : ui.badge("warn", "สูตรยังไม่อนุมัติ")) : ui.badge("warn", rfRemote(ctx) && !rfReady(ctx) ? "กำลังโหลดสูตร…" : "ไม่พบสูตรนี้ใน RubberFlow")}` : ui.badge("warn", "ยังไม่ผูก")}</td><td class="right">${esc(String(uses.length))}</td><td class="nowrap">${canLink ? ui.openButton("ผูกสูตร", "compoundLink", { code: entry.code }, { className: "secondary small" }) : ""}</td></tr>`;
    });
    const html = `${head(ctx, "สูตรยาง ↔ RubberFlow", "รหัสคอมปาวด์ในรหัส RB (คอลัมน์ “สินค้า/สูตรยาง” ของชีต) ผูกกับสูตร PHR ที่อนุมัติใน RubberFlow เพื่อสร้างใบสั่งผลิตเส้นยางจากงานของแผนก RB", canLink ? ui.openButton("เพิ่มสูตรยาง", "compoundLink", {}, { className: "" }) : "")}
      ${recipes.length ? "" : rfRemote(ctx) ? ui.callout("warn", rfReady(ctx) ? "ยังไม่มีสูตรที่อนุมัติแล้วใน RubberFlow จึงยังผูกไม่ได้" : "กำลังโหลดสูตรจาก RubberFlow…") : ui.callout("warn", "ยังไม่พบข้อมูล RubberFlow ในเบราว์เซอร์นี้ · พิมพ์รหัสสูตรเองได้")}
      ${ui.card(`${searchForm(ctx, "ค้นหารหัสสูตรยาง…")}${ui.table(["สูตรยาง", "สูตร PHR ใน RubberFlow", { label: "ใช้ใน RB", className: "right" }, ""], rows, { emptyText: ctx.q ? "ไม่พบสูตรยาง" : "ยังไม่มีสูตรยาง" })}`, { flush: false })}`;
    return { html };
  };
  dialogs.compoundLink = (ctx, { code = "" }) => {
    const { ui, data } = ctx;
    const compound = data.compounds.find((entry) => entry.code === code);
    const recipes = rfRecipes(ctx).filter((recipe) => recipe.status === "approved");
    const recipeControl = recipes.length || rfRemote(ctx)
      ? ui.select("recipeId", recipes.map((recipe) => ({ value: recipe.id, label: recipe.productCode ? `${recipe.id} · ${recipe.productCode}` : recipe.id })), { value: compound?.recipeId ?? "", placeholder: "ไม่ผูก" })
      : ui.input("recipeId", { value: compound?.recipeId ?? "", placeholder: "รหัสสูตรใน RubberFlow เช่น RC-EPDM-DS01" });
    const body = `<form novalidate id="bom-compound-form" data-rf-form="linkCompound" data-rf-success="บันทึกสูตรยาง {result}">
      ${compound ? `<input type="hidden" name="code" value="${attr(compound.code)}">` : ui.field("รหัสสูตรยาง", ui.input("code", { required: true, placeholder: "เช่น B0006" }), { required: true })}
      ${ui.field("ชื่อ/คำอธิบาย", ui.input("name", { value: compound?.name ?? "" }))}
      ${ui.field("สูตร PHR ใน RubberFlow", recipeControl, { hint: esc(rfRemote(ctx) ? "แสดงเฉพาะสูตรที่อนุมัติแล้วใน RubberFlow" : recipes.length ? "แสดงเฉพาะสูตรที่อนุมัติแล้วใน RubberFlow" : "RubberFlow ยังไม่มีข้อมูล พิมพ์รหัสสูตรเอง") })}
    </form>`;
    const bind = (dialog) => {
      const select = dialog.querySelector('select[name="recipeId"]');
      const form = dialog.querySelector("form");
      form?.addEventListener("submit", () => {
        if (!select) return;
        const name = select.options?.[select.selectedIndex]?.textContent ?? "";
        let hidden = form.querySelector('input[name="recipeName"]');
        if (!hidden) { hidden = document.createElement("input"); hidden.type = "hidden"; hidden.name = "recipeName"; form.appendChild(hidden); }
        hidden.value = name;
      }, true);
    };
    return { html: ui.dialog("compoundLink", compound ? `ผูกสูตร ${compound.code}` : "เพิ่มสูตรยาง", body, { footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="bom-compound-form">บันทึก</button>` }), bind };
  };

  // ---------- ตรวจข้อมูล ----------
  // ข้อมูลที่ควรแก้ คำนวณจากข้อมูลในหน้าด้วยกฎเดียวกับ action (rules.auditMaster) · เฉพาะกลุ่มแรก (ใช้ใน BOM แล้วแต่ยังไม่มี BOM) ที่ทำให้ปล่อยผลิต/ระเบิด BOM ไม่ได้ กลุ่มอื่นเป็นคุณภาพข้อมูล · ทุกคนที่เห็นเมนู BOM ดูได้ ปุ่มแก้เฉพาะฝ่ายวางแผนขึ้นไป
  // ตรวจปริมาณเส้นยางกับข้อมูลการตัด (rbCut) เฉพาะเส้นที่มีข้อมูลการตัด · ไม่ตรวจอัตราส่วน RB ของ SE ที่ใช้ร่วมกันตอนนำเข้า: ข้อมูลนั้นไม่ได้เก็บหลังนำเข้า
  const CHECK_LIMIT = 200;
  pages.check = (ctx) => {
    const { ui, rules } = ctx;
    const canFix = ctx.helpers.canPlan(ctx.user);
    const audit = rules.auditMaster(ctx.data);
    const reasonText = { noCompound: "ยังไม่ระบุรหัสสูตรยาง (ไม่มีทั้งในข้อมูลชิ้นงานและในบรรทัด BOM)" };
    const buildLink = (label) => (entry) => ui.link(label, buildUrl(ctx, entry.item.code), "btn rf-btn secondary small");
    const editButton = (label) => (entry) => ui.openButton(label, "itemEdit", { code: entry.item.code }, { className: "secondary small" });
    const groups = [
      { id: "noBom", title: "ใช้ใน BOM แล้วแต่ยังไม่มี BOM", hint: "ปล่อยผลิตไม่ได้จนกว่าจะมี BOM", list: audit.noBom, detail: (entry) => `ใช้ใน ${entry.usedIn.slice(0, 3).join(", ")}${entry.usedIn.length > 3 ? ` และอีก ${entry.usedIn.length - 3}` : ""}`, fix: buildLink("สร้าง BOM") },
      { id: "rbCompound", title: "เส้นยาง (RB) ที่ยังไม่มีสูตรยาง", hint: "", list: audit.rbCompound, detail: (entry) => entry.reasons.map((reason) => reasonText[reason]).join(" · "), fix: buildLink("แก้ BOM") },
      { id: "rbCut", title: "ปริมาณเส้นยางขัดกับข้อมูลการตัด", hint: "ปริมาณในบรรทัดต่างจากที่ข้อมูลการตัดของเส้นยางบอกเกิน 1% (เช่น ตัดได้ 10 ชิ้นต่อเส้น ควรใช้ 0.1 เส้นต่อ 1 ชิ้น) แก้ปริมาณในบรรทัดให้ตรง หรือแก้ข้อมูลการตัดที่เส้นยางถ้าข้อมูลการตัดผิด", list: audit.rbCut, detail: (entry) => `${entry.child.code}: ใช้ ${rules.fmtQty(entry.qty)} ${rules.uomLabel(entry.child.uom)} ต่อ 1 ${rules.uomLabel(entry.item.uom)} · ข้อมูลการตัดบอก ${rules.fmtQty(entry.expected)} ${rules.uomLabel(entry.child.uom)}`, fix: buildLink("แก้ BOM") },
      { id: "fgNoBom", title: "สินค้า (FG) ที่ยังไม่มี BOM", hint: "", list: audit.fgNoBom, detail: null, fix: buildLink("สร้าง BOM") },
      { id: "uomOther", title: "หน่วยนับเป็น “หน่วยอื่น”", hint: "หน่วยที่ระบบไม่รู้จักตอนนำเข้า เลือกหน่วยที่ถูกต้อง", list: audit.uomOther, detail: null, fix: editButton("แก้หน่วย") },
      { id: "generated", title: "รหัสที่ระบบสร้างให้ (XP-…)", hint: "ชิ้นทำเองที่ชีตไม่มีรหัส ตรวจชื่อและชนิดให้ถูกต้อง", list: audit.generated, detail: null, fix: editButton("แก้ข้อมูล") },
    ].filter((group) => group.list.length);
    const cards = groups.map((group) => {
      const columns = ["ชิ้นงาน", "ชนิด", ...(group.detail ? ["รายละเอียด"] : []), ...(canFix ? [""] : [])];
      const rows = group.list.slice(0, CHECK_LIMIT).map((entry) => `<tr><td>${ui.link(entry.item.code, ctx.url("items", { sel: entry.item.code }), "rf-mono")}<div class="small muted">${esc(entry.item.name)}</div></td><td class="small">${esc(kindLabel(ctx, entry.item.kind))}</td>${group.detail ? `<td class="small">${esc(group.detail(entry))}</td>` : ""}${canFix ? `<td class="nowrap">${group.fix(entry)}</td>` : ""}</tr>`);
      return ui.card(`${group.hint ? `<p class="small muted">${esc(group.hint)}</p>` : ""}${ui.table(columns, rows)}${group.list.length > CHECK_LIMIT ? `<p class="small muted">แสดง ${CHECK_LIMIT} จาก ${group.list.length} รายการ แก้แล้วรายการถัดไปจะขึ้นมา</p>` : ""}`,
        { title: esc(group.title), flush: true });
    });
    const html = `${head(ctx, "ตรวจข้อมูล", "ข้อมูลที่ควรแก้")}${cards.length ? cards.join("") : ui.card(ui.empty("ข้อมูลครบ ไม่มีรายการที่ต้องแก้"))}`;
    return { html };
  };

  // ---------- นำเข้าจาก Excel ----------
  pages.import = (ctx) => {
    const { ui, rules, user, store } = ctx;
    const canImport = ctx.helpers.canPlan(user);
    const size = store.size();
    const remote = store.isRemote(); // โหมดฐานข้อมูล: ข้อมูลหลักไม่ได้อยู่ใน localStorage จึงไม่มีเพดานขนาด
    const html = `${head(ctx, "นำเข้า BOM จาก Excel", "เลือกไฟล์ Material_*.xlsm หรือ DATA BOM.xlsx (ระบบเปิดชีต BOMSHEET หรือ DATA ให้) หรือคัดลอกแถวหัวตารางพร้อมบรรทัดของสินค้าที่ต้องการมาวาง ระบบประกอบเป็น BOM หลายชั้นและรายงานปัญหาก่อนบันทึก")}
      ${canImport ? "" : ui.callout("warn", "บทบาทนี้ดูได้อย่างเดียว การนำเข้าทำโดยฝ่ายวางแผนหรือผู้จัดการ")}
      ${ui.card(`<div class="rf-grid rf-g2">
          ${ui.field("วางข้อมูลจาก Excel (TSV) หรือ CSV", `<textarea class="textarea rf-textarea bom-paste" name="paste" rows="10" placeholder="ITEM\tน.น RB/g\tCODE\tรหัสแผนก\t… (วางทั้งแถวหัวตารางมาด้วย)" data-bom-paste></textarea>`)}
          <div>
            ${ui.field("หรือเลือกไฟล์", ui.filePick("bom-file", "", "เลือกไฟล์ Excel", { icon: "document", accept: ".xlsx,.xlsm,.tsv,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel.sheet.macroEnabled.12,text/plain,text/csv,text/tab-separated-values", title: ".xlsx .xlsm .tsv .csv · อ่านค่าที่บันทึกไว้ในไฟล์ ไม่รันมาโคร · ไฟล์ .xls แบบเก่าให้บันทึกเป็น .xlsx ก่อน", extra: "data-bom-file" }))}
            <div data-bom-sheet-field hidden>${ui.field("ชีต", ui.select("sheet", [], { extra: 'data-bom-sheet title="ชีตที่อ่านเข้าช่องวางข้อมูล"' }))}</div>
            ${ui.field("กลุ่มสินค้า", ui.select("group", [{ value: "TOY", label: "ของเล่น (DATA BOM.xlsx)" }, { value: "IND", label: "ยางอุตสาหกรรม" }], { value: "TOY", extra: "data-bom-group" }))}
            ${ui.field("ชื่อแหล่งข้อมูล", ui.input("source", { value: "DATA BOM.xlsx", extra: "data-bom-source" }))}
            <div class="rf-row"><button class="btn rf-btn" type="button" data-bom-check>ตรวจสอบ</button>${remote ? "" : `<span class="small muted">ข้อมูลในเบราว์เซอร์ตอนนี้ ${esc(rules.fmtQty(Math.round(size / 1000)))} KB (เพดาน localStorage ราว 5,000 KB)</span>`}</div>
          </div>
        </div>
        <div data-bom-report></div>`)}`;
    const bind = (rootNode) => {
      const paste = rootNode.querySelector("[data-bom-paste]");
      const report = rootNode.querySelector("[data-bom-report]");
      const file = rootNode.querySelector("[data-bom-file]");
      const sheetField = rootNode.querySelector("[data-bom-sheet-field]");
      const sheetSelect = rootNode.querySelector("[data-bom-sheet]");
      const sourceInput = rootNode.querySelector("[data-bom-source]");
      let built = null;
      let workbook = null;
      // ทุกการเลือกไฟล์/ชีตได้ลำดับใหม่ ผลที่เสร็จทีหลังแต่เป็นของการเลือกเก่าถูกทิ้ง (ชีต DATA อ่านช้ากว่า BOMSHEET จึงอาจเสร็จทีหลัง)
      let seq = 0;
      // หมายเหตุของชีตที่อ่านล่าสุด แสดงในรายงานของปุ่มตรวจสอบ (เขียน report ครั้งเดียว ปุ่มนำเข้าจึงยังผูก handler อยู่) ล้างเมื่อเลือกไฟล์ใหม่หรือแก้ช่องวาง
      let sheetNote = "";
      // ข้อความของชีตที่อ่านจากไฟล์ เก็บในหน่วยความจำ ไม่ใส่ช่องวางทั้งหมด: ชีต DATA ทั้งไฟล์ยาว 4.6 ล้านตัวอักษร เบราว์เซอร์จัดวางช่องข้อความขนาดนั้นหลายวินาที (หน้าค้าง)
      // ช่องวางแสดงตัวอย่างและอ่านอย่างเดียวจนกว่าจะเลือกไฟล์ใหม่หรือยกเลิกไฟล์ · การตรวจสอบอ่านจากข้อความนี้ก่อนช่องวาง
      let loaded = null;
      const PREVIEW_ROWS = 20;
      const clearLoaded = () => {
        loaded = null;
        if (paste) { paste.value = ""; paste.readOnly = false; }
      };
      const showLoaded = (rows) => {
        const X = root.MNP_BOM_XLSX;
        loaded = X.rowsToTsv(rows);
        paste.value = rows.length > PREVIEW_ROWS ? `${X.rowsToTsv(rows.slice(0, PREVIEW_ROWS))}\n… อ่านจากไฟล์ ${rules.fmtQty(rows.length)} แถว (แสดง ${PREVIEW_ROWS} แถวแรก) · จะวางเองให้ยกเลิกไฟล์ก่อน` : loaded;
        paste.readOnly = true;
      };
      paste?.addEventListener("input", () => { sheetNote = ""; });
      const showError = (error) => { if (report) report.innerHTML = ui.callout("bad", esc(error?.message ?? String(error))); };
      // ไฟล์ .xlsx/.xlsm: เปิดสมุดงาน (modules/bom-xlsx.js) อ่านชีตที่เลือก แสดงตัวอย่างในช่องวาง แล้วตรวจสอบเหมือนการวาง
      const loadSheet = async (book, name, mine) => {
        if (!paste) return;
        if (report) report.innerHTML = ui.callout("info", `กำลังอ่านชีต ${esc(name)}…`);
        try {
          const rows = await book.rows(name);
          if (mine !== seq) return;
          showLoaded(rows);
          sheetNote = rows.skippedCells ? `ข้ามค่า ${rows.skippedCells} ช่องที่อยู่เกินคอลัมน์ที่ ${root.MNP_BOM_XLSX.MAX_COLUMNS}` : "";
          await (root.MNP_BOM_XLSX.yieldToBrowser?.() ?? Promise.resolve()); // ให้เบราว์เซอร์วาดตัวอย่างและรับคลิกก่อน การตรวจสอบชีตทั้งไฟล์ใช้ราว 1 วินาที
          if (mine !== seq) return;
          rootNode.querySelector("[data-bom-check]")?.click(); // ตรวจสอบทันที รายงานบอกจำนวนสินค้า/ปัญหาของชีตนี้
        } catch (error) {
          if (mine !== seq) return;
          clearLoaded();
          sheetNote = "";
          showError(error);
        }
      };
      file?.addEventListener("change", async () => {
        const mine = ++seq;
        const picked = file.files?.[0];
        built = null;
        workbook = null;
        sheetNote = "";
        if (sheetField) sheetField.hidden = true;
        if (report) report.innerHTML = "";
        if (loaded) clearLoaded(); // ยกเลิกไฟล์ = กลับไปวางเอง · ข้อความที่ผู้ใช้วางเองอยู่ในช่องวางอยู่แล้ว ไม่แตะ
        if (!picked) return;
        if (sourceInput) sourceInput.value = picked.name.slice(0, 80);
        if (paste) paste.value = "";
        if (!root.MNP_BOM_XLSX?.isWorkbookName(picked.name)) {
          if (typeof FileReader === "undefined") return;
          const reader = new FileReader();
          reader.onload = () => { if (paste && mine === seq) paste.value = String(reader.result ?? ""); };
          reader.onerror = () => { if (mine === seq) showError(new Error(`อ่านไฟล์ ${picked.name} ไม่ได้`)); };
          reader.readAsText(picked);
          return;
        }
        if (report) report.innerHTML = ui.callout("info", `กำลังเปิด ${esc(picked.name)}…`);
        try {
          const book = await root.MNP_BOM_XLSX.openWorkbook(await picked.arrayBuffer());
          if (mine !== seq) return;
          if (!book.sheets.length) throw new Error("ไม่พบชีตในไฟล์นี้");
          workbook = book;
          if (sheetSelect) sheetSelect.innerHTML = book.sheets.map((sheet) => `<option value="${attr(sheet.name)}"${sheet.name === book.defaultSheet ? " selected" : ""}>${esc(sheet.name)}${sheet.hidden ? " (ซ่อน)" : ""}</option>`).join("");
          if (sheetField) sheetField.hidden = false;
          await loadSheet(book, book.defaultSheet, mine);
        } catch (error) {
          if (mine === seq) showError(error);
        }
      });
      sheetSelect?.addEventListener("change", () => {
        if (!workbook) return undefined;
        built = null;
        return loadSheet(workbook, sheetSelect.value, ++seq);
      });
      rootNode.querySelector("[data-bom-check]")?.addEventListener("click", () => {
        if (!paste || !report) return;
        try {
          const flat = rules.readFlatRows(loaded ?? paste.value);
          if (!flat.length) throw new Error("ไม่พบบรรทัดข้อมูลใต้หัวตาราง");
          const group = rootNode.querySelector("[data-bom-group]")?.value || "TOY";
          const source = String(rootNode.querySelector("[data-bom-source]")?.value || "Excel").slice(0, 80);
          // เลข XP- ของชิ้นที่ไม่มีรหัส: โหมดฐานข้อมูลต่อรหัสสุ่ม (ctx.store.idSuffix · ทั้งชุดใช้รหัสเดียว) กันผู้วางแผนสองคนได้รหัสซ้ำ · โหมดในเครื่องนับเหมือนเดิม
          // ชิ้น SUBPART ที่มีอยู่แล้ว (ชื่อ+หน่วย+แผนกเดียวกัน) ใช้รหัส XP- เดิม ไม่ออกรหัสใหม่ · กลุ่มสินค้าไม่ได้ถูกตรึงตอนตรวจสอบ: อ่านจากช่องตอนกดนำเข้า (ด้านล่าง)
          const result = rules.buildFromFlat(flat, { group, existingSubparts: rules.subpartIndex(ctx.data.items), ...rules.subpartOptions(ctx.data.items, remote ? ctx.store.idSuffix?.() : "") });
          built = { items: [...result.items.values()], boms: [...result.boms.entries()].map(([parentCode, lines]) => ({ parentCode, lines })), source };
          const r = result.report;
          const known = new Set(ctx.data.items.map((item) => item.code)); // ชุดเดียว ไม่ไล่หาทีละชิ้น (ชีตทั้งไฟล์มีหลายพันชิ้น)
          const existing = built.items.filter((item) => known.has(rules.canonicalCode(item.code))).length;
          const payloadSize = JSON.stringify(built).length;
          const tooBig = !remote && size + payloadSize > 4_500_000;
          const unlinked = r.compounds.filter((code) => !ctx.data.compounds.find((entry) => entry.code === code)?.recipeId);
          // บรรทัดที่ชนิดพ่อ/ลูกไม่เข้ากัน (เช่น ของซื้อมีส่วนประกอบ): importFlat ข้ามให้ บอกผู้ใช้ก่อนเพราะฐานข้อมูลไม่รับบรรทัดแบบนี้
          const kindIssues = [];
          const selfIssues = []; // พ่อใช้ตัวเองเป็นส่วนประกอบ: ฐานข้อมูลตอบ BOM_CYCLE · importFlat ข้ามบรรทัดนี้ (และวงจรที่ยาวกว่า)
          for (const entry of built.boms) {
            for (const line of entry.lines) if (rules.canonicalCode(line.childCode) === entry.parentCode) selfIssues.push(entry.parentCode);
          }
          for (const entry of built.boms) {
            const parentKind = result.items.get(entry.parentCode)?.kind;
            for (const line of entry.lines) {
              const childKind = result.items.get(rules.canonicalCode(line.childCode))?.kind;
              const why = parentKind && childKind ? rules.childKindError(parentKind, childKind) : "";
              if (why) kindIssues.push(`${entry.parentCode} → ${line.childCode} (${why})`);
            }
          }
          report.innerHTML = `${ui.callout(r.conflicts.length ? "warn" : "good", `<strong>อ่านได้ ${esc(rules.fmtQty(flat.length))} บรรทัด</strong> · สินค้า ${esc(String(r.fgCount))} · ชิ้นงาน ${esc(String(r.itemCount))} (มีอยู่แล้ว ${esc(String(existing))}) · BOM ${esc(String(r.bomCount))} พ่อ · รวมบรรทัดซ้ำ ${esc(String(r.merged))} · ชิ้นไม่มีรหัส → XP- ใหม่ ${esc(String(r.subparts))}${r.subpartsReused ? ` (ใช้รหัสเดิม ${esc(String(r.subpartsReused))})` : ""} · รหัสสะกดต่าง ${esc(String(r.variants))}${r.colored ? ` · ได้สีจากคอลัมน์ แม่สี/เฉดที่ ${esc(String(r.colored))} บรรทัด` : ""}`)}
            ${sheetNote ? ui.callout("warn", esc(sheetNote)) : ""}
            ${flat.some((row) => row.decimalComma) ? ui.callout("warn", `อ่านจุลภาคเป็นจุดทศนิยม ${esc(String(flat.filter((row) => row.decimalComma).length))} บรรทัด (เช่น 0,02 = 0.02) · ตรวจปริมาณก่อนนำเข้า`) : ""}
            ${tooBig ? ui.callout("bad", `ข้อมูลชุดนี้ (${esc(rules.fmtQty(Math.round(payloadSize / 1000)))} KB) จะเกินเพดานของ localStorage นำเข้าเฉพาะสินค้าที่ต้องใช้ทดสอบ (วางทีละกลุ่ม) หรือรีเซ็ตข้อมูลก่อน`) : ""}
            ${unlinked.length ? ui.callout("warn", `สูตรยางที่ยังไม่ผูกกับ RubberFlow: ${esc(unlinked.join(", "))} (ผูกได้ภายหลังที่ “ข้อมูลตั้งต้น” หน้าสูตรยาง)`) : ""}
            ${r.unknownUom.length ? ui.callout("warn", `หน่วยที่แปลงไม่ได้ (บันทึกเป็น “หน่วยอื่น”): ${esc(r.unknownUom.slice(0, 20).join(", "))}${r.unknownUom.length > 20 ? " …" : ""}`) : ""}
            ${kindIssues.length ? ui.callout("warn", `จะข้าม ${esc(String(kindIssues.length))} บรรทัดที่ชนิดพ่อ/ลูกไม่เข้ากัน: ${esc(kindIssues.slice(0, 5).join(" · "))}${kindIssues.length > 5 ? " …" : ""}`) : ""}
            ${selfIssues.length ? ui.callout("warn", `จะข้าม ${esc(String(selfIssues.length))} บรรทัดที่ใช้ตัวเองเป็นส่วนประกอบ: ${esc(selfIssues.slice(0, 10).join(", "))}${selfIssues.length > 10 ? " …" : ""}`) : ""}
            ${r.conflicts.length ? `<details class="bom-details"><summary>ข้อขัดแย้ง ${esc(String(r.conflicts.length))} รายการ (ใช้ค่าชุดแรก)</summary><ul class="small">${r.conflicts.slice(0, 50).map((text) => `<li>${esc(text)}</li>`).join("")}</ul></details>` : ""}
            ${ui.table(["สินค้า (FG)", "ส่วนประกอบชั้นแรก", "ชั้นลึกสุด"], built.boms.filter((entry) => result.items.get(entry.parentCode)?.kind === "FG").slice(0, 30).map((entry) => `<tr><td>${esc(entry.parentCode)}<div class="small muted">${esc(result.items.get(entry.parentCode)?.name ?? "")}</div></td><td>${esc(String(entry.lines.length))} บรรทัด</td><td>${esc(String(Math.max(...rules.explode(entry.parentCode, 1, { itemOf: (code) => result.items.get(rules.canonicalCode(code)) ?? null, approvedBomOf: (code) => (result.boms.has(code) ? { id: code, revision: 1, lines: result.boms.get(code) } : null) }).lines.map((line) => line.level))))}</td></tr>`), { emptyText: "ไม่พบสินค้า" })}
            <div class="rf-row">${canImport && !tooBig ? `<button class="btn rf-btn" type="button" data-bom-import>นำเข้า ${esc(String(r.itemCount))} ชิ้นงาน / ${esc(String(r.bomCount))} BOM</button>` : ""}<span class="small muted">พ่อที่มี BOM อยู่แล้วจะไม่ถูกทับ (ข้าม) แก้ได้ที่หน้า “สินค้า” (เปิดสินค้าแล้วแก้ในแท็บโครงสร้าง)</span></div>`;
          ui.labelTables(report);
          report.querySelector("[data-bom-import]")?.addEventListener("click", (event) => {
            event.currentTarget.disabled = true;
            // กลุ่มสินค้าที่เลือกอยู่ตอนกดนำเข้าเป็นตัวตัดสิน (ผู้ใช้อาจเปลี่ยนช่องหลังตรวจสอบอัตโนมัติ) · ใช้กับชิ้นใหม่ ชิ้นที่มีอยู่แล้วไม่ถูกแก้
            const importGroup = rootNode.querySelector("[data-bom-group]")?.value || "TOY";
            if (ctx.runAction("importFlat", { ...built, group: importGroup }, "นำเข้าแล้ว {result}")) location.hash = ctx.url("find");
          });
        } catch (error) {
          report.innerHTML = ui.callout("bad", esc(error?.message ?? String(error)));
        }
      });
    };
    return { html, bind };
  };

  // ---------- ใบสั่งผลิต (PI) ----------
  // ป้ายแถว "บันทึกล่าสุด" ของใบ: บันทึกยอดสต็อกของสินค้าในใบ (ใช้จากสต็อกสินค้าสำเร็จรูป) กับยอดนับชิ้นงานใช้ช่องเวลาเดียวกัน ป้ายตามชนิดของยอดที่มี (ไม่มีช่องเก็บแยกว่าครั้งสุดท้ายเป็นแบบไหน)
  const stockCountLabel = (order) => {
    const codes = Object.keys(order.stockCounts ?? {});
    const products = new Set((order.items ?? []).map((item) => item.fgCode));
    const fg = codes.some((code) => products.has(code));
    const counted = codes.some((code) => !products.has(code));
    return fg && counted ? "บันทึกยอดคงคลัง/ใช้จากสต็อกล่าสุด" : fg ? "ตั้งใช้จากสต็อกสินค้าสำเร็จรูปล่าสุด" : "นับคงคลังล่าสุด";
  };
  const orderProgress = (ctx, order) => {
    const allJobs = ctx.data.jobs.filter((job) => job.orderId === order.id);
    // งานของซื้อ (ST เบิกจ่าย) ไม่นับตอนปิดใบ จึงไม่นับในความคืบหน้า (ใบที่ปิดแล้วจะได้ไม่ขึ้นว่างานเสร็จไม่ครบ)
    const jobs = allJobs.filter((job) => !ctx.helpers.isPartJob(job));
    if (allJobs.length && !jobs.length) return '<span class="muted small">ไม่มีงานผลิต</span>';
    // ใบที่ได้สินค้าครบจากสต็อกสินค้าสำเร็จรูป: ปล่อยผลิตแล้วปิดทันที ไม่มีงานผลิต
    if (!jobs.length && order.status === "completed" && ctx.rules.fgPosition(ctx.data, order).coveredByStock) return '<span class="muted small">ใช้สต็อก ไม่มีงานผลิต</span>';
    return jobs.length ? `${ctx.ui.progress(jobs.filter((job) => job.status === "done").length, jobs.length)}<div class="small muted">${esc(`งานเสร็จ ${jobs.filter((job) => job.status === "done").length}/${jobs.length}`)}</div>` : '<span class="muted small">ยังไม่ปล่อยผลิต</span>';
  };
  // สินค้าสำเร็จรูปที่ใบนี้ได้จากสต็อก: ยกเลิก/เปิดใบกลับมาแก้แล้วคืนเข้าสต็อกอัตโนมัติ (ข้อความต่อท้ายหน้าต่างยืนยัน) · ไม่มี = ว่าง
  const fgReturnText = (ctx, lock) => (lock.took.length ? ` สินค้าสำเร็จรูปที่ใบนี้ใช้จากสต็อก (${lock.took.map((entry) => `${entry.fgCode} × ${ctx.rules.fmtQty(entry.qty)} จากใบ ${entry.fromOrderId}`).join(", ")}) จะคืนเข้าสต็อกให้อัตโนมัติ` : "");
  // เหตุที่ยกเลิก/เปิดกลับมาแก้ไม่ได้ (rules.fgStockLock.blocked)
  const fgLockText = (lock) => (lock.delivered ? "ส่งมอบสินค้าให้ลูกค้าแล้ว ให้ปิดงานที่เหลือพร้อมเหตุผล แล้วให้คลังสินค้า (WH) ปิดใบ (รับไม่ครบ) แทน" : `ให้สินค้าจากสต็อกแก่ใบ ${[...new Set(lock.givenAway.map((entry) => entry.orderId))].join(", ")} ไปแล้ว (ต้องให้ใบนั้นคืนสต็อกก่อน)`);
  // โรงงานขั้น 8: ที่มาของใบ (ฝ่ายขาย / ฝ่ายวางแผน) · ใบร่างของฝ่ายขายที่ยังไม่ส่งให้ฝ่ายวางแผนมองเห็นเฉพาะฝ่ายขาย · การ์ดใบใหม่และแจ้งจากฝ่ายขาย (modules/sa-pages.js)
  const sourceChip = (ctx, order) => (ctx.helpers.orderSource(order) === "SA" ? ctx.ui.badge("info", "ฝ่ายขาย") : ctx.ui.badge("", "ฝ่ายวางแผน"));
  const sourceText = (ctx, order) => {
    if (ctx.helpers.orderSource(order) !== "SA") return `${sourceChip(ctx, order)} <span class="small muted">${esc(order.createdBy ?? "")}</span>`;
    const sent = ctx.helpers.isSentOrder(order) ? `ส่งให้ฝ่ายวางแผน ${esc(ctx.rules.fmtDateTime(order.sentAt))}${order.sentBy ? ` โดย ${esc(order.sentBy)}` : ""}` : "ยังไม่ส่งให้ฝ่ายวางแผน";
    return `${sourceChip(ctx, order)} <span class="small muted">ออกใบโดย ${esc(order.createdBy ?? "")} · ${sent}</span>${salesCancelText(ctx, order)}`;
  };
  // ฝ่ายขายยกเลิกกลางทาง (รอบ 2): รอฝ่ายวางแผนตัดสิน / ผลิตต่อจนจบส่ง WH / หยุด พร้อมเหตุผลและผู้ยกเลิก · ใบอื่น = ว่าง
  const SALES_CANCEL_STATE = Object.freeze({ pending: "ยกเลิกแล้ว รอฝ่ายวางแผนตัดสินของที่ทำค้าง", continue: "ยกเลิกแล้ว ฝ่ายวางแผนให้ผลิตต่อจนจบส่ง WH (เป็นสต็อก ไม่ส่งลูกค้า)", stop: "ยกเลิกแล้ว ฝ่ายวางแผนให้หยุด เก็บยางเส้นยาวที่ SR" });
  const salesCancelKey = (order) => (order?.salesCancelAt === undefined || order?.salesCancelAt === null ? "" : order.salesCancelChoice === "continue" ? "continue" : order.salesCancelChoice === "stop" || order.status === "cancelled" ? "stop" : "pending");
  const salesCancelText = (ctx, order) => {
    const key = salesCancelKey(order);
    if (!key) return "";
    return `<div class="small">${ctx.ui.badge(key === "pending" ? "bad" : "warn", `ฝ่ายขาย${SALES_CANCEL_STATE[key]}`)} <span class="muted">${esc(`${order.salesCancelReason ?? ""} · ${order.salesCancelBy ?? ""} ${ctx.rules.fmtDateTime(order.salesCancelAt)}`)}</span></div>`;
  };
  const visibleToPlanning = (ctx, order) => ctx.helpers.orderSource(order) !== "SA" || ctx.helpers.isSentOrder(order) || ctx.helpers.canSell(ctx.user);
  const planningCards = (ctx, options = {}) => (ctx.helpers.canPlanOrders(ctx.user) ? root.MNP_SA_PAGES?.planningCards?.(ctx, options) ?? "" : "");
  // ใบของฝ่ายขายแก้ได้เมื่อ: ยังเป็นร่าง หรือปล่อยผลิตแล้วแต่ยังไม่มีแผนกไหนเริ่มงาน (แก้แล้วใบกลับเป็นร่างให้ฝ่ายวางแผนปล่อยผลิตใหม่) · กติกาเดียวกับหน้าใบของฝ่ายวางแผน
  // rfPending: ใบที่ปล่อยแล้วมีงานผูก WO ของ RubberFlow ที่ยังรู้ไม่ได้ว่าเริ่มแล้วหรือยัง เพราะข้อมูล RubberFlow ยังโหลดอยู่ ("loading" · หน้าวาดใหม่เมื่อโหลดเสร็จ: rfWake)
  // หรือโหลดไม่สำเร็จ ("failed") · ระหว่างนั้นแก้ใบไม่ได้ (กฎเดิม: ไม่มีรายการ WO = นับว่าเริ่มแล้ว) แต่ไม่ใช่เพราะแผนกเริ่มงาน · null = รู้ครบแล้ว หรือมีงานเริ่มจริง
  const orderEditState = (ctx, order) => {
    const { data, rules } = ctx;
    const draft = order.status === "draft";
    const fgLock = rules.fgStockLock(data, order);
    const released = ["released", "in_progress"].includes(order.status);
    const rfOrders = released ? rfOrdersOf(ctx) : null;
    const started = released ? ctx.helpers.startedJobs(data, order, rfOrders) : [];
    // 20261227010000: ฝ่ายขายอ่าน WO ของ RubberFlow ไม่ได้ · เซิร์ฟเวอร์ส่ง started / locked ต่อใบ (startedJobs / orderLocked ใช้ธงนั้นเมื่อไม่มีรายการ WO) จึงรู้ครบแล้วไม่ต้องรอโหลด
    // ธง locked ครอบยางเส้นยาวที่ SR จ่ายและการส่งมอบที่ฝ่ายขายมองไม่เห็น: เปิดกลับเป็นร่างได้เมื่อไม่ถูกล็อกเท่านั้น
    const flagged = typeof order.started === "boolean";
    const reopen = released && !started.length && !fgLock.blocked && !(rules.rodIssued(data, order.id) > 1e-9) && !(!Array.isArray(rfOrders) && order.locked === true);
    // ทุกงานที่นับว่าเริ่มเป็นงานรอคิวที่ไม่มียอดและรายงาน นับเพียงเพราะผูก WO แต่ยังไม่มีรายการ WO ให้ตรวจ
    const onlyUnknownWo = started.length > 0 && started.every((job) => job.externalRef && job.status === "queued" && !(job.qtyDone > 0) && !(job.qtyReject > 0) && !job.reports?.length);
    const rfPending = !flagged && !Array.isArray(rfOrders) && rfRemote(ctx) && onlyUnknownWo ? (rfStore(ctx)?.status?.() === "error" ? "failed" : "loading") : null;
    const reopenNote = reopen ? ` ใบนี้ปล่อยผลิตแล้ว แก้แล้วใบจะกลับไปให้ฝ่ายวางแผนปล่อยผลิตใหม่ งานรายแผนกถูกลบ${fgReturnText(ctx, fgLock)}${reopenRfText(ctx, order)}` : "";
    // ฝ่ายขายแก้ใบที่เริ่มงานแล้วได้ตรง (รอบ 2 · inPlace): สถานะและงานรายแผนกคงเดิม ฝ่ายวางแผนได้รับแจ้ง · ไม่ใช่ตอนที่ยังรู้ไม่ได้ว่างานยางเริ่มหรือยัง (rfPending)
    // และไม่ใช่ใบที่ฝ่ายขายยกเลิกไว้แล้ว · ตรงกับ editMode ของ modules/bom-actions.js
    const salesCancelled = ctx.helpers.salesCancelled?.(order) ?? false;
    const inPlace = released && !reopen && !rfPending && !salesCancelled;
    return { draft, reopen, fgLock, canEdit: draft || (reopen && !salesCancelled), reopenNote, rfPending, inPlace, salesCancelled };
  };
  pages.orders = (ctx) => {
    const { data, ui, rules, user, params } = ctx;
    const sel = String(params.get("sel") ?? "").toUpperCase();
    // ปุ่มของใบสั่งผลิต = กลุ่มวางแผนของใบ (canPlanOrders) · แก้ BOM = canPlan เดิม · ใบร่างของฝ่ายขายที่ยังไม่ส่งให้ฝ่ายวางแผนซ่อนจากหน้านี้ (ยกเว้นฝ่ายขาย)
    const canPlan = ctx.helpers.canPlanOrders(user);
    const canEditBom = ctx.helpers.canPlan(user);
    // ใหม่สุดก่อน: วันที่สั่งผลิตใหม่กว่าก่อน วันเดียวกันใบที่เปิดทีหลัง (createdAt ถ้ามี ไม่มีก็เลขที่ใบมากกว่า) ก่อน · ฐานข้อมูลเรียงเลขที่ใบจากน้อยไปมากในวันเดียวกัน จึงเรียงที่หน้าอีกชั้น (ใบที่เพิ่งเปิดอยู่บนสุดทั้งโหมดในเครื่องและโหมดฐานข้อมูล)
    const newestFirst = (a, b) => (Number(b.orderedAt) || 0) - (Number(a.orderedAt) || 0) || (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
    const list = data.orders.filter((order) => visibleToPlanning(ctx, order) && includes(`${order.id} ${order.customer} ${order.country} ${order.items.map((item) => item.fgCode).join(" ")}`, ctx.q)).sort(newestFirst);
    const rows = list.map((order) => `<tr${order.id === sel ? ' class="is-selected"' : ""}><td>${ui.link(order.id, ctx.url("orders", { sel: order.id, q: ctx.q || null }), "rf-mono")}<div class="small muted">${esc(order.customer)} ${sourceChip(ctx, order)}</div></td><td>${status(ctx, order.orderType)}<div class="small muted">${esc(order.country)}</div></td><td>${esc(String(order.items.length))} สินค้า<div class="small muted">${esc(order.items.map((item) => `${item.fgCode} × ${rules.fmtQty(item.qty)}`).join(", ").slice(0, 60))}</div></td><td class="nowrap">${esc(rules.fmtDate(order.whDue))}</td><td class="rf-progress-cell">${orderProgress(ctx, order)}</td><td>${orderStatus(ctx, order)}</td></tr>`);
    const listCard = ui.card(`${searchForm(ctx, "ค้นหาเลข PI ลูกค้า หรือรหัสสินค้า…")}${ui.table(["เลข PI", "ประเภท", "สินค้า", "ส่งมอบคลัง", "ความคืบหน้า", "สถานะ"], rows, { emptyText: ctx.q ? "ไม่พบใบสั่งผลิต" : "ยังไม่มีใบสั่งผลิต" })}`);

    const order = sel ? data.orders.filter((entry) => visibleToPlanning(ctx, entry)).find((entry) => entry.id === sel) ?? null : null;
    let detail = "";
    let stepsBind = null;
    if (order) {
      const tab = ["bom", "req", "jobs"].includes(params.get("tab")) ? params.get("tab") : "bom";
      const draft = order.status === "draft";
      const canCount = ctx.helpers.canCount(user) && draft;
      const poNote = openPoText(openPurchaseOrdersOf(ctx, order.id));
      const headerKv = ui.kv([
        pages.orderSteps ? null : ["ลูกค้า", esc(order.customer)], ["ที่มา", sourceText(ctx, order)], ["ประเทศ / ประเภท", `${esc(order.country)} ${status(ctx, order.orderType)}`], ["วันที่สั่งผลิต", esc(rules.fmtDate(order.orderedAt))], ["ส่งมอบคลัง (WH)", esc(rules.fmtDate(order.whDue))],
        ["กำหนดเสร็จรายแผนก", rules.DUE_DEPTS.map((dept) => `<span class="bom-due"${(order.dueDefaults ?? []).includes(dept) ? ' title="ค่าเริ่มต้นจากระยะเวลาจัดหา (lead time)"' : ""}><b>${esc(dept)}</b> ${esc(order.due[dept] ? rules.fmtDate(order.due[dept]) : "—")}${(order.dueDefaults ?? []).includes(dept) ? "*" : ""}</span>`).join(" ")],
        order.explodedAt ? ["คำนวณวัตถุดิบล่าสุด", esc(`${rules.fmtDateTime(order.explodedAt)} · ${order.explosion?.length ?? 0} บรรทัด${order.releasedAt ? ` · ล็อกฉบับแก้ไขเมื่อปล่อยผลิต ${rules.fmtDateTime(order.releasedAt)} โดย ${order.releasedBy}` : ""}`)] : null,
        order.stockCountedAt ? [stockCountLabel(order), esc(`${rules.fmtDateTime(order.stockCountedAt)} โดย ${order.stockCountedBy}`)] : null,
        order.note ? ["หมายเหตุ", esc(order.note)] : null,
        order.revision ? ["REV.", esc(String(order.revision))] : null,
        order.cancelReason ? ["เหตุผลยกเลิก", esc(order.cancelReason)] : null,
      ]);
      // แก้รายการสินค้าได้ในใบร่าง และใบที่ปล่อยผลิตแล้วแต่ยังไม่มีงานเริ่ม (แก้แล้วใบกลับเป็นร่าง ต้องปล่อยผลิตใหม่)
      // ใบที่ส่งมอบแล้วหรือให้สินค้าจากสต็อกแก่ใบอื่นไปแล้ว ยกเลิก/เปิดกลับมาแก้ไม่ได้ (ฐานข้อมูลปฏิเสธ) · ที่ใบนี้ได้จากสต็อกคืนกลับให้ใบต้นทางเอง
      const fgLock = rules.fgStockLock(data, order);
      // แท่งที่คลังแท่งยาว (SR) จ่ายให้ GR ตามใบนี้แล้วนับว่างานเริ่มแล้วเช่นกัน (เปิดกลับมาแก้ไม่ได้)
      const reopen = ["released", "in_progress"].includes(order.status) && !ctx.helpers.orderLocked(data, order, rfOrdersOf(ctx));
      const canEditItems = canPlan && (draft || reopen);
      const reopenNote = reopen ? ` ใบนี้ปล่อยผลิตแล้ว แก้แล้วใบจะกลับเป็นร่าง งานรายแผนกถูกลบ ต้องคำนวณวัตถุดิบและปล่อยผลิตใหม่${fgReturnText(ctx, fgLock)}${reopenRfText(ctx, order)}` : "";
      const itemRows = order.items.map((item) => `<tr><td>${ui.link(item.fgCode, ctx.url("items", { sel: item.fgCode }), "rf-mono")}<div class="small muted">${esc(itemOf(ctx, item.fgCode)?.name ?? "")}${item.note ? ` · ${esc(item.note)}` : ""}</div></td><td class="right rf-mono">${esc(rules.fmtQty(item.qty))}</td><td>${esc(item.colorSet || "-")}</td><td class="nowrap">${ui.link("งานทุกแผนก", ctx.url("product", { code: item.fgCode, qty: item.qty }), "btn rf-btn secondary small")} ${canEditBom ? ui.link("แก้ BOM", pages.find ? ctx.url("find", { code: item.fgCode }) : buildUrl(ctx, item.fgCode), "btn rf-btn secondary small") : ""} ${canEditItems ? `${ui.openButton("แก้จำนวน", "orderItemEdit", { orderId: order.id, fgCode: item.fgCode }, { className: "secondary small", ariaLabel: `แก้จำนวน ${item.fgCode}` })} ${ui.button("ลบ", { action: "removeOrderItem", args: { orderId: order.id, fgCode: item.fgCode }, className: "secondary small", ariaLabel: `ลบ ${item.fgCode} ออกจากใบ`, confirmText: `ลบ ${item.fgCode} ออกจากใบ ${order.id}?${reopenNote}${poNote ? ` ${poNote}` : ""}` })}` : ""}</td></tr>`);
      // ความต้องการสุทธิต่อรหัส (กฎ AK ของ BOMSHEET ไล่ชั้น): ใช้ร่วมกันทั้งแท็บใบคำนวณ แท็บรวม และ CSV
      const net = new Map(rules.netRequirements(order.explosion ?? [], order.stockCounts).map((entry) => [entry.itemCode, entry]));
      const buttons = [];
      // ปุ่มหลักของแต่ละขั้น (แถบขั้นตอนของ modules/bom-hub.js หยิบไปวางในแผงของขั้นนั้น) · ที่เหลือเป็นคำสั่งอื่นและเอกสาร
      const named = {};
      const main = (key, html) => { named[key] = html; buttons.push(html); };
      if (reopen && canPlan) main("add", ui.openButton("เพิ่มสินค้า", "orderItemAdd", { orderId: order.id }, { className: "secondary" }));
      if (draft && canPlan) {
        main("add", ui.openButton("เพิ่มสินค้า", "orderItemAdd", { orderId: order.id }, { className: "secondary" }));
        main("explode", ui.button("คำนวณวัตถุดิบ", { action: "explodeOrder", args: { orderId: order.id }, className: "secondary" }));
        // สินค้าที่ตั้งใช้จากสต็อกสินค้าสำเร็จรูป: หักตอนปล่อยผลิต (ใบที่ปล่อยก่อนได้ก่อน) · ได้ครบทุกสินค้า = ไม่มีงานผลิต ใบปิดทันที
        const fgUse = order.explosion?.length ? rules.fgStockForDraft(data, order).filter((row) => (row.planned ?? 0) > 0) : [];
        const fgUseText = fgUse.length ? ` ระบบจะหักสต็อกสินค้าสำเร็จรูป ${fgUse.map((row) => `${row.fgCode} × ${rules.fmtQty(row.planned)}`).join(", ")}${order.items.every((item) => (fgUse.find((row) => row.fgCode === item.fgCode)?.planned ?? 0) + 1e-9 >= item.qty) ? " ใบนี้ได้ครบจากสต็อกจึงไม่มีงานผลิตและปิดทันที ไปที่ขั้นส่งมอบลูกค้า" : ""}` : "";
        main("release", ui.button("ปล่อยผลิต", { action: "releaseOrder", args: { orderId: order.id }, className: "", confirmText: `ปล่อยผลิต ${order.id}? ระบบจะล็อกฉบับแก้ไขของ BOM และสร้างงานรายแผนก${ctx.store?.isRemote?.() ? " และเปิด WO ใน RubberFlow ให้งาน RB ที่ผูกสูตรแล้ว" : ""}${fgUseText}` }));
      }
      // ตรวจวัตถุดิบ: เทียบเคมีที่ WO ของใบนี้ต้องใช้กับสต็อกใน RubberFlow แล้วสั่งซื้อส่วนที่ขาด (dialog เดียวกับที่เด้งหลังปล่อยผลิต) · ผู้ที่สั่งซื้อได้ = ฝ่ายวางแผนหรือแผนก RB
      const checkWos = data.jobs.filter((job) => job.orderId === order.id && job.dept === "RB" && job.externalRef?.woId).map((job) => job.externalRef.woId);
      // ของซื้อ: เบิกจ่าย คืนของเหลือ และยกเลิกการเบิกจ่ายทำที่หน้าจ่ายออกของโมดูลคลังวัตถุดิบ (ST) ที่เดียว (โรงงานขั้น 3 · dialog ชุดเดียวกัน) ที่นี่เหลือลิงก์เดียวไปที่ใบนี้ในหน้านั้น
      // ลิงก์เฉพาะผู้ที่เบิกจ่ายได้ (ST / ฝ่ายวางแผน) และเปิดโมดูล ST ได้ (ผู้จัดการแผนกอื่นที่อยู่ในกลุ่มวางแผนไม่เห็นโมดูล ST จึงไม่มีลิงก์) · ปุ่มตรวจวัตถุดิบเทียบเคมีของ WO และของซื้อที่ยังไม่เบิกจ่ายกับสต็อก
      const openOrder = ["released", "in_progress"].includes(order.status);
      const partsLeft = ctx.helpers.partIssuePlan(data, order.id).lines.length;
      const returnLines = rules.partReturnLines(data, order.id);
      const stFull = typeof state !== "undefined" && root.MNP_ST_PAGES?.access?.(state.employee) === "full";
      // ใบที่ยังเปิด: มีของรอเบิก หรือเบิกไปแล้ว (คืน / ยกเลิกการเบิกจ่าย) · ใบที่ปิดหรือยกเลิกแล้ว: ยังมีบรรทัดที่คืนของเหลือได้
      const leftover = returnLines.some((line) => !line.partial && line.returnable > 0);
      const partWork = (openOrder && (partsLeft || returnLines.length)) || (!openOrder && leftover);
      if (partWork && stFull && ctx.helpers.canIssueParts(user)) {
        const href = root.MNP_FACTORY.routeUrl("st", { tab: "issue", order: order.id });
        const link = ui.link(openOrder ? "เบิกจ่ายที่คลังวัตถุดิบ (ST)" : "คืนของเหลือที่คลังวัตถุดิบ (ST)", href, `btn rf-btn${(openOrder && partsLeft) || order.status === "cancelled" ? "" : " secondary"}`);
        if (order.status === "cancelled") main("returnParts", link);
        else if (openOrder && partsLeft) main("issue", link);
        else buttons.push(link);
      }
      if (openOrder && (checkWos.length || partsLeft) && ctx.rubberflow() && (pages.hub?.rfCan ? pages.hub.rfCan(ctx, "purchase") || pages.hub.rfCan(ctx, "viewPurchase") : ctx.helpers.canLinkRubberflow(user, { dept: "RB" }))) main("check", `<button class="btn rf-btn secondary" type="button" data-bom-rf-check data-bom-order="${attr(order.id)}" data-bom-wos="${attr(JSON.stringify(checkWos))}" title="เทียบเคมีที่ WO ของใบนี้ต้องใช้และของซื้อที่ยังไม่เบิกจ่ายกับสต็อก (สั่งซื้อโดยคลังวัตถุดิบ ST)">ตรวจวัตถุดิบ</button>`);
      if (!["completed", "cancelled"].includes(order.status) && canPlan) {
        if (fgLock.blocked) buttons.push(`<span class="small muted">ยกเลิกใบหรือแก้รายการไม่ได้: ${esc(fgLockText(fgLock))}</span>`);
        else buttons.push(ui.openButton("ยกเลิกใบ", "orderCancel", { orderId: order.id }, { className: "secondary" }));
      }
      if (order.explosion?.length) buttons.push(`<button class="btn rf-btn secondary" type="button" data-bom-csv="bomsheet" data-bom-order="${attr(order.id)}" title="ใบคำนวณวัตถุดิบรูปแบบเดียวกับ BOMSHEET เปิดใน Excel ได้">ส่งออก CSV ใบคำนวณ</button>`, `<button class="btn rf-btn secondary" type="button" data-bom-csv="req" data-bom-order="${attr(order.id)}" title="รายการที่ต้องเบิก/สั่งซื้อรวมทุกสินค้าในใบ">ส่งออก CSV รายการเบิก</button>`,
        `<span class="bom-sheet-pick">${ui.select("sheet", rules.SHEETS.map((sheet) => ({ value: sheet.id, label: `${sheet.title} · ${sheet.name}` })), { value: "RB", extra: 'data-bom-sheet aria-label="เลือกใบพิมพ์"' })}${ui.openButton("เปิดใบพิมพ์", "printSheet", { orderId: order.id, sheet: "RB" }, { className: "secondary", ariaLabel: "เปิดใบพิมพ์รายสถานี" })}</span>`);
      const tabsHtml = ui.tabs([{ id: "bom", label: "ใบคำนวณวัตถุดิบ" }, { id: "req", label: "เบิก / สั่งซื้อ / ผลิต (รวม)" }, { id: "jobs", label: "งานรายแผนก" }], tab, (id) => ctx.url("orders", { sel: order.id, tab: id }));
      let tabBody = "";
      if (!order.explosion?.length) tabBody = ui.empty(draft ? "ยังไม่ได้คำนวณวัตถุดิบ — เพิ่มสินค้าแล้วกด “คำนวณวัตถุดิบ”" : "ไม่มีผลคำนวณวัตถุดิบ");
      else if (tab === "bom") {
        // รหัสที่เป็นสินค้าของใบ (รวมที่เป็นส่วนประกอบของสินค้าอื่นในใบ) ไม่มีปุ่มนับ: ยอดของรหัสนี้คือ "ใช้จากสต็อก" ที่ฝ่ายวางแผนตั้งที่ขั้น 2
        const products = new Set(order.items.map((item) => item.fgCode));
        const bomRows = order.explosion.map((line) => {
          const entry = net.get(line.itemCode);
          const stock = entry?.stock;
          return `<tr${line.level === 0 ? ' class="bom-fg-row"' : ""}><td>${levelCell(line.level, ui.link(line.itemCode, ctx.url("items", { sel: line.itemCode }), "rf-mono"))}</td><td>${esc(line.name)}${line.noBom ? ` ${ui.badge("warn", "ไม่มี BOM")}` : ""}</td><td>${deptBadge(ctx, line.producerDept)}</td><td class="right rf-mono">${line.level ? esc(rules.fmtQty(line.qtyPerFg)) : ""}</td><td class="right rf-mono">${esc(rules.fmtQty(line.required))}</td><td>${esc(uomText(ctx, line.uom))}</td><td class="right rf-mono">${line.level ? `${stock === undefined ? '<span class="muted">—</span>' : esc(rules.fmtQty(stock))}${canCount && line.kind !== "PURCHASED" && line.kind !== "RB" && !products.has(line.itemCode) ? ` ${ui.openButton("นับ", "stockCount", { orderId: order.id, itemCode: line.itemCode }, { className: "secondary small", ariaLabel: `นับคงคลัง ${line.itemCode}` })}` : ""}` : stock === undefined ? "" : esc(rules.fmtQty(stock))}</td><td class="right rf-mono${(line.level || stock !== undefined) && entry && entry.net < 0 ? " bom-surplus" : ""}">${(line.level || stock !== undefined) && entry ? esc(rules.fmtQty(entry.net)) : ""}</td><td class="small muted">${line.revision ? `Rev.${line.revision}` : ""}</td></tr>`;
        });
        // สองคอลัมน์ท้ายเป็นยอดต่อรหัสรวมทั้งใบ (คอลัมน์ AK ของ BOMSHEET หักคงคลังชั้นบนก่อน) จึงซ้ำกันทุกบรรทัดของรหัสเดียวกัน ส่วน "ต้องเบิก" เป็นต่อบรรทัด
        tabBody = ui.table(["ชั้น / รหัส", "ชื่อวัตถุดิบ", "แผนกผลิต", { label: "ใช้ : 1 FG", className: "right" }, { label: "ต้องเบิก", className: "right" }, "หน่วย", { label: "คงคลัง (รหัสนี้ทั้งใบ)", className: "right", title: "ชั้นสินค้า = ยอดที่ใช้จากสต็อกสินค้าสำเร็จรูป" }, { label: "ต้องผลิต/สั่งซื้อ (รหัสนี้ทั้งใบ)", className: "right", title: "หักคงคลังและสต็อกสินค้าสำเร็จรูปของชั้นบนก่อน" }, "BOM"], bomRows);
      } else if (tab === "req") {
        const reqs = [...net.values()].filter((entry) => entry.kind !== "FG").sort((a, b) => a.dept.localeCompare(b.dept) || a.itemCode.localeCompare(b.itemCode));
        tabBody = ui.table(["แผนก", "รหัส", "ชื่อ", { label: "ต้องการรวม", className: "right" }, "หน่วย", { label: "คงคลัง", className: "right" }, { label: "ต้องผลิต/สั่งซื้อ", className: "right" }, "ใช้ในสินค้า"],
          reqs.map((entry) => `<tr><td>${deptBadge(ctx, entry.dept)}</td><td>${ui.mono(entry.itemCode)}</td><td>${esc(entry.name)}</td><td class="right rf-mono">${esc(rules.fmtQty(entry.required))}</td><td>${esc(uomText(ctx, entry.uom))}</td><td class="right rf-mono">${entry.stock === undefined ? '<span class="muted">—</span>' : esc(rules.fmtQty(entry.stock))}</td><td class="right rf-mono">${esc(rules.fmtQty(entry.toMake))}${entry.surplus ? `<div class="small bom-surplus">เกิน ${esc(rules.fmtQty(entry.surplus))}</div>` : ""}</td><td class="small muted">${esc(entry.fgCodes.join(", "))}</td></tr>`));
      } else {
        const jobs = data.jobs.filter((job) => job.orderId === order.id).sort((a, b) => a.dueAt - b.dueAt);
        tabBody = ui.table(["แผนก", "งาน", "ชิ้นงาน", { label: "แผน", className: "right" }, "ความคืบหน้า", "กำหนด", "สถานะ"], jobs.map((job) => `<tr${late(ctx, job) ? ' class="is-late"' : ""}><td>${deptBadge(ctx, job.dept)}</td><td>${ui.link(job.id, ctx.url("jobs", { dept: job.dept, q: job.id }), "rf-mono")}</td><td>${ui.mono(job.itemCode)}<div class="small muted">${esc(job.name)}</div></td><td class="right rf-mono">${esc(`${rules.fmtQty(job.qtyPlanned)} ${uomText(ctx, job.uom)}`)}</td><td class="rf-progress-cell">${jobProgress(ctx, job)}</td><td class="nowrap">${esc(rules.fmtDate(job.dueAt))}</td><td>${jobStatus(ctx, job)}${jobClosedLine(ctx, job)}${job.externalRef ? `<div class="small">${woRef(ctx, job.externalRef.woId)}</div>` : ""}</td></tr>`), { emptyText: "ยังไม่มีงาน (ปล่อยผลิตก่อน)" });
      }
      // โครงใหม่ (มี modules/bom-hub.js): แถบขั้นตอน + แผงของขั้นอยู่บนสุด ปุ่มหลักอยู่ในแผงนั้น คำสั่งอื่นและเอกสารพับไว้ท้ายการ์ด · ไม่มี hub = ปุ่มทั้งหมดอยู่หัวการ์ดเหมือนเดิม
      const steps = pages.orderSteps ? pages.orderSteps(ctx, order, { net, buttons: named }) : null;
      stepsBind = steps?.bind ?? null;
      const others = buttons.filter((html) => !(steps?.used ?? []).some((key) => named[key] === html));
      const itemsTable = `<h3 class="bom-h3">สินค้าที่สั่ง</h3>${ui.table(["สินค้า (FG)", { label: "จำนวน", className: "right" }, "ชุดสี", ""], itemRows, { emptyText: "ยังไม่มีสินค้า" })}`;
      detail = pages.orderSteps
        ? `${steps.html}${ui.card(`${headerKv}${itemsTable}${named.add && order.items.length ? `<div class="rf-row">${named.add}</div>` : ""}${tabsHtml}${tabBody}${others.length ? `<details class="bom-more"><summary>คำสั่งอื่นและเอกสาร</summary><div class="rf-row">${others.join("")}</div></details>` : ""}`)}`
        : ui.card(`${headerKv}${itemsTable}${tabsHtml}${tabBody}`, { title: `${esc(order.id)} ${orderStatus(ctx, order)}`, actions: buttons.join("") });
    }
    // เปิดใบอยู่ (โครงใหม่): หัวหน้าเป็นเลขใบ ลูกค้า และสถานะ แทนชื่อหน้ากลาง · รายการใบทั้งหมดใช้หัวหน้าเดิม
    const orderHead = (target) => `<header class="rf-pagehead"><div class="rf-pagehead-main"><span class="rf-mod-ico" aria-hidden="true">${pages.icon("orders")}</span><div><h1>ใบสั่งผลิต <span class="rf-mono">${esc(target.id)}</span></h1><p class="bom-hero-sub">${esc(target.customer)} ${orderStatus(ctx, target)}</p></div></div></header>`;
    const html = pages.orderSteps && order
      ? `<p class="bom-back">${ui.link("← ใบสั่งผลิตทั้งหมด", ctx.url("orders", { q: ctx.q || null }))}</p>${orderHead(order)}${planningCards(ctx, { orderId: order.id })}${detail}`
      : `${head(ctx, "ใบสั่งผลิต (PI)", "เปิดใบ → เพิ่มสินค้า (3 ช่องเหมือนชีต ;}o) → คำนวณวัตถุดิบ (ร่างคำนวณซ้ำได้) → นับคงคลัง → ปล่อยผลิต (ล็อกฉบับแก้ไขแล้วแตกเป็นงานรายแผนก)", canPlan ? `${ctx.canSee("jobs") ? ui.link("ตารางงานทุกแผนก", ctx.url("jobs"), "btn rf-btn secondary") : ""}${woOpenButton(ctx)}${ui.openButton("เปิดใบใหม่", "orderNew", {}, { className: "" })}` : "")}${canPlan ? woWaitingCard(ctx) : ""}${planningCards(ctx)}<div class="bom-split bom-split-wide">${listCard}${detail}</div>`;
    const bind = (rootNode) => {
      stepsBind?.(rootNode);
      root.MNP_SA_PAGES?.bindExtraJobs?.(rootNode, ctx);
      bindRfScopes(ctx, rootNode);
      rootNode.querySelectorAll("[data-bom-csv]").forEach((button) => button.addEventListener("click", () => {
        const target = data.orders.find((entry) => entry.id === button.dataset.bomOrder);
        if (!target?.explosion) return;
        const csv = button.dataset.bomCsv === "req" ? requirementsCsv(ctx, target) : bomsheetCsv(ctx, target);
        downloadCsv(`${target.id}-${button.dataset.bomCsv}.csv`, csv);
      }));
      rootNode.querySelectorAll("[data-bom-rf-check]").forEach((button) => button.addEventListener("click", async () => {
        let woIds = [];
        try { woIds = JSON.parse(button.dataset.bomWos || "[]"); } catch { woIds = []; }
        button.disabled = true;
        try { await ctx.rubberflow()?.checkMaterials?.({ woIds, sourcePi: button.dataset.bomOrder || "", auto: false }); } finally { button.disabled = false; }
      }));
      // เลือกใบพิมพ์แล้วปุ่ม "เปิดใบพิมพ์" (data-rf-open อ่าน args ตอนคลิก) ชี้ไปใบนั้น
      rootNode.querySelectorAll("[data-bom-sheet]").forEach((select) => select.addEventListener("change", () => {
        const button = select.parentElement?.querySelector?.('[data-rf-open="printSheet"]');
        if (!button) return;
        try { button.dataset.rfArgs = JSON.stringify({ ...JSON.parse(button.dataset.rfArgs || "{}"), sheet: select.value }); } catch { button.dataset.rfArgs = JSON.stringify({ sheet: select.value }); }
      }));
    };
    return { html, bind };
  };
  function bomsheetCsv(ctx, order) {
    const { rules } = ctx;
    const rows = [["ชื่อลูกค้า", order.customer, "เลขที่ PI", order.id, "ประเทศ", order.country, "วันที่สั่งผลิต", rules.fmtDate(order.orderedAt), "ส่งมอบคลัง", rules.fmtDate(order.whDue)],
      ["ITEM สินค้า", "จำนวนสั่ง FG", "ชั้น", "รหัส", "ชื่อวัตถุดิบในการผลิต", "แผนกผู้ผลิต", "จำนวนใช้ : 1 FG", "จำนวนที่ต้องเบิก", "หน่วย", "จำนวนที่มีในคลัง (รหัสนี้ทั้งใบ)", "จำนวนที่ต้องผลิตหรือสั่งซื้อ (รหัสนี้ทั้งใบ หักคงคลังชั้นบนก่อน)", "BOM Rev"]];
    const net = new Map(rules.netRequirements(order.explosion, order.stockCounts).map((entry) => [entry.itemCode, entry]));
    for (const line of order.explosion) {
      const entry = net.get(line.itemCode);
      rows.push([line.fgCode, line.fgQty, line.level, line.itemCode, line.name, line.producerDept, line.level ? line.qtyPerFg : "", line.required, rules.uomLabel(line.uom), entry?.stock ?? "", (line.level || entry?.stock !== undefined) && entry ? entry.net : "", line.revision ?? ""]);
    }
    return rules.toCsv(rows);
  }
  function requirementsCsv(ctx, order) {
    const { rules } = ctx;
    const rows = [["เลขที่ PI", order.id, "ลูกค้า", order.customer], ["แผนกผู้ผลิต", "รหัส", "ชื่อ", "ต้องการรวม", "หน่วย", "คงคลัง", "ต้องผลิต/สั่งซื้อ", "ของเกิน", "ใช้ในสินค้า"]];
    for (const entry of rules.netRequirements(order.explosion, order.stockCounts)) {
      if (entry.kind === "FG") continue;
      rows.push([entry.dept, entry.itemCode, entry.name, entry.required, rules.uomLabel(entry.uom), entry.stock ?? "", entry.toMake, entry.surplus || "", entry.fgCodes.join(" ")]);
    }
    return rules.toCsv(rows);
  }
  function downloadCsv(name, csv) {
    if (typeof Blob === "undefined" || typeof URL?.createObjectURL !== "function" || typeof document?.createElement !== "function") return;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  dialogs.orderNew = (ctx) => {
    const { ui, rules } = ctx;
    const today = rules.toInputDate(ctx.now);
    const body = `<form novalidate id="bom-order-form" data-rf-form="createOrder" data-rf-success="เปิดใบสั่งผลิต {result}">
      <div class="rf-grid rf-g2">
        ${ui.field("เลขที่ PI", ui.input("pi", { placeholder: `ว่าง = ออกเลขอัตโนมัติ เช่น ${rules.piNumber(ctx.now, 1)}` }))}
        ${ui.field("ชื่อลูกค้า", `${ui.input("customer", { required: true, list: "bom-customer-list", extra: 'data-bom-customer title="เลือกจากรายการลูกค้า หรือพิมพ์ชื่อใหม่ ระบบเพิ่มเข้ารายการให้"' })}<datalist id="bom-customer-list">${customersOf(ctx).map((customer) => `<option value="${attr(customer.name)}">${esc(customer.country)}</option>`).join("")}</datalist>`, { required: true })}
        ${ui.field("ประเทศ", ui.input("country", { required: true, value: "Thailand", extra: "data-bom-country" }), { required: true })}
        ${ui.field("ประเภทออร์เดอร์", ui.select("orderType", [{ value: "SA", label: "ในประเทศ (SA)" }, { value: "EX", label: "ต่างประเทศ (EX)" }], { value: "SA", extra: 'data-bom-ordertype title="เดาจากประเทศให้ (Thailand = ในประเทศ) แก้ทับได้"' }), { required: true })}
        ${ui.field("วันที่สั่งผลิต", ui.input("orderedAt", { type: "date", required: true, value: today }), { required: true })}
        ${ui.field("วันส่งมอบคลัง (WH)", ui.input("whDue", { type: "date", required: true, extra: "data-bom-whdue" }), { required: true })}
      </div>
      <fieldset class="bom-fieldset"><legend>กำหนดเสร็จรายแผนก</legend>
        <label class="bom-check" title="${attr(`PK = ส่งมอบคลัง − ${rules.LEAD_DAYS.PK} วัน · GR/PT/BG/ST = PK − ${rules.LEAD_DAYS.GR} · RB = GR − ${rules.LEAD_DAYS.RB} (ตามใบจริง) ไม่ก่อนวันที่สั่งผลิต`)}"><input type="checkbox" name="autoDue" value="1" checked data-bom-autodue> ช่องที่เว้นว่างใช้ค่าเริ่มต้นจาก lead time</label>
        <div class="rf-grid rf-g3">${rules.DUE_DEPTS.map((dept) => ui.field(dept, ui.input(`due.${dept}`, { type: "date", extra: `data-bom-due="${dept}"` }), { hint: `<span data-bom-due-preview="${attr(dept)}"></span>` })).join("")}</div></fieldset>
      ${ui.field("หมายเหตุ", ui.input("note"))}
    </form>`;
    // แสดงค่าเริ่มต้นเป็นตัวอย่างใต้ช่อง (ไม่เขียนลงช่อง) ช่องที่ว่างจึงถูก action เติมและ clamp ฝั่งเดียว และใบจำได้ว่าช่องไหนเป็นค่าเริ่มต้น
    const bind = (dialog) => {
      const whInput = dialog.querySelector("[data-bom-whdue]");
      const ordered = dialog.querySelector('input[name="orderedAt"]');
      const auto = dialog.querySelector("[data-bom-autodue]");
      const preview = () => {
        const on = Boolean(whInput?.value) && (!auto || auto.checked);
        const defaults = on ? rules.defaultDueDates(rules.fromInputDate(whInput.value)) : {};
        const floor = ordered?.value ? rules.fromInputDate(ordered.value) : 0;
        const typed = new Set([...dialog.querySelectorAll("[data-bom-due]")].filter((input) => input.value).map((input) => input.dataset.bomDue));
        dialog.querySelectorAll("[data-bom-due-preview]").forEach((node) => {
          const ms = defaults[node.dataset.bomDuePreview];
          node.textContent = ms && !typed.has(node.dataset.bomDuePreview) ? `ว่าง = ${rules.fmtDate(Math.max(ms, floor || ms))}` : ""; // ช่องที่กรอกแล้วไม่ต้องมีตัวอย่าง
        });
      };
      whInput?.addEventListener("change", preview);
      ordered?.addEventListener("change", preview);
      auto?.addEventListener("change", preview);
      dialog.querySelectorAll("[data-bom-due]").forEach((input) => input.addEventListener("input", preview));
      // ประเภทออร์เดอร์เดาจากประเทศจนกว่าผู้ใช้จะเลือกเอง (เดิมสะกดประเทศต่างจาก Thailand = ต่างประเทศเงียบ ๆ)
      const countryInput = dialog.querySelector("[data-bom-country]");
      const typeSelect = dialog.querySelector("[data-bom-ordertype]");
      let typeChosen = false;
      typeSelect?.addEventListener("change", () => { typeChosen = true; });
      countryInput?.addEventListener("input", () => { if (typeSelect && !typeChosen) typeSelect.value = rules.orderTypeOf(countryInput.value); });
      // เลือกลูกค้าที่มีอยู่: เติมประเทศและประเภทตามที่เก็บไว้ (ยังแก้ทับได้)
      dialog.querySelector("[data-bom-customer]")?.addEventListener("change", (event) => {
        const known = customersOf(ctx).find((customer) => ctx.helpers.customerKey(customer.name) === ctx.helpers.customerKey(event.target.value));
        if (!known) return;
        if (countryInput) countryInput.value = known.country;
        if (typeSelect) { typeSelect.value = known.orderType; typeChosen = true; }
      });
    };
    return { html: ui.dialog("orderNew", "เปิดใบสั่งผลิตใหม่", body, { wide: true, footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="bom-order-form">เปิดใบ</button>` }), bind };
  };
  // ใบพิมพ์รายสถานี / ใบนับของ / WIP จากผลระเบิดของใบ (ตารางกฎ rules.SHEETS แทนธง P/O และมาโคร Print_* / Coppy_To_BOM_ASK_SHEET / coppy_to_WIP_*)
  // เปิดเป็น dialog ที่มี .rf-printable: สั่งพิมพ์แล้วเบราว์เซอร์พิมพ์เฉพาะใบ (กติกา @media print เดิมของ RubberFlow)
  dialogs.printSheet = (ctx, { orderId, sheet: sheetId }) => {
    const { ui, rules, data } = ctx;
    const order = data.orders.find((entry) => entry.id === orderId);
    const sheet = rules.sheetOf(sheetId);
    if (!order || !sheet || !order.explosion?.length) return null;
    const net = new Map(rules.netRequirements(order.explosion, order.stockCounts).map((entry) => [entry.itemCode, entry]));
    const lines = rules.sheetLines(sheet, order.explosion);
    const q = (value, digits) => esc(rules.fmtQty(value, digits));
    // ชั้น 0 (ตัวสินค้า) แสดงยอดที่ใช้จากสต็อกสินค้าสำเร็จรูปเมื่อมี
    const stockOf = (line) => net.get(line.itemCode)?.stock;
    const makeOf = (line) => (line.level || stockOf(line) !== undefined ? net.get(line.itemCode)?.net : undefined);
    const cell = (value) => (value === undefined || value === null || value === "" ? "" : esc(String(value)));
    const rowClass = (line) => (line.level === 0 ? "bom-sheet-fg" : line.kind === "SE" ? "bom-sheet-se" : line.kind === "RB" ? "bom-sheet-rb" : "");
    const commonHead = ["ITEM สินค้า", { label: "จำนวนสั่ง", className: "right" }, "รหัส", "ชื่อวัตถุดิบในการผลิต", "คู่ผู้ผลิต"];
    const commonCells = (line) => `<td class="rf-mono">${esc(line.fgCode)}</td><td class="right rf-mono">${q(line.fgQty)}</td><td class="rf-mono">${esc(line.itemCode)}</td><td>${esc(line.name)}</td><td class="rf-mono">${esc(line.pair)}</td>`;
    const qtyHead = [{ label: "ใช้ : 1 FG", className: "right" }, { label: "ต้องเบิก", className: "right" }, "หน่วย", { label: "คงคลัง (รหัสนี้ทั้งใบ)", className: "right" }, { label: "ต้องผลิต/สั่งซื้อ (รหัสนี้ทั้งใบ)", className: "right" }];
    const qtyCells = (line) => `<td class="right rf-mono">${line.level ? q(line.qtyPerFg) : ""}</td><td class="right rf-mono">${q(line.required)}</td><td>${esc(uomText(ctx, line.uom))}</td><td class="right rf-mono">${cell(stockOf(line) === undefined ? "" : rules.fmtQty(stockOf(line)))}</td><td class="right rf-mono${makeOf(line) < 0 ? " bom-surplus" : ""}">${cell(makeOf(line) === undefined ? "" : rules.fmtQty(makeOf(line)))}</td>`;
    const dueOf = (dept) => (order.due[dept] ? rules.fmtDate(order.due[dept]) : "—");
    let head = [];
    let rows = [];
    if (sheet.layout === "ask") {
      head = [...commonHead, { label: "ต้องเบิก", className: "right" }, "หน่วย", "จำนวนที่นับได้", "หมายเหตุ"];
      rows = lines.map((line) => `<tr class="${rowClass(line)}">${commonCells(line)}<td class="right rf-mono">${q(line.required)}</td><td>${esc(uomText(ctx, line.uom))}</td><td class="bom-sheet-blank"></td><td class="bom-sheet-blank"></td></tr>`);
    } else if (sheet.layout === "wip-rbgr") {
      head = [...commonHead, ...qtyHead, "ความยาวตัด (ซม.)", { label: "ชิ้น/เส้น", className: "right" }, { label: "SE ต่อ GR", className: "right" }, "กำหนด"];
      rows = lines.map((line) => { const rubber = itemOf(ctx, line.itemCode)?.rubber ?? {}; return `<tr class="${rowClass(line)}">${commonCells(line)}${qtyCells(line)}<td class="right rf-mono">${cell(rubber.cutLengthCm)}</td><td class="right rf-mono">${cell(rubber.pcsPerRoll)}</td><td class="right rf-mono">${cell(rubber.sePerGr)}</td><td class="nowrap">${esc(line.kind === "RB" ? `RB ${dueOf("RB")}` : `GR ${dueOf("GR")}`)}</td></tr>`; });
    } else if (sheet.layout === "wip-ptbg") {
      head = [...commonHead, ...qtyHead, "กำหนด"];
      rows = lines.map((line) => `<tr class="${rowClass(line)}">${commonCells(line)}${qtyCells(line)}<td class="nowrap">${esc(line.pair.endsWith("-PT") ? `PT ${dueOf("PT")}` : line.kind === "BG" || line.pair.startsWith("BG") ? `BG ${dueOf("BG")}` : line.level === 0 ? `PK ${dueOf("PK")}` : `ST ${dueOf("ST")}`)}</td></tr>`);
    } else {
      head = [...commonHead, ...qtyHead];
      rows = lines.map((line) => `<tr class="${rowClass(line)}">${commonCells(line)}${qtyCells(line)}</tr>`);
    }
    // หัวใบพิมพ์มีชื่อใบและเลข PI ในตัว (dialog ไม่ซ้ำ) เพราะบนกระดาษเห็นเฉพาะ .rf-printable
    const header = `<div class="bom-sheet-head">
        <div><h2>${esc(sheet.title)} <span class="muted">${esc(sheet.name)}</span></h2><div class="small muted">พิมพ์ ${esc(rules.fmtDateTime(ctx.now))}</div></div>
        ${ui.kv([["ชื่อลูกค้า", esc(order.customer)], ["เลขที่ใบสั่งผลิต", esc(order.id)], ["ประเทศ", `${esc(order.country)} · ${esc(order.orderType === "EX" ? "ต่างประเทศ" : "ในประเทศ")}`], ["วันที่สั่งผลิต", esc(rules.fmtDate(order.orderedAt))], ["ส่งมอบคลัง (WH)", esc(rules.fmtDate(order.whDue))], ["REV.", esc(String(order.revision ?? 0))]])}
        <div class="bom-sheet-due">${rules.DUE_DEPTS.map((dept) => `<span class="bom-due"><b>${esc(dept)}</b> ${esc(dueOf(dept))}</span>`).join(" ")}</div>
      </div>`;
    const sign = sheet.layout === "ask" ? `<div class="bom-sheet-sign"><div>คลังชิ้นยาง (SE)<br>ลงชื่อ ..........................<br>...../...../.....</div><div>คลังเส้นยาว (SR)<br>ลงชื่อ ..........................<br>...../...../.....</div><div>ฝ่ายวางแผนการผลิต<br>ลงชื่อ ..........................<br>...../...../.....</div></div>` : "";
    const body = `<div class="rf-printable bom-sheet">${header}${ui.table(head, rows, { emptyText: "ไม่มีบรรทัดของใบนี้", className: "bom-sheet-table" })}${sign}<p class="small muted bom-sheet-foot">**มีการเปลี่ยนแปลงหรือตกหล่น กรุณาแจ้งกลับ**</p></div>`;
    const bind = (dialog) => { dialog.querySelector("[data-bom-print]")?.addEventListener("click", () => { if (typeof window !== "undefined" && typeof window.print === "function") window.print(); }); };
    return { html: ui.dialog("printSheet", "ใบพิมพ์", body, { wide: true, footer: `${ui.closeButton("ปิด")}<button class="btn rf-btn" type="button" data-bom-print>พิมพ์</button>` }), bind };
  };
  // เลือกสินค้าแบบ 3 ช่องเหมือนชีต ;}o: ฐานรหัส + แพ็กเกจ + ชุดสี → รหัสเต็ม ถ้ารหัสเต็มยังไม่มีแต่ฐานรหัสมี ระบบสร้างจาก BOM ของตัวนั้น
  // ใบสั่งซื้อสถานะ ordered ที่สั่งจากใบนี้ · received = จำนวนบรรทัดที่รับแล้ว (ใบที่รับบางบรรทัดยังเป็น ordered แต่ฐานข้อมูลยกเลิกไม่ได้)
  // ใบสั่งซื้อที่ยังรับไม่ครบของใบ PI: received = บรรทัดที่ครบแล้ว (รับครบหรือปิดยอดที่เหลือ · กฎ poLineDone ของ RubberFlow 20261128020000) · touched = มีการรับหรือปิดยอดแล้ว (ยกเลิกใบสั่งซื้อไม่ได้)
  const openPurchaseOrdersOf = (ctx, orderId) => {
    const poRules = root.MNP_RUBBERFLOW_RULES;
    return (rfPurchaseOrdersOf(ctx) ?? []).filter((po) => po.status === "ordered" && po.sourcePi === orderId).map((po) => ({
      id: po.id, received: (po.lines ?? []).filter((line) => poRules?.poLineDone?.(line)).length, total: (po.lines ?? []).length, touched: Boolean(poRules?.poTouched?.(po)),
    }));
  };
  const openPoText = (pos) => (pos.length ? `มีใบสั่งซื้อที่สั่งจากใบนี้และยังรับของไม่ครบ: ${pos.map((po) => (po.received ? `${po.id} (รับแล้ว ${po.received}/${po.total} บรรทัด)` : po.id)).join(", ")} ระบบไม่ยกเลิกหรือแก้ใบสั่งซื้อให้ ตรวจที่หน้าใบสั่งซื้อของ RubberFlow${pos.some((po) => po.touched) ? " · ใบที่รับเข้าหรือปิดยอดไปแล้วบางส่วนยกเลิกไม่ได้ (ปิดยอดที่เหลือได้)" : ""}` : "");
  const openPoCallout = (ctx, order) => { const text = order ? openPoText(openPurchaseOrdersOf(ctx, order.id)) : ""; return text ? ctx.ui.callout("warn", esc(text)) : ""; };
  // ฝ่ายขายแก้ใบที่เริ่มงานแล้ว (รอบ 2): ใบเปลี่ยนทันที ไม่กลับเป็นร่าง (orderEditState.inPlace) · อื่น ๆ ที่ไม่ใช่ร่าง = กลับเป็นร่าง
  const IN_PLACE_TEXT = "แผนกเริ่มงานแล้ว: บันทึกแล้วใบเปลี่ยนทันที สถานะและงานของแผนกไม่เปลี่ยนเอง ฝ่ายวางแผนได้รับแจ้ง “ฝ่ายขายแก้ใบ” แล้วเปิดงานเพิ่มสำหรับส่วนที่เพิ่ม (ส่วนที่ลด ฝ่ายวางแผนปรับงานเอง)";
  const reopenCallout = (ctx, order) => {
    if (!order || order.status === "draft") return "";
    if (ctx.helpers.salesOnly(ctx.user) && orderEditState(ctx, order).inPlace) return ctx.ui.callout("info", esc(IN_PLACE_TEXT));
    return ctx.ui.callout("warn", `ใบนี้ปล่อยผลิตแล้ว บันทึกแล้วใบจะกลับเป็นร่าง (REV. +1) งานรายแผนกของใบถูกลบ ต้องคำนวณวัตถุดิบและปล่อยผลิตใหม่${esc(fgReturnText(ctx, ctx.rules.fgStockLock(ctx.data, order)))}${esc(reopenRfText(ctx, order))}`);
  };
  // dialog: แก้จำนวนสั่ง/หมายเหตุของสินค้าหนึ่งตัวในใบ
  dialogs.orderItemEdit = (ctx, { orderId, fgCode }) => {
    const { ui, data } = ctx;
    const order = data.orders.find((entry) => entry.id === orderId);
    const line = order?.items.find((item) => item.fgCode === fgCode);
    if (!line) return null;
    const body = `<form novalidate id="bom-order-item-edit-form" data-rf-form="updateOrderItem" data-rf-args="${attr(JSON.stringify({ orderId, fgCode }))}" data-rf-success="แก้จำนวน ${attr(fgCode)} แล้ว">
      ${reopenCallout(ctx, order)}${openPoCallout(ctx, order)}
      <p class="small muted">${esc(itemOf(ctx, fgCode)?.name ?? "")}</p>
      <div class="rf-grid rf-g2">
        ${ui.field(`จำนวนสั่ง (${uomText(ctx, itemOf(ctx, fgCode)?.uom ?? "pcs")})`, ui.input("qty", { type: "number", step: "any", min: 1, required: true, value: line.qty }), { required: true })}
        ${ui.field("หมายเหตุ", ui.input("note", { value: line.note ?? "", extra: 'maxlength="120"' }))}
      </div>
    </form>`;
    return { html: ui.dialog("orderItemEdit", `แก้จำนวน ${fgCode}`, body, { footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="bom-order-item-edit-form">บันทึก</button>` }) };
  };
  dialogs.orderItemAdd = (ctx, { orderId }) => {
    const { ui, data, rules } = ctx;
    const fgs = data.items.filter((item) => item.kind === "FG" && item.active !== false && approvedBomOf(ctx, item.code));
    const parsed = fgs.map((item) => ({ item, ...rules.parseFgCode(item.code) }));
    const bases = [...new Set(parsed.map((entry) => entry.base))].sort();
    const baseOptions = bases.map((base) => ({ value: base, label: `${base} · ${parsed.find((entry) => entry.base === base).item.name.slice(0, 40)}` }));
    // ก่อนเลือกฐานรหัส: ทุกแพ็กเกจ/ชุดสีที่รู้จัก · เลือกฐานแล้ว: เฉพาะที่ฐานนั้นนิยามไว้ (เมนู "ชุดสี / แพ็กเกจ") หรือมีสินค้าของฐานนั้นใช้อยู่ (ตัวเลือกของสินค้าอื่นสร้างสินค้าที่บอกแพ็กและสีผิด)
    const sorted = (values, known) => [...new Set(values)].sort((a, b) => (known.indexOf(a) + 1 || 99) - (known.indexOf(b) + 1 || 99) || a.localeCompare(b));
    const pkgOptions = (base) => sorted(base ? [...(data.packages ?? []).filter((entry) => entry.base === base).map((entry) => entry.code), ...parsed.filter((entry) => entry.base === base).map((entry) => entry.pkg).filter(Boolean)] : [...rules.PACKAGES, ...parsed.map((entry) => entry.pkg).filter(Boolean)], rules.PACKAGES).map((pkg) => ({ value: pkg, label: `(${pkg})` }));
    const colorOptions = (base) => sorted(base ? [...(data.colorSets ?? []).filter((entry) => entry.base === base).map((entry) => entry.code), ...parsed.filter((entry) => entry.base === base).map((entry) => entry.colorSet).filter(Boolean)] : [...rules.COLOR_SETS, ...parsed.map((entry) => entry.colorSet).filter(Boolean)], rules.COLOR_SETS).map((set) => ({ value: set, label: set }));
    const optionsHtml = (rows) => `<option value="">ไม่ระบุ</option>${rows.map((option) => `<option value="${attr(option.value)}">${esc(option.label)}</option>`).join("")}`;
    const order = data.orders.find((entry) => entry.id === orderId);
    const body = `<form novalidate id="bom-order-item-form" data-rf-form="addOrderItem" data-rf-args="${attr(JSON.stringify({ orderId }))}" data-rf-success="เพิ่มสินค้าแล้ว">
      ${reopenCallout(ctx, order)}${openPoCallout(ctx, order)}
      <div class="rf-grid rf-g3">
        ${ui.field("ฐานรหัสสินค้า", ui.select("base", baseOptions, { placeholder: "เลือกฐานรหัส…", extra: "data-bom-part" }), { required: true })}
        ${ui.field("แพ็กเกจ", ui.select("pkg", pkgOptions(""), { placeholder: "ไม่ระบุ", extra: "data-bom-part" }))}
        ${ui.field("ชุดสี", ui.select("colorSet", colorOptions(""), { placeholder: "ไม่ระบุ", extra: "data-bom-part" }))}
      </div>
      <div class="rf-callout is-info" role="note" data-bom-preview><span class="rf-callout-ico" aria-hidden="true">${pages.icon("orders")}</span><div class="rf-callout-body">เลือกฐานรหัสเพื่อดูรหัสเต็ม</div></div>
      <div class="bom-add-new" data-new-fg hidden>
        <div class="rf-callout is-warn" role="note" data-new-fg-warn hidden><div class="rf-callout-body" data-new-fg-warn-text></div></div>
        ${ui.field("ชื่อสินค้าใหม่", ui.input("name", { extra: 'maxlength="120" data-new-fg-name disabled' }), { required: true })}
        <label class="bom-confirm-line"><input type="checkbox" data-new-fg-confirm> <span>ยืนยันสร้างสินค้าใหม่ด้วยชื่อนี้และเพิ่มในใบ</span></label>
      </div>
      ${ui.field("จำนวนสั่ง", ui.input("qty", { type: "number", step: "any", min: 1, required: true }), { required: true })}
      <p class="small muted">ยังไม่มีสินค้านี้? สร้างที่เมนู “สินค้า” ${ui.link("เปิด", ctx.url(pages.find ? "find" : "build"))}</p>
    </form>`;
    const bind = (dialog) => {
      const preview = dialog.querySelector("[data-bom-preview]");
      const parts = [...dialog.querySelectorAll("[data-bom-part]")];
      const panel = dialog.querySelector("[data-new-fg]");
      const warnBox = dialog.querySelector("[data-new-fg-warn]");
      const warnNode = dialog.querySelector("[data-new-fg-warn-text]");
      const nameInput = dialog.querySelector("[data-new-fg-name]");
      const confirmBox = dialog.querySelector("[data-new-fg-confirm]");
      const submit = dialog.querySelector("[data-orderadd-submit]");
      let lastNew = "";
      // รหัสที่ยังไม่มี = สร้างสินค้าใหม่จากต้นแบบ: ต้องตั้งชื่อและติ๊กยืนยันก่อนปุ่มเพิ่มจะกดได้ (ชื่อที่แนะนำไม่ต่อป้ายท้ายชื่อต้นแบบที่บรรยายแพ็กและสีของมันเองอยู่แล้ว)
      const paintNew = (info) => {
        if (!panel) return;
        panel.hidden = !info;
        if (nameInput) { nameInput.disabled = !info; nameInput.required = Boolean(info); }
        if (info && info.code !== lastNew && nameInput) nameInput.value = rules.suggestFgName(info.source, info.pkg, info.colorSet).slice(0, 120);
        if (info && info.code !== lastNew && confirmBox) confirmBox.checked = false;
        lastNew = info?.code ?? "";
        if (warnNode) warnNode.innerHTML = info ? info.warnings.map((text) => `<p>${esc(text)}</p>`).join("") : "";
        if (warnBox) warnBox.hidden = !info?.warnings.length;
        if (submit) submit.disabled = Boolean(info) && !confirmBox?.checked;
      };
      // เลือกฐานรหัสใหม่: ตัวเลือกแพ็กเกจ/ชุดสีเปลี่ยนตามฐาน ค่าที่เลือกไว้คงอยู่ถ้ายังอยู่ในรายการ
      const refill = (select, rows) => {
        if (!select) return;
        const keep = String(select.value ?? "");
        select.innerHTML = optionsHtml(rows);
        select.value = rows.some((option) => option.value === keep) ? keep : "";
      };
      const paint = () => {
        const [base, pkg, colorSet] = parts.map((node) => String(node.value ?? "").trim());
        const bodyNode = preview?.querySelector?.(".rf-callout-body");
        if (!preview || !bodyNode) return;
        if (!base) { bodyNode.textContent = "เลือกฐานรหัสเพื่อดูรหัสเต็ม"; preview.className = "rf-callout is-info"; paintNew(null); return; }
        const code = rules.buildFgCode(base, pkg, colorSet);
        const item = itemOf(ctx, code);
        if (item) {
          const bom = approvedBomOf(ctx, item.code);
          bodyNode.textContent = `${code} · ${item.name} · ${bom ? `BOM Rev.${bom.revision} ${bom.lines.length} บรรทัด` : "ยังไม่มี BOM"}`;
          preview.className = `rf-callout ${bom ? "is-good" : "is-warn"}`;
          paintNew(null);
          return;
        }
        const siblings = ctx.helpers.siblingsOf(ctx.data, base);
        const source = ctx.helpers.pickSibling(siblings, pkg.toUpperCase(), colorSet.toUpperCase());
        bodyNode.textContent = source ? `${code} ยังไม่มีในทะเบียนชิ้นงาน — จะสร้างจาก BOM ของ ${source.code} (Rev.${approvedBomOf(ctx, source.code)?.revision ?? "-"}) เมื่อกดเพิ่ม` : `ไม่มีฐานรหัส ${base} ที่มี BOM`;
        preview.className = `rf-callout ${source ? "is-warn" : "is-bad"}`;
        if (!source) { paintNew(null); return; }
        const own = rules.parseFgCode(source.code);
        const warnings = [];
        if (pkg && pkg.toUpperCase() !== own.pkg && !ctx.helpers.packageOf(ctx.data, base, pkg.toUpperCase())) warnings.push(`ฐาน ${base} ยังไม่มีนิยามแพ็กเกจ ${pkg} บรรจุภัณฑ์จึงเป็นของ ${source.code} (นิยามได้ที่เมนู “ชุดสี / แพ็กเกจ”)`);
        if (colorSet && colorSet.toUpperCase() !== own.colorSet && !ctx.helpers.colorSetOf(ctx.data, base, colorSet.toUpperCase())) warnings.push(`ฐาน ${base} ยังไม่มีนิยามชุดสี ${colorSet} สีจึงเป็นของ ${source.code} (นิยามได้ที่เมนู “ชุดสี / แพ็กเกจ”)`);
        paintNew({ code, source, pkg: pkg.toUpperCase(), colorSet: colorSet.toUpperCase(), warnings });
      };
      const [baseNode, pkgNode, setNode] = parts;
      // ฐานที่มีสินค้าเดียวในทะเบียน: ตั้งแพ็กเกจ/ชุดสีเป็นของสินค้านั้น เลือกฐานแล้วได้สินค้าเดิม (ไม่เสนอสร้างรุ่นใหม่ที่ไม่มีแพ็กและสี) · เปลี่ยนเป็นไม่ระบุเองได้
      const preselect = (base) => {
        const only = parsed.filter((entry) => entry.base === base);
        if (only.length !== 1) return;
        if (pkgNode && only[0].pkg && pkgOptions(base).some((option) => option.value === only[0].pkg)) pkgNode.value = only[0].pkg;
        if (setNode && only[0].colorSet && colorOptions(base).some((option) => option.value === only[0].colorSet)) setNode.value = only[0].colorSet;
      };
      baseNode?.addEventListener("change", () => {
        const base = String(baseNode.value ?? "").trim();
        refill(pkgNode, pkgOptions(base));
        refill(setNode, colorOptions(base));
        preselect(base);
        paint();
      });
      parts.slice(1).forEach((node) => node.addEventListener("change", paint));
      confirmBox?.addEventListener("change", () => { if (submit) submit.disabled = !confirmBox.checked; });
      if (String(baseNode?.value ?? "").trim()) { refill(pkgNode, pkgOptions(String(baseNode.value).trim())); refill(setNode, colorOptions(String(baseNode.value).trim())); }
      paint();
    };
    return { html: ui.dialog("orderItemAdd", `เพิ่มสินค้าใน ${orderId}`, body, { wide: true, footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="bom-order-item-form" data-orderadd-submit>เพิ่ม</button>` }), bind };
  };
  dialogs.stockCount = (ctx, { orderId, itemCode }) => {
    const { ui } = ctx;
    const order = ctx.data.orders.find((entry) => entry.id === orderId);
    const item = itemOf(ctx, itemCode);
    // สินค้าของใบไม่นับที่นี่ (ยอดใช้จากสต็อกตั้งที่ขั้น 2 โดยฝ่ายวางแผน)
    if (!order || !item || order.items.some((entry) => entry.fgCode === item.code)) return null;
    const body = `<form novalidate id="bom-stock-form" data-rf-form="setStockCount" data-rf-args="${attr(JSON.stringify({ orderId, itemCode: item.code }))}" data-rf-success="บันทึกยอดคงคลัง {result}">
      <p class="muted small">${esc(item.name)}</p>
      ${ui.field(`ยอดที่นับได้ (${uomText(ctx, item.uom)})`, ui.input("qty", { type: "number", step: "any", min: 0, required: true, value: order.stockCounts[item.code] ?? "" }), { required: true })}
    </form>`;
    return { html: ui.dialog("stockCount", `นับคงคลัง ${item.code}`, body, { footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="bom-stock-form">บันทึก</button>` }) };
  };

  // ---------- ลูกค้า ----------
  // รายการที่ใบสั่งผลิตใหม่เลือกจาก (ช่องชื่อลูกค้าในฟอร์มเปิดใบ) · เปิดใบด้วยชื่อใหม่ก็เพิ่มลูกค้าให้เอง ที่นี่เพิ่ม/แก้ประเทศ ประเภท และหมายเหตุได้ ชื่อเป็นกุญแจจึงไม่มีลบ
  const customersOf = (ctx) => [...(ctx.data.customers ?? [])].sort((a, b) => a.name.localeCompare(b.name, "th"));
  // ทะเบียนลูกค้า (โรงงานขั้น 8): หน้าอยู่ที่โมดูลฝ่ายขาย #/sa?tab=customers (modules/sa-pages.js เรียกตัวนี้) · ฝ่ายขายและกลุ่มวางแผนของใบสั่งผลิตเพิ่ม/แก้ได้ (canOrder) · ช่อง dialog เดิม
  const customersView = (ctx) => {
    const { ui, user } = ctx;
    const canEdit = ctx.helpers.canOrder(user);
    const list = customersOf(ctx).filter((customer) => includes(`${customer.name} ${customer.country} ${customer.note ?? ""}`, ctx.q));
    const rows = list.map((customer) => `<tr><td>${esc(customer.name)}</td><td>${esc(customer.country)}</td><td>${status(ctx, customer.orderType)}</td><td class="small muted">${esc(customer.note ?? "")}</td><td class="nowrap">${canEdit ? ui.openButton("แก้ไข", "customerEdit", { name: customer.name }, { className: "secondary small", ariaLabel: `แก้ไขลูกค้า ${customer.name}` }) : ""}</td></tr>`);
    const add = canEdit ? ui.openButton("เพิ่มลูกค้า", "customerEdit", {}, { className: "" }) : "";
    const body = `${canEdit ? "" : ui.callout("warn", "บทบาทนี้ดูได้อย่างเดียว ฝ่ายขายหรือฝ่ายวางแผนเพิ่ม/แก้ลูกค้า")}${ui.card(ui.table(["ชื่อลูกค้า", "ประเทศ", "ประเภท", "หมายเหตุ", ""], rows, { emptyText: "ยังไม่มีลูกค้า (เปิดใบสั่งผลิตด้วยชื่อใหม่ ระบบเพิ่มให้เอง)" }), { flush: true })}`;
    return { canEdit, add, body };
  };
  dialogs.customerEdit = (ctx, { name = "" }) => {
    const { ui, rules } = ctx;
    const customer = name ? customersOf(ctx).find((entry) => entry.name === name) : null;
    if (name && !customer) return null;
    const body = `<form novalidate id="bom-customer-form" data-rf-form="saveCustomer"${customer ? "" : ' data-rf-args="{&quot;create&quot;:true}"'} data-rf-success="บันทึกลูกค้า {result} แล้ว">
      <div class="rf-grid rf-g2">
        ${ui.field("ชื่อลูกค้า", ui.input("name", { required: true, value: customer?.name ?? "", extra: customer ? 'maxlength="120" readonly title="ชื่อเป็นกุญแจของลูกค้า แก้ไม่ได้ (เพิ่มเป็นลูกค้าใหม่แทน)"' : 'maxlength="120"' }), { required: true })}
        ${ui.field("ประเทศ", ui.input("country", { required: true, value: customer?.country ?? "Thailand", extra: "data-bom-country" }), { required: true })}
        ${ui.field("ประเภทออร์เดอร์", ui.select("orderType", [{ value: "SA", label: "ในประเทศ (SA)" }, { value: "EX", label: "ต่างประเทศ (EX)" }], { value: customer?.orderType ?? "SA", extra: 'data-bom-ordertype title="เดาจากประเทศให้ (Thailand = ในประเทศ) แก้ทับได้"' }), { required: true })}
      </div>
      ${ui.field("หมายเหตุ", ui.input("note", { value: customer?.note ?? "", extra: 'maxlength="300"' }))}
    </form>`;
    // ประเภทเดาจากประเทศจนกว่าผู้ใช้จะเลือกเอง (เหมือนฟอร์มเปิดใบ) · ลูกค้าที่มีอยู่แล้วคงประเภทที่เก็บไว้
    const bind = (dialog) => {
      const countryInput = dialog.querySelector("[data-bom-country]");
      const typeSelect = dialog.querySelector("[data-bom-ordertype]");
      let typeChosen = Boolean(customer);
      typeSelect?.addEventListener("change", () => { typeChosen = true; });
      countryInput?.addEventListener("input", () => { if (typeSelect && !typeChosen) typeSelect.value = rules.orderTypeOf(countryInput.value); });
    };
    return { html: ui.dialog("customerEdit", customer ? `แก้ไขลูกค้า ${customer.name}` : "เพิ่มลูกค้า", body, { footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="bom-customer-form">บันทึก</button>` }), bind };
  };

  // ---------- นับคงคลังตามใบ (มือถือ) ----------
  // แทนใบตรวจสอบชิ้นงานคงคลัง (BOMASKSHEET) ที่พิมพ์ให้คลังนับแล้วฝ่ายวางแผนคีย์กลับ: คลังกรอกบนมือถือครั้งเดียว ยอดเข้าใบทันที
  // รายการตั้งต้นตามกฎใบตรวจสอบ (SE + RB) · all=1 แสดงทุกชิ้นในใบ · นับได้เฉพาะใบร่างที่ระเบิด BOM แล้ว (กติกาเดียวกับ setStockCount)
  pages.count = (ctx) => {
    const { data, ui, rules, params } = ctx;
    const canCount = ctx.helpers.canCount(ctx.user);
    const drafts = data.orders.filter((order) => order.status === "draft");
    const sel = String(params.get("order") ?? "").toUpperCase();
    const order = drafts.find((entry) => entry.id === sel && entry.explosion?.length) ?? null; // ใบที่ถูกแก้จนยังไม่ระเบิดใหม่ กลับไปหน้าเลือกใบ
    const pageHead = head(ctx, "นับคงคลังตามใบ", "กรอกยอดที่นับได้ของชิ้นในใบสั่งผลิตที่ยังเป็นร่าง · ของซื้อนับที่เมนูคลังของซื้อ · เส้นยางใช้จากคลังยางเส้นยาว (SR) ที่ขั้นตรวจของของใบ");
    if (!order) {
      const rows = drafts.map((entry) => entry.explosion?.length
        ? `<a class="bom-count-order" href="${attr(ctx.url("count", { order: entry.id }))}"><strong class="rf-mono">${esc(entry.id)}</strong><span>${esc(entry.customer)}</span><span class="small muted">${esc(`${rules.countedCodes(entry).length ? `นับแล้ว ${rules.countedCodes(entry).length} รายการ · ` : ""}ส่งมอบ ${rules.fmtDate(entry.whDue)}`)}</span></a>`
        : `<div class="bom-count-order is-disabled"><strong class="rf-mono">${esc(entry.id)}</strong><span>${esc(entry.customer)}</span><span class="small muted">ยังไม่ได้คำนวณวัตถุดิบ (ฝ่ายวางแผน)</span></div>`);
      return { html: `${pageHead}${ui.card(rows.length ? `<div class="bom-count-orders">${rows.join("")}</div>` : ui.empty("ไม่มีใบสั่งผลิตที่เป็นร่าง"), { title: "เลือกใบสั่งผลิต" })}` };
    }
    const all = params.get("all") === "1";
    // สินค้าของใบที่เป็นส่วนประกอบของสินค้าอื่นในใบเดียวกันไม่มีช่องนับ: ยอดของรหัสสินค้าคือ "ใช้จากสต็อก" ที่ฝ่ายวางแผนตั้งที่ขั้น 2 (ส่วนสต็อกสินค้าสำเร็จรูป) ไม่ใช่ยอดนับ
    const products = new Set(order.items.map((item) => item.fgCode));
    // เส้นยาง (RB) ไม่นับตามใบแล้ว: ใช้จากคลังแท่งยาว (SR) ที่ขั้นตรวจของของใบ (ฝ่ายวางแผนตั้ง หักจากคลังตอนปล่อยผลิต)
    const lines = (all ? order.explosion : rules.sheetLines(rules.sheetOf("ASK"), order.explosion)).filter((line) => line.level > 0 && line.kind !== "PURCHASED" && line.kind !== "RB" && !products.has(line.itemCode));
    const byCode = new Map();
    for (const line of lines) {
      const entry = byCode.get(line.itemCode) ?? { itemCode: line.itemCode, name: line.name, uom: line.uom, dept: line.producerDept, kind: line.kind, required: 0 };
      entry.required += line.required;
      byCode.set(line.itemCode, entry);
    }
    const entries = [...byCode.values()];
    const groups = rules.groupByDept(entries);
    const counted = entries.filter((entry) => order.stockCounts[entry.itemCode] !== undefined).length;
    const toggle = ui.link(all ? "เฉพาะ SE (ตามใบตรวจสอบ)" : "แสดงทุกชิ้นในใบ", ctx.url("count", { order: order.id, all: all ? null : "1" }), "btn rf-btn secondary small").replace("<a ", "<a data-bom-count-nav ");
    const rowHtml = (entry) => `<div class="bom-count-row">
        <div class="bom-count-what"><span class="rf-mono">${esc(entry.itemCode)}</span><span>${esc(entry.name)}</span><span class="small muted">ต้องใช้ ${esc(rules.fmtQty(entry.required))} ${esc(uomText(ctx, entry.uom))}</span></div>
        <input type="hidden" name="itemCode[]" value="${attr(entry.itemCode)}">
        <label class="bom-count-input"><span class="sr-only">${esc(`ยอดที่นับได้ ${entry.itemCode}`)}</span><input class="input rf-input" name="qty[]" type="number" inputmode="decimal" step="any" min="0" value="${attr(order.stockCounts[entry.itemCode] ?? "")}" placeholder="—"${canCount ? "" : " disabled"}><span class="small muted">${esc(uomText(ctx, entry.uom))}</span></label>
      </div>`;
    const body = entries.length
      ? `<form novalidate data-rf-form="setStockCounts" data-rf-args="${attr(JSON.stringify({ orderId: order.id }))}" data-rf-success="บันทึกยอดที่นับ {result}" class="bom-count-form">
          ${groups.map((group) => `<h3 class="bom-h3">${esc(group.dept)} <span class="muted">${esc(rules.DEPT_LABEL[group.dept]?.replace(/^\w+ · /, "") ?? "")}</span></h3>${group.entries.sort((a, b) => a.itemCode.localeCompare(b.itemCode)).map(rowHtml).join("")}`).join("")}
          ${canCount ? '<div class="bom-count-save"><button class="btn rf-btn" type="submit">บันทึกยอดที่นับ</button></div>' : ""}
        </form>`
      : ui.empty("ใบนี้ไม่มีชิ้นตามกฎใบตรวจสอบ (SE)");
    const html = `${pageHead}${ui.card(body, { title: `${esc(order.id)} <span class="muted">${esc(order.customer)} · นับแล้ว ${esc(String(counted))}/${esc(String(entries.length))}</span>`, actions: `${toggle}${ui.link("เปลี่ยนใบ", ctx.url("count"), "btn rf-btn secondary small").replace("<a ", "<a data-bom-count-nav ")}` })}`;
    // ลิงก์สลับรายการ/เปลี่ยนใบ: ถ้ามียอดที่พิมพ์แล้วยังไม่บันทึก ถามก่อนออก (ยอดจะหาย)
    const bind = (rootNode) => {
      const form = rootNode.querySelector?.(".bom-count-form");
      if (!form) return;
      let dirty = false;
      form.addEventListener("input", () => { dirty = true; });
      // หยุดการเปิดลิงก์ทันที (ตัดสินหลัง await ไม่ได้) แล้วไปเองเมื่อยืนยัน
      rootNode.querySelectorAll("[data-bom-count-nav]").forEach((link) => link.addEventListener("click", async (event) => {
        if (!dirty) return;
        event.preventDefault();
        const href = link.getAttribute("href");
        if (await confirmDialog({ title: "มียอดที่ยังไม่บันทึก ออกจากหน้านี้?", confirmLabel: "ออกจากหน้านี้", danger: true })) location.hash = href;
      }));
    };
    return { html, bind };
  };


  // ---------- ของซื้อ ----------
  // ยอดคงเหลือหนึ่งแถวต่อรหัสของซื้อ (ไม่มีล็อต ไม่มีวันหมดอายุ) · ใบสั่งซื้อของ RubberFlow ที่ยังไม่รับ = สั่งค้างรับ (ต้องโหลด RubberFlow)
  const rfPurchaseOrdersOf = (ctx) => {
    const store = rfStore(ctx);
    if (!store) return null;
    if (store.isRemote?.()) {
      rfWake(ctx);
      if (!rfReady(ctx)) return null;
    }
    try { return store.data().purchaseOrders ?? []; } catch { return null; }
  };
  // หน้าคลังของซื้อ (นับ สต็อกขั้นต่ำ ประวัติ ค้นหา) อยู่ที่โมดูลคลังวัตถุดิบ (ST) #/st ที่เดียว (modules/st-pages.js · โรงงานขั้น 3) · ลิงก์เก่า p=stock เปลี่ยนที่อยู่ไปที่นั่น (module-bom.js)
  // dialog ประวัติ / เบิกจ่าย / คืน / ยกเลิกการเบิกจ่ายด้านล่างยังเป็นชุดเดียวที่โมดูล ST เปิดผ่านตัวผูกของหน้าแผนก
  dialogs.partHistory = (ctx, { code }) => {
    const { ui, rules } = ctx;
    const item = itemOf(ctx, code);
    if (!item) return null;
    const KIND = { count: "นับ", receive: "รับเข้า", issue: "เบิกจ่าย", return: "คืน" };
    const moves = (ctx.data.stockMoves ?? []).map((move, index) => [move, index]).filter(([move]) => move.itemCode === item.code)
      .sort((a, b) => b[0].at - a[0].at || b[1] - a[1]).slice(0, 100).map(([move]) => move);
    const rows = moves.map((move) => `<tr><td class="nowrap small">${esc(rules.fmtDateTime(move.at))}</td><td>${esc(KIND[move.kind] ?? move.kind)}${move.ref ? `<div class="small muted rf-mono">${esc(move.ref)}</div>` : ""}${move.note ? `<div class="small muted">${esc(move.note)}</div>` : ""}</td><td class="right rf-mono">${esc(`${move.qty > 0 ? "+" : ""}${rules.fmtQty(move.qty)}`)}</td><td class="right rf-mono">${esc(rules.fmtQty(move.balance))}</td><td class="small">${esc(move.by)}</td></tr>`);
    const body = `<p class="muted small">${esc(item.name)} · หน่วย ${esc(uomText(ctx, item.uom))}</p>${ui.table(["เวลา", "รายการ", { label: "เปลี่ยน", className: "right" }, { label: "คงเหลือ", className: "right" }, "ผู้ทำ"], rows, { emptyText: "ยังไม่มีประวัติ" })}`;
    return { html: ui.dialog("partHistory", `ประวัติ ${item.code}`, body, { wide: true, footer: ui.closeButton("ปิด") }) };
  };
  // เบิกจ่ายของซื้อของใบ PI (ST / ฝ่ายวางแผน): หนึ่งบรรทัดต่องานที่ยังเบิกไม่ครบ มีช่องเลือก + จำนวนที่เบิกครั้งนี้ (ค่าเริ่ม = ส่วนที่ยังต้องเบิก หน่วยนับปัดขึ้นเป็นจำนวนเต็มไม่เกินสต็อก rules.issueDefaultQty แก้ได้) + คงเหลือในสต็อก
  // บรรทัดที่สต็อกพอเลือกไว้ให้ · ไม่พอ = ไม่เลือกและมีป้ายขาด (เลือกแล้วแก้จำนวนเพื่อเบิกเท่าที่มีได้) · ไม่มีของเลย = เลือกไม่ได้
  // ปุ่มเดียวเบิกบรรทัดที่เลือก (ทั้งชุดผ่านหรือไม่ผ่าน ส่งทันที) · เบิกไม่ครบ = บรรทัดยังเปิด เบิกส่วนที่เหลือครั้งหน้า · เบิกเกินได้ไม่เกินคงเหลือ · สั่งซื้อส่วนที่ขาดได้จากปุ่มด้านล่าง
  // บรรทัดที่ไม่ได้เลือก: ช่องจำนวนและรหัสถูก disabled จึงไม่ถูกตรวจและไม่ถูกส่ง (TRANSFORMS.issueOrderParts ของ module-bom.js จับคู่ itemCode[] กับ qty[] ตามลำดับ)
  dialogs.issueParts = (ctx, { orderId }) => {
    const { ui, rules, user } = ctx;
    const order = ctx.data.orders.find((entry) => entry.id === orderId);
    if (!order || !["released", "in_progress"].includes(order.status) || !ctx.helpers.canIssueParts(user)) return null;
    const plan = ctx.helpers.partIssuePlan(ctx.data, orderId);
    if (!plan.lines.length) return null;
    const onOrder = rules.partOnOrder(rfPurchaseOrdersOf(ctx) ?? []);
    const fmt = (value) => esc(rules.fmtQty(value));
    const receivers = rules.partReceivers(order);
    const rows = plan.lines.map((line) => {
      const unit = uomText(ctx, line.uom);
      const picked = line.short <= 0 && line.onHand > 0;
      const off = picked ? "" : " disabled";
      const pick = `<label class="bom-issue-pick"><input type="checkbox" data-bom-issue-pick${picked ? " checked" : ""}${line.onHand > 0 ? "" : " disabled"} aria-label="${attr(`เบิก ${line.itemCode} ครั้งนี้${line.onHand > 0 ? "" : " (ไม่มีของในสต็อก)"}`)}"></label>`;
      const qty = `<div class="bom-count-input"><input class="input rf-input" name="qty[]" type="number" inputmode="decimal" step="any" min="0" max="${attr(line.onHand)}" value="${attr(rules.issueDefaultQty(line.remaining, line.onHand, line.uom))}" required data-bom-issue-field aria-label="${attr(`จำนวนที่เบิก ${line.itemCode} (${unit})`)}"${off}><span class="small muted">${esc(unit)}</span></div><input type="hidden" name="itemCode[]" value="${attr(line.itemCode)}" data-bom-issue-field${off}>`;
      // ต้องเบิก = ส่วนที่เหลือ (ค่าเริ่มของช่องจำนวน) · ที่เบิกไปแล้วอยู่ใน title ของช่อง และข้อความสำหรับโปรแกรมอ่านหน้าจอ (ไม่ซ้ำเป็นข้อความถาวร)
      const issuedText = line.issued > 0 ? `เบิกแล้ว ${rules.fmtQty(line.issued)} จาก ${rules.fmtQty(line.planned)}` : "";
      const need = `${fmt(line.remaining)} <span class="small muted">${esc(unit)}</span>${issuedText ? `<span class="sr-only">${esc(` (${issuedText})`)}</span>` : ""}`;
      const stock = `${fmt(line.onHand)}${line.short > 0 ? `<div>${ui.badge("bad", `ขาด ${rules.fmtQty(line.short)}`)}</div>${onOrder.get(line.itemCode) > 0 ? `<div class="small muted">สั่งแล้ว รอรับ ${fmt(onOrder.get(line.itemCode))}</div>` : ""}` : ""}`;
      return `<tr><td class="center">${pick}</td><td>${ui.mono(line.itemCode)}<div class="small muted">${esc(line.name)}</div>${receivers.has(line.itemCode) ? `<div class="small muted" title="${attr(receivers.get(line.itemCode).map((dept) => rules.DEPT_LABEL[dept] ?? dept).join(", "))}">${esc(`ให้ ${receivers.get(line.itemCode).join(", ")}`)}</div>` : ""}</td><td class="right rf-mono"${issuedText ? ` title="${attr(issuedText)}"` : ""}>${need}</td><td class="right">${qty}</td><td class="right rf-mono">${stock}</td></tr>`;
    });
    const rfCan = (permission) => Boolean(pages.hub?.rfCan?.(ctx, permission));
    const canBuy = rfCan("purchase");
    const canView = !canBuy && rfCan("viewPurchase");
    const note = plan.anyShort
      ? ui.callout("warn", esc(`สต็อกไม่พอเบิกส่วนที่เหลือ ${plan.short.length} รายการ จึงไม่ได้เลือกไว้ (เลือกแล้วลดจำนวนเพื่อเบิกเท่าที่มีได้)${canBuy ? " · สั่งซื้อส่วนที่ขาดได้จากปุ่มด้านล่าง ของที่สั่งแล้วรับเข้าได้ที่หน้าใบสั่งซื้อ" : " · แจ้งคลังวัตถุดิบ (ST) ให้สั่งซื้อหรือรับเข้า หรือนับยอดที่หน้าคลังของซื้อถ้ามีของเพิ่ม"}`))
      : ui.callout("info", "เบิกเฉพาะรายการที่เลือก เบิกไม่ครบส่วนที่เหลือเบิกครั้งหน้าได้ เบิกผิดยกเลิกได้จนกว่าจะปิดใบ");
    const issuable = plan.lines.some((line) => line.onHand > 0);
    const footer = `${ui.closeButton()}${plan.anyShort
      ? (canBuy ? '<button class="btn rf-btn secondary" type="button" data-bom-parts-buy>สั่งซื้อส่วนที่ขาด</button>' : canView ? '<button class="btn rf-btn secondary" type="button" data-bom-parts-buy>ดูรายการที่ต้องสั่ง</button>' : "")
      : ""}${issuable ? '<button class="btn rf-btn" type="submit" form="bom-issue-parts-form">เบิกจ่ายรายการที่เลือก</button>' : ""}`;
    const woIds = ctx.data.jobs.filter((job) => job.orderId === orderId && job.dept === "RB" && job.externalRef?.woId).map((job) => job.externalRef.woId);
    const bind = (dialog) => {
      // เลือก / ไม่เลือกบรรทัด: เปิด/ปิดช่องจำนวนและรหัสของบรรทัดนั้น (change ทำงานกับการแตะบน iPhone · ไม่ผูกกับ blur)
      dialog.querySelectorAll("[data-bom-issue-pick]").forEach((box) => box.addEventListener("change", () => {
        box.closest("tr")?.querySelectorAll("[data-bom-issue-field]").forEach((field) => { field.disabled = !box.checked; });
      }));
      dialog.querySelector("[data-bom-parts-buy]")?.addEventListener("click", async (event) => {
        event.currentTarget.disabled = true;
        dialog.close?.();
        try { await ctx.rubberflow()?.checkMaterials?.({ woIds, sourcePi: orderId, auto: false }); } catch { /* หน้าต่างสั่งซื้อรายงานข้อผิดพลาดเอง */ }
      });
    };
    const table = ui.table([{ label: "เลือก", className: "center" }, "ของซื้อ", { label: "ต้องเบิก", className: "right", title: "ส่วนที่ยังต้องเบิก (แผน − เบิกแล้ว)" },
      { label: "เบิกครั้งนี้", className: "right", title: "แก้จำนวนได้ เบิกไม่ครบส่วนที่เหลือเบิกครั้งหน้า เบิกเกินได้ไม่เกินคงเหลือ" }, { label: "คงเหลือ", className: "right" }], rows);
    const body = `${note}<form novalidate id="bom-issue-parts-form" data-rf-form="issueOrderParts" data-rf-args="${attr(JSON.stringify({ orderId }))}" data-rf-success="เบิกจ่ายของซื้อ {result}แล้ว">${table}</form>`;
    return { html: ui.dialog("issueParts", `เบิกจ่ายของซื้อ · ${orderId}`, body, { wide: true, footer }), bind };
  };

  // คืนของเหลือของใบ PI (ST / ฝ่ายวางแผน): คืนบางรายการ รายการละจำนวนที่พิมพ์ (ไม่เกินที่คืนได้) งานยังเป็นเบิกจ่ายแล้ว · ต้องระบุเหตุผล เก็บในประวัติสต็อก
  dialogs.returnParts = (ctx, { orderId }) => {
    const { ui, rules, user } = ctx;
    const order = ctx.data.orders.find((entry) => entry.id === orderId);
    if (!order || !ctx.helpers.canIssueParts(user)) return null;
    const lines = rules.partReturnLines(ctx.data, orderId);
    if (!lines.length) return null;
    // บรรทัดที่ยังเบิกไม่ครบของใบที่ยังเปิด (partial) คืนของเหลือไม่ได้: ช่องอ่านอย่างเดียวพร้อมเหตุผล (แถวคงลำดับ itemCode[] / qty[])
    // ใบที่ปิดแล้ว บรรทัดที่เบิกไม่ครบไม่ใช่ partial จึงกรอกคืนได้ไม่เกินที่เบิกไปแล้ว (rules.partReturnLines)
    const rows = lines.map((line) => {
      const unit = uomText(ctx, line.uom);
      const control = line.partial
        ? `<input class="input rf-input" name="qty[]" type="number" readonly tabindex="-1" placeholder="—" aria-label="${attr(`${line.itemCode} ยังเบิกไม่ครบ คืนของเหลือได้เมื่อเบิกครบแล้ว`)}"><div class="small muted">ยังเบิกไม่ครบ</div>`
        : line.returnable > 0
        ? `<input class="input rf-input" name="qty[]" type="number" inputmode="decimal" step="any" min="0" max="${attr(line.returnable)}" placeholder="0" aria-label="${attr(`จำนวนที่คืน ${line.itemCode} (${unit}) ไม่เกิน ${rules.fmtQty(line.returnable)} เว้นว่างหรือ 0 = ไม่คืน`)}">`
        : `<input class="input rf-input" name="qty[]" type="number" readonly tabindex="-1" placeholder="—" aria-label="${attr(`${line.itemCode} คืนครบแล้ว`)}">`;
      return `<tr><td>${ui.mono(line.itemCode)}<input type="hidden" name="itemCode[]" value="${attr(line.itemCode)}"><div class="small muted">${esc(line.name)}</div></td><td class="right rf-mono">${esc(`${rules.fmtQty(line.issued)} ${unit}`)}</td><td class="right rf-mono">${esc(rules.fmtQty(line.returned))}</td><td class="right">${control}</td></tr>`;
    });
    const body = `<form novalidate id="bom-return-parts-form" data-rf-form="returnOrderParts" data-rf-args="${attr(JSON.stringify({ orderId }))}" data-rf-success="คืนของเหลือเข้าสต็อก {result}แล้ว">${ui.table(["ของซื้อ", { label: "เบิกจ่าย", className: "right" }, { label: "คืนแล้ว", className: "right" }, { label: "คืนครั้งนี้", className: "right" }], rows)}
      ${ui.field("เหตุผล", ui.input("reason", { required: true, placeholder: "เช่น ใช้ไม่หมด เหลือจากการผลิต", extra: 'maxlength="200"' }), { required: true })}</form>`;
    return { html: ui.dialog("returnParts", `คืนของเหลือเข้าสต็อก · ${orderId}`, body, { wide: true, footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="bom-return-parts-form">คืนเข้าสต็อก</button>` }) };
  };
  // ยกเลิกการเบิกจ่ายของซื้อทั้งใบ PI: ของที่เบิกจ่ายแล้วกลับเข้าสต็อกทั้งหมด ใบกลับไปรอเบิกจ่าย (เบิกจ่ายใหม่ ยกเลิก หรือเปิดใบกลับมาแก้ได้) · ต้องระบุเหตุผล
  dialogs.undoParts = (ctx, { orderId }) => {
    const { ui, rules, user } = ctx;
    const order = ctx.data.orders.find((entry) => entry.id === orderId);
    if (!order || !["released", "in_progress"].includes(order.status) || !ctx.helpers.canIssueParts(user)) return null;
    const lines = rules.partReturnLines(ctx.data, orderId);
    if (!lines.length) return null;
    // เฉพาะรายการที่ยังมีส่วนคืนเข้าสต็อก (ที่คืนเป็นของเหลือครบแล้วไม่ต้องแสดง)
    const rows = lines.filter((line) => line.returnable > 0).map((line) => `<tr><td>${ui.mono(line.itemCode)}<div class="small muted">${esc(line.name)}</div></td><td class="right rf-mono">${esc(`${rules.fmtQty(line.returnable)} ${uomText(ctx, line.uom)}`)}</td></tr>`);
    const body = `<form novalidate id="bom-undo-parts-form" data-rf-form="undoOrderParts" data-rf-args="${attr(JSON.stringify({ orderId }))}" data-rf-success="ยกเลิกการเบิกจ่ายของซื้อ ${attr(orderId)} แล้ว">
      ${ui.callout("warn", "ของซื้อที่เบิกจ่ายแล้วทั้งหมดกลับเข้าสต็อก และใบนี้กลับไปรอเบิกจ่าย (เบิกจ่ายใหม่ได้ ถ้าไม่มีงานแผนกอื่นเริ่มแล้วยังยกเลิกหรือเปิดใบกลับมาแก้ได้)")}
      ${rows.length ? ui.table(["ของซื้อ", { label: "คืนเข้าสต็อก", className: "right" }], rows) : ""}
      ${ui.field("เหตุผล", ui.input("reason", { required: true, placeholder: "เช่น เบิกจ่ายผิดใบ", extra: 'maxlength="200"' }), { required: true })}</form>`;
    return { html: ui.dialog("undoParts", `ยกเลิกการเบิกจ่ายของซื้อ · ${orderId}`, body, { wide: true, footer: `${ui.closeButton("ไม่ยกเลิก")}<button class="btn rf-btn" type="submit" form="bom-undo-parts-form">ยกเลิกการเบิกจ่าย</button>` }) };
  };

  // ยกเลิกใบ (ฝ่ายวางแผน): บอกให้ครบก่อนยืนยันว่าอะไรจะเกิดกับ WO เคมี ของซื้อ สินค้าสำเร็จรูป และอะไรที่ไม่ย้อน · เหตุผลจำเป็น (เก็บที่ใบ เห็นในประวัติ)
  // WO / ใบเบิกอ่านจาก RubberFlow ที่โหลดอยู่ (ยังไม่โหลด = บอกเลข WO อย่างเดียว) · ฐานข้อมูลตัดสินจริง (private.bom_save_orders ของ 20261128010000)
  const WO_STATUS_TEXT = Object.freeze({ planned: "ยังไม่ปล่อยผลิต", released: "ปล่อยผลิตแล้ว", in_progress: "กำลังผลิต", on_hold: "พักอยู่", completed: "ปิดแล้ว", cancelled: "ยกเลิกแล้ว" });
  const rfRequisitionsOf = (ctx) => {
    const store = rfStore(ctx);
    if (!store || !rfReady(ctx)) return null;
    try { return store.data().requisitions ?? null; } catch { return null; }
  };
  // WO ของ RubberFlow ที่ผูกกับงานของใบ + ใบเบิกเคมีของ WO เหล่านั้น (ใช้ทั้งกล่องยกเลิกใบและกล่องเปิดใบกลับมาแก้): stopped = WO ที่ยังไม่ปิดซึ่งจะถูกยกเลิกหรือหยุด · issuedReqs = ใบเบิกที่เบิกเคมีไปแล้วและยังผสมไม่ครบ (ต้องรับคืนส่วนที่ยังไม่ผสม · ของ WO ที่ปิดแล้ว = เฉพาะใบที่ยังรอรับคืนอยู่จริง: rules.requisitionReturnState) · mixedReqs = ผสมแล้ว (ใบที่ผสมไปบางชุดอยู่ทั้งสองกลุ่ม)
  const rfLinkedInfo = (ctx, order) => {
    const rfOrders = rfOrdersOf(ctx);
    const woOf = (job) => (Array.isArray(rfOrders) ? rfOrders.find((row) => row.id === job.externalRef.woId && row.sourceJobId === job.id) ?? null : null);
    const linked = ctx.data.jobs.filter((job) => job.orderId === order.id && job.externalRef?.woId).map((job) => ({ id: job.externalRef.woId, wo: woOf(job) })).filter((entry) => entry.wo?.status !== "cancelled");
    const stopped = linked.filter((entry) => !entry.wo || entry.wo.status !== "completed");
    const done = linked.filter((entry) => entry.wo?.status === "completed");
    const woText = (entry) => `${entry.id}${entry.wo ? ` (${WO_STATUS_TEXT[entry.wo.status] ?? entry.wo.status})` : ""}`;
    const woIds = new Set(linked.map((entry) => entry.id));
    const reqs = (rfRequisitionsOf(ctx) ?? []).filter((req) => woIds.has(req.orderId));
    const rfData = reqs.length ? rfStore(ctx)?.data?.() ?? {} : {};
    const closedWo = (req) => (rfData.orders ?? []).find((row) => row.id === req.orderId)?.status === "completed";
    const issuedReqs = reqs.filter((req) => ["issued", "weighing"].includes(req.status) && req.lines.some((line) => Number(line.actualKg) > 0)
      && (!closedWo(req) || root.MNP_RUBBERFLOW_RULES?.requisitionReturnState?.(rfData, req) === "pending"));
    const lots = rfData.lots ?? [];
    const mixedReqs = reqs.filter((req) => req.status === "consumed" || (root.MNP_RUBBERFLOW_RULES?.mixingLotsOf?.(req, lots) ?? []).length > 0);
    return { linked, stopped, done, woText, issuedReqs, mixedReqs };
  };
  // เคมีที่เบิกไปแล้วของ WO ที่จะถูกยกเลิก: ใบเดิมของคลัง ST = ST รับคืนเข้าล็อตเดิม · ใบเบิกคลัง RB (20261220010000) = แผนก RB คืนเข้าคลังเคมี RB ที่หน้าเบิกเคมี · "" = ไม่มี
  const chemBackText = (reqs) => {
    const ids = (store) => reqs.filter((req) => (req.store === "RB" ? "RB" : "ST") === store).map((req) => req.id).join(", ");
    return [ids("ST") ? `เคมีที่เบิกไปแล้ว (${ids("ST")}) คลังวัตถุดิบ (ST) จะได้งานรับคืนเข้าล็อตเดิม` : "", ids("RB") ? `เคมีที่เบิกไปแล้ว (${ids("RB")}) แผนก RB คืนเข้าคลังเคมี RB ล็อตเดิมที่หน้าเบิกเคมี` : ""].filter(Boolean).join(" · ");
  };
  // ข้อความต่อท้ายกล่องแก้/ลบสินค้าของใบที่ปล่อยผลิตแล้ว: WO ที่จะถูกยกเลิก (ถ้ามี) และเคมีที่เบิกไปแล้ว (ถ้ามี) · ไม่มี WO = ว่าง
  const reopenRfText = (ctx, order) => {
    if (!order || order.status === "draft") return "";
    const { stopped, woText, issuedReqs } = rfLinkedInfo(ctx, order);
    if (!stopped.length) return "";
    const chem = issuedReqs.length ? ` · ${chemBackText(issuedReqs)}` : "";
    return ` WO ใน RubberFlow ที่จะถูกยกเลิกหรือหยุด: ${stopped.map(woText).join(", ")}${chem}`;
  };
  dialogs.orderCancel = (ctx, { orderId }) => {
    const { ui, rules, data, user } = ctx;
    const order = data.orders.find((entry) => entry.id === orderId);
    if (!order || ["completed", "cancelled"].includes(order.status) || !(ctx.helpers.canPlanOrders(user) || (ctx.helpers.salesOnly(user) && order.status === "draft"))) return null;
    const fgLock = rules.fgStockLock(data, order);
    if (fgLock.blocked) return null;
    const jobs = data.jobs.filter((job) => job.orderId === order.id);
    const { linked, stopped, done, woText, issuedReqs, mixedReqs } = rfLinkedInfo(ctx, order);
    const parts = rules.partReturnLines(data, order.id).filter((line) => line.returnable > 0);
    const received = rules.fgPosition(data, order).products.filter((product) => product.own > 0);
    const made = jobs.some((job) => (Number(job.qtyDone) || 0) > 0);
    const poNote = openPoText(openPurchaseOrdersOf(ctx, order.id));
    const lines = [
      stopped.length ? `WO ใน RubberFlow ที่จะถูกยกเลิกหรือหยุด: ${stopped.map(woText).join(", ")}` : "",
      done.length ? `WO ที่ปิดแล้วคงเดิม: ${done.map(woText).join(", ")}` : "",
      issuedReqs.length ? chemBackText(issuedReqs) : "",
      parts.length ? `ของซื้อที่เบิกจ่ายไปแล้ว (${parts.map((line) => `${line.itemCode} × ${rules.fmtQty(line.returnable)}`).join(", ")}) คืนเข้าสต็อกที่หน้าจ่ายออกของคลังวัตถุดิบ (ST) หลังยกเลิก` : "",
      received.length ? `สินค้าสำเร็จรูปที่รับเข้าคลังแล้ว (${received.map((product) => `${product.fgCode} × ${rules.fmtQty(product.own)}`).join(", ")}) อยู่ในคลังต่อเป็นสต็อกสินค้าสำเร็จรูป ใบอื่นใช้ได้` : "",
      fgLock.took.length ? fgReturnText(ctx, fgLock).trim() : "",
      poNote,
    ].filter(Boolean);
    const kept = [made ? "ยอดที่แผนกรายงานแล้ว" : "", mixedReqs.length ? "ยางที่ผสมแล้ว" : "", linked.length ? "ล็อตที่ฉีด อบ และตกแต่งแล้ว" : ""].filter(Boolean);
    const body = `<form novalidate id="bom-order-cancel-form" data-rf-form="cancelOrder" data-rf-args="${attr(JSON.stringify({ orderId: order.id }))}" data-rf-success="ยกเลิกใบ {result} แล้ว">
      ${lines.length ? ui.callout("warn", `<ul class="bom-cancel-list">${lines.map((text) => `<li>${esc(text)}</li>`).join("")}</ul>`) : ""}
      ${jobs.length || kept.length ? `<p class="small muted">${esc(`${jobs.length ? "งานทุกแผนกของใบนี้หยุดและรายงานต่อไม่ได้" : ""}${kept.length ? `${jobs.length ? " · " : ""}${kept.join(", ")} ยังเก็บเป็นประวัติ ไม่ถูกลบ` : ""}`)}</p>` : ""}
      ${ui.field("เหตุผลที่ยกเลิก", ui.input("reason", { required: true, placeholder: "เช่น ลูกค้ายกเลิกคำสั่งซื้อ", extra: 'minlength="3" maxlength="200"' }), { required: true })}
    </form>`;
    return { html: ui.dialog("orderCancel", `ยกเลิกใบสั่งผลิต ${order.id}`, body, { wide: true, footer: `${ui.closeButton("ไม่ยกเลิก")}<button class="btn rf-btn" type="submit" form="bom-order-cancel-form">ยกเลิกใบ</button>` }) };
  };

  // ---------- งานของแผนก ----------
  const DEPT_MODULE_JOBS = Object.freeze(["GR", "PT", "BG", "PK"]);
  const moduleHref = (dept) => {
    const employee = typeof state === "undefined" ? undefined : state?.employee;
    return employee === undefined || !root.MNP_FACTORY?.deptLink ? root.MNP_BOM_STORE?.deptRoute?.(dept) ?? null : root.MNP_FACTORY.deptLink(employee, dept);
  };
  pages.jobs = (ctx) => {
    const { data, ui, rules, user, params } = ctx;
    const dept = [...rules.DEPTS, "ALL"].includes(params.get("dept")) ? params.get("dept") : (ctx.helpers.canPlan(user) ? "ALL" : myDept(ctx));
    const show = ["open", "done", "all"].includes(params.get("st")) ? params.get("st") : "open";
    // ค้างอยู่ / ตัวเลขบนแท็บ = งานที่ยังต้องทำ (helpers.isOpenJob): บรรทัดของซื้อของใบที่ปิดแล้วอยู่ในแท็บทั้งหมดเท่านั้น
    const open = (job) => ctx.helpers.isOpenJob(data, job);
    const jobs = data.jobs.filter((job) => (dept === "ALL" || job.dept === dept) && (show === "all" || (show === "done" ? job.status === "done" : open(job))) && includes(`${job.id} ${job.orderId} ${job.itemCode} ${job.name}`, ctx.q)).sort((a, b) => !open(a) - !open(b) || a.dueAt - b.dueAt);
    const tabs = ui.tabs([...rules.DEPTS, "ALL"].map((code) => ({ id: code, label: code === "ALL" ? "ทุกแผนก" : `${code} (${data.jobs.filter((job) => job.dept === code && open(job)).length})` })), dept, (id) => ctx.url("jobs", { dept: id, st: show }));
    const filters = `<nav class="rf-tabs bom-subtabs">${[["open", "ค้างอยู่"], ["done", "เสร็จแล้ว"], ["all", "ทั้งหมด"]].map(([id, label]) => `<a class="rf-tab${id === show ? " is-active" : ""}" href="${attr(ctx.url("jobs", { dept, st: id }))}">${esc(label)}</a>`).join("")}</nav>`;
    const rows = jobs.map((job) => {
      const order = data.orders.find((entry) => entry.id === job.orderId);
      const item = itemOf(ctx, job.itemCode);
      const part = ctx.helpers.isPartJob(job);
      const canWork = ctx.helpers.canWorkJob(user, job) && ["released", "in_progress"].includes(order?.status) && !part;
      const buttons = [];
      // PT / BG / PK (โรงงานขั้น 7): งานทำที่โมดูลของแผนกเท่านั้น (บันทึกผลรายวัน ส่งต่อ พักงาน ปิดงาน) ตารางนี้อ่านอย่างเดียวพร้อมลิงก์ไปโมดูล
      const ownModule = DEPT_MODULE_JOBS.includes(job.dept);
      if (ownModule) {
        const href = moduleHref(job.dept);
        buttons.push(href ? ui.link(`ทำงานที่โมดูล ${job.dept}`, href, "btn rf-btn secondary small") : `<span class="small muted">ทำงานที่โมดูล ${esc(job.dept)}</span>`);
      }
      // ใบที่ปิดแล้วเบิกจ่ายไม่ได้ (บรรทัดที่เบิกไม่ครบคืนของเหลือได้ที่หน้าใบ) จึงไม่ชี้ไปเบิก
      if (part && job.status !== "done" && ["released", "in_progress"].includes(order?.status) && ctx.helpers.canIssueParts(user) && typeof state !== "undefined" && root.MNP_ST_PAGES?.access?.(state.employee) === "full") buttons.push(ui.link("เบิกจ่ายที่คลังวัตถุดิบ (ST)", root.MNP_FACTORY.routeUrl("st", { tab: "issue", order: job.orderId }), "btn rf-btn secondary small"));
      // งานที่พักอยู่รายงานผลไม่ได้ ต้องกด "ทำต่อ" / "คืนคิว" (ปุ่มถัดไป) ก่อน
      // งาน GR ที่ตั้งขั้นตอนแล้ว: ยอดมาจาก "บันทึกผลรายวัน" ของโมดูล GR (#/gr) ไม่มีปุ่มรายงานผล
      if (!ownModule && canWork && job.status !== "done" && job.status !== "hold" && !(job.dept === "GR" && ctx.helpers.isGrPlanned?.(data, job))) buttons.push(ctx.helpers.isLinkedJob?.(job) ? LINKED_NOTE : ui.openButton("รายงานผล", "jobReport", { jobId: job.id }, { className: "small" }));
      if (!ownModule && canWork && job.status !== "done") buttons.push(holdButton(ctx, job));
      // งานที่จะไม่มีใครรายงานแล้ว: ฝ่ายวางแผนปิดงานพร้อมเหตุผล (ไม่เพิ่มยอด) ใบจึงปิดได้ · ไม่มีกับงานของซื้อ (ST เบิกจ่ายที่ใบ)
      if (!ownModule && canWork && job.status !== "done" && ctx.helpers.canPlan(user)) buttons.push(ui.openButton("ปิดงานนี้", "jobClose", { jobId: job.id }, { className: "secondary small" }));
      if (job.status !== "done" && ctx.helpers.canLinkRubberflow(user, job) && ["released", "in_progress"].includes(order?.status) && !job.externalRef) buttons.push(ui.openButton("สร้าง WO ใน RubberFlow", "jobRubberflow", { jobId: job.id }, { className: "secondary small" }));
      return `<tr${late(ctx, job) ? ' class="is-late"' : ""}><td>${ui.mono(job.id)}<div class="small muted">${ui.link(job.orderId, ctx.url("orders", { sel: job.orderId, tab: "jobs" }))} · ${esc(order?.customer ?? "")}</div></td>${dept === "ALL" ? `<td>${deptBadge(ctx, job.dept)}</td>` : ""}<td>${ui.link(job.itemCode, ctx.url("items", { sel: job.itemCode }), "rf-mono")}<div class="small muted">${esc(job.name)}${item?.rubber?.compound ? ` · สูตร ${esc(item.rubber.compound)}` : ""}</div></td><td class="right rf-mono">${esc(`${rules.fmtQty(job.qtyPlanned)} ${uomText(ctx, job.uom)}`)}${job.qtyRequired && job.qtyRequired !== job.qtyPlanned ? `<div class="small muted" title="ยอดที่ใบต้องการหลังหักคงคลังของชั้นบนแล้ว ก่อนหักคงคลังของชิ้นนี้ · งานเส้นยางปัดแผนขึ้นเป็นเส้นเต็ม">${esc(`ต้องการ ${rules.fmtQty(job.qtyRequired)}${job.stockCounted !== null && job.stockCounted !== undefined ? ` · คลัง ${rules.fmtQty(job.stockCounted)}` : ""}`)}</div>` : ""}</td><td class="rf-progress-cell">${jobProgress(ctx, job)}</td><td class="nowrap">${esc(rules.fmtDate(job.dueAt))}${late(ctx, job) ? `<div class="small">${ui.badge("bad", "เลยกำหนด")}</div>` : ""}</td><td>${jobStatus(ctx, job)}${jobClosedLine(ctx, job)}${job.externalRef ? `<div class="small">${woRef(ctx, job.externalRef.woId, `WO ${job.externalRef.woId}`)}${job.externalRef.kg ? `<span class="muted"> · ${esc(rules.fmtQty(job.externalRef.kg, 2))} kg</span>` : ""}</div>` : ""}</td><td class="nowrap">${buttons.join(" ")}</td></tr>`;
    });
    const headCells = ["งาน / ใบ PI", ...(dept === "ALL" ? ["แผนก"] : []), "ชิ้นงาน", { label: "แผน", className: "right" }, "ความคืบหน้า", "กำหนด", "สถานะ", ""];
    const html = `${head(ctx, "งานของแผนก", "งานเกิดจากการปล่อยใบสั่งผลิต: หนึ่งงานต่อ แผนก × ชิ้นงาน รวมทุกสินค้าในใบ · งาน RB ส่งต่อเป็นใบสั่งผลิต (WO) ใน RubberFlow ได้")}${tabs}${filters}
      ${ui.card(`${searchForm(ctx, "ค้นหาเลขงาน เลข PI หรือรหัสชิ้นงาน…")}${ui.table(headCells, rows, { emptyText: ctx.q ? "ไม่พบงาน" : show === "open" ? "ไม่มีงานค้าง" : "ยังไม่มีงาน" })}`)}`;
    return { html, bind: (rootNode) => bindRfScopes(ctx, rootNode) };
  };
  // dialog รายงานผล: ชิ้นส่วนกลางของโมดูลโรงงาน (modules/factory-kit.js)
  dialogs.jobReport = (ctx, args) => root.MNP_FACTORY.jobReportDialog(ctx, args);
  // งานที่ผูก WO: ปิดงานแล้ว WO เป็นอย่างไร (โหมดฐานข้อมูล · private.bom_save_jobs ของ 20261129010000 เรียก bom_cancel_rf_job)
  // planned / released = ยกเลิก · in_progress / on_hold = หยุด (ยอดและล็อตคงอยู่) · completed / cancelled = ไม่เปลี่ยน · WO ยังโหลดไม่เสร็จ = บอกทั้งสองทาง
  // โหมดสาธิตในเครื่องไม่แตะ RubberFlow WO จึงยังเปิดอยู่
  function jobCloseWoText(ctx, job) {
    const woId = job.externalRef.woId;
    const after = "ผลผลิตที่ผ่านตรวจหลังปิดงานไม่ถูกนับเข้างานนี้";
    if (!ctx.store?.isRemote?.()) return `งานนี้ผูกกับใบสั่งผลิต ${woId} ของ RubberFlow ซึ่งจะยังเปิดอยู่ ${after}`;
    const orders = rfOrdersOf(ctx);
    if (!orders) return `ใบสั่งผลิต ${woId} ของ RubberFlow จะถูกยกเลิกด้วยถ้ายังไม่เริ่มผลิต หรือถูกหยุดถ้ากำลังผลิตหรือพักอยู่ (ยอดผลิตและล็อตคงอยู่)`;
    const wo = orders.find((row) => row.id === woId && row.sourceJobId === job.id);
    if (!wo || ["completed", "cancelled"].includes(wo.status)) return `ใบสั่งผลิต ${woId} ของ RubberFlow ${!wo ? "ไม่ได้ชี้กลับมาที่งานนี้" : wo.status === "completed" ? "เสร็จแล้ว" : "ถูกยกเลิกแล้ว"} จึงไม่เปลี่ยน`;
    if (["planned", "released"].includes(wo.status)) return `ใบสั่งผลิต ${woId} ของ RubberFlow ยังไม่เริ่มผลิต จะถูกยกเลิกด้วย`;
    return `ใบสั่งผลิต ${woId} ของ RubberFlow ${wo.status === "on_hold" ? "พักอยู่" : "กำลังผลิตอยู่"} จะถูกหยุด (ยกเลิก) ยอดผลิตและล็อตที่ทำแล้วคงอยู่ ${after}`;
  }
  // ปิดงานที่จะไม่มีใครรายงานแล้ว (ฝ่ายวางแผน ผู้จัดการ ผู้ดูแลระบบ): งานเป็นเสร็จโดยไม่เพิ่มยอด เหตุผลเก็บที่รายงานของงานและบันทึกการใช้งาน
  // ไม่มีกับงานของซื้อ (ST เบิกจ่ายที่ใบ) · ใบต้องอยู่ระหว่างผลิต · ส่งทันทีเมื่อกดปิดงาน (ฟอร์มใน dialog ตามแบบเดียวกับรายงานผล)
  dialogs.jobClose = (ctx, { jobId }) => {
    const { ui, rules, data } = ctx;
    const job = data.jobs.find((entry) => entry.id === jobId);
    if (!job || job.status === "done" || ctx.helpers.isPartJob(job) || !ctx.helpers.canPlan(ctx.user)) return null;
    if (!["released", "in_progress"].includes(data.orders.find((entry) => entry.id === job.orderId)?.status)) return null;
    const body = `<form novalidate id="bom-job-close-form" data-rf-form="setJobStatus" data-rf-args="${attr(JSON.stringify({ jobId, status: "done" }))}" data-rf-success="ปิดงาน {result} แล้ว">
      <p class="muted small">${esc(`${job.itemCode} · ${job.name} · ใบ ${job.orderId} · ทำแล้ว ${rules.fmtQty(job.qtyDone)} จาก ${rules.fmtQty(job.qtyPlanned)} ${uomText(ctx, job.uom)}`)}</p>
      ${ui.callout("warn", "งานจะเป็นเสร็จโดยไม่เพิ่มยอด แผนกรายงานผลงานนี้ต่อไม่ได้ ใช้กับงานที่จะไม่ทำต่อแล้ว เพื่อให้คลังสินค้า (WH) ปิดใบได้")}
      ${job.externalRef?.woId ? ui.callout("warn", esc(jobCloseWoText(ctx, job))) : ""}
      ${ui.field("เหตุผล", ui.input("reason", { required: true, placeholder: "เช่น ใช้ชิ้นงานค้างไลน์แทน ไม่ผลิตเพิ่ม", extra: 'minlength="3" maxlength="200"' }), { required: true })}
    </form>`;
    return { html: ui.dialog("jobClose", `ปิดงาน ${job.id}`, body, { footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="bom-job-close-form">ปิดงาน</button>` }) };
  };
  // พักงานพร้อมเหตุผล (แผนกของงาน ฝ่ายวางแผน ผู้จัดการ): เหตุผลเก็บเป็นรายการของงาน (เห็นในประวัติของงานและใต้สถานะ) · ส่งทันทีเมื่อกดพักงาน
  dialogs.jobHold = (ctx, { jobId }) => {
    const { ui, rules, data } = ctx;
    const job = data.jobs.find((entry) => entry.id === jobId);
    if (!job || job.status === "done" || job.status === "hold" || ctx.helpers.isPartJob(job) || !ctx.helpers.canWorkJob(ctx.user, job)) return null;
    if (!["released", "in_progress"].includes(data.orders.find((entry) => entry.id === job.orderId)?.status)) return null;
    const body = `<form novalidate id="bom-job-hold-form" data-rf-form="setJobStatus" data-rf-args="${attr(JSON.stringify({ jobId, status: "hold" }))}" data-rf-success="พักงาน {result} แล้ว">
      <p class="muted small">${esc(`${job.itemCode} · ${job.name} · ใบ ${job.orderId} · ทำแล้ว ${rules.fmtQty(job.qtyDone)} จาก ${rules.fmtQty(job.qtyPlanned)} ${uomText(ctx, job.uom)}`)}</p>
      ${ui.field("เหตุผลที่พัก", ui.input("reason", { required: true, placeholder: "เช่น รอแม่พิมพ์ เครื่องเสีย รอวัตถุดิบ", extra: 'minlength="3" maxlength="200"' }), { required: true })}
    </form>`;
    return { html: ui.dialog("jobHold", `พักงาน ${job.id}`, body, { footer: `${ui.closeButton("ไม่พัก")}<button class="btn rf-btn" type="submit" form="bom-job-hold-form">พักงาน</button>` }) };
  };
  dialogs.jobRubberflow = (ctx, { jobId }) => {
    const { ui, rules, data } = ctx;
    const job = data.jobs.find((entry) => entry.id === jobId);
    if (!job) return null;
    const item = itemOf(ctx, job.itemCode);
    const order = data.orders.find((entry) => entry.id === job.orderId);
    const compound = data.compounds.find((entry) => entry.code === item?.rubber?.compound);
    const rf = ctx.rubberflow();
    const recipe = compound?.recipeId ? rfRecipes(ctx).find((row) => row.id === compound.recipeId) : null;
    // มีบรรทัดสูตรยางใน BOM ของเส้นยาง = ใช้กิโลกรัมและ % เผื่อเสียจากบรรทัดนั้น ไม่เช่นนั้นเผื่อ 5% จาก กก./เส้น
    const rodBom = item ? approvedBomOf(ctx, item.code) : null;
    const kgFromBom = ["kg", "g"].includes(rodBom?.lines?.[0]?.uom) && Number(rodBom.lines[0].qty) > 0;
    const kg = ctx.helpers.rbJobKg(job, item, { scrapPct: 5, bom: rodBom });
    // โหมดฐานข้อมูล: ใบสั่งผลิตใช้หน่วยของงาน (เส้น/ชิ้น) พร้อมกิโลกรัมคอมปาวด์ และฐานข้อมูลผูกงานให้เอง · โหมดในเครื่อง: เป้าหมายเป็นหน่วยของสูตร แล้วผูกงานในอีกคำสั่ง
    const remoteFlow = rfRemote(ctx);
    const jobQty = Math.max(0, Number(job.qtyPlanned) - Number(job.qtyDone || 0));
    const targetQty = remoteFlow ? jobQty : recipe ? Math.max(1, Math.ceil(kg * Number(recipe.yieldPerKg || 1))) : 0;
    const problems = [];
    if (!ctx.helpers.canLinkRubberflow(ctx.user, job)) problems.push("เปิด WO ได้โดยฝ่ายวางแผนหรือผู้จัดการ (แผนก RB เริ่มงานของ WO ที่ปล่อยผลิตแล้ว)");
    if (job.externalRef?.woId) problems.push(`งานนี้สร้าง WO ${job.externalRef.woId} ไว้แล้ว`);
    if (!["released", "in_progress"].includes(order?.status)) problems.push("ใบสั่งผลิตไม่อยู่ในสถานะผลิต");
    if (!rf) problems.push("RubberFlow ยังไม่โหลดในเบราว์เซอร์นี้");
    else if (remoteFlow && !rfReady(ctx)) problems.push("กำลังโหลดข้อมูล RubberFlow รอสักครู่แล้วเปิดหน้าต่างนี้ใหม่");
    if (remoteFlow && !jobQty) problems.push("งานนี้ไม่มียอดค้างให้ผลิต");
    if (!item?.rubber?.compound) problems.push("เส้นยางนี้ไม่มีรหัสสูตรยาง");
    else if (!compound?.recipeId) problems.push(`สูตรยาง ${item.rubber.compound} ยังไม่ผูกกับสูตร PHR ของ RubberFlow (เมนู “สูตรยาง ↔ RubberFlow”)`);
    else if (!recipe && !(rf && remoteFlow && !rfReady(ctx))) problems.push(`ไม่พบสูตร ${compound.recipeId} ใน RubberFlow ของเบราว์เซอร์นี้ (เปิด RubberFlow หรือรีเซ็ตข้อมูลสาธิตของ RubberFlow)`);
    else if (recipe && recipe.status !== "approved") problems.push(`สูตร ${recipe.id} ยังไม่ได้รับอนุมัติใน RubberFlow`);
    if (!kg) problems.push("คำนวณกิโลกรัมไม่ได้: เส้นยางไม่มี กก./เส้น หรือน้ำหนักต่อชิ้น");
    const body = `${ui.kv([
      ["งาน", esc(`${job.id} · ${job.orderId} · ${order?.customer ?? ""}`)], ["เส้นยาง", esc(`${job.itemCode} · ${item?.name ?? ""}`)],
      ["ต้องผลิตอีก", esc(`${rules.fmtQty(Math.max(0, job.qtyPlanned - job.qtyDone))} ${uomText(ctx, job.uom)}`)],
      ["สูตรยาง → สูตร PHR", esc(`${item?.rubber?.compound ?? "-"} → ${compound?.recipeId ?? "ยังไม่ผูก"}${recipe ? ` (${recipe.productCode ? `${recipe.productCode}, ` : ""}${recipe.batchKg} kg/batch)` : ""}`)],
      [kgFromBom ? "คอมปาวด์ที่ต้องใช้ (ตามบรรทัดสูตรยางใน BOM)" : "คอมปาวด์ที่ต้องใช้ (เผื่อ 5%)", esc(`${rules.fmtQty(kg, 2)} kg${recipe ? ` ≈ ${Math.ceil(kg / Number(recipe.batchKg || 1))} batch` : ""}`)],
      recipe ? ["จำนวนเป้าหมายใน WO", esc(remoteFlow ? `${rules.fmtQty(targetQty)} ${uomText(ctx, job.uom)} (นับในหน่วยของงาน)` : `${rules.fmtQty(targetQty)} ${recipe.uom} (RubberFlow นับผลผลิตในหน่วยของสูตร)`)] : null,
      ["กำหนดส่ง", esc(rules.fmtDate(job.dueAt))],
    ])}${problems.length ? ui.callout("warn", problems.map((text) => `<div>${esc(text)}</div>`).join("")) : noteLine("การนับยอดของ WO", esc(remoteFlow ? "สร้างแล้วฐานข้อมูลผูกเลข WO กับงานนี้ให้ และใบสั่งผลิตใน RubberFlow ระบุเลข PI เป็น PO ลูกค้า · ทุกครั้งที่ล็อตตกแต่งของ WO นั้นผ่าน QC ยางเส้นยาวของล็อตส่งเข้าคลังยางเส้นยาว (SR) และเมื่อ SR รับเข้าคลังและผ่านตรวจขนาด (หรือ QA ให้ใช้) ยอดจึงถูกบวกเข้างานนี้เป็นรายงานผลทีละล็อต การรับมอบ WIP ระหว่างสถานีไม่นับ · ถ้ายกเลิก WO ก่อนผลิต การผูกกับงานนี้ถูกล้างและสร้าง WO ใหม่ได้" : "สร้างแล้วเลข WO จะถูกบันทึกที่งานนี้ และใบสั่งผลิตใน RubberFlow ระบุเลข PI เป็น PO ลูกค้า"))}`;
    const bind = (dialog) => {
      dialog.querySelector("[data-bom-rf-create]")?.addEventListener("click", async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        // โหมดฐานข้อมูล: ตามทันข้อมูล RubberFlow ก่อนออกเลข WO (เลขออกจากข้อมูลที่เครื่องนี้มี ถ้าเครื่องอื่นเปิดใบไปแล้วเลขจะซ้ำ → RF_STALE) · ผิดพลาด = ไปต่อ ฐานข้อมูลตรวจเลขซ้ำอีกชั้น
        if (remoteFlow) { try { await rf.store.catchUp?.(); } catch { /* ไปต่อด้วยข้อมูลที่มี */ } }
        const result = rf.store.run("createOrder", {
          recipeId: recipe.id, customer: order?.customer ?? job.orderId, customerPo: job.orderId, targetQty, color: item.rubber?.color || "ดำ",
          startDate: new Date(ctx.now).setHours(0, 0, 0, 0), dueDate: Math.max(job.dueAt, new Date(ctx.now).setHours(0, 0, 0, 0)), priority: late(ctx, job) ? "urgent" : "normal",
          note: `จาก BOM งาน ${job.id} · PI ${job.orderId} · ${job.itemCode} ${rules.fmtQty(job.qtyPlanned - job.qtyDone)} ${uomText(ctx, job.uom)} ≈ ${rules.fmtQty(kg, 2)} kg`,
          // โหมดฐานข้อมูล: ฐานข้อมูลตรวจงานและผูก WO กับงานในคำสั่งเดียวกัน (ไม่มี linkJobToRubberFlow แยก) · โหมดในเครื่องไม่ส่ง
          ...(remoteFlow ? { sourceJobId: job.id, uom: job.uom, targetKg: kg, kgPerUnit: jobQty ? kg / jobQty : 0 } : {}),
        });
        if (!result.ok) { showToast(friendlyError(result.error), "error"); button.disabled = false; return; }
        if (remoteFlow) {
          // รอฐานข้อมูลตอบ (WO บันทึกพร้อมผูกงาน) แล้วปิดหน้าต่างก่อนตามทัน BOM (store ไม่รวมข้อมูลใหม่ขณะ dialog เปิดอยู่) เพื่อให้งานแสดงเลข WO
          Promise.resolve(result.saving).then(async (outcome) => {
            if (!outcome?.ok) { showToast(friendlyError(outcome?.error), "error"); button.disabled = false; return; }
            showToast(`สร้าง WO ${result.result} ใน RubberFlow แล้ว`);
            dialog.close?.();
            await ctx.store.catchUp?.();
            renderRoute();
          });
          return;
        }
        if (ctx.runAction("linkJobToRubberFlow", { jobId: job.id, woId: result.result, kg }, `สร้าง WO ${result.result} ใน RubberFlow แล้ว`)) { dialog.close?.(); renderRoute(); return; }
        showToast(`สร้าง WO ${result.result} ใน RubberFlow แล้ว แต่บันทึกเลขที่งานไม่ได้ อย่ากดสร้างซ้ำ`, "error");
        dialog.close?.();
        renderRoute();
      });
    };
    return { html: ui.dialog("jobRubberflow", `สร้างใบสั่งผลิตใน RubberFlow จาก ${job.id}`, body, { footer: `${ui.closeButton("ปิด")}${problems.length ? "" : '<button class="btn rf-btn" type="button" data-bom-rf-create>สร้าง WO</button>'}` }), bind };
  };

  // ---------- บันทึกการใช้งาน ----------
  // โหมดฐานข้อมูล: อ่านจาก app_bom_audit (store.loadAudit ดึงเมื่อเปิดหน้าและหลังมีการบันทึก แล้ววาดหน้าใหม่ผ่าน event audit) · โหมดในเครื่อง: data.audit
  // โหมดฐานข้อมูล: การกระทำและจำนวนเป็นสิ่งที่เซิร์ฟเวอร์บันทึกเอง (บรรทัดหลัก) · ข้อความที่ผู้บันทึกเขียนเอง (entries) แสดงเป็นหมายเหตุรองใต้รายละเอียด ไม่ใช่ข้อมูลที่ระบบตรวจ
  const AUDIT_ACTION_LABEL = Object.freeze({
    saveItem: "บันทึกชิ้นงาน", saveBom: "บันทึก BOM", saveBomTree: "บันทึก BOM (ทั้งต้นไม้)", linkCompound: "ผูกสูตรยาง", importFlat: "นำเข้าจาก Excel",
    saveColor: "บันทึกสี", saveColorSet: "บันทึกชุดสี", removeColorSet: "ลบชุดสี", learnColorSet: "เรียนรู้ชุดสี", savePackage: "บันทึกแพ็กเกจ", removePackage: "ลบแพ็กเกจ",
    createVariant: "สร้างรุ่นสินค้า", saveRouting: "บันทึกขั้นตอนผลิตของชิ้นงาน", saveProcess: "บันทึกขั้นตอนผลิตมาตรฐาน", setItemCost: "ตั้งต้นทุน", setItemImage: "ตั้งรูปชิ้นงาน",
    createOrder: "เปิดใบสั่งผลิต", addOrderItem: "เพิ่มสินค้าในใบ", removeOrderItem: "ลบสินค้าจากใบ", updateOrderItem: "แก้สินค้าในใบ", explodeOrder: "คำนวณวัตถุดิบ",
    releaseOrder: "ปล่อยผลิต", setStockCount: "นับคงคลัง", setStockCounts: "นับคงคลัง", cancelOrder: "ยกเลิกใบสั่งผลิต", completeOrder: "ปิดใบสั่งผลิต (เดิม)", receiveFg: "รับสินค้าเข้าคลัง", deliverFg: "ส่งมอบสินค้าให้ลูกค้า", closeOrderShort: "ปิดใบสั่งผลิต (รับไม่ครบ)", closeOrder: "ปิดใบสั่งผลิต (รับครบ)", reverseFg: "ย้อนรับเข้าคลัง / ย้อนส่งมอบสินค้าสำเร็จรูป",
    reportJob: "รายงานผลงาน", setJobStatus: "เปลี่ยนสถานะงาน / ปิดงาน", linkJobToRubberFlow: "ผูก WO ของ RubberFlow", saveCustomer: "บันทึกลูกค้า", updateOrderHeader: "แก้หัวใบสั่งผลิต", sendOrderToPlanning: "ฝ่ายขายส่งใบให้ฝ่ายวางแผน", decideOrderRequest: "ฝ่ายวางแผนตัดสินการแจ้งของฝ่ายขาย",
    countPartStock: "นับสต็อกของซื้อ", issueOrderParts: "เบิกจ่ายของซื้อ", undoOrderParts: "ยกเลิกการเบิกจ่ายของซื้อ", returnOrderParts: "คืนของเหลือของซื้อ",
    receiveRods: "รับยางเส้นยาวเข้าคลัง (SR)", decideRods: "ตัดสินล็อตยางเส้นยาวที่กัก (QA)", issueRods: "จ่ายยางเส้นยาวให้ GR", reverseRodIssue: "ย้อนการจ่ายยางเส้นยาว", adjustRods: "ปรับยอดยางเส้นยาวในคลัง",
    receiveRodsOpening: "รับยางเส้นยาวนอกใบสั่ง (SR)", setRodLocation: "ย้ายตำแหน่งยางเส้นยาว (SR)",
    saveGrConfig: "ตั้งค่าขั้นตอนและเป้า (GR)", setGrJobSteps: "ตั้งขั้นตอนของงาน (GR)", addGrRecord: "บันทึกผลรายวัน (GR)", editGrRecord: "แก้ไขผลรายวัน (GR)", voidGrRecord: "ยกเลิกผลรายวัน (GR)",
    requestRods: "ขอเบิกยางเส้นยาวจาก SR (GR)", cancelRodRequest: "ยกเลิกคำขอเบิกยางเส้นยาว (GR)", sendGrToPk: "ส่งงานให้ PK (GR)", receiveGrAtPk: "รับงานจาก GR (PK)", cancelGrHandover: "ยกเลิกการส่งงาน / ย้อนการรับงานจาก GR", assignGrWork: "มอบหมายงาน", cancelGrAssignment: "ยกเลิกการมอบหมายงาน", startGrWork: "เริ่มงาน", pauseGrWork: "พักงาน", submitGrWork: "ส่งงาน", closeGrAssignment: "ยืนยันปิดงาน", startGrOt: "ทำ OT", confirmGrOt: "ยืนยัน OT",
    "rubberflow:recordFinishing": "ยางเส้นยาวจากล็อตตกแต่งเข้าคิวรับของคลังยางเส้นยาว (RubberFlow)", "rubberflow:addQcRecord": "ยางเส้นยาวจากล็อตตกแต่งที่ QA ปล่อยเข้าคิวรับของคลังยางเส้นยาว (RubberFlow)",
    "rubberflow:receiveBoxes": "WH รับกล่องจากล็อตตกแต่งเข้าคลัง นับยอดเข้างาน RB ของใบ (RubberFlow)", "rubberflow:reverseBoxReceipt": "ย้อนการรับกล่องเข้าคลังสินค้าสำเร็จรูป (WH) ถอนยอดที่นับเข้างาน RB (RubberFlow)", "rubberflow:shipBoxes": "ส่งมอบกล่องสินค้าให้ลูกค้า (RubberFlow)", "rubberflow:reverseBoxShip": "ย้อนการส่งมอบกล่องสินค้า (RubberFlow)",
    "rubberflow:createPurchaseOrder": "สั่งซื้อ (ใบสั่งซื้อใน RubberFlow)", "rubberflow:receivePurchaseLine": "รับของซื้อเข้าคลัง (ใบสั่งซื้อใน RubberFlow)",
    // หัวหน้า RB แก้ไข / ยกเลิกล็อตตกแต่งที่ยางเส้นยาวยังรอคลังยางเส้นยาว (SR) รับ (RubberFlow batch 1)
    "rubberflow:correctLot": "หัวหน้า RB แก้ยอดล็อตตกแต่ง ยางเส้นยาวที่รอคลังยางเส้นยาวรับปรับตาม (RubberFlow)", "rubberflow:cancelLot": "หัวหน้า RB ยกเลิกล็อตตกแต่ง ยางเส้นยาวที่รอคลังยางเส้นยาวรับถูกยกเลิก (RubberFlow)",
  });
  const AUDIT_SECTION_LABEL = Object.freeze({
    items: "ชิ้นงาน", compounds: "สูตรยาง", colors: "สี", colorSets: "ชุดสี", packages: "แพ็กเกจ", boms: "BOM", processes: "ขั้นตอนผลิต", routings: "ขั้นตอนผลิตของชิ้นงาน",
    customers: "ลูกค้า", orders: "ใบสั่งผลิต", jobs: "งาน", stock: "สต็อกของซื้อ", partReturns: "คืนของซื้อ", fgMoves: "รับ/ส่งมอบสินค้าสำเร็จรูป",
    rodLots: "ล็อตยางเส้นยาว", rodMoves: "ประวัติยางเส้นยาว",
    orderRequests: "แจ้งฝ่ายวางแผนของฝ่ายขาย", grConfig: "ตั้งค่าขั้นตอนแผนก", grPlans: "ขั้นตอนของงาน", grRecords: "ผลรายวัน", rodRequests: "คำขอเบิกยางเส้นยาว", grHandovers: "ส่งงานระหว่างแผนก (GR PT BG → PK · PK → WH)", grAssignments: "มอบหมายงาน GR",
  });
  // "jobs +3 -1, orders +1" (เซิร์ฟเวอร์เขียน) → "งาน +3 -1, ใบสั่งผลิต +1"
  const auditCounts = (detail) => String(detail ?? "").split(", ").map((part) => part.replace(/^[A-Za-z]+/, (key) => AUDIT_SECTION_LABEL[key] ?? key)).join(", ");
  // โหมดฐานข้อมูล: action เป็นคีย์เดิม (setStockCount / setStockCounts ที่ allowlist ของ SQL รู้จัก) จึงแยกยอดที่ใช้จากสต็อกสินค้าสำเร็จรูปด้วยข้อความที่ผู้บันทึกส่งมา · ทุกข้อความต้องเป็นข้อความนี้ (ชุดที่ปนกับการนับชิ้นอื่นยังเป็น "นับคงคลัง")
  const DECISION_AUDIT_LABELS = Object.freeze(["ฝ่ายวางแผนยืนยันยกเลิกตามคำขอ", "ฝ่ายวางแผนไม่ยกเลิก", "ฝ่ายวางแผนแก้ใบตามคำขอแล้ว", "ฝ่ายวางแผนไม่แก้ตามคำขอ"]);
  const auditActionText = (rules, entry, remote) => {
    if (!remote) return entry.action;
    const notes = entry.entries ?? [];
    if (["setStockCount", "setStockCounts"].includes(entry.action) && notes.length && notes.every((note) => note.action === rules.FG_STOCK_AUDIT_TEXT)) return rules.FG_STOCK_AUDIT_TEXT;
    if (["setStockCount", "setStockCounts"].includes(entry.action) && notes.length && notes.every((note) => note.action === rules.ROD_STOCK_AUDIT_TEXT || note.action === rules.ROD_STOCK_AUDIT_TEXT_LEGACY)) return rules.ROD_STOCK_AUDIT_TEXT;
    // การตัดสินคำขอของฝ่ายขายมีสี่ผล: ชื่อผลอยู่ในบรรทัดที่เซิร์ฟเวอร์บันทึกคู่กัน (ยืนยันยกเลิก / ไม่ยกเลิก / แก้แล้ว / ไม่แก้)
    if (entry.action === "decideOrderRequest") { const decided = notes.map((note) => note.action).find((label) => DECISION_AUDIT_LABELS.includes(label)); if (decided) return decided; }
    return AUDIT_ACTION_LABEL[entry.action] ?? entry.action;
  };
  pages.audit = (ctx) => {
    const { data, ui, rules, store } = ctx;
    store.loadAudit();
    const view = store.audit();
    const remote = store.isRemote();
    const entries = remote ? view.entries : data.audit;
    const noteOf = (entry) => (entry.entries ?? []).map((note) => `${note.action} ${note.detail}`.trim()).join(" · ");
    const rows = entries.filter((entry) => includes(`${entry.user} ${entry.action} ${AUDIT_ACTION_LABEL[entry.action] ?? ""} ${auditActionText(rules, entry, remote)} ${entry.detail} ${noteOf(entry)}`, ctx.q)).slice(0, 300)
      .map((entry) => {
        const claimed = remote ? (entry.entries ?? []).map((note) => `${note.action}${note.detail ? ` — ${note.detail}` : ""}`) : [];
        const notes = claimed.length ? `<div class="small muted" title="ข้อความที่ผู้บันทึกเขียนเอง ระบบไม่ได้ตรวจ">ผู้บันทึกระบุ: ${esc(claimed.join(" · "))}</div>` : "";
        const detail = remote ? auditCounts(entry.detail) : entry.detail;
        return `<tr><td class="nowrap small">${esc(rules.fmtDateTime(entry.at))}</td><td>${esc(entry.user)}</td><td>${esc(auditActionText(rules, entry, remote))}</td><td class="rf-mono small">${esc(detail)}${notes}</td></tr>`;
      });
    const reload = store.isRemote() ? `<button class="btn rf-btn secondary" type="button" data-bom-audit-reload title="โหลดบันทึกการใช้งานล่าสุดจากฐานข้อมูล">โหลดใหม่</button>` : "";
    const note = store.isRemote() && view.status === "error" ? ui.callout("warn", esc(view.error?.message ?? "โหลดบันทึกการใช้งานไม่สำเร็จ")) : "";
    const emptyText = store.isRemote() && view.status === "loading" ? "กำลังโหลดบันทึกการใช้งาน…" : ctx.q ? "ไม่พบรายการ" : "ยังไม่มีรายการ";
    const html = `${head(ctx, "บันทึกการใช้งาน", "ทุกการแก้ทะเบียนชิ้นงาน, BOM, ใบสั่งผลิต และงานรายแผนก พร้อมผู้ทำและเวลา", `${searchForm(ctx, "ค้นหาผู้ใช้ การกระทำ หรือรหัส…")}${reload}`)}
      ${note}${ui.card(ui.table(["เวลา", "ผู้ใช้", "การกระทำ", "รายละเอียด"], rows, { emptyText }), { flush: true })}`;
    return { html };
  };
  // ชิ้นส่วนที่โมดูลฝ่ายขาย (modules/sa-pages.js) ใช้ร่วม ไม่คัดลอก: ป้ายสถานะ ที่มาของใบ กติกาแก้ใบ ทะเบียนลูกค้า
  pages.sales = { status, orderStatus, sourceChip, sourceText, visibleToPlanning, orderEditState, rfOrdersOf, customersView, customersOf, IN_PLACE_TEXT, SALES_CANCEL_STATE, salesCancelKey, itemOf: (ctx, code) => itemOf(ctx, code), approvedBomOf: (ctx, code) => approvedBomOf(ctx, code) };
  pages.audit.actionText = auditActionText; // ให้เทสต์ตรวจชื่อการกระทำของแถวจากฐานข้อมูลได้โดยไม่ต้องมี store ระยะไกล
})(typeof window !== "undefined" ? window : globalThis);
