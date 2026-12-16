function validateAudioPacket(packet) {
  if (!packet || typeof packet !== 'object') {
    throw new Error('Empty audio packet.');
  }
  const bytes = Buffer.isBuffer(packet.audio)
    ? packet.audio
    : packet.audio instanceof Uint8Array
      ? Buffer.from(packet.audio)
      : null;
  if (!bytes || bytes.length === 0) {
    return null;
  }

  const fmt = packet.format || {};
  const sampleRate = Math.max(8000, Math.min(48000, Number(fmt.samplingRate) || 48000));
  const channels = fmt.channels === 'Mono' || fmt.channels === 0 ? 1 : 2;
  const sampleFormat = fmt.format === 'AUD_FMT_U8' || fmt.format === 0 ? 'AUD_FMT_U8' : 'AUD_FMT_S16';
  const timestampUs = Number(packet.timestamp) || 0;

  return {
    sampleRate,
    channels,
    sampleFormat,
    timestampUs,
    data: bytes
  };
}

/**
 * Isolated gRPC PCM audio stream manager for Virtual Android instances only.
 * Connects to Android Emulator's EmulatorController.streamAudio RPC without modifying physical scrcpy audio.
 */
class VirtualAudioStreamManager {
  constructor({ emitPacket = () => {}, emitStatus = () => {}, onError = () => {} } = {}) {
    this.emitPacket = emitPacket;
    this.emitStatus = emitStatus;
    this.onError = onError;
    this.streams = new Map();
  }

  start(instanceId, grpcClient, formatOptions = {}) {
    this.stop(instanceId);

    const reqFormat = {
      samplingRate: Math.max(8000, Math.min(48000, Number(formatOptions.samplingRate) || 48000)),
      channels: formatOptions.channels === 'Mono' ? 'Mono' : 'Stereo',
      format: formatOptions.format === 'AUD_FMT_U8' ? 'AUD_FMT_U8' : 'AUD_FMT_S16',
      mode: 'MODE_REAL_TIME'
    };

    const state = {
      instanceId,
      active: true,
      packetsReceived: 0,
      bytesReceived: 0,
      sampleRate: reqFormat.samplingRate,
      channels: reqFormat.channels === 'Mono' ? 1 : 2,
      sampleFormat: reqFormat.format,
      lastTimestampUs: 0,
      handle: null
    };

    let handle;
    try {
      handle = grpcClient.streamAudio(
        reqFormat,
        rawPacket => {
          if (!state.active) return;
          try {
            const parsed = validateAudioPacket(rawPacket);
            if (!parsed) return;
            state.packetsReceived += 1;
            state.bytesReceived += parsed.data.length;
            state.sampleRate = parsed.sampleRate;
            state.channels = parsed.channels;
            state.sampleFormat = parsed.sampleFormat;
            state.lastTimestampUs = parsed.timestampUs;

            if (state.packetsReceived === 1) {
              this.emitStatus({
                instanceId,
                status: 'streaming',
                sampleRate: parsed.sampleRate,
                channels: parsed.channels,
                sampleFormat: parsed.sampleFormat
              });
            }

            this.emitPacket({
              instanceId,
              seq: state.packetsReceived,
              sampleRate: parsed.sampleRate,
              channels: parsed.channels,
              sampleFormat: parsed.sampleFormat,
              timestampUs: parsed.timestampUs,
              emittedAtMs: Date.now(),
              data: parsed.data
            });
          } catch (err) {
            this.onError(instanceId, err);
          }
        },
        err => {
          if (!state.active) return;
          const msg = err?.message || 'gRPC audio stream error.';
          const unavailable = err?.code === 12 || /UNIMPLEMENTED|unsupported|disabled/i.test(msg);
          this.stop(instanceId);
          this.emitStatus({
            instanceId,
            status: unavailable ? 'unsupported' : 'error',
            reason: msg
          });
          this.onError(instanceId, err);
        }
      );
    } catch (err) {
      this.emitStatus({
        instanceId,
        status: 'error',
        reason: err?.message || 'Could not start gRPC audio stream.'
      });
      return { started: false, reason: 'start_failed', message: err?.message || 'Could not start audio stream.' };
    }

    state.handle = handle;
    this.streams.set(instanceId, state);
    this.emitStatus({
      instanceId,
      status: 'connecting',
      sampleRate: state.sampleRate,
      channels: state.channels,
      sampleFormat: state.sampleFormat
    });
    return { started: true, instanceId, sampleRate: state.sampleRate, channels: state.channels };
  }

  getMetrics(instanceId) {
    const state = this.streams.get(instanceId);
    if (!state) {
      return { active: false, packetsReceived: 0, bytesReceived: 0, sampleRate: 0, channels: 0 };
    }
    return {
      active: state.active,
      packetsReceived: state.packetsReceived,
      bytesReceived: state.bytesReceived,
      sampleRate: state.sampleRate,
      channels: state.channels
    };
  }

  stop(instanceId) {
    const state = this.streams.get(instanceId);
    if (!state) return false;
    state.active = false;
    this.streams.delete(instanceId);
    try {
      state.handle?.cancel?.();
    } catch {
      /* ignore cancel errors */
    }
    this.emitStatus({ instanceId, status: 'stopped' });
    return true;
  }

  stopAll() {
    for (const id of [...this.streams.keys()]) {
      this.stop(id);
    }
  }
}

module.exports = {
  VirtualAudioStreamManager,
  validateAudioPacket
};
