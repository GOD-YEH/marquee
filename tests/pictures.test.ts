// The pictures that are here already (src/pictures.ts): a small one stands in for the same one on its way larger.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arrived, pictureOf, standIn, wasHere } from '../src/pictures';

const at = (id: string, wide: number, tag = 'a1') => `http://server/Items/${id}/Images/Primary?fillWidth=${wide}&quality=90&tag=${tag}`;

test('a picture is known by where it is and its version, whatever its size', () => {
  assert.equal(pictureOf(at('1', 200)), pictureOf(at('1', 900)));
  assert.notEqual(pictureOf(at('1', 200)), pictureOf(at('2', 200)));
  assert.notEqual(pictureOf(at('1', 200)), pictureOf(at('1', 200, 'b2')));
  assert.equal(pictureOf('marquee-media://art/1'), 'marquee-media://art/1');
});

test('a small one stands in for the large one, and never for itself', () => {
  assert.equal(standIn(at('3', 900)), undefined);
  arrived(at('3', 200), 200);
  assert.equal(standIn(at('3', 900)), at('3', 200));
  assert.equal(standIn(at('3', 200)), undefined);
  assert.ok(wasHere(at('3', 200)));
  assert.ok(!wasHere(at('3', 900)));
});

test('the largest one that has come is the one that is kept', () => {
  arrived(at('4', 900), 900);
  arrived(at('4', 200), 200);
  assert.equal(standIn(at('4', 400)), at('4', 900));
  assert.equal(standIn(at('4', 200)), at('4', 900));
});

test('a new version of a picture has nothing standing in for it', () => {
  arrived(at('5', 200, 'old'), 200);
  assert.equal(standIn(at('5', 900, 'new')), undefined);
});
