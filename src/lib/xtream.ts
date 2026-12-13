import type {
  ChannelItem,
  EpisodeItem,
  MovieItem,
  SeriesItem,
  XtreamAccountInfo,
} from '@/types/siltv';
import { buildProxyUrl } from '@/lib/hlsHelper';

export interface XtreamCredentials {
  server: string;
  username: string;
  password: string;
}

function normalizeServer(server: string): string {
  return server.trim().replace(/\/+$/, '');
}

async function xtreamFetchJson<T>(
  url: string,
  authToken: string | null,
  useProxy = true
): Promise<T> {
  const fetchUrl = useProxy ? buildProxyUrl(url, authToken) : url;
  const res = await fetch(fetchUrl);
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new Error('Autentificare respinsă de serverul Xtream sau cont neaprobat.');
    }
    throw new Error(`Eroare server Xtream (HTTP ${res.status}).`);
  }
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error('Răspuns invalid de la serverul Xtream (nu este JSON).');
  }
}

function apiUrl(creds: XtreamCredentials, action?: string, extra: Record<string, string> = {}): string {
  const base = normalizeServer(creds.server);
  const params = new URLSearchParams({
    username: creds.username,
    password: creds.password,
    ...extra,
  });
  if (action) params.set('action', action);
  return `${base}/player_api.php?${params.toString()}`;
}

export async function xtreamLogin(
  creds: XtreamCredentials,
  authToken: string | null
): Promise<XtreamAccountInfo> {
  const data = await xtreamFetchJson<{
    user_info?: {
      auth?: number;
      status?: string;
      exp_date?: string | null;
      active_cons?: string;
      max_connections?: string;
      is_trial?: string;
    };
  }>(apiUrl(creds), authToken);

  if (!data.user_info || data.user_info.auth === 0) {
    throw new Error('Autentificare greșită: utilizator sau parolă incorectă.');
  }
  if (data.user_info.status && data.user_info.status.toLowerCase() === 'expired') {
    throw new Error('Contul Xtream este expirat.');
  }
  if (data.user_info.status && data.user_info.status.toLowerCase() === 'disabled') {
    throw new Error('Contul Xtream este dezactivat.');
  }

  return {
    status: data.user_info.status,
    expDate: data.user_info.exp_date || undefined,
    activeCons: data.user_info.active_cons,
    maxCons: data.user_info.max_connections,
    isTrial: data.user_info.is_trial,
  };
}

export async function xtreamLoadCatalog(
  creds: XtreamCredentials,
  sourceId: string,
  authToken: string | null
): Promise<{
  accountInfo: XtreamAccountInfo;
  channels: ChannelItem[];
  movies: MovieItem[];
  series: SeriesItem[];
}> {
  const base = normalizeServer(creds.server);
  const accountInfo = await xtreamLogin(creds, authToken);

  const [liveCats, liveStreams, vodCats, vodStreams, seriesCats, seriesList] = await Promise.all([
    xtreamFetchJson<Array<{ category_id: string; category_name: string }>>(
      apiUrl(creds, 'get_live_categories'),
      authToken
    ).catch(() => []),
    xtreamFetchJson<Array<Record<string, any>>>(
      apiUrl(creds, 'get_live_streams'),
      authToken
    ).catch(() => []),
    xtreamFetchJson<Array<{ category_id: string; category_name: string }>>(
      apiUrl(creds, 'get_vod_categories'),
      authToken
    ).catch(() => []),
    xtreamFetchJson<Array<Record<string, any>>>(
      apiUrl(creds, 'get_vod_streams'),
      authToken
    ).catch(() => []),
    xtreamFetchJson<Array<{ category_id: string; category_name: string }>>(
      apiUrl(creds, 'get_series_categories'),
      authToken
    ).catch(() => []),
    xtreamFetchJson<Array<Record<string, any>>>(
      apiUrl(creds, 'get_series'),
      authToken
    ).catch(() => []),
  ]);

  const liveCatMap = new Map(liveCats.map((c) => [String(c.category_id), c.category_name]));
  const vodCatMap = new Map(vodCats.map((c) => [String(c.category_id), c.category_name]));
  const seriesCatMap = new Map(seriesCats.map((c) => [String(c.category_id), c.category_name]));

  const channels: ChannelItem[] = liveStreams.map((s, idx) => {
    const streamId = String(s.stream_id || idx + 1);
    const name = String(s.name || `Canal ${idx + 1}`);
    return {
      id: `${sourceId}_xt_ch_${streamId}`,
      sourceId,
      name,
      number: Number(s.num) || idx + 1,
      logo: String(s.stream_icon || ''),
      group: liveCatMap.get(String(s.category_id)) || 'Live TV',
      url: `${base}/live/${encodeURIComponent(creds.username)}/${encodeURIComponent(creds.password)}/${streamId}.m3u8`,
      tvgId: s.epg_channel_id ? String(s.epg_channel_id) : undefined,
      streamId,
      hasArchive: Number(s.tv_archive) === 1,
      catchupDays: Number(s.tv_archive_duration) || undefined,
      isHd: /\b(hd|fhd|uhd|4k)\b/i.test(name),
    };
  });

  const movies: MovieItem[] = vodStreams.map((m, idx) => {
    const streamId = String(m.stream_id || idx + 1);
    const ext = String(m.container_extension || 'mp4');
    return {
      id: `${sourceId}_xt_mov_${streamId}`,
      sourceId,
      title: String(m.name || `Film ${idx + 1}`),
      poster: String(m.stream_icon || ''),
      group: vodCatMap.get(String(m.category_id)) || 'Filme',
      url: `${base}/movie/${encodeURIComponent(creds.username)}/${encodeURIComponent(creds.password)}/${streamId}.${ext}`,
      rating: m.rating ? String(m.rating) : undefined,
      streamId,
      containerExt: ext,
      addedAt: m.added ? Number(m.added) * 1000 : Date.now(),
    };
  });

  const series: SeriesItem[] = seriesList.map((sr, idx) => {
    const seriesId = String(sr.series_id || idx + 1);
    return {
      id: `${sourceId}_xt_ser_${seriesId}`,
      sourceId,
      title: String(sr.name || `Serial ${idx + 1}`),
      poster: String(sr.cover || ''),
      group: seriesCatMap.get(String(sr.category_id)) || 'Seriale',
      year: sr.releaseDate ? String(sr.releaseDate).slice(0, 4) : undefined,
      rating: sr.rating ? String(sr.rating) : undefined,
      genre: sr.genre ? String(sr.genre) : undefined,
      plot: sr.plot ? String(sr.plot) : undefined,
      cast: sr.cast ? String(sr.cast) : undefined,
      trailerUrl: sr.youtube_trailer ? String(sr.youtube_trailer) : undefined,
      seriesId,
      addedAt: sr.last_modified ? Number(sr.last_modified) * 1000 : Date.now(),
    };
  });

  return { accountInfo, channels, movies, series };
}

