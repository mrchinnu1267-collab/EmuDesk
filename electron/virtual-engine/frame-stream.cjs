const VALID_FORMATS = new Set(['PNG', 'RGBA8888', 'RGB888']);

function validateFramePayload(frame) {
  if (!frame || typeof frame !== 'object') {
    throw new Error('Empty frame payload.');
  }
  const width = Number(frame.format?.width || frame.width);
  const height = Number(frame.format?.height || frame.height);
  if (!Number.isInteger(width) || width <= 0 || width > 7680 || !Number.isInteger(height) || height <= 0 || height > 7680) {
    throw new Error(`Invalid frame dimensions: ${width}x${height}`);
  }
  const format = typeof frame.format === 'string'
    ? frame.format
    : typeof frame.format?.format === 'string'
      ? frame.format.format
      : 'RGBA8888';

  if (!VALID_FORMATS.has(format)) {
    throw new Error(`Unsupported frame pixel format: ${format}`);
  }

  const data = Buffer.isBuffer(frame.image)
    ? frame.image
    : frame.image instanceof Uint8Array
      ? Buffer.from(frame.image)
      : null;

  if (!data || data.length === 0) {
    throw new Error('Frame image buffer is empty.');
  }

  if (format === 'RGBA8888' && data.length < width * height * 4) {
    throw new Error(`RGBA8888 buffer truncated (${data.length} < ${width * height * 4}).`);
  }
  if (format === 'RGB888' && data.length < width * height * 3) {
    throw new Error(`RGB888 buffer truncated (${data.length} < ${width * height * 3}).`);
  }

  return {
    width,
    height,
    format,
    data,
    seq: Number(frame.seq) || 0,
    timestampMs: frame.timestampUs ? Math.round(Number(frame.timestampUs) / 1000) : Date.now()
  };
}

/**
 * Bounded frame queue & genuine FPS tracker for Virtual Android gRPC streams.
 */
class VirtualFrameStreamManager {
  constructor({ maxQueueSize = 2, emitPacket = () => {}, onError = () => {} } = {}) {
    this.maxQueueSize = Math.max(1, Math.min(8, maxQueueSize));
    this.emitPacket = emitPacket;
    this.onError = onError;
    this.streams = new Map();
  }

  start(instanceId, grpcClient, formatOptions = {}) {
    this.stop(instanceId);

    const state = {
      instanceId,
      latestFrame: null,
      droppedFrames: 0,
      lastSeq: 0,
      frameTimestamps: [],
      generatedTimestamps: [],
      lastFrameAtMs: 0,
      frameTimeMs: 0,
      fps: 0,
      emulatorFps: 0,
      handle: null
    };

    const handle = grpcClient.streamScreenshot(
      formatOptions,
      rawFrame => {
        try {
          const parsed = validateFramePayload(rawFrame);
          const now = Date.now();
          if (state.lastFrameAtMs > 0) {
            const delta = Math.max(0, now - state.lastFrameAtMs);
            state.frameTimeMs = state.frameTimeMs > 0
              ? Number((state.frameTimeMs * 0.8 + delta * 0.2).toFixed(2))
              : delta;
          }
          state.lastFrameAtMs = now;
          state.frameTimestamps.push(now);
          while (state.frameTimestamps.length && now - state.frameTimestamps[0] > 1000) {
            state.frameTimestamps.shift();
          }
          state.fps = state.frameTimestamps.length;

          let seqDelta = 1;
          if (state.lastSeq > 0 && parsed.seq > state.lastSeq + 1) {
            const gap = parsed.seq - state.lastSeq - 1;
            state.droppedFrames += gap;
            seqDelta = gap + 1;
          }
          if (parsed.seq > 0) {
            state.lastSeq = parsed.seq;
          }
          for (let g = 0; g < Math.min(seqDelta, 30); g++) {
            state.generatedTimestamps.push(now);
          }
          while (state.generatedTimestamps.length && now - state.generatedTimestamps[0] > 1000) {
            state.generatedTimestamps.shift();
          }
          state.emulatorFps = state.generatedTimestamps.length;

          const packet = {
            instanceId,
            width: parsed.width,
            height: parsed.height,
            format: parsed.format,
            seq: parsed.seq,
            timestamp: parsed.timestampMs,
            emittedAtMs: now,
            fps: state.fps,
            emulatorFps: state.emulatorFps,
            frameTimeMs: state.frameTimeMs,
            droppedFrames: state.droppedFrames,
            data: parsed.data
          };
          state.latestFrame = packet;
          this.emitPacket(packet);
        } catch (err) {
          state.droppedFrames += 1;
          this.onError(instanceId, err);
        }
      },
      err => {
        this.onError(instanceId, err);
      }
    );

    state.handle = handle;
    this.streams.set(instanceId, state);
    return { started: true, instanceId };
  }

  consumeLatestFrame(instanceId) {
    const state = this.streams.get(instanceId);
    if (!state || !state.latestFrame) return null;
    const latest = state.latestFrame;
    state.latestFrame = null;
    return latest;
  }

  getMetrics(instanceId) {
    const state = this.streams.get(instanceId);
    if (!state) return { active: false, fps: 0, frameTimeMs: 0, droppedFrames: 0, queueDepth: 0 };
    return {
      active: true,
      fps: state.fps,
      frameTimeMs: state.frameTimeMs,
      droppedFrames: state.droppedFrames,
      queueDepth: state.latestFrame ? 1 : 0
    };
  }

  stop(instanceId) {
    const state = this.streams.get(instanceId);
    if (!state) return false;
    state.handle?.cancel?.();
    state.latestFrame = null;
    state.frameTimestamps.length = 0;
    this.streams.delete(instanceId);
    return true;
  }

  stopAll() {
    for (const instanceId of [...this.streams.keys()]) {
      this.stop(instanceId);
    }
  }
}

module.exports = {
  VirtualFrameStreamManager,
  validateFramePayload
};
