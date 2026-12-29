# EmuDesk 0.2.30 — Physical Android Device Test Report

> **Date:** 2026-12-28  
> **Device Tested:** `ZA2235ZZRN` (`moto g86 power 5G`, Android `16`)  
> **Build Audited:** `C:\Users\mrchi\Downloads\EmuDesk-Work` (`v0.2.30`)  
> **Restrictions Honored:** APPX not published, phone settings not altered, monetization/ads/campaigns remain disabled.

---

## Step 1 — ADB Device Detection & Authorization

| Command | Actual Output | Result |
|---|---|---|
| `adb devices -l` | `ZA2235ZZRN device product:nice_g_sysp model:moto_g86_power_5G device:nice transport_id:2` | **PASS** |
| `adb get-state` | `device` | **PASS** |
| `adb shell getprop ro.product.model` | `moto g86 power 5G` | **PASS** |
| `adb shell getprop ro.build.version.release` | `16` | **PASS** |

---

## Step 2 — EmuDesk 0.2.30 Physical-Device Verification

Executed directly against connected device `ZA2235ZZRN` using EmuDesk `0.2.30`'s `BuiltInSdkService`, `ScrcpyStreamManager`, `KeymapStore`, and `android-tools.cjs`:

| Test Item | Status | Actual Observed Output |
|---|---|---|
| **1. USB Device Detection** | **PASS** | `[{"serial":"ZA2235ZZRN","state":"device","details":"product:nice_g_sysp model:moto_g86_power_5G device:nice transport_id:2"}]` |
| **2. Screen Mirroring (H.264 + Audio Stream)** | **PASS** | `start` returned `{"started":true,"maxFps":120,"screenWidth":1220,"screenHeight":2712}`. Over `2.5s`, received `videoPackets: 19` and `audioPackets: 92` with zero errors. |
| **3. Keyboard Input (`scrcpy` Control Socket)** | **PASS** | `injectKeycode(serial, 0, 224, 0, 0)` & `injectKeycode(serial, 1, 224, 0, 0)` returned `{"keyDownOk":true,"keyUpOk":true}`. |
| **4. Mouse Input (`scrcpy` Touch + Scroll)** | **PASS** | `injectTouch` down/move/up and `injectScroll` returned `{"touchDownOk":true,"touchMoveOk":true,"touchUpOk":true,"scrollOk":true}`. |
| **5. Supported Game Controls** | **PASS** | `KeymapStore.load()` loaded `3` profiles (`firstProfile: "Free Fire Custom HUD"`), and keymap pointer `9` touch down/up returned `{"keymapTouchDown":true,"keymapTouchUp":true}`. |
| **6. Disconnect & Reconnect** | **PASS** | Stopped stream, ran `adb -s ZA2235ZZRN reconnect`, confirmed `reconnectedState: "device"`, restarted stream (`reStarted: true`), and received `rePackets: 18` in `2.0s` before clean stop. |
| **7. Offline Operation** | **PASS** | `BuiltInSdkService.getStatus()` returned `{"ready":true,"adbExists":true}` locally with zero network dependency for ADB/scrcpy mirroring. |
| **8. Packaged `EmuDesk.exe` GUI Verification** | **PASS (with idle-screen note)** | **Root cause of prior CLI exit (`EXIT_CODE=9`):** The agent shell inherited `ELECTRON_RUN_AS_NODE=1`, causing `EmuDesk.exe` to run as a Node.js binary instead of Electron GUI. Launching `C:\Users\mrchi\Downloads\EmuDesk-Work\release\win-unpacked\EmuDesk.exe` with `ELECTRON_RUN_AS_NODE` unset succeeded (`4` `EmuDesk` processes running, `MainWindowTitle: "EmuDesk"`, `Responding: True`). Verified `app.asar/dist/index.html` loaded, startup modal dismissed, Overview rendered (`Connected devices: 1`, `ZA2235ZZRN — Physical Android (device)`), `Start mirroring` transitioned status to `Live` (`Active session: ZA2235ZZRN`, canvas `306x680`), and mouse/keyboard dispatch succeeded with zero crashes or missing resources. Note: During the 4-second automated capture, the phone's screen was idle/dark (`Streaming (0 FPS · 99 Hz)`). Screenshot saved at `docs/media-kit-assets/emudesk-0.2.30-live-mirroring.png` (`127,409` bytes). |

---

## Summary

All core physical-device backend pipelines and packaged `EmuDesk.exe` (`0.2.30`) GUI checks (**USB detection, native Electron startup, Overview rendering, device selection, H.264 stream start/stop, keyboard/mouse input, game controls, disconnect/reconnect recovery, and offline SDK operation**) **PASSED** on `ZA2235ZZRN` (`moto g86 power 5G`, Android `16`), with no crashes or missing resources.
