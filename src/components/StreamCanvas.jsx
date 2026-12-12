import React, { useEffect, useRef, useState } from 'react';
import { annexBToAvcc, buildAvccDescription } from './h264Avcc.js';

/**
 * Hardware-accelerated H.264 stream canvas powered by Chromium WebCodecs
 * VideoDecoder and requestAnimationFrame pacing (supports 60–164 Hz displays).
 */
export default function StreamCanvas({
  serial,
  active,
  canvasRef,
  cursor = 'crosshair',
  largeScreen = false,
  onDimensions,
  onMetrics,
  onError
}) {
  const [dims, setDims] = useState(null);
  const decoderRef = useRef(null);
  const configPacketRef = useRef(null);
  const configuredCodecRef = useRef('');
  const waitingForKeyRef = useRef(true);
  const latestFrameRef = useRef(null);
  const streamFpsCountRef = useRef(0);
  const renderHzCountRef = useRef(0);

  // Keep callbacks in refs so parent re-renders (e.g. FPS stats) never tear down VideoDecoder.
  const onDimensionsRef = useRef(onDimensions);
  const onMetricsRef = useRef(onMetrics);
  const onErrorRef = useRef(onError);
  onDimensionsRef.current = onDimensions;
  onMetricsRef.current = onMetrics;
  onErrorRef.current = onError;

  useEffect(() => {
    if (!active || !serial) return;

    if (typeof window.VideoDecoder !== 'function') {
      onErrorRef.current?.('WebCodecs VideoDecoder is unavailable in this Electron runtime.');
      return;
    }

    let disposed = false;
    let lastResetAt = 0;
    let lastPtsUs = 0;
    let basePtsUs = null;
    configPacketRef.current = null;
    configuredCodecRef.current = '';
    waitingForKeyRef.current = true;
    streamFpsCountRef.current = 0;
    renderHzCountRef.current = 0;

    const requestLiveSync = () => {
      const now = performance.now();
      if (now - lastResetAt >= 1200) {
        lastResetAt = now;
        window.androidDesk.resetStreamVideo?.(serial).catch(() => {});
      }
    };

    let cachedCtx = null;
    let avccConfig = null;

    const drawVideoFrame = frame => {
      const canvas = canvasRef.current;
      if (!canvas) {
        frame.close();
        return;
      }
      if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
        canvas.width = frame.displayWidth;
        canvas.height = frame.displayHeight;
        const nextDims = { width: frame.displayWidth, height: frame.displayHeight };
        setDims(nextDims);
        onDimensionsRef.current?.(nextDims);
        cachedCtx = null;
      }
      if (!cachedCtx) {
        cachedCtx = canvas.getContext('2d', { alpha: false });
      }
      if (cachedCtx) {
        cachedCtx.drawImage(frame, 0, 0, canvas.width, canvas.height);
      }
      frame.close();
    };

    const ensureDecoder = (codec, forceReconfigure = false) => {
      const targetCodec = avccConfig?.codec || codec || configuredCodecRef.current || 'avc1.640020';
      if (
        !forceReconfigure &&
        decoderRef.current &&
        configuredCodecRef.current === targetCodec &&
        decoderRef.current.state === 'configured'
      ) {
        return decoderRef.current;
      }

      if (decoderRef.current && decoderRef.current.state !== 'closed') {
        try { decoderRef.current.close(); } catch { /* ignore */ }
      }

      const decoder = new window.VideoDecoder({
        output: frame => {
          if (disposed) {
            frame.close();
            return;
          }
          streamFpsCountRef.current += 1;
          renderHzCountRef.current += 1;
          drawVideoFrame(frame);
        },
        error: err => {
          if (!disposed) {
            waitingForKeyRef.current = true;
            onErrorRef.current?.(err?.message || 'H.264 video decoder error.');
            window.androidDesk.resetStreamVideo?.(serial).catch(() => {});
          }
        }
      });

      const cfg = {
        codec: targetCodec,
        optimizeForLatency: true,
        hardwareAcceleration: 'prefer-software'
      };
      if (avccConfig?.description) {
        cfg.description = avccConfig.description;
      }
      decoder.configure(cfg);

      configuredCodecRef.current = targetCodec;
      decoderRef.current = decoder;
      waitingForKeyRef.current = true;
      return decoder;
    };

    const unsubscribe = window.androidDesk.onStreamPacket?.(packet => {
      if (disposed || !packet || packet.serial !== serial) return;
      const bytes = packet.data instanceof Uint8Array ? packet.data : new Uint8Array(packet.data);

      if (packet.isConfig) {
        configPacketRef.current = bytes;
        avccConfig = buildAvccDescription(bytes);
        ensureDecoder(avccConfig?.codec || packet.codec, true);
        return;
      }

      if (waitingForKeyRef.current && !packet.isKeyFrame) {
        return;
      }

      // If an IDR arrives with inline SPS/PPS before a separate config packet, extract avcC now.
      if (!avccConfig && packet.isKeyFrame) {
        const inlineAvcc = buildAvccDescription(bytes);
        if (inlineAvcc) {
          configPacketRef.current = bytes;
          avccConfig = inlineAvcc;
          ensureDecoder(inlineAvcc.codec, true);
        }
      }

      const decoder = ensureDecoder(packet.codec, false);
      if (!decoder || decoder.state !== 'configured') return;

      // Avoid overflowing decode queue without resetting the decoder and losing sync.
      if (decoder.decodeQueueSize >= 12 && !packet.isKeyFrame) {
        return;
      }

      let chunkData = bytes;
      if (avccConfig) {
        const converted = annexBToAvcc(bytes, { stripParameterSets: true });
        if (!converted) return;
        chunkData = converted;
      } else if (packet.isKeyFrame && configPacketRef.current) {
        const cfg = configPacketRef.current;
        const combined = new Uint8Array(cfg.length + bytes.length);
        combined.set(cfg, 0);
        combined.set(bytes, cfg.length);
        chunkData = combined;
      }

      let rawTs;
      if (Number.isFinite(packet.ptsUs) && packet.ptsUs > 0 && packet.ptsUs <= Number.MAX_SAFE_INTEGER) {
        if (basePtsUs === null) basePtsUs = packet.ptsUs;
        const relativeTs = Math.trunc(packet.ptsUs - basePtsUs);
        rawTs = relativeTs >= 0 && relativeTs <= Number.MAX_SAFE_INTEGER
          ? relativeTs
          : Math.round(performance.now() * 1000);
      } else {
        rawTs = Math.round(performance.now() * 1000);
      }
      const monotonicTs = Math.min(
        Number.MAX_SAFE_INTEGER,
        rawTs > lastPtsUs ? rawTs : lastPtsUs + 1
      );
      lastPtsUs = monotonicTs;

      waitingForKeyRef.current = false;
      try {
        decoder.decode(
          new window.EncodedVideoChunk({
            type: packet.isKeyFrame ? 'key' : 'delta',
            timestamp: monotonicTs,
            data: chunkData
          })
        );
      } catch (err) {
        waitingForKeyRef.current = true;
        onErrorRef.current?.(err?.message || 'Unable to decode video frame.');
        requestLiveSync();
      }
    });

    const statsTimer = setInterval(() => {
      onMetricsRef.current?.({
        streamFps: streamFpsCountRef.current,
        renderHz: renderHzCountRef.current
      });
      streamFpsCountRef.current = 0;
      renderHzCountRef.current = 0;
    }, 1000);

    return () => {
      disposed = true;
      clearInterval(statsTimer);
      unsubscribe?.();
      if (latestFrameRef.current) {
        latestFrameRef.current.close();
        latestFrameRef.current = null;
      }
      if (decoderRef.current && decoderRef.current.state !== 'closed') {
        try { decoderRef.current.close(); } catch { /* ignore */ }
      }
      decoderRef.current = null;
    };
  }, [active, serial, canvasRef]);

  const aspectRatioValue = dims && dims.width && dims.height
    ? `${dims.width} / ${dims.height}`
    : '9 / 20';
  const aspectNumber = dims && dims.width && dims.height
    ? dims.width / dims.height
    : 9 / 20;

  return (
    <canvas
      ref={canvasRef}
      className="mirror-stream-canvas"
      style={{
        display: 'block',
        '--mirror-ar': String(aspectNumber),
        width: largeScreen
          ? 'min(calc(100vw - var(--mirror-pad-x, 24px)), calc((100vh - 96px) * var(--mirror-ar)))'
          : 'auto',
        height: 'auto',
        maxWidth: '100%',
        maxHeight: largeScreen ? 'calc(100vh - 96px)' : '680px',
        aspectRatio: aspectRatioValue,
        minWidth: dims ? undefined : '280px',
        minHeight: dims ? undefined : '560px',
        borderRadius: largeScreen ? '6px' : '8px',
        boxShadow: '0 8px 28px #18233a20',
        background: '#0f172a',
        cursor,
        touchAction: 'none',
        userSelect: 'none',
        outline: 'none'
      }}
    />
  );
}
