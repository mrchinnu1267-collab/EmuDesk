# EmuDesk v0.2.30 — Microsoft Store Release Readiness

> **Target Version:** `0.2.30` (upgrading from published Store version `0.2.27.0`)  
> **Date:** 2026-12-28  
> **Submission Status:** **NOT SUBMITTED** — Prepared locally for manual Partner Center review and submission only.

---

## 1. Changes Since `0.2.27.0`

- **UI & Branding (`0.2.28`–`0.2.30`):**
  - Added Day/Light Mode (default) and Night/Purple Dark Mode theme toggle.
  - Added startup mobile-connection instruction modal (with `OK` dismissal).
  - Updated EmuDesk application icon and Store tile assets (`build/appx/*.png`, `build/icon.png`, `build/icon.ico`).
- **Monetization, Sponsorship & Outreach Readiness (`0.2.30`):**
  - Added disabled-by-default ad provider abstraction (`ad-provider.js`, `ad-config.js`, `feature-flags.js` — `productionProviderReady: false`, `ADS_ENABLED: false`).
  - Added `Technology Sponsorships` (`sponsor-service.js`, `sponsor-config.js`) with approval gating, expiry checking, strict `https://` validation, and `Sponsored` disclosure.
  - Added **About & Monetization** panel (`MonetizationSettingsPanel.jsx`) and **Sponsor Outreach & Campaign Manager** (`SponsorOutreachPanel.jsx`, `sponsor-outreach-service.js`) with CSV import/export, duplicate detection, and manual draft copy.
  - Added privacy, compliance, outreach, media kit, and roadmap documentation in `docs/`.
- **Security Hardening (`0.2.30`):**
  - Added `setWindowOpenHandler` denial and `will-navigate` lock in `electron/main.cjs`, alongside `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`.

---

## 2. Package & Publisher Identity Verification

Verified in `package.json` (`build.appx`) against the installed Microsoft Store package (`ChinnuTechnologies.AndroidStudioDesk_0.2.27.0_x64__d5y66bafbqd2j`):

| Field | `package.json` Value | Matches Store (`0.2.27.0`) |
|---|---|---|
| `appx.identityName` | `ChinnuTechnologies.AndroidStudioDesk` | **Yes** |
| `appx.publisher` | `CN=B9A5BC3E-E36B-4E49-8A7B-94F5B1CC862D` | **Yes** (preserved unchanged) |
| `appx.publisherDisplayName` | `Chinnu Technologies` | **Yes** |
| `appx.applicationId` | `EmuDesk` | **Yes** |
| `appx.displayName` / `productName` | `EmuDesk` | **Yes** |
| `version` | `0.2.30` | Clean upgrade over `0.2.27.0` |

---

## 3. Branding, Store Tile Assets & Packaging Verification

All required Store tile assets exist in `C:\Users\mrchi\Downloads\EmuDesk-Work\build\appx\`:
- `Square44x44Logo.png` (`3,160` B) & `Square44x44Logo.scale-200.png` (`10,011` B)
- `Square150x150Logo.png` (`26,472` B) & `Square150x150Logo.scale-200.png` (`103,723` B)
- `Wide310x150Logo.png` (`21,018` B) & `Wide310x150Logo.scale-200.png` (`80,130` B)
- `StoreLogo.png` (`3,903` B) & `StoreLogo.scale-200.png` (`12,571` B)
- App icons: `build\icon.ico` (`109,604` B) & `build\icon.png` (`299,466` B)

---

## 4. Security, Permissions & Monetization Verification

- **Electron Window Security (`electron/main.cjs`):** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `setWindowOpenHandler` (denies popups, opens only validated `https:` URLs in system browser), `will-navigate` locked to app origin/`file:`, `desk:open-external` HTTPS-only.
- **Monetization Disabled:** `AD_CONFIG.productionProviderReady = false`, `DEFAULT_MONETIZATION_FLAGS.ADS_ENABLED = false`, `DEFAULT_MONETIZATION_FLAGS.SPONSORSHIPS_ENABLED = false`, and `SPONSOR_CAMPAIGNS` placeholder has `enabled: false`, `approved: false`.
- **Privacy & Store Links:** `https://emudesk.pages.dev` (`HTTP 200`), `https://emudesk.pages.dev/privacy` (`HTTP 200`), `https://apps.microsoft.com/detail/9ndz7gl76591` (`Product ID: 9NDZ7GL76591`), `https://github.com/mrchinnu1267-collab/EmuDesk` (`HTTP 200`).

---

## 5. Tests, Production Build & MSIX / `.appx` Artifact

- **`npm.cmd test` (`node --test`):** **PASS** (`101` passed, `0` failed, `0` skipped, `0` cancelled in `18.57s`).
- **`npm.cmd run dist:appx` (`vite build` + `electron-builder --win appx`):** **PASS** (`1612` modules built in `2.42s`; Store-unsigned `.appx` generated for Partner Center signing).
- **Generated Artifact:** `C:\Users\mrchi\Downloads\EmuDesk-Work\release\EmuDesk 0.2.30.appx`
  - **Size:** `140,028,735` bytes (~133.54 MB)
  - **SHA-256:** `1CD7C5A208E829B2CD17A0AEDBFFFA067BA4F920A7C8BDD4018156C48B246115`

---

## 6. Microsoft Store Release Notes (`v0.2.30` Draft)

```text
EmuDesk v0.2.30
- Added Day (Light) and Night (Dark) theme modes with a top-bar switcher.
- Added a startup Quick Connect guide explaining how to enable USB debugging and connect your Android device.
- Updated the EmuDesk application icon and Windows tile assets.
- Added an About & Monetization section with privacy controls and a local Sponsor Outreach & Campaign Manager (all core EmuDesk features remain 100% free; in-app ads remain disabled).
- Hardened Electron window navigation and external HTTPS link handling.
```

---

## 7. Pre-Submission Checklist (Manual Partner Center Gate)

- [x] `npm.cmd test` passes `101/101`
- [x] `npm.cmd run dist:appx` succeeds (`release\EmuDesk 0.2.30.appx`)
- [x] Identity, publisher CN, and `EmuDesk` display name preserved
- [x] All Store tile logos present in `build\appx\`
- [x] Production ads & sponsor campaigns remain disabled
- [ ] **Manual Step (User Approval Required):** Physical Android USB mirroring smoke test when device is connected
- [ ] **Manual Step (User Approval Required):** Upload `release\EmuDesk 0.2.30.appx` to Microsoft Partner Center (`9NDZ7GL76591`) and submit for certification
