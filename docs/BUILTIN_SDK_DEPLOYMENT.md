# EmuDesk Built-in Android SDK & Zero-Setup Deployment

## 1. Architecture Overview

EmuDesk v0.2.24 bundles a self-contained Android SDK runtime directly inside the installer (`resources/` -> `resources/tools/` in packaged builds), eliminating mandatory setup steps such as installing Android Studio, manually downloading Platform-Tools / `scrcpy`, or editing `ANDROID_HOME`, `ANDROID_SDK_ROOT`, or Windows `PATH`.

### Directory Layout

```text
EmuDesk/
├── resources/tools/                  # Read-only bundled resources inside packaged app
│   ├── android-sdk/
│   │   ├── platform-tools/           # adb.exe (37.0.3-16887417), fastboot.exe, NOTICE.txt
│   │   └── licenses/
│   │       └── README-LICENSES.txt
│   ├── scrcpy/                       # scrcpy v3.1 (scrcpy.exe, scrcpy-server, SDL2/FFmpeg DLLs)
│   ├── sdk-manifest.json             # SHA-256 integrity manifest (28 tracked files)
│   └── LICENSES-THIRD-PARTY.md       # Third-party redistribution & notice documentation
└── %APPDATA%/android-studio-desk/built-in-sdk/   # Per-user writable managed SDK directory
    ├── android-sdk/
    │   ├── platform-tools/
    │   ├── emulator/
    │   ├── platforms/
    │   ├── build-tools/
    │   ├── cmdline-tools/
    │   ├── system-images/
    │   └── licenses/
    ├── scrcpy/
    ├── sdk-manifest.json
    └── LICENSES-THIRD-PARTY.md
```

### Core Modules

1. **[electron/sdk-service.cjs](../electron/sdk-service.cjs) (`BuiltInSdkService`):**
   - Seeds mandatory `platform-tools`, `scrcpy`, license files, and `sdk-manifest.json` from read-only `resources/tools/` into writable `%APPDATA%\android-studio-desk\built-in-sdk` on first launch and application upgrades (when `sdkVersion` or `generatedAt` changes), while preserving user-installed optional platforms, build-tools, and images.
   - Verifies all 28 mandatory binaries and support files using SHA-256 + byte-size checks (`verifyIntegrity()`).
   - Starts background ADB automatically during startup (`initialize({ initAdb: true })`).
   - Repairs missing or tampered files cleanly from the bundled verified store, with verified HTTPS ZIP fallback (`repairSdk({ allowNetworkFallback: true })`).
   - Optionally downloads official Google Android Command-Line Tools (`repository2-3.xml` SHA-1 checked) and open-distribution SDK packages (`emulator`, `platforms;android-35`, `build-tools;35.0.0`) only when the user explicitly checks the license consent box (`acceptLicense: true`).
   - Resolves internal child process environment (`ANDROID_SDK_ROOT`, `ANDROID_HOME`, and `ADB` pointing to `platform-tools/adb.exe`) without modifying global OS environment variables.
2. **[electron/android-tools.cjs](../electron/android-tools.cjs):**
   - Prioritizes built-in managed and bundled SDK paths before any optional supplemental local SDK paths, while keeping existing `sdkCandidates` callers backward-compatible.
3. **[electron/main.cjs](../electron/main.cjs), [electron/scrcpy-stream.cjs](../electron/scrcpy-stream.cjs), [electron/virtual-engine/manager.cjs](../electron/virtual-engine/manager.cjs), [electron/preload.cjs](../electron/preload.cjs):**
   - Routes ADB, Fastboot, `aapt`, `scrcpy`, `emulator`, and `avdmanager` invocations through `BuiltInSdkService` with internal `childEnv`.
   - Exposes `desk:sdk-status`, `desk:sdk-verify`, `desk:sdk-repair`, `desk:sdk-install-optional`, and `desk:sdk-progress` IPC channels.
