# EmuDesk 0.2.30 — Final Release Candidate Audit

> **Date:** 2026-12-28  
> **Release Candidate:** `C:\Users\mrchi\Downloads\EmuDesk-Work\release\EmuDesk 0.2.30.appx`  
> **Action Status:** **HOLD (Not Submitted / Not Published)** — Ready for manual Microsoft Partner Center upload when approved.

---

## 1. APPX Freshness & Artifact Integrity

| Item | Verified Result |
|---|---|
| **APPX Timestamp** | `2026-12-28 21:03:06` (newer than latest source edit `SponsorOutreachPanel.jsx` at `2026-12-28 20:38:01`) |
| **APPX Size** | `140,028,735` bytes (~133.54 MB) |
| **APPX SHA-256** | `1CD7C5A208E829B2CD17A0AEDBFFFA067BA4F920A7C8BDD4018156C48B246115` |
| **Automated Tests** | `101 / 101` passed (`npm.cmd test`, `0` failed, `0` skipped) |
| **Production Build** | `vite v6.4.6` built `1612` modules into `dist/` (`2.42s`) |

---

## 2. Version, Publisher Identity & Store Metadata

- **`identityName`:** `ChinnuTechnologies.AndroidStudioDesk` (matches live Store `0.2.27.0`)
- **`publisher`:** `CN=B9A5BC3E-E36B-4E49-8A7B-94F5B1CC862D` (`Chinnu Technologies`)
- **`applicationId` / `displayName` / `productName`:** `EmuDesk`
- **`version`:** `0.2.30`
- **Store Tile Assets (`build/appx/`):** `Square44x44Logo`, `Square150x150Logo`, `Wide310x150Logo`, `StoreLogo` (plus `.scale-200.png` variants), `build/icon.ico`, `build/icon.png` all present.

---

## 3. Bundled SDK & Runtime Resources

Verified inside `release\win-unpacked\resources\tools\`:
- `android-sdk\platform-tools\adb.exe`: **Present (`True`)**
- `scrcpy\scrcpy.exe`: **Present (`True`)**
- `scrcpy\scrcpy-server`: **Present (`True`)**

---

## 4. Windows Startup, Environment Variables & Debug Ports

- **Environment Variable Handling:**
  - `sdk-service.cjs` configures `ANDROID_HOME` and `ANDROID_SDK_ROOT` internally on `childEnv` without altering global Windows `PATH` or Registry.
  - Note on `ELECTRON_RUN_AS_NODE`: Packaged `EmuDesk.exe` launches normally under Windows Explorer, Start Menu, and MSIX Store activation. Only Node/Electron-inherited shells that set `ELECTRON_RUN_AS_NODE=1` must unset it before spawning `EmuDesk.exe`.
- **Debug Ports Check (`electron/main.cjs`):**
  - `Select-String` confirmed **0** occurrences of `remote-debugging-port` or `openDevTools` in `electron/main.cjs` — no development-only debugging ports are enabled in the release package.
- **Application Logs:** Zero startup/runtime error `.log` files in `%APPDATA%\android-studio-desk\`; physical-device (`ZA2235ZZRN`, `moto g86 power 5G`, Android `16`) and packaged `EmuDesk.exe` GUI verification passed with zero crashes.

---

## 5. Electron Security, Privacy & Monetization

- **Electron `BrowserWindow` (`electron/main.cjs`):** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `setWindowOpenHandler` denial (HTTPS-only external fallback), `will-navigate` origin lock, and `desk:open-external` strict `https:` validation.
- **Privacy & Store Links:** `https://emudesk.pages.dev` (`HTTP 200`), `https://emudesk.pages.dev/privacy` (`HTTP 200`), `https://github.com/mrchinnu1267-collab/EmuDesk` (`HTTP 200`), `https://apps.microsoft.com/detail/9ndz7gl76591` (`9NDZ7GL76591`, `IARC 3+`).
- **Monetization Disabled:** `AD_CONFIG.productionProviderReady = false`, `ADS_ENABLED = false`, `SPONSORSHIPS_ENABLED = false`, `SPONSOR_CAMPAIGNS` dev placeholder `enabled: false, approved: false`. All core EmuDesk features remain 100% free.

---

## 6. Final Release Checklist

- [x] `release\EmuDesk 0.2.30.appx` built after latest source edits (`140,028,735` B)
- [x] `101/101` automated tests and `vite build` pass
- [x] Bundled `adb.exe`, `scrcpy.exe`, and `scrcpy-server` verified in `resources\tools`
- [x] Physical Android (`ZA2235ZZRN`) + packaged `EmuDesk.exe` GUI verified
- [x] Zero dev debug ports (`remote-debugging-port` / `openDevTools`) in `electron/main.cjs`
- [x] Electron `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` verified
- [x] Monetization & sponsor campaigns disabled; all core features free
- [ ] **Awaiting User Approval:** Upload `release\EmuDesk 0.2.30.appx` to Microsoft Partner Center (`9NDZ7GL76591`) and submit for certification
