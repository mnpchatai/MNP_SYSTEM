import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

// NCR ↔ ผล Lab MDR ตามล็อตยาง: ตัวอ่านล็อตจากข้อความที่พนักงานพิมพ์ และการ์ด "ผล Lab ของล็อตนี้" (modules/ncr-lab-lots.js)
// ค่าช่องล็อตในชุดแรกเป็นรูปแบบที่พบจริงใน ncr_reports.lot_no (2026-12-08)
const require = createRequire(import.meta.url);
const lots = require("../../modules/ncr-lab-lots.js");
const labModel = require("../../modules/lab-mdr-model.js");

const short = (list) => list.map((lot) => `${lot.formula} ${lot.production_date} ${lot.mill ?? "-"}/${lot.strand ?? "-"}`);
const read = (lotNo, description = "") => short(lots.parseLots(lotNo, description));

test("real lot values: formula-dd-mm-yy followed by mill-strand pairs", () => {
  assert.deepEqual(read("B0005-19-11-26 2-2,1-2,3-1,1-1,3-2,2-1"), [
    "B0005 2026-11-19 2/2", "B0005 2026-11-19 1/2", "B0005 2026-11-19 3/1", "B0005 2026-11-19 1/1", "B0005 2026-11-19 3/2", "B0005 2026-11-19 2/1",
  ]);
  assert.deepEqual(read("B0005-19-11-26 1-2,3-1"), ["B0005 2026-11-19 1/2", "B0005 2026-11-19 3/1"], "the owner's example");
  assert.deepEqual(read("B0007-27-11-26-1(1-1)"), ["B0007 2026-11-27 1/1"], "the single number after the date is not used");
  assert.deepEqual(read("B0005-22-10-26-2(2-2),B0005-22-10-26-2(2-1)"), ["B0005 2026-10-22 2/2", "B0005 2026-10-22 2/1"]);
  assert.deepEqual(read("B0005-24-10-26-1  1-1"), ["B0005 2026-10-24 1/1"]);
  assert.deepEqual(read("B0005-06-10-26"), ["B0005 2026-10-06 -/-"], "no mill-strand = formula + production date");
});

test("real values that are not rubber lots give nothing", () => {
  for (const value of ["1297 ,1298", "628/26", "B005-02-190-7-40/780/26", "ไม่มีแบทล็อตเป็นนางเก่า", "", null, undefined, "—"]) {
    assert.deepEqual(read(value), [], String(value));
  }
});

test("an ordinary word followed by a date is not a lot: a formula needs at least one digit", () => {
  for (const value of ["LOT 19/11/26", "MFG 19/11/2026", "PO 20-11-26", "EXP 01/12/26", "NCR 05/12/69", "ผลิต 191126-LOT-1-2"]) {
    assert.deepEqual(read(value), [], value);
  }
  assert.deepEqual(read("PO 20/11/26 B0005-19-11-26 1-2"), ["B0005 2026-11-19 1/2"], "the real lot beside it is still read");
});

test("tolerant reading: separators, spaces, brackets, one-digit day or month, Buddhist year", () => {
  assert.deepEqual(read("b0005 19/11/26 (1-2) (3-1)"), ["B0005 2026-11-19 1/2", "B0005 2026-11-19 3/1"], "lower case, slashes, brackets");
  assert.deepEqual(read("B0005 - 5 - 1 - 26   1 - 2"), ["B0005 2026-01-05 1/2"], "one-digit day and month, spaces around dashes");
  assert.deepEqual(read("B0005-19-11-69 1-2"), ["B0005 2026-11-19 1/2"], "year 69 = B.E. 2569");
  assert.deepEqual(read("B0005-19-11-2569 1-2"), ["B0005 2026-11-19 1/2"], "four-digit Buddhist year");
  assert.deepEqual(read("B0005-19-11-2026 1-2"), ["B0005 2026-11-19 1/2"], "four-digit year");
  assert.deepEqual(read("B0005.19.11.26;1-2;3-1"), ["B0005 2026-11-19 1/2", "B0005 2026-11-19 3/1"], "dots and semicolons");
  assert.deepEqual(read("B0005–19–11–26 1–2"), ["B0005 2026-11-19 1/2"], "typographic dashes");
  assert.deepEqual(read("B0005-19-11-26-2-1-1"), ["B0005 2026-11-19 1/1"], "single number then a pair, all joined by dashes");
  assert.deepEqual(read("B0005-19-11-26-1-2"), ["B0005 2026-11-19 1/2"], "a pair joined to the date");
  assert.deepEqual(read("B0005-19-11-26 1-2-3"), ["B0005 2026-11-19 1/2"], "a third number (specimen) is skipped");
  assert.deepEqual(read("ล็อต B0005-19-11-26 1-2 และ B0007-20-11-26 2-1"), ["B0005 2026-11-19 1/2", "B0007 2026-11-20 2/1"], "Thai words around");
  assert.deepEqual(read("191126-B0005-1-2"), ["B0005 2026-11-19 1/2"], "the Lab page's own lot label");
  assert.deepEqual(read("191126-B0005"), ["B0005 2026-11-19 -/-"]);
});

