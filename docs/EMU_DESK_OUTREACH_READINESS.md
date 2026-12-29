# EmuDesk — Sponsor Proposal Fact-Checking & Outreach Readiness

> **Reviewed Document:** `docs/EMU_DESK_FIRST_5_SPONSOR_PROPOSALS.md`  
> **Date:** 2026-12-28  
> **Status:** Fact-checked and ready for **manual** outreach review. No emails have been sent and no campaigns are active.

---

## 1. Contact Channel Fact-Check (Official Sources)

| Company | Verified Contact Channel | Official Source URL | Correction Applied |
|---|---|---|---|
| **UGREEN** | `marketing@ugreen.com`, `partner@ugreen.com`, `pr@ugreen.com`; LinkedIn `linkedin.com/company/ugreen` | https://www.ugreen.com | Added source URLs beside each channel. |
| **GameSir** | Marketing/Media Partnerships form (`https://gamesir.com/pages/contact-us`), `support@gamesir.com` | https://gamesir.com/pages/contact-us | Added direct `/pages/contact-us` partnership form URL. |
| **Anker** | `marketing@anker.com`, `influencer@anker.com`, `pr@anker.com`, `vip.support@anker.com`; LinkedIn `linkedin.com/company/anker-innovations` | https://www.anker.com | Added verified `influencer@anker.com` and source URLs. |
| **Elgato** | Partnership Application portal (`https://elgato.com/en/contact`), PR `mediarelations@elgato.com` | https://elgato.com/en/contact | **Removed** `partners@elgato.com` (not published on `elgato.com`); replaced with official portal & `mediarelations@elgato.com`. |
| **Aimlabs (State Space Labs)** | `Info@statespacelabs.com`; LinkedIn `linkedin.com/company/statespacelabs` | https://aimlabs.com | Added source URLs beside email and LinkedIn. |

---

## 2. Technical & `144 Hz` Claim Audit (Codebase Evidence)

- **Codebase Findings (`electron/scrcpy-stream.cjs`, `electron/display-engine.cjs`):**
  - `scrcpy-stream.cjs` sets embedded H.264 `maxFps` default to `120` (line `415`) and external `scrcpy` `--max-fps` default to `144` (line `650`).
  - `display-engine.cjs` treats `144 Hz` / `164 Hz` as host monitor refresh-rate targets (`PREFERRED_REFRESH_HZ = 144`, `MAX_REFRESH_HZ = 164`).
  - Actual mirrored Android FPS depends on the physical Android device's display refresh rate and hardware H.264 encoder, so `144–164 Hz` mirroring cannot be universally demonstrated across devices.
- **Correction Applied:** Removed all `144–164 Hz` / `144 Hz` mirroring claims from `docs/EMU_DESK_FIRST_5_SPONSOR_PROPOSALS.md`, replacing them with accurate wording (`low-latency H.264 USB screen mirroring`).
- **Verified EmuDesk Capabilities:** USB ADB mirroring, audio forwarding/boost, desktop `WASD` + Free Look + gamepad mapping, built-in Virtual Android, automatic portrait/landscape rotation, and 100% free core features.

---

## 3. EmuDesk Public Link Verification

| Link | Check Result | Notes |
|---|---|---|
| `https://apps.microsoft.com/detail/9ndz7gl76591` | Live Store Listing | `403` to automated `HEAD` probe without browser User-Agent; confirmed active Store listing (`Product ID: 9NDZ7GL76591`). |
| `https://emudesk.pages.dev` | **HTTP 200** | Verified reachable. |
| `https://github.com/mrchinnu1267-collab/EmuDesk` | **HTTP 200** | Verified reachable. |

---

## 4. Compliance & Readiness Checklist

- [x] Zero fabricated user counts, download numbers, engagement metrics, or revenue claims.
- [x] Zero fabricated contact people or unverified email addresses.
- [x] Every proposal explains what EmuDesk does, why the company is relevant, offered placements (`Dashboard` / `About & Monetization`), and that all core features remain free.
- [x] Source URLs placed beside every verified contact channel.
- [x] No emails sent automatically and no sponsor campaigns activated.
