# PDP Staff — Telegram davomat boti

> **Namunaviy ma'lumotlar.** Bu ochiq nusxada xodimlarning ismlari, admin ID'lari va bot havolalari haqiqiy emas.
> Ishga tushirishdan oldin `wrangler.toml` dagi `YOUR_...` / `REPLACE_WITH_...` qiymatlarini va
> `migrations/0002_seed.sql` ni o'zingiznikiga almashtiring.

To'liq Cloudflare'da ishlaydi (Worker + D1 baza + har daqiqalik cron). **Kompyuter, Docker yoki server kerak emas**,
bepul tarif yetadi. Manzil: https://pdp-staff-bot.YOUR_SUBDOMAIN.workers.dev (Telegram webhook: `/telegram`).

## Xodim
1. `/start` → **📱 Telefon raqamimni yuborish**. Faqat o'z kontakti qabul qilinadi; raqam bazada bo'lsa,
   ism-familiya bazadan olinadi va Telegram akkaunt shu xodimga bog'lanadi (boshqa akkaunt kira olmaydi).
2. **📍 ISHGA KELDIM** (katta yashil tugma) → Mini App (`/app`) ochilib joylashuvni telefondan oladi
   (Telegram LocationManager, bo'lmasa brauzer geolokatsiyasi) va `sendData` bilan botga yuboradi → PDP markazidan 120 m ichida
   bo'lsa ish boshlanadi, kechikish hisoblanadi, tugma **🏁 ISHNI TUGATDIM** (qizil) ga almashadi.
3. **📝 Rahbarga so'rov**: kasal / oilaviy / kechikaman / erta ketaman / boshqa → kun → sabab → adminlarga
   ✅/❌ tugmalari bilan boradi, javob xodimga keladi. Tasdiqlangan kun uchun eslatma yuborilmaydi, hisobotda «uzrli».
4. **📅 Mening jadvalim**, **📊 Mening davomatim** (oy bo'yicha).

Aldashga qarshi: faqat Mini App ma'lumoti yoki jonli lokatsiya qabul qilinadi. 📎 orqali yuborilgan oddiy lokatsiya
(xaritadan tanlash mumkin), forward qilingan, eski (90 s dan ortiq), aniqligi ±150 m dan yomon, «manzil» (venue)
lokatsiyalar va hududdan tashqarisi rad etiladi (`require_gps=0` sozlamasi oddiy lokatsiyani ham ochadi); har urinish `location_attempts`
ga yoziladi va «Bugungi holat»da ko'rinadi. Ikki marta bosish, erta ketish (tasdiq so'raladi, adminga xabar) himoyalangan.

## Avtomatik xabarlar (cron, Toshkent vaqti)
- Xodimga: ish boshlanishidan **1 soat** va **10 daqiqa** oldin; 15 daqiqa o'tib ham kelmasa; tugashidan **10 daqiqa** oldin.
- Adminlarga: har smena boshlanib **15 daqiqa** o'tgach — kim keldi (soati, kechikishi), kim kelmadi, kim uzrli,
  ism-familiya va telefon bilan. Hisobotdan keyin kech kelgan yoki erta ketgan bo'lsa — alohida xabar.
- «Ishni tugatdim» bosilmasa, smena tugagach 4 soatda «ketish belgilanmagan» deb yopiladi.

## Admin (adminlar jadvali `admins`)
📊 Bugungi holat · 📝 So'rovlar · 👥 Xodimlar (📵 raqamsizlar filtri, raqam/jadval/bo'lim, Telegramni uzish, bo'shatish) ·
➕ Xodim qo'shish · 🗓 Jadvallar (`08:00-17:00 Du-Ju`, tungi `20:00-08:00 Har kuni`) · 📥 Excel (Davomat, Jami, So'rovlar) ·
⚙️ Sozlamalar (hudud markazi, radius, adminlar).

## Web admin panel
https://pdp-staff-bot.YOUR_SUBDOMAIN.workers.dev — begonalar va xodimlar uchun «Yopiq sahifa» (kirish tugmasi yo'q).
Faqat adminlar ochadi:
- Telegram ichida: chatdagi «Panel» menyu tugmasi (faqat admin rejimida) yoki «🖥 Web panel» → «Panelni ochish».
  Kirish avtomatik: Telegram imzolagan initData (`/api/login/tg`) tekshiriladi.
- Kompyuterda: «🖥 Web panel» → «💻 Kompyuter brauzerida ochish» — bir martalik havola (10 daqiqa), 30 kunlik cookie.
Admin o'chirilsa — sessiyalari darhol yopiladi. Sahifa manbasi `panel/index.html` → `npm run build` → `src/panel.js`.

## Ishlab chiqish
```bash
npm test                      # bot + web panel testlari (Node 24: node:sqlite + soxta Telegram)
npm run deploy                # build + wrangler deploy (wrangler shu papkada o'rnatilgan)
npx wrangler d1 migrations apply pdp-staff-bot --remote   # yangi migratsiya qo'shilganda
npx wrangler tail pdp-staff-bot                           # jonli log
```
Maxfiy qiymatlar: `wrangler secret put BOT_TOKEN`, `wrangler secret put WEBHOOK_SECRET` (webhook ham shu bilan
o'rnatilgan: `setWebhook … secret_token`). Token yangilansa: secret'ni yangilang va `setWebhook` ni qayta chaqiring.
