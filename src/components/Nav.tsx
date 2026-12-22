import { useEffect, useRef, useState } from 'react';
import { useApp, useNow, useScreenTitle, type Route } from '../ctx';
import { HAS_DOWNLOADS } from '../downloads';
import { Glide, reducedMotion } from '../motion';
import { placeAt, tabAt } from '../navigation';
import { IS_MAC_APP } from '../platform';
import { BackIcon, DownloadIcon, GearIcon, HeartIcon, SearchIcon } from './Icons';

const MOD = document.documentElement.classList.contains('platform-mac') ? '⌘' : 'Ctrl+';

/**
 * The header (docs/STANDARDS.md §5, §7): Back, the logo, Home and the libraries, and Downloads,
 * Favorites, Search and Settings. The place the screen belongs to is lit. Phone-sized windows keep
 * Back, the logo and Settings; the tab bar at the bottom has the rest.
 */
export default function Nav({ stack }: { stack: Route[] }) {
  const { place, back } = useApp();
  const { views } = useNow();
  const title = useScreenTitle();
  const [solid, setSolid] = useState(false);
  /** The page's own heading has gone under the header, which names the page instead (phones). */
  const [named, setNamed] = useState(false);
  const header = useRef<HTMLElement>(null);
  const tabsRow = useRef<HTMLElement>(null);

  useEffect(() => {
    const onScroll = () => {
      setSolid(window.scrollY > 40);
      const heading = document.querySelector('main.screen:not([hidden]) h1');
      setNamed(!!heading && heading.getBoundingClientRect().bottom < header.current!.offsetHeight);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [stack]);
  // For the picture of it while screens change (styles.css, "Between screens").
  useEffect(() => void document.documentElement.classList.toggle('nav-solid', solid), [solid]);

  const here = stack[placeAt(stack)];
  const top = stack[stack.length - 1];
  const deep = stack.length > 1;
  const on = (r: Route) => here.name === r.name && (r.name !== 'library' || (here as typeof r).id === r.id);
  const tabs: { label: string; route: Route }[] = [
    { label: 'Home', route: { name: 'home' } },
    ...views.items.map((v) => ({ label: v.Name, route: { name: 'library', id: v.Id, title: v.Name, collectionType: v.CollectionType } as Route })),
  ];
  const lit = tabs.findIndex((t) => on(t.route));

  // More libraries than fit: keep the lit one in sight.
  const placed = useRef(false);
  useEffect(() => {
    const row = tabsRow.current;
    const el = row?.querySelector<HTMLElement>('.on');
    if (row && el) row.scrollTo({ left: el.offsetLeft - (row.clientWidth - el.offsetWidth) / 2, behavior: placed.current && !reducedMotion() ? 'smooth' : 'auto' });
    placed.current = true;
  }, [lit, tabs.length]);

  const icon = (r: Route, label: string, svg: React.ReactNode, key = '', wide = true) => (
    <button
      className={`icon-btn ${wide ? 'wide-only' : ''} ${on(r) ? 'active' : ''}`}
      onClick={() => place(r)}
      title={key ? `${label} (${MOD}${key})` : label}
      aria-label={label}
      aria-current={on(r) ? 'page' : undefined}
    >
      {svg}
    </button>
  );

  return (
    <header
      ref={header}
      className={[
        'nav',
        solid && 'solid',
        named && 'named',
        (top.name === 'home' || top.name === 'detail') && 'over-art',
        // On a phone Back takes the logo's place once you're past a tab's own page.
        tabAt(stack) < stack.length - 1 && 'past-tab',
        IS_MAC_APP && 'keeps-back',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="nav-left">
        <button className={`icon-btn nav-back ${deep ? '' : 'none'}`} onClick={back} disabled={!deep} title="Back (Esc)" aria-label="Back">
          <BackIcon size={22} />
        </button>
        <button className="brand" onClick={() => place({ name: 'home' })} aria-label="Marquee, go to Home">
          <span className="brand-dot" />
          Marquee
        </button>
        <span className="nav-title" aria-hidden="true">
          {title}
        </span>
      </div>
      <nav className="nav-tabs" aria-label="Libraries" ref={tabsRow}>
        <Glide on={lit} className="nav-glide" />
        {tabs.map((t, i) => (
          <button key={t.route.name === 'library' ? t.route.id : 'home'} className={i === lit ? 'on' : ''} aria-current={i === lit ? 'page' : undefined} onClick={() => place(t.route)}>
            {t.label}
          </button>
        ))}
      </nav>
      <div className="nav-right">
        {HAS_DOWNLOADS && icon({ name: 'downloads' }, 'Downloads', <DownloadIcon />)}
        {icon({ name: 'favorites' }, 'Favorites', <HeartIcon />)}
        {icon({ name: 'search' }, 'Search', <SearchIcon />, 'F')}
        {icon({ name: 'settings' }, 'Settings', <GearIcon />, ',', false)}
      </div>
    </header>
  );
}
