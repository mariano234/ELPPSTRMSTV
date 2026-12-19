import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSheetCsv, parseSheetHtml, unwrapSheetUrl } from '../shared/library.js';
import { translateGenres } from '../shared/genres.js';
import { onRequest as libraryHandler } from '../functions/api/library.js';
import { onRequest as tmdbHandler } from '../functions/api/tmdb.js';

test('translateGenres translates TMDB movie and TV genres by ID and name across languages', () => {
  assert.deepEqual(
    translateGenres(['Sci-Fi & Fantasy', 'Action & Adventure', 'War & Politics', 'Kids'], 'es'),
    ['Ciencia ficción y Fantasía', 'Acción y Aventura', 'Guerra y Política', 'Infantil']
  );
  assert.deepEqual(
    translateGenres([{ id: 10765, name: 'Sci-Fi & Fantasy' }, { id: 10759, name: 'Action & Adventure' }], 'ca'),
    ['Ciència ficció i Fantasia', 'Acció i Aventura']
  );
  assert.deepEqual(
    translateGenres(['Sci-Fi & Fantasy', 'Action & Adventure'], 'gl'),
    ['Ciencia ficción e Fantasía', 'Acción e Aventura']
  );
  assert.deepEqual(
    translateGenres(['Sci-Fi & Fantasy', 'Kids'], 'eu'),
    ['Zientzia fikzioa eta Fantasia', 'Haurrentzako']
  );
});

test('unwrapSheetUrl unwraps Google redirects, rejects Dropbox and unsafe schemes', () => {
  assert.equal(
    unwrapSheetUrl('https://www.google.com/url?q=https://discord.com/channels/1/2/3&amp;sa=D&amp;ust=999'),
    'https://discord.com/channels/1/2/3'
  );
  assert.equal(
    unwrapSheetUrl('https://www.dropbox.com/scl/fo/abc/def?dl=0'),
    null
  );
  assert.equal(
    unwrapSheetUrl('https://www.google.com/url?q=https://www.dropbox.com/scl/fi/xyz'),
    null
  );
  assert.equal(unwrapSheetUrl('javascript:alert(1)'), null);
  assert.equal(unwrapSheetUrl('https://a.com | https://b.com'), null);
});

test('parseSheetHtml extracts Discord links, skips NOT SYNC rows and footer notes, and deduplicates IDs', () => {
  const html = `
    <table>
      <tr><td></td><td>Título</td><td>Año</td><td>Género</td><td>Calidad</td><td>Idioma</td><td>Enlace</td><td></td><td>LNKF</td></tr>
      <tr>
        <td></td><td>Breaking Bad</td><td>2008</td><td>Series</td><td>1080p.BDRip</td><td>ES-EN</td>
        <td><a href="https://www.google.com/url?q=https://discord.com/channels/1/2/100&amp;sa=D">Link</a></td>
        <td></td><td></td>
      </tr>
      <tr>
        <td>NOT SYNC</td><td>Toy Boy</td><td>2019</td><td>Series</td><td>720p</td><td>ES</td>
        <td><a href="https://www.google.com/url?q=https://discord.com/channels/1/2/200&amp;sa=D">Link</a></td>
        <td></td><td></td>
      </tr>
      <tr>
        <td></td><td>Andor</td><td>2022</td><td>Series</td><td>2160p</td><td>ES-EN</td>
        <td>Link</td><td></td><td>https://www.dropbox.com/scl/fo/private</td>
      </tr>
      <tr>
        <td></td><td>Breaking Bad</td><td>2008</td><td>Series</td><td>2160p</td><td>ES-EN</td>
        <td>Link</td><td></td><td>https://discord.com/channels/1/2/300</td>
      </tr>
      <tr>
        <td>*Nota al pie sin título</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td>
      </tr>
    </table>
  `;

  const items = parseSheetHtml(html, 'tv');
  assert.equal(items.length, 3);
  assert.deepEqual(items[0], {
    id: 'tv-breaking-bad-2008',
    mediaType: 'tv',
    title: 'Breaking Bad',
    year: '2008',
    quality: '1080p.BDRip',
    language: 'ES-EN',
    link: 'https://discord.com/channels/1/2/100',
  });
  assert.equal(items[1].title, 'Andor');
  assert.equal(items[1].link, '#');
  assert.equal(items[2].id, 'tv-breaking-bad-2008-2');
  assert.equal(items[2].link, 'https://discord.com/channels/1/2/300');
});

test('parseSheetCsv skips NOT SYNC rows and never leaks Dropbox links', () => {
  const csv = [
    '"","Título","Año","Género","Calidad","Idioma","Enlace","","LNKF","",""',
    '"","Dark","2017","Series","1080p","ES-DE","Link","","https://discord.com/channels/1/2/9","","https://www.dropbox.com/private"',
    '"NOT SYNC","Las Noches de Tefia","2023","Series","1080p","ES","Link","","https://discord.com/channels/1/2/8","",""',
    '"","Severance","2022","Series","2160p","ES-EN","Link","","","https://www.dropbox.com/private2",""',
  ].join('\r\n');

  const items = parseSheetCsv(csv, 'tv');
  assert.equal(items.length, 2);
  assert.equal(items[0].link, 'https://discord.com/channels/1/2/9');
  assert.equal(items[1].link, '#');
});

