// The player opens with the title's artwork (src/overlay/Artwork.tsx). Where the page it opens from shows the
// same picture, as Home's banner and the title's own page do, that one goes along: from its place on the page
// to its place in the player, while the one fades into the other. Otherwise it would be there twice for a moment,
// since the two hardly ever have it at the same place.
import { motionToken, reducedMotion } from '../motion';
import { pictureOf } from '../pictures';
import { inView, shotOf } from '../transition';

export interface FromPage {
  /** The very file the page shows, which is here already, and its shape. */
  src: string;
  ratio: number;
  /** Has the player's picture, laid out whole, come from there. */
  bring: (art: HTMLElement) => void;
}

const PLACES = '.hero-bg.on .img > img, .detail-pic .img > img';

/** The picture the player is about to open with, if the page has it on the screen. */
export function onPage(src: string | undefined): FromPage | undefined {
  if (!src || reducedMotion()) return undefined;
  const img = [...document.querySelectorAll<HTMLImageElement>(PLACES)].find((x) => pictureOf(x.currentSrc || x.src) === pictureOf(src));
  const frame = img?.parentElement;
  if (!img?.naturalWidth || !frame || !inView(frame)) return undefined;
  const ratio = img.naturalWidth / img.naturalHeight;
  return { src: img.currentSrc || img.src, ratio, bring: (art) => bring(art, img, frame, ratio) };
}

/** Both go the same way at the same time, so there's one picture to see. */
function bring(art: HTMLElement, img: HTMLImageElement, frame: HTMLElement, ratio: number) {
  const from = shotOf(frame.parentElement!).whole!(ratio);
  const w = Math.max(innerWidth, innerHeight * ratio);
  const k = w / from.w;
  const [x, y] = [innerWidth / 2 - (from.x + from.w / 2), innerHeight / 2 - (from.y + from.h / 2)];
  const timing = { duration: motionToken('--t-screen'), easing: motionToken('--ease-screen') };
  art.animate([{ translate: `${-x}px ${-y}px`, scale: 1 / k }, { translate: '0px 0px', scale: 1 }], timing);
  // The page's is laid out whole as well: what its frame cuts off comes into view on the way.
  const at = frame.getBoundingClientRect();
  const size = at.width / frame.offsetWidth;
  const px = (n: number) => `${n / size}px`;
  Object.assign(img.style, { position: 'absolute', maxWidth: 'none', left: px(from.x - at.left), top: px(from.y - at.top), width: px(from.w), height: px(from.h) });
  const back = () => {
    for (const p of ['position', 'max-width', 'left', 'top', 'width', 'height']) img.style.removeProperty(p);
  };
  img.animate([{ translate: '0px 0px', scale: 1 }, { translate: `${px(x)} ${px(y)}`, scale: k }], { ...timing, fill: 'forwards' }).finished.then((a) => (back(), a.cancel()), back);
}
