import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Art } from '../api/jellyfin';
import { blurBackground } from '../blurhash';
import { arrived, isUnseen, standIn } from '../pictures';
import { doubt, useOnBack } from '../reach';

/** One that comes this soon is there as if it had been all along: fading it in would only hold it up. */
const AT_ONCE_MS = 100;

/**
 * A picture. Until it's here the same one at another size stands in for it (src/pictures.ts), or a soft
 * version of it (src/blurhash.ts), and it sharpens into place; one that's already here is simply there.
 * Without one, or when it can't be loaded, it says what it would show; one with nothing to say (behind a
 * page's words) stays soft.
 */
export default function Img({
  art,
  alt,
  wide = false,
  fallback,
  className = '',
}: {
  art?: Art;
  alt: string;
  /** 16:9 rather than 2:3, for the soft version. */
  wide?: boolean;
  /** What to say without a picture; the description otherwise. */
  fallback?: string;
  className?: string;
}) {
  const ref = useRef<HTMLImageElement>(null);
  const [failed, setFailed] = useState<string>();
  const [ready, setReady] = useState<{ src?: string; faded?: boolean }>({});
  const src = art?.src;
  const asked = useMemo(() => performance.now(), [src]);
  // The same one for as long as this is on its way: once it's here, it is the best there is itself.
  const other = useMemo(() => src && standIn(src), [src]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!src || !el?.complete || !el.naturalWidth) return;
    arrived(src, el.naturalWidth);
    setReady({ src });
  }, [src]);

  useOnBack(!!failed, () => setFailed(undefined));

  if (src && failed === src && fallback === '' && art.hash) return <div className={`img ${className}`} style={{ backgroundImage: blurBackground(art.hash, wide) }} />;
  if (!src || failed === src)
    return (
      <div className={`img placeholder ${className}`} role="img" aria-label={alt}>
        <span aria-hidden="true">{fallback ?? alt}</span>
      </div>
    );
  const here = ready.src === src;
  const soft = here && !ready.faded ? undefined : other ? `url(${JSON.stringify(other)})` : blurBackground(art.hash, wide);
  return (
    <div className={`img ${className}`} style={soft ? { backgroundImage: soft } : undefined}>
      <img
        key={src}
        ref={ref}
        className={here ? (ready.faded ? '' : 'still') : 'waiting'}
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        draggable={false}
        onLoad={(e) => {
          arrived(src, e.currentTarget.naturalWidth);
          setReady((r) => (r.src === src ? r : { src, faded: !isUnseen() && performance.now() - asked > AT_ONCE_MS }));
        }}
        onError={() => {
          setFailed(src);
          doubt();
        }}
      />
    </div>
  );
}
