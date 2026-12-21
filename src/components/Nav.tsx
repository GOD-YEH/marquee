import { useEffect, useState } from 'react';
import { useApp, type Route } from '../ctx';
import { HAS_DOWNLOADS } from '../downloads';
import { BackIcon, DownloadIcon, GearIcon, HeartIcon, SearchIcon } from './Icons';
import { SUPPORTED_LIBS } from './LibraryTiles';

const MOD = document.documentElement.classList.contains('platform-mac') ? '⌘' : 'Ctrl+';

export default function Nav({ canGoBack }: { canGoBack: boolean }) {
  const { route, go, back, views } = useApp();
  const [solid, setSolid] = useState(false);

  useEffect(() => {
    const onScroll = () => setSolid(window.scrollY > 40);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [route]);

  const libs = views.filter((v) => SUPPORTED_LIBS.has(v.CollectionType));
  // Narrow windows (the web app on a phone) hide the tabs, Favorites and Search: the tab bar at the
  // bottom has them (TabBar.tsx).
  const tabs: { key: string; label: string; route: Route; on: boolean }[] = [
    { key: 'home', label: 'Home', route: { name: 'home' }, on: route.name === 'home' },
    ...libs.map((v) => ({
      key: v.Id,
      label: v.Name,
      route: { name: 'library', id: v.Id, title: v.Name, collectionType: v.CollectionType } as Route,
      on: route.name === 'library' && route.id === v.Id,
    })),
  ];

  return (
    <header className={`nav ${solid ? 'solid' : ''}`}>
      <div className="nav-left">
        <button className={`icon-btn ${canGoBack ? '' : 'hidden'}`} onClick={back} title="Back (Esc)" aria-label="Back" aria-hidden={!canGoBack}>
          <BackIcon size={22} />
        </button>
        <button className="brand" onClick={() => go({ name: 'home' })} aria-label="Marquee, go to Home">
          <span className="brand-dot" />
          Marquee
        </button>
      </div>
      <nav className="nav-tabs" aria-label="Libraries">
        {tabs.map((t) => (
          <button key={t.key} className={t.on ? 'active' : ''} aria-current={t.on ? 'page' : undefined} onClick={() => go(t.route)}>
            {t.label}
          </button>
        ))}
      </nav>
      <div className="nav-right">
        {HAS_DOWNLOADS && (
          <button className={`icon-btn wide-only ${route.name === 'downloads' ? 'active' : ''}`} onClick={() => go({ name: 'downloads' })} title="Downloads" aria-label="Downloads">
            <DownloadIcon />
          </button>
        )}
        <button className={`icon-btn wide-only ${route.name === 'favorites' ? 'active' : ''}`} onClick={() => go({ name: 'favorites' })} title="Favorites" aria-label="Favorites">
          <HeartIcon />
        </button>
        <button className={`icon-btn wide-only ${route.name === 'search' ? 'active' : ''}`} onClick={() => go({ name: 'search' })} title={`Search (${MOD}F)`} aria-label="Search">
          <SearchIcon />
        </button>
        <button className={`icon-btn ${route.name === 'settings' ? 'active' : ''}`} onClick={() => go({ name: 'settings' })} title={`Settings (${MOD},)`} aria-label="Settings">
          <GearIcon />
        </button>
      </div>
    </header>
  );
}
