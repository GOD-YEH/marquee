import { useEffect, useState } from 'react';
import { useApp } from '../ctx';
import { BackIcon, GearIcon, HeartIcon, SearchIcon } from './Icons';

const MOD = document.documentElement.classList.contains('platform-mac') ? '⌘' : 'Ctrl+';

const SUPPORTED = new Set(['movies', 'tvshows', 'boxsets', 'homevideos', 'musicvideos', 'mixed', undefined]);

export default function Nav({ canGoBack }: { canGoBack: boolean }) {
  const { route, go, back, views } = useApp();
  const [solid, setSolid] = useState(false);

  useEffect(() => {
    const onScroll = () => setSolid(window.scrollY > 40);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [route]);

  const libs = views.filter((v) => SUPPORTED.has(v.CollectionType));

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
        <button className={route.name === 'home' ? 'active' : ''} aria-current={route.name === 'home' ? 'page' : undefined} onClick={() => go({ name: 'home' })}>
          Home
        </button>
        {libs.map((v) => (
          <button
            key={v.Id}
            className={route.name === 'library' && route.id === v.Id ? 'active' : ''}
            aria-current={route.name === 'library' && route.id === v.Id ? 'page' : undefined}
            onClick={() => go({ name: 'library', id: v.Id, title: v.Name, collectionType: v.CollectionType })}
          >
            {v.Name}
          </button>
        ))}
      </nav>
      <div className="nav-right">
        <button className={`icon-btn ${route.name === 'favorites' ? 'active' : ''}`} onClick={() => go({ name: 'favorites' })} title="Favorites" aria-label="Favorites">
          <HeartIcon />
        </button>
        <button className={`icon-btn ${route.name === 'search' ? 'active' : ''}`} onClick={() => go({ name: 'search' })} title={`Search (${MOD}F)`} aria-label="Search">
          <SearchIcon />
        </button>
        <button className={`icon-btn ${route.name === 'settings' ? 'active' : ''}`} onClick={() => go({ name: 'settings' })} title={`Settings (${MOD},)`} aria-label="Settings">
          <GearIcon />
        </button>
      </div>
    </header>
  );
}
