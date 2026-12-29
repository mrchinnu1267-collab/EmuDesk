# EmuDesk — Supabase Setup Guide

> **Project Name:** `EmuDesk`  
> **Organization:** `EmuDesk` (`bsjgkimchaydhrneerkf`, Free Plan)  
> **Project Reference ID:** `cnqptpobvpjzmzarlfxu`  
> **Region:** `South Asia (Mumbai)` (`ap-south-1`)  
> **Project URL:** `https://cnqptpobvpjzmzarlfxu.supabase.co`

---

## 1. Environment Variables (`.env`)

Only the public project URL and publishable/anon key are configured for the Vite/Electron renderer (`.env` is gitignored via `.env*`; `.env.example` provides the template):

```env
VITE_SUPABASE_URL=https://cnqptpobvpjzmzarlfxu.supabase.co
VITE_SUPABASE_ANON_KEY=<your-publishable-anon-key>
```

> **Security Rule:** Never place a `service_role` / `sb_secret_*` key or database password in `.env`, `src/`, `dist/`, or GitHub.

---

## 2. Authentication Configuration

- **Email Provider:** Enabled (`Confirm email: ON`, `Allow new users to sign up: ON`).
- **Site URL:** `https://emudesk.pages.dev`
- **Redirect URLs:**
  - `http://127.0.0.1:5173/**`
  - `http://localhost:5173/**`
  - `https://emudesk.pages.dev/**`
  - `emudesk://auth/callback`
- **Manual Dashboard Step (Optional for Production Scale):** Supabase's built-in email service is active for development/low-volume testing. Before large-scale public onboarding, configure a custom SMTP provider in **Authentication -> Emails -> SMTP Settings**.
