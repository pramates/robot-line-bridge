# LINE Bridge สำหรับ RO Bot

Bridge นี้เก็บ LINE Channel Access Token และ Channel Secret ไว้นอก Chrome พร้อมตรวจ `x-line-signature` และจำกัดผู้สั่งด้วย LINE User ID

## ตั้งค่า

วิธีง่ายบน Windows: ดับเบิลคลิก/รัน `start.ps1` ครั้งแรก ระบบจะสร้าง `.env` จากนั้นกรอกค่าจริงใน `.env` แล้วรันอีกครั้ง หรือกำหนด environment variables เอง:

```powershell
$env:LINE_CHANNEL_SECRET='...'
$env:LINE_CHANNEL_ACCESS_TOKEN='...'
$env:LINE_ALLOWED_USER_ID='U...'
$env:BOT_API_KEY='สุ่มรหัสยาวอย่างน้อย 32 ตัว'
node server.js
```

LINE ต้องเข้าถึง URL HTTPS สาธารณะของ Bridge ได้ ตั้ง Webhook URL เป็น `https://โดเมนของคุณ/webhook` และเปิด Use webhook ใน LINE Developers Console หากรัน Bridge ที่เครื่อง ต้องใช้ HTTPS reverse proxy/tunnel ที่ส่งต่อมายังพอร์ต 8787

ในหน้า RO Bot ให้กรอก Bridge URL, Bot ID `main` และ Bot API key เดียวกัน แล้วกด **ทดสอบเชื่อมต่อ**

คำสั่ง LINE: `status`, `start`, `stop`, `town`, `storage`, `restock`, `teleport`, `help` (รองรับคำไทยด้วย)
