// The fake server's artwork as PNG, for apps: they can't show the SVG that browsers get
// (scripts/mock-jellyfin.mjs). The same colours and words, drawn pixel by pixel with a small font.
import zlib from 'node:zlib';

// Letters 5 wide and 7 high, one hex pair per row.
const FONT = Object.fromEntries(
  `A 0E11111F111111|B 1E11111E11111E|C 0E11101010110E|D 1E11111111111E|E 1F10101E10101F|F 1F10101E101010|G 0E11101711110F|H 1111111F111111|I 0E04040404040E|J 0702020202120C|K 11121418141211|L 1010101010101F|M 111B1515111111|N 11111915131111|O 0E11111111110E|P 1E11111E101010|Q 0E11111115120D|R 1E11111E141211|S 0F10100E01011E|T 1F040404040404|U 1111111111110E|V 11111111110A04|W 1111111515150A|X 11110A040A1111|Y 1111110A040404|Z 1F01020408101F|0 0E11131519110E|1 040C040404040E|2 0E11010204081F|3 1F02040201110E|4 02060A121F0202|5 1F101E0101110E|6 0608101E11110E|7 1F010204080808|8 0E11110E11110E|9 0E11110F01020C|& 0C12140815120D|# 0A0A1F0A1F0A0A|: 000C0C000C0C00|- 0000001F000000|. 00000000000C0C|· 00000C0C000000|' 0C040800000000|… 00000000000015`
    .split('|')
    .map((g) => [g[0], g.slice(2).match(/../g).map((x) => parseInt(x, 16))]),
);

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function png(w, h, data, channels) {
  const rows = Buffer.alloc(h * (w * channels + 1));
  for (let y = 0; y < h; y++) data.copy(rows, y * (w * channels + 1) + 1, y * w * channels, (y + 1) * w * channels);
  const chunk = (type, body) => {
    const b = Buffer.concat([Buffer.from(type), body]);
    const out = Buffer.alloc(b.length + 8);
    out.writeUInt32BE(body.length, 0);
    b.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(b), b.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, channels === 4 ? 6 : 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows, { level: 3 })), chunk('IEND', Buffer.alloc(0))]);
}

/** A picture to draw on: `ch` 3 is opaque, 4 starts see-through. */
class Picture {
  constructor(w, h, ch = 3) {
    Object.assign(this, { w, h, ch, data: Buffer.alloc(w * h * ch) });
  }
  fill(x0, y0, w, h, [r, g, b], a = 1) {
    for (let y = Math.max(0, y0); y < Math.min(this.h, y0 + h); y++)
      for (let x = Math.max(0, x0); x < Math.min(this.w, x0 + w); x++) {
        const i = (y * this.w + x) * this.ch;
        [r, g, b].forEach((c, k) => (this.data[i + k] = this.data[i + k] * (1 - a) + c * a));
        if (this.ch === 4) this.data[i + 3] = Math.max(this.data[i + 3], 255 * a);
      }
  }
  /** A diagonal gradient with a light and a coloured glow, like the SVG artwork. */
  background([from, to]) {
    const [a, b] = [rgb(from), rgb(to)];
    const { w, h } = this;
    const d = Math.hypot(w, h) / Math.SQRT2;
    const glow = (x, y, bx, by, r) => {
      const v = 1.35 - Math.hypot(x - bx * w, y - by * h) / (d * r);
      return v <= 0 ? 0 : v >= 0.7 ? 1 : (v / 0.7) ** 2 * (3 - (2 * v) / 0.7);
    };
    for (let y = 0, i = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const t = (x / w + y / h) / 2;
        const right = 0.55 * glow(x, y, 0.78, 0.28, 0.38);
        const left = 0.12 * glow(x, y, 0.18, 0.82, 0.3);
        for (let c = 0; c < 3; c++) {
          const base = a[c] + (b[c] - a[c]) * t;
          const lit = base + (b[c] - base) * right;
          this.data[i++] = lit + (255 - lit) * left;
        }
      }
    return this;
  }
  /** Words with their top left at x, y (or centred on x), each letter `size` high. */
  text(words, x, y, size, { center = false, a = 1 } = {}) {
    const px = Math.max(1, Math.floor(size / 7));
    const letters = [...String(words).toUpperCase()];
    let at = Math.round(center ? x - (letters.length * 6 - 1) * px * 0.5 : x);
    for (const l of letters) {
      (FONT[l] || []).forEach((row, j) => {
        for (let k = 0; k < 5; k++) if (row & (16 >> k)) this.fill(at + k * px, Math.round(y) + j * px, px, px, [255, 255, 255], a);
      });
      at += 6 * px;
    }
    return this;
  }
  /** The largest size at which these words fit in `w`, up to `max`. */
  static fit(words, w, max) {
    return Math.min(max, (w / ([...String(words)].length * 6)) * 7);
  }
  png() {
    return png(this.w, this.h, this.data, this.ch);
  }
}