test('library endpoint supports all/series/movies, CSV fallback and never caches errors', async t => {
  const putCalls = [];
  const originalCaches = globalThis.caches;
  globalThis.caches = {
    default: {
      match: async () => undefined,
      put: async (...args) => { putCalls.push(args); },
    },
  };
  t.after(() => { globalThis.caches = originalCaches; });

  let failHtml = false;
  let failAll = false;
  t.mock.method(globalThis, 'fetch', async input => {
    const url = new URL(input);
    if (failAll) return new Response('down', { status: 503 });
    if (url.pathname.includes('/htmlview/')) {
      if (failHtml) return new Response('error', { status: 502 });
      const isTv = url.searchParams.get('gid') === '412654657';
      const title = isTv ? 'Serie Demo' : 'Película Demo';
      const link = isTv ? 'https://discord.com/channels/1/2/22' : 'https://discord.com/channels/1/2/11';
      return new Response(`<table><tr><td></td><td>Título</td><td>Año</td><td>Género</td><td>Calidad</td><td>Idioma</td><td>Enlace</td></tr><tr><td></td><td>${title}</td><td>2025</td><td>Drama</td><td>1080p</td><td>ES</td><td><a href="https://www.google.com/url?q=${encodeURIComponent(link)}">Link</a></td></tr></table>`);
    }
    const isTv = url.searchParams.get('gid') === '412654657';
    return new Response(`"","Título","Año","Género","Calidad","Idioma","Enlace","","LNKF"\r\n"","${isTv ? 'Serie CSV' : 'Peli CSV'}","2024","Drama","1080p","ES","Link","",""`);
  });

  const call = (path) => libraryHandler({ request: new Request(`https://ppstreams.test${path}`), waitUntil() {} });
  const allRes = await call('/api/library?type=all');
  assert.equal(allRes.status, 200);
  const all = await allRes.json();
  assert.deepEqual(all.map(i => [i.mediaType, i.title]), [['movie', 'Película Demo'], ['tv', 'Serie Demo']]);
  assert.equal(putCalls.length, 1);

  failHtml = true;
  const fallbackRes = await call('/api/library?type=series');
  assert.equal(fallbackRes.status, 200);
  const fallback = await fallbackRes.json();
  assert.equal(fallback[0].title, 'Serie CSV');
  assert.equal(putCalls.length, 2);

  failAll = true;
  const errRes = await call('/api/library?type=movies');
  assert.equal(errRes.status, 500);
  assert.equal(putCalls.length, 2);
});

test('tmdb endpoint searches /search/tv for series, cleans titles and returns seasons', async t => {
  const originalCaches = globalThis.caches;
  globalThis.caches = undefined;
  t.after(() => { globalThis.caches = originalCaches; });

  const requested = [];
  t.mock.method(globalThis, 'fetch', async input => {
    const url = new URL(input);
    requested.push(url);
    if (url.pathname === '/3/search/tv') {
      const q = url.searchParams.get('query');
      if (q === 'The Flash' || q === 'Hawkeye') return Response.json({ results: [{ id: 42 }] });
      return Response.json({ results: [] });
    }
    if (url.pathname === '/3/tv/42') {
      return Response.json({
        name: 'Serie Ejemplo',
        first_air_date: '2014-10-07',
        overview: 'Resumen de serie.',
        poster_path: '/poster.jpg',
        backdrop_path: '/back.jpg',
        vote_average: 7.8,
        genres: [{ id: 10765, name: 'Sci-Fi & Fantasy' }, { id: 10759, name: 'Action & Adventure' }],
        number_of_seasons: 3,
        number_of_episodes: 30,
      });
    }
    assert.fail(`unexpected TMDB path: ${url.pathname}`);
  });

  const res = await tmdbHandler({
    request: new Request('https://ppstreams.test/api/tmdb?title=The%20Flash%20(Temporada%201)&year=2014&lang=es&type=tv'),
    env: { TMDB_API_KEY: 'test-key' },
    waitUntil() {},
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.tmdbTitle, 'Serie Ejemplo');
  assert.equal(data.year, '2014');
  assert.equal(data.seasons, 3);
  assert.equal(data.episodes, 30);
  assert.deepEqual(data.genres, ['Ciencia ficción y Fantasía', 'Acción y Aventura']);
  assert.ok(requested.some(u => u.pathname === '/3/search/tv' && u.searchParams.get('query') === 'The Flash'));

  const res2 = await tmdbHandler({
    request: new Request('https://ppstreams.test/api/tmdb?title=Hawkeye%20(Ojo%20de%20Halc%C3%B3n)&year=2021&lang=es&type=tv'),
    env: { TMDB_API_KEY: 'test-key' },
    waitUntil() {},
  });
  assert.equal(res2.status, 200);
  assert.ok(requested.some(u => u.pathname === '/3/search/tv' && u.searchParams.get('query') === 'Hawkeye'));
});
