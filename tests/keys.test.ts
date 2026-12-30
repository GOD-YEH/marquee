import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actionFor, comboLabel, comboOf, mpvInputConf, mpvKey, PLAYER_ACTIONS, playerKeys, playerKeysChanged } from '../electron/keys';

const press = (key: string, o: { code?: string; shift?: boolean; ctrl?: boolean; alt?: boolean; meta?: boolean } = {}) =>
  comboOf({ key, code: o.code, shiftKey: !!o.shift, ctrlKey: !!o.ctrl, altKey: !!o.alt, metaKey: !!o.meta });

test('a key press as it’s written down', () => {
  assert.equal(press(' '), 'Space');
  assert.equal(press('K', { shift: true }), 'Shift+k');
  assert.equal(press('K'), 'k', 'caps lock changes nothing');
  assert.equal(press('?', { shift: true }), '?', 'shift is in the character already');
  assert.equal(press('ArrowLeft', { shift: true }), 'Shift+ArrowLeft');
  assert.equal(press('p', { ctrl: true, alt: true, code: 'KeyP' }), 'Ctrl+Alt+p');
  assert.equal(press('ƒ', { alt: true, code: 'KeyF' }), 'Alt+f', 'Option+F on a Mac');
  for (const lone of ['Shift', 'Meta', 'Dead', 'Unidentified', '']) assert.equal(press(lone), null, lone);
});

test('every action has keys of its own', () => {
  const all = PLAYER_ACTIONS.flatMap((a) => a.keys);
  assert.equal(new Set(all).size, all.length);
  const keys = playerKeys({ mute: ['q'], close: [] });
  assert.equal(actionFor('q', keys), 'mute');
  assert.equal(actionFor('Backspace', keys), undefined, 'none were wanted');
  assert.equal(actionFor('Space', keys), 'play-pause');
  assert.equal(actionFor('m', keys), undefined);
  assert.deepEqual([undefined, {}, { mute: undefined }, { mute: ['q'] }, { close: [] }].map(playerKeysChanged), [false, false, false, true, true]);
});

test('how a key is shown', () => {
  assert.equal(comboLabel('Shift+ArrowLeft', false), 'Shift + ←');
  assert.equal(comboLabel('Shift+ArrowLeft', true), '⇧ ←');
  assert.equal(comboLabel('Ctrl+Alt+p', true), '⌃ ⌥ P');
  assert.equal(comboLabel('Meta+k', false), 'Win + K');
  assert.equal(comboLabel('+', false), '+');
  assert.equal(comboLabel('Ctrl++', false), 'Ctrl + +');
});

test('mpv’s names for them', () => {
  assert.equal(mpvKey('Space'), 'SPACE');
  assert.equal(mpvKey('Shift+k'), 'K');
  assert.equal(mpvKey('Shift+ArrowLeft'), 'Shift+LEFT');
  assert.equal(mpvKey('Ctrl++'), 'Ctrl++');
  assert.equal(mpvKey('#'), 'SHARP');
  assert.equal(mpvKey('F11'), 'F11');
  assert.equal(mpvKey('ContextMenu'), null);
  const conf = mpvInputConf({ mute: ['F9'] });
  assert.match(conf, /^F9 script-message marquee-key "F9"$/m);
  assert.match(conf, /^ESC script-message marquee-key "Escape"$/m);
  assert.doesNotMatch(conf, /^m script-message/m);
  assert.match(conf, /^KP_ENTER script-message marquee-key "Enter"$/m);
  assert.match(conf, /^RIGHT repeatable script-message marquee-key "ArrowRight"$/m, 'goes on while it’s held');
  assert.match(conf, /^SPACE script-message/m, 'counts once');
});
