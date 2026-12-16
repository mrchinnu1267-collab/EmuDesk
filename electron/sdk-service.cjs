const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync, spawn } = require('node:child_process');
const {
  sdkCandidates,
  findSdk,
  toolPaths,
  scrcpyCandidates,
  listInstalledSystemImages,
  listInstalledDirVersions,
  run
} = require('./android-tools.cjs');

const PLATFORM_TOOLS_URL = 'https://dl.google.com/android/repository/platform-tools-latest-windows.zip';
const SCRCPY_VERSION = 'v3.1';
const SCRCPY_URL = `https://github.com/Genymobile/scrcpy/releases/download/${SCRCPY_VERSION}/scrcpy-win64-${SCRCPY_VERSION}.zip`;
const ANDROID_REPO_XML_URL = 'https://dl.google.com/android/repository/repository2-3.xml';

const MANAGED_SDK_SUBDIRS = [
  'platform-tools',
  'emulator',
  'platforms',
  'build-tools',
  'cmdline-tools',
  'system-images',
  'licenses'
];

function computeFileSha256(filePath) {
  const data = fs.readFileSync(filePath);
  return {
    size: data.byteLength,
    sha256: crypto.createHash('sha256').update(data).digest('hex')
  };
}

function getDirSizeBytes(dirPath) {
  if (!dirPath || !fs.existsSync(dirPath)) return 0;
  let total = 0;
  const walk = current => {
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        try {
          total += fs.statSync(full).size;
        } catch {
          /* ignore transient lock */
        }
      }
    }
  };
  walk(dirPath);
  return total;
}

function verifyZipHeader(buf) {
  return Buffer.isBuffer(buf) && buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b;
}

function parseLatestWindowsCmdlineToolsFromRepoXml(xmlText) {
  const remoteMatches = [
    ...String(xmlText || '').matchAll(
      /<remotePackage[^>]*path="cmdline-tools;([^"]+)"[\s\S]*?<\/remotePackage>/g
    )
  ];
  if (!remoteMatches.length) return null;

  // Prefer explicit 'latest' package; otherwise choose highest numeric version
  remoteMatches.sort((a, b) => {
    if (a[1] === 'latest') return -1;
    if (b[1] === 'latest') return 1;
    return b[1].localeCompare(a[1], undefined, { numeric: true });
  });

  for (const match of remoteMatches) {
    const version = match[1];
    const block = match[0];
    const archiveBlocks = [...block.matchAll(/<archive>([\s\S]*?)<\/archive>/g)].map(m => m[1]);
    const winBlock = archiveBlocks.find(a => /<host-os>\s*windows\s*<\/host-os>/i.test(a));
    if (!winBlock) continue;

    const urlMatch = winBlock.match(/<url>\s*([^<\s]+)\s*<\/url>/i);
    const sha1Match = winBlock.match(/<checksum(?:\s+type="sha-1")?>\s*([a-fA-F0-9]{40})\s*<\/checksum>/i);
    if (!urlMatch) continue;
    const rawUrl = urlMatch[1].trim();
    const fullUrl = rawUrl.startsWith('http') ? rawUrl : `https://dl.google.com/android/repository/${rawUrl}`;
    return {
      version,
      url: fullUrl,
      sha1: sha1Match ? sha1Match[1].trim().toLowerCase() : null
    };
  }
  return null;
}

class BuiltInSdkService {
  constructor(options = {}) {
    this.bundledToolsDir = path.resolve(options.bundledToolsDir || path.join(__dirname, '..', 'resources'));
    this.bundledSdkDir = path.join(this.bundledToolsDir, 'android-sdk');
    this.bundledScrcpyDir = path.join(this.bundledToolsDir, 'scrcpy');
    this.bundledManifestPath = path.join(this.bundledToolsDir, 'sdk-manifest.json');

    this.managedRootDir = path.resolve(options.managedRootDir || path.join(os.tmpdir(), 'emudesk-sdk'));
    this.managedSdkDir = path.join(this.managedRootDir, 'android-sdk');
    this.managedScrcpyDir = path.join(this.managedRootDir, 'scrcpy');
    this.managedManifestPath = path.join(this.managedRootDir, 'sdk-manifest.json');

    this.env = options.env || process.env;
    this.platform = options.platform || process.platform;
    this.home = options.home || os.homedir();
    this.allowExternalSupplemental = options.allowExternalSupplemental !== false;
    this.runFn = options.runFn || run;
    this.fetchFn = options.fetchFn || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this.spawnFn = options.spawnFn || spawn;
    this.extractZipFn = options.extractZipFn || ((zipPath, destDir) => {
      fs.mkdirSync(destDir, { recursive: true });
      execFileSync('tar.exe', ['-xf', zipPath, '-C', destDir], { stdio: 'ignore' });
    });
    this.log = options.log || (() => {});

    this.initialized = false;
    this.lastIntegrity = null;
    this.lastStatus = null;
  }

  _readManifest(filePath = this.bundledManifestPath) {
    const candidate = fs.existsSync(filePath)
      ? filePath
      : fs.existsSync(this.managedManifestPath)
        ? this.managedManifestPath
        : null;
    if (!candidate) return null;
    try {
      return JSON.parse(fs.readFileSync(candidate, 'utf8'));
    } catch {
      return null;
    }
  }

