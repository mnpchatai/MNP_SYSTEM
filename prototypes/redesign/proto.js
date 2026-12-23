/* PROTOTYPE: ลองหน้าตา 3 แบบ (A กล่องงาน / B ผังโรงงาน / C ทีละใบ) ข้อมูลสมมติจาก data.js · ทุกปุ่มเปลี่ยนข้อมูลใน localStorage ของเบราว์เซอร์เท่านั้น */
{
const { TYPES, DEPTS, STATUS, orders, me } = window.PROTO;
const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const KEY = "mnp-redesign-proto-1";
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const saved = load();
const S = { v: "s", s: "home", sel: null, dept: null, type: "", q: "", dec: null, skip: [], phone: false, reqs: saved.reqs || structuredClone(window.PROTO.reqs), pick: saved.pick || {}, note: saved.note || "" };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ reqs: S.reqs, pick: S.pick, note: S.note })); } catch { /* เปิดแบบไม่ให้เก็บข้อมูลก็ยังลองได้ */ } };

const IC = {
  home: "M3 11l9-8 9 8M5 9.5V21h14V9.5M10 21v-6h4v6", inbox: "M3 13h5l1.5 3h5L16 13h5M5 5h14l2 8v6H3v-6z", doc: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6", factory: "M3 21V10l6 4v-4l6 4V4h5v17zM8 18h1M12 18h1M16 18h1",
  wrench: "M14.5 6.5a4 4 0 0 1 5-1l-3 3 1 2 2 1 3-3a4 4 0 0 1-5.500 5L8 22l-4-4 8.500-8.500a4 4 0 0 1 2-3z", stamp: "M9 13c0-3-2-4-2-6.500a5 5 0 0 1 10 0C17 9 15 10 15 13M5 13h14v4H5zM5 21h14", tag: "M3 12V4h8l10 10-8 8zM7.500 8v.01", monitor: "M3 4h18v12H3zM9 20h6M12 16v4",
  plus: "M12 5v14M5 12h14", x: "M6 6l12 12M18 6L6 18", back: "M15 5l-7 7 7 7", search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M16 16l5 5", board: "M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v13h-4z", box: "M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8", grid: "M4 4h16v16H4zM4 10h16M10 4v16", more: "M5 12h.01M12 12h.01M19 12h.01",
};
const ic = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${IC[n] || IC.box}"/></svg>`;
const pill = (r) => { const [t, c, g] = STATUS[r.status]; return `<span class="pill" style="--c:var(${c})"><b>${g}</b>${t}</span>`; };
const urgent = (r) => r.urgent && open(r) ? `<span class="pill" style="--c:var(--bad)"><b>!</b>ด่วน</span>` : "";
const tile = (r) => `<span class="tile" data-m="${r.type}">${ic(TYPES[r.type][1])}</span>`;
const open = (r) => !["done", "approved", "rejected"].includes(r.status);
const age = (r) => r.age === 0 ? "วันนี้" : r.age === 1 ? "เมื่อวาน" : `${r.age} วันก่อน`;
const dept = (c) => (DEPTS.find((d) => d[0] === c) || [c, "ซ่อมบำรุง"])[1];
const mine = () => S.reqs.filter((r) => r.status === "pending").sort((a, b) => b.urgent - a.urgent || b.age - a.age);
const late = () => S.reqs.filter((r) => open(r) && r.status !== "pending" && r.age >= 5).sort((a, b) => b.age - a.age);
const found = () => S.reqs.filter((r) => (!S.type || r.type === S.type) && (!S.q || `${r.id} ${r.title} ${r.by} ${r.dept}`.toLowerCase().includes(S.q.toLowerCase()))).sort((a, b) => a.age - b.age);
const byId = (id) => S.reqs.find((r) => r.id === id);
const at = (code) => orders.filter((o) => DEPTS[o.at][0] === code).sort((a, b) => !!b.prob - !!a.prob || a.due - b.due);
const due = (o) => o.due < 0 ? `<span class="bad">เลยกำหนด ${-o.due} วัน</span>` : o.due === 0 ? `<span class="bad">ส่งวันนี้</span>` : `ส่งใน ${o.due} วัน`;
const facts = (r) => `<dl class="facts">${Object.entries(r.facts).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>`;
const who = (r) => `${esc(r.by)} · ${esc(dept(r.dept))} · ${age(r)}`;
const history = (r) => {
  const l = [["", "ส่งคำร้อง", r.by], ["", "หัวหน้าแผนกอนุมัติ", "หัวหน้า " + r.dept], ...r.log];
  if (open(r)) l.push(["w", STATUS[r.status][0], r.status === "pending" ? me : r.status === "assign" ? "หัวหน้าแผนกซ่อมบำรุง" : r.status === "verify" ? r.by : "แผนก " + dept(r.dept)]);
  else if (!r.log.length) l.push([r.status === "rejected" ? "x" : "", STATUS[r.status][0], me]);
  return `<ul class="hist">${l.map(([c, a, b, n]) => `<li class="${c}"><b>${esc(a)}</b><div class="sub">${esc(b)}${n ? ` · “${esc(n)}”` : ""}</div></li>`).join("")}</ul>`;
};
// ตัวตัดสิน: กติกาเดียวกับระบบจริง (อนุมัติ → ยืนยัน → ส่งทันที · ไม่อนุมัติ/ขอข้อมูลต้องมีเหตุผล) ใช้ร่วมทุกแบบ
const decide = (r) => {
  if (r.status !== "pending") return `<p class="sub">ใบนี้ไม่ต้องรอคุณตัดสินใจ</p>`;
  const m = S.dec && S.dec.id === r.id ? S.dec.mode : "";
  const after = r.type === "MT" ? "ส่งต่อให้หัวหน้า MT มอบหมายช่าง" : "ปิดขั้นอนุมัติ แล้วแจ้งผู้ยื่น";
  if (m === "ok") return `<div class="dec"><p><b>ยืนยันอนุมัติ ${r.id}</b> · ${after}</p><div class="btns two"><button class="btn" data-a="dec:">ยกเลิก</button><button class="btn ok" data-a="send:ok" id="f-ok">ยืนยันอนุมัติ</button></div></div>`;
  if (m) return `<div class="dec"><label for="why"><b>${m === "no" ? "เหตุผลที่ไม่อนุมัติ" : "ต้องการข้อมูลอะไรเพิ่ม"}</b> <span class="sub">(จำเป็น)</span></label><textarea id="why" rows="2"></textarea><p class="err" id="whye" role="alert"></p><div class="btns two"><button class="btn" data-a="dec:">ยกเลิก</button><button class="btn ${m === "no" ? "red" : "pri"}" data-a="send:${m}">${m === "no" ? "ส่งผลไม่อนุมัติ" : "ส่งคำถาม"}</button></div></div>`;
  return `<div class="dec"><div class="btns"><button class="btn bad" data-a="dec:no" data-id="${r.id}">ไม่อนุมัติ</button><button class="btn ask" data-a="dec:ask" data-id="${r.id}">ขอข้อมูลเพิ่ม</button><button class="btn ok" data-a="dec:ok" data-id="${r.id}">อนุมัติ</button></div></div>`;
};
const chips = () => `<div class="chips" role="group" aria-label="ประเภท">${[["", "ทั้งหมด"], ...Object.entries(TYPES).map(([k, v]) => [k, v[0]])].map(([k, t]) => `<button data-a="type:${k}" aria-pressed="${S.type === k}">${t}</button>`).join("")}</div>`;
const search = () => `<label class="search">${ic("search")}<input id="q" type="search" placeholder="ค้นเลขที่ เรื่อง ผู้แจ้ง" aria-label="ค้นหา" value="${esc(S.q)}"></label>`;
const none = (t) => `<p class="empty">${t}</p>`;

