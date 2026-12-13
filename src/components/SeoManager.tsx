import React, { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { doc, getDoc } from 'firebase/firestore';
import { useAppConfig } from '@/contexts/AppConfigContext';
import { useMedia } from '@/contexts/MediaContext';
import { isDigiSportChannel, sortDigiSportChannels } from '@/lib/channelCatalog';
import { formatClockRange, parseChannelDisplay } from '@/lib/channelDisplay';
import { db } from '@/lib/firebase';
import type {
  ChannelItem,
  DefaultMovieData,
  DefaultSeriesData,
  EpgProgram,
  EpisodeItem,
  MovieItem,
  SeriesItem,
} from '@/types/siltv';

interface RouteSeoMeta {
  title: string;
  description: string;
  keywords?: string;
  noindex?: boolean;
}

const ROUTE_SEO: Array<{ match: (path: string) => boolean; meta: RouteSeoMeta }> = [
  {
    match: (p) => p === '/',
    meta: {
      title: 'SilTV — Player IPTV Live TV, Sport, Filme, Seriale & Addon TV',
      description:
        'Urmărește Live TV România, Sport (Digi Sport, Prima Sport, Eurosport), Știri, Filme, Seriale, Ghid EPG și descarcă aplicații Addon TV (.wgt și .apk) pe SilTV.',
      keywords:
        'SilTV, IPTV Romania, Live TV, Digi Sport, Sport Live, Filme, Seriale, Ghid EPG, Addon TV, Samsung WGT, Android APK',
    },
  },
  {
    match: (p) => p === '/live',
    meta: {
      title: 'Live TV România — Sport, Știri, Filme & General | SilTV',
      description:
        'Canale Live TV organizate pe genuri: Sport (Digi Sport, Prima Sport, Eurosport), Știri, Filme, General, Copii & Desene, Documentare și Muzică.',
      keywords: 'Live TV Romania, Digi Sport Live, Sport TV, Stiri Live, canale TV online, SilTV',
    },
  },
  {
    match: (p) => p === '/sport',
    meta: {
      title: 'Digi Sport Live & Sport TV — Canale Live și Program EPG | SilTV',
      description:
        'Urmărește canalele Digi Sport 1, 2, 3, 4 și posturile Sport Live în format HD/4K cu acces rapid la programul EPG actualizat pe SilTV.',
      keywords:
        'Digi Sport Live, Digi Sport 1, Digi Sport 2, Digi Sport 3, Digi Sport 4, Program Digi Sport EPG, Sport TV Romania, SilTV',
    },
  },
  {
    match: (p) => p.startsWith('/movies'),
    meta: {
      title: 'Filme & Desene Animate Online | SilTV',
      description:
        'Explorează colecția de filme și desene animate în playerul SilTV cu redare rapidă HD și listă personală de vizionare.',
      keywords: 'Filme online, Desene animate, VOD IPTV, SilTV filme',
    },
  },
  {
    match: (p) => p.startsWith('/series'),
    meta: {
      title: 'Seriale Online pe Sezoane și Episoade | SilTV',
      description:
        'Urmărește serialele preferate pe sezoane și episoade cu reluare automată exact de unde ai rămas în SilTV.',
      keywords: 'Seriale online, episoade, player seriale IPTV, SilTV',
    },
  },
  {
    match: (p) => p === '/epg',
    meta: {
      title: 'Ghid TV EPG — Program TV Live | SilTV',
      description:
        'Consultă programul TV complet (Ghid EPG) pentru posturile românești și internaționale direct din SilTV.',
      keywords: 'Ghid TV, Program TV, EPG Romania, XMLTV, SilTV',
    },
  },
  {
    match: (p) => p === '/addons',
    meta: {
      title: 'Addon TV — Descărcări Samsung Smart TV (.wgt), Android TV (.apk) & Addonuri | SilTV',
      description:
        'Descarcă pachete oficiale Addon TV, aplicația Samsung Smart TV Tizen (.wgt), aplicația Android / Android TV (.apk) și instrucțiuni pas cu pas de instalare.',
      keywords:
        'Addon TV, Samsung Tizen WGT, Android TV APK, instalare IPTV Smart TV, SilTV APK, SilTV WGT',
    },
  },
  {
    match: (p) => p === '/plans',
    meta: {
      title: 'Abonamente & Plată — Stripe, PayPal | SilTV',
      description:
        'Alege planul SilTV potrivit și activează accesul complet la Live TV, Filme, Seriale și Ghid EPG prin Stripe sau PayPal.',
      keywords: 'Abonament SilTV, preturi IPTV, plata Stripe PayPal',
    },
  },
  {
    match: (p) => p === '/contact',
    meta: {
      title: 'Contact & Suport Tehnic | SilTV',
      description:
        'Contactează echipa SilTV pentru suport tehnic, instalare pe Smart TV sau activarea contului.',
    },
  },
  {
    match: (p) => p === '/search',
    meta: {
      title: 'Căutare Canale, Filme & Seriale | SilTV',
      description: 'Caută rapid canale Live TV, filme, desene animate și seriale în SilTV.',
    },
  },
  {
    match: (p) => p === '/favorites',
    meta: {
      title: 'Favorite & Istoric Vizionare | SilTV',
      description: 'Accesează rapid canalele favorite și lista ta de vizionare sincronizată în SilTV.',
      noindex: true,
    },
  },
  {
    match: (p) => p === '/sources',
    meta: {
      title: 'Surse & Liste IPTV (M3U / Xtream) | SilTV',
      description: 'Administrează propriile liste M3U și conexiuni Xtream Codes în playerul SilTV.',
      noindex: true,
    },
  },
  {
    match: (p) => p === '/settings',
    meta: {
      title: 'Setări Cont & Player | SilTV',
      description: 'Configurează preferințele playerului SilTV, profilele și controlul parental.',
      noindex: true,
    },
  },
  {
    match: (p) => p === '/terms',
    meta: {
      title: 'Termeni de Utilizare | SilTV',
      description: 'Termenii și condițiile de utilizare ale aplicației player IPTV SilTV.',
    },
  },
  {
    match: (p) => p === '/privacy',
    meta: {
      title: 'Politica de Confidențialitate | SilTV',
      description: 'Informații privind protecția datelor și confidențialitatea în SilTV.',
    },
  },
  {
    match: (p) => p === '/about',
    meta: {
      title: 'Despre SilTV — Player IPTV Multi-Dispozitiv',
      description: 'Află mai multe despre playerul IPTV SilTV pentru Web, Samsung Smart TV și Android TV.',
    },
  },
  {
    match: (p) => p.startsWith('/admin') || p.startsWith('/auth'),
    meta: {
      title: 'Autentificare & Administrare | SilTV',
      description: 'Acces cont SilTV.',
      noindex: true,
    },
  },
];

const FIRESTORE_SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

const SILTV_SAME_AS = [
  'https://github.com/blgtsc1/siltv',
  'https://huggingface.co/siltv',
  'https://huggingface.co/spaces/siltv/siltv',
  'https://huggingface.co/blgtsc1',
  'https://deepwiki.com/blgtsc1/siltv',
];

function isSafeHttpUrl(raw?: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  return null;
}

function splitNames(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[,;/|]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2)
    .slice(0, 15);
}

