# EmuDesk — Revenue Generation Roadmap

> **Publisher:** Chinnu Technologies  
> **Product:** EmuDesk (`v0.2.30`, Electron 33 + React 18 + Vite 6, Microsoft Store `9NDZ7GL76591`, `IARC 3+`)  
> **Core Free Guarantee:** EmuDesk remains **100% free** on the Microsoft Store and `emudesk.pages.dev`. No subscriptions, paywalls, or locked features will ever be introduced.  
> **Current Financial State:** **₹0.00 / \$0.00** active or received revenue. All campaigns and production ads remain disabled (`AD_CONFIG.productionProviderReady = false`). No earnings, contacts, or agreements are fabricated in this document.

---

## 1. Audit of Existing Monetization & Readiness Assets

| Area | Verified Current State | Source |
|---|---|---|
| **Ad Architecture** | Provider abstraction (`ad-provider.js`), mirroring/gameplay suppression (`ad-service.js`), HTTPS-only `AdBanner`, `productionProviderReady: false`, `ADS_ENABLED: false`. | `src/services/monetization/ad-*.js` |
| **Sponsorship Engine** | Approval gate (`approved: true`), date-window auto-expiry, strict `https://` & logo validation, `Sponsored` disclosure, local CTR analytics & CSV export. | `src/services/monetization/sponsor-service.js` |
| **Outreach & CSV Import** | `SponsorOutreachPanel.jsx` with manual directory, status tracking, manual `Draft` copy, CSV import/export, and duplicate detection (`101/101` tests passing). | `src/components/monetization/SponsorOutreachPanel.jsx` |
| **Prospects & Proposals** | `30` researched companies (`EMU_DESK_SPONSOR_PROSPECTS.md` / `.csv`), `5` fact-checked proposals (`EMU_DESK_FIRST_5_SPONSOR_PROPOSALS.md`, `EMU_DESK_OUTREACH_READINESS.md`). | `docs/` |
| **Media Kit** | `EMU_DESK_SPONSOR_MEDIA_KIT.md` and `3`-page `EMU_DESK_SPONSOR_MEDIA_KIT.pdf` using real Light Mode screenshots & original logo. | `docs/` |
| **Security & Store Compliance** | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `will-navigate` & `setWindowOpenHandler` locks, `ADVERTISING_PRIVACY_REVIEW.md`, `MICROSOFT_STORE_AD_COMPLIANCE.md`. | `electron/main.cjs`, `docs/` |

---

## 2. Three-Pillar Revenue Roadmap (100% Free Core App)

### Pillar A — Direct Technology Sponsorships (Fastest Path to First Revenue)
- **Why First:** Zero third-party SDK risk, full `IARC 3+` control, works offline with static assets, and all technical infrastructure (`SponsorBanner`, `SponsorCard`, `SponsorOutreachPanel`) is already built and verified.
- **Remaining Requirements Before Earning:**
  1. Manually send the `5` fact-checked proposals (`UGREEN`, `GameSir`, `Anker`, `Elgato`, `Aimlabs`) and follow Wave 1–3 in `EMU_DESK_SPONSOR_PROSPECTS.md`.
  2. Execute a signed written agreement defining placement tier (`About-Page`, `Dashboard`, or `Featured`), flight dates (`startDate` → `endDate`), fee, and invoicing terms.
  3. Verify `IARC 3+` creative compliance, set `approved: true` and `enabled: true` in `src/services/monetization/sponsor-config.js` (or Sponsor Outreach Manager), and enable `SPONSORSHIPS_ENABLED` for that release.
  4. Issue invoice and reconcile payment against bank/payment-gateway settlement before marking **Paid**.

### Pillar B — Affiliate Partnerships (Zero-Upfront Partner Program Revenue)
- **Relevant Programs Identified in Prospect Research:** `Razer` (Impact), `OtterBox` (CJ Affiliate), `SteelSeries`, `Redragon`, `GameSir`, `Keychron`, `ExitLag` affiliate/partner portals.
- **Technical, Legal & Store Integration Requirements:**
  1. **Disclosure:** Every affiliate placement must display a clear **`Sponsored · Affiliate Link`** label (complying with FTC/ASCI guidelines and Microsoft Store anti-deception policies).
  2. **Link Security:** Store only approved, strict `https://` affiliate URLs in `sponsor-config.js` (opened via `openSafeExternalUrl` -> `desk:open-external`). Never inject third-party tracking pixels or remote scripts into Electron.
  3. **Attribution Accuracy:** Local EmuDesk analytics can count outbound clicks (`sponsor_clicked`), **but actual commissions must be read exclusively from the affiliate network's official dashboard** (clicks ≠ payable commissions).
  4. **Payout & Tax Readiness (India Publisher):** Complete each network's payout setup (bank/wire/PayPal/Payoneer, minimum payout threshold, and W-8BEN / PAN tax forms).

