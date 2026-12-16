# EmuDesk — Built-in Android Emulator & High-Performance Display Engine Report

## 1. Files Backed Up & Changed (`C:\Users\mrchi\Downloads\EmuDesk-Work`)
- **Timestamped backup (`9` files):** `C:\Users\mrchi\Downloads\EmuDesk-Work\.backups\20261216-152358`
- **Added files:**
  - [electron/display-engine.cjs](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/electron/display-engine.cjs) (`DisplayEngine`, `buildDisplaySnapshot`, `resolveRefreshTarget`, `resolveEmulatorFpsTarget`)
  - [src/components/BuiltInEmulatorPanel.jsx](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/src/components/BuiltInEmulatorPanel.jsx) (Built-in Emulator setup wizard, device creator, Start/Stop/Restart, Snapshots, Display/Refresh/FPS controls, Performance Dashboard, Logs)
  - [tests/display-engine.test.cjs](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/tests/display-engine.test.cjs)
  - [tests/emulator-engine.test.cjs](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/tests/emulator-engine.test.cjs)
- **Modified files:**
  - [electron/virtual-engine/manager.cjs](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/electron/virtual-engine/manager.cjs) (added `host` GPU backend, `performanceProfile: 'balanced' | 'performance' | 'adaptive'`, `restart()`, `getEmulatorLogs()`, `listSnapshots()`, `saveSnapshot()`, `loadSnapshot()`)
  - [electron/virtual-engine/frame-stream.cjs](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/electron/virtual-engine/frame-stream.cjs) (added genuine moving-average `frameTimeMs` measurement)
  - [electron/virtual-engine/ipc.cjs](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/electron/virtual-engine/ipc.cjs) (registered `desk:virtual-set-display-prefs`, `desk:virtual-fps-target`, `desk:virtual-restart`, `desk:virtual-logs`, `desk:virtual-snapshots`, `desk:virtual-snapshot-save`, `desk:virtual-snapshot-load`)
  - [electron/main.cjs](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/electron/main.cjs) & [electron/preload.cjs](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/electron/preload.cjs) (wired `DisplayEngine` listeners for monitor hotplug/move/resize and preload APIs)
  - [src/main.jsx](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/src/main.jsx) & [tests/virtual-engine.test.cjs](file:///C:/Users/mrchi/Downloads/EmuDesk-Work/tests/virtual-engine.test.cjs)

## 2. Licensing & Bundled vs Optional Downloads
- **Bundled offline (`resources/tools/`):** Android SDK Platform-Tools `37.0.3-16887417` (Apache-2.0 / BSD + `NOTICE.txt`), `scrcpy v3.1` + `scrcpy-server` (Apache-2.0), `SDL2.dll` (zlib), `libusb-1.0.dll` (LGPL-2.1), `FFmpeg` DLLs (LGPL-2.1/GPL per upstream build).
- **Optional official downloads (not bundled due to Google Android SDK License Agreement):** `emulator`, `cmdline-tools`, `platforms;android-35`, `build-tools;35.0.0` (user consent wizard in Built-in Emulator / SDK Center). Proprietary `google_apis_playstore` system images remain excluded.

## 3. Test, Hardware & Build Verification
- **Automated suite (`npm.cmd test`):** `76 / 76` tests passed (`0` failed, `0` skipped), including `display-engine.test.cjs` (multi-monitor 144/165 Hz detection, unsupported refresh rejection, 60/90/120 FPS capping, hotplug/window move re-evaluation) and `emulator-engine.test.cjs` (GPU `host`, profiles, logs, snapshots, restart, genuine `frameTimeMs`).
- **Host hardware verified:** `AMD Ryzen 7 170 with Radeon Graphics` (`16` threads), `15691 MB` RAM, `217436 MB` free disk, `virtualizationSupported: true`, `firmwareEnabled: true`, `hypervisorAvailable: true`, `AMD Radeon(TM) Graphics` (`1920x1080 @ 144 Hz`) + `NVIDIA GeForce RTX 3050 Laptop GPU`.
- **Production build & Windows packaging (`release\build-v0.2.24\`):**
  - `EmuDesk Setup 0.2.24.exe`: `96,079,514` bytes (`SHA-256: 074f258d47f535908c689d302669fff56f9d3d8107b7151e115a639917d97fa3`)
  - `EmuDesk-0.2.24-win.zip`: `130,439,293` bytes (`SHA-256: e49652072691dcb87ea6fcb0036d36cbd17b9c30ae283cb9cb025f587a8ef782`)
  - `resources/app.asar`: `34,074,863` bytes (`DisplayEngine`, `BuiltIn Emulator`, `desk:virtual-snapshots` verified).
- **Existing AVDs & physical devices:** Existing Android Studio AVDs (`Medium_Phone.avd`, `Pixel_7.avd`) remained untouched; packaged `adb.exe` detected `emulator-5660`.

## 4. Remaining Limitations
- A live 120 FPS Android game session and physical second monitor (164/165 Hz) hotplug test were not executed physically during this session (`DisplayEngine` multi-monitor & 144/165 Hz handling and `frameTimeMs` metrics were verified via unit tests and host 144 Hz detection).
- Built-in Emulator runtime downloads require explicit first-time user consent in the UI wizard before creating/booting new managed AVDs on a clean PC.
