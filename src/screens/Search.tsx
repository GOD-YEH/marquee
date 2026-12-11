import { useEffect, useRef, useState } from 'react';
import type { Item } from '../api/jellyfin';
import { useApp } from '../ctx';
import Row from '../components/Row';
import { SearchIcon } from '../components/Icons';

const GROUPS: { type: string; title: string; variant: 'poster' | 'landscape' }[] = [
  { type: 'Movie', title: 'Movies', variant: 'poster' },
  { type: 'Series', title: 'TV Shows', variant: 'poster' },
  { type: 'BoxSet', title: 'Collections', variant: 'poster' },
  { type: 'Episode', title: 'Episodes', variant: 'landscape' },
  { type: 'Person', title: 'People', variant: 'poster' },
];

let lastTerm = '';

export default function Search() {
  const { jf } = useApp();
  const [term, setTerm] = useState(lastTerm);
  const [results, setResults] = useState<Item[] | null>(null);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    lastTerm = term;
    const q = term.trim();
    if (q.length < 2) {
      setResults(null);
      return;
    }
    const n = ++seq.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const [items, people] = await Promise.all([jf.search(q, 60), jf.searchPeople(q).catch(() => ({ Items: [] as Item[] }))]);
        if (n === seq.current) setResults([...items.Items, ...people.Items.map((p) => ({ ...p, Type: 'Person' }))]);
      } catch {
        if (n === seq.current) setResults([]);
      } finally {
        if (n === seq.current) setLoading(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [term, jf]);

  return (
    <div className="page search">
      <div className="search-box">
        <SearchIcon size={22} />
        <input
          autoFocus
          type="search"
          aria-label="Search your library"
          placeholder="Movies, shows, episodes, people…"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
        {loading && <div className="spinner small" role="status" aria-label="Searching" />}
      </div>
      {!results && term.trim().length < 2 && <div className="empty">Search for movies, shows, episodes and people in your library.</div>}
      {results && results.length === 0 && !loading && <div className="empty">No results for “{term.trim()}”.</div>}
      {results &&
        GROUPS.map((g) => (
          <Row key={g.type} title={g.title} items={results.filter((r) => r.Type === g.type)} variant={g.variant} />
        ))}
    </div>
  );
}
