// Artwork for the fake server (mock-jellyfin.mjs): posters, backdrops, logos, stills and portraits, drawn
// as small landscapes so pages can be judged against something like real pictures. Everything is made up
// here from a title's name, so nothing in it belongs to anyone.

/** Sky from the top down to the horizon, the light in it, and the land in front. */
const PALETTES = [
  { sky: ['#16223f', '#5a4a86', '#e9806c', '#ffcf8e'], light: '#ffe2b0', land: ['#5b4470', '#33294f', '#171a30'] }, // dusk
  { sky: ['#0b2233', '#246079', '#7fb4b8', '#f6d3a6'], light: '#fff0d6', land: ['#3a6f80', '#1c4454', '#0a1c27'] }, // early sea
  { sky: ['#050814', '#0d1836', '#1e3463', '#48659a'], light: '#f5efdc', land: ['#1b2c52', '#101b36', '#060a16'] }, // night
  { sky: ['#dfe7dd', '#b5cbbd', '#86aa9a', '#dfe3c4'], light: '#fffbe6', land: ['#7ea595', '#477566', '#1c3f37'] }, // forest mist
  { sky: ['#5e2436', '#c4523a', '#f19a4d', '#ffd59a'], light: '#ffeec7', land: ['#b8553a', '#7c302f', '#381824'] }, // desert
  { sky: ['#120a2a', '#3a1a63', '#a62f8a', '#ff7aa8'], light: '#ffd0e2', land: ['#51246f', '#2a1348', '#0f0820'] }, // neon
  { sky: ['#6f93b8', '#a8c3da', '#d6e3ee', '#fbeee2'], light: '#ffffff', land: ['#b3c8db', '#6f8fb0', '#2f4a69'] }, // winter
  { sky: ['#1b060d', '#5c1220', '#c93a2e', '#ff9a5c'], light: '#ffd3a1', land: ['#7d1d29', '#43101b', '#18060c'] }, // red
  { sky: ['#03141a', '#07404a', '#1c8c86', '#9fe3c4'], light: '#e9fff2', land: ['#125c62', '#083a42', '#03161b'] }, // teal
  { sky: ['#1a1206', '#5e400f', '#cf8f26', '#ffdf94'], light: '#fff3cf', land: ['#7a5316', '#40290a', '#170f05'] }, // gold
  { sky: ['#0f0a22', '#2f2466', '#7a63c7', '#d8c3ff'], light: '#f6efff', land: ['#483890', '#251b55', '#0d091d'] }, // violet
  { sky: ['#121418', '#343943', '#7b838f', '#d5d9de'], light: '#ffffff', land: ['#5c636e', '#31363f', '#101216'] }, // silver
];
const SCENES = ['peaks', 'sea', 'city', 'forest', 'dunes', 'planet', 'house', 'figure'];

