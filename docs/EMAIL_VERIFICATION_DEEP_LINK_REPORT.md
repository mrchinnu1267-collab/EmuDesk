# EmuDesk — Email Verification & Deep-Link Callback Fix Report

> **Date:** 2026-12-28  
> **Project:** `C:\Users\mrchi\Downloads\EmuDesk-Work` (`v0.2.30`) · Supabase (`cnqptpobvpjzmzarlfxu`)

---

## 1. Root Cause Identified

1. **`emailRedirectTo` and `redirectTo` were omitted:** `src/hooks/useAuth.js` called `registerWithEmail` and `requestPasswordReset` without supplying `emailRedirectTo` / `redirectTo`, causing Supabase to redirect confirmation and recovery links to the project Site URL (`https://emudesk.pages.dev`).
2. **Missing Electron `emudesk://` Deep-Link Handler:** `electron/main.cjs` had no `app.setAsDefaultProtocolClient('emudesk')`, `app.requestSingleInstanceLock()`, `second-instance` listener, or `process.argv` deep-link forwarding, and `electron/preload.cjs` had no callback bridge.
3. **Missing Callback Flow Handler:** `src/services/supabaseClient.js` did not explicitly configure `flowType: 'pkce'`, and `authService.js` had no `handleAuthCallbackUrl()` to exchange PKCE `?code=...`, verify `?token_hash=...&type=...`, or surface expired/invalid callback errors.

---

## 2. Files Changed & Created

- **[electron/main.cjs](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/electron/main.cjs):** Registered `emudesk://` protocol (`setAsDefaultProtocolClient`), added single-instance lock (`requestSingleInstanceLock`), `second-instance`, `open-url`, cold-start `process.argv` parsing, strict `emudesk://auth` validation, `desk:consume-auth-callback` IPC, and `desk:auth-callback` event forwarding (never logging callback URLs or tokens).
- **[electron/preload.cjs](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/electron/preload.cjs):** Exposed `consumePendingAuthCallback()` and `onAuthCallback(callback)`.
- **[package.json](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/package.json):** Added `build.protocols` (`EmuDesk` -> `emudesk` scheme).
- **[src/services/supabaseClient.js](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/src/services/supabaseClient.js):** Explicitly set `flowType: 'pkce'`.
- **[src/services/authService.js](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/src/services/authService.js):** Added `getAuthRedirectUrl()` (`emudesk://auth/callback` in Electron), wired `emailRedirectTo` / `redirectTo` for signup, resend verification, and password reset, and added `parseAuthCallbackUrl` + `handleAuthCallbackUrl` (PKCE `exchangeCodeForSession`, OTP `verifyOtp`, implicit `setSession`, and expired/invalid error mapping).
- **[src/hooks/useAuth.js](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/src/hooks/useAuth.js):** Consumes cold-start deep links on mount and subscribes to `onAuthCallback` while running, routing `type === 'recovery'` into `passwordRecoveryMode`.
- **[website/auth/callback.html](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/website/auth/callback.html):** Lightweight hosted fallback page (zero third-party scripts, clears URL history, validates errors, offers explicit **Open EmuDesk** button forwarding `emudesk://auth/callback`).
- **[tests/supabase-auth.test.mjs](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/tests/supabase-auth.test.mjs):** Added unit tests for `parseAuthCallbackUrl`, `handleAuthCallbackUrl` error/expired handling, and Electron/preload/package protocol checks.

---

## 3. Actual Test Results

| Test | Status | Observed Result |
|---|---|---|
| **Automated Test Suite (`npm.cmd test`)** | **PASS (`105 / 105`)** | `105` passed, `0` failed, `0` skipped (`15.24s`). |
| **Production Build & Packaging (`npm.cmd run pack:dir`)** | **PASS** | `vite build` (`1661` modules, `2.07s`) + `electron-builder --dir` succeeded cleanly. |
| **Packaged `EmuDesk.exe` Cold-Start Deep Link (Expired Link)** | **PASS** | Launching `EmuDesk.exe emudesk://auth/callback#error=access_denied&error_code=otp_expired...` displayed `"This verification or recovery link has expired or was already used. Please request a new one."` in `[role="alert"]`. |
| **Packaged `EmuDesk.exe` Second-Instance Deep Link (Already Running)** | **PASS** | Launching a second `EmuDesk.exe emudesk://auth/callback?type=signup` focused the running window and updated `[role="alert"]` to `"Authentication callback is missing a verification code or token."`. |
| **Live External Email Inbox Confirmation / Recovery Click** | **NOT TESTED** | No external email inbox was accessed in this automated pass; requires manual signup/reset with a real inbox. *(Also note: `website/auth/callback.html` is created locally and has not yet been deployed to `https://emudesk.pages.dev`.)* |
