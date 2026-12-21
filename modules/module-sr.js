// โมดูลแผนก SR — คลังยางเส้นยาว (ลำดับ 05 ของผังงาน) #/sr · เมนูกลุ่ม "โรงงาน" ในโหมดทดสอบ (ลงทะเบียนผ่าน MNP_FACTORY.registerDeptModule ใน modules/factory-kit.js)
// เมนูข้าง (ค่าตั้งต้น = งานของฉัน): งานของฉัน · ในคลัง (?tab=stock การ์ดช่อง · ?tab=stock&slot=A-01 หน้าช่อง) · รับเข้า (?tab=receive) · จ่ายให้ GR (?tab=issue) · ประวัติเข้าออก (?tab=history) · หน้าล็อต ?lot=<id> (อยู่ใต้ "ในคลัง") · ป้ายล็อต ?lot=<id>&print=1
// หน้ารายละเอียดการจ่าย ?issue=<ใบ>&code=<รหัสเส้นยาง> (อยู่ใต้ "จ่ายให้ GR") · การ์ดงานและแถวตารางคลิกได้ทั้งใบ/แถวไปหน้ารายละเอียดของรายการนั้น (stretched link: ลิงก์หลักเป็น <a> จริง)
// ข้อมูลมาจาก store ของ BOM (rodLots / rodMoves · 20261202010000 และ 20261204010000): การ์ดงานและ dialog (รับเข้า จ่ายให้ GR ย้อนการจ่าย ปรับยอด ย้ายตำแหน่ง รับนอกใบสั่ง) เป็นชุดเดียวกับที่ BOM ใช้ (modules/bom-hub.js)
// ปุ่มที่ซ่อนเป็นแค่ UX สิทธิ์จริงตัดสินที่ action และฐานข้อมูล (SR หรือฝ่ายวางแผนทำได้ · QA ตัดสินล็อตที่กัก)
// ล็อตเดียวแยกเก็บได้หลายช่อง (20270301010000 · rodMoves.slot): หน้า "ในคลัง" แสดงเฉพาะช่องที่มียาง จัดเป็นโซนตามส่วนหน้าเลขช่อง (A-01 → โซน A) · rules.rodSlots คำนวณทีเดียวต่อครั้งวาด
// การ์ดช่องยางเส้นยาวในคลังใช้ซ้ำในโมดูล GR แบบอ่านอย่างเดียว (window.MNP_SR.stockView) · ป้ายใช้ QR ของ vendor/qrcode-generator (MIT)
(function registerSrModule() {
  const F = window.MNP_FACTORY;
  const ROUTE = "sr";
  const RECENT_ROWS = 20;
  // ล็อตที่ไม่ได้ระบุช่อง (ช่องว่าง) ส่งใน URL เป็นข้อความนี้
  const NO_SLOT = "(ไม่ระบุ)";

  const rod = () => window.MNP_BOM_PAGES.hub.rod;
  const attrsOf = (ctx, code) => ctx.rules.rodAttrs(ctx.data.items, code, ctx.data.colors ?? []);
  const lotOf = (ctx, id) => (ctx.data.rodLots ?? []).find((entry) => entry.id === id) ?? null;
  const lotHref = (lot, extra = {}) => F.routeUrl(ROUTE, { lot: lot.id, ...extra });
  const canStore = (ctx) => Boolean(ctx.helpers.canStoreRods?.(ctx.user));
  const canAdjust = (ctx) => Boolean(ctx.helpers.canAdjustRods?.(ctx.user));
  const when = (ctx, at) => (at ? ctx.rules.fmtDate(at) : "—");
  const num = (value) => Number(value) || 0;
  const byNewest = (a, b) => num(b.at) - num(a.at) || String(b.id ?? "").localeCompare(String(a.id ?? ""));

  // เส้นยาง: รหัส + ชื่อ + สูตร/สี/ขนาด (rodAttrs ชุดเดียวกับหน้าล็อตและป้าย)
  // href = รหัสเป็นลิงก์หลักของแถวคลิกได้ (rowAttr / row-link-main)
  function itemCell(ctx, code, href = null) {
    const attrs = attrsOf(ctx, code);
    return `${href ? ctx.ui.link(code, href, "rf-mono row-link-main") : ctx.ui.mono(code)}${attrs.name ? `<div class="small muted">${F.esc(attrs.name)}</div>` : ""}${attrs.text ? `<div class="small muted">${F.esc(attrs.text)}</div>` : ""}`;
  }
  // แถวตารางคลิกได้ทั้งแถว (stretched link): ลิงก์หลักของแถวเป็น <a> จริง (class row-link-main) ที่โฟกัสด้วยคีย์บอร์ดได้ ขยายพื้นที่คลิกคลุมแถวด้วย CSS (tr.row-link ใน styles.css)
  // ลิงก์และปุ่มอื่นในแถว (ใบสั่งผลิต ปุ่มรับเข้า) ยังกดได้ตามปกติ · ไม่มี href = แถวธรรมดา
  const rowAttr = (href) => (href ? ' class="row-link"' : "");
  const mainLink = (ctx, text, href, cls = "rf-mono") => ctx.ui.link(text, href, [cls, "row-link-main"].filter(Boolean).join(" "));
  const issueHref = (orderId, code) => F.routeUrl(ROUTE, { issue: orderId, code });
  const emptyHint = (text) => `<span class="muted">${F.esc(text)}</span>`;
  const locationText = (lot) => (lot.location ? F.esc(lot.location) : emptyHint("—"));
  // ช่องของล็อตพร้อมจำนวนในแต่ละช่อง (ลิงก์ไปหน้าช่อง) · ล็อตที่กักรอ QA มีช่องเดียวคือตำแหน่งของล็อต
  function slotsText(ctx, lot) {
    const places = lot.status === "stored" ? ctx.rules.rodLotSlots(ctx.data, lot.id) : [];
    if (!places.length) return locationText(lot);
    const unit = ctx.rules.uomLabel(lot.uom);
    return places.map((place) => `<a class="sr-slot-link" href="${F.attr(F.routeUrl(ROUTE, { tab: "stock", slot: slotParam(place.slot) }))}">${F.esc(slotLabel(place.slot))}</a> <span class="rf-mono">${F.esc(qtyText(ctx, place.qty, unit))}</span>`).join(" · ");
  }
  // เจ้าของของล็อตตามที่มา: ใบที่ยังผลิตอยู่ = ของใบนั้น · รับนอกใบสั่ง หรือใบปิดแล้ว = สต็อกกลาง (ข้อความเดียวกับถังในหน้าอื่น)
  const lotOwnerText = (ctx, lot) => rod().bucketText(ctx, lot.orderId);

  const filterSelect = (ctx, name, label, options, value, placeholder) => `<div class="field rf-field sr-filter"><label class="sr-only" for="sr-${name}">${F.esc(label)}</label>${ctx.ui.select(name, options, { value, placeholder, id: `sr-${name}`, extra: `data-sr-filter title="${F.attr(label)}"` })}</div>`;

  // ---------- ในคลัง: การ์ดช่อง (เฉพาะช่องที่มียาง) แล้วหน้าช่อง ----------
  const icon = (name) => window.MNP_UI_ICONS?.icon?.(name) ?? "";
  // จุดสีของยาง (สีจริงตามแม่สีของรหัสสี · ชื่อสีอยู่ในข้อความข้างจุดเสมอ จุดไม่ใช่ตัวบอกเพียงอย่างเดียว)
  const dot = (color) => `<span class="sr-dot" data-color="${F.attr(String(color ?? "").slice(0, 2).toUpperCase())}" aria-hidden="true"></span>`;
  const colourText = (size) => size.colorName || size.color || "ไม่ระบุสี";
  const sizeChip = (size) => `<span class="sr-size">${dot(size.color)}<span>${F.esc([colourText(size), size.text].filter(Boolean).join(" · "))}</span></span>`;
  // ป้ายล็อตที่กัก: ไอคอน + ข้อความ (ไม่ใช้สีอย่างเดียว)
  const heldChip = (text) => `<span class="sr-held">${icon("warning")}<span>${F.esc(text)}</span></span>`;
  const slotLabel = (slot) => window.MNP_BOM_RULES.slotLabel(slot);
  const slotParam = (slot) => slot || NO_SLOT;
  // ลิงก์ไปหน้าช่อง (อยู่ในโมดูลที่เปิดอยู่: SR หรือ GR แบบอ่านอย่างเดียว) · ค้นหาไม่พาไปด้วย
  const slotHref = (ctx, slot) => ctx.pageUrl({ slot: slotParam(slot), q: null, n: null });
  // ยอดรวมของช่อง / โซนแยกตามหน่วย ("24 เส้น · 4 ม้วน") · ไม่บวกต่างหน่วยเป็นเส้น
  const totalText = (ctx, entry) => ctx.rules.unitsText(entry.units);
  const qtyText = (ctx, qty, unit) => `${ctx.rules.fmtQty(qty)} ${unit}`;

  // การ์ดช่อง = ลิงก์ที่กดได้ทั้งใบ (≥ 44px): เลขช่องตัวใหญ่ · เส้นรวม · ล็อต · ขนาดพร้อมจุดสี · ป้ายกัก
  function slotCard(ctx, entry) {
    const total = totalText(ctx, entry);
    const name = slotLabel(entry.slot);
    const label = `ช่อง ${name} · ${total} · ${entry.lots.length} ล็อต${entry.held ? " · มีล็อตที่กัก" : ""}`;
    return `<li><a class="sr-slot-card${entry.held ? " is-held" : ""}" href="${F.attr(slotHref(ctx, entry.slot))}" data-slot-card="${F.attr(entry.slot)}" aria-label="${F.attr(label)}"><span class="sr-slot-no">${F.esc(name)}</span>`
      + `<span class="sr-slot-meta"><strong>${F.esc(total)}</strong><span class="muted">${F.esc(`${entry.lots.length} ล็อต`)}</span></span>`
      + `<span class="sr-sizes">${entry.sizes.map(sizeChip).join("")}</span>${entry.held ? heldChip("มีล็อตที่กัก") : ""}</a></li>`;
  }
  // งานที่ต้องจ่ายให้ GR และคลังมียางให้จ่าย (ป้ายที่หัวหน้า · การ์ดงานเต็มอยู่ที่ "จ่ายให้ GR")
  function pendingIssueBadge(ctx) {
    if (!canStore(ctx)) return "";
    const count = ctx.rules.rodIssueNeeds(ctx.data).filter((need) => need.remaining > 1e-9 && need.owned + need.free > 1e-9).length;
    return count ? `<a class="rf-badge is-warn" href="${F.attr(F.routeUrl(ROUTE, { tab: "issue" }))}" title="ไปที่จ่ายให้ GR">${F.esc(`รอจ่ายให้ GR ${count} รายการ`)}</a>` : "";
  }
  function cardsPage(ctx, zones, { page }) {
    const { ui, rules } = ctx;
    const result = rules.rodSlotSearch(zones, ctx.q);
    const search = `<div class="rf-row sr-toolbar">${F.searchForm(ctx, "ช่อง ล็อต สี หรือ Ø34", "ค้นหาจากเลขช่อง เลขล็อต สี หรือขนาด เช่น Ø34")}${result.filtered ? ui.link("ล้างการค้นหา", ctx.pageUrl({ q: null, n: null }), "btn rf-btn secondary small") : ""}</div>`;
    const found = result.filtered ? `<p class="sr-found" role="status">${F.esc(`พบ ${result.lots} ล็อต ใน ${result.slots} ช่อง`)}</p>` : "";
    const sections = result.zones.map((zone, index) => {
      const title = zone.zone === rules.SLOT_NONE_ZONE ? rules.slotLabel("") : `โซน ${zone.zone}`;
      return `<section class="sr-zone" aria-labelledby="sr-zone-${index}"><header class="sr-zone-head"><h2 id="sr-zone-${index}">${F.esc(title)}</h2><span class="sr-zone-sum">${F.esc(`${zone.lots} ล็อต · ${totalText(ctx, zone)}`)}</span></header><ul class="sr-slot-grid" role="list">${zone.slots.map((entry) => slotCard(ctx, entry)).join("")}</ul></section>`;
    }).join("");
    const empty = result.zones.length ? "" : ui.card(ui.empty(result.filtered ? "ไม่พบช่องหรือล็อตที่ค้นหา" : "ยังไม่มียางเส้นยาวในคลัง"));
    const head = page ? `${F.pageHead(ctx, "คลังยางเส้นยาว (SR)", `${pendingIssueBadge(ctx)}${openingButton(ctx)}<span class="small muted" role="status" data-bom-sync>${F.esc(window.MNP_BOM?.syncText?.() ?? "")}</span>`)}<p class="sr-hint muted">แตะการ์ดเพื่อดูล็อตและขนาดในช่องนั้น</p>` : "";
    return `${head}${search}${found}${sections}${empty}`;
  }

  // หน้าช่อง: ล็อตทั้งหมดในช่อง (จำนวนเส้นในช่องนี้) พร้อมลิงก์ไปช่องอื่นของล็อตเดียวกัน
  function lotCardInSlot(ctx, lotEntry, { readOnly }) {
    const { rules, ui } = ctx;
    const { lot } = lotEntry;
    const attrs = attrsOf(ctx, lot.itemCode);
    const unit = rules.uomLabel(lot.uom);
    const no = readOnly ? `<span class="rf-mono sr-lot-no">${F.esc(lot.lotNo)}</span>` : `<a class="rf-mono sr-lot-no" href="${F.attr(lotHref(lot))}">${F.esc(lot.lotNo)}</a>`;
    const others = lotEntry.otherSlots.length ? `<p class="sr-lot-others small"><span>มีที่ช่อง</span>${lotEntry.otherSlots.map((other) => `<a class="sr-other" href="${F.attr(slotHref(ctx, other.slot))}">${F.esc(`${slotLabel(other.slot)} อีก ${qtyText(ctx, other.qty, unit)}`)}</a>`).join("")}</p>` : "";
    const owned = lotEntry.owned.length ? `<p class="sr-lot-owned small">${lotEntry.owned.map((part) => `<span>ของใบ ${readOnly ? `<span class="rf-mono">${F.esc(part.owner)}</span>` : ui.link(part.owner, ctx.url("orders", { sel: part.owner }), "rf-mono")} ${F.esc(qtyText(ctx, part.qty, unit))}</span>`).join("")}</p>` : "";
    const size = [attrs.lengthText && `ยาว ${attrs.lengthText}`, attrs.holeText && `รู ${attrs.holeText}`].filter(Boolean).join(" × ");
    const facts = [attrs.compound && `สูตร ${attrs.compound}`, size].filter(Boolean).join(" · ");
    return `<li class="card sr-lot-card${lotEntry.held ? " is-held" : ""}"><div class="sr-lot-top">${no}${lotEntry.held ? heldChip("กักรอ QA") : ""}</div>`
      + `<div class="sr-lot-size">${sizeChip({ color: attrs.color, colorName: attrs.colorName, text: attrs.odText })}</div>`
      + `<div class="small"><span class="rf-mono">${F.esc(lot.itemCode)}</span>${attrs.name ? `<div class="muted">${F.esc(attrs.name)}</div>` : ""}${facts ? `<div class="muted">${F.esc(facts)}</div>` : ""}</div>`
      + `<div class="sr-lot-qty"><strong>${F.esc(qtyText(ctx, lotEntry.qty, unit))}</strong><span class="small muted">${F.esc(`รับ ${when(ctx, lot.receivedAt)}`)}</span></div>${owned}${others}</li>`;
  }
  function slotPage(ctx, zones, slot, { readOnly, page }) {
    const { ui, rules } = ctx;
    const all = zones.flatMap((zone) => zone.slots);
    const index = all.findIndex((entry) => entry.slot === slot);
    const entry = index >= 0 ? all[index] : null;
    const before = index >= 0 ? all[index - 1] : [...all].reverse().find((other) => rules.slotCompare(other.slot, slot) < 0);
    const after = index >= 0 ? all[index + 1] : all.find((other) => rules.slotCompare(other.slot, slot) > 0);
    const nav = (target, glyph, word) => (target ? `<a class="btn rf-btn secondary sr-slot-step" href="${F.attr(slotHref(ctx, target.slot))}" aria-label="${F.attr(`${word} ${slotLabel(target.slot)}`)}" title="${F.attr(`${word} ${slotLabel(target.slot)}`)}">${glyph}</a>` : `<span class="btn rf-btn secondary sr-slot-step is-off" aria-hidden="true">${glyph}</span>`);
    const back = `<a class="request-back-link" href="${F.attr(ctx.pageUrl({ slot: null, q: null, n: null }))}">‹ กลับไปดูทุกช่อง</a>`;
    const steps = `${nav(before, "‹", "ช่องก่อนหน้า")}${nav(after, "›", "ช่องถัดไป")}`;
    const name = slotLabel(slot);
    const head = page ? F.pageHead(ctx, name, steps) : `<div class="sr-slot-title"><h3>${F.esc(name)}</h3><div class="rf-row">${steps}</div></div>`;
    if (!entry) return `${back}${head}${ui.card(ui.empty("ช่องนี้ไม่มียางเส้นยาวในคลังแล้ว (อาจถูกย้ายหรือจ่ายหมด)"))}`;
    const total = totalText(ctx, entry);
    const sizesLine = `<p class="sr-slot-sizes">ช่องนี้มี ${entry.sizes.length} ขนาด: ${entry.sizes.map(sizeChip).join("")}</p>`;
    return `${back}${head}<p class="sr-slot-sum"><strong>${F.esc(`${entry.lots.length} ล็อต`)}</strong> รวม <strong>${F.esc(total)}</strong></p>${sizesLine}<ul class="sr-lot-grid" role="list">${entry.lots.map((lotEntry) => lotCardInSlot(ctx, lotEntry, { readOnly })).join("")}</ul>`;
  }

  // readOnly = มุมมองเดียวกันแบบอ่านอย่างเดียว (ไม่มีลิงก์ไปหน้าล็อต ไม่มีปุ่มรับนอกใบสั่ง): โมดูล GR ใช้ · page = ใส่หัวหน้าของโมดูลเอง (หน้า "ในคลัง" ของ SR)
  function stockView(ctx, { readOnly = false, page = false } = {}) {
    const zones = ctx.rules.rodSlots(ctx.data);
    const wanted = ctx.params.get("slot");
    const html = wanted === null || wanted === "" ? cardsPage(ctx, zones, { page }) : slotPage(ctx, zones, wanted === NO_SLOT ? "" : ctx.rules.slotNorm(wanted), { readOnly, page });
    return { html };
  }

  // ---------- รับเข้า ----------
  const openingButton = (ctx) => (canStore(ctx) ? ctx.ui.openButton("รับยางนอกใบสั่ง", "rodOpening", {}, { className: "secondary", ariaLabel: "รับยางเส้นยาวนอกใบสั่งเข้าคลัง" }) : "");
  function receiveView(ctx) {
    const { ui, rules, data } = ctx;
    const lots = data.rodLots ?? [];
    const store = canStore(ctx);
    const pending = lots.filter((lot) => lot.status === "pending").sort((a, b) => num(a.createdAt) - num(b.createdAt));
    const held = lots.filter((lot) => lot.status === "held").sort((a, b) => num(a.receivedAt) - num(b.receivedAt));
    const pendingRows = pending.map((lot) => `<tr${rowAttr(true)}><td>${mainLink(ctx, lot.lotNo, lotHref(lot))}<div class="small muted">${F.esc(when(ctx, lot.createdAt))}</div></td><td>${itemCell(ctx, lot.itemCode)}</td><td class="right rf-mono">${F.esc(rod().rodQty(ctx, lot.qtySent, lot.uom))}</td><td>${lot.orderId ? ui.link(`ใบ ${lot.orderId}`, ctx.url("orders", { sel: lot.orderId }), "rf-mono") : ""}</td><td class="right">${store ? ui.openButton("รับเข้าคลัง", "rodReceive", { lotId: lot.id }, { className: "small", ariaLabel: `รับเข้าคลัง ล็อต ${lot.lotNo}` }) : ""}</td></tr>`);
    const heldRows = held.map((lot) => `<tr${rowAttr(true)}><td>${mainLink(ctx, lot.lotNo, lotHref(lot))}<div class="small muted">${F.esc(when(ctx, lot.receivedAt))}</div></td><td>${itemCell(ctx, lot.itemCode)}</td><td class="right rf-mono">${F.esc(rod().rodQty(ctx, lot.qtyReceived, lot.uom))}</td><td>${locationText(lot)}</td><td class="small">${F.esc(lot.qc?.note ?? "")}</td></tr>`);
    const receipts = (data.rodMoves ?? []).filter((move) => move.kind === "receive").sort(byNewest);
    const receiptRows = receipts.slice(0, RECENT_ROWS).map((move) => {
      const lot = lotOf(ctx, move.lotId);
      return `<tr${rowAttr(lot)}><td class="nowrap small">${F.esc(rules.fmtDateTime(move.at))}</td><td>${itemCell(ctx, move.itemCode)}</td><td>${lot ? mainLink(ctx, lot.lotNo, lotHref(lot)) : ""}<div class="small muted">${F.esc(lot ? `${lot.orderId ? `ใบ ${lot.orderId}` : rules.ROD_SOURCE_LABEL.opening}${move.slot ? ` · ${move.slot}` : ""}` : "")}</div></td><td class="right rf-mono">${F.esc(`+${rules.fmtQty(move.qty)}`)}</td><td class="small">${F.esc(move.by ?? "")}</td></tr>`;
    });
    const more = receipts.length > RECENT_ROWS ? `<div class="rf-row">${ui.link("ดูทั้งหมดที่ประวัติเข้าออก", F.routeUrl(ROUTE, { tab: "history", kind: "receive" }), "btn rf-btn secondary small")}</div>` : "";
    return `${ui.card(ui.table(["ล็อต", "เส้นยาง", { label: "ส่งมา", className: "right" }, "ใบสั่งผลิต", ""], pendingRows, { emptyText: "ไม่มีล็อตที่รอรับเข้าคลัง" }), { title: F.esc("รอรับเข้าคลัง (ส่งมาจาก RB)"), flush: true })}`
      + `${ui.card(ui.table(["ล็อต", "เส้นยาง", { label: "รับไว้", className: "right" }, "ตำแหน่ง", "ผลตรวจ"], heldRows, { emptyText: "ไม่มีล็อตที่กักรอ QA ตัดสิน" }), { title: F.esc("กักรอ QA ตัดสิน"), flush: true })}`
      + `${ui.card(`${ui.table(["เวลา", "เส้นยาง", "ล็อต", { label: "จำนวน", className: "right" }, "ผู้รับ"], receiptRows, { emptyText: "ยังไม่มีการรับเข้า" })}${more}`, { title: F.esc("รับเข้าล่าสุด"), flush: true })}`;
  }

  // ---------- จ่ายให้ GR ----------
  // แถวประวัติของยาง (หน้าจ่าย หน้าล็อต หน้าประวัติเข้าออก หน้ารายละเอียดการจ่าย): showLot = มีคอลัมน์ล็อต/เส้นยาง · showItem = false ไม่ซ้ำรหัสเส้นยาง (หน้าที่บอกรหัสอยู่แล้ว)
  // hideFor = ไม่ซ้ำใบที่จ่ายให้ (หน้าของใบนั้น) · rowHref = แถวคลิกได้ทั้งแถวไปหน้านั้น (ข้อความชนิดรายการเป็นลิงก์หลัก)
  function moveRow(ctx, move, { showLot = true, showItem = true, hideFor = false, rowHref = null, reversed, hideNote = false }) {
    const { ui, rules } = ctx;
    const lot = lotOf(ctx, move.lotId);
    const kinds = rod().ROD_KIND_LABEL;
    const isIssue = move.kind === "issue" || move.kind === "unissue";
    const where = isIssue && !hideFor ? `ใบ ${move.forOrderId} · ${rod().bucketText(ctx, move.ownerOrderId)}` : rod().bucketText(ctx, move.ownerOrderId);
    const undone = reversed.has(move.id);
    const undo = move.kind === "issue" && !undone && canStore(ctx) ? ui.openButton("ย้อน", "rodReverse", { moveId: move.id }, { className: "secondary small", ariaLabel: `ย้อนการจ่าย ${rules.fmtQty(-num(move.qty))} ของใบ ${move.forOrderId}` }) : "";
    const lotCell = showLot ? `<td>${showItem ? itemCell(ctx, move.itemCode) : ""}${lot ? `<div>${ui.link(`ล็อต ${lot.lotNo}`, lotHref(lot), "rf-mono small")}</div>` : ""}</td>` : "";
    const kindText = kinds[move.kind] ?? move.kind;
    const rowClasses = [undone ? "muted" : "", rowHref ? "row-link" : ""].filter(Boolean).join(" ");
    return `<tr${rowClasses ? ` class="${rowClasses}"` : ""}><td class="nowrap small">${F.esc(rules.fmtDateTime(move.at))}</td>${lotCell}<td>${rowHref ? mainLink(ctx, kindText, rowHref, "") : F.esc(kindText)}${undone ? ` ${ui.badge("", "ถูกย้อน")}` : ""}<div class="small muted">${F.esc(move.slot ? `${where} · ช่อง ${move.slot}` : where)}</div>${move.note && !hideNote ? `<div class="small muted">${F.esc(move.note)}</div>` : ""}</td><td class="right rf-mono">${F.esc(`${num(move.qty) > 0 ? "+" : ""}${rules.fmtQty(move.qty)}`)}</td><td class="small">${F.esc(move.by ?? "")}</td><td class="right">${undo}</td></tr>`;
  }
  const moveHead = (showLot, lotHeading = "เส้นยาง") => ["เวลา", ...(showLot ? [lotHeading] : []), "รายการ", { label: "เปลี่ยน", className: "right" }, "ผู้ทำ", ""];

  function issueView(ctx) {
    const { ui, rules, data } = ctx;
    const store = canStore(ctx);
    const needs = rules.rodIssueNeeds(data).filter((need) => need.remaining > 1e-9).sort((a, b) => String(a.order.id).localeCompare(String(b.order.id)) || a.itemCode.localeCompare(b.itemCode));
    const needRows = needs.map((need) => {
      const stock = Math.round((need.owned + need.free) * 1e4) / 1e4;
      const action = !store ? "" : ctx.helpers.salesCancelPending?.(need.order) ? `<span class="small muted" title="${F.esc(ctx.helpers.SALES_PENDING_TEXT)}">${F.esc(ctx.helpers.SALES_PENDING_SHORT)}</span>` : stock > 0 ? ui.openButton("จ่ายยางเส้นยาว", "rodIssue", { orderId: need.order.id, itemCode: need.itemCode }, { className: "small", ariaLabel: `จ่ายยางเส้นยาว ${need.itemCode} ให้ใบ ${need.order.id}` }) : emptyHint("ไม่มีในคลัง");
      return `<tr${rowAttr(true)}><td>${ui.link(need.order.id, ctx.url("orders", { sel: need.order.id }), "rf-mono")}<div class="small muted">${F.esc(need.order.customer ?? "")}</div></td><td>${itemCell(ctx, need.itemCode, issueHref(need.order.id, need.itemCode))}</td><td class="right rf-mono">${F.esc(rod().rodQty(ctx, need.remaining, need.uom))}</td><td class="right rf-mono" title="${F.attr(`ของใบนี้ ${rules.fmtQty(need.owned)} · สต็อกกลาง ${rules.fmtQty(need.free)}`)}">${F.esc(rules.fmtQty(stock))}</td><td class="right">${action}</td></tr>`;
    });
    const reversed = rules.rodReversedIds(data.rodMoves);
    const issues = (data.rodMoves ?? []).filter((move) => move.kind === "issue").sort(byNewest);
    const issueRows = issues.slice(0, RECENT_ROWS).map((move) => moveRow(ctx, move, { reversed, rowHref: issueHref(move.forOrderId, move.itemCode) }));
    const more = issues.length > RECENT_ROWS ? `<div class="rf-row">${ui.link("ดูทั้งหมดที่ประวัติเข้าออก", F.routeUrl(ROUTE, { tab: "history", kind: "issue" }), "btn rf-btn secondary small")}</div>` : "";
    return `${ui.card(ui.table(["ใบสั่งผลิต", "เส้นยาง", { label: "ต้องจ่าย", className: "right", title: "ที่งาน GR ของใบนี้ยังต้องใช้ หักที่จ่ายแล้ว" }, { label: "ในคลัง", className: "right", title: "ของใบนี้และสต็อกกลางที่จ่ายได้" }, ""], needRows, { emptyText: "ไม่มีใบที่รอยางเส้นยาว" }), { title: F.esc("ใบที่รอให้จ่ายให้ GR"), flush: true })}`
      + `${ui.card(`${ui.table(moveHead(true), issueRows, { emptyText: "ยังไม่เคยจ่ายให้ GR" })}${more}`, { title: F.esc("จ่ายล่าสุด"), flush: true })}`;
  }

  // ---------- หน้ารายละเอียดการจ่าย: ใบ × เส้นยาง (?issue=<ใบ>&code=<รหัสเส้นยาง>) ----------
  // การ์ดงาน "จ่ายยางเส้นยาวให้ GR" และแถวในหน้า จ่ายให้ GR เปิดหน้านี้ · ใบ ลูกค้า กำหนด ยอดที่ GR ต้องใช้ จ่ายแล้ว ที่ยังต้องจ่าย
  // ล็อตที่ต้องหยิบตามแผน FIFO (ล็อตเก่าก่อน พร้อมตำแหน่ง · ชิ้นส่วนเดียวกับ dialog จ่าย) ประวัติการจ่ายของใบนี้ (ย้อนได้) และปุ่มเปิด dialog จ่าย
  function issueDetail(ctx, orderId, code) {
    const { ui, rules, data } = ctx;
    const back = backLink(F.routeUrl(ROUTE, { tab: "issue" }), "‹ จ่ายให้ GR");
    const order = data.orders.find((entry) => entry.id === orderId);
    if (!order || !code) return { html: `${back}${F.pageHead(ctx, "จ่ายยางเส้นยาวให้ GR")}${ui.card(ui.empty("ไม่พบใบสั่งผลิตหรือเส้นยางนี้ (อาจถูกลบหรือยังโหลดไม่เสร็จ)"))}` };
    const need = rules.rodIssueNeeds(data, order.id).find((row) => row.itemCode === code) ?? null;
    const uom = need?.uom ?? data.items.find((item) => item.code === rules.rodAttrs(data.items, code).code)?.uom ?? "";
    const unit = rules.uomLabel(uom);
    const qty = (value) => F.esc(`${rules.fmtQty(value)} ${unit}`);
    const stock = need ? Math.round((need.owned + need.free) * 1e4) / 1e4 : 0;
    const due = need ? Math.min(...need.grJobs.map((job) => Number(job.dueAt) || Infinity)) : Infinity;
    const open = Boolean(need && need.remaining > 1e-9);
    const facts = ui.kv([
      ["ใบสั่งผลิต", ui.link(order.id, ctx.url("orders", { sel: order.id }), "rf-mono")],
      ...(order.customer ? [["ลูกค้า", F.esc(order.customer)]] : []),
      ...(Number.isFinite(due) ? [["กำหนด", F.dueText(ctx, due, false)]] : []),
      ["เส้นยาง", itemCell(ctx, code)],
      ...(need ? [["GR ต้องใช้", qty(need.need)], ["จ่ายแล้ว", qty(need.issued)], ["ยังต้องจ่าย", `<strong>${qty(need.remaining)}</strong>`]] : []),
    ]);
    // ไม่มีงานจ่ายค้าง: บอกเหตุผลสั้นๆ ประวัติการจ่ายยังดูได้
    const plan = open ? rod().pickPlanHtml(ctx, rules.rodFifo(data, code, need.remaining, { own: order.id }), uom) : "";
    const pick = ui.card(open ? plan : need ? ui.callout("good", F.esc("จ่ายครบตามที่ GR ต้องใช้แล้ว")) : ui.callout("info", F.esc("ใบนี้ไม่มีงานจ่ายยางเส้นยาวค้างอยู่ (ยังไม่ปล่อยผลิต ปิดใบแล้ว หรืองาน GR เสร็จแล้ว)")), { title: F.esc("ที่ต้องหยิบ"), className: "sr-pick-card" });
    const reversed = rules.rodReversedIds(data.rodMoves);
    const issues = (data.rodMoves ?? []).filter((move) => move.kind === "issue" && move.forOrderId === order.id && move.itemCode === code).sort(byNewest);
    const history = ui.card(ui.table(moveHead(true, "ล็อต"), issues.map((move) => moveRow(ctx, move, { showItem: false, hideFor: true, reversed })), { emptyText: "ยังไม่เคยจ่ายให้ใบนี้" }), { title: F.esc("จ่ายไปแล้ว"), flush: true });
    const button = open && canStore(ctx) && ctx.helpers.salesCancelPending?.(order) ? `<span class="small muted">${F.esc(ctx.helpers.SALES_PENDING_TEXT)}</span>` : open && canStore(ctx) && stock > 0 ? ui.openButton("จ่ายยางเส้นยาว", "rodIssue", { orderId: order.id, itemCode: code }, { className: "", ariaLabel: `จ่ายยางเส้นยาว ${code} ให้ใบ ${order.id}` }) : "";
    return { html: `${back}${F.pageHead(ctx, "จ่ายยางเส้นยาวให้ GR", `${button}<span class="small muted" role="status" data-bom-sync>${F.esc(window.MNP_BOM?.syncText?.() ?? "")}</span>`)}<div class="sr-lot">${ui.card(facts, { className: "sr-lot-facts" })}${pick}</div>${history}` };
  }

  // ---------- ประวัติเข้าออก ----------
  function historyView(ctx) {
    const { ui, rules, data, q } = ctx;
    const kind = ctx.params.get("kind") ?? "";
    const reversed = rules.rodReversedIds(data.rodMoves);
    const lots = new Map((data.rodLots ?? []).map((lot) => [lot.id, lot]));
    const list = (data.rodMoves ?? []).filter((move) => (!kind || move.kind === kind)
      && F.includesText(`${move.itemCode} ${lots.get(move.lotId)?.lotNo ?? ""} ${move.forOrderId ?? ""} ${move.ownerOrderId ?? ""} ${move.note ?? ""} ${move.by ?? ""}`, q)).sort(byNewest);
    const { shown, more } = F.limited(ctx, list);
    const kinds = Object.entries(rod().ROD_KIND_LABEL).map(([value, label]) => ({ value, label }));
    const toolbar = `<div class="rf-row sr-toolbar">${F.searchForm(ctx, "ค้นหารหัส ล็อต หรือใบสั่งผลิต")}${filterSelect(ctx, "kind", "ชนิดรายการ", kinds, kind, "ทุกรายการ")}${kind || q ? ui.link("ล้างตัวกรอง", F.routeUrl(ROUTE, { tab: "history" }), "btn rf-btn secondary small") : ""}</div>`;
    const rows = shown.map((move) => moveRow(ctx, move, { reversed }));
    return `${toolbar}${ui.card(`${ui.table(moveHead(true), rows, { emptyText: kind || q ? "ไม่พบรายการที่ค้นหา" : "ยังไม่มีประวัติเข้าออก" })}${more}`, { flush: true })}`;
  }

  // ---------- หน้าล็อต ----------
  const backLink = (href, text) => `<a class="request-back-link" href="${F.attr(href)}">${F.esc(text)}</a>`;
  function lotMissing(ctx, kind) {
    return { html: `${backLink(F.routeUrl(ROUTE, { tab: "stock" }), "‹ ในคลัง")}${F.pageHead(ctx, kind === "print" ? "พิมพ์ป้ายล็อต" : "ล็อตยางเส้นยาว")}${ctx.ui.card(ctx.ui.empty("ไม่พบล็อตนี้ (อาจถูกลบหรือยังโหลดไม่เสร็จ)"))}` };
  }
  // ป้ายพิมพ์ได้เฉพาะล็อตที่อยู่กับคลัง (รอ QA ตัดสิน หรืออยู่ในคลัง)
  const labelPrintable = (lot) => ["held", "stored"].includes(lot.status);
  function lotView(ctx, lot) {
    const { ui, rules, data } = ctx;
    const attrs = attrsOf(ctx, lot.itemCode);
    const unit = rules.uomLabel(lot.uom);
    const buckets = rules.rodBuckets(data).filter((bucket) => bucket.lotId === lot.id).map((bucket) => `${rod().bucketText(ctx, bucket.owner)} ${rules.fmtQty(bucket.qty)} ${unit}`);
    const colour = [attrs.color, attrs.colorName].filter(Boolean).join(" · ");
    const moves = (data.rodMoves ?? []).filter((move) => move.lotId === lot.id).sort(byNewest);
    // รับเข้า (จำนวน ผู้รับ เวลา) อยู่ในประวัติของล็อตแล้วเมื่อมีแถวรับเข้า · ล็อตที่ยังไม่มีแถวรับเข้า (รอ QA ตัดสิน) แสดงในรายการข้อมูลแทน
    const received = moves.some((move) => move.kind === "receive");
    const facts = ui.kv([
      ["เส้นยาง", `${ui.mono(lot.itemCode)}${attrs.name ? `<div class="small muted">${F.esc(attrs.name)}</div>` : ""}`],
      ...(attrs.compound ? [["สูตรยาง", F.esc(attrs.compound)]] : []),
      ...(colour ? [["สี", F.esc(colour)]] : []),
      ...(attrs.size ? [["ขนาด", F.esc(attrs.size)]] : []),
      ["สถานะ", rod().rodStatusBadge(ctx, lot)],
      ["ที่มา", lot.orderId ? `${ui.link(`ใบ ${lot.orderId}`, ctx.url("orders", { sel: lot.orderId }), "rf-mono")} <span class="small muted">${F.esc(`ส่งมาจาก RB · งาน ${lot.jobNo} · WO ${lot.woNo}`)}</span>` : F.esc(`${rules.ROD_SOURCE_LABEL.opening}${lot.sourceNote ? ` · ${lot.sourceNote}` : ""}`)],
      ...(lot.status === "pending" ? [] : [["ช่อง", slotsText(ctx, lot)]]),
      ...(lot.orderId ? [["ส่งมา", F.esc(`${rules.fmtQty(lot.qtySent)} ${unit} · ${rules.fmtDateTime(lot.createdAt)}`)]] : []),
      ...(!received && lot.qtyReceived !== null && lot.qtyReceived !== undefined ? [["รับเข้า", F.esc(`${rules.fmtQty(lot.qtyReceived)} ${unit} · ${lot.receivedBy ?? ""} ${rules.fmtDateTime(lot.receivedAt)}`)]] : []),
      ...(lot.decision ? [["ผลตัดสิน QA", F.esc(`${rules.ROD_DECISION_LABEL[lot.decision] ?? lot.decision} · ${lot.decidedBy ?? ""} ${rules.fmtDateTime(lot.decidedAt)} · ${lot.decisionNote ?? ""}`)]] : []),
      ...(buckets.length ? [["คงเหลือ", F.esc(buckets.join(" · "))]] : []),
    ]);
    const qc = lot.qc ? ui.card(`${rod().qcRowsHtml(ctx, lot)}${lot.qc.note ? `<p class="small muted">${F.esc(`หมายเหตุของ SR: ${lot.qc.note}`)}</p>` : ""}`, { title: F.esc("ผลตรวจขนาดตอนรับเข้า") }) : "";
    const reversed = rules.rodReversedIds(data.rodMoves);
    const history = ui.card(ui.table(moveHead(false), moves.map((move) => moveRow(ctx, move, { showLot: false, reversed, hideNote: !lot.orderId && move.kind === "receive" })), { emptyText: "ยังไม่มียางเส้นยาวเข้าคลังจากล็อตนี้" }), { title: F.esc("ประวัติเข้าออกของล็อต"), flush: true });
    const buttons = [
      // ล็อตที่ SR ยังไม่ได้รับ: ปุ่มรับเข้าคลัง (dialog เดียวกับการ์ดงานและตารางรับเข้า)
      lot.status === "pending" && canStore(ctx) ? ui.openButton("รับเข้าคลัง", "rodReceive", { lotId: lot.id }, { className: "", ariaLabel: `รับเข้าคลัง ล็อต ${lot.lotNo}` }) : "",
      labelPrintable(lot) ? ui.link("พิมพ์ป้าย", lotHref(lot, { print: 1 }), "btn rf-btn secondary") : "",
      ["held", "stored"].includes(lot.status) && canStore(ctx) ? ui.openButton(lot.status === "held" ? "ย้ายตำแหน่ง" : "ย้ายช่อง", "rodLocation", { lotId: lot.id }, { className: "secondary" }) : "",
      lot.status === "stored" && canAdjust(ctx) ? ui.openButton("ปรับยอดสต็อกกลาง", "rodAdjust", { lotId: lot.id }, { className: "secondary" }) : "",
    ].join("");
    // ล็อตที่ยังรอรับเข้ากลับไปที่รายการรับเข้า (ที่การ์ดงานและตารางรับเข้าเปิดมา) ล็อตอื่นกลับไปในคลัง
    const back = lot.status === "pending" ? backLink(F.routeUrl(ROUTE, { tab: "receive" }), "‹ รับเข้า") : backLink(F.routeUrl(ROUTE, { tab: "stock" }), "‹ ในคลัง");
    return { html: `${back}${F.pageHead(ctx, `ล็อต ${lot.lotNo}`, `${buttons}<span class="small muted" role="status" data-bom-sync>${F.esc(window.MNP_BOM?.syncText?.() ?? "")}</span>`)}<div class="sr-lot">${ui.card(facts, { className: "sr-lot-facts" })}${qc}</div>${history}` };
  }

  // ---------- ป้ายล็อต (พิมพ์): ป้ายเดียวต่อล็อต + QR ที่เปิดล็อตนี้ในระบบ ----------
  // ที่อยู่เต็มของหน้าล็อต (QR เปิดได้จากโทรศัพท์): origin + path ของหน้านี้ + #/sr?lot=<id>
  function lotAbsoluteUrl(lot) {
    const where = window.location ?? {};
    return `${where.origin ?? ""}${where.pathname ?? ""}${F.routeUrl(ROUTE, { lot: lot.id })}`;
  }
  function qrSvg(text) {
    try {
      const make = window.qrcode;
      if (typeof make !== "function") return "";
      const qr = make(0, "M");
      qr.addData(text);
      qr.make();
      return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true, title: "QR เปิดล็อตนี้ในระบบ" });
    } catch { return ""; }
  }
  function labelView(ctx, lot) {
    const { ui, rules } = ctx;
    if (!labelPrintable(lot)) return { html: `${backLink(lotHref(lot), `‹ ล็อต ${lot.lotNo}`)}${F.pageHead(ctx, `ป้ายล็อต ${lot.lotNo}`)}${ui.card(ui.empty("พิมพ์ป้ายได้เฉพาะล็อตที่รอ QA ตัดสินหรืออยู่ในคลัง"))}` };
    const attrs = attrsOf(ctx, lot.itemCode);
    const url = lotAbsoluteUrl(lot);
    const qr = qrSvg(url);
    const line = (label, value) => (value ? `<div class="sr-label-line"><dt>${F.esc(label)}</dt><dd>${F.esc(value)}</dd></div>` : "");
    // ของในคลังตอนนี้ (ถังที่ยังมียอด) · ล็อตที่ยังรอ QA ไม่มีถัง ใช้จำนวนที่รับ
    const unit = rules.uomLabel(lot.uom);
    const buckets = rules.rodBuckets(ctx.data).filter((bucket) => bucket.lotId === lot.id && bucket.qty > 0);
    const owner = buckets.length > 1 ? buckets.map((bucket) => `${rod().bucketText(ctx, bucket.owner)} ${rules.fmtQty(bucket.qty)} ${unit}`).join(" · ") : buckets.length ? rod().bucketText(ctx, buckets[0].owner) : lotOwnerText(ctx, lot);
    const qtyLine = buckets.length ? line("คงเหลือ", `${rules.fmtQty(buckets.reduce((sum, bucket) => sum + bucket.qty, 0))} ${unit}`) : line("จำนวนรับ", `${rules.fmtQty(lot.qtyReceived ?? lot.qtySent)} ${unit}`);
    const colour = [attrs.color, attrs.colorName].filter(Boolean).join(" ");
    const places = lot.status === "stored" ? rules.rodLotSlots(ctx.data, lot.id) : [];
    const where = places.length ? places.map((place) => `${slotLabel(place.slot)} (${rules.fmtQty(place.qty)})`).join(", ") : lot.location;
    const label = `<article class="sr-label" aria-label="${F.attr(`ป้ายล็อต ${lot.lotNo}`)}">
      <div class="sr-label-top"><strong class="sr-label-code rf-mono">${F.esc(lot.itemCode)}</strong>${attrs.name ? `<span class="sr-label-name">${F.esc(attrs.name)}</span>` : ""}</div>
      <div class="sr-label-body"><dl class="sr-label-facts">${line("สูตรยาง", attrs.compound)}${line("สี", colour)}${line("ขนาด", attrs.size)}${line("ล็อต", lot.lotNo)}${qtyLine}${line("วันที่รับ", lot.receivedAt ? rules.fmtDate(lot.receivedAt) : "")}${line(places.length > 1 ? "ช่อง" : "ตำแหน่ง", where)}${line("ของ", owner)}</dl>
      <div class="sr-label-qr">${qr || `<span class="small">${F.esc(url)}</span>`}</div></div></article>`;
    const actions = `<div class="rf-row no-print"><button class="btn rf-btn" type="button" data-sr-print>พิมพ์ป้าย</button>${ui.link("ดูล็อต", lotHref(lot), "btn rf-btn secondary")}</div>`;
    return { html: `${backLink(lotHref(lot), `‹ ล็อต ${lot.lotNo}`)}${F.pageHead(ctx, `ป้ายล็อต ${lot.lotNo}`)}<div class="sr-label-wrap">${actions}${label}</div>` };
  }

  // ---------- หน้าแรกของโมดูล ----------
  // ตัวกรอง (select) เปลี่ยนแล้วไปที่หน้าเดิมพร้อมตัวกรองใหม่ · ปุ่มพิมพ์ป้าย
  // app.js เทียบ "หน้าเดียวกัน" โดยไม่ดู slot / lot จึงไม่เลื่อนขึ้นบนสุดเมื่อเปิดหน้าช่อง / หน้าล็อตจากรายการการ์ดที่เลื่อนลงมา · ทำที่นี่แทน (ไม่แตะ app.js)
  // เปิดหน้าช่อง / ล็อตใหม่ = เลื่อนขึ้นบนสุด · กลับไปดูทุกช่อง = เลื่อนให้การ์ดของช่องที่เพิ่งเปิดอยู่ในมุมมอง · การวาดซ้ำในหน้าเดิมไม่ขยับ
  let lastSlotView = null;
  function trackSlotScroll(node, pageCtx) {
    const slot = pageCtx.params?.get("slot") ?? null;
    const lot = pageCtx.params?.get("lot") ?? null;
    // page = เส้นทาง + แท็บ: ค่าที่จำไว้ใช้เฉพาะเมื่ออยู่หน้าเดียวกัน (SR ในคลัง หรือแท็บยางเส้นยาวของ GR) ไม่ข้ามโมดูล / แท็บ
    const page = `${String(location.hash || "").split("?")[0]}|${pageCtx.params?.get("tab") ?? ""}`;
    const view = { page, slot, lot };
    const before = lastSlotView?.page === page ? lastSlotView : null;
    lastSlotView = view;
    if (!before || (before.slot === slot && before.lot === lot)) return;
    if (slot !== null || lot !== null) { window.scrollTo?.(0, 0); return; }
    if (before.slot === null) return;
    const want = before.slot === NO_SLOT ? "" : before.slot;
    const card = [...node.querySelectorAll("[data-slot-card]")].find((entry) => entry.dataset.slotCard === want);
    card?.scrollIntoView?.({ block: "center", behavior: "auto" });
  }
  function bindPage(node, pageCtx) {
    trackSlotScroll(node, pageCtx);
    node.querySelectorAll("[data-sr-filter]").forEach((select) => select.addEventListener("change", () => { location.hash = pageCtx.pageUrl({ [select.name]: select.value || null, n: null }); }));
    node.querySelectorAll("[data-sr-print]").forEach((button) => button.addEventListener("click", () => { window.print?.(); }));
  }
  function landing(ctx) {
    const { ui } = ctx;
    const lotId = ctx.params.get("lot");
    if (lotId) {
      const lot = lotOf(ctx, lotId);
      const printing = ctx.params.get("print") === "1";
      const built = !lot ? lotMissing(ctx, printing ? "print" : "lot") : printing ? labelView(ctx, lot) : lotView(ctx, lot);
      return { ...built, bind: bindPage, actions: true };
    }
    // หน้ารายละเอียดการจ่ายของใบ × เส้นยาง (การ์ดงานและแถวในจ่ายให้ GR เปิดหน้านี้)
    const issueOrder = ctx.params.get("issue");
    if (issueOrder) return { ...issueDetail(ctx, issueOrder, ctx.params.get("code") ?? ""), bind: bindPage, actions: true };
    const id = ctx.view?.id;
    const head = (extra = "") => F.viewHead(ctx, extra);
    if (id === "stock") return { html: stockView(ctx, { page: true }).html, bind: bindPage, actions: true };
    if (id === "receive") return { html: `${head(openingButton(ctx))}${receiveView(ctx)}`, bind: bindPage, actions: true };
    if (id === "issue") return { html: `${head()}${issueView(ctx)}`, bind: bindPage, actions: true };
    if (id === "history") return { html: `${head()}${historyView(ctx)}`, bind: bindPage, actions: true };
    // งานของฉัน (ค่าตั้งต้น): การ์ดงานชุดเดียวกับที่ BOM เคยแสดง
    const job = F.deptWork(ctx, { title: null });
    return { html: `${head()}${job.html || ui.card(ui.empty("ไม่มีงานค้าง"))}`, bind: bindPage, actions: true };
  }

  const MENU = Object.freeze([
    F.workItem(F.deptWorkCount),
    { id: "stock", label: "ในคลัง", icon: "warehouse", params: { tab: "stock" }, owns: ["lot", "slot"] },
    { id: "receive", label: "รับเข้า", icon: "download", params: { tab: "receive" } },
    { id: "issue", label: "จ่ายให้ GR", icon: "box", params: { tab: "issue" }, owns: ["issue"] },
    { id: "history", label: "ประวัติเข้าออก", icon: "history", params: { tab: "history" } },
  ]);

  window.MNP_SR = Object.freeze({ stockView, bindPage });
  F.registerDeptModule({ code: "FACTORY_SR", dept: "SR", route: ROUTE, label: "คลังยางเส้นยาว (SR)", icon: "ruler", palette: "sr", menu: MENU, keep: ["kind"], landing });
})();
