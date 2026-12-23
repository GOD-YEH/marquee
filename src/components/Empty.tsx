import type { ReactNode } from 'react';

/**
 * Empty state (STANDARDS §6): the page's icon in a soft circle, a short title, one sentence saying why
 * or what to do, and the fixing action if there is one. Sections inside a page leave out the icon.
 */
export default function Empty({ icon, title, text, action, bad = false }: { icon?: ReactNode; title: string; text?: ReactNode; action?: ReactNode; bad?: boolean }) {
  return (
    <div className={`empty ${icon ? '' : 'inline'}`}>
      {icon && (
        <div className={`empty-icon ${bad ? 'bad' : ''}`} aria-hidden="true">
          {icon}
        </div>
      )}
      <p className="empty-title">{title}</p>
      {text && <p className="empty-text">{text}</p>}
      {action}
    </div>
  );
}
