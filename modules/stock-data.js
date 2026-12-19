// สต็อกสินค้า (โหมดทดสอบ) — ตัวโหลด/แคชข้อมูลของ #/stock จากฐานข้อมูล (RPC app_stk_*) และตัวเขียนคำสั่ง · รูปภาพใน bucket ส่วนตัว stk-test-files
// ข้อมูลบริษัทอยู่ในหน่วยความจำของหน้าเท่านั้น (ไม่เขียนลง localStorage / sessionStorage) · เปลี่ยนผู้ใช้ (state.employee.id) = ทิ้งทุกอย่างที่ถือไว้
// ลิงก์รูปเป็น signed URL อายุสั้น ขอเป็นชุดเฉพาะรูปที่กำลังแสดง · อัปโหลดรูป: ย่อด้านยาว 1280 px + ภาพย่อ ~240 px เป็น JPEG แล้วบันทึกด้วย app_stk_photo_add (ล้มเหลว = ลบไฟล์ที่ขึ้นไปแล้ว)
// sb / state เป็น global ของ app.js (อ้างตอนเรียกเท่านั้น) · สิทธิ์จริงตัดสินที่ฐานข้อมูล (STK_FORBIDDEN) · โหลดหลัง modules/stock-rules.js และ stock-import.js
(function (root) {
  const BUCKET = "stk-test-files";
  const MAX_AGE_MS = 120000; // เปิดหน้าอีกครั้งหลังเกินนี้ = โหลดชุดข้อมูลหลักใหม่ (คนอื่นแก้ได้)
  const RETRY_MS = 15000;
  const URL_TTL_S = 3600;
  const URL_BATCH = 100;
  const MAIN_EDGE = 1280;
  const THUMB_EDGE = 240;
  const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
  const STOP_CODES = Object.freeze(["STK_FORBIDDEN", "STK_STORAGE_FORBIDDEN", "STK_TEST_MODE_ONLY", "AUTH_REQUIRED", "LAB_ONLY_ACCOUNT"]);
  const OFFLINE_STOP = 3; // เชื่อมต่อไม่ได้ติดกันกี่ครั้งจึงหยุดนำเข้ารูปทั้งชุด (ครั้งเดียวอาจเป็นแค่สะดุด)
  const R = () => root.MNP_STOCK_RULES;
  const I = () => root.MNP_STOCK_IMPORT;

  const blank = () => ({ status: "idle", error: null, at: 0, raw: null, data: null });
  let owner = "";
  let snap = blank();
  let snapInflight = null;
  let epoch = 0; // เพิ่มเมื่อทิ้งข้อมูล: งานที่ค้างจากเจ้าของเดิมไม่เขียนทับ
  const cache = new Map();
  const urls = new Map(); // path → { url, until }
  let onChange = () => {};

  const currentOwner = () => { try { return String(state?.employee?.id ?? ""); } catch { return ""; } };
  function checkOwner() {
    const now = currentOwner();
    if (now === owner) return;
    owner = now;
    epoch += 1;
    snap = blank();
    snapInflight = null;
    cache.clear();
    urls.clear();
  }
  const newId = () => (root.crypto?.randomUUID ? root.crypto.randomUUID() : I().uuidOf(I().md5Hex(`${Date.now()}:${Math.random()}`)));

  async function call(name, args) {
    const { data, error } = await sb.rpc(name, args);
    if (error) throw error;
    return data;
  }
  // ชื่อสินค้า / คลังสำหรับข้อความผิดพลาด (STK_INSUFFICIENT)
  const names = () => ({
    goods: (id) => `"${snap.data?.goodsById.get(id)?.name ?? id}"`,
    store: (id) => snap.data?.storeById.get(id)?.name ?? id,
  });
  const failure = (error) => ({ ok: false, error, code: R().errorCode(error), message: R().errorText(error, names()) });

  // ---------- ชุดข้อมูลหลัก (snapshot) ----------
  const snapshot = () => { checkOwner(); return snap; };
  const needsSnapshot = () => { checkOwner(); return !snapInflight && (snap.status === "idle" || (snap.status === "ready" && Date.now() - snap.at >= MAX_AGE_MS)); };
  function applySnapshot(raw) {
    snap = { status: "ready", error: null, at: Date.now(), raw, data: R().decodeSnapshot(raw) };
  }
  function loadSnapshot({ force = false, keepOnFail = false } = {}) {
    checkOwner();
    if (snapInflight) return snapInflight;
    if (!force && snap.status === "ready" && Date.now() - snap.at < MAX_AGE_MS) return Promise.resolve(snap);
    const mine = epoch;
    snap = { ...snap, status: snap.status === "ready" ? "ready" : "loading" };
    snapInflight = call("app_stk_snapshot", {}).then((raw) => {
      if (mine === epoch) applySnapshot(raw);
    }, (error) => {
      if (mine !== epoch) return;
      const code = R().errorCode(error);
      // keepOnFail (เฉพาะการโหลดปิดท้ายของการนำเข้ารูป ซึ่งไม่ได้ลบหรือแก้ข้อมูลที่แสดงอยู่) และเชื่อมต่อไม่ได้: ใช้ข้อมูลเดิมต่อ (ลองโหลดใหม่ได้อีกครั้งหลัง RETRY_MS ไม่วนโหลดซ้ำทุกครั้งที่วาดหน้า) · ถูกปฏิเสธด้วยรหัสของฐานข้อมูล = ทิ้งข้อมูล
      if (keepOnFail && snap.data && code === "STK_OFFLINE") snap = { ...snap, status: "ready", at: Date.now() - MAX_AGE_MS + RETRY_MS };
      else snap = { ...blank(), status: code === "STK_FORBIDDEN" ? "forbidden" : "error", error };
    }).then(() => { if (mine === epoch) snapInflight = null; return snap; });
    return snapInflight;
  }
  // ยอดที่เปลี่ยนจากการบันทึกเอกสาร [[goodsId, storeId, quantity, minQuantity]...] ใส่เข้าชุดข้อมูลหลักโดยไม่ต้องโหลดใหม่
  function applyBalances(changed, version) {
    if (!snap.raw || !Array.isArray(changed)) return;
    const rows = snap.raw.balances.rows.map((row) => row.slice());
    const index = new Map(rows.map((row, at) => [`${row[0]}|${row[1]}`, at]));
    for (const entry of changed) {
      const at = index.get(`${entry[0]}|${entry[1]}`);
      if (at === undefined) { index.set(`${entry[0]}|${entry[1]}`, rows.length); rows.push(entry.slice()); } else rows[at] = entry.slice();
    }
    applySnapshot({ ...snap.raw, version: version ?? snap.raw.version, balances: { ...snap.raw.balances, rows } });
  }

  // ---------- แคชคำถาม (หน้าเอกสาร ประวัติสินค้า รายงาน) ----------
  const cached = (key) => { checkOwner(); return cache.get(key) ?? null; };
  // ขอโหลดครั้งเดียวต่อคีย์ · เสร็จแล้วเรียก onChange (หน้าวาดใหม่) · force = โหลดใหม่ · error ไม่โหลดซ้ำเองจนกว่าจะ force
  function ensure(key, loader, { force = false } = {}) {
    checkOwner();
    const old = cache.get(key);
    if (old && !force && (old.status !== "ready" || Date.now() - old.at < MAX_AGE_MS)) return old;
    const mine = epoch;
    const entry = { status: "loading", error: null, at: Date.now(), data: old?.data ?? null };
    cache.set(key, entry);
    Promise.resolve().then(loader).then((data) => {
      if (mine !== epoch) return;
      cache.set(key, { status: "ready", error: null, at: Date.now(), data });
    }, (error) => {
      if (mine === epoch) cache.set(key, { status: "error", error, at: Date.now(), data: null });
    }).then(() => { if (mine === epoch) onChange(); });
    return entry;
  }
  const invalidate = () => { for (const key of [...cache.keys()]) if (!key.startsWith("doc:")) cache.delete(key); };
  const documentsKey = (filter, limit, offset) => `docs:${JSON.stringify(filter)}:${limit}:${offset}`;
  const documents = (filter = {}, { limit = 50, offset = 0, force = false } = {}) => ensure(documentsKey(filter, limit, offset), () => call("app_stk_documents", { p_filter: filter, p_limit: limit, p_offset: offset }), { force });
  const document = (id, { force = false } = {}) => ensure(`doc:${id}`, () => call("app_stk_document", { p_id: id }), { force });
  const moves = (goodsId, storeId = null, { limit = 100, offset = 0, force = false } = {}) => ensure(`moves:${goodsId}:${storeId ?? ""}:${limit}:${offset}`, () => call("app_stk_goods_moves", { p_goods_id: goodsId, p_store_id: storeId, p_limit: limit, p_offset: offset }), { force });
  const movementReport = (from, to, storeId = null, { force = false } = {}) => ensure(`report:${from}:${to}:${storeId ?? ""}`, () => call("app_stk_movement_report", { p_from: from, p_to: to, p_store_id: storeId }), { force });
  // ทุกหน้าของรายการเอกสารตามตัวกรอง (ใช้ส่งออกรายงานเอกสาร): ดึงทีละ 200
  async function allDocuments(filter = {}) {
    const rows = [];
    for (let offset = 0; ; offset += 200) {
      const page = await call("app_stk_documents", { p_filter: filter, p_limit: 200, p_offset: offset });
      rows.push(...(page?.rows ?? []));
      if (!page?.rows?.length || rows.length >= (page.total ?? 0)) return { total: page?.total ?? rows.length, rows };
    }
  }

  // ---------- คำสั่งเขียน: คืน { ok: true, data } หรือ { ok: false, code, message } ----------
  async function write(name, args, after) {
    checkOwner();
    try {
      const data = await call(name, args);
      invalidate();
      if (after) await after(data);
      return { ok: true, data };
    } catch (error) {
      return failure(error);
    }
  }
  // เอกสาร: ผลคือเอกสารที่บันทึกแล้ว + ยอดที่เปลี่ยน → ใส่แคชของใบนั้นและชุดข้อมูลหลัก
  const documentAfter = (data) => {
    if (data?.id) cache.set(`doc:${data.id}`, { status: "ready", error: null, at: Date.now(), data });
    applyBalances(data?.balances, data?.version);
  };
  const saveDocument = (doc) => write("app_stk_save_document", { p_doc: doc }, documentAfter);
  const postDraft = (id, revision) => write("app_stk_post_draft", { p_id: id, p_revision: revision }, documentAfter);
  const setPaid = (id, paid, revision) => write("app_stk_set_paid", { p_id: id, p_paid: paid, p_revision: revision }, documentAfter);
  const cancelDocument = (id, revision, reason = null) => write("app_stk_cancel_document", { p_id: id, p_revision: revision, p_reason: reason }, documentAfter);
  const reloadAfter = () => loadSnapshot({ force: true });
  const saveGoods = (rows) => write("app_stk_save_goods", { p_rows: rows }, reloadAfter);
  const savePartner = (row) => write("app_stk_save_partner", { p_row: row }, reloadAfter);
  const saveStore = (row) => write("app_stk_save_store", { p_row: row }, reloadAfter);
  const saveTag = (row) => write("app_stk_save_tag", { p_row: row }, reloadAfter);

  // ---------- รูปภาพ ----------
  const bucket = () => sb.storage.from(BUCKET);
  const removeFiles = async (paths) => {
    const list = [...new Set((paths ?? []).filter(Boolean))];
    for (let at = 0; at < list.length; at += 100) { try { await bucket().remove(list.slice(at, at + 100)); } catch { /* ลบไม่สำเร็จ: ไม่ขัดงานหลัก */ } }
    return list.length;
  };
  const urlOf = (path) => { const hit = urls.get(path); return hit && hit.until > Date.now() ? hit.url : null; };
  // ขอ signed URL ของ path ที่ยังไม่มี (ครั้งละไม่เกิน 100) · คืน Map path → url
  async function signPaths(paths) {
    checkOwner();
    const mine = epoch;
    const want = [...new Set(paths.filter(Boolean))].filter((path) => !urlOf(path));
    for (let at = 0; at < want.length; at += URL_BATCH) {
      const batch = want.slice(at, at + URL_BATCH);
      try {
        const { data, error } = await bucket().createSignedUrls(batch, URL_TTL_S);
        if (error || !Array.isArray(data) || mine !== epoch) continue;
        for (const item of data) if (item?.signedUrl && !item.error) urls.set(item.path, { url: item.signedUrl, until: Date.now() + (URL_TTL_S - 300) * 1000 });
      } catch { /* รูปไม่ขึ้น: หน้ายังใช้งานได้ */ }
    }
    return new Map(paths.map((path) => [path, urlOf(path)]));
  }
  // ใส่ src ให้ <img data-stk-img="<path>"> ใน node (เฉพาะรูปที่แสดงอยู่)
  async function hydrateImages(node) {
    const images = [...(node?.querySelectorAll?.("img[data-stk-img]") ?? [])];
    if (!images.length) return;
    const found = await signPaths(images.map((img) => img.getAttribute("data-stk-img")));
    for (const img of images) { const url = found.get(img.getAttribute("data-stk-img")); if (url && img.getAttribute("src") !== url) img.setAttribute("src", url); }
  }

  const dataUrlBlob = (url) => root.MNP_ATTACHMENT_IMAGE.dataUrlToBlob(url);
  const hex = (buffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  // ไฟล์รูป → { main: Blob (ด้านยาว ≤ 1280 JPEG), thumb: Blob (~240), hash (sha-256 ของ main) }
  async function prepareImage(file) {
    const AI = root.MNP_ATTACHMENT_IMAGE;
    if (!AI) throw new Error("ตัวเตรียมรูปภาพยังไม่พร้อม โหลดหน้าใหม่แล้วลองอีกครั้ง");
    const normalized = await AI.normalizeAttachment(file, { maxEdge: MAIN_EDGE });
    const main = (await AI.createThumbnail(normalized, MAIN_EDGE).then(dataUrlBlob, () => null));
    const thumb = main ? await AI.createThumbnail(normalized, THUMB_EDGE).then(dataUrlBlob, () => null) : null;
    if (!main || !thumb) throw new Error("อ่านรูปนี้ไม่ได้ (ใช้ไฟล์ JPEG PNG หรือ HEIC)");
    if (main.size > MAX_PHOTO_BYTES) throw new Error("รูปใหญ่เกิน 5 MB หลังย่อแล้ว");
    return { main, thumb, hash: hex(await root.crypto.subtle.digest("SHA-256", await main.arrayBuffer())) };
  }
  // id ของรูปจากสินค้า + เนื้อรูป: รูปเดิมของสินค้าเดิมได้ id เดิม (ข้ามซ้ำได้ ทำต่อจากที่ค้างได้)
  const photoIdOf = (goodsId, hash) => I().uuidOf(I().md5Hex(`photo:${goodsId}:${hash}`));
  // อัปโหลดรูปที่เตรียมแล้วของสินค้าหนึ่งตัว: คืน { ok, skipped?, message? }
  async function addPhoto(goodsId, prepared, { isMain = false } = {}) {
    checkOwner();
    const id = photoIdOf(goodsId, prepared.hash);
    if (snap.data?.photos.some((photo) => photo.id === id)) return { ok: true, skipped: true };
    const path = `${goodsId}/${id}.jpg`;
    const thumbPath = `${goodsId}/${id}_t.jpg`;
    const options = { contentType: "image/jpeg", upsert: false };
    const fresh = []; // ไฟล์ที่การเรียกครั้งนี้สร้างเอง (ไฟล์ที่มีอยู่ก่อนเป็นรูปเดียวกันเพราะชื่อมาจากเนื้อรูป ห้ามลบ)
    try {
      for (const [target, blob] of [[path, prepared.main], [thumbPath, prepared.thumb]]) {
        const result = await bucket().upload(target, blob, options);
        if (!result?.error) fresh.push(target);
        else if (!/exists|duplicate/i.test(String(result.error.message ?? result.error.error ?? ""))) throw result.error;
      }
      const data = await call("app_stk_photo_add", { p_id: id, p_goods_id: goodsId, p_path: path, p_thumb_path: thumbPath, p_is_main: isMain, p_content_hash: prepared.hash });
      if (data?.duplicate) { if (data.id !== id) await removeFiles(fresh); return { ok: true, skipped: true }; }
      return { ok: true, id };
    } catch (error) {
      // ลบเฉพาะเมื่อฐานข้อมูลปฏิเสธแน่นอน (STK_*) · เน็ตหลุดอาจบันทึกสำเร็จไปแล้ว จึงปล่อยไฟล์ไว้ให้ลองใหม่
      if (fresh.length && /STK_/.test(String(error?.message ?? ""))) await removeFiles(fresh);
      return failure(error);
    }
  }
  async function uploadPhotos(goodsId, files, { isMain = false } = {}) {
    const out = { added: 0, skipped: 0, failed: [] };
    let first = isMain;
    for (const file of files) {
      try {
        const result = await addPhoto(goodsId, await prepareImage(file), { isMain: first });
        if (!result.ok) out.failed.push({ file: file.name, reason: result.message });
        else if (result.skipped) out.skipped += 1;
        else { out.added += 1; first = false; }
      } catch (error) { out.failed.push({ file: file.name, reason: String(error?.message ?? error) }); }
    }
    if (out.added) { invalidate(); await loadSnapshot({ force: true }); }
    return out;
  }
  const setMainPhoto = (id) => write("app_stk_photo_update", { p_id: id, p_is_main: true }, reloadAfter);
  async function removePhoto(id) {
    const result = await write("app_stk_photo_remove", { p_id: id }, reloadAfter);
    if (result.ok) await removeFiles(result.data?.paths);
    return result;
  }

  // นำเข้ารูปเป็นโฟลเดอร์ (ผู้ดูแลระบบ): files = FileList ของ <input webkitdirectory> ที่มี manifest.json (รายการ { file, goods: [{ goods_id, main }], bytes, error })
  // cloudIdOf(tovarNo) → cloud_id ของสินค้า (จากไฟล์สำรองที่เลือกในหน้าเดียวกัน) · ทำต่อจากที่ค้างได้ (รูปที่มีแล้วข้าม) · คืนสรุป + รายการที่ล้มเหลว
  async function importPhotoFolder(files, { cloudIdOf, onProgress = () => {}, shouldStop = () => false } = {}) {
    const list = [...files];
    const manifestFile = list.find((file) => file.name === "manifest.json");
    if (!manifestFile) throw new Error("ไม่พบ manifest.json ในโฟลเดอร์ที่เลือก");
    let manifest;
    try { manifest = JSON.parse(await manifestFile.text()); } catch { throw new Error("อ่าน manifest.json ไม่ได้ (รูปแบบไม่ถูกต้อง)"); }
    if (!Array.isArray(manifest)) throw new Error("manifest.json ต้องเป็นรายการ (array)");
    const byName = new Map(list.map((file) => [file.name, file]));
    const sum = { total: manifest.length, done: 0, added: 0, skipped: 0, failed: [] };
    let offline = 0;
    for (const item of manifest) {
      if (shouldStop()) break;
      sum.done += 1;
      const base = String(item?.file ?? "").split(/[\\/]/).pop();
      if (item?.error || !base) { sum.failed.push({ file: base || "(ไม่มีชื่อไฟล์)", reason: item?.error ? "ดาวน์โหลดรูปไม่สำเร็จ" : "ไม่มีชื่อไฟล์" }); offline = 0; onProgress({ ...sum }); continue; }
      const file = byName.get(base);
      if (!file) { sum.failed.push({ file: base, reason: "ไม่พบไฟล์รูปในโฟลเดอร์" }); offline = 0; onProgress({ ...sum }); continue; }
      const targets = (item.goods ?? []).map((link) => ({ cloudId: cloudIdOf(link.goods_id), main: Boolean(link.main) })).filter((target) => target.cloudId).map((target) => ({ id: I().goodsIdOf(target.cloudId), main: target.main }));
      const known = targets.filter((target) => snap.data?.goodsById.has(target.id));
      if (!known.length) { sum.failed.push({ file: base, reason: "ไม่พบสินค้าของรูปนี้ในระบบ" }); offline = 0; onProgress({ ...sum }); continue; }
      // เชื่อมต่อไม่ได้นับเป็นรายรูป: รูปนั้นไม่สำเร็จแล้วไปรูปถัดไป ติดกัน OFFLINE_STOP รูปจึงหยุดทั้งชุด · ผลอื่นใด (สำเร็จ ข้าม ไฟล์เสีย) ล้างตัวนับ
      let lost = null;
      try {
        const prepared = await prepareImage(file);
        for (const target of known) {
          const result = await addPhoto(target.id, prepared, { isMain: target.main });
          // ไม่มีสิทธิ์เขียน = รูปที่เหลือจะถูกปฏิเสธเหมือนกันทุกรูป: หยุดทันทีแล้วบอกสาเหตุ (กดเริ่มใหม่ได้ รูปที่ขึ้นแล้วจะข้าม)
          if (!result.ok && STOP_CODES.includes(result.code)) { sum.aborted = result.message; break; }
          if (!result.ok && result.code === "STK_OFFLINE") { lost = result.message; break; }
          if (!result.ok) sum.failed.push({ file: base, reason: result.message });
          else if (result.skipped) sum.skipped += 1;
          else sum.added += 1;
        }
      } catch (error) { sum.failed.push({ file: base, reason: String(error?.message ?? error) }); }
      offline = lost ? offline + 1 : 0;
      if (lost && offline >= OFFLINE_STOP) sum.aborted = lost;
      else if (lost) sum.failed.push({ file: base, reason: lost });
      // รูปที่ทำให้หยุดไม่ลงรายการไม่สำเร็จและไม่นับว่าประมวลผลแล้ว: สาเหตุแสดงครั้งเดียวที่ aborted
      if (sum.aborted) sum.done -= 1;
      onProgress({ ...sum });
      if (sum.aborted) break;
    }
    invalidate();
    await loadSnapshot({ force: true, keepOnFail: true });
    return sum;
  }

  // ---------- นำเข้า StoDo / ล้างข้อมูลทดสอบ (ผู้ดูแลระบบ) ----------
  async function importStodo(payload, replace = false) {
    checkOwner();
    const result = await write("app_stk_import_stodo", { p_payload: payload, p_replace: replace }, async (data) => {
      await removeFiles(data?.removedFiles);
      await loadSnapshot({ force: true });
    });
    return result;
  }
  async function purge() {
    const result = await write("app_sandbox_purge_stk", {}, async (data) => {
      await removeFiles(data?.files);
      await loadSnapshot({ force: true });
    });
    return result;
  }

  const api = {
    BUCKET, MAIN_EDGE, THUMB_EDGE, snapshot, needsSnapshot, loadSnapshot, cached, ensure, invalidate, documents, document, moves, movementReport, allDocuments,
    saveDocument, postDraft, setPaid, cancelDocument, saveGoods, savePartner, saveStore, saveTag,
    signPaths, urlOf, hydrateImages, prepareImage, photoIdOf, addPhoto, uploadPhotos, setMainPhoto, removePhoto, removeFiles, importPhotoFolder,
    importStodo, purge, newId, errorText: (error) => R().errorText(error, names()),
    // หน้าตั้งตัววาดใหม่เมื่อข้อมูลที่ขอไว้โหลดเสร็จ
    onChange: (fn) => { onChange = typeof fn === "function" ? fn : () => {}; },
  };
  root.MNP_STOCK_DATA = Object.freeze(api);
})(window);
