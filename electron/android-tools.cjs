const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

function unique(values) { return [...new Set(values.filter(Boolean).map(v => path.resolve(v)))]; }
function sdkCandidates(env = process.env, platform = process.platform, home = os.homedir(), resourcesPath = process.resourcesPath) {
  const candidates = [env.ANDROID_SDK_ROOT, env.ANDROID_HOME];
  if (platform === 'win32') candidates.push(path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Android', 'Sdk'));
  if (platform === 'darwin') candidates.push(path.join(home, 'Library', 'Android', 'sdk'));
  candidates.push(path.join(home, 'Android', 'Sdk'));
  if (resourcesPath) candidates.push(path.join(resourcesPath, 'tools', 'android-sdk'));
  candidates.push(path.join(__dirname, '..', 'resources', 'android-sdk'));
  return unique(candidates);
}
function findSdk(env = process.env, platform = process.platform, home = os.homedir(), exists = fs.existsSync) {
  return sdkCandidates(env, platform, home).find(p => exists(path.join(p, 'platform-tools', platform === 'win32' ? 'adb.exe' : 'adb'))) || null;
}
function findCmdlineTool(sdk, toolName, platform = process.platform, exists = fs.existsSync) {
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

function toolPaths(sdk, platform = process.platform) {
  if (!sdk) return { adb: null, emulator: null, sdkmanager: null, avdmanager: null };
  const exe = platform === 'win32' ? '.exe' : '';
  return {
    adb: path.join(sdk, 'platform-tools', `adb${exe}`),
    emulator: path.join(sdk, 'emulator', `emulator${exe}`),
    sdkmanager: findCmdlineTool(sdk, 'sdkmanager', platform),
    avdmanager: findCmdlineTool(sdk, 'avdmanager', platform)
  };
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
function run(file, args = [], options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { windowsHide: true, ...options });
    let stdout = '', stderr = '';
    child.stdout?.on('data', d => stdout += d.toString());
    child.stderr?.on('data', d => stderr += d.toString());
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve({ stdout: stdout.trim(), stderr: stderr.trim() }) : reject(new Error(stderr.trim() || `${path.basename(file)} exited with code ${code}`)));
  });
}
function parseAvdList(output) {
  return output.split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('Available Android Virtual Devices') && !s.startsWith('The following')).map(name => name.replace(/^\*\s*/, '')).filter(name => /^[\w.-]+$/.test(name));
}
function parseDevices(output) {
  const lines = String(output || '').split(/\r?\n/).map(line => line.trim());
  const headerIdx = lines.findIndex(line => line.startsWith('List of devices attached'));
  const body = headerIdx >= 0 ? lines.slice(headerIdx + 1) : lines;
  return body
    .filter(line => line && !line.startsWith('*'))
    .map(line => {
      const [serial, state, ...rest] = line.split(/\s+/);
      return { serial, state, details: rest.join(' ') };
    })
    .filter(d => d.serial && d.state);
}
module.exports = {
  sdkCandidates,
  findSdk,
  toolPaths,
  listInstalledSystemImages,
  run,
  parseAvdList,
  parseDevices
};
