import { useState } from 'react';

/** Image that fades in when loaded and shows a text placeholder when missing. */
export default function Img({ src, alt, className = '', fallback }: { src?: string; alt: string; className?: string; fallback?: string }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!src || failed)
    return (
      <div className={`img placeholder ${className}`}>
        <span>{fallback ?? alt}</span>
      </div>
    );
  return (
    <img
      className={`img ${loaded ? 'loaded' : ''} ${className}`}
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      draggable={false}
      onLoad={() => setLoaded(true)}
      onError={() => setFailed(true)}
    />
  );
}
