import { useEffect, useRef, useState } from 'react';
import { useApp, useNow, useScreenTitle, type Route } from '../ctx';
import { HAS_DOWNLOADS } from '../downloads';
import { Glide } from '../motion';
import { placeAt, tabAt } from '../navigation';
import { IS_MAC_APP } from '../platform';
import { BackIcon, DownloadIcon, GearIcon, HeartIcon, SearchIcon } from './Icons';
import Tabs from './Tabs';

/** How tall a page's heading is on a phone (styles.css). */
const HEADING_H = 36;
const MOD = document.documentElement.classList.contains('platform-mac') ? '⌘' : 'Ctrl+';

/**
 * The header (docs/STANDARDS.md §5, §7): Back and the logo, then Home and the libraries in a glass
 * capsule, then Downloads, Favorites, Search and Settings in another. The place the screen belongs to
 * is lit. Phone-sized windows keep Back and Settings, as round glass buttons with the page's name
 * between them; the tab bar at the bottom has the rest.
 */
export default function Nav({ stack }: { stack: Route[] }) {
  const { place, back } = useApp();
  const { views } = useNow();
  const title = useScreenTitle();
  const [solid, setSolid] = useState(false);
  /** The page's own heading has gone under the header, which names the page instead (phones). */
  const [named, setNamed] = useState(false);
  const header = useRef<HTMLElement>(null);

  useEffect(() => {
    const onScroll = () => {
      setSolid(window.scrollY > 40);
      const screen = document.querySelector<HTMLElement>('main.screen:not([hidden])');
      const heading = screen?.querySelector('h1');
      // A tab's own page has its heading on the header's line, so that one is gone once it's nearly off the top.
      const line = header.current!.offsetHeight - (screen?.dataset.tab ? HEADING_H : 0);
      setNamed(!!heading && heading.getBoundingClientRect().bottom < line);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [stack]);

  const here = stack[placeAt(stack)];
  const top = stack[stack.length - 1];
  const deep = stack.length > 1;
  /** How many screens past a tab's own page. */
  const past = stack.length - 1 - tabAt(stack);
  const on = (r: Route) => here.name === r.name && (r.name !== 'library' || (here as typeof r).id === r.id);
  const tabs: { label: string; route: Route }[] = [
    { label: 'Home', route: { name: 'home' } },
    ...views.items.map((v) => ({ label: v.Name, route: { name: 'library', id: v.Id, title: v.Name, collectionType: v.CollectionType } as Route })),
  ];
  const lit = tabs.findIndex((t) => on(t.route));

  const icon = (r: Route, label: string, svg: React.ReactNode, key = '', wide = true) => (
    <button
      className={`icon-btn ${wide ? 'wide-only' : ''} ${on(r) ? 'on' : ''}`}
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
        top.name === 'home' && 'at-home',
        here.name === 'settings' && 'at-settings',
        (top.name === 'home' || top.name === 'detail') && 'over-art',
        // On a phone Back is there once you're past a tab's own page, and has just come at the first one.
        past > 0 && 'past-tab',
        past === 1 && 'first-past',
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
      <Tabs className="nav-tabs" label="Libraries" on={lit} count={tabs.length}>
        {tabs.map((t, i) => (
          <button key={t.route.name === 'library' ? t.route.id : 'home'} className={i === lit ? 'on' : ''} aria-current={i === lit ? 'page' : undefined} onClick={() => place(t.route)}>
            {t.label}
          </button>
        ))}
      </Tabs>
      <div className="nav-right">
        <div className="nav-tools glassy">
          <Glide on={here.name} className="pill" />
          {HAS_DOWNLOADS && icon({ name: 'downloads' }, 'Downloads', <DownloadIcon />)}
          {icon({ name: 'favorites' }, 'Favorites', <HeartIcon />)}
          {icon({ name: 'search' }, 'Search', <SearchIcon />, 'F')}
          {icon({ name: 'settings' }, 'Settings', <GearIcon />, ',', false)}
        </div>
      </div>
    </header>
  );
}
