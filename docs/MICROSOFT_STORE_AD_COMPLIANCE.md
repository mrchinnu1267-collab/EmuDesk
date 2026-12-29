# EmuDesk — Microsoft Store Ad & Sponsorship Compliance

> **Listing:** `EmuDesk` (`Product ID: 9NDZ7GL76591`, Publisher: `Chinnu Technologies`, Rating: `IARC 3+`, Package: Windows Desktop `MSIX / .appx`).

---

## 1. Microsoft Store Policy Alignment

| Requirement | Current EmuDesk Implementation | Status |
|---|---|---|
| **Clear Ad / Sponsor Labeling** | `AdDisclosure.jsx` labels ads `Advertisement`; `SponsoredDisclosure.jsx` labels partner cards `Sponsored`. | Implemented |
| **No Deceptive UI / Fake System Alerts** | Ads/sponsors render in dashed, clearly separated footer/About panels (`AdContainer`, `SponsorBanner`, `MonetizationSettingsPanel`). Never styled as OS/driver/update prompts. | Implemented |
| **Non-Intrusive Placement** | Suppressed automatically during active screen mirroring (`isMirroring`) and gameplay (`isGameplay`). Never overlays game controls or device actions. | Implemented |
| **Age Rating (`IARC 3+`) Suitability** | All sponsor campaigns require manual `approved: true` review (`sponsor-config.js` + `SPONSORSHIP_MEDIA_KIT.md` checklist) for `IARC 3+` appropriateness. | Implemented (Process + Gate) |
| **No Unverified Remote Code Execution** | `BrowserWindow` runs with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `will-navigate` lock, and `setWindowOpenHandler` deny. Sponsor cards are static JSON/config data only—no sponsor scripts. | Implemented |
| **Store Listing Privacy & Ad Declaration** | If third-party ad SDKs are activated later, Partner Center **Properties -> Advertising / Privacy Policy** declarations must be updated before submission. | Pending future provider |

---

## 2. Store-Specific Technical Constraints for Electron + MSIX

1. **No Browser-Only Ad Tags:** Standard web ad scripts (e.g., Google AdSense) require an approved public `http(s)://` domain and fail or violate policy inside `file://` Electron `BrowserWindow` shells.
2. **Offline / Unpacked Resilience:** Microsoft Store certification tests apps offline and under restricted network conditions. `ad-service.js` and `sponsor-service.js` fail closed (`unavailable` / `local-fallback`) without throwing or blocking startup.
3. **Free Core Experience:** All EmuDesk features remain 100% free with zero paywalls, forced ad watches, or locked controls.