4. **[src/components/AndroidSdkCenterPanel.jsx](../src/components/AndroidSdkCenterPanel.jsx) & [src/main.jsx](../src/main.jsx):**
   - Adds **Android SDK Center** (`Android SDK` navigation item + topbar readiness indicator).
   - Displays SDK version, ADB/scrcpy versions, SHA-256 integrity status, storage footprint, per-component health table, managed folder paths, and actions (`Verify SDK`, `Repair SDK`, `Open SDK Folder`, `Install Optional Emulator SDK`).

---

## 2. Licensing & Security Compliance

- **Bundled offline components:**
  - Android SDK Platform-Tools (`Apache-2.0` + preserved `NOTICE.txt`, 13 files / `17,857,924` bytes).
  - `scrcpy` v3.1 (`Apache-2.0` Genymobile / Romain Vimont + SDL2/FFmpeg/libusb runtime DLLs preserved verbatim, 15 files).
- **Non-bundled / restricted components:**
  - `google_apis_playstore` system images are never bundled inside installer archives and are explicitly blocked by `BuiltInSdkService.installOptionalSdk()`.
  - Official `cmdline-tools`, `emulator`, `platforms`, and `build-tools` archives are only downloaded from official Google repositories (`https://dl.google.com/android/repository/`) after explicit user consent (`acceptLicense === true`) and verified against published SHA-1 / ZIP headers.
- **No OS privilege or security downgrades:**
  - No global registry edits, no system `PATH` mutation, no disabling Defender/Smart App Control, and full Electron renderer isolation (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`).

---

## 3. Build & Packaging

Rebuilding all assets and Windows distribution artifacts:

```powershell
npm.cmd test
npm.cmd run dist:win
```

`npm.cmd run dist:win` runs:
1. `node scripts/bundle-tools.cjs` (ensures `resources/android-sdk/platform-tools`, `resources/scrcpy`, license docs, and regenerates `resources/sdk-manifest.json`)
2. `vite build`
3. `electron-builder --win nsis zip`

Produced installer artifacts in `release/`:
- `release/EmuDesk Setup 0.2.24.exe` (`96,069,716` bytes)
- `release/EmuDesk-0.2.24-win.zip` (`130,428,505` bytes)
- `release/win-unpacked/` (`EmuDesk.exe`, `resources/app.asar`, `resources/tools/...`)

---

## 4. Verification Matrix

| Check | Result | Scope & Evidence |
| --- | --- | --- |
| Unit & integration test suite (`npm.cmd test`) | Pass (63 / 63) | Covers `android-tools`, `sdk-service` clean-machine init, corruption detection & repair, network ZIP fallback, upgrade preservation, `repository2-3.xml` parsing, consent & Play Store block, real `resources/` SHA-256 check, keymap, scrcpy parser, audio, and virtual engine isolation. |
| Production build (`vite build` + `electron-builder --win nsis zip`) | Pass | Generated `EmuDesk Setup 0.2.24.exe`, `EmuDesk-0.2.24-win.zip`, `win-unpacked\resources\tools\` (`platform-tools/`, `licenses/`, `scrcpy/`, `sdk-manifest.json`, `LICENSES-THIRD-PARTY.md`). |
| Isolated clean-environment verification (`allowExternalSupplemental: false`, empty env) against `release/win-unpacked/resources/tools` | Pass | Verified `28 / 28` SHA-256 files, `ADB` env parity (`childEnv.ADB === tools.adb`), ADB missing-file detection & offline repair from bundled tools, and live ADB device detection (`emulator-5660`) without external `ANDROID_HOME` or `ANDROID_SDK_ROOT`. |
| Unsandboxed GUI smoke test on a second clean Windows machine without Android Studio & live physical phone USB mirroring click-through | Pending manual UI check | Built-in SDK runtime and IPC wiring were verified via unit tests and packaged runtime extraction; interactive GUI testing on a second fresh PC with physical USB device connected should be run before final public release. |
