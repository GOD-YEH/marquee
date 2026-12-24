import type { ReactNode } from 'react';

/**
 * Two things in the place of one, which is as large as the larger of them: one can take the other's place, and nothing
 * around them moves. What's there goes first, then the other shows.
 */
export default function Either({ second, className = '', children: [one, other] }: { second: boolean; className?: string; children: [ReactNode, ReactNode] }) {
  return (
    <div className={`either ${className}`}>
      <div className={second ? 'away' : ''}>{one}</div>
      <div className={second ? '' : 'away'}>{other}</div>
    </div>
  );
}
