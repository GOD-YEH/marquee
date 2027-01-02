import { useEffect, useRef, useState } from 'react';
import { progressPct, type Item } from '../api/jellyfin';
import { useApp, useAsync, useNow, useRefreshWhenShown, useTitle } from '../ctx';
import ErrorBox from '../components/ErrorBox';
import Row from '../components/Row';
import { SkeletonRow } from '../components/Skeleton';
import { ClockIcon, CloseIcon, SearchIcon } from '../components/Icons';
import { IS_WEB } from '../platform';
import { clearSearches, recentSearches, rememberSearch } from '../recent';
import { searchTermFromUrl, setSearchTermInUrl } from '../web/routes';
import Empty from '../components/Empty';

const GROUPS: { type: string; title: string; variant: 'poster' | 'landscape' }[] = [
  { type: 'Movie', title: 'Movies', variant: 'poster' },
  { type: 'Series', title: 'TV Shows', variant: 'poster' },
  { type: 'BoxSet', title: 'Collections', variant: 'poster' },
  { type: 'Episode', title: 'Episodes', variant: 'landscape' },
  { type: 'Person', title: 'People', variant: 'poster' },
];

/** How long typing rests before it's searched for. */
const REST_MS = 250;

/** One letter finds half the library; one Chinese or Japanese character is a word. */
const enough = (q: string) => q.length >= 2 || /[^\u0000-\u024f]/.test(q);

/** The last search of this session, to pick up from. */
let last = { user: '', term: '' };

/** Puts the keyboard in the search field once it's on screen, with what's in it selected. */
export function focusSearch(until = performance.now() + 700) {
  const el = document.querySelector<HTMLInputElement>('main:not([hidden]) .search-box input');
  if (el) {
    el.focus();
    el.select();
  } else if (performance.now() < until) requestAnimationFrame(() => focusSearch(until));
}

export default function Search() {
  const { jf } = useApp();
  // Web: /search?q=… opens with that search; otherwise pick up where the last search left off.
  const [term, setTerm] = useState(() => (IS_WEB && searchTermFromUrl()) || (last.user === jf.s.userId ? last.term : ''));
  /** What was found, and for which words: it stays, dimmed, while the next search is on its way. */
  const [found, setFound] = useState<{ q: string; items: Item[] }>();
  const [failed, setFailed] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [recent, setRecent] = useState(() => recentSearches(jf.s.userId));
  const input = useRef<HTMLInputElement>(null);
  const q = term.trim();
  const searching = enough(q) && !failed && found?.q !== q;
  useTitle('Search');

  useEffect(() => jf.readyNames(), [jf]);

  useEffect(() => {
    last = { user: jf.s.userId, term };
    if (IS_WEB) setSearchTermInUrl(term);
  }, [jf, term]);

  useEffect(() => {
    setFailed('');
    if (!enough(q)) return setFound(undefined);
    let alive = true;
    const t = window.setTimeout(async () => {
      try {
        const [items, people] = await Promise.all([jf.search(q, 60), jf.searchPeople(q).catch(() => ({ Items: [] as Item[] }))]);
        if (alive) setFound({ q, items: [...items.Items, ...people.Items.map((p) => ({ ...p, Type: 'Person' }))] });
      } catch (e: any) {
        // A failed search isn't "no results": say it failed and offer to try again.
        if (!alive) return;
        setFailed(e?.message || String(e));
        setFound(undefined);
      }
    }, REST_MS);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [q, jf, attempt]);

  // The server is back: a search that failed is tried again by itself. A reload does it for any.
  const refresh = useRefreshWhenShown();
  const { asked } = useNow();
  const heard = useRef(asked);
  const waiting = !!failed || searching;
  const seen = useRef(refresh);
  useEffect(() => {
    if (seen.current === refresh) return;
    seen.current = refresh;
    if (waiting || heard.current !== asked) setAttempt((n) => n + 1);
    heard.current = asked;
  }, [refresh, waiting, asked]);

  return (
    <div className="page search">
      <div className="page-head">
        <h1>Search</h1>
      </div>
      <div className="search-box">
        <SearchIcon size={18} />
        <input
          ref={input}
          autoFocus
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          aria-label="Search your library"
          placeholder="Movies, shows, episodes, people…"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => {
            // Done typing on a phone: put the keyboard away to see what was found.
            if (e.key === 'Enter' && matchMedia('(pointer: coarse)').matches) e.currentTarget.blur();
            else if (e.key === 'ArrowDown') {
              const first = document.querySelector<HTMLElement>('main:not([hidden]) .card');
              if (first) {
                e.preventDefault();
                first.focus();
              }
            }
          }}
        />
        <div className={`spinner small ${searching ? '' : 'none'}`} role="status" aria-label={searching ? 'Searching' : ''} />
        {term && (
          <button
            className="icon-btn"
            aria-label="Clear search"
            title="Clear"
            onClick={() => {
              setTerm('');
              input.current?.focus();
            }}
          >
            <CloseIcon size={18} />
          </button>
        )}
      </div>
      {failed && <ErrorBox whole title="Search didn’t work" detail={failed} onRetry={() => setAttempt((a) => a + 1)} />}
      {!enough(q) && recent.length > 0 && (
        <section className="recent">
          <div className="row-head">
            <h2>Recent Searches</h2>
            <button
              className="btn link"
              onClick={() => {
                clearSearches();
                setRecent([]);
              }}
            >
              Clear
            </button>
          </div>
          <div className="chips">
            {recent.map((r) => (
              <button key={r} className="chip" onClick={() => setTerm(r)}>
                <ClockIcon size={16} /> {r}
              </button>
            ))}
          </div>
        </section>
      )}
      <Ideas shown={!enough(q)} />
      {searching && !found && <SkeletonRow />}
      {found && found.items.length === 0 && (
        <Empty icon={<SearchIcon size={28} />} title="No results" text={`Nothing matches “${found.q}”. Check the spelling, or try fewer words.`} />
      )}
      {found && (
        // Opening something is what makes a search worth remembering.
        <div
          className={`waits ${searching ? 'stale' : ''}`}
          onClickCapture={() => rememberSearch(jf.s.userId, found.q)}
          onKeyDownCapture={(e) => e.key === 'Enter' && rememberSearch(jf.s.userId, found.q)}
        >
          {GROUPS.map((g) => (
            <Row key={g.type} title={g.title} items={found.items.filter((r) => r.Type === g.type)} variant={g.variant} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Before anything is typed: some movies and shows not started yet, for when there's nothing in mind. The same ones until the page is opened anew. */
function Ideas({ shown }: { shown: boolean }) {
  return (
    <>
      <IdeaRow shown={shown} title="Unwatched Movies" type="Movie" />
      <IdeaRow shown={shown} title="Unwatched Shows" type="Series" />
    </>
  );
}

function IdeaRow({ shown, title, type }: { shown: boolean; title: string; type: 'Movie' | 'Series' }) {
  const { jf } = useApp();
  const ideas = useAsync(
    () =>
      jf
        .items({ recursive: true, includeItemTypes: type, sortBy: 'Random', limit: 20, imageTypes: 'Primary', isPlayed: false })
        .then((r) => r.Items.filter((it) => !progressPct(it) && !it.UserData?.PlayedPercentage)),
    [jf, type],
  );
  if (!shown || ideas.error) return null;
  if (!ideas.data) return <SkeletonRow title={title} />;
  return <Row title={title} items={ideas.data} />;
}
