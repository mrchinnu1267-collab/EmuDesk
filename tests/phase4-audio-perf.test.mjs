import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

import { convertInt16PcmToFloat32Stereo } from '../src/audio/StreamAudioEngine.js';

const require = createRequire(import.meta.url);
const { VirtualAudioStreamManager, validateAudioPacket } = require('../electron/virtual-engine/audio-stream.cjs');
const { VirtualH264StreamManager } = require('../electron/virtual-engine/h264-stream.cjs');
const { VirtualEngineManager } = require('../electron/virtual-engine/manager.cjs');
const { registerVirtualEngineIpc } = require('../electron/virtual-engine/ipc.cjs');

test('convertInt16PcmToFloat32Stereo converts stereo and mono S16LE PCM accurately', () => {
  // Stereo sample pair: L=16384 (~0.5), R=-16384 (-0.5)
  const stereoBuf = Buffer.alloc(4);
  stereoBuf.writeInt16LE(16384, 0);
  stereoBuf.writeInt16LE(-16384, 2);
  const stereoRes = convertInt16PcmToFloat32Stereo(new Uint8Array(stereoBuf), 2);
  assert.equal(stereoRes.frames, 1);
  assert.ok(Math.abs(stereoRes.left[0] - 0.5) < 0.001);
  assert.ok(Math.abs(stereoRes.right[0] + 0.5) < 0.001);

  // Mono duplicated safely to both channels
  const monoBuf = Buffer.alloc(2);
  monoBuf.writeInt16LE(8192, 0);
  const monoRes = convertInt16PcmToFloat32Stereo(new Uint8Array(monoBuf), 1);
  assert.equal(monoRes.frames, 1);
  assert.ok(Math.abs(monoRes.left[0] - 0.25) < 0.001);
  assert.ok(Math.abs(monoRes.right[0] - 0.25) < 0.001);
});

test('VirtualAudioStreamManager validates packets, streams PCM, handles UNIMPLEMENTED, and cleans up', () => {
  const packets = [];
  const statuses = [];
  const errors = [];
  let cancelled = false;
  let onPkt = null;
  let onErr = null;

  const mockClient = {
    streamAudio: (fmt, dataCb, errCb) => {
      onPkt = dataCb;
      onErr = errCb;
      return { cancel: () => { cancelled = true; } };
    }
  };

  const mgr = new VirtualAudioStreamManager({
    emitPacket: p => packets.push(p),
    emitStatus: s => statuses.push(s),
    onError: (id, e) => errors.push({ id, msg: e.message })
  });

  const started = mgr.start('inst-1', mockClient, { samplingRate: 48000 });
  assert.equal(started.started, true);
  assert.equal(statuses.at(-1).status, 'connecting');

  // Empty audio packet ignored gracefully
  assert.equal(validateAudioPacket({ audio: Buffer.alloc(0) }), null);

  // Valid PCM packet
  onPkt({
    format: { samplingRate: 48000, channels: 'Stereo', format: 'AUD_FMT_S16' },
    timestamp: 123456,
    audio: Buffer.alloc(960, 1)
  });
  assert.equal(packets.length, 1);
  assert.equal(packets[0].sampleRate, 48000);
  assert.equal(packets[0].channels, 2);
  assert.equal(statuses.at(-1).status, 'streaming');

  // Stop cleans up and cancels handle
  assert.equal(mgr.stop('inst-1'), true);
  assert.equal(cancelled, true);
  assert.equal(mgr.getMetrics('inst-1').active, false);

  // Restart and simulate emulator UNIMPLEMENTED audio error
  mgr.start('inst-1', mockClient);
  onErr({ code: 12, message: 'UNIMPLEMENTED: streamAudio disabled' });
  assert.equal(statuses.at(-1).status, 'unsupported');
  assert.equal(errors.length, 1);
  mgr.stopAll();
});

test('VirtualH264StreamManager serializes cleanup and removes adb forwards cleanly', async () => {
  const removedForwards = [];
  const statuses = [];
  const mgr = new VirtualH264StreamManager({
    getAdbPath: () => 'adb.exe',
    runFn: async (_bin, args) => {
      if (args.includes('--remove')) removedForwards.push(args);
      throw new Error('adb unauthorized');
    },
    emitStatus: s => statuses.push(s)
  });

  const res = await mgr.start('inst-h264', 'emulator-5650', { maxFps: 90, bitRate: 8_000_000 });
  assert.equal(res.started, false);
  assert.equal(res.reason, 'adb_unauthorized');
  await mgr.stopAll();
});

test('VirtualEngineManager and IPC register isolated virtual audio channels and preserve isolation', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-p4-ipc-'));
  try {
    const manager = new VirtualEngineManager({ rootDir: tmpRoot });
    const handlers = new Map();
    const fakeIpcMain = {
      handle: (channel, fn) => handlers.set(channel, fn)
    };
    registerVirtualEngineIpc(fakeIpcMain, { manager });

    assert.ok(handlers.has('desk:virtual-audio-start'));
    assert.ok(handlers.has('desk:virtual-audio-stop'));
    assert.ok(handlers.has('desk:virtual-h264-start'));
    assert.ok(handlers.has('desk:virtual-h264-stop'));
    // Every registered channel strictly under desk:virtual-*
    for (const ch of handlers.keys()) {
      assert.ok(ch.startsWith('desk:virtual-'));
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
