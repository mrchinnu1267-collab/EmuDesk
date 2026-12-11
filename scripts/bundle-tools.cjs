const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const resourcesDir = path.join(root, 'resources');
const sdkDir = path.join(resourcesDir, 'android-sdk');
const platformToolsDir = path.join(sdkDir, 'platform-tools');
const scrcpyDir = path.join(resourcesDir, 'scrcpy');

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
    console.log('All inbuilt Android tools are ready.');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch(err => {
  console.error(err?.stack || err?.message || String(err));
  process.exit(1);
});
