import { useState } from 'react';
import { arrived, isUnseen, wasHere } from '../pictures';
import { useOnBack } from '../reach';

/** A title's name: its logo art where there is some, in letters otherwise (or if the art can't be loaded). */
export default function Logo({ src, name }: { src?: string; name: string }) {
  const [failed, setFailed] = useState<string>();
  const [ready, setReady] = useState(() => (wasHere(src) ? src : undefined));
  const [still] = useState(isUnseen);
  useOnBack(!!failed, () => setFailed(undefined));
  const art = src && failed !== src ? src : undefined;
  return (
    <h1 className={`logo ${art ? 'art' : name.length > 28 ? 'long' : ''}`}>
      {art ? (
        <img
          key={art}
          className={ready !== art ? 'waiting' : still ? 'still' : ''}
          src={art}
          alt={name}
          draggable={false}
          ref={(el) => {
            if (el?.complete && el.naturalWidth && ready !== art) setReady(art);
          }}
          onLoad={(e) => {
            arrived(art, e.currentTarget.naturalWidth);
            setReady(art);
          }}
          onError={() => setFailed(art)}
        />
      ) : (
        name
      )}
    </h1>
  );
}
