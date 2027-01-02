// Finds titles in Chinese by how they're said, as on a keyboard without Chinese ("longzhu", "lz" for 龙珠), and in simplified
// characters by the traditional ones, or the other way round. A server finds neither: at best "long zhu", with the
// space. Android has the same rule (core/Pinyin.kt), and both are held to tests/examples/pinyin.json.

/** Chinese characters. Japanese names have them too, and can be found by how they're said in Chinese. */
const HAN = /[\u3400-\u9fff]/;
export const inChinese = (s: string) => HAN.test(s);
const MARKS = /\p{M}/gu;
/** A title in parts: a character, or a word in Latin letters or digits. Nobody can say here how another letter (kana, say) is typed. */
const PARTS = /[\u3400-\u9fff]|[a-z0-9]+|\p{L}/gu;
const NOT_LETTERS = /[^\p{L}\p{N}]+/gu;
const TYPED = /^[a-z0-9]{2,}$/;
const MOST = 20;

/** A title, and for each of its names the letters in it, simplified, and how each part is typed. */
export interface Said {
  id: string;
  names: { letters: string; parts: string[][] }[];
}

const plain = (s: string) => s.normalize('NFKD').replace(MARKS, '').toLowerCase();

export class Chinese {
  private said = new Map<string, string[]>();
  private simpler = new Map<string, string>();

  /** `list`: shared/pinyin.txt. */
  constructor(list: string) {
    for (const line of list.split('\n')) {
      const [syllable, ...rest] = line.split(' ');
      const all = rest.join('');
      if (syllable === '=') for (let i = 0; i < all.length; i += 2) this.simpler.set(all[i]!, all[i + 1]!);
      else
        for (const c of all) {
          const others = this.said.get(c);
          if (others) others.push(syllable!);
          else this.said.set(c, [syllable!]);
        }
    }
  }

  /** Undefined when nothing it's called is in Chinese. */
  named(id: string, names: string[]): Said | undefined {
    const chinese = names.filter((n) => HAN.test(n));
    if (!chinese.length) return undefined;
    return {
      id,
      names: chinese.map((name) => {
        const letters = this.letters(name);
        const parts = (this.simplified(plain(name)).match(PARTS) ?? []).map((x) => this.said.get(x) ?? (/^[a-z0-9]/.test(x) ? [x] : []));
        return { letters, parts };
      }),
    };
  }

  /** The titles that what was `typed` stands for, those that begin with it first. */
  find(typed: string, titles: Said[]): string[] {
    const q = this.letters(typed);
    const how = HAN.test(typed)
      ? ({ letters }: Said['names'][number]) => ((at) => (at < 0 ? Infinity : Math.min(at, 1)))(letters.indexOf(q))
      : TYPED.test(q)
        ? ({ parts }: Said['names'][number]) => (spells(q, 0, parts, 0) ? 0 : within(q, parts) ? 1 : begins(q, 0, parts, 0) ? 2 : Infinity)
        : undefined;
    if (!how) return [];
    const found = titles.map(({ id, names }) => ({ id, far: Math.min(...names.map(how)) })).filter((x) => x.far < Infinity);
    found.sort((a, b) => a.far - b.far);
    // First letters alone fit much: not next to one that's spelled out.
    const most = found[0] && Math.max(found[0].far, 1);
    return found.filter((x) => x.far <= most!).slice(0, MOST).map((x) => x.id);
  }

  private letters = (s: string) => this.simplified(plain(s).replace(NOT_LETTERS, ''));
  private simplified = (s: string) => Array.from(s, (c) => this.simpler.get(c) ?? c).join('');
}

/** Whether `q` from `at` on is how the parts from `n` on are said, the last of them as far as it was typed. */
function spells(q: string, at: number, parts: string[][], n: number): boolean {
  if (at === q.length) return true;
  return n < parts.length && parts[n]!.some((x) => (q.startsWith(x, at) && spells(q, at + x.length, parts, n + 1)) || x.startsWith(q.slice(at)));
}

/** Further in it begins with a whole syllable: two letters would be in every other title. */
const within = (q: string, parts: string[][]) => parts.some((part, n) => n > 0 && part.some((x) => q.startsWith(x) && spells(q, x.length, parts, n + 1)));

/** Whether it's the first letters of the parts, with some of them spelled out or not. Zh, ch and sh count as one. */
function begins(q: string, at: number, parts: string[][], n: number): boolean {
  if (at === q.length) return true;
  if (n === parts.length) return false;
  const on = (by: number) => begins(q, at + by, parts, n + 1);
  return parts[n]!.some((x) => (q[at] === x[0] && on(1)) || (x[1] === 'h' && q.startsWith(x.slice(0, 2), at) && on(2)) || (q.startsWith(x, at) && on(x.length)) || x.startsWith(q.slice(at)));
}
