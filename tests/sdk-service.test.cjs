const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');

const {
  BuiltInSdkService,
  computeFileSha256,
  parseLatestWindowsCmdlineToolsFromRepoXml
} = require('../electron/sdk-service.cjs');

function writeWithSha(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(content);
  fs.writeFileSync(filePath, buf);
  return computeFileSha256(filePath);
}

function createFakeBundle(rootDir, { sdkVersion = '37.0.3', generatedAt = '2026-12-16T00:00:00.000Z' } = {}) {
  const ptFiles = [
    { rel: 'adb.exe', data: 'fake-adb-binary-' + sdkVersion },
    { rel: 'fastboot.exe', data: 'fake-fastboot-binary-' + sdkVersion },
    { rel: 'AdbWinApi.dll', data: 'fake-winapi-dll' }
  ];
  const scFiles = [
    { rel: 'scrcpy.exe', data: 'fake-scrcpy-binary-' + sdkVersion },
    { rel: 'scrcpy-server', data: 'fake-scrcpy-server-jar' }
  ];

  const ptEntries = ptFiles.map(item => {
    const abs = path.join(rootDir, 'android-sdk', 'platform-tools', item.rel);
    const meta = writeWithSha(abs, item.data);
    return { path: item.rel, ...meta };
  });
  const scEntries = scFiles.map(item => {
    const abs = path.join(rootDir, 'scrcpy', item.rel);
    const meta = writeWithSha(abs, item.data);
    return { path: item.rel, ...meta };
  });

  writeWithSha(path.join(rootDir, 'android-sdk', 'licenses', 'README-LICENSES.txt'), 'Apache-2.0 License');
  writeWithSha(path.join(rootDir, 'LICENSES-THIRD-PARTY.md'), '# Third-party licenses\n');

  const manifest = {
    schemaVersion: 1,
    generatedAt,
    platform: 'win32-x64',
    sdkVersion,
    components: {
      'platform-tools': {
        id: 'platform-tools',
        name: 'Android SDK Platform-Tools',
        version: sdkVersion,
        mandatory: true,
        bundled: true,
        license: 'Apache-2.0',
        relativeRoot: 'android-sdk/platform-tools',
        files: ptEntries
      },
      scrcpy: {
        id: 'scrcpy',
        name: 'scrcpy',
        version: '3.1',
        mandatory: true,
        bundled: true,
        license: 'Apache-2.0',
        relativeRoot: 'scrcpy',
        files: scEntries
      }
    }
  };
  fs.writeFileSync(path.join(rootDir, 'sdk-manifest.json'), JSON.stringify(manifest, null, 2));
  return manifest;
}

function createMockRun(calls = []) {
  return async (file, args, options) => {
    calls.push({ file, args, env: options?.env });
    if (args[0] === 'version') {
      return { stdout: 'Android Debug Bridge version 1.0.41\nVersion 37.0.3-16887417', stderr: '' };
    }
    if (args[0] === '--version') {
      return { stdout: 'scrcpy 3.1 <https://github.com/Genymobile/scrcpy>', stderr: '' };
    }
    if (args[0] === '-version') {
      return { stdout: 'Android emulator version 35.1.0.0', stderr: '' };
    }
    return { stdout: '', stderr: '' };
  };
}

