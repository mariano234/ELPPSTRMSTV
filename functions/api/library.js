import { parseSheetCsv, parseSheetHtml, SHEET_ID, SHEETS } from '../../shared/library.js';

async function loadTab(mediaType) {
  const sheet = SHEETS[mediaType];
  if (!sheet) throw new Error('Tipo de biblioteca inválido.');

  const htmlUrl = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/htmlview/sheet?headers=true&gid=${sheet.gid}`;
  try {
    const res = await fetch(htmlUrl, { signal: AbortSignal.timeout(10000) });
    if (res.ok) {
      const items = parseSheetHtml(await res.text(), mediaType);
      if (items.length > 0) return items;
    }
  } catch { /* Fall back to CSV export when htmlview is unavailable. */ }

  const csvUrl = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&gid=${sheet.gid}`;
  const res = await fetch(csvUrl, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error('Fallo en la conexión con el origen de datos.');
  const items = parseSheetCsv(await res.text(), mediaType);
  if (!items.length) throw new Error('La biblioteca no contiene datos.');
  return items;
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  const typeParam = (url.searchParams.get('type') || 'movies').toLowerCase();
  const forceRefresh = url.searchParams.get('refresh') === 'true';

  if (!['movies', 'series', 'all'].includes(typeParam)) {
    return new Response(JSON.stringify({ error: "Parámetro 'type' inválido." }), {
      status: 400,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      },
    });
  }

  const cache = globalThis.caches?.default;
  const cacheUrl = new URL(context.request.url);
  cacheUrl.searchParams.delete('refresh');
  const cacheKey = new Request(cacheUrl.toString());

  if (cache && !forceRefresh) {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
  }

  try {
    let items;
    if (typeParam === 'all') {
      const [movies, series] = await Promise.all([loadTab('movie'), loadTab('tv')]);
      items = [...movies, ...series];
    } else if (typeParam === 'series') {
      items = await loadTab('tv');
    } else {
      items = await loadTab('movie');
    }

    const jsonResponse = new Response(JSON.stringify(items), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=1800, s-maxage=1800',
      },
    });

    if (cache) context.waitUntil(cache.put(cacheKey, jsonResponse.clone()));
    return jsonResponse;
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      },
    });
  }
}
