import type { EpgChannelMeta, EpgProgram } from '@/types/siltv';

export interface EpgPresetSource {
  id: string;
  label: string;
  description: string;
  url: string;
}

export const DEFAULT_EPG_PRESETS: EpgPresetSource[] = [
  {
    id: 'open_epg_ro',
    label: 'EPG România (Rapid)',
    description: '~266 canale românești, încărcare rapidă',
    url: 'https://www.open-epg.com/files/romania1.xml.gz',
  },
  {
    id: 'epgshare_ro',
    label: 'EPG România (Extins)',
    description: '~370 canale RO + internaționale',
    url: 'https://epgshare01.online/epgshare01/epg_ripper_RO1.xml.gz',
  },
  {
    id: 'iptv_epg_ro',
    label: 'EPG România (Alternativ)',
    description: '~282 canale cu descrieri detaliate',
    url: 'https://iptv-epg.org/files/epg-ro.xml.gz',
  },
];

function foldDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[șş]/gi, 's')
    .replace(/[țţ]/gi, 't')
    .replace(/[ăâ]/gi, 'a')
    .replace(/[î]/gi, 'i');
}

function cleanBaseChannelText(raw: string): string {
  let s = foldDiacritics(raw).toLowerCase().trim();
  // Remove leading country/provider prefixes such as "RO:", "[RO]", "(RO)", "RO |", "ROMANIA -"
  s = s.replace(/^\s*(?:\[[a-z0-9\s_-]{1,12}\]|\([a-z0-9\s_-]{1,12}\)|(?:ro|romania|md|moldova|uk|us|de|it|es|fr|vip|raw|fhd|hd|uhd|4k)\s*[:|/-]\s*)+/gi, '');
  // Remove trailing country/domain TLD suffixes such as ".ro", ".md", ".uk", ".tv", "@hd"
  s = s.replace(/\.(?:ro|md|uk|us|de|it|es|fr|eu|com|net|org|tv)\b/gi, ' ');
  s = s.replace(/@[a-z0-9]+/gi, ' ');
  // Remove quality / technical tags
  s = s.replace(/\b(?:uhd|fhd|hd|sd|4k|8k|1080p|720p|hevc|h265|h264|50fps|60fps|raw|backup|bk|hq|lq|low|vip|ro|romania|channel|ch|plus1|\+1)\b/gi, ' ');
  return s;
}

export function normalizeChannelName(name: string): string {
  if (!name) return '';
  const cleaned = cleanBaseChannelText(name);
  return cleaned.replace(/[^a-z0-9]/g, '');
}

/**
 * Generates ranked matching keys for a channel name / tvg-id / tvg-name
 * so "RO: Pro TV HD", "ProTV.ro", "Pro TV", and "PRO TV FHD" all resolve together.
 */
export function getChannelMatchKeys(raw: string): string[] {
  if (!raw || !raw.trim()) return [];
  const keys = new Set<string>();

  const exactLower = raw.trim().toLowerCase();
  if (exactLower) keys.add(exactLower);

  const folded = foldDiacritics(raw).toLowerCase();
  const baseCleaned = cleanBaseChannelText(raw);
  const compact = baseCleaned.replace(/[^a-z0-9]/g, '');
  if (compact) keys.add(compact);

  // Variant without standalone or trailing "tv" (e.g. "protv" <-> "pro", "b1tv" <-> "b1", "romaniatv" <-> "romania")
  const withoutTvWord = baseCleaned.replace(/\btv\b/g, ' ').replace(/[^a-z0-9]/g, '');
  if (withoutTvWord && withoutTvWord.length >= 2) keys.add(withoutTvWord);

  if (compact.endsWith('tv') && compact.length >= 4) {
    keys.add(compact.slice(0, -2));
  } else if (compact.length >= 2 && !compact.endsWith('tv')) {
    keys.add(`${compact}tv`);
  }

  // Common Romanian channel aliases & punctuation variants (e.g., "Antena 3 CNN" <-> "Antena 3", "Pro Cinema" <-> "ProCinema")
  const strippedCommonSuffix = baseCleaned
    .replace(/\b(?:cnn|romania|international|intl|news|world|europe|east|central)\b/g, ' ')
    .replace(/[^a-z0-9]/g, '');
  if (strippedCommonSuffix && strippedCommonSuffix.length >= 3) {
    keys.add(strippedCommonSuffix);
  }

  // Raw alphanumeric fallback (without stripping tokens)
  const rawAlnum = folded.replace(/\.(?:ro|md|uk|us|de|eu|tv)\b/gi, '').replace(/[^a-z0-9]/g, '');
  if (rawAlnum && rawAlnum.length >= 2) keys.add(rawAlnum);

  return Array.from(keys);
}

function parseXmltvDate(raw: string): number {
  const clean = raw.trim();
  if (!clean) return 0;

  // Match YYYYMMDDHHMMSS or YYYYMMDDHHMM with optional timezone (+0200, -0600, Z, UTC, GMT)
  const m = clean.match(
    /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{4}|Z|UTC|GMT)?/i
  );
  if (!m) {
    const t = Date.parse(clean);
    return Number.isFinite(t) ? t : 0;
  }
  const [, y, mo, d, h, mi, s = '00', tzRaw] = m;
  let isoTz = 'Z';
  if (tzRaw) {
    const upper = tzRaw.toUpperCase();
    if (upper === 'Z' || upper === 'UTC' || upper === 'GMT') {
      isoTz = 'Z';
    } else if (/^[+-]\d{4}$/.test(upper)) {
      isoTz = `${upper.slice(0, 3)}:${upper.slice(3)}`;
    }
  }
  const parsed = Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${s}${isoTz}`);
  return Number.isFinite(parsed) ? parsed : 0;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function extractTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s+[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = block.match(re);
  return m ? decodeXmlEntities(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim()) : '';
}

function extractAllTags(block: string, tag: string): string[] {
  const re = new RegExp(`<${tag}(?:\\s+[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(block)) !== null) {
    const val = decodeXmlEntities(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim());
    if (val && !out.includes(val)) out.push(val);
  }
  return out;
}

