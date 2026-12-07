# eBay Listing Lookup

เว็บค้นหารายละเอียดสินค้า eBay ด้วยลิงก์หรือ Item ID พร้อมประวัติการค้นหาแบบไม่ล็อกอิน และประวัติส่วนตัวที่ซิงก์ตามบัญชีเมื่อเข้าสู่ระบบด้วย Google หรืออีเมล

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

## เปิด Google และอีเมลล็อกอิน

ระบบล็อกอินใช้ Supabase Auth ส่วนประวัติของบัญชีเก็บใน Supabase Postgres โดยมี Row Level Security จำกัดให้แต่ละคนอ่านและแก้ไขเฉพาะประวัติของตนเอง ผู้ใช้ที่ไม่ล็อกอินยังค้นหาได้ และประวัติจะอยู่ในเบราว์เซอร์เครื่องนั้น

1. สร้างโปรเจกต์ที่ https://supabase.com/dashboard แล้วเปิด **SQL Editor**
2. รัน SQL จาก `supabase/schema.sql` เพื่อสร้างตารางประวัติและนโยบายแยกข้อมูลผู้ใช้
3. ใน **Authentication → Providers** เปิด Email และ Google; เลือกว่าจะบังคับยืนยันอีเมลก่อนเข้าใช้หรือไม่
4. สำหรับ Google ให้สร้าง OAuth Client แบบ Web ใน Google Cloud Console แล้วนำ Client ID และ Client Secret ไปใส่ในช่อง Google provider ของ Supabase เท่านั้น ห้ามใส่ Google Client Secret ใน GitHub, ไฟล์หน้าเว็บ, Render หรือส่งในแชต
5. ในหน้าตั้งค่า Google OAuth ให้เพิ่ม origin ของเว็บจริง เช่น `https://ebay-listing-lookup.onrender.com` และใช้ callback URL ที่ Supabase แสดงในหน้าตั้งค่า Google provider
6. ใน Supabase **Authentication → URL Configuration** ตั้ง Site URL เป็น `https://ebay-listing-lookup.onrender.com` และเพิ่ม Redirect URL สำหรับเว็บจริงกับ `http://127.0.0.1:3000` หากใช้ในเครื่อง
7. ใน Render → Web Service → **Environment** เพิ่ม `SUPABASE_URL` (Project URL) และ `SUPABASE_ANON_KEY` (anon/public key ของโปรเจกต์) จากหน้า Supabase **Project Settings → API** แล้วบันทึกและ deploy ใหม่ หากรันเว็บในเครื่อง ให้ใส่ค่าเดียวกันใน `.env` แล้วเริ่มเซิร์ฟเวอร์ใหม่

เว็บไซต์ส่งเฉพาะ Supabase Project URL และ public anon key ไปยังเบราว์เซอร์ ซึ่งเป็นค่าที่ออกแบบมาให้ใช้กับ RLS; อย่านำ `service_role` key ไปใส่ในแอป ค่า eBay Cert ID ยังคงอยู่เฉพาะฝั่งเซิร์ฟเวอร์

## Deploy ด้วย Render

ใช้ `render.yaml` สร้าง Web Service แบบ Blueprint แล้วกำหนด environment variables ใน Render Dashboard:

- `EBAY_CLIENT_ID`: Production App ID
- `EBAY_CLIENT_SECRET`: Production Cert ID
- `EBAY_ENV`: `production`
- `HOST`: `0.0.0.0`
- `SUPABASE_URL`: Supabase Project URL (ต้องตั้งเมื่อต้องการล็อกอิน)
- `SUPABASE_ANON_KEY`: Supabase anon/public key (ต้องตั้งเมื่อต้องการล็อกอิน)

Production keyset ของ eBay ต้องเปิดใช้งานและมีสิทธิ์เรียก Browse API ก่อนจึงจะแสดงข้อมูลสินค้าได้
