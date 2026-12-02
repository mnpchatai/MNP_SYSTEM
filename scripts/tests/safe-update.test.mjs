// อัปเดตหน้าเว็บอัตโนมัติแบบปลอดภัย (modules/safe-update.js + การต่อสายใน app.js):
// รีโหลดเงียบเฉพาะตอนเปลี่ยนหน้า (หรือกลับมาหลังออกไปนานโดยยังไม่แตะ) และเมื่อไม่มีงานค้าง · ไม่รีโหลดตอนแท็บซ่อน · กันวน · ปุ่มถามยืนยัน
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

await import("../../modules/safe-update.js");
const { createSafeUpdater, isPageBusy, POLL_MS, LONG_HIDDEN_MS, BUSY_SELECTOR } = globalThis.MNP_SAFE_UPDATE;
const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

// หน้าจำลอง: busy = มีส่วนที่ตรง BUSY_SELECTOR, files = ช่องไฟล์ที่เลือกไว้, fields = ช่องข้อความ { value, defaultValue }
function fakeDoc({ busy = false, files = [], fields = [] } = {}) {
  const doc = { busy, files, fields };
  doc.querySelector = (selector) => (selector === BUSY_SELECTOR && doc.busy ? {} : null);
  doc.querySelectorAll = (selector) => {
    if (selector.startsWith('input[type="file"]')) return doc.files.map((count) => ({ files: { length: count } }));
    if (selector.startsWith("textarea")) return doc.fields;
    return [];
  };
  return doc;
}

function setup({ appVersion = "old", latest = "new", doc = fakeDoc(), unsaved = false, hidden = false, storageTried = null, storageBroken = false } = {}) {
  const log = { reloads: 0, banners: 0, fetches: 0 };
  const env = { clock: 1_000_000, unsaved, hidden, latest, banner: false, store: new Map(storageTried ? [["tried", storageTried]] : []) };
  const storage = {
    getItem: (key) => { if (storageBroken) throw new Error("denied"); return env.store.get(key) ?? null; },
    setItem: (key, value) => { if (storageBroken) throw new Error("denied"); env.store.set(key, value); },
  };
  const updater = createSafeUpdater({
    appVersion,
    doc,
    storage,
    reloadKey: "tried",
    now: () => env.clock,
    isHidden: () => env.hidden,
    hasBanner: () => env.banner,
    fetchLatest: async () => { log.fetches += 1; if (env.latest instanceof Error) throw env.latest; return env.latest; },
    hasUnsavedWork: () => env.unsaved,
    reload: () => { log.reloads += 1; },
    showBanner: () => { log.banners += 1; env.banner = true; },
  });
  return { updater, env, log, doc };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));
const advance = (env, ms) => { env.clock += ms; };

test("no new version: nothing happens", async () => {
  const { updater, log } = setup({ latest: "old" });
  await updater.check({ silent: true });
  assert.deepEqual([log.reloads, log.banners], [0, 0]);
});

test("a poll that finds a new version only shows the button, never reloads under the user", async () => {
  const { updater, log } = setup();
  await updater.check();
  assert.deepEqual([log.reloads, log.banners], [0, 1]);
});

test("changing page with no unsaved work reloads silently, using the version already known (no second fetch)", async () => {
  const { updater, env, log } = setup();
  await updater.check();
  assert.equal(log.banners, 1);
  advance(env, 1000);
  updater.onHashChange();
  assert.equal(log.reloads, 1);
  assert.equal(log.fetches, 1);
});

test("changing page when the version is not known yet: checks, then reloads silently if the user has not touched the new page", async () => {
  const { updater, log } = setup();
  updater.onHashChange();
  await settle();
  assert.equal(log.reloads, 1);
  assert.equal(log.banners, 0);
});

test("the user touching the page while the check is in flight cancels the silent reload (button instead)", async () => {
  const { updater, log } = setup();
  updater.onHashChange();
  updater.noteInteraction();
  await settle();
  assert.deepEqual([log.reloads, log.banners], [0, 1]);
});

test("unsaved work (leaveWarningPending) blocks the silent reload: button only", async () => {
  const { updater, env, log } = setup({ unsaved: true });
  await updater.check();
  advance(env, 1000);
  updater.onHashChange();
  assert.deepEqual([log.reloads, log.banners], [0, 1]);
  env.unsaved = false; // บันทึกแล้ว → เปลี่ยนหน้าครั้งถัดไปรีโหลดเงียบได้
  updater.onHashChange();
  assert.equal(log.reloads, 1);
});

