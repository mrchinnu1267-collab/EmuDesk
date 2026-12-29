# EmuDesk — Authentication Architecture

> **Single Source of Truth:** Supabase Auth (`auth.uid()`).

---

## 1. Frontend & Service Layer

- `src/services/supabaseClient.js`: Centralized `createClient(SUPABASE_URL, SUPABASE_ANON_KEY)` with `persistSession: true`, `autoRefreshToken: true`, `detectSessionInUrl: true`, and `storageKey: 'emudesk.supabase.auth'`.
- `src/services/authService.js`: `registerWithEmail`, `loginWithEmail`, `resendVerificationEmail`, `requestPasswordReset`, `updatePassword`, `logout`, `getCurrentSession`, `subscribeAuthState`, and `normalizeAuthError`.
- `src/services/profileService.js`: `getMyProfile`, `updateMyProfile` (strictly `display_name` and `avatar_url`).
- `src/services/subscriptionService.js`: `getMySubscription`, `getMyEntitlement` (calls `public.get_my_entitlement()` RPC).
- `src/services/usageService.js`: `getTodayUsage`, `getRecentUsage` (read-only client access to `daily_usage`).
- `src/hooks/useAuth.js`: Single centralized auth state hook managing `authLoaded` (blocks authenticated UI until session restoration completes), `session`, `user`, `profile`, `entitlement`, `pendingVerificationEmail`, and `passwordRecoveryMode`.
- `src/components/LoginPage.jsx`: Supports Sign in, Create account (8+ char password requirement, visibility toggle), Email verification notice + Resend verification, Forgot password, Password reset (`PASSWORD_RECOVERY`), and legacy local account migration hint.

---

## 2. Existing Local Account Migration (`users.json`)

- Legacy `users.json` (`electron/userStore.cjs`) is **preserved untouched** on disk during this migration.
- Local `scrypt` password hashes and OTPs are **never** migrated to Supabase.
- Existing local users are prompted in `LoginPage.jsx` to register a verified Supabase Auth account.
- After verified Supabase login, non-sensitive UI preferences (`hudOpacity`, `hudScale`, `audioMuted`, `audioBoost`, `activeProfileId`) can be recovered locally if a matching legacy entry exists, without trusting email alone for identity or entitlement.

---

## 3. Account Switching & Future Subscription Readiness

- Signing out (`logout()`) clears `session`, `profile`, and resets `entitlement` to `DEFAULT_FREE_ENTITLEMENT`.
- Switching from User A to User B clears User A's cached profile/entitlement immediately (`lastUserIdRef` guard) and loads User B's server-verified entitlement via `get_my_entitlement()`.