/* ===== A กล่องงาน: รายการซ้าย อ่านและตัดสินใจขวา ไม่ต้องเปลี่ยนหน้า ===== */
function VariantA() {
  const nav = [["home", "inbox", "งานของฉัน"], ["list", "doc", "คำร้อง"], ["factory", "factory", "โรงงาน"]];
  let list, title, pane, cur = S.sel && byId(S.sel);
  const it = (r) => `<button class="it" data-m="${r.type}" data-a="sel" data-id="${r.id}" ${cur && cur.id === r.id ? 'aria-current="true"' : ""}>${tile(r)}<span class="id">${r.id}</span><span class="sub">${age(r)}</span><strong>${esc(r.title)}</strong><span class="row">${pill(r)}${urgent(r)}</span></button>`;
  if (S.s === "factory") {
    const d = S.dept || "RB", os = at(d), n = os.filter((o) => o.prob).length;
    title = "โรงงาน";
    list = DEPTS.map(([c, t]) => { const w = at(c), p = w.filter((o) => o.prob).length; return `<button class="it" data-m="${c}" data-a="dept" data-id="${c}" ${c === d ? 'aria-current="true"' : ""}><span class="tile"><b>${c}</b></span><strong style="grid-column:2">${t}</strong><span class="count" style="background:var(--m)">${w.length}</span><span class="row sub">${p ? `<span class="bad">ติดปัญหา ${p} ใบ</span>` : "เดินงานปกติ"}</span></button>`; }).join("");
    pane = `<div class="scroll" data-k="pane"><div class="hero" data-m="${d}"><button class="btn back" data-a="close" style="color:#10203b;background:#fff">${ic("back")}แผนกทั้งหมด</button><h2>${dept(d)} (${d})</h2><p>${os.length} ใบสั่งผลิตอยู่ที่แผนกนี้${n ? ` · ติดปัญหา ${n} ใบ` : ""}</p></div><div class="body">${os.length ? `<div>${os.map((o) => `<div class="ord" data-m="${d}"><div><b>${o.item}</b><div class="sub">${o.id} · ${o.cust}</div></div><div>${o.qty.toLocaleString()} ชิ้น</div><div><div class="bar" title="ทำแล้ว ${o.pct}%"><i style="width:${o.pct}%"></i></div><span class="sub">${o.pct}%</span></div><div>${due(o)}${o.prob ? `<div class="bad"><b>${o.prob}</b></div>` : ""}</div></div>`).join("")}</div>` : none("ยังไม่มีงานที่แผนกนี้")}</div></div>`;
  } else {
    if (S.s === "home") { const a = mine(), b = late(); title = "งานของฉัน"; list = `<p class="grp">รอคุณอนุมัติ ${a.length} ใบ</p>${a.map(it).join("") || none("อนุมัติครบแล้ว ไม่มีใบค้าง")}<p class="grp">ค้างเกิน 5 วัน ควรติดตาม ${b.length} ใบ</p>${b.map(it).join("")}`; cur = cur || a[0]; }
    else { const f = found(); title = "คำร้องทั้งหมด"; list = f.map(it).join("") || none("ไม่พบคำร้องตามที่ค้น"); cur = cur || f[0]; }
    if (cur && !S.sel) list = list.replace(`data-id="${cur.id}"`, `data-id="${cur.id}" aria-current="true"`);
    pane = cur ? `<div class="scroll" data-k="pane${cur.id}"><div class="hero" data-m="${cur.type}"><button class="btn back" data-a="close" style="color:#10203b;background:#fff">${ic("back")}กลับไปรายการ</button><p class="id">${TYPES[cur.type][0]} · ${cur.id}</p><h2>${esc(cur.title)}</h2><div class="row">${pill(cur)}${urgent(cur)}<span>${who(cur)}</span></div></div><div class="body two"><div style="display:grid;gap:24px;align-content:start"><p style="font-size:17px">${esc(cur.desc)}</p>${facts(cur)}</div><div><h3 style="margin-bottom:12px">เส้นทางของใบ</h3>${history(cur)}</div></div></div>${cur.status === "pending" ? `<footer>${decide(cur)}</footer>` : ""}` : none("เลือกรายการทางซ้าย");
  }
  return `<div class="A ${S.sel || (S.s === "factory" && S.dept) ? "open" : ""}"><nav aria-label="เมนูหลัก"><div class="logo">MNP</div>${nav.map(([k, i, t]) => `<button data-a="go:${k}" ${S.s === k ? 'aria-current="page"' : ""}>${ic(i)}${t}${k === "home" && mine().length ? `<span class="count">${mine().length}</span>` : ""}</button>`).join("")}<button data-a="new">${ic("plus")}สร้างคำร้อง</button><div class="sp"></div><button class="opt2" data-a="na">${ic("more")}สำนักงาน / อื่น ๆ</button></nav><div class="col"><header><h1>${title}</h1>${S.s === "list" ? search() + chips() : ""}</header><div class="scroll" data-k="alist${S.s}">${list}</div></div><section class="pane" aria-label="รายละเอียด">${pane}</section></div>`;
}

