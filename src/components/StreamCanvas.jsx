import React, { useEffect, useRef, useState } from 'react';
import { annexBToAvcc, buildAvccDescription } from './h264Avcc.js';

const VERTEX_SHADER = `
  attribute vec2 a_pos;
  varying vec2 v_uv;
  void main() {
    gl_Position = vec4(a_pos, 0.0, 1.0);
    v_uv = vec2((a_pos.x + 1.0) * 0.5, 1.0 - (a_pos.y + 1.0) * 0.5);
  }
`;

const FRAGMENT_SHADER = `
  precision mediump float;
  uniform sampler2D u_tex;
  varying vec2 v_uv;
  void main() {
    gl_FragColor = texture2D(u_tex, v_uv);
  }
`;

function createGlRenderer(canvas) {
  const gl =
    canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' }) ||
    canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'high-performance' });
  if (!gl) return null;

  const compile = (type, src) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  };

  const vs = compile(gl.VERTEX_SHADER, VERTEX_SHADER);
  const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  if (!vs || !fs) return null;

  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const posLoc = gl.getAttribLocation(program, 'a_pos');
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  gl.useProgram(program);

  return {
    draw(frame) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    dispose() {
      try {
        gl.deleteTexture(tex);
        gl.deleteBuffer(buf);
        gl.deleteProgram(program);
      } catch { /* ignore */ }
    }
  };
}