test("a form or button that is sending (aria-busy), an open dialog or a visible toast blocks the silent reload", async () => {
  const { updater, doc, log } = setup();
  await updater.check();
  doc.busy = true;
  updater.onHashChange();
  assert.equal(log.reloads, 0);
  doc.busy = false;
  updater.onHashChange();
  assert.equal(log.reloads, 1);
});

test("the busy selector covers sending forms/buttons, dialogs, lightbox, popups and the success toast", () => {
  for (const part of ["[aria-busy]", "dialog[open]", ".attachment-lightbox", "[data-popup]", "#toast.show"]) assert.ok(BUSY_SELECTOR.includes(part), part);
});

test("isPageBusy: a chosen file (camera photo) or a typed-but-unsent text field counts as work in progress", () => {
  assert.equal(isPageBusy(fakeDoc()), false);
  assert.equal(isPageBusy(fakeDoc({ files: [0] })), false, "an empty file input is fine");
  assert.equal(isPageBusy(fakeDoc({ files: [0, 1] })), true);
  assert.equal(isPageBusy(fakeDoc({ fields: [{ value: "", defaultValue: "" }] })), false);
  assert.equal(isPageBusy(fakeDoc({ fields: [{ value: "พิมพ์ค้าง", defaultValue: "" }] })), true);
  assert.equal(isPageBusy(fakeDoc({ busy: true })), true);
});

test("a chosen file blocks the silent reload even when no module reports unsaved work", async () => {
  const { updater, log } = setup({ doc: fakeDoc({ files: [1] }) });
  await updater.check();
  updater.onHashChange();
  assert.deepEqual([log.reloads, log.banners], [0, 1]);
});

test("loop guard: at most one automatic reload per version per session", async () => {
  const { updater, env, log } = setup();
  await updater.check();
  updater.onHashChange(); // รีโหลดครั้งที่ 1
  assert.equal(log.reloads, 1);
  updater.onHashChange(); // เปลี่ยนหน้าอีก (สมมติรีโหลดแล้วยังได้รุ่นเดิมจาก cache) → ไม่รีโหลดซ้ำ
  updater.onHashChange();
  assert.equal(log.reloads, 1);
  assert.equal(env.store.get("tried"), "new");
});

test("loop guard: a version already tried (e.g. by the load-time reload) never reloads silently, the button stays", async () => {
  const { updater, log } = setup({ storageTried: "new" });
  await updater.check();
  updater.onHashChange();
  assert.deepEqual([log.reloads, log.banners], [0, 1]);
});

test("loop guard: storage that cannot be read or written never reloads (private mode)", async () => {
  const { updater, log } = setup({ storageBroken: true });
  await updater.check();
  updater.onHashChange();
  assert.deepEqual([log.reloads, log.banners], [0, 1]);
});

test("a newer deploy after a tried one may reload once more", async () => {
  const { updater, env, log } = setup({ storageTried: "mid" });
  await updater.check();
  updater.onHashChange();
  assert.equal(log.reloads, 1);
  assert.equal(env.store.get("tried"), "new");
});

test("first page load keeps the old behaviour: reload once per version, then the button", async () => {
  const { updater, env, log } = setup();
  await updater.check({ autoReload: true });
  assert.deepEqual([log.reloads, log.banners], [1, 0]);
  advance(env, 120_000);
  await updater.check({ autoReload: true }); // รีโหลดแล้วยังรุ่นเดิม
  assert.deepEqual([log.reloads, log.banners], [1, 1]);
});

test("a hidden tab never checks, polls, or reloads (phones hide the tab while the camera/file picker is open)", async () => {
  const { updater, env, log } = setup({ hidden: true });
  updater.onPoll();
  await updater.check({ silent: true });
  updater.onVisibilityChange(); // ซ่อนลง
  await settle();
  assert.deepEqual([log.fetches, log.reloads, log.banners], [0, 0, 0]);
  assert.equal(env.hidden, true);
});