/* ===== B ผังโรงงาน: ผังสายการผลิตคือเมนู คำร้องเป็นบอร์ดตามสถานะ รายละเอียดเลื่อนจากขวา ===== */
function VariantB() {
  const card = (r) => `<button class="card" data-m="${r.type}" data-a="sel" data-id="${r.id}"><span class="row" style="justify-content:space-between"><span class="tag">${ic(TYPES[r.type][1])}${r.id}</span><span class="sub">${age(r)}</span></span><strong>${esc(r.title)}</strong><span class="row"><span class="sub">${esc(r.by)} · ${r.dept}</span>${urgent(r)}</span></button>`;
  let body;
  if (S.s === "home") {
    const d = S.dept || "RB", rs = S.reqs.filter((r) => r.dept === d && open(r)), os = at(d), m = mine();
    const st = ([c, t], i) => { const w = at(c), p = w.filter((o) => o.prob).length, mid = i > 3 && i < 7; return `<button class="st ${mid ? "mid" : ""} ${c === "WH" ? "last" : ""}" data-m="${c}" data-a="dept" data-id="${c}" aria-pressed="${c === d}" style="grid-column:${i < 4 ? i + 1 : mid ? 5 : i - 1}${mid ? `;grid-row:${i - 3}` : ""}"><b>${c}</b><span>${t}</span><span class="n" title="ใบสั่งผลิต">${w.length}</span>${p ? `<span class="p">ติดปัญหา ${p}</span>` : ""}</button>`; };
    body = `<div class="scroll" data-k="bhome"><div class="map"><div class="row"><h1>สายการผลิตตอนนี้</h1><p class="key">ตัวเลขคือจำนวนใบสั่งผลิตที่อยู่แผนกนั้น แตะเพื่อดูงาน</p></div><div class="flow">${DEPTS.map(st).join("")}</div></div><div class="under wait"><section><h2>รอคุณอนุมัติ ${m.length} ใบ</h2>${m.length ? `<div class="strip" data-k="bstrip">${m.map(card).join("")}</div>` : none("อนุมัติครบแล้ว ไม่มีใบค้าง")}</section></div><div class="under"><div class="lane2"><section data-m="${d}"><h2>งานที่ ${dept(d)} (${d})</h2>${os.map((o) => `<div class="ord"><div><b>${o.item}</b><div class="sub">${o.id} · ${o.cust}</div></div><div>${o.qty.toLocaleString()} ชิ้น</div><div class="bar" title="ทำแล้ว ${o.pct}%"><i style="width:${o.pct}%"></i></div><div>${due(o)}${o.prob ? `<div class="bad"><b>${o.prob}</b></div>` : ""}</div></div>`).join("") || none("ยังไม่มีงานที่แผนกนี้")}</section><section><h2>คำร้องที่ยังไม่จบของแผนกนี้</h2><div style="display:grid;gap:10px">${rs.map(card).join("") || none("ไม่มีคำร้องค้าง")}</div></section></div></div></div>`;
  } else if (S.s === "list") {
    const f = found(), L = [["รออนุมัติ", "--warn", ["pending"]], ["ขอข้อมูลเพิ่ม", "--gray", ["info"]], ["กำลังดำเนินการ", "--info", ["assign", "doing"]], ["รอตรวจรับ", "--info", ["verify"]], ["ปิดแล้ว", "--ok", ["done", "approved", "rejected"]]];
    body = `<div class="kan"><div class="tools">${search()}${chips()}</div><div class="lanes" data-k="lanes">${L.map(([t, c, s]) => { const x = f.filter((r) => s.includes(r.status)); return `<section style="--c:var(${c})"><h2>${t}<span>${x.length}</span></h2><div class="scroll" data-k="lane${t}">${x.map(card).join("") || none("ไม่มีใบในสถานะนี้")}</div></section>`; }).join("")}</div></div>`;
  } else {
    body = `<div class="scroll" data-k="mx" style="padding:18px clamp(12px,2.4cqw,30px) 40px"><h1 style="font-size:24px;margin-bottom:12px">ใบสั่งผลิต ${orders.length} ใบ</h1><div class="scroll" data-k="mxx"><table class="mx"><thead><tr><th>ใบสั่งผลิต</th>${DEPTS.map(([c, t]) => `<th title="${t}">${c}</th>`).join("")}<th>กำหนดส่ง</th></tr></thead><tbody>${[...orders].sort((a, b) => a.due - b.due).map((o) => `<tr><td><b>${o.item}</b><div class="sub">${o.id} · ${o.qty.toLocaleString()} ชิ้น</div></td>${DEPTS.map(([c], i) => o.skip.includes(i) ? `<td class="skip" title="ไม่ผ่านแผนกนี้">–</td>` : i < o.at ? `<td class="done">เสร็จ</td>` : i === o.at ? `<td class="${o.prob ? "stop" : "now"}" data-m="${c}" title="${o.prob}">${o.prob ? "ติดปัญหา" : o.pct + "%"}</td>` : "<td></td>").join("")}<td style="background:none;white-space:nowrap">${due(o)}</td></tr>`).join("")}</tbody></table></div></div>`;
  }
  const r = S.sel && byId(S.sel);
  return `<div class="B"><header><div class="logo">MNP Workspace</div><nav aria-label="เมนูหลัก">${[["home", "factory", "ผังโรงงาน"], ["factory", "grid", "ใบสั่งผลิต"], ["list", "board", "บอร์ดคำร้อง"]].map(([k, i, t]) => `<button data-a="go:${k}" ${S.s === k ? 'aria-current="page"' : ""}>${ic(i)}${t}</button>`).join("")}</nav><button class="btn pri" data-a="new">${ic("plus")}สร้างคำร้อง</button></header>${body}</div>${r ? `<div class="side" data-a="scrim"><div role="dialog" aria-label="${r.id}"><header data-m="${r.type}"><div class="row"><span class="id">${TYPES[r.type][0]} · ${r.id}</span><button class="x" data-a="close" aria-label="ปิด">${ic("x")}</button></div><h2>${esc(r.title)}</h2><div class="row">${pill(r)}${urgent(r)}</div></header><div class="scroll" data-k="side${r.id}"><p class="sub">${who(r)}</p><p style="font-size:16.5px">${esc(r.desc)}</p>${facts(r)}${history(r)}</div><footer>${decide(r)}</footer></div></div>` : ""}`;
}