/**
 * Hardware-first WebCodecs H.264 stream canvas with WebGL GPU texture upload,
 * bounded 1-frame vsync mailbox, automatic software fallback, and live telemetry.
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
    let avccConfig = null;
    let hwMode = 'prefer-hardware';
    let hwLabel = 'Hardware';
    let configureSeq = 0;
    let isConfiguring = false;
    let pendingKeyFrame = null;
    let totalDecoded = 0;

    // Telemetry counters & EMAs
    let decodedInWindow = 0;
    let rafTicksInWindow = 0;
    let droppedFrames = 0;
    let decoderErrors = 0;
    let decodeMsEma = 0;
    let renderMsEma = 0;
    let latencyMsEma = 0;
    const decodeStartMap = new Map();

    // Renderer state (WebGL preferred, Canvas2D fallback)
    let glRenderer = null;
    let ctx2d = null;
    let rendererInitDone = false;

    configPacketRef.current = null;
    configuredCodecRef.current = '';
    waitingForKeyRef.current = true;

    const requestLiveSync = () => {
      const now = performance.now();
      if (now - lastResetAt >= 1000) {
        lastResetAt = now;
        window.androidDesk.resetStreamVideo?.(serial).catch(() => {});
      }
    };

    const closeLatestFrame = () => {
      if (latestFrameRef.current) {
        latestFrameRef.current.close();
        latestFrameRef.current = null;
      }
    };

    const drawFrameToCanvas = frame => {
      const canvas = canvasRef.current;
      if (!canvas) {
        frame.close();
        return;
      }
      const t0 = performance.now();
      if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
        canvas.width = frame.displayWidth;
        canvas.height = frame.displayHeight;
        const nextDims = { width: frame.displayWidth, height: frame.displayHeight };
        setDims(nextDims);
        onDimensionsRef.current?.(nextDims);
      }
      if (!rendererInitDone) {
        rendererInitDone = true;
        glRenderer = createGlRenderer(canvas);
        if (!glRenderer) {
          ctx2d = canvas.getContext('2d', { alpha: false });
        }
      }
      if (glRenderer) {
        glRenderer.draw(frame);
      } else if (ctx2d) {
        ctx2d.drawImage(frame, 0, 0, canvas.width, canvas.height);
      }
      frame.close();
      const dt = performance.now() - t0;
      renderMsEma = renderMsEma ? renderMsEma * 0.8 + dt * 0.2 : dt;
    };

    const submitChunk = (decoder, packet, bytes) => {
      if (!decoder || decoder.state !== 'configured') return;
      if (decoder.decodeQueueSize >= 6 && !packet.isKeyFrame) {
        droppedFrames += 1;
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

      if (decodeStartMap.size > 32) decodeStartMap.clear();
      decodeStartMap.set(monotonicTs, {
        perf: performance.now(),
        emittedAt: packet.emittedAt || 0
      });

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
        decoderErrors += 1;
        waitingForKeyRef.current = true;
        onErrorRef.current?.(err?.message || 'Unable to decode video frame.');
        requestLiveSync();
      }
    };

    const configureDecoderAsync = async (codec, forceReconfigure = false) => {
      const targetCodec = avccConfig?.codec || codec || configuredCodecRef.current || 'avc1.640020';
      if (
        !forceReconfigure &&
        decoderRef.current &&
        configuredCodecRef.current === targetCodec &&
        decoderRef.current.state === 'configured'
      ) {
        return;
      }

      isConfiguring = true;
      const mySeq = ++configureSeq;
      const baseCfg = {
        codec: targetCodec,
        optimizeForLatency: true
      };
      if (avccConfig?.description) {
        baseCfg.description = avccConfig.description;
      }

      let chosenAccel = hwMode;
      if (typeof window.VideoDecoder.isConfigSupported === 'function') {
        try {
          const check = await window.VideoDecoder.isConfigSupported({
            ...baseCfg,
            hardwareAcceleration: chosenAccel
          });
          if (!check?.supported && chosenAccel === 'prefer-hardware') {
            chosenAccel = 'prefer-software';
          }
        } catch {
          chosenAccel = 'prefer-software';
        }
      }

      if (disposed || mySeq !== configureSeq) {
        if (mySeq === configureSeq) isConfiguring = false;
        return;
      }

      if (decoderRef.current && decoderRef.current.state !== 'closed') {
        try { decoderRef.current.close(); } catch { /* ignore */ }
      }

      hwLabel = chosenAccel === 'prefer-hardware' ? 'Hardware' : 'Software';

      const decoder = new window.VideoDecoder({
        output: frame => {
          if (disposed) {
            frame.close();
            return;
          }
          totalDecoded += 1;
          decodedInWindow += 1;
          const started = decodeStartMap.get(frame.timestamp);
          if (started) {
            decodeStartMap.delete(frame.timestamp);
            const decMs = Math.max(0, performance.now() - started.perf);
            decodeMsEma = decodeMsEma ? decodeMsEma * 0.8 + decMs * 0.2 : decMs;
            if (started.emittedAt) {
              const e2e = Math.max(0, Date.now() - started.emittedAt);
              latencyMsEma = latencyMsEma ? latencyMsEma * 0.8 + e2e * 0.2 : e2e;
            }
          }
          // Bounded 1-frame vsync mailbox: drop unrendered stale frame rather than buffering.
          if (latestFrameRef.current) {
            latestFrameRef.current.close();
            droppedFrames += 1;
          }
          latestFrameRef.current = frame;
        },
        error: err => {
          if (disposed) return;
          decoderErrors += 1;
          waitingForKeyRef.current = true;
          // Automatic recovery: fall back to software decoder if hardware decoder errored.
          if (hwMode === 'prefer-hardware') {
            hwMode = 'prefer-software';
            hwLabel = 'Software (fallback)';
          }
          onErrorRef.current?.(err?.message || 'H.264 video decoder error.');
          configureDecoderAsync(configuredCodecRef.current, true);
          requestLiveSync();
        }
      });

      decoder.configure({
        ...baseCfg,
        hardwareAcceleration: chosenAccel
      });

      configuredCodecRef.current = targetCodec;
      decoderRef.current = decoder;
      waitingForKeyRef.current = true;
      isConfiguring = false;

      if (pendingKeyFrame) {
        const queued = pendingKeyFrame;
        pendingKeyFrame = null;
        submitChunk(decoder, queued.packet, queued.bytes);
      }
    };

    const unsubscribe = window.androidDesk.onStreamPacket?.(packet => {
      if (disposed || !packet || packet.serial !== serial) return;
      const bytes = packet.data instanceof Uint8Array ? packet.data : new Uint8Array(packet.data);

      if (packet.isConfig) {
        configPacketRef.current = bytes;
        avccConfig = buildAvccDescription(bytes);
        configureDecoderAsync(avccConfig?.codec || packet.codec, true);
        return;
      }

      if (waitingForKeyRef.current && !packet.isKeyFrame) {
        return;
      }

      if (!avccConfig && packet.isKeyFrame) {
        const inlineAvcc = buildAvccDescription(bytes);
        if (inlineAvcc) {
          configPacketRef.current = bytes;
          avccConfig = inlineAvcc;
          pendingKeyFrame = { packet, bytes };
          configureDecoderAsync(inlineAvcc.codec, true);
          return;
        }
      }

      if (isConfiguring) {
        if (packet.isKeyFrame) {
          pendingKeyFrame = { packet, bytes };
        }
        return;
      }

      const decoder = decoderRef.current;
      if (!decoder || decoder.state !== 'configured') return;
      submitChunk(decoder, packet, bytes);
    });

    let rafId = 0;
    const renderLoop = () => {
      if (disposed) return;
      rafTicksInWindow += 1;
      const frame = latestFrameRef.current;
      if (frame) {
        latestFrameRef.current = null;
        drawFrameToCanvas(frame);
      }
      rafId = requestAnimationFrame(renderLoop);
    };
    rafId = requestAnimationFrame(renderLoop);

    const statsTimer = setInterval(() => {
      if (totalDecoded === 0 && !isConfiguring && decoderRef.current?.state === 'configured') {
        requestLiveSync();
      }
      onMetricsRef.current?.({
        streamFps: decodedInWindow,
        renderHz: rafTicksInWindow,
        decodeMs: Number(decodeMsEma.toFixed(1)),
        renderMs: Number(renderMsEma.toFixed(1)),
        queueDepth: decoderRef.current?.decodeQueueSize || 0,
        droppedFrames,
        decoderErrors,
        latencyMs: Math.round(latencyMsEma),
        hwAccel: hwLabel
      });
      decodedInWindow = 0;
      rafTicksInWindow = 0;
    }, 1000);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearInterval(statsTimer);
      unsubscribe?.();
      closeLatestFrame();
      decodeStartMap.clear();
      glRenderer?.dispose();
      glRenderer = null;
      ctx2d = null;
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
