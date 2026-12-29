# EmuDesk — Security & Verification Checklist

> **Test Suite (`npm.cmd test`):** **104 / 104 passed** (`0` failed, `0` skipped, `15.14s`)  
> **Production Build (`npm.cmd run build`):** **PASS** (`vite build`, `1661` modules, `2.15s`)

---

## 1. Electron & Bundle Security

- [x] `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` verified in `electron/main.cjs`.
- [x] `setWindowOpenHandler` and `will-navigate` locks intact in `electron/main.cjs`.
- [x] `.env` excluded from Git via `.gitignore` (`.env*`).
- [x] Automated scan of `src/` and `dist/` confirmed **0** `sb_secret_*` or `SERVICE_ROLE` credentials in renderer code or production bundles.

---

## 2. Live Supabase Auth & RLS Verification (`tests/supabase-auth.test.mjs`)

Verified against `https://cnqptpobvpjzmzarlfxu.supabase.co` using two separate confirmed test accounts (`emudesk-test-a@example.com` and `emudesk-test-b@example.com`):

- [x] **Unauthenticated (`anon`) Blocked:** Returns `0` rows for `profiles`, `subscriptions`, `daily_usage`; `get_my_entitlement()` raises `Not authenticated`.
- [x] **Login & Invalid Credentials:** Valid credentials return session (`auth.uid()`); wrong password is rejected.
- [x] **Duplicate Registration:** Existing email returns `0` identities / duplicate error.
- [x] **Cross-Account Isolation:** User A sees `0` rows for User B's `profiles` and `subscriptions`; User B sees `0` rows for User A's `profiles` and `daily_usage` (`1200`s seeded row).
- [x] **Pro-Upgrade & ID Mutation Prevention:** User A attempting `subscriptions.update({ plan: 'pro' })` updates `0` rows; `get_my_entitlement()` continues returning `effective_plan: 'free'`, `daily_limit_seconds: 7200`, `ads_enabled: true`. Attempting `profiles.update({ id: uidB })` is rejected.
- [x] **Permitted Profile Update:** User A updating `display_name` succeeds.
- [x] **Session Restoration & Account Switching:** Shared storage restores User A's session; signing out clears session; signing in as User B shows `0` rows from User A.

---

## 3. Items Requiring Manual Interactive Email Inbox Verification

- Clicking real email verification and password reset links delivered to a real inbox (Supabase `Confirm email` is ON; automated tests used Dashboard-confirmed test accounts `emudesk-test-a@example.com` and `emudesk-test-b@example.com` to preserve email verification in production).
- Configuring a custom SMTP provider in Supabase Dashboard before high-volume public signups.
