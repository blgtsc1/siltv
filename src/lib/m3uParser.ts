import type { ChannelItem, EpisodeItem, MovieItem, SeriesItem } from '@/types/siltv';

export interface ParseResult {
  channels: ChannelItem[];
  movies: MovieItem[];
  series: SeriesItem[];
  duplicatesIgnored: number;
  epgUrl?: string;
}

function extractAttr(line: string, attr: string): string {
  const regex = new RegExp(`${attr}=(?:"([^"]*)"|'([^']*)'|([^\\s,]*))`, 'i');
  const match = line.match(regex);
  return (match?.[1] ?? match?.[2] ?? match?.[3] ?? '').trim();
}

function stableHash(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

const SERIES_EPISODE_RE = /^(.*?)\s*(?:S(\d{1,2})\s*E(\d{1,3})|(\d{1,2})x(\d{1,3}))/i;

export function parseM3uText(
  rawText: string,
  sourceId: string,
  onProgress?: (percent: number) => void
): ParseResult {
  const text = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = text.split('\n');
  const totalLines = lines.length;

  const channels: ChannelItem[] = [];
  const movies: MovieItem[] = [];
  const seriesMap = new Map<string, SeriesItem>();
  const seenUrls = new Set<string>();
  let duplicatesIgnored = 0;

  let currentExtInf = '';
  let currentExtGrp = '';
  let channelCounter = 1;
  let epgUrl: string | undefined;

  for (let i = 0; i < totalLines; i++) {
    if (onProgress && i % 5000 === 0) {
      onProgress(Math.min(99, Math.round((i / Math.max(1, totalLines)) * 100)));
    }

    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith('#EXTM3U')) {
      const rawTvgUrl =
        extractAttr(line, 'url-tvg') ||
        extractAttr(line, 'x-tvg-url') ||
        extractAttr(line, 'tvg-url');
      if (rawTvgUrl && !epgUrl) {
        const firstUrl = rawTvgUrl.split(',')[0]?.trim();
        if (firstUrl && /^https?:\/\//i.test(firstUrl)) {
          epgUrl = firstUrl;
        }
      }
      continue;
    }

    if (line.startsWith('#EXTINF:')) {
      currentExtInf = line;
      continue;
    }

    if (line.startsWith('#EXTGRP:')) {
      currentExtGrp = line.slice(8).trim();
      continue;
    }

    if (line.startsWith('#')) {
      continue;
    }

    // Stream URL line
    if (/^(https?|rtmp|rtmps|rtsp):\/\//i.test(line)) {
      const url = line;
      if (seenUrls.has(url)) {
        duplicatesIgnored++;
        currentExtInf = '';
        currentExtGrp = '';
        continue;
      }
      seenUrls.add(url);

      const tvgId = extractAttr(currentExtInf, 'tvg-id');
      const tvgName = extractAttr(currentExtInf, 'tvg-name');
      const tvgLogo = extractAttr(currentExtInf, 'tvg-logo');
      const groupTitle = extractAttr(currentExtInf, 'group-title') || currentExtGrp || 'General';
      const chnoRaw = extractAttr(currentExtInf, 'tvg-chno');
      const catchup = extractAttr(currentExtInf, 'catchup');
      const catchupDaysRaw = extractAttr(currentExtInf, 'catchup-days');
      const catchupSource = extractAttr(currentExtInf, 'catchup-source');

      const commaIdx = currentExtInf.lastIndexOf(',');
      const title = (commaIdx >= 0 ? currentExtInf.slice(commaIdx + 1) : tvgName || 'Canal fără nume').trim() || 'Canal fără nume';

      const lowerUrl = url.toLowerCase();
      const lowerGroup = groupTitle.toLowerCase();
      const seriesMatch = title.match(SERIES_EPISODE_RE);

      const isSeries =
        Boolean(seriesMatch) ||
        lowerUrl.includes('/series/') ||
        /\b(serial|seriale|series|tv shows)\b/i.test(lowerGroup);

      const isMovie =
        !isSeries &&
        (lowerUrl.includes('/movie/') ||
          /\.(mp4|mkv|avi|mov|wmv)(\?|$)/i.test(lowerUrl) ||
          /\b(film|filme|movie|movies|vod|cinema)\b/i.test(lowerGroup));

      if (isSeries) {
        const seriesTitle = seriesMatch ? seriesMatch[1].trim() || title : title;
        const seasonNum = seriesMatch ? parseInt(seriesMatch[2] || seriesMatch[4] || '1', 10) : 1;
        const episodeNum = seriesMatch ? parseInt(seriesMatch[3] || seriesMatch[5] || '1', 10) : 1;
        const sKey = `${sourceId}_ser_${stableHash(seriesTitle.toLowerCase())}`;

        let seriesObj = seriesMap.get(sKey);
        if (!seriesObj) {
          seriesObj = {
            id: sKey,
            sourceId,
            title: seriesTitle,
            poster: tvgLogo,
            group: groupTitle,
            seasons: {},
            addedAt: Date.now(),
          };
          seriesMap.set(sKey, seriesObj);
        }
        if (!seriesObj.seasons![seasonNum]) {
          seriesObj.seasons![seasonNum] = [];
        }
        const ep: EpisodeItem = {
          id: `${sKey}_s${seasonNum}e${episodeNum}_${stableHash(url)}`,
          seasonNumber: seasonNum,
          episodeNumber: episodeNum,
          title,
          url,
          poster: tvgLogo,
        };
        seriesObj.seasons![seasonNum].push(ep);
      } else if (isMovie) {
        movies.push({
          id: `${sourceId}_mov_${stableHash(url)}`,
          sourceId,
          title,
          poster: tvgLogo,
          group: groupTitle,
          url,
          addedAt: Date.now(),
        });
      } else {
        const parsedNum = chnoRaw ? parseInt(chnoRaw, 10) : NaN;
        const num = Number.isFinite(parsedNum) && parsedNum > 0 ? parsedNum : channelCounter++;
        const catchupDays = catchupDaysRaw ? parseInt(catchupDaysRaw, 10) : undefined;
        const chIdx = channels.length + 1;
        channels.push({
          id: `${sourceId}_ch_${chIdx}_${stableHash(url)}`,
          sourceId,
          name: title,
          number: num,
          logo: tvgLogo,
          group: groupTitle,
          url,
          tvgId: tvgId || undefined,
          tvgName: tvgName || undefined,
          catchup: catchup || undefined,
          catchupDays: Number.isFinite(catchupDays) ? catchupDays : undefined,
          catchupSource: catchupSource || undefined,
          hasArchive: Boolean(catchup || catchupSource),
          isHd: /\b(hd|fhd|uhd|4k|1080p|720p)\b/i.test(title),
        });
      }

      currentExtInf = '';
      currentExtGrp = '';
    }
  }

  onProgress?.(100);
  return {
    channels,
    movies,
    series: Array.from(seriesMap.values()),
    duplicatesIgnored,
    epgUrl,
  };
}

