import type { ReactNode } from 'react';
import { ChevronRight, OutIcon } from './Icons';

/**
 * Settings that belong together (STANDARDS §5): a heading, a soft box with a row for each, and a word
 * about them under it. `action` is something for all of them, on the heading's line. On a page that has
 * only one of these, the page's own heading does.
 */
export function Group({ title, action, note, children }: { title?: string; action?: ReactNode; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="group">
      {title && (
        <div className="group-head">
          <h2>{title}</h2>
          {action}
        </div>
      )}
      <div className="group-rows">{children}</div>
      {note && <p className="group-note">{note}</p>}
    </section>
  );
}

const Text = ({ label, sub }: { label: ReactNode; sub?: ReactNode }) => (
  <div className="set-text">
    <div>{label}</div>
    {sub && <div className="set-sub">{sub}</div>}
  </div>
);

/** One setting: what it is, a word about it under that, and what you change it with on the right. */
export function SetRow({
  label,
  sub,
  picture,
  warn = false,
  keys = false,
  children,
}: {
  label: ReactNode;
  sub?: ReactNode;
  /** Before the words. */
  picture?: ReactNode;
  /** The word about it says something's wrong. */
  warn?: boolean;
  /** What's on the right is keys. */
  keys?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className={`set-row ${warn ? 'warn' : ''} ${keys ? 'keys' : ''}`}>
      {picture}
      <Text label={label} sub={sub} />
      {children && <div className="set-control">{children}</div>}
    </div>
  );
}

/** One that's on or off. The whole row switches it. */
export function SwitchRow({ label, sub, on, onChange }: { label: ReactNode; sub?: ReactNode; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="set-row">
      <Text label={label} sub={sub} />
      <input type="checkbox" role="switch" className="switch" checked={on} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

/** One that opens a page with more of them. `value` is what's chosen there, or that something there isn't as it was. */
export function PageRow({ label, sub, value, onClick }: { label: string; sub?: ReactNode; value?: string; onClick: () => void }) {
  return (
    <button className="set-row" onClick={onClick}>
      <Text label={label} sub={sub} />
      {value && <span className="set-value">{value}</span>}
      <ChevronRight size={18} />
    </button>
  );
}

/** One that opens a page in the browser. */
export function LinkRow({ label, href }: { label: string; href: string }) {
  return (
    <a className="set-row" href={href} target="_blank" rel="noreferrer">
      <Text label={label} />
      <OutIcon size={18} />
    </a>
  );
}
