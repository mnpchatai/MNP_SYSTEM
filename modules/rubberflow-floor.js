// RubberFlow MES (แผนก RB โหมดทดสอบ) — งานหน้าเครื่อง: รายการงานที่ต้องทำ ช่องของแต่ละขั้น ค่าที่เติมให้ การตรวจ และคำสั่งบันทึก
// ใช้ร่วมกันสองหน้า: "งานของฉัน" (พนักงาน) และตารางบันทึกหลายล็อต (หัวหน้า RB) ที่ modules/rubberflow-pages-floor.js · spec: docs/specs/rubberflow-floor.md
// ไม่มี DOM/Supabase เทสต์ด้วย node --test (scripts/tests/rubberflow-floor.test.mjs) · โหลดหลัง modules/rubberflow-rules.js
//
// งาน (job) = ขั้นถัดไปของหนึ่งชุดผสม / หนึ่งล็อต / หนึ่งใบส่งมอบเดิม คำนวณจากข้อมูลทุกครั้ง ไม่เก็บแยก
// job.key มีขั้นอยู่ด้วย (ของ|ขั้น): ฟอร์มที่เปิดไว้สำหรับขั้น 1 จึงหาขั้น 2 ของชุดเดียวกันไม่เจอ และบันทึกค่าไปลงผิดขั้นไม่ได้
// ร่าง (draft) = { values, touched } ค่าที่ผู้ใช้แตะแล้วอยู่ใน values · ช่องที่ยังไม่แตะใช้ค่าที่เติมให้ (defaults) และส่งชื่อช่องไปใน auto[]
(function (root) {
  const rules = () => root.MNP_RUBBERFLOW_RULES;
  const STATUS = Object.freeze(["rush", "ready", "rest", "hold"]);
  const GROUP_LABEL = Object.freeze({ rush: "ทำต่อทันที", ready: "พร้อมทำ", rest: "กำลังตาก", hold: "กักรอ QC" });
  // สาเหตุของเสียที่ให้กดเลือก (เจ้าของยืนยัน 2026-12-24) · อื่น ๆ = พิมพ์เอง
  const SCRAP_REASONS = Object.freeze(["ฟองอากาศ", "ยางไม่เต็มแบบ", "ยางไหม้", "ผิดขนาด", "ปนเปื้อน"]);
  const OTHER = "อื่น ๆ";
  const OPEN_WO = Object.freeze(["released", "in_progress", "on_hold"]);
  const blank = (value) => value === undefined || value === null || String(value).trim() === "";
  const round = (value) => +Number(value).toFixed(3);
  // เครื่องหมายจุลภาคบนแป้นตัวเลขมือถือ = จุดทศนิยม
  const numberOf = (value) => (blank(value) ? null : Number(String(value).trim().replace(",", ".")));
  const same = (a, b) => Math.abs(Number(a) - Number(b)) < 1e-9;

  // ---------- รายการงาน ----------
  // opts.itemName(รหัสยาง) = ชื่อยางจาก BOM (ไม่มี = รหัส) · opts.salesStopped(wo) = WO ที่ยกเลิกแต่ให้ทำขั้นตกแต่งให้จบ
  // opts.linked(wo) = WO ที่มาจากงาน RB ของ BOM (ผลผ่านเลือกส่งเข้าคลังยางเส้นยาว SR ได้)
  function jobsOf(data, now, opts = {}) {
    const R = rules();
    const orders = new Map((data?.orders ?? []).map((order) => [order.id, order]));
    const out = [];
    const push = (job) => {
      const order = job.order;
      const code = R.orderItemCode(order);
      const waiting = job.qc === "hold" ? "hold" : job.readyAt > now ? "rest" : job.next ? "rush" : "ready";
      out.push({
        ...job, key: `${job.key}|${job.keyStep ?? job.step}`, status: waiting, itemCode: code, name: opts.itemName?.(code) || code || order.recipeId || "-",
        urgent: order.priority === "urgent", due: Number(order.dueDate) || Infinity, since: Math.max(Number(job.since) || 0, Number(job.readyAt) || 0),
      });
    };
    const openFor = (orderId, stage) => {
      const order = orders.get(orderId);
      if (!order) return null;
      return OPEN_WO.includes(order.status) || (stage === "finishing" && order.status === "cancelled" && opts.salesStopped?.(order) === true) ? order : null;
    };
    const started = R.startedLots(data);

    // ผสม: ชุดที่ยังไม่เริ่มของใบเบิกที่จ่ายครบ และชุดที่ค้างขั้น
    for (const requisition of data?.requisitions ?? []) {
      const order = openFor(requisition.orderId, "mixing");
      if (!order || requisition.status !== "issued") continue;
      const recipe = R.recipeOf(data.recipes, requisition.recipeId, requisition.recipeRevision);
      if (!recipe) continue;
      const batches = Number(requisition.batches) || 1;
      for (const { batchNo, lot } of R.requisitionBatches(requisition, started)) {
        if (lot && !R.inProgress(lot)) continue;
        const stage = R.nextMixStage(recipe, lot);
        if (stage === null) continue;
        const done = lot?.params?.stages ?? [];
        const lastAt = Number(done.at(-1)?.at) || 0;
        const track = R.recipeSteps(recipe);
        push({
          key: `mx:${requisition.id}:${batchNo}`, station: "mixing", step: `mix${stage}`, mixStage: stage, label: stage === 0 ? "เตรียมวัตถุดิบ" : `ผสมขั้น ${stage}`,
          order, recipe, requisition, batchNo, batches, lot: lot ?? null, ref: lot?.id ?? requisition.id, qty: round(R.issuedPerBatchKg(requisition)), uom: "kg", max: R.issuedPerBatchKg(requisition),
          final: stage === track.at(-1), track: track.map((id) => (id === 0 ? "เตรียม" : `ขั้น ${id}`)), at: track.indexOf(stage), done,
          readyAt: Number(lot?.readyAt) || 0, next: Boolean(lot) && R.stageRest(recipe, Number(done.at(-1)?.stage)) === 0, since: lot ? lastAt : Number(requisition.issuedAt ?? requisition.createdAt) || 0, qc: null,
        });
      }
    }

    // ฉีด อบ ตกแต่ง: ล็อตที่ผ่านของสถานีก่อนหน้า (หยิบได้เลย) ใบส่งมอบเดิมที่ยังเหลือ และล็อตอบที่ค้างขั้น HCM
    const nextStation = (station, order, source) => {
      if (station === "extrusion") return { step: "extrude", label: "ฉีดขึ้นรูป", track: [], at: 0 };
      if (station === "finishing") return { step: "finish", label: "ตกแต่งและส่งมอบ", track: [], at: 0, linked: Boolean(opts.linked ? opts.linked(order) : order.sourceJobId), stopped: order.status === "cancelled" };
      // เส้นทางอบจากใบมาตรฐาน · ยังไม่มีใบ หรือต้องเลือกสีก่อน = รู้เมื่อเลือกในฟอร์ม (curePlan) · keyStep คงที่: ใบที่เพิ่งอนุมัติระหว่างกรอกไม่ทำให้ฟอร์มที่เปิดอยู่ปิด
      const steps = R.cureRouteFor(data, order)?.steps ?? [];
      return { step: steps[0] ? `cure-${steps[0]}` : "cure", keyStep: "cure", label: steps[0] ? `อบ ${R.cureMethodOf(steps[0]).label}` : "อบยาง", track: steps.length > 1 ? steps.map((id) => R.cureMethodOf(id).label) : [], at: 0, source };
    };
    for (const lot of data?.lots ?? []) {
      const station = R.NEXT_STAGE[lot.stage];
      if (!station || !["pass", "hold"].includes(lot.qc)) continue;
      const qty = round((Number(lot.goodQty) || 0) - (Number(lot.transferredQty) || 0));
      const order = openFor(lot.orderId, station);
      if (!(qty > 0.0001) || !order) continue;
      const last = lot.stage === "mixing" ? (lot.params?.stages ?? []).at(-1) : null;
      const recipe = lot.stage === "mixing" ? R.recipeOf(data.recipes, lot.recipeId ?? order.recipeId, order.recipeRevision) : null;
      push({
        key: `lot:${lot.id}`, station, ...nextStation(station, order), order, lot, sourceLot: lot.id, ref: lot.id, batchNo: R.isBatchLot(lot) ? lot.params.batchNo : null, batches: null, qty, uom: lot.uom, max: qty, final: true, done: [],
        readyAt: Number(lot.readyAt) || 0, since: R.lotDoneAt(lot), qc: lot.qc, holdReasons: lot.holdReasons ?? [],
        // ขั้นสุดท้ายของผสมที่สูตรไม่ให้ตาก (0 ชม.) = ต้องฉีดต่อทันที
        next: lot.stage === "mixing" && last?.at !== undefined && Boolean(recipe) && R.hasStageRest(recipe) && R.stageRest(recipe, Number(last.stage)) === 0,
      });
    }
    for (const transfer of data?.transfers ?? []) {
      if (transfer.status !== "received" || !(Number(transfer.remaining) > 0.0001)) continue;
      const order = openFor(transfer.orderId, transfer.to);
      if (!order || !["extrusion", "curing", "finishing"].includes(transfer.to)) continue;
      const qty = round(transfer.remaining);
      push({ key: `tr:${transfer.id}`, station: transfer.to, ...nextStation(transfer.to, order), order, lot: null, transferId: transfer.id, ref: transfer.lotId, note: transfer.id, batchNo: null, batches: null, qty, uom: transfer.uom, max: qty, final: true, done: [], readyAt: 0, since: Number(transfer.receivedAt ?? transfer.createdAt) || 0, qc: null, next: false });
    }
    for (const lot of data?.openLots ?? []) {
      if (lot.stage !== "curing") continue;
      const order = openFor(lot.orderId, "curing");
      const done = R.cureStepsOf(lot);
      if (!order || !done.length) continue;
      const qty = Number(lot.sources?.[0]?.qty) || 0;
      push({
        key: `cu:${lot.id}`, station: "curing", step: "cure-hcm", label: "อบ HCM", track: ["Oven", "HCM"], at: 1, order, lot, openLot: lot.id, ref: lot.id, batchNo: null, batches: null,
        qty, uom: lot.uom, max: qty, final: true, done, readyAt: 0, since: Number(done.at(-1)?.at) || 0, qc: null, next: true,
      });
    }
    return sortJobs(out);
  }

  // ทำต่อทันที (รอนานสุดก่อน) → พร้อมทำ (ด่วนก่อน แล้วตามกำหนดส่ง) → กำลังตาก (ใกล้ครบก่อน) → กักรอ QC
  const sortJobs = (jobs) => [...jobs].sort((a, b) => STATUS.indexOf(a.status) - STATUS.indexOf(b.status)
    || (a.status === "rest" ? a.readyAt - b.readyAt : a.status === "rush" ? a.since - b.since : Number(b.urgent) - Number(a.urgent) || a.due - b.due || a.since - b.since)
    || (a.key < b.key ? -1 : 1));
  // คีย์ที่ไม่อยู่ในคิวแล้ว แต่ของชิ้นเดิมไปอยู่ขั้นอื่น = มีคนบันทึกขั้นนั้นแล้ว
  const movedOn = (jobs, key) => { const item = `${String(key).split("|")[0]}|`; return jobs.some((job) => job.key !== key && job.key.startsWith(item)); };
  const canStart = (job) => job.status === "rush" || job.status === "ready";
  const readyCount = (jobs, station = null) => jobs.filter((job) => canStart(job) && (!station || job.station === station)).length;
  const groupsOf = (jobs) => STATUS.map((id) => ({ id, label: GROUP_LABEL[id], jobs: jobs.filter((job) => job.status === id) })).filter((group) => group.jobs.length);

  // ผลตัดสินของล็อตตกแต่ง = qcResult หรือ qcResult:ปลายทาง · ต้องเลือกเอง (20261207010000)
  // linked = WO ที่มาจากงาน RB ของ BOM (เข้าคลัง SR ได้) · stopped = WO ที่ยกเลิกแล้วให้ทำต่อให้จบ (20261227010000): ส่งลูกค้าไม่ได้
  const resultOptions = (linked, stopped = false) => [
    ...(linked ? [{ value: "pass:sr", label: stopped ? "ผ่าน ส่งเข้าคลังยางเส้นยาว (SR) เป็นสต็อกกลาง" : "ผ่าน ส่งเข้าคลังยางเส้นยาว (SR)" }] : []),
    ...(stopped ? [] : [{ value: "pass:customer", label: "ผ่าน ส่งลูกค้าผ่านคลังสินค้าสำเร็จรูป (WH)" }]),
    { value: "hold", label: "กักรอ QC" },
  ];

  // ---------- ใบมาตรฐานของงาน ----------
  // สถานีของใบที่งานนี้ใช้ · สีที่เลือกในฟอร์มอยู่ที่ draft.values.std (id ของใบ) ก่อนฐานข้อมูลจำไว้กับใบสั่งผลิต
  const pickOf = (draft) => draft?.values?.std || undefined;
  // ใบที่เลือกไว้ถูกแทนระหว่างกรอก = ใบใหม่ของสีเดิม · ขั้น HCM ตั้งต้นด้วยสีของใบที่ล็อตนั้นใช้ตอนอบ Oven (รหัสอาจเพิ่งมีใบหลายสีหลังจากนั้น)
  function choiceOf(job, draft, data) {
    const R = rules();
    const pick = pickOf(draft);
    const found = R.standardFor(data, job.order, pick);
    if (found.choices.length < 2 || found.choices.some((row) => row.id === pick)) return found;
    const used = pick ?? (job.openLot ? R.cureStepsOf(job.lot)[0]?.std?.id : undefined);
    const color = R.nameKey((data?.standards ?? []).find((row) => row.id === used)?.color);
    const sheet = color ? found.choices.find((row) => R.nameKey(row.color) === color) : null;
    return sheet ? { ...found, sheet, needColor: false } : found;
  }
  // เส้นทางอบของฟอร์มนี้: { method, twoStep, asks (ยังไม่มีใบ ผู้บันทึกเลือกเอง) }
  function curePlan(job, draft, data) {
    const R = rules();
    if (job.openLot) return { method: "hcm", twoStep: true, asks: false };
    const { sheet, needColor } = choiceOf(job, draft, data);
    const route = sheet ? R.cureRouteFor(data, job.order, sheet.id) : needColor ? null : R.cureRouteOf(draft?.values?.route);
    return { method: route?.steps[0] ?? "", twoStep: (route?.steps.length ?? 0) > 1, asks: !sheet && !needColor };
  }
  // มาตรฐานที่ฟอร์มใช้: { sheet, choices, needColor, std { id, rev, spec } | null, settings [{ label, text }], before [{ label, text }] (เตรียมก่อนฉีด), notes [] (ผสมขั้น 1–2) }
  // งานตกแต่งไม่มีใบ (null) · ผสมไม่บังคับเลือกสี
  function standardOf(job, draft, data) {
    const R = rules();
    if (job.station === "finishing") return null;
    const { sheet, choices, needColor } = choiceOf(job, draft, data);
    const part = job.station === "curing" ? curePlan(job, draft, data).method : job.station;
    const values = sheet?.values ?? {};
    const out = { sheet, choices, needColor, std: null, settings: [], before: [], notes: [] };
    if (job.station === "mixing") return { ...out, notes: job.mixStage === 1 || job.mixStage === 2 ? values.mix?.notes ?? [] : [] };
    return { ...out, std: part ? R.standardRef(data, job.order, part, sheet?.id) : null, settings: part ? R.standardSettings(values, part) : [], before: part === "extrusion" ? R.standardSettings(values, "step3") : [] };
  }
  // ใบที่ฟอร์มกำลังแสดง: เปลี่ยนใบหรือ Rev. ระหว่างกรอก = ต้องดูค่าใหม่ก่อนบันทึก
  const stdTag = (job, draft, data) => { const std = standardOf(job, draft, data)?.std; return std ? `${std.id}|${std.rev}` : ""; };

  // ---------- ช่องของหนึ่งขั้น ----------
  // field: { k, label, unit, std, tol, by (ก้าวของปุ่ม − +), big, optional, extra (ค่าเสริม ซ่อนใน "ค่าอื่น"), options, fill (ค่าที่เติมให้ที่ไม่ใช่ค่ามาตรฐาน), max, measured }
  // pair = ช่วงของใบมาตรฐานที่ไม่ใช่ค่าเดียว { min, max } · picks = ใบให้เลือกได้หลายค่า (รอบเครื่อง) · cab = ตู้ของ HCM (หน้าฟอร์มวาดเป็นแผงเครื่อง)
  // ยอดงานดี ของเสีย และขนาดที่วัดได้ไม่มีค่าที่เติมให้เสมอ
  // env: { molds, shift, machine(station) } ค่าของอุปกรณ์นี้ (กะตามเวลา เครื่องที่ใช้ล่าสุด)
  function fieldsOf(job, draft, data, env = {}) {
    const R = rules();
    const unit = R.unitText ? R.unitText(job.uom) : job.uom;
    const out = [];
    const number = (k, label, unitLabel, more = {}) => out.push({ k, label, unit: unitLabel, kind: "number", by: 1, ...more });
    const choice = (k, label, options, more = {}) => out.push({ k, label, unit: "", kind: "choice", options, ...more });
    const amounts = (goodLabel, goodUnit) => {
      number("goodQty", goodLabel, goodUnit, { big: true, amount: true });
      number("scrapQty", "ของเสีย", goodUnit, { optional: true, amount: true, big: true });
      if (Number(numberOf(draft?.values?.scrapQty)) > 0) {
        choice("scrapReason", "สาเหตุของเสีย", [...SCRAP_REASONS, OTHER].map((text) => ({ value: text, label: text })));
        if (draft.values.scrapReason === OTHER) out.push({ k: "scrapOther", label: "ระบุสาเหตุ", unit: "", kind: "text", maxLength: 200 });
      }
    };
    const machines = (options, label, k = "machine") => choice(k, label, options, { fill: options.some((row) => row.value === env.machine?.(job.station)) ? env.machine(job.station) : options.length === 1 ? options[0].value : "", device: true });
    const tools = (kind) => (data?.molds ?? []).filter((mold) => (kind === "die" ? mold.kind === "die" : mold.kind !== "die")).map((mold) => ({ value: mold.id, label: `${mold.id} · ${mold.name}` }));
    const plain = (list) => list.map((text) => ({ value: text, label: text }));
    // ค่าของใบมาตรฐาน → ช่อง: ค่าเดียวเติมให้ (fill = false: ค่าที่ต้องวัดเอง) · ช่วงไม่เติม · ยังไม่มีค่าเผื่อ = ไม่กัก
    const fromPair = (pair, fill = true) => (!pair ? {} : pair.min !== undefined ? { pair } : { [fill ? "std" : "spec"]: pair.target, ...(pair.tol === undefined ? {} : { tol: pair.tol }) });
    const standard = ["extrusion", "curing"].includes(job.station) ? standardOf(job, draft, data) : null;
    // รหัสที่มีใบหลายสี: ช่องสีอยู่ทุกครั้ง เติมสีที่จำไว้ให้ เลือกผิดล็อตก่อนจึงแก้ได้ที่ล็อตถัดไป
    const colorChoice = () => { if (standard.choices.length > 1) choice("std", "สีของยาง", standard.choices.map((row) => ({ value: row.id, label: row.color })), { fill: standard.sheet?.id ?? "" }); };

    if (job.station === "mixing") {
      const standard = R.recipeStage(job.recipe, job.mixStage) ?? {};
      const label = { mixerTemp: "อุณหภูมิเครื่องผสม", dumpTemp: "อุณหภูมิปล่อยยาง", mixMin: job.mixStage === 0 ? "เวลาเตรียม" : "เวลาผสม" };
      for (const key of R.mixKeys(job.mixStage)) {
        number(key, label[key], key === "mixMin" ? "นาที" : "°C", { by: key === "mixMin" ? 0.5 : 1, ...(blank(standard[key]) ? {} : { std: Number(standard[key]) }), ...(key === "dumpTemp" && !blank(standard[key]) ? { tol: Number(job.recipe.dumpTol) || 0 } : {}) });
      }
      if (job.final) amounts("ยางที่ได้", "kg");
      machines(plain(R.MACHINES.mixing), "เครื่องผสม");
    } else if (job.station === "extrusion") {
      colorChoice();
      number("useQty", "ยางที่ใช้", unit, { fill: String(job.max), max: job.max, by: 1 });
      const spec = standard.std?.spec;
      if (!standard.needColor) {
        const rpm = spec?.rpm ?? [];
        number("rpm", "รอบเครื่อง", "RPM", { by: 10, ...(rpm.length === 1 ? { std: rpm[0] } : rpm.length ? { picks: rpm } : { optional: true }) });
        // ขนาดยางดิบ: มีใบ = ช่องที่ใบกำหนด · ยังไม่มีใบ = ตามรูปทรงของรหัสยาง (รหัสที่ไม่บอกรูปทรงอยู่ใน "ค่าอื่น")
        const shape = R.STD_SHAPES[R.stdCode(R.orderItemCode(job.order)).type]?.raw ?? [];
        for (const field of R.STD_RAW) {
          const pair = spec?.[field.param];
          if (spec ? pair : shape.includes(field.id)) number(field.param, field.name, field.unit, { by: 0.1, measured: true, ...(pair ? fromPair(pair, false) : { optional: true }) });
          else if (!spec && !shape.length) number(field.param, field.name, field.unit, { by: 0.1, measured: true, optional: true, extra: true });
        }
      }
      const weight = R.SPECS.extrusion.weightPerM;
      number("weightPerM", weight.label, weight.unit, { by: 1, optional: true, extra: true, measured: true });
      amounts("งานดี", R.unitText ? R.unitText(job.order.uom) : job.order.uom);
      number("reworkKg", "ยางหมุนเวียนที่ผสมเพิ่ม", "kg", { optional: true, extra: true, by: 0.5 });
      choice("dieId", "หัวดาย", tools("die"), { fill: env.machine?.("die") || (tools("die").length === 1 ? tools("die")[0].value : ""), device: true });
      machines(plain(R.MACHINES.extrusion), "เครื่องฉีด");
    } else if (job.station === "curing") {
      const plan = curePlan(job, draft, data);
      colorChoice();
      if (plan.asks) choice("route", "วิธีอบ", R.CURE_ROUTES.map((row) => ({ value: row.id, label: row.label })));
      if (!job.openLot) number("useQty", "จำนวนที่เข้าอบ", unit, { fill: String(job.max), max: job.max });
      const spec = standard.std?.spec;
      if (plan.method === "oven") for (const key of R.cureKeys("oven")) number(key, R.cureField("oven", key).label, R.cureField("oven", key).unit, fromPair(spec?.[key]));
      if (plan.method === "hcm") {
        for (const cab of R.HCM_CABINETS) {
          const row = spec?.cabinets?.[cab - 1];
          number(`t${cab}`, `อุณหภูมิตู้ ${cab}`, "°C", { cab, ...fromPair(row?.temp) });
          number(`s${cab}`, `สายพานตู้ ${cab}`, "", { cab, by: 0.1, ...(row?.speed === undefined ? {} : { std: row.speed }) });
        }
      }
      if (!plan.twoStep || job.openLot) amounts("งานดี", unit);
      machines(tools("mold"), "แม่พิมพ์ / สายอบ", "moldId");
    } else {
      number("useQty", "จำนวนที่รับเข้าตกแต่ง", unit, { fill: String(job.max), max: job.max });
      amounts("ผ่านการตรวจ", unit);
      choice("result", "ผลตัดสิน", [
        ...resultOptions(job.linked, job.stopped)]);
      const result = draft?.values?.result ?? "";
      // กล่องเกิดเมื่อของไปหาลูกค้า: WO ที่ไม่ผูกงานทุกผล หรือ WO ที่ผูกงานที่เลือกส่งลูกค้า
      if (!job.linked || result === "pass:customer") number("perBox", "จำนวนต่อกล่อง", unit, { fill: job.uom === "m" ? "100" : "2000" });
      choice("grade", "เกรด", plain(["A", "B"]), { fill: "A" });
    }
    choice("shift", "กะ", R.SHIFTS.map((row) => ({ value: row.id, label: row.label })), { fill: env.shift ?? "", device: true });
    return out;
  }

  const emptyDraft = () => ({ values: {}, touched: {} });
  // ค่าที่แสดงของช่อง: ที่ผู้ใช้แตะแล้ว หรือค่าที่เติมให้ (ค่ามาตรฐาน / ค่าของอุปกรณ์)
  // สีที่เลือกไว้แต่ใบนั้นไม่อยู่ในตัวเลือกแล้ว = ค่าที่เติมให้ (choiceOf)
  const gone = (draft, field) => field.k === "std" && !field.options.some((row) => row.value === draft.values.std);
  const valueOf = (draft, field) => (draft?.touched?.[field.k] && !gone(draft, field) ? draft.values[field.k] ?? "" : field.std !== undefined ? String(field.std) : field.fill ?? "");
  function setValue(draft, k, value) {
    draft.values[k] = value;
    draft.touched[k] = true;
  }
  // std = ค่าที่เติมให้และยังไม่ถูกแก้ · edited = แก้แล้วแต่อยู่ในช่วง · out = นอกช่วง (ล็อตจะถูกกัก) · "" = ไม่มีช่วงเทียบ / ยังว่าง
  function fieldState(draft, field) {
    if (field.kind !== "number") return "";
    const value = numberOf(valueOf(draft, field));
    const target = field.std ?? field.spec;
    if (value === null || !Number.isFinite(value)) return "";
    if (field.pair) return rules().pairOut(value, field.pair) ? "out" : "edited";
    if (field.picks) return field.picks.some((pick) => same(pick, value)) ? "std" : "edited";
    if (target === undefined) return "";
    if (field.tol !== undefined && Math.abs(value - target) > field.tol + 1e-9) return "out";
    if (field.std !== undefined) return same(value, field.std) && !draft?.touched?.[field.k] ? "std" : "edited";
    return "edited";
  }
  const rangeOf = (field) => {
    if (field.pair) return rules().pairText(field.pair);
    if (field.picks) return `มาตรฐาน ${field.picks.join(" หรือ ")}`;
    const target = field.std ?? field.spec;
    return target === undefined ? "" : field.tol === undefined ? `มาตรฐาน ${target}` : `${target} ± ${field.tol}`;
  };
  const outFields = (job, draft, data, env) => fieldsOf(job, draft, data, env).filter((field) => fieldState(draft, field) === "out");

  // ---------- แผง 4 ตู้ของ HCM (ฟอร์มพนักงาน) ----------
  // ตรวจแล้ว = กดยืนยันรวม แตะตู้ หรือแก้ค่าของตู้นั้น · ผูกกับใบที่แสดงตอนนั้น (ใบเปลี่ยน = ตรวจใหม่) · ตารางของหัวหน้าไม่ใช้ (ติ๊กแถว = ตรวจแล้ว)
  const CABINETS_TEXT = "ยังไม่ได้ตรวจครบ 4 ตู้";
  function seenOf(job, draft, data) {
    const tag = stdTag(job, draft, data);
    if (draft.seen?.tag !== tag) draft.seen = { tag, cabs: [] };
    return draft.seen.cabs;
  }
  function markCabinets(job, draft, data, cabs = rules().HCM_CABINETS) {
    const seen = seenOf(job, draft, data);
    for (const cab of cabs) if (!seen.includes(cab)) seen.push(cab);
  }
  const cabFields = (fields, cab) => fields.filter((field) => field.cab === cab);
  // ปุ่มยืนยันรวมมีเมื่อใบให้ค่าเดียวครบทั้ง 8 ช่อง (ช่วงหรือไม่มีใบ = ต้องกรอกเอง)
  const canConfirmAll = (fields) => { const cabs = fields.filter((field) => field.cab); return cabs.length > 0 && cabs.every((field) => field.std !== undefined); };
  // out นอกช่วง · edited ต่างจากใบ · ok ตรวจแล้ว · wait ยังไม่ตรวจ
  function cabinetState(job, draft, data, fields, cab) {
    const own = cabFields(fields, cab);
    const states = own.map((field) => fieldState(draft, field));
    if (states.includes("out")) return "out";
    const seen = seenOf(job, draft, data).includes(cab) && own.every((field) => !blank(valueOf(draft, field)));
    if (own.some((field) => field.std !== undefined && !blank(valueOf(draft, field)) && !same(numberOf(valueOf(draft, field)), field.std))) return "edited";
    return seen ? "ok" : "wait";
  }

  // ---------- ตรวจก่อนบันทึก: คืน { k, text } ของช่องแรกที่ผิด หรือ null · กติกาตัวเดียวกับ actions และฐานข้อมูล (ซึ่งตรวจซ้ำ) ----------
  function check(job, draft, data, env = {}) {
    const R = rules();
    const fields = fieldsOf(job, draft, data, env);
    const get = (k) => { const field = fields.find((row) => row.k === k); return field ? numberOf(valueOf(draft, field)) : null; };
    for (const field of fields) {
      const raw = valueOf(draft, field);
      if (field.kind !== "number") {
        if (blank(raw)) return { k: field.k, text: field.kind === "text" ? `กรุณา${field.label}` : `กรุณาเลือก${field.label}` };
        continue;
      }
      const at = field.cab ? { k: field.k, cab: field.cab } : { k: field.k };
      if (blank(raw)) { if (field.optional) continue; return { ...at, text: `กรุณากรอก${field.label}` }; }
      const value = numberOf(raw);
      if (!Number.isFinite(value) || value < 0) return { ...at, text: `${field.label}ต้องเป็นตัวเลขตั้งแต่ 0` };
      if ((field.cab || ["useQty", "perBox", "temp", "time", "rpm"].includes(field.k)) && !(value > 0)) return { ...at, text: `${field.label}ต้องมากกว่า 0` };
      if (field.max !== undefined && value > field.max + 1e-9) return { k: field.k, text: `${field.label}เกินที่มี (${R.fmtNum(field.max, 3)} ${field.unit})` };
    }
    if (env.confirmCabinets && fields.some((field) => field.cab)) {
      const missing = R.HCM_CABINETS.find((cab) => !seenOf(job, draft, data).includes(cab));
      if (missing) return { k: "cabinets", cab: missing, text: CABINETS_TEXT };
    }
    const good = get("goodQty");
    const scrap = get("scrapQty") ?? 0;
    if (good !== null && good + scrap <= 0) return { k: "goodQty", text: "งานดีและของเสียเป็น 0 ทั้งคู่ไม่ได้" };
    if (good !== null && job.station === "mixing" && good + scrap > job.max + 0.5 + 1e-9) return { k: "goodQty", text: `ยางที่ได้รวมของเสียเกินที่จ่าย (${R.fmtNum(job.max, 2)} kg)` };
    const use = job.openLot ? job.max : get("useQty");
    if (good !== null && ["curing", "finishing"].includes(job.station) && good + scrap > use + 1e-9) return { k: "goodQty", text: `งานดีรวมของเสียเกินที่นำเข้า (${R.fmtNum(use, 3)})` };
    const rework = get("reworkKg") ?? 0;
    const cap = R.SPECS.extrusion.reworkMaxPct;
    if (rework > 0 && (rework / (use + rework)) * 100 > cap + 1e-9) return { k: "reworkKg", text: `ยางหมุนเวียนเกิน ${cap}%` };
    return null;
  }

  // ---------- คำสั่งบันทึก: { action, row } ของ modules/rubberflow-actions.js · newId = เลขล็อตที่ฟอร์มจองไว้ ----------
  function payloadOf(job, draft, data, env = {}, newId = undefined) {
    const fields = fieldsOf(job, draft, data, env);
    const value = (k) => { const field = fields.find((row) => row.k === k); if (!field) return undefined; const raw = valueOf(draft, field); return field.kind === "number" ? (blank(raw) ? undefined : numberOf(raw)) : raw; };
    const auto = fields.filter((field) => field.std !== undefined && fieldState(draft, field) === "std").map((field) => field.k);
    const reason = value("scrapReason");
    const amounts = { goodQty: value("goodQty"), scrapQty: value("scrapQty") ?? 0, scrapReason: reason === OTHER ? String(value("scrapOther") ?? "").trim() : reason ?? "" };
    const source = job.sourceLot ? { sourceLot: job.sourceLot } : { transferId: job.transferId };
    const id = newId ? { newId } : {};
    const shift = value("shift");
    const pick = value("std") ? { stdId: value("std") } : {};
    if (job.station === "mixing") {
      const stage = { stage: job.mixStage, ...Object.fromEntries(rules().mixKeys(job.mixStage).map((key) => [key, value(key)])), auto };
      return { action: "recordMixing", row: { reqId: job.requisition.id, batchNo: job.batchNo, machine: value("machine"), shift, stages: [stage], ...(job.final ? { outputKg: amounts.goodQty, scrapKg: amounts.scrapQty, scrapReason: amounts.scrapReason } : {}), ...(job.lot ? {} : id) } };
    }
    if (job.station === "extrusion") {
      const dims = Object.fromEntries(["rpm", ...rules().STD_RAW.map((field) => field.param), "weightPerM"].filter((key) => value(key) !== undefined).map((key) => [key, value(key)]));
      return { action: "recordExtrusion", row: { ...source, ...pick, useKg: value("useQty"), reworkKg: value("reworkKg") ?? 0, dieId: value("dieId"), machine: value("machine"), shift, ...dims, ...amounts, ...id } };
    }
    if (job.station === "curing") {
      const plan = curePlan(job, draft, data);
      const cure = { moldId: value("moldId"), shift, ...(plan.method === "hcm" ? { cabinets: rules().HCM_CABINETS.map((cab) => ({ temp: value(`t${cab}`), speed: value(`s${cab}`) })) } : { temp: value("temp"), time: value("time"), auto }) };
      if (job.openLot) return { action: "recordCuring", row: { openLot: job.openLot, ...pick, ...cure, ...amounts } };
      return { action: "recordCuring", row: { ...source, ...pick, ...(plan.asks ? { route: value("route") } : {}), useQty: value("useQty"), ...cure, ...(plan.twoStep ? {} : amounts), ...id } };
    }
    const [qcResult, destination] = String(value("result") ?? "").split(":");
    return { action: "recordFinishing", row: { ...source, useQty: value("useQty"), passedQty: amounts.goodQty, scrapQty: amounts.scrapQty, scrapReason: amounts.scrapReason, perBox: value("perBox"), grade: value("grade"), qcResult, ...(destination ? { destination } : {}), shift, ...id } };
  }

  // บันทึกแล้วแต่คำตอบหาย (เน็ตหลุด): ข้อมูลล่าสุดมีของที่เราเพิ่งส่งอยู่แล้ว = ถือว่าสำเร็จ ไม่บันทึกซ้ำ
  function alreadySaved(job, row, data, userName) {
    const R = rules();
    const lots = R.startedLots(data);
    if (row.newId) {
      const lot = lots.find((item) => item.id === row.newId);
      const source = lot?.sources?.[0]?.id;
      return Boolean(lot) && lot.operator === userName && source === (row.reqId ?? row.sourceLot ?? row.transferId) && (row.batchNo === undefined || Number(lot.params?.batchNo) === Number(row.batchNo));
    }
    const lot = lots.find((item) => item.id === job.lot?.id);
    const sent = row.stages?.[0];
    const step = sent ? (lot?.params?.stages ?? []).find((item) => Number(item.stage) === Number(sent.stage)) : R.cureStepsOf(lot)[1];
    if (!step || step.by !== userName) return false;
    if (!sent) return (row.cabinets ?? []).length === 4 && row.cabinets.every((cab, index) => ["temp", "speed"].every((key) => same(step.cabinets?.[index]?.[key], cab[key])));
    return R.mixKeys(sent.stage).every((key) => same(step[key], sent[key]));
  }

  // ---------- ข้อความหลังบันทึก: เลขล็อตและสิ่งที่เกิดต่อ (อ่านจากข้อมูลหลังบันทึก) ----------
  function resultText(job, data, lotId, now) {
    const R = rules();
    const lot = R.startedLots(data).find((row) => row.id === lotId);
    if (!lot) return "บันทึกแล้ว";
    // ปัดเป็นนาทีเต็ม (เพิ่งบันทึกเมื่อกี้: "3 ชม. 59 นาที" → "4 ชม.")
    const rest = () => { const minutes = Math.max(1, Math.round((lot.readyAt - now) / 60000)); return minutes % 60 ? R.fmtDuration(minutes * 60000) : `${minutes / 60} ชม.`; };
    if (R.inProgress(lot)) {
      if (lot.stage === "curing") return `บันทึก Oven แล้ว ทำ HCM ต่อได้เลย (${lot.id})`;
      const next = R.nextMixStage(job.recipe, lot);
      const label = next === 0 ? "เตรียมวัตถุดิบ" : `ขั้น ${next}`;
      return lot.readyAt > now ? `บันทึก${job.label} แล้ว (${lot.id}) ตากยาง ${rest()} แล้วทำ${label}` : `บันทึก${job.label} แล้ว (${lot.id}) ทำ${label} ต่อได้เลย`;
    }
    if (lot.qc === "hold") return `ได้ล็อต ${lot.id} ถูกกักรอ QC${lot.holdReasons?.length ? `: ${lot.holdReasons.join(", ")}` : ""}`;
    if (lot.stage === "mixing" && lot.readyAt > now) return `ได้ล็อต ${lot.id} ตากยาง ${rest()} แล้วฉีดได้`;
    if (lot.stage !== "finishing") return `ได้ล็อต ${lot.id} ${R.STAGE_LABEL[R.NEXT_STAGE[lot.stage]]}หยิบไปทำต่อได้เลย`;
    if (lot.destination === "sr") return `ได้ล็อต ${lot.id} รอคลังยางเส้นยาว (SR) รับเข้า`;
    return `ได้ล็อต ${lot.id} ${lot.boxes} กล่อง รอคลังสินค้าสำเร็จรูป (WH) รับเข้า`;
  }

  // กะตามเวลา: รหัสกะที่ช่วงเวลาครอบเวลานี้ (ป้ายของ rules.SHIFTS มีเวลาเริ่ม–เลิก)
  function shiftAt(now) {
    const minutes = new Date(now).getHours() * 60 + new Date(now).getMinutes();
    for (const shift of rules().SHIFTS) {
      const match = /(\d{1,2})[:.](\d{2})\D+(\d{1,2})[:.](\d{2})/.exec(shift.label);
      if (!match) continue;
      const [from, to] = [Number(match[1]) * 60 + Number(match[2]), Number(match[3]) * 60 + Number(match[4])];
      if (from <= to ? minutes >= from && minutes < to : minutes >= from || minutes < to) return shift.id;
    }
    return "";
  }

  const api = { STATUS, GROUP_LABEL, SCRAP_REASONS, OTHER, jobsOf, sortJobs, movedOn, canStart, readyCount, groupsOf, resultOptions, curePlan, standardOf, stdTag, markCabinets, canConfirmAll, cabinetState, fieldsOf, emptyDraft, valueOf, setValue, fieldState, rangeOf, outFields, check, payloadOf, alreadySaved, resultText, shiftAt, numberOf };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MNP_RUBBERFLOW_FLOOR = api;
})(typeof window !== "undefined" ? window : globalThis);
