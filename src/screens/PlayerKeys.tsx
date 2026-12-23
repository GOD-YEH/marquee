// Settings > Player Keys: every player shortcut, each one changeable. Click a key and press the new
// one; the plus adds another key for the same action. A key another action had moves over (and says
// so). Esc and the media play/pause key stay as they are. Saved as the changes from the defaults
// (Settings.playerKeys); the player reads them when it opens.
import { useEffect, useRef, useState } from 'react';
import { comboLabel, comboOf, FIXED_KEYS, PLAYER_ACTIONS, playerKeys, type KeyMap, type PlayerAction } from '../../electron/keys';
import { CloseIcon, PlusIcon } from '../components/Icons';

const MAC = typeof document !== 'undefined' && document.documentElement.classList.contains('platform-mac');
const MAX_KEYS = 3;

/** Which key is being recorded: an action, and the index of the key it replaces (-1 to add one). */
type Recording = { action: PlayerAction; index: number } | null;

export default function PlayerKeys({ custom, onSave }: { custom?: KeyMap; onSave: (keys: KeyMap) => Promise<void> }) {
  const keys = playerKeys(custom);
  const [rec, setRec] = useState<Recording>(null);
  const [note, setNote] = useState<{ action: PlayerAction; text: string } | null>(null);
  const changed = PLAYER_ACTIONS.some((a) => custom?.[a.id]);

  const save = (next: Record<PlayerAction, string[]>) => {
    // Keep only what differs from the defaults, so a later change to a default still reaches everyone else.
    const diff: KeyMap = {};
    for (const a of PLAYER_ACTIONS) if (next[a.id].join('\n') !== a.keys.join('\n')) diff[a.id] = next[a.id];
    return onSave(diff);
  };

  // While recording, the next key press is the new key, before the app or the browser acts on it.
  const recRef = useRef(rec);
  recRef.current = rec;
  useEffect(() => {
    if (!rec) return;
    const onKey = (e: KeyboardEvent) => {
      const r = recRef.current;
      if (!r) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      // Esc on its own cancels; with a modifier (Shift+Esc) it can be a key like any other.
      if (e.key === 'Escape' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) return setRec(null);
      const combo = comboOf(e);
      if (!combo) return; // a modifier on its own: wait for the rest
      if (FIXED_KEYS.includes(combo)) {
        const text = combo === 'Escape' ? 'Esc always steps back out of the player.' : 'The media play/pause key always plays and pauses.';
        setNote({ action: r.action, text });
        return setRec(null);
      }
      const next = playerKeys(custom);
      let text = '';
      for (const a of PLAYER_ACTIONS) {
        if (a.id !== r.action && next[a.id].includes(combo)) {
          next[a.id] = next[a.id].filter((k) => k !== combo);
          text = `Moved from “${a.label}”.`;
        }
      }
      const mine = next[r.action].filter((k, i) => k !== combo || i === r.index);
      if (r.index >= 0 && r.index < mine.length) mine[r.index] = combo;
      else if (!mine.includes(combo)) mine.push(combo);
      next[r.action] = mine;
      setNote(text ? { action: r.action, text } : null);
      setRec(null);
      save(next);
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [rec, custom]);

  const remove = (action: PlayerAction, index: number) => {
    const next = playerKeys(custom);
    next[action] = next[action].filter((_, i) => i !== index);
    setRec(null);
    setNote(next[action].length ? null : { action, text: 'No key: use the controls for this one.' });
    save(next);
  };

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Player Keys</h2>
        {changed && (
          <button
            className="btn glass sm"
            onClick={() => {
              setRec(null);
              setNote(null);
              onSave({});
            }}
          >
            Reset to Defaults
          </button>
        )}
      </div>
      <p className="set-hint panel-intro">Click a key to change it, then press the new one. Esc always steps back out of the player.</p>
      <div className="keys editable">
        {PLAYER_ACTIONS.map((a) => {
          const list = keys[a.id];
          const recHere = rec?.action === a.id;
          return (
            <div key={a.id} className="key-row">
              <div className="key-caps">
                {list.map((k, i) =>
                  recHere && rec.index === i ? (
                    <span key={k} className="key-edit">
                      <button className="key-cap recording" onClick={() => setRec(null)} aria-label={`Press the new key for ${a.label}, or Esc to cancel`}>
                        Press a key…
                      </button>
                      <button className="key-remove" onClick={() => remove(a.id, i)} aria-label={`Remove ${comboLabel(k, MAC)} from ${a.label}`} title="Remove This Key">
                        <CloseIcon size={14} />
                      </button>
                    </span>
                  ) : (
                    <button key={k} className="key-cap" onClick={() => setRec({ action: a.id, index: i })} aria-label={`${a.label}: ${comboLabel(k, MAC)}. Change`}>
                      {comboLabel(k, MAC)}
                    </button>
                  ),
                )}
                {recHere && rec.index === -1 ? (
                  <button className="key-cap recording" onClick={() => setRec(null)} aria-label={`Press a new key for ${a.label}, or Esc to cancel`}>
                    Press a key…
                  </button>
                ) : (
                  list.length < MAX_KEYS && (
                    <button className="key-add" onClick={() => setRec({ action: a.id, index: -1 })} aria-label={`Add a key for ${a.label}`} title="Add a Key">
                      <PlusIcon size={14} />
                    </button>
                  )
                )}
              </div>
              <span className="key-label">
                {a.label}
                {note?.action === a.id && <span className="set-hint key-note">{note.text}</span>}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
