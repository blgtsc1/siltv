import type { ChannelItem, DefaultChannelData } from '@/types/siltv';

export const CANONICAL_CHANNEL_GENRES = [
  'Știri',
  'Filme',
  'Sport',
  'General',
  'Copii & Desene',
  'Documentare',
  'Muzică',
  'Altele',
] as const;

export type CanonicalChannelGenre = (typeof CANONICAL_CHANNEL_GENRES)[number];

const GENRE_ORDER_MAP: Record<string, number> = CANONICAL_CHANNEL_GENRES.reduce(
  (acc, genre, idx) => {
    acc[genre] = idx;
    return acc;
  },
  {} as Record<string, number>
);

const QUALITY_AND_META_TAGS_REGEX =
  /\s*[[(]\s*(2160p|1440p|1080p|1080i|720p|576p|576i|540p|480p|360p|240p|4k|uhd|fhd|hd|sd|hevc|h265|h\.265|geo-?blocked|not\s*24\s*\/\s*7|backup|bak|alt|ro|md|romania|moldova)\s*[\])]/gi;

const PREFIX_TAG_REGEX = /^(ro|md|romania|moldova|vip|fhd|uhd|hd|sd|4k)\s*[:|\-\u2022/]\s*/i;
const SUFFIX_QUALITY_REGEX = /\b(2160p|1440p|1080p|1080i|720p|576p|576i|540p|480p|4k|uhd|fhd|full\s*hd|hd|sd|hevc|h265|backup|alt|ro|romania)\b/gi;

