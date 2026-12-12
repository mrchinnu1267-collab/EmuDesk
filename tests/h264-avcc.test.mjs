import test from 'node:test';
import assert from 'node:assert/strict';
import { splitAnnexBNals, buildAvccDescription, annexBToAvcc } from '../src/components/h264Avcc.js';

test('buildAvccDescription builds valid avcC record and codec string from Annex-B SPS/PPS', () => {
  const annexB = new Uint8Array([
    0x00, 0x00, 0x00, 0x01, 0x67, 0x64, 0x00, 0x2a, 0xac, 0xd9,
    0x00, 0x00, 0x00, 0x01, 0x68, 0xee, 0x3c, 0x80
  ]);
  const nals = splitAnnexBNals(annexB);
  assert.equal(nals.length, 2);

  const avcc = buildAvccDescription(annexB);
  assert.ok(avcc);
  assert.equal(avcc.codec, 'avc1.64002a');
  assert.equal(avcc.description[0], 1);
  assert.equal(avcc.description[4], 0xff);
  assert.equal(avcc.description[5] & 0x1f, 1);
});

test('annexBToAvcc converts Annex-B IDR frame to 4-byte length-prefixed AVCC and strips SPS/PPS', () => {
  const annexB = new Uint8Array([
    0x00, 0x00, 0x00, 0x01, 0x67, 0x64, 0x00, 0x2a,
    0x00, 0x00, 0x01, 0x65, 0x88, 0x84, 0x21
  ]);
  const avccFrame = annexBToAvcc(annexB, { stripParameterSets: true });
  assert.ok(avccFrame);
  assert.deepEqual(
    [...avccFrame],
    [0x00, 0x00, 0x00, 0x04, 0x65, 0x88, 0x84, 0x21]
  );
});
