// RubberFlow MES (แผนก RB โหมดทดสอบ) — มุมมองอ่านอย่างเดียวที่คำนวณจาก state: การแจ้งเตือน การค้นหารหัส และต้นไม้สืบย้อนกลับ
// ยกมาจาก prototypes/rubber-mes/src/lib/derive.js ทั้งไฟล์ ไม่มี DOM/Supabase เทสต์ด้วย node --test (scripts/tests/rubberflow-rules.test.mjs)
// โหลดหลัง modules/rubberflow-rules.js (ใน Node เทสต์ตั้ง globalThis.MNP_RUBBERFLOW_RULES ก่อน require ไฟล์นี้)
(function (root) {
  const rules = () => root.MNP_RUBBERFLOW_RULES;

  // การแจ้งเตือน: module = หน้าของ RubberFlow ที่ใช้เมื่อไม่มีหน้าที่ดีกว่า (params = คำค้นของหน้านั้น) · target = หน้าของโมดูลแผนกที่เป็นเจ้าของเรื่อง (โรงงานขั้น 6: เคมีหมดอายุ = คลังเคมี ST · ล็อตที่กัก = QA)
  // target ไม่ใช่ลิงก์ แค่บอกปลายทาง: ผู้เรียก (rubberflow-documents.js) เลือกลิงก์เฉพาะที่ผู้ใช้เปิดโมดูลนั้นได้ ไม่เช่นนั้นใช้ module
  // can(สิทธิ์) = สิทธิ์ของผู้ใช้ ใช้กับเรื่องที่มีคนทำได้กลุ่มเดียว (ใบมาตรฐานรออนุมัติ) · ไม่ส่ง = ไม่มีเรื่องเหล่านั้น
  function buildAlerts(d, now, can = () => false) {
    const { DAY, lotState, STAGE_LABEL, fmtDate, fmtDuration } = rules();
    const alerts = [];
    // ใบมาตรฐานรออนุมัติ: ข้อเดียวรวมทุกใบ (จำนวนเท่ากับตัวกรอง "รออนุมัติ" ของหน้าใบมาตรฐาน)
    const ready = can("approveStandard") ? (d.standards ?? []).filter((sheet) => rules().standardState(sheet) === "ready").length : 0;
    if (ready) alerts.push({ tone: "warn", module: "recipes", params: { view: "std", st: "ready" }, title: `ใบมาตรฐานรออนุมัติ ${ready} ใบ`, text: "หน้างานใช้ค่าในใบได้หลังอนุมัติ" });
    d.materialLots.forEach((lot) => {
      const state = lotState(lot, now);
      const material = d.materials.find((item) => item.code === lot.materialCode);
      if (state === "expired" && lot.qtyKg > 0) alerts.push({ tone: "bad", module: "warehouse", params: { q: lot.lotNo }, target: { dept: "ST", query: { tab: "stock", kind: "chem", q: lot.lotNo } }, title: `ล็อตหมดอายุ ${lot.lotNo}`, text: `${material?.name} คงเหลือ ${lot.qtyKg.toFixed(1)} kg ถูกบล็อกการเบิกแล้ว` });
      else if (state === "available" && lot.expiry - now < 30 * DAY) alerts.push({ tone: "warn", module: "warehouse", params: { q: lot.lotNo }, target: { dept: "ST", query: { tab: "stock", kind: "chem", q: lot.lotNo } }, title: `ใกล้หมดอายุ ${lot.lotNo}`, text: `${material?.name} หมดอายุ ${fmtDate(lot.expiry)} ระบบจะจ่ายล็อตนี้ก่อน (FEFO)` });
    });
    d.molds.forEach((mold) => {
      const pct = mold.usageSinceClean / mold.cleanEvery;
      if (pct >= 0.85) alerts.push({ tone: pct >= 1 ? "bad" : "warn", module: "molds", title: `ถึงรอบล้าง ${mold.id}`, text: `${mold.name} ใช้ไป ${Math.round(pct * 100)}% ของรอบทำความสะอาด` });
    });
    d.lots.filter((lot) => lot.qc === "hold").forEach((lot) => alerts.push({ tone: "warn", module: lot.stage, params: { q: lot.id }, target: { dept: "QA", query: {} }, title: `กักรอตัดสิน ${lot.id}`, text: (lot.holdReasons || []).join(", ") || "รอผลตัดสินจาก QC" }));
    rules().startedLots(d).filter((lot) => lot.stage === "mixing" && lot.readyAt > now).forEach((lot) => alerts.push({ tone: "info", module: "mixing", title: `กำลังตากยาง ${lot.id}`, text: `เหลืออีก ${fmtDuration(lot.readyAt - now)} จึงส่งต่อไปฉีดได้` }));
    d.transfers.filter((transfer) => transfer.status === "in_transit").forEach((transfer) => alerts.push({ tone: "info", module: "wip", title: `รอรับมอบ ${transfer.id}`, text: `${STAGE_LABEL[transfer.from]} → ${STAGE_LABEL[transfer.to]} ${transfer.qtySent} ${transfer.uom}` }));
    d.orders.filter((order) => ["released", "in_progress", "on_hold"].includes(order.status) && order.dueDate - now < 3 * DAY).forEach((order) => alerts.push({ tone: order.dueDate < now ? "bad" : "warn", module: "orders", title: `ใกล้กำหนดส่ง ${order.id}`, text: `${order.customer} ส่ง ${fmtDate(order.dueDate)} ผลิตแล้ว ${Math.round((order.producedQty / order.targetQty) * 100)}%` }));
    d.ncrs.filter((ncr) => ncr.status === "open").forEach((ncr) => alerts.push({ tone: ncr.severity === "critical" ? "bad" : "warn", module: "ncr", title: `NCR เปิดอยู่ ${ncr.id}`, text: ncr.title }));
    const rank = { bad: 0, warn: 1, info: 2 };
    return alerts.sort((a, b) => rank[a.tone] - rank[b.tone]);
  }

  // QR บนป้ายเก็บลิงก์ของ Pilot Web (…#/rubberflow?scan=<รหัส>): สแกนลิงก์นั้นด้วยเครื่องสแกน/กล้องในแอป หรือวางลงช่องสแกน = ใช้รหัสใน scan=
  // ข้อความอื่นคืนเดิม (ตัดช่องว่างหัวท้าย)
  function scanCodeOf(raw) {
    const text = String(raw ?? "").trim();
    const match = /#\/rubberflow\?(.*)$/.exec(text);
    if (!match) return text;
    return String(new URLSearchParams(match[1]).get("scan") ?? "").trim();
  }

  // รหัสที่สแกน/พิมพ์หมายถึงอะไร: ใบสั่งผลิต ล็อต กล่อง ล็อตวัตถุดิบ ใบเบิก ใบส่งมอบ หรือแม่พิมพ์ (ลิงก์จาก QR ของป้ายใช้รหัสใน scan=)
  function lookupCode(d, raw) {
    const code = scanCodeOf(raw).toUpperCase();
    if (!code) return null;
    const order = d.orders.find((item) => item.id === code);
    if (order) return { kind: "order", item: order };
    const lot = [...d.lots, ...(d.openLots ?? [])].find((item) => item.id === code); // รวมล็อตที่ยังทำไม่ครบขั้น
    if (lot) return { kind: "lot", item: lot };
    const box = d.fgBoxes.find((item) => item.id === code);
    if (box) return { kind: "box", item: box };
    const materialLot = d.materialLots.find((item) => item.lotNo.toUpperCase() === code);
    if (materialLot) return { kind: "material", item: materialLot };
    const requisition = d.requisitions.find((item) => item.id === code);
    if (requisition) return { kind: "requisition", item: requisition };
    const transfer = d.transfers.find((item) => item.id === code);
    if (transfer) return { kind: "transfer", item: transfer };
    const mold = d.molds.find((item) => item.id === code);
    if (mold) return { kind: "mold", item: mold };
    return null;
  }

  // ล็อตต้นทางหนึ่งขั้นก่อนหน้าของล็อต WIP
  const parentLotIds = (d, lot) => (lot.sources || []).filter((source) => source.lotId).map((source) => source.lotId);
  const childLots = (d, lotId) => d.lots.filter((lot) => (lot.sources || []).some((source) => source.lotId === lotId));

  // ต้นไม้ย้อนกลับ: จากล็อตลงไปถึงล็อตวัตถุดิบที่ใช้
  function backwardTree(d, lotId, depth = 0) {
    const lot = d.lots.find((item) => item.id === lotId);
    if (!lot || depth > 6) return null;
    const children = parentLotIds(d, lot).map((id) => backwardTree(d, id, depth + 1)).filter(Boolean);
    if (lot.stage === "mixing") {
      const reqId = lot.sources.find((source) => source.type === "requisition")?.id;
      const requisition = d.requisitions.find((item) => item.id === reqId);
      if (requisition) {
        // ล็อตต่อชุดผสม: กิโลของแต่ละล็อตวัตถุดิบ = ของทั้งใบ ÷ จำนวนชุด · ล็อตเดิมทั้งใบตามเดิม
        const share = (kg) => (rules().isBatchLot(lot) && typeof kg === "number" ? rules().shareKg(kg, 1, Number(requisition.batches) || 1) : kg);
        children.push({
          kind: "requisition", id: requisition.id, item: requisition,
          children: requisition.lines.map((line) => ({ kind: "material", id: line.lotNo, item: d.materialLots.find((item) => item.lotNo === line.lotNo), kg: share(line.actualKg), children: [] })),
        });
      }
    }
    return { kind: "lot", id: lot.id, item: lot, children };
  }

  // ต้นไม้ไปข้างหน้า: ทุกล็อตและกล่องปลายทางที่ใช้ล็อตนี้หรือล็อตวัตถุดิบนี้
  function forwardTree(d, start) {
    const fromLot = (lot, depth) => {
      if (depth > 6) return null;
      const children = childLots(d, lot.id).map((child) => fromLot(child, depth + 1)).filter(Boolean);
      d.fgBoxes.filter((box) => box.lotId === lot.id).forEach((box) => children.push({ kind: "box", id: box.id, item: box, children: [] }));
      return { kind: "lot", id: lot.id, item: lot, children };
    };
    if (start.kind === "material") {
      const requisitions = d.requisitions.filter((requisition) => requisition.lines.some((line) => line.lotNo === start.item.lotNo));
      return {
        kind: "material", id: start.item.lotNo, item: start.item,
        children: requisitions.map((requisition) => {
          // ใบเบิกหนึ่งใบมีล็อตผสมได้หลายล็อต (ชุดละล็อต)
          return { kind: "requisition", id: requisition.id, item: requisition, children: rules().mixingLotsOf(requisition, rules().startedLots(d)).map((lot) => fromLot(lot, 0)) };
        }),
      };
    }
    return fromLot(start.item, 0);
  }

  // เป้าหมายอัตราได้ของดีต่อสถานี (%) และรวม 4 ขั้นตอน
  const YIELD_TARGET = Object.freeze({ mixing: 99, extrusion: 97, curing: 98, finishing: 99, overall: 95 });
  // งานค้างของแต่ละสถานี (สายการผลิตบนหน้าภาพรวมและหน้าส่งมอบ WIP) · transferable(lot) = จำนวนที่ล็อตส่งต่อได้ตอนนี้ (actions.transferableQty)
  // ready รวมล็อตที่ผ่านของสถานีก่อนหน้าที่ตากครบและยังเหลือ (หยิบได้เลย ไม่มีใบส่งมอบ · 20270309010000) และขั้นที่ค้างของสถานีนั้น
  // held กักรอตัดสิน · resting กำลังตาก (ห้องผสม) · incoming ใบส่งมอบที่รอรับ · ready รับแล้วยังใช้ไม่หมด (ห้องผสม = ชุดผสมของใบเบิกที่จ่ายครบที่ยังรอผสม) · sendable ล็อตที่พร้อมส่งต่อ
  function stationBacklog(d, now, transferable) {
    const { STAGES, PREV_STAGE, mixableRequisitions, waitingBatches, startedLots } = rules();
    const started = startedLots(d);
    return STAGES.map((stage) => {
      const open = (d.openLots ?? []).filter((lot) => lot.stage === stage);
      const lots = d.lots.filter((lot) => lot.stage === stage);
      const inbound = d.transfers.filter((transfer) => transfer.to === stage);
      return {
        stage, lots,
        held: lots.filter((lot) => lot.qc === "hold").length,
        resting: stage === "mixing" ? [...lots, ...open].filter((lot) => lot.readyAt > now).length : 0,
        incoming: inbound.filter((transfer) => transfer.status === "in_transit").length,
        ready: open.filter((lot) => !(lot.readyAt > now)).length + (stage === "mixing" ? mixableRequisitions(d).reduce((sum, requisition) => sum + waitingBatches(requisition, started).length, 0)
          : inbound.filter((transfer) => transfer.status === "received" && transfer.remaining > 0.0001).length + d.lots.filter((lot) => lot.stage === PREV_STAGE[stage] && transferable(lot) > 0).length),
        sendable: lots.filter((lot) => transferable(lot) > 0).length,
      };
    });
  }

  const api = { buildAlerts, YIELD_TARGET, stationBacklog, scanCodeOf, lookupCode, parentLotIds, childLots, backwardTree, forwardTree };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MNP_RUBBERFLOW_DERIVE = api;
})(typeof window !== "undefined" ? window : globalThis);
