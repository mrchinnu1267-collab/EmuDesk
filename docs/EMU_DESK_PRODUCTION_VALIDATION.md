# EmuDesk — Microsoft Store Production Validation Report

> **Date:** 2026-12-28  
> **Store Package Audited:** `ChinnuTechnologies.AndroidStudioDesk_0.2.27.0_x64__d5y66bafbqd2j` (`SignatureKind: Store`)  
> **Development Build Audited:** `C:\Users\mrchi\Downloads\EmuDesk-Work` (`android-studio-desk@0.2.30`)  
> **Live Changes Made:** **None** (no Store updates published, no Store settings changed, no ads or campaigns activated).

---

## 1. Version Comparison (Published Store vs. Development)

| Environment | Version | Source / Location |
|---|---|---|
| **Published Microsoft Store (Installed)** | **`0.2.27.0`** | `C:\Program Files\WindowsApps\ChinnuTechnologies.AndroidStudioDesk_0.2.27.0_x64__d5y66bafbqd2j` |
| **GitHub Latest Release** | **`v0.2.30`** | `https://github.com/mrchinnu1267-collab/EmuDesk/releases/latest` |
| **Local Development Workspace** | **`0.2.30`** | `C:\Users\mrchi\Downloads\EmuDesk-Work\package.json` |

### Key Differences Between `0.2.27.0` (Store) and `0.2.30` (Development)
1. **UI & Branding Updates (`0.2.28`–`0.2.30`):** Development includes the Day/Light Mode and Night/Purple Dark Mode toggle, the startup mobile-connection instruction modal, and the updated EmuDesk application icon.
2. **Monetization & Sponsorship Readiness (`0.2.30`):** Development includes the disabled-by-default ad provider abstraction (`ad-provider.js`, `ad-config.js`), `Technology Sponsorships` (`sponsor-service.js`), `SponsorOutreachPanel.jsx` (directory, CSV import/export, manual draft copy), and compliance documentation (`docs/`). None of these are active in production (`0.2.27.0` has no ad/sponsor UI at all).
3. **Security Hardening (`0.2.30`):** Development adds `setWindowOpenHandler` denial and `will-navigate` protection in `electron/main.cjs` alongside `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`.

---

## 2. Feature, Startup, Offline & Device Verification

| Check | Status | Observed Evidence |
|---|---|---|
| **Store App Startup & Crash Check** | **PASS** | Launched `shell:AppsFolder\ChinnuTechnologies.AndroidStudioDesk_d5y66bafbqd2j!EmuDesk`; `3` `EmuDesk` processes remained running cleanly after `5` seconds with no crash, then stopped cleanly. |
| **Offline SDK & Tools** | **PASS** | Verified `%APPDATA%\android-studio-desk\built-in-sdk\android-sdk\platform-tools\adb.exe` (`True`) and `emulator\emulator.exe` (`True`) present locally. `101/101` dev tests verify offline SDK repair and offline monetization fallback. |
| **Screen Mirroring & Keyboard/Mouse (Physical Phone)** | **NOT TESTED (Hardware Unavailable)** | `adb.exe devices -l` returned `List of devices attached` (empty — no physical USB Android phone connected during this pass). Automated parser/input/keymap tests pass (`101/101`) in dev. |
| **Monetization Disabled** | **PASS** | Store `0.2.27.0` has no active ads or sponsors. Dev `0.2.30` enforces `AD_CONFIG.productionProviderReady = false`, `ADS_ENABLED = false`, `SPONSORSHIPS_ENABLED = false`, and `SPONSOR_CAMPAIGNS` placeholder `enabled: false, approved: false`. |
| **Privacy Policy & Website Links** | **PASS** | `https://emudesk.pages.dev` (`HTTP 200`), `https://emudesk.pages.dev/privacy` (`HTTP 200`), `https://emudesk.pages.dev/privacy.html` (`HTTP 200`), and `https://github.com/mrchinnu1267-collab/EmuDesk` (`HTTP 200`). |
| **Microsoft Store Listing Accuracy** | **PASS (with version lag noted)** | Store listing `9NDZ7GL76591` (`Chinnu Technologies`, `IARC 3+`, free app) accurately reflects the free core software. Store package (`0.2.27.0`) is behind GitHub/dev (`0.2.30`), which is expected since no new Store submission has been published yet. |

---

## 3. Summary

- The live Microsoft Store build (`0.2.27.0`) launches reliably without crashing, has local offline SDK tools present, and contains zero active ads or sponsorships.
- The `0.2.30` development build preserves all core free features, keeps ads and sponsor campaigns disabled, passes `101/101` automated tests and `vite build`, and is ready for future Store submission only when explicitly approved.
