// Minimal ADB over WebUSB client for Chrome / Edge (HTTPS)

const CMD_CNXN = 0x4e584e43;
const CMD_AUTH = 0x48545541;
const CMD_OPEN = 0x4e45504f;
const CMD_OKAY = 0x59414b4f;
const CMD_CLSE = 0x45534c43;
const CMD_WRTE = 0x45545257;

const ADB_VERSION = 0x01000000;
const ADB_MAXDATA = 256 * 1024;
const ADB_AUTH_RSAPUBLICKEY = 3;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function crc32Sum(bytes) {
  let sum = 0;
  for (let i = 0; i < bytes.length; i++) {
    sum = (sum + bytes[i]) >>> 0;
  }
  return sum;
}

function encodePacket(command, arg0, arg1, data = new Uint8Array(0)) {
  const buf = new ArrayBuffer(24 + data.length);
  const view = new DataView(buf);
  view.setUint32(0, command, true);
  view.setUint32(4, arg0, true);
  view.setUint32(8, arg1, true);
  view.setUint32(12, data.length, true);
  view.setUint32(16, crc32Sum(data), true);
  view.setUint32(20, (command ^ 0xffffffff) >>> 0, true);
  new Uint8Array(buf, 24).set(data);
  return new Uint8Array(buf);
}

function base64UrlToBytes(b64u) {
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// Convert WebCrypto RSA-2048 JWK into Android's RSAPublicKey struct (base64 + " emudesk@web\0")
async function getOrCreateAdbPublicKeyPayload() {
  const cached = localStorage.getItem('emudesk.webusb.adbPubKey');
  if (cached) {
    return textEncoder.encode(`${cached} emudesk@web\0`);
  }

  const keyPair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-1'
    },
    true,
    ['sign', 'verify']
  );

  const jwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const nBytes = base64UrlToBytes(jwk.n);
  // Build 524-byte Android RSAPublicKey struct (len=64 words, n0inv, n[256], rr[256], exponent=65537)
  const buf = new ArrayBuffer(524);
  const view = new DataView(buf);
  view.setUint32(0, 64, true); // RSANUMWORDS = 64

  // Compute n0inv = -n^(-1) mod 2^32 (using BigInt)
  let nBig = 0n;
  for (const b of nBytes) nBig = (nBig << 8n) | BigInt(b);
  const mod32 = 1n << 32n;
  const n0 = nBig % mod32;
  let inv = 1n;
  for (let i = 0; i < 32; i++) {
    inv = (inv * (2n - n0 * inv)) & (mod32 - 1n);
  }
  const n0inv = Number((mod32 - inv) & (mod32 - 1n));
  view.setUint32(4, n0inv, true);

  // n little-endian 256 bytes
  const nLE = new Uint8Array(buf, 8, 256);
  for (let i = 0; i < 256; i++) {
    nLE[i] = nBytes[255 - i] || 0;
  }

  // rr = R^2 mod n where R = 2^2048
  const r2 = (1n << 4096n) % nBig;
  const rrLE = new Uint8Array(buf, 264, 256);
  let tmp = r2;
  for (let i = 0; i < 256; i++) {
    rrLE[i] = Number(tmp & 0xffn);
    tmp >>= 8n;
  }

  view.setUint32(520, 65537, true);

  let bin = '';
  const all = new Uint8Array(buf);
  for (let i = 0; i < all.length; i++) bin += String.fromCharCode(all[i]);
  const b64 = btoa(bin);
  localStorage.setItem('emudesk.webusb.adbPubKey', b64);
  return textEncoder.encode(`${b64} emudesk@web\0`);
}

export class WebUsbAdbClient {
  constructor() {
    this.device = null;
    this.interfaceNumber = -1;
    this.epIn = -1;
    this.epOut = -1;
    this._rxQueue = new Uint8Array(0);
    this.nextStreamId = 1;
    this.connected = false;
    this.deviceBanner = '';
    this._rxQueue = new Uint8Array(0);
    this._lock = Promise.resolve();
  }

  isSupported() {
    return typeof navigator !== 'undefined' && Boolean(navigator.usb);
  }