function parseIsoDuration(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^PT(?:\d+H)?(?:\d+M)?(?:\d+S)?$/i.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  // Format "HH:MM:SS" or "MM:SS"
  const colonParts = trimmed.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/);
  if (colonParts) {
    if (colonParts[3] !== undefined) {
      const h = Number(colonParts[1]);
      const m = Number(colonParts[2]);
      const s = Number(colonParts[3]);
      const parts = `${h > 0 ? `${h}H` : ''}${m > 0 ? `${m}M` : ''}${s > 0 ? `${s}S` : ''}`;
      return parts ? `PT${parts}` : undefined;
    }
    const m = Number(colonParts[1]);
    const s = Number(colonParts[2]);
    const parts = `${m > 0 ? `${m}M` : ''}${s > 0 ? `${s}S` : ''}`;
    return parts ? `PT${parts}` : undefined;
  }
  // Format "1h 45m", "120 min", "95m"
  const hMatch = trimmed.match(/(\d+)\s*(?:h|ore|ora)\b/i);
  const mMatch = trimmed.match(/(\d+)\s*(?:m|min|minute)\b/i);
  if (hMatch || mMatch) {
    const h = hMatch ? Number(hMatch[1]) : 0;
    const m = mMatch ? Number(mMatch[1]) : 0;
    if (h > 0 || m > 0) {
      return `PT${h > 0 ? `${h}H` : ''}${m > 0 ? `${m}M` : ''}`;
    }
  }
  // Plain numeric minutes
  if (/^\d{1,3}$/.test(trimmed)) {
    const mins = Number(trimmed);
    if (mins > 0 && mins <= 600) return `PT${mins}M`;
  }
  return undefined;
}

function parseNumericRating(raw?: string): number | undefined {
  if (!raw) return undefined;
  const normalized = raw.replace(',', '.').match(/\d+(?:\.\d+)?/);
  if (!normalized) return undefined;
  const val = Number(normalized[0]);
  if (!Number.isFinite(val) || val <= 0 || val > 10) return undefined;
  return Math.round(val * 10) / 10;
}

function parseFourDigitYear(raw?: string): string | undefined {
  if (!raw) return undefined;
  const match = raw.match(/\b(19\d{2}|20\d{2})\b/);
  return match ? match[1] : undefined;
}

function truncateDescription(text: string, maxLen = 160): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

