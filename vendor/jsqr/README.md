# jsQR (vendored)

`jsQR.js` คัดลอกมาจากแพ็กเกจ npm `jsqr` เวอร์ชัน **1.4.0** (เผยแพร่ 2021-04-24, สัญญาอนุญาต Apache-2.0, ไฟล์ `dist/jsQR.js` ไม่แก้ไข,
npm integrity `sha512-dxLob7q65Xg2DvstYkRpkYtmKm2sPJ9oFhrhmudT1dZvNFFTlroai3AWSpLey/w5vMcLBXRgOJsbXpdN9HzU/A==`,
sha256 ของ `jsQR.js` = `bc40c8a15196236b2314db0856f72ca0b49980cd5413b8c852a7349f5fee0859`)

ใช้อ่าน QR จากภาพกล้องในหน้าต่างสแกนของ RubberFlow (`modules/rubberflow-scanner.js`) บนเบราว์เซอร์ที่ไม่มี `BarcodeDetector`
(iPhone Safari, Chrome/Edge บน Windows) โหลดเฉพาะเมื่อกดปุ่ม เปิดกล้อง ไม่โหลดทุกหน้า ไม่มี dependency ไม่เรียกเครือข่าย
ไฟล์ติดตั้งตัวแปร global `jsQR` ไม่มี build step และไม่โหลดจาก CDN (CSP ใน `index.html`)

ตรวจความเสี่ยงก่อนนำเข้า 2026-12-09 (external-software-risk-check): ไม่มี install script ไม่มี dependency ไม่มี eval/fetch/storage ในไฟล์
Snyk ไม่พบช่องโหว่ของ 1.4.0 ข้อจำกัด: ผู้ดูแลไม่ได้ออกเวอร์ชันใหม่ตั้งแต่ 2021

วิธีอัปเดตเวอร์ชัน:

```bash
npm pack jsqr@<version> --ignore-scripts   # แล้วแตก .tgz ในโฟลเดอร์ว่าง
cp package/dist/jsQR.js vendor/jsqr/jsQR.js
cp package/LICENSE vendor/jsqr/LICENSE
```
เลือกเวอร์ชันที่เผยแพร่มาแล้วเกินสองสัปดาห์ ตรวจ LICENSE ในแพ็กเกจ และแก้ hash ในไฟล์นี้
