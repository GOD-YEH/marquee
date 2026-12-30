import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Route } from '../src/ctx';
import { pathToRoute, routeToPath } from '../src/web/routes';

const back = (path: string) => {
  const u = new URL(path, 'http://x');
  return pathToRoute({ pathname: u.pathname, search: u.search });
};

test('every screen has an address of its own', () => {
  const screens: Route[] = [
    { name: 'home' },
    { name: 'library', id: 'l 1/2', title: '' },
    { name: 'library', id: 'l 1/2', title: '', recent: true },
    { name: 'detail', id: 'm-1', seasonId: undefined },
    { name: 'detail', id: 'show', seasonId: 's&2' },
    { name: 'person', id: 'café', title: '' },
    { name: 'search' },
    { name: 'favorites' },
    { name: 'libraries' },
    { name: 'settings' },
    { name: 'settings', page: 'skipping' },
    { name: 'settings', page: 'keys' },
  ];
  for (const r of screens) assert.deepEqual(back(routeToPath(r)), r);
  assert.equal(new Set(screens.map(routeToPath)).size, screens.length);
});

test('a mistyped address still opens something', () => {
  assert.deepEqual(back('/nowhere/1'), { name: 'home' });
  assert.deepEqual(back('/item'), { name: 'home' });
  assert.deepEqual(back('/settings/nowhere'), { name: 'settings' });
  assert.deepEqual(pathToRoute({ pathname: '/library/50%', search: '' }), { name: 'library', id: '50%', title: '' });
});