function extractAttr(tagOpen: string, attr: string): string {
  const re = new RegExp(`(?:^|\\s)${attr}\\s*=\\s*["']([^"']*)["']`, 'i');
  const m = tagOpen.match(re);
  return m ? decodeXmlEntities(m[1].trim()) : '';
}

export function parseXmltvString(xml: string): {
  channels: EpgChannelMeta[];
  programs: EpgProgram[];
} {
  const channels: EpgChannelMeta[] = [];
  const allPrograms: EpgProgram[] = [];
  const windowedPrograms: EpgProgram[] = [];

  const chRegex = /<channel\s+([^>]*)>([\s\S]*?)<\/channel>/gi;
  let chMatch: RegExpExecArray | null;
  const seenChannelIds = new Set<string>();
  while ((chMatch = chRegex.exec(xml)) !== null) {
    const id = extractAttr(chMatch[1], 'id');
    if (!id || seenChannelIds.has(id)) continue;
    seenChannelIds.add(id);
    const displayNames = extractAllTags(chMatch[2], 'display-name');
    const displayName = displayNames[0] || id;
    const aliases = Array.from(new Set([id, ...displayNames]));
    const iconMatch = chMatch[2].match(/<icon\s+[^>]*src=["']([^"']*)["']/i);
    channels.push({
      id,
      displayName,
      normalizedName: normalizeChannelName(displayName),
      aliases,
      icon: iconMatch?.[1],
    });
  }

  const progRegex = /<programme\s+([^>]*)>([\s\S]*?)<\/programme>/gi;
  let pMatch: RegExpExecArray | null;
  let idx = 0;
  const now = Date.now();
  const minWindow = now - 3 * 86400_000; // Keep 3 days back for catch-up
  const maxWindow = now + 7 * 86400_000; // Keep 7 days forward
  const MAX_PROGRAMS = 120_000;

  while ((pMatch = progRegex.exec(xml)) !== null) {
    const attrs = pMatch[1];
    const body = pMatch[2];
    const channelId = extractAttr(attrs, 'channel');
    const start = parseXmltvDate(extractAttr(attrs, 'start'));
    const rawStop = parseXmltvDate(extractAttr(attrs, 'stop'));
    const stop = rawStop && rawStop > start ? rawStop : start ? start + 3600_000 : 0;
    if (!channelId || !start || !stop) continue;

    const title = extractTag(body, 'title') || 'Program fără titlu';
    const description = extractTag(body, 'desc');
    const category = extractTag(body, 'category');

    const prog: EpgProgram = {
      id: `${channelId}_${start}_${idx++}`,
      channelId,
      title,
      description: description || undefined,
      start,
      stop,
      category: category || undefined,
    };

    if (stop >= minWindow && start <= maxWindow) {
      if (windowedPrograms.length < MAX_PROGRAMS) {
        windowedPrograms.push(prog);
      }
    } else if (allPrograms.length < 40_000) {
      allPrograms.push(prog);
    }
  }

  // If the feed has valid programs within the current window, use those;
  // otherwise keep parsed programs so timezone/date shifts never yield an empty guide.
  const programs = windowedPrograms.length > 0 ? windowedPrograms : allPrograms;
  return { channels, programs };
}

export async function decompressGzipIfNeeded(buffer: ArrayBuffer, _urlOrName = ''): Promise<string> {
  const bytes = new Uint8Array(buffer);
  // Check actual gzip magic bytes (0x1f 0x8b) instead of trusting the .gz filename,
  // because proxies/servers often transparently gunzip before sending the response.
  const isGzipMagic = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (isGzipMagic) {
    if (typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('gzip');
      const stream = new Blob([buffer]).stream().pipeThrough(ds);
      return await new Response(stream).text();
    }
    throw new Error('Browserul nu suportă decomprimarea .xml.gz.');
  }
  return new TextDecoder('utf-8').decode(bytes);
}

export function parseXmltvInWorker(xml: string): Promise<{
  channels: EpgChannelMeta[];
  programs: EpgProgram[];
}> {
  if (typeof Worker === 'undefined') {
    return Promise.resolve(parseXmltvString(xml));
  }
  return new Promise((resolve) => {
    try {
      const worker = new Worker(new URL('../workers/epgWorker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = (ev: MessageEvent) => {
        const msg = ev.data;
        if (msg.type === 'done') {
          worker.terminate();
          resolve(msg.result);
        } else if (msg.type === 'error') {
          worker.terminate();
          resolve(parseXmltvString(xml));
        }
      };
      worker.onerror = () => {
        worker.terminate();
        resolve(parseXmltvString(xml));
      };
      worker.postMessage({ xml });
    } catch {
      resolve(parseXmltvString(xml));
    }
  });
}
