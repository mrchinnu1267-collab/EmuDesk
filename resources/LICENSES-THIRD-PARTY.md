# Third-Party Components & Redistribution Licensing Audit

EmuDesk strictly separates **legally redistributable open-source components** (bundled offline inside the installer) from **Google-proprietary Android SDK packages** (never bundled in third-party installers).

## 1. Bundled Offline Components (Redistributed in Installer)

| Component | Package / Files | Upstream License | Redistribution Compliance |
| --- | --- | --- | --- |
| **Android SDK Platform-Tools** (`37.0.3`) | `adb.exe`, `fastboot.exe`, `sqlite3.exe`, `etc1tool.exe`, `make_f2fs.exe`, `make_f2fs_casefold.exe`, `mke2fs.exe`, `hprof-conv.exe`, `AdbWinApi.dll`, `AdbWinUsbApi.dll`, `source.properties` | **Apache License 2.0** + embedded third-party BSD/MIT/Apache notices | Upstream `platform-tools/NOTICE.txt` (`1,155,305` bytes) is bundled verbatim alongside the binaries. |
| **scrcpy & scrcpy-server** (`v3.1`) | `scrcpy.exe`, `scrcpy-server`, `icon.png`, helper scripts | **Apache License 2.0** (Genymobile / Romain Vimont) | Redistributed unmodified with attribution preserved. |
| **SDL2** (`SDL2.dll`) | Bundled in `scrcpy/` | **zlib License** | Dynamically linked DLL distributed unmodified from upstream `scrcpy` release. |
| **libusb** (`libusb-1.0.dll`) | Bundled in `scrcpy/` | **LGPL-2.1** | Dynamically linked DLL distributed unmodified from upstream `scrcpy` release. |
| **FFmpeg** (`avcodec-61.dll`, `avformat-61.dll`, `avutil-59.dll`, `swresample-5.dll`) | Bundled in `scrcpy/` | **LGPL-2.1** (or GPL components where enabled by upstream `scrcpy` Windows build) | Dynamically linked runtime DLLs distributed unmodified from upstream `scrcpy-win64-v3.1` release. |

## 2. Optional Google-Proprietary Android SDK Components (NOT Bundled)

| Component | License Terms | EmuDesk Policy |
| --- | --- | --- |
| **Android Emulator** (`emulator`) | **Google Android SDK License Agreement** (proprietary binary distribution terms) | **Not bundled** in EmuDesk installer. Optional download from official `dl.google.com/android/repository/` only after explicit user license acceptance (`acceptLicense: true`). |
| **Android SDK Command-Line Tools** (`cmdline-tools`) | **Google Android SDK License Agreement** | **Not bundled.** Optional user-consented download from official Google repository with SHA-1 verification. |
| **Android SDK Build-Tools & Platforms** (`build-tools`, `platforms`) | **Google Android SDK License Agreement** | **Not bundled.** Optional user-consented download via official `sdkmanager`. |
| **Google System Images** (`google_apis`, `google_apis_playstore`) | **Google Android SDK / Google Play Proprietary Terms** | **Never bundled.** `google_apis_playstore` is explicitly blocked from automated SDK download/repair. |

## 3. Host Environment Protection

- Bundled tools are extracted strictly into per-user application-managed storage (`%APPDATA%\android-studio-desk\built-in-sdk`).
- EmuDesk does not alter global Windows `PATH`, system environment variables, registry keys, existing Android Studio SDKs, or existing Android Studio AVDs.