test("nothing is read from dates that do not exist or numbers glued to other numbers", () => {
  assert.deepEqual(read("B0005-31-02-26 1-1"), [], "31 February");
  assert.deepEqual(read("B0005-19-13-26"), [], "month 13");
  assert.deepEqual(read("B0005-00-11-26"), [], "day 0");
  assert.deepEqual(read("B0005-19-11-261"), [], "three-digit year");
  assert.deepEqual(read("B0005-19-11-26 10-2"), ["B0005 2026-11-19 -/-"], "mill 10 is not a mill-strand pair");
  assert.deepEqual(read("B0005-19-11-26 1-25"), ["B0005 2026-11-19 -/-"], "strand 25 is not a pair");
  assert.deepEqual(read("B0005-19-11-26 พบ 12 ชิ้น หนา 2-3 มม."), ["B0005 2026-11-19 -/-"], "pairs must follow the date directly");
  assert.deepEqual(read("19-11-26 1-2"), [], "no formula");
  assert.deepEqual(read("XB0005-19-11-26"), ["XB0005 2026-11-19 -/-"], "the whole word is the formula, never its tail");
});

test("lot field first, then the description; no duplicates; a date-level lot is dropped when the same day has mill-strand", () => {
  assert.deepEqual(read("B0005-19-11-26 1-2", "ยางแข็ง ล็อต B0005-19-11-26 1-2 และ B0005-19-11-26 3-1"), ["B0005 2026-11-19 1/2", "B0005 2026-11-19 3/1"]);
  assert.deepEqual(read("B0005-19-11-26", "พบที่ B0005-19-11-26 1-2"), ["B0005 2026-11-19 1/2"]);
  assert.deepEqual(read("1297 ,1298", "ใช้ยาง B0007-27-11-26-1(1-1)"), ["B0007 2026-11-27 1/1"], "lot only in the description");
  assert.deepEqual(read("B0005-19-11-26", "B0005-20-11-26 1-1"), ["B0005 2026-11-19 -/-", "B0005 2026-11-20 1/1"], "another day keeps its date-level lot");
});

test("raw keeps what was typed for that lot, and the payload matches what the RPC accepts", () => {
  const found = lots.parseLots("B0007-27-11-26-1(1-1)", "");
  assert.equal(found[0].raw, "B0007-27-11-26-1(1-1");
  assert.deepEqual(lots.payload(found), [{ formula: "B0007", production_date: "2026-11-27", mill: 1, strand: 1 }]);
  const many = lots.parseLots(Array.from({ length: 40 }, (_, index) => `B${String(index + 1).padStart(4, "0")}-19-11-26`).join(" "), "");
  assert.equal(many.length, lots.MAX_LOTS, "at most MAX_LOTS lots");
  for (const lot of many) assert.match(lot.formula, lots.FORMULA_PATTERN);
});

/* ---------- การ์ด ---------- */
const context = {
  escapeHtml: (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]),
  formatDate: (date) => `D(${date})`,
  formatTorque: labModel.formatTorque,
  formatClock: labModel.formatClock,
  routeUrl: labModel.routeUrl,
};
const base = { formula: "B0005", production_date: "2026-11-19", mill: 1, strand: 2, lab_formula: "B0005", near: null, parts: [] };
const matchItem = {
  ...base, level: "match",
  parts: [
    { part: "F1", tests: 2, ml: 1.234, mh: 9.876, t90_s: 125.4, t90_n: 2, not_cured: 0, no_swell: 0 },
    { part: "F2", tests: 0, ml: null, mh: null, t90_s: null, t90_n: 0, not_cured: 0, no_swell: 0 },
  ],
};

test("no lots = no card", () => {
  assert.equal(lots.cardHtml([], context), "");
  assert.equal(lots.cardHtml(null, context), "");
});

