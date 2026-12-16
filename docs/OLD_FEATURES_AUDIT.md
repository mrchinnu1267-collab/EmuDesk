# EmuDesk Old Features Audit & Parity Setup (`v0.2.5` -> `EmuDesk-Work v0.2.24`)

## Scope
Baseline comparison between **EmuDesk v0.2.5** (commit `364e404`) and **EmuDesk-Work** (`C:\Users\mrchi\Downloads\EmuDesk-Work`, `v0.2.24`), verifying that all original physical-device mirroring, audio, controls, and device management features remain intact alongside the newer offline SDK, Built-in Emulator, Game Center, and Virtual Android modules.

## 1. Core Feature Parity Matrix

| Feature Area | v0.2.5 Baseline | EmuDesk-Work (`v0.2.24`) | Status |
|---|---|---|---|
| **Embedded H.264 Screen Mirroring** | `src/components/StreamCanvas.jsx` (WebCodecs `VideoDecoder` + `rAF` 2D canvas), `electron/scrcpy-stream.cjs` | Same `v0.2.5` `StreamCanvas.jsx` + `scrcpy-stream.cjs` pipeline; H.264 Stream set as default and PNG mirroring fallback permanently removed; added `detectScrcpyServerVersion` (`3.1`) and safe-integer `EncodedVideoChunk` timestamp normalization | **Active & Fixed** |
| **External scrcpy Window** | `desk:start-scrcpy` / `desk:stop-scrcpy` | Preserved in `electron/main.cjs` + `electron/scrcpy-stream.cjs` (`buildScrcpyLaunchArgs`) | **Preserved** |
| **Audio Forwarding & Volume Boost** | `src/audio/StreamAudioEngine.js` (123 lines), `ScrcpyAudioParser` | Preserved and extended (`134` lines) with `convertInt16PcmToFloat32Stereo` | **Preserved** |
| **Physical Touch, Keyboard & Text Input** | `buildTouchMessage`, `buildKeycodeMessage`, `buildTextMessage`, `buildScrollMessage`, `buildBackOrScreenOnMessage` | Identical binary scrcpy control protocol in `electron/scrcpy-stream.cjs` | **Preserved** |
| **Game Controls & Keymap Runtime** | `src/keymap/runtime.js` (828 lines), `src/keymap/presets.js` (129 lines), `src/keymap/androidKeycodes.js`, `src/components/MirrorKeymapOverlay.jsx` (324 lines), `src/components/GameControlsPanel.jsx` (693 lines), `electron/keymap-engine.cjs` (613 lines) | `androidKeycodes.js` identical; `runtime.js` (`1059` lines), `presets.js` (`208` lines), `MirrorKeymapOverlay.jsx` (`393` lines), `GameControlsPanel.jsx` (`1061` lines), and `keymap-engine.cjs` (`686` lines) preserve all v0.2.5 controls (Joystick, Tap, Repeat Tap, Free Look, Aim, Swipe, Fire drag) and add D-Pad, MOBA Skill, Gamepad, and per-game profile matching | **Preserved & Extended** |
| **Performance Telemetry** | `electron/performance.cjs` (115 lines), `src/components/PerformancePanel.jsx` | Preserved and extended (`220` lines) with host CPU/RAM and Android meminfo/loadavg/refresh/battery/OpenGL telemetry | **Preserved & Extended** |
| **User Store & Login** | `electron/userStore.cjs`, `src/components/LoginPage.jsx` | `electron/userStore.cjs` identical to v0.2.5; `LoginPage.jsx` preserved | **Preserved** |
| **ADB Device Discovery, APK Install & Legacy AVDs** | `electron/android-tools.cjs`, `electron/main.cjs` | Preserved with offline built-in SDK resolution (`electron/sdk-service.cjs` + `_syncDirSafely` so running `adb.exe` never triggers `EPERM` repair loops) | **Preserved & Hardened** |

## 2. Recent Fixes Applied on Top of v0.2.5
1. **Removed PNG Mirroring Fallback ([`src/main.jsx`](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/src/main.jsx))**: H.264 Stream is the default and only embedded mirroring transport (`VirtualAndroidPage.jsx` also defaults `transportMode` to `'h264'`).
2. **Fixed `scrcpy-server` Version Mismatch ([`electron/scrcpy-stream.cjs`](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/electron/scrcpy-stream.cjs))**: Replaced hardcoded `'5.0.1'` with `detectScrcpyServerVersion()` matching the bundled `scrcpy 3.1` binary.
3. **Fixed `EncodedVideoChunk` Timestamp Range Error ([`src/components/StreamCanvas.jsx`](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/src/components/StreamCanvas.jsx), [`electron/scrcpy-stream.cjs`](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/electron/scrcpy-stream.cjs))**: Clamped out-of-range 64-bit PTS values and normalized `monotonicTs` to safe integers (`0 <= ts <= Number.MAX_SAFE_INTEGER`).
4. **Fixed `SDK Repair Needed` / `adb.exe` `EPERM` Error ([`electron/sdk-service.cjs`](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/electron/sdk-service.cjs))**: Added `_syncDirSafely()` to skip copying identical files (avoiding `unlink` on a running `adb.exe`) and stop `adb.exe` cleanly only when an actual binary update is required.

## 3. Automated Verification
- `npm.cmd test`: **82 / 82 passing** (`tests/android-tools.test.cjs`, `tests/keymap-engine.test.cjs`, `tests/performance.test.cjs`, `tests/runtime-drag-freelook.test.mjs`, `tests/scrcpy-stream.test.cjs`, `tests/sdk-service.test.cjs`, `tests/user-store.test.cjs`, `tests/offline-architecture.test.cjs`, `tests/phase3-advanced-controls.test.mjs`, `tests/phase4-audio-perf.test.mjs`, `tests/display-engine.test.cjs`, `tests/gpu-engine.test.cjs`, `tests/emulator-engine.test.cjs`, `tests/virtual-adapter.test.mjs`, `tests/virtual-engine.test.cjs`, `tests/virtual-grpc.test.cjs`, `tests/virtual-h264.test.cjs`).