/* ===== C ทีละใบ: การ์ดใหญ่ใบเดียวต่อครั้ง แล้วเข้าแผนกจากกล่องสี ===== */
function VariantC() {
  const mini = (r) => `<button class="mini" data-m="${r.type}" data-a="sel" data-id="${r.id}">${tile(r)}<span><strong>${esc(r.title)}</strong><span class="sub">${r.id} · ${age(r)}</span></span></button>`;
  const deptTiles = () => `<div class="tiles">${DEPTS.map(([c, t]) => { const w = at(c), p = w.filter((o) => o.prob).length; return `<button class="tl" data-m="${c}" data-a="dept" data-id="${c}">${ic("box")}<b>${t} (${c})</b><span class="p">${p ? `ติดปัญหา ${p} จาก ${w.length} ใบ` : `${w.length} ใบ`}</span></button>`; }).join("")}</div>`;
  const r = S.sel && byId(S.sel);
  let main;
  if (r) main = `<div class="top"><button class="btn" data-a="close">${ic("back")}กลับ</button></div><div class="full"><article class="big" data-m="${r.type}"><div class="head">${ic(TYPES[r.type][1])}<span class="id">${TYPES[r.type][0]} · ${r.id}</span><h2>${esc(r.title)}</h2><div class="row">${pill(r)}${urgent(r)}<span>${who(r)}</span></div></div><div class="mid"><p style="font-size:17px">${esc(r.desc)}</p>${facts(r)}</div></article><aside class="panel">${r.status === "pending" ? `<h2>สิ่งที่คุณต้องดำเนินการ</h2>${decide(r)}` : ""}<h2>เส้นทางของใบ</h2>${history(r)}</aside></div>`;
  else if (S.s === "home") {
    const m = mine(), q = [...m.filter((x) => !S.skip.includes(x.id)), ...m.filter((x) => S.skip.includes(x.id))], c = q[0];
    main = `<div class="top"><h1>${c ? `เหลือ ${m.length} ใบให้คุณตัดสินใจ` : "วันนี้ตัดสินใจครบแล้ว"}</h1></div>${c ? `<div class="focus"><div class="stack" data-m="${(q[1] || c).type}"><article class="big" data-m="${c.type}"><div class="head">${ic(TYPES[c.type][1])}<div class="row"><span class="id">${TYPES[c.type][0]} · ${c.id}</span>${urgent(c)}</div><h2>${esc(c.title)}</h2><p>${who(c)}</p></div><div class="mid"><p style="font-size:17px">${esc(c.desc)}</p>${facts(c)}</div><div class="act">${decide(c)}</div></article></div><aside class="next"><div class="row" style="justify-content:space-between"><h2>ใบถัดไป</h2>${q.length > 1 ? `<button class="btn" data-a="skip" data-id="${c.id}">ข้ามใบนี้ไว้ก่อน</button>` : ""}</div>${q.slice(1, 5).map(mini).join("") || `<p class="sub">ใบนี้เป็นใบสุดท้าย</p>`}</aside></div>` : `<div class="panel">${none("เมื่อมีใบใหม่ ระบบจะขึ้นการ์ดให้ตรงนี้")}</div>`}<h2 class="sec">ค้างเกิน 5 วัน ควรติดตาม</h2><div class="days">${late().slice(0, 6).map(mini).join("")}</div><h2 class="sec">เข้าแผนก</h2>${deptTiles()}`;
  } else if (S.s === "list") {
    const f = found(), G = [["วันนี้และเมื่อวาน", (x) => x.age <= 1], ["ในสัปดาห์นี้", (x) => x.age > 1 && x.age <= 7], ["เก่ากว่านั้น", (x) => x.age > 7]];
    main = `<div class="top"><h1>คำร้อง</h1></div><div style="display:grid;gap:10px;max-width:760px">${search()}${chips()}</div>${G.map(([t, k]) => { const x = f.filter(k); return x.length ? `<h2 class="sec">${t} ${x.length} ใบ</h2><div class="days">${x.map((y) => `<button class="card" data-m="${y.type}" data-a="sel" data-id="${y.id}"><span class="row">${tile(y)}<span><span class="id">${y.id}</span><br><span class="sub">${esc(y.by)} · ${age(y)}</span></span></span><strong>${esc(y.title)}</strong><span class="row">${pill(y)}${urgent(y)}</span></button>`).join("")}</div>` : ""; }).join("") || none("ไม่พบคำร้องตามที่ค้น")}`;
  } else if (S.dept) {
    const os = at(S.dept);
    main = `<div class="whead" data-m="${S.dept}"><button class="btn" style="background:#fff;color:#10203b" data-a="nodept">${ic("back")}ทุกแผนก</button><h1>${dept(S.dept)} (${S.dept})</h1><p>${os.length} ใบสั่งผลิต</p></div><div class="days">${os.map((o) => `<div class="card" data-m="${S.dept}"><span class="row" style="justify-content:space-between"><span class="id">${o.id}</span><span>${due(o)}</span></span><strong style="font-size:18px">${o.item}</strong><span class="sub">${o.cust} · ${o.qty.toLocaleString()} ชิ้น</span><div class="bar"><i style="width:${o.pct}%"></i></div><span class="sub">ทำแล้ว ${o.pct}%</span>${o.prob ? `<b class="bad">${o.prob}</b>` : ""}</div>`).join("") || none("ยังไม่มีงานที่แผนกนี้")}</div>`;
  } else main = `<div class="top"><h1>โรงงาน</h1></div>${deptTiles()}`;
  return `<div class="C"><main data-k="c${S.s}${S.sel || S.dept || ""}">${main}</main></div><nav class="dock" aria-label="เมนูหลัก">${[["home", "home", "หน้าแรก"], ["list", "doc", "คำร้อง"], ["factory", "factory", "โรงงาน"]].map(([k, i, t]) => `<button data-a="go:${k}" ${S.s === k ? 'aria-current="page"' : ""}>${ic(i)}${t}${k === "home" && mine().length ? `<span class="count">${mine().length}</span>` : ""}</button>`).join("")}<button class="add" data-a="new">${ic("plus")}สร้าง</button></nav>`;
}