test("a matched lot shows what was read, the status, averages per test set and a link to the Lab chart of that lot", () => {
  const html = lots.cardHtml([matchItem], context);
  assert.match(html, /ผล Lab ของล็อตนี้/);
  assert.match(html, /B0005 · ผลิต D\(2026-11-19\) · โม่ 1 เส้น 2/);
  assert.match(html, /ncr-lab-status--success">มีผล Lab</);
  assert.match(html, /ทดสอบการสุกของยาง \(F1\).*เฉลี่ย 2 ครั้ง/s);
  assert.match(html, /<dt>ML<\/dt><dd>1\.23<\/dd>/);
  assert.match(html, /<dt>MH<\/dt><dd>9\.88<\/dd>/);
  assert.match(html, /<dt>MH−ML \(dNm\)<\/dt><dd>8\.64<\/dd>/);
  assert.match(html, /<dt>t90 \(นาที:วินาที\)<\/dt><dd>2:05<\/dd>/);
  assert.doesNotMatch(html, /F2/, "a test set without results is not listed");
  assert.match(html, /href="#\/lab\?module=mdr&amp;part=F1&amp;formula=B0005&amp;lot=191126-B0005-1-2"/);
});

test("the Lab link is one the Lab page accepts", () => {
  const url = lots.labUrl(matchItem, labModel.routeUrl);
  const route = labModel.readRoute(new URLSearchParams(url.split("?")[1]));
  assert.deepEqual(route, { part: "F1", formula: "B0005", date: "", lot: "191126-B0005-1-2" });
  const f2Only = { ...matchItem, mill: null, strand: null, parts: [{ part: "F1", tests: 0 }, { part: "F2", tests: 3 }] };
  assert.equal(lots.labUrl(f2Only, labModel.routeUrl), "#/lab?module=mdr&part=F2&formula=B0005&lot=191126-B0005", "date-level lot, first test set that has results");
});

test("not cured / did not swell are named, and F2 uses its own unit", () => {
  const html = lots.cardHtml([{ ...matchItem, parts: [
    { part: "F1", tests: 3, ml: 1, mh: 1.5, t90_s: null, t90_n: 0, not_cured: 3, no_swell: 0 },
    { part: "F2", tests: 2, ml: 1000, mh: 2500, t90_s: 600, t90_n: 1, not_cured: 0, no_swell: 1 },
  ] }], context);
  assert.match(html, /ยางไม่สุก 3 ครั้ง/);
  assert.match(html, /ยางไม่พองตัว 1 ครั้ง/);
  assert.match(html, /<dt>MH−ML \(N\.m\)<\/dt><dd>1,500<\/dd>/);
  assert.match(html, /<dt>t90 \(นาที:วินาที\)<\/dt><dd>–<\/dd>/, "no counted t90 = dash");
});

test("near: the mill-strands that do exist are listed and nothing is corrected", () => {
  const html = lots.cardHtml([{ ...base, mill: 3, strand: 1, level: "near", near: { kind: "lots", tests: 4, lots: [{ mill: 1, strand: 1 }, { mill: 2, strand: 1 }] } }], context);
  assert.match(html, /ncr-lab-status--warning">ใกล้เคียง</);
  assert.match(html, /วันผลิตนี้ Lab มีผลของ โม่ 1 เส้น 1, โม่ 2 เส้น 1 แต่ไม่มี โม่ 3 เส้น 1/);
  assert.match(html, /lot=191126-B0005"/, "the link opens the production day, not a lot that has no results");
  assert.match(lots.nearText({ ...base, mill: 3, strand: 1, near: { kind: "lots", tests: 4, lots: [] } }), /มีผล 4 ครั้ง แต่ยังไม่ระบุโม่-เส้น/);
});

test("near: a close formula is suggested as text only, with no link", () => {
  const html = lots.cardHtml([{ ...base, formula: "B005", lab_formula: null, level: "near", near: { kind: "formula", formulas: [{ formula: "B0005", tests: 4 }] } }], context);
  assert.match(html, /Lab ไม่มีสูตร B005 · สูตรที่ใกล้เคียง: B0005 \(วันผลิตนี้มีผล 4 ครั้ง\)/);
  assert.match(lots.nearText({ ...base, formula: "B005", near: { kind: "formula", formulas: [{ formula: "B0005", tests: 0 }] } }), /B0005 \(วันผลิตนี้ยังไม่มีผล\)/);
  assert.match(html, /B005 · ผลิต/, "the chip still shows the formula as typed");
  assert.doesNotMatch(html, /href=/);
});

test("none: says so plainly, with no link and no numbers", () => {
  const html = lots.cardHtml([{ ...base, lab_formula: null, level: "none" }], context);
  assert.match(html, /ncr-lab-status--muted">ยังไม่มีผล Lab</);
  assert.doesNotMatch(html, /href=|<dl/);
});

test("text from the database is escaped", () => {
  const html = lots.cardHtml([{ ...base, formula: "<B>", level: "near", near: { kind: "formula", formulas: [{ formula: "<i>x</i>", tests: 1 }] } }], context);
  assert.doesNotMatch(html, /<B>|<i>/);
});
