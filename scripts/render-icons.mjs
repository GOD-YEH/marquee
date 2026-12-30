// Renders the logo's PNGs from docs/logo.svg: build/icon.png (the Windows app icon; electron-builder
// makes the .ico from it), web/public/icon.png (the home-screen icon on iPhones and iPads) and the
// Android app's banner, which a TV shows in place of an icon.
// It draws with Electron's Chromium, so the glow and gradients come out as they do in a browser.
// Run it after changing the logo:  npm run icons
import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const logo = fs.readFileSync(path.join(root, 'docs/logo.svg'), 'utf8');

const jobs = [
  // Transparent corners: Windows shows the tile's own rounded shape.
  { out: 'build/icon.png', size: 1024 },
  // iOS rounds the corners itself and wants no transparency, so the tile fills the square.
  { out: 'web/public/icon.png', size: 180, fill: '#0b0b0e', zoom: 1024 / 960 },
  // 160 × 90 dp, four pixels to each: the letter without its tile, and the name beside it.
  { out: 'android/app/src/main/res/drawable-xxxhdpi/banner.png', size: 360, width: 640, fill: '#0b0c10', name: 'Marquee' },
];

app.dock?.hide();
app.whenReady().then(async () => {
  try {
    const win = new BrowserWindow({ show: false });
    await win.loadURL('about:blank');
    for (const job of jobs) {
      const svg = job.name ? logo.replace(/<use href="#tile"[^>]*>/g, '') : logo;
      const png = await win.webContents.executeJavaScript(`(${render})(${JSON.stringify(svg)}, ${JSON.stringify(job)})`);
      fs.mkdirSync(path.dirname(path.join(root, job.out)), { recursive: true });
      fs.writeFileSync(path.join(root, job.out), Buffer.from(png.split(',')[1], 'base64'));
      console.log(`${job.out}  ${job.width ?? job.size}×${job.size}`);
    }
    app.quit();
  } catch (e) {
    console.error(e);
    app.exit(1);
  }
});

/** Runs in the page: draws the SVG on a canvas of the given size and returns it as a PNG data URL. */
function render(svg, { size, width = size, fill, zoom = 1, name }) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = size;
      const g = canvas.getContext('2d');
      if (fill) {
        g.fillStyle = fill;
        g.fillRect(0, 0, width, size);
      }
      if (name) {
        g.font = `700 ${size * 0.25}px system-ui, sans-serif`;
        g.letterSpacing = '-0.02em';
        g.textBaseline = 'middle';
        const mark = size * 0.54;
        // The letter stands well inside its tile.
        const inside = mark * 0.22;
        const x = (width - (mark - inside * 2 + size * 0.09 + g.measureText(name).width)) / 2;
        g.drawImage(img, x - inside, (size - mark) / 2, mark, mark);
        g.fillStyle = '#f4f4f6';
        g.fillText(name, x + mark - inside * 2 + size * 0.09, size * 0.51);
        resolve(canvas.toDataURL('image/png'));
        return;
      }
      const drawn = size * zoom;
      g.drawImage(img, (size - drawn) / 2, (size - drawn) / 2, drawn, drawn);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error("docs/logo.svg didn't load as an image"));
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
}
