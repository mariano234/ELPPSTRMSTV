import React, { useState, useEffect, useEffectEvent, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Film, Tv, Info, Grid, List as ListIcon, Filter, Monitor, ArrowDownWideNarrow, X, AlertTriangle, Layers, Star, Download, ChevronLeft, ChevronRight } from 'lucide-react';
import { UI_TRANSLATIONS, CACHE_VERSION, CACHE_TTL } from '../config';
import { translateGenres } from '../../shared/genres.js';
import { fetchLibrary, formatVideoQuality, translateLangs, fetchTMDB, shuffleArray } from '../utils';
import MovieRow from '../components/MovieRow';
import LazyImage from '../components/LazyImage';

// Generador de firmas para la Sincronización Inteligente del catálogo
const getHash = (str) => {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return hash;
};

// Caché en memoria por idioma para cambiar entre Inicio / Pelis / Series al instante
const memoryCache = new Map();

function buildSagas(enriched) {
  const sagaMap = new Map();
  enriched.forEach(item => {
    if (item.mediaType !== 'movie' || !item.collection) return;
    if (!sagaMap.has(item.collection.id)) {
      sagaMap.set(item.collection.id, {
        isSaga: true,
        mediaType: 'movie',
        id: `saga-${item.collection.id}`,
        title: item.collection.name,
        displayTitle: item.collection.name,
        image: item.collection.poster || item.image,
        backdrop: item.collection.backdrop || item.backdrop,
        movies: [],
        genres: item.genres,
      });
    }
    sagaMap.get(item.collection.id).movies.push(item);
  });
  const sagasArray = Array.from(sagaMap.values());
  sagasArray.forEach(saga => saga.movies.sort((a, b) => parseInt(a.year || 0, 10) - parseInt(b.year || 0, 10)));
  return sagasArray;
}

const emptyUiState = (category) => ({
  category,
  selectedCategory: null,
  sortBy: 'default',
  filterType: 'all',
  filterGenres: [],
  filterQualities: [],
});