function upsertMetaTag(attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonicalLink(href: string) {
  let link = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

function upsertDynamicJsonLd(schemaPayload: Record<string, unknown>) {
  const selector = 'script[type="application/ld+json"][data-siltv-seo="dynamic"]';
  let script = document.head.querySelector(selector) as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.type = 'application/ld+json';
    script.setAttribute('data-siltv-seo', 'dynamic');
    document.head.appendChild(script);
  }
  // Escape "<" so untrusted database strings can never terminate the script element
  script.textContent = JSON.stringify(schemaPayload).replace(/</g, '\\u003c');
}

function buildMovieJsonLd(
  movie: MovieItem,
  origin: string,
  canonicalUrl: string,
  appName: string
): Record<string, unknown> {
  const posterUrl = isSafeHttpUrl(movie.poster) || `${origin}/pwa-512x512.png`;
  const year = parseFourDigitYear(movie.year);
  const genres = splitNames(movie.genre);
  if (genres.length === 0 && movie.group) {
    genres.push(movie.group);
  }
  const actors = splitNames(movie.cast).map((name) => ({ '@type': 'Person', name }));
  const directors = splitNames(movie.director).map((name) => ({ '@type': 'Person', name }));
  const durationIso = parseIsoDuration(movie.duration);
  const ratingVal = parseNumericRating(movie.rating);
  const trailerSafeUrl = isSafeHttpUrl(movie.trailerUrl);
  const description =
    movie.plot?.trim() ||
    `Urmărește ${movie.title}${year ? ` (${year})` : ''} online în categoria ${movie.group || 'Filme'} pe ${appName}.`;

  const movieNode: Record<string, unknown> = {
    '@type': 'Movie',
    '@id': `${canonicalUrl}#movie`,
    name: movie.title,
    url: canonicalUrl,
    image: posterUrl,
    description,
    inLanguage: 'ro-RO',
    publisher: {
      '@type': 'Organization',
      name: appName,
      url: origin,
      sameAs: SILTV_SAME_AS,
    },
  };

  if (year) movieNode.datePublished = year;
  if (genres.length > 0) movieNode.genre = genres.length === 1 ? genres[0] : genres;
  if (durationIso) movieNode.duration = durationIso;
  if (directors.length > 0) movieNode.director = directors.length === 1 ? directors[0] : directors;
  if (actors.length > 0) movieNode.actor = actors;
  if (ratingVal !== undefined) {
    movieNode.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: ratingVal,
      bestRating: 10,
      worstRating: 1,
      ratingCount: 1,
    };
  }
  if (trailerSafeUrl) {
    movieNode.trailer = {
      '@type': 'VideoObject',
      name: `Trailer — ${movie.title}`,
      description,
      thumbnailUrl: posterUrl,
      embedUrl: trailerSafeUrl,
    };
  }

  const breadcrumbNode = {
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Acasă', item: `${origin}/` },
      { '@type': 'ListItem', position: 2, name: 'Filme & Desene', item: `${origin}/movies` },
      { '@type': 'ListItem', position: 3, name: movie.title, item: canonicalUrl },
    ],
  };

  return {
    '@context': 'https://schema.org',
    '@graph': [movieNode, breadcrumbNode],
  };
}

function buildSeriesJsonLd(
  seriesItem: SeriesItem,
  origin: string,
  canonicalUrl: string,
  appName: string
): Record<string, unknown> {
  const posterUrl = isSafeHttpUrl(seriesItem.poster) || `${origin}/pwa-512x512.png`;
  const year = parseFourDigitYear(seriesItem.year);
  const genres = splitNames(seriesItem.genre);
  if (genres.length === 0 && seriesItem.group) {
    genres.push(seriesItem.group);
  }
  const actors = splitNames(seriesItem.cast).map((name) => ({ '@type': 'Person', name }));
  const ratingVal = parseNumericRating(seriesItem.rating);
  const trailerSafeUrl = isSafeHttpUrl(seriesItem.trailerUrl);
  const description =
    seriesItem.plot?.trim() ||
    `Urmărește serialul ${seriesItem.title}${year ? ` (${year})` : ''} pe sezoane și episoade în ${appName}.`;

  const seasonsMap = seriesItem.seasons || {};
  const seasonNumbers = Object.keys(seasonsMap)
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);

  let totalEpisodes = 0;
  const containsSeason = seasonNumbers.slice(0, 20).map((sn) => {
    const eps: EpisodeItem[] = seasonsMap[sn] || [];
    totalEpisodes += eps.length;
    return {
      '@type': 'TVSeason',
      seasonNumber: sn,
      name: `Sezonul ${sn}`,
      numberOfEpisodes: eps.length,
      episode: eps.slice(0, 50).map((ep) => {
        const epNode: Record<string, unknown> = {
          '@type': 'TVEpisode',
          episodeNumber: ep.episodeNumber,
          name: ep.title || `Episodul ${ep.episodeNumber}`,
          url: `${canonicalUrl}?season=${sn}&ep=${ep.episodeNumber}`,
        };
        const epDur = parseIsoDuration(ep.duration);
        if (epDur) epNode.timeRequired = epDur;
        const epImg = isSafeHttpUrl(ep.poster);
        if (epImg) epNode.image = epImg;
        return epNode;
      }),
    };
  });

  const seriesNode: Record<string, unknown> = {
    '@type': 'TVSeries',
    '@id': `${canonicalUrl}#tvseries`,
    name: seriesItem.title,
    url: canonicalUrl,
    image: posterUrl,
    description,
    inLanguage: 'ro-RO',
    publisher: {
      '@type': 'Organization',
      name: appName,
      url: origin,
      sameAs: SILTV_SAME_AS,
    },
  };

  if (year) seriesNode.startDate = year;
  if (genres.length > 0) seriesNode.genre = genres.length === 1 ? genres[0] : genres;
  if (actors.length > 0) seriesNode.actor = actors;
  if (seasonNumbers.length > 0) {
    seriesNode.numberOfSeasons = seasonNumbers.length;
    seriesNode.numberOfEpisodes = totalEpisodes;
    seriesNode.containsSeason = containsSeason;
  }
  if (ratingVal !== undefined) {
    seriesNode.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: ratingVal,
      bestRating: 10,
      worstRating: 1,
      ratingCount: 1,
    };
  }
  if (trailerSafeUrl) {
    seriesNode.trailer = {
      '@type': 'VideoObject',
      name: `Trailer — ${seriesItem.title}`,
      description,
      thumbnailUrl: posterUrl,
      embedUrl: trailerSafeUrl,
    };
  }

  const breadcrumbNode = {
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Acasă', item: `${origin}/` },
      { '@type': 'ListItem', position: 2, name: 'Seriale', item: `${origin}/series` },
      { '@type': 'ListItem', position: 3, name: seriesItem.title, item: canonicalUrl },
    ],
  };

  return {
    '@context': 'https://schema.org',
    '@graph': [seriesNode, breadcrumbNode],
  };
}

