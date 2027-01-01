// The server finds only titles that have what was typed in them, letter for letter. When it finds none, these are the ones
// that were probably meant: written with other spaces or signs ("spiderman"), in another order, or with a slip ("spidremen").
// Android has the same rule (core/Near.kt), and both are held to tests/examples/near.json.

export interface Named {
  id: string;
  /** What it's called, here and where it's from. */
  names: string[];
}

/** So many letters may be wrong, missing, too many, or the wrong way round. */
const slipsIn = (word: string) => (word.length < 4 ? 0 : word.length < 8 ? 1 : 2);
const MOST = 20;

const wordsOf = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\p{M}'’]/gu, '')
    .replace(/&/g, ' and ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** How many slips `word` is from what `text` begins with. */
export function slips(word: string, text: string): number {
  const n = Math.min(text.length, word.length + 2);
  let before: number[] = [];
  let last = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= word.length; i++) {
    const now = [i];
    for (let j = 1; j <= n; j++) {
      const same = word[i - 1] === text[j - 1];
      now[j] = Math.min(last[j]! + 1, now[j - 1]! + 1, last[j - 1]! + (same ? 0 : 1));
      if (i > 1 && j > 1 && word[i - 1] === text[j - 2] && word[i - 2] === text[j - 1]) now[j] = Math.min(now[j]!, before[j - 2]! + 1);
    }
    [before, last] = [last, now];
  }
  return Math.min(...last);
}

/** With a slip it may be anything: the first letter is right, unless there's much more to go by. */
const close = (word: string, text: string) => {
  const allowed = slipsIn(word);
  if (!allowed || (word[0] !== text[0] && word.length < 6)) return undefined;
  const n = slips(word, text);
  return n <= allowed ? n : undefined;
};

/** How far a name is from what was typed: less is nearer, and undefined is not it. */
function farFrom(typed: string[], name: string[]): number | undefined {
  const whole = typed.join('');
  // The name from each of its words on, without spaces.
  const from = name.map((_, i) => name.slice(i).join(''));
  const at = from.findIndex((x) => x.startsWith(whole));
  if (at >= 0) return at ? 1 : 0;
  if (typed.every((w) => name.some((x) => x.startsWith(w)))) return 2;
  const each = typed.map((w) => (name.some((x) => x.startsWith(w)) ? 0 : Math.min(...name.map((x) => close(w, x) ?? Infinity))));
  const n = Math.min(...from.map((x) => close(whole, x) ?? Infinity), each.reduce((a, b) => a + b, 0));
  return Number.isFinite(n) ? 2 + n : undefined;
}

/** The titles that were probably meant, nearest first. */
export function nearest(typed: string, titles: Named[]): string[] {
  const words = wordsOf(typed);
  if (!words.length) return [];
  const found = titles.flatMap(({ id, names }) => {
    const far = Math.min(...names.map((n) => farFrom(words, wordsOf(n)) ?? Infinity));
    return Number.isFinite(far) ? [{ id, far }] : [];
  });
  found.sort((a, b) => a.far - b.far);
  // Next to one that's right, one with slips is only noise.
  const most = found[0] && (found[0].far <= 2 ? 2 : found[0].far + 1);
  return found.filter((x) => x.far <= most!).slice(0, MOST).map((x) => x.id);
}
