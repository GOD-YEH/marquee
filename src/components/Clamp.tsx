import { useLayoutEffect, useRef, useState } from 'react';

/** A paragraph cut after some lines, with More to read on when there is more. */
export default function Clamp({ text, lines, className = '' }: { text: string; lines: number; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [cut, setCut] = useState(false);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const check = () => el.offsetWidth && setCut(el.scrollHeight > el.clientHeight + 2);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, open]);

  return (
    <div className={`clamp ${className}`}>
      <p ref={ref} className={open ? '' : 'cut'} style={{ WebkitLineClamp: open ? undefined : lines }}>
        {text}
      </p>
      {(cut || open) && (
        <button className="btn link small" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? 'Less' : 'More'}
        </button>
      )}
    </div>
  );
}
