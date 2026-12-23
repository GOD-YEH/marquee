// The colour of a title's page (docs/STANDARDS.md §2.1): the app's near-black, turned a little towards its
// artwork's own colour, which the server's BlurHash tells before the picture is here. Everything that
// fades into the page goes by --bg-rgb, so the whole window follows. Android does the same (ui/Tone.kt).
import { useLayoutEffect } from 'react';
import { useShown } from './ctx';
import { blurColour } from './blurhash';

type Rgb = [number, number, number];

/** How light the page is, and the most colour it takes: enough to belong to the picture, not to be seen as a colour. */
const LIGHT = 0.165;
const MOST = 0.022;

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const encoded = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** A page's colour for artwork of this average colour (OKLab: the same hue, dark, and only so strong). */
export function pageTone([r, g, b]: Rgb): Rgb {
  const [lr, lg, lb] = [linear(r / 255), linear(g / 255), linear(b / 255)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const c = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const strong = Math.hypot(a, c);
  // Of a grey picture nothing; of a colourful one, up to the most.
  const k = strong < 0.004 ? 0 : Math.min(MOST, strong * 0.6) / strong;
  const [x, y] = [a * k, c * k];
  const l2 = (LIGHT + 0.3963377774 * x + 0.2158037573 * y) ** 3;
  const m2 = (LIGHT - 0.1055613458 * x - 0.0638541728 * y) ** 3;
  const s2 = (LIGHT - 0.0894841775 * x - 1.291485548 * y) ** 3;
  return [
    4.0767416621 * l2 - 3.3077115913 * m2 + 0.2309699292 * s2,
    -1.2684380046 * l2 + 2.6097574011 * m2 - 0.3413193965 * s2,
    -0.0041960863 * l2 - 0.7034186147 * m2 + 1.707614701 * s2,
  ].map((v) => Math.round(255 * encoded(Math.min(1, Math.max(0, v))))) as Rgb;
}

/** Gives the window the colour of this artwork while the screen it's on is on top. */
export function useTone(hash?: string) {
  const shown = useShown();
  useLayoutEffect(() => {
    const colour = shown ? blurColour(hash) : undefined;
    if (!colour) return;
    const { style } = document.documentElement;
    style.setProperty('--bg-rgb', pageTone(colour).join(', '));
    return () => void style.removeProperty('--bg-rgb');
  }, [shown, hash]);
}
