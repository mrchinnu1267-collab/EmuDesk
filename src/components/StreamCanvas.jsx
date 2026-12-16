import React, { useEffect, useRef, useState } from 'react';

/**
 * Hardware-accelerated H.264 stream canvas powered by Chromium WebCodecs
 * VideoDecoder and requestAnimationFrame pacing (supports 60–164 Hz displays).
 */
export default function StreamCanvas({
  serial,
  active,
  canvasRef,
  isVirtual = false,
  virtualId = '',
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
  const droppedCountRef = useRef(0);
  const renderMsTotalRef = useRef(0);
  const renderSamplesRef = useRef(0);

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
    let lastPtsUs = -1;
    let basePtsUs = null;
    configPacketRef.current = null;
    configuredCodecRef.current = '';
    waitingForKeyRef.current = true;
    streamFpsCountRef.current = 0;
    renderHzCountRef.current = 0;
    droppedCountRef.current = 0;
    renderMsTotalRef.current = 0;
    renderSamplesRef.current = 0;
    let h264FramesDecoded = 0;
    let pendingRgba = null;

    const requestLiveSync = () => {
      if (isVirtual) return;
      const now = performance.now();
      if (now - lastResetAt >= 1200) {
        lastResetAt = now;
        window.androidDesk.resetStreamVideo?.(serial).catch(() => {});
      }
    };

    const ensureDecoder = (codec, forceReconfigure = false) => {
      const targetCodec = codec || configuredCodecRef.current || 'avc1.640020';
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
          h264FramesDecoded += 1;
          const prev = latestFrameRef.current;
          latestFrameRef.current = frame;
          if (prev) {
            droppedCountRef.current += 1;
            prev.close();
          }
        },
        error: err => {
          if (!disposed) {
            waitingForKeyRef.current = true;
            onErrorRef.current?.(err?.message || 'H.264 video decoder error.');
            if (!isVirtual) {
              window.androidDesk.resetStreamVideo?.(serial).catch(() => {});
            }
          }
        }
      });

      decoder.configure({
        codec: targetCodec,
        optimizeForLatency: true,
        hardwareAcceleration: 'no-preference'
      });

      configuredCodecRef.current = targetCodec;
      decoderRef.current = decoder;
      waitingForKeyRef.current = true;
      return decoder;
    };

    const handleVideoPacket = packet => {
      if (disposed || !packet) return;
      const bytes = packet.data instanceof Uint8Array ? packet.data : new Uint8Array(packet.data);

      const isConfig = Boolean(packet.isConfig || packet.type === 'config');
      const pktPtsUs = packet.ptsUs ?? packet.timestampUs;

      if (isConfig) {
        configPacketRef.current = bytes;
        ensureDecoder(packet.codec, true);
        return;
      }

      if (waitingForKeyRef.current && !packet.isKeyFrame) {
        return;
      }

      const decoder = ensureDecoder(packet.codec, false);
      if (!decoder || decoder.state !== 'configured') return;

      // Flush multi-frame VideoDecoder backlog instead of letting latency buffer up.
      if (decoder.decodeQueueSize >= 8 && !packet.isKeyFrame) {
        waitingForKeyRef.current = true;
        try {
          decoder.reset();
          const cfgCodec = configuredCodecRef.current || packet.codec || 'avc1.640020';
          decoder.configure({
            codec: cfgCodec,
            optimizeForLatency: true,
            hardwareAcceleration: 'no-preference'
          });
        } catch {
          ensureDecoder(packet.codec, true);
        }
        requestLiveSync();
        return;
      }

      let chunkData = bytes;
      if (packet.isKeyFrame && configPacketRef.current) {
        const cfg = configPacketRef.current;
        const combined = new Uint8Array(cfg.length + bytes.length);
        combined.set(cfg, 0);
        combined.set(bytes, cfg.length);
        chunkData = combined;
      }

      let rawTs;
      if (Number.isSafeInteger(pktPtsUs) && pktPtsUs > 0) {
        if (basePtsUs === null || pktPtsUs < basePtsUs) {
          basePtsUs = pktPtsUs;
        }
        rawTs = pktPtsUs - basePtsUs;
      } else {
        rawTs = Math.round(performance.now() * 1000);
      }
      if (!Number.isSafeInteger(rawTs) || rawTs < 0) {
        rawTs = lastPtsUs + 1;
      }
      const monotonicTs = rawTs > lastPtsUs ? rawTs : lastPtsUs + 1;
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
    };

    const unsubscribe = isVirtual
      ? window.androidDesk.virtual?.onH264Packet?.(packet => {
          if (packet?.instanceId === virtualId) handleVideoPacket(packet);
        })
      : window.androidDesk.onStreamPacket?.(packet => {
          if (packet?.serial === serial) handleVideoPacket(packet);
        });

    const unsubRgba = isVirtual
      ? window.androidDesk.virtual?.onFramePacket?.(frame => {
          if (disposed || !frame || frame.instanceId !== virtualId || h264FramesDecoded > 0) return;
          streamFpsCountRef.current += 1;
          pendingRgba = frame;
        })
      : null;

    let rafId = 0;
    let cachedCtx = null;
    const renderLoop = () => {
      if (disposed) return;
      renderHzCountRef.current += 1;

      const frame = latestFrameRef.current;
      const canvas = canvasRef.current;
      if (frame && canvas) {
        const t0 = performance.now();
        latestFrameRef.current = null;
        if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
          canvas.width = frame.displayWidth;
          canvas.height = frame.displayHeight;
          const nextDims = { width: frame.displayWidth, height: frame.displayHeight };
          setDims(nextDims);
          onDimensionsRef.current?.(nextDims);
          cachedCtx = null;
        }
        if (!cachedCtx) {
          cachedCtx = canvas.getContext('2d', { alpha: false, desynchronized: true });
        }
        if (cachedCtx) {
          cachedCtx.drawImage(frame, 0, 0, canvas.width, canvas.height);
        }
        frame.close();
        renderMsTotalRef.current += performance.now() - t0;
        renderSamplesRef.current += 1;
      } else if (isVirtual && pendingRgba && canvas && h264FramesDecoded === 0) {
        const t0 = performance.now();
        const rgbaPkt = pendingRgba;
        pendingRgba = null;
        const w = rgbaPkt.width || 0;
        const h = rgbaPkt.height || 0;
        if (w > 0 && h > 0 && rgbaPkt.rgba) {
          if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
            const nextDims = { width: w, height: h };
            setDims(nextDims);
            onDimensionsRef.current?.(nextDims);
            cachedCtx = null;
          }
          if (!cachedCtx) {
            cachedCtx = canvas.getContext('2d', { alpha: false, desynchronized: true });
          }
          if (cachedCtx) {
            const bytes = rgbaPkt.rgba instanceof Uint8ClampedArray
              ? rgbaPkt.rgba
              : new Uint8ClampedArray(rgbaPkt.rgba.buffer || rgbaPkt.rgba, rgbaPkt.rgba.byteOffset || 0, w * h * 4);
            cachedCtx.putImageData(new ImageData(bytes, w, h), 0, 0);
          }
          renderMsTotalRef.current += performance.now() - t0;
          renderSamplesRef.current += 1;
        }
      }

      rafId = requestAnimationFrame(renderLoop);
    };
    rafId = requestAnimationFrame(renderLoop);

    const statsTimer = setInterval(() => {
      const avgRenderMs = renderSamplesRef.current
        ? Number((renderMsTotalRef.current / renderSamplesRef.current).toFixed(2))
        : 0;
      onMetricsRef.current?.({
        streamFps: streamFpsCountRef.current,
        renderHz: renderHzCountRef.current,
        renderMs: avgRenderMs,
        droppedFrames: droppedCountRef.current
      });
      streamFpsCountRef.current = 0;
      renderHzCountRef.current = 0;
      droppedCountRef.current = 0;
      renderMsTotalRef.current = 0;
      renderSamplesRef.current = 0;
    }, 1000);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearInterval(statsTimer);
      unsubscribe?.();
      unsubRgba?.();
      pendingRgba = null;
      if (latestFrameRef.current) {
        latestFrameRef.current.close();
        latestFrameRef.current = null;
      }
      if (decoderRef.current && decoderRef.current.state !== 'closed') {
        try { decoderRef.current.close(); } catch { /* ignore */ }
      }
      decoderRef.current = null;
    };
  }, [active, serial, isVirtual, virtualId, canvasRef]);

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
