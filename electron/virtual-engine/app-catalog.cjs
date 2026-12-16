const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const NON_GAME_HELPER_PACKAGES = new Set([
  'com.android.vending',
  'com.google.android.contactkeys',
  'com.google.android.safetycore',
  'com.google.android.gms',
  'com.google.android.gsf'
]);

const KNOWN_APP_NAMES = {
  'com.garena.game.ffi': 'Free Fire India',
  'com.dts.freefireth': 'Free Fire',
  'com.dts.freefiremax': 'Free Fire MAX'
};

const GAME_PACKAGE_HINTS = [
  '.game.',
  'freefire',
  'pubg',
  'bgmi',
  'codm',
  'roblox',
  'minecraft',
  'genshin',
  'supercell',
  'brawl',
  'clash',
  'mobilelegends',
  'valorant',
  'asphalt',
  'subwaysurf'
];

function inferFriendlyName(packageName) {
  if (KNOWN_APP_NAMES[packageName]) return KNOWN_APP_NAMES[packageName];
  const lastSeg = String(packageName || '').split('.').pop() || packageName;
  return lastSeg.replace(/[_-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) || packageName;
}

function inferCategory(packageName, dumpsysOutput = '') {
  if (/\bcategory=0\b/i.test(dumpsysOutput) || /appCategory=game/i.test(dumpsysOutput)) {
    return 'Games';
  }
  const lower = String(packageName || '').toLowerCase();
  if (GAME_PACKAGE_HINTS.some(hint => lower.includes(hint))) {
    return 'Games';
  }
  return 'Apps';
}

function isHelperPackage(packageName) {
  return NON_GAME_HELPER_PACKAGES.has(packageName);
}

/**
 * Parses `cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER`
 * output into a Map<packageName, componentName>.
 */
function parseLauncherActivities(stdout) {
  const map = new Map();
  for (const rawLine of String(stdout || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    const match = line.match(/^([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+)\/([^\s]+)$/);
    if (match && !map.has(match[1])) {
      map.set(match[1], `${match[1]}/${match[2]}`);
    }
  }
  return map;
}

function inspectDumpsysLauncher(packageName, dumpsysOutput = '') {
  if (!dumpsysOutput) {
    return { hasLauncherActivity: null, launchComponent: '' };
  }
  const hasMain = dumpsysOutput.includes('android.intent.action.MAIN');
  const hasLauncher = dumpsysOutput.includes('android.intent.category.LAUNCHER');
  if (!hasMain || !hasLauncher) {
    return { hasLauncherActivity: false, launchComponent: '' };
  }
  const escaped = String(packageName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const compMatch = dumpsysOutput.match(new RegExp(`(${escaped}\\/[A-Za-z0-9_.$]+)`));
  return {
    hasLauncherActivity: true,
    launchComponent: compMatch ? compMatch[1] : ''
  };
}

function findAaptBinary(adbPath) {
  if (!adbPath) return null;
  const sdkRoot = path.resolve(path.dirname(adbPath), '..');
  const buildToolsDir = path.join(sdkRoot, 'build-tools');
  if (!fs.existsSync(buildToolsDir)) return null;
  const versions = fs.readdirSync(buildToolsDir, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name)
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));

  for (const ver of versions) {
    for (const exe of ['aapt2.exe', 'aapt.exe', 'aapt2', 'aapt']) {
      const candidate = path.join(buildToolsDir, ver, exe);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return null;
}

/**
 * Reads Central Directory of a ZIP/APK file and extracts matching entry bytes using built-in zlib.
 */
function readZipEntries(apkBuffer) {
  // Locate End of Central Directory (0x06054b50) from tail
  let eocdOffset = -1;
  const minOffset = Math.max(0, apkBuffer.length - 65557);
  for (let i = apkBuffer.length - 22; i >= minOffset; i--) {
    if (apkBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return [];

  const totalEntries = apkBuffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = apkBuffer.readUInt32LE(eocdOffset + 16);
  const entries = [];
  let ptr = cdOffset;

  for (let i = 0; i < totalEntries && ptr + 46 <= apkBuffer.length; i++) {
    if (apkBuffer.readUInt32LE(ptr) !== 0x02014b50) break;
    const method = apkBuffer.readUInt16LE(ptr + 10);
    const compSize = apkBuffer.readUInt32LE(ptr + 20);
    const nameLen = apkBuffer.readUInt16LE(ptr + 28);
    const extraLen = apkBuffer.readUInt16LE(ptr + 30);
    const commentLen = apkBuffer.readUInt16LE(ptr + 32);
    const localOffset = apkBuffer.readUInt32LE(ptr + 42);
    const name = apkBuffer.toString('utf8', ptr + 46, ptr + 46 + nameLen);
    entries.push({ name, method, compSize, localOffset });
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function extractZipEntry(apkBuffer, entry) {
  if (!entry || entry.localOffset + 30 > apkBuffer.length) return null;
  if (apkBuffer.readUInt32LE(entry.localOffset) !== 0x04034b50) return null;
  const nameLen = apkBuffer.readUInt16LE(entry.localOffset + 26);
  const extraLen = apkBuffer.readUInt16LE(entry.localOffset + 28);
  const dataStart = entry.localOffset + 30 + nameLen + extraLen;
  const compressed = apkBuffer.subarray(dataStart, dataStart + entry.compSize);
  if (entry.method === 0) return compressed;
  if (entry.method === 8) return zlib.inflateRawSync(compressed);
  return null;
}

function parseBadging(stdout) {
  let label = '';
  const iconCandidates = [];
  for (const line of String(stdout || '').split(/\r?\n/)) {
    if (!label) {
      const lblMatch = line.match(/^application-label:'([^']+)'/);
      if (lblMatch) label = lblMatch[1].trim();
    }
    const iconMatch = line.match(/^application-icon-(\d+):'([^']+)'/);
    if (iconMatch) {
      iconCandidates.push({ density: Number(iconMatch[1]), path: iconMatch[2] });
    }
  }
  iconCandidates.sort((a, b) => b.density - a.density);
  return { label, iconCandidates };
}

function extractBestIconDataUrl(apkPath, preferredPaths = []) {
  const buf = fs.readFileSync(apkPath);
  const entries = readZipEntries(buf);
  const byName = new Map(entries.map(e => [e.name, e]));

  let chosen = null;
  for (const rel of preferredPaths) {
    if (/\.(png|webp)$/i.test(rel) && byName.has(rel)) {
      chosen = byName.get(rel);
      break;
    }
  }
  if (!chosen) {
    const rasterIcons = entries
      .filter(e => /^res\/(mipmap|drawable).*(ic_launcher|app_icon).*\.(png|webp)$/i.test(e.name))
      .sort((a, b) => b.compSize - a.compSize);
    chosen = rasterIcons[0] || null;
  }
  if (!chosen) return '';

  const bytes = extractZipEntry(buf, chosen);
  if (!bytes || bytes.length === 0) return '';
  const mime = /\.webp$/i.test(chosen.name) ? 'image/webp' : 'image/png';
  return `data:${mime};base64,${bytes.toString('base64')}`;
}

async function resolveAppMetadata({ adb, serial, packageName, cacheDir, runFn }) {
  const cacheFile = cacheDir ? path.join(cacheDir, `${packageName}.json`) : null;
  if (cacheFile && fs.existsSync(cacheFile)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (cached && cached.packageName === packageName && cached.iconDataUrl) {
        return cached;
      }
    } catch {
      /* ignore corrupt cache */
    }
  }

  let dumpsysOut = '';
  try {
    const dumpRes = await runFn(adb, ['-s', serial, 'shell', 'dumpsys', 'package', packageName]);
    dumpsysOut = dumpRes.stdout || '';
  } catch {
    /* ignore dumpsys failure */
  }

  let name = KNOWN_APP_NAMES[packageName] || '';
  const category = inferCategory(packageName, dumpsysOut);
  let iconDataUrl = '';

  const aapt = findAaptBinary(adb);
  if (aapt && cacheDir) {
    const tmpApk = path.join(cacheDir, `_tmp_${packageName}.apk`);
    try {
      fs.mkdirSync(cacheDir, { recursive: true });
      const pathRes = await runFn(adb, ['-s', serial, 'shell', 'pm', 'path', packageName]);
      const remoteApks = pathRes.stdout
        .split(/\r?\n/)
        .map(l => l.trim().replace(/^package:/, ''))
        .filter(Boolean);
      const baseApk = remoteApks.find(p => p.endsWith('/base.apk')) || remoteApks[0];
      if (baseApk) {
        await runFn(adb, ['-s', serial, 'pull', baseApk, tmpApk]);
        const badging = await runFn(aapt, ['dump', 'badging', tmpApk]).catch(() => ({ stdout: '' }));
        const parsed = parseBadging(badging.stdout);
        if (!name && parsed.label) name = parsed.label;
        iconDataUrl = extractBestIconDataUrl(tmpApk, parsed.iconCandidates.map(c => c.path));
      }
    } catch {
      /* fallback cleanly without icon */
    } finally {
      try {
        if (fs.existsSync(tmpApk)) fs.unlinkSync(tmpApk);
      } catch {
        /* ignore cleanup errors */
      }
    }
  }

  if (!name) {
    const lblMatch = dumpsysOut.match(/nonLocalizedLabel=([^\s\r\n]+)/);
    if (lblMatch && lblMatch[1] !== 'null') {
      name = lblMatch[1].trim();
    } else {
      name = inferFriendlyName(packageName);
    }
  }

  const launcherInfo = inspectDumpsysLauncher(packageName, dumpsysOut);
  const record = {
    packageName,
    name,
    category,
    iconDataUrl,
    hasLauncherActivity: launcherInfo.hasLauncherActivity,
    launchComponent: launcherInfo.launchComponent
  };
  if (cacheFile && iconDataUrl) {
    try {
      fs.mkdirSync(cacheDir, { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(record), 'utf8');
    } catch {
      /* ignore cache write failure */
    }
  }
  return record;
}

module.exports = {
  inferFriendlyName,
  inferCategory,
  isHelperPackage,
  parseLauncherActivities,
  inspectDumpsysLauncher,
  parseBadging,
  extractBestIconDataUrl,
  resolveAppMetadata
};
