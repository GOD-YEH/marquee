import type { CSSProperties, ReactNode } from 'react';
import { useApp, type Route } from '../ctx';
import { HAS_DOWNLOADS } from '../downloads';
import { tabAt } from '../navigation';
import { DownloadIcon, HeartIcon, HomeIcon, LibrariesIcon, SearchIcon } from './Icons';

const TABS: { route: Route; label: string; icon: ReactNode }[] = [
  { route: { name: 'home' }, label: 'Home', icon: <HomeIcon size={22} /> },
  { route: { name: 'libraries' }, label: 'Libraries', icon: <LibrariesIcon size={22} /> },
  { route: { name: 'search' }, label: 'Search', icon: <SearchIcon size={22} /> },
  { route: { name: 'favorites' }, label: 'Favorites', icon: <HeartIcon size={22} /> },
  // The desktop app's downloads, as on Android; a browser has none.
  ...(HAS_DOWNLOADS ? [{ route: { name: 'downloads' } as Route, label: 'Downloads', icon: <DownloadIcon size={22} /> }] : []),
];

/**
 * The tab bar (STANDARDS §7): on a phone-sized window, the places you switch between sit at the
 * bottom, in reach of a thumb. The lit pill glides to the tab you pick, and the page fades out behind
 * the bar. Hidden on wider windows (styles.css), where the header has them.
 */
export default function TabBar({ stack }: { stack: Route[] }) {
  const { place } = useApp();
  const at = Math.max(0, TABS.findIndex((t) => t.route.name === stack[tabAt(stack)].name));
  return (
    <>
      <div className="tabbar-fade" aria-hidden="true" />
      <nav className="tabbar glassy" aria-label="Places">
        <span className="tabbar-pill" aria-hidden="true" style={{ '--n': TABS.length, '--i': at } as CSSProperties} />
        {TABS.map((t, i) => (
          <button key={t.label} className={i === at ? 'on' : ''} aria-current={i === at ? 'page' : undefined} onClick={() => place(t.route)}>
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </>
  );
}
