const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ScrcpyPacketParser,
  ScrcpyAudioParser,
  buildTouchMessage,
  buildKeycodeMessage,
  buildTextMessage,
  buildScrollMessage,
  buildBackOrScreenOnMessage
} = require('../electron/scrcpy-stream.cjs');

test('ScrcpyPacketParser parses chunked Annex-B SPS/PPS config and IDR keyframe packets', () => {
  const packets = [];
  const parser = new ScrcpyPacketParser(pkt => packets.push(pkt));

  const sps = Buffer.from([0x00, 0x00, 0x00, 0x01, 0x67, 0x64, 0x00, 0x20, 0x00, 0x00, 0x00, 0x01, 0x68, 0xea, 0x43, 0xcb]);
  const hdr1 = Buffer.alloc(12);
  hdr1.writeBigUInt64BE(0n, 0);
  hdr1.writeUInt32BE(sps.length, 8);

  const idr = Buffer.from([0x00, 0x00, 0x00, 0x01, 0x65, 0x88, 0x80]);
  const hdr2 = Buffer.alloc(12);
  hdr2.writeBigUInt64BE(123456n, 0);
  hdr2.writeUInt32BE(idr.length, 8);

  const combined = Buffer.concat([hdr1, sps, hdr2, idr]);
  // Feed in split chunks to test stream reassembly.
  parser.push(combined.subarray(0, 15));
  parser.push(combined.subarray(15));

  assert.equal(packets.length, 2);
  assert.equal(packets[0].isConfig, true);
  assert.equal(packets[0].isKeyFrame, false);
  assert.equal(packets[0].codec, 'avc1.640020');

  assert.equal(packets[1].isConfig, false);
  assert.equal(packets[1].isKeyFrame, true);
  assert.equal(packets[1].ptsUs, 123456);
});

test('buildTouchMessage encodes 32-byte scrcpy INJECT_TOUCH_EVENT binary frame', () => {
  const msg = buildTouchMessage(0, 2, 610, 1356, 1220, 2712);
  assert.equal(msg.length, 32);
  assert.equal(msg.readUInt8(0), 2); // TYPE_INJECT_TOUCH_EVENT
  assert.equal(msg.readUInt8(1), 0); // ACTION_DOWN
  assert.equal(msg.readBigInt64BE(2), 2n);
  assert.equal(msg.readInt32BE(10), 610);
  assert.equal(msg.readInt32BE(14), 1356);
  assert.equal(msg.readUInt16BE(18), 1220);
  assert.equal(msg.readUInt16BE(20), 2712);
  assert.equal(msg.readUInt16BE(22), 0xffff);
});


test('buildKeycodeMessage, buildTextMessage, buildScrollMessage, and buildBackOrScreenOnMessage encode scrcpy control frames', () => {
  const keyMsg = buildKeycodeMessage(0, 66, 0, 1);
  assert.equal(keyMsg.length, 14);
  assert.equal(keyMsg.readUInt8(0), 0);
  assert.equal(keyMsg.readUInt8(1), 0);
  assert.equal(keyMsg.readInt32BE(2), 66);
  assert.equal(keyMsg.readInt32BE(10), 1);

  const txtMsg = buildTextMessage('hello');
  assert.equal(txtMsg.readUInt8(0), 1);
  assert.equal(txtMsg.readUInt32BE(1), 5);
  assert.equal(txtMsg.subarray(5).toString('utf8'), 'hello');

  const scrollMsg = buildScrollMessage(300, 600, 576, 1280, 0, 1);
  assert.equal(scrollMsg.length, 21);
  assert.equal(scrollMsg.readUInt8(0), 3);
  assert.equal(scrollMsg.readUInt16BE(9), 576);
  assert.equal(scrollMsg.readUInt16BE(11), 1280);
  assert.equal(scrollMsg.readInt16BE(15), 32767);

  const backMsg = buildBackOrScreenOnMessage(0);
  assert.deepEqual([...backMsg], [4, 0]);
});

test('ScrcpyAudioParser skips config packets and emits raw PCM frames', () => {
  const packets = [];
  const parser = new ScrcpyAudioParser(pkt => packets.push(pkt));

  const cfgHdr = Buffer.alloc(12);
  cfgHdr.writeBigUInt64BE(1n << 63n, 0); // PACKET_FLAG_CONFIG
  cfgHdr.writeUInt32BE(4, 8);
  const cfgData = Buffer.from([0x00, 0x00, 0xbb, 0x80]);

  const pcmHdr = Buffer.alloc(12);
  pcmHdr.writeBigUInt64BE(42000n, 0);
  pcmHdr.writeUInt32BE(8, 8);
  const pcmData = Buffer.from([0x00, 0x40, 0x00, 0xc0, 0x01, 0x00, 0xff, 0x7f]);

  parser.push(Buffer.concat([cfgHdr, cfgData, pcmHdr, pcmData]));

  assert.equal(packets.length, 1);
  assert.equal(packets[0].ptsUs, 42000);
  assert.equal(packets[0].data.length, 8);
});
