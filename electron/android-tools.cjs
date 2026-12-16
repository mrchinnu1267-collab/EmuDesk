const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

function unique(values) {
  return [...new Set(values.filter(Boolean).map(v => path.resolve(v)))];
}

function sdkCandidates(env = process.env, platform = process.platform, home = os.homedir(), options = null) {
  const builtin = options && typeof options === 'object'
    ? [options.managedSdkDir, options.bundledSdkDir]
    : [];
  const external = [env.ANDROID_SDK_ROOT, env.ANDROID_HOME];
  if (platform === 'win32') {
    external.push(path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Android', 'Sdk'));
  }
  if (platform === 'darwin') {
    external.push(path.join(home, 'Library', 'Android', 'sdk'));
  }
  external.push(path.join(home, 'Android', 'Sdk'));
  return unique([...builtin, ...external]);
}

function findSdk(env = process.env, platform = process.platform, home = os.homedir(), exists = fs.existsSync, options = null) {
  const adbName = platform === 'win32' ? 'adb.exe' : 'adb';
  return sdkCandidates(env, platform, home, options).find(p => exists(path.join(p, 'platform-tools', adbName))) || null;
}

function findCmdlineTool(sdk, toolName, platform = process.platform, exists = fs.existsSync) {
  if (!sdk) return null;
  const ext = platform === 'win32' ? '.bat' : '';
  const cmdlineDir = path.join(sdk, 'cmdline-tools');
  const candidates = [path.join(cmdlineDir, 'latest', 'bin', `${toolName}${ext}`)];

  if (exists(cmdlineDir)) {
    try {
      for (const entry of fs.readdirSync(cmdlineDir, { withFileTypes: true })) {
        if (entry.isDirectory() && entry.name !== 'latest') {
          candidates.push(path.join(cmdlineDir, entry.name, 'bin', `${toolName}${ext}`));
        }
      }
    } catch {
      /* ignore directory read errors */
    }
  }

  return candidates.find(candidate => exists(candidate)) || candidates[0];
}

function findHighestBuildTool(sdk, toolBaseName, platform = process.platform, exists = fs.existsSync) {
  if (!sdk) return null;
  const buildToolsDir = path.join(sdk, 'build-tools');
  if (!exists(buildToolsDir)) return null;
  const exe = platform === 'win32' ? '.exe' : '';
  try {
    const versions = fs.readdirSync(buildToolsDir, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name)
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const version of versions) {
      const candidate = path.join(buildToolsDir, version, `${toolBaseName}${exe}`);
      if (exists(candidate)) return candidate;
    }
  } catch {
    /* ignore build-tools inspection error */
  }
  return null;
}

function toolPaths(sdk, platform = process.platform, options = {}) {
  if (!sdk) {
    return {
      adb: null,
      fastboot: null,
      emulator: null,
      sdkmanager: null,
      avdmanager: null,
      aapt: null,
      scrcpy: options.scrcpyExe || null,
      scrcpyServer: options.scrcpyServer || null
    };
  }
  const exe = platform === 'win32' ? '.exe' : '';
  const optionalSdk = options.supplementalSdk || sdk;
  const resolveOptional = (subPath) => {
    const primary = path.join(sdk, ...subPath);
    if (fs.existsSync(primary)) return primary;
    if (optionalSdk && optionalSdk !== sdk) {
      const fallback = path.join(optionalSdk, ...subPath);
      if (fs.existsSync(fallback)) return fallback;
    }
    return primary;
  };

  const sdkmanagerPrimary = findCmdlineTool(sdk, 'sdkmanager', platform);
  const sdkmanager = fs.existsSync(sdkmanagerPrimary)
    ? sdkmanagerPrimary
    : (optionalSdk !== sdk && findCmdlineTool(optionalSdk, 'sdkmanager', platform)) || sdkmanagerPrimary;

  const avdmanagerPrimary = findCmdlineTool(sdk, 'avdmanager', platform);
  const avdmanager = fs.existsSync(avdmanagerPrimary)
    ? avdmanagerPrimary
    : (optionalSdk !== sdk && findCmdlineTool(optionalSdk, 'avdmanager', platform)) || avdmanagerPrimary;

  const aapt = findHighestBuildTool(sdk, 'aapt', platform) ||
    (optionalSdk !== sdk ? findHighestBuildTool(optionalSdk, 'aapt', platform) : null);

  return {
    adb: path.join(sdk, 'platform-tools', `adb${exe}`),
    fastboot: path.join(sdk, 'platform-tools', `fastboot${exe}`),
    emulator: resolveOptional(['emulator', `emulator${exe}`]),
    sdkmanager,
    avdmanager,
    aapt,
    scrcpy: options.scrcpyExe || null,
    scrcpyServer: options.scrcpyServer || null
  };
}