export default function Catalog({ appLang, category = 'inicio' }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const t = UI_TRANSLATIONS[appLang] || UI_TRANSLATIONS['es'];

  const searchQuery = searchParams.get('q') || '';
  const paramV = searchParams.get('v');
  const isRefresh = searchParams.get('refresh') === 'true';

  const [catalog, setCatalog] = useState(() => {
    const mem = memoryCache.get(appLang);
    return mem ? { items: mem.items, sagas: mem.sagas, loading: false, error: null }
      : { items: [], sagas: [], loading: true, error: null };
  });
  const [heroSeed] = useState(() => Math.random());
  const [uiState, setUiState] = useState(() => emptyUiState(category));
  const [viewMode, setViewMode] = useState('grid');
  const [pagination, setPagination] = useState({ key: '', count: 100 });
  const [reloadAttempt, setReloadAttempt] = useState(0);

  const activeUi = uiState.category === category ? uiState : emptyUiState(category);
  const { selectedCategory, sortBy, filterType, filterGenres, filterQualities } = activeUi;

  const updateUi = (patch) => {
    setUiState(prev => {
      const base = prev.category === category ? prev : emptyUiState(category);
      const next = typeof patch === 'function' ? patch(base) : patch;
      return { ...base, ...next, category };
    });
  };

  const { items, sagas, loading, error } = catalog;

  const selectedItem = useMemo(
    () => items.find(item => item.id === paramV) || sagas.find(saga => saga.id === paramV) || null,
    [paramV, items, sagas]
  );

  const displayKey = JSON.stringify([category, selectedCategory?.title, searchQuery, sortBy, filterType, filterGenres, filterQualities]);
  const visibleCount = pagination.key === displayKey ? pagination.count : 100;

  const finishRefresh = useEffectEvent(() => {
    setSearchParams(previous => {
      const next = new URLSearchParams(previous);
      next.delete('refresh');
      return next;
    }, { replace: true });
  });

  useEffect(() => {
    if (!paramV) return;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setSearchParams(previous => {
          const next = new URLSearchParams(previous);
          next.delete('v');
          return next;
        }, { replace: true });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paramV, setSearchParams]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    const loadContent = async () => {
      const mem = memoryCache.get(appLang);
      if (mem && !isRefresh && reloadAttempt === 0) {
        setCatalog({ items: mem.items, sagas: mem.sagas, loading: false, error: null });
        return;
      }

      let cachedData = null;
      setCatalog(prev => ({ ...prev, loading: !prev.items.length || isRefresh || reloadAttempt > 0, error: null }));
      try {
        const cacheKeyName = `plex_library_full_cache_${appLang}`;
        let cachedRaw = null;
        try { cachedRaw = localStorage.getItem(cacheKeyName); } catch { /* Cache storage is optional. */ }

        if (cachedRaw && !isRefresh) {
          try {
            const parsed = JSON.parse(cachedRaw);
            if (parsed.version === CACHE_VERSION) cachedData = parsed;
          } catch { /* Ignore an invalid cached catalogue. */ }
        }

        // 1. Descargamos la biblioteca unificada (películas + series) con enlaces de Discord
        const { raw, items: rawItems } = await fetchLibrary('all', isRefresh, controller.signal);
        if (!active) return;
        const currentHash = getHash(raw);

        // 2. SINCRONIZACIÓN INTELIGENTE: Si la biblioteca es idéntica y la caché sirve, cargamos al instante
        if (cachedData && cachedData.hash === currentHash && (Date.now() - cachedData.timestamp < CACHE_TTL) && !isRefresh) {
          if (cachedData.items && cachedData.items.length > 0) {
            const normalizedItems = cachedData.items.map(entry => ({
              ...entry,
              genres: entry.genres?.length ? translateGenres(entry.genres, appLang) : ['Otros'],
            }));
            const sagasCached = cachedData.sagas
              ? cachedData.sagas.map(saga => ({
                ...saga,
                genres: saga.genres?.length ? translateGenres(saga.genres, appLang) : ['Otros'],
              }))
              : buildSagas(normalizedItems);
            memoryCache.set(appLang, { hash: currentHash, items: normalizedItems, sagas: sagasCached });
            setCatalog({ items: normalizedItems, sagas: sagasCached, loading: false, error: null });
            return;
          }
        }

        // 3. Si hay cambios o forzamos refresh, enriquecemos con TMDB
        const chunkSize = 15;
        const enriched = [];
        const translatedNoDesc = t.sin_descripcion;

        for (let i = 0; i < rawItems.length; i += chunkSize) {
          const chunk = rawItems.slice(i, i + chunkSize);
          const chunkEnriched = await Promise.all(chunk.map(async (entry, idx) => {
            const mediaType = entry.mediaType === 'tv' ? 'tv' : 'movie';
            const title = entry.title;
            const year = entry.year || '?';
            const finalLink = typeof entry.link === 'string' && entry.link.startsWith('http') ? entry.link : '#';
            const tmdb = await fetchTMDB(title, year, appLang, isRefresh, 2, controller.signal, mediaType);

            return {
              id: entry.id || `${mediaType}-${i + idx}`,
              isSaga: false,
              mediaType,
              title,
              displayTitle: tmdb?.tmdbTitle || title,
              year: tmdb?.year || year,
              description: tmdb?.overview || translatedNoDesc,
              image: tmdb?.poster || '/poster-placeholder.svg',
              backdrop: tmdb?.backdrop || tmdb?.poster,
              videoQuality: formatVideoQuality(entry.quality || ''),
              language: entry.language ? translateLangs(entry.language, appLang) : 'N/A',
              link: finalLink,
              genres: tmdb?.genres?.length ? translateGenres(tmdb.genres, appLang) : ['Otros'],
              collection: mediaType === 'movie' ? (tmdb?.collection || null) : null,
              rating: tmdb?.rating || 'N/A',
              seasons: mediaType === 'tv' ? (tmdb?.seasons || null) : null,
              episodes: mediaType === 'tv' ? (tmdb?.episodes || null) : null,
            };
          }));
          if (!active) return;
          enriched.push(...chunkEnriched);
        }

        const sagasArray = buildSagas(enriched);
        memoryCache.set(appLang, { hash: currentHash, items: enriched, sagas: sagasArray });
        setCatalog({ items: enriched, sagas: sagasArray, loading: false, error: null });

        try {
          localStorage.setItem(cacheKeyName, JSON.stringify({
            version: CACHE_VERSION,
            timestamp: Date.now(),
            hash: currentHash,
            items: enriched,
            sagas: sagasArray,
          }));
        } catch { /* A full cache must not hide a loaded catalogue. */ }

        if (isRefresh) finishRefresh();
      } catch (err) {
        if (!active || controller.signal.aborted) return;
        if (cachedData?.items?.length) {
          const fallbackSagas = cachedData.sagas || buildSagas(cachedData.items);
          setCatalog({ items: cachedData.items, sagas: fallbackSagas, loading: false, error: err.message });
        } else {
          setCatalog(prev => ({ ...prev, loading: false, error: err.message }));
        }
      }
    };

    loadContent();
    return () => { active = false; controller.abort(); };
  }, [appLang, isRefresh, t.sin_descripcion, reloadAttempt]);

  const scopedItems = useMemo(() => {
    if (category === 'pelis') return items.filter(i => i.mediaType === 'movie');
    if (category === 'series') return items.filter(i => i.mediaType === 'tv');
    return items;
  }, [items, category]);

  const heroItem = useMemo(() => {
    if (!scopedItems.length) return null;
    const topItems = scopedItems.filter(m => parseFloat(m.rating || 0) > 7.0);
    const pool = topItems.length > 0 ? topItems : scopedItems;
    const index = Math.floor(heroSeed * pool.length) % pool.length;
    return pool[index];
  }, [scopedItems, heroSeed]);

  const openModal = (item) => {
    if (!item) return;
    setSearchParams(previous => {
      const next = new URLSearchParams(previous);
      next.set('v', item.id);
      return next;
    }, { replace: true });
  };

  const closeModal = () => {
    setSearchParams(previous => {
      const next = new URLSearchParams(previous);
      next.delete('v');
      return next;
    }, { replace: true });
  };

  const allCatalogLabel = category === 'series'
    ? t.ver_todas_series
    : category === 'pelis'
      ? t.ver_todas_pelis
      : t.ver_todo_catalogo;

  const openAllCatalog = () => {
    const icon = category === 'series'
      ? <Tv size={22} />
      : category === 'pelis'
        ? <Film size={22} />
        : <Grid size={22} />;
    updateUi({ selectedCategory: { title: allCatalogLabel, items: scopedItems, icon } });
  };

  const categoriesData = useMemo(() => {
    if (searchQuery || scopedItems.length === 0) return [];

    const cats = [];
    cats.push({ title: t.recomendados, items: shuffleArray(scopedItems, heroSeed + 0.11), icon: <Star size={22} /> });

    if (category === 'inicio') {
      const tvItems = scopedItems.filter(i => i.mediaType === 'tv');
      if (tvItems.length > 0) {
        cats.push({ title: t.series_destacadas, items: shuffleArray(tvItems, heroSeed + 0.23), icon: <Tv size={22} /> });
      }
    }

    const topRated = [...scopedItems]
      .filter(i => i.rating && i.rating !== 'N/A')
      .sort((a, b) => parseFloat(b.rating) - parseFloat(a.rating));
    if (topRated.length > 0) {
      cats.push({ title: t.mejor_valoradas, items: topRated, icon: null });
    }

    const currentYear = new Date().getFullYear();
    const recentReleases = [...scopedItems]
      .filter(i => parseInt(i.year, 10) >= currentYear - 1)
      .sort((a, b) => parseInt(b.year, 10) - parseInt(a.year, 10));
    if (recentReleases.length > 0) {
      cats.push({ title: t.ultimos, items: recentReleases, icon: category === 'series' ? <Tv size={22} /> : <Film size={22} /> });
    }

    if (category !== 'series' && sagas.length > 0) {
      cats.push({ title: t.sagas, items: shuffleArray(sagas, heroSeed + 0.37), icon: <Layers size={22} /> });
    }

    const allGenres = [...new Set(scopedItems.flatMap(i => i.genres))]
      .filter(g => g && g.toLowerCase() !== 'saga' && g.toLowerCase() !== 'sagas')
      .sort();

    const genreCats = [];
    allGenres.forEach((g, idx) => {
      const filtered = scopedItems.filter(i => i.genres?.includes(g));
      if (filtered.length > 2) {
        genreCats.push({ title: g, items: shuffleArray(filtered, heroSeed + (idx + 1) * 0.03), icon: null });
      }
    });

    return [...cats, ...shuffleArray(genreCats, heroSeed + 0.53)];
  }, [scopedItems, sagas, searchQuery, t, category, heroSeed]);

  const rawDisplayItems = useMemo(() => searchQuery
    ? scopedItems.filter(i =>
        i.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (i.displayTitle && i.displayTitle.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (i.description || '').toLowerCase().includes(searchQuery.toLowerCase())
      )
    : (selectedCategory ? selectedCategory.items : []), [searchQuery, scopedItems, selectedCategory]);

  const availableGenres = useMemo(
    () => Array.from(new Set(rawDisplayItems.flatMap(i => i.genres || []))).filter(g => g && g.toLowerCase() !== 'saga').sort(),
    [rawDisplayItems]
  );

  const availableQualities = useMemo(
    () => Array.from(new Set(rawDisplayItems.map(i => i.videoQuality).filter(Boolean))).sort(),
    [rawDisplayItems]
  );

  const processedDisplayItems = useMemo(() => {
    let result = [...rawDisplayItems];
    if (category === 'inicio' && filterType !== 'all') {
      result = result.filter(i => i.mediaType === filterType);
    }
    if (filterGenres.length > 0) {
      result = result.filter(i => i.genres?.some(g => filterGenres.includes(g)));
    }
    if (filterQualities.length > 0) {
      result = result.filter(i => filterQualities.includes(i.videoQuality));
    }

    if (sortBy === 'az') {
      result.sort((a, b) => (a.displayTitle || a.title).localeCompare(b.displayTitle || b.title));
    } else if (sortBy === 'za') {
      result.sort((a, b) => (b.displayTitle || b.title).localeCompare(a.displayTitle || a.title));
    } else if (sortBy === 'rating') {
      result.sort((a, b) => {
        const ra = a.rating && a.rating !== 'N/A' ? parseFloat(a.rating) : 0;
        const rb = b.rating && b.rating !== 'N/A' ? parseFloat(b.rating) : 0;
        return rb - ra;
      });
    } else if (sortBy === 'year') {
      result.sort((a, b) => {
        const ya = a.year && a.year !== '?' ? parseInt(a.year, 10) : 0;
        const yb = b.year && b.year !== '?' ? parseInt(b.year, 10) : 0;
        return yb - ya;
      });
    }

    return result;
  }, [rawDisplayItems, category, filterType, filterGenres, filterQualities, sortBy]);

  const sagaItems = useMemo(() => {
    if (!selectedItem || selectedItem.isSaga || !selectedItem.collection) return [];
    return items.filter(i => !i.isSaga && i.collection?.id === selectedItem.collection.id && i.id !== selectedItem.id);
  }, [selectedItem, items]);

  const similarItems = useMemo(() => {
    if (!selectedItem || selectedItem.isSaga) return [];
    const pool = items.filter(i =>
      !i.isSaga &&
      i.mediaType === selectedItem.mediaType &&
      i.id !== selectedItem.id &&
      i.genres?.some(g => selectedItem.genres?.includes(g))
    );
    return shuffleArray(pool, heroSeed + 0.71);
  }, [selectedItem, items, heroSeed]);

  const formatSeasons = (count) => `${count} ${count === 1 ? t.temporada : t.temporadas}`;

  const renderFiltersAndSorting = () => {
    const hasActiveFilters = filterGenres.length > 0 || filterQualities.length > 0 || (category === 'inicio' && filterType !== 'all');
    return (
      <div className="flex flex-col gap-3 md:gap-4 w-full lg:w-auto mt-4 md:mt-0">
        <div className="flex flex-wrap items-center gap-2 md:gap-3 w-full">
          {category === 'inicio' && (
            <div className="relative flex-1 min-w-[135px] lg:flex-none">
              <Tv className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={14} />
              <select
                value={filterType}
                onChange={e => updateUi({ filterType: e.target.value })}
                aria-label={t.filtro_tipo}
                className="appearance-none bg-neutral-900 border border-white/20 text-xs md:text-sm rounded-lg pl-8 pr-3 py-2 text-white outline-none focus:border-[#e5a00d] w-full truncate"
              >
                <option value="all">{t.todos_tipos}</option>
                <option value="movie">{t.pelis}</option>
                <option value="tv">{t.series}</option>
              </select>
            </div>
          )}
          <div className="relative flex-1 min-w-[130px] lg:flex-none">
            <Filter className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={14} />
            <select
              value="default"
              onChange={e => {
                if (e.target.value !== 'default' && !filterGenres.includes(e.target.value)) {
                  updateUi(prev => ({ filterGenres: [...prev.filterGenres, e.target.value] }));
                }
              }}
              className="appearance-none bg-neutral-900 border border-white/20 text-xs md:text-sm rounded-lg pl-8 pr-3 py-2 text-white outline-none focus:border-[#e5a00d] w-full truncate"
            >
              <option value="default" disabled>{t.filtro_genero}</option>
              {availableGenres.filter(g => !filterGenres.includes(g)).map(g => <option key={g} value={g}>{g}</option>)}
            </select>
          </div>
          {availableQualities.length > 1 && (
            <div className="relative flex-1 min-w-[125px] lg:flex-none">
              <Monitor className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={14} />
              <select
                value="default"
                onChange={e => {
                  if (e.target.value !== 'default' && !filterQualities.includes(e.target.value)) {
                    updateUi(prev => ({ filterQualities: [...prev.filterQualities, e.target.value] }));
                  }
                }}
                className="appearance-none bg-neutral-900 border border-white/20 text-xs md:text-sm rounded-lg pl-8 pr-3 py-2 text-white outline-none focus:border-[#e5a00d] w-full truncate"
              >
                <option value="default" disabled>{t.filtro_calidad}</option>
                {availableQualities.filter(q => !filterQualities.includes(q)).map(q => <option key={q} value={q}>{q}</option>)}
              </select>
            </div>
          )}
          <div className="relative flex-1 min-w-[150px] lg:flex-none">
            <ArrowDownWideNarrow className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={14} />
            <select
              value={sortBy}
              onChange={e => updateUi({ sortBy: e.target.value })}
              className="appearance-none bg-neutral-900 border border-white/20 text-xs md:text-sm rounded-lg pl-8 pr-3 py-2 text-white outline-none focus:border-[#e5a00d] w-full truncate"
            >
              <option value="default">{t.orden_defecto}</option>
              <option value="az">{t.orden_az}</option>
              <option value="za">{t.orden_za}</option>
              <option value="rating">{t.orden_rating}</option>
              <option value="year">{t.orden_year}</option>
            </select>
          </div>
        </div>
        {hasActiveFilters && (
          <div className="flex flex-wrap items-center gap-2 mt-1">
            {category === 'inicio' && filterType !== 'all' && (
              <button
                type="button"
                onClick={() => updateUi({ filterType: 'all' })}
                className="inline-flex items-center gap-1 rounded-full bg-[#e5a00d]/15 border border-[#e5a00d]/40 px-2.5 py-0.5 text-[11px] font-semibold text-[#e5a00d]"
              >
                {filterType === 'tv' ? t.series : t.pelis} <X size={12} />
              </button>
            )}
            {filterGenres.map(g => (
              <button
                key={`g-${g}`}
                type="button"
                onClick={() => updateUi(prev => ({ filterGenres: prev.filterGenres.filter(item => item !== g) }))}
                className="inline-flex items-center gap-1 rounded-full bg-white/10 border border-white/20 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:border-[#e5a00d]"
              >
                {g} <X size={12} />
              </button>
            ))}
            {filterQualities.map(q => (
              <button
                key={`q-${q}`}
                type="button"
                onClick={() => updateUi(prev => ({ filterQualities: prev.filterQualities.filter(item => item !== q) }))}
                className="inline-flex items-center gap-1 rounded-full bg-white/10 border border-white/20 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:border-[#e5a00d]"
              >
                {q} <X size={12} />
              </button>
            ))}
            <button
              type="button"
              onClick={() => updateUi({ filterType: 'all', filterGenres: [], filterQualities: [] })}
              className="text-[11px] text-[#e5a00d] underline transition-colors"
            >
              {t.limpiar}
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderGridOrList = (arrayToRender) => {
    if (arrayToRender.length === 0) return <div className="text-gray-500 font-medium py-10 text-center w-full">Sin resultados.</div>;

    if (viewMode === 'list') {
      return (
        <div className="flex flex-col gap-3 md:gap-4 w-full">
          {arrayToRender.map(item => (
            <div key={item.id} className="group cursor-pointer flex gap-4 md:gap-6 bg-neutral-900/30 hover:bg-neutral-800/60 border border-white/5 rounded-xl p-3 md:p-4 transition-all" onClick={() => openModal(item)}>
              <div className="w-20 md:w-28 shrink-0 aspect-[2/3] rounded-lg overflow-hidden shadow-lg group-hover:scale-105 transition-transform relative">
                <LazyImage src={item.image} alt={item.displayTitle || item.title} className="w-full h-full object-cover" />
                {!item.isSaga && item.mediaType === 'tv' && (
                  <span className="absolute top-1.5 left-1.5 rounded bg-black/75 border border-[#e5a00d]/50 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-[#e5a00d]">
                    {t.serie}
                  </span>
                )}
              </div>
              <div className="flex flex-col justify-center flex-1">
                <h4 className="font-bold text-sm md:text-xl text-white mb-1 md:mb-2 group-hover:text-[#e5a00d] transition-colors">{item.displayTitle || item.title}</h4>
                {!item.isSaga && (
                  <div className="flex flex-wrap items-center gap-2 md:gap-3 text-xs md:text-sm text-gray-400 mb-2 md:mb-3">
                    <span className="font-bold text-white">{item.year}</span>
                    <span className="text-[10px] md:text-xs uppercase font-bold text-[#e5a00d]">{item.mediaType === 'tv' ? t.serie : t.pelicula}</span>
                    {item.rating && item.rating !== 'N/A' && <span className="flex items-center gap-1 text-[#e5a00d]"><Star size={12} fill="currentColor" /> {item.rating}</span>}
                    {item.videoQuality && <span className="border border-gray-600 px-1.5 py-0.5 rounded text-[10px] md:text-xs">{item.videoQuality}</span>}
                    {item.mediaType === 'tv' && item.seasons > 0 && <span className="text-gray-300">{formatSeasons(item.seasons)}</span>}
                    <span className="hidden sm:inline">•</span>
                    <span className="hidden sm:inline">{item.genres?.join(', ')}</span>
                  </div>
                )}
                {item.isSaga && <div className="text-xs md:text-sm text-[#e5a00d] font-bold tracking-widest mb-2 uppercase">{t.coleccion_oficial}</div>}
                <p className="text-xs md:text-sm text-gray-500 line-clamp-2 md:line-clamp-3">{item.description}</p>
              </div>
            </div>
          ))}
        </div>
      );
    }

    return (
      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-8 gap-3 md:gap-6">
        {arrayToRender.map(item => (
          <div key={item.id} className="group cursor-pointer flex flex-col" onClick={() => openModal(item)}>
            <div className="aspect-[2/3] rounded-lg overflow-hidden border border-white/5 bg-neutral-900 group-hover:scale-105 transition-transform duration-300 shadow-xl relative">
              <LazyImage src={item.image} alt={item.displayTitle || item.title} className="w-full h-full object-cover" />
              {!item.isSaga && item.mediaType === 'tv' && (
                <span className="absolute top-2 left-2 rounded bg-black/75 border border-[#e5a00d]/50 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-[#e5a00d] backdrop-blur-sm">
                  {t.serie}
                </span>
              )}
            </div>
            <h4 className="mt-2 md:mt-3 font-bold text-[11px] md:text-sm line-clamp-2 pb-1 pr-1 group-hover:text-[#e5a00d] transition-colors">{item.displayTitle || item.title}</h4>
          </div>
        ))}
      </div>
    );
  };

  if (loading) {
    return (
      <div className="h-screen flex flex-col items-center justify-center gap-5">
        <div className="w-12 h-12 border-4 border-[#e5a00d] border-t-transparent rounded-full animate-spin"></div>
        <p className="text-gray-500 font-medium animate-pulse">{t.sinc_biblio}</p>
      </div>
    );
  }

  return (
    <div className="animate-in fade-in duration-300">
      {error && (
        <div role="alert" className="mx-4 mt-36 rounded-xl border border-red-500/30 bg-neutral-900 p-6 text-center md:mx-12">
          <h2 className="mb-2 text-lg font-bold text-red-400">{t.error_fallo}</h2>
          <p className="text-sm text-gray-300">{error}</p>
          <button type="button" onClick={() => setReloadAttempt(value => value + 1)} className="mt-4 rounded-lg bg-[#e5a00d] px-4 py-2 font-bold text-black">Reintentar</button>
        </div>
      )}
      {!scopedItems.length && !error && <p role="status" className="pt-36 text-center text-gray-400">{t.sin_items}</p>}
      {heroItem && !searchQuery && !selectedCategory && (
        <div className="relative h-[65vh] md:h-[85vh] w-full mb-6 md:mb-12 overflow-hidden">
          <img src={heroItem.backdrop || heroItem.image} className="w-full h-full object-cover object-top sm:object-center opacity-90 md:opacity-100" alt="Hero Banner" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0f0f0f] via-[#0f0f0f]/80 md:via-[#0f0f0f]/60 to-transparent"></div>
          <div className="absolute inset-0 bg-gradient-to-t from-[#0f0f0f] via-[#0f0f0f]/20 md:via-transparent to-transparent"></div>

          <div className="absolute bottom-6 md:bottom-20 left-4 md:left-12 right-4 md:right-12 z-10 flex flex-col justify-end pt-24">
            <div className="flex items-center gap-2 text-[#e5a00d] font-bold text-[10px] md:text-xs uppercase tracking-[0.2em] mb-2 md:mb-4 drop-shadow-md">
              {heroItem.mediaType === 'tv' ? <Tv size={14} /> : <Film size={14} />}
              <span>{t.recomendado_para_ti}</span>
              <span className="rounded border border-[#e5a00d]/50 bg-black/40 px-1.5 py-0.5 text-[9px] tracking-widest">
                {heroItem.mediaType === 'tv' ? t.serie : t.pelicula}
              </span>
            </div>
            <h1 className="text-3xl sm:text-5xl md:text-5xl lg:text-6xl font-black text-white mb-3 md:mb-4 leading-tight drop-shadow-2xl max-w-3xl lg:max-w-4xl">
              {heroItem.displayTitle || heroItem.title}
            </h1>
            <p className="text-gray-200 text-sm sm:text-base md:text-base lg:text-lg font-normal mb-6 md:mb-8 max-w-[95%] md:max-w-2xl lg:max-w-3xl leading-relaxed drop-shadow-lg line-clamp-3 md:line-clamp-4">
              {heroItem.description}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <button onClick={() => openModal(heroItem)} className="flex items-center justify-center gap-2 md:gap-3 bg-[#e5a00d] hover:bg-[#c9890a] text-black font-extrabold py-3 md:py-4 px-8 md:px-10 rounded-full transition-all hover:scale-105 shadow-[0_0_20px_rgba(229,160,13,0.3)] w-max text-xs md:text-base">
                <Info size={20} /> {t.ver_detalles}
              </button>
              <button
                type="button"
                onClick={openAllCatalog}
                className="flex items-center justify-center gap-2 bg-white/10 hover:bg-white/20 text-white font-bold py-3 md:py-4 px-6 md:px-8 rounded-full border border-white/20 backdrop-blur-md transition-all hover:scale-105 w-max text-xs md:text-base"
              >
                <Grid size={18} /> {allCatalogLabel} ({scopedItems.length})
              </button>
            </div>
          </div>
        </div>
      )}

      <div className={searchQuery || selectedCategory ? 'pt-36 md:pt-32 px-4 md:px-12' : 'relative z-20 -mt-8 md:-mt-16'}>
        {searchQuery || selectedCategory ? (
          <div>
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 md:mb-8">
              <h2 className="text-xl md:text-3xl font-bold text-white flex items-center gap-2">
                {selectedCategory && (
                  <button type="button" onClick={() => updateUi({ selectedCategory: null })} className="mr-2 text-gray-400 hover:text-[#e5a00d] transition-colors">
                    <ChevronLeft size={28} />
                  </button>
                )}
                {searchQuery ? t.resultados : selectedCategory.title}
              </h2>
              <div className="flex flex-col md:flex-row items-start md:items-center gap-4">
                {renderFiltersAndSorting()}
                <div className="flex items-center gap-1 bg-neutral-900/80 p-1 rounded-lg border border-white/5 w-max">
                  <button type="button" onClick={() => setViewMode('grid')} className={`p-1.5 md:p-2 rounded-md ${viewMode === 'grid' ? 'bg-[#e5a00d] text-black shadow' : 'text-gray-400 hover:text-white'}`}><Grid size={16} /></button>
                  <button type="button" onClick={() => setViewMode('list')} className={`p-1.5 md:p-2 rounded-md ${viewMode === 'list' ? 'bg-[#e5a00d] text-black shadow' : 'text-gray-400 hover:text-white'}`}><ListIcon size={16} /></button>
                </div>
              </div>
            </div>
            {renderGridOrList(processedDisplayItems.slice(0, visibleCount))}
            {processedDisplayItems.length > visibleCount && (
              <div className="flex justify-center mt-10">
                <button type="button" onClick={() => setPagination({ key: displayKey, count: visibleCount + 100 })} className="bg-neutral-800 hover:bg-[#e5a00d] text-white hover:text-black font-bold py-3 px-8 rounded-full border border-white/10 hover:scale-105 text-sm md:text-base">
                  {t.cargar_mas}
                </button>
              </div>
            )}
          </div>
        ) : (
          categoriesData.map((cat, idx) => (
            <MovieRow
              key={`${category}-${cat.title}-${idx}`}
              title={cat.title}
              items={cat.items}
              onSelect={openModal}
              onCategoryClick={nextCat => updateUi({ selectedCategory: nextCat })}
              icon={cat.icon}
              eager={idx === 0}
              t={t}
            />
          ))
        )}
      </div>

      {selectedItem && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-0 md:p-8 bg-black/95 backdrop-blur-xl animate-in fade-in duration-300">
          <div className="absolute inset-0" onClick={closeModal}></div>
          <div className="bg-[#1a1a1c] w-full h-full md:h-auto md:max-w-6xl md:rounded-2xl overflow-hidden shadow-[0_0_100px_rgba(0,0,0,0.8)] relative flex flex-col sm:flex-row max-h-[100vh] sm:max-h-[95vh] animate-in zoom-in-95 duration-300">
            <button type="button" aria-label={t.volver} onClick={closeModal} className="absolute top-4 right-4 z-50 p-2 bg-black/50 hover:bg-[#e5a00d] text-white hover:text-black rounded-full transition-all"><X size={24} /></button>
            <div className="w-full sm:w-[300px] lg:w-[400px] relative shrink-0 h-[35vh] sm:h-auto bg-black">
              <img src={selectedItem.image} className="w-full h-full object-contain sm:object-cover" alt="Poster" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#1a1a1c] via-transparent sm:bg-gradient-to-r sm:from-transparent sm:to-[#1a1a1c]"></div>
            </div>

            <div className="flex-1 p-6 md:p-10 flex flex-col overflow-y-auto">
              {selectedItem.isSaga ? (
                <div className="flex flex-col flex-1">
                  <div className="text-[#e5a00d] font-bold text-xs md:text-sm mb-2 flex items-center gap-1 uppercase tracking-widest"><Layers size={14} /> {t.coleccion_oficial}</div>
                  <h2 className="text-3xl md:text-5xl lg:text-6xl font-black text-white mb-6 leading-snug pb-2">{selectedItem.displayTitle || selectedItem.title}</h2>
                  <p className="text-gray-400 text-sm md:text-base lg:text-lg font-light leading-relaxed mb-8">{t.pelis_biblioteca?.split(' (')[0]}</p>
                  <div className="mt-4 flex flex-col gap-8 shrink-0 pb-4">
                    <div className="w-full">
                      <h4 className="text-white font-bold text-sm md:text-base mb-4 border-b border-white/10 pb-2">{t.pelis_biblioteca} ({selectedItem.movies?.length})</h4>
                      <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-3 md:gap-4">
                        {selectedItem.movies?.map(movie => (
                          <div key={movie.id} className="cursor-pointer group flex flex-col" onClick={() => openModal(movie)}>
                            <div className="aspect-[2/3] rounded-md overflow-hidden relative shadow-lg">
                              <LazyImage src={movie.image} alt={movie.displayTitle || movie.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                            </div>
                            <p className="text-[11px] md:text-xs font-semibold text-gray-200 mt-2 line-clamp-2 leading-normal pb-1 group-hover:text-[#e5a00d]">{movie.displayTitle || movie.title}</p>
                            <p className="text-[9px] md:text-[10px] text-gray-500">{movie.year}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col flex-1">
                  <div className="flex flex-wrap items-center gap-2 mb-3">
                    <span className="inline-flex items-center gap-1 rounded border border-[#e5a00d]/50 bg-[#e5a00d]/10 px-2 py-0.5 text-[10px] font-black uppercase tracking-widest text-[#e5a00d]">
                      {selectedItem.mediaType === 'tv' ? <Tv size={12} /> : <Film size={12} />}
                      {selectedItem.mediaType === 'tv' ? t.serie : t.pelicula}
                    </span>
                    {selectedItem.genres?.map(g => (
                      <span key={g} className="text-[#e5a00d] text-[10px] md:text-xs font-black uppercase tracking-widest">{g}</span>
                    ))}
                  </div>
                  {selectedItem.collection && (
                    <div className="text-gray-400 font-bold text-xs md:text-sm mb-2 flex items-center gap-1 cursor-pointer hover:text-white transition-colors" onClick={() => openModal(sagas.find(s => s.id === `saga-${selectedItem.collection.id}`))}>
                      <Layers size={14} /> {selectedItem.collection.name} <ChevronRight size={14} />
                    </div>
                  )}
                  <h2 className="text-3xl md:text-5xl lg:text-6xl font-black text-white mb-6 leading-snug pb-2">{selectedItem.displayTitle || selectedItem.title}</h2>
                  <div className="flex flex-wrap items-center gap-3 md:gap-4 mb-6">
                    <div className="flex flex-col">
                      <span className="text-[9px] md:text-[10px] text-gray-500 font-bold uppercase tracking-tighter">{t.año}</span>
                      <span className="text-white font-bold">{selectedItem.year}</span>
                    </div>
                    <div className="w-px h-6 md:h-8 bg-white/10 mx-1 md:mx-2"></div>
                    <div className="flex flex-col">
                      <span className="text-[9px] md:text-[10px] text-gray-500 font-bold uppercase tracking-tighter">TMDB</span>
                      <span className="text-white font-bold flex items-center gap-1"><Star size={14} className="text-[#e5a00d]" fill="currentColor" /> {selectedItem.rating}</span>
                    </div>
                    {selectedItem.mediaType === 'tv' && selectedItem.seasons > 0 && (
                      <>
                        <div className="w-px h-6 md:h-8 bg-white/10 mx-1 md:mx-2"></div>
                        <div className="flex flex-col">
                          <span className="text-[9px] md:text-[10px] text-gray-500 font-bold uppercase tracking-tighter">{t.temporadas}</span>
                          <span className="text-white font-bold">{formatSeasons(selectedItem.seasons)}</span>
                        </div>
                      </>
                    )}
                    {selectedItem.videoQuality && (
                      <>
                        <div className="w-px h-6 md:h-8 bg-white/10 mx-1 md:mx-2"></div>
                        <div className="flex flex-col">
                          <span className="text-[9px] md:text-[10px] text-gray-500 font-bold uppercase tracking-tighter">{t.calidad}</span>
                          <span className={`inline-flex items-center justify-center leading-none px-2 py-1 rounded text-[10px] md:text-[11px] font-black mt-1 uppercase border ${selectedItem.videoQuality === '4K' ? 'bg-[#e5a00d] text-black border-[#e5a00d]' : 'bg-white/10 text-white border-white/20'}`}>
                            {selectedItem.videoQuality}
                          </span>
                        </div>
                      </>
                    )}
                    <div className="w-px h-6 md:h-8 bg-white/10 mx-1 md:mx-2"></div>
                    <div className="flex flex-col">
                      <span className="text-[9px] md:text-[10px] text-gray-500 font-bold uppercase tracking-tighter">{t.idiomas}</span>
                      <span className="text-gray-300 font-medium text-xs md:text-sm mt-1">{selectedItem.language}</span>
                    </div>
                  </div>
                  <p className="text-gray-400 text-sm md:text-base lg:text-lg font-light leading-relaxed mb-8">{selectedItem.description}</p>

                  {selectedItem.link !== '#' ? (
                    <a href={selectedItem.link} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-3 bg-[#e5a00d] hover:bg-[#c9890a] text-black font-black py-4 px-6 md:px-10 rounded-full text-sm md:text-lg transition-all hover:scale-105 shadow-xl shadow-[#e5a00d]/10 w-full md:w-max group shrink-0">
                      <Download size={22} className="group-hover:translate-y-1 transition-transform" /> {t.descargar}
                    </a>
                  ) : (
                    <button type="button" disabled className="flex items-center justify-center gap-3 bg-neutral-800 text-gray-500 font-black py-4 px-6 md:px-10 rounded-full text-sm md:text-lg cursor-not-allowed w-full md:w-max shrink-0">
                      <AlertTriangle size={22} /> {t.enlace_no_disp}
                    </button>
                  )}

                  <div className="mt-12 flex flex-col gap-2 shrink-0 pb-4">
                    {sagaItems.length > 0 && (
                      <MovieRow
                        title={t.mas_saga}
                        items={sagaItems}
                        onSelect={openModal}
                        icon={<Layers size={18} />}
                        isModal={true}
                        onTitleClick={() => openModal(sagas.find(s => s.id === `saga-${selectedItem.collection.id}`))}
                        t={t}
                      />
                    )}
                    {similarItems.length > 0 && (
                      <MovieRow
                        title={t.titulos_similares}
                        items={similarItems}
                        onSelect={openModal}
                        icon={<Star size={18} />}
                        isModal={true}
                        t={t}
                      />
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
