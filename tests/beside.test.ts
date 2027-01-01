import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rowChanged, stillThere } from '../src/beside';

test('what has left its row leads to the one beside it, as often as it takes', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((name) => ({ name, isConnected: true }) as unknown as HTMLElement & { isConnected: boolean });
  assert.equal(stillThere(b), b);
  // It fades for a moment, so it's still in the page.
  rowChanged([a, b, c, d], [a, c, d]);
  assert.equal(stillThere(b), c, 'the next one');
  rowChanged([a, c, d], [a]);
  assert.equal(stillThere(b), a, 'the one before, when there’s none after it');
  rowChanged([a], []);
  assert.equal(stillThere(b), undefined);
  assert.equal(stillThere(null), undefined);
  // Gone with its whole page.
  const e = { isConnected: false } as HTMLElement;
  assert.equal(stillThere(e), undefined);
});
