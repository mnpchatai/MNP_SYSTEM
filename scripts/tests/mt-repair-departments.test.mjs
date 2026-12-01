import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

// ปุ่มแผนกในฟอร์มแจ้งซ่อม MT = แผนกที่ฐานข้อมูลคืนมา (is_repair_site) ∩ รายการใน module-mt.js
// โหลด module-mt.js (script ธรรมดาใน browser) เข้า context จำลองแล้วเรียก loadRepairDepartments กับ Supabase จำลอง
function loadMtModule() {
  const context = vm.createContext({ window: {}, console });
  vm.runInContext(fs.readFileSync("modules/module-mt.js", "utf8"), context, { filename: "modules/module-mt.js" });
  return context.window.MNP_REQUEST_MODULES.MT_REPAIR;
}
// codes: รหัสแผนก หรือ { code, name_th, is_active, is_repair_site } (Supabase จำลองไม่กรอง ให้โค้ดหน้าเว็บกรองเองอีกชั้น)
function fakeSupabase(codes) {
  const rows = codes.map((entry) => { const row = typeof entry === "string" ? { code: entry } : entry; return { id: `id-${row.code}`, name_th: row.code, ...row }; });
  const query = { select: () => query, eq: () => query, order: () => Promise.resolve({ data: rows, error: null }) };
  return { from: () => query };
}
const ORIGINAL = ["RB", "GR", "BG", "PT", "PK", "QA", "ST", "WH", "SR", "FT", "MT", "AD"];

test("the repair form lists the original departments in order, with ST shown as ST-WH and WH left out", async () => {
  const departments = await loadMtModule().loadRepairDepartments(fakeSupabase(ORIGINAL));
  // Array.from: array จาก vm เป็นคนละ realm กับในเทสต์ deepEqual แบบ strict จึงเทียบ prototype ไม่ผ่าน
  assert.deepEqual(Array.from(departments, (item) => item.displayCode), ["RB", "GR", "BG", "PT", "PK", "QA", "ST-WH", "SR", "FT", "MT", "AD"]);
});

test("Indesign (ID) gets the last button once the database returns it", async () => {
  const departments = await loadMtModule().loadRepairDepartments(fakeSupabase([...ORIGINAL, "ID"]));
  const last = departments.at(-1);
  assert.equal(departments.length, 12);
  assert.deepEqual({ sourceCode: last.sourceCode, displayCode: last.displayCode, name: last.name, id: last.id }, { sourceCode: "ID", displayCode: "ID", name: "Indesign", id: "id-ID" });
});

test("on a database without the ID department the button is dropped instead of breaking the form", async () => {
  const departments = await loadMtModule().loadRepairDepartments(fakeSupabase(ORIGINAL));
  assert.equal(departments.some((item) => item.sourceCode === "ID"), false);
  assert.ok(departments.every((item) => item.id));
});

test("every department button has its own palette in styles.css (data-dept-code → ramp --m50…--m950)", () => {
  const css = fs.readFileSync("styles.css", "utf8");
  for (const code of [...ORIGINAL.filter((value) => value !== "WH"), "ID"]) {
    assert.match(css, new RegExp(`\\[data-dept-code="${code}"\\][^{]*\\{[^}]*--m700`), `${code} has no palette`);
    assert.doesNotMatch(css, /--department-(from|to)/, "the hard-coded department gradients are gone");
  }
});

const departmentCodes = (departments) => Array.from(departments, (item) => item.sourceCode);

test("a new repair department from the database (DS) gets a button after the original ones, with its own name and a borrowed palette", async () => {
  const departments = await loadMtModule().loadRepairDepartments(fakeSupabase([...ORIGINAL, "ID", { code: "DS", name_th: "นักออกแบบ" }]));
  assert.deepEqual(departmentCodes(departments), ["RB", "GR", "BG", "PT", "PK", "QA", "ST", "SR", "FT", "MT", "AD", "ID", "DS"]);
  const added = departments.at(-1);
  assert.deepEqual({ id: added.id, displayCode: added.displayCode, name: added.name, paletteCode: added.paletteCode }, { id: "id-DS", displayCode: "DS", name: "นักออกแบบ", paletteCode: "SA" });
  // ปุ่มเดิมคงจานสีของตัวเอง ST ยังแสดง ST-WH
  assert.equal(departments.find((item) => item.sourceCode === "ST").displayCode, "ST-WH");
  assert.ok(departments.slice(0, -1).every((item) => item.paletteCode === item.sourceCode));
});

test("new departments are sorted by code and cycle through the borrowed palettes without repeating the first ones", async () => {
  const departments = await loadMtModule().loadRepairDepartments(fakeSupabase([...ORIGINAL, "ZZ", "DS", "EX"]));
  assert.deepEqual(departmentCodes(departments).slice(-3), ["DS", "EX", "ZZ"]);
  assert.deepEqual(Array.from(departments.slice(-3), (item) => item.paletteCode), ["SA", "WH", "QA"]);
});

test("a department that is switched off or no longer a repair site disappears, original or new", async () => {
  const departments = await loadMtModule().loadRepairDepartments(fakeSupabase([
    ...ORIGINAL.filter((code) => code !== "GR" && code !== "SR"),
    { code: "GR", is_active: false },
    { code: "SR", is_repair_site: false },
    { code: "DS", is_active: false },
    { code: "HR", is_repair_site: false },
  ]));
  assert.deepEqual(departmentCodes(departments), ["RB", "BG", "PT", "PK", "QA", "ST", "FT", "MT", "AD"]);
});

test("WH never gets its own button (it is folded into ST-WH) even when the database marks it as a repair site", async () => {
  const departments = await loadMtModule().loadRepairDepartments(fakeSupabase([...ORIGINAL, "DS"]));
  assert.equal(departmentCodes(departments).includes("WH"), false);
});

test("when the database read fails the form still fails loudly as before (buttons need database ids, so there is no code-only fallback)", async () => {
  const query = { select: () => query, eq: () => query, order: () => Promise.resolve({ data: null, error: new Error("boom") }) };
  await assert.rejects(() => loadMtModule().loadRepairDepartments({ from: () => query }), /boom/);
});

test("the department picker colours a new button with its borrowed palette code", () => {
  const source = fs.readFileSync("modules/module-mt.js", "utf8");
  assert.ok(source.includes('data-dept-code="${escapeHtml(item.paletteCode ?? item.sourceCode)}"'));
});
