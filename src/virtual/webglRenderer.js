const VERTEX_SHADER = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision mediump float;
uniform sampler2D u_tex;
in vec2 v_uv;
out vec4 outColor;
void main() {
  outColor = texture(u_tex, v_uv);
}`;

function compileShader(gl, type, src) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`WebGL2 shader error: ${log}`);
  }
  return shader;
}

/**
 * GPU-accelerated WebGL2 texture renderer for RGBA8888 / RGB888 frames.
 * Avoids CPU ImageData allocation and 2D canvas software blit overhead.
 */
export function createVirtualFrameRenderer(canvas) {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    desynchronized: true,
    powerPreference: 'high-performance'
  });

  if (!gl) {
    const ctx2d = canvas.getContext('2d');
    return {
      backend: '2d',
      draw(packet) {
        if (!ctx2d) return;
        if (canvas.width !== packet.width || canvas.height !== packet.height) {
          canvas.width = packet.width;
          canvas.height = packet.height;
        }
        if (packet.format === 'RGBA8888') {
          const bytes = packet.data instanceof Uint8ClampedArray
            ? packet.data
            : new Uint8ClampedArray(packet.data.buffer || packet.data, packet.data.byteOffset || 0, packet.width * packet.height * 4);
          ctx2d.putImageData(new ImageData(bytes, packet.width, packet.height), 0, 0);
        } else if (packet.format === 'RGB888') {
          const src = packet.data instanceof Uint8Array ? packet.data : new Uint8Array(packet.data);
          const rgba = new Uint8ClampedArray(packet.width * packet.height * 4);
          for (let i = 0, j = 0; i < src.length && j < rgba.length; i += 3, j += 4) {
            rgba[j] = src[i];
            rgba[j + 1] = src[i + 1];
            rgba[j + 2] = src[i + 2];
            rgba[j + 3] = 255;
          }
          ctx2d.putImageData(new ImageData(rgba, packet.width, packet.height), 0, 0);
        }
      },
      dispose() {}
    };
  }

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.useProgram(program);

  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(program, 'a_pos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

  let texW = 0;
  let texH = 0;
  let texFmt = '';

  return {
    backend: 'webgl2',
    draw(packet) {
      if (canvas.width !== packet.width || canvas.height !== packet.height) {
        canvas.width = packet.width;
        canvas.height = packet.height;
      }
      gl.viewport(0, 0, packet.width, packet.height);
      const src = packet.data instanceof Uint8Array
        ? packet.data
        : new Uint8Array(packet.data.buffer || packet.data, packet.data.byteOffset || 0, packet.data.byteLength);

      const isRgb = packet.format === 'RGB888';
      const internalFmt = isRgb ? gl.RGB8 : gl.RGBA8;
      const glFmt = isRgb ? gl.RGB : gl.RGBA;

      gl.bindTexture(gl.TEXTURE_2D, tex);
      if (texW !== packet.width || texH !== packet.height || texFmt !== packet.format) {
        texW = packet.width;
        texH = packet.height;
        texFmt = packet.format;
        gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, packet.width, packet.height, 0, glFmt, gl.UNSIGNED_BYTE, src);
      } else {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, packet.width, packet.height, glFmt, gl.UNSIGNED_BYTE, src);
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    dispose() {
      try {
        gl.deleteTexture(tex);
        gl.deleteBuffer(vbo);
        gl.deleteProgram(program);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
      } catch {
        /* ignore cleanup errors */
      }
    }
  };
}