function scrcpyCandidates(options = {}) {
  const {
    managedScrcpyDir,
    bundledScrcpyDir,
    env = process.env,
    platform = process.platform
  } = options;
  const executable = platform === 'win32' ? 'scrcpy.exe' : 'scrcpy';
  const list = [];
  if (managedScrcpyDir) list.push(path.join(managedScrcpyDir, executable));
  if (bundledScrcpyDir) list.push(path.join(bundledScrcpyDir, executable));
  for (const folder of (env.PATH || '').split(path.delimiter)) {
    if (folder) list.push(path.join(folder, executable));
  }
  if (env.LOCALAPPDATA) {
    list.push(path.join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', executable));
  }
  if (env.ProgramFiles) {
    list.push(path.join(env.ProgramFiles, 'scrcpy', executable));
  }
  return unique(list);
}

function listInstalledSystemImages(sdk) {
  if (!sdk) return [];
  const root = path.join(sdk, 'system-images');
  if (!fs.existsSync(root)) return [];

  const images = [];
  for (const apiDir of fs.readdirSync(root, { withFileTypes: true })) {
    if (!apiDir.isDirectory()) continue;
    const apiPath = path.join(root, apiDir.name);
    for (const tagDir of fs.readdirSync(apiPath, { withFileTypes: true })) {
      if (!tagDir.isDirectory()) continue;
      const tagPath = path.join(apiPath, tagDir.name);
      for (const abiDir of fs.readdirSync(tagPath, { withFileTypes: true })) {
        if (!abiDir.isDirectory()) continue;
        const pkg = `system-images;${apiDir.name};${tagDir.name};${abiDir.name}`;
        images.push({
          packageName: pkg,
          api: apiDir.name,
          tag: tagDir.name,
          abi: abiDir.name
        });
      }
    }
  }
  return images;
}

function listInstalledDirVersions(sdk, folderName) {
  if (!sdk) return [];
  const target = path.join(sdk, folderName);
  if (!fs.existsSync(target)) return [];
  try {
    return fs.readdirSync(target, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  } catch {
    return [];
  }
}

function run(file, args = [], options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { windowsHide: true, ...options });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', d => { stdout += d.toString(); });
    child.stderr?.on('data', d => { stderr += d.toString(); });
    child.on('error', reject);
    child.on('close', code => (code === 0
      ? resolve({ stdout: stdout.trim(), stderr: stderr.trim() })
      : reject(new Error(stderr.trim() || `${path.basename(file)} exited with code ${code}`))));
  });
}

function parseAvdList(output) {
  return output
    .split(/\r?\n/)
    .map(s => s.trim())
    .filter(s => s && !s.startsWith('Available Android Virtual Devices') && !s.startsWith('The following'))
    .map(name => name.replace(/^\*\s*/, ''))
    .filter(name => /^[\w.-]+$/.test(name));
}

function parseDevices(output) {
  return output
    .split(/\r?\n/)
    .slice(1)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const [serial, state, ...rest] = line.split(/\s+/);
      return { serial, state, details: rest.join(' ') };
    })
    .filter(d => d.serial && d.state);
}

module.exports = {
  sdkCandidates,
  findSdk,
  findCmdlineTool,
  findHighestBuildTool,
  toolPaths,
  scrcpyCandidates,
  listInstalledSystemImages,
  listInstalledDirVersions,
  run,
  parseAvdList,
  parseDevices
};
