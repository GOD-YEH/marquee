// Renders the logo's PNGs from docs/logo.svg: build/icon.png (the Windows app icon; electron-builder
// makes the .ico from it) and web/public/icon.png (the home-screen icon on iPhones and iPads).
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
];

app.dock?.hide();
app.whenReady().then(async () => {
  try {
    const win = new BrowserWindow({ show: false });
    await win.loadURL('about:blank');
    for (const job of jobs) {
      const png = await win.webContents.executeJavaScript(`(${render})(${JSON.stringify(logo)}, ${JSON.stringify(job)})`);
      fs.writeFileSync(path.join(root, job.out), Buffer.from(png.split(',')[1], 'base64'));
      console.log(`${job.out}  ${job.size}×${job.size}`);
    }
    app.quit();
  } catch (e) {
    console.error(e);
    app.exit(1);
  }
});

/** Runs in the page: draws the SVG on a canvas of the given size and returns it as a PNG data URL. */
function render(svg, { size, fill, zoom = 1 }) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const g = canvas.getContext('2d');
      if (fill) {
        g.fillStyle = fill;
        g.fillRect(0, 0, size, size);
      }
      const drawn = size * zoom;
      g.drawImage(img, (size - drawn) / 2, (size - drawn) / 2, drawn, drawn);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error("docs/logo.svg didn't load as an image"));
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
}