/* ===== หน้าสรุปและตัดสินใจ ===== */
const OPT = {
  a: ["A กล่องงาน", "รายการอยู่ซ้าย เปิดอ่านและอนุมัติทางขวา ไม่ต้องเปลี่ยนหน้า"],
  b: ["B ผังโรงงาน", "เปิดมาเห็นสายการผลิตทั้งโรงงาน แตะแผนกที่ติดปัญหาได้ทันที"],
  c: ["C ทีละใบ", "ขึ้นงานให้ตัดสินใจครั้งละใบ เสร็จแล้วใบถัดไปขึ้นเอง"],
};
const WIRE = {
  a: `<rect width="26" height="150" fill="#1557bd"/><rect x="26" width="82" height="150" fill="#fff"/>${[10, 38, 66, 94, 122].map((y, i) => `<rect x="33" y="${y}" width="16" height="16" rx="4" fill="${["#be123c", "#6d28d9", "#be123c", "#b45309", "#1d4ed8"][i]}"/><rect x="54" y="${y + 1}" width="46" height="5" rx="2" fill="#9aa8bd"/><rect x="54" y="${y + 10}" width="32" height="4" rx="2" fill="#cfd7e3"/>`).join("")}<rect x="114" y="8" width="138" height="44" rx="6" fill="#be123c"/><rect x="114" y="62" width="120" height="5" rx="2" fill="#9aa8bd"/><rect x="114" y="74" width="96" height="5" rx="2" fill="#9aa8bd"/><rect x="198" y="126" width="54" height="16" rx="5" fill="#0f6e4c"/>`,
  b: `<rect width="260" height="16" fill="#fff"/><rect y="16" width="260" height="76" fill="#123f87"/>${[["#475569", 8], ["#0369a1", 44], ["#4d7c0f", 80], ["#0e7490", 116], ["#be185d", 188], ["#7a5230", 224]].map(([c, x]) => `<rect x="${x}" y="28" width="28" height="52" rx="5" fill="${c}" stroke="#fff8"/>`).join("")}${["#047857", "#c2410c", "#7e22ce"].map((c, i) => `<rect x="152" y="${24 + i * 21}" width="28" height="17" rx="4" fill="${c}" stroke="#fff8"/>`).join("")}${[8, 72, 136, 200].map((x) => `<rect x="${x}" y="102" width="56" height="38" rx="6" fill="#fff"/><rect x="${x + 6}" y="109" width="26" height="6" rx="2" fill="#6d28d9"/><rect x="${x + 6}" y="121" width="42" height="4" rx="2" fill="#9aa8bd"/>`).join("")}`,
  c: `<rect x="28" y="22" width="134" height="86" rx="12" fill="#6d28d9" opacity=".4"/><rect x="18" y="12" width="154" height="88" rx="12" fill="#fff"/><path d="M18 24a12 12 0 0 1 12-12h130a12 12 0 0 1 12 12v26H18z" fill="#be123c"/><rect x="30" y="24" width="96" height="8" rx="3" fill="#fff"/><rect x="30" y="60" width="110" height="5" rx="2" fill="#9aa8bd"/><rect x="104" y="78" width="56" height="15" rx="5" fill="#0f6e4c"/>${[14, 42, 70].map((y, i) => `<rect x="184" y="${y}" width="64" height="22" rx="6" fill="#fff"/><rect x="188" y="${y + 4}" width="14" height="14" rx="4" fill="${["#6d28d9", "#be123c", "#b45309"][i]}"/>`).join("")}<rect x="78" y="122" width="104" height="20" rx="10" fill="#0b2a5e"/><rect x="156" y="125" width="22" height="14" rx="6" fill="#ffe14d"/>`,
};
const PICKS = [["หน้าแรก", "home"], ["รายการคำร้อง", "list"], ["หน้ารายละเอียดและอนุมัติ", "detail"], ["หน้าโรงงาน", "factory"], ["บนมือถือ", "phone"]];
const REC = { home: "a", list: "a", detail: "a", factory: "b", phone: "c" };
const label = (k) => k === "x" ? "แบบเดิม" : OPT[k][0];
const result = () => `ผลเลือกหน้าตาใหม่ MNP\n${PICKS.map(([t, k]) => `- ${t}: ${S.pick[k] ? label(S.pick[k]) : "ยังไม่เลือก"}`).join("\n")}${S.note ? `\n- หมายเหตุ: ${S.note}` : ""}`;
function Summary() {
  const rows = [
    ["วิธีทำงาน", "เลือกจากรายการ อ่านและตัดสินใจในหน้าเดียว", "มองภาพทั้งโรงงานก่อน แล้วเจาะแผนก", "ระบบป้อนงานให้ทีละใบ"],
    ["เหมาะกับ", "ผู้อนุมัติและสำนักงานที่มีหลายใบต่อวัน", "ผู้จัดการโรงงาน ฝ่ายวางแผน หัวหน้าแผนก", "ผู้อนุมัติที่ใช้มือถือ และคนที่ไม่ถนัดระบบ"],
    ["ข้อดี", "เทียบหลายใบได้เร็ว เมนูเหลือ 5 ปุ่ม", "เห็นคอขวดทันที ผังใช้แทนเมนูแผนกได้", "ปุ่มใหญ่ ไม่ต้องเลือกว่าจะทำใบไหนก่อน"],
    ["ข้อเสีย", "หน้าจอแน่นกว่าแบบอื่น บนมือถือต้องสลับสองหน้า", "คนที่ไม่เกี่ยวกับการผลิตได้ประโยชน์น้อย", "ดูหลายใบพร้อมกันยาก ไม่เหมาะกับงานธุรการ"],
    ["ขนาดงานจริง", "เล็กที่สุด ใช้รายการและหน้ารายละเอียดเดิมต่อได้", "ใหญ่ที่สุด ต้องทำผังและบอร์ดใหม่", "กลาง ใช้คิวงานเดิม แต่จัดหน้าใหม่ทั้งหมด"],
  ];
  return `<div class="S" data-k="sum"><section class="in1"><h1>เลือกหน้าตาใหม่ของ MNP Workspace</h1><p>กดเข้าไปลองใช้ได้ทั้งสามแบบ ทุกแบบใช้ข้อมูลชุดเดียวกัน คุณอยู่ในบทบาทผู้จัดการทั่วไป ข้อมูลทั้งหมดเป็นข้อมูลสมมติ ไม่เชื่อมกับระบบจริง</p><div class="three">${Object.entries(OPT).map(([k, [t, d]]) => `<button class="opt" data-a="v:${k}"><svg class="w" viewBox="0 0 260 150" aria-hidden="true">${WIRE[k]}</svg><div><b>${t}</b><span>${d}</span><span class="go">เข้าไปลอง →</span></div></button>`).join("")}</div></section>
<section><h2>ลองทำ 4 อย่างนี้ในทุกแบบ</h2><ol class="try"><li><b>อนุมัติ 2 ใบติดกัน</b>ดูว่าแบบไหนกดน้อยและไม่หลงใบ</li><li><b>หาใบแจ้งซ่อมเครื่อง HCM-03</b>จากหน้าคำร้อง</li><li><b>หาว่าแผนกไหนติดปัญหา</b>จากหน้าโรงงาน</li><li><b>กด “จอมือถือ” บนแถบดำ</b>แล้วทำข้อแรกซ้ำ</li></ol></section>
<section style="padding-top:0"><h2>เทียบกันตรง ๆ</h2><table class="cmp"><thead><tr><th></th>${Object.values(OPT).map((o) => `<th>${o[0]}</th>`).join("")}</tr></thead><tbody>${rows.map(([h, ...c]) => `<tr><th>${h}</th>${c.map((x, i) => `<td data-l="${Object.values(OPT)[i][0]}">${x}</td>`).join("")}</tr>`).join("")}</tbody></table></section>
<section class="tint"><h2>เลือกแยกทีละหน้าได้</h2><p style="max-width:70ch;margin-bottom:10px">ผมแนะนำให้ใช้ A เป็นโครงหลักเพราะเปลี่ยนจากของเดิมน้อยที่สุด ใช้ผังของ B ในหน้าโรงงาน และใช้ C บนมือถือ เพราะตัดสินใจได้โดยไม่ต้องเลื่อนหาใบ</p><button class="btn" data-a="rec">เลือกตามคำแนะนำ</button>${PICKS.map(([t, k]) => `<fieldset class="pick"><legend>${t}</legend><div>${["a", "b", "c", "x"].map((o) => `<label><input type="radio" name="${k}" value="${o}" ${S.pick[k] === o ? "checked" : ""}>${label(o)}</label>`).join("")}</div></fieldset>`).join("")}<label for="note" style="display:block;margin:18px 0 6px;font-weight:700">อยากปรับอะไรเพิ่ม</label><textarea id="note" rows="2" placeholder="เช่น ชอบ A แต่อยากให้ตัวหนังสือใหญ่ขึ้น">${esc(S.note)}</textarea><h2 style="margin:24px 0 10px">ผลที่เลือก</h2><pre id="res">${esc(result())}</pre><div class="row"><button class="btn pri" data-a="copy">คัดลอกไปวางในแชต</button><button class="btn" data-a="reset">ล้างข้อมูลที่ลองทั้งหมด</button></div></section></div>`;
}

