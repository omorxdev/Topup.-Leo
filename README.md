# লিও টপ আপ (Leo Top Up) — Full Stack System

Professional Top-up Website + Telegram Admin Control Bot

## Features

### Website
- Real User Registration & Login (JWT + bcrypt)
- User Profile & Account Status
- Top-up Request System (Game UID + Package + Nagad only)
- Real-time Status (Pending → Approved / Rejected / Completed)
- Order History
- Dynamic Popup System
- Secret Code System
- Mobile Responsive PWA
- Original Design Preserved

### Telegram Admin Bot
- Instant notification on new registration & top-up requests
- Approve / Reject buttons (one-click, no double approve)
- Full Admin Menu (Dashboard, Users, Ban/Unban, Popups, Secret Codes, Website Control)
- User Search by ID / Phone
- Ban / Unban with reason + history
- Maintenance Mode, Feature Toggles
- Audit Logs for every admin action

### Security
- Telegram Bot Token never exposed to frontend
- Password hashed with bcrypt
- JWT Authentication
- Rate limiting
- SQL Injection protection (parameterized queries)
- Authorized Admin Telegram IDs only
- Banned users blocked from login & top-up

## Requirements

- Node.js 18+
- A Telegram Bot Token (from @BotFather)
- Your Telegram User ID(s) for Admin

## Installation

### 1. Extract & Install

```bash
unzip leo_topup_full.zip
cd leo_topup_full
npm install
```

### 2. Configure Environment

```bash
cp .env.example .env
nano .env
```

Required values:

```
PORT=3000
JWT_SECRET=your_super_long_random_secret_here_min_32_chars
TELEGRAM_BOT_TOKEN=123456:ABC-DEF...
ADMIN_TELEGRAM_IDS=your_telegram_numeric_id
NAGAD_NUMBER=01612963028
MASTER_SECRET_CODE=199199
FRONTEND_URL=https://yourdomain.com
```

How to get Telegram ID: Message @userinfobot

### 3. Initialize Database

```bash
npm run init-db
```

### 4. Start the Server

```bash
npm start
```

Server + Bot will start together.

### 5. Deploy (Production)

Recommended: Railway / Render / VPS / DigitalOcean

- Set all env variables in the platform
- Make sure the process keeps running (PM2 recommended on VPS)

```bash
npm install -g pm2
pm2 start backend/src/server.js --name leo-topup
pm2 save
```

For Netlify/Vercel: Frontend can be static, but API + Bot need a Node host.

## Usage

### Admin Bot Commands

- `/start` or Menu buttons
- `📊 Dashboard` — Overview stats
- `💎 Pending Top-ups` — List + Approve/Reject buttons
- `🔍 Search User` — Search by User ID or Phone
- `🚫 Ban / Unban` — Ban with reason
- `🔑 Secret Codes` → `/gencode REMOVE_USER UXXXX`
- `⚙️ Website Control`
  - `/maintenance on|off`
  - `/topup on|off`
  - `/registration on|off`
  - `/setnagad 01XXXXXXXXX`
  - `/announce Your message`
- `/newpopup Title | Description | Button`

### Secret Code (199199)

The `MASTER_SECRET_CODE` (default 199199) is reserved for critical admin actions via Bot.  
Generate single-use codes with `/gencode REMOVE_USER <user_id>` for controlled user removal.

## Project Structure

```
leo_topup_full/
├── backend/
│   └── src/
│       ├── server.js          # Main entry
│       ├── bot/bot.js         # Telegram Admin Bot
│       ├── routes/            # API routes
│       ├── models/db.js
│       ├── middleware/auth.js
│       ├── services/
│       └── utils/
├── frontend/                  # PWA (original design + real API)
│   ├── index.html
│   ├── manifest.json
│   ├── sw.js
│   └── icons/
├── database/                  # SQLite DB (created on init)
├── .env.example
├── package.json
└── README.md
```

## Notes

- bKash completely removed. Only Nagad is used.
- Existing visual design and package structure kept.
- No dummy/fake approval — everything is real and server-driven.
- For production, change JWT_SECRET and MASTER_SECRET_CODE immediately.
- SQLite is used for easy single-file deployment. Can be migrated to PostgreSQL later if needed.

## Support

Configure your support Telegram / Group links in the frontend HTML if needed.

---
Leo Top Up System v2.0 — Fully Functional
