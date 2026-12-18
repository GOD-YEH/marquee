// Upscaling for the in-page player (web and Mac), like Infuse's Advanced Upscaling. When the picture
// is shown larger than the video's own size, each frame is enlarged on the GPU with AMD FidelityFX
// Super Resolution 1 instead of the browser's plain smooth scaling:
//
//   1. EASU (edge-adaptive spatial upsampling) enlarges the frame along the edges it finds, so lines
//      stay crisp instead of going soft and blocky.
//   2. RCAS (robust contrast-adaptive sharpening) then restores detail, holding back on flat areas
//      and noise so compression artefacts aren't sharpened along with it.
//
// Ported to WebGL 2 from AMD's ffx_fsr1.h (see THIRD_PARTY_NOTICES.md). The frames are drawn into a
// canvas laid over the <video>, which keeps playing underneath as the clock and sound.
//
// The EASU and RCAS shaders below are derived from AMD FidelityFX Super Resolution 1:
//   Copyright (c) 2021 Advanced Micro Devices, Inc. All rights reserved.
//   Permission is hereby granted, free of charge, to any person obtaining a copy of this software
//   and associated documentation files (the "Software"), to deal in the Software without
//   restriction, including without limitation the rights to use, copy, modify, merge, publish,
//   distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
//   Software is furnished to do so, subject to the following conditions:
//   The above copyright notice and this permission notice shall be included in all copies or
//   substantial portions of the Software.
//   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
//   BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
//   NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
//   DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
//   OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

/** How much RCAS sharpens, in AMD's stops: 0 is the most, each +1 halves it. */
const SHARPNESS_STOPS = 0.4;
/** Below this enlargement the browser's own scaling looks the same, so the video is left alone. */
const MIN_SCALE = 1.05;

const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const COMMON = `#version 300 es
precision highp float;
precision highp int;
out vec4 outColor;
// Luma times 2, as FSR uses it.
float luma(vec3 c) { return c.b * 0.5 + (c.r * 0.5 + c.g); }
`;

