# UNI Mobile Games — Android Studio Desk

UNI Mobile Games is the project home for **Android Studio Desk**, an independent Windows desktop application for managing Android SDK virtual devices and connected Android devices, with additional screen-mirroring and game-control capabilities documented in the current release.

The project is independent. It is not affiliated with Google, Android, BlueStacks, or any game publisher, and it does not use their proprietary branding or code.

## Current release

**Latest published version:** v0.2.2  
**Platform:** Windows 10/11, 64-bit  
**Downloads:** [GitHub Releases](https://github.com/mrchinnu1267-collab/UNI-Mobile-Games/releases/latest)

The latest release includes a Windows installer and portable ZIP archive. Review the release notes and requirements before installing.

## Capabilities

- Android SDK and ADB device discovery
- AVD/device workspace and emulator launch management
- Android screen mirroring using the project's documented H.264/scrcpy pipeline
- Configurable keyboard and mouse game-control mappings
- Control profiles and HUD configuration
- Performance diagnostics
- APK installation initiated by the user

Actual support depends on the release, Android SDK/platform-tools setup, connected device, and PC hardware. Consult the release notes for version-specific functionality.

## Requirements

- Windows 10 or Windows 11, 64-bit
- Node.js 22 or newer for building from source
- Android SDK / Android SDK Platform-Tools (ADB)
- Android Emulator for AVD management
- scrcpy components where required by the mirroring feature

Refer to the documentation and installer notes for the exact dependencies applicable to your release.

## Download and installation

1. Open [the latest release](https://github.com/mrchinnu1267-collab/UNI-Mobile-Games/releases/latest).
2. Read the release notes and verify the asset name and version.
3. Download the Windows installer or portable ZIP.
4. Review the Windows security and installation notes before running it.
5. Configure Android SDK/ADB and scrcpy as described by the documentation.

**Code-signing status:** Do not assume a release is signed. Check the digital signature in Windows file properties and the release notes for each asset. A GitHub-hosted download and a SHA-256 checksum do not by themselves establish publisher identity.

## Development

Install dependencies:

```powershell
npm install
```

Run the application in development mode:

```powershell
npm run dev
```

Run tests and build:

```powershell
npm test
npm run build
```

Create a Windows distribution package:

```powershell
npm run dist:win
```

See [CONTRIBUTING.md](CONTRIBUTING.md) before submitting changes.

## Security and responsible use

- Use Android debugging only with devices you own or are explicitly authorized to manage.
- Review Android permission prompts and grant only the access needed for the feature you intend to use.
- Install APK files only from sources you trust; use disposable test devices for unknown apps.
- Report security vulnerabilities privately as described in [SECURITY.md](SECURITY.md).
- Review third-party tool and SDK licences; Android SDK tools and scrcpy components remain subject to their own terms.

## Project status and testing

This project is actively evolving. The release history is available on [GitHub Releases](https://github.com/mrchinnu1267-collab/UNI-Mobile-Games/releases). Compatibility, performance and feature availability may change between versions. Do not treat locally observed benchmark figures as universal guarantees.

## Licence

This repository includes an MIT licence. It grants broad permission to use, modify, distribute and commercially use the covered project code, subject to the licence terms. Third-party components and bundled tools may have separate licences and obligations.

**Commercial-product note:** An MIT-licensed release cannot be presented as an exclusive proprietary copy of the same code. Paid support, services, hosting, or separately developed proprietary components may be possible, but any commercial model should be reviewed to ensure it does not restrict rights already granted to recipients under MIT.

## Links

- [Latest release](https://github.com/mrchinnu1267-collab/UNI-Mobile-Games/releases/latest)
- [All releases](https://github.com/mrchinnu1267-collab/UNI-Mobile-Games/releases)
- [Issues and bug reports](https://github.com/mrchinnu1267-collab/UNI-Mobile-Games/issues)
- [Source repository](https://github.com/mrchinnu1267-collab/UNI-Mobile-Games)
