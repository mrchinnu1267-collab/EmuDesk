const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const resourcesDir = path.join(root, 'resources');
const sdkDir = path.join(resourcesDir, 'android-sdk');
const platformToolsDir = path.join(sdkDir, 'platform-tools');
const scrcpyDir = path.join(resourcesDir, 'scrcpy');
const licensesDir = path.join(sdkDir, 'licenses');
const manifestPath = path.join(resourcesDir, 'sdk-manifest.json');

const PLATFORM_TOOLS_URL = 'https://dl.google.com/android/repository/platform-tools-latest-windows.zip';
const SCRCPY_VERSION = 'v3.1';
const SCRCPY_URL = `https://github.com/Genymobile/scrcpy/releases/download/${SCRCPY_VERSION}/scrcpy-win64-${SCRCPY_VERSION}.zip`;

async function downloadFile(url, destPath) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`Failed to download ${url}: HTTP ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) {
    throw new Error(`Downloaded empty file from ${url}`);
  }
  fs.writeFileSync(destPath, buf);
}

function extractZip(zipPath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  execFileSync('tar.exe', ['-xf', zipPath, '-C', destDir], { stdio: 'inherit' });
}

function hashDirectoryFiles(baseDir) {
  if (!fs.existsSync(baseDir)) return [];
  const out = [];
  const walk = rel => {
    const full = path.join(baseDir, rel);
    for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
      const nextRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(nextRel);
      } else if (entry.isFile()) {
        const data = fs.readFileSync(path.join(baseDir, nextRel));
        out.push({
          path: nextRel.replace(/\\/g, '/'),
          size: data.byteLength,
          sha256: crypto.createHash('sha256').update(data).digest('hex')
        });
      }
    }
  };
  walk('');
  out.sort((a, b) => a.path.localeCompare(b.path));
  return out;
}

function readPlatformToolsRevision(ptDir) {
  const propPath = path.join(ptDir, 'source.properties');
  if (!fs.existsSync(propPath)) return 'unknown';
  const text = fs.readFileSync(propPath, 'utf8');
  const m = text.match(/^Pkg\.Revision\s*=\s*(.+)$/m);
  return m ? m[1].trim() : 'unknown';
}

function generateSdkManifest(targetResourcesDir = resourcesDir) {
  const targetSdkDir = path.join(targetResourcesDir, 'android-sdk');
  const targetPtDir = path.join(targetSdkDir, 'platform-tools');
  const targetScrcpyDir = path.join(targetResourcesDir, 'scrcpy');
  const targetLicensesDir = path.join(targetSdkDir, 'licenses');
  const targetManifestPath = path.join(targetResourcesDir, 'sdk-manifest.json');

  fs.mkdirSync(targetLicensesDir, { recursive: true });
  const ptFiles = hashDirectoryFiles(targetPtDir);
  const scrcpyFiles = hashDirectoryFiles(targetScrcpyDir);
  const ptRev = readPlatformToolsRevision(targetPtDir);

  const readmeLicense = [
    'EmuDesk Built-in Android SDK & Mirroring Tools Licensing Notice',
    '================================================================',
    '',
    '1. Android SDK Platform-Tools (`platform-tools/`):',
    '   Includes Apache-2.0 / BSD licensed tools (`adb`, `fastboot`, etc.).',
    '   Full upstream notices are preserved in `platform-tools/NOTICE.txt`.',
    '',
    '2. scrcpy Screen Mirroring & Control (`scrcpy/`):',
    '   Apache License 2.0 (Copyright Genymobile / Romain Vimont).',
    '   Includes upstream SDL2, FFmpeg, and libusb runtime libraries.',
    '',
    '3. Optional Android SDK Packages (Emulator, Cmdline Tools, Platforms, Build-Tools, System Images):',
    '   These packages are NOT redistributed inside the EmuDesk installer.',
    '   When requested by the user in Android SDK Center, official packages are downloaded',
    '   directly from Google Android Repository (dl.google.com/android/repository/) with',
    '   user-confirmed license acceptance. Proprietary Google Play system images are',
    '   never bundled or redistributed by EmuDesk.',
    ''
  ].join('\n');
  fs.writeFileSync(path.join(targetLicensesDir, 'README-LICENSES.txt'), readmeLicense, 'utf8');

  const manifest = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    platform: 'win32-x64',
    sdkVersion: ptRev,
    components: {
      'platform-tools': {
        id: 'platform-tools',
        name: 'Android SDK Platform-Tools (ADB & Fastboot)',
        version: ptRev,
        mandatory: true,
        bundled: true,
        license: 'Apache-2.0 / Android SDK Platform-Tools NOTICE.txt',
        relativeRoot: 'android-sdk/platform-tools',
        totalBytes: ptFiles.reduce((acc, f) => acc + f.size, 0),
        files: ptFiles
      },
      scrcpy: {
        id: 'scrcpy',
        name: 'scrcpy Video & Control Runtime',
        version: SCRCPY_VERSION.replace(/^v/, ''),
        mandatory: true,
        bundled: true,
        license: 'Apache-2.0 (Genymobile scrcpy + FFmpeg/SDL2/libusb)',
        relativeRoot: 'scrcpy',
        totalBytes: scrcpyFiles.reduce((acc, f) => acc + f.size, 0),
        files: scrcpyFiles
      },
      emulator: {
        id: 'emulator',
        name: 'Android Emulator Runtime',
        version: 'optional',
        mandatory: false,
        bundled: false,
        license: 'Android SDK Software License (Official Google Repository)',
        relativeRoot: 'android-sdk/emulator'
      },
      'cmdline-tools': {
        id: 'cmdline-tools',
        name: 'Android SDK Command-Line Tools',
        version: 'optional',
        mandatory: false,
        bundled: false,
        license: 'Android SDK Software License (Official Google Repository)',
        relativeRoot: 'android-sdk/cmdline-tools'
      },
      platforms: {
        id: 'platforms',
        name: 'Android SDK Platforms',
        version: 'optional',
        mandatory: false,
        bundled: false,
        license: 'Android SDK Software License (Official Google Repository)',
        relativeRoot: 'android-sdk/platforms'
      },
      'build-tools': {
        id: 'build-tools',
        name: 'Android SDK Build-Tools (aapt)',
        version: 'optional',
        mandatory: false,
        bundled: false,
        license: 'Android SDK Software License (Official Google Repository)',
        relativeRoot: 'android-sdk/build-tools'
      },
      'system-images': {
        id: 'system-images',
        name: 'Android Virtual Device System Images',
        version: 'optional',
        mandatory: false,
        bundled: false,
        license: 'User-managed via official Android SDK / AOSP (Google Play images excluded from redistribution)',
        relativeRoot: 'android-sdk/system-images'
      }
    }
  };

  fs.writeFileSync(targetManifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  return manifest;
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'emudesk-bundle-'));
  try {
    if (!fs.existsSync(path.join(platformToolsDir, 'adb.exe'))) {
      console.log('Downloading Android SDK Platform Tools...');
      const ptZip = path.join(tmpDir, 'platform-tools.zip');
      await downloadFile(PLATFORM_TOOLS_URL, ptZip);
      extractZip(ptZip, sdkDir);
      console.log(`Bundled Android SDK Platform Tools -> ${platformToolsDir}`);
    } else {
      console.log('Android SDK Platform Tools already bundled.');
    }

    if (!fs.existsSync(path.join(scrcpyDir, 'scrcpy.exe'))) {
      console.log(`Downloading scrcpy ${SCRCPY_VERSION} for Windows (x64)...`);
      const scrcpyZip = path.join(tmpDir, 'scrcpy.zip');
      await downloadFile(SCRCPY_URL, scrcpyZip);
      const extractDir = path.join(tmpDir, 'scrcpy-extract');
      extractZip(scrcpyZip, extractDir);
      const entries = fs.readdirSync(extractDir, { withFileTypes: true }).filter(d => d.isDirectory());
      if (!entries.length) {
        throw new Error('Unexpected scrcpy archive layout.');
      }
      fs.mkdirSync(scrcpyDir, { recursive: true });
      fs.cpSync(path.join(extractDir, entries[0].name), scrcpyDir, { recursive: true });
      console.log(`Bundled scrcpy -> ${scrcpyDir}`);
    } else {
      console.log('scrcpy already bundled.');
    }

    if (!fs.existsSync(path.join(platformToolsDir, 'adb.exe'))) {
      throw new Error('adb.exe missing after bundling.');
    }
    if (!fs.existsSync(path.join(scrcpyDir, 'scrcpy.exe'))) {
      throw new Error('scrcpy.exe missing after bundling.');
    }

    const manifest = generateSdkManifest(resourcesDir);
    console.log(`Generated ${manifestPath} (SDK ${manifest.sdkVersion}, platform-tools=${manifest.components['platform-tools'].files.length} files, scrcpy=${manifest.components.scrcpy.files.length} files).`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

if (require.main === module) {
  main().catch(err => {
    console.error(err?.stack || err?.message || String(err));
    process.exit(1);
  });
}

module.exports = {
  generateSdkManifest,
  hashDirectoryFiles
};
