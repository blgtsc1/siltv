import { parseChannelDisplay } from '@/lib/channelDisplay';
import type {
  ChannelItem,
  EpgProgram,
  FavoriteItem,
  MovieItem,
  SeriesItem,
  WatchProgressItem,
} from '@/types/siltv';

export type SearchMediaScope = 'all' | 'live' | 'movies' | 'series';

export interface TrendingTermItem {
  id: string;
  term: string;
  kind: 'channel' | 'brand' | 'movie' | 'series' | 'genre' | 'epg';
  subtitle: string;
  count: number;
  score: number;
}

export interface DynamicCategoryItem {
  id: string;
  name: string;
  normalizedName: string;
  totalCount: number;
  channelsCount: number;
  moviesCount: number;
  seriesCount: number;
  primaryScope: 'live' | 'movies' | 'series';
  sampleTitles: string[];
}

export interface LibrarySearchIndex {
  trendingTerms: TrendingTermItem[];
  categories: DynamicCategoryItem[];
}

const STOP_WORDS = new Set([
  'tv',
  'hd',
  'fhd',
  'uhd',
  '4k',
  'sd',
  'ro',
  'romania',
  'channel',
  'live',
  'the',
  'and',
  'din',
  'sau',
  'cu',
  'de',
  'la',
  'in',
  'pe',
  'un',
  'una',
  'altele',
  'general',
  'filme',
  'seriale',
]);

export function normalizeSearchText(raw: string): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function extractBrandStem(cleanName: string): string | null {
  const cleaned = cleanName
    .replace(/\b(hd|fhd|uhd|4k|sd|hevc|h265|50fps|60fps|ro|romania|backup|bkp)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;

  // Strip trailing channel index digits like "Digi Sport 1" -> "Digi Sport", "HBO 2" -> "HBO"
  const withoutIndex = cleaned.replace(/\s+(?:[1-9]|1[0-9]|plus|\+|extra)$/i, '').trim();
  const candidate = withoutIndex.length >= 3 ? withoutIndex : cleaned;
  const norm = normalizeSearchText(candidate);
  if (norm.length < 3 || STOP_WORDS.has(norm)) return null;
  return candidate;
}

function parseRatingScore(raw?: string): number {
  if (!raw) return 0;
  const match = raw.replace(',', '.').match(/\d+(?:\.\d+)?/);
  if (!match) return 0;
  const val = Number(match[0]);
  return Number.isFinite(val) && val > 0 && val <= 10 ? val : 0;
}

function parseYearNum(raw?: string): number {
  if (!raw) return 0;
  const match = raw.match(/\b(19\d{2}|20\d{2})\b/);
  return match ? Number(match[1]) : 0;
}

function splitGenres(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[,;/|]+/)
    .map((g) => g.trim())
    .filter((g) => g.length >= 3 && g.length <= 32);
}

