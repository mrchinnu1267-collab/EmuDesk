/**
 * Hardware-preferred WebCodecs VideoDecoder + WebGL2/2D VideoFrame renderer
 * for the isolated Virtual Android H.264 stream with bounded decode queue & recovery.
 */
export function createVirtualH264Decoder({ canvas, onMetrics = () => {}, onError = () => {} }) {
  if (typeof VideoDecoder === 'undefined') {
    throw new Error('WebCodecs VideoDecoder is not available in this renderer.');
  }

  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    desynchronized: true,
    powerPreference: 'high-performance'
  });
  const ctx2d = gl ? null : canvas.getContext('2d');

  let glResources = null;
  if (gl) {
    const vsSrc = `#version 300 es
    in vec2 a_pos; out vec2 v_uv;
    void main() { v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5); gl_Position = vec4(a_pos, 0.0, 1.0); }`;
    const fsSrc = `#version 300 es
    precision mediump float; uniform sampler2D u_tex; in vec2 v_uv; out vec4 outColor;
    void main() { outColor = texture(u_tex, v_uv); }`;
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const vs = compile(gl.VERTEX_SHADER, vsSrc);
    const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.useProgram(prog);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    glResources = { vs, fs, prog, vbo, tex };
  }

  let disposed = false;
  let configured = false;
  let waitingForKey = true;
  let configNal = null;
  let activeCodec = 'avc1.42E01E';
  let hwAccelMode = 'prefer-hardware';
  let pendingVideoFrame = null;
  let rafId = 0;
  let droppedFrames = 0;
  let lastReceivedFps = 0;
  let lastDeliveryDelayMs = 0;
  let lastDecodeDelayMs = 0;
  let recoveryAttempts = 0;
  const decodeStartMap = new Map();
  const decodedTs = [];
  const renderedTs = [];

  const drawFrame = () => {
    rafId = 0;
    const vf = pendingVideoFrame;
    pendingVideoFrame = null;
    if (!vf) return;
    if (disposed) {
      vf.close();
      return;
    }

    const t0 = performance.now();
    try {
      const w = vf.displayWidth || vf.codedWidth;
      const h = vf.displayHeight || vf.codedHeight;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      if (gl && glResources) {
        gl.viewport(0, 0, w, h);
        gl.bindTexture(gl.TEXTURE_2D, glResources.tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, vf);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      } else if (ctx2d) {
        ctx2d.drawImage(vf, 0, 0, w, h);
      }
      const now = Date.now();
      renderedTs.push(now);
      while (renderedTs.length && now - renderedTs[0] > 1000) renderedTs.shift();
      onMetrics({
        width: w,
        height: h,
        receivedFps: lastReceivedFps,
        decodedFps: decodedTs.length,
        renderedFps: renderedTs.length,
        droppedFrames,
        deliveryDelayMs: lastDeliveryDelayMs,
        decodeDelayMs: lastDecodeDelayMs,
        renderDelayMs: Math.round((performance.now() - t0) * 10) / 10,
        rendererBackend: gl ? `webgl2-h264 (${hwAccelMode})` : `2d-h264 (${hwAccelMode})`,
        hwAccelMode
      });
    } finally {
      vf.close();
    }
  };

  const decoder = new VideoDecoder({
    output: vf => {
      if (disposed) {
        vf.close();
        return;
      }
      const now = Date.now();
      const submittedAt = decodeStartMap.get(vf.timestamp);
      if (submittedAt !== undefined) {
        decodeStartMap.delete(vf.timestamp);
        lastDecodeDelayMs = Math.round((performance.now() - submittedAt) * 10) / 10;
      }
      decodedTs.push(now);
      while (decodedTs.length && now - decodedTs[0] > 1000) decodedTs.shift();
      if (pendingVideoFrame) {
        pendingVideoFrame.close();
        droppedFrames += 1;
      }
      pendingVideoFrame = vf;
      if (!rafId) {
        rafId = requestAnimationFrame(drawFrame);
      }
    },
    error: err => {
      configured = false;
      waitingForKey = true;
      decodeStartMap.clear();
      recoveryAttempts += 1;
      onError(err?.message || 'H.264 VideoDecoder error.', { recoverable: recoveryAttempts <= 2 });
    }
  });

  const probeHardwareSupport = codec => {
    if (typeof VideoDecoder.isConfigSupported !== 'function') return;
    VideoDecoder.isConfigSupported({
      codec,
      hardwareAcceleration: 'prefer-hardware',
      optimizeForLatency: true
    }).then(res => {
      if (disposed) return;
      hwAccelMode = res?.supported ? 'prefer-hardware' : 'no-preference';
    }).catch(() => {});
  };

  return {
    pushPacket(pkt) {
      if (disposed || !pkt?.data || decoder.state === 'closed') return;
      if (pkt.receivedFps !== undefined) lastReceivedFps = pkt.receivedFps;
      if (pkt.emittedAtMs) {
        lastDeliveryDelayMs = Math.max(0, Date.now() - pkt.emittedAtMs);
      }

      if (pkt.type === 'config') {
        configNal = pkt.data instanceof Uint8Array ? pkt.data : new Uint8Array(pkt.data);
        activeCodec = pkt.codec || activeCodec || 'avc1.42E01E';
        probeHardwareSupport(activeCodec);
        try {
          if (decoder.state === 'configured') {
            decoder.reset();
          }
          decoder.configure({ codec: activeCodec, hardwareAcceleration: 'prefer-hardware', optimizeForLatency: true });
          configured = true;
          waitingForKey = true;
        } catch (err) {
          configured = false;
          onError(err?.message || 'Failed to configure H.264 VideoDecoder.', { recoverable: false });
        }
        return;
      }

      if (!configured) {
        if (configNal && pkt.isKeyFrame && decoder.state === 'unconfigured') {
          try {
            decoder.configure({ codec: activeCodec, hardwareAcceleration: 'no-preference', optimizeForLatency: true });
            configured = true;
          } catch {
            return;
          }
        } else {
          return;
        }
      }

      // Bounded decode queue backpressure: avoid frame pileup by skipping non-keyframes under load.
      if ((decoder.decodeQueueSize || 0) > 3 && !pkt.isKeyFrame) {
        droppedFrames += 1;
        waitingForKey = true;
        return;
      }
      if (waitingForKey && !pkt.isKeyFrame) return;

      let payload = pkt.data instanceof Uint8Array ? pkt.data : new Uint8Array(pkt.data);
      if (pkt.isKeyFrame && configNal) {
        const merged = new Uint8Array(configNal.byteLength + payload.byteLength);
        merged.set(configNal, 0);
        merged.set(payload, configNal.byteLength);
        payload = merged;
        configNal = null;
      }
      waitingForKey = false;

      const tsUs = Number(pkt.timestampUs) || 0;
      decodeStartMap.set(tsUs, performance.now());
      if (decodeStartMap.size > 64) {
        const firstKey = decodeStartMap.keys().next().value;
        decodeStartMap.delete(firstKey);
      }

      try {
        decoder.decode(new EncodedVideoChunk({
          type: pkt.isKeyFrame ? 'key' : 'delta',
          timestamp: tsUs,
          data: payload
        }));
      } catch (err) {
        droppedFrames += 1;
        waitingForKey = true;
        onError(err?.message || 'H.264 decode failed.', { recoverable: recoveryAttempts <= 2 });
      }
    },
    getStats() {
      return { droppedFrames, hwAccelMode, decodeQueueSize: decoder.decodeQueueSize || 0 };
    },
    dispose() {
      disposed = true;
      decodeStartMap.clear();
      if (rafId) cancelAnimationFrame(rafId);
      if (pendingVideoFrame) {
        pendingVideoFrame.close();
        pendingVideoFrame = null;
      }
      try { decoder.close(); } catch {}
      if (gl && glResources) {
        try {
          gl.deleteTexture(glResources.tex);
          gl.deleteBuffer(glResources.vbo);
          gl.deleteProgram(glResources.prog);
          gl.deleteShader(glResources.vs);
          gl.deleteShader(glResources.fs);
        } catch {}
      }
    }
  };
}
