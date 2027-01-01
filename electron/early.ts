// Answers from the server that were asked for before they're needed: while the pointer rests on Play or on a title, or
// before the next episode begins. Shared by the desktop player (playback.ts), the page's (src/web/player.ts) and the
// pages (src/api/jellyfin.ts).

/** So many at most: a pointer can pass over a whole row of them. */
const MOST = 12;

export class Early {
  private kept = new Map<string, { at: number; answer: Promise<unknown> }>();

  /** `now`: the time, in ms. `goodFor`: how long an answer is as good as a new one. */
  constructor(
    private now = () => performance.now(),
    private goodFor = 120_000,
  ) {}

  /** Asks for something that will be needed, unless it's here or on its way. */
  get<T>(key: string, ask: () => Promise<T>): Promise<T> {
    const here = this.good(key);
    if (here) return here as Promise<T>;
    const answer = ask();
    this.kept.delete(key);
    this.kept.set(key, { at: this.now(), answer });
    for (const k of this.kept.keys()) if (this.kept.size > MOST) this.kept.delete(k);
    // One that failed isn't kept: it's asked for again when it's needed.
    answer.catch(() => this.kept.get(key)?.answer === answer && this.kept.delete(key));
    return answer;
  }

  /** Takes the answer, once. It's asked for now if it isn't here, or couldn't be had. */
  take<T>(key: string, ask: () => Promise<T>): Promise<T> {
    const here = this.good(key);
    this.kept.delete(key);
    return here ? (here as Promise<T>).catch(ask) : ask();
  }

  /** Whether it's here or on its way. */
  has(key: string): boolean {
    return !!this.good(key);
  }

  /** Something changed: nothing that was asked before that counts. */
  clear() {
    this.kept.clear();
  }

  private good(key: string) {
    const here = this.kept.get(key);
    return here && this.now() - here.at < this.goodFor ? here.answer : undefined;
  }
}
