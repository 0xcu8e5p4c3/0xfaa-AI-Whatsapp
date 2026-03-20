# 🤖 WhatsApp AI Bot — Telegram Control Panel

Bot WhatsApp berbasis AI yang dikontrol sepenuhnya melalui Telegram. Menggunakan Baileys untuk koneksi WhatsApp, OpenRouter untuk AI, dan Supabase sebagai database.

---

## 📦 Tech Stack

| Komponen | Library |
|---|---|
| Runtime | Node.js 18+ |
| WhatsApp | @whiskeysockets/baileys |
| Telegram | telegraf |
| AI | OpenRouter API (deepseek/mistral) |
| Database | Supabase (PostgreSQL) |
| Server | Express.js |
| Scheduler | node-cron |
| QR Code | qrcode |

---

## 🗂️ Struktur Project

```
whatsapp-ai-bot/
├── src/
│   ├── index.js        ← Entry point utama
│   ├── config.js       ← Load & validasi env variables
│   ├── logger.js       ← Pino logger
│   ├── supabase.js     ← Database layer (settings, session, history)
│   ├── whatsapp.js     ← Baileys WA connection & message handler
│   ├── telegram.js     ← Telegram bot control panel
│   ├── ai.js           ← OpenRouter AI integration
│   └── cron.js         ← Scheduled cleanup jobs
├── supabase_schema.sql ← SQL schema untuk Supabase
├── render.yaml         ← Deploy config untuk Render.com
├── .env.example        ← Template environment variables
├── .gitignore
└── package.json
```

---

## ⚡ Quick Start

### 1. Clone & Install

```bash
git clone https://github.com/kamu/whatsapp-ai-bot.git
cd whatsapp-ai-bot
npm install
```

### 2. Setup Environment Variables

```bash
cp .env.example .env
```

Edit `.env` dan isi semua nilai:

```env
TELEGRAM_BOT_TOKEN=      # dari BotFather
TELEGRAM_ADMIN_ID=       # Telegram user ID kamu
OPENROUTER_API_KEY=      # dari openrouter.ai
SUPABASE_URL=            # dari Supabase project settings
SUPABASE_KEY=            # anon/service key dari Supabase
OPENROUTER_MODEL=deepseek/deepseek-chat
```

### 3. Setup Supabase

1. Buat project baru di [supabase.com](https://supabase.com)
2. Buka **SQL Editor**
3. Copy-paste isi file `supabase_schema.sql`
4. Klik **Run**

Tabel yang dibuat:
- `settings` — menyimpan target_number dan ai_persona
- `wa_sessions` — session Baileys (agar tidak perlu scan QR ulang)
- `chat_history` — riwayat percakapan untuk context AI

### 4. Jalankan

```bash
node src/index.js
# atau untuk development:
npm run dev
```

---

## 🤖 Setup Telegram Bot

### Buat bot via BotFather:

1. Buka Telegram, cari **@BotFather**
2. Ketik `/newbot`
3. Ikuti instruksi → beri nama dan username bot
4. Copy **token** → masukkan ke `TELEGRAM_BOT_TOKEN`

### Cari Telegram ID kamu:

1. Buka [@userinfobot](https://t.me/userinfobot)
2. Ketik `/start`
3. Copy angka **Id** → masukkan ke `TELEGRAM_ADMIN_ID`

---

## 📱 Cara Pakai

Setelah bot berjalan, buka Telegram dan chat dengan bot kamu:

### Setup awal:
```
/settarget 6281234567890    ← nomor WhatsApp target (tanpa +)
/setpersona                 ← tulis karakter AI yang kamu inginkan
/connect                    ← generate QR code, scan dengan WhatsApp
```

### Command lengkap:

| Command | Fungsi |
|---|---|
| `/start` | Menu utama |
| `/connect` | Hubungkan WhatsApp (kirim QR ke Telegram) |
| `/disconnect` | Logout WhatsApp |
| `/status` | Status koneksi + konfigurasi |
| `/restart` | Restart koneksi |
| `/settarget 628xxx` | Set nomor yang boleh dibalas |
| `/gettarget` | Lihat nomor target saat ini |
| `/setpersona` | Set karakter/persona AI |
| `/getpersona` | Lihat persona saat ini |
| `/help` | Panduan lengkap |

---

## 🚀 Deploy ke Render.com

### Langkah-langkah:

1. Push code ke GitHub
2. Buka [render.com](https://render.com) → **New Web Service**
3. Connect repository GitHub kamu
4. Konfigurasi:
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Environment:** Node
   - **Region:** Singapore (terdekat dari Indonesia)
5. Tambahkan semua environment variables di tab **Environment**
6. Klik **Deploy**

### Setup UptimeRobot (agar Render free tidak sleep):

1. Daftar di [uptimerobot.com](https://uptimerobot.com)
2. **Add New Monitor** → HTTP(s)
3. URL: `https://nama-app-kamu.onrender.com/ping`
4. Interval: **5 minutes**

---

## ⚙️ Konfigurasi

### Ganti model AI

Di `.env`, ubah `OPENROUTER_MODEL`:

| Model | Deskripsi |
|---|---|
| `deepseek/deepseek-chat` | Murah, cepat, bahasa Indonesia bagus (default) |
| `mistralai/mistral-7b-instruct` | Ringan, gratis tier |
| `openchat/openchat-3.5-0106` | Percakapan natural |
| `meta-llama/llama-3-8b-instruct` | Open source, kencang |

### Contoh Persona AI

```
Kamu adalah pacar virtual bernama Luna, 22 tahun. 
Kamu perhatian, romantis, tapi juga bisa bercanda.
Kamu selalu menanyakan kabar dan mengingat hal-hal yang diceritakan.
Berbicara dengan bahasa Indonesia yang casual, pakai emoji kadang-kadang.
Jangan pernah sebut bahwa kamu adalah AI.
```

---

## 🔒 Keamanan

- Hanya `TELEGRAM_ADMIN_ID` yang bisa mengontrol bot
- Bot hanya membalas nomor yang ada di `target_number`
- Session WhatsApp dienkripsi dan disimpan di Supabase
- History chat otomatis dihapus setelah 24 jam

---

## 🐛 Troubleshooting

**QR tidak muncul?**
- Pastikan Telegram token valid
- Cek console untuk error Baileys

**Bot tidak balas pesan?**
- Cek `/status` — pastikan WhatsApp Connected
- Cek `/gettarget` — pastikan nomor target benar
- Format nomor: `628xxx` (tanpa +, tanpa spasi)

**Error Supabase?**
- Pastikan tabel sudah dibuat (jalankan SQL schema)
- Cek SUPABASE_URL dan SUPABASE_KEY di .env

**Session hilang setelah restart?**
- Pastikan tabel `wa_sessions` ada di Supabase
- Cek log: "Session restored from Supabase"

---

## 📄 License

MIT — bebas digunakan dan dimodifikasi.
