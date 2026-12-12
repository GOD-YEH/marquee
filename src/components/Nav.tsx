import { useEffect, useRef, useState } from 'react';
import { useApp, type Route } from '../ctx';
import { BackIcon, CheckIcon, ChevronRight, GearIcon, HeartIcon, SearchIcon } from './Icons';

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
  // Narrow windows (the web app on a phone): the tabs don't fit, so they move into a menu.
  const tabs: { key: string; label: string; route: Route; on: boolean }[] = [
    { key: 'home', label: 'Home', route: { name: 'home' }, on: route.name === 'home' },
    ...libs.map((v) => ({
      key: v.Id,
      label: v.Name,
      route: { name: 'library', id: v.Id, title: v.Name, collectionType: v.CollectionType } as Route,
      on: route.name === 'library' && route.id === v.Id,
    })),
  ];
  const current = tabs.find((t) => t.on);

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
      <TabMenu tabs={tabs} label={current?.label ?? 'Browse'} onPick={go} />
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

/** The library tabs as a menu, shown instead of the tabs when the window is narrow (see .nav-menu in styles.css). */
function TabMenu({ tabs, label, onPick }: { tabs: { key: string; label: string; route: Route; on: boolean }[]; label: string; onPick: (r: Route) => void }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>('[aria-checked="true"], button')?.focus();
    const onDown = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false);
    };
    const close = () => setOpen(false);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('button') || []);
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation(); // Esc closes the menu; it doesn't also go back
      setOpen(false);
      btn.current?.focus();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = items.length;
      items[(i + (e.key === 'ArrowDown' ? 1 : n - 1) + n) % n]?.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      items[e.key === 'Home' ? 0 : items.length - 1]?.focus();
    }
  };

  return (
    <div className="nav-menu">
      <button ref={btn} className="nav-menu-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span>{label}</span>
        <ChevronRight size={16} />
      </button>
      {open && (
        <div className="menu nav-menu-list" role="menu" aria-label="Libraries" ref={menu} onKeyDown={onKeyDown}>
          {tabs.map((t) => (
            <button
              key={t.key}
              role="menuitemradio"
              aria-checked={t.on}
              onClick={() => {
                setOpen(false);
                onPick(t.route);
              }}
            >
              {t.on ? <CheckIcon size={16} /> : <span className="menu-icon" />} {t.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