test('BuiltInSdkService initializes zero-setup SDK on clean machine with no external SDK', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'emudesk-sdk-clean-'));
  try {
    const bundled = path.join(tempRoot, 'bundled');
    const managed = path.join(tempRoot, 'managed');
    createFakeBundle(bundled);

    const runCalls = [];
    const service = new BuiltInSdkService({
      bundledToolsDir: bundled,
      managedRootDir: managed,
      env: {},
      platform: 'win32',
      home: tempRoot,
      allowExternalSupplemental: false,
      runFn: createMockRun(runCalls)
    });

    const status = await service.initialize({ initAdb: true, verifyChecksums: true });
    assert.equal(status.ready, true);
    assert.equal(status.mandatoryReady, true);
    assert.equal(status.statusLabel, 'Built-in Android SDK — Ready');
    assert.equal(status.integrity.verified, true);
    assert.equal(status.integrity.verifiedFiles, 5);
    assert.equal(status.adbVersion, '37.0.3-16887417');
    assert.equal(status.scrcpyVersion, '3.1');
    assert.equal(status.supplementalSdkDir, null);

    // Must copy tools into managed writable directory and expose env internally
    assert.ok(fs.existsSync(path.join(managed, 'android-sdk', 'platform-tools', 'adb.exe')));
    assert.ok(fs.existsSync(path.join(managed, 'scrcpy', 'scrcpy-server')));
    assert.ok(fs.existsSync(path.join(managed, 'android-sdk', 'licenses', 'README-LICENSES.txt')));

    const resolved = service.getResolvedPaths();
    assert.equal(resolved.childEnv.ANDROID_SDK_ROOT, path.join(managed, 'android-sdk'));
    assert.equal(resolved.childEnv.ANDROID_HOME, path.join(managed, 'android-sdk'));
    assert.equal(resolved.childEnv.ADB, path.join(managed, 'android-sdk', 'platform-tools', 'adb.exe'));

    // Verified initialize invoked `adb start-server`
    assert.ok(runCalls.some(c => c.args[0] === 'start-server'));
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('BuiltInSdkService detects missing/corrupted files and repairs cleanly from bundle', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'emudesk-sdk-repair-'));
  try {
    const bundled = path.join(tempRoot, 'bundled');
    const managed = path.join(tempRoot, 'managed');
    createFakeBundle(bundled);

    const service = new BuiltInSdkService({
      bundledToolsDir: bundled,
      managedRootDir: managed,
      env: {},
      platform: 'win32',
      home: tempRoot,
      allowExternalSupplemental: false,
      runFn: createMockRun()
    });
    await service.initialize({ initAdb: false, verifyChecksums: true });

    // Simulate missing adb.exe and corrupted scrcpy-server
    fs.rmSync(path.join(managed, 'android-sdk', 'platform-tools', 'adb.exe'));
    fs.writeFileSync(path.join(managed, 'scrcpy', 'scrcpy-server'), 'CORRUPTED-BYTES');

    const bad = service.verifyIntegrity();
    assert.equal(bad.verified, false);
    assert.equal(bad.status, 'corrupted');
    assert.ok(bad.missingFiles.includes('platform-tools/adb.exe'));
    assert.ok(bad.corruptedFiles.includes('scrcpy/scrcpy-server'));

    const brokenStatus = await service.getStatus({ verifyChecksums: false });
    assert.equal(brokenStatus.ready, false);
    assert.match(brokenStatus.recoveryHint, /Repair SDK/i);

    const repaired = await service.repairSdk({ allowNetworkFallback: false });
    assert.equal(repaired.ready, true);
    assert.equal(repaired.integrity.verified, true);
    assert.equal(repaired.integrity.missingFiles.length, 0);
    assert.equal(repaired.integrity.corruptedFiles.length, 0);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('BuiltInSdkService falls back to verified network archive repair when bundled files are missing', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'emudesk-sdk-netrepair-'));
  try {
    const bundled = path.join(tempRoot, 'bundled');
    const managed = path.join(tempRoot, 'managed');
    createFakeBundle(bundled);

    // Damage both managed AND bundled adb.exe so bundled repair alone cannot succeed
    const service = new BuiltInSdkService({
      bundledToolsDir: bundled,
      managedRootDir: managed,
      env: {},
      platform: 'win32',
      home: tempRoot,
      allowExternalSupplemental: false,
      runFn: createMockRun(),
      fetchFn: async () => {
        const zipBuf = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]);
        return {
          ok: true,
          status: 200,
          // PK\x03\x04 ZIP magic header (slice exact slab region)
          arrayBuffer: async () => zipBuf.buffer.slice(zipBuf.byteOffset, zipBuf.byteOffset + zipBuf.byteLength)
        };
      },
      extractZipFn: (_zipPath, destDir) => {
        // Restore official files from expected fixture bytes
        const ptDir = path.join(destDir, 'platform-tools');
        fs.mkdirSync(ptDir, { recursive: true });
        fs.writeFileSync(path.join(ptDir, 'adb.exe'), 'fake-adb-binary-37.0.3');
        fs.writeFileSync(path.join(ptDir, 'fastboot.exe'), 'fake-fastboot-binary-37.0.3');
        fs.writeFileSync(path.join(ptDir, 'AdbWinApi.dll'), 'fake-winapi-dll');
      }
    });

    await service.initialize({ initAdb: false, verifyChecksums: true });
    fs.writeFileSync(path.join(bundled, 'android-sdk', 'platform-tools', 'adb.exe'), 'BROKEN-BUNDLE');
    fs.rmSync(path.join(managed, 'android-sdk', 'platform-tools', 'adb.exe'));

    const repaired = await service.repairSdk({ allowNetworkFallback: true });
    assert.equal(repaired.ready, true);
    assert.equal(repaired.integrity.verified, true);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('BuiltInSdkService upgrades bundled core binaries cleanly while preserving optional platforms', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'emudesk-sdk-upgrade-'));
  try {
    const bundled = path.join(tempRoot, 'bundled');
    const managed = path.join(tempRoot, 'managed');
    createFakeBundle(bundled, { sdkVersion: '37.0.0', generatedAt: '2026-01-01T00:00:00.000Z' });

    const s1 = new BuiltInSdkService({
      bundledToolsDir: bundled,
      managedRootDir: managed,
      env: {},
      platform: 'win32',
      home: tempRoot,
      allowExternalSupplemental: false,
      runFn: createMockRun()
    });
    await s1.initialize({ initAdb: false, verifyChecksums: true });

    // Simulate user having previously installed optional platform & custom marker
    const optionalPlatformDir = path.join(managed, 'android-sdk', 'platforms', 'android-35');
    fs.mkdirSync(optionalPlatformDir, { recursive: true });
    fs.writeFileSync(path.join(optionalPlatformDir, 'source.properties'), 'Pkg.Revision=1');

    // Now simulate app upgrade bundling 37.0.3
    createFakeBundle(bundled, { sdkVersion: '37.0.3', generatedAt: '2026-12-16T00:00:00.000Z' });
    const s2 = new BuiltInSdkService({
      bundledToolsDir: bundled,
      managedRootDir: managed,
      env: {},
      platform: 'win32',
      home: tempRoot,
      allowExternalSupplemental: false,
      runFn: createMockRun()
    });
    const statusAfter = await s2.initialize({ initAdb: false, verifyChecksums: true });
    assert.equal(statusAfter.ready, true);
    assert.equal(statusAfter.sdkVersion, '37.0.3');
    assert.equal(statusAfter.integrity.verified, true);
    // Optional data preserved across upgrade
    assert.ok(fs.existsSync(path.join(optionalPlatformDir, 'source.properties')));
    assert.deepEqual(statusAfter.platforms, ['android-35']);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('parseLatestWindowsCmdlineToolsFromRepoXml extracts newest Windows command-line tools package', () => {
  const sampleXml = `
    <sdk:sdk-repository>
      <remotePackage path="cmdline-tools;12.0">
        <archives>
          <archive>
            <complete>
              <checksum>aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa</checksum>
              <url>commandlinetools-win-11076708_latest.zip</url>
            </complete>
            <host-os>windows</host-os>
          </archive>
        </archives>
      </remotePackage>
      <remotePackage path="cmdline-tools;16.0">
        <archives>
          <archive>
            <complete>
              <checksum>BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB</checksum>
              <url>commandlinetools-win-12700392_latest.zip</url>
            </complete>
            <host-os>windows</host-os>
          </archive>
        </archives>
      </remotePackage>
    </sdk:sdk-repository>
  `;
  const parsed = parseLatestWindowsCmdlineToolsFromRepoXml(sampleXml);
  assert.ok(parsed);
  assert.equal(parsed.version, '16.0');
  assert.equal(parsed.sha1, 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  assert.equal(parsed.url, 'https://dl.google.com/android/repository/commandlinetools-win-12700392_latest.zip');
});

test('installOptionalSdk requires explicit consent, blocks Play Store system images, and provisions optional SDK', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'emudesk-sdk-optional-'));
  try {
    const bundled = path.join(tempRoot, 'bundled');
    const managed = path.join(tempRoot, 'managed');
    createFakeBundle(bundled);

    const zipBytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x01, 0x02, 0x03]);
    const zipSha1 = crypto.createHash('sha1').update(zipBytes).digest('hex');
    const repoXml = `<remotePackage path="cmdline-tools;16.0"><archives><archive><complete><checksum>${zipSha1}</checksum><url>commandlinetools-win-12700392_latest.zip</url></complete><host-os>windows</host-os></archive></archives></remotePackage>`;

    const service = new BuiltInSdkService({
      bundledToolsDir: bundled,
      managedRootDir: managed,
      env: {},
      platform: 'win32',
      home: tempRoot,
      allowExternalSupplemental: false,
      runFn: createMockRun(),
      fetchFn: async url => {
        if (url.endsWith('.xml')) {
          return { ok: true, status: 200, text: async () => repoXml };
        }
        return { ok: true, status: 200, arrayBuffer: async () => zipBytes.buffer.slice(zipBytes.byteOffset, zipBytes.byteOffset + zipBytes.byteLength) };
      },
      extractZipFn: (_zip, destDir) => {
        const binDir = path.join(destDir, 'cmdline-tools', 'bin');
        fs.mkdirSync(binDir, { recursive: true });
        fs.writeFileSync(path.join(binDir, 'sdkmanager.bat'), '@echo off\r\n');
        fs.writeFileSync(path.join(binDir, 'avdmanager.bat'), '@echo off\r\n');
      },
      spawnFn: (_cmd, _args) => {
        const child = new EventEmitter();
        child.stdout = new EventEmitter();
        child.stderr = new EventEmitter();
        child.stdin = { write() {}, end() {} };
        setImmediate(() => {
          fs.mkdirSync(path.join(managed, 'android-sdk', 'emulator'), { recursive: true });
          fs.writeFileSync(path.join(managed, 'android-sdk', 'emulator', 'emulator.exe'), 'fake-emu');
          fs.mkdirSync(path.join(managed, 'android-sdk', 'platforms', 'android-35'), { recursive: true });
          child.stdout.emit('data', 'Installed emulator & android-35\n');
          child.emit('close', 0);
        });
        return child;
      }
    });

    await service.initialize({ initAdb: false, verifyChecksums: true });

    await assert.rejects(
      () => service.installOptionalSdk({ acceptLicense: false }),
      /Explicit user license consent/i
    );

    await assert.rejects(
      () => service.installOptionalSdk({
        acceptLicense: true,
        packages: ['system-images;android-37;google_apis_playstore;x86_64']
      }),
      /Google Play system images cannot be auto-installed/i
    );

    const progress = [];
    const result = await service.installOptionalSdk({
      acceptLicense: true,
      packages: ['emulator', 'platforms;android-35'],
      onProgress: msg => progress.push(msg)
    });

    assert.equal(result.emulatorAvailable, true);
    assert.equal(result.cmdlineToolsAvailable, true);
    assert.deepEqual(result.platforms, ['android-35']);
    assert.ok(progress.some(line => /Command-Line Tools/i.test(line)));
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('Real bundled resources/ pass BuiltInSdkService integrity verification cleanly', () => {
  const realResourcesDir = path.resolve(__dirname, '..', 'resources');
  const tempManaged = fs.mkdtempSync(path.join(os.tmpdir(), 'emudesk-real-verify-'));
  try {
    const service = new BuiltInSdkService({
      bundledToolsDir: realResourcesDir,
      managedRootDir: tempManaged,
      env: {},
      platform: process.platform,
      home: tempManaged,
      allowExternalSupplemental: false
    });
    const verification = service.verifyIntegrity();
    assert.equal(verification.verified, true);
    assert.equal(verification.status, 'verified');
    assert.ok(verification.checkedFiles >= 20);
    assert.deepEqual(verification.missingFiles, []);
    assert.deepEqual(verification.corruptedFiles, []);
  } finally {
    fs.rmSync(tempManaged, { recursive: true, force: true });
  }
});
