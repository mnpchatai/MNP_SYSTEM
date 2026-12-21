// ชุดสาธิตปริมาณมากสำหรับกระดานสถานะ / ผังสายการผลิต (harness ?flowscale=N · ไม่ถูกเผยแพร่กับ Pilot) — เติมใบสั่งผลิตสมมติ N ใบพร้อมงานทุกแผนก ลงในข้อมูล BOM ของ ?bomdemo=1
// ข้อมูลสมมติทั้งหมด (ลูกค้า สินค้า ตัวเลข) สร้างแบบกำหนดผลได้ (ตัวสุ่มคงที่) · ฟังก์ชันนี้ถูกฉีดเป็นซอร์สไปกับสคริปต์ของเบราว์เซอร์ (mockSupabaseScript) จึงต้องไม่อ้างตัวแปรภายนอกใด ๆ
// แต่ละใบ: ST 2 งาน · RB 1 งาน (ล็อตตรวจที่ SR / QA: รอรับ · อยู่ในคลัง · กัก) · GR 2 งานพร้อมขั้นตอนและผลรายวัน · PT / BG บางใบ · PK 1 งาน (รับงานที่ส่งมาแล้วบางส่วน) · WH ตามใบ
// กำหนดส่งเข้าคลังกระจาย -6 ถึง +64 วัน (บางใบเลยกำหนด) · งานพักบางงาน · GR ที่ทำครบรอส่งให้ PK บางงาน = ครบทุกสถานะ
export function addFlowDemo(d, now, scale) {
  const DAY = 86400000;
  let seed = 20261221;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const day = (ms) => new Date(ms + 7 * 3600000).toISOString().slice(0, 10);
  const fg = (d.items ?? []).find((item) => item.kind === "FG")?.code ?? "DEMO-FG";
  const customers = ["ลูกค้าสาธิต ญี่ปุ่น", "ลูกค้าสาธิต เกาหลี", "ลูกค้าสาธิต ออสเตรเลีย", "บริษัท สาธิตยานยนต์ไทย จำกัด (มหาชน)", "Demo Precision Parts Co., Ltd.", "ลูกค้าสาธิต เบลเยียม"];
  const parts = [["SE-FLOW-A", "ปลอกห่วงฮูล่า HL-24 สาธิต"], ["SE-FLOW-B", "แกนหางตอปิโดสาธิต"], ["SE-FLOW-C", "ลูกตอปิโดสาธิต"], ["SE-FLOW-D", "ปีกหางสาธิต"]];
  const grSteps = ["GR-01", "GR-04", "GR-05", "GR-06", "GR-09"];
  const pkSteps = ["PK-01", "PK-02", "PK-03"];
  const rows = (name) => { d[name] ??= []; return d[name]; };
  const jobs = rows("jobs");
  const make = (order, no, fields) => {
    const job = { id: `FJ-${order.id}-${no}`, orderId: order.id, dept: "GR", itemCode: "", name: "", kind: "SE", uom: "pcs", qtyPlanned: 0, qtyRequired: 0, stockCounted: null, qtyDone: 0, qtyReject: 0, dueAt: order.whDue, status: "queued", externalRef: null, fgCodes: [fg], createdAt: order.createdAt, reports: [], ...fields };
    job.qtyRequired = job.qtyPlanned;
    jobs.push(job);
    return job;
  };
  // งานที่มีขั้นตอน: progress = ส่วนของแต่ละขั้น (0–1) ขั้นถัดไปไม่เกินขั้นก่อนหน้า · qtyDone = ยอดดีของขั้นสุดท้าย
  const stepped = (order, job, codes, progress) => {
    rows("grPlans").push({ jobId: job.id, orderId: order.id, steps: codes.map((code) => ({ code, qtyTarget: job.qtyPlanned })), createdBy: "ข้อมูลสาธิต", createdAt: order.createdAt, updatedBy: "ข้อมูลสาธิต", updatedAt: order.createdAt });
    let previous = 1;
    codes.forEach((code, index) => {
      const part = Math.min(previous, progress[index] ?? 0);
      previous = part;
      const good = Math.round(job.qtyPlanned * part);
      if (good <= 0) return;
      const reject = rnd() < 0.3 ? Math.ceil(job.qtyPlanned * 0.02) : 0;
      rows("grRecords").push({ id: `FR-${job.id}-${code}`, jobId: job.id, orderId: order.id, itemCode: job.itemCode, stepCode: code, workDate: day(now - (codes.length - index) * DAY * 0.5), workerId: "FW-1", workerName: "พนักงานสาธิต", hours: 4, people: 1, good, reject, reason: reject ? "ขนาดไม่ได้" : null, note: "", status: "active", voidReason: null, edits: [], createdBy: "ข้อมูลสาธิต", createdById: "FW-1", createdAt: now - DAY, updatedBy: null, updatedAt: null });
      job.qtyReject += reject;
      if (index === codes.length - 1) job.qtyDone = good;
    });
    job.status = job.qtyDone >= job.qtyPlanned ? "done" : (job.qtyDone > 0 || rows("grRecords").some((row) => row.jobId === job.id)) ? "in_progress" : "queued";
  };
  const send = (order, job, qty, status, toDept, fromDept) => {
    if (qty <= 0) return;
    rows("grHandovers").push({ id: `FH-${job.id}`, jobId: job.id, orderId: order.id, itemCode: job.itemCode, qty, status, note: "", fromDept, toDept, sentBy: "ข้อมูลสาธิต", sentAt: now - DAY / 2, receivedBy: status === "received" ? "ข้อมูลสาธิต" : null, receivedAt: status === "received" ? now - DAY / 3 : null, cancelledBy: null, cancelledAt: null, cancelReason: null, moves: [{ kind: "send", at: now - DAY / 2, by: "ข้อมูลสาธิต", note: "" }] });
  };
  for (let i = 1; i <= scale; i += 1) {
    const id = `FLOW-${String(i).padStart(4, "0")}`;
    const qty = 20 + Math.floor(rnd() * 80);
    const stage = rnd();
    const order = {
      id, customer: pick(customers), country: "Thailand", orderType: "SA", orderedAt: now - (8 + rnd() * 20) * DAY, whDue: now + (rnd() * 70 - 6) * DAY, due: {}, dueDefaults: [], revision: 0,
      status: stage < 0.2 ? "released" : "in_progress", items: [{ fgCode: fg, qty, colorSet: "A", note: "" }], explosion: [], stockCounts: {}, createdAt: now - 20 * DAY, releasedAt: now - 18 * DAY,
    };
    rows("orders").push(order);
    // ST: จ่ายของให้แผนกผลิต
    for (let k = 1; k <= 2; k += 1) {
      const planned = 10 * k + Math.floor(rnd() * 10);
      make(order, `ST${k}`, { dept: "ST", kind: "PURCHASED", itemCode: `P-FLOW-${k}`, name: `ของซื้อสาธิต ${k}`, uom: "pcs", qtyPlanned: planned, qtyDone: stage < 0.2 ? 0 : Math.round(planned * Math.min(1, stage * 1.4)), status: stage > 0.75 ? "done" : "queued" });
    }
    // RB + ล็อตที่ SR รับและ QA ตรวจ
    const rb = make(order, "RB", { dept: "RB", kind: "RB", itemCode: "RB-FLOW-1", name: "เส้นยางสาธิต", uom: "rod", qtyPlanned: qty, qtyDone: Math.round(qty * Math.min(1, stage * 1.3)) });
    if (stage >= 0.2) {
      const lotStatus = rnd() < 0.12 ? "held" : rnd() < 0.2 ? "pending" : "stored";
      rows("rodLots").push({ id: `FL-${id}`, lotNo: `FN-FLOW-${i}`, itemCode: rb.itemCode, orderId: id, jobNo: rb.id, woNo: "", recipeCode: "", uom: "rod", qtySent: rb.qtyDone, status: lotStatus, qtyReceived: lotStatus === "pending" ? 0 : rb.qtyDone, qc: null, receivedBy: "ข้อมูลสาธิต", receivedAt: now - DAY, decision: null, decisionNote: null, decidedBy: null, decidedAt: null, location: "A-01", source: "order", sourceNote: null, createdAt: now - DAY });
    }
    // GR: สองงาน ขั้นตอนต่างกัน · บางงานทำครบรอส่งให้ PK · บางงานพัก
    for (let k = 0; k < 2; k += 1) {
      const [code, name] = parts[(i + k) % parts.length];
      const planned = Math.max(10, Math.round(qty * (k + 1)));
      const job = make(order, `GR${k}`, { dept: "GR", itemCode: `${code}-${i % 7}`, name: `${name} ${i % 7}`, qtyPlanned: planned });
      const done = stage > 0.55 && k === 0 && rnd() < 0.5;
      const base = stage < 0.2 ? 0 : done ? 1 : stage * 0.9;
      stepped(order, job, grSteps, grSteps.map((_, index) => (base <= 0 ? 0 : Math.max(0, base - index * 0.12))));
      if (rnd() < 0.06) { job.status = "hold"; job.reports.push({ at: now - DAY, by: "ข้อมูลสาธิต", good: 0, reject: 0, note: "รอซ่อมแม่พิมพ์ตัด", kind: "hold" }); }
      if (job.qtyDone > 0) { send(order, job, rnd() < 0.5 ? job.qtyDone : Math.floor(job.qtyDone / 2), rnd() < 0.5 ? "sent" : "received", "PK", "GR"); }
    }
    // PT / BG: บางใบ
    for (const dept of ["PT", "BG"]) {
      if (rnd() < 0.5) continue;
      const job = make(order, dept, { dept, kind: dept, itemCode: `${dept}-FLOW`, name: `${dept === "PT" ? "ชิ้นพลาสติก" : "กระเป๋า"}สาธิต`, qtyPlanned: qty });
      stepped(order, job, [dept === "PT" ? "PT-01" : "BG-02"], [stage < 0.25 ? 0 : Math.min(1, stage * 1.2)]);
      send(order, job, job.qtyDone, rnd() < 0.5 ? "sent" : "received", "PK", dept);
    }
    // PK: ประกอบจากงานที่รับมา · ส่งให้ WH บางส่วน
    const pk = make(order, "PK", { dept: "PK", kind: "FG", itemCode: fg, name: "ชุดสินค้าสาธิต", uom: "set", qtyPlanned: qty });
    const pkBase = stage < 0.4 ? 0 : Math.min(1, (stage - 0.35) * 1.5);
    stepped(order, pk, pkSteps, pkSteps.map((_, index) => (pkBase <= 0 ? 0 : Math.max(0, pkBase - index * 0.1))));
    if (pk.qtyDone > 0) {
      send(order, pk, Math.floor(pk.qtyDone * 0.7), "sent", "WH", "PK");
      if (stage > 0.8) rows("fgMoves").push({ id: `FM-${id}`, orderId: id, fgCode: fg, kind: "receive", qty: Math.floor(pk.qtyDone * 0.4), note: "", at: now - DAY / 4, by: "ข้อมูลสาธิต" });
    }
  }
}
