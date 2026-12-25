// RubberFlow MES (แผนก RB โหมดทดสอบ) — หน้าสายการผลิต: เบิกเคมี · 1 ผสมยาง · 2 ฉีดขึ้นรูป · 3 อบยาง · 4 ส่งมอบและบรรจุ · ส่งมอบ WIP
// ยกมาจาก pages/Requisition.jsx (สถานีชั่งรายบรรทัดถูกแทนด้วยการเบิกแบบจ่ายทันที), Mixing.jsx, Extrusion.jsx, Curing.jsx, Finishing.jsx, Wip.jsx และ components/StageCommon.jsx ของต้นแบบ
// ลงทะเบียนใน window.MNP_RUBBERFLOW_PAGES / _DIALOGS กติกา event อยู่ที่ modules/module-rubberflow.js — โหลดหลัง modules/rubberflow-ui.js
(function (root) {
  const pages = (root.MNP_RUBBERFLOW_PAGES ??= {});
  const dialogs = (root.MNP_RUBBERFLOW_DIALOGS ??= {});
  const esc = (value) => root.escapeHtml(value);
  // หน่วยของ WO/ล็อต/กล่อง: ป้ายไทยของ BOM สำหรับรหัสหน่วยของ BOM (rules.unitText) · ไม่มีกฎ = รหัสเดิม
  const unitText = (code) => root.MNP_RUBBERFLOW_RULES?.unitText?.(code) ?? String(code ?? "");
  const includes = (haystack, q) => !q || String(haystack).toLowerCase().includes(q.toLowerCase());
  const searchForm = (ctx, placeholder) => `<form novalidate class="rf-search" data-rf-search data-rf-keep="tab" role="search"><label class="sr-only" for="rf-q">ค้นหา</label>${ctx.ui.input("q", { id: "rf-q", type: "search", value: ctx.q, placeholder })}<button class="btn rf-btn secondary" type="submit">ค้นหา</button></form>`;

  // ---------- ส่วนที่สถานีใช้ร่วมกัน (StageCommon) ----------
  const stageYield = (lots) => {
    const good = lots.reduce((sum, lot) => sum + lot.goodQty, 0);
    const scrap = lots.reduce((sum, lot) => sum + lot.scrapQty, 0);
    return good + scrap ? (good / (good + scrap)) * 100 : 100;
  };
  // ยังไม่มีล็อตที่ผลิต = ยังไม่มีอัตราให้บอก แสดง "—" (ไม่ใช่ 100%)
  const stageYieldText = (lots) => (lots.some((lot) => lot.goodQty + lot.scrapQty > 0) ? `${stageYield(lots).toFixed(2)}%` : "—");
  // ตัวเลขอัตราได้ของดีของสถานี เทียบเป้าหมายเดียวกับสายการผลิตบนหน้าภาพรวม (derive.YIELD_TARGET) · ต่ำกว่าเป้า = สีเตือน
  const yieldStat = (ctx, stage, label, lots) => {
    const target = ctx.derive.YIELD_TARGET[stage];
    return { label, value: stageYieldText(lots), sub: `เป้า ${target}%`, tone: stageYield(lots) < target ? "warn" : "" };
  };
  // ---------- แก้ไข / ยกเลิกรายการที่บันทึกแล้ว (หัวหน้า RB · batch 1) ----------
  // ประวัติการแก้ไขและบันทึกการยกเลิกของระเบียน: กล่องพับใต้เลขที่ (ไม่ใช่คอลัมน์ถาวร) · เวลา ผู้ทำ เหตุผล ค่าเดิม → ค่าใหม่
  function fixLog(ctx, row) {
    const { rules } = ctx;
    const list = Array.isArray(row?.corrections) ? row.corrections : [];
    const items = list.map((entry) => `<li>${esc(`${rules.fmtDateTime(entry.at)} · ${entry.by || "-"}: ${Object.entries(entry.changes ?? {}).map(([key, pair]) => `${rules.fixFieldLabel(key)} ${pair?.[0] ?? "-"} → ${pair?.[1] ?? "-"}`).join(", ")} — ${entry.reason ?? ""}`)}</li>`);
    if (row?.cancelled) items.push(`<li>${esc(`${rules.fmtDateTime(row.cancelled.at)} · ${row.cancelled.by || "-"}: ยกเลิก — ${row.cancelled.reason ?? ""}`)}</li>`);
    if (!items.length) return "";
    const summary = row?.cancelled ? (list.length ? `ยกเลิกแล้ว · แก้ไข ${list.length} ครั้ง` : "ยกเลิกแล้ว") : `แก้ไข ${list.length} ครั้ง`;
    return `<details class="small rf-fix-log"><summary>${esc(summary)}</summary><ul>${items.join("")}</ul></details>`;
  }
  const cancelledTitle = (row) => (row?.cancelled ? `ยกเลิกโดย ${row.cancelled.by || "-"}: ${row.cancelled.reason ?? ""}` : "");
  const isCancelledRow = (row) => Boolean(root.MNP_RUBBERFLOW_RULES?.isCancelled?.(row));
  const strike = (html, row) => (isCancelledRow(row) ? `<s>${html}</s>` : html);
  // ปุ่มแก้ไข / ยกเลิกในพื้นที่ปุ่มเดิมของแถว: เฉพาะหัวหน้า RB (สิทธิ์ fixRecord) · ปลายทางใช้อยู่ = ปุ่มยกเลิกกดไม่ได้ บอกเหตุผลใน title / aria-label
  function fixButtons(ctx, { editDialog, cancelDialog, args, label, blocker }) {
    if (!ctx.can("fixRecord")) return "";
    const edit = editDialog ? ctx.ui.openButton("แก้ไข", editDialog, args, { className: "secondary small", ariaLabel: `แก้ไข ${label}` }) : "";
    const why = blocker ? ctx.rules.downstreamText(blocker.kind, blocker.doc) : "";
    const cancel = blocker
      ? `<button class="btn rf-btn secondary small" type="button" disabled title="${esc(why)}" aria-label="${esc(`ยกเลิก ${label}: ${why}`)}">ยกเลิก</button>`
      : ctx.ui.openButton("ยกเลิก", cancelDialog, args, { className: "secondary small", ariaLabel: `ยกเลิก ${label}` });
    return `${edit}${cancel}`;
  }
  const woClosedText = (data, requisition) => (data.orders.find((row) => row.id === requisition.orderId)?.status === "completed" ? "ปิดแล้ว" : "ถูกยกเลิก");
  // ปุ่มเปิดหน้าต่างคืนเคมีของใบเบิก · สิทธิ์ขึ้นกับคลังของใบ (rightForRequisitionReturn) ไม่มีสิทธิ์ = ไม่มีปุ่ม
  function returnButton(ctx, requisition, ariaLabel = "") {
    const right = root.MNP_RUBBERFLOW_STORE?.rightForRequisitionReturn?.(requisition) ?? "returnRequisition";
    if (!ctx.can(right)) return "";
    return ctx.ui.openButton(ctx.rules.requisitionStore(requisition) === "RB" ? "คืนเข้าคลัง RB" : "รับคืนเคมี", "returnRequisition", { id: requisition.id }, { className: "small", ariaLabel }).replace("<button ", `<button data-rf-right="${esc(right)}" `);
  }
  const reasonField = (ctx, placeholder) => ctx.ui.field("เหตุผล", ctx.ui.input("reason", { required: true, placeholder, extra: 'minlength="3" maxlength="300"' }), { required: true });

  // ตารางล็อตของสถานี: columns = [{ label, render(lot) → HTML }]
  // แสดงล็อตล่าสุด LOT_CAP ล็อต และล็อตเก่าที่ยังต้องทำต่อ (กักรอตัดสิน กำลังตาก พร้อมส่งต่อ กล่องรอ WH รับเข้า) เสมอ · ที่เหลือซ่อนไว้หลัง "ดูทั้งหมด"
  // ปุ่มเปิดแถวที่ซ่อนในหน้าเดิม (bindLotsToggle ใน module-rubberflow.js) ไม่วาดหน้าใหม่ ค่าที่กรอกค้างในฟอร์มของสถานีจึงไม่หาย · จำไว้ใน URL (?lots=all)
  const LOT_CAP = 10;
  function stageLots(ctx, stage, columns) {
    const { data, now, ui, rules, actions } = ctx;
    const { NEXT_STAGE, fmtDateTime, fmtDuration, fmtNum } = rules;
    // รายการแสดงล็อตที่ถูกยกเลิกด้วย (ขีดฆ่า ไม่มีปุ่ม) · ยอดและตัวเลือกของหน้าใช้ ctx.data ที่ไม่มีล็อตที่ยกเลิก
    const all = ctx.allData ?? data;
    const every = all.lots.filter((lot) => lot.stage === stage).sort((a, b) => b.createdAt - a.createdAt);
    const atWh = new Set(stage === "finishing" ? (data.fgBoxes ?? []).filter((box) => box.status === "pending_wh").map((box) => box.lotId) : []);
    const pending = (lot) => !isCancelledRow(lot) && (rules.inProgress(lot) || lot.qc === "hold" || (stage === "mixing" && lot.readyAt > now) || atWh.has(lot.id) || actions.transferableQty(lot, now) > 0);
    const showAll = ctx.params.get("lots") === "all";
    const old = new Set(every.filter((lot, index) => index >= LOT_CAP && !pending(lot)));
    const allLabel = `ดูทั้งหมด ${every.length} ล็อต`;
    const toggle = old.size ? `<div class="rf-more"><button type="button" class="btn rf-btn secondary small" data-rf-lots-toggle="${esc(allLabel)}" aria-expanded="${showAll}">${showAll ? "ย่อรายการ" : esc(allLabel)}</button></div>` : "";
    const rows = every.map((lot) => {
      const cancelled = isCancelledRow(lot);
      const open = !cancelled && rules.inProgress(lot); // ยังทำไม่ครบขั้น: ยังไม่มียอดและผล QC
      const resting = !cancelled && stage === "mixing" && lot.readyAt > now;
      const buttons = cancelled ? "" : [
        ui.openButton("ป้าย", "tag", { kind: "lot", id: lot.id }, { className: "secondary small", ariaLabel: `พิมพ์ป้าย ${lot.id}` }),
        resting && ctx.can("skipRest") ? ui.openButton("ข้ามเวลาตาก", "skipRest", { lotId: lot.id }, { className: "secondary small", ariaLabel: `ข้ามเวลาตาก ${lot.id}` }) : "",
        fixButtons(ctx, { editDialog: "lotFix", cancelDialog: "lotCancel", args: { lotId: lot.id }, label: lot.id, blocker: rules.lotBlocker(all, lot, { rodStatus: ctx.rodLotStatus }) }),
      ].filter(Boolean).join(" ");
      const sentAll = !cancelled && !open && NEXT_STAGE[stage] && lot.goodQty > 0 && lot.transferredQty >= lot.goodQty - 1e-6 ? '<div class="small muted">สถานีถัดไปใช้หมดแล้ว</div>' : "";
      const qc = cancelled ? `<span title="${esc(cancelledTitle(lot))}">${ui.status("cancelled")}</span>`
        : `${open ? ui.badge("info", `ทำแล้ว ${rules.stepsDoneText(lot)}`) : ui.status(lot.qc)}${lot.holdReasons?.length ? `<div class="small rf-warn-text">${esc(lot.holdReasons.join(", "))}</div>` : ""}${resting ? `<div class="small muted">ตากอีก ${esc(fmtDuration(lot.readyAt - now))}</div>` : ""}${lot.params?.skipRest?.reason ? `<div class="small muted">${esc(`ข้ามเวลาตากโดย ${lot.params.skipRest.by || "-"}: ${lot.params.skipRest.reason}`)}</div>` : ""}`;
      return `<tr${cancelled ? ' class="is-cancelled"' : ""}${old.has(lot) ? ` data-rf-old-lot${showAll ? "" : " hidden"}` : ""}><td>${strike(ui.mono(lot.id), lot)}<div class="small muted">${esc(`${fmtDateTime(lot.createdAt)} · ${lot.operator ?? "-"}`)}</div>${fixLog(ctx, lot)}</td><td class="rf-mono small">${esc(lot.orderId)}</td>
        ${columns.map((column) => `<td class="small">${column.render(lot)}</td>`).join("")}
        <td class="right nowrap">${open ? "—" : strike(`${esc(fmtNum(lot.goodQty, 2))} / <span class="muted">${esc(fmtNum(lot.scrapQty, 2))}</span> ${esc(unitText(lot.uom))}`, lot)}</td>
        <td>${qc}${sentAll}</td>
        <td class="right"><div class="rf-row rf-end rf-row-acts">${buttons}</div></td></tr>`;
    });
    return ui.card(`${ui.table(["ล็อต", "ใบสั่งผลิต", ...columns.map((column) => column.label), { label: "งานดี / เสีย", className: "right" }, "QC", { label: "จัดการ", className: "right" }], rows, { emptyText: "ยังไม่มีล็อตที่บันทึก", className: "rf-lots" })}${toggle}`, { title: "ล็อตที่บันทึกแล้ว", flush: true });
  }

  // ข้อความสั้นของค่าที่บันทึก กดเปิดดูทีละขั้น (ผู้บันทึก เวลา เครื่อง กะ การข้ามเวลาตาก · หัวหน้าและ QA เห็นค่าที่ระบบเติมและไม่มีใครแก้)
  const stepped = (lot) => (lot.params?.stages ?? []).some((row) => row.at) || (lot.params?.steps ?? []).length > 0 || (lot.params?.auto ?? []).length > 0 || Boolean(lot.params?.std);
  const withSteps = (ctx, lot, short) => (stepped(lot) && root.MNP_RUBBERFLOW_FLOOR_UI ? `<details class="rff-steps"><summary>${short}</summary>${root.MNP_RUBBERFLOW_FLOOR_UI.stepsHtml(ctx, root.MNP_RUBBERFLOW_FLOOR_UI.lotSteps(ctx.data, lot))}</details>` : short);

  // ข้ามเวลาตาก (หัวหน้า RB / QA): ต้องมีเหตุผล เก็บไว้ที่ล็อตและบันทึกการใช้งาน · ส่งทันทีเมื่อกดยืนยัน
  dialogs.skipRest = (ctx, { lotId }) => {
    const { data, now, ui, rules } = ctx;
    const lot = rules.startedLots(data).find((row) => row.id === lotId);
    if (!lot || !(lot.readyAt > now)) return null;
    const body = `${ui.callout("warn", esc(`${lot.id} ยังต้องตากอีก ${rules.fmtDuration(lot.readyAt - now)} (หลัง${rules.partLabel(lot.params?.stages?.at(-1)?.stage ?? 2)}) ข้ามแล้วทำขั้นถัดไปได้ทันที`))}
      ${ui.field("เหตุผลที่ข้ามเวลาตาก", ui.input("reason", { required: true, placeholder: "เช่น ตรวจความหนืดแล้วผ่าน", extra: 'minlength="3" maxlength="300"' }), { required: true })}`;
    const html = ui.dialog("skipRest", `ข้ามเวลาตาก · ${lot.id}`, `<form novalidate data-rf-form="endRest" data-rf-args='${esc(JSON.stringify({ lotId: lot.id }))}' data-rf-success="ข้ามเวลาตาก ${esc(lot.id)} แล้ว" id="rf-skip-rest">${body}</form>`, { footer: `${ui.closeButton("ไม่ข้าม")}<button class="btn rf-btn" type="submit" form="rf-skip-rest">ข้ามเวลาตาก</button>` });
    return { html };
  };

  // แก้ตัวเลขของล็อต (หัวหน้า RB): เฉพาะค่าที่แก้ได้ (rules.FIX_PARAMS) กรอกค่าเดิมไว้ให้ + เหตุผล · ค่าที่ไม่ได้แก้ส่งค่าเดิม (action นับเฉพาะที่ต่าง)
  dialogs.lotFix = (ctx, { lotId }) => {
    const { data, ui, rules } = ctx;
    const lot = rules.startedLots(data).find((row) => row.id === lotId);
    if (!lot || !ctx.can("fixRecord")) return null;
    const open = rules.inProgress(lot);
    const unit = unitText(lot.uom);
    const numberField = (label, name, value, { required = true, hint = "" } = {}) => ui.field(label, ui.input(name, { type: "number", step: "any", value: value === undefined || value === null ? "" : String(value), required }), { required, hint: hint ? esc(hint) : "" });
    const fields = open ? [] : [
      numberField(`งานดี (${unit})`, "goodQty", lot.goodQty, { hint: lot.transferredQty > 0 ? `สถานีถัดไปใช้แล้ว ${lot.transferredQty} (ไม่ต่ำกว่านี้)` : "" }),
      numberField(`ของเสีย (${unit})`, "scrapQty", lot.scrapQty, { required: false }),
      ui.field("สาเหตุของเสีย", ui.input("scrapReason", { value: lot.scrapReason ?? "", extra: 'maxlength="200"' })),
    ];
    if (lot.stage !== "mixing") {
      const source = lot.sources?.[0];
      const transfer = data.transfers.find((row) => row.id === source?.id);
      const from = source?.type === "lot" ? data.lots.find((row) => row.id === source.id) : null;
      const left = from ? Number(from.goodQty) - Number(from.transferredQty || 0) : transfer ? Number(transfer.remaining) : null;
      fields.push(numberField(`ปริมาณที่ใช้จาก ${source?.id ?? "ต้นทาง"}`, "useQty", source?.qty, { hint: left === null ? "" : `ใช้ได้ไม่เกิน ${+(left + Number(source?.qty || 0)).toFixed(3)}` }));
    }
    // ค่าการผสมแยกกลุ่มละส่วน: ล็อตต่อชุดแก้ได้ทุกส่วน (ส่วนที่สูตรไม่มีค่ามาตรฐานเว้นว่างทั้งกลุ่ม = เอาออก) · ล็อตเดิมทั้งใบมีแค่ขั้น 1 และ 2
    let parts = "";
    if (lot.stage === "mixing") {
      const requisition = data.requisitions.find((row) => row.id === lot.sources?.[0]?.id);
      const recipe = rules.recipeOf(data.recipes, lot.recipeId ?? requisition?.recipeId, requisition?.recipeRevision);
      // ล็อตที่ใช้ใบมาตรฐาน: เฉพาะขั้นและค่าที่ใบกำหนด (ใบที่เก็บไว้กับล็อต)
      const spec = rules.mixSpecOf(recipe, lot);
      parts = (open ? rules.MIX_PARTS.filter((stage) => (lot.params?.stages ?? []).some((row) => Number(row.stage) === stage)) : lot.params?.std ? rules.mixSteps(spec) : rules.isBatchLot(lot) ? rules.MIX_PARTS : rules.MIX_STAGES).map((stage) => {
        const row = (lot.params?.stages ?? []).find((item) => Number(item.stage) === stage) ?? {};
        const want = rules.mixRow(spec, stage);
        const required = open || Boolean(want);
        const inputs = (want ? rules.mixAsks(want) : rules.mixKeys(stage)).map((key) => numberField(mixFieldLabel(stage, key), `params.stage${stage}.${key}`, row[key], { required, hint: lot.params?.std ? pairHint(rules, want?.[key], key === "mixMin" ? "นาที" : "°C") : "" })).join("");
        return `<fieldset class="rf-mix-part"><legend>${esc(partTitle(stage))}${required ? "" : "<span> (ไม่บังคับ)</span>"}</legend><div class="rf-mix-fields">${inputs}</div></fieldset>`;
      }).join("");
      parts = `<div class="rf-mix rf-mix-parts" data-rf-mod="mixing">${parts}</div>`;
    } else if (lot.stage === "extrusion") {
      // ล็อตที่บันทึกหลังมีใบมาตรฐาน (มีคีย์ std): รอบเครื่องและขนาดยางดิบตามใบที่เก็บไว้กับล็อต · ล็อตก่อนหน้านั้น: ค่าและสเปกของสูตรแบบเดิม
      const std = rules.hasStd(lot.params);
      const step3 = lot.params?.step3;
      if (step3) {
        const want = lot.params.std?.spec?.step3;
        const asks = (key) => rules.step3Asks(want?.[key]);
        const hint = (key) => (want?.[key] ? `ใบกำหนด ${want[key]}` : "");
        const methods = [...new Set([step3.method, want?.method, ...rules.MACHINES.mixing].filter(Boolean))];
        parts = `<div class="rf-mix rf-mix-parts" data-rf-mod="extrusion"><fieldset class="rf-mix-part"><legend>ขั้นที่ 3 ก่อนฉีด</legend><div class="rf-mix-fields">${ui.field("วิธี", ui.select("params.step3.method", methods.map((value) => ({ value, label: value })), { value: step3.method, extra: "required" }), { required: true, hint: esc(hint("method")) })}${numberField("อุณหภูมิ (°C)", "params.step3.temp", step3.temp, { required: asks("temp"), hint: hint("temp") })}${numberField("เวลา (นาที)", "params.step3.min", step3.min, { required: asks("min"), hint: hint("min") })}</div></fieldset></div>`;
      }
      if (std) {
        const sheet = lot.params.std?.spec ?? {};
        const shown = rules.STD_RAW.filter((field) => sheet[field.param] || lot.params[field.param] !== undefined);
        fields.push(numberField("รอบเครื่อง (RPM)", "params.rpm", lot.params.rpm, { required: Boolean(sheet.rpm?.length), hint: sheet.rpm?.length ? `มาตรฐาน ${sheet.rpm.join(" หรือ ")}` : "" }));
        for (const field of shown) fields.push(numberField(`${field.label} (${field.unit})`, `params.${field.param}`, lot.params[field.param], { required: Boolean(sheet[field.param]), hint: pairHint(rules, sheet[field.param], field.unit) }));
        fields.push(numberField(`${rules.SPECS.extrusion.weightPerM.label} (${rules.SPECS.extrusion.weightPerM.unit})`, "params.weightPerM", lot.params.weightPerM, { required: false }));
      }
      const spec = rules.orderExtrusionSpec(data.recipes, data.orders.find((row) => row.id === lot.orderId));
      for (const key of std ? [] : rules.EXTRUSION_KEYS) fields.push(numberField(`${rules.SPECS.extrusion[key].label} (${rules.SPECS.extrusion[key].unit})`, `params.${key}`, lot.params?.[key], { required: Boolean(spec[key]), hint: spec[key] ? `มาตรฐาน ${rules.specText(spec[key])}` : "" }));
      fields.push(numberField("ยางหมุนเวียน (kg)", "params.reworkKg", lot.params?.reworkKg ?? 0, { required: false }));
    } else if (lot.stage === "curing") {
      // วิธีอบของล็อตแก้ไม่ได้ (ไม่มี name = ไม่ถูกส่ง) · ล็อตเก่าไม่มีวิธีอบ: ช่องและมาตรฐานเดิม
      const method = rules.cureMethodOf(lot.params?.method);
      const steps = rules.cureStepsOf(lot);
      if (steps.length) {
        const order = data.orders.find((row) => row.id === lot.orderId);
        for (const step of steps) {
          parts += cabinetFields(rules, step, numberField);
          for (const key of step.cabinets ? [] : rules.cureKeys(step.method)) {
            const meta = rules.cureField(step.method, key);
            fields.push(numberField(`${rules.cureMethodOf(step.method).label} · ${meta.label} (${meta.unit})`, `params.${step.method}.${key}`, step[key], { hint: stepHint(rules, step, key, () => rules.cureSpecOf(data, order, step.method)) }));
          }
        }
      } else if (method) {
        const spec = rules.cureSpecOf(data, data.orders.find((row) => row.id === lot.orderId), method.id);
        fields.push(ui.field("วิธีอบ", `<input class="input rf-input" value="${esc(method.label)}" aria-label="วิธีอบ" readonly>`));
        parts += cabinetFields(rules, lot.params, numberField);
        for (const key of lot.params.cabinets ? [] : method.keys) {
          const meta = rules.cureField(method.id, key);
          fields.push(numberField(`${meta.label} (${meta.unit})`, `params.${key}`, lot.params?.[key], { hint: stepHint(rules, lot.params, key, () => spec) }));
        }
      } else {
        for (const key of rules.FIX_PARAMS.curing) {
          const spec = rules.OLD_CURE_SPEC[key];
          fields.push(numberField(`${spec.label} (${spec.unit})`, `params.${key}`, lot.params?.[key], { hint: `มาตรฐาน ${rules.specText(spec)}` }));
        }
      }
    } else if (Number(lot.params?.perBox) > 0) {
      fields.push(numberField("จำนวนต่อกล่อง", "params.perBox", lot.params.perBox));
    }
    const body = `${ui.callout("info", "ค่าที่แก้ตรวจซ้ำเหมือนตอนบันทึก ผลกักอัตโนมัติคิดใหม่จากค่าใหม่ และยอดของต้นทาง ใบสั่งผลิต และกล่องปรับตาม")}
      <div class="rf-grid rf-g3">${fields.join("")}</div>${parts}${reasonField(ctx, "เช่น พิมพ์ตัวเลขผิด")}`;
    const html = ui.dialog("lotFix", `แก้ไขล็อต · ${lot.id}`, `<form novalidate data-rf-form="correctLot" data-rf-args='${esc(JSON.stringify({ lotId: lot.id }))}' data-rf-success="แก้ไข {result} แล้ว" id="rf-lot-fix">${body}</form>`, { wide: true, footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="rf-lot-fix">บันทึกการแก้ไข</button>` });
    return { html };
  };

  // ข้อความมาตรฐานใต้ช่อง · ล็อตที่มีใบมาตรฐานใช้ช่วงที่เก็บไว้กับล็อต ล็อตก่อนหน้านั้นใช้สเปกการอบเดิม · ไม่มีค่ากำหนด = ""
  const pairHint = (rules, pair, unit) => { const text = pair ? `${rules.pairText(pair)} ${unit}` : ""; return !text || text.startsWith("ไม่เกิน") ? text : `มาตรฐาน ${text}`; };
  const cureHint = (rules, method, key, spec) => (spec?.[key] ? `สเปก ${spec[key].target} ± ${spec[key].tol} ${rules.cureField(method, key).unit}` : "");
  const stepHint = (rules, row, key, oldSpec) => (rules.hasStd(row) ? pairHint(rules, row.std?.spec?.[key], rules.cureField(row.method, key).unit) : cureHint(rules, row.method, key, oldSpec()));
  // HCM 4 ตู้: อุณหภูมิและสายพานต่อตู้ (params.hcm.c1–c4) · ล็อต HCM เดิม (อุณหภูมิ เวลา ความดัน) ไม่มีส่วนนี้
  const cabinetFields = (rules, row, numberField) => (row?.cabinets ? `<div class="rf-mix rf-mix-parts" data-rf-mod="curing">${row.cabinets.map((cabinet, index) => {
    const sheet = row.std?.spec?.cabinets?.[index] ?? {};
    return `<fieldset class="rf-mix-part"><legend>HCM ตู้ ${index + 1}</legend><div class="rf-mix-fields">${numberField("อุณหภูมิ (°C)", `params.hcm.c${index + 1}.temp`, cabinet.temp, { hint: pairHint(rules, sheet.temp, "°C") })}${numberField("ความเร็วสายพาน", `params.hcm.c${index + 1}.speed`, cabinet.speed, { hint: sheet.speed === undefined ? "" : `มาตรฐาน ${sheet.speed}` })}</div></fieldset>`;
  }).join("")}</div>` : "");

  // แม่พิมพ์ / สายอบของล็อตอบ (เฉพาะล็อตที่บันทึกก่อนเลิกถาม)
  const toolsOf = (rules, lot) => [...new Set([lot.moldId, ...rules.cureStepsOf(lot).map((step) => step.moldId)].filter(Boolean))];
  // สิ่งที่การยกเลิกล็อตคืนกลับ (แสดงก่อนยืนยัน)
  function lotCancelEffects(ctx, lot) {
    const { data, rules } = ctx;
    const out = [];
    const source = lot.sources?.[0];
    const mixedFrom = lot.stage === "mixing" ? data.requisitions.find((row) => row.id === source?.id) : null;
    // WO ที่ยกเลิก / ปิดแล้วผสมใหม่ไม่ได้: บอกแค่ว่ากลับเป็นยังไม่ผสม
    const closed = ["cancelled", "completed"].includes(data.orders.find((row) => row.id === lot.orderId)?.status);
    if (lot.stage === "mixing" && rules.isBatchLot(lot) && Number(mixedFrom?.batches) > 1) out.push(`ชุดที่ ${lot.params.batchNo} ของใบเบิก ${source.id} ${closed ? "กลับเป็นยังไม่ผสม" : "กลับไปรอผสม (ผสมใหม่ได้)"}`);
    else if (lot.stage === "mixing") out.push(`ใบเบิก ${source?.id ?? "-"} ${closed ? "กลับเป็นยังไม่ผสม" : 'กลับเป็น "จ่ายครบ รอผสม" (ผสมใหม่ได้)'}`);
    else out.push(`คืน ${rules.fmtNum(source?.qty ?? 0, 3)} ${unitText(lot.uom)} ให้${source?.type === "lot" ? "ล็อต" : "ใบส่งมอบ"} ${source?.id ?? "-"} (ใช้บันทึกใหม่ได้)`);
    if (lot.stage === "extrusion" && lot.dieId) out.push(`ตัวนับหัวดาย ${lot.dieId} ลด ${rules.fmtNum(lot.goodQty, 2)}`);
    const tools = toolsOf(rules, lot);
    if (lot.stage === "curing" && tools.length) out.push(`ตัวนับแม่พิมพ์ / สายอบ ${tools.join(", ")} ลดตามรอบที่ล็อตนี้ใช้`);
    if (lot.stage === "finishing") {
      if (lot.countedToOrder) out.push(`ยอดผลิตของ ${lot.orderId} ลด ${rules.fmtNum(lot.goodQty, 2)} ${unitText(lot.uom)}`);
      const boxes = data.fgBoxes.filter((box) => box.lotId === lot.id && ["pending_wh", "hold"].includes(box.status)).length;
      if (boxes) out.push(`กล่องที่ยังไม่ถึงคลังสินค้าสำเร็จรูป (WH) ${boxes} กล่องถูกยกเลิก`);
    }
    return out;
  }
  const effectsCallout = (ctx, items) => ctx.ui.callout("warn", `<div>ยกเลิกแล้วแก้กลับไม่ได้ ระบบจะ:</div><ul>${items.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>`);

  dialogs.lotCancel = (ctx, { lotId }) => {
    const { data, ui, rules } = ctx;
    const lot = rules.startedLots(data).find((row) => row.id === lotId);
    if (!lot || !ctx.can("fixRecord")) return null;
    const blocker = rules.lotBlocker(data, lot, { rodStatus: ctx.rodLotStatus });
    const body = blocker ? ui.callout("bad", esc(rules.downstreamText(blocker.kind, blocker.doc))) : `${effectsCallout(ctx, lotCancelEffects(ctx, lot))}${reasonField(ctx, "เช่น บันทึกซ้ำ")}`;
    const html = ui.dialog("lotCancel", `ยกเลิกล็อต · ${lot.id}`, `<form novalidate data-rf-form="cancelLot" data-rf-args='${esc(JSON.stringify({ lotId: lot.id }))}' data-rf-success="ยกเลิก {result} แล้ว" id="rf-lot-cancel">${body}</form>`, { footer: `${ui.closeButton("ไม่ยกเลิก")}<button class="btn rf-btn danger" type="submit" form="rf-lot-cancel"${blocker ? " disabled" : ""}>ยกเลิกล็อต</button>` });
    return { html };
  };

  // แก้ใบส่งมอบ: รอรับมอบ = จำนวนที่ส่ง · รับแล้ว = จำนวนที่รับจริง
  dialogs.transferFix = (ctx, { id }) => {
    const { data, ui, rules } = ctx;
    const transfer = data.transfers.find((row) => row.id === id);
    if (!transfer || !["in_transit", "received"].includes(transfer.status) || !ctx.can("fixRecord")) return null;
    const unit = unitText(transfer.uom);
    const lot = data.lots.find((row) => row.id === transfer.lotId);
    const sent = transfer.status === "in_transit";
    const used = +(Number(transfer.qtyReceived) - Number(transfer.remaining)).toFixed(3);
    const most = lot ? +(Number(lot.goodQty) - Number(lot.transferredQty) + Number(transfer.qtySent)).toFixed(3) : null;
    const control = sent
      ? ui.field(`จำนวนที่ส่ง (${unit})`, ui.input("qtySent", { type: "number", step: "any", value: String(transfer.qtySent), required: true }), { required: true, hint: most === null ? "" : esc(`ส่งได้ไม่เกิน ${most}`) })
      : ui.field(`จำนวนที่รับจริง (${unit})`, ui.input("qtyReceived", { type: "number", step: "any", value: String(transfer.qtyReceived), required: true }), { required: true, hint: esc(`ส่งมา ${transfer.qtySent}${used > 0 ? ` · ใช้ผลิตไปแล้ว ${used} (ไม่ต่ำกว่านี้)` : ""}`) });
    const body = `${ui.kv([["ล็อต", ui.mono(transfer.lotId)], ["เส้นทาง", esc(`${rules.STAGE_LABEL[transfer.from]} → ${rules.STAGE_LABEL[transfer.to]}`)]])}<div class="rf-grid rf-g2">${control}</div>${reasonField(ctx, "เช่น นับผิด")}`;
    const html = ui.dialog("transferFix", `แก้ไขใบส่งมอบ · ${transfer.id}`, `<form novalidate data-rf-form="correctTransfer" data-rf-args='${esc(JSON.stringify({ id: transfer.id }))}' data-rf-success="แก้ไข {result} แล้ว" id="rf-transfer-fix">${body}</form>`, { footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="rf-transfer-fix">บันทึกการแก้ไข</button>` });
    return { html };
  };

  dialogs.transferCancel = (ctx, { id }) => {
    const { data, ui, rules } = ctx;
    const transfer = data.transfers.find((row) => row.id === id);
    if (!transfer || !ctx.can("fixRecord")) return null;
    const blocker = rules.transferBlocker(data, transfer);
    const effects = [`ยอดส่งต่อของล็อต ${transfer.lotId} คืน ${rules.fmtNum(transfer.qtySent, 3)} ${unitText(transfer.uom)} (ส่งต่อใหม่ได้)`];
    const body = blocker ? ui.callout("bad", esc(rules.downstreamText(blocker.kind, blocker.doc))) : `${effectsCallout(ctx, effects)}${reasonField(ctx, "เช่น ส่งผิดล็อต")}`;
    const html = ui.dialog("transferCancel", `ยกเลิกใบส่งมอบ · ${transfer.id}`, `<form novalidate data-rf-form="cancelTransfer" data-rf-args='${esc(JSON.stringify({ id: transfer.id }))}' data-rf-success="ยกเลิก {result} แล้ว" id="rf-transfer-cancel">${body}</form>`, { footer: `${ui.closeButton("ไม่ยกเลิก")}<button class="btn rf-btn danger" type="submit" form="rf-transfer-cancel"${blocker ? " disabled" : ""}>ยกเลิกใบส่งมอบ</button>` });
    return { html };
  };

  // ยกเลิกใบเบิกที่จ่ายแล้วแต่ยังไม่ได้ผสม: เคมีทุกบรรทัดกลับล็อตเดิมในคลังที่ใบตัด
  dialogs.requisitionCancel = (ctx, { id }) => {
    const { data, ui, rules } = ctx;
    const requisition = data.requisitions.find((row) => row.id === id);
    if (!requisition || !ctx.can("fixRecord")) return null;
    const blocker = rules.requisitionBlocker(requisition, rules.startedLots(data));
    const store = rules.requisitionStore(requisition) === "RB" ? "คลังเคมี RB" : "คลังวัตถุดิบ (ST)";
    const lines = (requisition.lines ?? []).filter((line) => Number(line.actualKg) > 0).map((line) => `${line.materialCode} ${rules.fmtNum(line.actualKg, 3)} kg → ล็อต ${line.lotNo}`);
    const body = blocker ? ui.callout("bad", esc(rules.downstreamText(blocker.kind, blocker.doc)))
      : requisition.status !== "issued" ? ui.callout("bad", "ยกเลิกได้เฉพาะใบเบิกที่จ่ายแล้วและยังไม่ได้ผสม")
      : `${effectsCallout(ctx, [`เคมีกลับเข้า${store} ล็อตเดิม:`, ...lines, ...(requisition.extra ? [] : ["ใบสั่งผลิตเบิกชุดผสมนี้ใหม่ได้"])])}${reasonField(ctx, "เช่น เบิกผิดใบสั่งผลิต")}`;
    const off = Boolean(blocker) || requisition.status !== "issued";
    const html = ui.dialog("requisitionCancel", `ยกเลิกใบเบิก · ${requisition.id}`, `<form novalidate data-rf-form="cancelRequisition" data-rf-args='${esc(JSON.stringify({ id: requisition.id }))}' data-rf-success="ยกเลิก {result} แล้ว" id="rf-req-cancel">${body}</form>`, { wide: true, footer: `${ui.closeButton("ไม่ยกเลิก")}<button class="btn rf-btn danger" type="submit" form="rf-req-cancel"${off ? " disabled" : ""}>ยกเลิกใบเบิก</button>` });
    return { html };
  };

  // ---------- เบิกเคมี ----------
  // เบิก = สร้างใบเบิกและจ่ายทันที (dialog สร้างใบเบิก) · ใบเก่าที่ค้างสถานะ weighing มีปุ่ม "เบิกทั้งใบ" ปุ่มเดียว ไม่มีสถานีชั่งรายบรรทัดแล้ว
  pages.requisition = (ctx) => {
    const { data, ui, rules, params } = ctx;
    const { fmtDate, fmtDateTime, fmtNum } = rules;
    // รายการแสดงใบที่ถูกยกเลิกด้วย (ขีดฆ่า เหตุผลอยู่ใน title และในรายละเอียดของใบ)
    const all = ctx.allData ?? data;
    const list = [...all.requisitions].sort((a, b) => b.createdAt - a.createdAt);
    const selected = all.requisitions.find((row) => row.id === params.get("sel")) ?? list.find((row) => row.status === "weighing") ?? list[0] ?? null;
    const listHtml = list.map((requisition) => {
      const left = requisition.lines.filter((line) => line.actualKg === null).length;
      const returnState = rules.requisitionReturnState?.(data, requisition);
      // ผสมไปบางชุด = สถานะ "ผสมแล้ว m/n ชุด" แทน "จ่ายครบ รอผสม"
      const partly = requisition.status === "issued" && rules.mixedBatchCount(requisition, rules.startedLots(data)) > 0;
      // WO ที่ปิดแล้ว (เฉพาะใบคลัง RB) บอก "ปิดแล้ว" แทน "ถูกยกเลิก"
      const stateBadge = returnState === "pending" ? ui.badge("warn", rules.requisitionStore(requisition) === "RB" ? `WO ${woClosedText(data, requisition)} · รอคืนเข้าคลัง RB` : "WO ถูกยกเลิก · รอ ST รับคืน") : returnState === "returned" ? ui.badge("good", "รับคืนแล้ว") : partly ? ui.badge("info", rules.mixedText(requisition, rules.startedLots(data))) : ui.status(requisition.status);
      const badges = requisition.extra ? `<span class="rf-row">${ui.badge("warn", rules.EXTRA_LABEL)} ${stateBadge}</span>` : stateBadge;
      return `<a class="rf-list-item${requisition.id === selected?.id ? " is-selected" : ""}" href="${esc(ctx.pageUrl({ sel: requisition.id }))}"${requisition.id === selected?.id ? ' aria-current="true"' : ""}${isCancelledRow(requisition) ? ` title="${esc(cancelledTitle(requisition))}"` : ""}><div class="rf-row rf-between">${strike(`<strong class="rf-mono">${esc(requisition.id)}</strong>`, requisition)}${badges}</div><div class="small muted">${esc(`${requisition.orderId} · ${requisition.batches} ชุดผสม · ${fmtNum(requisition.totalKg, 1)} kg${left ? ` · ค้างจ่าย ${left}/${requisition.lines.length}` : ""}`)}</div></a>`;
    }).join("");

    let detail = ui.card(ui.empty("ยังไม่มีใบเบิก"));
    if (selected) {
      const order = data.orders.find((row) => row.id === selected.orderId);
      const recipe = ctx.rules.recipeOf(data.recipes, selected.recipeId, selected.recipeRevision);
      const parts = [];
      // ใบที่ผสมแล้ว = สีที่ใส่จริงของชุดแรก · ยังไม่ผสม = สีตามใบมาตรฐาน
      const mixedStd = rules.mixingLotsOf(selected, rules.startedLots(data)).find((lot) => rules.hasStd(lot.params))?.params.std;
      const colors = mixedStd !== undefined ? [mixedStd?.spec.color].filter(Boolean) : rules.mixColors(data, order);
      const returnState = rules.requisitionReturnState?.(data, selected);
      if (returnState === "pending") {
        // ใบเบิกคลัง RB (20261220010000): RB / ฝ่ายวางแผนคืนเข้าคลัง RB ล็อตเดิม · ใบเดิมของคลัง ST: ST รับคืน (สิทธิ์ตามคลังของใบ rightForRequisitionReturn)
        const rbStore = rules.requisitionStore(selected) === "RB";
        const button = returnButton(ctx, selected);
        const unmixed = rules.mixedBatchCount(selected, rules.startedLots(data)) > 0 ? `${rules.mixedText(selected, rules.startedLots(data))} เคมีของชุดที่ยังไม่ผสม` : "เคมีที่จ่ายไปแล้วยังไม่ได้ผสม";
        parts.push(ui.callout("warn", `<div class="rf-row rf-between"><span>${esc(rbStore ? `WO ${selected.orderId} ${woClosedText(data, selected)} ${unmixed} คืนเข้าคลังเคมี RB ล็อตเดิม` : `WO ${selected.orderId} ถูกยกเลิก ${unmixed} รอคลังวัตถุดิบ (ST) รับคืนเข้าล็อตเดิม`)}</span>${button}</div>`));
      }
      const returnedNote = returnState === "returned" ? selected.lines.find((line) => line.returnedAt) : null;
      // ใบเก่าของ WO ที่ยกเลิก (รอรับคืนหรือรับคืนแล้ว) ไม่มีปุ่มเบิกทั้งใบ: เบิกต่อหลังรับคืนจะหักสต็อกที่คืนอีกไม่ได้ (ฝั่งเซิร์ฟเวอร์ยังไม่ปฏิเสธ = งานต่อ)
      if (selected.status === "weighing" && !returnState) {
        parts.push(ui.callout("warn", `<div class="rf-row rf-between"><span>ใบเบิกเก่าที่ยังจ่ายไม่ครบ</span>${ui.button("เบิกทั้งใบ", { action: "issueRequisition", args: { id: selected.id }, className: "small", confirmText: `เบิกทั้งใบ ${selected.id}? ระบบจะหักสต็อกทุกรายการที่ยังไม่จ่ายตามสูตร`, success: `เบิก ${selected.id} แล้ว`, ariaLabel: `เบิกทั้งใบ ${selected.id}` })}</div>`));
      }
      // สถานะรายบรรทัดมีความหมายเฉพาะใบเก่าที่จ่ายไม่ครบ · ใบที่จ่ายแล้วแสดงสถานะที่ป้ายในรายการและแถบสรุปแล้ว
      const lineStatus = selected.status === "weighing";
      // ล็อตผสมของใบ (หนึ่งล็อตต่อหนึ่งชุดผสม) · ใบเดิมที่ไม่มีล็อตในข้อมูลแต่บอกเลขล็อตไว้ (consumedBy) แสดงเลขนั้น
      const mixedLots = rules.mixingLotsOf(selected, rules.startedLots(data));
      const mixedInto = mixedLots.length
        ? mixedLots.map((lot) => `${ui.mono(lot.id)}${rules.isBatchLot(lot) && selected.batches > 1 ? ` <span class="nowrap">${esc(`ชุดที่ ${lot.params.batchNo}`)}</span>` : ""}`).join("<br>")
        : selected.consumedBy ? ui.mono(selected.consumedBy) : "";
      const lineRows = selected.lines.map((line, i) => {
        const lot = data.materialLots.find((row) => row.lotNo === line.lotNo);
        const material = data.materials.find((row) => row.code === line.materialCode);
        return `<tr><td>${i + 1}</td><td>${esc(material?.name ?? "")}<div class="small muted rf-mono">${esc(line.materialCode)}</div></td><td class="nowrap">${esc(rules.partLabel(line.stage ?? 1))}</td><td class="rf-mono small">${esc(line.lotNo)}</td>
          <td class="small nowrap">${esc(fmtDate(lot?.expiry))}<div class="muted">${esc(lot?.location ?? "")}</div></td><td class="right rf-mono">${esc(fmtNum(line.actualKg ?? line.targetKg, 3))}</td>
          ${lineStatus ? `<td>${line.actualKg === null ? ui.badge("warn", "รอจ่าย") : ui.badge("good", "จ่ายแล้ว")}</td>` : ""}${returnedNote ? `<td class="right rf-mono">${esc(fmtNum(line.returnedKg ?? 0, 3))}</td>` : ""}</tr>`;
      });
      parts.push(ui.card(`<div class="rf-card-pad">${ui.kv([["ใบสั่งผลิต", esc(`${order?.id ?? "-"} · ${order?.customer ?? ""}`)], ["สูตร", esc(`${rules.recipeLabel(recipe)} · ${selected.batches} ชุดผสม · ${fmtNum(selected.totalKg, 2)} kg`)], colors.length ? ["สี", `${colors.map(root.MNP_RUBBERFLOW_COLOR ?? esc).join(" ")}${colors.length > 1 ? " เลือกตอนผสม" : ""}`] : null, ["ผู้ขอเบิก", esc(`${selected.requestedBy ?? "-"} · ${fmtDateTime(selected.createdAt)}`)],
        selected.extra ? ["เหตุผลที่เบิกเกิน", esc(selected.extra.reason ?? "")] : null,
        selected.issuedBy ? ["ผู้จ่าย", esc(`${selected.issuedBy} · ${fmtDateTime(selected.issuedAt)}`)] : null, mixedInto ? ["ใช้ผสมเป็น", mixedInto] : null,
        returnedNote ? ["ผู้รับคืน", esc(`${returnedNote.returnedBy || "-"} · ${fmtDateTime(returnedNote.returnedAt)}${returnedNote.returnNote ? ` · ${returnedNote.returnNote}` : ""}`)] : null,
        selected.cancelled ? ["ยกเลิกโดย", esc(`${selected.cancelled.by || "-"} · ${fmtDateTime(selected.cancelled.at)} · ${selected.cancelled.reason ?? ""}`)] : null])}</div>
        ${ui.table(["#", "วัตถุดิบ", "ขั้น", "ล็อตที่จ่าย (FEFO)", "หมดอายุ", { label: "จ่าย (kg)", className: "right" }, ...(lineStatus ? ["สถานะ"] : []), ...(returnedNote ? [{ label: "รับคืน (kg)", className: "right" }] : [])], lineRows)}`,
      // ยกเลิกใบ (หัวหน้า RB): ใบที่จ่ายแล้วและยังไม่ได้ผสม · ใบที่ผสมแล้วกดไม่ได้ (บอกล็อตผสมใน title) · ใบที่รับคืน / ยกเลิกแล้วไม่มีปุ่ม
      { title: `ใบเบิก ${esc(selected.id)}`, actions: isCancelledRow(selected) ? "" : `${ui.openButton("พิมพ์ป้าย", "tag", { kind: "requisition", id: selected.id }, { className: "secondary small" })}${["issued", "consumed"].includes(selected.status) && returnState !== "returned" ? fixButtons(ctx, { cancelDialog: "requisitionCancel", args: { id: selected.id }, label: selected.id, blocker: rules.requisitionBlocker(selected, all.lots) }) : ""}`, flush: true }));
      detail = `<div class="rf-stack">${parts.join("")}</div>`;
    }
    const html = `${ui.pageHead("เบิกเคมี", "แตกสูตรเป็นรายการเบิก จัดสรรล็อตตามหลัก FEFO บล็อกล็อตหมดอายุ และจ่ายทันทีเมื่อกดเบิก", `${ui.openButton("สร้างใบเบิก", "createRequisition", {}, { className: "" })}${ctx.can("extraRequisition") ? ui.openButton("เบิกเกินใบสั่งผลิต", "extraRequisition") : ""}`)}
      <div class="rf-split">${ui.card(`<div class="rf-list rf-list-tall">${listHtml || ui.empty("ยังไม่มีใบเบิก")}</div>`, { title: "ใบเบิก", flush: true })}${detail}</div>`;
    return { html };
  };

  // หน้าต่างเบิกเคมีตามสูตร · ใบปกติ: จำนวนชุดผสมมาจาก WO · เบิกเกินใบสั่งผลิต (หัวหน้า RB): WO ที่เปิดอยู่ทุกใบ (รวมที่เบิกครบแล้ว) กรอกจำนวนชุด 1–10 และเหตุผล
  dialogs.createRequisition = (ctx) => requisitionDialog(ctx, false);
  dialogs.extraRequisition = (ctx) => (ctx.can("extraRequisition") ? requisitionDialog(ctx, true) : null);
  function requisitionDialog(ctx, extra) {
    const { data, now, ui, rules } = ctx;
    const name = extra ? "extraRequisition" : "createRequisition";
    const formId = extra ? "rf-extra-req" : "rf-create-req";
    const { recipeLines, allocateFefo, fmtNum } = rules;
    // ลิสต์เฉพาะ WO ที่ยังมีชุดผสม (batch) ไม่ได้เบิก (เบิกครบแล้วไม่ขึ้นอีก) · จำนวนชุดผสมมาจาก WO ไม่ต้องกรอก
    const swatch = root.MNP_RUBBERFLOW_COLOR ?? esc;
    const batchesOf = (order) => {
      const recipe = rules.recipeOf(data.recipes, order.recipeId, order.recipeRevision);
      return recipe ? rules.nextRequisitionBatches(order, recipe, data.requisitions) : 0;
    };
    const orders = data.orders.filter((order) => ["released", "in_progress"].includes(order.status)
      && (extra ? rules.recipeOf(data.recipes, order.recipeId, order.recipeRevision) : batchesOf(order) > 0));
    const orderField = ui.field("ใบสั่งผลิต", ui.select("orderId", orders.map((order) => ({ value: order.id, label: `${order.id} · ${rules.orderLabel(order)}` })), { ...(extra ? { placeholder: "เลือกใบสั่งผลิต…" } : { value: orders[0]?.id ?? "" }), extra: "data-rf-order required" }), { required: true });
    const batchesField = extra
      ? ui.field("จำนวนชุดผสม", ui.input("batches", { type: "number", step: "1", min: 1, max: 10, required: true, extra: "data-rf-batches" }), { required: true })
      : ui.field("จำนวนชุดผสม", ui.input("batches", { type: "number", value: "", extra: "data-rf-batches readonly" }));
    const reasonInput = extra ? ui.field("เหตุผล", ui.input("extra.reason", { required: true, extra: 'minlength="3" maxlength="300"' }), { required: true }) : "";
    const body = !orders.length ? ui.empty(extra ? "ไม่มีใบสั่งผลิตที่เปิดอยู่" : "ไม่มีใบสั่งผลิตที่รอเบิกเคมี") : `<div class="rf-grid ${extra ? "rf-g2" : "rf-g3"}">
        ${orderField}
        ${batchesField}
        ${reasonInput}
        ${ui.field("หมายเหตุ", ui.input("note"))}
      </div><div class="muted small" data-rf-recipe-line></div>${extra ? "<div data-rf-normal-left></div>" : ""}<div data-rf-shortage></div><div data-rf-preview></div>`;
    const html = ui.dialog(name, extra ? "เบิกเกินใบสั่งผลิต" : "เบิกเคมีตามสูตร", `<form novalidate data-rf-form="createRequisition"${extra ? ' data-rf-right="extraRequisition"' : ""} data-rf-success="เบิก {result} แล้ว" id="${formId}">${body}</form>`, { footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="${formId}" data-rf-submit title="จ่ายทันที หักสต็อกตามล็อตที่แสดง"${orders.length ? "" : " disabled"}>เบิก</button>`, wide: true });
    const bind = (dialog, bindCtx) => {
      const submit = dialog.querySelector("[data-rf-submit]");
      const orderSelect = dialog.querySelector("[data-rf-order]");
      if (!orderSelect) return;
      const batches = dialog.querySelector("[data-rf-batches]");
      // คลังเคมี RB ไม่พอ (20261220010000): ขอเบิกส่วนที่ขาดจาก ST (หน้าต่างขอเบิกเติมจำนวนให้) · ST เป็นผู้สั่งซื้อเมื่อคลัง ST ไม่พอ
      const mayRequest = ctx.can("requestChem") && typeof (bindCtx ?? ctx).openDialog === "function";
      const reserved = rules.weighingReservedKg(data.requisitions, "RB", { remote: ctx.store.isRemote() });
      let shortRows = [];
      const paint = () => {
        const order = data.orders.find((row) => row.id === orderSelect.value);
        const recipe = order && rules.recipeOf(data.recipes, order.recipeId, order.recipeRevision);
        const left = order && recipe ? rules.remainingBatches(order, recipe, data.requisitions) : 0;
        let n = order ? batchesOf(order) : 0;
        if (extra) {
          const typed = Number(batches.value);
          n = order && Number.isInteger(typed) && typed >= 1 && typed <= rules.MAX_REQ_BATCHES ? typed : 0;
          dialog.querySelector("[data-rf-normal-left]").innerHTML = left > 0 ? ui.callout("info", esc(`ใบสั่งผลิตนี้ยังเบิกตามปกติได้อีก ${left} ชุด`)) : "";
        } else {
          batches.value = n ? String(n) : "";
          // เหลือเกิน 10 batch: ใบนี้เบิกได้ 10 ที่เหลือเบิกเป็นใบถัดไป (บอกใน title ไม่เพิ่มข้อความถาวร)
          batches.title = left > n ? `ใบนี้เบิกได้สูงสุด ${n} ชุดผสม · เหลืออีก ${left - n} ชุดผสม ต้องเบิกเป็นใบถัดไป` : "";
        }
        // บรรทัด "ไม่ใส่" (kg = 0) ไม่เบิกจึงไม่อยู่ในตัวอย่าง
        const preview = recipe && n ? recipeLines(recipe).filter((line) => line.kgPerBatch > 0).map((line) => ({ ...line, need: line.kgPerBatch * n, ...allocateFefo(data.materialLots, line.materialCode, line.kgPerBatch * n, now, reserved, "RB") })) : [];
        const short = preview.some((row) => row.shortage > 0.0001);
        // ปุ่ม "ขอเบิกจาก ST" เปิดหน้าต่างขอเบิกพร้อมจำนวนที่คลัง RB ขาดของใบเบิกนี้ (รวมต่อวัตถุดิบ)
        const shortBy = new Map();
        for (const row of preview) if (row.shortage > 0.0001) shortBy.set(row.materialCode, (shortBy.get(row.materialCode) ?? 0) + row.shortage);
        shortRows = [...shortBy].map(([materialCode, qtyKg]) => ({ materialCode, qtyKg }));
        // สีจากใบมาตรฐาน: หยิบไปพร้อมเคมี ใส่ตอนผสมขั้น 2 (ไม่ตัดสต็อกผงสี)
        const colors = order ? rules.mixColors(data, order) : [];
        dialog.querySelector("[data-rf-recipe-line]").innerHTML = recipe ? `${esc(`สูตร ${rules.recipeLabel(recipe)} · น้ำหนักรวม ${fmtNum(recipe.batchKg * n, 2)} kg`)}${colors.length ? `<p class="rf-req-color">${colors.length > 1 ? "เลือกสีตอนผสม" : "สีที่ใส่ตอนผสมขั้น 2"} ${colors.map((color) => `<strong>${swatch(color)}</strong>`).join(" ")}</p>` : ""}` : "";
        dialog.querySelector("[data-rf-shortage]").innerHTML = short ? ui.callout("bad", `<div>คลังเคมี RB มีพร้อมใช้ไม่พอ (ไม่นับล็อตหมดอายุหรือกักกัน)</div>${mayRequest ? '<button class="btn rf-btn secondary small" type="button" data-rf-po-short>ขอเบิกจาก ST</button>' : "<div>ให้แผนก RB ขอเบิกจาก ST ก่อน</div>"}`) : "";
        dialog.querySelector("[data-rf-preview]").innerHTML = ui.table(["วัตถุดิบ", "ขั้น", { label: "ต้องใช้ (kg)", className: "right" }, "ล็อตที่ระบบจะจ่าย (FEFO)"], preview.map((row) => `<tr><td class="rf-mono">${esc(row.materialCode)}</td><td class="nowrap">${esc(rules.partLabel(row.stage))}</td><td class="right rf-mono">${esc(fmtNum(row.need, 3))}</td><td class="small">${row.picks.map((pick) => `<div class="rf-mono">${esc(`${pick.lotNo} → ${pick.kg.toFixed(3)} kg`)}</div>`).join("")}${row.shortage > 0.0001 ? ui.badge("bad", `ขาด ${row.shortage.toFixed(2)} kg`) : ""}</td></tr>`), { emptyText: order ? "กรอกจำนวนชุดผสมก่อน" : "เลือกใบสั่งผลิตก่อน" });
        // เบิกเกิน: ยังไม่เลือก/ยังไม่กรอก = กดได้ แล้วฟอร์มบอกช่องที่ขาด
        if (submit) submit.disabled = (!extra && !order) || short;
      };
      orderSelect.addEventListener("change", paint);
      if (extra) batches.addEventListener("input", paint);
      // ปุ่มอยู่ในกล่องที่วาดซ้ำทุกครั้ง จึงผูกที่กล่อง: เปิดหน้าต่างขอเบิกจาก ST พร้อมส่วนที่ขาดของใบเบิกนี้ (แทน dialog นี้)
      dialog.querySelector("[data-rf-shortage]").addEventListener("click", (event) => {
        if (!event.target?.closest?.("[data-rf-po-short]")) return;
        (bindCtx ?? ctx).openDialog?.("chemRequest", { rows: shortRows });
      });
      paint();
    };
    return { html, bind };
  };

  // รับเคมีคืน (แผนก ST): ใบเบิกที่จ่ายแล้วของ WO ที่ยกเลิก · กรอกยอดที่คืนจริงต่อบรรทัด (ค่าเริ่ม = ที่จ่ายไป) คืนไม่ครบต้องมีเหตุผล · รับคืนได้ครั้งเดียวต่อใบ
  dialogs.returnRequisition = (ctx, { id }) => {
    const { data, now, ui, rules } = ctx;
    const { fmtDate, fmtDateTime, fmtNum } = rules;
    const requisition = data.requisitions.find((row) => row.id === id);
    if (!requisition || rules.requisitionReturnState?.(data, requisition) !== "pending") return null;
    // ล็อตที่ถูกนับในคลัง RB หลังจ่ายใบนี้: ยอดนับอาจรวมกองที่จะคืนแล้ว · เตือนอย่างเดียว (ทางออก = คืน 0 พร้อมเหตุผล)
    const counted = rules.countedSinceIssue(data, requisition);
    // นับพร้อมกันทุกล็อต (ใบนับเดียว) = บอกเวลาครั้งเดียวในคำเตือน · นับคนละครั้ง = บอกที่ล็อต
    const countTimes = [...new Set([...counted.values()].map((time) => fmtDateTime(time)))];
    const rows = requisition.lines.map((line) => {
      const lot = data.materialLots.find((row) => row.lotNo === line.lotNo);
      const issued = typeof line.actualKg === "number" ? line.actualKg : 0;
      // ผสมไปบางชุดแล้ว คืนได้เฉพาะส่วนของชุดที่ยังไม่ผสม (ยังไม่ผสมเลย = ยอดที่จ่าย)
      const most = rules.returnableKgOf(requisition, line, rules.startedLots(data));
      const state = lot ? rules.lotState(lot, now) : "";
      const control = issued > 0
        // แสดง 3 ตำแหน่ง (ยอดจ่ายจริงอาจยาวกว่านั้น) · issuedKg[] เก็บยอดที่คืนได้เต็ม: ค่าที่ห่างจากยอดนั้นไม่ถึง 0.0005 ส่งเป็นยอดเต็ม (คืนครบ)
        ? `<input type="hidden" name="issuedKg[]" value="${esc(String(most))}">${ui.input("returnedKg[]", { type: "number", step: "any", min: 0, value: String(+most.toFixed(3)), extra: `max="${esc(String(+most.toFixed(3)))}" aria-label="${esc(`คืน ${line.materialCode} (kg)`)}"` })}`
        : `<input type="hidden" name="issuedKg[]" value="0"><input type="hidden" name="returnedKg[]" value="0"><span class="muted">—</span>`;
      return `<tr><td class="rf-mono">${esc(line.materialCode)}</td><td class="rf-mono small">${esc(line.lotNo)}${state === "expired" || state === "hold" ? ` ${ui.badge("warn", state === "expired" ? "หมดอายุแล้ว" : "กักกัน")}` : ""}${counted.has(line.lotNo) ? ` ${ui.badge("warn", "นับแล้ว")}${countTimes.length > 1 ? `<div class="small muted">${esc(`เมื่อ ${fmtDateTime(counted.get(line.lotNo))}`)}</div>` : ""}` : ""}<div class="small muted">${esc(lot ? `หมดอายุ ${fmtDate(lot.expiry)}` : "ไม่พบล็อต")}</div></td><td class="right rf-mono">${esc(fmtNum(issued, 3))}</td><td class="right">${control}</td></tr>`;
    });
    const rbStore = rules.requisitionStore(requisition) === "RB";
    const right = root.MNP_RUBBERFLOW_STORE?.rightForRequisitionReturn?.(requisition) ?? "returnRequisition";
    const share = rules.mixedBatchCount(requisition, rules.startedLots(data)) > 0 ? ui.callout("warn", esc(`${rules.mixedText(requisition, rules.startedLots(data))} คืนได้เฉพาะส่วนของชุดที่ยังไม่ผสม และคืนแล้วจะยกเลิกล็อตผสมของใบนี้ไม่ได้`)) : "";
    const recount = counted.size ? ui.callout("warn", esc(`ล็อตที่มีป้าย “นับแล้ว” ถูกนับในคลัง RB หลังจ่ายใบเบิกนี้${countTimes.length === 1 ? ` (เมื่อ ${countTimes[0]})` : ""} ยอดนับอาจรวมเคมีกองนี้แล้ว ถ้ารวมแล้วให้คืน 0 และระบุเหตุผล ไม่อย่างนั้นยอดจะถูกบวกสองครั้ง`)) : "";
    const body = `${share}${recount}${ui.callout("info", rbStore ? "ยอดที่คืนบวกเข้าคลังเคมี RB ของล็อตเดิมแต่ละบรรทัด ล็อตคงวันหมดอายุและสถานะเดิม ใบเบิกผสมใบต่อไปจ่ายตาม FEFO จากคลัง RB" : "ยอดที่คืนบวกเข้าล็อตเดิมของแต่ละบรรทัด ล็อตคงวันหมดอายุและสถานะเดิม ล็อตที่หมดอายุแล้วยังใช้เบิกไม่ได้ (ระบบจ่ายตาม FEFO ข้ามล็อตนั้น)")}
      ${ui.table(["วัตถุดิบ", "ล็อตเดิม", { label: "จ่ายไป (kg)", className: "right" }, { label: "คืนจริง (kg)", className: "right", title: "ไม่มีของคืนใส่ 0" }], rows)}
      ${ui.field("เหตุผล (จำเป็นเมื่อคืนไม่ครบ)", ui.input("note", { placeholder: "เช่น หกระหว่างขนย้าย", extra: 'maxlength="300"' }))}`;
    const html = ui.dialog("returnRequisition", `${rbStore ? "คืนเข้าคลัง RB" : "รับเคมีคืน"} · ${requisition.id}`, `<form novalidate data-rf-form="returnRequisition" data-rf-right="${esc(right)}" data-rf-args='${esc(JSON.stringify({ id: requisition.id }))}' data-rf-success="${rbStore ? "คืนเคมีของใบเบิก {result} เข้าคลัง RB แล้ว" : "รับเคมีคืนตามใบเบิก {result} แล้ว"}" id="rf-return-req">${body}</form>`, { wide: true, footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="rf-return-req">${rbStore ? "คืนเข้าคลัง RB" : "รับคืนเข้าคลังวัตถุดิบ (ST)"}</button>` });
    return { html };
  };

  // ---------- คลังเคมีของ RB (20261220010000) ----------
  // ยอดเคมีที่ RB รับจาก ST ต่อล็อต (rbKg) · ใบขอเบิกจาก ST และใบคืนให้ ST พร้อมสถานะ · นับ / ปรับยอด (ผู้จัดการแผนก RB / ฝ่ายวางแผน: สิทธิ์ countRb) · ใช้จริงเทียบสูตร (rules.rbUsage)
  // ใบเบิกผสม (หน้าเบิกเคมี) ตัดคลังนี้ตามล็อต FEFO · ST จ่ายและรับคืนที่โมดูลคลังวัตถุดิบ (ST) #/st · RB ดูเคมีในคลัง ST ได้อย่างเดียวที่นั่น
  // สถานะของเอกสารคลังเคมี: ข้อความชุดเดียวกันทั้งหน้านี้และโมดูล ST (MNP_RUBBERFLOW_VIEWS.chemStatus)
  const CHEM_STATUS = Object.freeze({
    request: { open: ["warn", "รอ ST จ่าย"], partial: ["warn", "ST จ่ายบางส่วน"], done: ["good", "จ่ายครบแล้ว"], closed: ["", "ST ปิดยอดที่เหลือแล้ว"], cancelled: ["", "ยกเลิกแล้ว"] },
    return: { pending: ["warn", "รอ ST รับคืน"], received: ["good", "ST รับคืนแล้ว"], rejected: ["bad", "ST ไม่รับคืน (กลับคลัง RB)"] },
    count: { done: ["good", "นับแล้ว"] },
  });
  const chemStatus = (ui, doc) => { const [tone, text] = CHEM_STATUS[doc?.kind]?.[doc?.status] ?? ["", doc?.status ?? ""]; return ui.badge(tone, text); };
  const kgText = (rules, kg) => `${rules.fmtNum(Number(kg) || 0, 3)} kg`;
  const materialName = (data, code) => data.materials.find((row) => row.code === code)?.name ?? "";
  // บรรทัดของใบขอเบิก: ขอ / จ่ายแล้ว · ใบคืน: ล็อต kg · ใบนับ: ก่อน → นับได้ · ไม่เกิน 5 บรรทัด ที่เหลือบอกจำนวน
  const DOC_LINES = 5;
  function chemDocLines(ctx, doc) {
    const { rules } = ctx;
    const list = doc.lines ?? [];
    const line = (row) => (doc.kind === "request"
      ? `<li><span class="rf-mono">${esc(row.materialCode)}</span> <span class="nowrap">${esc(Number(row.issuedKg) > 0 ? `จ่ายแล้ว ${rules.fmtNum(row.issuedKg, 3)} จาก ${kgText(rules, row.qtyKg)}` : kgText(rules, row.qtyKg))}</span></li>`
      : doc.kind === "return" ? `<li><span class="rf-mono">${esc(row.lotNo)}</span> <span class="nowrap">${esc(kgText(rules, row.kg))}</span></li>`
      : `<li><span class="rf-mono">${esc(row.lotNo)}</span> <span class="nowrap">${esc(`${rules.fmtNum(row.beforeKg, 3)} → ${kgText(rules, row.countedKg)}`)}</span></li>`);
    return `<ul class="bom-job-parts">${list.slice(0, DOC_LINES).map(line).join("")}</ul>${list.length > DOC_LINES ? `<p class="small muted">${esc(`อีก ${list.length - DOC_LINES} รายการ`)}</p>` : ""}`;
  }
  // เวลา ผู้ทำ หมายเหตุ และเหตุผลของเอกสาร (บรรทัดเล็กใต้เลขที่)
  const chemDocMeta = (ctx, doc) => `<div class="small muted">${esc([ctx.rules.fmtDateTime(doc.createdAt), doc.createdBy].filter(Boolean).join(" · "))}</div>${doc.note ? `<div class="small muted">${esc(doc.note)}</div>` : ""}${doc.reason ? `<div class="small muted">${esc(`เหตุผล: ${doc.reason}`)}</div>` : ""}`;
  // ยอดพร้อมใช้ของวัตถุดิบในคลังที่ระบุ (ไม่นับล็อตกักกัน / หมดอายุ)
  const readyKg = (rules, lots, code, now, store) => lots.filter((lot) => lot.materialCode === code && rules.lotState(lot, now, store) === "available").reduce((sum, lot) => sum + rules.lotKg(lot, store), 0);

  // แท็บ "คลังเคมี RB" ของหน้า p=warehouse (หน้าคลังเรียกผ่าน MNP_RUBBERFLOW_VIEWS.rbStoreSection) · แท็บย่อยอยู่ใน ?view= (stock ตั้งต้น · requests · returns · usage)
  // คืน { actions: ปุ่มหัวหน้า, html: แถบแท็บย่อยและตาราง, search: ช่องค้นหา }
  const RB_TABS = Object.freeze([{ id: "stock", label: "ในคลัง RB" }, { id: "requests", label: "ใบขอเบิกจาก ST" }, { id: "returns", label: "ใบคืนให้ ST" }, { id: "usage", label: "ใช้จริงเทียบสูตร" }]);
  const USAGE_DAYS = Object.freeze([7, 30, 90]);
  const rbStoreSection = (ctx) => {
    const { data, now, ui, rules, params } = ctx;
    const tab = RB_TABS.some((entry) => entry.id === params.get("view")) ? params.get("view") : "stock";
    const docs = rules.chemDocsOf(data);
    let body = "";
    if (tab === "stock") {
      const stock = rules.rbStockLots(data, now).filter(({ lot }) => includes(`${lot.lotNo} ${lot.materialCode} ${materialName(data, lot.materialCode)}`, ctx.q));
      const rows = stock.map(({ lot, rbKg, state }) => {
        const days = Math.ceil((lot.expiry - now) / rules.DAY);
        return `<tr><td>${esc(materialName(data, lot.materialCode))}<div class="small muted rf-mono">${esc(lot.materialCode)}</div></td><td class="rf-mono small">${esc(lot.lotNo)}</td>
          <td class="nowrap">${esc(rules.fmtDate(lot.expiry))}<div class="small ${days < 0 ? "rf-late" : days < 30 ? "rf-warn-text" : "muted"}">${esc(days < 0 ? `เลยมา ${-days} วัน` : `อีก ${days} วัน`)}</div></td>
          <td class="right rf-mono">${esc(kgText(rules, rbKg))}</td><td>${state === "available" ? "" : ui.status(state)}</td></tr>`;
      });
      body = ui.table(["วัตถุดิบ", "ล็อต", "หมดอายุ", { label: "คงเหลือ", className: "right" }, ""], rows, { emptyText: ctx.q ? "ไม่พบเคมีที่ค้นหา" : "ยังไม่มีเคมีในคลัง RB ขอเบิกจาก ST ก่อน" });
    } else if (tab === "requests" || tab === "returns") {
      const kind = tab === "requests" ? "request" : "return";
      const list = docs.filter((doc) => doc.kind === kind && includes(`${doc.id} ${(doc.lines ?? []).map((line) => `${line.materialCode} ${line.lotNo ?? ""}`).join(" ")} ${doc.note ?? ""}`, ctx.q))
        .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
      const mayCancel = ctx.can("requestChem");
      const rows = list.map((doc) => {
        const cancel = kind === "request" && doc.status === "open" && mayCancel
          ? ui.button("ยกเลิกใบ", { action: "cancelChemicalRequest", args: { id: doc.id }, className: "secondary small", confirmText: `ยกเลิก ${doc.id}? ST ยังไม่ได้จ่ายเคมีของใบนี้ ยกเลิกแล้วแก้กลับไม่ได้`, success: "ยกเลิก {result} แล้ว", ariaLabel: `ยกเลิก ${doc.id}` }) : "";
        return `<tr><td><strong class="rf-mono">${esc(doc.id)}</strong>${chemDocMeta(ctx, doc)}</td><td>${chemDocLines(ctx, doc)}</td><td>${chemStatus(ui, doc)}</td><td class="right">${cancel}</td></tr>`;
      });
      body = ui.table(["ใบ", "รายการ", "สถานะ", { label: "", className: "right" }], rows, { emptyText: ctx.q ? "ไม่พบใบที่ค้นหา" : kind === "request" ? "ยังไม่มีใบขอเบิก" : "ยังไม่มีใบคืน" });
    } else {
      const days = USAGE_DAYS.includes(Number(params.get("days"))) ? Number(params.get("days")) : params.get("days") === "all" ? null : 30;
      const usage = rules.rbUsage(data, days === null ? {} : { since: now - days * rules.DAY });
      const num = (value) => `<td class="right rf-mono">${esc(rules.fmtNum(value, 3))}</td>`;
      const rows = usage.rows.filter((row) => includes(`${row.materialCode} ${materialName(data, row.materialCode)}`, ctx.q))
        .map((row) => `<tr><td>${esc(materialName(data, row.materialCode))}<div class="small muted rf-mono">${esc(row.materialCode)}</div></td>${num(row.receivedKg)}${num(row.recipeKg)}${num(row.returnedKg)}${num(row.expectedKg)}${num(row.countAdjustKg)}${num(row.onHandKg)}</tr>`);
      const total = usage.rows.length && !ctx.q ? [`<tr><td><strong>รวม</strong></td>${num(usage.totals.receivedKg)}${num(usage.totals.recipeKg)}${num(usage.totals.returnedKg)}${num(usage.totals.expectedKg)}${num(usage.totals.countAdjustKg)}${num(usage.totals.onHandKg)}</tr>`] : [];
      const range = ui.tabs([...USAGE_DAYS.map((value) => ({ id: String(value), label: `${value} วัน` })), { id: "all", label: "ทั้งหมด" }], days === null ? "all" : String(days), (id) => ctx.pageUrl({ tab: null, view: "usage", days: id === "30" ? null : id }));
      body = `${range}${ui.table(["วัตถุดิบ", { label: "รับจาก ST (kg)", className: "right" }, { label: "ใช้ตามสูตร (kg)", className: "right", title: "กิโลตามสูตรของใบเบิกผสมที่ตัดคลัง RB หักที่คืนเข้าคลัง RB เมื่อ WO ถูกยกเลิกหรือปิดแล้ว" }, { label: "คืนให้ ST (kg)", className: "right" },
        { label: "ควรเพิ่มตามสูตร (kg)", className: "right", title: "รับจาก ST − ใช้ตามสูตร − คืนให้ ST" }, { label: "ปรับจากการนับ (kg)", className: "right", title: "ยอดนับได้ − ยอดในระบบก่อนนับ · ติดลบ = ใช้จริงมากกว่าสูตรหรือสูญหาย" }, { label: "คงเหลือตอนนี้ (kg)", className: "right", title: "ยอดคลัง RB ตอนนี้ (ไม่ตามช่วงเวลา)" }], [...rows, ...total], { emptyText: "ยังไม่มีการรับ ใช้ หรือคืนเคมีในช่วงนี้" })}`;
    }
    const tabs = ui.tabs(RB_TABS, tab, (id) => ctx.pageUrl({ tab: null, view: id === "stock" ? null : id, q: null, days: null }));
    const factory = root.MNP_FACTORY;
    // ลิงก์ไปดูเคมีในคลัง ST: เฉพาะผู้ที่เปิดหน้านั้นได้ (โมดูล ST หรือ RB ที่ดูได้อย่างเดียว · MNP_ST_PAGES.access)
    const stAccess = typeof state !== "undefined" ? root.MNP_ST_PAGES?.access?.(state.employee) ?? null : null;
    const stLink = stAccess && factory ? ui.link("ดูเคมีในคลัง ST", factory.routeUrl("st", { tab: "stock", kind: "chem" }), "btn rf-btn secondary") : "";
    const anyStock = rules.rbStockLots(data, now).length > 0;
    const actions = [
      ui.openButton("ขอเบิกจาก ST", "chemRequest", {}, { className: "" }),
      anyStock ? ui.openButton("คืนให้ ST", "chemReturn", {}, { className: "secondary" }) : "",
      anyStock && ctx.can("countRb") ? ui.openButton("นับยอดคลัง RB", "rbCount", {}, { className: "secondary" }) : "",
      stLink,
    ].join("");
    return { actions, tabs, search: searchForm(ctx, "ค้นหารหัส ชื่อ ล็อต หรือเลขใบ…"), body };
  };
  root.MNP_RUBBERFLOW_VIEWS = Object.freeze({ ...(root.MNP_RUBBERFLOW_VIEWS ?? {}), rbStoreSection });

  // RB ขอเบิกเคมีจาก ST (ไม่ผูก WO): ทุกวัตถุดิบที่ใช้งานอยู่ (ช่องว่าง = ไม่ขอ) · args.rows = [{ materialCode, qtyKg }] เติมไว้ก่อนและอยู่บนสุด (ส่วนที่ขาดของใบเบิกผสม)
  dialogs.chemRequest = (ctx, { rows = [] } = {}) => {
    const { data, now, ui, rules } = ctx;
    const preset = new Map((Array.isArray(rows) ? rows : []).filter((row) => Number(row?.qtyKg) > 0).map((row) => [row.materialCode, Math.ceil(Number(row.qtyKg) * 1000) / 1000]));
    const materials = data.materials.filter((material) => material.active !== false)
      .sort((a, b) => Number(preset.has(b.code)) - Number(preset.has(a.code)) || a.code.localeCompare(b.code));
    if (!materials.length) return null;
    const lineRows = materials.map((material) => `<tr${preset.has(material.code) ? ' class="rf-po-need"' : ""}><td>${ui.mono(material.code)}<div class="small muted">${esc(material.name)}</div><input type="hidden" name="materialCode[]" value="${esc(material.code)}"></td>
      <td class="right rf-mono">${esc(rules.fmtNum(readyKg(rules, data.materialLots, material.code, now, "RB"), 3))}</td><td class="right rf-mono">${esc(rules.fmtNum(readyKg(rules, data.materialLots, material.code, now, "ST"), 3))}</td>
      <td>${ui.input("qtyKg[]", { type: "number", step: "any", min: 0, value: preset.has(material.code) ? String(preset.get(material.code)) : "", placeholder: "0", extra: `aria-label="${esc(`ขอเบิก ${material.code} (kg)`)}"` })}</td></tr>`);
    const body = `${preset.size ? ui.callout("warn", esc(`เติมจำนวนที่คลังเคมี RB ขาด ${preset.size} รายการให้แล้ว แก้ได้ก่อนส่ง`)) : ""}
      ${ui.table(["วัตถุดิบ", { label: "พร้อมใช้ในคลัง RB (kg)", className: "right" }, { label: "พร้อมจ่ายในคลัง ST (kg)", className: "right", title: "ไม่นับล็อตกักกันหรือหมดอายุ" }, "ขอเบิก (kg)"], lineRows)}
      ${ui.field("หมายเหตุ", ui.input("note", { placeholder: "เช่น ใช้กับ WO ที่จะปล่อยสัปดาห์หน้า", extra: 'maxlength="300"' }))}`;
    const html = ui.dialog("chemRequest", "ขอเบิกเคมีจาก ST", `<form novalidate data-rf-form="requestChemicals" data-rf-success="ส่งใบขอเบิก {result} ให้ ST แล้ว" id="rf-chem-request">${body}</form>`, { wide: true, footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="rf-chem-request">ขอเบิกจาก ST</button>` });
    return { html };
  };

  // RB คืนเคมีที่ไม่ใช้ให้ ST รายล็อต (ช่องว่าง = ไม่คืน) · ยอดออกจากคลัง RB ทันที ST รับคืนทั้งใบ หรือไม่รับคืน (ยอดกลับเข้าคลัง RB)
  dialogs.chemReturn = (ctx) => {
    const { data, now, ui, rules } = ctx;
    const lots = rules.rbStockLots(data, now);
    if (!lots.length) return null;
    const rows = lots.map(({ lot, rbKg, state }) => `<tr><td>${ui.mono(lot.materialCode)}<div class="small muted">${esc(materialName(data, lot.materialCode))}</div></td><td class="rf-mono small">${esc(lot.lotNo)}<input type="hidden" name="lotNo[]" value="${esc(lot.lotNo)}"><div class="small muted">${esc(`หมดอายุ ${rules.fmtDate(lot.expiry)}`)}</div>${state === "available" ? "" : ui.status(state)}</td>
      <td class="right rf-mono">${esc(rules.fmtNum(rbKg, 3))}</td><td>${ui.input("kg[]", { type: "number", step: "any", min: 0, value: "", placeholder: "0", extra: `max="${esc(String(+rbKg.toFixed(4)))}" aria-label="${esc(`คืน ${lot.lotNo} (kg)`)}"` })}</td></tr>`);
    const body = `${ui.callout("info", "ยอดที่คืนออกจากคลัง RB ทันที ST รับคืนทั้งใบตามยอดที่ส่ง หรือไม่รับคืน (ยอดกลับเข้าคลัง RB ล็อตเดิม)")}
      ${ui.table(["วัตถุดิบ", "ล็อต", { label: "ในคลัง RB (kg)", className: "right" }, "คืน (kg)"], rows)}
      ${ui.field("หมายเหตุ", ui.input("note", { placeholder: "เช่น เหลือจากการผสม", extra: 'maxlength="300"' }))}`;
    const html = ui.dialog("chemReturn", "คืนเคมีให้ ST", `<form novalidate data-rf-form="returnChemicals" data-rf-success="ส่งใบคืน {result} ให้ ST แล้ว" id="rf-chem-return">${body}</form>`, { wide: true, footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="rf-chem-return">คืนให้ ST</button>` });
    return { html };
  };

  // นับ / ปรับยอดคลัง RB รายล็อต (ผู้จัดการแผนก RB / ฝ่ายวางแผน) · ช่องว่าง = ไม่เปลี่ยน · ยอดนับไม่เกินที่ล็อตอยู่นอกคลัง ST (rules.rbCountCapKg) · ต้องมีเหตุผล
  dialogs.rbCount = (ctx) => {
    const { data, now, ui, rules } = ctx;
    const lots = rules.rbStockLots(data, now);
    if (!lots.length || !ctx.can("countRb")) return null;
    // ใบเบิกที่รอคืนเข้าคลัง RB: เคมีกองนั้นยังอยู่บนชั้นแต่ไม่อยู่ในยอดระบบ นับรวมแล้วคืนทีหลัง = บวกสองครั้ง · เตือนอย่างเดียว ไม่ห้ามบันทึก
    const waiting = rules.returnsBeforeCount(data, lots.map(({ lot }) => lot.lotNo));
    const waitingLots = new Set(waiting.flatMap((row) => row.lotNos));
    const returnFirst = waiting.length ? ui.callout("warn", `<div class="rf-stack rf-tight"><div>คืนเคมีของใบเบิกต่อไปนี้เข้าคลัง RB ก่อน แล้วค่อยนับล็อตที่มีป้าย “รอคืน” ไม่อย่างนั้นยอดจะถูกบวกสองครั้ง</div>${waiting.map(({ requisition }) => `<div class="rf-row rf-between"><strong class="rf-mono">${esc(requisition.id)}</strong>${returnButton(ctx, requisition, `คืน ${requisition.id} เข้าคลัง RB`)}</div>`).join("")}</div>`) : "";
    const rows = lots.map(({ lot, rbKg }) => `<tr><td>${ui.mono(lot.materialCode)}<div class="small muted">${esc(materialName(data, lot.materialCode))}</div></td><td class="rf-mono small">${esc(lot.lotNo)}${waitingLots.has(lot.lotNo) ? ` ${ui.badge("warn", "รอคืน")}` : ""}<input type="hidden" name="lotNo[]" value="${esc(lot.lotNo)}"></td>
      <td class="right rf-mono">${esc(rules.fmtNum(rbKg, 3))}</td><td>${ui.input("countedKg[]", { type: "number", step: "any", min: 0, value: "", placeholder: rules.fmtNum(rbKg, 3), extra: `max="${esc(String(+rules.rbCountCapKg(data, lot).toFixed(4)))}" aria-label="${esc(`นับได้ ${lot.lotNo} (kg)`)}"` })}</td></tr>`);
    const body = `${returnFirst}${ui.table(["วัตถุดิบ", "ล็อต", { label: "ในระบบ (kg)", className: "right" }, { label: "นับได้ (kg)", className: "right", title: "เว้นว่าง = ไม่เปลี่ยน" }], rows)}
      <div class="rf-grid rf-g2">${ui.field("เหตุผล", ui.input("reason", { required: true, placeholder: "เช่น นับสต็อกสิ้นเดือน", extra: 'minlength="3" maxlength="300"' }), { required: true })}${ui.field("หมายเหตุ", ui.input("note", { extra: 'maxlength="300"' }))}</div>`;
    const html = ui.dialog("rbCount", "นับยอดคลังเคมี RB", `<form novalidate data-rf-form="countRbStock" data-rf-success="บันทึกยอดนับ {result} แล้ว" id="rf-rb-count">${body}</form>`, { wide: true, footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="rf-rb-count">บันทึกยอดนับ</button>` });
    // ปุ่มคืนเปิดหน้าต่างคืนแทนหน้าต่างนี้: มีค่าที่กรอกไว้ต้องถามก่อน (ดักก่อนตัวเปิด dialog กลางของ module-rubberflow.js)
    const bind = (dialog, bindCtx) => dialog.addEventListener("click", async (event) => {
      const button = event.target?.closest?.('[data-rf-open="returnRequisition"]');
      if (!button || ![...dialog.querySelectorAll("#rf-rb-count input:not([type=hidden])")].some((input) => input.value.trim())) return;
      event.stopPropagation();
      if (await root.confirmDialog({ title: "ทิ้งยอดนับที่ยังไม่บันทึก?", message: "ยอดนับและเหตุผลที่กรอกไว้จะหายไป ต้องกรอกใหม่หลังคืนเคมี", confirmLabel: "ทิ้งแล้วไปคืนเคมี", cancelLabel: "กลับไปนับต่อ" })) (bindCtx ?? ctx).openDialog("returnRequisition", JSON.parse(button.dataset.rfArgs));
    }, true);
    return { html, bind };
  };
  root.MNP_RUBBERFLOW_VIEWS = Object.freeze({ ...(root.MNP_RUBBERFLOW_VIEWS ?? {}), chemStatus, chemDocLines, chemDocMeta });

  // ---------- สถานีที่ 1 ผสมยาง ----------
  // หนึ่งล็อตต่อหนึ่งชุดผสม · ใบเบิกที่เลือกไว้คงอยู่หลังบันทึก (หน้าวาดใหม่) จนกว่าจะผสมครบทุกชุด
  const MIX_FIELD_LABELS = { mixerTemp: "อุณหภูมิเครื่องผสม (°C)", dumpTemp: "อุณหภูมิปล่อยยาง (°C)", mixMin: "เวลาผสม (นาที)" };
  const mixFieldLabel = (stage, key) => (stage === 0 ? "เวลาเตรียม (นาที)" : MIX_FIELD_LABELS[key]);
  const partTitle = (stage) => (stage === 0 ? "เตรียมวัตถุดิบ" : `ผสมขั้น ${stage}`);
  // ส่วนบนของทุกสถานี (ตารางบันทึกหลายล็อต หรือทางไปงานของฉัน) มาจาก modules/rubberflow-pages-floor.js
  pages.mixing = (ctx) => {
    const { data, ui, rules } = ctx;
    const { fmtNum } = rules;
    const lots = data.lots.filter((lot) => lot.stage === "mixing");
    const top = root.MNP_RUBBERFLOW_FLOOR_UI.stationTop(ctx, "mixing");
    const html = `${ui.pageHead("สถานีที่ 1 · ผสมยาง", "บันทึกทีละขั้นเมื่อทำเสร็จ ระบบนับเวลาตากและกักล็อตที่อุณหภูมิหลุดช่วงให้เอง")}
      ${top.html}
      ${ui.statStrip([
        yieldStat(ctx, "mixing", "อัตราได้ของดี ห้องผสม", lots),
        { label: "ผลิตแล้วสะสม", value: `${fmtNum(lots.reduce((sum, lot) => sum + lot.goodQty, 0), 0)} kg` },
        { label: "ของเสียสะสม", value: `${fmtNum(lots.reduce((sum, lot) => sum + lot.scrapQty, 0), 1)} kg` },
      ])}
      ${stageLots(ctx, "mixing", [
        { label: "เครื่อง / กะ", render: (lot) => `${esc(lot.machine ?? "-")}<br>กะ ${esc(lot.shift ?? "-")}` },
        { label: "อุณหภูมิ / เวลาผสม", render: (lot) => withSteps(ctx, lot, `${rules.isBatchLot(lot) && Number(data.requisitions.find((row) => row.id === lot.sources?.[0]?.id)?.batches) > 1 ? `<div class="nowrap"><strong>${esc(`ชุดที่ ${lot.params.batchNo}`)}</strong></div>` : ""}${(lot.params.stages ?? []).map((row) => `<div class="nowrap">${esc(row.stage === 0 ? `เตรียมวัตถุดิบ: ${row.mixMin} นาที` : `ขั้น ${row.stage}: ${row.dumpTemp === undefined ? `เครื่อง ${row.mixerTemp}` : `ปล่อยยาง ${row.dumpTemp}`}°C · ${row.mixMin} นาที`)}</div>`).join("")}`) },
      ])}`;
    return { html, bind: top.bind };
  };

  // ---------- สถานีที่ 2 ฉีดขึ้นรูป ----------
  pages.extrusion = (ctx) => {
    const { data, ui, rules } = ctx;
    const { SPECS, fmtNum } = rules;
    const s = SPECS.extrusion;
    const lots = data.lots.filter((lot) => lot.stage === "extrusion");
    const avgRework = lots.length ? lots.reduce((sum, lot) => sum + (lot.params.reworkPct || 0), 0) / lots.length : 0;
    const top = root.MNP_RUBBERFLOW_FLOOR_UI.stationTop(ctx, "extrusion");
    const html = `${ui.pageHead("สถานีที่ 2 · ฉีดขึ้นรูป", "หยิบล็อตผสมที่ตากครบและผ่าน QC มาฉีดได้เลย วัดขนาดยางดิบเทียบใบมาตรฐาน")}
      ${top.html}
      ${ui.statStrip([
        yieldStat(ctx, "extrusion", "อัตราได้ของดี การฉีด", lots),
        { label: "ผลิตแล้วสะสม", value: fmtNum(lots.reduce((sum, lot) => sum + lot.goodQty, 0)), sub: "m / pcs" },
        { label: "ยางหมุนเวียนเฉลี่ย", value: `${avgRework.toFixed(1)}%`, sub: `เพดาน ${s.reworkMaxPct}%` },
      ])}
      ${stageLots(ctx, "extrusion", [
        // หัวดายมีเฉพาะล็อตที่บันทึกก่อนเลิกถาม (ล็อตใหม่มีเครื่องเดียว)
        ...(lots.some((lot) => lot.dieId) ? [{ label: "เครื่อง / หัวดาย", render: (lot) => `${esc(lot.machine ?? "-")}${lot.dieId ? `<br>${ui.mono(lot.dieId)}` : ""}` }] : []),
        { label: "รอบเครื่องและขนาด", render: (lot) => withSteps(ctx, lot, esc(rules.extrusionText(lot.params) || "-")) },
        { label: "หมุนเวียน", render: (lot) => esc(`${lot.params.reworkPct}%`) },
      ])}`;
    return { html, bind: top.bind };
  };

  // ---------- สถานีที่ 3 อบยาง ----------
  pages.curing = (ctx) => {
    const { data, ui, rules } = ctx;
    const { fmtNum } = rules;
    const lots = data.lots.filter((lot) => lot.stage === "curing");
    const top = root.MNP_RUBBERFLOW_FLOOR_UI.stationTop(ctx, "curing");
    const html = `${ui.pageHead("สถานีที่ 3 · อบยาง", "อบตามใบมาตรฐานของรหัสยาง (Oven, HCM หรือ Oven ต่อด้วย HCM) ค่าที่หลุดช่วงทำให้ล็อตถูกกัก")}
      ${top.html}
      ${ui.statStrip([
        yieldStat(ctx, "curing", "อัตราได้ของดี การอบ", lots),
        { label: "ผ่านการอบสะสม", value: fmtNum(lots.reduce((sum, lot) => sum + lot.goodQty, 0)), sub: "m / pcs" },
        { label: "ล็อตถูกกักกัน", value: String(lots.filter((lot) => lot.qc === "hold").length), tone: lots.some((lot) => lot.qc === "hold") ? "warn" : "" },
      ])}
      ${stageLots(ctx, "curing", [
        ...(lots.some((lot) => toolsOf(rules, lot).length) ? [{ label: "แม่พิมพ์ / สายอบ", render: (lot) => toolsOf(rules, lot).map(ui.mono).join("<br>") || "-" }] : []),
        { label: "สภาวะอบ", render: (lot) => withSteps(ctx, lot, esc(rules.cureText(lot.params))) },
      ])}`;
    return { html, bind: top.bind };
  };

  // ---------- สถานีที่ 4 ส่งมอบและบรรจุ ----------
  // ล็อตตกแต่งที่ส่งคลังยางเส้นยาว (SR) อยู่ที่ไหนแล้ว: ป้ายสถานะใต้ข้อความ "ส่งคลังยางเส้นยาว (SR)" จากข้อมูล BOM ที่โหลดอยู่ (ctx.bomRodLot) · ไม่มีข้อมูล = ไม่แสดงอะไร (ข้อความเดิม)
  // ป้ายเป็นลิงก์ไปหน้าล็อตของ SR เมื่อผู้ใช้เปิดโมดูล SR ได้
  const SR_STATE = Object.freeze({ pending: ["warn", () => "รอ SR รับเข้า"], stored: ["good", (sr) => `SR รับแล้ว${sr.location ? ` · ตำแหน่ง ${sr.location}` : ""}`], held: ["bad", () => "กักรอ QA"], returned: ["", () => "QA คืนให้แก้ไข"], scrapped: ["", () => "QA สั่งทิ้ง"], cancelled: ["", () => "ยกเลิกแล้ว"] });
  function srStateHtml(ctx, lot) {
    const sr = ctx.bomRodLot?.(lot.id);
    const entry = sr ? SR_STATE[sr.status] : null;
    if (!entry) return "";
    const badge = ctx.ui.badge(entry[0], entry[1](sr));
    return `<div class="small" data-rf-sr-state>${sr.href ? `<a href="${esc(sr.href)}" title="เปิดล็อตนี้ในคลังยางเส้นยาว (SR)">${badge}</a>` : badge}</div>`;
  }

  // ล็อตที่ส่งมอบให้ลูกค้าผ่าน WH อยู่ที่ไหนแล้ว (จากกล่องของล็อต): รอ WH รับเข้า / WH รับแล้ว / ส่งมอบแล้ว · ป้ายเป็นลิงก์ไปหน้าล็อตของ WH เมื่อผู้ใช้เปิดโมดูล WH ได้
  // CoA อยู่ที่โมดูล QA (#/qa?tab=coa · โรงงานขั้น 5): ลิงก์ไปที่ล็อตนั้นเฉพาะผู้ที่เปิดโมดูล QA ได้ (QA ฝ่ายวางแผน ผู้จัดการ) · แผนก RB ไม่เห็นปุ่ม (เห็นผล QC ของล็อตในคอลัมน์ QC อย่างเดียว)
  const canOpenQa = () => typeof state !== "undefined" && Boolean(root.MNP_FACTORY?.canOpenDeptModule?.(state.employee, "QA", "FACTORY_QA"));
  function qaCoaLink(ctx, lot) {
    const factory = root.MNP_FACTORY;
    return canOpenQa() ? ctx.ui.link("ดู CoA", factory.routeUrl("qa", { tab: "coa", lot: lot.id }), "btn rf-btn secondary small") : "";
  }
  function whStateHtml(ctx, lot) {
    const boxes = (ctx.data.fgBoxes ?? []).filter((box) => box.lotId === lot.id);
    if (!boxes.length || lot.qc !== "pass") return "";
    const count = (status) => boxes.filter((box) => box.status === status).length;
    const shipped = count("shipped");
    const [tone, text] = count("pending_wh") ? ["warn", "รอ WH รับเข้า"] : shipped === boxes.length ? ["", "ส่งมอบแล้ว"] : ["good", shipped ? `WH รับแล้ว · ส่งมอบแล้ว ${shipped}/${boxes.length}` : "WH รับแล้ว"];
    const badge = ctx.ui.badge(tone, text);
    const factory = root.MNP_FACTORY;
    const open = typeof state !== "undefined" && Boolean(factory?.canOpenDeptModule?.(state.employee, "WH", "FACTORY_WH"));
    return `<div class="small" data-rf-wh-state>${open ? `<a href="${esc(factory.routeUrl("wh", { lot: lot.id }))}" title="เปิดล็อตนี้ในคลังสินค้าสำเร็จรูป (WH)">${badge}</a>` : badge}</div>`;
  }

  pages.finishing = (ctx) => {
    const { data, ui, rules } = ctx;
    const { fmtNum } = rules;
    const lots = data.lots.filter((lot) => lot.stage === "finishing");
    const top = root.MNP_RUBBERFLOW_FLOOR_UI.stationTop(ctx, "finishing");
    const html = `${ui.pageHead("สถานีที่ 4 · ส่งมอบและบรรจุ", "ตัดแต่งครีบ ตรวจ 100% แล้วส่งเข้าคลังยางเส้นยาว (SR) หรือบรรจุกล่องให้คลังสินค้าสำเร็จรูป (WH) รับเข้า")}
      ${top.html}
      ${ui.statStrip([
        yieldStat(ctx, "finishing", "อัตราได้ของดี ตกแต่ง", lots),
        { label: "ผ่าน QC สะสม", value: fmtNum(lots.reduce((sum, lot) => sum + lot.goodQty, 0)), sub: "m / pcs" },
        { label: "กล่องรอ WH รับเข้า", value: String(data.fgBoxes.filter((box) => box.status === "pending_wh").length) },
        { label: "ล็อตพร้อมออก CoA", value: String(lots.filter((lot) => lot.qc === "pass").length) },
      ])}
      ${stageLots(ctx, "finishing", [
        { label: "บรรจุ", render: (lot) => {
          const toSr = data.orders.find((row) => row.id === lot.orderId)?.sourceJobId && !(Number(lot.boxes) > 0);
          if (!toSr) return `${esc(`${lot.boxes} กล่อง × ${fmtNum(lot.params.perBox)} · เกรด ${lot.grade}`)}${whStateHtml(ctx, lot)}`;
          return `${esc(`ส่งคลังยางเส้นยาว (SR) · เกรด ${lot.grade}`)}${srStateHtml(ctx, lot)}`;
        } },
        ...(canOpenQa() ? [{ label: "CoA", render: (lot) => qaCoaLink(ctx, lot) }] : []),
      ])}`;
    return { html, bind: top.bind };
  };

  // ---------- ใบส่งมอบเดิม (ก่อน 20270309010000 · สถานีถัดไปหยิบล็อตได้เองแล้ว ไม่มีใบใหม่) ----------
  pages.wip = (ctx) => {
    const { data, ui, rules, params } = ctx;
    const { STAGE_LABEL, fmtDateTime, fmtNum } = rules;
    const waiting = data.transfers.filter((transfer) => transfer.status === "in_transit").length;
    const first = waiting ? "in_transit" : "received";
    const tab = ["in_transit", "received", "all"].includes(params.get("tab")) ? params.get("tab") : first;
    // แท็บ "ทั้งหมด" แสดงใบที่ถูกยกเลิกด้วย (ขีดฆ่า เหตุผลใน title และประวัติใต้เลขที่)
    const all = ctx.allData ?? data;
    const rows = [...all.transfers].sort((a, b) => b.createdAt - a.createdAt).filter((transfer) => tab === "all" || transfer.status === tab).filter((transfer) => includes(`${transfer.id} ${transfer.lotId} ${transfer.orderId}`, ctx.q));
    const transferRows = rows.map((transfer) => {
      const cancelled = isCancelledRow(transfer);
      const diff = transfer.qtyReceived === null || transfer.qtyReceived === undefined ? null : transfer.qtyReceived - transfer.qtySent;
      const buttons = cancelled ? "" : `${ui.openButton("ป้าย", "tag", { kind: "transfer", id: transfer.id }, { className: "secondary small", ariaLabel: `พิมพ์ป้าย ${transfer.id}` })}${transfer.status === "in_transit" ? ui.openButton("รับมอบ", "receive", { id: transfer.id }, { className: "small" }) : ""}${fixButtons(ctx, { editDialog: "transferFix", cancelDialog: "transferCancel", args: { id: transfer.id }, label: transfer.id, blocker: rules.transferBlocker(all, transfer) })}`;
      return `<tr${cancelled ? ' class="is-cancelled"' : ""}><td>${strike(ui.mono(transfer.id), transfer)}<div class="small muted">${esc(`${fmtDateTime(transfer.createdAt)} · ${transfer.createdBy ?? "-"}`)}</div>${fixLog(ctx, transfer)}</td><td class="rf-mono small">${esc(transfer.lotId)}<div class="muted">${esc(transfer.orderId)}</div></td>
        <td class="small">${esc(`${STAGE_LABEL[transfer.from]} → ${STAGE_LABEL[transfer.to]}`)}</td><td class="right nowrap">${strike(esc(`${fmtNum(transfer.qtySent, 2)} ${unitText(transfer.uom)}`), transfer)}</td><td class="right">${diff === null ? "-" : strike(esc(fmtNum(transfer.qtyReceived, 2)), transfer)}</td>
        <td class="right${diff < 0 ? " rf-late" : ""}">${diff === null ? "-" : esc(fmtNum(diff, 2))}</td><td>${cancelled ? `<span title="${esc(cancelledTitle(transfer))}">${ui.status("cancelled")}</span>` : ui.status(transfer.status)}${transfer.condition && transfer.condition !== "ok" ? `<div class="small rf-warn-text">${esc(transfer.condition)}</div>` : ""}</td>
        <td class="right"><div class="rf-row rf-end rf-row-acts">${buttons}</div></td></tr>`;
    });
    const tabs = ui.tabs([{ id: "in_transit", label: `รอรับมอบ (${waiting})` }, { id: "received", label: "รับมอบแล้ว" }, { id: "all", label: "ทั้งหมด" }], tab, (id) => ctx.pageUrl({ tab: id === first ? null : id, q: null }));
    const html = `${ui.pageHead("ใบส่งมอบเดิม", "ใบระหว่างสถานีที่สร้างไว้ก่อนเปลี่ยนวิธีทำงาน ใบที่ยังใช้ไม่หมดหยิบใช้ต่อได้จากงานของฉัน")}
      ${ui.card(`<div class="rf-listbar">${tabs}${searchForm(ctx, "ค้นหาใบส่งมอบ ล็อต ใบสั่งผลิต…")}</div>${ui.table(["ใบส่งมอบ", "ล็อตต้นทาง", "เส้นทาง", { label: "ส่ง", className: "right" }, { label: "รับจริง", className: "right" }, { label: "ผลต่าง", className: "right" }, "สถานะ", { label: "", className: "right" }], transferRows, { emptyText: tab === "in_transit" && !ctx.q ? "ไม่มีใบส่งมอบที่รอรับ" : "ไม่มีใบส่งมอบ", className: "rf-lots" })}`, { flush: true })}`;
    return { html };
  };

  dialogs.receive = (ctx, { id }) => {
    const { data, ui, rules } = ctx;
    const transfer = data.transfers.find((row) => row.id === id);
    if (!transfer) return null;
    const body = `${ui.kv([["ล็อต", ui.mono(transfer.lotId)], ["เส้นทาง", esc(`${rules.STAGE_LABEL[transfer.from]} → ${rules.STAGE_LABEL[transfer.to]}`)], ["จำนวนที่ส่ง", esc(`${transfer.qtySent} ${unitText(transfer.uom)}`)]])}
      <div class="rf-grid rf-g2">${ui.field(`จำนวนที่ตรวจนับ/ชั่งได้จริง (${unitText(transfer.uom)})`, ui.input("qtyReceived", { type: "number", step: "any", value: String(transfer.qtySent), required: true, extra: "data-rf-received" }), { required: true })}
      ${ui.field("สภาพชิ้นงาน / ภาชนะ", ui.select("condition", [{ value: "ok", label: "สมบูรณ์" }, { value: "ภาชนะชำรุด", label: "ภาชนะชำรุด / ป้ายเลือน" }, { value: "ปริมาณขาด", label: "ปริมาณขาดเกินเกณฑ์" }]))}</div><div data-rf-diff></div>`;
    const html = ui.dialog("receive", `รับมอบงาน · ${transfer.id}`, `<form novalidate data-rf-form="receiveTransfer" data-rf-args='${esc(JSON.stringify({ id: transfer.id }))}' data-rf-success="รับมอบงานแล้ว สถานีเริ่มผลิตได้" id="rf-receive">${body}</form>`, { footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="rf-receive">ยืนยันรับเข้า</button>` });
    const bind = (dialog) => {
      const input = dialog.querySelector("[data-rf-received]");
      const paint = () => {
        const diff = Number(input.value) - transfer.qtySent;
        dialog.querySelector("[data-rf-diff]").innerHTML = Math.abs(diff) > 1e-9 && input.value !== "" ? ui.callout(diff < 0 ? "warn" : "info", esc(`ผลต่าง ${rules.fmtNum(diff, 2)} ${unitText(transfer.uom)} จะถูกบันทึกในประวัติการส่งมอบ`)) : "";
      };
      input.addEventListener("input", paint);
    };
    return { html, bind };
  };

  root.MNP_RUBBERFLOW_LINE = { stageYield };
})(typeof window !== "undefined" ? window : globalThis);