function buildBroadcastChannelNode(
  ch: ChannelItem,
  origin: string,
  appName: string,
  currentProg: EpgProgram | null,
  basePath: '/sport' | '/live' = '/sport'
): Record<string, unknown> {
  const parsed = parseChannelDisplay(ch.name);
  const channelUrl = `${origin}${basePath}?ch=${encodeURIComponent(ch.id)}`;
  const logoUrl = isSafeHttpUrl(ch.logo);
  const node: Record<string, unknown> = {
    '@type': 'BroadcastChannel',
    '@id': `${channelUrl}#channel`,
    name: parsed.cleanName,
    broadcastChannelId: String(ch.number || ch.id),
    genre: ch.group || 'Sport',
    inLanguage: 'ro-RO',
    url: channelUrl,
    providesBroadcastService: {
      '@type': 'BroadcastService',
      name: `${parsed.cleanName} — ${appName}`,
      broadcaster: {
        '@type': 'Organization',
        name: appName,
        url: origin,
      },
      broadcastDisplayName: parsed.cleanName,
      videoFormat: parsed.qualityBadge || 'HD',
    },
  };

  if (logoUrl) {
    node.image = logoUrl;
  }

  if (currentProg) {
    node.broadcastOfEvent = {
      '@type': 'BroadcastEvent',
      name: currentProg.title,
      isLiveBroadcast: true,
      startDate: new Date(currentProg.start).toISOString(),
      endDate: new Date(currentProg.stop).toISOString(),
      description: currentProg.description || `Transmisiune live pe ${parsed.cleanName}`,
    };
  }

  return node;
}

function buildSportJsonLd(
  origin: string,
  canonicalUrl: string,
  appName: string,
  title: string,
  description: string,
  digiChannels: ChannelItem[],
  activeChannel: ChannelItem | null,
  getCurrentAndNextPrograms: (ch: ChannelItem) => { current: EpgProgram | null; next: EpgProgram[] }
): Record<string, unknown> {
  const graph: Array<Record<string, unknown>> = [];

  if (activeChannel) {
    const { current } = getCurrentAndNextPrograms(activeChannel);
    graph.push(buildBroadcastChannelNode(activeChannel, origin, appName, current));
  } else {
    graph.push({
      '@type': 'CollectionPage',
      '@id': `${canonicalUrl}#webpage`,
      name: title,
      description,
      url: canonicalUrl,
      inLanguage: 'ro-RO',
      isPartOf: {
        '@type': 'WebSite',
        name: appName,
        url: origin,
      },
    });
  }

  if (digiChannels.length > 0) {
    graph.push({
      '@type': 'ItemList',
      name: 'Canale Digi Sport Live & Program EPG',
      numberOfItems: digiChannels.length,
      itemListElement: digiChannels.slice(0, 12).map((ch, idx) => {
        const { current } = getCurrentAndNextPrograms(ch);
        return {
          '@type': 'ListItem',
          position: idx + 1,
          item: buildBroadcastChannelNode(ch, origin, appName, current),
        };
      }),
    });
  }

  const breadcrumbs: Array<Record<string, unknown>> = [
    { '@type': 'ListItem', position: 1, name: 'Acasă', item: `${origin}/` },
    { '@type': 'ListItem', position: 2, name: 'Live TV', item: `${origin}/live` },
    { '@type': 'ListItem', position: 3, name: 'Sport & Digi Sport', item: `${origin}/sport` },
  ];

  if (activeChannel) {
    const parsed = parseChannelDisplay(activeChannel.name);
    breadcrumbs.push({
      '@type': 'ListItem',
      position: 4,
      name: parsed.cleanName,
      item: canonicalUrl,
    });
  }

  graph.push({
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbs,
  });

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}

function defaultMovieToMovieItem(dm: DefaultMovieData): MovieItem {
  return {
    id: `defm_${dm.id}`,
    sourceId: 'default_admin',
    title: dm.title,
    poster: dm.poster || '',
    group: dm.group || 'Filme',
    url: dm.url,
    year: dm.year,
    rating: dm.rating,
    duration: dm.duration,
    genre: dm.genre,
    plot: dm.plot,
    cast: dm.cast,
    director: dm.director,
    trailerUrl: dm.trailerUrl,
  };
}

