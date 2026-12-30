// The same rules as Android's (core, LinksTest.kt).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linksOf, serverPage } from '../src/links';

const names = (...of: [string | undefined, string][]) => linksOf({ ExternalUrls: of.map(([Name, Url]) => ({ Name, Url })) }).map((l) => l.name);

test('TMDB and IMDb come first, by the names people know', () => {
  assert.deepEqual(
    names(['Trakt', 'https://trakt.tv/movies/1'], ['IMDb', 'https://www.imdb.com/title/tt1'], ['TheMovieDb', 'https://www.themoviedb.org/movie/1'], ['TheTVDB', 'https://thetvdb.com/1']),
    ['TMDB', 'IMDb', 'Trakt', 'TheTVDB'],
  );
});

test('one of each, and the first of them', () => {
  const two = { ExternalUrls: [{ Name: 'TMDB', Url: 'https://www.themoviedb.org/tv/5' }, { Name: 'TMDB', Url: 'https://www.themoviedb.org/tv/5/episode_group/a' }] };
  assert.deepEqual(linksOf(two), [{ name: 'TMDB', url: 'https://www.themoviedb.org/tv/5' }]);
});

test('only pages on the web', () => {
  assert.deepEqual(names(['A', 'javascript:alert(1)'], ['B', 'file:///etc/hosts'], ['C', 'not an address'], ['D', ''], [undefined, 'https://example.org/'], ['E', 'http://example.org/']), ['E']);
  assert.deepEqual(names(['Fake', 'https://notimdb.com/title/tt1']), ['Fake']);
  assert.deepEqual(linksOf({}), []);
});

test('its page on the server’s website', () => {
  assert.equal(serverPage('http://nas:8096', { Id: 'ab1', ServerId: 's9' }), 'http://nas:8096/web/#/details?id=ab1&serverId=s9');
  assert.equal(serverPage('https://home.example/jellyfin/', { Id: 'ab1' }), 'https://home.example/jellyfin/web/#/details?id=ab1');
});
