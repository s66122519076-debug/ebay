# eBay Listing Lookup

เว็บค้นหารายละเอียดสินค้า eBay ด้วยลิงก์หรือ Item ID พร้อมประวัติการค้นหาที่บันทึกไว้ในเบราว์เซอร์เครื่องนี้

ช่องค้นหาหลักใช้ค้นหาสินค้าทีละรายการ ส่วน **Compare eBay listings** เป็นฟอร์มแยกสำหรับกรอก 2–3 รายการพร้อมกัน มี Marketplace แยกต่อช่องเมื่อกรอก Item ID และแสดงราคา ค่าส่ง ราคารวมเมื่อคำนวณได้ สภาพ ผู้ขาย คะแนนผู้ขาย และประเทศที่ตั้งสินค้า

## เริ่มใช้งานในเครื่อง

ใช้ Node.js 22 ขึ้นไป ไม่ต้องติดตั้งแพ็กเกจ

1. คัดลอก `.env.example` เป็น `.env` (PowerShell ใช้ `Copy-Item .env.example .env`)
2. เปิด https://developer.ebay.com/my/keys แล้วใส่ App ID ใน `EBAY_CLIENT_ID` และ Cert ID ใน `EBAY_CLIENT_SECRET` ใน `.env` ฝั่งเซิร์ฟเวอร์
3. ใช้ `EBAY_ENV=production` สำหรับสินค้าจริง หรือ sandbox คู่กับ Sandbox keys และรายการสินค้าใน Sandbox
4. ตรวจ OAuth ด้วย `node --env-file=.env server.mjs --check-token` คำสั่งแสดงสถานะและอายุคงเหลือโดยไม่แสดงค่า Token
5. เปิดเว็บด้วย `node --env-file=.env server.mjs` แล้วเข้า http://127.0.0.1:3000

รองรับลิงก์หน้าสินค้าที่มี `/itm/` และเลขสินค้าโดยตรง โดยเลขอย่างเดียวใช้ `EBAY_US` หากได้ลิงก์ย่อ ให้เปิดลิงก์แล้วคัดลอก URL หน้าสินค้ามาวาง

เซิร์ฟเวอร์ขอ Application Access Token ด้วย `client_credentials` แล้วเรียก eBay Browse API `get_item_by_legacy_id` ใช้ Bearer token และ marketplace ตามโดเมนของลิงก์ หากได้ HTTP 403 ให้ตรวจสิทธิ์ Browse API ของ Production app

## Deploy ด้วย Render

ใช้ `render.yaml` สร้าง Web Service แบบ Blueprint แล้วกำหนด environment variables ใน Render Dashboard:

- `EBAY_CLIENT_ID`: Production App ID
- `EBAY_CLIENT_SECRET`: Production Cert ID
- `EBAY_ENV`: `production`
- `HOST`: `0.0.0.0`

Production keyset ของ eBay ต้องเปิดใช้งานและมีสิทธิ์เรียก Browse API ก่อนจึงจะแสดงข้อมูลสินค้าได้
