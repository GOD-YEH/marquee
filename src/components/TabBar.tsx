import type { ReactNode } from 'react';
import { useApp, type Route } from '../ctx';
import { HeartIcon, HomeIcon, LibrariesIcon, SearchIcon } from './Icons';

const TABS: { route: Route; label: string; icon: ReactNode }[] = [
  { route: { name: 'home' }, label: 'Home', icon: <HomeIcon size={22} /> },
  { route: { name: 'libraries' }, label: 'Libraries', icon: <LibrariesIcon size={22} /> },
  { route: { name: 'search' }, label: 'Search', icon: <SearchIcon size={22} /> },
  { route: { name: 'favorites' }, label: 'Favorites', icon: <HeartIcon size={22} /> },
];

/** The tab the screen on top belongs to: the nearest tab screen at or under it, or Home. */
export function tabOf(stack: Route[]): Route['name'] {
  return [...stack].reverse().find((r) => TABS.some((t) => t.route.name === r.name))?.name ?? 'home';
}

/**
 * The tab bar (STANDARDS §7): on a phone-sized window, the places you switch between sit at the
 * bottom, in reach of a thumb, in the player dock's glass. Hidden on wider windows (styles.css),
 * where the header has them.
 */
export default function TabBar({ current }: { current: Route['name'] }) {
  const { tab } = useApp();
  return (
    <nav className="tabbar" aria-label="Places">
      {TABS.map((t) => {
        const on = t.route.name === current;
        return (
          <button key={t.label} className={on ? 'active' : ''} aria-current={on ? 'page' : undefined} onClick={() => tab(t.route)}>
            {t.icon}
            <span>{t.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
