import { useState } from 'react';
import { useOnBack } from '../reach';

/** A title's name: its logo art where there is some, in letters otherwise (or if the art can't be loaded). */
export default function Logo({ src, name, className }: { src?: string; name: string; className: string }) {
  const [failed, setFailed] = useState<string>();
  const [ready, setReady] = useState<string>();
  useOnBack(!!failed, () => setFailed(undefined));
  const art = src && failed !== src ? src : undefined;
  return (
    <h1 className={`${className} ${art ? 'art' : ''}`}>
      {art ? (
        <img
          key={art}
          className={ready === art ? '' : 'waiting'}
          src={art}
          alt={name}
          draggable={false}
          ref={(el) => {
            if (el?.complete && el.naturalWidth && ready !== art) setReady(art);
          }}
          onLoad={() => setReady(art)}
          onError={() => setFailed(art)}
        />
      ) : (
        name
      )}
    </h1>
  );
}
