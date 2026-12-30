import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Edit3,
  Film,
  GripVertical,
  Layers,
  ListPlus,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Tv,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/lib/firebase';
import { triggerAdminCacheRefresh } from '@/lib/publicBootstrap';
import { useAuth } from '@/contexts/AuthContext';
import { parseM3uText } from '@/lib/m3uParser';
import { preserveScrollPosition } from '@/lib/scrollPreserve';
import {
  analyzeDefaultChannels,
  CANONICAL_CHANNEL_GENRES,
  classifyChannelGenre,
  normalizeChannelNameKey,
  normalizeChannelUrl,
} from '@/lib/channelCatalog';
import {
  CARTOON_CATEGORY_PRESETS,
  isCartoonCategory,
  ONLINE_MOVIE_CATEGORY_PRESETS,
  ONLINE_SERIES_CATEGORY_PRESETS,
} from '@/lib/vodCatalog';
import { fetchSilTvTmdbMetadata } from '@/lib/tmdbClient';
import type {
  DefaultCategoryData,
  DefaultChannelData,
  DefaultEpgSourceData,
  DefaultMovieData,
  DefaultSeriesData,
  DefaultSeriesEpisode,
} from '@/types/siltv';

type ContentSubTab = 'live' | 'movies' | 'cartoons' | 'series';

const MOVIE_CATEGORY_PRESETS = ONLINE_MOVIE_CATEGORY_PRESETS;
const SERIES_CATEGORY_PRESETS = ONLINE_SERIES_CATEGORY_PRESETS;

function buildCleanMovieDoc(
  data: Omit<DefaultMovieData, 'updatedAt'> & { id: string }
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: data.id,
    title: data.title.trim().slice(0, 200),
    group: (data.group.trim() || 'Filme').slice(0, 120),
    url: data.url.trim().slice(0, 2000),
    enabled: Boolean(data.enabled),
    order: Number(data.order) || 0,
    updatedAt: serverTimestamp(),
  };
  if (data.poster?.trim()) payload.poster = data.poster.trim().slice(0, 2000);
  if (data.year?.trim()) payload.year = data.year.trim().slice(0, 20);
  if (data.rating?.trim()) payload.rating = data.rating.trim().slice(0, 20);
  if (data.duration?.trim()) payload.duration = data.duration.trim().slice(0, 40);
  if (data.genre?.trim()) payload.genre = data.genre.trim().slice(0, 200);
  if (data.plot?.trim()) payload.plot = data.plot.trim().slice(0, 4000);
  if (data.cast?.trim()) payload.cast = data.cast.trim().slice(0, 1000);
  if (data.director?.trim()) payload.director = data.director.trim().slice(0, 300);
  if (data.trailerUrl?.trim()) payload.trailerUrl = data.trailerUrl.trim().slice(0, 500);
  if (data.subtitleUrl?.trim()) payload.subtitleUrl = data.subtitleUrl.trim().slice(0, 1000);
  return payload;
}

function buildCleanSeriesDoc(
  data: Omit<DefaultSeriesData, 'updatedAt'> & { id: string }
): Record<string, unknown> {
  const cleanEpisodes: DefaultSeriesEpisode[] = (data.episodes || [])
    .slice(0, 500)
    .map((ep, idx) => {
      const cleanEp: DefaultSeriesEpisode = {
        id: ep.id || `ep_${Date.now()}_${idx}`,
        seasonNumber: Math.max(1, Number(ep.seasonNumber) || 1),
        episodeNumber: Math.max(1, Number(ep.episodeNumber) || idx + 1),
        title: (ep.title || `Episodul ${idx + 1}`).trim().slice(0, 200),
        url: ep.url.trim().slice(0, 2000),
      };
      if (ep.duration?.trim()) cleanEp.duration = ep.duration.trim().slice(0, 40);
      if (ep.poster?.trim()) cleanEp.poster = ep.poster.trim().slice(0, 2000);
      return cleanEp;
    });

  const payload: Record<string, unknown> = {
    id: data.id,
    title: data.title.trim().slice(0, 200),
    group: (data.group.trim() || 'Seriale').slice(0, 120),
    episodes: cleanEpisodes,
    enabled: Boolean(data.enabled),
    order: Number(data.order) || 0,
    updatedAt: serverTimestamp(),
  };
  if (data.poster?.trim()) payload.poster = data.poster.trim().slice(0, 2000);
  if (data.year?.trim()) payload.year = data.year.trim().slice(0, 20);
  if (data.rating?.trim()) payload.rating = data.rating.trim().slice(0, 20);
  if (data.genre?.trim()) payload.genre = data.genre.trim().slice(0, 200);
  if (data.plot?.trim()) payload.plot = data.plot.trim().slice(0, 4000);
  if (data.cast?.trim()) payload.cast = data.cast.trim().slice(0, 1000);
  if (data.trailerUrl?.trim()) payload.trailerUrl = data.trailerUrl.trim().slice(0, 500);
  return payload;
}

