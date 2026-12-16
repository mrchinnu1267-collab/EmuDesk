/**
 * Converts little-endian signed 16-bit PCM bytes (mono or interleaved stereo) into
 * Float32 channel arrays for Web Audio AudioBuffer.
 */
export function convertInt16PcmToFloat32Stereo(bytes, channels = 2) {
  const chCount = channels === 1 ? 1 : 2;
  const bytesPerSampleFrame = chCount * 2;
  const byteLen = bytes?.byteLength || 0;
  const usableBytes = byteLen - (byteLen % bytesPerSampleFrame);
  const frames = usableBytes / bytesPerSampleFrame;
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  if (frames === 0) return { left, right, frames };

  const view = new DataView(bytes.buffer, bytes.byteOffset, usableBytes);
  const scale = 1 / 32768;
  for (let i = 0; i < frames; i++) {
    const offset = i * bytesPerSampleFrame;
    const sampleL = view.getInt16(offset, true) * scale;
    left[i] = sampleL;
    right[i] = chCount === 1 ? sampleL : view.getInt16(offset + 2, true) * scale;
  }
  return { left, right, frames };
}

/**
 * Low-latency Web Audio PCM player with a 0%–400% Sound Booster (GainNode)
 * and DynamicsCompressorNode soft-clipping limiter so boosted game/media
 * sounds play louder through laptop speakers without distortion.
 */
export class StreamAudioEngine {
  constructor() {
    this.ctx = null;
    this.gainNode = null;
    this.compressor = null;
    this.nextPlayTime = 0;
    this.boost = 1.0;
    this.muted = false;
  }

  _ensureContext() {
    if (this.ctx) return this.ctx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (typeof AudioCtx !== 'function') return null;

    const ctx = new AudioCtx({ sampleRate: 48000, latencyHint: 'interactive' });
    const gainNode = ctx.createGain();
    gainNode.gain.value = this.muted ? 0 : this.boost;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -4;
    compressor.knee.value = 6;
    compressor.ratio.value = 12;
    compressor.attack.value = 0.002;
    compressor.release.value = 0.08;

    gainNode.connect(compressor);
    compressor.connect(ctx.destination);

    this.ctx = ctx;
    this.gainNode = gainNode;
    this.compressor = compressor;
    this.nextPlayTime = 0;
    return ctx;
  }

  resume() {
    const ctx = this._ensureContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  setBoost(multiplier) {
    const clamped = Math.max(0.5, Math.min(4.0, Number(multiplier) || 1.0));
    this.boost = clamped;
    if (this.gainNode && this.ctx) {
      this.gainNode.gain.setTargetAtTime(this.muted ? 0 : clamped, this.ctx.currentTime, 0.015);
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.gainNode && this.ctx) {
      this.gainNode.gain.setTargetAtTime(this.muted ? 0 : this.boost, this.ctx.currentTime, 0.015);
    }
  }

  pushPcm(rawData, { sampleRate = 48000, channels = 2 } = {}) {
    const bytes = rawData instanceof Uint8Array ? rawData : new Uint8Array(rawData);
    const { left, right, frames } = convertInt16PcmToFloat32Stereo(bytes, channels);
    if (frames === 0) return;

    const rate = Math.max(8000, Math.min(48000, Number(sampleRate) || 48000));
    const ctx = this._ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const buffer = ctx.createBuffer(2, frames, rate);
    buffer.copyToChannel(left, 0);
    buffer.copyToChannel(right, 1);

    const now = ctx.currentTime;
    // Keep audio tightly synced to live edge (~20–120ms); snap back if drifted.
    if (this.nextPlayTime < now || this.nextPlayTime - now > 0.14) {
      this.nextPlayTime = now + 0.02;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.gainNode);
    src.start(this.nextPlayTime);
    this.nextPlayTime += buffer.duration;
  }

  getLatencyMs() {
    if (!this.ctx) return 0;
    const queued = Math.max(0, this.nextPlayTime - this.ctx.currentTime);
    const hw = (this.ctx.baseLatency || 0) + (this.ctx.outputLatency || 0);
    return Math.round((queued + hw) * 1000);
  }

  dispose() {
    this.nextPlayTime = 0;
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.gainNode = null;
      this.compressor = null;
    }
  }
}
