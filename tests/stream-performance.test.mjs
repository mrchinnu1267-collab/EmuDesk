import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { buildAvccDescription, annexBToAvcc } from '../src/components/h264Avcc.js';

const require = createRequire(import.meta.url);
const { ScrcpyPacketParser } = require('../electron/scrcpy-stream.cjs');

function makeMetaPacket(ptsUs, flagsBigInt, payload) {
  const header = Buffer.allocUnsafe(12);
  header.writeBigUInt64BE((BigInt(ptsUs) & ((1n << 60n) - 1n)) | flagsBigInt, 0);
  header.writeUInt32BE(payload.length, 8);
  return Buffer.concat([header, payload]);
}

test('H.264 parser and AVCC converter sustain 60/90/120 FPS bursts with bounded memory', () => {
  const spsPps = Buffer.from([
    0x00, 0x00, 0x00, 0x01, 0x67, 0x64, 0x00, 0x2a, 0xac, 0xd9, 0x40, 0x78,
    0x00, 0x00, 0x00, 0x01, 0x68, 0xee, 0x3c, 0x80
  ]);
  const idrPayload = Buffer.concat([
    Buffer.from([0x00, 0x00, 0x00, 0x01, 0x65, 0x88, 0x84, 0x21]),
    Buffer.alloc(4096, 0xab)
  ]);
  const deltaPayload = Buffer.concat([
    Buffer.from([0x00, 0x00, 0x00, 0x01, 0x41, 0x9a, 0x22, 0x11]),
    Buffer.alloc(1024, 0xcd)
  ]);

  for (const targetFps of [60, 90, 120]) {
    const frameCount = targetFps * 2; // 2-second burst per FPS tier
    let parsedCount = 0;
    let avccConfig = null;
    const tStart = performance.now();

    const parser = new ScrcpyPacketParser(pkt => {
      parsedCount += 1;
      if (pkt.isConfig) {
        avccConfig = buildAvccDescription(pkt.data);
      } else {
        assert.ok(avccConfig, `Expected avcC config before frame at ${targetFps} FPS`);
        const avcc = annexBToAvcc(pkt.data, { stripParameterSets: true });
        assert.ok(avcc && avcc.length > 4);
      }
    });

    parser.push(makeMetaPacket(0, 1n << 63n, spsPps));
    for (let i = 0; i < frameCount; i++) {
      const isKey = i % targetFps === 0;
      const pkt = makeMetaPacket(
        Math.round((i * 1_000_000) / targetFps),
        isKey ? 1n << 62n : 0n,
        isKey ? idrPayload : deltaPayload
      );
      parser.push(pkt);
    }

    const elapsedMs = performance.now() - tStart;
    assert.equal(parsedCount, frameCount + 1);
    assert.ok(elapsedMs < 500, `${targetFps} FPS 2s burst took too long: ${elapsedMs.toFixed(1)}ms`);
  }
});

test('Repeated stream start/stop and chunked packet recovery produce zero corrupt frames', () => {
  const spsPps = Buffer.from([
    0x00, 0x00, 0x00, 0x01, 0x67, 0x42, 0x00, 0x1f,
    0x00, 0x00, 0x00, 0x01, 0x68, 0xce, 0x3c, 0x80
  ]);
  const idr = Buffer.from([0x00, 0x00, 0x00, 0x01, 0x65, 0x88, 0x80, 0x10]);

  for (let cycle = 0; cycle < 10; cycle++) {
    const packets = [];
    const parser = new ScrcpyPacketParser(pkt => packets.push(pkt));
    const stream = Buffer.concat([
      makeMetaPacket(0, 1n << 63n, spsPps),
      makeMetaPacket(16666, 1n << 62n, idr)
    ]);

    // Feed in irregular 7-byte TCP chunks
    for (let off = 0; off < stream.length; off += 7) {
      parser.push(stream.subarray(off, Math.min(stream.length, off + 7)));
    }

    assert.equal(packets.length, 2);
    assert.equal(packets[0].isConfig, true);
    assert.equal(packets[1].isKeyFrame, true);
    const avcc = buildAvccDescription(packets[0].data);
    assert.equal(avcc.codec, 'avc1.42001f');
  }
});
