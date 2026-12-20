import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/lib/firebase';
import { useAuth } from '@/contexts/AuthContext';
import { useAppConfig } from '@/contexts/AppConfigContext';
import { EPG_CACHE_TTL_MS, mediaDb, safeStorage } from '@/lib/indexedDb';
import { DEMO_CHANNELS } from '@/lib/defaults';
import { parseM3uInWorker } from '@/lib/m3uParser';
import { xtreamLoadCatalog, xtreamXmltvUrl, type XtreamCredentials } from '@/lib/xtream';
import {
  DEFAULT_EPG_PRESETS,
  decompressGzipIfNeeded,
  getChannelMatchKeys,
  normalizeChannelName,
  parseXmltvInWorker,
} from '@/lib/xmltv';
import { buildProxyUrl } from '@/lib/hlsHelper';
import { decryptWithPassphrase, encryptWithPassphrase } from '@/lib/crypto';
import { deduplicateAndOrganizeRuntimeChannels } from '@/lib/channelCatalog';
import type {
  ChannelHealthEntry,
  ChannelItem,
  EpgChannelMeta,
  EpgProgram,
  EpisodeItem,
  FavoriteItem,
  MediaType,
  MovieItem,
  PlaylistSource,
  SeriesItem,
  WatchProgressItem,
  WatchlistItem,
  WatchlistStatus,
} from '@/types/siltv';

import { isValidHttpUrl } from '@/lib/webMovieHelper';

