# EmuDesk — Sponsorship Media Kit & Business Development Guide

> **Status:** Pre-launch sponsorship readiness kit. No active sponsor agreements, user counts, or download numbers are claimed or fabricated in this document.

---

## 1. Product Overview & Key Features

**EmuDesk** (by **Chinnu Technologies**) is a free Windows 10/11 (x64) desktop application and companion web workspace for **Android USB debugging, low-latency screen mirroring, built-in Android emulation, and desktop keyboard/mouse gaming controls**.

### Core Capabilities
- **Zero-Setup Offline Toolchain:** Built-in, checksum-verified Android Platform-Tools (`adb`, `fastboot`), `scrcpy`, and runtime DLLs—no manual Android Studio or `PATH` setup required.
- **High-Refresh Screen Mirroring:** H.264 hardware-accelerated streaming and WebGL rendering up to `144–164 Hz` with automatic portrait/landscape rotation and audio forwarding/boosting.
- **Desktop Game Controls:** Configurable `WASD` joystick, Free Look camera panning, D-pad, MOBA skill casting, and HTML5 gamepad mapping without blocking core touch/USB features.
- **Built-in Virtual Android & Dual-Device Mode:** Supports both physical USB Android devices and isolated managed Android instances independently.
- **Web Workspace (`emudesk.pages.dev/app`):** Zero-install WebUSB ADB workspace in Chrome/Edge.

### Official Distribution & Links
- **Microsoft Store:** https://apps.microsoft.com/detail/9NDZ7GL76591 (`Product ID: 9NDZ7GL76591`, `IARC 3+`)
- **Official Website:** https://emudesk.pages.dev
- **GitHub Repository:** https://github.com/mrchinnu1267-collab/EmuDesk

---

## 2. Target Audience

- **Android Mobile Gamers on Windows PCs:** Players of competitive mobile titles (e.g., battle royale, FPS, MOBA) using USB mirroring or local emulation without requiring high-end RTX GPUs.
- **Android Developers, QA Testers & Power Users:** Users needing fast, offline-ready ADB, Fastboot, app installation/management, and screen capture on Windows.
- **Ideal Sponsor Categories:** PC gaming peripherals, mechanical keyboards/mice, USB-C cables/hubs, developer tools, cloud/testing platforms, VPN/network utilities, and Windows productivity software (all subject to `IARC 3+` content suitability).

---

## 3. Sponsorship Packages (Proposed Structure)

> Pricing should be set in USD/INR based on verified active campaign dates and mutually agreed terms. No revenue or impression guarantees are implied until live campaign reporting is established.

| Package | Placements Included | Priority | Campaign Window | Reporting |
|---|---|---|---|---|
| **Basic** | About & Monetization page (`SponsorCard` with logo, description, expiry date & safe HTTPS link) | Standard (`priority: 1–5`) | 30 days (`startDate` → `endDate`) | End-of-campaign local/export summary |
| **Standard** | Dashboard footer banner (`SponsorBanner` below Activity Log) + About & Monetization page | Elevated (`priority: 6–10`) | 30–60 days | Bi-weekly + end-of-campaign summary |
| **Campaign** | Top-priority Dashboard placement + About & Monetization featured slot + optional website/release-notes mention | Highest (`priority: 11+`) | Custom flight (`startDate` → `endDate`) | Weekly + end-of-campaign performance report |

### Placement Descriptions & UX Guarantees
- **Dashboard Placement (`overview`):** Compact, non-intrusive card rendered **below** the Activity Log (`SponsorBanner.jsx`). Clearly labeled **Sponsored** (`SponsoredDisclosure.jsx`). Never overlays device controls, screen mirroring, or gameplay.
- **About & Monetization Placement (`about`):** Dedicated **Technology Sponsorships** section (`MonetizationSettingsPanel.jsx`) displaying sponsor logo, name, short description, campaign active-until date, **Sponsored** badge, and a **Learn more** button opening a strictly validated `https://` URL in the user's default browser.
- **User Privacy & Opt-Out:** Zero collection of Android screen frames, keystrokes, passwords, or device serials; users can toggle sponsorships in **About & Monetization**.

---

## 4. Sponsor Outreach Email Template

**Subject:** Partnership Opportunity: Sponsor EmuDesk (Windows Android Mirroring & Gaming App)

