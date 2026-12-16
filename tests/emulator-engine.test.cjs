const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const { VirtualEngineManager } = require('../electron/virtual-engine/manager.cjs');
const { VirtualFrameStreamManager } = require('../electron/virtual-engine/frame-stream.cjs');
const { registerVirtualEngineIpc } = require('../electron/virtual-engine/ipc.cjs');

test('VirtualEngineManager supports gpuMode host, performance profiles, logs, snapshots, and restart cleanly', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'emudesk-emu-feat-'));
  try {
    const adbCalls = [];
    const fakeTools = path.join(tmp, 'tools');
    fs.mkdirSync(fakeTools, { recursive: true });
    const fakeEmu = path.join(fakeTools, 'emulator.exe');
    const fakeAdb = path.join(fakeTools, 'adb.exe');
    fs.writeFileSync(fakeEmu, '');
    fs.writeFileSync(fakeAdb, '');

    const mgr = new VirtualEngineManager({
      rootDir: path.join(tmp, 'virtual'),
      studioAvdHome: path.join(tmp, 'studio-avds'),
      getToolPath: name => (name === 'emulator' ? fakeEmu : name === 'adb' ? fakeAdb : null),
      spawnFn: (_bin, _args) => {
        const c = new EventEmitter();
        c.pid = 43210;
        c.exitCode = null;
        c.killed = false;
        c.stdout = new EventEmitter();
        c.stderr = new EventEmitter();
        c.kill = () => { c.killed = true; c.exitCode = 0; c.emit('exit', 0); };
        setImmediate(() => c.stdout.emit('data', 'Emulator boot started cleanly\n'));
        return c;
      },
      runFn: async (_file, args) => {
        adbCalls.push(args);
        if (args.includes('snapshot') && args.includes('list')) {
          return { stdout: 'ID  TAG   VM SIZE  DATE\n1   snap1 128M     2026-12-16', stderr: '' };
        }
        return { stdout: '', stderr: '' };
      }
    });

    const created = await mgr.create({
      name: 'Perf VM',
      gpuMode: 'host',
      performanceProfile: 'performance',
      cpuCores: 4,
      ramMb: 4096
    });
    assert.equal(created.gpuMode, 'host');
    assert.equal(created.performanceProfile, 'performance');

    const started = await mgr.start(created.id);
    assert.equal(started.state, 'running');
    await new Promise(r => setTimeout(r, 25));

    const logs = mgr.getEmulatorLogs(created.id);
    assert.ok(logs.lines.some(l => l.includes('Starting Perf VM')));
    assert.ok(logs.lines.some(l => l.includes('Emulator boot started cleanly')));

    const snapList = await mgr.listSnapshots(created.id);
    assert.deepEqual(snapList.snapshots, ['snap1']);

    await mgr.saveSnapshot(created.id, 'checkpoint_1');
    await mgr.loadSnapshot(created.id, 'checkpoint_1');
    assert.ok(adbCalls.some(a => a.includes('save') && a.includes('checkpoint_1')));
    assert.ok(adbCalls.some(a => a.includes('load') && a.includes('checkpoint_1')));

    await assert.rejects(() => mgr.saveSnapshot(created.id, 'bad name!'), /Snapshot name must be/);

    const restarted = await mgr.restart(created.id);
    assert.equal(restarted.state, 'running');
    await mgr.stop(created.id, { force: true });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('VirtualFrameStreamManager measures genuine inter-frame frameTimeMs without fabricating FPS', async () => {
  let frameCb = null;
  const fakeClient = {
    streamScreenshot(_opts, onFrame) {
      frameCb = onFrame;
      return { cancel() {} };
    }
  };
  const mgr = new VirtualFrameStreamManager();
  mgr.start('inst1', fakeClient);

  const framePayload = seq => ({
    format: { width: 2, height: 2, format: 'RGBA8888' },
    image: Buffer.alloc(16),
    seq
  });

  frameCb(framePayload(1));
  await new Promise(r => setTimeout(r, 20));
  frameCb(framePayload(2));

  const metrics = mgr.getMetrics('inst1');
  assert.equal(metrics.active, true);
  assert.ok(metrics.frameTimeMs >= 10);
  mgr.stopAll();
});

test('registerVirtualEngineIpc registers display, snapshot, restart, and log channels', () => {
  const registered = new Set();
  const fakeIpc = {
    handle(channel) { registered.add(channel); }
  };
  registerVirtualEngineIpc(fakeIpc, {
    manager: { inputEngine: {}, frameStream: {}, h264Stream: {}, audioStream: {} }
  });
  for (const ch of [
    'desk:virtual-display-info',
    'desk:virtual-set-display-prefs',
    'desk:virtual-fps-target',
    'desk:virtual-restart',
    'desk:virtual-logs',
    'desk:virtual-snapshots',
    'desk:virtual-snapshot-save',
    'desk:virtual-snapshot-load'
  ]) {
    assert.ok(registered.has(ch), `Missing IPC channel ${ch}`);
  }
});
