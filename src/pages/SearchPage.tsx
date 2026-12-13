import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  Calendar,
  Clapperboard,
  Clock,
  Film,
  FolderOpen,
  History,
  Radio,
  Search,
  Star,
  TrendingUp,
  Trophy,
  Tv,
  X,
} from 'lucide-react';
import { Header } from '@/components/Header';
import { isDigiSportChannel } from '@/lib/channelCatalog';
import { useMedia } from '@/contexts/MediaContext';
import { parseChannelDisplay } from '@/lib/channelDisplay';
import {
  buildLibrarySearchIndex,
  filterDynamicSuggestions,
  normalizeSearchText,
  type DynamicCategoryItem,
  type SearchMediaScope,
  type TrendingTermItem,
} from '@/lib/searchSuggestions';

const RECENT_SEARCHES_KEY = 'siltv_recent_searches_v1';
const MAX_RECENT_SEARCHES = 8;

function loadRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

function saveRecentSearches(items: string[]) {
  try {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(items.slice(0, MAX_RECENT_SEARCHES)));
  } catch {
    // Ignore storage quota errors
  }
}

function renderHighlightedText(text: string, rawQuery: string): React.ReactNode {
  const query = normalizeSearchText(rawQuery);
  if (!query) return text;

  const chars = Array.from(text);
  const normalizedChars = chars.map((ch) =>
    ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  );
  const flatNorm = normalizedChars.join('');
  const idx = flatNorm.indexOf(query);
  if (idx < 0) return text;

  const before = chars.slice(0, idx).join('');
  const match = chars.slice(idx, idx + query.length).join('');
  const after = chars.slice(idx + query.length).join('');

  return (
    <>
      {before}
      <mark className="bg-transparent text-[#38BDF8] font-semibold">{match}</mark>
      {after}
    </>
  );
}

function getCategoryDirectRoute(cat: DynamicCategoryItem): string {
  if (cat.primaryScope === 'live') {
    if (cat.normalizedName === 'sport') return '/sport';
    return `/live?genre=${encodeURIComponent(cat.name)}`;
  }
  if (cat.primaryScope === 'movies') return '/movies';
  return '/series';
}

function formatCategoryBreakdown(cat: DynamicCategoryItem): string {
  const parts: string[] = [];
  if (cat.channelsCount > 0) {
    parts.push(`${cat.channelsCount} ${cat.channelsCount === 1 ? 'canal' : 'canale'}`);
  }
  if (cat.moviesCount > 0) {
    parts.push(`${cat.moviesCount} ${cat.moviesCount === 1 ? 'film' : 'filme'}`);
  }
  if (cat.seriesCount > 0) {
    parts.push(`${cat.seriesCount} ${cat.seriesCount === 1 ? 'serial' : 'seriale'}`);
  }
  return parts.join(' · ');
}

function renderTermKindIcon(kind: TrendingTermItem['kind']) {
  switch (kind) {
    case 'brand':
    case 'channel':
      return <Tv className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />;
    case 'movie':
      return <Film className="w-3.5 h-3.5 text-amber-300 shrink-0" />;
    case 'series':
      return <Clapperboard className="w-3.5 h-3.5 text-emerald-300 shrink-0" />;
    case 'epg':
      return <Radio className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
    case 'genre':
      return <FolderOpen className="w-3.5 h-3.5 text-sky-300 shrink-0" />;
  }
}