function stripDiacritics(input: string): string {
  return String(input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Normalizes a stream URL for reliable duplicate detection.
 */
export function normalizeChannelUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    parsed.hostname = parsed.hostname.toLowerCase();
    // Strip harmless cache-buster params while preserving auth/stream tokens
    for (const k of ['_t', 'nocache', 'cb', 'rnd']) {
      parsed.searchParams.delete(k);
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    const qs = parsed.searchParams.toString();
    return `${parsed.protocol}//${parsed.host}${cleanPath}${qs ? `?${qs}` : ''}`;
  } catch {
    return trimmed.toLowerCase().replace(/\/+$/, '');
  }
}

/**
 * Produces a canonical comparison key from a channel's display name so that
 * "Pro TV (1080p)", "RO: PRO TV HD", and "Pro TV [720p]" resolve to the same key ("protv").
 */
export function normalizeChannelNameKey(rawName: string): string {
  let cleaned = stripDiacritics(rawName || '');
  cleaned = cleaned.replace(QUALITY_AND_META_TAGS_REGEX, ' ');
  cleaned = cleaned.replace(PREFIX_TAG_REGEX, '');
  cleaned = cleaned.replace(SUFFIX_QUALITY_REGEX, ' ');
  cleaned = cleaned
    .replace(/&/g, ' and ')
    .replace(/\+/g, ' plus ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  // Remove spaces for tight matching (e.g., "Digi 24" === "Digi24", "Pro TV" === "ProTV")
  return cleaned.replace(/\s+/g, '');
}

/**
 * Scores a channel record so deduplication always keeps the cleanest, highest-quality entry.
 */
export function scoreChannelQuality(ch: {
  name?: string;
  url?: string;
  logo?: string;
  epgId?: string;
  tvgId?: string;
  enabled?: boolean;
  isHd?: boolean;
}): number {
  let score = 0;
  if (ch.enabled !== false) score += 100;
  const rawName = String(ch.name || '');
  const lowerName = rawName.toLowerCase();
  if (ch.isHd || /\b(2160p|4k|uhd)\b/.test(lowerName)) score += 35;
  else if (/\b(1080p|1080i|fhd|full\s*hd)\b/.test(lowerName)) score += 30;
  else if (/\b(720p|hd)\b/.test(lowerName)) score += 20;
  else if (/\b(576p|576i|540p|480p|sd)\b/.test(lowerName)) score += 5;

  if (/not\s*24\s*\/\s*7|geo-?blocked|backup|offline/i.test(lowerName)) score -= 25;
  if (ch.logo && ch.logo.trim()) score += 15;
  if ((ch.epgId && ch.epgId.trim()) || (ch.tvgId && ch.tvgId.trim())) score += 12;
  if (String(ch.url || '').trim().startsWith('https://')) score += 5;
  return score;
}

const SPORT_NAME_PATTERN =
  /(?:\b|^)(digi\s*sport\s*[0-9]*|digisport\s*[0-9]*|digi\s*sp\s*[0-9]+|ds\s*[1-4]\b|prima\s*sport\s*[0-9]*|primasport\s*[0-9]*|orange\s*sport\s*[0-9]*|orangesport\s*[0-9]*|telekom\s*sport\s*[0-9]*|look\s*sport\s*[0-9]*|looksport\s*[0-9]*|dolce\s*sport\s*[0-9]*|euro\s*sport\s*[0-9]*|eurosport\s*[0-9]*|pro\s*arena|proarena|sport\s*extra|sport\.?ro|fight\s*box|fightbox|fast\s*(&|and)?\s*fun\s*box|extreme\s*sport|motorvision|motorsport|formula\s*1|\bf1\b|sport\s*tv\s*[0-9]*|sport\s*[0-9]*\b|fotbal|football|soccer|espn\s*[0-9]*|sky\s*sport\s*[0-9]*|bein\s*sport\s*[0-9]*|dazn\s*[0-9]*|nba|nfl|nhl|golf|tennis|wrc|ufc|boxing|kombat|arena\s*sport\s*[0-9]*|match\s*tv|setanta|viasat\s*sport|canal\s*sport|polsat\s*sport|nova\s*sport|super\s*sport|bt\s*sport|tnt\s*sport|eleven\s*sport)/i;

const DIGI_SPORT_CHANNEL_PATTERN =
  /(?:\b|^)(digi\s*sport|digisport|digi\s*sp)(?:\s*[0-9]+|\s*4k|\s*hd|\b)/i;

export function isDigiSportChannel(ch: Pick<ChannelItem, 'name'>): boolean {
  return DIGI_SPORT_CHANNEL_PATTERN.test(stripDiacritics(ch.name || ''));
}

export function sortDigiSportChannels<T extends Pick<ChannelItem, 'name'>>(list: T[]): T[] {
  const rankOf = (name: string) => {
    const normalized = stripDiacritics(name).toLowerCase();
    const numMatch = normalized.match(/digi\s*(?:sport|sp)\s*([1-9])/);
    if (numMatch) {
      const n = Number(numMatch[1]);
      const is4k = /(4k|uhd)/.test(normalized) ? 0.5 : 0;
      return n * 10 + is4k;
    }
    if (/(4k|uhd)/.test(normalized)) return 50;
    return 90;
  };
  return [...list].sort((a, b) => {
    const diff = rankOf(a.name) - rankOf(b.name);
    if (diff !== 0) return diff;
    return a.name.localeCompare(b.name, 'ro', { numeric: true });
  });
}

const NEWS_NAME_PATTERN =
  /\b(digi\s*24|antena\s*3|romania\s*tv|realitatea|b1\s*tv|euronews|prima\s*news|aleph\s*news|tvr\s*info|profit\s*news|metropola\s*tv|cnn|bbc\s*(world\s*)?news|sky\s*news|france\s*24|al\s*jazeera|deutsche\s*welle|\bdw\b|bloomberg|cnbc|fox\s*news|msnbc|n24|news\s*romania|canal\s*33|tv\s*info|publika|jurnal\s*tv|stiri|news)\b/i;

const MOVIES_NAME_PATTERN =
  /\b(hbo|cinemax|pro\s*cinema|filmbox|film\s*box|film\s*now|film\s*cafe|cinemaraton|cinewow|cine\s*wow|viasat\s*kino|nostalgia\s*tv|axn|amc|diva|epic\s*drama|comedy\s*central|warner\s*tv|paramount|tv\s*1000|tv1000|tnt|syfy|sci\s*fi|bollywood|cinema|movie|movies|film\s*plus|film\s*hd|film\s*tv|filme|serial|seriale|drama|thriller|horror|action\s*tv|hollywood|star\s*movies|fox\s*movies|tcm|arte\s*cinema|studiocanal|canal\s*plus\s*cinema|romania\s*film|classic\s*film|cine\s*plus)\b/i;

const KIDS_NAME_PATTERN =
  /\b(disney|cartoon\s*network|cartoonito|boomerang|nickelodeon|nick\s*jr|nicktoons|teennick|minimax|jim\s*jam|jimjam|duck\s*tv|da\s*vinci|tralala|tra\s*la\s*la|fix\s*(&|and)?\s*foxi|baby\s*tv|babytv|gulli|pikaboo|kids|copii|desene|cartoon|animat|junior|looloo|super\s*rtl|kika|ti\s*ji|tiji)\b/i;

const DOCUMENTARY_NAME_PATTERN =
  /\b(discovery|national\s*geographic|nat\s*geo|history|viasat\s*(history|explore|nature)|animal\s*planet|bbc\s*earth|love\s*nature|digi\s*(world|life|animal)|travel\s*(channel|mix)|crime\s*(\+|and)?\s*investigation|investigation\s*discovery|\bid\s*hd|\bid\s*tv|docubox|docu\s*box|hgtv|tlc|food\s*network|tv\s*paprika|paprika|cbs\s*reality|agro\s*tv|fishing|hunting|nautical|documentar|documentary|science|wildlife|planet\s*earth|curiosity|odyssey|planete|arte|spektrum|explora)\b/i;

const MUSIC_NAME_PATTERN =
  /\b(kiss\s*tv|utv|u\s*tv|zu\s*tv|music\s*channel|1\s*music|magic\s*tv|mtv|vh1|hit\s*music|rock\s*tv|mooz|etno\s*tv|\betno\b|taraf|favorit\s*tv|hora\s*tv|inedit\s*tv|popular\s*tv|folclor|mezzo|stingray|trace|deluxe\s*music|atomic\s*tv|manele|muzic|music|radio\s*tv|party\s*tv|disco|hits\s*tv|dance\s*tv|jazz\s*tv|classica)\b/i;

const GENERAL_NAME_PATTERN =
  /\b(pro\s*tv|protv|antena\s*1|antena\s*stars|kanal\s*d|prima\s*tv|prima\s*world|prima\s*comedy|tvr\s*[123i]|tvr\s*cultural|tvr\s*folclor|tvr\s*international|national\s*tv|national\s*24|n24\s*plus|acasa|happy\s*channel|pro\s*gold|pro\s*2|moldova\s*1|moldova\s*2|prime\s*tv|pro\s*tv\s*chisinau|tv8|canal\s*2|canal\s*3|tv\s*romania|b1|etv|a7\s*tv|senso|gold\s*tv)\b/i;

const SPORT_GROUP_PATTERN = /(sport|fotbal|football|arena|racing|motor|digi\s*sport|digisport)/i;
const NEWS_GROUP_PATTERN = /(stiri|news|info|actualitat|jurnal|presa|economic)/i;
const MOVIES_GROUP_PATTERN = /(film|cinema|movie|vod|serial|drama|comedie|actiune)/i;
const KIDS_GROUP_PATTERN = /(copii|desen|kids|cartoon|animat|junior|familie|family)/i;
const DOC_GROUP_PATTERN = /(documentar|docu|stiinta|natura|science|nature|history|istorie|travel|culinar|lifestyle|discovery)/i;
const MUSIC_GROUP_PATTERN = /(muzic|music|folclor|popular|manele|radio|hit|concert)/i;
const GENERAL_GROUP_PATTERN = /(general|generalist|divertisment|entertainment|national|romania|moldova|principale|main)/i;

/**
 * Returns the canonical genre matched strictly from a channel's display name,
 * or null if the channel name does not match a known brand/keyword.
 */
export function classifyChannelGenreByName(name: string): CanonicalChannelGenre | null {
  const cleanName = stripDiacritics(name || '');
  if (!cleanName) return null;

  // Sport first so Digi Sport / Prima Sport / Orange Sport / Eurosport never fall elsewhere
  if (SPORT_NAME_PATTERN.test(cleanName)) return 'Sport';
  if (NEWS_NAME_PATTERN.test(cleanName)) return 'Știri';
  if (MOVIES_NAME_PATTERN.test(cleanName)) return 'Filme';
  if (KIDS_NAME_PATTERN.test(cleanName)) return 'Copii & Desene';
  if (DOCUMENTARY_NAME_PATTERN.test(cleanName)) return 'Documentare';
  if (MUSIC_NAME_PATTERN.test(cleanName)) return 'Muzică';
  if (GENERAL_NAME_PATTERN.test(cleanName)) return 'General';
  return null;
}

/**
 * Classifies any Live TV channel into one of the clean canonical Romanian genres:
 * Știri, Filme, Sport, General, Copii & Desene, Documentare, Muzică, Altele.
 * Channel name signals take precedence over messy/generic M3U group names.
 */
export function classifyChannelGenre(
  name: string,
  currentGroup?: string
): CanonicalChannelGenre {
  // 1. Primary signal: well-known channel name matching
  const byName = classifyChannelGenreByName(name);
  if (byName) return byName;

  // 2. Secondary signal: group metadata if descriptive
  const cleanGroup = stripDiacritics(currentGroup || '');
  if (cleanGroup) {
    if (SPORT_GROUP_PATTERN.test(cleanGroup)) return 'Sport';
    if (NEWS_GROUP_PATTERN.test(cleanGroup)) return 'Știri';
    if (MOVIES_GROUP_PATTERN.test(cleanGroup)) return 'Filme';
    if (KIDS_GROUP_PATTERN.test(cleanGroup)) return 'Copii & Desene';
    if (DOC_GROUP_PATTERN.test(cleanGroup)) return 'Documentare';
    if (MUSIC_GROUP_PATTERN.test(cleanGroup)) return 'Muzică';
    if (GENERAL_GROUP_PATTERN.test(cleanGroup)) return 'General';
  }

  return 'Altele';
}

export function isCanonicalGenre(group?: string): group is CanonicalChannelGenre {
  return Boolean(group && Object.prototype.hasOwnProperty.call(GENRE_ORDER_MAP, group));
}

export function getGenreSortOrder(group?: string): number {
  if (group && Object.prototype.hasOwnProperty.call(GENRE_ORDER_MAP, group)) {
    return GENRE_ORDER_MAP[group];
  }
  return CANONICAL_CHANNEL_GENRES.length;
}

export interface DuplicateChannelInfo {
  channel: DefaultChannelData;
  duplicateOfId: string;
  duplicateOfName: string;
  reason: 'URL duplicat' | 'Nume duplicat';
}

export interface ChannelCatalogAnalysis {
  kept: Array<DefaultChannelData & { targetGenre: CanonicalChannelGenre; targetOrder: number; targetNumber: number }>;
  duplicates: DuplicateChannelInfo[];
  reclassifiedCount: number;
  needsReorder: boolean;
  genreCounts: Array<{ genre: CanonicalChannelGenre; count: number }>;
}

/**
 * Analyzes Firestore `defaultChannels` to identify all duplicate entries (by normalized URL
 * or normalized channel name) and computes the clean genre-organized order.
 */
export function analyzeDefaultChannels(channels: DefaultChannelData[]): ChannelCatalogAnalysis {
  // Sort candidates best-first so the strongest version of every channel wins
  const ranked = [...channels].sort((a, b) => {
    const scoreDiff = scoreChannelQuality(b) - scoreChannelQuality(a);
    if (scoreDiff !== 0) return scoreDiff;
    return (a.order ?? 0) - (b.order ?? 0);
  });

  const keptByUrl = new Map<string, DefaultChannelData>();
  const keptByName = new Map<string, DefaultChannelData>();
  const uniqueRaw: DefaultChannelData[] = [];
  const duplicates: DuplicateChannelInfo[] = [];

  for (const ch of ranked) {
    const normUrl = normalizeChannelUrl(ch.url);
    const normName = normalizeChannelNameKey(ch.name);

    const existingUrlMatch = normUrl ? keptByUrl.get(normUrl) : undefined;
    if (existingUrlMatch) {
      duplicates.push({
        channel: ch,
        duplicateOfId: existingUrlMatch.id,
        duplicateOfName: existingUrlMatch.name,
        reason: 'URL duplicat',
      });
      continue;
    }

    const existingNameMatch = normName.length >= 2 ? keptByName.get(normName) : undefined;
    if (existingNameMatch) {
      duplicates.push({
        channel: ch,
        duplicateOfId: existingNameMatch.id,
        duplicateOfName: existingNameMatch.name,
        reason: 'Nume duplicat',
      });
      continue;
    }

    uniqueRaw.push(ch);
    if (normUrl) keptByUrl.set(normUrl, ch);
    if (normName.length >= 2) keptByName.set(normName, ch);
  }

  // Classify every kept channel into its canonical Romanian genre
  const withGenres = uniqueRaw.map((ch) => ({
    ...ch,
    targetGenre: classifyChannelGenre(ch.name, ch.group),
  }));

  // Sort by Genre order -> Channel name (Romanian locale)
  withGenres.sort((a, b) => {
    const gDiff = getGenreSortOrder(a.targetGenre) - getGenreSortOrder(b.targetGenre);
    if (gDiff !== 0) return gDiff;
    return a.name.localeCompare(b.name, 'ro', { sensitivity: 'base', numeric: true });
  });

  let reclassifiedCount = 0;
  let needsReorder = false;
  const countsMap = new Map<CanonicalChannelGenre, number>();
  for (const g of CANONICAL_CHANNEL_GENRES) countsMap.set(g, 0);

  const kept = withGenres.map((item, idx) => {
    if (item.group !== item.targetGenre) reclassifiedCount++;
    if (item.order !== idx || item.number !== idx + 1) needsReorder = true;
    countsMap.set(item.targetGenre, (countsMap.get(item.targetGenre) || 0) + 1);
    return {
      ...item,
      targetOrder: idx,
      targetNumber: idx + 1,
    };
  });

  const genreCounts = CANONICAL_CHANNEL_GENRES.map((genre) => ({
    genre,
    count: countsMap.get(genre) || 0,
  }));

  return {
    kept,
    duplicates,
    reclassifiedCount,
    needsReorder,
    genreCounts,
  };
}

/**
 * Runtime deduplication & genre normalization for Live TV playback lists
 * (keeps user experience clean immediately, even before Firestore cleanup runs).
 */
export function deduplicateAndOrganizeRuntimeChannels(channels: ChannelItem[]): ChannelItem[] {
  if (channels.length === 0) return [];

  const ranked = [...channels].sort((a, b) => {
    const scoreDiff = scoreChannelQuality(b) - scoreChannelQuality(a);
    if (scoreDiff !== 0) return scoreDiff;
    return (a.number ?? 0) - (b.number ?? 0);
  });

  const seenUrls = new Set<string>();
  const seenNames = new Set<string>();
  const unique: ChannelItem[] = [];

  for (const ch of ranked) {
    const normUrl = normalizeChannelUrl(ch.url);
    const normName = normalizeChannelNameKey(ch.name);

    if (normUrl && seenUrls.has(normUrl)) continue;
    if (normName.length >= 2 && seenNames.has(normName)) continue;

    if (normUrl) seenUrls.add(normUrl);
    if (normName.length >= 2) seenNames.add(normName);

    const byName = classifyChannelGenreByName(ch.name);
    const normalizedGroup =
      byName ||
      (isCanonicalGenre(ch.group) ? ch.group : classifyChannelGenre(ch.name, ch.group));

    unique.push(
      normalizedGroup === ch.group ? ch : { ...ch, group: normalizedGroup }
    );
  }

  // Sort cleanly by genre order, then alphabetically by name
  unique.sort((a, b) => {
    const gDiff = getGenreSortOrder(a.group) - getGenreSortOrder(b.group);
    if (gDiff !== 0) return gDiff;
    return a.name.localeCompare(b.name, 'ro', { sensitivity: 'base', numeric: true });
  });

  return unique.map((ch, idx) => ({
    ...ch,
    number: idx + 1,
  }));
}