function defaultSeriesToSeriesItem(ds: DefaultSeriesData): SeriesItem {
  const seasons: Record<number, EpisodeItem[]> = {};
  for (const ep of ds.episodes || []) {
    const sn = Number(ep.seasonNumber) || 1;
    if (!seasons[sn]) seasons[sn] = [];
    seasons[sn].push({
      id: ep.id,
      seasonNumber: sn,
      episodeNumber: Number(ep.episodeNumber) || 1,
      title: ep.title,
      url: ep.url,
      duration: ep.duration,
      poster: ep.poster,
    });
  }
  return {
    id: `defs_${ds.id}`,
    sourceId: 'default_admin',
    title: ds.title,
    poster: ds.poster || '',
    group: ds.group || 'Seriale',
    year: ds.year,
    rating: ds.rating,
    genre: ds.genre,
    plot: ds.plot,
    cast: ds.cast,
    trailerUrl: ds.trailerUrl,
    seasons,
  };
}

export const SeoManager: React.FC = () => {
  const location = useLocation();
  const { branding, defaultMovies, defaultSeries } = useAppConfig();
  const { channels, movies, series, getCurrentAndNextPrograms } = useMedia();
  const appName = (branding.appName || 'SilTV').trim();

  const pathname = location.pathname || '/';
  const search = location.search || '';

  // Extract individual movie/series ID if currently on a detail route
  const detailRoute = useMemo<{ kind: 'movie' | 'series'; decodedId: string } | null>(() => {
    const movieMatch = pathname.match(/^\/movies\/(.+)$/);
    if (movieMatch?.[1]) {
      try {
        return { kind: 'movie', decodedId: decodeURIComponent(movieMatch[1]) };
      } catch {
        return { kind: 'movie', decodedId: movieMatch[1] };
      }
    }
    const seriesMatch = pathname.match(/^\/series\/(.+)$/);
    if (seriesMatch?.[1]) {
      try {
        return { kind: 'series', decodedId: decodeURIComponent(seriesMatch[1]) };
      } catch {
        return { kind: 'series', decodedId: seriesMatch[1] };
      }
    }
    return null;
  }, [pathname]);

  // First try resolving from live in-memory Firestore + IndexedDB catalog
  const resolvedFromContext = useMemo<{
    movie: MovieItem | null;
    series: SeriesItem | null;
  }>(() => {
    if (!detailRoute) return { movie: null, series: null };
    if (detailRoute.kind === 'movie') {
      const inMedia = movies.find(
        (m) => m.id === detailRoute.decodedId || m.id === `defm_${detailRoute.decodedId}`
      );
      if (inMedia) return { movie: inMedia, series: null };
      const rawId = detailRoute.decodedId.replace(/^defm_/, '');
      const inDefaults = defaultMovies.find((dm) => dm.id === rawId);
      if (inDefaults) return { movie: defaultMovieToMovieItem(inDefaults), series: null };
      return { movie: null, series: null };
    }

    const inMedia = series.find(
      (s) => s.id === detailRoute.decodedId || s.id === `defs_${detailRoute.decodedId}`
    );
    if (inMedia) return { movie: null, series: inMedia };
    const rawId = detailRoute.decodedId.replace(/^defs_/, '');
    const inDefaults = defaultSeries.find((ds) => ds.id === rawId);
    if (inDefaults) return { movie: null, series: defaultSeriesToSeriesItem(inDefaults) };
    return { movie: null, series: null };
  }, [detailRoute, movies, series, defaultMovies, defaultSeries]);

  const [fetchedDetail, setFetchedDetail] = useState<{
    key: string;
    movie: MovieItem | null;
    series: SeriesItem | null;
  } | null>(null);

  // Direct Firestore document lookup fallback when landing straight on /movies/:id or /series/:id
  const detailKey = detailRoute ? `${detailRoute.kind}:${detailRoute.decodedId}` : '';
  const hasContextMatch = Boolean(resolvedFromContext.movie || resolvedFromContext.series);

  useEffect(() => {
    if (!detailRoute || hasContextMatch) return;
    const rawId =
      detailRoute.kind === 'movie'
        ? detailRoute.decodedId.replace(/^defm_/, '')
        : detailRoute.decodedId.replace(/^defs_/, '');
    if (!FIRESTORE_SAFE_ID_REGEX.test(rawId)) return;

    let cancelled = false;
    const colName = detailRoute.kind === 'movie' ? 'defaultMovies' : 'defaultSeries';

    getDoc(doc(db, colName, rawId))
      .then((snap) => {
        if (cancelled || !snap.exists()) return;
        if (detailRoute.kind === 'movie') {
          setFetchedDetail({
            key: detailKey,
            movie: defaultMovieToMovieItem(snap.data() as DefaultMovieData),
            series: null,
          });
        } else {
          setFetchedDetail({
            key: detailKey,
            movie: null,
            series: defaultSeriesToSeriesItem(snap.data() as DefaultSeriesData),
          });
        }
      })
      .catch(() => {
        // Non-blocking fallback
      });

    return () => {
      cancelled = true;
    };
  }, [detailKey, detailRoute, hasContextMatch]);

  const activeMovie =
    resolvedFromContext.movie ||
    (fetchedDetail?.key === detailKey ? fetchedDetail.movie : null);
  const activeSeries =
    resolvedFromContext.series ||
    (fetchedDetail?.key === detailKey ? fetchedDetail.series : null);

  useEffect(() => {
    const matched =
      ROUTE_SEO.find((entry) => entry.match(pathname))?.meta || ROUTE_SEO[0].meta;

    const origin = window.location.origin;
    const canonicalUrl = `${origin}${pathname === '/' ? '/' : pathname}`;
    const defaultOgImage = `${origin}/pwa-512x512.png`;

    // Individual Movie SEO + Movie JSON-LD
    if (detailRoute?.kind === 'movie' && activeMovie) {
      const year = parseFourDigitYear(activeMovie.year);
      const title = `${activeMovie.title}${year ? ` (${year})` : ''} — Film Online | ${appName}`;
      const description = truncateDescription(
        activeMovie.plot?.trim() ||
          `Vizionează ${activeMovie.title}${year ? ` (${year})` : ''} în categoria ${activeMovie.group || 'Filme'} pe ${appName}.`
      );
      const poster = isSafeHttpUrl(activeMovie.poster) || defaultOgImage;

      document.title = title;
      upsertCanonicalLink(canonicalUrl);
      upsertMetaTag('name', 'description', description);
      upsertMetaTag(
        'name',
        'keywords',
        [activeMovie.title, activeMovie.genre, activeMovie.group, 'film online', appName]
          .filter(Boolean)
          .join(', ')
      );
      upsertMetaTag(
        'name',
        'robots',
        'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
      );
      upsertMetaTag('property', 'og:type', 'video.movie');
      upsertMetaTag('property', 'og:site_name', appName);
      upsertMetaTag('property', 'og:title', title);
      upsertMetaTag('property', 'og:description', description);
      upsertMetaTag('property', 'og:url', canonicalUrl);
      upsertMetaTag('property', 'og:image', poster);
      upsertMetaTag('name', 'twitter:title', title);
      upsertMetaTag('name', 'twitter:description', description);
      upsertMetaTag('name', 'twitter:image', poster);

      upsertDynamicJsonLd(buildMovieJsonLd(activeMovie, origin, canonicalUrl, appName));
      return;
    }

    // Individual Series SEO + TVSeries JSON-LD
    if (detailRoute?.kind === 'series' && activeSeries) {
      const year = parseFourDigitYear(activeSeries.year);
      const title = `${activeSeries.title}${year ? ` (${year})` : ''} — Serial Online | ${appName}`;
      const description = truncateDescription(
        activeSeries.plot?.trim() ||
          `Urmărește serialul ${activeSeries.title}${year ? ` (${year})` : ''} pe sezoane și episoade în ${appName}.`
      );
      const poster = isSafeHttpUrl(activeSeries.poster) || defaultOgImage;

      document.title = title;
      upsertCanonicalLink(canonicalUrl);
      upsertMetaTag('name', 'description', description);
      upsertMetaTag(
        'name',
        'keywords',
        [activeSeries.title, activeSeries.genre, activeSeries.group, 'serial online', appName]
          .filter(Boolean)
          .join(', ')
      );
      upsertMetaTag(
        'name',
        'robots',
        'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
      );
      upsertMetaTag('property', 'og:type', 'video.tv_show');
      upsertMetaTag('property', 'og:site_name', appName);
      upsertMetaTag('property', 'og:title', title);
      upsertMetaTag('property', 'og:description', description);
      upsertMetaTag('property', 'og:url', canonicalUrl);
      upsertMetaTag('property', 'og:image', poster);
      upsertMetaTag('name', 'twitter:title', title);
      upsertMetaTag('name', 'twitter:description', description);
      upsertMetaTag('name', 'twitter:image', poster);

      upsertDynamicJsonLd(buildSeriesJsonLd(activeSeries, origin, canonicalUrl, appName));
      return;
    }

    const params = new URLSearchParams(search);
    const genreParam = (params.get('genre') || '').trim();
    const chParam = (params.get('ch') || '').trim();
    const qParam = (params.get('q') || '').trim();
    const groupParam = (params.get('group') || '').trim();

    const activeChannel = chParam ? channels.find((c) => c.id === chParam) || null : null;
    const isSportContext =
      pathname === '/sport' ||
      (pathname === '/live' && genreParam.toLowerCase() === 'sport') ||
      Boolean(
        activeChannel &&
          (pathname === '/live' || pathname === '/sport') &&
          (activeChannel.group === 'Sport' || isDigiSportChannel(activeChannel))
      );

    // Dedicated Sport & Digi Sport dynamic SEO + BroadcastChannel JSON-LD
    if (isSportContext) {
      const digiChannels = sortDigiSportChannels(channels.filter((c) => isDigiSportChannel(c)));
      const sportChannelsCount = channels.filter((c) => c.group === 'Sport').length;
      const digiNames = digiChannels
        .slice(0, 5)
        .map((c) => parseChannelDisplay(c.name).cleanName)
        .join(', ');

      if (activeChannel) {
        const parsedCh = parseChannelDisplay(activeChannel.name);
        const { current: currentProg } = getCurrentAndNextPrograms(activeChannel);
        const isDigi = isDigiSportChannel(activeChannel);
        const channelCanonical = `${origin}/sport?ch=${encodeURIComponent(activeChannel.id)}`;
        const channelImage = isSafeHttpUrl(activeChannel.logo) || defaultOgImage;

        const title = currentProg
          ? `${parsedCh.cleanName} Live: ${truncateDescription(currentProg.title, 48)} — EPG | ${appName}`
          : `${parsedCh.cleanName} Live & Program EPG — Sport TV | ${appName}`;

        const description = truncateDescription(
          currentProg
            ? `Urmărește ${parsedCh.cleanName} live pe ${appName}. Acum (${formatClockRange(
                currentProg.start,
                currentProg.stop
              )}): ${currentProg.title}. Consultă programul EPG complet pentru canalele Digi Sport și Sport.`
            : `Urmărește ${parsedCh.cleanName} live${
                parsedCh.qualityBadge ? ` (${parsedCh.qualityBadge})` : ''
              } și consultă programul EPG actualizat pentru ${
                digiNames || 'canalele Digi Sport'
              } pe ${appName}.`
        );

        document.title = title;
        upsertCanonicalLink(channelCanonical);
        upsertMetaTag('name', 'description', description);
        upsertMetaTag(
          'name',
          'keywords',
          [
            parsedCh.cleanName,
            `${parsedCh.cleanName} live`,
            `program ${parsedCh.cleanName}`,
            isDigi ? 'Digi Sport Live, Program Digi Sport EPG' : 'Sport TV Live',
            appName,
          ].join(', ')
        );
        upsertMetaTag(
          'name',
          'robots',
          'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
        );
        upsertMetaTag('property', 'og:type', 'website');
        upsertMetaTag('property', 'og:site_name', appName);
        upsertMetaTag('property', 'og:title', title);
        upsertMetaTag('property', 'og:description', description);
        upsertMetaTag('property', 'og:url', channelCanonical);
        upsertMetaTag('property', 'og:image', channelImage);
        upsertMetaTag('name', 'twitter:title', title);
        upsertMetaTag('name', 'twitter:description', description);
        upsertMetaTag('name', 'twitter:image', channelImage);

        upsertDynamicJsonLd(
          buildSportJsonLd(
            origin,
            channelCanonical,
            appName,
            title,
            description,
            digiChannels,
            activeChannel,
            getCurrentAndNextPrograms
          )
        );
        return;
      }

      const sportCanonical = `${origin}/sport`;
      const title = `Digi Sport Live & Sport TV — Canale Live și Program EPG | ${appName}`;
      const description = truncateDescription(
        digiNames
          ? `Urmărește ${digiNames}${
              sportChannelsCount > digiChannels.length
                ? ` și alte ${sportChannelsCount - digiChannels.length} canale Sport`
                : ''
            } live, cu acces rapid la programul EPG în timp real pe ${appName}.`
          : `Urmărește canalele Digi Sport 1, 2, 3, 4 și posturile Sport Live cu link-uri rapide către programul EPG actualizat pe ${appName}.`
      );

      document.title = title;
      upsertCanonicalLink(sportCanonical);
      upsertMetaTag('name', 'description', description);
      upsertMetaTag(
        'name',
        'keywords',
        [
          'Digi Sport Live',
          'Digi Sport 1',
          'Digi Sport 2',
          'Digi Sport 3',
          'Digi Sport 4',
          'Program Digi Sport EPG',
          'Sport TV Romania',
          appName,
        ].join(', ')
      );
      upsertMetaTag(
        'name',
        'robots',
        'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
      );
      upsertMetaTag('property', 'og:type', 'website');
      upsertMetaTag('property', 'og:site_name', appName);
      upsertMetaTag('property', 'og:title', title);
      upsertMetaTag('property', 'og:description', description);
      upsertMetaTag('property', 'og:url', sportCanonical);
      upsertMetaTag('property', 'og:image', defaultOgImage);
      upsertMetaTag('name', 'twitter:title', title);
      upsertMetaTag('name', 'twitter:description', description);
      upsertMetaTag('name', 'twitter:image', defaultOgImage);

      upsertDynamicJsonLd(
        buildSportJsonLd(
          origin,
          sportCanonical,
          appName,
          title,
          description,
          digiChannels,
          null,
          getCurrentAndNextPrograms
        )
      );
      return;
    }

    // Dynamic Live TV channel or non-Sport genre SEO (/live?ch=... or /live?genre=...)
    if (pathname === '/live' && (activeChannel || (genreParam && genreParam !== 'Toate'))) {
      const parsedCh = activeChannel ? parseChannelDisplay(activeChannel.name) : null;
      const currentProg = activeChannel ? getCurrentAndNextPrograms(activeChannel).current : null;
      const liveCanonical = activeChannel
        ? `${origin}/live?ch=${encodeURIComponent(activeChannel.id)}`
        : `${origin}/live?genre=${encodeURIComponent(genreParam)}`;
      const liveImage =
        (activeChannel && isSafeHttpUrl(activeChannel.logo)) || defaultOgImage;

      const title = parsedCh
        ? `${parsedCh.cleanName} Live TV & Program EPG | ${appName}`
        : `Live TV ${genreParam} — Canale Online România | ${appName}`;

      const description = truncateDescription(
        parsedCh
          ? currentProg
            ? `Urmărește ${parsedCh.cleanName} live pe ${appName}. Acum (${formatClockRange(
                currentProg.start,
                currentProg.stop
              )}): ${currentProg.title}.`
            : `Urmărește ${parsedCh.cleanName} live în categoria ${
                activeChannel?.group || 'Live TV'
              } pe ${appName}, cu ghid TV EPG integrat.`
          : `Canale Live TV din categoria ${genreParam} organizate clar cu ghid EPG și redare HD pe ${appName}.`
      );

      document.title = title;
      upsertCanonicalLink(liveCanonical);
      upsertMetaTag('name', 'description', description);
      upsertMetaTag('property', 'og:type', 'website');
      upsertMetaTag('property', 'og:site_name', appName);
      upsertMetaTag('property', 'og:title', title);
      upsertMetaTag('property', 'og:description', description);
      upsertMetaTag('property', 'og:url', liveCanonical);
      upsertMetaTag('property', 'og:image', liveImage);
      upsertMetaTag('name', 'twitter:title', title);
      upsertMetaTag('name', 'twitter:description', description);
      upsertMetaTag('name', 'twitter:image', liveImage);

      if (activeChannel) {
        upsertDynamicJsonLd({
          '@context': 'https://schema.org',
          '@graph': [
            buildBroadcastChannelNode(activeChannel, origin, appName, currentProg, '/live'),
            {
              '@type': 'BreadcrumbList',
              itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Acasă', item: `${origin}/` },
                { '@type': 'ListItem', position: 2, name: 'Live TV', item: `${origin}/live` },
                {
                  '@type': 'ListItem',
                  position: 3,
                  name: parsedCh?.cleanName || activeChannel.name,
                  item: liveCanonical,
                },
              ],
            },
          ],
        });
      }
      return;
    }

    // Dynamic EPG route SEO when opened for a specific channel or Digi Sport filter
    if (pathname === '/epg' && (activeChannel || qParam || groupParam)) {
      const parsedCh = activeChannel ? parseChannelDisplay(activeChannel.name) : null;
      const focusLabel = parsedCh?.cleanName || qParam || groupParam;
      const epgCanonical = `${origin}/epg${search}`;
      const title = `Program TV ${focusLabel} (Ghid EPG Azi) | ${appName}`;
      const description = truncateDescription(
        `Consultă programul TV EPG actualizat pentru ${focusLabel}${
          groupParam && groupParam !== focusLabel ? ` (${groupParam})` : ''
        } cu ore de difuzare și redare rapidă pe ${appName}.`
      );

      document.title = title;
      upsertCanonicalLink(epgCanonical);
      upsertMetaTag('name', 'description', description);
      upsertMetaTag('property', 'og:type', 'website');
      upsertMetaTag('property', 'og:site_name', appName);
      upsertMetaTag('property', 'og:title', title);
      upsertMetaTag('property', 'og:description', description);
      upsertMetaTag('property', 'og:url', epgCanonical);
      upsertMetaTag('property', 'og:image', defaultOgImage);
      upsertMetaTag('name', 'twitter:title', title);
      upsertMetaTag('name', 'twitter:description', description);
      upsertMetaTag('name', 'twitter:image', defaultOgImage);
      return;
    }

    // Standard route SEO + WebApplication / CollectionPage JSON-LD
    const title = matched.title.replace(/SilTV/g, appName);
    const description = matched.description.replace(/SilTV/g, appName);

    document.title = title;
    upsertCanonicalLink(canonicalUrl);
    upsertMetaTag('name', 'description', description);
    if (matched.keywords) {
      upsertMetaTag('name', 'keywords', matched.keywords);
    }
    upsertMetaTag(
      'name',
      'robots',
      matched.noindex
        ? 'noindex, nofollow'
        : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
    );

    upsertMetaTag('property', 'og:type', 'website');
    upsertMetaTag('property', 'og:site_name', appName);
    upsertMetaTag('property', 'og:title', title);
    upsertMetaTag('property', 'og:description', description);
    upsertMetaTag('property', 'og:url', canonicalUrl);
    upsertMetaTag('property', 'og:image', defaultOgImage);

    upsertMetaTag('name', 'twitter:title', title);
    upsertMetaTag('name', 'twitter:description', description);
    upsertMetaTag('name', 'twitter:image', defaultOgImage);

    if (pathname === '/addons') {
      upsertDynamicJsonLd({
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'CollectionPage',
            name: title,
            description,
            url: canonicalUrl,
            inLanguage: 'ro-RO',
            isPartOf: {
              '@type': 'WebSite',
              name: appName,
              url: origin,
            },
          },
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Acasă', item: `${origin}/` },
              { '@type': 'ListItem', position: 2, name: 'Addon TV', item: canonicalUrl },
            ],
          },
        ],
      });
    } else {
      upsertDynamicJsonLd({
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'WebApplication',
            '@id': `${origin}/#webapp`,
            name: appName,
            url: canonicalUrl,
            applicationCategory: 'MultimediaApplication',
            operatingSystem: 'Web, Samsung Tizen Smart TV, Android TV, Android, iOS',
            inLanguage: 'ro-RO',
            description,
            sameAs: SILTV_SAME_AS,
          },
          {
            '@type': 'Organization',
            '@id': `${origin}/#organization`,
            name: appName,
            url: `${origin}/`,
            logo: defaultOgImage,
            sameAs: SILTV_SAME_AS,
          },
        ],
      });
    }
  }, [
    pathname,
    search,
    appName,
    detailRoute,
    activeMovie,
    activeSeries,
    channels,
    getCurrentAndNextPrograms,
  ]);

  return null;
};
