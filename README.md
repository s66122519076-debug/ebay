# eBay Listing Lookup

เว็บค้นหาสินค้า eBay ด้วยคำค้นทั่วไป และค้นหารายละเอียดรายการด้วยลิงก์หรือ Item ID พร้อมประวัติการค้นหาที่บันทึกไว้ในเบราว์เซอร์เครื่องนี้

หน้า **Search all eBay** ที่ `/search` ค้นหาด้วยคำทั่วไปและเลือก Marketplace, สภาพ, ช่วงราคา และการเรียงลำดับได้ ส่วนช่องค้นหาหลักใช้ดูข้อมูลรายการทีละชิ้น และ **Compare eBay listings** ใช้เปรียบเทียบ 2–3 รายการพร้อมกัน

ผลค้นหาแสดง `estimatedSoldQuantity` จาก eBay เมื่อ API ส่งข้อมูลนี้มา และคำนวณค่ามัธยฐานจากราคาประกาศขายปัจจุบันในตัวอย่างผลลัพธ์ พร้อมระบุส่วนต่างของแต่ละรายการ ค่ามัธยฐานนี้ไม่ใช่ราคาปิดการขาย ข้อมูล fitment ที่ eBay ส่งมาแสดงตามรายการ ส่วนรายชื่อรถที่รองรับแบบเต็มจะแสดงในแถบ `Compatible vehicles (N)` เมื่อตั้งค่า User Access Token และรายการมี compatibility list ที่เรียกดูได้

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

หากต้องการแสดงรายชื่อรถที่รองรับแบบเต็ม ให้เพิ่ม `EBAY_USER_ACCESS_TOKEN` เป็น secret ใน Environment ของ Render ด้วย Trading API `GetItem` ต้องใช้ User Access Token; ถ้าไม่ได้ตั้งค่า เว็บยังค้นหาและแสดงรายละเอียดสินค้าตามเดิม แต่ไม่แสดงรายการรถเต็ม ห้ามใส่ Token ในโค้ดหรือส่งในแชต

Production keyset ของ eBay ต้องเปิดใช้งานและมีสิทธิ์เรียก Browse API ก่อนจึงจะแสดงข้อมูลสินค้าได้
