// BlurHash: the server describes each picture in a few letters, enough to draw a soft version of it
// while the picture itself is on its way (https://blurha.sh).
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~';
const read = (s: string) => [...s].reduce((n, c) => n * 83 + DIGITS.indexOf(c), 0);
const toLinear = (v: number) => (v <= 10.31475 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const toByte = (v: number) => {
  const x = Math.min(1, Math.max(0, v));
  return Math.round(255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055));
};
const signedSquare = (v: number) => Math.sign(v) * v * v;

/** The picture as RGBA bytes, `w` by `h`; undefined when the hash isn't one. */
export function blurPixels(hash: string, w: number, h: number): Uint8ClampedArray | undefined {
  if (!hash || hash.length < 6 || [...hash].some((c) => !DIGITS.includes(c))) return undefined;
  const size = read(hash[0]);
  const nx = (size % 9) + 1;
  const ny = Math.floor(size / 9) + 1;
  if (hash.length !== 4 + 2 * nx * ny) return undefined;
  const max = (read(hash[1]) + 1) / 166;
  const parts = Array.from({ length: nx * ny }, (_, i) => {
    if (!i) {
      const v = read(hash.slice(2, 6));
      return [toLinear(v >> 16), toLinear((v >> 8) & 255), toLinear(v & 255)];
    }
    const v = read(hash.slice(4 + i * 2, 6 + i * 2));
    return [Math.floor(v / 361), Math.floor(v / 19) % 19, v % 19].map((q) => signedSquare((q - 9) / 9) * max);
  });
  const wave = (n: number, count: number) =>
    Array.from({ length: n }, (_, k) => Array.from({ length: count }, (_, p) => Math.cos((Math.PI * k * p) / count)));
  const cx = wave(nx, w);
  const cy = wave(ny, h);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let [r, g, b] = [0, 0, 0];
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const k = cx[i][x] * cy[j][y];
          const c = parts[j * nx + i];
          r += c[0] * k;
          g += c[1] * k;
          b += c[2] * k;
        }
      out.set([toByte(r), toByte(g), toByte(b), 255], (y * w + x) * 4);
    }
  return out;
}

/** The picture's average colour, or undefined without a (valid) hash. */
export function blurColour(hash?: string): [number, number, number] | undefined {
  if (!hash || hash.length < 6 || [...hash].some((c) => !DIGITS.includes(c))) return undefined;
  const v = read(hash.slice(2, 6));
  return v > 0xffffff ? undefined : [v >> 16, (v >> 8) & 255, v & 255];
}

const drawn = new Map<string, string | undefined>();

/** The blurred picture as a CSS background, or undefined without a (valid) hash. */
export function blurBackground(hash: string | undefined, wide: boolean): string | undefined {
  if (!hash) return undefined;
  if (!drawn.has(hash)) {
    if (drawn.size > 2000) drawn.clear();
    const [w, h] = wide ? [32, 18] : [20, 30];
    const px = blurPixels(hash, w, h);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const to = px && canvas.getContext('2d');
    if (to) to.putImageData(new ImageData(new Uint8ClampedArray(px), w, h), 0, 0);
    drawn.set(hash, to ? `url(${canvas.toDataURL()})` : undefined);
  }
  return drawn.get(hash);
}
