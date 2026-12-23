// Upscaling for the in-page player (web and Mac), like Infuse's Advanced Upscaling. When the picture
// is shown larger than the video's own size, each frame is enlarged on the GPU with AMD FidelityFX
// Super Resolution 1 instead of the browser's plain smooth scaling:
//
//   1. EASU (edge-adaptive spatial upsampling) enlarges the frame along the edges it finds, so lines
//      stay crisp instead of going soft and blocky.
//   2. RCAS (robust contrast-adaptive sharpening) then restores detail, holding back on flat areas
//      and noise so compression artefacts aren't sharpened along with it.
//
// Ported to WebGL 2 from AMD's ffx_fsr1.h (see notices/THIRD_PARTY_NOTICES.md). The frames are drawn into a
// canvas laid over the <video>, which keeps playing underneath as the clock and sound.
//
// The same canvas applies the picture mode (Vivid, Cinema; electron/types.ts PictureMode) as the
// last step, so it also draws when no upscaling is needed: then the frame is just scaled to fit.
// Vivid draws into a Display P3 canvas, so on a wide-colour screen its colours can go past
// standard (sRGB) colour, as Infuse's do.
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

import type { PictureMode } from '../../electron/types';

/** How much RCAS sharpens, in AMD's stops: 0 is the most, each +1 halves it. */
const SHARPNESS_STOPS = 0.4;
/** Below this enlargement the browser's own scaling looks the same, so the video is left alone. */
const MIN_SCALE = 1.05;
const MODES: Record<PictureMode, number> = { standard: 0, vivid: 1, cinema: 2 };
/** A size that has been the same for this long is the one to draw for. Until then the picture there is, is stretched. */
const SETTLED_MS = 90;
/** How long the canvas takes to come over the <video>, or to go from it (.web-upscale in web.css). */
const FADE_MS = 160;
/** Linear BT.709/sRGB to linear Display P3 (same white), column by column for WebGL. */
const SRGB_TO_P3 = [0.8224621, 0.0331941, 0.0170827, 0.177538, 0.9668058, 0.0723974, 0, 0, 0.9105199];
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];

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