export function buildLibrarySearchIndex(params: {
  channels: ChannelItem[];
  movies: MovieItem[];
  series: SeriesItem[];
  favorites: FavoriteItem[];
  watchProgress: WatchProgressItem[];
  getCurrentAndNextPrograms: (ch: ChannelItem) => { current: EpgProgram | null; next: EpgProgram[] };
}): LibrarySearchIndex {
  const { channels, movies, series, favorites, watchProgress, getCurrentAndNextPrograms } = params;

  const favTitleSet = new Set(
    favorites.map((f) => normalizeSearchText(f.title)).filter(Boolean)
  );
  const recentTitleSet = new Set(
    watchProgress.map((w) => normalizeSearchText(w.title)).filter(Boolean)
  );

  // 1. Build unified dynamic categories from live channels, movies, and series
  const categoryMap = new Map<
    string,
    {
      name: string;
      channelsCount: number;
      moviesCount: number;
      seriesCount: number;
      sampleTitles: string[];
    }
  >();

  const addCategoryEntry = (
    rawName: string | undefined,
    bucket: 'channels' | 'movies' | 'series',
    sampleTitle: string
  ) => {
    const clean = (rawName || '').trim();
    if (!clean || clean.length < 2) return;
    const key = normalizeSearchText(clean);
    if (!key) return;
    const existing = categoryMap.get(key) || {
      name: clean,
      channelsCount: 0,
      moviesCount: 0,
      seriesCount: 0,
      sampleTitles: [],
    };
    if (bucket === 'channels') existing.channelsCount += 1;
    else if (bucket === 'movies') existing.moviesCount += 1;
    else existing.seriesCount += 1;

    if (existing.sampleTitles.length < 2 && sampleTitle) {
      const normalizedSample = normalizeSearchText(sampleTitle);
      if (!existing.sampleTitles.some((t) => normalizeSearchText(t) === normalizedSample)) {
        existing.sampleTitles.push(sampleTitle);
      }
    }
    categoryMap.set(key, existing);
  };

  // Track channel brand clusters (e.g., Digi Sport, HBO, Prima Sport, Pro TV, Antena)
  const brandClusters = new Map<
    string,
    { label: string; count: number; boosted: number; hasSport: boolean }
  >();

  const epgTermMap = new Map<string, { title: string; channelName: string; count: number }>();

  for (const ch of channels) {
    const parsed = parseChannelDisplay(ch.name);
    addCategoryEntry(ch.group, 'channels', parsed.cleanName);

    const stem = extractBrandStem(parsed.cleanName);
    if (stem) {
      const stemKey = normalizeSearchText(stem);
      const entry = brandClusters.get(stemKey) || {
        label: stem,
        count: 0,
        boosted: 0,
        hasSport: false,
      };
      entry.count += 1;
      if (ch.group === 'Sport') entry.hasSport = true;
      const fullNorm = normalizeSearchText(ch.name);
      if (favTitleSet.has(fullNorm) || recentTitleSet.has(fullNorm)) {
        entry.boosted += 1;
      }
      brandClusters.set(stemKey, entry);
    }

    const { current } = getCurrentAndNextPrograms(ch);
    if (current?.title && current.title.trim().length >= 4 && current.title.trim().length <= 54) {
      const cleanProg = current.title.trim();
      const progKey = normalizeSearchText(cleanProg);
      if (progKey && !epgTermMap.has(progKey)) {
        epgTermMap.set(progKey, {
          title: cleanProg,
          channelName: parsed.cleanName,
          count: 1,
        });
      }
    }
  }

  for (const m of movies) {
    addCategoryEntry(m.group, 'movies', m.title);
    for (const g of splitGenres(m.genre)) {
      addCategoryEntry(g, 'movies', m.title);
    }
  }

  for (const s of series) {
    addCategoryEntry(s.group, 'series', s.title);
    for (const g of splitGenres(s.genre)) {
      addCategoryEntry(g, 'series', s.title);
    }
  }

  const categories: DynamicCategoryItem[] = Array.from(categoryMap.entries())
    .map(([normalizedName, entry]) => {
      const totalCount = entry.channelsCount + entry.moviesCount + entry.seriesCount;
      let primaryScope: 'live' | 'movies' | 'series' = 'live';
      if (entry.moviesCount >= entry.channelsCount && entry.moviesCount >= entry.seriesCount) {
        primaryScope = 'movies';
      } else if (entry.seriesCount > entry.channelsCount && entry.seriesCount > entry.moviesCount) {
        primaryScope = 'series';
      }
      return {
        id: `cat_${normalizedName}`,
        name: entry.name,
        normalizedName,
        totalCount,
        channelsCount: entry.channelsCount,
        moviesCount: entry.moviesCount,
        seriesCount: entry.seriesCount,
        primaryScope,
        sampleTitles: entry.sampleTitles,
      };
    })
    .filter((c) => c.totalCount > 0)
    .sort((a, b) => {
      // Keep high-volume & Sport categories prominent
      if (b.totalCount !== a.totalCount) return b.totalCount - a.totalCount;
      return a.name.localeCompare(b.name, 'ro');
    });

  // 2. Build dynamic trending search terms from real library data
  const termDedup = new Map<string, TrendingTermItem>();
  const registerTerm = (item: TrendingTermItem) => {
    const key = normalizeSearchText(item.term);
    if (!key || key.length < 2) return;
    const prev = termDedup.get(key);
    if (!prev || item.score > prev.score) {
      termDedup.set(key, item);
    }
  };

  // A. Multi-channel broadcast brands (e.g., Digi Sport, Prima Sport, HBO, Antena, Pro TV)
  for (const [key, cluster] of brandClusters.entries()) {
    const score =
      cluster.count * 12 +
      cluster.boosted * 28 +
      (cluster.hasSport ? 14 : 0) +
      (cluster.count >= 2 ? 10 : 0);
    registerTerm({
      id: `brand_${key}`,
      term: cluster.label,
      kind: cluster.count >= 2 ? 'brand' : 'channel',
      subtitle:
        cluster.count === 1
          ? 'Canal Live TV'
          : `${cluster.count} canale Live TV`,
      count: cluster.count,
      score,
    });
  }

  // B. User's favorited & recently watched items (high personal relevance)
  for (const fav of favorites.slice(0, 12)) {
    const parsedName =
      fav.mediaType === 'live' ? parseChannelDisplay(fav.title).cleanName : fav.title.trim();
    if (!parsedName) continue;
    registerTerm({
      id: `fav_${fav.id}`,
      term: parsedName,
      kind: fav.mediaType === 'live' ? 'channel' : fav.mediaType === 'movie' ? 'movie' : 'series',
      subtitle:
        fav.mediaType === 'live'
          ? 'Favorit · Live TV'
          : fav.mediaType === 'movie'
          ? 'Favorit · Film'
          : 'Favorit · Serial',
      count: 1,
      score: 46,
    });
  }

  // C. Top-rated / newest movies
  const scoredMovies = movies
    .map((m) => ({
      movie: m,
      score:
        parseRatingScore(m.rating) * 4 +
        (parseYearNum(m.year) >= 2023 ? 12 : parseYearNum(m.year) >= 2020 ? 6 : 2) +
        (recentTitleSet.has(normalizeSearchText(m.title)) ? 20 : 0),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 18);

  for (const { movie, score } of scoredMovies) {
    const year = parseYearNum(movie.year);
    registerTerm({
      id: `mov_${movie.id}`,
      term: movie.title.trim(),
      kind: 'movie',
      subtitle: year ? `Film · ${year}` : `Film · ${movie.group || 'VOD'}`,
      count: 1,
      score: Math.max(18, score),
    });
  }

  // D. Top-rated / multi-season series
  const scoredSeries = series
    .map((s) => {
      const seasonCount = Object.keys(s.seasons || {}).length;
      return {
        series: s,
        seasonCount,
        score:
          parseRatingScore(s.rating) * 4 +
          Math.min(seasonCount * 3, 15) +
          (recentTitleSet.has(normalizeSearchText(s.title)) ? 20 : 0),
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 18);

  for (const { series: ser, seasonCount, score } of scoredSeries) {
    registerTerm({
      id: `ser_${ser.id}`,
      term: ser.title.trim(),
      kind: 'series',
      subtitle:
        seasonCount > 0
          ? `Serial · ${seasonCount} ${seasonCount === 1 ? 'sezon' : 'sezoane'}`
          : `Serial · ${ser.group || 'VOD'}`,
      count: 1,
      score: Math.max(18, score),
    });
  }

  // E. Live currently airing EPG program titles
  let epgAdded = 0;
  for (const [key, epg] of epgTermMap.entries()) {
    if (epgAdded >= 12) break;
    registerTerm({
      id: `epg_${key}`,
      term: epg.title,
      kind: 'epg',
      subtitle: `Acum pe ${epg.channelName}`,
      count: 1,
      score: 26,
    });
    epgAdded += 1;
  }

  // F. Top genres/categories as searchable terms too
  for (const cat of categories.slice(0, 14)) {
    registerTerm({
      id: `genre_${cat.normalizedName}`,
      term: cat.name,
      kind: 'genre',
      subtitle: `Categorie · ${cat.totalCount} rezultate`,
      count: cat.totalCount,
      score: Math.min(38, 14 + Math.log2(cat.totalCount + 1) * 5),
    });
  }

  const trendingTerms = Array.from(termDedup.values()).sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.term.localeCompare(b.term, 'ro');
  });

  return {
    trendingTerms,
    categories,
  };
}

export function filterDynamicSuggestions(
  index: LibrarySearchIndex,
  rawQuery: string,
  maxTerms = 8,
  maxCategories = 6
): {
  terms: TrendingTermItem[];
  categories: DynamicCategoryItem[];
  isFiltered: boolean;
} {
  const norm = normalizeSearchText(rawQuery);
  if (!norm) {
    return {
      terms: index.trendingTerms.slice(0, maxTerms),
      categories: index.categories.slice(0, maxCategories),
      isFiltered: false,
    };
  }

  const tokens = norm.split(' ').filter(Boolean);

  const rankTextMatch = (targetRaw: string, baseScore: number): number => {
    const target = normalizeSearchText(targetRaw);
    if (!target) return -1;
    if (target === norm) return baseScore + 200;
    if (target.startsWith(norm)) return baseScore + 120;
    if (target.includes(` ${norm}`)) return baseScore + 80;
    if (target.includes(norm)) return baseScore + 50;
    if (tokens.length > 1 && tokens.every((t) => target.includes(t))) {
      return baseScore + 35;
    }
    return -1;
  };

  const matchedTerms = index.trendingTerms
    .map((item) => {
      const termRank = rankTextMatch(item.term, item.score);
      const subRank =
        termRank < 0 ? rankTextMatch(item.subtitle, Math.floor(item.score * 0.4)) : -1;
      const best = Math.max(termRank, subRank);
      return { item, rank: best };
    })
    .filter((entry) => entry.rank >= 0)
    .sort((a, b) => b.rank - a.rank)
    .slice(0, maxTerms)
    .map((entry) => entry.item);

  const matchedCategories = index.categories
    .map((cat) => {
      const nameRank = rankTextMatch(cat.name, Math.min(60, cat.totalCount));
      const sampleRank =
        nameRank < 0
          ? Math.max(
              -1,
              ...cat.sampleTitles.map((t) => rankTextMatch(t, Math.min(30, cat.totalCount)))
            )
          : -1;
      const best = Math.max(nameRank, sampleRank);
      return { cat, rank: best };
    })
    .filter((entry) => entry.rank >= 0)
    .sort((a, b) => b.rank - a.rank)
    .slice(0, maxCategories)
    .map((entry) => entry.cat);

  return {
    terms: matchedTerms,
    categories: matchedCategories,
    isFiltered: true,
  };
}
