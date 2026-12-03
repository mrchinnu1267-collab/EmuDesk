# Android Studio Desk (working title)

An independent Windows-focused Android emulator manager. This project is **not BlueStacks**, is not affiliated with Google or BlueStacks, and does not copy their proprietary code, assets, branding, or services.

## Current scope (v0.1.0)

The first milestone is a desktop control plane around the official Android SDK Emulator and ADB. It provides:

- Android SDK discovery (`ANDROID_SDK_ROOT`, `ANDROID_HOME`, and common OS defaults)
- AVD profile listing
- Launching AVDs with the installed Android Emulator
- ADB device listing and refresh
- APK installation to a selected connected device
- Device screenshot capture to the user's Pictures folder
- Shutdown request for running emulator instances
- Activity log and setup guidance

It does **not** implement a hypervisor, Android runtime, GPU virtualization, Google Play services, game mapping, multi-instance orchestration, or BlueStacks compatibility yet. Those are future milestones and must be designed and validated separately.

## Requirements

- Windows 10/11 x64 for the initial target
- Node.js 22 or newer
- Android Studio, or Android SDK Command-line Tools
- Android SDK Platform-Tools (`adb`)
- Android Emulator package
- At least one Android Virtual Device created in Android Studio Device Manager

Set `ANDROID_SDK_ROOT` to your SDK directory if it is not in the default location. A typical Windows path is `%LOCALAPPDATA%\Android\Sdk`.

## Development

```powershell
npm install
npm run dev
```

## Tests and build

```powershell
npm test
npm run build
```

Create a Windows installer (on a Windows build host):

```powershell
npm run dist:win
```

The installer output is written to `release/`.

## Safety and implementation notes

- The desktop renderer has `nodeIntegration: false`, `contextIsolation: true`, and a restricted preload bridge.
- Process execution uses argument arrays with `spawn`, not shell command concatenation.
- AVD names and ADB serials are validated before use.
- Only user-selected APK files are installed; this app does not download APKs.
- Runtime behavior is delegated to the Android SDK tools installed by the user.
- Do not install or run untrusted APKs on a personal device or account. Use a disposable AVD for testing unknown apps.

## Roadmap

1. Finish Windows SDK discovery and runtime smoke tests.
2. Add AVD creation/configuration through supported `avdmanager`/`sdkmanager` workflows.
3. Add per-instance controls, logs, file transfer and screen streaming.
4. Add configurable keyboard/mouse mapping with explicit user profiles.
5. Add performance telemetry and GPU capability diagnostics.
6. Evaluate cross-platform packaging and optional virtualization backends.

## License

MIT. See [LICENSE](LICENSE). Android SDK Emulator and platform tools remain subject to their own licenses and terms.
