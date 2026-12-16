const test = require('node:test');
const assert = require('node:assert/strict');

const { VirtualH264Parser, VirtualH264StreamManager, inspectAnnexB } = require('../electron/virtual-engine/h264-stream.cjs');

test('VirtualH264Parser extracts SPS codec string and IDR keyframe packets', () => {
  const packets = [];
  const parser = new VirtualH264Parser(pkt => packets.push(pkt));

  // Build 12-byte config packet (flag bit 63 set) + Annex-B SPS (0x67 0x64 0x00 0x28)
  const sps = Buffer.from([0x00, 0x00, 0x00, 0x01, 0x67, 0x64, 0x00, 0x28, 0xac]);
  const hdr1 = Buffer.alloc(12);
  hdr1.writeBigUInt64BE(1n << 63n, 0);
  hdr1.writeUInt32BE(sps.length, 8);

  // Build 12-byte IDR keyframe packet
  const idr = Buffer.from([0x00, 0x00, 0x00, 0x01, 0x65, 0x88, 0x84]);
  const hdr2 = Buffer.alloc(12);
  hdr2.writeBigUInt64BE(16666n, 0);
  hdr2.writeUInt32BE(idr.length, 8);

  parser.push(Buffer.concat([hdr1, sps, hdr2, idr]));
  assert.equal(packets.length, 2);
  assert.equal(packets[0].type, 'config');
  assert.equal(packets[0].codec, 'avc1.640028');
  assert.equal(packets[1].type, 'frame');
  assert.equal(packets[1].isKeyFrame, true);
  assert.equal(packets[1].timestampUs, 16666);
  assert.equal(inspectAnnexB(idr).isKeyFrame, true);
});

test('VirtualH264StreamManager returns adb_unauthorized cleanly without throwing', async () => {
  const mgr = new VirtualH264StreamManager({
    getAdbPath: () => 'C:\\sdk\\adb.exe',
    runFn: async () => {
      throw new Error('error: device unauthorized.');
    }
  });

  const res = await mgr.start('virt-1', 'emulator-5650', { maxFps: 120 });
  assert.equal(res.started, false);
  assert.equal(res.reason, 'adb_unauthorized');
});