export const AdminContentSection: React.FC = () => {
  const { getIdToken } = useAuth();
  const [subTab, setSubTab] = useState<ContentSubTab>('live');

  // Live TV & EPG state
  const [channels, setChannels] = useState<DefaultChannelData[]>([]);
  const [categories, setCategories] = useState<DefaultCategoryData[]>([]);
  const [epgSources, setEpgSources] = useState<DefaultEpgSourceData[]>([]);

  // Movies & Cartoons state
  const [movies, setMovies] = useState<DefaultMovieData[]>([]);
  const [movieSearch, setMovieSearch] = useState('');
  const [movieCatFilter, setMovieCatFilter] = useState('Toate');
  const [editingMovieId, setEditingMovieId] = useState<string | null>(null);
  const [movieImportGroup, setMovieImportGroup] = useState('Filme Online');
  const [movieForm, setMovieForm] = useState({
    title: '',
    group: 'Filme Online',
    url: '',
    poster: '',
    year: '',
    rating: '',
    duration: '',
    genre: '',
    plot: '',
    cast: '',
    director: '',
    trailerUrl: '',
    subtitleUrl: '',
  });

  // Series & Cartoon Series state
  const [seriesList, setSeriesList] = useState<DefaultSeriesData[]>([]);
  const [seriesSearch, setSeriesSearch] = useState('');
  const [seriesCatFilter, setSeriesCatFilter] = useState('Toate');
  const [editingSeriesId, setEditingSeriesId] = useState<string | null>(null);
  const [expandedSeriesId, setExpandedSeriesId] = useState<string | null>(null);
  const [seriesForm, setSeriesForm] = useState({
    title: '',
    group: 'Seriale',
    poster: '',
    year: '',
    rating: '',
    genre: '',
    plot: '',
    cast: '',
    trailerUrl: '',
    subtitleUrl: '',
  });
  const [episodeForm, setEpisodeForm] = useState({
    seasonNumber: 1,
    episodeNumber: 1,
    title: '',
    url: '',
    duration: '',
  });
  const [batchEpText, setBatchEpText] = useState('');
  const [batchEpSeason, setBatchEpSeason] = useState(1);
  const [showBatchEpFor, setShowBatchEpFor] = useState<string | null>(null);

  // Live TV forms
  const [newCh, setNewCh] = useState({
    name: '',
    number: 1,
    logo: '',
    group: 'General',
    url: '',
    hasCatchup: false,
    epgId: '',
  });
  const [newCat, setNewCat] = useState({ name: '', isAdult: false });
  const [newEpg, setNewEpg] = useState({ name: '', url: '', refreshHours: 12, offsetHours: 0 });
  const [testResult, setTestResult] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [dragChId, setDragChId] = useState<string | null>(null);
  const [channelStatuses, setChannelStatuses] = useState<
    Record<string, { status: 'online' | 'offline'; error?: string }>
  >({});
  const [checkingAllChannels, setCheckingAllChannels] = useState(false);
  const [checkProgress, setCheckProgress] = useState<{ checked: number; total: number } | null>(null);
  const [liveFilter, setLiveFilter] = useState<'all' | 'offline' | 'duplicates'>('all');
  const [liveGenreFilter, setLiveGenreFilter] = useState<string>('Toate');
  const [liveSearch, setLiveSearch] = useState('');
  const [confirmDeleteOffline, setConfirmDeleteOffline] = useState(false);
  const [deletingOffline, setDeletingOffline] = useState(false);
  const [organizingCatalog, setOrganizingCatalog] = useState(false);
  const [selectedLiveIds, setSelectedLiveIds] = useState<Set<string>>(() => new Set());
  const [confirmDeleteSelectedLive, setConfirmDeleteSelectedLive] = useState(false);
  const [deletingSelectedLive, setDeletingSelectedLive] = useState(false);

  useEffect(() => {
    const u1 = onSnapshot(collection(db, 'defaultChannels'), (s) => {
      const arr: DefaultChannelData[] = [];
      s.forEach((d) => arr.push(d.data() as DefaultChannelData));
      arr.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      setChannels(arr);
    });
    const u2 = onSnapshot(collection(db, 'defaultCategories'), (s) => {
      const arr: DefaultCategoryData[] = [];
      s.forEach((d) => arr.push(d.data() as DefaultCategoryData));
      arr.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      setCategories(arr);
    });
    const u3 = onSnapshot(collection(db, 'defaultEpgSources'), (s) => {
      const arr: DefaultEpgSourceData[] = [];
      s.forEach((d) => arr.push(d.data() as DefaultEpgSourceData));
      setEpgSources(arr);
    });
    const u4 = onSnapshot(collection(db, 'defaultMovies'), (s) => {
      const arr: DefaultMovieData[] = [];
      s.forEach((d) => arr.push(d.data() as DefaultMovieData));
      arr.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      setMovies(arr);
    });
    const u5 = onSnapshot(collection(db, 'defaultSeries'), (s) => {
      const arr: DefaultSeriesData[] = [];
      s.forEach((d) => arr.push(d.data() as DefaultSeriesData));
      arr.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      setSeriesList(arr);
    });
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
    };
  }, []);

  const testStreamUrl = async (url: string, label: string, channelId?: string) => {
    setTestResult(`Se testează ${label}...`);
    try {
      const token = await getIdToken();
      const res = await fetch('/api/admin/test-channel', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ url }),
      });
      const json = await res.json();
      if (json.ok) {
        setTestResult(`✓ ${label}: OK (${json.detectedType || json.contentType})`);
        if (channelId) {
          setChannelStatuses((prev) => ({ ...prev, [channelId]: { status: 'online' } }));
        }
      } else {
        const errText = json.error || 'Eroare necunoscută';
        setTestResult(`✕ ${label}: ${errText}`);
        if (channelId) {
          setChannelStatuses((prev) => ({
            ...prev,
            [channelId]: { status: 'offline', error: errText },
          }));
        }
      }
    } catch (err) {
      const errText = err instanceof Error ? err.message : 'Eroare rețea';
      setTestResult(`✕ ${label}: ${errText}`);
      if (channelId) {
        setChannelStatuses((prev) => ({
          ...prev,
          [channelId]: { status: 'offline', error: errText },
        }));
      }
    }
  };

  const checkAllLiveChannels = async () => {
    if (checkingAllChannels || channels.length === 0) return;
    setCheckingAllChannels(true);
    setConfirmDeleteOffline(false);
    setCheckProgress({ checked: 0, total: channels.length });
    let checked = 0;
    let offlineFound = 0;
    try {
      const token = await getIdToken();
      for (let i = 0; i < channels.length; i += 25) {
        const chunk = channels.slice(i, i + 25);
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
          const json = await res.json();
          const batchResults = (json.results || {}) as Record<
            string,
            { status: 'online' | 'offline'; error?: string }
          >;
          Object.values(batchResults).forEach((entry) => {
            if (entry.status === 'offline') offlineFound++;
          });
          setChannelStatuses((prev) => ({ ...prev, ...batchResults }));
        }
        checked += chunk.length;
        setCheckProgress({ checked, total: channels.length });
      }
      setStatusNotice(
        offlineFound > 0
          ? `Verificare finalizată: ${offlineFound} posturi nu funcționează și pot fi șterse.`
          : `Verificare finalizată: toate cele ${channels.length} posturi răspund normal.`
      );
    } catch (err) {
      setStatusNotice(
        err instanceof Error ? err.message : 'Eroare la verificarea automată a posturilor.'
      );
    } finally {
      setCheckingAllChannels(false);
      setCheckProgress(null);
    }
  };

  const offlineAdminChannels = useMemo(
    () => channels.filter((c) => channelStatuses[c.id]?.status === 'offline'),
    [channels, channelStatuses]
  );

  const channelCatalogAnalysis = useMemo(() => analyzeDefaultChannels(channels), [channels]);
  const duplicateIdMap = useMemo(() => {
    const map = new Map<string, { duplicateOfName: string; reason: string }>();
    for (const d of channelCatalogAnalysis.duplicates) {
      map.set(d.channel.id, { duplicateOfName: d.duplicateOfName, reason: d.reason });
    }
    return map;
  }, [channelCatalogAnalysis]);

  const currentGenreCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const ch of channels) {
      const g = (ch.group || 'Altele').trim() || 'Altele';
      map.set(g, (map.get(g) || 0) + 1);
    }
    return map;
  }, [channels]);

  const adminLiveGenres = useMemo(() => {
    const ordered: string[] = [];
    for (const g of CANONICAL_CHANNEL_GENRES) {
      if ((currentGenreCounts.get(g) || 0) > 0) ordered.push(g);
    }
    for (const g of Array.from(currentGenreCounts.keys()).sort((a, b) => a.localeCompare(b, 'ro'))) {
      if (!ordered.includes(g)) ordered.push(g);
    }
    return ordered;
  }, [currentGenreCounts]);

  const visibleAdminChannels = useMemo(() => {
    const q = liveSearch.trim().toLowerCase();
    return channels.filter((c) => {
      if (liveFilter === 'offline' && channelStatuses[c.id]?.status !== 'offline') return false;
      if (liveFilter === 'duplicates' && !duplicateIdMap.has(c.id)) return false;
      if (liveGenreFilter !== 'Toate' && (c.group || 'Altele') !== liveGenreFilter) return false;
      if (
        q &&
        !c.name.toLowerCase().includes(q) &&
        !(c.group || '').toLowerCase().includes(q) &&
        !String(c.number).includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [channels, channelStatuses, duplicateIdMap, liveFilter, liveGenreFilter, liveSearch]);

  const runCatalogCleanupAndOrganize = async (mode: 'both' | 'dedupe' | 'organize') => {
    if (organizingCatalog || channels.length === 0) return;
    const restoreScroll = preserveScrollPosition();
    setOrganizingCatalog(true);
    try {
      const analysis = analyzeDefaultChannels(channels);
      let deletedCount = 0;
      let updatedCount = 0;

      if (mode === 'both' || mode === 'dedupe') {
        const dupIds = analysis.duplicates.map((d) => d.channel.id);
        for (let i = 0; i < dupIds.length; i += 400) {
          const batch = writeBatch(db);
          dupIds.slice(i, i + 400).forEach((id) => {
            batch.delete(doc(db, 'defaultChannels', id));
          });
          try {
            await batch.commit();
          } catch (err) {
            handleFirestoreError(err, OperationType.DELETE, 'defaultChannels');
            throw err;
          }
        }
        deletedCount = dupIds.length;
      }

      if (mode === 'both' || mode === 'organize') {
        const sourceList =
          mode === 'both'
            ? analysis.kept
            : channels
                .map((c) => ({ ...c, targetGenre: classifyChannelGenre(c.name, c.group) }))
                .sort((a, b) => {
                  const ai = CANONICAL_CHANNEL_GENRES.indexOf(a.targetGenre);
                  const bi = CANONICAL_CHANNEL_GENRES.indexOf(b.targetGenre);
                  if (ai !== bi) return ai - bi;
                  return a.name.localeCompare(b.name, 'ro', { sensitivity: 'base', numeric: true });
                })
                .map((c, idx) => ({ ...c, targetOrder: idx, targetNumber: idx + 1 }));

        const toUpdate = sourceList.filter(
          (ch) =>
            ch.group !== ch.targetGenre ||
            ch.order !== ch.targetOrder ||
            ch.number !== ch.targetNumber
        );

        for (let i = 0; i < toUpdate.length; i += 400) {
          const batch = writeBatch(db);
          toUpdate.slice(i, i + 400).forEach((ch) => {
            batch.update(doc(db, 'defaultChannels', ch.id), {
              group: ch.targetGenre,
              order: ch.targetOrder,
              number: ch.targetNumber,
              updatedAt: serverTimestamp(),
            });
          });
          try {
            await batch.commit();
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, 'defaultChannels');
            throw err;
          }
        }
        updatedCount = toUpdate.length;

        // Sync canonical categories cleanly
        const genreCatIds: Record<string, string> = {
          'Știri': 'cat_stiri',
          Filme: 'cat_filme',
          Sport: 'cat_sport',
          General: 'cat_general',
          'Copii & Desene': 'cat_copii',
          Documentare: 'cat_documentare',
          'Muzică': 'cat_muzica',
          Altele: 'cat_altele',
        };
        const activeGenres = new Set(sourceList.map((c) => c.targetGenre));
        const catBatch = writeBatch(db);
        let catOps = 0;
        CANONICAL_CHANNEL_GENRES.forEach((genre, idx) => {
          if (!activeGenres.has(genre)) return;
          const catId = genreCatIds[genre] || `cat_${idx}`;
          catBatch.set(doc(db, 'defaultCategories', catId), {
            id: catId,
            name: genre,
            order: idx,
            hidden: false,
            isAdult: false,
            updatedAt: serverTimestamp(),
          });
          catOps++;
        });
        if (catOps > 0) {
          await catBatch.commit().catch(() => {});
        }
      }

      if (liveFilter === 'duplicates' && deletedCount > 0) {
        setLiveFilter('all');
      }
      setLiveGenreFilter('Toate');
      triggerAdminCacheRefresh().catch(() => {});

      if (mode === 'dedupe') {
        setStatusNotice(
          deletedCount > 0
            ? `Au fost șterse definitiv ${deletedCount} posturi duplicate.`
            : 'Nu există posturi duplicate de șters.'
        );
      } else if (mode === 'organize') {
        setStatusNotice(
          updatedCount > 0
            ? `Au fost organizate ${updatedCount} posturi pe genuri (Știri, Filme, Sport, General, Copii & Desene, Documentare, Muzică, Altele).`
            : 'Toate posturile sunt deja organizate pe genuri.'
        );
      } else {
        setStatusNotice(
          `Curățare finalizată: ${deletedCount} duplicate șterse definitiv și ${updatedCount} posturi organizate pe genuri.`
        );
      }
    } catch (err) {
      setStatusNotice(
        err instanceof Error ? err.message : 'Eroare la curățarea și organizarea posturilor.'
      );
    } finally {
      setOrganizingCatalog(false);
      restoreScroll();
    }
  };

  // Prune stale IDs from selectedLiveIds when channels change
  useEffect(() => {
    if (selectedLiveIds.size === 0) return;
    const validIds = new Set(channels.map((c) => c.id));
    let changed = false;
    const next = new Set<string>();
    selectedLiveIds.forEach((id) => {
      if (validIds.has(id)) next.add(id);
      else changed = true;
    });
    if (changed) {
      setSelectedLiveIds(next);
      if (next.size === 0) setConfirmDeleteSelectedLive(false);
    }
  }, [channels, selectedLiveIds]);

  const allVisibleLiveSelected = useMemo(
    () =>
      visibleAdminChannels.length > 0 &&
      visibleAdminChannels.every((c) => selectedLiveIds.has(c.id)),
    [visibleAdminChannels, selectedLiveIds]
  );

  const toggleLiveSelected = (id: string) => {
    setSelectedLiveIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      if (next.size === 0) setConfirmDeleteSelectedLive(false);
      return next;
    });
  };

  const toggleSelectAllVisibleLive = () => {
    setSelectedLiveIds((prev) => {
      const next = new Set(prev);
      if (allVisibleLiveSelected) {
        visibleAdminChannels.forEach((c) => next.delete(c.id));
      } else {
        visibleAdminChannels.forEach((c) => next.add(c.id));
      }
      if (next.size === 0) setConfirmDeleteSelectedLive(false);
      return next;
    });
  };

  const deleteSelectedAdminChannels = async () => {
    const targets = Array.from(selectedLiveIds);
    if (targets.length === 0) return;
    const restoreScroll = preserveScrollPosition();
    setDeletingSelectedLive(true);
    try {
      for (let i = 0; i < targets.length; i += 450) {
        const batch = writeBatch(db);
        targets.slice(i, i + 450).forEach((id) => {
          batch.delete(doc(db, 'defaultChannels', id));
        });
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, 'defaultChannels');
          throw err;
        }
      }
      setChannelStatuses((prev) => {
        const next = { ...prev };
        targets.forEach((id) => delete next[id]);
        return next;
      });
      setSelectedLiveIds(new Set());
      setConfirmDeleteSelectedLive(false);
      triggerAdminCacheRefresh().catch(() => {});
      setStatusNotice(
        targets.length === 1
          ? 'A fost șters definitiv 1 post selectat.'
          : `Au fost șterse definitiv ${targets.length} posturi selectate.`
      );
    } catch (err) {
      setStatusNotice(
        err instanceof Error ? err.message : 'Eroare la ștergerea posturilor selectate.'
      );
    } finally {
      setDeletingSelectedLive(false);
      restoreScroll();
    }
  };

  const handleDeleteSingleChannel = async (id: string) => {
    const restoreScroll = preserveScrollPosition();
    try {
      await deleteDoc(doc(db, 'defaultChannels', id));
      triggerAdminCacheRefresh().catch(() => {});
      setSelectedLiveIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Nu s-a putut șterge canalul.');
      handleFirestoreError(err, OperationType.DELETE, `defaultChannels/${id}`);
    } finally {
      restoreScroll();
    }
  };

  const handleDeleteCategory = async (id: string) => {
    const restoreScroll = preserveScrollPosition();
    try {
      await deleteDoc(doc(db, 'defaultCategories', id));
      triggerAdminCacheRefresh().catch(() => {});
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `defaultCategories/${id}`);
    } finally {
      restoreScroll();
    }
  };

  const handleDeleteEpgSource = async (id: string) => {
    const restoreScroll = preserveScrollPosition();
    try {
      await deleteDoc(doc(db, 'defaultEpgSources', id));
      triggerAdminCacheRefresh().catch(() => {});
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `defaultEpgSources/${id}`);
    } finally {
      restoreScroll();
    }
  };

  const handleDeleteAdminMovie = async (id: string) => {
    const restoreScroll = preserveScrollPosition();
    try {
      await deleteDoc(doc(db, 'defaultMovies', id));
      triggerAdminCacheRefresh().catch(() => {});
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `defaultMovies/${id}`);
    } finally {
      restoreScroll();
    }
  };

  const handleDeleteAdminSeries = async (id: string) => {
    const restoreScroll = preserveScrollPosition();
    try {
      await deleteDoc(doc(db, 'defaultSeries', id));
      triggerAdminCacheRefresh().catch(() => {});
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `defaultSeries/${id}`);
    } finally {
      restoreScroll();
    }
  };

  const deleteAllOfflineAdminChannels = async () => {
    if (offlineAdminChannels.length === 0) return;
    const restoreScroll = preserveScrollPosition();
    setDeletingOffline(true);
    try {
      const targets = offlineAdminChannels.map((c) => c.id);
      for (let i = 0; i < targets.length; i += 450) {
        const batch = writeBatch(db);
        targets.slice(i, i + 450).forEach((id) => {
          batch.delete(doc(db, 'defaultChannels', id));
        });
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, 'defaultChannels');
          throw err;
        }
      }
      setChannelStatuses((prev) => {
        const next = { ...prev };
        targets.forEach((id) => delete next[id]);
        return next;
      });
      triggerAdminCacheRefresh().catch(() => {});
      setSelectedLiveIds((prev) => {
        if (prev.size === 0) return prev;
        const next = new Set(prev);
        targets.forEach((id) => next.delete(id));
        return next;
      });
      setConfirmDeleteOffline(false);
      setLiveFilter('all');
      setStatusNotice(`Au fost șterse definitiv ${targets.length} posturi care nu funcționau.`);
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Eroare la ștergerea posturilor offline.');
    } finally {
      setDeletingOffline(false);
      restoreScroll();
    }
  };

  // --- LIVE TV HANDLERS ---
  const addChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCh.name.trim() || !newCh.url.trim()) return;
    const id = `ch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    await setDoc(doc(db, 'defaultChannels', id), {
      id,
      ...newCh,
      name: newCh.name.trim(),
      url: newCh.url.trim(),
      group: newCh.group.trim() || 'General',
      enabled: true,
      order: channels.length,
      updatedAt: serverTimestamp(),
    });
    triggerAdminCacheRefresh().catch(() => {});
    setNewCh({
      name: '',
      number: channels.length + 2,
      logo: '',
      group: 'General',
      url: '',
      hasCatchup: false,
      epgId: '',
    });
  };

  const handleDropChannel = async (targetId: string) => {
    if (!dragChId || dragChId === targetId) return;
    const list = [...channels];
    const fromIdx = list.findIndex((c) => c.id === dragChId);
    const toIdx = list.findIndex((c) => c.id === targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const [moved] = list.splice(fromIdx, 1);
    list.splice(toIdx, 0, moved);
    setDragChId(null);

    const batch = writeBatch(db);
    list.forEach((c, idx) => {
      batch.update(doc(db, 'defaultChannels', c.id), {
        order: idx,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
    triggerAdminCacheRefresh().catch(() => {});
  };

  const importM3uLiveDefaults = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseM3uText(text, 'def');

      // Deduplicate against BOTH the file itself AND existing Firestore channels (by normalized URL & name)
      const merged: Array<{
        name: string;
        number: number;
        logo: string;
        group: string;
        url: string;
        hasCatchup: boolean;
        epgId: string;
      }> = [];
      const seenUrls = new Set<string>(channels.map((c) => normalizeChannelUrl(c.url)).filter(Boolean));
      const seenNames = new Set<string>(
        channels.map((c) => normalizeChannelNameKey(c.name)).filter((k) => k.length >= 2)
      );
      let skippedDuplicates = 0;

      const tryPush = (item: {
        name: string;
        number: number;
        logo: string;
        rawGroup: string;
        url: string;
        hasCatchup: boolean;
        epgId: string;
      }) => {
        const cleanUrl = (item.url || '').trim();
        const normUrl = normalizeChannelUrl(cleanUrl);
        const normName = normalizeChannelNameKey(item.name);
        if (!cleanUrl || (normUrl && seenUrls.has(normUrl)) || (normName.length >= 2 && seenNames.has(normName))) {
          skippedDuplicates++;
          return;
        }
        if (normUrl) seenUrls.add(normUrl);
        if (normName.length >= 2) seenNames.add(normName);

        merged.push({
          name: (item.name || 'Canal TV').trim().slice(0, 120),
          number: item.number,
          logo: (item.logo || '').trim().slice(0, 2000),
          group: classifyChannelGenre(item.name, item.rawGroup),
          url: cleanUrl.slice(0, 2000),
          hasCatchup: item.hasCatchup,
          epgId: (item.epgId || '').trim().slice(0, 128),
        });
      };

      for (const ch of parsed.channels) {
        tryPush({
          name: ch.name || 'Canal TV',
          number: Number.isFinite(ch.number) && ch.number > 0 ? ch.number : channels.length + merged.length + 1,
          logo: ch.logo || '',
          rawGroup: ch.group || '',
          url: ch.url || '',
          hasCatchup: Boolean(ch.hasArchive),
          epgId: ch.tvgId || '',
        });
      }

      for (const m of parsed.movies) {
        tryPush({
          name: m.title || 'Canal TV',
          number: channels.length + merged.length + 1,
          logo: m.poster || '',
          rawGroup: m.group || 'Filme',
          url: m.url || '',
          hasCatchup: false,
          epgId: '',
        });
      }

      if (merged.length === 0) {
        setStatusNotice(
          skippedDuplicates > 0
            ? `Toate cele ${skippedDuplicates} posturi din fișier există deja (duplicate ignorate).`
            : 'Fișierul M3U nu conține niciun stream valid de importat.'
        );
        return;
      }

      const baseTime = Date.now();
      for (let i = 0; i < merged.length; i += 400) {
        const chunk = merged.slice(i, i + 400);
        const batch = writeBatch(db);
        chunk.forEach((ch, idx) => {
          const globalIdx = i + idx;
          const id = `ch_${baseTime}_${globalIdx}`;
          batch.set(doc(db, 'defaultChannels', id), {
            id,
            name: ch.name || 'Canal TV',
            number: ch.number,
            logo: ch.logo,
            group: ch.group,
            url: ch.url,
            hasCatchup: ch.hasCatchup,
            epgId: ch.epgId,
            enabled: true,
            order: channels.length + globalIdx,
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      }

      setStatusNotice(
        `Importate ${merged.length} canale TV Live organizate automat pe genuri${
          skippedDuplicates > 0 ? ` (${skippedDuplicates} duplicate ignorate)` : ''
        }.`
      );
      triggerAdminCacheRefresh().catch(() => {});
    } catch (err) {
      setStatusNotice(
        err instanceof Error ? `Eroare import M3U Live: ${err.message}` : 'Eroare la importul M3U Live.'
      );
    }
  };

  // --- MOVIES & CARTOONS HANDLERS ---

  const [subUploading, setSubUploading] = useState(false);
  const [syncingZonaFilme, setSyncingZonaFilme] = useState(false);
  const [fetchingTmdbForm, setFetchingTmdbForm] = useState(false);
  const [enrichingTmdbId, setEnrichingTmdbId] = useState<string | null>(null);
  const [bulkTmdbRunning, setBulkTmdbRunning] = useState(false);
  const [dedupingMovies, setDedupingMovies] = useState(false);

  const handleDedupeMovies = async () => {
    setDedupingMovies(true);
    setStatusNotice('Se scanează și se curăță filmele duplicate...');
    try {
      const token = await getIdToken();
      if (!token) {
        setStatusNotice('Sesiunea de admin lipsește.');
        return;
      }
      const res = await fetch('/api/admin/dedupe-movies', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: '{}',
      });
      const data = (await res.json().catch(() => null)) as { message?: string; error?: string } | null;
      setStatusNotice(data?.message || data?.error || 'Curățarea duplicatelor s-a încheiat.');
    } catch {
      setStatusNotice('Eroare la comunicarea cu serverul pentru curățarea duplicatelor.');
    } finally {
      setDedupingMovies(false);
    }
  };

  const handleFetchTmdbForForm = async () => {
    const q = movieForm.title.trim();
    if (!q) {
      setStatusNotice('Introdu titlul filmului (sau ID/link TMDB) înainte de completarea din TMDB.');
      return;
    }
    setFetchingTmdbForm(true);
    try {
      const token = await getIdToken();
      if (!token) {
        setStatusNotice('Sesiunea de admin lipsește. Reîncarcă pagina și încearcă din nou.');
        return;
      }
      const isIdOrUrl = /^\d+$/.test(q) || /themoviedb\.org\//i.test(q);
      const data = await fetchSilTvTmdbMetadata(
        token,
        isIdOrUrl ? { input: q } : { query: q, year: movieForm.year.trim() }
      );
      setMovieForm((prev) => ({
        ...prev,
        title: isIdOrUrl && data.title ? data.title : prev.title || data.title,
        poster: data.poster || prev.poster,
        year: data.year || prev.year,
        rating: data.rating || prev.rating,
        duration: data.duration || prev.duration,
        genre: data.genre || prev.genre,
        plot: data.plot || prev.plot,
        cast: data.cast || prev.cast,
        director: data.director || prev.director,
        trailerUrl: data.trailerUrl || prev.trailerUrl,
      }));
      setStatusNotice(
        `Date TMDB preluate pentru „${data.title || q}” (${data.year || '—'}${data.rating ? ` · ★ ${data.rating}` : ''}). Apasă Salvează!`
      );
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Nu s-au putut prelua date din TMDB.');
    } finally {
      setFetchingTmdbForm(false);
    }
  };

  const handleEnrichSingleTmdb = async (m: DefaultMovieData) => {
    setEnrichingTmdbId(m.id);
    try {
      const token = await getIdToken();
      if (!token) {
        setStatusNotice('Sesiunea de admin lipsește.');
        return;
      }
      const data = await fetchSilTvTmdbMetadata(token, {
        query: m.title,
        year: m.year || '',
      });
      const updatedMovie: Omit<DefaultMovieData, 'updatedAt'> & { id: string } = {
        ...m,
        poster: data.poster || m.poster || '',
        year: data.year || m.year || '',
        rating: data.rating || m.rating || '',
        duration: data.duration || m.duration || '',
        genre: data.genre || m.genre || '',
        plot: data.plot || m.plot || '',
        cast: data.cast || m.cast || '',
        director: data.director || m.director || '',
        trailerUrl: data.trailerUrl || m.trailerUrl || '',
      };
      const payload = buildCleanMovieDoc(updatedMovie);
      try {
        await setDoc(doc(db, 'defaultMovies', m.id), payload);
      } catch {
        if ('subtitleUrl' in payload) {
          const clean = { ...payload };
          delete clean.subtitleUrl;
          await setDoc(doc(db, 'defaultMovies', m.id), clean);
        }
      }
      await fetch('/api/admin/sync-zonafilme', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ movie: updatedMovie }),
      }).catch(() => {});
      setStatusNotice(
        `TMDB actualizat pentru „${m.title}” (${data.year || '—'}${data.rating ? ` · ★ ${data.rating}` : ''}).`
      );
      triggerAdminCacheRefresh().catch(() => {});
    } catch (err) {
      setStatusNotice(
        `TMDB (${m.title}): ${err instanceof Error ? err.message : 'Nu s-au găsit date.'}`
      );
    } finally {
      setEnrichingTmdbId(null);
    }
  };

  const handleBulkTmdbEnrich = async () => {
    const targets = movies.filter(
      (m) =>
        m.enabled !== false &&
        m.title?.trim() &&
        (!m.rating || !m.poster || !m.plot || !m.cast || !m.duration)
    );
    if (targets.length === 0) {
      setStatusNotice('Toate filmele active au deja metadate TMDB completate.');
      return;
    }
    setBulkTmdbRunning(true);
    let updated = 0;
    let failed = 0;
    try {
      const token = await getIdToken();
      if (!token) {
        setStatusNotice('Sesiunea de admin lipsește.');
        return;
      }
      for (let i = 0; i < targets.length; i++) {
        const m = targets[i];
        setStatusNotice(`TMDB Auto: ${i + 1}/${targets.length} — ${m.title}...`);
        try {
          const data = await fetchSilTvTmdbMetadata(token, { query: m.title, year: m.year || '' });
          const nextDoc = buildCleanMovieDoc({
            ...m,
            poster: data.poster || m.poster || '',
            year: data.year || m.year || '',
            rating: data.rating || m.rating || '',
            duration: data.duration || m.duration || '',
            genre: data.genre || m.genre || '',
            plot: data.plot || m.plot || '',
            cast: data.cast || m.cast || '',
            director: data.director || m.director || '',
            trailerUrl: data.trailerUrl || m.trailerUrl || '',
          });
          try {
            await setDoc(doc(db, 'defaultMovies', m.id), nextDoc);
          } catch {
            if ('subtitleUrl' in nextDoc) {
              const clean = { ...nextDoc };
              delete clean.subtitleUrl;
              await setDoc(doc(db, 'defaultMovies', m.id), clean);
            }
          }
          updated += 1;
        } catch {
          failed += 1;
        }
        await new Promise((r) => setTimeout(r, 300));
      }
      setStatusNotice(
        `TMDB Auto finalizat: ${updated} filme actualizate${failed > 0 ? `, ${failed} negăsite` : ''}.`
      );
      if (updated > 0) triggerAdminCacheRefresh().catch(() => {});
    } finally {
      setBulkTmdbRunning(false);
    }
  };
  const handleAdminSubtitleFile = async (file: File) => {
    setSubUploading(true);
    try {
      const buf = await file.arrayBuffer();
      let text = new TextDecoder('utf-8').decode(buf);
      if (text.includes('\uFFFD')) {
        text = new TextDecoder('windows-1250').decode(buf);
      }
      const token = await getIdToken();
      const res = await fetch('/api/subtitles/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ filename: file.name, content: text }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) throw new Error(data.error || 'Eroare upload subtitrare');
      setMovieForm((prev) => ({ ...prev, subtitleUrl: data.url }));
      setStatusNotice('Subtitrarea a fost încărcată și convertită automat (.vtt). Apasă Salvează.');
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Eroare la încărcarea subtitrării.');
    } finally {
      setSubUploading(false);
    }
  };

  const resetMovieForm = (defaultGroupOverride?: string) => {
    const defaultGrp =
      defaultGroupOverride || (subTab === 'cartoons' ? 'Desene' : 'Filme Online');
    setEditingMovieId(null);
    setMovieForm({
      title: '',
      group: defaultGrp,
      url: '',
      poster: '',
      year: '',
      rating: '',
      duration: '',
      genre: '',
      plot: '',
      cast: '',
      director: '',
      trailerUrl: '',
      subtitleUrl: '',
    });
  };

  const handleSaveMovie = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!movieForm.title.trim() || !movieForm.url.trim()) return;
    const existing = editingMovieId ? movies.find((m) => m.id === editingMovieId) : null;
    const id = editingMovieId || `mov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const defaultGrp = subTab === 'cartoons' ? 'Desene' : 'Filme Online';
    const payload = buildCleanMovieDoc({
      id,
      title: movieForm.title,
      group: movieForm.group || defaultGrp,
      url: movieForm.url,
      poster: movieForm.poster,
      year: movieForm.year,
      rating: movieForm.rating,
      duration: movieForm.duration,
      genre: movieForm.genre,
      plot: movieForm.plot,
      cast: movieForm.cast,
      director: movieForm.director,
      trailerUrl: movieForm.trailerUrl,
      subtitleUrl: movieForm.subtitleUrl,
      enabled: existing ? existing.enabled : true,
      order: existing ? existing.order : movies.length,
    });
    const token = await getIdToken();
    await fetch('/api/subtitles/bind', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        movieId: id,
        movieUrl: movieForm.url.trim(),
        subtitleUrl: movieForm.subtitleUrl.trim(),
      }),
    }).catch(() => {});
    try {
      await setDoc(doc(db, 'defaultMovies', id), payload);
    } catch (err) {
      if ('subtitleUrl' in payload) {
        const cleanPayload = { ...payload };
        delete cleanPayload.subtitleUrl;
        await setDoc(doc(db, 'defaultMovies', id), cleanPayload);
      } else {
        throw err;
      }
    }

    let syncNote = '';
    triggerAdminCacheRefresh().catch(() => {});
    if (token) {
      try {
        const syncRes = await fetch('/api/admin/sync-zonafilme', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            movie: {
              id,
              title: movieForm.title,
              group: movieForm.group || defaultGrp,
              url: movieForm.url,
              poster: movieForm.poster,
              year: movieForm.year,
              rating: movieForm.rating,
              duration: movieForm.duration,
              genre: movieForm.genre,
              plot: movieForm.plot,
              cast: movieForm.cast,
              director: movieForm.director,
              trailerUrl: movieForm.trailerUrl,
              subtitleUrl: movieForm.subtitleUrl,
              enabled: existing ? existing.enabled : true,
            },
          }),
        });
        if (syncRes.ok) {
          const syncData = (await syncRes.json().catch(() => null)) as { ok?: boolean } | null;
          if (syncData?.ok) {
            syncNote = ' + sincronizat automat pe ZonaFilme.';
          }
        }
      } catch {
        // Non-fatal
      }
    }

    setStatusNotice(
      (editingMovieId ? 'Titlul VOD a fost actualizat' : 'Titlul VOD a fost adăugat') +
        (syncNote || '.')
    );
    resetMovieForm();
  };

  const handleBulkSyncZonaFilme = async () => {
    const enabledMovies = movies.filter((m) => m.enabled !== false && m.title?.trim() && m.url?.trim());
    if (enabledMovies.length === 0) {
      setStatusNotice('Nu există filme active de sincronizat către ZonaFilme.');
      return;
    }
    setSyncingZonaFilme(true);
    try {
      const token = await getIdToken();
      if (!token) {
        setStatusNotice('Sesiunea de admin lipsește. Reîncarcă pagina și încearcă din nou.');
        return;
      }
      const BATCH_SIZE = 5;
      let totalCreated = 0;
      let totalUpdated = 0;
      let totalSubs = 0;
      let totalErrors = 0;
      for (let i = 0; i < enabledMovies.length; i += BATCH_SIZE) {
        const chunk = enabledMovies.slice(i, i + BATCH_SIZE);
        setStatusNotice(
          `Sincronizare ZonaFilme: ${Math.min(i + chunk.length, enabledMovies.length)}/${enabledMovies.length}...`
        );
        const res = await fetch('/api/admin/sync-zonafilme', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            movies: chunk.map((m) => ({
              id: m.id,
              title: m.title,
              group: m.group,
              url: m.url,
              poster: m.poster || '',
              year: m.year || '',
              rating: m.rating || '',
              duration: m.duration || '',
              genre: m.genre || '',
              plot: m.plot || '',
              cast: m.cast || '',
              director: m.director || '',
              trailerUrl: m.trailerUrl || '',
              subtitleUrl: m.subtitleUrl || '',
              enabled: m.enabled !== false,
            })),
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          created?: number;
          updated?: number;
          subtitlesSynced?: number;
          errors?: string[];
        } | null;
        if (!res.ok || !data) {
          totalErrors += chunk.length;
        } else {
          totalCreated += Number(data.created || 0);
          totalUpdated += Number(data.updated || 0);
          totalSubs += Number(data.subtitlesSynced || 0);
          totalErrors += Array.isArray(data.errors) ? data.errors.length : 0;
        }
      }
      setStatusNotice(
        `Sincronizare ZonaFilme: ${totalCreated} adăugate, ${totalUpdated} actualizate${totalSubs > 0 ? `, ${totalSubs} subtitrări` : ''}${totalErrors > 0 ? `, ${totalErrors} erori` : ''}.`
      );
    } catch {
      setStatusNotice('Nu s-a putut contacta serverul pentru sincronizarea ZonaFilme.');
    } finally {
      setSyncingZonaFilme(false);
    }
  };

  const startEditMovie = (m: DefaultMovieData) => {
    setEditingMovieId(m.id);
    if (!m.subtitleUrl) {
      fetch(`/api/subtitles/lookup?movieId=${encodeURIComponent(m.id)}&url=${encodeURIComponent(m.url || '')}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.url) setMovieForm((prev) => (prev.subtitleUrl ? prev : { ...prev, subtitleUrl: d.url }));
        })
        .catch(() => {});
    }
    setMovieForm({
      title: m.title,
      group: m.group || 'Filme',
      url: m.url,
      poster: m.poster || '',
      year: m.year || '',
      rating: m.rating || '',
      duration: m.duration || '',
      genre: m.genre || '',
      plot: m.plot || '',
      cast: m.cast || '',
      director: m.director || '',
      trailerUrl: m.trailerUrl || '',
      subtitleUrl: m.subtitleUrl || '',
    });
  };

  const toggleMovieEnabled = async (m: DefaultMovieData, enabled: boolean) => {
    await setDoc(doc(db, 'defaultMovies', m.id), buildCleanMovieDoc({ ...m, enabled }));
    triggerAdminCacheRefresh().catch(() => {});
  };

  const importM3uMovies = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseM3uText(text, 'defm');
      const seenUrls = new Set<string>();
      const items: Array<{ title: string; url: string; poster: string; group: string }> = [];

      for (const m of parsed.movies) {
        const cleanUrl = (m.url || '').trim();
        if (!cleanUrl || seenUrls.has(cleanUrl)) continue;
        seenUrls.add(cleanUrl);
        items.push({
          title: m.title,
          url: cleanUrl,
          poster: m.poster || '',
          group: movieImportGroup || m.group || 'Filme',
        });
      }

      for (const c of parsed.channels) {
        const cleanUrl = (c.url || '').trim();
        if (!cleanUrl || seenUrls.has(cleanUrl)) continue;
        seenUrls.add(cleanUrl);
        items.push({
          title: c.name,
          url: cleanUrl,
          poster: c.logo || '',
          group: movieImportGroup || c.group || 'Filme',
        });
      }

      if (items.length === 0) {
        setStatusNotice('Fișierul M3U nu conține niciun link valid de importat.');
        return;
      }

      const baseTime = Date.now();
      for (let i = 0; i < items.length; i += 400) {
        const chunk = items.slice(i, i + 400);
        const batch = writeBatch(db);
        chunk.forEach((item, idx) => {
          const globalIdx = i + idx;
          const id = `mov_${baseTime}_${globalIdx}`;
          batch.set(
            doc(db, 'defaultMovies', id),
            buildCleanMovieDoc({
              id,
              title: item.title || 'Fără titlu',
              poster: item.poster || '',
              group: movieImportGroup || item.group || 'Filme',
              url: item.url,
              enabled: true,
              order: movies.length + globalIdx,
            })
          );
        });
        await batch.commit();
      }
      setStatusNotice(`Importate ${items.length} titluri VOD în categoria „${movieImportGroup}”.`);
      triggerAdminCacheRefresh().catch(() => {});
    } catch (err) {
      setStatusNotice(
        err instanceof Error ? `Eroare import M3U VOD: ${err.message}` : 'Eroare la importul M3U VOD.'
      );
    }
  };

  const onlineMoviesList = useMemo(
    () => movies.filter((m) => !isCartoonCategory(m.group)),
    [movies]
  );

  const cartoonMoviesList = useMemo(
    () => movies.filter((m) => isCartoonCategory(m.group)),
    [movies]
  );

  const activeMovieCollection = subTab === 'cartoons' ? cartoonMoviesList : onlineMoviesList;

  const movieCategories = useMemo(() => {
    const fallback = subTab === 'cartoons' ? 'Desene' : 'Filme Online';
    const set = new Set<string>(activeMovieCollection.map((m) => m.group || fallback));
    return ['Toate', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'ro'))];
  }, [activeMovieCollection, subTab]);

  const filteredMovies = useMemo(() => {
    const q = movieSearch.trim().toLowerCase();
    return activeMovieCollection.filter((m) => {
      if (movieCatFilter !== 'Toate' && m.group !== movieCatFilter) return false;
      if (q && !m.title.toLowerCase().includes(q) && !(m.group || '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [activeMovieCollection, movieCatFilter, movieSearch]);

  // --- SERIES & CARTOON SERIES HANDLERS ---
  const resetSeriesForm = () => {
    setEditingSeriesId(null);
    setSeriesForm({
      title: '',
      group: 'Seriale',
      poster: '',
      year: '',
      rating: '',
      genre: '',
      plot: '',
      cast: '',
      trailerUrl: '',
      subtitleUrl: '',
    });
  };

  const handleSaveSeries = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!seriesForm.title.trim()) return;
    const existing = editingSeriesId ? seriesList.find((s) => s.id === editingSeriesId) : null;
    const id = editingSeriesId || `ser_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const payload = buildCleanSeriesDoc({
      id,
      title: seriesForm.title,
      group: seriesForm.group || 'Seriale',
      poster: seriesForm.poster,
      year: seriesForm.year,
      rating: seriesForm.rating,
      genre: seriesForm.genre,
      plot: seriesForm.plot,
      cast: seriesForm.cast,
      trailerUrl: seriesForm.trailerUrl,
      episodes: existing?.episodes || [],
      enabled: existing ? existing.enabled : true,
      order: existing ? existing.order : seriesList.length,
    });
    await setDoc(doc(db, 'defaultSeries', id), payload);
    triggerAdminCacheRefresh().catch(() => {});
    setStatusNotice(
      editingSeriesId
        ? 'Serialul a fost actualizat.'
        : 'Serialul a fost creat. Acum poți adăuga sezoane și episoade.'
    );
    setExpandedSeriesId(id);
    resetSeriesForm();
  };

  const startEditSeries = (s: DefaultSeriesData) => {
    setEditingSeriesId(s.id);
    setSeriesForm({
      title: s.title,
      group: s.group || 'Seriale',
      poster: s.poster || '',
      year: s.year || '',
      rating: s.rating || '',
      genre: s.genre || '',
      plot: s.plot || '',
      cast: s.cast || '',
      trailerUrl: s.trailerUrl || '',
      subtitleUrl: '',
    });
  };

  const toggleSeriesEnabled = async (s: DefaultSeriesData, enabled: boolean) => {
    await setDoc(doc(db, 'defaultSeries', s.id), buildCleanSeriesDoc({ ...s, enabled }));
    triggerAdminCacheRefresh().catch(() => {});
  };

  const handleAddEpisode = async (s: DefaultSeriesData, e: React.FormEvent) => {
    e.preventDefault();
    if (!episodeForm.url.trim()) return;
    const sn = Math.max(1, Number(episodeForm.seasonNumber) || 1);
    const en = Math.max(1, Number(episodeForm.episodeNumber) || 1);
    const newEp: DefaultSeriesEpisode = {
      id: `ep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      seasonNumber: sn,
      episodeNumber: en,
      title: episodeForm.title.trim() || `Episodul ${en}`,
      url: episodeForm.url.trim(),
      ...(episodeForm.duration.trim() ? { duration: episodeForm.duration.trim() } : {}),
    };
    const nextEpisodes = [...(s.episodes || []), newEp].sort((a, b) =>
      a.seasonNumber !== b.seasonNumber
        ? a.seasonNumber - b.seasonNumber
        : a.episodeNumber - b.episodeNumber
    );
    await setDoc(
      doc(db, 'defaultSeries', s.id),
      buildCleanSeriesDoc({ ...s, episodes: nextEpisodes })
    );
    triggerAdminCacheRefresh().catch(() => {});
    setEpisodeForm({
      seasonNumber: sn,
      episodeNumber: en + 1,
      title: '',
      url: '',
      duration: '',
    });
    setStatusNotice(`Episod adăugat: S${sn}E${en}`);
  };

  const handleBatchAddEpisodes = async (s: DefaultSeriesData) => {
    const lines = batchEpText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    const sn = Math.max(1, Number(batchEpSeason) || 1);
    const existingInSeason = (s.episodes || []).filter((ep) => ep.seasonNumber === sn);
    let nextEpNum =
      existingInSeason.reduce((max, ep) => Math.max(max, ep.episodeNumber), 0) + 1;

    const added: DefaultSeriesEpisode[] = [];
    for (const line of lines) {
      let title = `Episodul ${nextEpNum}`;
      let url = line;
      if (line.includes('|')) {
        const parts = line.split('|');
        title = parts[0].trim() || title;
        url = parts.slice(1).join('|').trim();
      }
      if (!/^https?:\/\//i.test(url)) continue;
      added.push({
        id: `ep_${Date.now()}_${nextEpNum}_${Math.random().toString(36).slice(2, 5)}`,
        seasonNumber: sn,
        episodeNumber: nextEpNum,
        title,
        url,
      });
      nextEpNum++;
    }
    if (added.length === 0) return;

    const nextEpisodes = [...(s.episodes || []), ...added].sort((a, b) =>
      a.seasonNumber !== b.seasonNumber
        ? a.seasonNumber - b.seasonNumber
        : a.episodeNumber - b.episodeNumber
    );
    await setDoc(
      doc(db, 'defaultSeries', s.id),
      buildCleanSeriesDoc({ ...s, episodes: nextEpisodes })
    );
    triggerAdminCacheRefresh().catch(() => {});
    setBatchEpText('');
    setShowBatchEpFor(null);
    setStatusNotice(`Adăugate ${added.length} episoade în Sezonul ${sn}.`);
  };

  const handleRemoveEpisode = async (s: DefaultSeriesData, epId: string) => {
    const restoreScroll = preserveScrollPosition();
    try {
      const nextEpisodes = (s.episodes || []).filter((ep) => ep.id !== epId);
      await setDoc(
        doc(db, 'defaultSeries', s.id),
        buildCleanSeriesDoc({ ...s, episodes: nextEpisodes })
      );
      triggerAdminCacheRefresh().catch(() => {});
    } finally {
      restoreScroll();
    }
  };

  const onlineSeriesList = useMemo(
    () => seriesList.filter((s) => !isCartoonCategory(s.group)),
    [seriesList]
  );

  const seriesCategories = useMemo(() => {
    const set = new Set<string>(onlineSeriesList.map((s) => s.group || 'Seriale'));
    return ['Toate', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'ro'))];
  }, [onlineSeriesList]);

  const filteredSeries = useMemo(() => {
    const q = seriesSearch.trim().toLowerCase();
    return onlineSeriesList.filter((s) => {
      if (seriesCatFilter !== 'Toate' && s.group !== seriesCatFilter) return false;
      if (q && !s.title.toLowerCase().includes(q) && !(s.group || '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [onlineSeriesList, seriesCatFilter, seriesSearch]);

  const switchMovieSubTab = (target: 'movies' | 'cartoons') => {
    const nextDefault = target === 'cartoons' ? 'Desene' : 'Filme Online';
    setSubTab(target);
    setMovieCatFilter('Toate');
    setMovieSearch('');
    setMovieImportGroup(nextDefault);
    if (!editingMovieId) {
      setMovieForm((prev) => ({ ...prev, group: nextDefault }));
    }
  };

  return (
    <div className="space-y-6 text-xs">
      {/* Sub-navigation separating Live TV, Filme Online, and Desene */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('live')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl font-medium transition-colors ${
              subTab === 'live'
                ? 'bg-[var(--accent)] text-white'
                : 'bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Tv className="w-4 h-4" />
            <span>Televiziune Live & EPG ({channels.length})</span>
          </button>

          <button
            type="button"
            onClick={() => switchMovieSubTab('movies')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl font-medium transition-colors ${
              subTab === 'movies'
                ? 'bg-[var(--accent)] text-white'
                : 'bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Film className="w-4 h-4" />
            <span>Filme Online ({onlineMoviesList.length})</span>
          </button>

          <button
            type="button"
            onClick={() => switchMovieSubTab('cartoons')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl font-medium transition-colors ${
              subTab === 'cartoons'
                ? 'bg-[var(--accent)] text-white'
                : 'bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>Desene ({cartoonMoviesList.length})</span>
          </button>
        </div>

        <span className="text-[11px] text-[var(--text-secondary)] px-2">
          Secțiuni complet separate: Live TV, Filme Online și Desene.
        </span>
      </div>

      {(statusNotice || testResult) && (
        <div className="fixed bottom-[70px] lg:bottom-5 left-4 right-4 sm:left-auto sm:right-5 z-50 sm:max-w-md space-y-2 pointer-events-none">
          {statusNotice && (
            <div className="pointer-events-auto p-3 rounded-xl bg-[var(--bg-panel)] border border-emerald-500/40 text-emerald-400 shadow-xl flex items-center justify-between gap-2">
              <span>{statusNotice}</span>
              <button
                type="button"
                onClick={() => setStatusNotice(null)}
                aria-label="Închide notificarea"
                className="p-1 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {testResult && (
            <div className="pointer-events-auto p-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--accent)]/50 text-[var(--text-primary)] shadow-xl flex items-center justify-between gap-2">
              <span className="break-words min-w-0">{testResult}</span>
              <button
                type="button"
                onClick={() => setTestResult(null)}
                aria-label="Închide rezultatul testului"
                className="p-1 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 1: LIVE TV & EPG ==================== */}
      {subTab === 'live' && (
        <div className="space-y-6">
          {/* Default Live TV Channels */}
          <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">Canale Televiziune Live</h2>
                <p className="text-[var(--text-secondary)]">
                  Aceste canale apar exclusiv în secțiunea <strong>Live TV</strong>. Testează-le și șterge-le pe cele care nu merg.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={checkingAllChannels || channels.length === 0}
                  onClick={checkAllLiveChannels}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[var(--accent)] disabled:opacity-50 font-medium"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingAllChannels ? 'animate-spin' : ''}`} />
                  <span>
                    {checkingAllChannels && checkProgress
                      ? `Testare ${checkProgress.checked}/${checkProgress.total}...`
                      : 'Testează toate posturile'}
                  </span>
                </button>
                <label className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] cursor-pointer hover:border-[var(--accent)]">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import M3U Live</span>
                  <input
                    type="file"
                    accept=".m3u,.m3u8,.txt"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) importM3uLiveDefaults(f);
                    }}
                  />
                </label>
              </div>
            </div>

            {/* Bulk delete broken channels bar */}
            {offlineAdminChannels.length > 0 && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-red-300">
                  <WifiOff className="w-4 h-4 shrink-0" />
                  <span>
                    <strong>{offlineAdminChannels.length}</strong>{' '}
                    {offlineAdminChannels.length === 1
                      ? 'post nu funcționează.'
                      : 'posturi nu funcționează.'}
                  </span>
                </div>
                {!confirmDeleteOffline ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOffline(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-medium"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Șterge posturile care nu merg ({offlineAdminChannels.length})
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={deletingOffline}
                      onClick={deleteAllOfflineAdminChannels}
                      className="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-semibold disabled:opacity-50"
                    >
                      {deletingOffline ? 'Se șterg...' : 'Confirmă ștergerea definitivă'}
                    </button>
                    <button
                      type="button"
                      disabled={deletingOffline}
                      onClick={() => setConfirmDeleteOffline(false)}
                      className="px-3 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                    >
                      Anulează
                    </button>
                  </div>
                )}
              </div>
            )}

            <form onSubmit={addChannel} className="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
              <input
                type="number"
                value={newCh.number}
                onChange={(e) => setNewCh({ ...newCh, number: Number(e.target.value) || 1 })}
                placeholder="Nr"
                className="h-9 px-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] tabular-nums"
              />
              <input
                type="text"
                value={newCh.name}
                onChange={(e) => setNewCh({ ...newCh, name: e.target.value })}
                placeholder="Nume canal TV"
                className="sm:col-span-2 h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
              <input
                type="text"
                value={newCh.group}
                onChange={(e) => setNewCh({ ...newCh, group: e.target.value })}
                placeholder="Grup (ex: Știri, Sport)"
                className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
              <input
                type="text"
                value={newCh.epgId}
                onChange={(e) => setNewCh({ ...newCh, epgId: e.target.value })}
                placeholder="ID EPG"
                className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
              <label className="flex items-center gap-2 px-2">
                <input
                  type="checkbox"
                  checked={newCh.hasCatchup}
                  onChange={(e) => setNewCh({ ...newCh, hasCatchup: e.target.checked })}
                />
                <span>Catch-up</span>
              </label>
              <input
                type="url"
                value={newCh.url}
                onChange={(e) => setNewCh({ ...newCh, url: e.target.value })}
                placeholder="URL stream Live (.m3u8 / .ts)"
                className="sm:col-span-3 h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
              <input
                type="url"
                value={newCh.logo}
                onChange={(e) => setNewCh({ ...newCh, logo: e.target.value })}
                placeholder="URL logo (opțional)"
                className="sm:col-span-2 h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
              <button
                type="submit"
                className="h-9 px-4 rounded-xl bg-[var(--accent)] text-white font-medium inline-flex items-center justify-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                Adaugă canal
              </button>
            </form>

            {/* Deduplication & Automatic Genre Organization Bar */}
            {channels.length > 0 && (
              <div className="p-3.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>Curățare duplicate & Organizare automată pe genuri</span>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                    {channelCatalogAnalysis.kept.length} posturi unice ·{' '}
                    <span
                      className={
                        channelCatalogAnalysis.duplicates.length > 0
                          ? 'text-amber-300 font-semibold'
                          : 'text-emerald-400'
                      }
                    >
                      {channelCatalogAnalysis.duplicates.length} duplicate detectate
                    </span>{' '}
                    · {channelCatalogAnalysis.reclassifiedCount} posturi de încadrat pe genuri (Știri, Filme, Sport, General, Copii & Desene, Documentare, Muzică, Altele)
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={
                      organizingCatalog ||
                      (channelCatalogAnalysis.duplicates.length === 0 &&
                        channelCatalogAnalysis.reclassifiedCount === 0 &&
                        !channelCatalogAnalysis.needsReorder)
                    }
                    onClick={() => runCatalogCleanupAndOrganize('both')}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#38BDF8] hover:bg-[#38BDF8]/90 text-[#090C12] font-semibold disabled:opacity-45 transition-colors whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {organizingCatalog
                        ? 'Se organizează...'
                        : 'Șterge duplicatele & Organizează pe genuri'}
                    </span>
                  </button>

                  {channelCatalogAnalysis.duplicates.length > 0 && (
                    <button
                      type="button"
                      disabled={organizingCatalog}
                      onClick={() => runCatalogCleanupAndOrganize('dedupe')}
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-amber-500/15 border border-amber-400/35 text-amber-200 hover:bg-amber-500/25 font-medium disabled:opacity-50 whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Șterge duplicatele ({channelCatalogAnalysis.duplicates.length})</span>
                    </button>
                  )}

                  {channelCatalogAnalysis.reclassifiedCount > 0 && (
                    <button
                      type="button"
                      disabled={organizingCatalog}
                      onClick={() => runCatalogCleanupAndOrganize('organize')}
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[#38BDF8] text-[var(--text-primary)] font-medium disabled:opacity-50 whitespace-nowrap"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      <span>Organizează genuri</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Filter, Genre Tabs, Multi-select & Search bar for admin Live TV list */}
            {channels.length > 0 && (
              <div className="space-y-2.5 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setLiveFilter('all')}
                      className={`px-3 py-1.5 rounded-lg font-medium ${
                        liveFilter === 'all'
                          ? 'bg-[var(--accent)] text-white'
                          : 'bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      Toate ({channels.length})
                    </button>
                    {channelCatalogAnalysis.duplicates.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setLiveFilter('duplicates')}
                        className={`px-3 py-1.5 rounded-lg font-medium ${
                          liveFilter === 'duplicates'
                            ? 'bg-amber-500 text-[#090C12]'
                            : 'bg-[var(--bg-card)] border border-amber-500/35 text-amber-300'
                        }`}
                      >
                        Duplicate ({channelCatalogAnalysis.duplicates.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setLiveFilter('offline')}
                      className={`px-3 py-1.5 rounded-lg font-medium ${
                        liveFilter === 'offline'
                          ? 'bg-red-500/90 text-white'
                          : 'bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      Offline ({offlineAdminChannels.length})
                    </button>
                    <button
                      type="button"
                      disabled={visibleAdminChannels.length === 0}
                      onClick={toggleSelectAllVisibleLive}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium border transition-colors disabled:opacity-50 ${
                        allVisibleLiveSelected
                          ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)]'
                          : 'bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--accent)]'
                      }`}
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      <span>
                        {allVisibleLiveSelected
                          ? 'Deselectează afișate'
                          : `Selectează toate (${visibleAdminChannels.length})`}
                      </span>
                    </button>
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-[var(--text-secondary)] absolute left-3 top-2.5" />
                    <input
                      type="search"
                      value={liveSearch}
                      onChange={(e) => setLiveSearch(e.target.value)}
                      placeholder="Caută canal sau gen..."
                      className="w-full h-8 pl-8 pr-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                    />
                  </div>
                </div>

                {/* Genre Filter Bar */}
                {adminLiveGenres.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                    <button
                      type="button"
                      onClick={() => setLiveGenreFilter('Toate')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 border transition-colors ${
                        liveGenreFilter === 'Toate'
                          ? 'bg-white/15 border-white/30 text-white'
                          : 'bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-white'
                      }`}
                    >
                      Toate genurile ({channels.length})
                    </button>
                    {adminLiveGenres.map((genre) => (
                      <button
                        key={genre}
                        type="button"
                        onClick={() => setLiveGenreFilter(genre)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 border transition-colors tabular-nums ${
                          liveGenreFilter === genre
                            ? 'bg-[#38BDF8]/20 border-[#38BDF8] text-[#38BDF8]'
                            : 'bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-white'
                        }`}
                      >
                        {genre} ({currentGenreCounts.get(genre) || 0})
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Sticky multi-select batch delete bar */}
            {selectedLiveIds.size > 0 && (
              <div className="sticky top-16 z-30 p-3 rounded-xl bg-[var(--bg-panel)]/95 backdrop-blur-md border border-[var(--accent)] shadow-lg flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                    {selectedLiveIds.size}{' '}
                    {selectedLiveIds.size === 1 ? 'post selectat' : 'posturi selectate'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedLiveIds(new Set());
                      setConfirmDeleteSelectedLive(false);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    Deselectează
                  </button>
                </div>

                {!confirmDeleteSelectedLive ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteSelectedLive(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-semibold"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Șterge selectate ({selectedLiveIds.size})</span>
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={deletingSelectedLive}
                      onClick={deleteSelectedAdminChannels}
                      className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-semibold disabled:opacity-50"
                    >
                      {deletingSelectedLive
                        ? 'Se șterg...'
                        : `Confirmă ștergerea (${selectedLiveIds.size})`}
                    </button>
                    <button
                      type="button"
                      disabled={deletingSelectedLive}
                      onClick={() => setConfirmDeleteSelectedLive(false)}
                      className="px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                    >
                      Anulează
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1.5 [overflow-anchor:none]">
              {visibleAdminChannels.map((ch) => {
                const st = channelStatuses[ch.id];
                const isSelected = selectedLiveIds.has(ch.id);
                return (
                  <div
                    key={ch.id}
                    draggable={selectedLiveIds.size === 0}
                    onDragStart={() => setDragChId(ch.id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => handleDropChannel(ch.id)}
                    className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                      isSelected
                        ? 'border-[var(--accent)] bg-[var(--accent)]/10'
                        : st?.status === 'offline'
                        ? 'border-red-500/40 bg-red-500/5'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-card)]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => toggleLiveSelected(ch.id)}
                        aria-label={isSelected ? `Deselectează ${ch.name}` : `Selectează ${ch.name}`}
                        aria-pressed={isSelected}
                        className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                          isSelected
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                            : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] hover:border-[var(--accent)]'
                        }`}
                      >
                        {isSelected && <Check className="w-3.5 h-3.5" />}
                      </button>
                      <GripVertical className="w-4 h-4 text-[var(--text-secondary)] shrink-0 hidden sm:block cursor-grab" />
                      <span className="tabular-nums text-[var(--text-secondary)] w-6 shrink-0">
                        {ch.number}
                      </span>
                      <input
                        type="text"
                        defaultValue={ch.name}
                        onBlur={(e) => {
                          if (e.target.value.trim() && e.target.value !== ch.name) {
                            setDoc(
                              doc(db, 'defaultChannels', ch.id),
                              { ...ch, name: e.target.value.trim(), updatedAt: serverTimestamp() },
                              { merge: true }
                            ).then(() => triggerAdminCacheRefresh().catch(() => {}));
                          }
                        }}
                        className="h-8 px-2 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] font-medium w-full sm:w-44 min-w-[120px]"
                      />
                      <select
                        value={
                          CANONICAL_CHANNEL_GENRES.includes(
                            ch.group as (typeof CANONICAL_CHANNEL_GENRES)[number]
                          )
                            ? ch.group
                            : '__current__'
                        }
                        aria-label={`Gen canal ${ch.name}`}
                        onChange={(e) => {
                          const nextGroup = e.target.value;
                          if (!nextGroup || nextGroup === '__current__' || nextGroup === ch.group) return;
                          setDoc(
                            doc(db, 'defaultChannels', ch.id),
                            { ...ch, group: nextGroup, updatedAt: serverTimestamp() },
                            { merge: true }
                          )
                            .then(() => triggerAdminCacheRefresh().catch(() => {}))
                            .catch((err) => {
                            try {
                              handleFirestoreError(err, OperationType.UPDATE, `defaultChannels/${ch.id}`);
                            } catch {
                              // Surface notice cleanly
                            }
                          });
                        }}
                        className="h-8 px-2 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-primary)] shrink-0"
                      >
                        {!CANONICAL_CHANNEL_GENRES.includes(
                          ch.group as (typeof CANONICAL_CHANNEL_GENRES)[number]
                        ) && <option value="__current__">{ch.group || 'Necategorisit'}</option>}
                        {CANONICAL_CHANNEL_GENRES.map((genre) => (
                          <option key={genre} value={genre}>
                            {genre}
                          </option>
                        ))}
                      </select>
                      {duplicateIdMap.has(ch.id) && (
                        <span
                          title={`${duplicateIdMap.get(ch.id)?.reason}: duplicat pentru ${duplicateIdMap.get(ch.id)?.duplicateOfName}`}
                          className="text-[11px] font-medium text-amber-300 shrink-0"
                        >
                          Duplicat ({duplicateIdMap.get(ch.id)?.reason})
                        </span>
                      )}
                      {st && (
                        <span
                          title={st.error || (st.status === 'online' ? 'Stream OK' : 'Offline')}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold shrink-0 ${
                            st.status === 'online'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-red-500/15 text-red-400'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              st.status === 'online' ? 'bg-emerald-400' : 'bg-red-400'
                            }`}
                          />
                          {st.status === 'online' ? 'Online' : 'Offline'}
                        </span>
                      )}
                      {ch.epgId && (
                        <span className="text-[11px] font-mono text-[var(--accent)] hidden xl:inline">
                          {ch.epgId}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <label className="flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={ch.enabled}
                          onChange={(e) =>
                            setDoc(
                              doc(db, 'defaultChannels', ch.id),
                              { ...ch, enabled: e.target.checked, updatedAt: serverTimestamp() },
                              { merge: true }
                            ).then(() => triggerAdminCacheRefresh().catch(() => {}))
                          }
                        />
                        <span>Activ</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => testStreamUrl(ch.url, ch.name, ch.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[var(--accent)]"
                      >
                        <Play className="w-3 h-3" />
                        Testează
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSingleChannel(ch.id)}
                        aria-label={`Șterge canalul ${ch.name}`}
                        className="p-2 rounded-lg text-red-400 hover:bg-red-500/15"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Default Categories */}
          <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
            <h2 className="text-base font-semibold">Categorii implicite</h2>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={newCat.name}
                onChange={(e) => setNewCat({ ...newCat, name: e.target.value })}
                placeholder="Nume categorie"
                className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
              <label className="flex items-center gap-1.5 px-2">
                <input
                  type="checkbox"
                  checked={newCat.isAdult}
                  onChange={(e) => setNewCat({ ...newCat, isAdult: e.target.checked })}
                />
                <span>Pentru adulți</span>
              </label>
              <button
                type="button"
                onClick={async () => {
                  if (!newCat.name.trim()) return;
                  const id = `cat_${Date.now()}`;
                  await setDoc(doc(db, 'defaultCategories', id), {
                    id,
                    name: newCat.name.trim(),
                    order: categories.length,
                    hidden: false,
                    isAdult: newCat.isAdult,
                    updatedAt: serverTimestamp(),
                  });
                  triggerAdminCacheRefresh().catch(() => {});
                  setNewCat({ name: '', isAdult: false });
                }}
                className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white font-medium"
              >
                Adaugă categorie
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {categories.map((cat) => (
                <div
                  key={cat.id}
                  className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
                >
                  <input
                    type="text"
                    defaultValue={cat.name}
                    onBlur={(e) => {
                      if (e.target.value.trim() && e.target.value !== cat.name) {
                        setDoc(
                          doc(db, 'defaultCategories', cat.id),
                          { ...cat, name: e.target.value.trim(), updatedAt: serverTimestamp() },
                          { merge: true }
                        ).then(() => triggerAdminCacheRefresh().catch(() => {}));
                      }
                    }}
                    className="h-7 px-2 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] w-32"
                  />
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={cat.hidden}
                      onChange={(e) =>
                        setDoc(
                          doc(db, 'defaultCategories', cat.id),
                          { ...cat, hidden: e.target.checked, updatedAt: serverTimestamp() },
                          { merge: true }
                        ).then(() => triggerAdminCacheRefresh().catch(() => {}))
                      }
                    />
                    <span>Ascuns</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => handleDeleteCategory(cat.id)}
                    aria-label={`Șterge categoria ${cat.name}`}
                    className="text-red-400 p-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Default EPG Sources */}
          <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
            <h2 className="text-base font-semibold">Surse EPG XMLTV implicite</h2>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <input
                type="text"
                value={newEpg.name}
                onChange={(e) => setNewEpg({ ...newEpg, name: e.target.value })}
                placeholder="Nume sursă EPG"
                className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
              <input
                type="url"
                value={newEpg.url}
                onChange={(e) => setNewEpg({ ...newEpg, url: e.target.value })}
                placeholder="URL XMLTV (.xml / .xml.gz)"
                className="sm:col-span-2 h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
              <button
                type="button"
                onClick={async () => {
                  if (!newEpg.name.trim() || !newEpg.url.trim()) return;
                  const id = `epg_${Date.now()}`;
                  await setDoc(doc(db, 'defaultEpgSources', id), {
                    id,
                    ...newEpg,
                    enabled: true,
                    updatedAt: serverTimestamp(),
                  });
                  triggerAdminCacheRefresh().catch(() => {});
                  setNewEpg({ name: '', url: '', refreshHours: 12, offsetHours: 0 });
                }}
                className="h-9 px-4 rounded-xl bg-[var(--accent)] text-white font-medium"
              >
                Adaugă sursă EPG
              </button>
            </div>

            <div className="space-y-2">
              {epgSources.map((es) => (
                <div
                  key={es.id}
                  className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-medium">{es.name}</div>
                    <div className="text-[11px] text-[var(--text-secondary)] truncate">{es.url}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteEpgSource(es.id)}
                    aria-label={`Șterge sursa EPG ${es.name}`}
                    className="p-1.5 text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 2 & 3: FILME ONLINE / DESENE ==================== */}
      {(subTab === 'movies' || subTab === 'cartoons') && (
        <div className="space-y-6">
          <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">
                  {subTab === 'cartoons'
                    ? editingMovieId
                      ? 'Editează Desen Animat'
                      : 'Adaugă Desen Animat'
                    : editingMovieId
                    ? 'Editează Film Online'
                    : 'Adaugă Film Online'}
                </h2>
                <p className="text-[var(--text-secondary)]">
                  {subTab === 'cartoons' ? (
                    <>
                      Aceste titluri apar în categoria separată <strong>Desene</strong> (<code>/desene</code>).
                    </>
                  ) : (
                    <>
                      Aceste titluri apar în categoria separată <strong>Filme Online</strong> (<code>/movies</code>).
                    </>
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={dedupingMovies || movies.length === 0}
                  onClick={handleDedupeMovies}
                  title="Unește filmele duplicate (păstrează metadatele TMDB și subtitrările) și șterge copiile"
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-rose-500/15 text-rose-300 border border-rose-500/30 hover:bg-rose-500/25 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{dedupingMovies ? 'Se curăță...' : 'Curăță duplicate'}</span>
                </button>
                <button
                  type="button"
                  disabled={bulkTmdbRunning || movies.length === 0}
                  onClick={handleBulkTmdbEnrich}
                  title="Completează automat poster HD, rating, sinopsis RO, actori și trailer din TMDB"
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-amber-500/15 text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 disabled:opacity-50"
                >
                  <Sparkles className={`w-3.5 h-3.5 ${bulkTmdbRunning ? 'animate-spin' : ''}`} />
                  <span>{bulkTmdbRunning ? 'TMDB în curs...' : 'TMDB Auto'}</span>
                </button>
                <button
                  type="button"
                  disabled={syncingZonaFilme || movies.length === 0}
                  onClick={handleBulkSyncZonaFilme}
                  title="Copiază toate filmele active din SilTV (+ subtitrările) și pe zonafilme.com"
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingZonaFilme ? 'animate-spin' : ''}`} />
                  <span>{syncingZonaFilme ? 'Se sincronizează...' : 'Sincronizează pe ZonaFilme'}</span>
                </button>
                <select
                  value={movieImportGroup}
                  onChange={(e) => setMovieImportGroup(e.target.value)}
                  className="h-9 px-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                  title="Categoria în care se importă fișierul M3U"
                >
                  {(subTab === 'cartoons' ? CARTOON_CATEGORY_PRESETS : MOVIE_CATEGORY_PRESETS).map((c) => (
                    <option key={c} value={c}>
                      Import în: {c}
                    </option>
                  ))}
                </select>
                <label className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] cursor-pointer hover:border-[var(--accent)]">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import M3U VOD</span>
                  <input
                    type="file"
                    accept=".m3u,.m3u8,.txt"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) importM3uMovies(f);
                    }}
                  />
                </label>
              </div>
            </div>

            <form onSubmit={handleSaveMovie} className="space-y-3">
              {/* Quick Category Preset Buttons */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[var(--text-secondary)] mr-1">Tip / Categorie rapidă:</span>
                {(subTab === 'cartoons' ? CARTOON_CATEGORY_PRESETS : MOVIE_CATEGORY_PRESETS).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setMovieForm((prev) => ({ ...prev, group: preset }))}
                    className={`px-2.5 py-1 rounded-lg border transition-colors ${
                      movieForm.group === preset
                        ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                        : 'bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
                <div className="sm:col-span-2 flex items-center gap-1.5">
                  <input
                    type="text"
                    required
                    value={movieForm.title}
                    onChange={(e) => setMovieForm({ ...movieForm, title: e.target.value })}
                    placeholder={subTab === 'cartoons' ? 'Titlu desen sau ID TMDB *' : 'Titlu film sau ID TMDB *'}
                    className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                  />
                  <button
                    type="button"
                    disabled={fetchingTmdbForm || !movieForm.title.trim()}
                    onClick={handleFetchTmdbForForm}
                    title="Completează automat metadatele din TMDB"
                    className="h-9 px-2.5 rounded-xl bg-amber-500/15 text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 text-xs font-semibold inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
                  >
                    <Sparkles className={`w-3.5 h-3.5 ${fetchingTmdbForm ? 'animate-spin' : ''}`} />
                    <span>{fetchingTmdbForm ? '...' : 'TMDB'}</span>
                  </button>
                </div>
                <input
                  type="text"
                  required
                  value={movieForm.group}
                  onChange={(e) => setMovieForm({ ...movieForm, group: e.target.value })}
                  placeholder={subTab === 'cartoons' ? 'Categorie (ex: Desene, Animație)' : 'Categorie (ex: Filme Online, Acțiune)'}
                  className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
                <input
                  type="text"
                  value={movieForm.year}
                  onChange={(e) => setMovieForm({ ...movieForm, year: e.target.value })}
                  placeholder="An (ex: 2024)"
                  className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
                <input
                  type="text"
                  value={movieForm.rating}
                  onChange={(e) => setMovieForm({ ...movieForm, rating: e.target.value })}
                  placeholder="Rating (ex: 8.4)"
                  className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
                <input
                  type="text"
                  value={movieForm.duration}
                  onChange={(e) => setMovieForm({ ...movieForm, duration: e.target.value })}
                  placeholder="Durată (ex: 1h 45m)"
                  className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
                <input
                  type="url"
                  required
                  value={movieForm.url}
                  onChange={(e) => setMovieForm({ ...movieForm, url: e.target.value })}
                  placeholder="URL video (.mp4 / .mkv / .m3u8) *"
                  className="sm:col-span-3 h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
                <input
                  type="url"
                  value={movieForm.poster}
                  onChange={(e) => setMovieForm({ ...movieForm, poster: e.target.value })}
                  placeholder="URL poster / copertă (opțional)"
                  className="sm:col-span-3 h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={movieForm.genre}
                  onChange={(e) => setMovieForm({ ...movieForm, genre: e.target.value })}
                  placeholder="Gen (ex: Aventură, Animație, Familie)"
                  className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
                <input
                  type="text"
                  value={movieForm.cast}
                  onChange={(e) => setMovieForm({ ...movieForm, cast: e.target.value })}
                  placeholder="Distribuție / Voci (opțional)"
                  className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
                <input
                  type="text"
                  value={movieForm.trailerUrl}
                  onChange={(e) => setMovieForm({ ...movieForm, trailerUrl: e.target.value })}
                  placeholder="ID YouTube Trailer (opțional)"
                  className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
              </div>

              <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                <input
                  type="text"
                  value={movieForm.subtitleUrl}
                  onChange={(e) => setMovieForm({ ...movieForm, subtitleUrl: e.target.value })}
                  placeholder="URL Subtitrare (.vtt / .srt) sau încarcă fișierul din PC"
                  className="flex-1 h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
                />
                <label className="h-9 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center justify-center cursor-pointer shrink-0">
                  {subUploading ? 'Se încarcă...' : 'Încarcă .srt / .vtt'}
                  <input
                    type="file"
                    accept=".srt,.vtt,text/vtt,application/x-subrip"
                    className="hidden"
                    disabled={subUploading}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleAdminSubtitleFile(f);
                      e.target.value = '';
                    }}
                  />
                </label>
                {movieForm.subtitleUrl && (
                  <button
                    type="button"
                    onClick={() => setMovieForm({ ...movieForm, subtitleUrl: '' })}
                    className="h-9 px-2.5 rounded-xl bg-red-500/15 text-red-400 text-xs font-semibold shrink-0"
                  >
                    Șterge
                  </button>
                )}
              </div>

              <textarea
                rows={2}
                value={movieForm.plot}
                onChange={(e) => setMovieForm({ ...movieForm, plot: e.target.value })}
                placeholder="Descriere / Sinopsis (opțional)..."
                className="w-full p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  className="h-9 px-5 rounded-xl bg-[var(--accent)] text-white font-medium inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {editingMovieId
                    ? 'Salvează modificările'
                    : subTab === 'cartoons'
                    ? 'Adaugă desen'
                    : 'Adaugă film online'}
                </button>
                {editingMovieId && (
                  <button
                    type="button"
                    onClick={() => resetMovieForm()}
                    className="h-9 px-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                  >
                    Anulează editarea
                  </button>
                )}
              </div>
            </form>
          </div>

          {/* Movies / Cartoons List */}
          <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {movieCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setMovieCatFilter(cat)}
                    className={`px-3 py-1.5 rounded-lg border transition-colors ${
                      movieCatFilter === cat
                        ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                        : 'bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--text-secondary)] absolute left-2.5 top-2.5" />
                <input
                  type="search"
                  value={movieSearch}
                  onChange={(e) => setMovieSearch(e.target.value)}
                  placeholder={subTab === 'cartoons' ? 'Caută în desene...' : 'Caută în filme online...'}
                  className="h-8 pl-8 pr-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
              </div>
            </div>

            {filteredMovies.length === 0 ? (
              <p className="text-[var(--text-secondary)] py-6 text-center">
                {subTab === 'cartoons'
                  ? 'Nu există desene adăugate încă. Folosește formularul de mai sus pentru a adăuga primul desen.'
                  : 'Nu există filme online adăugate încă. Folosește formularul de mai sus pentru a adăuga primul film.'}
              </p>
            ) : (
              <div className="space-y-2">
                {filteredMovies.map((m) => (
                  <div
                    key={m.id}
                    className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-10 h-14 rounded-lg bg-[var(--bg-panel)] overflow-hidden shrink-0 flex items-center justify-center">
                        {m.poster ? (
                          <img
                            src={m.poster}
                            alt={m.title}
                            referrerPolicy="strict-origin-when-cross-origin"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Film className="w-4 h-4 text-[var(--text-secondary)]" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="font-medium text-sm truncate">{m.title}</div>
                        <div className="text-[11px] text-[var(--text-secondary)] flex flex-wrap items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                            {m.group}
                          </span>
                          {m.year && <span className="tabular-nums">{m.year}</span>}
                          {m.rating && <span className="tabular-nums">★ {m.rating}</span>}
                          {m.duration && <span>{m.duration}</span>}
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] truncate max-w-md mt-0.5">
                          {m.url}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={m.enabled}
                          onChange={(e) => toggleMovieEnabled(m, e.target.checked)}
                        />
                        <span>Activ</span>
                      </label>
                      <button
                        type="button"
                        disabled={enrichingTmdbId === m.id}
                        onClick={() => handleEnrichSingleTmdb(m)}
                        title="Preia poster, rating, sinopsis și trailer din TMDB"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
                      >
                        <Sparkles className={`w-3 h-3 ${enrichingTmdbId === m.id ? 'animate-spin' : ''}`} />
                        {enrichingTmdbId === m.id ? '...' : 'TMDB'}
                      </button>
                      <button
                        type="button"
                        onClick={() => testStreamUrl(m.url, m.title)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[var(--accent)]"
                      >
                        <Play className="w-3 h-3" />
                        Testează
                      </button>
                      <button
                        type="button"
                        onClick={() => startEditMovie(m)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[var(--accent)]"
                      >
                        <Edit3 className="w-3 h-3" />
                        Editează
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteAdminMovie(m.id)}
                        aria-label={`Șterge filmul ${m.title}`}
                        className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/15"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 4: SERIALE ==================== */}
      {subTab === 'series' && (
        <div className="space-y-6">
          <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold">
                {editingSeriesId ? 'Editează Serial' : 'Adaugă Serial pe Episoade'}
              </h2>
              <p className="text-[var(--text-secondary)]">
                Creează serialul mai întâi, apoi adaugă sezoanele și episoadele direct din lista de mai jos.
              </p>
            </div>

            <form onSubmit={handleSaveSeries} className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[var(--text-secondary)] mr-1">Tip / Categorie rapidă:</span>
                {SERIES_CATEGORY_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setSeriesForm((prev) => ({ ...prev, group: preset }))}
                    className={`px-2.5 py-1 rounded-lg border transition-colors ${
                      seriesForm.group === preset
                        ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                        : 'bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
                <input
                  type="text"
                  required
                  value={seriesForm.title}
                  onChange={(e) => setSeriesForm({ ...seriesForm, title: e.target.value })}
                  placeholder="Titlu serial *"
                  className="sm:col-span-2 h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
                <input
                  type="text"
                  required
                  value={seriesForm.group}
                  onChange={(e) => setSeriesForm({ ...seriesForm, group: e.target.value })}
                  placeholder="Categorie (ex: Seriale, Dramă)"
                  className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
                <input
                  type="text"
                  value={seriesForm.year}
                  onChange={(e) => setSeriesForm({ ...seriesForm, year: e.target.value })}
                  placeholder="An (ex: 2024)"
                  className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
                <input
                  type="text"
                  value={seriesForm.rating}
                  onChange={(e) => setSeriesForm({ ...seriesForm, rating: e.target.value })}
                  placeholder="Rating (ex: 8.8)"
                  className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
                <input
                  type="text"
                  value={seriesForm.genre}
                  onChange={(e) => setSeriesForm({ ...seriesForm, genre: e.target.value })}
                  placeholder="Gen (ex: Animație, Dramă)"
                  className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="url"
                  value={seriesForm.poster}
                  onChange={(e) => setSeriesForm({ ...seriesForm, poster: e.target.value })}
                  placeholder="URL poster / copertă (opțional)"
                  className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
                <input
                  type="text"
                  value={seriesForm.cast}
                  onChange={(e) => setSeriesForm({ ...seriesForm, cast: e.target.value })}
                  placeholder="Distribuție / Voci (opțional)"
                  className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
              </div>

              <textarea
                rows={2}
                value={seriesForm.plot}
                onChange={(e) => setSeriesForm({ ...seriesForm, plot: e.target.value })}
                placeholder="Descriere / Sinopsis serial (opțional)..."
                className="w-full p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  className="h-9 px-5 rounded-xl bg-[var(--accent)] text-white font-medium inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {editingSeriesId ? 'Salvează serialul' : 'Creează serial'}
                </button>
                {editingSeriesId && (
                  <button
                    type="button"
                    onClick={resetSeriesForm}
                    className="h-9 px-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                  >
                    Anulează editarea
                  </button>
                )}
              </div>
            </form>
          </div>

          {/* Series List + Episode Management */}
          <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {seriesCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSeriesCatFilter(cat)}
                    className={`px-3 py-1.5 rounded-lg border transition-colors ${
                      seriesCatFilter === cat
                        ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                        : 'bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--text-secondary)] absolute left-2.5 top-2.5" />
                <input
                  type="search"
                  value={seriesSearch}
                  onChange={(e) => setSeriesSearch(e.target.value)}
                  placeholder="Caută serial..."
                  className="h-8 pl-8 pr-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                />
              </div>
            </div>

            {filteredSeries.length === 0 ? (
              <p className="text-[var(--text-secondary)] py-6 text-center">
                Nu există seriale adăugate încă.
              </p>
            ) : (
              <div className="space-y-3">
                {filteredSeries.map((s) => {
                  const isExpanded = expandedSeriesId === s.id;
                  const seasonCount = new Set((s.episodes || []).map((e) => e.seasonNumber)).size;

                  return (
                    <div
                      key={s.id}
                      className="rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] overflow-hidden"
                    >
                      <div className="p-3.5 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="w-10 h-14 rounded-lg bg-[var(--bg-panel)] overflow-hidden shrink-0 flex items-center justify-center">
                            {s.poster ? (
                              <img
                                src={s.poster}
                                alt={s.title}
                                referrerPolicy="strict-origin-when-cross-origin"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Clapperboard className="w-4 h-4 text-[var(--text-secondary)]" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="font-medium text-sm truncate">{s.title}</div>
                            <div className="text-[11px] text-[var(--text-secondary)] flex flex-wrap items-center gap-2 mt-0.5">
                              <span className="px-1.5 py-0.5 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                                {s.group}
                              </span>
                              <span className="tabular-nums">
                                {seasonCount} {seasonCount === 1 ? 'sezon' : 'sezoane'} · {(s.episodes || []).length} episoade
                              </span>
                              {s.year && <span className="tabular-nums">{s.year}</span>}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <label className="flex items-center gap-1">
                            <input
                              type="checkbox"
                              checked={s.enabled}
                              onChange={(e) => toggleSeriesEnabled(s, e.target.checked)}
                            />
                            <span>Activ</span>
                          </label>
                          <button
                            type="button"
                            onClick={() => setExpandedSeriesId(isExpanded ? null : s.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/40 font-medium"
                          >
                            <Layers className="w-3.5 h-3.5" />
                            <span>Episoade</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditSeries(s)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[var(--accent)]"
                          >
                            <Edit3 className="w-3 h-3" />
                            Editează
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteAdminSeries(s.id)}
                            aria-label={`Șterge serialul ${s.title}`}
                            className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/15"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-panel)]/60 p-4 space-y-4">
                          {/* Add single episode */}
                          <form
                            onSubmit={(e) => handleAddEpisode(s, e)}
                            className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                          >
                            <div className="sm:col-span-1">
                              <input
                                type="number"
                                min={1}
                                value={episodeForm.seasonNumber}
                                onChange={(e) =>
                                  setEpisodeForm({
                                    ...episodeForm,
                                    seasonNumber: Math.max(1, Number(e.target.value) || 1),
                                  })
                                }
                                title="Sezon"
                                placeholder="Sez"
                                className="w-full h-9 px-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] tabular-nums"
                              />
                            </div>
                            <div className="sm:col-span-1">
                              <input
                                type="number"
                                min={1}
                                value={episodeForm.episodeNumber}
                                onChange={(e) =>
                                  setEpisodeForm({
                                    ...episodeForm,
                                    episodeNumber: Math.max(1, Number(e.target.value) || 1),
                                  })
                                }
                                title="Episod"
                                placeholder="Ep"
                                className="w-full h-9 px-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] tabular-nums"
                              />
                            </div>
                            <input
                              type="text"
                              value={episodeForm.title}
                              onChange={(e) =>
                                setEpisodeForm({ ...episodeForm, title: e.target.value })
                              }
                              placeholder="Titlu episod (opțional)"
                              className="sm:col-span-3 h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                            />
                            <input
                              type="url"
                              required
                              value={episodeForm.url}
                              onChange={(e) =>
                                setEpisodeForm({ ...episodeForm, url: e.target.value })
                              }
                              placeholder="URL video episod (.mp4 / .m3u8) *"
                              className="sm:col-span-4 h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                            />
                            <input
                              type="text"
                              value={episodeForm.duration}
                              onChange={(e) =>
                                setEpisodeForm({ ...episodeForm, duration: e.target.value })
                              }
                              placeholder="Durată (22m)"
                              className="sm:col-span-1 h-9 px-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                            />
                            <button
                              type="submit"
                              className="sm:col-span-2 h-9 px-3 rounded-xl bg-[var(--accent)] text-white font-medium inline-flex items-center justify-center gap-1"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Adaugă ep.
                            </button>
                          </form>

                          <div className="flex items-center justify-between">
                            <span className="text-[11px] text-[var(--text-secondary)]">
                              Episoade salvate ({(s.episodes || []).length}/500)
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setShowBatchEpFor(showBatchEpFor === s.id ? null : s.id)
                              }
                              className="inline-flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline"
                            >
                              <ListPlus className="w-3.5 h-3.5" />
                              Import rapid mai multe episoade
                            </button>
                          </div>

                          {showBatchEpFor === s.id && (
                            <div className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] space-y-2.5">
                              <div className="flex items-center gap-2">
                                <label className="text-[var(--text-secondary)]">Sezon:</label>
                                <input
                                  type="number"
                                  min={1}
                                  value={batchEpSeason}
                                  onChange={(e) =>
                                    setBatchEpSeason(Math.max(1, Number(e.target.value) || 1))
                                  }
                                  className="w-20 h-8 px-2 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
                                />
                                <span className="text-[11px] text-[var(--text-secondary)]">
                                  Format: <code>Titlu episod | https://...</code> sau doar link per linie
                                </span>
                              </div>
                              <textarea
                                rows={4}
                                value={batchEpText}
                                onChange={(e) => setBatchEpText(e.target.value)}
                                placeholder={'Episodul 1 | https://exemplu.ro/s1e1.mp4\nEpisodul 2 | https://exemplu.ro/s1e2.mp4'}
                                className="w-full p-2.5 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] font-mono text-[11px]"
                              />
                              <button
                                type="button"
                                onClick={() => handleBatchAddEpisodes(s)}
                                className="px-4 py-1.5 rounded-lg bg-[var(--accent)] text-white font-medium"
                              >
                                Adaugă toate liniile
                              </button>
                            </div>
                          )}

                          {(s.episodes || []).length === 0 ? (
                            <p className="text-[var(--text-secondary)] text-center py-3">
                              Niciun episod adăugat încă pentru acest serial.
                            </p>
                          ) : (
                            <div className="space-y-1.5 max-h-80 overflow-y-auto pr-1">
                              {(s.episodes || []).map((ep) => (
                                <div
                                  key={ep.id}
                                  className="p-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2"
                                >
                                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                    <span className="px-2 py-0.5 rounded bg-[var(--bg-panel)] font-mono text-[11px] tabular-nums shrink-0">
                                      S{ep.seasonNumber}E{ep.episodeNumber}
                                    </span>
                                    <span className="font-medium truncate">{ep.title}</span>
                                    {ep.duration && (
                                      <span className="text-[11px] text-[var(--text-secondary)] shrink-0">
                                        {ep.duration}
                                      </span>
                                    )}
                                    <span className="text-[11px] text-[var(--text-secondary)] truncate hidden md:inline">
                                      {ep.url}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        testStreamUrl(
                                          ep.url,
                                          `${s.title} S${ep.seasonNumber}E${ep.episodeNumber}`
                                        )
                                      }
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[var(--accent)]"
                                    >
                                      <Play className="w-3 h-3" />
                                      Testează
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveEpisode(s, ep.id)}
                                      className="p-1 text-red-400 hover:bg-red-500/15 rounded"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