const EASU = `${COMMON}
uniform sampler2D src;
uniform vec4 con0;  // xy: source pixels per output pixel; zw: offset to source pixel centres
uniform vec2 origin; // the drawn area's top-left, in output pixels

vec3 tap(ivec2 p, ivec2 hi) { return texelFetch(src, clamp(p, ivec2(0), hi), 0).rgb; }

// Accumulates the edge direction and length around one of the four nearest source pixels.
//    a
//  b c d
//    e
void setF(inout vec2 dir, inout float len, float w, float lA, float lB, float lC, float lD, float lE) {
  float lenX = max(abs(lD - lC), abs(lC - lB));
  float dirX = lD - lB;
  dir.x += dirX * w;
  lenX = clamp(abs(dirX) / max(lenX, 1.0 / 65536.0), 0.0, 1.0);
  lenX *= lenX;
  len += lenX * w;
  float lenY = max(abs(lE - lC), abs(lC - lA));
  float dirY = lE - lA;
  dir.y += dirY * w;
  lenY = clamp(abs(dirY) / max(lenY, 1.0 / 65536.0), 0.0, 1.0);
  lenY *= lenY;
  len += lenY * w;
}

// Adds one source pixel, weighted by an approximate Lanczos-2 kernel stretched along the edge.
void tapF(inout vec3 aC, inout float aW, vec2 off, vec2 dir, vec2 len, float lob, float clp, vec3 c) {
  vec2 v = vec2(dot(off, dir), dot(off, vec2(-dir.y, dir.x))) * len;
  float d2 = min(dot(v, v), clp);
  float wB = 0.4 * d2 - 1.0;
  float wA = lob * d2 - 1.0;
  wB *= wB;
  wA *= wA;
  wB = 1.5625 * wB - 0.5625;
  float w = wB * wA;
  aC += c * w;
  aW += w;
}

void main() {
  ivec2 hi = textureSize(src, 0) - 1;
  vec2 ip = floor(vec2(gl_FragCoord.x, gl_FragCoord.y)) + origin;
  vec2 pp = ip * con0.xy + con0.zw;
  vec2 fp = floor(pp);
  pp -= fp;
  ivec2 f0 = ivec2(fp);
  // 12 source pixels around the output pixel:
  //    b c
  //  e f g h
  //  i j k l
  //    n o
  vec3 bC = tap(f0 + ivec2(0, -1), hi), cC = tap(f0 + ivec2(1, -1), hi);
  vec3 eC = tap(f0 + ivec2(-1, 0), hi), fC = tap(f0, hi), gC = tap(f0 + ivec2(1, 0), hi), hC = tap(f0 + ivec2(2, 0), hi);
  vec3 iC = tap(f0 + ivec2(-1, 1), hi), jC = tap(f0 + ivec2(0, 1), hi), kC = tap(f0 + ivec2(1, 1), hi), lC = tap(f0 + ivec2(2, 1), hi);
  vec3 nC = tap(f0 + ivec2(0, 2), hi), oC = tap(f0 + ivec2(1, 2), hi);
  float bL = luma(bC), cL = luma(cC), eL = luma(eC), fL = luma(fC), gL = luma(gC), hL = luma(hC);
  float iL = luma(iC), jL = luma(jC), kL = luma(kC), lL = luma(lC), nL = luma(nC), oL = luma(oC);

  vec2 dir = vec2(0.0);
  float len = 0.0;
  setF(dir, len, (1.0 - pp.x) * (1.0 - pp.y), bL, eL, fL, gL, jL);
  setF(dir, len, pp.x * (1.0 - pp.y), cL, fL, gL, hL, kL);
  setF(dir, len, (1.0 - pp.x) * pp.y, fL, iL, jL, kL, nL);
  setF(dir, len, pp.x * pp.y, gL, jL, kL, lL, oL);

  vec2 dir2 = dir * dir;
  float dirR = dir2.x + dir2.y;
  bool zro = dirR < 1.0 / 32768.0;
  dirR = zro ? 1.0 : inversesqrt(dirR);
  dir.x = zro ? 1.0 : dir.x;
  dir *= dirR;
  len = len * 0.5;
  len *= len;
  float stretch = dot(dir, dir) / max(abs(dir.x), abs(dir.y));
  vec2 len2 = vec2(1.0 + (stretch - 1.0) * len, 1.0 - 0.5 * len);
  float lob = 0.5 + ((1.0 / 4.0 - 0.04) - 0.5) * len;
  float clp = 1.0 / lob;

  vec3 aC = vec3(0.0);
  float aW = 0.0;
  tapF(aC, aW, vec2(0.0, -1.0) - pp, dir, len2, lob, clp, bC);
  tapF(aC, aW, vec2(1.0, -1.0) - pp, dir, len2, lob, clp, cC);
  tapF(aC, aW, vec2(-1.0, 1.0) - pp, dir, len2, lob, clp, iC);
  tapF(aC, aW, vec2(0.0, 1.0) - pp, dir, len2, lob, clp, jC);
  tapF(aC, aW, vec2(0.0, 0.0) - pp, dir, len2, lob, clp, fC);
  tapF(aC, aW, vec2(-1.0, 0.0) - pp, dir, len2, lob, clp, eC);
  tapF(aC, aW, vec2(1.0, 1.0) - pp, dir, len2, lob, clp, kC);
  tapF(aC, aW, vec2(2.0, 1.0) - pp, dir, len2, lob, clp, lC);
  tapF(aC, aW, vec2(2.0, 0.0) - pp, dir, len2, lob, clp, hC);
  tapF(aC, aW, vec2(1.0, 0.0) - pp, dir, len2, lob, clp, gC);
  tapF(aC, aW, vec2(1.0, 2.0) - pp, dir, len2, lob, clp, oC);
  tapF(aC, aW, vec2(0.0, 2.0) - pp, dir, len2, lob, clp, nC);
  // No ringing: stay within the four nearest source pixels.
  vec3 mn = min(min(fC, gC), min(jC, kC));
  vec3 mx = max(max(fC, gC), max(jC, kC));
  outColor = vec4(min(mx, max(mn, aC / aW)), 1.0);
}`;

