// Small files the app keeps (settings, the downloads list), written whole to a new file and on the
// disk for good before it takes the old one's place: a crash, a full disk or a power cut halfway
// can't leave half a file.
import fs from 'node:fs';
import path from 'node:path';

export function saveFile(file: string, text: string) {
  const next = `${file}.new`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const fd = fs.openSync(next, 'w');
    try {
      fs.writeFileSync(fd, text);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(next, file);
  } catch (e) {
    console.error(`Saving ${path.basename(file)} failed:`, e);
  }
}