const VIEWS = { a: VariantA, b: VariantB, c: VariantC, s: Summary };
function render() {
  const app = $("#app"), pos = {}, f = document.activeElement, fid = f && f.id, caret = fid === "q" ? f.selectionStart : null;
  app.querySelectorAll("[data-k]").forEach((e) => { pos[e.dataset.k] = [e.scrollTop, e.scrollLeft]; });
  app.innerHTML = VIEWS[S.v]();
  app.querySelectorAll("[data-k]").forEach((e) => { const p = pos[e.dataset.k]; if (p) [e.scrollTop, e.scrollLeft] = p; });
  if (caret !== null && $("#q")) { $("#q").focus(); $("#q").setSelectionRange(caret, caret); }
  document.body.classList.toggle("phone", S.phone && S.v !== "s");
  const dark = document.documentElement.dataset.theme === "dark";
  $("#strip").innerHTML = `<button data-a="v:s" aria-pressed="${S.v === "s"}">สรุป</button>${Object.entries(OPT).map(([k, o]) => `<button data-a="v:${k}" aria-pressed="${S.v === k}">${o[0]}</button>`).join("")}<span></span><button data-a="phone" aria-pressed="${S.phone}">จอมือถือ</button><button data-a="theme" aria-pressed="${dark}">ธีมมืด</button>`;
}
const go = (v, s = "home") => { const h = v === "s" ? "#start" : `#${v}-${s}`; if (location.hash === h) route(); else location.hash = h; };
function route() {
  const m = location.hash.match(/^#([abc])-(home|list|factory)$/);
  S.v = m ? m[1] : "s"; S.s = m ? m[2] : "home"; S.sel = null; S.dept = null; S.dec = null; S.q = ""; S.type = "";
  render();
}
let timer;
const toast = (t) => { $("#toast").textContent = t; clearTimeout(timer); timer = setTimeout(() => { $("#toast").textContent = ""; }, 3500); };
function send(mode) {
  const r = byId(S.dec.id), why = mode === "ok" ? "" : $("#why").value.trim();
  if (mode !== "ok" && why.length < 3) { $("#whye").textContent = "พิมพ์เหตุผลอย่างน้อย 3 ตัวอักษร"; $("#why").focus(); return; }
  const q = mine(), i = q.findIndex((x) => x.id === r.id);
  if (mode === "ok") r.status = r.type === "MT" ? "assign" : "approved"; else r.status = mode === "no" ? "rejected" : "info";
  r.log.push([mode === "no" ? "x" : "", mode === "ok" ? "อนุมัติ" : mode === "no" ? "ไม่อนุมัติ" : "ขอข้อมูลเพิ่ม", me, why]);
  S.dec = null;
  const next = q[i + 1] || q[i - 1];
  // A: เลื่อนไปใบถัดไปเอง · B และ C (หน้าเต็ม): กลับไปหน้าที่มา
  if (S.v === "a" && S.s === "home" && S.sel) S.sel = next ? next.id : null; else if (S.v === "a" && S.s === "list") S.sel = r.id; else S.sel = null;
  save(); render();
  toast(`${mode === "ok" ? "อนุมัติ" : mode === "no" ? "ไม่อนุมัติ" : "ส่งคำถามของ"} ${r.id} แล้ว · เหลือรอคุณ ${mine().length} ใบ`);
}
function newForm() {
  const d = $("#new");
  d.innerHTML = `<form method="dialog"><h2 id="newh">สร้างคำร้อง</h2><fieldset class="types"><legend class="sub" style="padding:0 0 6px">ประเภท</legend>${Object.entries(TYPES).map(([k, [t]], i) => `<label data-m="${k}"><input type="radio" name="type" value="${k}" ${i ? "" : "checked"}>${t}</label>`).join("")}</fieldset><label>แผนก<select class="in" id="n-dept" name="dept">${DEPTS.map(([c, t]) => `<option value="${c}">${t} (${c})</option>`).join("")}</select></label><label>เรื่อง<input class="in" id="n-title" name="title" autocomplete="off"></label><label>รายละเอียด<textarea id="n-desc" name="desc" rows="3"></textarea></label><p class="err" id="n-err" role="alert"></p><div class="dec"><div class="btns two"><button class="btn" type="button" data-a="nonew">ยกเลิก</button><button class="btn ok" type="submit">ส่งคำร้อง</button></div></div></form>`;
  d.showModal();
}
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(e.target)), title = v.title.trim();
  if (title.length < 3) { $("#n-err").textContent = "กรอกเรื่องอย่างน้อย 3 ตัวอักษร"; $("#n-title").focus(); return; }
  const n = 481 + S.reqs.filter((r) => r.isNew).length;
  const id = v.type === "NCR" ? `QA${n - 400}/26` : `${v.type}-2569-0${n}`;
  S.reqs.unshift({ id, type: v.type, title, dept: v.dept, age: 0, status: v.type === "MT" || v.type === "MG" ? "pending" : "doing", urgent: false, desc: v.desc.trim() || "ไม่ได้ระบุรายละเอียด", facts: { แผนก: dept(v.dept) }, by: "คุณ (ทดลอง)", log: [], isNew: true });
  save(); $("#new").close(); render(); toast(`ส่ง ${id} แล้ว`);
});
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-a]"); if (!b) return;
  const [a, x] = b.dataset.a.split(":"), id = b.dataset.id;
  if (a === "scrim") { if (e.target === b) { S.sel = null; S.dec = null; render(); } return; }
  if (a === "v") { const s = S.v === "s" ? "home" : S.s; return go(x, s); }
  if (a === "go") return go(S.v, x);
  if (a === "send") return send(x);
  if (a === "new") return newForm();
  if (a === "nonew") return $("#new").close();
  if (a === "na") return toast("ส่วนนี้ยังไม่ได้ทำในต้นแบบ");
  if (a === "copy") { navigator.clipboard?.writeText(result()).then(() => toast("คัดลอกแล้ว วางในแชตได้เลย"), () => toast("คัดลอกไม่ได้ ให้ลากเลือกข้อความด้านบนแทน")); return; }
  if (a === "sel") { S.sel = id; S.dec = null; }
  else if (a === "close") { S.sel = null; S.dept = null; S.dec = null; }
  else if (a === "dept") { S.dept = id; if (S.v === "c" && S.s !== "factory") { history_(); S.s = "factory"; } }
  else if (a === "nodept") S.dept = null;
  else if (a === "type") S.type = x;
  else if (a === "skip") { S.skip = [...S.skip.filter((i) => i !== id), id]; S.dec = null; }
  else if (a === "dec") { S.dec = x ? { id, mode: x } : null; }
  else if (a === "phone") S.phone = !S.phone;
  else if (a === "theme") document.documentElement.dataset.theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  else if (a === "rec") { S.pick = { ...REC }; save(); }
  else if (a === "reset") { S.reqs = structuredClone(window.PROTO.reqs); S.pick = {}; S.note = ""; S.skip = []; save(); toast("ล้างแล้ว เริ่มลองใหม่ได้"); }
  render();
  if (a === "dept" && S.v === "b" && $("#app").clientWidth <= 760) $(".lane2").scrollIntoView();
  if (a === "dec" && x) $(x === "ok" ? "#f-ok" : "#why")?.focus();
});
const history_ = () => window.history.replaceState(null, "", "#c-factory");
document.addEventListener("input", (e) => {
  if (e.target.id === "q") { S.q = e.target.value; render(); }
  if (e.target.id === "note") { S.note = e.target.value; save(); $("#res").textContent = result(); }
  if (e.target.matches(".pick input")) { S.pick[e.target.name] = e.target.value; save(); $("#res").textContent = result(); }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && S.sel && !$("#new").open) { S.sel = null; S.dec = null; return render(); }
  if (!["ArrowLeft", "ArrowRight"].includes(e.key) || e.target.closest("input,textarea,select,dialog") || e.altKey || e.ctrlKey || e.metaKey) return;
  const k = ["s", "a", "b", "c"], i = k.indexOf(S.v) + (e.key === "ArrowRight" ? 1 : -1);
  if (k[i]) go(k[i], S.v === "s" ? "home" : S.s);
});
addEventListener("hashchange", route);
if (!document.documentElement.dataset.theme) document.documentElement.dataset.theme = "light";
const want = new URLSearchParams(location.search).get("variant");
if (!location.hash && /^[abc]$/i.test(want || "")) location.hash = `#${want.toLowerCase()}-home`; else route();
}
