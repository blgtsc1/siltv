export interface ParsedChannelDisplay {
  cleanName: string;
  qualityBadge: 'HD' | 'SD' | null;
  not247: boolean;
}

const QUALITY_REGEX = /\s*[[(]\s*(2160p|1440p|1080p|1080i|720p|576p|576i|540p|480p|480i|360p|240p|4k|uhd|fhd|hd|sd)\s*[\])]/gi;
const NOT_247_REGEX = /\s*[[(]\s*not\s*24\s*\/\s*7\s*[\])]/gi;

/**
 * Pure display-only parser for channel names.
 * Never mutates source channel objects; extracts quality ("HD" / "SD") and
 * "[Not 24/7]" markers into structured badge metadata.
 */
export function parseChannelDisplay(rawName: string): ParsedChannelDisplay {
  const original = (rawName || '').trim();
  if (!original) {
    return { cleanName: '', qualityBadge: null, not247: false };
  }

  let qualityBadge: 'HD' | 'SD' | null = null;
  let not247 = false;

  let cleaned = original.replace(NOT_247_REGEX, () => {
    not247 = true;
    return '';
  });

  cleaned = cleaned.replace(QUALITY_REGEX, (_match, token: string) => {
    const t = token.toLowerCase();
    if (
      t === '2160p' ||
      t === '1440p' ||
      t === '1080p' ||
      t === '1080i' ||
      t === '720p' ||
      t === '4k' ||
      t === 'uhd' ||
      t === 'fhd' ||
      t === 'hd'
    ) {
      qualityBadge = 'HD';
    } else if (!qualityBadge) {
      qualityBadge = 'SD';
    }
    return '';
  });

  cleaned = cleaned
    .replace(/\s{2,}/g, ' ')
    .replace(/[\s\-|·]+$/, '')
    .trim();

  return {
    cleanName: cleaned || original,
    qualityBadge,
    not247,
  };
}

export function formatClockRange(startMs: number, stopMs: number): string {
  const fmt = (ms: number) =>
    new Date(ms).toLocaleTimeString('ro-RO', {
      hour: '2-digit',
      minute: '2-digit',
    });
  return `${fmt(startMs)} – ${fmt(stopMs)}`;
}

export function getProgramProgressPct(startMs: number, stopMs: number): number {
  if (!stopMs || stopMs <= startMs) return 0;
  const now = Date.now();
  return Math.min(100, Math.max(0, Math.round(((now - startMs) / (stopMs - startMs)) * 100)));
}

export type HomeCategoryChip = 'Toate' | 'Știri' | 'Sport' | 'Filme' | 'Copii' | 'Muzică';

export const HOME_CATEGORY_CHIPS: HomeCategoryChip[] = [
  'Toate',
  'Știri',
  'Sport',
  'Filme',
  'Copii',
  'Muzică',
];

function stripDiacritics(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Maps a channel's group/name metadata to one of the standard Home category chips
 * when applicable, returning null if it does not match a specific curated category.
 */
export function matchHomeChannelCategory(group?: string): Exclude<HomeCategoryChip, 'Toate'> | null {
  const g = stripDiacritics((group || '').trim());
  if (!g) return null;

  if (/(sport|fotbal|arena|digi\s*sport|digisport|prima\s*sport|primasport|orange\s*sport|orangesport|look\s*sport|pro\s*arena|eurosport)/.test(g)) {
    return 'Sport';
  }
  if (/(stiri|news|info|actualitat|jurnal)/.test(g)) return 'Știri';
  if (/(film|cinema|movie|vod|hbo|cinemax|axn|diva|serial)/.test(g)) return 'Filme';
  if (/(copii|desen|kids|cartoon|animat|junior|disney|nick|boomerang|minimax)/.test(g)) {
    return 'Copii';
  }
  if (/(muzic|music|hit|radio|kiss|zu tv|utv|mtv|manele|popular|folclor|etno)/.test(g)) {
    return 'Muzică';
  }
  return null;
}