export const SearchPage: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const {
    channels,
    movies,
    series,
    favorites,
    watchProgress,
    getCurrentAndNextPrograms,
  } = useMedia();

  const q = params.get('q') || '';
  const selectedCategory = params.get('cat') || '';

  const [scope, setScope] = useState<SearchMediaScope>('all');
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());
  const [suggestionsOpen, setSuggestionsOpen] = useState(true);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(-1);
  const [failedThumbs, setFailedThumbs] = useState<Record<string, boolean>>({});

  const inputRef = useRef<HTMLInputElement>(null);

  const markThumbFailed = useCallback((id: string) => {
    setFailedThumbs((prev) => (prev[id] ? prev : { ...prev, [id]: true }));
  }, []);

  const updateUrlParams = useCallback(
    (nextQ: string, nextCat: string) => {
      const next = new URLSearchParams();
      if (nextQ) next.set('q', nextQ);
      if (nextCat) next.set('cat', nextCat);
      setParams(next, { replace: true });
    },
    [setParams]
  );

  const recordRecentSearch = useCallback((term: string) => {
    const clean = term.trim();
    if (clean.length < 2) return;
    setRecentSearches((prev) => {
      const norm = normalizeSearchText(clean);
      const next = [clean, ...prev.filter((item) => normalizeSearchText(item) !== norm)].slice(
        0,
        MAX_RECENT_SEARCHES
      );
      saveRecentSearches(next);
      return next;
    });
  }, []);

  const removeRecentSearch = useCallback((term: string) => {
    setRecentSearches((prev) => {
      const norm = normalizeSearchText(term);
      const next = prev.filter((item) => normalizeSearchText(item) !== norm);
      saveRecentSearches(next);
      return next;
    });
  }, []);

  const clearAllRecentSearches = useCallback(() => {
    setRecentSearches([]);
    saveRecentSearches([]);
  }, []);

  // Build real library search index (trending terms + unified categories)
  const libraryIndex = useMemo(
    () =>
      buildLibrarySearchIndex({
        channels,
        movies,
        series,
        favorites,
        watchProgress,
        getCurrentAndNextPrograms,
      }),
    [channels, movies, series, favorites, watchProgress, getCurrentAndNextPrograms]
  );

  // Dynamically filter trending terms & categories as user begins typing
  const dynamicSuggestions = useMemo(
    () => filterDynamicSuggestions(libraryIndex, q, 8, 6),
    [libraryIndex, q]
  );

  // Reset keyboard highlight whenever query changes
  useEffect(() => {
    setActiveSuggestionIdx(-1);
  }, [q]);

  const applyTrendingTerm = useCallback(
    (term: string) => {
      updateUrlParams(term, selectedCategory);
      recordRecentSearch(term);
      setSuggestionsOpen(false);
    },
    [updateUrlParams, selectedCategory, recordRecentSearch]
  );

  const applyCategoryFilter = useCallback(
    (catName: string) => {
      const nextCat =
        normalizeSearchText(selectedCategory) === normalizeSearchText(catName) ? '' : catName;
      updateUrlParams(q, nextCat);
      setSuggestionsOpen(false);
    },
    [selectedCategory, updateUrlParams, q]
  );

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const totalTerms = dynamicSuggestions.terms.length;
    if (e.key === 'ArrowDown' && suggestionsOpen && totalTerms > 0) {
      e.preventDefault();
      setActiveSuggestionIdx((prev) => (prev + 1) % totalTerms);
    } else if (e.key === 'ArrowUp' && suggestionsOpen && totalTerms > 0) {
      e.preventDefault();
      setActiveSuggestionIdx((prev) => (prev <= 0 ? totalTerms - 1 : prev - 1));
    } else if (e.key === 'Enter') {
      if (suggestionsOpen && activeSuggestionIdx >= 0 && dynamicSuggestions.terms[activeSuggestionIdx]) {
        e.preventDefault();
        applyTrendingTerm(dynamicSuggestions.terms[activeSuggestionIdx].term);
      } else if (q.trim()) {
        recordRecentSearch(q);
        setSuggestionsOpen(false);
      }
    } else if (e.key === 'Escape') {
      setSuggestionsOpen(false);
      setActiveSuggestionIdx(-1);
    }
  };

  // Multi-field, diacritic-insensitive live search across channels, movies, series & EPG
  const results = useMemo(() => {
    const normQuery = normalizeSearchText(q);
    const normCat = normalizeSearchText(selectedCategory);

    if (!normQuery && !normCat) {
      return { ch: [], mov: [], ser: [] };
    }

    const tokens = normQuery ? normQuery.split(' ').filter(Boolean) : [];
    const matchesQuery = (haystack: string): boolean => {
      if (tokens.length === 0) return true;
      const normHaystack = normalizeSearchText(haystack);
      return tokens.every((t) => normHaystack.includes(t));
    };

    const ch = channels
      .filter((c) => {
        if (normCat && normalizeSearchText(c.group) !== normCat) return false;
        if (tokens.length === 0) return true;
        const { current } = getCurrentAndNextPrograms(c);
        return matchesQuery(`${c.name} ${c.group} ${current?.title || ''}`);
      })
      .slice(0, 36);

    const mov = movies
      .filter((m) => {
        if (normCat) {
          const catMatch =
            normalizeSearchText(m.group) === normCat ||
            normalizeSearchText(m.genre || '').includes(normCat);
          if (!catMatch) return false;
        }
        if (tokens.length === 0) return true;
        return matchesQuery(
          `${m.title} ${m.group} ${m.genre || ''} ${m.year || ''} ${m.cast || ''} ${m.director || ''}`
        );
      })
      .slice(0, 36);

    const ser = series
      .filter((s) => {
        if (normCat) {
          const catMatch =
            normalizeSearchText(s.group) === normCat ||
            normalizeSearchText(s.genre || '').includes(normCat);
          if (!catMatch) return false;
        }
        if (tokens.length === 0) return true;
        return matchesQuery(
          `${s.title} ${s.group} ${s.genre || ''} ${s.year || ''} ${s.cast || ''}`
        );
      })
      .slice(0, 36);

    return { ch, mov, ser };
  }, [q, selectedCategory, channels, movies, series, getCurrentAndNextPrograms]);

  const totalMatches = results.ch.length + results.mov.length + results.ser.length;
  const hasActiveSearch = Boolean(q.trim() || selectedCategory);
  const isTypingQuery = q.trim().length > 0;
  const showTypingSuggestions =
    isTypingQuery &&
    suggestionsOpen &&
    (dynamicSuggestions.terms.length > 0 || dynamicSuggestions.categories.length > 0);

  const openChannel = (channelId: string, channelGroup: string, channelName: string) => {
    if (q.trim()) recordRecentSearch(q);
    const isSport = channelGroup === 'Sport' || isDigiSportChannel({ name: channelName });
    if (isSport) {
      navigate(`/sport?ch=${encodeURIComponent(channelId)}`);
    } else {
      navigate(`/live?ch=${encodeURIComponent(channelId)}`);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col">
      <Header />
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-5 pb-24 lg:py-8 space-y-6">
        {/* Page Heading & Live Library Inventory */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#F1F5F9]">
              Căutare
            </h1>
            <p className="text-xs sm:text-sm text-[#94A3B8] tabular-nums">
              {channels.length.toLocaleString('ro-RO')} canale Live TV ·{' '}
              {movies.length.toLocaleString('ro-RO')} filme ·{' '}
              {series.length.toLocaleString('ro-RO')} seriale
            </p>
          </div>

          {selectedCategory && (
            <button
              type="button"
              onClick={() => updateUrlParams(q, '')}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#38BDF8]/15 border border-[#38BDF8]/40 text-[#38BDF8] text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 hover:bg-[#38BDF8]/25 transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Categorie: {selectedCategory}</span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Search Input + Live Dynamic Trending/Category Suggestions Panel */}
        <div className="space-y-3">
          <div className="relative">
            <Search
              aria-hidden="true"
              className="w-5 h-5 text-[#94A3B8] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
            />
            <input
              ref={inputRef}
              type="search"
              value={q}
              onFocus={() => setSuggestionsOpen(true)}
              onKeyDown={handleInputKeyDown}
              onChange={(e) => {
                updateUrlParams(e.target.value, selectedCategory);
                setSuggestionsOpen(true);
              }}
              placeholder="Caută canale, emisiuni live, filme, seriale sau categorii (ex: Digi Sport, Știri, Acțiune)..."
              aria-label="Caută canale, filme, seriale sau categorii"
              aria-expanded={showTypingSuggestions}
              aria-autocomplete="list"
              className="w-full h-12 sm:h-13 pl-12 pr-12 rounded-2xl bg-[#0D111A] border border-white/15 focus:border-[#38BDF8] text-sm sm:text-base text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none transition-colors"
            />
            {q && (
              <button
                type="button"
                onClick={() => {
                  updateUrlParams('', selectedCategory);
                  setSuggestionsOpen(true);
                  inputRef.current?.focus();
                }}
                aria-label="Șterge căutarea"
                className="min-w-[40px] min-h-[40px] rounded-xl text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-white/5 flex items-center justify-center absolute right-1.5 top-1/2 -translate-y-1/2 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Dynamic Suggestions Panel — updates live as user types */}
          {showTypingSuggestions && (
            <section
              aria-label="Sugestii dinamice de căutare și categorii"
              className="rounded-2xl bg-[#0D111A] border border-white/12 p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-5"
            >
              {/* Matching Trending Search Terms */}
              <div className="lg:col-span-7 space-y-2.5 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#94A3B8]">
                    <TrendingUp className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>Termeni în tendințe potriviți</span>
                  </div>
                  <span className="text-[11px] text-[#64748B] tabular-nums">
                    {dynamicSuggestions.terms.length}{' '}
                    {dynamicSuggestions.terms.length === 1 ? 'sugestie' : 'sugestii'}
                  </span>
                </div>

                {dynamicSuggestions.terms.length > 0 ? (
                  <div role="listbox" className="divide-y divide-white/5">
                    {dynamicSuggestions.terms.map((item, idx) => {
                      const isHighlighted = idx === activeSuggestionIdx;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="option"
                          aria-selected={isHighlighted}
                          onClick={() => applyTrendingTerm(item.term)}
                          className={`w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center justify-between gap-3 text-left transition-colors ${
                            isHighlighted
                              ? 'bg-[#38BDF8]/15 text-[#F1F5F9]'
                              : 'hover:bg-white/[0.04] text-[#E2E8F0]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            {renderTermKindIcon(item.kind)}
                            <span className="text-sm font-medium truncate">
                              {renderHighlightedText(item.term, q)}
                            </span>
                          </div>
                          <span className="text-xs text-[#94A3B8] whitespace-nowrap shrink-0 tabular-nums">
                            {item.subtitle}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-[#64748B] py-2">
                    Niciun termen popular nu coincide exact cu „{q.trim()}”. Vezi rezultatele complete mai jos.
                  </p>
                )}
              </div>

              {/* Matching Live Library Categories */}
              <div className="lg:col-span-5 lg:border-l lg:border-white/10 lg:pl-5 space-y-2.5 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#94A3B8]">
                    <FolderOpen className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Categorii potrivite</span>
                  </div>
                  <span className="text-[11px] text-[#64748B] tabular-nums">
                    {dynamicSuggestions.categories.length}
                  </span>
                </div>

                {dynamicSuggestions.categories.length > 0 ? (
                  <div className="space-y-1.5">
                    {dynamicSuggestions.categories.map((cat) => {
                      const isSelected =
                        normalizeSearchText(selectedCategory) === cat.normalizedName;
                      return (
                        <div
                          key={cat.id}
                          className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 transition-colors ${
                            isSelected
                              ? 'bg-[#38BDF8]/12 border-[#38BDF8]/50'
                              : 'bg-[#111622] border-white/8 hover:border-white/20'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => applyCategoryFilter(cat.name)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="text-xs font-semibold text-[#F1F5F9] truncate">
                              {renderHighlightedText(cat.name, q)}
                            </div>
                            <div className="text-[11px] text-[#94A3B8] truncate tabular-nums">
                              {formatCategoryBreakdown(cat)}
                            </div>
                          </button>

                          <Link
                            to={getCategoryDirectRoute(cat)}
                            title={`Deschide categoria ${cat.name}`}
                            className="min-w-[34px] min-h-[34px] rounded-lg bg-white/5 hover:bg-[#38BDF8]/20 text-[#94A3B8] hover:text-[#38BDF8] flex items-center justify-center shrink-0 transition-colors"
                          >
                            <ArrowUpRight className="w-4 h-4" />
                          </Link>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-[#64748B] py-2">
                    Nicio categorie nu se potrivește cu „{q.trim()}”.
                  </p>
                )}
              </div>
            </section>
          )}
        </div>

        {/* Discovery View (when no query & no category filter is active yet) */}
        {!hasActiveSearch && (
          <div className="space-y-8">
            {/* Recent Searches */}
            {recentSearches.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <History className="w-4 h-4 text-[#94A3B8]" />
                    <h2 className="text-base font-semibold text-[#F1F5F9]">Căutări recente</h2>
                  </div>
                  <button
                    type="button"
                    onClick={clearAllRecentSearches}
                    className="text-xs font-medium text-[#94A3B8] hover:text-[#F1F5F9] transition-colors whitespace-nowrap shrink-0"
                  >
                    Șterge istoricul
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  {recentSearches.map((term) => (
                    <div
                      key={term}
                      className="inline-flex items-center rounded-xl bg-[#0D111A] border border-white/10 hover:border-[#38BDF8]/50 transition-colors overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => applyTrendingTerm(term)}
                        className="min-h-[40px] pl-3.5 pr-2 text-xs font-medium text-[#E2E8F0] hover:text-[#38BDF8] inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Clock className="w-3.5 h-3.5 text-[#64748B]" />
                        <span>{term}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => removeRecentSearch(term)}
                        aria-label={`Elimină ${term} din căutări recente`}
                        className="min-w-[34px] min-h-[40px] flex items-center justify-center text-[#64748B] hover:text-[#F1F5F9] transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Trending Search Terms Derived from Live Media Library */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-[#38BDF8]" />
                  <h2 className="text-base font-semibold text-[#F1F5F9]">
                    Termeni în tendințe în biblioteca ta
                  </h2>
                </div>
                <span className="text-xs text-[#64748B] tabular-nums">
                  Actualizat din catalogul curent
                </span>
              </div>

              {libraryIndex.trendingTerms.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {libraryIndex.trendingTerms.slice(0, 12).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => applyTrendingTerm(item.term)}
                      className="min-h-[58px] px-3.5 py-2.5 rounded-xl bg-[#0D111A] border border-white/10 hover:border-[#38BDF8]/60 text-left flex items-center justify-between gap-3 transition-colors group"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        {renderTermKindIcon(item.kind)}
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-[#F1F5F9] group-hover:text-[#38BDF8] truncate transition-colors">
                            {item.term}
                          </div>
                          <div className="text-[11px] text-[#94A3B8] truncate tabular-nums">
                            {item.subtitle}
                          </div>
                        </div>
                      </div>
                      <Search className="w-3.5 h-3.5 text-[#64748B] group-hover:text-[#38BDF8] shrink-0 transition-colors" />
                    </button>
                  ))}
                </div>
              ) : (
                <div className="rounded-2xl bg-[#0D111A] border border-white/10 p-6 text-sm text-[#94A3B8]">
                  Adaugă o listă M3U sau sursă Xtream pentru a genera automat termeni în tendințe din biblioteca ta.
                </div>
              )}
            </section>

            {/* Dynamic Categories Grid from Current Media Library */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FolderOpen className="w-4 h-4 text-emerald-400" />
                  <h2 className="text-base font-semibold text-[#F1F5F9]">
                    Categorii populare
                  </h2>
                </div>
                <span className="text-xs text-[#64748B] tabular-nums">
                  {libraryIndex.categories.length} categorii detectate
                </span>
              </div>

              {libraryIndex.categories.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {libraryIndex.categories.slice(0, 12).map((cat) => {
                    const isSport = cat.normalizedName === 'sport';
                    return (
                      <div
                        key={cat.id}
                        className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 transition-colors ${
                          isSport
                            ? 'bg-gradient-to-br from-[#0B1726] to-[#0D111A] border-emerald-400/30 hover:border-emerald-400/60'
                            : 'bg-[#0D111A] border-white/10 hover:border-[#38BDF8]/50'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => applyCategoryFilter(cat.name)}
                          className="text-left space-y-1.5 min-w-0"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-[#F1F5F9] truncate inline-flex items-center gap-2">
                              {isSport && <Trophy className="w-4 h-4 text-emerald-300 shrink-0" />}
                              <span className="truncate">{cat.name}</span>
                            </span>
                            <span className="text-xs font-semibold text-[#38BDF8] tabular-nums shrink-0">
                              {cat.totalCount.toLocaleString('ro-RO')}
                            </span>
                          </div>
                          <div className="text-xs text-[#94A3B8] tabular-nums">
                            {formatCategoryBreakdown(cat)}
                          </div>
                          {cat.sampleTitles.length > 0 && (
                            <p className="text-[11px] text-[#64748B] truncate">
                              Include: {cat.sampleTitles.join(', ')}
                            </p>
                          )}
                        </button>

                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/5">
                          <button
                            type="button"
                            onClick={() => applyCategoryFilter(cat.name)}
                            className="text-xs font-medium text-[#CBD5E1] hover:text-[#38BDF8] transition-colors whitespace-nowrap"
                          >
                            Filtrează rezultatele
                          </button>
                          <Link
                            to={getCategoryDirectRoute(cat)}
                            className="text-xs font-semibold text-[#38BDF8] hover:text-sky-200 inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                          >
                            <span>Deschide</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </section>
          </div>
        )}

        {/* Active Search / Category Results Workspace */}
        {hasActiveSearch && (
          <div className="space-y-6">
            {/* Scope Filter Bar & Result Summary */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/10">
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#0D111A] border border-white/10 overflow-x-auto max-w-full no-scrollbar">
                {(
                  [
                    { id: 'all', label: 'Toate', count: totalMatches },
                    { id: 'live', label: 'Live TV', count: results.ch.length },
                    { id: 'movies', label: 'Filme', count: results.mov.length },
                    { id: 'series', label: 'Seriale', count: results.ser.length },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setScope(tab.id)}
                    className={`min-h-[38px] px-3.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 tabular-nums transition-colors ${
                      scope === tab.id
                        ? 'bg-[#38BDF8] text-[#090C12] font-semibold'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {tab.label} ({tab.count})
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-3 text-xs text-[#94A3B8]">
                <span className="tabular-nums">
                  {totalMatches} {totalMatches === 1 ? 'rezultat găsit' : 'rezultate găsite'}
                </span>
                {(q || selectedCategory) && (
                  <button
                    type="button"
                    onClick={() => {
                      updateUrlParams('', '');
                      setScope('all');
                      setSuggestionsOpen(true);
                    }}
                    className="font-medium text-[#38BDF8] hover:text-sky-200 whitespace-nowrap"
                  >
                    Resetează
                  </button>
                )}
              </div>
            </div>

            {/* Empty Search Results State */}
            {totalMatches === 0 ? (
              <div className="rounded-2xl bg-[#0D111A] border border-white/10 p-8 text-center space-y-4">
                <div className="space-y-1.5">
                  <h2 className="text-base font-semibold text-[#F1F5F9]">
                    Niciun rezultat pentru {q.trim() ? `„${q.trim()}”` : `categoria ${selectedCategory}`}
                  </h2>
                  <p className="text-xs sm:text-sm text-[#94A3B8]">
                    Încearcă un termen mai scurt, elimină filtrul de categorie sau alege unul dintre termenii populari din bibliotecă.
                  </p>
                </div>

                {libraryIndex.trendingTerms.length > 0 && (
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    {libraryIndex.trendingTerms.slice(0, 6).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          updateUrlParams(item.term, '');
                          recordRecentSearch(item.term);
                        }}
                        className="min-h-[38px] px-3.5 rounded-xl bg-[#111622] border border-white/10 hover:border-[#38BDF8]/60 text-xs font-medium text-[#E2E8F0] hover:text-[#38BDF8] whitespace-nowrap transition-colors"
                      >
                        {item.term}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-8">
                {/* Live TV Channels Results */}
                {(scope === 'all' || scope === 'live') && results.ch.length > 0 && (
                  <section className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-base font-semibold text-[#F1F5F9] tabular-nums">
                        Canale Live TV ({results.ch.length})
                      </h2>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {results.ch.map((c) => {
                        const parsed = parseChannelDisplay(c.name);
                        const { current } = getCurrentAndNextPrograms(c);
                        return (
                          <div
                            key={c.id}
                            className="p-3.5 rounded-xl bg-[#0D111A] border border-white/10 hover:border-[#38BDF8]/50 flex items-center justify-between gap-3 transition-colors"
                          >
                            <button
                              type="button"
                              onClick={() => openChannel(c.id, c.group, c.name)}
                              className="flex items-center gap-3 min-w-0 flex-1 text-left"
                            >
                              <div className="w-11 h-11 rounded-xl bg-[#111622] border border-white/10 flex items-center justify-center overflow-hidden shrink-0">
                                {c.logo && !failedThumbs[c.id] ? (
                                  <img
                                    src={c.logo}
                                    alt={parsed.cleanName}
                                    loading="lazy"
                                    referrerPolicy="strict-origin-when-cross-origin"
                                    onError={() => markThumbFailed(c.id)}
                                    className="w-full h-full object-contain bg-white/95 p-1"
                                  />
                                ) : (
                                  <Tv className="w-4 h-4 text-[#64748B]" />
                                )}
                              </div>
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="text-sm font-medium text-[#F1F5F9] truncate">
                                  {renderHighlightedText(parsed.cleanName, q)}
                                </div>
                                <div className="text-xs text-[#94A3B8] truncate tabular-nums">
                                  {c.group}
                                  {parsed.qualityBadge ? ` · ${parsed.qualityBadge}` : ''}
                                </div>
                                {current && (
                                  <div className="text-[11px] text-emerald-300/90 truncate">
                                    Acum: {renderHighlightedText(current.title, q)}
                                  </div>
                                )}
                              </div>
                            </button>

                            <Link
                              to={`/epg?ch=${encodeURIComponent(c.id)}`}
                              aria-label={`Program EPG ${parsed.cleanName}`}
                              title={`Program EPG ${parsed.cleanName}`}
                              className="min-w-[38px] min-h-[38px] rounded-lg bg-[#111622] border border-white/10 hover:border-[#38BDF8]/50 text-[#94A3B8] hover:text-[#38BDF8] flex items-center justify-center shrink-0 transition-colors"
                            >
                              <Calendar className="w-4 h-4" />
                            </Link>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Movies Results */}
                {(scope === 'all' || scope === 'movies') && results.mov.length > 0 && (
                  <section className="space-y-3">
                    <h2 className="text-base font-semibold text-[#F1F5F9] tabular-nums">
                      Filme ({results.mov.length})
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {results.mov.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            if (q.trim()) recordRecentSearch(q);
                            navigate(`/movies/${encodeURIComponent(m.id)}`);
                          }}
                          className="p-3.5 rounded-xl bg-[#0D111A] border border-white/10 hover:border-[#38BDF8]/50 text-left flex items-center gap-3 transition-colors"
                        >
                          <div className="w-11 h-14 rounded-lg bg-[#111622] border border-white/10 overflow-hidden flex items-center justify-center shrink-0">
                            {m.poster && !failedThumbs[m.id] ? (
                              <img
                                src={m.poster}
                                alt={m.title}
                                loading="lazy"
                                referrerPolicy="strict-origin-when-cross-origin"
                                onError={() => markThumbFailed(m.id)}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Film className="w-4 h-4 text-[#64748B]" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="text-sm font-medium text-[#F1F5F9] truncate">
                              {renderHighlightedText(m.title, q)}
                            </div>
                            <div className="text-xs text-[#94A3B8] truncate tabular-nums flex items-center gap-1.5">
                              <span>{m.group || 'Filme'}</span>
                              {m.year && <span>· {m.year}</span>}
                              {m.rating && (
                                <span className="inline-flex items-center gap-0.5 text-amber-300">
                                  · <Star className="w-3 h-3 fill-current" /> {m.rating}
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* Series Results */}
                {(scope === 'all' || scope === 'series') && results.ser.length > 0 && (
                  <section className="space-y-3">
                    <h2 className="text-base font-semibold text-[#F1F5F9] tabular-nums">
                      Seriale ({results.ser.length})
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {results.ser.map((s) => {
                        const seasonCount = Object.keys(s.seasons || {}).length;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => {
                              if (q.trim()) recordRecentSearch(q);
                              navigate(`/series/${encodeURIComponent(s.id)}`);
                            }}
                            className="p-3.5 rounded-xl bg-[#0D111A] border border-white/10 hover:border-[#38BDF8]/50 text-left flex items-center gap-3 transition-colors"
                          >
                            <div className="w-11 h-14 rounded-lg bg-[#111622] border border-white/10 overflow-hidden flex items-center justify-center shrink-0">
                              {s.poster && !failedThumbs[s.id] ? (
                                <img
                                  src={s.poster}
                                  alt={s.title}
                                  loading="lazy"
                                  referrerPolicy="strict-origin-when-cross-origin"
                                  onError={() => markThumbFailed(s.id)}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <Clapperboard className="w-4 h-4 text-[#64748B]" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="text-sm font-medium text-[#F1F5F9] truncate">
                                {renderHighlightedText(s.title, q)}
                              </div>
                              <div className="text-xs text-[#94A3B8] truncate tabular-nums">
                                {s.group || 'Seriale'}
                                {seasonCount > 0
                                  ? ` · ${seasonCount} ${seasonCount === 1 ? 'sezon' : 'sezoane'}`
                                  : ''}
                                {s.year ? ` · ${s.year}` : ''}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
