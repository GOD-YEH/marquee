import { useCallback, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useExit } from '../motion';
import { CheckIcon, ChevronsIcon } from './Icons';
import Menu, { MENU_LEAVE_MS } from './Menu';

export interface Choice<T> {
  value: T;
  label: string;
}

/**
 * One of several, chosen from a menu (STANDARDS §4). It says what's chosen, after an `icon` or, when
 * `named`, a word for what it's about; the menu opens under it with a tick at the choice, and on a phone
 * as a sheet. `label` is what it's about, for the sheet and for screen readers either way.
 */
export default function Picker<T extends string | number>({
  label,
  named = false,
  icon,
  value,
  choices,
  onChange,
  className = '',
}: {
  label: string;
  named?: boolean;
  icon?: ReactNode;
  value: T;
  choices: Choice<T>[];
  onChange: (value: T) => void;
  className?: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<DOMRect | null>(null);
  const close = useCallback(() => setAt(null), []);
  const menu = useExit(at, MENU_LEAVE_MS);
  const open = () => setAt(ref.current!.getBoundingClientRect());
  const chosen = choices.find((c) => c.value === value);
  return (
    <>
      <button
        ref={ref}
        type="button"
        className={`picker ${className}`}
        aria-haspopup="menu"
        aria-expanded={!!at}
        aria-label={`${label}: ${chosen?.label ?? ''}`}
        title={named ? undefined : label}
        onClick={open}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          open();
        }}
      >
        {icon}
        {named && <span className="picker-label">{label}</span>}
        <span className="picker-value">{chosen?.label}</span>
        <ChevronsIcon size={16} />
      </button>
      {menu.shown &&
        // Out of the page's flow: nothing around the picker cuts the menu off or moves it.
        createPortal(
          <Menu x={menu.shown.left} y={menu.shown.bottom + 6} under={menu.shown} label={label} leaving={menu.leaving} onClose={close}>
            {choices.map((c) => (
              <button
                key={c.value}
                role="menuitemradio"
                aria-checked={c.value === value}
                onClick={() => {
                  if (menu.leaving) return;
                  close();
                  if (c.value !== value) onChange(c.value);
                }}
              >
                <CheckIcon size={16} /> {c.label}
              </button>
            ))}
          </Menu>,
          document.body,
        )}
    </>
  );
}
