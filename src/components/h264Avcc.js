/**
 * Splits an Annex-B H.264 byte buffer into individual NAL unit slices
 * (without start codes).
 */
export function splitAnnexBNals(bytes) {
  const nals = [];
  const len = bytes.length;
  let i = 0;

  const findStartCode = from => {
    for (let p = from; p <= len - 3; p++) {
      if (bytes[p] === 0 && bytes[p + 1] === 0) {
        if (bytes[p + 2] === 1) return { pos: p, size: 3 };
        if (p + 3 < len && bytes[p + 2] === 0 && bytes[p + 3] === 1) {
          return { pos: p, size: 4 };
        }
      }
    }
    return null;
  };

  let cur = findStartCode(0);
  while (cur) {
    const nalStart = cur.pos + cur.size;
    const next = findStartCode(nalStart);
    const nalEnd = next ? next.pos : len;
    if (nalEnd > nalStart) {
      nals.push(bytes.subarray(nalStart, nalEnd));
    }
    cur = next;
    i = nalEnd;
  }

  if (nals.length === 0 && i === 0 && len > 0) {
    nals.push(bytes);
  }
  return nals;
}

/**
 * Builds an ISO-BMFF avcC decoder configuration record from Annex-B SPS/PPS bytes.
 * Returns { description: Uint8Array, codec: string } or null if SPS/PPS missing.
 */
export function buildAvccDescription(configBytes) {
  const nals = splitAnnexBNals(configBytes);
  const spsList = [];
  const ppsList = [];

  for (const nal of nals) {
    const type = nal[0] & 0x1f;
    if (type === 7 && nal.length >= 4) spsList.push(nal);
    else if (type === 8 && nal.length >= 1) ppsList.push(nal);
  }

  if (!spsList.length || !ppsList.length) return null;

  const sps0 = spsList[0];
  const profile = sps0[1];
  const compat = sps0[2];
  const level = sps0[3];
  const codec = `avc1.${profile.toString(16).padStart(2, '0')}${compat.toString(16).padStart(2, '0')}${level.toString(16).padStart(2, '0')}`;

  let total = 7; // 5-byte header + numSPS + numPPS
  for (const s of spsList) total += 2 + s.length;
  for (const p of ppsList) total += 2 + p.length;

  const out = new Uint8Array(total);
  let off = 0;
  out[off++] = 1; // configurationVersion
  out[off++] = profile;
  out[off++] = compat;
  out[off++] = level;
  out[off++] = 0xff; // 4-byte NALU lengthSizeMinusOne = 3
  out[off++] = 0xe0 | (spsList.length & 0x1f);

  for (const s of spsList) {
    out[off++] = (s.length >> 8) & 0xff;
    out[off++] = s.length & 0xff;
    out.set(s, off);
    off += s.length;
  }

  out[off++] = ppsList.length & 0xff;
  for (const p of ppsList) {
    out[off++] = (p.length >> 8) & 0xff;
    out[off++] = p.length & 0xff;
    out.set(p, off);
    off += p.length;
  }

  return { description: out, codec };
}

/**
 * Converts an Annex-B frame payload to 4-byte length-prefixed AVCC NALUs.
 */
export function annexBToAvcc(bytes, { stripParameterSets = true } = {}) {
  const nals = splitAnnexBNals(bytes).filter(nal => {
    if (!stripParameterSets) return true;
    const type = nal[0] & 0x1f;
    return type !== 7 && type !== 8;
  });

  if (!nals.length) return null;

  let total = 0;
  for (const nal of nals) total += 4 + nal.length;

  const out = new Uint8Array(total);
  let off = 0;
  for (const nal of nals) {
    const n = nal.length;
    out[off++] = (n >>> 24) & 0xff;
    out[off++] = (n >>> 16) & 0xff;
    out[off++] = (n >>> 8) & 0xff;
    out[off++] = n & 0xff;
    out.set(nal, off);
    off += n;
  }
  return out;
}