test("returning to the tab after a short hide (camera/file picker) checks but only shows the button, never reloads", async () => {
  const { updater, env, log } = setup();
  env.hidden = true;
  updater.onVisibilityChange();
  advance(env, 8000);
  env.hidden = false;
  updater.onVisibilityChange();
  await settle();
  assert.deepEqual([log.reloads, log.banners], [0, 1]);
});

test("returning after a long absence with no touch and no unsaved work reloads silently", async () => {
  const { updater, env, log } = setup();
  env.hidden = true;
  updater.onVisibilityChange();
  advance(env, LONG_HIDDEN_MS + 1000);
  env.hidden = false;
  updater.onVisibilityChange();
  await settle();
  assert.equal(log.reloads, 1);
});

test("returning after a long absence: touching the screen or unsaved work blocks the reload", async () => {
  for (const block of ["touch", "unsaved"]) {
    const { updater, env, log } = setup();
    env.hidden = true;
    updater.onVisibilityChange();
    advance(env, LONG_HIDDEN_MS + 1000);
    env.hidden = false;
    updater.onVisibilityChange();
    if (block === "touch") updater.noteInteraction(); else env.unsaved = true;
    await settle();
    assert.deepEqual([log.reloads, log.banners], [0, 1], block);
  }
});

test("while the button is showing, returning after a long absence still reloads when safe", async () => {
  const { updater, env, log } = setup();
  await updater.check();
  env.hidden = true;
  updater.onVisibilityChange();
  advance(env, LONG_HIDDEN_MS + 1000);
  env.hidden = false;
  updater.onVisibilityChange();
  assert.equal(log.reloads, 1);
});

test("a failed fetch (offline) is silent and tries again next time", async () => {
  const { updater, env, log } = setup({ latest: new Error("offline") });
  await updater.check();
  assert.deepEqual([log.reloads, log.banners], [0, 0]);
  env.latest = "new";
  advance(env, 61_000);
  await updater.check();
  assert.equal(log.banners, 1);
});

test("checks are at least 60 seconds apart", async () => {
  const { updater, env, log } = setup({ latest: "old" });
  await updater.check();
  await updater.check();
  assert.equal(log.fetches, 1);
  advance(env, 61_000);
  await updater.check();
  assert.equal(log.fetches, 2);
});

test("polling interval is 5 minutes", () => {
  assert.equal(POLL_MS, 5 * 60 * 1000);
});

// ---------- การต่อสายใน app.js / index.html ----------
const app = read("app.js");

test("app.js: the update button asks first when there is unsaved work, and silences beforeunload only for its own reload", () => {
  assert.match(app, /async function confirmUpdateReload\(\) \{\s*if \(leaveWarningPending\(\)\) return confirmLeave\(\);/);
  assert.match(app, /button\.addEventListener\("click", async \(\) => \{\s*if \(await confirmUpdateReload\(\)\) reloadForUpdate\(\);/);
  assert.match(app, /if \(reloadingForUpdate \|\| !leaveWarningPending\(\)\) return;/);
});

test("app.js: unsaved work comes from the existing leaveWarningPending, the page-load check and pageshow check are kept, polling every 5 minutes", () => {
  assert.match(app, /hasUnsavedWork: \(\) => leaveWarningPending\(\)/);
  assert.match(app, /checkForNewVersion\(\{ autoReload: true \}\)/);
  assert.match(app, /if \(event\.persisted\) checkForNewVersion\(\)/);
  assert.match(app, /window\.setInterval\(\(\) => safeUpdater\?\.onPoll\(\), window\.MNP_SAFE_UPDATE\?\.POLL_MS \?\? 5 \* 60 \* 1000\)/);
  assert.doesNotMatch(app, /visibilitychange", \(\) => safeUpdater\?\.[a-zA-Z]*\(\)\);[\s\S]{0,40}location\.reload\(\)/, "no reload straight from the visibility handler");
});

test("index.html loads safe-update.js before app.js with the one shared ?v= token", () => {
  const html = read("index.html");
  const scripts = [...html.matchAll(/<script defer src="\.\/([^"?]+)\?v=([^"]+)"/g)].map((match) => ({ file: match[1], token: match[2] }));
  const at = (file) => scripts.findIndex((script) => script.file === file);
  assert.ok(at("modules/safe-update.js") >= 0 && at("modules/safe-update.js") < at("app.js"));
  assert.equal(new Set(scripts.map((script) => script.token)).size, 1);
});
