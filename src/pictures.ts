// The pictures that are here already, whatever their size. Where the same one is on its way larger, on the page
// a card opens for example, the small one stands in for it: it gets sharper, and nothing changes place.

/** Enough for a long session; past this the ones seen longest ago go. */
const MOST = 3000;
const here = new Map<string, { src: string; wide: number }>();

/** How long the app's window waits for the pictures on its first page. Those of last time are on the disk, and come sooner. */
const FIRST_MS = 200;
/** Nobody has seen the page yet: what comes needn't come in. */
let unseen = true;
export const isUnseen = () => unseen;

/** Once what the app opens with is on the page, pictures and all, or has taken too long. */
export async function firstPage() {
  const inSight = [...document.images].filter((i) => i.getBoundingClientRect().top < innerHeight);
  await Promise.race([Promise.allSettled(inSight.map((i) => i.decode())), new Promise((r) => setTimeout(r, FIRST_MS))]);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  unseen = false;
}

/** Which picture an address is of: the server makes any size of it, and says with the tag which version it is. */
export function pictureOf(src: string): string {
  const at = src.indexOf('?');
  return at < 0 ? src : `${src.slice(0, at)}?${new URLSearchParams(src.slice(at)).get('tag') ?? ''}`;
}

/** One has come, this many pixels wide. */
export function arrived(src: string, wide: number) {
  const id = pictureOf(src);
  const best = here.get(id);
  here.delete(id); // newest last
  here.set(id, best && best.wide > wide ? best : { src, wide });
  if (here.size > MOST) here.delete(here.keys().next().value!);
}

/** Whether this very one has been here: then it's there again at once, without coming in. */
export const wasHere = (src?: string) => !!src && here.get(pictureOf(src))?.src === src;

/** The same picture at another size, if there's one here. */
export function standIn(src: string): string | undefined {
  const best = here.get(pictureOf(src));
  return best && best.src !== src ? best.src : undefined;
}