const RCAS = `${COMMON}
uniform sampler2D src;
uniform vec4 area; // x, y: drawn area's top-left on the canvas; z: canvas height; w: sharpening
vec3 tap(ivec2 p, ivec2 hi) { return texelFetch(src, clamp(p, ivec2(0), hi), 0).rgb; }

void main() {
  ivec2 hi = textureSize(src, 0) - 1;
  // The canvas counts rows from the bottom; the enlarged frame from the top.
  ivec2 p = ivec2(int(gl_FragCoord.x) - int(area.x), int(area.z) - 1 - int(gl_FragCoord.y) - int(area.y));
  //    b
  //  d e f
  //    h
  vec3 b = tap(p + ivec2(0, -1), hi), d = tap(p + ivec2(-1, 0), hi), e = tap(p, hi);
  vec3 f = tap(p + ivec2(1, 0), hi), h = tap(p + ivec2(0, 1), hi);
  float bL = luma(b), dL = luma(d), eL = luma(e), fL = luma(f), hL = luma(h);
  // Less sharpening where the pixel stands out from all its neighbours (noise).
  float nz = 0.25 * (bL + dL + fL + hL) - eL;
  float range = max(max(max(bL, dL), max(eL, max(fL, hL))) - min(min(bL, dL), min(eL, min(fL, hL))), 1.0 / 65536.0);
  nz = 1.0 - 0.5 * clamp(abs(nz) / range, 0.0, 1.0);
  vec3 mn4 = min(min(b, d), min(f, h));
  vec3 mx4 = max(max(b, d), max(f, h));
  vec3 hitMin = mn4 / max(4.0 * mx4, vec3(1.0 / 65536.0));
  vec3 hitMax = (1.0 - mx4) / min(4.0 * mn4 - 4.0, vec3(-1.0 / 65536.0));
  vec3 lobeRGB = max(-hitMin, hitMax);
  float lobe = max(-(0.25 - 1.0 / 16.0), min(max(lobeRGB.r, max(lobeRGB.g, lobeRGB.b)), 0.0)) * area.w;
  lobe *= nz;
  outColor = vec4((lobe * (b + d + f + h) + e) / (4.0 * lobe + 1.0), 1.0);
}`;

export interface UpscaleView {
  /** How the picture fits the player: 'contain' shows all of it, 'cover' fills the screen. */
  fit: 'contain' | 'cover';
  /** Extra zoom, 1 = none. */
  zoom: number;
}

/** What the upscaler is doing, for the settings panel and stats: null when the video is shown as is. */
export type UpscaleStatus = { from: [number, number]; to: [number, number] } | null;

export class Upscaler {
  private gl: WebGL2RenderingContext;
  private easu: WebGLProgram;
  private rcas: WebGLProgram;
  private srcTex: WebGLTexture;
  private midTex: WebGLTexture;
  private fbo: WebGLFramebuffer;
  private srcSize: [number, number] = [0, 0];
  private midSize: [number, number] = [0, 0];
  private frameHandle = 0;
  private resize: ResizeObserver;
  private status: UpscaleStatus = null;
  private hasFrame = false;
  private dead = false;
  private listeners = new AbortController();

