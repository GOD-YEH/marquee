import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Early } from '../electron/early';

/** Counts how often it's asked. */
const server = (answers: (string | Error)[] = []) => {
  const s = {
    asked: 0,
    ask: async () => {
      const a = answers[s.asked++] ?? `answer ${s.asked}`;
      if (a instanceof Error) throw a;
      return a;
    },
  };
  return s;
};

test('what was asked for early is used, and only once', async () => {
  const [s, early] = [server(), new Early()];
  void early.get('a', s.ask);
  assert.equal(await early.take('a', s.ask), 'answer 1');
  assert.equal(await early.take('a', s.ask), 'answer 2');
  assert.equal(s.asked, 2);
});

test('asking again for what’s on its way asks nothing', async () => {
  const [s, early] = [server(), new Early()];
  void early.get('a', s.ask);
  void early.get('a', s.ask);
  assert.equal(early.has('a'), true);
  assert.equal(early.has('b'), false);
  assert.equal(await early.take('a', s.ask), 'answer 1');
  assert.equal(s.asked, 1);
});

test('an answer that couldn’t be had is asked for again when it’s needed', async () => {
  const early = new Early();
  const soon = server([new Error('no server')]);
  const taken = (early.get('a', soon.ask).catch(() => undefined), early.take('a', soon.ask));
  assert.equal(await taken, 'answer 2');
  const later = server([new Error('no server')]);
  await early.get('b', later.ask).catch(() => undefined);
  assert.equal(early.has('b'), false);
  assert.equal(await early.take('b', later.ask), 'answer 2');
});

test('an old answer isn’t used', async () => {
  let now = 0;
  const [s, early] = [server(), new Early(() => now)];
  void early.get('a', s.ask);
  now = 119_000;
  assert.equal(early.has('a'), true);
  now = 121_000;
  assert.equal(early.has('a'), false);
  assert.equal(await early.take('a', s.ask), 'answer 2');
});

test('it keeps the last dozen', () => {
  const [s, early] = [server(), new Early()];
  for (let i = 0; i < 20; i++) void early.get(String(i), s.ask);
  assert.equal(early.has('7'), false);
  assert.equal(early.has('8'), true);
  assert.equal(early.has('19'), true);
});

test('after a change nothing that was asked before counts', async () => {
  const [s, early] = [server(), new Early()];
  void early.get('a', s.ask);
  early.clear();
  assert.equal(early.has('a'), false);
  assert.equal(await early.take('a', s.ask), 'answer 2');
});
