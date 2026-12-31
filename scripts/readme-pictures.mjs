// Puts the README's pictures together in docs/images/ from plain screenshots: windows with a soft shadow, phones
// in a thin frame, everything else see-through, so they look right on GitHub's light and dark pages.
//
//   MOCK_SHOWCASE=1 npm run mock                              a library worth photographing
//   npx electron scripts/readme-pictures.mjs <folder>         with the screenshots in <folder>, as PNG:
//
//   home, title, library, player, subtitles                   the Mac app's window, 1440 points wide, twice the pixels
//   phone-home, phone-title, phone-episodes, phone-downloads  the Android app, 1080 × 2400
//   tv-home, tv-row                                           the same on a TV, 1920 × 1080: Home, and further down
import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs/images');
const from = process.argv.at(-1);

/** One window that fills the picture. */
const alone = (name, width) => ({ width, height: Math.round((width * 9) / 16), things: [{ name, x: 0, y: 0, w: width }] });
const phones = ['phone-home', 'phone-title', 'phone-episodes', 'phone-downloads'];
const pictures = {
  home: {
    width: 2240,
    height: 1420,
    things: [
      { name: 'home', x: 60, y: 30, w: 1960, shadow: 60 },
      { name: 'phone-home', x: 1750, y: 440, w: 400, phone: true, shadow: 60 },
    ],
  },
  title: alone('title', 1400),
  library: alone('library', 1400),
  player: alone('player', 2000),
  subtitles: alone('subtitles', 1400),
  'tv-home': alone('tv-home', 1400),
  'tv-row': alone('tv-row', 1400),
  phones: { width: 2240, height: 1200, things: phones.map((name, i) => ({ name, x: 60 + i * 552, y: 40, w: 464, phone: true, shadow: 40 })) },
};

app.dock?.hide();
app.whenReady().then(async () => {
  try {
    fs.mkdirSync(out, { recursive: true });
    const win = new BrowserWindow({ show: false });
    await win.loadURL('about:blank');
    for (const [file, picture] of Object.entries(pictures)) {
      const shots = Object.fromEntries(
        picture.things.map(({ name }) => [name, `data:image/png;base64,${fs.readFileSync(path.join(from, `${name}.png`), 'base64')}`]),
      );
      const webp = await win.webContents.executeJavaScript(`(${compose})(${JSON.stringify(picture)}, ${JSON.stringify(shots)})`);
      const bytes = Buffer.from(webp.split(',')[1], 'base64');
      fs.writeFileSync(path.join(out, `${file}.webp`), bytes);
      console.log(`docs/images/${file}.webp  ${picture.width}×${picture.height}  ${Math.round(bytes.length / 1000)} kB`);
    }
    app.quit();
  } catch (e) {
    console.error(e);
    app.exit(1);
  }
});

/** Runs in the page: lays the screenshots out on a canvas and returns it as a WebP data URL. */
async function compose({ width, height, things }, shots) {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width, height });
  const g = canvas.getContext('2d');
  g.imageSmoothingQuality = 'high';
  const load = (src) => new Promise((ok, no) => Object.assign(new Image(), { onload: (e) => ok(e.target), onerror: no, src }));
  const box = (x, y, w, h, r) => {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
  };
  for (const { name, x, y, w, phone, shadow } of things) {
    const img = await load(shots[name]);
    const h = (w * img.naturalHeight) / img.naturalWidth;
    // A Mac window has its own round corners; a phone's screen gets them, and a frame around it.
    const edge = phone ? w * 0.026 : 0;
    const r = phone ? w * 0.08 : (w / 1440) * 16;
    g.save();
    if (shadow) Object.assign(g, { shadowColor: `rgba(0,0,0,${phone ? 0.5 : 0.38})`, shadowBlur: shadow, shadowOffsetY: shadow * 0.4 });
    g.fillStyle = '#0b0b0e';
    box(x - edge, y - edge, w + edge * 2, h + edge * 2, r + edge);
    if (shadow || phone) g.fill();
    g.restore();
    g.save();
    box(x, y, w, h, r);
    g.clip();
    g.drawImage(img, x, y, w, h);
    g.restore();
    // A hairline, so a dark window keeps its edge on a dark page.
    g.lineWidth = 2;
    g.strokeStyle = 'rgba(255,255,255,.2)';
    box(x - edge + 1, y - edge + 1, w + edge * 2 - 2, h + edge * 2 - 2, r + edge - 1);
    g.stroke();
  }
  return canvas.toDataURL('image/webp', 0.9);
}