### Pillar C — Legitimate In-App Advertising (Longer-Term Passive Scale)
- **Current Blocker:** Browser-only networks (e.g., Google AdSense) do not support `file://` Electron desktop shells. `Adviverse Desktop SDK` (`adviverse.com/guides/desktop-sdk`) requires commercial and technical verification.
- **Remaining Requirements Before Enabling `productionProviderReady = true`:**
  1. **Provider Eligibility & Commercial Approval:** Apply as a Windows desktop publisher, confirm India publisher eligibility, payout currency/thresholds, and tax compliance.
  2. **Technical & Security Verification:** Verify Electron 33 compatibility under `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and MSIX packaging without weakening CSP or Electron security.
  3. **Privacy & Consent:** Update `docs/ADVERTISING_PRIVACY_REVIEW.md` and the public privacy policy on `https://emudesk.pages.dev` to name the ad provider, data collected, and opt-out/consent flow (GDPR/DPDP where applicable).
  4. **Microsoft Partner Center Update:** Update EmuDesk's Store listing (`9NDZ7GL76591`) advertising/privacy declarations before publishing a build with active ads.

---

## 3. Revenue Dashboard (Estimated vs. Actual Received)

> **Rule:** **Estimated Revenue** (pipeline proposals or unconfirmed network estimates) must never be reported as **Actual Received Revenue** (settled bank/payout receipts).

### Current Revenue Summary (As of 2026-12-28)

| Revenue Stream | Active Agreements / Accounts | Estimated Pipeline / Pending | Actual Received Revenue | Payment Status |
|---|---|---|---|---|
| **Direct Sponsorships** | `0` signed | \$0.00 / ₹0.00 *(5 outreach drafts ready)* | **\$0.00 / ₹0.00** | Not Active |
| **Affiliate Commissions** | `0` active | \$0.00 / ₹0.00 *(pending program approvals)* | **\$0.00 / ₹0.00** | Not Active |
| **In-App Advertising** | `0` approved providers | \$0.00 / ₹0.00 *(`productionProviderReady: false`)* | **\$0.00 / ₹0.00** | Disabled |
| **Total Monthly Revenue** | — | **\$0.00 / ₹0.00** | **\$0.00 / ₹0.00** | **Pre-Revenue** |

### Monthly Revenue Ledger Template (Use Once Agreements/Accounts Are Live)

| Month | Sponsorship (Est. / Actual) | Affiliate (Est. / Actual) | Advertising (Est. / Actual) | Total Actual Received | Payment Status & Reference |
|---|---|---|---|---|---|
| `YYYY-MM` | Est: \$0.00 / Actual: \$0.00 | Est: \$0.00 / Actual: \$0.00 | Est: \$0.00 / Actual: \$0.00 | **\$0.00** | `Pending` / `Invoiced` / `Paid (Ref #)` |

---

## 4. Recommended Execution Sequence (No Auto-Send / No Premature Activation)

1. **Phase 1 (Weeks 1–2):** Manually send the `5` Wave-1 proposals from `EMU_DESK_FIRST_5_SPONSOR_PROPOSALS.md` with `EMU_DESK_SPONSOR_MEDIA_KIT.pdf` attached; log statuses in EmuDesk's **Sponsor Outreach & Campaign Manager**.
2. **Phase 2 (Weeks 2–4):** Apply to `2–3` verified affiliate programs (`UGREEN`/`GameSir`/`ExitLag`/`Razer`) and configure payout/tax details; add `Sponsored · Affiliate Link` disclosure only after approval.
3. **Phase 3 (Month 2+):** Complete `Adviverse` (or another Electron-compatible provider) commercial/privacy/MSIX verification, update Partner Center declarations, and run an opt-in test before enabling production ads.