/** The same numbers every time for the same words. */
function numbers(text) {
  let h = 2166136261;
  for (const c of String(text)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const n1 = (v) => Math.round(v * 10) / 10;

/** The titles people see first have pictures that suit their names: colours, scene, lettering. */
const CHOSEN = {
  Northbound: [6, 'peaks', 0],
  'The Quiet Orchard': [3, 'forest', 1],
  'Paper Lanterns': [0, 'house', 3],
  'Signal & Noise': [8, 'planet', 4],
  'Glass Harbor': [1, 'sea', 2],
  'Saltwater Hymn': [4, 'dunes', 5],
  'Low Tide': [7, 'figure', 0],
  'After the Rain': [5, 'city', 4],
  'Harbor Lights': [2, 'sea', 3],
  'Starfall Academy': [10, 'planet', 2],
  Emberfall: [7, 'peaks', 4],
  'Slow Comet': [9, 'planet', 2],
  'The Kite Keeper': [0, 'dunes', 3],
  'Winter Parallel': [6, 'forest', 0],
  'Midnight Ferry': [10, 'sea', 5],
  'House on the Ridge': [8, 'house', 1],
  'Second Dusk': [10, 'figure', 0],
  'Copper Sky': [9, 'dunes', 4],
  'Far Orbit': [7, 'planet', 0],
  'The Long Estuary': [0, 'sea', 1],
  'Neon Monsoon': [8, 'city', 2],
  'Moth Season': [10, 'forest', 3],
  'Quiet Engines': [11, 'city', 5],
  'A Field of Static': [5, 'peaks', 1],
  'Salt Cathedral': [6, 'dunes', 2],
  'Blue Meridian': [2, 'sea', 4],
  'Lantern Street': [5, 'city', 3],
  'The Cartographers': [3, 'peaks', 5],
  'Deep Winter Radio': [6, 'house', 0],
  Movies: [9, 'peaks', 0],
  Shows: [10, 'city', 0],
  Archive: [2, 'forest', 0],
};
const EPISODES = ['sea', 'house', 'figure', 'peaks', 'city', 'forest', 'dunes'];

/** Which picture a title has. A show's seasons and episodes share its colours. */
export function look(it) {
  const name = it.SeriesName && it.Type !== 'Series' ? it.SeriesName : it.Name;
  const rnd = numbers(name);
  const [colours, scene, type] = CHOSEN[name] ?? [Math.floor(rnd() * PALETTES.length), SCENES[Math.floor(rnd() * SCENES.length)], Math.floor(rnd() * TYPES.length)];
  const seed = `${it.Name}${it.Type}${it.IndexNumber ?? ''}${it.ParentIndexNumber ?? ''}`;
  const own = it.Type === 'Episode' ? EPISODES[((it.IndexNumber ?? 0) + (it.ParentIndexNumber ?? 0) * 3) % EPISODES.length] : scene;
  return { palette: PALETTES[colours], scene: own, type, seed };
}

/** Roughly what colour the picture is at a place (0–1), for its BlurHash. */
export function colourAt(it, x, y, wide) {
  const { palette } = look(it);
  const horizon = wide ? 0.72 : 0.68;
  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  if (y > horizon) return mix(hex(palette.land[0]), hex(palette.land[2]), Math.min(1, ((y - horizon) / (1 - horizon)) * 1.6));
  const at = (y / horizon) * 3;
  const i = Math.min(2, Math.floor(at));
  const glow = Math.max(0, 1 - Math.hypot((x - 0.66) * (wide ? 1.7 : 0.8), y - horizon * 0.62) * 2.6);
  return mix(mix(hex(palette.sky[i]), hex(palette.sky[i + 1]), at - i), hex(palette.light), glow * 0.55);
}

/** A line of hills across the picture: `rough` is how jagged. */
function ridge(rnd, w, h, base, tall, rough) {
  const steps = 5 + Math.floor(rnd() * 4);
  let pts = Array.from({ length: steps + 1 }, (_, i) => [(i / steps) * w, base - rnd() * tall]);
  for (let r = 0, k = tall * 0.45 * rough; r < 4; r++, k *= 0.5) {
    const next = [];
    pts.forEach((p, i) => {
      next.push(p);
      const q = pts[i + 1];
      if (q) next.push([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2 + (rnd() - 0.5) * k]);
    });
    pts = next;
  }
  return `M0 ${h}L${pts.map(([x, y]) => `${n1(x)} ${n1(y)}`).join('L')}L${w} ${h}Z`;
}
/** Smooth ground, as dunes and near hills are. */
function swell(rnd, w, h, base, tall) {
  const n = 3;
  const pts = Array.from({ length: n + 1 }, (_, i) => [(i / n) * w, base - rnd() * tall]);
  let d = `M0 ${h}L0 ${n1(pts[0][1])}`;
  for (let i = 1; i <= n; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    d += `C${n1(x0 + (x1 - x0) / 2)} ${n1(y0)} ${n1(x0 + (x1 - x0) / 2)} ${n1(y1)} ${n1(x1)} ${n1(y1)}`;
  }
  return `${d}L${w} ${h}Z`;
}

/** The picture itself, without words. */
export function scenery(it, w, h) {
  const { palette: p, scene, seed } = look(it);
  const rnd = numbers(seed + w);
  const wide = w > h;
  const u = Math.min(w, h) / 100;
  const horizon = h * (wide ? 0.72 : 0.68);
  const [lx, ly] = [w * (wide ? 0.6 + rnd() * 0.22 : 0.35 + rnd() * 0.35), h * (0.24 + rnd() * 0.16)];
  const r = u * (9 + rnd() * 8);
  const dark = p.land[2];
  const defs = [
    `<linearGradient id="s" x1="0" y1="0" x2="0" y2="1">${p.sky.map((c, i) => `<stop offset="${[0, 0.34, 0.7, 1][i]}" stop-color="${c}"/>`).join('')}</linearGradient>`,
    `<radialGradient id="g"><stop offset="0" stop-color="${p.light}" stop-opacity=".75"/><stop offset=".35" stop-color="${p.light}" stop-opacity=".28"/><stop offset="1" stop-color="${p.light}" stop-opacity="0"/></radialGradient>`,
    ...p.land.map((c, i) => `<linearGradient id="l${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}"/><stop offset="1" stop-color="${p.land[Math.min(2, i + 1)]}"/></linearGradient>`),
    `<linearGradient id="d" x1="0" y1="0" x2="0" y2="1"><stop offset=".45" stop-color="${dark}" stop-opacity="0"/><stop offset="1" stop-color="${dark}" stop-opacity=".8"/></linearGradient>`,
  ];
  let b = `<rect width="${w}" height="${h}" fill="url(#s)"/>`;
  const stars = (n, down = 0.6) => {
    for (let i = 0; i < n; i++) b += `<circle cx="${n1(rnd() * w)}" cy="${n1(rnd() * rnd() * h * down)}" r="${n1(u * (0.1 + rnd() * 0.22))}" fill="#fff" opacity="${n1(0.25 + rnd() * 0.6)}"/>`;
  };
  const glow = (x, y, k) => (b += `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(k)}" fill="url(#g)"/>`);
  const disc = () => {
    glow(lx, ly, r * 5.5);
    b += `<circle cx="${n1(lx)}" cy="${n1(ly)}" r="${n1(r)}" fill="${p.light}"/>`;
  };
  const layer = (d, i, more = '') => (b += `<path d="${d}" fill="url(#l${i})" ${more}/>`);
  /** Someone standing, small, with the light behind them. */
  const person = (x, y, k) =>
    (b += `<path transform="translate(${n1(x)} ${n1(y)}) scale(${n1(k * 100) / 100})" fill="${dark}" d="M0-40a5 5 0 1 1 .1 0zM-7-14c0-12 2-17 7-17s7 5 7 17l-2 1-1-9v11l-1 11h-6l-1-11v-11l-1 9z"/>`);

  if (scene === 'peaks') {
    stars(30, 0.35);
    disc();
    layer(ridge(rnd, w, h, horizon - h * 0.02, h * 0.3, 1), 0, 'opacity=".8"');
    layer(ridge(rnd, w, h, horizon + h * 0.08, h * 0.2, 0.9), 1);
    layer(ridge(rnd, w, h, horizon + h * 0.2, h * 0.12, 0.6), 2);
  } else if (scene === 'sea') {
    disc();
    layer(ridge(rnd, w, h, horizon, h * 0.09, 0.5), 0, 'opacity=".55"');
    b += `<rect y="${n1(horizon)}" width="${w}" height="${n1(h - horizon)}" fill="url(#l1)"/>`;
    for (let i = 0; i < 26; i++) {
      const y = horizon + ((i + 1) / 26) ** 1.6 * (h - horizon);
      const half = (r * (0.5 + rnd() * 1.4) * (1 + i / 9)) / 1.4;
      b += `<rect x="${n1(lx - half + (rnd() - 0.5) * r)}" y="${n1(y)}" width="${n1(half * 2)}" height="${n1(u * (0.18 + i * 0.02))}" rx="${n1(u * 0.2)}" fill="${p.light}" opacity="${n1((0.5 - i * 0.014) * 10) / 10}"/>`;
    }
    const x = w * (wide ? 0.3 : 0.24);
    if (rnd() < 0.5) {
      // A lighthouse on its rock.
      layer(`M${n1(x - u * 26)} ${h}C${n1(x - u * 14)} ${n1(horizon + u * 2)} ${n1(x + u * 8)} ${n1(horizon - u * 2)} ${n1(x + u * 30)} ${h}Z`, 2);
      b += `<path d="M${n1(x - u * 3)} ${n1(horizon + u * 4)}L${n1(x - u * 1.8)} ${n1(horizon - u * 24)}H${n1(x + u * 1.8)}L${n1(x + u * 3)} ${n1(horizon + u * 4)}Z M${n1(x - u * 2.6)} ${n1(horizon - u * 24)}h${n1(u * 5.2)}v${n1(-u)}h${n1(-u * 5.2)}z M${n1(x - u * 1.6)} ${n1(horizon - u * 25)}h${n1(u * 3.2)}v${n1(-u * 3)}l${n1(-u * 1.6)} ${n1(-u * 2)}l${n1(-u * 1.6)} ${n1(u * 2)}z" fill="${dark}"/>`;
      glow(x, horizon - u * 26.5, u * 13);
      b += `<circle cx="${n1(x)}" cy="${n1(horizon - u * 26.5)}" r="${n1(u * 0.9)}" fill="${p.light}"/>`;
    } else b += `<path d="M${n1(lx - u * 7)} ${n1(horizon + u * 5)}h${n1(u * 14)}l${n1(-u * 2.4)} ${n1(u * 2.6)}h${n1(-u * 9)}z M${n1(lx - u * 0.4)} ${n1(horizon + u * 4.4)}v${n1(-u * 15)}l${n1(u * 6)} ${n1(u * 13)}z M${n1(lx - u * 1.2)} ${n1(horizon + u * 4.4)}v${n1(-u * 12)}l${n1(-u * 4)} ${n1(u * 12)}z" fill="${dark}"/>`;
  } else if (scene === 'city') {
    stars(24, 0.3);
    disc();
    [0, 1, 2].forEach((i) => {
      const base = horizon + h * (0.02 + i * 0.1);
      let d = '';
      let lit = '';
      for (let x = -u * 2; x < w; ) {
        const bw = u * (4 + rnd() * 7) * (1 + i * 0.25);
        const bh = u * (12 + rnd() * rnd() * 46) * (1 - i * 0.2);
        d += `M${n1(x)} ${h}V${n1(base - bh)}H${n1(x + bw)}V${h}Z`;
        if (i && rnd() < 0.8)
          for (let wy = base - bh + u * 1.6; wy < base + u * 14; wy += u * 2)
            for (let wx = x + u; wx < x + bw - u * 1.2; wx += u * 1.5) if (rnd() < 0.2) lit += `M${n1(wx)} ${n1(wy)}h${n1(u * 0.6)}v${n1(u * 0.9)}h${n1(-u * 0.6)}z`;
        x += bw + u * rnd() * 0.8;
      }
      layer(d, i, i ? '' : 'opacity=".7"');
      if (lit) b += `<path d="${lit}" fill="${p.light}" opacity=".75"/>`;
    });
  } else if (scene === 'forest') {
    disc();
    [0, 1, 2].forEach((i) => {
      const base = horizon + h * (0.02 + i * 0.13);
      layer(swell(rnd, w, h, base, h * 0.05), i, i ? '' : 'opacity=".75"');
      let d = '';
      for (let x = -u * 4; x < w + u * 4; x += u * (2.4 + rnd() * 4.5) * (1 + i * 0.5)) {
        const t = u * (10 + rnd() * 14) * (0.7 + i * 0.45);
        const y = base + u * 3;
        for (let k = 0; k < 4; k++) {
          const at = y - t * (k * 0.22);
          const half = t * 0.24 * (1 - k * 0.2);
          d += `M${n1(x - half)} ${n1(at)}L${n1(x)} ${n1(at - t * 0.42)}L${n1(x + half)} ${n1(at)}Z`;
        }
      }
      layer(d, i, i ? '' : 'opacity=".75"');
      if (i < 2) b += `<rect y="${n1(base - h * 0.08)}" width="${w}" height="${n1(h * 0.2)}" fill="${p.sky[3]}" opacity=".12"/>`;
    });
  } else if (scene === 'dunes') {
    disc();
    layer(swell(rnd, w, h, horizon, h * 0.12), 0);
    layer(swell(rnd, w, h, horizon + h * 0.1, h * 0.12), 1);
    const [x, y] = [w * (wide ? 0.66 : 0.6), horizon + h * 0.07];
    layer(swell(rnd, w, h, horizon + h * 0.22, h * 0.1), 2);
    person(x, y, u * 0.19);
  } else if (scene === 'planet') {
    stars(90, 1);
    const R = u * (wide ? 38 : 46);
    const [px, py] = [w * (wide ? 0.72 : 0.58), h * 0.36];
    defs.push(
      `<radialGradient id="p" cx=".3" cy=".28" r=".85"><stop offset="0" stop-color="${p.light}"/><stop offset=".35" stop-color="${p.sky[3]}"/><stop offset=".7" stop-color="${p.sky[1]}"/><stop offset="1" stop-color="${p.sky[0]}"/></radialGradient>`,
    );
    glow(px, py, R * 1.9);
    b += `<circle cx="${n1(px)}" cy="${n1(py)}" r="${n1(R)}" fill="url(#p)"/>`;
    b += `<ellipse cx="${n1(px)}" cy="${n1(py)}" rx="${n1(R * 1.7)}" ry="${n1(R * 0.34)}" transform="rotate(-16 ${n1(px)} ${n1(py)})" fill="none" stroke="${p.light}" stroke-opacity=".4" stroke-width="${n1(u * 1.6)}" stroke-dasharray="${n1(R * 3.35)} ${n1(R * 2.2)}" stroke-dashoffset="${n1(-R * 0.15)}"/>`;
    layer(ridge(rnd, w, h, horizon + h * 0.14, h * 0.1, 0.8), 1);
    layer(ridge(rnd, w, h, horizon + h * 0.24, h * 0.07, 0.6), 2);
    person(w * (wide ? 0.4 : 0.3), horizon + h * 0.17, u * 0.17);
  } else if (scene === 'house') {
    stars(70, 0.75);
    disc();
    layer(ridge(rnd, w, h, horizon, h * 0.12, 0.6), 0, 'opacity=".7"');
    const [x, y] = [w * (wide ? 0.68 : 0.56), horizon + h * 0.08];
    b += `<path d="M${n1(x - u * 8)} ${n1(y + u * 4)}v${n1(-u * 9)}l${n1(u * 8)} ${n1(-u * 7)}l${n1(u * 8)} ${n1(u * 7)}v${n1(u * 9)}z M${n1(x + u * 3)} ${n1(y - u * 11)}h${n1(u * 2.4)}v${n1(u * 6)}h${n1(-u * 2.4)}z" fill="${dark}"/>`;
    glow(x - u * 2.6, y - u * 1.6, u * 9);
    b += `<path d="M${n1(x - u * 4.4)} ${n1(y - u * 3.6)}h${n1(u * 3.6)}v${n1(u * 4)}h${n1(-u * 3.6)}z" fill="${p.light}"/>`;
    layer(`M0 ${h}V${n1(horizon + h * 0.16)}C${n1(w * 0.3)} ${n1(horizon + h * 0.12)} ${n1(x - u * 24)} ${n1(y + u * 2)} ${n1(x)} ${n1(y + u * 2)}S${n1(w * 0.9)} ${n1(horizon + h * 0.14)} ${w} ${n1(horizon + h * 0.12)}V${h}Z`, 2);
  } else {
    // A head and shoulders in front of the light.
    const R = u * (wide ? 34 : 40);
    const [x, y] = [w * (wide ? 0.68 : 0.5), h * (wide ? 0.46 : 0.4)];
    glow(x, y, R * 2.3);
    b += `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(R)}" fill="${p.light}" opacity=".9"/>`;
    layer(ridge(rnd, w, h, horizon + h * 0.06, h * 0.1, 0.7), 0, 'opacity=".5"');
    const k = u * (wide ? 0.62 : 0.72);
    const hair = ['M-15-50c-2-20 32-22 31 0 2 12 3 22 8 28-14 6-34 6-46 0 5-6 6-18 7-28z', 'M-13-40c-5-28 31-28 27 0-1-2-2-3-3-4-7 1-15 1-21 0-1 1-2 2-3 4z', 'M-17-44c-8-26 42-30 35 2 1 5-2 8-4 9 0-12-6-16-14-16s-14 5-13 16c-2-1-5-5-4-11z'][Math.floor(rnd() * 3)];
    b += `<g transform="translate(${n1(x)} ${n1(y + u * 24)}) scale(${n1(k * 100) / 100})" fill="${dark}"><path d="M-12-42c0-13 24-13 24 0 0 9-3 16-7 19v6c4 6 32 6 38 30 3 14 4 60 4 90h-94c0-30 1-76 4-90 6-24 34-24 38-30v-6c-4-3-7-10-7-19z"/><path d="${hair}"/></g>`;
    layer(`M0 ${h}V${n1(h * 0.9)}H${w}V${h}Z`, 2);
  }
  b += `<rect width="${w}" height="${h}" fill="url(#d)"/>`;
  return { defs: `<defs>${defs.join('')}</defs>`, body: b };
}

/** How titles are lettered: the name, or its look as a logo. `per` is about how wide a letter is for its size. */
const TYPES = [
  { font: "'Avenir Next Condensed', 'Arial Narrow', sans-serif", weight: 800, per: 0.5, upper: true, gap: 0.01 },
  { font: "Didot, 'Bodoni 72', Georgia, serif", weight: 700, per: 0.54, gap: 0 },
  { font: "Futura, 'Century Gothic', 'Trebuchet MS', sans-serif", weight: 500, per: 0.72, upper: true, gap: 0.1 },
  { font: "Baskerville, 'Palatino Linotype', Georgia, serif", weight: 700, per: 0.52, gap: 0 },
  { font: "'Avenir Next', 'Segoe UI', sans-serif", weight: 800, per: 0.6, gap: -0.02 },
  { font: "Optima, Candara, 'Segoe UI', sans-serif", weight: 700, per: 0.7, upper: true, gap: 0.08 },
];
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** A name over as many lines as it takes to be neither tiny nor cut. */
function lines(name, longest) {
  const out = [''];
  for (const word of name.split(' ')) {
    const last = out[out.length - 1];
    if (last && (last + ' ' + word).length > longest) out.push(word);
    else out[out.length - 1] = last ? `${last} ${word}` : word;
  }
  return out;
}
function lettering(name, t, { w, most, longest }) {
  const words = lines(t.upper ? name.toUpperCase() : name, longest);
  const long = Math.max(...words.map((l) => l.length));
  const size = Math.min(most, w / (long * (t.per + t.gap)));
  const step = size * (t.upper ? 0.98 : 1.04);
  // As wide as it was worked out to be, whatever font there is.
  const width = (l) => n1(l.length * size * (t.per + t.gap));
  return { size, step, words, width, height: step * (words.length - 1) + size * 0.76 };
}
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
const text = (l, x, y, size, t, more) => `<text x="${n1(x)}" y="${n1(y)}" font-family="${t.font}" font-weight="${t.weight}" font-size="${n1(size)}" ${more}>${esc(l)}</text>`;

/** A title's name on nothing, cut close to its letters. */
function logo(it) {
  const t = TYPES[look(it).type];
  const f = lettering(it.Name, t, { w: 860, most: 170, longest: it.Name.length > 16 ? 11 : 16 });
  const w = Math.ceil(Math.max(...f.words.map(f.width))) + 8;
  const h = Math.ceil(f.height + f.size * 0.22);
  return svg(w, h, f.words.map((l, i) => text(l, 4, f.size * 0.76 + i * f.step, f.size, t, `fill="#fff" textLength="${f.width(l)}" lengthAdjust="spacingAndGlyphs"`)).join(''));
}

/** A face, simply drawn, for people and the ones who watch. */
function portrait(it, w, h) {
  const rnd = numbers(it.Name);
  const p = PALETTES[Math.floor(rnd() * PALETTES.length)];
  const skin = ['#f1c9a5', '#d9a47a', '#b57a50', '#8a5636', '#f5d7be'][Math.floor(rnd() * 5)];
  const hair = ['#1c1614', '#3a2519', '#6b4326', '#22242c', '#a97a45'][Math.floor(rnd() * 5)];
  const long = rnd() < 0.5;
  const k = Math.min(w, h) / 100;
  const [x, y] = [w / 2, h * 0.46];
  return svg(
    w,
    h,
    `<defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.sky[2]}"/><stop offset="1" stop-color="${p.land[1]}"/></linearGradient><linearGradient id="f" x1="0" y1="0" x2="1" y2=".4"><stop offset=".45" stop-color="${skin}"/><stop offset="1" stop-color="${skin}" stop-opacity=".72"/></linearGradient></defs>
<rect width="${w}" height="${h}" fill="url(#b)"/><g transform="translate(${n1(x)} ${n1(y)}) scale(${n1(k * 100) / 100})">
${long ? `<path d="M-25-8c-3-34 53-34 50 0 2 20 4 36 8 44h-66c4-8 6-24 8-44z" fill="${hair}"/>` : ''}
<path d="M-48 78c2-34 24-34 38-40h20c14 6 36 6 38 40z" fill="${p.land[2]}"/><path d="M-10 18h20v22c-4 7-16 7-20 0z" fill="${skin}"/><path d="M-10 26c4 6 16 6 20 0v5c-4 6-16 6-20 0z" fill="#000" opacity=".14"/>
<path d="M-19-10c0-26 38-26 38 0 0 20-8 34-19 34s-19-14-19-34z" fill="${skin}"/><path d="M-19-10c0-26 38-26 38 0 0 20-8 34-19 34s-19-14-19-34z" fill="url(#f)"/>
<path d="${long ? 'M-21-8c-4-32 46-32 42 0-3-12-12-18-24-17-9 1-15 7-18 17z' : 'M-20-8c-6-30 44-34 40 0-1-8-4-12-10-13-10-2-22-2-26 3-2 2-3 5-4 10z'}" fill="${hair}"/>
<g fill="#1a1412" opacity=".85"><circle cx="-8" cy="-1" r="1.7"/><circle cx="8" cy="-1" r="1.7"/></g><path d="M-6 12c3 3 9 3 12 0" fill="none" stroke="#1a1412" stroke-opacity=".55" stroke-width="1.6" stroke-linecap="round"/></g>`,
  );
}

/** The picture of this kind for this title, as SVG. */
export function artwork(it, type) {
  if (type === 'Logo') return logo(it);
  if (it.Type === 'Person') return portrait(it, 600, 900);
  if (it.Type === 'User') return portrait(it, 400, 400);
  const t = TYPES[look(it).type];
  const wide = type === 'Backdrop' || type === 'Thumb' || it.Type === 'Episode' || it.Type === 'CollectionFolder';
  const [w, h] = wide ? [1920, 1080] : [600, 900];
  const { defs, body } = scenery(it, w, h);
  if (type === 'Thumb') {
    const f = lettering(it.Name, t, { w: 1000, most: 170, longest: 12 });
    return svg(w, h, defs + body + f.words.map((l, i) => text(l, 110, h - 250 - f.step * (f.words.length - 1 - i), f.size, t, `fill="#fff" textLength="${f.width(l)}" lengthAdjust="spacingAndGlyphs"`)).join(''));
  }
  if (wide) return svg(w, h, defs + body);
  const name = it.Type === 'Season' ? it.SeriesName : it.Name;
  const f = lettering(name, t, { w: 480, most: 118, longest: 10 });
  const top = h - 116 - f.step * (f.words.length - 1);
  const small = it.Type === 'Season' ? it.Name : '';
  return svg(
    w,
    h,
    defs +
      body +
      f.words.map((l, i) => text(l, 300 - f.width(l) / 2, top + i * f.step, f.size, t, `fill="#fff" textLength="${f.width(l)}" lengthAdjust="spacingAndGlyphs"`)).join('') +
      (small ? text(small.toUpperCase(), 300, h - 44, 24, { font: "'Avenir Next', 'Segoe UI', sans-serif", weight: 600 }, 'fill="#fff" opacity=".8" text-anchor="middle" letter-spacing="5"') : ''),
  );
}