// The picture mode, applied to a gamma-encoded colour. Same maths as the Windows (mpv) shader and
// Android's lookup table; see docs/STANDARDS.md, "Picture modes".
const PICTURE = `
uniform int mode;   // 0 Standard, 1 Vivid, 2 Cinema
uniform mat3 toOut; // linear BT.709 to the canvas's colour space (Display P3 for Vivid)
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
const float VIVID = 1.4;
vec3 picture(vec3 e) {
  if (mode == 0) return e;
  e = clamp(e, 0.0, 1.0);
  if (mode == 2) return pow(e, vec3(2.4 / 2.2));
  vec3 lin = pow(e, vec3(2.2));
  float y = dot(lin, LUMA);
  vec3 d = toOut * (lin - vec3(y)); // the colour's distance from grey, in the output space
  // Stretch it, but no further than the output's edge, so the strongest colours keep their hue.
  vec3 up = (1.0 - y) / max(d, vec3(1e-6));
  vec3 dn = y / max(-d, vec3(1e-6));
  vec3 room = mix(up, dn, vec3(lessThan(d, vec3(0.0))));
  float s = min(VIVID, max(1.0, min(room.r, min(room.g, room.b))));
  return pow(max(vec3(y) + s * d, 0.0), vec3(1.0 / 2.2));
}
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

const RCAS = `${COMMON}${PICTURE}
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
  outColor = vec4(picture((lobe * (b + d + f + h) + e) / (4.0 * lobe + 1.0)), 1.0);
}`;

// No upscaling (the picture fits, or upscaling is off) but a picture mode: the frame scaled to fit,
// smoothly, as the <video> would draw it.
const COPY = `${COMMON}${PICTURE}
uniform sampler2D src;
uniform vec4 place; // the picture's top-left and size on the canvas, counted from the top
uniform float canvasH;
void main() {
  vec2 p = vec2(gl_FragCoord.x, canvasH - gl_FragCoord.y);
  outColor = vec4(picture(texture(src, (p - place.xy) / place.zw).rgb), 1.0);
}`;

export interface UpscaleView {
  /** How the picture fits the player: 'contain' shows all of it, 'cover' fills the screen. */
  fit: 'contain' | 'cover';
  /** Extra zoom, 1 = none. */
  zoom: number;
  /** Whether to upscale when the picture is shown larger than the video. */
  upscale: boolean;
  mode: PictureMode;
}

/** What the upscaler is doing, for the settings panel and stats: null when the video is shown as is. */
export type UpscaleStatus = { from: [number, number]; to: [number, number] } | null;

export class Upscaler {
  private gl: WebGL2RenderingContext;
  private easu: WebGLProgram;
  private rcas: WebGLProgram;
  private copy: WebGLProgram;
  private srcTex: WebGLTexture;
  private midTex: WebGLTexture;
  private fbo: WebGLFramebuffer;
  private vao: WebGLVertexArrayObject;
  private srcSize: [number, number] = [0, 0];
  private midSize: [number, number] = [0, 0];
  private frameHandle = 0;
  private resize: ResizeObserver;
  /** The canvas' size on the screen that the picture is drawn for, in pixels. */
  private size: [number, number] = [0, 0];
  private sizedAt = 0;
  private settle = 0;
  /** The canvas' size where the window is going (goes). */
  private aim: [number, number] | null = null;
  private status: UpscaleStatus = null;
  private shown = false;
  /** The timer of a canvas that's fading from the <video>: it's drawn on until it has gone. */
  private going = 0;
  private hasFrame = false;
  /** Whether the frame in the texture has its smaller copies, for drawing it smaller than it is. */
  private mipped = false;
  private space: PredefinedColorSpace = 'srgb';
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
    this.copy = program(gl, COPY);
    this.srcTex = texture(gl);
    this.midTex = texture(gl);
    this.fbo = gl.createFramebuffer()!;
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    this.cover(false, true);
    canvas.addEventListener('webglcontextlost', () => this.fail(), { signal: this.listeners.signal });
    this.resize = new ResizeObserver(() => this.resized());
    this.resize.observe(canvas);
    this.schedule();
  }

  /** Draws again with the current fit and zoom (after the settings change). */
  refresh() {
    this.draw(false);
  }

  /**
   * The window goes to another size in one movement, and will be that large there; null once it's over. Until then the
   * picture is only stretched: the page is to be drawn in its new size at once, and enlarging would keep the graphics
   * card from it. Where that won't be needed any more it ends right away, not when the window gets there.
   */
  goes(to: { width: number; height: number } | null) {
    const dpr = window.devicePixelRatio || 1;
    this.aim = to && [Math.round(to.width * dpr), Math.round(to.height * dpr)];
    this.draw(false);
  }

  /** The picture as it's shown now, to copy at once (the canvas may be cleared after this task); null when the video shows itself. */
  frame(): HTMLCanvasElement | null {
    this.draw(false);
    return this.shown && this.hasFrame ? this.canvas : null;
  }

  /** Stops drawing and frees the GPU memory. The canvas keeps its WebGL context for the next video. */
  dispose() {
    if (this.dead) return;
    this.dead = true;
    this.video.cancelVideoFrameCallback(this.frameHandle);
    this.resize.disconnect();
    window.clearTimeout(this.settle);
    this.canvas.style.scale = '';
    this.listeners.abort();
    this.setStatus(null);
    this.cover(false, true);
    const { gl } = this;
    gl.deleteProgram(this.easu);
    gl.deleteProgram(this.rcas);
    gl.deleteProgram(this.copy);
    gl.deleteTexture(this.srcTex);
    gl.deleteTexture(this.midTex);
    gl.deleteFramebuffer(this.fbo);
    gl.deleteVertexArray(this.vao);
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

  /** `s`: what upscaling is doing; `shown`: whether the canvas covers the video (upscaling or a picture mode). */
  private setStatus(s: UpscaleStatus, shown = !!s) {
    if (shown !== this.shown) {
      this.shown = shown;
      this.cover(shown);
    }
    const same = s === this.status || (!!s && !!this.status && s.from.join() === this.status.from.join() && s.to.join() === this.status.to.join());
    if (same) return;
    this.status = s;
    this.onStatus(s);
  }

  /**
   * The canvas over the <video>, or not. Both show the same picture, but one that's covered isn't drawn any more, and
   * shows for a frame where it was when that began: seconds ago, once the window is back from full screen. So the canvas
   * fades from it, and it has caught up by the time it's seen.
   */
  private cover(on: boolean, now = false) {
    const { style } = this.canvas;
    window.clearTimeout(this.going);
    this.going = 0;
    style.opacity = on ? '1' : '0';
    if (on || now) style.visibility = on ? 'visible' : 'hidden';
    else
      this.going = window.setTimeout(() => {
        this.going = 0;
        style.visibility = 'hidden';
      }, FADE_MS + 40);
  }

  /** Vivid draws in Display P3, where the browser can (the strongest colours of a wide-colour screen). */
  private useSpace(mode: PictureMode): number[] {
    const gl = this.gl as WebGL2RenderingContext & { drawingBufferColorSpace?: PredefinedColorSpace };
    const want: PredefinedColorSpace = mode === 'vivid' && 'drawingBufferColorSpace' in gl ? 'display-p3' : 'srgb';
    if (want !== this.space) {
      try {
        gl.drawingBufferColorSpace = want;
        this.space = want;
      } catch {
        /* the browser only draws sRGB */
      }
    }
    return this.space === 'display-p3' ? SRGB_TO_P3 : IDENTITY;
  }

  private setPicture(p: WebGLProgram, mode: PictureMode) {
    const { gl } = this;
    gl.uniform1i(gl.getUniformLocation(p, 'mode'), MODES[mode]);
    gl.uniformMatrix3fv(gl.getUniformLocation(p, 'toOut'), false, this.useSpace(mode));
  }

  /** How much the picture is enlarged on a canvas of that size. */
  private scaleFor([cw, ch]: [number, number]) {
    const { fit, zoom } = this.view();
    const { videoWidth: vw, videoHeight: vh } = this.video;
    return (fit === 'cover' ? Math.max(cw / vw, ch / vh) : Math.min(cw / vw, ch / vh)) * zoom;
  }

  private sizeNow(): [number, number] {
    const dpr = window.devicePixelRatio || 1;
    return [Math.round(this.canvas.clientWidth * dpr), Math.round(this.canvas.clientHeight * dpr)];
  }

  /**
   * One new size is drawn for at once. While they keep coming (the window grows into full screen, or someone drags its
   * corner), enlarging the picture anew for each takes longer than a frame: the one there is, is stretched to where the
   * <video> has its own, and drawn again once the size stays.
   */
  private resized() {
    const now = performance.now();
    const again = !!this.aim || now - this.sizedAt < SETTLED_MS;
    this.sizedAt = now;
    window.clearTimeout(this.settle);
    this.settle = 0;
    if (!again || !this.shown || !this.hasFrame) return this.draw(false);
    if (!this.aim)
      this.settle = window.setTimeout(() => {
        this.settle = 0;
        this.draw(false);
      }, SETTLED_MS);
    // The box has its new size, and the picture in it is stretched to that: back to its own shape, then as large as it should be.
    const [w, h] = this.sizeNow();
    const by = this.scaleFor([w, h]) / this.scaleFor(this.size);
    this.canvas.style.scale = `${(this.size[0] / w) * by} ${(this.size[1] / h) * by}`;
  }

  /** `upload`: a new frame is showing, so read it from the video first. */
  private draw(upload: boolean) {
    if (this.dead) return;
    const { gl, canvas, video } = this;
    // A new frame makes the one in the texture stale, even if it isn't drawn now.
    if (upload) this.hasFrame = false;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!this.settle && !this.aim) {
      this.size = this.sizeNow();
      canvas.style.scale = '';
    }
    const [cw, ch] = this.size;
    if (!vw || !vh || !cw || !ch) return this.setStatus(null);

    // Where the picture goes on the canvas, as the <video> would place it.
    const { upscale, mode } = this.view();
    const s = this.scaleFor(this.size);
    const dw = Math.round(vw * s);
    const dh = Math.round(vh * s);
    const enlarge = upscale && s >= MIN_SCALE;
    const needed = (enlarge && (!this.aim || this.scaleFor(this.aim) >= MIN_SCALE)) || mode !== 'standard';
    if (!needed) {
      this.setStatus(null);
      if (!this.going) return;
    }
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
      this.mipped = false;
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
    if (!enlarge) {
      this.drawPlain(mode, dx, dy, dw, dh, s);
      return needed ? this.setStatus(null, true) : undefined;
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
    // The plain pass may have asked for smaller copies, which a new frame doesn't have yet; a
    // texture missing them reads as black, even through texelFetch.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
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
    this.setPicture(this.rcas, mode);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    this.setStatus({ from: [vw, vh], to: [dw, dh] });
  }

  /** The frame scaled to fit with only the picture mode applied (no upscaling). */
  private drawPlain(mode: PictureMode, dx: number, dy: number, dw: number, dh: number, s: number) {
    const { gl, canvas } = this;
    const cw = canvas.width;
    const ch = canvas.height;
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    // Drawn smaller than it is (a 4K video in a small window): from its smaller copies, so fine
    // detail doesn't shimmer.
    const small = s < 0.99;
    if (small && !this.mipped) {
      gl.generateMipmap(gl.TEXTURE_2D);
      this.mipped = true;
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, small ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cw, ch);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.copy);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(gl.getUniformLocation(this.copy, 'src'), 0);
    gl.uniform4f(gl.getUniformLocation(this.copy, 'place'), dx, dy, dw, dh);
    gl.uniform1f(gl.getUniformLocation(this.copy, 'canvasH'), ch);
    this.setPicture(this.copy, mode);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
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
    gl.deleteShader(s); // goes with the program
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Upscaler program: ${gl.getProgramInfoLog(p)}`);
  return p;
}

function texture(gl: WebGL2RenderingContext): WebGLTexture {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  // FSR reads with texelFetch, which ignores filtering; the plain picture-mode pass samples smoothly.
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
