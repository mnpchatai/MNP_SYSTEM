import { makeZip } from "./zip-fixture.mjs";

// ไฟล์ "MDR test report" จำลอง (xlsx ที่ตั้งชื่อ .xls) สำหรับเทสต์ล็อตผลิต: สร้างในเทสต์ ไม่ใช้ไฟล์ของห้อง LAB และค่าทุกค่าเป็นค่าสมมติ (สูตร T0001F1 …)
// แถวของชีต = array ของเซลล์: string = ข้อความ (shared string) · number = ตัวเลข · null/undefined = เซลล์ว่าง

export const HEADER_A = ["ID", "Name", "TestDate", "Time", "Temp", "t", "ML", "MH", "T5", "T10", "T30", "T50", "T90", "TS1", "TS2", "VC1", "VC2", "Result", "Color"];
export const HEADER_B = ["ID", "Name", "TestDate", "Time", "Temp", "t", "ML", "MH", "T5", "T30", "T50", "T90", "T100", "TS1", "TS2", "VC1", "VC2", "Result", "Color"];

const escapeXml = (text) => String(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const letters = (index) => { let name = ""; for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name; return name; };

// เลขวันของ Excel (วันนับจาก 1899-12-30) และเศษส่วนของวัน
export const serialOf = (iso) => { const [year, month, day] = iso.split("-").map(Number); return (Date.UTC(year, month - 1, day) - Date.UTC(1899, 11, 30)) / 86400000; };
export const fractionOf = (clock) => { const [hour, minute, second = 0] = clock.split(":").map(Number); return (hour * 3600 + minute * 60 + second) / 86400; };

// แถวผลหนึ่งแถวตามรูปแบบของไฟล์จริง: ID, Name เป็นข้อความ · TestDate เลขวัน · Time เศษส่วนวัน (เซลล์อื่นเป็นค่าสมมติ)
export const reportRow = (id, name, date, clock) => [id, name, serialOf(date), fractionOf(clock), 155, 30, 2.1, 8.4, "0:23", "0:46", "1:10", "1:58", "2:10", "0:30", "0:50", 14.5, 14.8, "OK", "Green"];

function sheetXml(rows) {
  return `<?xml version="1.0"?><worksheet><sheetData>${rows.map((cells, rowIndex) => `<row r="${rowIndex + 1}">${cells.map((cell, columnIndex) => {
    const ref = `${letters(columnIndex)}${rowIndex + 1}`;
    if (cell === null || cell === undefined) return "";
    return typeof cell === "number" ? `<c r="${ref}"><v>${cell}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(cell)}</t></is></c>`;
  }).join("")}</row>`).join("")}</sheetData></worksheet>`;
}

// sheets = [{ name, rows }] (ค่าเริ่มต้น = ชีตเดียว Sheet1) · คืน ArrayBuffer ของ zip
export function reportXlsx(rowsOrSheets, extra = []) {
  const sheets = Array.isArray(rowsOrSheets) && rowsOrSheets.length && !Array.isArray(rowsOrSheets[0]) ? rowsOrSheets : [{ name: "Sheet1", rows: rowsOrSheets }];
  return makeZip([
    { name: "[Content_Types].xml", data: "<Types/>" },
    { name: "xl/workbook.xml", data: `<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((sheet, index) => `<sheet name="${escapeXml(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("")}</sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `<Relationships>${sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Target="worksheets/sheet${index + 1}.xml"/>`).join("")}</Relationships>` },
    ...sheets.map((sheet, index) => ({ name: `xl/worksheets/sheet${index + 1}.xml`, data: sheetXml(sheet.rows) })),
    ...extra,
  ]);
}

// ไบต์เริ่มต้นของไฟล์ .xls แบบเก่า (OLE2)
export const ole2Bytes = () => new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]).buffer;