```text
Hi [Partner Name / Partnerships Team],

I'm reaching out from Chinnu Technologies, creator of EmuDesk — a free Windows 10/11 desktop application for Android USB screen mirroring, ADB/Fastboot debugging, and desktop keyboard/mouse gaming controls, distributed on the Microsoft Store (https://apps.microsoft.com/detail/9NDZ7GL76591) and at https://emudesk.pages.dev.

EmuDesk is kept 100% free for users without paywalls or intrusive popups. Instead, we partner with a small number of relevant technology and gaming brands through clearly labeled, non-intrusive "Sponsored" placements inside the Dashboard and About & Monetization pages.

Why sponsors choose EmuDesk:
- High-intent Windows PC + Android gaming & developer audience
- Clean, clearly labeled "Sponsored" card (no deceptive UI, never interrupts mirroring or gameplay)
- Strict HTTPS external links opening directly in the user's default browser
- Privacy-safe aggregate impression and click reporting per campaign ID

We offer Basic (About page), Standard (Dashboard + About), and Campaign (top-priority flight) sponsorship packages. If you'd like to explore a 30-day pilot campaign, I'd be glad to share available dates and placement details.

Best regards,
[Your Name]
Chinnu Technologies
https://emudesk.pages.dev
```

---

## 5. Sponsor Onboarding Checklist

1. **Confirm Fit & Brand Safety:** Verify the sponsor's product, creative text, and landing page comply with Microsoft Store `IARC 3+` content rules (no adult, gambling, malware, or misleading "system update" copy).
2. **Written Agreement:** Execute a written sponsorship agreement specifying package tier, start/end dates, fee/payment terms, and approved creative assets.
3. **Collect Approved Assets:**
   - Sponsor display name (`name`)
   - Square logo image (`logoUrl`: local bundled asset `./sponsors/<id>.png` or verified `https://` URL)
   - Concise description (`description`, 1–2 sentences)
   - Destination URL (`websiteUrl`, strict `https://` required; UTM parameters allowed)
4. **Configure & Verify:** Map fields into `SPONSOR_CAMPAIGNS` (see Section 7), run `npm.cmd test` and `npm.cmd run build`, and verify appearance in both Day Mode and Night Mode.

---

## 6. Campaign Approval Checklist (Pre-Activation)

- [ ] Written sponsor agreement signed and payment/invoicing terms confirmed.
- [ ] `id` is unique, URL-safe, and matches reporting (`[a-zA-Z0-9_-]+`).
- [ ] `websiteUrl` uses strict `https://` (no `http://`, `javascript:`, `data:`, or redirectors to unverified domains).
- [ ] `logoUrl` is a clean image (no SVG script injection; uses local `./` path or `https://`).
- [ ] Copy is truthful, clearly **Sponsored**, and free of deceptive "Download/Update" system phrasing.
- [ ] `startDate` and `endDate` (`YYYY-MM-DD`) match the contracted flight (`startDate <= endDate`).
- [ ] `approved: true` and `enabled: true` are set **only** after all checks pass.
- [ ] Development placeholders remain `approved: false`, `enabled: false`, `isDevPlaceholder: true`.

---

## 7. Mapping Agreements to `sponsor-config.js`

File: `src/services/monetization/sponsor-config.js`

```js
// Example structure (do not enable until a real agreement is signed):
{
  id: 'partner-slug-2026q1',          // Unique campaign ID used in analytics
  name: 'Partner Brand Name',         // Shown as card title
  logoUrl: './sponsors/partner.png',  // Bundled in public/sponsors/ or https://...
  description: 'One-line approved value proposition for Windows/Android users.',
  websiteUrl: 'https://partner.example.com/?utm_source=emudesk',
  startDate: '2026-02-01',            // Inclusive UTC start date (YYYY-MM-DD)
  endDate: '2026-03-02',              // Inclusive UTC end date (YYYY-MM-DD)
  enabled: true,                      // Runtime switch
  approved: true,                     // Compliance gate
  priority: 10                        // Higher number renders first
}
```

- **Global Flag:** In `src/services/monetization/feature-flags.js`, set `SPONSORSHIPS_ENABLED: true` only when at least one approved campaign is ready.
- **Validation:** `validateSponsorCampaign()` and `getActiveSponsorCampaigns()` in `src/services/monetization/sponsor-service.js` automatically suppress expired, unapproved, disabled, or invalid-URL campaigns.

---

## 8. Sponsor Performance Reporting Template

Data source: `getCampaignPerformanceSummary({ isDev: false })` in `src/services/monetization/monetization-analytics.js` (note: local aggregate counters only; separate from any server-side UTM/landing-page analytics the sponsor tracks on their own `https://` destination).

```markdown
# EmuDesk Sponsor Campaign Report
- **Sponsor:** [Partner Name]
- **Campaign ID:** [campaignId]
- **Package Tier:** [Basic / Standard / Campaign]
- **Flight Dates:** [YYYY-MM-DD] to [YYYY-MM-DD]
- **Environment:** Production (`isDev: false`)

## Measured Metrics (Verified Local Aggregate Counters)
- **Sponsor Card Impressions (`sponsor_displayed`):** [count]
- **Sponsor Link Clicks (`sponsor_clicked`):** [count]
- **Click-Through Rate (`ctrPercent`):** [clicks / impressions * 100]%

## Notes
- Development/testing events are excluded (`development` bucket isolated from `production`).
- EmuDesk does not collect personal user identifiers, screen contents, or input data.
```
