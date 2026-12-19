import { parseCSV } from './csv.js';

export const SHEET_ID = '104RB6GK9_m_nzIakTU3MJLaDJPwt9fYmfHF3ikyixFE';
export const SHEETS = {
  movie: { gid: '1055007294' },
  tv: { gid: '412654657' },
};

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

export function decodeHtmlEntities(text) {
  if (typeof text !== 'string') return '';
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    const lower = entity.toLowerCase();
    if (lower in NAMED_ENTITIES) return NAMED_ENTITIES[lower];
    if (lower.startsWith('#x')) {
      const code = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (lower.startsWith('#')) {
      const code = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return match;
  });
}

function stripTags(html) {
  return decodeHtmlEntities(String(html || '').replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
}

function normalizeHeader(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function slugify(value) {
  return normalizeHeader(value)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'item';
}

function isDropboxHost(hostname) {
  const host = hostname.toLowerCase();
  return host === 'dropbox.com' || host.endsWith('.dropbox.com');
}

function isDiscordHost(hostname) {
  const host = hostname.toLowerCase();
  return host === 'discord.com' || host === 'discordapp.com';
}

export function unwrapSheetUrl(rawHref) {
  const decoded = decodeHtmlEntities(String(rawHref || '')).trim();
  if (!decoded || /[\s|]/.test(decoded)) return null;
  let url;
  try {
    url = new URL(decoded);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if ((host === 'www.google.com' || host === 'google.com') && url.pathname === '/url') {
    const target = url.searchParams.get('q');
    if (!target) return null;
    try {
      url = new URL(target.trim());
    } catch {
      return null;
    }
  }
  if (!['https:', 'http:'].includes(url.protocol)) return null;
  if (isDropboxHost(url.hostname)) return null;
  return url.href;
}

function extractLinkFromAnchor(cellHtml) {
  const match = String(cellHtml || '').match(/<a\b[^>]*\bhref="([^"]+)"/i);
  if (!match) return null;
  return unwrapSheetUrl(match[1]);
}

function makeUniqueIdFactory(mediaType) {
  const seen = new Map();
  return (title, year) => {
    const base = `${mediaType}-${slugify(title)}-${slugify(year || '')}`;
    const count = (seen.get(base) || 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base}-${count}`;
  };
}

function resolveHeaders(headers) {
  const normalized = headers.map(normalizeHeader);
  const findIdx = keys => normalized.findIndex(h => keys.some(k => h.includes(k)));
  const idxTitle = findIdx(['titulo', 'title']);
  if (idxTitle === -1) return null;
  return {
    idxTitle,
    idxYear: findIdx(['ano', 'year']),
    idxGenre: findIdx(['genero', 'genre']),
    idxQual: findIdx(['calidad', 'quality']),
    idxLang: findIdx(['idioma', 'lenguaje', 'language']),
    idxEnlace: findIdx(['enlace', 'link']),
    idxLnkf: findIdx(['lnkf']),
  };
}

function isNotSyncRow(cells, idxTitle) {
  for (let i = 0; i < idxTitle; i++) {
    if (/\bnot\s*sync\b/i.test(cells[i] || '')) return true;
  }
  return false;
}

export function parseSheetHtml(html, mediaType = 'movie') {
  const rows = [];
  const trMatches = String(html || '').matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi);
  for (const trMatch of trMatches) {
    const tdMatches = [...trMatch[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)];
    if (!tdMatches.length) continue;
    rows.push(tdMatches.map(match => match[1]));
  }
  if (!rows.length) return [];

  let headerRowIdx = -1;
  let cols = null;
  for (let i = 0; i < rows.length; i++) {
    const textCells = rows[i].map(stripTags);
    const resolved = resolveHeaders(textCells);
    if (resolved) {
      headerRowIdx = i;
      cols = resolved;
      break;
    }
  }
  if (headerRowIdx === -1 || !cols) return [];

  const nextId = makeUniqueIdFactory(mediaType);
  const items = [];
  for (let i = headerRowIdx + 1; i < rows.length; i++) {
    const rawCells = rows[i];
    const textCells = rawCells.map(stripTags);
    if (isNotSyncRow(textCells, cols.idxTitle)) continue;
    const title = textCells[cols.idxTitle] || '';
    if (!title) continue;

    let link = '#';
    if (cols.idxEnlace !== -1 && rawCells[cols.idxEnlace]) {
      const anchorUrl = extractLinkFromAnchor(rawCells[cols.idxEnlace]);
      if (anchorUrl) link = anchorUrl;
    }
    if (link === '#' && cols.idxLnkf !== -1 && textCells[cols.idxLnkf]) {
      const candidate = unwrapSheetUrl(textCells[cols.idxLnkf]);
      if (candidate && isDiscordHost(new URL(candidate).hostname)) {
        link = candidate;
      }
    }

    const year = cols.idxYear !== -1 && textCells[cols.idxYear] ? textCells[cols.idxYear] : '?';
    items.push({
      id: nextId(title, year),
      mediaType,
      title,
      year,
      quality: cols.idxQual !== -1 ? (textCells[cols.idxQual] || '') : '',
      language: cols.idxLang !== -1 && textCells[cols.idxLang] ? textCells[cols.idxLang] : 'N/A',
      link,
    });
  }
  return items;
}

export function parseSheetCsv(csvText, mediaType = 'movie') {
  const parsed = parseCSV(String(csvText || ''));
  if (!parsed.length) return [];

  let headerRowIdx = -1;
  let cols = null;
  for (let i = 0; i < parsed.length; i++) {
    const resolved = resolveHeaders(parsed[i]);
    if (resolved) {
      headerRowIdx = i;
      cols = resolved;
      break;
    }
  }
  if (headerRowIdx === -1 || !cols) return [];

  const nextId = makeUniqueIdFactory(mediaType);
  const items = [];
  for (let i = headerRowIdx + 1; i < parsed.length; i++) {
    const row = parsed[i];
    if (isNotSyncRow(row, cols.idxTitle)) continue;
    const title = String(row[cols.idxTitle] || '').trim();
    if (!title) continue;

    let link = '#';
    if (cols.idxLnkf !== -1 && row[cols.idxLnkf]) {
      const candidate = unwrapSheetUrl(row[cols.idxLnkf]);
      if (candidate) link = candidate;
    }

    const year = cols.idxYear !== -1 && row[cols.idxYear] ? String(row[cols.idxYear]).trim() : '?';
    items.push({
      id: nextId(title, year),
      mediaType,
      title,
      year,
      quality: cols.idxQual !== -1 && row[cols.idxQual] ? String(row[cols.idxQual]).trim() : '',
      language: cols.idxLang !== -1 && row[cols.idxLang] ? String(row[cols.idxLang]).trim() : 'N/A',
      link,
    });
  }
  return items;
}