  /** Throws, before touching anything, when the browser lacks WebGL 2 or per-frame video callbacks. */
  constructor(
    private canvas: HTMLCanvasElement,
    private video: HTMLVideoElement,
    private view: () => UpscaleView,
    private onStatus: (s: UpscaleStatus) => void,
    /** The browser won't hand over this video's frames (another site without CORS): show it as is. */
    private onFail: () => void,
  ) {
    if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype)) throw new Error('requestVideoFrameCallback is not available');
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false });
    if (!gl) throw new Error('WebGL 2 is not available');
    this.gl = gl;
    this.easu = program(gl, EASU);
    this.rcas = program(gl, RCAS);
    this.srcTex = texture(gl);
    this.midTex = texture(gl);
    this.fbo = gl.createFramebuffer()!;
    gl.bindVertexArray(gl.createVertexArray());
    canvas.style.visibility = 'hidden';
    canvas.addEventListener('webglcontextlost', () => this.fail(), { signal: this.listeners.signal });
    this.resize = new ResizeObserver(() => this.draw(false));
    this.resize.observe(canvas);
    this.schedule();
  }

  /** Draws again with the current fit and zoom (after the settings change). */
  refresh() {
    this.draw(false);
  }

  /** Stops drawing and frees the GPU memory. The canvas keeps its WebGL context for the next video. */
  dispose() {
    if (this.dead) return;
    this.dead = true;
    this.video.cancelVideoFrameCallback(this.frameHandle);
    this.resize.disconnect();
    this.listeners.abort();
    this.setStatus(null);
    const { gl } = this;
    gl.deleteProgram(this.easu);
    gl.deleteProgram(this.rcas);
    gl.deleteTexture(this.srcTex);
    gl.deleteTexture(this.midTex);
    gl.deleteFramebuffer(this.fbo);
  }

  private fail() {
    if (this.dead) return;
    this.dispose();
    this.onFail();
  }

  private schedule() {
    if (this.dead) return;
    this.frameHandle = this.video.requestVideoFrameCallback(() => {
      this.draw(true);
      this.schedule();
    });
  }

  private setStatus(s: UpscaleStatus) {
    const same = s === this.status || (!!s && !!this.status && s.from.join() === this.status.from.join() && s.to.join() === this.status.to.join());
    if (same) return;
    this.status = s;
    this.canvas.style.visibility = s ? 'visible' : 'hidden';
    this.onStatus(s);
  }

  /** `upload`: a new frame is showing, so read it from the video first. */
  private draw(upload: boolean) {
    if (this.dead) return;
    const { gl, canvas, video } = this;
    // A new frame makes the one in the texture stale, even if it isn't drawn now.
    if (upload) this.hasFrame = false;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const dpr = window.devicePixelRatio || 1;
    const cw = Math.round(canvas.clientWidth * dpr);
    const ch = Math.round(canvas.clientHeight * dpr);
    if (!vw || !vh || !cw || !ch) return this.setStatus(null);

    // Where the picture goes on the canvas, as the <video> would place it.
    const { fit, zoom } = this.view();
    const s = (fit === 'cover' ? Math.max(cw / vw, ch / vh) : Math.min(cw / vw, ch / vh)) * zoom;
    const dw = Math.round(vw * s);
    const dh = Math.round(vh * s);
    if (s < MIN_SCALE) return this.setStatus(null);
    const dx = Math.round((cw - dw) / 2);
    const dy = Math.round((ch - dh) / 2);
    // Only the part that's on screen is enlarged (Fill and zoom crop the rest).
    const rx = Math.max(0, dx);
    const ry = Math.max(0, dy);
    const rw = Math.min(cw, dx + dw) - rx;
    const rh = Math.min(ch, dy + dh) - ry;
    if (rw <= 0 || rh <= 0) return this.setStatus(null);

    if (!this.hasFrame) {
      if (video.readyState < 2) return;
      gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
      try {
        if (this.srcSize[0] !== vw || this.srcSize[1] !== vh) {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, video);
          this.srcSize = [vw, vh];
        } else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, video);
      } catch {
        return this.fail();
      }
      this.hasFrame = true;
    }

    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    if (this.midSize[0] !== rw || this.midSize[1] !== rh) {
      gl.bindTexture(gl.TEXTURE_2D, this.midTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, rw, rh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.midTex, 0);
      this.midSize = [rw, rh];
    }

    // 1. EASU: the source frame, enlarged into the in-between texture.
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, rw, rh);
    gl.useProgram(this.easu);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.uniform1i(gl.getUniformLocation(this.easu, 'src'), 0);
    gl.uniform4f(gl.getUniformLocation(this.easu, 'con0'), vw / dw, vh / dh, (0.5 * vw) / dw - 0.5, (0.5 * vh) / dh - 0.5);
    gl.uniform2f(gl.getUniformLocation(this.easu, 'origin'), rx - dx, ry - dy);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2. RCAS: sharpened onto the canvas, with black around it.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cw, ch);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.viewport(rx, ch - ry - rh, rw, rh);
    gl.useProgram(this.rcas);
    gl.bindTexture(gl.TEXTURE_2D, this.midTex);
    gl.uniform1i(gl.getUniformLocation(this.rcas, 'src'), 0);
    gl.uniform4f(gl.getUniformLocation(this.rcas, 'area'), rx, ry, ch, Math.pow(2, -SHARPNESS_STOPS));
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    this.setStatus({ from: [vw, vh], to: [dw, dh] });
  }
}

function program(gl: WebGL2RenderingContext, fragment: string): WebGLProgram {
  const p = gl.createProgram()!;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`Upscaler shader: ${gl.getShaderInfoLog(s)}`);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Upscaler program: ${gl.getProgramInfoLog(p)}`);
  return p;
}

function texture(gl: WebGL2RenderingContext): WebGLTexture {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  // Every read is texelFetch, so no filtering or mipmaps.
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