export function parseM3uInWorker(
  rawText: string,
  sourceId: string,
  onProgress?: (percent: number) => void
): Promise<ParseResult> {
  if (typeof Worker === 'undefined') {
    return Promise.resolve(parseM3uText(rawText, sourceId, onProgress));
  }

  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/m3uWorker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (ev: MessageEvent) => {
      const msg = ev.data;
      if (msg.type === 'progress') {
        onProgress?.(msg.percent);
      } else if (msg.type === 'done') {
        worker.terminate();
        resolve(msg.result as ParseResult);
      } else if (msg.type === 'error') {
        worker.terminate();
        reject(new Error(msg.error || 'Eroare la parsarea listei M3U.'));
      }
    };
    worker.onerror = (err) => {
      worker.terminate();
      reject(new Error(err.message || 'Eroare în workerul M3U.'));
    };
    worker.postMessage({ rawText, sourceId });
  });
}

export function exportChannelsToM3u(channels: ChannelItem[], movies: MovieItem[]): string {
  const out: string[] = ['#EXTM3U'];
  for (const ch of channels) {
    const attrs = [
      ch.tvgId ? `tvg-id="${ch.tvgId}"` : '',
      ch.tvgName ? `tvg-name="${ch.tvgName}"` : '',
      ch.logo ? `tvg-logo="${ch.logo}"` : '',
      ch.number ? `tvg-chno="${ch.number}"` : '',
      ch.group ? `group-title="${ch.group}"` : '',
      ch.catchup ? `catchup="${ch.catchup}"` : '',
      ch.catchupSource ? `catchup-source="${ch.catchupSource}"` : '',
    ]
      .filter(Boolean)
      .join(' ');
    out.push(`#EXTINF:-1 ${attrs},${ch.name}`);
    out.push(ch.url);
  }
  for (const m of movies) {
    const attrs = [
      m.poster ? `tvg-logo="${m.poster}"` : '',
      m.group ? `group-title="${m.group}"` : '',
    ]
      .filter(Boolean)
      .join(' ');
    out.push(`#EXTINF:-1 ${attrs},${m.title}`);
    out.push(m.url);
  }
  return out.join('\n');
}
