import { useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Item } from '../api/jellyfin';
import { useApp } from '../ctx';
import { linksOf, serverPage } from '../links';
import { useExit } from '../motion';
import { OutIcon } from './Icons';
import Menu from './Menu';

/** Opens the browser. The desktop app passes it on to the computer's own (electron/main.ts). */
const visit = (url: string) => void window.open(url, '_blank', 'noopener,noreferrer');

/** A title's or a person's pages elsewhere (TMDB, IMDb, the server's website), in a menu under a round button. */
export default function LinksButton({ item }: { item: Item }) {
  const { jf } = useApp();
  const ref = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<DOMRect | null>(null);
  const close = useCallback(() => setAt(null), []);
  const menu = useExit(at, '--t-fast');
  const links = linksOf(item);
  const choose = (url: string) => () => {
    if (menu.leaving) return;
    close();
    visit(url);
  };
  return (
    <>
      <button
        ref={ref}
        className="btn glass round"
        aria-haspopup="menu"
        aria-expanded={!!at}
        title="Open in Browser"
        aria-label="Open in Browser"
        onClick={() => setAt(ref.current!.getBoundingClientRect())}
      >
        <OutIcon size={18} />
      </button>
      {menu.shown &&
        createPortal(
          <Menu x={menu.shown.left} y={menu.shown.bottom + 6} under={menu.shown} label="Open in Browser" leaving={menu.leaving} onClose={close}>
            {links.map(({ name, url }) => (
              <button key={name} role="menuitem" onClick={choose(url)}>
                <OutIcon size={16} /> {name}
              </button>
            ))}
            {links.length > 0 && <div className="menu-sep" role="separator" />}
            <button role="menuitem" onClick={choose(serverPage(jf.s.server, item))}>
              <OutIcon size={16} /> Jellyfin
            </button>
          </Menu>,
          document.body,
        )}
    </>
  );
}
