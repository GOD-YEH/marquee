import { useEffect, useRef, useState } from 'react';
import type { Item } from '../api/jellyfin';
import { useApp } from '../ctx';
import ErrorBox from '../components/ErrorBox';
import Row from '../components/Row';
import { CloseIcon, SearchIcon } from '../components/Icons';
import { IS_WEB } from '../platform';
import { searchTermFromUrl, setSearchTermInUrl } from '../web/routes';
import Empty from '../components/Empty';

const GROUPS: { type: string; title: string; variant: 'poster' | 'landscape' }[] = [
  { type: 'Movie', title: 'Movies', variant: 'poster' },
  { type: 'Series', title: 'TV Shows', variant: 'poster' },
  { type: 'BoxSet', title: 'Collections', variant: 'poster' },
  { type: 'Episode', title: 'Episodes', variant: 'landscape' },
  { type: 'Person', title: 'People', variant: 'poster' },
];

let lastTerm = '';

export default function Search() {
  const { jf, refreshKey } = useApp();
  // Web: /search?q=… opens with that search; otherwise pick up where the last search left off.
  const [term, setTerm] = useState(() => (IS_WEB && searchTermFromUrl()) || lastTerm);
  const [results, setResults] = useState<Item[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState('');
  const [attempt, setAttempt] = useState(0);
  const seq = useRef(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    lastTerm = term;
    if (IS_WEB) setSearchTermInUrl(term);
    const q = term.trim();
    if (q.length < 2) {
      // Also retire a search still on its way, so its results can't show up under a shorter term.
      seq.current++;
      setResults(null);
      setFailed('');
      setLoading(false);
      return;
    }
    const n = ++seq.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const [items, people] = await Promise.all([jf.search(q, 60), jf.searchPeople(q).catch(() => ({ Items: [] as Item[] }))]);
        if (n === seq.current) {
          setResults([...items.Items, ...people.Items.map((p) => ({ ...p, Type: 'Person' }))]);
          setFailed('');
        }
      } catch (e: any) {
        // Don't call a failed search "no results": say it failed and offer to try again.
        if (n === seq.current) {
          setResults(null);
          setFailed(e?.message || String(e));
        }
      } finally {
        if (n === seq.current) setLoading(false);
      }
    }, 300);
    return () => clearTimeout(t);
    // refreshKey: re-run after watched/favourite changes so badges stay true.
  }, [term, jf, refreshKey, attempt]);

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
          aria-label="Search your library"
          placeholder="Movies, shows, episodes, people…"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
        {loading && <div className="spinner small" role="status" aria-label="Searching" />}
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
      {failed && term.trim().length >= 2 && (
        <ErrorBox title="Search didn't work." detail={failed} onRetry={() => setAttempt((a) => a + 1)} />
      )}
      {!results && term.trim().length < 2 && <Empty icon={<SearchIcon size={28} />} title="Search your library" text="Find movies, shows, episodes and people." />}
      {results && results.length === 0 && !loading && (
        <Empty icon={<SearchIcon size={28} />} title="No results" text={`Nothing matches “${term.trim()}”. Check the spelling, or try fewer words.`} />
      )}
      {results &&
        GROUPS.map((g) => (
          <Row key={g.type} title={g.title} items={results.filter((r) => r.Type === g.type)} variant={g.variant} />
        ))}
    </div>
  );
}