function stableContentHash(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export interface ImportSummary {
  channels: number;
  movies: number;
  series: number;
  duplicates: number;
}

export interface MovieFormInput {
  id?: string;
  sourceId?: string;
  title: string;
  url: string;
  poster?: string;
  group?: string;
  year?: string;
  rating?: string;
  duration?: string;
  genre?: string;
  plot?: string;
  cast?: string;
  director?: string;
  trailerUrl?: string;
  subtitleUrl?: string;
}

export interface ResolvedChannelSelection {
  channel: ChannelItem;
  index: number;
}

export interface WatchlistAddInput {
  mediaType: 'movie' | 'series';
  itemId: string;
  title: string;
  poster: string;
  group: string;
  url?: string;
  year?: string;
  status?: WatchlistStatus;
}

export interface WatchlistProgressPatch {
  status?: WatchlistStatus;
  position?: number;
  duration?: number;
  seasonNumber?: number;
  episodeNumber?: number;
  episodeId?: string;
  episodeTitle?: string;
}

interface MediaContextValue {
  sources: PlaylistSource[];
  activeSourceId: string;
  setActiveSourceId: (id: string) => void;
  channels: ChannelItem[];
  movies: MovieItem[];
  series: SeriesItem[];
  epgPrograms: EpgProgram[];
  epgChannels: EpgChannelMeta[];
  epgLoading: boolean;
  epgError: string | null;
  epgSourceUrl: string;
  epgLastUpdated: number | null;
  favorites: FavoriteItem[];
  watchProgress: WatchProgressItem[];
  watchlist: WatchlistItem[];
  loadingMedia: boolean;
  importProgress: number | null;
  channelHealth: Record<string, ChannelHealthEntry>;
  checkingHealth: boolean;
  healthCheckProgress: { checked: number; total: number } | null;
  lastRecoveredChannel: { id: string; name: string; at: number } | null;
  getChannelById: (channelId: string) => ChannelItem | null;
  resolveChannelSelection: (
    target: ChannelItem | string | null,
    orderedList?: ChannelItem[],
    expectedIndex?: number
  ) => ResolvedChannelSelection | null;
  reportChannelHealth: (
    channelId: string,
    name: string,
    status: 'online' | 'offline',
    error?: string
  ) => void;
  runFullHealthCheck: () => Promise<void>;
  getProgramsForChannel: (ch: ChannelItem) => EpgProgram[];
  getCurrentAndNextPrograms: (ch: ChannelItem) => { current: EpgProgram | null; next: EpgProgram[] };
  addM3uSource: (opts: {
    name: string;
    url?: string;
    rawText?: string;
    passphrase?: string;
  }) => Promise<ImportSummary>;
  addXtreamSource: (opts: {
    name: string;
    creds: XtreamCredentials;
    passphrase?: string;
  }) => Promise<ImportSummary>;
  addManualChannel: (ch: { name: string; url: string; logo: string; group: string }) => Promise<void>;
  saveMovie: (input: MovieFormInput) => Promise<MovieItem>;
  deleteMovie: (movie: MovieItem) => Promise<void>;
  addDemoSource: () => Promise<ImportSummary>;
  refreshSource: (source: PlaylistSource, passphrase?: string) => Promise<ImportSummary>;
  renameSource: (sourceId: string, newName: string) => Promise<void>;
  deleteSource: (sourceId: string) => Promise<void>;
  deleteChannel: (channel: ChannelItem) => Promise<void>;
  deleteChannels: (
    targets: ChannelItem[]
  ) => Promise<{ deletedCount: number; firestoreCount: number; localCount: number }>;
  deleteOfflineChannels: () => Promise<{ deletedCount: number; firestoreCount: number; localCount: number }>;
  loadEpgFromUrl: (url: string, opts?: { forceRefresh?: boolean }) => Promise<number>;
  loadEpgFromFile: (file: File) => Promise<number>;
  refreshEpg: () => Promise<number>;
  toggleFavorite: (item: {
    mediaType: MediaType;
    itemId: string;
    title: string;
    logo: string;
    group: string;
    url: string;
  }) => Promise<void>;
  isFavorite: (mediaType: MediaType, itemId: string) => boolean;
  reorderFavorites: (mediaType: MediaType, orderedIds: string[]) => Promise<void>;
  isInWatchlist: (mediaType: 'movie' | 'series', itemId: string) => boolean;
  getWatchlistItem: (mediaType: 'movie' | 'series', itemId: string) => WatchlistItem | null;
  addToWatchlist: (item: WatchlistAddInput) => Promise<WatchlistItem | null>;
  removeFromWatchlist: (mediaType: 'movie' | 'series', itemId: string) => Promise<void>;
  toggleWatchlist: (item: WatchlistAddInput) => Promise<boolean>;
  updateWatchlistProgress: (
    mediaType: 'movie' | 'series',
    itemId: string,
    patch: WatchlistProgressPatch
  ) => Promise<void>;
  saveWatchProgress: (item: Omit<WatchProgressItem, 'id' | 'uid' | 'profileId' | 'updatedAt'>) => Promise<void>;
  removeWatchProgress: (id: string) => Promise<void>;
  clearWatchHistory: () => Promise<void>;
  exportBackupJson: () => string;
  importBackupJson: (jsonText: string) => Promise<void>;
}

const MediaContext = createContext<MediaContextValue | null>(null);

export const MediaProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { firebaseUser, guestName, isGuest, isAdmin, isApproved, activeProfile, preferences, getIdToken } = useAuth();
  const {
    defaultChannels,
    defaultEpgSources,
    defaultMovies,
    defaultSeries,
    features,
    limits,
  } = useAppConfig();

  const [sources, setSources] = useState<PlaylistSource[]>([]);
  const [activeSourceId, setActiveSourceId] = useState<string>('all');
  const [userChannels, setUserChannels] = useState<ChannelItem[]>([]);
  const [userMovies, setUserMovies] = useState<MovieItem[]>([]);
  const [userSeries, setUserSeries] = useState<SeriesItem[]>([]);
  const [epgPrograms, setEpgPrograms] = useState<EpgProgram[]>([]);
  const [epgChannels, setEpgChannels] = useState<EpgChannelMeta[]>([]);
  const [epgLoading, setEpgLoading] = useState(false);
  const [epgError, setEpgError] = useState<string | null>(null);
  const [epgSourceUrl, setEpgSourceUrl] = useState<string>(() =>
    safeStorage.get<{ url?: string; updatedAt?: number }>('epg_meta_v1', {}).url || ''
  );
  const [epgLastUpdated, setEpgLastUpdated] = useState<number | null>(() => {
    const meta = safeStorage.get<{ url?: string; updatedAt?: number }>('epg_meta_v1', {});
    return typeof meta.updatedAt === 'number' ? meta.updatedAt : null;
  });
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);
  const [watchProgress, setWatchProgress] = useState<WatchProgressItem[]>([]);
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [loadingMedia, setLoadingMedia] = useState(true);
  const [importProgress, setImportProgress] = useState<number | null>(null);
  const epgAutoLoadAttemptedRef = useRef(false);
  const watchlistRef = useRef<WatchlistItem[]>([]);
  watchlistRef.current = watchlist;
  const watchProgressRef = useRef<WatchProgressItem[]>([]);
  watchProgressRef.current = watchProgress;
  const [channelHealth, setChannelHealth] = useState<Record<string, ChannelHealthEntry>>(() =>
    safeStorage.get<Record<string, ChannelHealthEntry>>('channel_health_v1', {})
  );
  const [hiddenChannelIds, setHiddenChannelIds] = useState<string[]>(() =>
    safeStorage.get<string[]>('hidden_channel_ids_v1', [])
  );
  const [hiddenMovieIds, setHiddenMovieIds] = useState<string[]>(() =>
    safeStorage.get<string[]>('hidden_movie_ids_v1', [])
  );
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [healthCheckProgress, setHealthCheckProgress] = useState<{
    checked: number;
    total: number;
  } | null>(null);
  const [lastRecoveredChannel, setLastRecoveredChannel] = useState<{
    id: string;
    name: string;
    at: number;
  } | null>(null);

  const channelHealthRef = useRef(channelHealth);
  channelHealthRef.current = channelHealth;
  const healthPersistTimerRef = useRef<number | null>(null);
  const isCheckingRef = useRef(false);

  const schedulePersistChannelHealth = useCallback((next: Record<string, ChannelHealthEntry>) => {
    if (healthPersistTimerRef.current) window.clearTimeout(healthPersistTimerRef.current);
    healthPersistTimerRef.current = window.setTimeout(() => {
      healthPersistTimerRef.current = null;
      safeStorage.set('channel_health_v1', next);
    }, 1500);
  }, []);

  useEffect(() => {
    return () => {
      if (healthPersistTimerRef.current) {
        window.clearTimeout(healthPersistTimerRef.current);
        safeStorage.set('channel_health_v1', channelHealthRef.current);
      }
    };
  }, []);

  // Load IndexedDB cache on boot (including 24-hour EPG cache)
  useEffect(() => {
    let mounted = true;
    (async () => {
      const [media, epg] = await Promise.all([mediaDb.loadAllMedia(), mediaDb.loadEpg()]);
      if (!mounted) return;
      const localSources = safeStorage.get<PlaylistSource[]>('sources_meta', []);
      if (localSources.length > 0) {
        setSources(localSources);
      }
      setUserChannels(media.channels);
      setUserMovies(media.movies);
      setUserSeries(media.series);
      setEpgChannels(epg.channels);
      setEpgPrograms(epg.programs);
      if (epg.meta) {
        if (epg.meta.url) setEpgSourceUrl(epg.meta.url);
        if (epg.meta.updatedAt) setEpgLastUpdated(epg.meta.updatedAt);
      }
      setLoadingMedia(false);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Firestore listeners for Admin; local safeStorage hydration for named guests
  useEffect(() => {
    if (!isApproved) {
      setSources([]);
      setFavorites([]);
      setWatchProgress([]);
      setWatchlist([]);
      return;
    }
    if (!firebaseUser) {
      setSources(safeStorage.get<PlaylistSource[]>('sources_meta', []));
      setFavorites(safeStorage.get<FavoriteItem[]>('guest_favorites_v1', []));
      setWatchProgress(safeStorage.get<WatchProgressItem[]>('guest_progress_v1', []));
      setWatchlist(safeStorage.get<WatchlistItem[]>('guest_watchlist_v1', []));
      return;
    }
    const uid = firebaseUser.uid;
    const unsubSources = onSnapshot(
      collection(db, 'users', uid, 'sources'),
      (snap) => {
        const list: PlaylistSource[] = [];
        snap.forEach((d) => {
          const item = d.data() as PlaylistSource;
          const cachedInfo = safeStorage.get<PlaylistSource['accountInfo'] | undefined>(
            `xtream_info_${item.id}`,
            undefined
          );
          list.push(cachedInfo ? { ...item, accountInfo: cachedInfo } : item);
        });
        if (list.length > 0 || features.listSync) {
          setSources(list);
          safeStorage.set('sources_meta', list);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}/sources`)
    );

    const unsubFavs = onSnapshot(
      collection(db, 'users', uid, 'favorites'),
      (snap) => {
        const list: FavoriteItem[] = [];
        snap.forEach((d) => list.push(d.data() as FavoriteItem));
        list.sort((a, b) => a.order - b.order);
        setFavorites(list);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}/favorites`)
    );

    const unsubProgress = onSnapshot(
      collection(db, 'users', uid, 'watchProgress'),
      (snap) => {
        const list: WatchProgressItem[] = [];
        snap.forEach((d) => list.push(d.data() as WatchProgressItem));
        list.sort((a, b) => b.updatedAt - a.updatedAt);
        setWatchProgress(list);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}/watchProgress`)
    );

    const unsubWatchlist = onSnapshot(
      collection(db, 'users', uid, 'watchlist'),
      (snap) => {
        const list: WatchlistItem[] = [];
        snap.forEach((d) => list.push(d.data() as WatchlistItem));
        list.sort((a, b) => b.updatedAt - a.updatedAt);
        setWatchlist(list);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}/watchlist`)
    );

    return () => {
      unsubSources();
      unsubFavs();
      unsubProgress();
      unsubWatchlist();
    };
  }, [firebaseUser, isGuest, isApproved]);

  // Merge user channels + admin default channels, filtered by activeSourceId & parental controls
  const channels = useMemo(() => {
    const adminDefaults: ChannelItem[] = defaultChannels.map((dc) => ({
      id: `def_${dc.id}`,
      sourceId: 'default_admin',
      name: dc.name,
      number: dc.number,
      logo: dc.logo,
      group: dc.group,
      url: dc.url,
      hasArchive: dc.hasCatchup,
      tvgId: dc.epgId,
      isDefault: true,
    }));

    const combined = [...userChannels, ...adminDefaults];
    const filteredBySource =
      activeSourceId === 'all' ? combined : combined.filter((c) => c.sourceId === activeSourceId);

    const hiddenIds = new Set(hiddenChannelIds);
    const blocked = new Set(activeProfile?.blockedCategories || []);
    const hidden = new Set(preferences.hiddenCategories || []);
    const adultKeywords = (activeProfile?.adultKeywords || ['adult', '18+', 'xxx']).map((k) =>
      k.toLowerCase()
    );

    const filtered = filteredBySource.filter((ch) => {
      if (hiddenIds.has(ch.id)) return false;
      if (blocked.has(ch.group) || hidden.has(ch.group)) return false;
      if (activeProfile?.hideAdult) {
        const grp = ch.group.toLowerCase();
        if (adultKeywords.some((kw) => kw && grp.includes(kw))) return false;
      }
      return true;
    });

    const organized = deduplicateAndOrganizeRuntimeChannels(filtered);

    // Guarantee strictly unique, deterministic (non-positional) channel IDs
    // so filtering/hiding never shifts IDs and selecting one channel can never resolve to another
    const seenIds = new Set<string>();
    return organized.map((ch) => {
      const baseId = (ch.id || '').trim() || `ch_${stableContentHash(`${ch.sourceId}|${ch.url}|${ch.name}`)}`;
      let uniqueId = baseId;
      if (seenIds.has(uniqueId)) {
        const contentSuffix = stableContentHash(`${ch.sourceId}|${ch.url}|${ch.name}|${ch.number}`);
        uniqueId = `${baseId}__${contentSuffix}`;
        let collisionCounter = 2;
        while (seenIds.has(uniqueId)) {
          uniqueId = `${baseId}__${contentSuffix}_${collisionCounter++}`;
        }
      }
      seenIds.add(uniqueId);
      return uniqueId === ch.id ? ch : { ...ch, id: uniqueId };
    });
  }, [userChannels, defaultChannels, hiddenChannelIds, activeSourceId, activeProfile, preferences.hiddenCategories]);

  const channelsById = useMemo(() => {
    const map = new Map<string, ChannelItem>();
    for (const ch of channels) {
      map.set(ch.id, ch);
    }
    return map;
  }, [channels]);

  const channelsRef = useRef(channels);
  channelsRef.current = channels;

  const getChannelById = useCallback(
    (channelId: string): ChannelItem | null => {
      if (!channelId) return null;
      return channelsById.get(channelId) || null;
    },
    [channelsById]
  );

  const resolveChannelSelection = useCallback(
    (
      target: ChannelItem | string | null,
      orderedList?: ChannelItem[],
      expectedIndex?: number
    ): ResolvedChannelSelection | null => {
      if (!target) return null;
      const targetId = typeof target === 'string' ? target : target.id;
      if (!targetId) return null;

      // 1. Validate canonical channel existence & URL integrity
      const canonical = channelsById.get(targetId);
      if (!canonical || !canonical.url || !canonical.url.trim()) return null;

      // If an object was supplied, ensure its URL matches the canonical entry
      if (typeof target !== 'string' && target.url !== canonical.url) {
        return null;
      }

      const list = orderedList || channels;
      // 2. If an explicit index was supplied, strictly verify bounds and ID+URL alignment
      if (expectedIndex !== undefined) {
        if (
          !Number.isInteger(expectedIndex) ||
          expectedIndex < 0 ||
          expectedIndex >= list.length
        ) {
          return null;
        }
        const atIndex = list[expectedIndex];
        if (!atIndex || atIndex.id !== canonical.id || atIndex.url !== canonical.url) {
          return null;
        }
        return { channel: canonical, index: expectedIndex };
      }

      // 3. Otherwise resolve exact index in the target list
      const resolvedIndex = list.findIndex((c) => c.id === canonical.id);
      if (orderedList && resolvedIndex < 0) {
        // Fallback index in full channels list when selecting by URL/history outside current filter
        const globalIndex = channels.findIndex((c) => c.id === canonical.id);
        if (globalIndex < 0) return null;
        return { channel: canonical, index: globalIndex };
      }
      return { channel: canonical, index: resolvedIndex >= 0 ? resolvedIndex : 0 };
    },
    [channels, channelsById]
  );

  const reportChannelHealth = useCallback(
    (channelId: string, name: string, status: 'online' | 'offline', error?: string) => {
      const now = Date.now();
      const prevEntry = channelHealthRef.current[channelId];
      // Skip redundant state updates & localStorage writes when channel is already recently marked online
      if (
        status === 'online' &&
        prevEntry?.status === 'online' &&
        now - (prevEntry.checkedAt || 0) < 60_000
      ) {
        return;
      }
      if (status === 'online' && prevEntry?.status === 'offline') {
        setLastRecoveredChannel({ id: channelId, name, at: now });
      }
      setChannelHealth((prev) => {
        const existing = prev[channelId];
        if (
          status === 'online' &&
          existing?.status === 'online' &&
          now - (existing.checkedAt || 0) < 60_000
        ) {
          return prev;
        }
        const nextEntry: ChannelHealthEntry =
          status === 'online'
            ? { status: 'online', checkedAt: now, failCount: 0 }
            : {
                status: 'offline',
                checkedAt: now,
                failCount: (existing?.failCount || 0) + 1,
                error: error || existing?.error,
              };
        const next = { ...prev, [channelId]: nextEntry };
        channelHealthRef.current = next;
        schedulePersistChannelHealth(next);
        return next;
      });
    },
    [schedulePersistChannelHealth]
  );

  const checkChannelsBatch = useCallback(
    async (targets: ChannelItem[], trackProgress = false) => {
      const httpTargets = targets.filter((c) => /^https?:\/\//i.test(c.url));
      if (httpTargets.length === 0) return;

      const token = await getIdToken();

      const batchSize = 25;
      const total = httpTargets.length;
      if (trackProgress) {
        setHealthCheckProgress({ checked: 0, total });
      }

      for (let i = 0; i < total; i += batchSize) {
        const chunk = httpTargets.slice(i, i + batchSize);
        try {
          const res = await fetch('/api/channels/check', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({
              channels: chunk.map((c) => ({ id: c.id, url: c.url })),
            }),
          });
          if (res.ok) {
            const json = (await res.json()) as {
              results?: Record<
                string,
                { status: 'online' | 'offline'; checkedAt?: number; error?: string }
              >;
            };
            const results = json.results || {};
            const recoveredItems: ChannelItem[] = [];
            for (const ch of chunk) {
              const r = results[ch.id];
              if (r?.status === 'online' && channelHealthRef.current[ch.id]?.status === 'offline') {
                recoveredItems.push(ch);
              }
            }
            if (recoveredItems.length > 0) {
              const latest = recoveredItems[recoveredItems.length - 1];
              setLastRecoveredChannel({ id: latest.id, name: latest.name, at: Date.now() });
            }

            setChannelHealth((prev) => {
              const next = { ...prev };
              for (const ch of chunk) {
                const r = results[ch.id];
                if (!r) continue;
                const existing = prev[ch.id];
                if (r.status === 'online') {
                  next[ch.id] = {
                    status: 'online',
                    checkedAt: r.checkedAt || Date.now(),
                    failCount: 0,
                  };
                } else {
                  next[ch.id] = {
                    status: 'offline',
                    checkedAt: r.checkedAt || Date.now(),
                    failCount: (existing?.failCount || 0) + 1,
                    error: r.error || existing?.error || 'Canal indisponibil',
                  };
                }
              }
              channelHealthRef.current = next;
              safeStorage.set('channel_health_v1', next);
              return next;
            });
          }
        } catch {
          // Ignore transient network errors during background probing
        }
        if (trackProgress) {
          setHealthCheckProgress({ checked: Math.min(i + chunk.length, total), total });
        }
      }
      if (trackProgress) {
        setHealthCheckProgress(null);
      }
    },
    [getIdToken]
  );

  const runFullHealthCheck = useCallback(async () => {
    if (isCheckingRef.current || !isApproved) return;
    const all = channelsRef.current;
    if (all.length === 0) return;

    isCheckingRef.current = true;
    setCheckingHealth(true);
    try {
      await checkChannelsBatch(all, true);
    } finally {
      isCheckingRef.current = false;
      setCheckingHealth(false);
    }
  }, [isApproved, checkChannelsBatch]);

  const movies = useMemo(() => {
    const adminDefaultMovies: MovieItem[] = defaultMovies.map((dm) => {
      const ts = (dm.updatedAt as { toMillis?: () => number } | undefined)?.toMillis?.();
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
        subtitleUrl: dm.subtitleUrl,
        addedAt: ts || Math.max(0, 10_000 - (dm.order ?? 0)),
      };
    });

    const combined = [...adminDefaultMovies, ...userMovies];
    const list =
      activeSourceId === 'all' ? combined : combined.filter((m) => m.sourceId === activeSourceId);
    const hiddenMoviesSet = new Set(hiddenMovieIds);
    const blocked = new Set(activeProfile?.blockedCategories || []);
    const hidden = new Set(preferences.hiddenCategories || []);
    const adultKeywords = (activeProfile?.adultKeywords || ['adult', '18+', 'xxx']).map((k) =>
      k.toLowerCase()
    );
    const filtered = list.filter((m) => {
      if (hiddenMoviesSet.has(m.id)) return false;
      if (blocked.has(m.group) || hidden.has(m.group)) return false;
      if (activeProfile?.hideAdult) {
        const grp = m.group.toLowerCase();
        if (adultKeywords.some((kw) => kw && grp.includes(kw))) return false;
      }
      return true;
    });

    const seenMovieIds = new Set<string>();
    return filtered.map((m) => {
      const baseId = (m.id || '').trim() || `mov_${stableContentHash(`${m.sourceId}|${m.url}|${m.title}`)}`;
      let uniqueId = baseId;
      if (seenMovieIds.has(uniqueId)) {
        const suffix = stableContentHash(`${m.sourceId}|${m.url}|${m.title}`);
        uniqueId = `${baseId}__${suffix}`;
        let c = 2;
        while (seenMovieIds.has(uniqueId)) {
          uniqueId = `${baseId}__${suffix}_${c++}`;
        }
      }
      seenMovieIds.add(uniqueId);
      return uniqueId === m.id ? m : { ...m, id: uniqueId };
    });
  }, [userMovies, defaultMovies, hiddenMovieIds, activeSourceId, activeProfile, preferences.hiddenCategories]);

  const series = useMemo(() => {
    const adminDefaultSeries: SeriesItem[] = defaultSeries.map((ds) => {
      const ts = (ds.updatedAt as { toMillis?: () => number } | undefined)?.toMillis?.();
      const seasonsMap: Record<number, EpisodeItem[]> = {};
      for (const ep of ds.episodes || []) {
        const sn = Number(ep.seasonNumber) || 1;
        if (!seasonsMap[sn]) seasonsMap[sn] = [];
        seasonsMap[sn].push({
          id: ep.id,
          seasonNumber: sn,
          episodeNumber: Number(ep.episodeNumber) || 1,
          title: ep.title,
          url: ep.url,
          duration: ep.duration,
          poster: ep.poster,
        });
      }
      for (const sn of Object.keys(seasonsMap)) {
        seasonsMap[Number(sn)].sort((a, b) => a.episodeNumber - b.episodeNumber);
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
        seasons: seasonsMap,
        addedAt: ts || Math.max(0, 10_000 - (ds.order ?? 0)),
      };
    });

    const combined = [...adminDefaultSeries, ...userSeries];
    const list =
      activeSourceId === 'all' ? combined : combined.filter((s) => s.sourceId === activeSourceId);
    const blocked = new Set(activeProfile?.blockedCategories || []);
    const hidden = new Set(preferences.hiddenCategories || []);
    const adultKeywords = (activeProfile?.adultKeywords || ['adult', '18+', 'xxx']).map((k) =>
      k.toLowerCase()
    );
    return list.filter((s) => {
      if (blocked.has(s.group) || hidden.has(s.group)) return false;
      if (activeProfile?.hideAdult) {
        const grp = s.group.toLowerCase();
        if (adultKeywords.some((kw) => kw && grp.includes(kw))) return false;
      }
      return true;
    });
  }, [userSeries, defaultSeries, activeSourceId, activeProfile, preferences.hiddenCategories]);

  // EPG matching index (multi-key exact + alias + Romanian fuzzy prefix fallback)
  const epgByChannelId = useMemo(() => {
    const map = new Map<string, EpgProgram[]>();
    for (const p of epgPrograms) {
      const arr = map.get(p.channelId) || [];
      arr.push(p);
      map.set(p.channelId, arr);
    }
    for (const arr of map.values()) {
      arr.sort((a, b) => a.start - b.start);
    }
    return map;
  }, [epgPrograms]);

  const epgIndex = useMemo(() => {
    const byKey = new Map<string, string>();
    const normalizedEntries: { norm: string; id: string }[] = [];

    const register = (key: string, id: string, overwrite = false) => {
      if (!key) return;
      if (overwrite || !byKey.has(key)) {
        byKey.set(key, id);
      }
    };

    // Pass 1: Register exact IDs and primary normalized display names first so exact channels
    // (e.g., "PRO TV.ro") always win over stripped variants (e.g., "PRO TV INTERNATIONAL.ro")
    for (const ec of epgChannels) {
      if (!epgByChannelId.has(ec.id)) continue;
      register(ec.id.toLowerCase(), ec.id, true);
      const candidates = [ec.id, ec.displayName, ...(ec.aliases || [])];
      const seenNorms = new Set<string>();
      for (const raw of candidates) {
        if (!raw) continue;
        const primaryNorm = normalizeChannelName(raw);
        if (primaryNorm && !seenNorms.has(primaryNorm)) {
          seenNorms.add(primaryNorm);
          register(primaryNorm, ec.id, false);
          if (primaryNorm.length >= 4) {
            normalizedEntries.push({ norm: primaryNorm, id: ec.id });
          }
        }
      }
    }

    // Pass 2: Register secondary/alias match keys without overwriting any exact primary match
    for (const ec of epgChannels) {
      if (!epgByChannelId.has(ec.id)) continue;
      const candidates = [ec.id, ec.displayName, ...(ec.aliases || [])];
      for (const raw of candidates) {
        if (!raw) continue;
        for (const key of getChannelMatchKeys(raw)) {
          register(key, ec.id, false);
        }
      }
    }

    // Also index channel IDs that appear directly in programmes even if <channel> tag was missing
    for (const cid of epgByChannelId.keys()) {
      register(cid.toLowerCase(), cid, false);
      for (const key of getChannelMatchKeys(cid)) {
        register(key, cid, false);
      }
    }

    return { byKey, normalizedEntries };
  }, [epgChannels, epgByChannelId]);

  const channelEpgIdCache = useMemo(() => {
    const cache = new Map<string, string | null>();
    if (epgByChannelId.size === 0) return cache;

    const findMatch = (ch: ChannelItem): string | null => {
      if (ch.tvgId) {
        if (epgByChannelId.has(ch.tvgId)) return ch.tvgId;
        const exactLower = epgIndex.byKey.get(ch.tvgId.trim().toLowerCase());
        if (exactLower) return exactLower;
        for (const k of getChannelMatchKeys(ch.tvgId)) {
          const hit = epgIndex.byKey.get(k);
          if (hit) return hit;
        }
      }

      const nameCandidates = [ch.tvgName, ch.name].filter(Boolean) as string[];
      for (const raw of nameCandidates) {
        for (const k of getChannelMatchKeys(raw)) {
          const hit = epgIndex.byKey.get(k);
          if (hit) return hit;
        }
      }

      // Careful prefix fallback for names like "Antena 3" -> "Antena 3 CNN.ro"
      // Requires matching digit suffix (so "Digi Sport 1" never matches "Digi Sport 2")
      const primary = normalizeChannelName(ch.tvgName || ch.name);
      if (primary.length >= 4) {
        const chDigits = (primary.match(/\d+/g) || []).join(',');
        let bestId: string | null = null;
        let bestLenDiff = Infinity;
        for (const entry of epgIndex.normalizedEntries) {
          if (entry.norm.startsWith(primary) || primary.startsWith(entry.norm)) {
            const entryDigits = (entry.norm.match(/\d+/g) || []).join(',');
            if (chDigits !== entryDigits) continue;
            const diff = Math.abs(entry.norm.length - primary.length);
            if (diff < bestLenDiff && diff <= 8) {
              bestLenDiff = diff;
              bestId = entry.id;
            }
          }
        }
        if (bestId) return bestId;
      }

      return null;
    };

    for (const ch of channels) {
      cache.set(ch.id, findMatch(ch));
    }
    return cache;
  }, [channels, epgByChannelId, epgIndex]);

  const getProgramsForChannel = useCallback(
    (ch: ChannelItem): EpgProgram[] => {
      const offsetMs = (preferences.epgOffsetHours || 0) * 3600_000;
      let matchedId = channelEpgIdCache.get(ch.id);
      if (matchedId === undefined) {
        // Channel outside current channels list (fallback lookup)
        if (ch.tvgId && epgByChannelId.has(ch.tvgId)) {
          matchedId = ch.tvgId;
        } else {
          const keys = [
            ...(ch.tvgId ? getChannelMatchKeys(ch.tvgId) : []),
            ...(ch.tvgName ? getChannelMatchKeys(ch.tvgName) : []),
            ...getChannelMatchKeys(ch.name),
          ];
          matchedId = keys.map((k) => epgIndex.byKey.get(k)).find(Boolean) || null;
        }
      }
      const list = matchedId ? epgByChannelId.get(matchedId) || [] : [];
      if (!offsetMs || list.length === 0) return list;
      return list.map((p) => ({ ...p, start: p.start + offsetMs, stop: p.stop + offsetMs }));
    },
    [channelEpgIdCache, epgByChannelId, epgIndex, preferences.epgOffsetHours]
  );

  const getCurrentAndNextPrograms = useCallback(
    (ch: ChannelItem) => {
      const progs = getProgramsForChannel(ch);
      const len = progs.length;
      if (len === 0) return { current: null, next: [] };
      const now = Date.now();
      // Binary search on start-sorted EPG list (O(log n) instead of linear scan)
      let lo = 0;
      let hi = len - 1;
      let candidate = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >>> 1;
        if (progs[mid].start <= now) {
          candidate = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      if (candidate >= 0 && progs[candidate].stop > now) {
        return { current: progs[candidate], next: progs.slice(candidate + 1, candidate + 4) };
      }
      const nextStart = candidate + 1;
      return { current: null, next: nextStart < len ? progs.slice(nextStart, nextStart + 3) : [] };
    },
    [getProgramsForChannel]
  );

  const persistSourceMeta = async (source: PlaylistSource) => {
    if (source.accountInfo) {
      safeStorage.set(`xtream_info_${source.id}`, source.accountInfo);
    }
    setSources((prev) => {
      const next = [...prev.filter((s) => s.id !== source.id), source];
      safeStorage.set('sources_meta', next);
      return next;
    });

    if (!firebaseUser || !features.listSync) return;
    if (!firebaseUser.emailVerified) return;

    const firestoreDoc: Record<string, unknown> = {
      id: source.id,
      uid: firebaseUser.uid,
      name: source.name,
      type: source.type,
      isEncrypted: source.isEncrypted,
      refreshIntervalHours: source.refreshIntervalHours ?? 24,
      lastRefreshedAt: source.lastRefreshedAt ?? Date.now(),
      liveCount: source.liveCount ?? 0,
      movieCount: source.movieCount ?? 0,
      seriesCount: source.seriesCount ?? 0,
      createdAt: source.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (source.encryptedPayload) firestoreDoc.encryptedPayload = source.encryptedPayload;
    if (source.url) firestoreDoc.url = source.url;
    if (source.xtreamServer) firestoreDoc.xtreamServer = source.xtreamServer;
    if (source.xtreamUser) firestoreDoc.xtreamUser = source.xtreamUser;
    if (source.xtreamPass) firestoreDoc.xtreamPass = source.xtreamPass;

    try {
      await setDoc(doc(db, 'users', firebaseUser.uid, 'sources', source.id), firestoreDoc);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${firebaseUser.uid}/sources/${source.id}`);
    }
  };

  const fetchTextViaProxyOrDirect = async (url: string): Promise<string> => {
    const token = await getIdToken();
    try {
      const proxyRes = await fetch(buildProxyUrl(url, token));
      if (!proxyRes.ok) {
        const errJson = await proxyRes.json().catch(() => ({}));
        throw new Error(errJson.error || `Eroare HTTP ${proxyRes.status}`);
      }
      return await proxyRes.text();
    } catch (err) {
      if (err instanceof Error && err.message) throw err;
      throw new Error('Server inaccesibil sau blocat de CORS.', { cause: err });
    }
  };

  const addM3uSource = async (opts: {
    name: string;
    url?: string;
    rawText?: string;
    passphrase?: string;
  }): Promise<ImportSummary> => {
    if (!firebaseUser && !guestName) throw new Error('Scrie-ți numele pentru a continua.');
    if (sources.length >= limits.maxListsPerUser) {
      throw new Error(`Ai atins limita maximă de ${limits.maxListsPerUser} liste.`);
    }

    const sourceId = `src_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let text = opts.rawText || '';
    if (opts.url) {
      text = await fetchTextViaProxyOrDirect(opts.url);
    }
    if (!text.trim()) {
      throw new Error('Lista M3U este goală.');
    }

    setImportProgress(5);
    const parsed = await parseM3uInWorker(text, sourceId, (p) => setImportProgress(p));
    setImportProgress(null);

    if (parsed.channels.length + parsed.movies.length + parsed.series.length === 0) {
      throw new Error('Lista nu conține niciun canal, film sau serial valid.');
    }

    await mediaDb.saveSourceMedia(sourceId, parsed.channels, parsed.movies, parsed.series);
    setUserChannels((prev) => [...prev.filter((c) => c.sourceId !== sourceId), ...parsed.channels]);
    setUserMovies((prev) => [...prev.filter((m) => m.sourceId !== sourceId), ...parsed.movies]);
    setUserSeries((prev) => [...prev.filter((s) => s.sourceId !== sourceId), ...parsed.series]);

    const isEncrypted = Boolean(opts.passphrase && opts.passphrase.trim());
    const encryptedPayload =
      isEncrypted && opts.passphrase
        ? await encryptWithPassphrase(JSON.stringify({ url: opts.url || '' }), opts.passphrase)
        : undefined;

    const source: PlaylistSource = {
      id: sourceId,
      uid: firebaseUser?.uid || 'guest',
      name: opts.name.trim() || 'Listă M3U',
      type: opts.url ? 'm3u_url' : 'm3u_text',
      isEncrypted,
      ...(encryptedPayload ? { encryptedPayload } : opts.url ? { url: opts.url } : {}),
      refreshIntervalHours: 24,
      lastRefreshedAt: Date.now(),
      liveCount: parsed.channels.length,
      movieCount: parsed.movies.length,
      seriesCount: parsed.series.length,
    };

    await persistSourceMeta(source);
    if (parsed.epgUrl && epgPrograms.length === 0) {
      loadEpgFromUrl(parsed.epgUrl).catch(() => {});
    }
    return {
      channels: parsed.channels.length,
      movies: parsed.movies.length,
      series: parsed.series.length,
      duplicates: parsed.duplicatesIgnored,
    };
  };

  const addXtreamSource = async (opts: {
    name: string;
    creds: XtreamCredentials;
    passphrase?: string;
  }): Promise<ImportSummary> => {
    if (!firebaseUser && !guestName) throw new Error('Scrie-ți numele pentru a continua.');
    const sourceId = `src_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const token = await getIdToken();
    const { accountInfo, channels: chs, movies: movs, series: sers } = await xtreamLoadCatalog(
      opts.creds,
      sourceId,
      token
    );

    await mediaDb.saveSourceMedia(sourceId, chs, movs, sers);
    setUserChannels((prev) => [...prev, ...chs]);
    setUserMovies((prev) => [...prev, ...movs]);
    setUserSeries((prev) => [...prev, ...sers]);

    const isEncrypted = Boolean(opts.passphrase && opts.passphrase.trim());
    const encryptedPayload =
      isEncrypted && opts.passphrase
        ? await encryptWithPassphrase(JSON.stringify(opts.creds), opts.passphrase)
        : undefined;

    const source: PlaylistSource = {
      id: sourceId,
      uid: firebaseUser?.uid || 'guest',
      name: opts.name.trim() || 'Cont Xtream',
      type: 'xtream',
      isEncrypted,
      ...(encryptedPayload
        ? { encryptedPayload }
        : {
            xtreamServer: opts.creds.server,
            xtreamUser: opts.creds.username,
            xtreamPass: opts.creds.password,
          }),
      refreshIntervalHours: 24,
      lastRefreshedAt: Date.now(),
      liveCount: chs.length,
      movieCount: movs.length,
      seriesCount: sers.length,
      accountInfo,
    };

    await persistSourceMeta(source);

    // Load Xtream EPG automatically in background if EPG is empty
    loadEpgFromUrl(xtreamXmltvUrl(opts.creds)).catch(() => {});

    return {
      channels: chs.length,
      movies: movs.length,
      series: sers.length,
      duplicates: 0,
    };
  };

  const addManualChannel = async (ch: { name: string; url: string; logo: string; group: string }) => {
    if (!firebaseUser && !guestName) throw new Error('Scrie-ți numele pentru a continua.');
    const sourceId = 'manual_channels';
    const newChannel: ChannelItem = {
      id: `man_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sourceId,
      name: ch.name.trim(),
      number: userChannels.length + 1,
      logo: ch.logo.trim(),
      group: ch.group.trim() || 'Manuale',
      url: ch.url.trim(),
    };
    const nextChannels = [...userChannels, newChannel];
    setUserChannels(nextChannels);
    await mediaDb.saveSourceMedia(
      sourceId,
      nextChannels.filter((c) => c.sourceId === sourceId),
      [],
      []
    );
    const existingManual = sources.find((s) => s.id === sourceId);
    await persistSourceMeta({
      id: sourceId,
      uid: firebaseUser?.uid || 'guest',
      name: existingManual?.name || 'Canale manuale',
      type: 'manual',
      isEncrypted: false,
      refreshIntervalHours: 0,
      lastRefreshedAt: Date.now(),
      liveCount: nextChannels.filter((c) => c.sourceId === sourceId).length,
      movieCount: 0,
      seriesCount: 0,
    });
  };

  const saveMovie = async (input: MovieFormInput): Promise<MovieItem> => {
    if (!firebaseUser && !guestName) throw new Error('Scrie-ți numele pentru a continua.');
    const cleanTitle = input.title.trim().slice(0, 200);
    const cleanUrl = input.url.trim().slice(0, 2000);
    const cleanGroup = (input.group || 'Filme').trim().slice(0, 120) || 'Filme';
    const cleanPoster = (input.poster || '').trim().slice(0, 2000);

    if (!cleanTitle) throw new Error('Introdu titlul filmului.');
    if (!isValidHttpUrl(cleanUrl)) {
      throw new Error('Linkul filmului trebuie să înceapă cu http:// sau https://.');
    }
    if (cleanPoster && !isValidHttpUrl(cleanPoster)) {
      throw new Error('Linkul posterului trebuie să fie un URL valid (http:// sau https://).');
    }

    const isEditingDefault = Boolean(
      input.id && (input.sourceId === 'default_admin' || input.id.startsWith('defm_'))
    );
    const shouldSaveToFirestore = isAdmin && (!input.id || isEditingDefault);

    if (shouldSaveToFirestore) {
      const rawId = isEditingDefault
        ? input.id!.replace(/^defm_/, '').replace(/__.*$/, '')
        : `mov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const existingDefault = defaultMovies.find((dm) => dm.id === rawId);
      const payload: Record<string, unknown> = {
        id: rawId,
        title: cleanTitle,
        group: cleanGroup,
        url: cleanUrl,
        enabled: existingDefault ? existingDefault.enabled : true,
        order: existingDefault ? existingDefault.order : defaultMovies.length,
        updatedAt: serverTimestamp(),
      };
      if (cleanPoster) payload.poster = cleanPoster;
      if (input.year?.trim()) payload.year = input.year.trim().slice(0, 20);
      if (input.rating?.trim()) payload.rating = input.rating.trim().slice(0, 20);
      if (input.duration?.trim()) payload.duration = input.duration.trim().slice(0, 40);
      if (input.genre?.trim()) payload.genre = input.genre.trim().slice(0, 200);
      if (input.plot?.trim()) payload.plot = input.plot.trim().slice(0, 4000);
      if (input.cast?.trim()) payload.cast = input.cast.trim().slice(0, 1000);
      if (input.director?.trim()) payload.director = input.director.trim().slice(0, 300);
      if (input.trailerUrl?.trim()) payload.trailerUrl = input.trailerUrl.trim().slice(0, 500);
      if (input.subtitleUrl?.trim()) payload.subtitleUrl = input.subtitleUrl.trim().slice(0, 1000);

      // Sync subtitle mapping on server so playback always resolves subtitles even if Firestore rules haven't been redeployed yet
      if (input.subtitleUrl !== undefined) {
        const token = await getIdToken().catch(() => null);
        await fetch('/api/subtitles/bind', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            movieId: rawId,
            movieUrl: cleanUrl,
            subtitleUrl: input.subtitleUrl.trim(),
          }),
        }).catch(() => {});
      }

      try {
        await setDoc(doc(db, 'defaultMovies', rawId), payload);
      } catch (err) {
        if ('subtitleUrl' in payload) {
          const cleanPayload = { ...payload };
          delete cleanPayload.subtitleUrl;
          await setDoc(doc(db, 'defaultMovies', rawId), cleanPayload);
        } else {
          handleFirestoreError(err, OperationType.WRITE, `defaultMovies/${rawId}`);
          throw err;
        }
      }

      // Automatically mirror saved SilTV movie (+ subtitle) to ZonaFilme
      try {
        const syncToken = await getIdToken().catch(() => null);
        if (syncToken) {
          await fetch('/api/admin/sync-zonafilme', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${syncToken}`,
            },
            body: JSON.stringify({
              movie: {
                id: rawId,
                title: cleanTitle,
                group: cleanGroup,
                url: cleanUrl,
                poster: cleanPoster,
                year: input.year?.trim() || '',
                rating: input.rating?.trim() || '',
                duration: input.duration?.trim() || '',
                genre: input.genre?.trim() || '',
                plot: input.plot?.trim() || '',
                cast: input.cast?.trim() || '',
                director: input.director?.trim() || '',
                trailerUrl: input.trailerUrl?.trim() || '',
                subtitleUrl: input.subtitleUrl?.trim() || '',
                enabled: existingDefault ? existingDefault.enabled : true,
              },
            }),
          }).catch(() => {});
        }
      } catch {
        // Non-fatal: movie is already saved on SilTV
      }

      return {
        id: `defm_${rawId}`,
        sourceId: 'default_admin',
        title: cleanTitle,
        poster: cleanPoster,
        group: cleanGroup,
        url: cleanUrl,
        year: input.year?.trim() || undefined,
        rating: input.rating?.trim() || undefined,
        duration: input.duration?.trim() || undefined,
        genre: input.genre?.trim() || undefined,
        plot: input.plot?.trim() || undefined,
        cast: input.cast?.trim() || undefined,
        director: input.director?.trim() || undefined,
        trailerUrl: input.trailerUrl?.trim() || undefined,
        subtitleUrl: input.subtitleUrl?.trim() || undefined,
        addedAt: Date.now(),
      };
    }

    if (isEditingDefault && !isAdmin) {
      throw new Error('Doar administratorul poate edita filmele globale.');
    }

    const existingLocal = input.id ? userMovies.find((m) => m.id === input.id) : null;
    const sourceId = existingLocal?.sourceId || input.sourceId || 'manual_movies';
    const localMovie: MovieItem = {
      id: existingLocal?.id || `movloc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sourceId,
      title: cleanTitle,
      poster: cleanPoster,
      group: cleanGroup,
      url: cleanUrl,
      year: input.year?.trim().slice(0, 20) || undefined,
      rating: input.rating?.trim().slice(0, 20) || undefined,
      duration: input.duration?.trim().slice(0, 40) || undefined,
      genre: input.genre?.trim().slice(0, 200) || undefined,
      plot: input.plot?.trim().slice(0, 4000) || undefined,
      cast: input.cast?.trim().slice(0, 1000) || undefined,
      director: input.director?.trim().slice(0, 300) || undefined,
      trailerUrl: input.trailerUrl?.trim().slice(0, 500) || undefined,
      subtitleUrl: input.subtitleUrl?.trim().slice(0, 1000) || undefined,
      streamId: existingLocal?.streamId,
      containerExt: existingLocal?.containerExt,
      addedAt: existingLocal?.addedAt || Date.now(),
    };

    const nextUserMovies = existingLocal
      ? userMovies.map((m) => (m.id === localMovie.id ? localMovie : m))
      : [localMovie, ...userMovies];

    setUserMovies(nextUserMovies);
    await mediaDb.putMovies([localMovie]);

    if (sourceId === 'manual_movies') {
      const existingSrc = sources.find((s) => s.id === sourceId);
      await persistSourceMeta({
        id: sourceId,
        uid: firebaseUser?.uid || 'guest',
        name: existingSrc?.name || 'Filme adăugate manual',
        type: 'manual',
        isEncrypted: false,
        refreshIntervalHours: 0,
        lastRefreshedAt: Date.now(),
        liveCount: 0,
        movieCount: nextUserMovies.filter((m) => m.sourceId === sourceId).length,
        seriesCount: 0,
      });
    }

    return localMovie;
  };

  const deleteMovie = async (movie: MovieItem): Promise<void> => {
    if (movie.sourceId === 'default_admin' || movie.id.startsWith('defm_')) {
      const rawId = movie.id.replace(/^defm_/, '').replace(/__.*$/, '');
      if (isAdmin) {
        try {
          await deleteDoc(doc(db, 'defaultMovies', rawId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `defaultMovies/${rawId}`);
          throw err;
        }
      } else {
        setHiddenMovieIds((prev) => {
          if (prev.includes(movie.id)) return prev;
          const next = [...prev, movie.id];
          safeStorage.set('hidden_movie_ids_v1', next);
          return next;
        });
      }
      return;
    }

    await mediaDb.deleteMoviesByIds([movie.id]);
    const nextUserMovies = userMovies.filter((m) => m.id !== movie.id);
    setUserMovies(nextUserMovies);
    const parentSource = sources.find((s) => s.id === movie.sourceId);
    if (parentSource) {
      const remainingCount = nextUserMovies.filter((m) => m.sourceId === parentSource.id).length;
      await persistSourceMeta({ ...parentSource, movieCount: remainingCount });
    }
  };

  const addDemoSource = async (): Promise<ImportSummary> => {
    if (!firebaseUser && !guestName) throw new Error('Scrie-ți numele pentru a continua.');
    const sourceId = 'demo';
    await mediaDb.saveSourceMedia(sourceId, DEMO_CHANNELS, [], []);
    setUserChannels((prev) => [...prev.filter((c) => c.sourceId !== sourceId), ...DEMO_CHANNELS]);
    await persistSourceMeta({
      id: sourceId,
      uid: firebaseUser?.uid || 'guest',
      name: 'Demo (Streamuri publice de test)',
      type: 'demo',
      isEncrypted: false,
      refreshIntervalHours: 0,
      lastRefreshedAt: Date.now(),
      liveCount: DEMO_CHANNELS.length,
      movieCount: 0,
      seriesCount: 0,
    });
    return { channels: DEMO_CHANNELS.length, movies: 0, series: 0, duplicates: 0 };
  };

  const refreshSource = async (source: PlaylistSource, passphrase?: string): Promise<ImportSummary> => {
    let url = source.url;
    let xtreamCreds: XtreamCredentials | null =
      source.xtreamServer && source.xtreamUser && source.xtreamPass
        ? { server: source.xtreamServer, username: source.xtreamUser, password: source.xtreamPass }
        : null;

    if (source.isEncrypted && source.encryptedPayload) {
      if (!passphrase) throw new Error('Introdu fraza secretă pentru a decripta sursa.');
      const plain = JSON.parse(await decryptWithPassphrase(source.encryptedPayload, passphrase));
      if (source.type === 'xtream') xtreamCreds = plain;
      else url = plain.url;
    }

    if (source.type === 'm3u_url' && url) {
      const text = await fetchTextViaProxyOrDirect(url);
      const parsed = await parseM3uInWorker(text, source.id);
      await mediaDb.saveSourceMedia(source.id, parsed.channels, parsed.movies, parsed.series);
      setUserChannels((prev) => [...prev.filter((c) => c.sourceId !== source.id), ...parsed.channels]);
      setUserMovies((prev) => [...prev.filter((m) => m.sourceId !== source.id), ...parsed.movies]);
      setUserSeries((prev) => [...prev.filter((s) => s.sourceId !== source.id), ...parsed.series]);
      await persistSourceMeta({
        ...source,
        lastRefreshedAt: Date.now(),
        liveCount: parsed.channels.length,
        movieCount: parsed.movies.length,
        seriesCount: parsed.series.length,
      });
      return {
        channels: parsed.channels.length,
        movies: parsed.movies.length,
        series: parsed.series.length,
        duplicates: parsed.duplicatesIgnored,
      };
    }

    if (source.type === 'xtream' && xtreamCreds) {
      const token = await getIdToken();
      const { accountInfo, channels: chs, movies: movs, series: sers } = await xtreamLoadCatalog(
        xtreamCreds,
        source.id,
        token
      );
      await mediaDb.saveSourceMedia(source.id, chs, movs, sers);
      setUserChannels((prev) => [...prev.filter((c) => c.sourceId !== source.id), ...chs]);
      setUserMovies((prev) => [...prev.filter((m) => m.sourceId !== source.id), ...movs]);
      setUserSeries((prev) => [...prev.filter((s) => s.sourceId !== source.id), ...sers]);
      await persistSourceMeta({
        ...source,
        accountInfo,
        lastRefreshedAt: Date.now(),
        liveCount: chs.length,
        movieCount: movs.length,
        seriesCount: sers.length,
      });
      return { channels: chs.length, movies: movs.length, series: sers.length, duplicates: 0 };
    }

    throw new Error('Această sursă nu suportă reîmprospătarea automată.');
  };

  const renameSource = async (sourceId: string, newName: string) => {
    if (!firebaseUser && !guestName) return;
    const target = sources.find((s) => s.id === sourceId);
    if (!target) return;
    await persistSourceMeta({ ...target, name: newName.trim() });
  };

  const deleteSource = async (sourceId: string) => {
    const removedChannelIds = new Set(
      userChannels.filter((c) => c.sourceId === sourceId).map((c) => c.id)
    );
    await mediaDb.removeSourceMedia(sourceId);
    setUserChannels((prev) => prev.filter((c) => c.sourceId !== sourceId));
    setUserMovies((prev) => prev.filter((m) => m.sourceId !== sourceId));
    setUserSeries((prev) => prev.filter((s) => s.sourceId !== sourceId));
    if (removedChannelIds.size > 0) {
      setChannelHealth((prev) => {
        const next = { ...prev };
        for (const cid of removedChannelIds) {
          delete next[cid];
        }
        channelHealthRef.current = next;
        safeStorage.set('channel_health_v1', next);
        return next;
      });
    }
    safeStorage.remove(`xtream_info_${sourceId}`);
    setSources((prev) => {
      const next = prev.filter((s) => s.id !== sourceId);
      safeStorage.set('sources_meta', next);
      return next;
    });
    if (firebaseUser) {
      await deleteDoc(doc(db, 'users', firebaseUser.uid, 'sources', sourceId)).catch(() => {});
    }
    if (activeSourceId === sourceId) setActiveSourceId('all');
  };

  const cleanupHealthIds = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setChannelHealth((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const id of ids) {
        if (id in next) {
          delete next[id];
          changed = true;
        }
      }
      if (!changed) return prev;
      channelHealthRef.current = next;
      safeStorage.set('channel_health_v1', next);
      return next;
    });
  }, []);

  const deleteChannel = async (channel: ChannelItem) => {
    if (channel.isDefault || channel.sourceId === 'default_admin') {
      const rawId = channel.id.replace(/^def_/, '').replace(/__.*$/, '');
      if (isAdmin) {
        try {
          await deleteDoc(doc(db, 'defaultChannels', rawId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `defaultChannels/${rawId}`);
          throw err;
        }
      } else {
        setHiddenChannelIds((prev) => {
          if (prev.includes(channel.id)) return prev;
          const next = [...prev, channel.id];
          safeStorage.set('hidden_channel_ids_v1', next);
          return next;
        });
      }
      cleanupHealthIds([channel.id]);
      return;
    }

    await mediaDb.deleteChannelsByIds([channel.id]);
    const nextUserChannels = userChannels.filter((c) => c.id !== channel.id);
    setUserChannels(nextUserChannels);
    const parentSource = sources.find((s) => s.id === channel.sourceId);
    if (parentSource) {
      const remainingCount = nextUserChannels.filter((c) => c.sourceId === parentSource.id).length;
      await persistSourceMeta({ ...parentSource, liveCount: remainingCount });
    }
    cleanupHealthIds([channel.id]);
  };

  const deleteChannels = async (
    targets: ChannelItem[]
  ): Promise<{
    deletedCount: number;
    firestoreCount: number;
    localCount: number;
  }> => {
    if (!targets || targets.length === 0) {
      return { deletedCount: 0, firestoreCount: 0, localCount: 0 };
    }

    const dedupMap = new Map<string, ChannelItem>();
    for (const ch of targets) {
      if (ch && ch.id && !dedupMap.has(ch.id)) {
        dedupMap.set(ch.id, ch);
      }
    }
    const uniqueTargets = Array.from(dedupMap.values());
    if (uniqueTargets.length === 0) {
      return { deletedCount: 0, firestoreCount: 0, localCount: 0 };
    }

    const defaultTargets = uniqueTargets.filter((ch) => ch.isDefault || ch.sourceId === 'default_admin');
    const localTargets = uniqueTargets.filter((ch) => !ch.isDefault && ch.sourceId !== 'default_admin');

    let firestoreCount = 0;
    let localCount = 0;

    if (defaultTargets.length > 0) {
      if (isAdmin) {
        const CHUNK = 450;
        for (let i = 0; i < defaultTargets.length; i += CHUNK) {
          const slice = defaultTargets.slice(i, i + CHUNK);
          const batch = writeBatch(db);
          for (const ch of slice) {
            const rawId = ch.id.replace(/^def_/, '').replace(/__.*$/, '');
            batch.delete(doc(db, 'defaultChannels', rawId));
          }
          try {
            await batch.commit();
            firestoreCount += slice.length;
          } catch (err) {
            handleFirestoreError(err, OperationType.DELETE, 'defaultChannels');
            throw err;
          }
        }
      } else {
        const idsToHide = defaultTargets.map((c) => c.id);
        setHiddenChannelIds((prev) => {
          const merged = Array.from(new Set([...prev, ...idsToHide]));
          safeStorage.set('hidden_channel_ids_v1', merged);
          return merged;
        });
        localCount += idsToHide.length;
      }
    }

    if (localTargets.length > 0) {
      const localIds = localTargets.map((c) => c.id);
      const localIdSet = new Set(localIds);
      await mediaDb.deleteChannelsByIds(localIds);
      const nextUserChannels = userChannels.filter((c) => !localIdSet.has(c.id));
      setUserChannels(nextUserChannels);
      const touchedSourceIds = new Set(localTargets.map((c) => c.sourceId));
      for (const sid of touchedSourceIds) {
        const src = sources.find((s) => s.id === sid);
        if (src) {
          const remaining = nextUserChannels.filter((c) => c.sourceId === sid).length;
          await persistSourceMeta({ ...src, liveCount: remaining });
        }
      }
      localCount += localIds.length;
    }

    cleanupHealthIds(uniqueTargets.map((c) => c.id));
    return {
      deletedCount: firestoreCount + localCount,
      firestoreCount,
      localCount,
    };
  };

  const deleteOfflineChannels = async (): Promise<{
    deletedCount: number;
    firestoreCount: number;
    localCount: number;
  }> => {
    const offline = channelsRef.current.filter(
      (ch) => channelHealthRef.current[ch.id]?.status === 'offline'
    );
    return deleteChannels(offline);
  };

  const loadEpgFromUrl = useCallback(
    async (url: string, opts?: { forceRefresh?: boolean }): Promise<number> => {
      const cleanUrl = url.trim();
      if (!isValidHttpUrl(cleanUrl)) {
        throw new Error('Linkul EPG trebuie să înceapă cu http:// sau https://.');
      }

      // Reuse fresh (< 24h) IndexedDB cache for the same EPG URL unless forceRefresh is requested
      if (!opts?.forceRefresh) {
        const cached = await mediaDb.loadEpg();
        if (cached.isFresh && cached.meta?.url === cleanUrl) {
          setEpgChannels(cached.channels);
          setEpgPrograms(cached.programs);
          setEpgSourceUrl(cleanUrl);
          setEpgLastUpdated(cached.meta.updatedAt);
          return cached.programs.length;
        }
      }

      setEpgLoading(true);
      setEpgError(null);
      try {
        const token = await getIdToken();
        const params = new URLSearchParams({ url: cleanUrl });
        if (opts?.forceRefresh) params.set('refresh', '1');
        if (token) params.set('st', token);

        const res = await fetch(`/api/epg?${params.toString()}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          throw new Error(
            (errBody as { error?: string }).error || `Eroare la descărcarea EPG (HTTP ${res.status}).`
          );
        }
        const buf = await res.arrayBuffer();
        const xml = await decompressGzipIfNeeded(buf, cleanUrl);
        const parsed = await parseXmltvInWorker(xml);
        if (parsed.programs.length === 0) {
          throw new Error('Fișierul EPG nu conține programe valide.');
        }
        const meta = await mediaDb.saveEpg(parsed.channels, parsed.programs, cleanUrl);
        setEpgChannels(parsed.channels);
        setEpgPrograms(parsed.programs);
        setEpgSourceUrl(cleanUrl);
        setEpgLastUpdated(meta.updatedAt);
        safeStorage.set('epg_meta_v1', { url: cleanUrl, updatedAt: meta.updatedAt });
        return parsed.programs.length;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Eroare la încărcarea EPG.';
        setEpgError(msg);
        throw new Error(msg, { cause: err });
      } finally {
        setEpgLoading(false);
      }
    },
    [getIdToken]
  );

  const loadEpgFromFile = useCallback(async (file: File): Promise<number> => {
    setEpgLoading(true);
    setEpgError(null);
    try {
      const buf = await file.arrayBuffer();
      const xml = await decompressGzipIfNeeded(buf, file.name);
      const parsed = await parseXmltvInWorker(xml);
      if (parsed.programs.length === 0) {
        throw new Error('Fișierul XMLTV nu conține programe valide.');
      }
      const meta = await mediaDb.saveEpg(parsed.channels, parsed.programs, file.name);
      setEpgChannels(parsed.channels);
      setEpgPrograms(parsed.programs);
      setEpgSourceUrl(file.name);
      setEpgLastUpdated(meta.updatedAt);
      safeStorage.set('epg_meta_v1', { url: file.name, updatedAt: meta.updatedAt });
      return parsed.programs.length;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Eroare la citirea fișierului EPG.';
      setEpgError(msg);
      throw new Error(msg, { cause: err });
    } finally {
      setEpgLoading(false);
    }
  }, []);

  const refreshEpg = useCallback(async (): Promise<number> => {
    const candidateUrl =
      (epgSourceUrl && isValidHttpUrl(epgSourceUrl) ? epgSourceUrl : '') ||
      defaultEpgSources[0]?.url ||
      DEFAULT_EPG_PRESETS[0].url;
    return loadEpgFromUrl(candidateUrl, { forceRefresh: true });
  }, [epgSourceUrl, defaultEpgSources, loadEpgFromUrl]);

  // Auto-load EPG automatically when user has channels and EPG is empty or stale (> 24h)
  useEffect(() => {
    if (!isApproved || loadingMedia || features.epg === false) return;
    if (epgAutoLoadAttemptedRef.current) return;

    const isStale = epgLastUpdated ? Date.now() - epgLastUpdated >= EPG_CACHE_TTL_MS : false;
    const needsInitial = epgPrograms.length === 0 && (channels.length > 0 || defaultEpgSources.length > 0);
    if (!needsInitial && !isStale) return;

    epgAutoLoadAttemptedRef.current = true;
    const candidates = Array.from(
      new Set(
        [
          defaultEpgSources[0]?.url,
          isValidHttpUrl(epgSourceUrl) ? epgSourceUrl : undefined,
          ...DEFAULT_EPG_PRESETS.map((p) => p.url),
        ].filter((u): u is string => Boolean(u && isValidHttpUrl(u)))
      )
    );

    (async () => {
      for (const candidate of candidates) {
        try {
          const count = await loadEpgFromUrl(candidate);
          if (count > 0) return;
        } catch {
          // Try next Romanian EPG fallback source
        }
      }
    })();
  }, [
    isApproved,
    loadingMedia,
    features.epg,
    epgPrograms.length,
    epgLastUpdated,
    epgSourceUrl,
    channels.length,
    defaultEpgSources,
    loadEpgFromUrl,
  ]);

  const profileId = activeProfile?.id || 'default';

  const isFavorite = useCallback(
    (mediaType: MediaType, itemId: string) =>
      favorites.some((f) => f.profileId === profileId && f.mediaType === mediaType && f.itemId === itemId),
    [favorites, profileId]
  );

  const toggleFavorite = async (item: {
    mediaType: MediaType;
    itemId: string;
    title: string;
    logo: string;
    group: string;
    url: string;
  }) => {
    if (!firebaseUser && !guestName) return;
    const existing = favorites.find(
      (f) => f.profileId === profileId && f.mediaType === item.mediaType && f.itemId === item.itemId
    );
    if (!firebaseUser) {
      if (existing) {
        setFavorites((prev) => {
          const next = prev.filter((f) => f.id !== existing.id);
          safeStorage.set('guest_favorites_v1', next);
          return next;
        });
        return;
      }
      const favId = `fav_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const newFav: FavoriteItem = {
        id: favId,
        uid: 'guest',
        profileId,
        mediaType: item.mediaType,
        itemId: item.itemId,
        title: item.title,
        logo: item.logo,
        group: item.group,
        url: item.url,
        order: favorites.length,
      };
      setFavorites((prev) => {
        const next = [...prev, newFav];
        safeStorage.set('guest_favorites_v1', next);
        return next;
      });
      return;
    }

    if (existing) {
      await deleteDoc(doc(db, 'users', firebaseUser.uid, 'favorites', existing.id));
      return;
    }
    const favId = `fav_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newFav: FavoriteItem = {
      id: favId,
      uid: firebaseUser.uid,
      profileId,
      mediaType: item.mediaType,
      itemId: item.itemId,
      title: item.title,
      logo: item.logo,
      group: item.group,
      url: item.url,
      order: favorites.length,
    };
    await setDoc(doc(db, 'users', firebaseUser.uid, 'favorites', favId), {
      ...newFav,
      createdAt: serverTimestamp(),
    });
  };

  const reorderFavorites = async (mediaType: MediaType, orderedIds: string[]) => {
    if (!firebaseUser && !guestName) return;
    if (!firebaseUser) {
      setFavorites((prev) => {
        const orderMap = new Map(orderedIds.map((id, idx) => [id, idx]));
        const next = prev
          .map((f) => (f.mediaType === mediaType && orderMap.has(f.id) ? { ...f, order: orderMap.get(f.id)! } : f))
          .sort((a, b) => a.order - b.order);
        safeStorage.set('guest_favorites_v1', next);
        return next;
      });
      return;
    }
    const batch = writeBatch(db);
    orderedIds.forEach((id, idx) => {
      const ref = doc(db, 'users', firebaseUser.uid, 'favorites', id);
      batch.update(ref, { order: idx });
    });
    await batch.commit();
  };

  const buildWatchlistDocId = useCallback(
    (mediaType: 'movie' | 'series', itemId: string) => {
      const safeProfile = profileId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24) || 'default';
      return `wl_${safeProfile}_${mediaType}_${stableContentHash(itemId)}`;
    },
    [profileId]
  );

  const isInWatchlist = useCallback(
    (mediaType: 'movie' | 'series', itemId: string) =>
      watchlist.some(
        (w) => w.profileId === profileId && w.mediaType === mediaType && w.itemId === itemId
      ),
    [watchlist, profileId]
  );

  const getWatchlistItem = useCallback(
    (mediaType: 'movie' | 'series', itemId: string): WatchlistItem | null =>
      watchlist.find(
        (w) => w.profileId === profileId && w.mediaType === mediaType && w.itemId === itemId
      ) || null,
    [watchlist, profileId]
  );

  const persistWatchlistItem = useCallback(
    async (docData: WatchlistItem) => {
      if (!firebaseUser) {
        setWatchlist((prev) => {
          const next = [docData, ...prev.filter((w) => w.id !== docData.id)].sort(
            (a, b) => b.updatedAt - a.updatedAt
          );
          safeStorage.set('guest_watchlist_v1', next);
          return next;
        });
        return;
      }
      if (!firebaseUser.emailVerified) return;

      const cleanDoc: Record<string, unknown> = {
        id: docData.id,
        uid: firebaseUser.uid,
        profileId: docData.profileId,
        mediaType: docData.mediaType,
        itemId: docData.itemId.slice(0, 256),
        title: docData.title.slice(0, 200),
        poster: (docData.poster || '').slice(0, 2000),
        group: (docData.group || '').slice(0, 120),
        status: docData.status,
        position: Number.isFinite(docData.position) ? docData.position : 0,
        duration: Number.isFinite(docData.duration) ? docData.duration : 0,
        addedAt: docData.addedAt,
        updatedAt: docData.updatedAt,
      };
      if (docData.url) cleanDoc.url = docData.url.slice(0, 2000);
      if (docData.year) cleanDoc.year = docData.year.slice(0, 20);
      if (typeof docData.seasonNumber === 'number') cleanDoc.seasonNumber = docData.seasonNumber;
      if (typeof docData.episodeNumber === 'number') cleanDoc.episodeNumber = docData.episodeNumber;
      if (docData.episodeId) cleanDoc.episodeId = docData.episodeId.slice(0, 256);
      if (docData.episodeTitle) cleanDoc.episodeTitle = docData.episodeTitle.slice(0, 200);

      try {
        await setDoc(doc(db, 'users', firebaseUser.uid, 'watchlist', docData.id), cleanDoc);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${firebaseUser.uid}/watchlist/${docData.id}`);
      }
    },
    [firebaseUser]
  );

  const addToWatchlist = useCallback(
    async (item: WatchlistAddInput): Promise<WatchlistItem | null> => {
      if (!firebaseUser && !guestName) return null;
      const existing = watchlistRef.current.find(
        (w) => w.profileId === profileId && w.mediaType === item.mediaType && w.itemId === item.itemId
      );
      const nowTs = Date.now();

      // Pre-populate progress from existing watchProgress if available
      const matchingProgress = watchProgressRef.current.find((wp) => {
        if (wp.profileId !== profileId || wp.mediaType !== item.mediaType) return false;
        if (item.mediaType === 'movie') return wp.itemId === item.itemId;
        return wp.seriesId === item.itemId || wp.itemId === item.itemId || wp.itemId.startsWith(`${item.itemId}_`);
      });

      const derivedStatus: WatchlistStatus =
        item.status ||
        existing?.status ||
        (matchingProgress?.completed
          ? 'completed'
          : matchingProgress && matchingProgress.position > 0
          ? 'watching'
          : 'plan_to_watch');

      const docId = existing?.id || buildWatchlistDocId(item.mediaType, item.itemId);
      const docData: WatchlistItem = {
        id: docId,
        uid: firebaseUser?.uid || 'guest',
        profileId,
        mediaType: item.mediaType,
        itemId: item.itemId,
        title: item.title.trim() || 'Fără titlu',
        poster: item.poster || '',
        group: item.group || (item.mediaType === 'movie' ? 'Filme' : 'Seriale'),
        ...(item.url ? { url: item.url } : existing?.url ? { url: existing.url } : {}),
        ...(item.year ? { year: item.year } : existing?.year ? { year: existing.year } : {}),
        status: derivedStatus,
        position: existing?.position ?? matchingProgress?.position ?? 0,
        duration: existing?.duration ?? matchingProgress?.duration ?? 0,
        ...(existing?.seasonNumber !== undefined
          ? { seasonNumber: existing.seasonNumber }
          : matchingProgress?.seasonNumber !== undefined
          ? { seasonNumber: matchingProgress.seasonNumber }
          : {}),
        ...(existing?.episodeNumber !== undefined
          ? { episodeNumber: existing.episodeNumber }
          : matchingProgress?.episodeNumber !== undefined
          ? { episodeNumber: matchingProgress.episodeNumber }
          : {}),
        ...(existing?.episodeId
          ? { episodeId: existing.episodeId }
          : matchingProgress?.episodeId
          ? { episodeId: matchingProgress.episodeId }
          : {}),
        ...(existing?.episodeTitle ? { episodeTitle: existing.episodeTitle } : {}),
        addedAt: existing?.addedAt || nowTs,
        updatedAt: nowTs,
      };

      await persistWatchlistItem(docData);
      return docData;
    },
    [firebaseUser, guestName, profileId, buildWatchlistDocId, persistWatchlistItem]
  );

  const removeFromWatchlist = useCallback(
    async (mediaType: 'movie' | 'series', itemId: string): Promise<void> => {
      if (!firebaseUser && !guestName) return;
      const existing = watchlistRef.current.find(
        (w) => w.profileId === profileId && w.mediaType === mediaType && w.itemId === itemId
      );
      const docId = existing?.id || buildWatchlistDocId(mediaType, itemId);

      if (!firebaseUser) {
        setWatchlist((prev) => {
          const next = prev.filter((w) => w.id !== docId);
          safeStorage.set('guest_watchlist_v1', next);
          return next;
        });
        return;
      }
      await deleteDoc(doc(db, 'users', firebaseUser.uid, 'watchlist', docId)).catch(() => {});
    },
    [firebaseUser, guestName, profileId, buildWatchlistDocId]
  );

  const toggleWatchlist = useCallback(
    async (item: WatchlistAddInput): Promise<boolean> => {
      const existing = watchlistRef.current.find(
        (w) => w.profileId === profileId && w.mediaType === item.mediaType && w.itemId === item.itemId
      );
      if (existing) {
        await removeFromWatchlist(item.mediaType, item.itemId);
        return false;
      }
      await addToWatchlist(item);
      return true;
    },
    [profileId, addToWatchlist, removeFromWatchlist]
  );

  const updateWatchlistProgress = useCallback(
    async (
      mediaType: 'movie' | 'series',
      itemId: string,
      patch: WatchlistProgressPatch
    ): Promise<void> => {
      if (!firebaseUser && !guestName) return;
      const existing = watchlistRef.current.find(
        (w) => w.profileId === profileId && w.mediaType === mediaType && w.itemId === itemId
      );
      if (!existing) return;

      const updated: WatchlistItem = {
        ...existing,
        ...patch,
        updatedAt: Date.now(),
      };
      await persistWatchlistItem(updated);
    },
    [firebaseUser, guestName, profileId, persistWatchlistItem]
  );

  const saveWatchProgress = async (
    item: Omit<WatchProgressItem, 'id' | 'uid' | 'profileId' | 'updatedAt'>
  ) => {
    if (!firebaseUser && !guestName) return;
    const safeId = `wp_${profileId}_${item.itemId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 90)}`;
    const nowTs = Date.now();
    const docData: WatchProgressItem = {
      ...item,
      id: safeId,
      uid: firebaseUser?.uid || 'guest',
      profileId,
      updatedAt: nowTs,
    };

    if (!firebaseUser) {
      setWatchProgress((prev) => {
        const next = [docData, ...prev.filter((w) => w.id !== safeId)].slice(0, 120);
        safeStorage.set('guest_progress_v1', next);
        return next;
      });
    } else if (firebaseUser.emailVerified) {
      const cleanDoc: Record<string, unknown> = {
        id: docData.id,
        uid: firebaseUser.uid,
        profileId: docData.profileId,
        mediaType: docData.mediaType,
        itemId: docData.itemId.slice(0, 256),
        title: docData.title.slice(0, 200),
        poster: (docData.poster || '').slice(0, 2000),
        url: (docData.url || '').slice(0, 2000),
        position: docData.position,
        duration: docData.duration,
        completed: docData.completed,
        updatedAt: docData.updatedAt,
      };
      if (docData.seriesId) cleanDoc.seriesId = docData.seriesId.slice(0, 256);
      if (docData.episodeId) cleanDoc.episodeId = docData.episodeId.slice(0, 256);
      if (docData.subtitle) cleanDoc.subtitle = docData.subtitle.slice(0, 200);
      if (typeof docData.seasonNumber === 'number') cleanDoc.seasonNumber = docData.seasonNumber;
      if (typeof docData.episodeNumber === 'number') cleanDoc.episodeNumber = docData.episodeNumber;

      await setDoc(doc(db, 'users', firebaseUser.uid, 'watchProgress', safeId), cleanDoc, {
        merge: true,
      }).catch(() => {});
    }

    // Automatically synchronize progress with Watchlist if this movie or series is saved in Watchlist
    if (item.mediaType === 'movie' || item.mediaType === 'series') {
      const targetId = item.mediaType === 'series' ? item.seriesId || item.itemId : item.itemId;
      const wlEntry = watchlistRef.current.find(
        (w) => w.profileId === profileId && w.mediaType === item.mediaType && w.itemId === targetId
      );
      if (wlEntry) {
        const nextStatus: WatchlistStatus = item.completed
          ? item.mediaType === 'movie'
            ? 'completed'
            : wlEntry.status === 'completed'
            ? 'completed'
            : 'watching'
          : item.position > 0
          ? 'watching'
          : wlEntry.status;

        await persistWatchlistItem({
          ...wlEntry,
          status: nextStatus,
          position: item.position,
          duration: item.duration,
          ...(typeof item.seasonNumber === 'number' ? { seasonNumber: item.seasonNumber } : {}),
          ...(typeof item.episodeNumber === 'number' ? { episodeNumber: item.episodeNumber } : {}),
          ...(item.episodeId ? { episodeId: item.episodeId } : {}),
          ...(item.subtitle ? { episodeTitle: item.subtitle } : {}),
          updatedAt: nowTs,
        });
      }
    }
  };

  const removeWatchProgress = async (id: string) => {
    if (!firebaseUser && !guestName) return;
    if (!firebaseUser) {
      setWatchProgress((prev) => {
        const next = prev.filter((w) => w.id !== id);
        safeStorage.set('guest_progress_v1', next);
        return next;
      });
      return;
    }
    await deleteDoc(doc(db, 'users', firebaseUser.uid, 'watchProgress', id));
  };

  const clearWatchHistory = async () => {
    if (!firebaseUser && !guestName) return;
    if (!firebaseUser) {
      setWatchProgress((prev) => {
        const next = prev.filter((w) => w.profileId !== profileId);
        safeStorage.set('guest_progress_v1', next);
        return next;
      });
      return;
    }
    const batch = writeBatch(db);
    watchProgress
      .filter((w) => w.profileId === profileId)
      .forEach((w) => batch.delete(doc(db, 'users', firebaseUser.uid, 'watchProgress', w.id)));
    await batch.commit();
  };

  const exportBackupJson = () => {
    return JSON.stringify(
      {
        version: 1,
        exportedAt: new Date().toISOString(),
        sources,
        channels: userChannels,
        movies: userMovies,
        series: userSeries,
        favorites,
        watchlist,
        watchProgress,
        preferences,
      },
      null,
      2
    );
  };

  const importBackupJson = async (jsonText: string) => {
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object') throw new Error('Fișier backup JSON invalid.');
    if (Array.isArray(parsed.channels) || Array.isArray(parsed.movies) || Array.isArray(parsed.series)) {
      const channelsArr: ChannelItem[] = parsed.channels || [];
      const moviesArr: MovieItem[] = parsed.movies || [];
      const seriesArr: SeriesItem[] = parsed.series || [];
      await mediaDb.saveSourceMedia('backup_import', channelsArr, moviesArr, seriesArr);
      setUserChannels(channelsArr);
      setUserMovies(moviesArr);
      setUserSeries(seriesArr);
    }
    if (Array.isArray(parsed.sources) && (firebaseUser || guestName)) {
      for (const s of parsed.sources) {
        await persistSourceMeta({ ...s, uid: firebaseUser?.uid || 'guest' });
      }
    }
  };

  const profileFavorites = useMemo(
    () => favorites.filter((f) => f.profileId === profileId),
    [favorites, profileId]
  );
  const profileWatchProgress = useMemo(
    () => watchProgress.filter((w) => w.profileId === profileId),
    [watchProgress, profileId]
  );
  const profileWatchlist = useMemo(
    () => watchlist.filter((w) => w.profileId === profileId),
    [watchlist, profileId]
  );

  return (
    <MediaContext.Provider
      value={{
        sources,
        activeSourceId,
        setActiveSourceId,
        channels,
        movies,
        series,
        epgPrograms,
        epgChannels,
        epgLoading,
        epgError,
        epgSourceUrl,
        epgLastUpdated,
        favorites: profileFavorites,
        watchProgress: profileWatchProgress,
        watchlist: profileWatchlist,
        loadingMedia,
        importProgress,
        channelHealth,
        checkingHealth,
        healthCheckProgress,
        lastRecoveredChannel,
        getChannelById,
        resolveChannelSelection,
        reportChannelHealth,
        runFullHealthCheck,
        getProgramsForChannel,
        getCurrentAndNextPrograms,
        addM3uSource,
        addXtreamSource,
        addManualChannel,
        saveMovie,
        deleteMovie,
        addDemoSource,
        refreshSource,
        renameSource,
        deleteSource,
        deleteChannel,
        deleteChannels,
        deleteOfflineChannels,
        loadEpgFromUrl,
        loadEpgFromFile,
        refreshEpg,
        toggleFavorite,
        isFavorite,
        reorderFavorites,
        isInWatchlist,
        getWatchlistItem,
        addToWatchlist,
        removeFromWatchlist,
        toggleWatchlist,
        updateWatchlistProgress,
        saveWatchProgress,
        removeWatchProgress,
        clearWatchHistory,
        exportBackupJson,
        importBackupJson,
      }}
    >
      {children}
    </MediaContext.Provider>
  );
};

export function useMedia() {
  const ctx = useContext(MediaContext);
  if (!ctx) throw new Error('useMedia trebuie folosit în interiorul MediaProvider.');
  return ctx;
}