  async connect() {
    if (!this.isSupported()) {
      throw new Error('WebUSB is not supported in this browser. Use Google Chrome or Microsoft Edge.');
    }

    const device = await navigator.usb.requestDevice({
      filters: [{ classCode: 0xff, subclassCode: 0x42, protocolCode: 0x01 }]
    });

    await device.open();
    if (!device.configuration) {
      await device.selectConfiguration(1);
    }

    let targetIface = null;
    let epIn = -1;
    let epOut = -1;

    for (const iface of device.configuration.interfaces) {
      for (const alt of iface.alternates) {
        if (alt.interfaceClass === 0xff && alt.interfaceSubclass === 0x42 && alt.interfaceProtocol === 0x01) {
          targetIface = iface;
          for (const ep of alt.endpoints) {
            if (ep.direction === 'in') epIn = ep.endpointNumber;
            if (ep.direction === 'out') epOut = ep.endpointNumber;
          }
          break;
        }
      }
      if (targetIface) break;
    }

    if (!targetIface || epIn < 0 || epOut < 0) {
      await device.close();
      throw new Error('Selected USB device does not expose an ADB interface.');
    }

    try {
      await device.claimInterface(targetIface.interfaceNumber);
    } catch (err) {
      await device.close().catch(() => {});
      throw new Error(
        `Could not claim USB interface (${err?.message || 'in use'}). If desktop ADB is running, run "adb kill-server" first.`
      );
    }

    this.device = device;
    this.interfaceNumber = targetIface.interfaceNumber;
    this.epIn = epIn;
    this.epOut = epOut;

    await this._send(CMD_CNXN, ADB_VERSION, ADB_MAXDATA, textEncoder.encode('host::emudesk-web\0'));

    let sentKey = false;
    while (true) {
      const pkt = await this._readPacket();
      if (pkt.command === CMD_CNXN) {
        this.deviceBanner = textDecoder.decode(pkt.data).replace(/\0+$/, '');
        this.connected = true;
        return {
          productName: device.productName || 'Android Device',
          serialNumber: device.serialNumber || '',
          banner: this.deviceBanner
        };
      }
      if (pkt.command === CMD_AUTH) {
        if (sentKey) {
          throw new Error('USB debugging authorization was not accepted on the phone.');
        }
        sentKey = true;
        const pubPayload = await getOrCreateAdbPublicKeyPayload();
        await this._send(CMD_AUTH, ADB_AUTH_RSAPUBLICKEY, 0, pubPayload);
        continue;
      }
      throw new Error(`Unexpected ADB handshake packet: 0x${pkt.command.toString(16)}`);
    }
  }

  async disconnect() {
    this.connected = false;
    if (this.device) {
      try {
        if (this.interfaceNumber >= 0) {
          await this.device.releaseInterface(this.interfaceNumber);
        }
      } catch { /* ignore */ }
      try {
        await this.device.close();
      } catch { /* ignore */ }
    }
    this.device = null;
    this.interfaceNumber = -1;
    this.epIn = -1;
    this.epOut = -1;
    this._rxQueue = new Uint8Array(0);
  }

  async _send(command, arg0, arg1, data = new Uint8Array(0)) {
    const packet = encodePacket(command, arg0, arg1, data);
    // Split into header + payload per ADB USB transport expectations
    await this.device.transferOut(this.epOut, packet.slice(0, 24));
    if (data.length > 0) {
      await this.device.transferOut(this.epOut, data);
    }
  }

  async _readExact(length) {
    while (this._rxQueue.length < length) {
      const res = await this.device.transferIn(this.epIn, Math.max(512, length - this._rxQueue.length));
      if (res.status !== 'ok' || !res.data) {
        throw new Error(`USB transfer failed (${res.status}).`);
      }
      const chunk = new Uint8Array(res.data.buffer, res.data.byteOffset, res.data.byteLength);
      if (chunk.length > 0) {
        const merged = new Uint8Array(this._rxQueue.length + chunk.length);
        merged.set(this._rxQueue, 0);
        merged.set(chunk, this._rxQueue.length);
        this._rxQueue = merged;
      }
    }
    const out = this._rxQueue.slice(0, length);
    this._rxQueue = this._rxQueue.slice(length);
    return out;
  }

  async _readPacket() {
    const header = await this._readExact(24);
    const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
    const command = view.getUint32(0, true);
    const arg0 = view.getUint32(4, true);
    const arg1 = view.getUint32(8, true);
    const len = view.getUint32(12, true);
    const data = len > 0 ? await this._readExact(len) : new Uint8Array(0);
    return { command, arg0, arg1, data };
  }

  _enqueue(fn) {
    const run = this._lock.then(fn, fn);
    this._lock = run.then(() => {}, () => {});
    return run;
  }

  async openStreamBytes(service) {
    if (!this.connected) throw new Error('No Android device connected.');
    return this._enqueue(async () => {
      const localId = this.nextStreamId++;
      await this._send(CMD_OPEN, localId, 0, textEncoder.encode(`${service}\0`));

      let remoteId = 0;
      const chunks = [];
      while (true) {
        const pkt = await this._readPacket();
        if (pkt.command === CMD_OKAY && pkt.arg1 === localId) {
          remoteId = pkt.arg0;
          continue;
        }
        if (pkt.command === CMD_WRTE && pkt.arg1 === localId) {
          chunks.push(pkt.data);
          await this._send(CMD_OKAY, localId, remoteId || pkt.arg0);
          continue;
        }
        if (pkt.command === CMD_CLSE && pkt.arg1 === localId) {
          await this._send(CMD_CLSE, localId, remoteId || pkt.arg0);
          break;
        }
      }

      const total = chunks.reduce((acc, c) => acc + c.length, 0);
      const merged = new Uint8Array(total);
      let pos = 0;
      for (const c of chunks) {
        merged.set(c, pos);
        pos += c.length;
      }
      return merged;
    });
  }

  async shell(command) {
    const bytes = await this.openStreamBytes(`shell:${command}`);
    return textDecoder.decode(bytes);
  }

  async screencapPng() {
    const bytes = await this.openStreamBytes('exec:screencap -p');
    return new Blob([bytes], { type: 'image/png' });
  }
}
