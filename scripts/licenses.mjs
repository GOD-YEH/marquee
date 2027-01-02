// Writes notices/LICENSES.txt: the license of everything that ships inside Marquee, on every platform.
// THIRD_PARTY_NOTICES.md next to it says what each part is and where it comes from. The texts come from
// the installed npm packages, and from scripts/licenses/ for the parts that don't come through npm.
// Run `npm run licenses` after adding or updating a dependency (tests/licenses.test.ts asks for it).
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const read = (...file) => fs.readFileSync(path.join(root, ...file), 'utf8').replace(/\r\n/g, '\n').trim();
const own = (name) => read('scripts', 'licenses', `${name}.txt`);

const mit = (copyright) => `MIT License

${copyright}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

/** The packages whose code ends up in the apps besides `dependencies`; the other devDependencies only build them. */
const BUNDLED = ['electron', 'hls.js', 'jassub'];
/** And those that bring others along. */
const BUNDLED_WHOLE = ['electron-updater', 'react', 'react-dom'];
/** Packages that come without a license file. */
const WITHOUT_FILE = {
  'lazy-val': mit('Copyright (c) Vladimir Krivosheev'),
};

/** A package and everything it brings along. */
function withDependencies(name, seen = new Set()) {
  if (seen.has(name)) return seen;
  seen.add(name);
  const { dependencies } = JSON.parse(read('node_modules', name, 'package.json'));
  for (const d of Object.keys(dependencies ?? {})) withDependencies(d, seen);
  return seen;
}

function licenseOf(name) {
  const file = fs.readdirSync(path.join(root, 'node_modules', name)).find((f) => /^(licen[sc]e|copying)/i.test(f));
  const text = file ? read('node_modules', name, file) : WITHOUT_FILE[name];
  if (!text) throw new Error(`${name} has no license file: add its license to WITHOUT_FILE`);
  return text;
}

const { dependencies } = JSON.parse(read('package.json'));
const packages = new Set([...Object.keys(dependencies), ...BUNDLED_WHOLE].flatMap((d) => [...withDependencies(d)]));
for (const b of BUNDLED) packages.add(b);

/** Parts that don't come through npm: what they are, and their license. */
const parts = [...packages].sort((a, b) => a.localeCompare(b, 'en')).map((name) => [name, licenseOf(name)]);
parts.push(
  ['AMD FidelityFX Super Resolution 1 (ported in the web version and the Mac app)', mit('Copyright (c) 2021 Advanced Micro Devices, Inc. All rights reserved.')],
  ['How Chinese characters are read, and which simplified one stands for a traditional one (shared/pinyin.txt): Unicode’s data, as ICU has it', own('unicode')],
  ['Decoders for Dolby and DTS sound (web version, Mac and Android apps): FFmpeg', own('ffmpeg')],
  ['Inside JASSUB and the Android app’s subtitle library: libass', own('libass')],
  ['Inside JASSUB and the Android app’s subtitle library: FreeType', own('freetype')],
  ['Inside JASSUB and the Android app’s subtitle library: HarfBuzz', own('harfbuzz')],
  ['Inside JASSUB and the Android app’s subtitle library: FriBidi', own('fribidi')],
  ['Inside JASSUB and the Android app’s subtitle library: libunibreak', own('libunibreak')],
  ['Inside JASSUB: Brotli', own('brotli')],
  ['Inside JASSUB: Liberation Sans', own('liberation-fonts')],
  ['Android app: libass-android and libass-cmake', mit('Copyright (c) 2024-2025 peerless2012')],
  ['Inside the Android app’s subtitle library: Fontconfig', own('fontconfig')],
  ['Inside the Android app’s subtitle library: Expat', own('expat')],
  ['Android app: Checker Framework annotations', mit('Copyright 2004-present by the Checker Framework developers')],
  [
    'Android app: AndroidX, Jetpack Compose, Media3, Kotlin, kotlinx.coroutines, kotlinx.serialization, OkHttp, Okio, Coil, Accompanist, Guava, JSpecify and the Error Prone, J2ObjC and JSR 305 annotations',
    `${own('apache-2.0')}\n\nOkHttp's list of public suffixes comes from https://publicsuffix.org and is under the\nMozilla Public License, version 2.0: https://mozilla.org/MPL/2.0/`,
  ],
);

// Packages under the very same text share it.
const byText = new Map();
for (const [name, text] of parts) byText.set(text, [...(byText.get(text) ?? []), name]);

const line = '='.repeat(80);
const out = [
  'The licenses of the software inside Marquee. THIRD_PARTY_NOTICES.md says what each part is and\nwhere it comes from. On Windows, mpv (GPL-3.0) comes with its own license, in the mpv folder.',
  ...[...byText].map(([text, names]) => `${line}\n${names.join(', ')}\n${line}\n\n${text}`),
].join('\n\n\n');
fs.mkdirSync(path.join(root, 'notices'), { recursive: true });
fs.writeFileSync(path.join(root, 'notices', 'LICENSES.txt'), out + '\n');
console.log(`notices/LICENSES.txt: ${parts.length} parts, ${byText.size} texts, ${Math.round(out.length / 1024)} KB`);
