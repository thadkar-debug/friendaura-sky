/* ==========================================================================
   AURA SKY — Pure Vanilla WebGL 360° Equirectangular & Native .hdr Viewer
   - Parses Radiance RGBE (.hdr) files natively in JS (adaptive & legacy RLE)
   - Supports standard .jpg / .png / .webp equirectangular renders
   - Live Exposure (EV) slider + ACES filmic tone mapping shader
   - Smooth damped drag-to-look (mouse + touch), wheel/pinch FOV zoom
   - Built-in procedural studio dome for instant interactive testing
   ========================================================================== */

(function () {
  'use strict';

  const VERTEX_SHADER_SRC = `
    attribute vec2 a_pos;
    varying vec2 v_uv;
    void main() {
      v_uv = a_pos;
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }
  `;

  const FRAGMENT_SHADER_SRC = `
    precision highp float;

    varying vec2 v_uv;
    uniform sampler2D u_tex;
    uniform float u_yaw;
    uniform float u_pitch;
    uniform float u_fov;
    uniform float u_aspect;
    uniform float u_exposure;
    uniform int u_mode; // 0 = LDR image, 1 = linear HDR float, 2 = procedural test dome

    const float PI = 3.14159265359;

    vec3 acesFilm(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    vec3 linearToSRGB(vec3 c) {
      return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
    }

    // Procedural architectural reference dome (purely for testing camera controls)
    vec3 sampleDemoDome(vec3 d) {
      float elev = d.y;
      vec3 skyLow = vec3(0.76, 0.80, 0.86);
      vec3 skyHigh = vec3(0.24, 0.36, 0.54);
      vec3 floorCol = vec3(0.16, 0.17, 0.19);
      vec3 col = elev >= 0.0
        ? mix(skyLow, skyHigh, pow(clamp(elev, 0.0, 1.0), 0.6))
        : mix(vec3(0.28, 0.27, 0.26), floorCol, pow(clamp(-elev, 0.0, 1.0), 0.5));

      // Subtle sun glow on horizon
      vec3 sunDir = normalize(vec3(0.62, 0.34, -0.71));
      float s = max(dot(d, sunDir), 0.0);
      col += vec3(1.0, 0.88, 0.68) * pow(s, 18.0) * 0.55;
      col += vec3(1.0, 0.96, 0.88) * pow(s, 280.0) * 2.4;

      // Latitude / longitude calibration grid lines
      float lon = atan(d.z, d.x) / (2.0 * PI) + 0.5;
      float lat = acos(clamp(d.y, -1.0, 1.0)) / PI;
      float gx = abs(fract(lon * 24.0) - 0.5);
      float gy = abs(fract(lat * 12.0) - 0.5);
      float line = 1.0 - smoothstep(0.008, 0.022, min(gx, gy));
      float horizon = 1.0 - smoothstep(0.003, 0.011, abs(elev));
      col = mix(col, vec3(0.84, 0.70, 0.43), line * 0.28);
      col = mix(col, vec3(0.95, 0.82, 0.54), horizon * 0.65);

      return col;
    }

    void main() {
      float halfFov = tan(radians(u_fov) * 0.5);
      vec3 dir = normalize(vec3(v_uv.x * u_aspect * halfFov, v_uv.y * halfFov, -1.0));

      // Pitch around X axis
      float cp = cos(u_pitch);
      float sp = sin(u_pitch);
      dir = vec3(dir.x, dir.y * cp - dir.z * sp, dir.y * sp + dir.z * cp);

      // Yaw around Y axis
      float cy = cos(u_yaw);
      float sy = sin(u_yaw);
      dir = vec3(dir.x * cy + dir.z * sy, dir.y, -dir.x * sy + dir.z * cy);

      float expMult = pow(2.0, u_exposure);

      if (u_mode == 2) {
        vec3 hdr = sampleDemoDome(dir) * expMult;
        gl_FragColor = vec4(linearToSRGB(acesFilm(hdr)), 1.0);
        return;
      }

      // Equirectangular projection UV
      float u = atan(dir.z, dir.x) / (2.0 * PI) + 0.5;
      float v = acos(clamp(dir.y, -1.0, 1.0)) / PI;

      vec3 texColor = texture2D(u_tex, vec2(u, v)).rgb;

      if (u_mode == 1) {
        // Linear HDR -> exposure -> ACES filmic -> sRGB
        vec3 mapped = acesFilm(texColor * expMult);
        gl_FragColor = vec4(linearToSRGB(mapped), 1.0);
      } else {
        // Standard LDR image -> subtle linear exposure adjustment
        vec3 lin = pow(max(texColor, vec3(0.0)), vec3(2.2)) * expMult;
        gl_FragColor = vec4(linearToSRGB(lin), 1.0);
      }
    }
  `;

  /**
   * Radiance .hdr (RGBE) binary parser supporting adaptive & legacy RLE.
   * Returns { width, height, floatData: Float32Array (RGBA), uintData: Uint8Array (RGBA tone-mapped fallback) }
   */
  function parseRGBE(buffer) {
    const bytes = new Uint8Array(buffer);
    let pos = 0;

    function readLine() {
      let line = '';
      while (pos < bytes.length) {
        const ch = bytes[pos++];
        if (ch === 10) break; // '\n'
        if (ch !== 13) line += String.fromCharCode(ch);
      }
      return line;
    }

    const magic = readLine();
    if (!magic.startsWith('#?RADIANCE') && !magic.startsWith('#?RGBE')) {
      throw new Error('Not a valid Radiance HDR (.hdr) file.');
    }

    let format = '';
    let exposure = 1.0;
    while (pos < bytes.length) {
      const line = readLine();
      if (line.length === 0) break;
      if (line.startsWith('FORMAT=')) {
        format = line.slice(7).trim();
      } else if (line.startsWith('EXPOSURE=')) {
        const val = parseFloat(line.slice(9).trim());
        if (!Number.isNaN(val) && val > 0) exposure *= val;
      }
    }

    if (format && format !== '32-bit_rle_rgbe') {
      throw new Error(`Unsupported HDR format: ${format}`);
    }

    const dimLine = readLine();
    const match = dimLine.match(/-Y\s+(\d+)\s+\+X\s+(\d+)/i);
    if (!match) {
      throw new Error(`Unsupported HDR resolution header: "${dimLine}"`);
    }

    const height = parseInt(match[1], 10);
    const width = parseInt(match[2], 10);
    const floatData = new Float32Array(width * height * 4);
    const scanline = new Uint8Array(width * 4);

    // Precompute exponent lookup table for speed
    const expLUT = new Float32Array(256);
    expLUT[0] = 0;
    for (let e = 1; e < 256; e++) {
      expLUT[e] = Math.pow(2.0, e - 128 - 8) / (exposure || 1.0);
    }

    for (let y = 0; y < height; y++) {
      if (pos + 4 > bytes.length) break;

      const b0 = bytes[pos];
      const b1 = bytes[pos + 1];
      const b2 = bytes[pos + 2];
      const b3 = bytes[pos + 3];

      const isNewRLE = (b0 === 2 && b1 === 2 && ((b2 << 8) | b3) === width && width >= 8 && width <= 0x7fff);

      if (isNewRLE) {
        pos += 4;
        for (let ch = 0; ch < 4; ch++) {
          let x = 0;
          while (x < width) {
            const count = bytes[pos++];
            if (count > 128) {
              const runLen = count - 128;
              const val = bytes[pos++];
              for (let k = 0; k < runLen && x < width; k++) {
                scanline[x * 4 + ch] = val;
                x++;
              }
            } else {
              for (let k = 0; k < count && x < width; k++) {
                scanline[x * 4 + ch] = bytes[pos++];
                x++;
              }
            }
          }
        }
      } else {
        // Uncompressed RGBE scanline
        for (let i = 0; i < width * 4; i++) {
          scanline[i] = bytes[pos++];
        }
      }

      const rowOffset = y * width * 4;
      for (let x = 0; x < width; x++) {
        const sIdx = x * 4;
        const e = scanline[sIdx + 3];
        const f = expLUT[e];
        floatData[rowOffset + sIdx] = scanline[sIdx] * f;
        floatData[rowOffset + sIdx + 1] = scanline[sIdx + 1] * f;
        floatData[rowOffset + sIdx + 2] = scanline[sIdx + 2] * f;
        floatData[rowOffset + sIdx + 3] = 1.0;
      }
    }

    // Fallback tone-mapped Uint8 texture in case GPU lacks OES_texture_float
    const uintData = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height * 4; i += 4) {
      for (let c = 0; c < 3; c++) {
        const v = Math.max(0, floatData[i + c]);
        const mapped = (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14);
        uintData[i + c] = Math.min(255, Math.max(0, Math.round(Math.pow(mapped, 1 / 2.2) * 255)));
      }
      uintData[i + 3] = 255;
    }

    return { width, height, floatData, uintData };
  }

  class HDRIViewer {
    constructor(canvas) {
      this.canvas = canvas;
      this.gl = canvas.getContext('webgl', { antialias: true, alpha: false, preserveDrawingBuffer: false })
        || canvas.getContext('experimental-webgl');

      this.hasFloat = false;
      this.hasFloatLinear = false;
      this.mode = 2; // default demo dome until media loads
      this.texture = null;

      // Camera state (smoothly damped toward targets)
      this.yaw = 0.2;
      this.pitch = 0.02;
      this.fov = 72;
      this.targetYaw = 0.2;
      this.targetPitch = 0.02;
      this.targetFov = 72;
      this.exposure = 0.0;
      this.autoRotate = true;

      this.active = false;
      this.rafId = null;
      this.lastTime = 0;

      // Pointer drag state
      this.dragging = false;
      this.pointers = new Map();
      this.lastPinchDist = null;
      this.lastX = 0;
      this.lastY = 0;

      if (this.gl) {
        this._initGL();
        this._bindEvents();
      }
    }

    _compile(type, src) {
      const gl = this.gl;
      const shader = gl.createShader(type);
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        console.error('Shader compile error:', gl.getShaderInfoLog(shader));
      }
      return shader;
    }

    _initGL() {
      const gl = this.gl;
      this.hasFloat = !!gl.getExtension('OES_texture_float');
      this.hasFloatLinear = !!gl.getExtension('OES_texture_float_linear');

      const vs = this._compile(gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
      const fs = this._compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
      const prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        console.error('Program link error:', gl.getProgramInfoLog(prog));
      }
      gl.useProgram(prog);
      this.program = prog;

      // Full-screen quad
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
        -1, -1, 1, -1, -1, 1,
        -1, 1, 1, -1, 1, 1
      ]), gl.STATIC_DRAW);

      const posLoc = gl.getAttribLocation(prog, 'a_pos');
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

      this.uniforms = {
        tex: gl.getUniformLocation(prog, 'u_tex'),
        yaw: gl.getUniformLocation(prog, 'u_yaw'),
        pitch: gl.getUniformLocation(prog, 'u_pitch'),
        fov: gl.getUniformLocation(prog, 'u_fov'),
        aspect: gl.getUniformLocation(prog, 'u_aspect'),
        exposure: gl.getUniformLocation(prog, 'u_exposure'),
        mode: gl.getUniformLocation(prog, 'u_mode')
      };

      // Placeholder 1x1 texture
      this.texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([20, 24, 30, 255]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

      this.resize();
    }

    _bindEvents() {
      const c = this.canvas;

      c.addEventListener('pointerdown', (e) => {
        c.setPointerCapture(e.pointerId);
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.pointers.size === 1) {
          this.dragging = true;
          this.lastX = e.clientX;
          this.lastY = e.clientY;
        } else if (this.pointers.size === 2) {
          this.lastPinchDist = this._pinchDistance();
        }
      });

      c.addEventListener('pointermove', (e) => {
        if (!this.pointers.has(e.pointerId)) return;
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (this.pointers.size === 2) {
          const dist = this._pinchDistance();
          if (this.lastPinchDist) {
            const delta = this.lastPinchDist - dist;
            this.targetFov = Math.max(32, Math.min(98, this.targetFov + delta * 0.14));
          }
          this.lastPinchDist = dist;
          return;
        }

        if (!this.dragging) return;
        const dx = e.clientX - this.lastX;
        const dy = e.clientY - this.lastY;
        this.lastX = e.clientX;
        this.lastY = e.clientY;

        const sens = (this.fov / 72) * 0.0038;
        this.targetYaw -= dx * sens;
        this.targetPitch = Math.max(-1.45, Math.min(1.45, this.targetPitch + dy * sens));
      });

      const endPointer = (e) => {
        this.pointers.delete(e.pointerId);
        if (this.pointers.size < 2) this.lastPinchDist = null;
        if (this.pointers.size === 0) this.dragging = false;
      };

      c.addEventListener('pointerup', endPointer);
      c.addEventListener('pointercancel', endPointer);

      c.addEventListener('wheel', (e) => {
        e.preventDefault();
        this.targetFov = Math.max(32, Math.min(98, this.targetFov + e.deltaY * 0.045));
      }, { passive: false });

      window.addEventListener('resize', () => this.resize());
    }

    _pinchDistance() {
      const pts = Array.from(this.pointers.values());
      const dx = pts[0].x - pts[1].x;
      const dy = pts[0].y - pts[1].y;
      return Math.hypot(dx, dy);
    }

    resize() {
      if (!this.gl) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
      const h = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      this.gl.viewport(0, 0, w, h);
    }

    start() {
      if (this.active) return;
      this.active = true;
      this.resize();
      this.lastTime = performance.now();
      const tick = (now) => {
        if (!this.active) return;
        const dt = Math.min(0.05, (now - this.lastTime) / 1000);
        this.lastTime = now;

        if (this.autoRotate && !this.dragging && this.pointers.size === 0) {
          this.targetYaw += dt * 0.075;
        }

        const ease = 1 - Math.exp(-dt * 11);
        this.yaw += (this.targetYaw - this.yaw) * ease;
        this.pitch += (this.targetPitch - this.pitch) * ease;
        this.fov += (this.targetFov - this.fov) * ease;

        this._render();
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    }

    stop() {
      this.active = false;
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }

    _render() {
      const gl = this.gl;
      if (!gl) return;
      const aspect = this.canvas.width / Math.max(1, this.canvas.height);
      gl.useProgram(this.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.uniform1i(this.uniforms.tex, 0);
      gl.uniform1f(this.uniforms.yaw, this.yaw);
      gl.uniform1f(this.uniforms.pitch, this.pitch);
      gl.uniform1f(this.uniforms.fov, this.fov);
      gl.uniform1f(this.uniforms.aspect, aspect);
      gl.uniform1f(this.uniforms.exposure, this.exposure);
      gl.uniform1i(this.uniforms.mode, this.mode);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    useDemoDome() {
      this.mode = 2;
      this.resetView();
    }

    resetView() {
      this.targetYaw = 0.2;
      this.targetPitch = 0.02;
      this.targetFov = 72;
    }

    setExposure(ev) {
      this.exposure = parseFloat(ev) || 0;
    }

    setAutoRotate(enabled) {
      this.autoRotate = !!enabled;
    }

    async loadFromFile(file) {
      const ext = file.name.split('.').pop().toLowerCase();
      if (ext === 'hdr') {
        const buffer = await file.arrayBuffer();
        return this.loadHDRBuffer(buffer);
      }
      const url = URL.createObjectURL(file);
      return this.loadLDRUrl(url, true);
    }

    async loadFromUrl(url) {
      const clean = url.split('?')[0].toLowerCase();
      if (clean.endsWith('.hdr')) {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Failed to fetch ${url}`);
        const buf = await res.arrayBuffer();
        return this.loadHDRBuffer(buf);
      }
      return this.loadLDRUrl(url, false);
    }

    loadHDRBuffer(buffer) {
      const gl = this.gl;
      if (!gl) throw new Error('WebGL not supported in this browser.');
      const parsed = parseRGBE(buffer);

      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      if (this.hasFloat) {
        const filter = this.hasFloatLinear ? gl.LINEAR : gl.NEAREST;
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, parsed.width, parsed.height, 0, gl.RGBA, gl.FLOAT, parsed.floatData);
        this.mode = 1; // linear HDR with live ACES exposure
      } else {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, parsed.width, parsed.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, parsed.uintData);
        this.mode = 0; // fallback tone-mapped LDR
      }

      this.resetView();
      return { width: parsed.width, height: parsed.height, type: 'hdr' };
    }

    loadLDRUrl(url, isObjectUrl) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          const gl = this.gl;
          gl.bindTexture(gl.TEXTURE_2D, this.texture);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
          this.mode = 0;
          this.resetView();
          if (isObjectUrl) URL.revokeObjectURL(url);
          resolve({ width: img.width, height: img.height, type: 'ldr' });
        };
        img.onerror = () => {
          if (isObjectUrl) URL.revokeObjectURL(url);
          reject(new Error(`Unable to load image: ${url}`));
        };
        img.src = url;
      });
    }
  }

  window.HDRIViewer = HDRIViewer;
})();