export async function xtreamGetVodInfo(
  creds: XtreamCredentials,
  vodId: string,
  authToken: string | null
): Promise<Partial<MovieItem>> {
  const data = await xtreamFetchJson<{ info?: Record<string, any> }>(
    apiUrl(creds, 'get_vod_info', { vod_id: vodId }),
    authToken
  );
  const info = data.info || {};
  return {
    plot: info.plot || info.description,
    cast: info.cast || info.actors,
    director: info.director,
    genre: info.genre,
    duration: info.duration,
    year: info.releasedate ? String(info.releasedate).slice(0, 4) : undefined,
    rating: info.rating ? String(info.rating) : undefined,
    trailerUrl: info.youtube_trailer,
  };
}

export async function xtreamGetSeriesInfo(
  creds: XtreamCredentials,
  seriesId: string,
  authToken: string | null
): Promise<{ info: Partial<SeriesItem>; seasons: Record<number, EpisodeItem[]> }> {
  const base = normalizeServer(creds.server);
  const data = await xtreamFetchJson<{
    info?: Record<string, any>;
    episodes?: Record<string, Array<Record<string, any>>>;
  }>(apiUrl(creds, 'get_series_info', { series_id: seriesId }), authToken);

  const info = data.info || {};
  const seasons: Record<number, EpisodeItem[]> = {};

  if (data.episodes) {
    for (const [seasonKey, eps] of Object.entries(data.episodes)) {
      const sNum = parseInt(seasonKey, 10) || 1;
      seasons[sNum] = (eps || []).map((ep, idx) => {
        const epId = String(ep.id || idx + 1);
        const ext = String(ep.container_extension || 'mp4');
        return {
          id: epId,
          seasonNumber: sNum,
          episodeNumber: Number(ep.episode_num) || idx + 1,
          title: String(ep.title || `Episodul ${idx + 1}`),
          url: `${base}/series/${encodeURIComponent(creds.username)}/${encodeURIComponent(creds.password)}/${epId}.${ext}`,
          duration: ep.info?.duration ? String(ep.info.duration) : undefined,
          plot: ep.info?.plot ? String(ep.info.plot) : undefined,
          poster: ep.info?.movie_image ? String(ep.info.movie_image) : undefined,
          containerExt: ext,
        };
      });
    }
  }

  return {
    info: {
      plot: info.plot,
      cast: info.cast,
      genre: info.genre,
      rating: info.rating ? String(info.rating) : undefined,
      year: info.releaseDate ? String(info.releaseDate).slice(0, 4) : undefined,
      trailerUrl: info.youtube_trailer,
    },
    seasons,
  };
}

export function xtreamXmltvUrl(creds: XtreamCredentials): string {
  const base = normalizeServer(creds.server);
  return `${base}/xmltv.php?username=${encodeURIComponent(creds.username)}&password=${encodeURIComponent(creds.password)}`;
}

export async function xtreamGetShortEpg(
  creds: XtreamCredentials,
  streamId: string,
  authToken: string | null
): Promise<Array<{ id: string; title: string; description: string; start: number; stop: number }>> {
  const data = await xtreamFetchJson<{ epg_listings?: Array<Record<string, any>> }>(
    apiUrl(creds, 'get_short_epg', { stream_id: streamId, limit: '6' }),
    authToken
  ).catch(() => ({ epg_listings: [] }));

  return (data.epg_listings || []).map((p, idx) => ({
    id: String(p.id || idx),
    title: decodeBase64Safe(String(p.title || '')),
    description: decodeBase64Safe(String(p.description || '')),
    start: Number(p.start_timestamp || 0) * 1000,
    stop: Number(p.stop_timestamp || 0) * 1000,
  }));
}

function decodeBase64Safe(str: string): string {
  try {
    if (!str) return '';
    return decodeURIComponent(escape(atob(str)));
  } catch {
    return str;
  }
}