  _ensureManagedSkeleton() {
    fs.mkdirSync(this.managedRootDir, { recursive: true });
    for (const sub of MANAGED_SDK_SUBDIRS) {
      fs.mkdirSync(path.join(this.managedSdkDir, sub), { recursive: true });
    }
    fs.mkdirSync(this.managedScrcpyDir, { recursive: true });
  }

  _isBundledComponentValid(componentId, manifest) {
    const comp = manifest?.components?.[componentId];
    if (!comp || !Array.isArray(comp.files) || comp.files.length === 0) return false;
    const baseDir = path.join(this.bundledToolsDir, comp.relativeRoot);
    return comp.files.every(f => {
      const target = path.join(baseDir, ...f.path.split('/'));
      if (!fs.existsSync(target)) return false;
      try {
        const { size, sha256 } = computeFileSha256(target);
        return size === f.size && sha256 === f.sha256;
      } catch {
        return false;
      }
    });
  }

  _syncDirSafely(srcDir, destDir) {
    if (!fs.existsSync(srcDir)) return;
    fs.mkdirSync(destDir, { recursive: true });
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
      const srcPath = path.join(srcDir, entry.name);
      const destPath = path.join(destDir, entry.name);
      if (entry.isDirectory()) {
        this._syncDirSafely(srcPath, destPath);
        continue;
      }
      if (!entry.isFile()) continue;
      if (fs.existsSync(destPath)) {
        try {
          const srcMeta = computeFileSha256(srcPath);
          const destMeta = computeFileSha256(destPath);
          if (srcMeta.size === destMeta.size && srcMeta.sha256 === destMeta.sha256) {
            continue;
          }
        } catch {
          // fall through to copy
        }
      }
      try {
        fs.copyFileSync(srcPath, destPath);
      } catch (err) {
        if ((err.code === 'EPERM' || err.code === 'EBUSY') && /^adb(\.exe)?$/i.test(entry.name)) {
          try {
            execFileSync(destPath, ['kill-server'], { windowsHide: true, timeout: 3000 });
          } catch {
            // ignore kill-server errors
          }
          if (this.platform === 'win32') {
            try {
              execFileSync('taskkill', ['/F', '/IM', 'adb.exe'], { windowsHide: true, timeout: 3000 });
            } catch {
              // ignore if not running
            }
          }
          fs.copyFileSync(srcPath, destPath);
        } else {
          throw err;
        }
      }
    }
  }

  _seedFromBundled(force = false) {
    const bundledManifest = this._readManifest(this.bundledManifestPath);
    const managedManifest = this._readManifest(this.managedManifestPath);
    const versionMismatch =
      Boolean(bundledManifest?.sdkVersion) &&
      managedManifest?.sdkVersion !== bundledManifest?.sdkVersion;

    const exe = this.platform === 'win32' ? '.exe' : '';
    const bundledPt = path.join(this.bundledSdkDir, 'platform-tools');
    const managedPt = path.join(this.managedSdkDir, 'platform-tools');
    const needsPt =
      force ||
      versionMismatch ||
      !fs.existsSync(path.join(managedPt, `adb${exe}`)) ||
      !fs.existsSync(path.join(managedPt, `fastboot${exe}`));

    if (fs.existsSync(bundledPt) && needsPt) {
      this._syncDirSafely(bundledPt, managedPt);
    }

    const bundledLicenses = path.join(this.bundledSdkDir, 'licenses');
    const managedLicenses = path.join(this.managedSdkDir, 'licenses');
    if (fs.existsSync(bundledLicenses) && (force || versionMismatch || !fs.existsSync(path.join(managedLicenses, 'README-LICENSES.txt')))) {
      this._syncDirSafely(bundledLicenses, managedLicenses);
    }

    const bundledLicenseDoc = path.join(this.bundledToolsDir, 'LICENSES-THIRD-PARTY.md');
    if (fs.existsSync(bundledLicenseDoc) && (force || versionMismatch || !fs.existsSync(path.join(this.managedRootDir, 'LICENSES-THIRD-PARTY.md')))) {
      fs.copyFileSync(bundledLicenseDoc, path.join(this.managedRootDir, 'LICENSES-THIRD-PARTY.md'));
    }

    const scrcpyExeName = this.platform === 'win32' ? 'scrcpy.exe' : 'scrcpy';
    const needsScrcpy =
      force ||
      versionMismatch ||
      !fs.existsSync(path.join(this.managedScrcpyDir, scrcpyExeName)) ||
      !fs.existsSync(path.join(this.managedScrcpyDir, 'scrcpy-server'));

    if (fs.existsSync(this.bundledScrcpyDir) && needsScrcpy) {
      this._syncDirSafely(this.bundledScrcpyDir, this.managedScrcpyDir);
    }

    if (bundledManifest && (force || versionMismatch || managedManifest?.generatedAt !== bundledManifest?.generatedAt || !fs.existsSync(this.managedManifestPath))) {
      fs.copyFileSync(this.bundledManifestPath, this.managedManifestPath);
    }
  }

  _findExternalSupplementalSdk() {
    if (!this.allowExternalSupplemental) return null;
    const externalOnly = sdkCandidates(this.env, this.platform, this.home, null).filter(
      p => path.resolve(p) !== path.resolve(this.managedSdkDir) && path.resolve(p) !== path.resolve(this.bundledSdkDir)
    );
    const exe = this.platform === 'win32' ? '.exe' : '';
    return externalOnly.find(p =>
      fs.existsSync(path.join(p, 'emulator', `emulator${exe}`)) ||
      fs.existsSync(path.join(p, 'system-images')) ||
      fs.existsSync(path.join(p, 'platforms')) ||
      fs.existsSync(path.join(p, 'build-tools')) ||
      fs.existsSync(path.join(p, 'platform-tools', `adb${exe}`))
    ) || null;
  }

  getSdkPath() {
    const opts = {
      managedSdkDir: this.managedSdkDir,
      bundledSdkDir: this.bundledSdkDir
    };
    const builtin = findSdk(this.env, this.platform, this.home, fs.existsSync, opts);
    if (builtin && (builtin === path.resolve(this.managedSdkDir) || builtin === path.resolve(this.bundledSdkDir))) {
      return builtin;
    }
    return this.allowExternalSupplemental ? builtin : null;
  }

  getResolvedPaths() {
    const sdkPath = this.getSdkPath();
    const supplementalSdk = this._findExternalSupplementalSdk();
    const scrcpyExeName = this.platform === 'win32' ? 'scrcpy.exe' : 'scrcpy';
    const scrcpyOptions = this.allowExternalSupplemental
      ? {
          managedScrcpyDir: this.managedScrcpyDir,
          bundledScrcpyDir: this.bundledScrcpyDir,
          env: this.env,
          platform: this.platform
        }
      : {
          managedScrcpyDir: this.managedScrcpyDir,
          bundledScrcpyDir: this.bundledScrcpyDir,
          env: {},
          platform: this.platform
        };

    const scrcpyExe = scrcpyCandidates(scrcpyOptions).find(candidate => {
      try {
        return fs.existsSync(candidate) && fs.statSync(candidate).isFile();
      } catch {
        return false;
      }
    }) || null;

    let scrcpyServer = null;
    if (scrcpyExe) {
      const candidateServer = path.join(path.dirname(scrcpyExe), 'scrcpy-server');
      if (fs.existsSync(candidateServer)) scrcpyServer = candidateServer;
    }
    if (!scrcpyServer) {
      const managedSrv = path.join(this.managedScrcpyDir, 'scrcpy-server');
      const bundledSrv = path.join(this.bundledScrcpyDir, 'scrcpy-server');
      scrcpyServer = fs.existsSync(managedSrv) ? managedSrv : fs.existsSync(bundledSrv) ? bundledSrv : null;
    }

    const resolvedTools = toolPaths(sdkPath, this.platform, {
      supplementalSdk: supplementalSdk || undefined,
      scrcpyExe,
      scrcpyServer
    });

    // Expose managed or bundled SDK path via child environment without mutating Windows system env
    const activeSdkRoot = sdkPath || (fs.existsSync(this.managedSdkDir) ? this.managedSdkDir : this.bundledSdkDir);
    return {
      sdkPath,
      managedSdkDir: this.managedSdkDir,
      bundledSdkDir: this.bundledSdkDir,
      supplementalSdkDir: supplementalSdk,
      scrcpyDir: scrcpyExe ? path.dirname(scrcpyExe) : (fs.existsSync(path.join(this.managedScrcpyDir, scrcpyExeName)) ? this.managedScrcpyDir : this.bundledScrcpyDir),
      tools: resolvedTools,
      childEnv: {
        ...this.env,
        ANDROID_SDK_ROOT: activeSdkRoot || '',
        ANDROID_HOME: activeSdkRoot || '',
        ...(resolvedTools.adb ? { ADB: resolvedTools.adb } : {})
      }
    };
  }

  getToolPath(name) {
    const resolved = this.getResolvedPaths();
    return resolved.tools[name] || null;
  }

  verifyIntegrity() {
    const manifest = this._readManifest();
    const checkedAt = new Date().toISOString();
    if (!manifest || !manifest.components) {
      const missingResult = {
        verified: false,
        status: 'manifest-missing',
        checkedFiles: 0,
        verifiedFiles: 0,
        missingFiles: ['sdk-manifest.json'],
        corruptedFiles: [],
        checkedAt,
        components: {}
      };
      this.lastIntegrity = missingResult;
      return missingResult;
    }

    const activePaths = this.getResolvedPaths();
    let checkedFiles = 0;
    let verifiedFiles = 0;
    const missingFiles = [];
    const corruptedFiles = [];
    const components = {};

    for (const compId of ['platform-tools', 'scrcpy']) {
      const comp = manifest.components[compId];
      if (!comp || !Array.isArray(comp.files)) continue;

      const useManaged = fs.existsSync(this.managedManifestPath) || fs.existsSync(path.join(this.managedSdkDir, 'platform-tools'));
      const compRoot = compId === 'platform-tools'
        ? path.join(useManaged ? this.managedSdkDir : (activePaths.sdkPath || this.managedSdkDir), 'platform-tools')
        : (fs.existsSync(this.managedScrcpyDir) && useManaged ? this.managedScrcpyDir : activePaths.scrcpyDir);

      let compMissing = 0;
      let compCorrupted = 0;
      for (const fileEntry of comp.files) {
        checkedFiles += 1;
        const absFile = path.join(compRoot, ...fileEntry.path.split('/'));
        if (!fs.existsSync(absFile)) {
          compMissing += 1;
          missingFiles.push(`${compId}/${fileEntry.path}`);
          continue;
        }
        try {
          const { size, sha256 } = computeFileSha256(absFile);
          if (size !== fileEntry.size || sha256 !== fileEntry.sha256) {
            compCorrupted += 1;
            corruptedFiles.push(`${compId}/${fileEntry.path}`);
          } else {
            verifiedFiles += 1;
          }
        } catch {
          compCorrupted += 1;
          corruptedFiles.push(`${compId}/${fileEntry.path}`);
        }
      }

      components[compId] = {
        totalFiles: comp.files.length,
        missing: compMissing,
        corrupted: compCorrupted,
        verified: compMissing === 0 && compCorrupted === 0
      };
    }

    const status = missingFiles.length === 0 && corruptedFiles.length === 0
      ? 'verified'
      : corruptedFiles.length > 0
        ? 'corrupted'
        : 'missing';

    const result = {
      verified: status === 'verified',
      status,
      checkedFiles,
      verifiedFiles,
      missingFiles,
      corruptedFiles,
      checkedAt,
      components
    };
    this.lastIntegrity = result;
    return result;
  }

  async initialize({ initAdb = true, verifyChecksums = true } = {}) {
    this._ensureManagedSkeleton();
    this._seedFromBundled(false);
    this.initialized = true;

    const integrity = verifyChecksums ? this.verifyIntegrity() : (this.lastIntegrity || null);
    if (initAdb) {
      const adb = this.getToolPath('adb');
      if (adb && fs.existsSync(adb)) {
        await this.runFn(adb, ['start-server'], { env: this.getResolvedPaths().childEnv }).catch(err => {
          this.log(`ADB background init note: ${err.message}`, 'warning');
        });
      }
    }

    const status = await this.getStatus({ verifyChecksums: false });
    if (integrity) status.integrity = integrity;
    return status;
  }

  async _downloadOfficialZip(url, zipDest) {
    if (!this.fetchFn) {
      throw new Error('Network fetch client unavailable for SDK repair download.');
    }
    const res = await this.fetchFn(url, { redirect: 'follow' });
    if (!res.ok) {
      throw new Error(`Failed downloading ${url} (HTTP ${res.status}).`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (!verifyZipHeader(buf)) {
      throw new Error(`Downloaded archive from ${url} is invalid or corrupted (missing ZIP header).`);
    }
    fs.writeFileSync(zipDest, buf);
    return buf;
  }

  async repairSdk({ allowNetworkFallback = true } = {}) {
    this._ensureManagedSkeleton();
    const adb = this.getToolPath('adb');
    if (adb && fs.existsSync(adb)) {
      await this.runFn(adb, ['kill-server'], { env: this.getResolvedPaths().childEnv }).catch(() => {});
      await new Promise(r => setTimeout(r, 250));
    }

    const manifest = this._readManifest();
    const bundledPtOk = this._isBundledComponentValid('platform-tools', manifest);
    const bundledScrcpyOk = this._isBundledComponentValid('scrcpy', manifest);

    // Clean repair from bundled verified store using staged atomic directory swap
    if (bundledPtOk) {
      this._atomicReplaceDir(
        path.join(this.bundledSdkDir, 'platform-tools'),
        path.join(this.managedSdkDir, 'platform-tools')
      );
    }
    if (bundledScrcpyOk) {
      this._atomicReplaceDir(this.bundledScrcpyDir, this.managedScrcpyDir);
    }
    this._seedFromBundled(false);

    // If local bundled source was corrupted/missing on disk, recover cleanly via official HTTPS archives
    let integrity = this.verifyIntegrity();
    if (!integrity.verified && allowNetworkFallback && this.fetchFn) {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'emudesk-sdk-repair-'));
      try {
        if (!integrity.components['platform-tools']?.verified) {
          const ptZip = path.join(tmpDir, 'platform-tools.zip');
          await this._downloadOfficialZip(PLATFORM_TOOLS_URL, ptZip);
          const ptExtract = path.join(tmpDir, 'pt');
          this.extractZipFn(ptZip, ptExtract);
          const extractedPt = path.join(ptExtract, 'platform-tools');
          if (!fs.existsSync(path.join(extractedPt, this.platform === 'win32' ? 'adb.exe' : 'adb'))) {
            throw new Error('Downloaded platform-tools archive did not contain adb binary.');
          }
          const ptTarget = path.join(this.managedSdkDir, 'platform-tools');
          fs.rmSync(ptTarget, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
          fs.cpSync(extractedPt, ptTarget, { recursive: true, force: true });
        }
        if (!integrity.components.scrcpy?.verified) {
          const scZip = path.join(tmpDir, 'scrcpy.zip');
          await this._downloadOfficialZip(SCRCPY_URL, scZip);
          const scExtract = path.join(tmpDir, 'sc');
          this.extractZipFn(scZip, scExtract);
          const entries = fs.readdirSync(scExtract, { withFileTypes: true }).filter(d => d.isDirectory());
          const srcSc = entries.length ? path.join(scExtract, entries[0].name) : scExtract;
          if (!fs.existsSync(path.join(srcSc, this.platform === 'win32' ? 'scrcpy.exe' : 'scrcpy'))) {
            throw new Error('Downloaded scrcpy archive did not contain scrcpy executable.');
          }
          fs.rmSync(this.managedScrcpyDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
          fs.cpSync(srcSc, this.managedScrcpyDir, { recursive: true, force: true });
        }
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
      integrity = this.verifyIntegrity();
    }

    const newAdb = this.getToolPath('adb');
    if (newAdb && fs.existsSync(newAdb)) {
      await this.runFn(newAdb, ['start-server'], { env: this.getResolvedPaths().childEnv }).catch(() => {});
    }

    const status = await this.getStatus({ verifyChecksums: false });
    status.integrity = integrity;
    return status;
  }

  async installOptionalSdk(options = {}) {
    if (options.acceptLicense !== true) {
      throw new Error('Explicit user license consent (acceptLicense=true) is required before downloading Android SDK packages.');
    }
    const requested = Array.isArray(options.packages) && options.packages.length > 0
      ? options.packages.map(String)
      : ['emulator', 'platforms;android-35', 'build-tools;35.0.0', 'system-images;android-35;google_apis;x86_64'];

    for (const pkg of requested) {
      if (pkg.includes('google_apis_playstore')) {
        throw new Error('Proprietary Google Play system images cannot be auto-installed by SDK repair.');
      }
      if (!/^[a-zA-Z0-9_;.-]{3,120}$/.test(pkg)) {
        throw new Error(`Invalid SDK package identifier: ${pkg}`);
      }
    }

    this._ensureManagedSkeleton();
    const resolved = this.getResolvedPaths();
    let sdkmanagerPath = fs.existsSync(resolved.tools.sdkmanager || '') ? resolved.tools.sdkmanager : null;

    if (!sdkmanagerPath || !sdkmanagerPath.startsWith(this.managedSdkDir)) {
      if (!this.fetchFn) {
        throw new Error('Network client unavailable to fetch official Android Command-Line Tools.');
      }
      options.onProgress?.('Fetching official Google Android SDK Repository index...');
      const xmlRes = await this.fetchFn(ANDROID_REPO_XML_URL, { redirect: 'follow' });
      if (!xmlRes.ok) {
        throw new Error(`Failed reading Android SDK repository (HTTP ${xmlRes.status}).`);
      }
      const xmlText = await xmlRes.text();
      const cmdInfo = parseLatestWindowsCmdlineToolsFromRepoXml(xmlText);
      if (!cmdInfo) {
        throw new Error('Could not locate Windows Command-Line Tools in official Android repository.');
      }

      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'emudesk-cmdline-'));
      try {
        options.onProgress?.('Downloading official Android Command-Line Tools...');
        const zipPath = path.join(tmpDir, 'cmdline-tools.zip');
        const zipBuf = await this._downloadOfficialZip(cmdInfo.url, zipPath);
        if (cmdInfo.sha1) {
          const actualSha1 = crypto.createHash('sha1').update(zipBuf).digest('hex').toLowerCase();
          if (actualSha1 !== cmdInfo.sha1) {
            throw new Error(`Command-line tools checksum mismatch (expected ${cmdInfo.sha1}, got ${actualSha1}).`);
          }
        }
        const extractDir = path.join(tmpDir, 'extract');
        this.extractZipFn(zipPath, extractDir);
        const extractedInner = path.join(extractDir, 'cmdline-tools');
        const targetLatest = path.join(this.managedSdkDir, 'cmdline-tools', 'latest');
        fs.rmSync(targetLatest, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
        fs.mkdirSync(path.dirname(targetLatest), { recursive: true });
        fs.cpSync(fs.existsSync(extractedInner) ? extractedInner : extractDir, targetLatest, { recursive: true, force: true });
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }

      sdkmanagerPath = this.getResolvedPaths().tools.sdkmanager;
    }

    if (!sdkmanagerPath || !fs.existsSync(sdkmanagerPath)) {
      throw new Error('Android SDK Command-Line Tools (sdkmanager) unavailable after setup.');
    }

    options.onProgress?.(`Installing optional SDK packages (${requested.join(', ')})...`);
    const useCmd = this.platform === 'win32' && /\.(bat|cmd)$/i.test(sdkmanagerPath);
    const pkgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'emudesk-sdk-pkgs-'));
    const pkgFile = path.join(pkgDir, 'packages.txt');
    fs.writeFileSync(pkgFile, requested.join('\n') + '\n', 'utf8');

    const bin = useCmd ? 'cmd.exe' : sdkmanagerPath;
    const args = useCmd
      ? ['/d', '/s', '/c', sdkmanagerPath, `--sdk_root=${this.managedSdkDir}`, `--package_file=${pkgFile}`]
      : [`--sdk_root=${this.managedSdkDir}`, `--package_file=${pkgFile}`];

    try {
      await new Promise((resolve, reject) => {
        const child = this.spawnFn(bin, args, {
          windowsHide: true,
          env: this.getResolvedPaths().childEnv,
          stdio: ['pipe', 'pipe', 'pipe']
        });
        let errBuf = '';
        child.stdout?.on('data', d => {
          const line = String(d).trim();
          if (line) options.onProgress?.(line.slice(-140));
        });
        child.stderr?.on('data', d => {
          errBuf += String(d);
        });
        child.on('error', reject);
        // Confirm user-consented standard Android SDK license prompts via stdin
        try {
          for (let i = 0; i < 16; i++) child.stdin?.write('y\n');
          child.stdin?.end();
        } catch {
          /* ignore broken pipe */
        }
        child.on('close', code => {
          if (code === 0) resolve();
          else reject(new Error(errBuf.trim() || `sdkmanager exited with code ${code}`));
        });
      });
    } finally {
      fs.rmSync(pkgDir, { recursive: true, force: true });
    }

    return this.getStatus({ verifyChecksums: true });
  }

  async getStatus({ verifyChecksums = false } = {}) {
    const manifest = this._readManifest();
    const resolved = this.getResolvedPaths();
    const tools = resolved.tools;
    const childEnv = resolved.childEnv;

    const adbExists = Boolean(tools.adb && fs.existsSync(tools.adb));
    const fastbootExists = Boolean(tools.fastboot && fs.existsSync(tools.fastboot));
    const scrcpyExists = Boolean(tools.scrcpy && fs.existsSync(tools.scrcpy));
    const scrcpyServerExists = Boolean(tools.scrcpyServer && fs.existsSync(tools.scrcpyServer));
    const emulatorExists = Boolean(tools.emulator && fs.existsSync(tools.emulator));
    const cmdlineExists = Boolean(tools.sdkmanager && fs.existsSync(tools.sdkmanager));

    let adbVersion = 'Not installed';
    if (adbExists) {
      try {
        const res = await this.runFn(tools.adb, ['version'], { env: childEnv });
        const m = res.stdout.match(/^Version\s+([^\r\n]+)/im) || res.stdout.match(/Android Debug Bridge version\s+([^\r\n]+)/i);
        adbVersion = m ? m[1].trim() : res.stdout.split(/\r?\n/)[0] || 'Installed';
      } catch {
        adbVersion = 'Detected (unable to query version)';
      }
    }

    let scrcpyVersion = 'Not installed';
    if (scrcpyExists) {
      try {
        const res = await this.runFn(tools.scrcpy, ['--version'], { env: childEnv });
        const m = res.stdout.match(/scrcpy\s+([^\s\r\n]+)/i);
        scrcpyVersion = m ? m[1].trim() : '3.1';
      } catch {
        scrcpyVersion = manifest?.components?.scrcpy?.version || '3.1';
      }
    }

    let emulatorVersion = 'Not installed (Optional)';
    if (emulatorExists) {
      try {
        const res = await this.runFn(tools.emulator, ['-version'], { env: childEnv });
        const m = res.stdout.match(/Android emulator version\s+([^\r\n]+)/i);
        emulatorVersion = m ? m[1].trim() : res.stdout.split(/\r?\n/)[0] || 'Installed';
      } catch {
        emulatorVersion = 'Detected';
      }
    }

    const optRoot = resolved.supplementalSdkDir && !fs.existsSync(path.join(this.managedSdkDir, 'platforms'))
      ? resolved.supplementalSdkDir
      : (resolved.sdkPath || this.managedSdkDir);

    const platforms = [
      ...new Set([
        ...listInstalledDirVersions(this.managedSdkDir, 'platforms'),
        ...listInstalledDirVersions(optRoot, 'platforms')
      ])
    ];
    const buildTools = [
      ...new Set([
        ...listInstalledDirVersions(this.managedSdkDir, 'build-tools'),
        ...listInstalledDirVersions(optRoot, 'build-tools')
      ])
    ];
    const systemImages = [
      ...listInstalledSystemImages(this.managedSdkDir),
      ...(optRoot && optRoot !== this.managedSdkDir ? listInstalledSystemImages(optRoot) : [])
    ];
    const uniqueImages = [];
    const seenPkg = new Set();
    for (const img of systemImages) {
      if (!seenPkg.has(img.packageName)) {
        seenPkg.add(img.packageName);
        uniqueImages.push(img);
      }
    }

    const integrity = verifyChecksums
      ? this.verifyIntegrity()
      : (this.lastIntegrity || this.verifyIntegrity());

    const runtimeDeps = this.validateRuntimeDependencies();
    const storage = this.getStorageUsage();
    const { totalBytes, platformToolsBytes, scrcpyBytes, optionalBytes, managedSdkBytes } = storage;

    const mandatoryReady = adbExists && scrcpyExists && scrcpyServerExists;
    const offlineReady = Boolean(mandatoryReady && integrity.verified && runtimeDeps.valid);
    const ready = offlineReady;

    let recoveryHint = null;
    if (!mandatoryReady) {
      recoveryHint = 'Mandatory built-in SDK files are missing. Click "Repair SDK" in Android SDK Center to restore them automatically.';
    } else if (!integrity.verified) {
      recoveryHint = `SDK integrity check detected ${integrity.missingFiles.length} missing and ${integrity.corruptedFiles.length} modified file(s). Click "Repair SDK" to restore checksum-verified binaries.`;
    }

    const components = [
      {
        id: 'platform-tools',
        name: 'Android SDK Platform-Tools (ADB & Fastboot)',
        mandatory: true,
        installed: adbExists && fastbootExists,
        healthy: adbExists && fastbootExists && Boolean(integrity.components['platform-tools']?.verified),
        version: adbVersion,
        source: resolved.sdkPath === this.bundledSdkDir ? 'Built-in (Read-Only)' : resolved.sdkPath === this.managedSdkDir ? 'Built-in Managed' : 'External SDK',
        sizeBytes: platformToolsBytes,
        license: manifest?.components?.['platform-tools']?.license || 'Apache-2.0'
      },
      {
        id: 'scrcpy',
        name: 'scrcpy Video & Input Server',
        mandatory: true,
        installed: scrcpyExists && scrcpyServerExists,
        healthy: scrcpyExists && scrcpyServerExists && Boolean(integrity.components.scrcpy?.verified),
        version: scrcpyVersion,
        source: resolved.scrcpyDir === this.bundledScrcpyDir ? 'Built-in' : 'Built-in Managed',
        sizeBytes: scrcpyBytes,
        license: manifest?.components?.scrcpy?.license || 'Apache-2.0'
      },
      {
        id: 'emulator',
        name: 'Android Emulator Runtime',
        mandatory: false,
        installed: emulatorExists,
        healthy: emulatorExists,
        version: emulatorVersion,
        source: emulatorExists
          ? (tools.emulator?.startsWith(this.managedSdkDir) ? 'Managed Optional' : 'Existing Local SDK')
          : 'Not installed',
        sizeBytes: emulatorExists ? getDirSizeBytes(path.dirname(tools.emulator)) : 0,
        license: 'Official Google Android SDK'
      },
      {
        id: 'cmdline-tools',
        name: 'Android Command-Line Tools (sdkmanager / avdmanager)',
        mandatory: false,
        installed: cmdlineExists,
        healthy: cmdlineExists,
        version: cmdlineExists ? 'Installed' : 'Not installed',
        source: cmdlineExists
          ? (tools.sdkmanager?.startsWith(this.managedSdkDir) ? 'Managed Optional' : 'Existing Local SDK')
          : 'Not installed',
        sizeBytes: getDirSizeBytes(path.join(optRoot || this.managedSdkDir, 'cmdline-tools')),
        license: 'Official Google Android SDK'
      },
      {
        id: 'platforms',
        name: 'Android SDK Platforms',
        mandatory: false,
        installed: platforms.length > 0,
        healthy: platforms.length > 0,
        version: platforms.length > 0 ? platforms.join(', ') : 'None installed',
        source: platforms.length > 0 ? 'Installed' : 'Not installed',
        sizeBytes: getDirSizeBytes(path.join(optRoot || this.managedSdkDir, 'platforms')),
        license: 'Official Google Android SDK'
      },
      {
        id: 'build-tools',
        name: 'Android SDK Build-Tools (aapt)',
        mandatory: false,
        installed: buildTools.length > 0,
        healthy: buildTools.length > 0,
        version: buildTools.length > 0 ? buildTools.join(', ') : 'None installed',
        source: buildTools.length > 0 ? 'Installed' : 'Not installed',
        sizeBytes: getDirSizeBytes(path.join(optRoot || this.managedSdkDir, 'build-tools')),
        license: 'Official Google Android SDK'
      },
      {
        id: 'system-images',
        name: 'AVD System Images',
        mandatory: false,
        installed: uniqueImages.length > 0,
        healthy: uniqueImages.length > 0,
        version: uniqueImages.length > 0 ? `${uniqueImages.length} image(s)` : 'None installed',
        source: uniqueImages.length > 0 ? 'Installed' : 'Optional (User / Official Repo)',
        sizeBytes: 0,
        license: 'Official Android SDK (Google Play images excluded from installer)'
      }
    ];

    const summary = {
      ready,
      offlineReady,
      mandatoryReady,
      statusLabel: ready ? 'Built-in Android SDK — Ready' : 'Built-in Android SDK — Attention Needed',
      sdkVersion: manifest?.sdkVersion || '37.0.3',
      adbVersion,
      scrcpyVersion,
      fastbootAvailable: fastbootExists,
      emulatorVersion,
      emulatorAvailable: emulatorExists,
      cmdlineToolsAvailable: cmdlineExists,
      platforms,
      buildTools,
      systemImages: uniqueImages,
      sdkPath: resolved.sdkPath,
      managedSdkDir: this.managedSdkDir,
      bundledSdkDir: this.bundledSdkDir,
      supplementalSdkDir: resolved.supplementalSdkDir,
      storage: {
        totalBytes,
        platformToolsBytes,
        scrcpyBytes,
        optionalBytes,
        managedSdkBytes
      },
      runtimeDependencies: runtimeDeps,
      integrity,
      components,
      recoveryHint
    };
    this.lastStatus = summary;
    return summary;
  }

  _atomicReplaceDir(srcDir, destDir) {
    const parent = path.dirname(destDir);
    fs.mkdirSync(parent, { recursive: true });
    const stageDir = path.join(parent, `.tmp-${path.basename(destDir)}-${Date.now()}`);
    fs.rmSync(stageDir, { recursive: true, force: true });
    fs.cpSync(srcDir, stageDir, { recursive: true, force: true });
    try {
      fs.rmSync(destDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
      fs.renameSync(stageDir, destDir);
    } catch (err) {
      if (err.code === 'EPERM' || err.code === 'EBUSY') {
        this._syncDirSafely(stageDir, destDir);
        fs.rmSync(stageDir, { recursive: true, force: true });
      } else {
        throw err;
      }
    }
  }

  validateRuntimeDependencies() {
    const resolved = this.getResolvedPaths();
    const manifest = this._readManifest();
    const useManaged = fs.existsSync(this.managedManifestPath) || fs.existsSync(path.join(this.managedSdkDir, 'platform-tools'));
    const ptDir = path.join(useManaged ? this.managedSdkDir : (resolved.sdkPath || this.managedSdkDir), 'platform-tools');
    const scDir = fs.existsSync(this.managedScrcpyDir) && useManaged ? this.managedScrcpyDir : resolved.scrcpyDir;

    const ptManifestSet = manifest?.components?.['platform-tools']?.files
      ? new Set(manifest.components['platform-tools'].files.map(f => f.path))
      : null;
    const scManifestSet = manifest?.components?.scrcpy?.files
      ? new Set(manifest.components.scrcpy.files.map(f => f.path))
      : null;

    const ptAll = this.platform === 'win32'
      ? ['adb.exe', 'fastboot.exe', 'AdbWinApi.dll', 'AdbWinUsbApi.dll']
      : ['adb', 'fastboot'];
    const scAll = this.platform === 'win32'
      ? ['scrcpy.exe', 'scrcpy-server', 'SDL2.dll', 'avcodec-61.dll', 'avformat-61.dll', 'avutil-59.dll', 'swresample-5.dll', 'libusb-1.0.dll']
      : ['scrcpy', 'scrcpy-server'];

    const ptCore = new Set(this.platform === 'win32' ? ['adb.exe', 'fastboot.exe'] : ['adb', 'fastboot']);
    const scCore = new Set(this.platform === 'win32' ? ['scrcpy.exe', 'scrcpy-server'] : ['scrcpy', 'scrcpy-server']);

    const ptReq = ptAll.filter(rel => ptCore.has(rel) || !ptManifestSet || ptManifestSet.has(rel));
    const scReq = scAll.filter(rel => scCore.has(rel) || !scManifestSet || scManifestSet.has(rel));

    const missing = [];
    const present = [];
    for (const rel of ptReq) {
      const full = path.join(ptDir, rel);
      if (fs.existsSync(full)) present.push(`platform-tools/${rel}`);
      else missing.push(`platform-tools/${rel}`);
    }
    for (const rel of scReq) {
      const full = path.join(scDir, rel);
      if (fs.existsSync(full)) present.push(`scrcpy/${rel}`);
      else missing.push(`scrcpy/${rel}`);
    }

    return {
      valid: missing.length === 0,
      checkedCount: ptReq.length + scReq.length,
      missing,
      present
    };
  }

  getStorageUsage() {
    const resolved = this.getResolvedPaths();
    const platformToolsBytes = getDirSizeBytes(path.join(resolved.sdkPath || this.managedSdkDir, 'platform-tools'));
    const scrcpyBytes = getDirSizeBytes(resolved.scrcpyDir);
    const managedSdkBytes = getDirSizeBytes(this.managedSdkDir) + getDirSizeBytes(this.managedScrcpyDir);
    const optionalBytes =
      getDirSizeBytes(path.join(this.managedSdkDir, 'emulator')) +
      getDirSizeBytes(path.join(this.managedSdkDir, 'cmdline-tools')) +
      getDirSizeBytes(path.join(this.managedSdkDir, 'platforms')) +
      getDirSizeBytes(path.join(this.managedSdkDir, 'build-tools')) +
      getDirSizeBytes(path.join(this.managedSdkDir, 'system-images'));

    return {
      totalBytes: managedSdkBytes || (platformToolsBytes + scrcpyBytes),
      platformToolsBytes,
      scrcpyBytes,
      optionalBytes,
      managedSdkBytes
    };
  }

  async initializeBundledSdk(options = {}) {
    return this.initialize(options);
  }

  verifySdkIntegrity() {
    return this.verifyIntegrity();
  }

  async repairSdkFromBundle() {
    return this.repairSdk({ allowNetworkFallback: false });
  }

  async detectSdkComponents() {
    const status = await this.getStatus({ verifyChecksums: false });
    return status.components;
  }

  async getInstalledVersions() {
    const status = await this.getStatus({ verifyChecksums: false });
    return {
      sdkVersion: status.sdkVersion,
      adbVersion: status.adbVersion,
      scrcpyVersion: status.scrcpyVersion,
      fastbootAvailable: status.fastbootAvailable,
      emulatorVersion: status.emulatorVersion,
      platforms: status.platforms,
      buildTools: status.buildTools
    };
  }

  verifyOptionalComponents() {
    const resolved = this.getResolvedPaths();
    const checks = {
      emulator: Boolean(resolved.tools.emulator && fs.existsSync(resolved.tools.emulator)),
      cmdlineTools: Boolean(resolved.tools.sdkmanager && fs.existsSync(resolved.tools.sdkmanager)),
      platforms: listInstalledDirVersions(this.managedSdkDir, 'platforms').length > 0,
      buildTools: listInstalledDirVersions(this.managedSdkDir, 'build-tools').length > 0,
      systemImages: listInstalledSystemImages(this.managedSdkDir).length > 0
    };
    const missing = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    return {
      ready: missing.length === 0,
      checks,
      missing
    };
  }

  async getSdkHealth() {
    const status = await this.getStatus({ verifyChecksums: true });
    return {
      healthy: Boolean(status.ready && status.runtimeDependencies?.valid),
      offlineReady: Boolean(status.offlineReady),
      ready: Boolean(status.ready),
      statusLabel: status.statusLabel,
      integrity: status.integrity,
      runtimeDependencies: status.runtimeDependencies,
      storage: status.storage,
      recoveryHint: status.recoveryHint
    };
  }
}

module.exports = {
  BuiltInSdkService,
  computeFileSha256,
  getDirSizeBytes,
  parseLatestWindowsCmdlineToolsFromRepoXml,
  MANAGED_SDK_SUBDIRS
};
