# EmuDesk — Ad Provider Evaluation & Commercial Readiness

> **Current Production State:** `AD_CONFIG.productionProviderReady = false` (`DisabledProductionAdProvider`). No real ad network is active, and no fake impressions or revenue are generated.

---

## 1. Provider Abstraction

EmuDesk separates ad rendering from provider implementation via `src/services/monetization/ad-provider.js`:
- `DisabledProductionAdProvider`: Active in production builds (`!isDev`); always returns `unavailable` without network calls.
- `DevelopmentPlaceholderAdProvider`: Active only in Vite development mode (`isDev`) when ads are toggled on for layout verification.

---

## 2. Provider Evaluation Summary

| Candidate / Category | Electron 33 + `file://` Compatibility | Microsoft Store (`IARC 3+` / MSIX) Suitability | Commercial / Approval Status |
|---|---|---|---|
| **Browser Web Ad Networks (e.g., Google AdSense)** | **Not compatible** — requires public web domain, rejects `file://` Electron shells. | Not suitable for desktop Electron shell. | Unsuitable |
| **Adviverse Desktop SDK** (`adviverse.com/guides/desktop-sdk`) | **Requires verification** — built for desktop apps, but exact Electron 33 `sandbox: true` + `contextIsolation: true` integration, CSP impact, and MSIX compatibility are not yet verified in-app. | Requires review of ad creative controls (`IARC 3+`), privacy disclosure, and Store policy compliance. | **Not approved yet** — requires publisher application, commercial terms review, India payout/tax verification (e.g., wire/USD/INR settlement, threshold, GST/W-8BEN), and legal review before integration. |
| **Direct Technology Sponsorships** (`sponsor-service.js`) | **Fully compatible** — static local/HTTPS JSON config, zero third-party SDK scripts, offline-safe fallback. | **Suitable** when `approved: true`, `IARC 3+` compliant, and clearly labeled `Sponsored`. | **Technically ready** — awaiting signed sponsor agreements. |

---

## 3. Exact Blockers Before Earning Revenue

1. **In-App Advertising:**
   - Obtain documented publisher approval and commercial agreement from a verified Electron/Windows-compatible ad provider.
   - Verify India publisher eligibility, payout currency/thresholds, and tax documentation requirements.
   - Update `docs/ADVERTISING_PRIVACY_REVIEW.md`, the public privacy policy, and Microsoft Partner Center declarations, then implement and test the concrete provider adapter before setting `productionProviderReady = true`.
2. **Direct Technology Sponsorships:**
   - Execute a signed sponsorship agreement using `docs/SPONSORSHIP_MEDIA_KIT.md`.
   - Add the approved campaign entry to `SPONSOR_CAMPAIGNS` in `src/services/monetization/sponsor-config.js` with `approved: true` and `enabled: true`.
