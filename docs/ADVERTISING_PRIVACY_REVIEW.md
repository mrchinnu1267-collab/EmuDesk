# EmuDesk — Advertising Privacy Review

> **Status:** Technical & architectural privacy review for EmuDesk (`v0.2.30`, Electron 33 + React 18 + Vite 6). Production advertising is **disabled** (`AD_CONFIG.productionProviderReady = false`). No external ad SDK is bundled or active.

---

## 1. Data Collection Boundaries (Zero Sensitive Telemetry)

EmuDesk's monetization and analytics modules (`src/services/monetization/monetization-analytics.js`, `ad-service.js`, `sponsor-service.js`) are designed with strict data minimization:

- **Never collected:**
  - Android screen frames, screenshots, or H.264 video streams
  - Keyboard/mouse game inputs or keymap profiles
  - Passwords, OTPs, or local account credentials
  - Physical Android device serials, IMEIs, or ADB logs
  - Exact IP addresses or cross-app advertising IDs (no Advertising ID API is called)
- **What is recorded locally (only when `analyticsEnabled: true`):**
  - Aggregate integer counters in `localStorage` (`desk.monetizationAnalytics`) keyed by event type (`ad_requested`, `ad_rendered`, `ad_unavailable`, `sponsor_displayed`, `sponsor_clicked`) and sanitized placement/campaign ID.
  - Strict separation between `development` and `production` buckets.
  - Failed ad loads (`ad_unavailable`) are never counted as impressions.

---

## 2. User Consent & Opt-Out Controls

- **Default State:** Both `ADS_ENABLED` and `SPONSORSHIPS_ENABLED` default to `false` in `src/services/monetization/feature-flags.js`.
- **In-App Controls:** Users can toggle **In-App Advertisements**, **Technology Sponsorships**, and **Privacy-Safe Monetization Analytics** independently at any time in **About & Monetization** (`MonetizationSettingsPanel.jsx`), and clear local analytics counters with one click.
- **Core App Independence:** Disabling ads, sponsorships, or analytics never restricts USB debugging, screen mirroring, virtual Android, or game controls.
- **Before Enabling Any Third-Party Ad Provider:**
  - If a future provider uses cookies, device identifiers, IP-based geo/frequency capping, or personalized ad targeting, explicit regional consent (e.g., GDPR/EEA/UK consent banner or India DPDP Act notice/consent) must be implemented and verified before setting `productionProviderReady = true`.

---

## 3. Privacy Disclosure & External Navigation

- **In-App Disclosure:** `MonetizationSettingsPanel.jsx` displays a clear **Privacy & Advertising Disclosure** explaining what is never collected and how external links open.
- **External Link Safety:**
  - `url-validator.js` (`isValidHttpsUrl`) rejects `http:`, `javascript:`, `data:`, and `file:` schemes.
  - `electron/main.cjs` enforces `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `desk:open-external` HTTPS-only validation, `setWindowOpenHandler` denial (opening only validated `https:` URLs in the system browser), and `will-navigate` protection.
- **Public Privacy Policy Requirement:** Before activating any real third-party ad network or remote sponsor tracking, the public privacy policy at `https://emudesk.pages.dev` and in Microsoft Partner Center must be updated to name the ad/sponsorship data practices and opt-out mechanism.
