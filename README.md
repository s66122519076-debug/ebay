# eBay Listing Lookup

เว็บค้นหาสินค้า eBay ด้วยคำค้นทั่วไป และค้นหารายละเอียดรายการด้วยลิงก์หรือ Item ID พร้อมประวัติการค้นหาที่บันทึกไว้ในเบราว์เซอร์เครื่องนี้

หน้า **Search all eBay** ที่ `/search` ค้นหาด้วยคำทั่วไปและเลือก Marketplace, สภาพ, ช่วงราคา และการเรียงลำดับได้ ส่วนช่องค้นหาหลักใช้ดูข้อมูลรายการทีละชิ้น และ **Compare eBay listings** ใช้เปรียบเทียบ 2–3 รายการพร้อมกัน

ผลค้นหาทั่วไปแสดงรายการเพื่อการสำรวจเท่านั้น และไม่คำนวณราคากลางจากตัวอย่างที่อาจมีสินค้าคล้ายกันปะปน การวิเคราะห์ราคากลางการ์ดทำใน Card Analysis ด้วย Exact Match Only ส่วนข้อมูล fitment ที่ eBay ส่งมาแสดงตามรายการ และรายชื่อรถที่รองรับแบบเต็มจะแสดงในแถบ `Compatible vehicles (N)` เมื่อตั้งค่า User Access Token และรายการมี compatibility list ที่เรียกดูได้

## Market Median Logic

Product Finder uses **Exact Match Only** for card-market calculations:

- Card name, set/expansion, card number, language, variant/print, and eBay card category must match exactly.
- Graded cards must also match grading company and grade. Raw cards must be ungraded and match the same card-condition descriptor.
- Sold Listings from the last 90 days are the primary market reference, using eBay Marketplace Insights API when the developer account has access.
- Active Listings are calculated separately from eBay Browse results and are never mixed with Sold Listings.
- A median is shown only when at least 5 verified records are available. If identity fields or structured sale details are missing, or the sample is smaller, the app reports insufficient data instead of using similar cards.
- Broad keyword results and related/discovery listings are never used to calculate a card market median.

**API access note:** eBay Marketplace Insights is a separately permissioned API. If the account receives HTTP 403 or the endpoint is unavailable, Sold median is reported as unavailable. The app does not substitute Active asking prices and label them as Sold prices.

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

## การอ่านง่ายและการป้องกันโควตา

ปรับขนาดข้อความหลัก ป้ายกำกับ และปุ่มให้ชัดขึ้น เพิ่มไอคอนเฉพาะข้อมูลที่ช่วยแยกความหมาย เช่น ยอดขาย ผู้ขาย สภาพสินค้า และการจัดส่ง สีแดงใช้กับแบรนด์/การกระทำหลักและส่วนต่างที่สูงกว่าค่ากลาง ส่วนสีเขียวสื่อถึงราคาที่ต่ำกว่าค่ากลาง พร้อม focus state สำหรับคีย์บอร์ด และ animation สั้น ๆ ที่ปิดตาม `prefers-reduced-motion` ได้

เซิร์ฟเวอร์ใช้ Access Token ซ้ำจนใกล้หมดอายุอยู่แล้ว และเพิ่มการป้องกันคำขอซ้ำด้วย cache ชั่วคราว 30 วินาที, จำกัด 12 API requests ต่อนาทีต่อ client และ 60 requests ต่อนาทีรวมทั้งแอป พร้อม safety budget ของ eBay API แยก Browse 4,500 calls/วัน, Trading 4,500 calls/วัน และ OAuth 900 token requests/วัน ค่าเหล่านี้ปรับได้ด้วย `API_RATE_LIMIT`, `API_RATE_WINDOW_MS`, `API_GLOBAL_RATE_LIMIT`, `EBAY_BROWSE_DAILY_BUDGET`, `EBAY_TRADING_DAILY_BUDGET` และ `EBAY_OAUTH_DAILY_BUDGET` ใน Environment ของ Render โดยให้ตั้ง daily budget ต่ำกว่าโควตาจริงที่แสดงใน Developer Dashboard

ตัวนับและ cache ชุดนี้อยู่ในหน่วยความจำของ Node process จึงเหมาะกับการ deploy แบบ instance เดียว หากเพิ่มหลาย instance หรือจำเป็นต้องรักษายอดโควตาข้ามการ restart ให้ใช้ Redis/shared store สำหรับ rate limit, cache และ daily counter ก่อนขยายระบบ เพื่อไม่ให้แต่ละ instance นับโควตาแยกกัน