const made = new Map();
/** Pictures are drawn once; the last few hundred are kept. */
function once(key, draw) {
  if (!made.has(key)) {
    if (made.size > 400) made.delete(made.keys().next().value);
    made.set(key, draw());
  }
  return made.get(key);
}

/** The picture of `type` for a title, no wider than `maxWidth` (as Jellyfin scales them). */
export function artPng(it, type, palette, maxWidth) {
  const wide = type === 'Backdrop' || type === 'Thumb' || it.Type === 'Episode' || it.Type === 'CollectionFolder';
  const full = type === 'Logo' ? 900 : it.Type === 'Person' ? 400 : wide ? 1280 : 600;
  const w = Math.min(full, maxWidth || full);
  return once(`${it.Id || it.Name}|${type}|${w}`, () => {
    if (type === 'Logo') {
      const h = Math.round((w * 260) / 900);
      const size = Picture.fit(it.Name, w, h * 0.6);
      return new Picture(w, h, 4).text(it.Name, 0, (h - size) / 2, size).png();
    }
    if (it.Type === 'Person') return new Picture(w, w).background(palette).text(it.Name.split(' ').map((x) => x[0]).join(''), w / 2, w * 0.36, w * 0.28, { center: true, a: 0.9 }).png();
    if (wide) {
      const h = Math.round((w * 9) / 16);
      const pic = new Picture(w, h).background(palette);
      if (type === 'Thumb') pic.text(it.Name, w * 0.05, h * 0.74, Picture.fit(it.Name, w * 0.9, h * 0.14));
      if (it.Type === 'Episode' && type === 'Primary') pic.text(`S${it.ParentIndexNumber} · E${it.IndexNumber}`, w * 0.05, h * 0.8, h * 0.1, { a: 0.85 });
      return pic.png();
    }
    const h = Math.round(w * 1.5);
    return new Picture(w, h)
      .background(palette)
      .text(it.Name, w * 0.08, h * 0.8, Picture.fit(it.Name, w * 0.84, h * 0.07))
      .text(it.ProductionYear || '', w * 0.08, h * 0.9, h * 0.03, { a: 0.75 })
      .png();
  });
}

const hue = (h) => [0, 8, 4].map((n) => {
  const k = (n + h / 30) % 12;
  return 255 * (0.38 - 0.55 * 0.38 * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
});

/** One sheet of scrubbing thumbnails: each shows its number and time. */
export function trickplayPng(n, { Width: w, Height: h, TileWidth: cols, TileHeight: rows, ThumbnailCount: count, Interval }) {
  const first = n * cols * rows;
  const cells = Math.min(cols * rows, count - first);
  if (!(cells > 0)) return null;
  return once(`sheet|${n}`, () => {
    const pic = new Picture(cols * w, Math.ceil(cells / cols) * h);
    for (let k = 0; k < cells; k++) {
      const i = first + k;
      const [x, y, t] = [(k % cols) * w, Math.floor(k / cols) * h, (i * Interval) / 1000];
      pic.fill(x, y, w, h, hue((i * 37) % 360));
      pic.text(`#${i}`, x + w / 2, y + h * 0.28, 49, { center: true });
      pic.text(`${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`, x + w / 2, y + h * 0.64, 28, { center: true });
    }
    return pic.png();
  });
}
