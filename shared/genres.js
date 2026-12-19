const GENRE_ENTRIES = [
  { id: 28, labels: { es: 'Acción', ca: 'Acció', gl: 'Acción', eu: 'Ekintza' }, aliases: ['Action'] },
  { id: 12, labels: { es: 'Aventura', ca: 'Aventura', gl: 'Aventura', eu: 'Abentura' }, aliases: ['Adventure'] },
  { id: 10759, labels: { es: 'Acción y Aventura', ca: 'Acció i Aventura', gl: 'Acción e Aventura', eu: 'Ekintza eta Abentura' }, aliases: ['Action & Adventure', 'Action and Adventure'] },
  { id: 16, labels: { es: 'Animación', ca: 'Animació', gl: 'Animación', eu: 'Animazioa' }, aliases: ['Animation'] },
  { id: 35, labels: { es: 'Comedia', ca: 'Comèdia', gl: 'Comedia', eu: 'Komedia' }, aliases: ['Comedy'] },
  { id: 80, labels: { es: 'Crimen', ca: 'Crim', gl: 'Crime', eu: 'Krimena' }, aliases: ['Crime'] },
  { id: 99, labels: { es: 'Documental', ca: 'Documental', gl: 'Documental', eu: 'Dokumentala' }, aliases: ['Documentary'] },
  { id: 18, labels: { es: 'Drama', ca: 'Drama', gl: 'Drama', eu: 'Drama' }, aliases: ['Drama'] },
  { id: 10751, labels: { es: 'Familia', ca: 'Família', gl: 'Familia', eu: 'Familia' }, aliases: ['Family'] },
  { id: 14, labels: { es: 'Fantasía', ca: 'Fantasia', gl: 'Fantasía', eu: 'Fantasia' }, aliases: ['Fantasy'] },
  { id: 36, labels: { es: 'Historia', ca: 'Història', gl: 'Historia', eu: 'Historia' }, aliases: ['History'] },
  { id: 27, labels: { es: 'Terror', ca: 'Terror', gl: 'Terror', eu: 'Beldurra' }, aliases: ['Horror'] },
  { id: 10762, labels: { es: 'Infantil', ca: 'Infantil', gl: 'Infantil', eu: 'Haurrentzako' }, aliases: ['Kids'] },
  { id: 10402, labels: { es: 'Música', ca: 'Música', gl: 'Música', eu: 'Musika' }, aliases: ['Music'] },
  { id: 9648, labels: { es: 'Misterio', ca: 'Misteri', gl: 'Misterio', eu: 'Misterioa' }, aliases: ['Mystery'] },
  { id: 10763, labels: { es: 'Noticias', ca: 'Notícies', gl: 'Noticias', eu: 'Albisteak' }, aliases: ['News'] },
  { id: 10764, labels: { es: 'Reality', ca: 'Reality', gl: 'Reality', eu: 'Reality' }, aliases: ['Reality'] },
  { id: 10749, labels: { es: 'Romance', ca: 'Romanç', gl: 'Romance', eu: 'Erromantzea' }, aliases: ['Romance'] },
  { id: 878, labels: { es: 'Ciencia ficción', ca: 'Ciència ficció', gl: 'Ciencia ficción', eu: 'Zientzia fikzioa' }, aliases: ['Science Fiction'] },
  { id: 10765, labels: { es: 'Ciencia ficción y Fantasía', ca: 'Ciència ficció i Fantasia', gl: 'Ciencia ficción e Fantasía', eu: 'Zientzia fikzioa eta Fantasia' }, aliases: ['Sci-Fi & Fantasy', 'Sci-Fi and Fantasy'] },
  { id: 10766, labels: { es: 'Telenovela', ca: 'Telenovel·la', gl: 'Telenovela', eu: 'Telenobela' }, aliases: ['Soap'] },
  { id: 10767, labels: { es: 'Entrevistas', ca: 'Entrevistes', gl: 'Entrevistas', eu: 'Elkarrizketak' }, aliases: ['Talk'] },
  { id: 53, labels: { es: 'Suspense', ca: 'Suspens', gl: 'Suspense', eu: 'Suspensea' }, aliases: ['Thriller'] },
  { id: 10770, labels: { es: 'Película de TV', ca: 'Pel·lícula de TV', gl: 'Película de TV', eu: 'Telebistako filma' }, aliases: ['TV Movie'] },
  { id: 10752, labels: { es: 'Bélica', ca: 'Bèl·lica', gl: 'Bélica', eu: 'Gerra' }, aliases: ['War'] },
  { id: 10768, labels: { es: 'Guerra y Política', ca: 'Guerra i Política', gl: 'Guerra e Política', eu: 'Gerra eta Politika' }, aliases: ['War & Politics', 'War and Politics'] },
  { id: 37, labels: { es: 'Western', ca: 'Western', gl: 'Western', eu: 'Western' }, aliases: ['Western'] },
];

function normalizeKey(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function normalizeLang(lang) {
  const code = String(lang || 'es').toLowerCase().split('-')[0];
  return ['es', 'ca', 'gl', 'eu'].includes(code) ? code : 'es';
}

export const GENRE_MAP_BY_ID = Object.fromEntries(
  GENRE_ENTRIES.map(entry => [entry.id, entry.labels])
);

export const GENRE_MAP_BY_NAME = {};
for (const entry of GENRE_ENTRIES) {
  const allNames = [...entry.aliases, ...Object.values(entry.labels)];
  for (const name of allNames) {
    GENRE_MAP_BY_NAME[normalizeKey(name)] = entry.labels;
  }
}

export function translateGenre(genre, lang = 'es') {
  const targetLang = normalizeLang(lang);
  if (genre && typeof genre === 'object') {
    const byId = GENRE_MAP_BY_ID[genre.id];
    if (byId) return byId[targetLang] || byId.es;
    const rawName = typeof genre.name === 'string' ? genre.name.trim() : '';
    if (!rawName) return '';
    const byName = GENRE_MAP_BY_NAME[normalizeKey(rawName)];
    return byName ? (byName[targetLang] || byName.es) : rawName;
  }
  const raw = typeof genre === 'string' ? genre.trim() : '';
  if (!raw) return '';
  const byName = GENRE_MAP_BY_NAME[normalizeKey(raw)];
  return byName ? (byName[targetLang] || byName.es) : raw;
}

export function translateGenres(genres, lang = 'es') {
  if (!Array.isArray(genres)) return [];
  const seen = new Set();
  const translated = [];
  for (const entry of genres) {
    const label = translateGenre(entry, lang);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    translated.push(label);
  }
  return translated;
}
