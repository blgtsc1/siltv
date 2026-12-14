import { buildVlcUrl } from '@/lib/hlsHelper';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  Calendar,
  Check,
  CheckSquare,
  History,
  RefreshCw,
  Search,
  Star,
  Trash2,
  Tv,
  WifiOff,
  X,
} from 'lucide-react';
import { Header } from '@/components/Header';
import { VideoPlayer } from '@/components/VideoPlayer';
import { useMedia } from '@/contexts/MediaContext';
import { useAuth } from '@/contexts/AuthContext';
import { preserveScrollPosition } from '@/lib/scrollPreserve';
import {
  formatClockRange,
  getProgramProgressPct,
  parseChannelDisplay,
} from '@/lib/channelDisplay';
import { CANONICAL_CHANNEL_GENRES } from '@/lib/channelCatalog';
import type { ChannelItem } from '@/types/siltv';

const ROW_HEIGHT = 52;

interface LiveTvPageProps {
  initialGenre?: string;
}


const ChannelReportButton: React.FC<{ channelName: string }> = ({ channelName }) => {
  const [reported, setReported] = React.useState(false);
  const handleReport = () => {
    setReported(true);
    try {
      navigator.clipboard?.writeText(`Canal picat: ${channelName}`).catch(() => {});
    } catch {
      // Clipboard unavailable
    }
    window.dispatchEvent(new CustomEvent('siltv:open-chat'));
    window.setTimeout(() => setReported(false), 4000);
  };
  return (
    <button
      type="button"
      onClick={handleReport}
      title="Raportează canal picat pe Chat"
      className={`min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium transition-colors ${
        reported
          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
          : 'bg-[#162033] border-[#1c2538] text-[#9aa7bd] hover:text-[#eef2f9] hover:border-amber-400/60'
      }`}
    >
      <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
        <line x1="4" y1="22" x2="4" y2="15" />
      </svg>
      <span>{reported ? 'Raportat ✓' : 'Raportează'}</span>
    </button>
  );
};

export const LiveTvPage: React.FC<LiveTvPageProps> = ({ initialGenre }) => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    channels,
    channelHealth,
    checkingHealth,
    healthCheckProgress,
    lastRecoveredChannel,
    getChannelById,
    resolveChannelSelection,
    reportChannelHealth,
    runFullHealthCheck,
    deleteChannel,
    deleteChannels,
    deleteOfflineChannels,
    getCurrentAndNextPrograms,
    isFavorite,
    toggleFavorite,
    saveWatchProgress,
  } = useMedia();
  const { isAdmin, preferences, updatePreferences } = useAuth();

  const [listTab, setListTab] = useState<'active' | 'offline'>('active');
  const [genreFilter, setGenreFilter] = useState<string>(() => {
    return searchParams.get('genre') || initialGenre || 'Toate';
  });
  const [search, setSearch] = useState('');
  const [activeChannelId, setActiveChannelId] = useState<string>(() => {
    const chParam = searchParams.get('ch');
    if (chParam) return chParam;
    const requestedGenre = searchParams.get('genre') || initialGenre || '';
    if (requestedGenre && requestedGenre !== 'Toate') {
      return '';
    }
    return preferences.resumeLastChannel ? preferences.lastChannelId || '' : '';
  });
  const [lastChannelId, setLastChannelId] = useState<string>('');
  const [digitBuffer, setDigitBuffer] = useState<string>('');
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(720);
  const [recoveredNotice, setRecoveredNotice] = useState<{ name: string; at: number } | null>(null);
  const [actionToast, setActionToast] = useState<string | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [deletingIds, setDeletingIds] = useState<Record<string, boolean>>({});
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedChannelIds, setSelectedChannelIds] = useState<Set<string>>(() => new Set());
  const [confirmSelectedDelete, setConfirmSelectedDelete] = useState(false);
  const [deletingSelected, setDeletingSelected] = useState(false);

  const listRef = useRef<HTMLDivElement>(null);
  const scrollRafRef = useRef<number | null>(null);
  const pendingScrollTopRef = useRef(0);
  const digitTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const activeChannelIdRef = useRef(activeChannelId);
  activeChannelIdRef.current = activeChannelId;

  // Keep activeChannelId and genreFilter synchronized when navigating via URL (?ch= / ?genre= / /sport)
  const urlChannelParam = searchParams.get('ch') || '';
  const urlGenreParam = searchParams.get('genre') || '';

  useEffect(() => {
    if (urlChannelParam && urlChannelParam !== activeChannelIdRef.current) {
      setActiveChannelId(urlChannelParam);
    }
  }, [urlChannelParam]);

  useEffect(() => {
    const resolvedGenre = urlGenreParam || initialGenre || 'Toate';
    setGenreFilter((prev) => (prev === resolvedGenre ? prev : resolvedGenre));
    if (resolvedGenre !== 'Toate' && !urlChannelParam) {
      setActiveChannelId('');
    }
  }, [urlGenreParam, initialGenre, urlChannelParam]);

  const handleGenreChange = useCallback(
    (nextGenre: string) => {
      setGenreFilter(nextGenre);
      if (listRef.current) listRef.current.scrollTop = 0;
      const nextParams = new URLSearchParams(searchParams);
      if (nextGenre === 'Toate') {
        nextParams.delete('genre');
      } else {
        nextParams.set('genre', nextGenre);
      }
      setSearchParams(nextParams, { replace: true, preventScrollReset: true });
    },
    [searchParams, setSearchParams]
  );

  const showToast = useCallback((msg: string) => {
    setActionToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setActionToast(null), 4000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (digitTimerRef.current) window.clearTimeout(digitTimerRef.current);
      if (scrollRafRef.current) window.cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  const handleListScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    pendingScrollTopRef.current = e.currentTarget.scrollTop;
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      setScrollTop(pendingScrollTopRef.current);
    });
  }, []);

  const hasChannels = channels.length > 0;

  // Measure channel list container dynamically for virtualization
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const updateHeight = () => {
      if (el.clientHeight > 0) setViewportHeight(el.clientHeight);
    };
    updateHeight();
    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(updateHeight);
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasChannels]);

  useEffect(() => {
    if (!lastRecoveredChannel) return;
    setRecoveredNotice({ name: lastRecoveredChannel.name, at: lastRecoveredChannel.at });
    const timer = window.setTimeout(() => {
      setRecoveredNotice(null);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [lastRecoveredChannel]);

  const activeChannelsList = useMemo(
    () => channels.filter((ch) => channelHealth[ch.id]?.status !== 'offline'),
    [channels, channelHealth]
  );

  const offlineChannelsList = useMemo(
    () => channels.filter((ch) => channelHealth[ch.id]?.status === 'offline'),
    [channels, channelHealth]
  );

  useEffect(() => {
    if (offlineChannelsList.length === 0) {
      setConfirmBulkDelete(false);
      if (listTab === 'offline') {
        setListTab('active');
      }
    }
  }, [offlineChannelsList.length, listTab]);

  const availableGenres = useMemo(() => {
    const sourceList = listTab === 'offline' ? offlineChannelsList : activeChannelsList;
    const counts = new Map<string, number>();
    for (const ch of sourceList) {
      const g = (ch.group || 'Altele').trim() || 'Altele';
      counts.set(g, (counts.get(g) || 0) + 1);
    }
    const ordered: Array<{ name: string; count: number }> = [];
    for (const g of CANONICAL_CHANNEL_GENRES) {
      const c = counts.get(g) || 0;
      if (c > 0) ordered.push({ name: g, count: c });
    }
    for (const [name, count] of Array.from(counts.entries()).sort((a, b) =>
      a[0].localeCompare(b[0], 'ro')
    )) {
      if (!ordered.some((o) => o.name === name)) {
        ordered.push({ name, count });
      }
    }
    return ordered;
  }, [listTab, activeChannelsList, offlineChannelsList]);

  const filteredChannels = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sourceList = listTab === 'offline' ? offlineChannelsList : activeChannelsList;
    return sourceList.filter((ch) => {
      if (genreFilter !== 'Toate' && (ch.group || 'Altele') !== genreFilter) return false;
      if (
        q &&
        !ch.name.toLowerCase().includes(q) &&
        !(ch.group || '').toLowerCase().includes(q) &&
        !String(ch.number).includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [listTab, activeChannelsList, offlineChannelsList, genreFilter, search]);

  // Reset scroll position cleanly whenever search, genre, or tab changes
  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
    setScrollTop(0);
  }, [search, genreFilter, listTab]);

  // Clamp scrollTop if filtered list shrinks (e.g. after deleting channels or switching source)
  useEffect(() => {
    const maxScroll = Math.max(0, filteredChannels.length * ROW_HEIGHT - viewportHeight);
    if (scrollTop > maxScroll) {
      if (listRef.current) listRef.current.scrollTop = maxScroll;
      setScrollTop(maxScroll);
    }
  }, [filteredChannels.length, viewportHeight, scrollTop]);

  // Strictly resolve activeChannel via canonical MediaContext lookup
  const activeChannel: ChannelItem | null = useMemo(() => {
    if (activeChannelId) {
      const exact = getChannelById(activeChannelId);
      if (exact && exact.id === activeChannelId && exact.url.trim()) {
        return exact;
      }
    }
    const fallback = filteredChannels[0] || activeChannelsList[0] || channels[0] || null;
    if (!fallback) return null;
    const verifiedFallback = getChannelById(fallback.id);
    return verifiedFallback && verifiedFallback.url.trim() ? verifiedFallback : null;
  }, [channels, filteredChannels, activeChannelsList, activeChannelId, getChannelById]);

  // Double-check channel integrity right before passing to VideoPlayer
  const validatedPlayerChannel: ChannelItem | null = useMemo(() => {
    if (!activeChannel) return null;
    const canonical = getChannelById(activeChannel.id);
    if (!canonical || canonical.id !== activeChannel.id || canonical.url !== activeChannel.url) {
      return null;
    }
    return canonical;
  }, [activeChannel, getChannelById]);

  const activeChannelOffline = Boolean(
    activeChannel && channelHealth[activeChannel.id]?.status === 'offline'
  );

  const selectChannel = useCallback(
    (ch: ChannelItem, expectedFilteredIndex?: number) => {
      const resolved = resolveChannelSelection(
        ch,
        expectedFilteredIndex !== undefined ? filteredChannels : undefined,
        expectedFilteredIndex
      );
      if (!resolved) {
        return;
      }
      const verified = resolved.channel;
      const prevId = activeChannelIdRef.current;
      if (prevId && prevId !== verified.id) {
        setLastChannelId(prevId);
      }
      activeChannelIdRef.current = verified.id;
      setActiveChannelId(verified.id);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set('ch', verified.id);
      if (genreFilter && genreFilter !== 'Toate') {
        nextParams.set('genre', genreFilter);
      }
      setSearchParams(nextParams, { replace: true, preventScrollReset: true });
      updatePreferences({ lastChannelId: verified.id }).catch(() => {});
      saveWatchProgress({
        mediaType: 'live',
        itemId: verified.id,
        title: verified.name,
        subtitle: verified.group,
        poster: verified.logo,
        url: verified.url,
        position: 1,
        duration: 0,
        completed: false,
      }).catch(() => {});
    },
    [
      resolveChannelSelection,
      filteredChannels,
      searchParams,
      genreFilter,
      setSearchParams,
      updatePreferences,
      saveWatchProgress,
    ]
  );

  // Keep selectedChannelIds clean when channels change
  useEffect(() => {
    if (selectedChannelIds.size === 0) return;
    const existingIds = new Set(channels.map((c) => c.id));
    let changed = false;
    const next = new Set<string>();
    selectedChannelIds.forEach((id) => {
      if (existingIds.has(id)) next.add(id);
      else changed = true;
    });
    if (changed) {
      setSelectedChannelIds(next);
      if (next.size === 0) setConfirmSelectedDelete(false);
    }
  }, [channels, selectedChannelIds]);

  const selectedChannelsList = useMemo(
    () => channels.filter((c) => selectedChannelIds.has(c.id)),
    [channels, selectedChannelIds]
  );

  const allFilteredSelected = useMemo(
    () =>
      filteredChannels.length > 0 &&
      filteredChannels.every((ch) => selectedChannelIds.has(ch.id)),
    [filteredChannels, selectedChannelIds]
  );

  const toggleChannelSelected = useCallback((channelId: string) => {
    setSelectedChannelIds((prev) => {
      const next = new Set(prev);
      if (next.has(channelId)) {
        next.delete(channelId);
      } else {
        next.add(channelId);
      }
      if (next.size === 0) {
        setConfirmSelectedDelete(false);
      }
      return next;
    });
  }, []);

  const toggleSelectAllFiltered = useCallback(() => {
    setSelectedChannelIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const ch of filteredChannels) {
          next.delete(ch.id);
        }
      } else {
        for (const ch of filteredChannels) {
          next.add(ch.id);
        }
      }
      if (next.size === 0) {
        setConfirmSelectedDelete(false);
      }
      return next;
    });
  }, [allFilteredSelected, filteredChannels]);

  const exitSelectionMode = useCallback(() => {
    setSelectionMode(false);
    setSelectedChannelIds(new Set());
    setConfirmSelectedDelete(false);
  }, []);

  const handleDeleteSingleChannel = useCallback(
    async (ch: ChannelItem) => {
      const restoreScroll = preserveScrollPosition(listRef.current, (top) => setScrollTop(top));
      setDeletingIds((prev) => ({ ...prev, [ch.id]: true }));
      try {
        await deleteChannel(ch);
        if (activeChannelIdRef.current === ch.id) {
          const fallback =
            activeChannelsList.find((c) => c.id !== ch.id) ||
            channels.find((c) => c.id !== ch.id);
          setActiveChannelId(fallback ? fallback.id : '');
        }
        setSelectedChannelIds((prev) => {
          if (!prev.has(ch.id)) return prev;
          const next = new Set(prev);
          next.delete(ch.id);
          return next;
        });
        showToast(
          isAdmin && ch.sourceId === 'default_admin'
            ? `Postul „${ch.name}” a fost șters definitiv din lista tuturor utilizatorilor.`
            : `Postul „${ch.name}” a fost șters din listă.`
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Nu s-a putut șterge postul.');
      } finally {
        setDeletingIds((prev) => {
          const next = { ...prev };
          delete next[ch.id];
          return next;
        });
        restoreScroll();
      }
    },
    [deleteChannel, activeChannelsList, channels, isAdmin, showToast]
  );

  const handleDeleteSelectedChannels = useCallback(async () => {
    if (selectedChannelsList.length === 0) return;
    const restoreScroll = preserveScrollPosition(listRef.current, (top) => setScrollTop(top));
    setDeletingSelected(true);
    try {
      const deletedIdSet = new Set(selectedChannelsList.map((c) => c.id));
      const res = await deleteChannels(selectedChannelsList);
      if (activeChannelIdRef.current && deletedIdSet.has(activeChannelIdRef.current)) {
        const fallback =
          activeChannelsList.find((c) => !deletedIdSet.has(c.id)) ||
          channels.find((c) => !deletedIdSet.has(c.id));
        setActiveChannelId(fallback ? fallback.id : '');
      }
      setSelectedChannelIds(new Set());
      setConfirmSelectedDelete(false);
      setSelectionMode(false);
      if (res.deletedCount > 0) {
        showToast(
          res.deletedCount === 1
            ? 'A fost șters 1 post selectat.'
            : `Au fost șterse ${res.deletedCount} posturi selectate.`
        );
      } else {
        showToast('Nu au fost găsite posturi de șters.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Eroare la ștergerea posturilor selectate.');
    } finally {
      setDeletingSelected(false);
      restoreScroll();
    }
  }, [selectedChannelsList, deleteChannels, activeChannelsList, channels, showToast]);

  const handleDeleteAllOffline = useCallback(async () => {
    const restoreScroll = preserveScrollPosition(listRef.current, (top) => setScrollTop(top));
    setBulkDeleting(true);
    try {
      const res = await deleteOfflineChannels();
      setConfirmBulkDelete(false);
      if (res.deletedCount > 0) {
        showToast(`Au fost șterse ${res.deletedCount} posturi care nu funcționau.`);
        setListTab('active');
      } else {
        showToast('Nu există posturi offline de șters.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Eroare la ștergerea posturilor offline.');
    } finally {
      setBulkDeleting(false);
      restoreScroll();
    }
  }, [deleteOfflineChannels, showToast]);

  const stepChannel = useCallback(
    (delta: number) => {
      if (filteredChannels.length === 0) return;
      const idx = activeChannel
        ? filteredChannels.findIndex((c) => c.id === activeChannel.id)
        : -1;
      const nextIdx =
        idx < 0
          ? 0
          : (idx + delta + filteredChannels.length) % filteredChannels.length;
      const target = filteredChannels[nextIdx];
      if (target) {
        selectChannel(target, nextIdx);
      }
    },
    [filteredChannels, activeChannel, selectChannel]
  );

  // Keyboard navigation: Up/Down channel, 0-9 number jump (1.5s), Backspace last channel, S favorite
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        document.activeElement?.tagName === 'INPUT' ||
        document.activeElement?.tagName === 'TEXTAREA' ||
        document.activeElement?.tagName === 'SELECT'
      ) {
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        stepChannel(-1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        stepChannel(1);
      } else if (e.key === 'Backspace' && lastChannelId) {
        e.preventDefault();
        const prev = getChannelById(lastChannelId);
        if (prev) selectChannel(prev);
      } else if (e.key.toLowerCase() === 's' && activeChannel) {
        e.preventDefault();
        toggleFavorite({
          mediaType: 'live',
          itemId: activeChannel.id,
          title: activeChannel.name,
          logo: activeChannel.logo,
          group: activeChannel.group,
          url: activeChannel.url,
        });
      } else if (/^\d$/.test(e.key)) {
        const nextDigits = (digitBuffer + e.key).slice(0, 4);
        setDigitBuffer(nextDigits);
        if (digitTimerRef.current) window.clearTimeout(digitTimerRef.current);
        digitTimerRef.current = window.setTimeout(() => {
          const targetNum = parseInt(nextDigits, 10);
          const filteredIdx = filteredChannels.findIndex((c) => c.number === targetNum);
          if (filteredIdx >= 0) {
            selectChannel(filteredChannels[filteredIdx], filteredIdx);
          } else {
            const match = channels.find((c) => c.number === targetNum);
            if (match) selectChannel(match);
          }
          setDigitBuffer('');
        }, 1500);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stepChannel, lastChannelId, getChannelById, filteredChannels, channels, selectChannel, activeChannel, toggleFavorite, digitBuffer]);

  // Virtualization calculations (strictly clamped to filteredChannels bounds)
  const clampedScrollTop = Math.max(
    0,
    Math.min(scrollTop, Math.max(0, filteredChannels.length * ROW_HEIGHT - viewportHeight))
  );
  const startIndex = Math.min(
    filteredChannels.length,
    Math.max(0, Math.floor(clampedScrollTop / ROW_HEIGHT) - 4)
  );
  const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + 10;
  const endIndex = Math.min(filteredChannels.length, startIndex + visibleCount);
  const visibleChannels = filteredChannels.slice(startIndex, endIndex);

  const { current: currentProg, next: nextProgs } = activeChannel
    ? getCurrentAndNextPrograms(activeChannel)
    : { current: null, next: [] };

  const parsedActiveChannel = useMemo(
    () => (validatedPlayerChannel ? parseChannelDisplay(validatedPlayerChannel.name) : null),
    [validatedPlayerChannel]
  );

  const handleNextChannel = useCallback(() => stepChannel(1), [stepChannel]);
  const handlePrevChannel = useCallback(() => stepChannel(-1), [stepChannel]);
  const handlePlayerStreamStatus = useCallback(
    (st: 'online' | 'offline', reason?: string) => {
      if (!validatedPlayerChannel) return;
      reportChannelHealth(
        validatedPlayerChannel.id,
        validatedPlayerChannel.name,
        st,
        reason
      );
    },
    [validatedPlayerChannel, reportChannelHealth]
  );

  // Pick 2 online alternative channels for the player error state
  const alternativeChannels = useMemo(() => {
    if (!validatedPlayerChannel) return [];
    const candidates = activeChannelsList.filter((ch) => ch.id !== validatedPlayerChannel.id);
    const sameGroup = candidates.filter(
      (ch) => ch.group && validatedPlayerChannel.group && ch.group === validatedPlayerChannel.group
    );
    const ordered = [
      ...sameGroup,
      ...candidates.filter((ch) => !sameGroup.some((sg) => sg.id === ch.id)),
    ];
    return ordered.slice(0, 2).map((alt) => ({
      id: alt.id,
      name: alt.name,
      logo: alt.logo,
      onSelect: () => selectChannel(alt),
    }));
  }, [validatedPlayerChannel, activeChannelsList, selectChannel]);

  const emptyListCopy = useMemo(() => {
    if (listTab === 'offline') {
      return {
        title: 'Niciun canal offline',
        description:
          'Toate canalele verificate funcționează normal. Canalele care nu răspund apar aici.',
      };
    }
    return {
      title: 'Niciun canal găsit',
      description: 'Nu am găsit posturi care să corespundă căutării sau genului selectat.',
    };
  }, [listTab]);

  return (
    <div className="flex-1 min-h-0 overflow-hidden bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col pb-[calc(62px+env(safe-area-inset-bottom,0px))] md:pb-0">
      <Header />

      {digitBuffer && (
        <div className="fixed top-20 right-6 z-[90] px-4 py-2 rounded-xl bg-[#38BDF8] text-[#090C12] text-xl font-mono font-bold tabular-nums shadow-lg">
          {digitBuffer}
        </div>
      )}

      {actionToast && (
        <div className="fixed bottom-[76px] md:bottom-5 left-4 right-4 sm:left-auto sm:right-5 z-[90] sm:max-w-sm px-4 py-2.5 rounded-xl bg-[var(--bg-panel)] border border-[#38BDF8] text-xs font-medium shadow-xl flex items-center gap-2.5">
          <span className="flex-1">{actionToast}</span>
          <button
            type="button"
            onClick={() => setActionToast(null)}
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-[var(--text-secondary)] hover:text-white rounded-lg"
            aria-label="Închide notificarea"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {recoveredNotice && (
        <div className="fixed bottom-[76px] md:bottom-5 right-5 z-[90] max-w-sm px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-medium shadow-xl flex items-center gap-2.5 border border-emerald-400/40">
          <Activity className="w-4 h-4 shrink-0" />
          <span className="flex-1">
            Postul <strong>{parseChannelDisplay(recoveredNotice.name).cleanName}</strong> a revenit activ și a fost mutat înapoi în lista activă.
          </span>
          <button
            type="button"
            onClick={() => setRecoveredNotice(null)}
            aria-label="Închide notificarea"
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-white/85 hover:text-white rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {channels.length === 0 ? (
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[var(--bg-panel)] border border-white/10 rounded-2xl p-8 text-center space-y-4">
            <Tv className="w-10 h-10 text-[#38BDF8] mx-auto" />
            <h1 className="text-xl font-semibold">Niciun canal Live TV</h1>
            <p className="text-sm text-[var(--text-secondary)]">
              Adaugă o listă M3U, un cont Xtream Codes sau încarcă lista Demo din Acasă.
            </p>
            <button
              type="button"
              onClick={() => navigate('/sources')}
              className="min-h-[44px] inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-[#38BDF8] hover:opacity-95 text-[#090C12] text-sm font-semibold transition-colors"
            >
              Gestionează listele
            </button>
          </div>
        </main>
      ) : (
        <main className="flex-1 min-h-0 flex flex-col lg:flex-row max-w-[1600px] w-full mx-auto overflow-hidden">
          {/* Player & Now/Next EPG (Top on Mobile < 768px, Right on Desktop) */}
          <section className="order-1 lg:order-2 shrink-0 lg:flex-1 lg:min-w-0 lg:min-h-0 flex flex-col p-0 sm:p-3 lg:p-5 gap-0 sm:gap-3 lg:gap-4 overflow-hidden">
            {validatedPlayerChannel && parsedActiveChannel && (
              <>
                <div className="shrink-0">
                  <VideoPlayer
                    src={validatedPlayerChannel.url}
                    title={validatedPlayerChannel.name}
                    channelId={validatedPlayerChannel.id}
                    channelLogo={validatedPlayerChannel.logo}
                    channelNumber={validatedPlayerChannel.number}
                    group={validatedPlayerChannel.group}
                    mediaType="live"
                    isLive
                    alternativeChannels={alternativeChannels}
                    className="max-h-[34dvh] sm:max-h-[40dvh] lg:max-h-[calc(100dvh-250px)] mx-auto rounded-none sm:rounded-2xl"
                    onNextChannel={handleNextChannel}
                    onPrevChannel={handlePrevChannel}
                    onStreamStatus={handlePlayerStreamStatus}
                  />
                </div>

                {/* Mobile & Tablet (<1024px) "Acum" Strip */}
                <div className="flex lg:hidden items-center justify-between gap-2.5 px-3 py-2.5 bg-[#121a2b] border-b border-[#1c2538] shrink-0">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    {currentProg ? (
                      <>
                        <div className="flex items-center gap-1.5 text-xs">
                          <span className="font-semibold text-[#6ea1ff] tabular-nums">
                            ACUM · {formatClockRange(currentProg.start, currentProg.stop)}
                          </span>
                          {activeChannelOffline && (
                            <span className="text-xs font-semibold text-red-400 shrink-0">
                              · Offline
                            </span>
                          )}
                        </div>
                        <div className="text-sm font-semibold text-[#eef2f9] truncate">
                          {currentProg.title}
                        </div>
                        {nextProgs[0] && (
                          <div className="text-xs text-[#9aa7bd] truncate">
                            Urmează: {nextProgs[0].title}
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm font-semibold text-[#eef2f9] truncate">
                          {parsedActiveChannel.cleanName}
                        </span>
                        {parsedActiveChannel.qualityBadge && (
                          <span className="px-1.5 py-0.5 rounded bg-[#1c2538] text-[#eef2f9] text-xs font-semibold shrink-0">
                            {parsedActiveChannel.qualityBadge}
                          </span>
                        )}
                        {activeChannelOffline && (
                          <span className="text-xs font-semibold text-red-400 shrink-0">
                            · Offline
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {activeChannelOffline && (
                      <button
                        type="button"
                        disabled={Boolean(deletingIds[validatedPlayerChannel.id])}
                        onClick={() => handleDeleteSingleChannel(validatedPlayerChannel)}
                        aria-label="Șterge postul offline"
                        className="min-w-[44px] min-h-[44px] rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 flex items-center justify-center disabled:opacity-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        toggleFavorite({
                          mediaType: 'live',
                          itemId: validatedPlayerChannel.id,
                          title: validatedPlayerChannel.name,
                          logo: validatedPlayerChannel.logo,
                          group: validatedPlayerChannel.group,
                          url: validatedPlayerChannel.url,
                        })
                      }
                      aria-label={
                        isFavorite('live', validatedPlayerChannel.id)
                          ? 'Elimină din favorite'
                          : 'Adaugă la favorite'
                      }
                      className={`min-w-[44px] min-h-[44px] rounded-xl border flex items-center justify-center transition-colors ${
                        isFavorite('live', validatedPlayerChannel.id)
                          ? 'bg-[#15233f] border-[#3b82f6] text-[#6ea1ff]'
                          : 'bg-[#162033] border-[#1c2538] text-[#9aa7bd] hover:text-[#eef2f9]'
                      }`}
                    >
                      <Star
                        className={`w-4 h-4 ${
                          isFavorite('live', validatedPlayerChannel.id) ? 'fill-current' : ''
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        navigate(`/epg?ch=${encodeURIComponent(validatedPlayerChannel.id)}`)
                      }
                      aria-label="Ghid TV"
                      className="min-w-[44px] min-h-[44px] px-3 rounded-xl bg-[#3b82f6] hover:bg-[#2563eb] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Calendar className="w-4 h-4" />
                      <span className="hidden sm:inline">Ghid TV</span>
                    </button>
                  </div>
                </div>

                {/* Desktop (>=1024px) Now Playing & Upcoming EPG */}
                <div className="hidden lg:flex lg:flex-col gap-3 min-h-0 overflow-y-auto overflow-x-hidden px-1.5 py-1">
                  <div className="bg-[#121a2b] border border-[#1c2538] hover:border-[#3b82f6]/50 rounded-2xl p-4 xl:p-5 flex flex-wrap items-center justify-between gap-4 shrink-0 transition-colors duration-150">
                    <div className="space-y-1 min-w-0 flex-1">
                      {currentProg ? (
                        <>
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-semibold text-[#6ea1ff] tabular-nums">
                              ACUM · {formatClockRange(currentProg.start, currentProg.stop)}
                            </span>
                            {activeChannelOffline && (
                              <span className="text-red-400 font-medium">· Post offline</span>
                            )}
                          </div>
                          <h2 className="text-lg font-semibold text-[#eef2f9] truncate">
                            {currentProg.title}
                          </h2>
                          {nextProgs[0] && (
                            <p className="text-xs text-[#9aa7bd] truncate">
                              Urmează: {nextProgs[0].title}
                            </p>
                          )}
                        </>
                      ) : (
                        <div className="flex items-center gap-2.5 min-w-0">
                          <h2 className="text-lg font-semibold text-[#eef2f9] truncate">
                            {parsedActiveChannel.cleanName}
                          </h2>
                          {parsedActiveChannel.qualityBadge && (
                            <span className="px-2 py-0.5 rounded bg-[#1c2538] text-[#eef2f9] text-xs font-semibold shrink-0">
                              {parsedActiveChannel.qualityBadge}
                            </span>
                          )}
                          {parsedActiveChannel.not247 && (
                            <span className="px-2 py-0.5 rounded bg-[#3a2c12] text-[#f3c76b] text-xs font-semibold shrink-0">
                              Nu 24/7
                            </span>
                          )}
                          {activeChannelOffline && (
                            <span className="text-xs text-red-400 font-medium shrink-0">
                              · Post offline
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {activeChannelOffline && (
                        <button
                          type="button"
                          disabled={Boolean(deletingIds[validatedPlayerChannel.id])}
                          onClick={() => handleDeleteSingleChannel(validatedPlayerChannel)}
                          className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 hover:bg-red-500/25 text-xs font-medium disabled:opacity-50 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                          Șterge post offline
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          toggleFavorite({
                            mediaType: 'live',
                            itemId: validatedPlayerChannel.id,
                            title: validatedPlayerChannel.name,
                            logo: validatedPlayerChannel.logo,
                            group: validatedPlayerChannel.group,
                            url: validatedPlayerChannel.url,
                          })
                        }
                        className={`min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border text-xs font-medium transition-colors ${
                          isFavorite('live', validatedPlayerChannel.id)
                            ? 'bg-[#15233f] border-[#3b82f6] text-[#6ea1ff]'
                            : 'bg-[#162033] border-[#1c2538] text-[#eef2f9] hover:border-[#3b82f6]'
                        }`}
                      >
                        <Star
                          className={`w-4 h-4 ${
                            isFavorite('live', validatedPlayerChannel.id) ? 'fill-current' : ''
                          }`}
                        />
                        {isFavorite('live', validatedPlayerChannel.id)
                          ? 'Favorit'
                          : 'Adaugă la favorite'}
                      </button>
                      <a
                        href={buildVlcUrl(validatedPlayerChannel.url)}
                        title="Deschide stream-ul în VLC"
                        className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border bg-[#162033] border-[#1c2538] text-[#9aa7bd] hover:text-[#eef2f9] hover:border-[#3b82f6] text-xs font-medium transition-colors"
                      >
                        <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <polygon points="5 3 19 12 5 21 5 3" />
                        </svg>
                        <span>VLC</span>
                      </a>
                      {lastChannelId && lastChannelId !== validatedPlayerChannel.id && (
                        <button
                          type="button"
                          onClick={() => {
                            const prev = getChannelById(lastChannelId);
                            if (prev) selectChannel(prev);
                          }}
                          title="Revino la canalul anterior (Backspace)"
                          className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border bg-[#162033] border-[#1c2538] text-[#9aa7bd] hover:text-[#eef2f9] hover:border-[#3b82f6] text-xs font-medium transition-colors"
                        >
                          <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="9 14 4 9 9 4" />
                            <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
                          </svg>
                          <span>Anterior</span>
                        </button>
                      )}
                      <ChannelReportButton channelName={validatedPlayerChannel.name} />
                      <button
                        type="button"
                        onClick={() =>
                          navigate(`/epg?ch=${encodeURIComponent(validatedPlayerChannel.id)}`)
                        }
                        className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#3b82f6] hover:bg-[#2563eb] text-white text-xs font-medium transition-colors"
                      >
                        <Calendar className="w-4 h-4" />
                        Ghid TV
                      </button>
                    </div>
                  </div>

                  {nextProgs.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 shrink-0">
                      {nextProgs.slice(0, 3).map((np) => (
                        <div
                          key={np.id}
                          className="p-3.5 rounded-xl bg-[#121a2b] border border-[#1c2538] hover:border-[#3b82f6]/60 space-y-1 transition-colors duration-150"
                        >
                          <div className="text-xs text-[#6ea1ff] tabular-nums font-medium">
                            {formatClockRange(np.start, np.stop)}
                          </div>
                          <div className="text-sm font-medium text-[#eef2f9] truncate">
                            {np.title}
                          </div>
                          {np.description && (
                            <div className="text-xs text-[#9aa7bd] line-clamp-2">
                              {np.description}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </section>

          {/* Virtualized Channel List (Only this list scrolls) */}
          <section className="order-2 lg:order-1 flex-1 min-h-0 lg:flex-none lg:w-[356px] xl:w-[396px] shrink-0 bg-[#121a2b] border-t lg:border-t-0 lg:border-r border-[#1c2538] flex flex-col">
            <div className="p-2.5 sm:p-3 border-b border-[#1c2538] space-y-2 shrink-0">
              {/* Hide Active/Offline tabs completely when offline count is 0 */}
              {isAdmin && (offlineChannelsList.length > 0) && (
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0b0f19] border border-[#1c2538]">
                  <button
                    type="button"
                    onClick={() => {
                      setListTab('active');
                      setConfirmBulkDelete(false);
                      if (listRef.current) listRef.current.scrollTop = 0;
                      setScrollTop(0);
                    }}
                    className={`min-h-[44px] rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                      listTab === 'active'
                        ? 'bg-[#3b82f6] text-white'
                        : 'text-[#9aa7bd] hover:text-[#eef2f9]'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        listTab === 'active' ? 'bg-white' : 'bg-emerald-400'
                      }`}
                    />
                    <span>Active ({activeChannelsList.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setListTab('offline');
                      if (listRef.current) listRef.current.scrollTop = 0;
                      setScrollTop(0);
                    }}
                    className={`min-h-[44px] rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                      listTab === 'offline'
                        ? 'bg-red-500/90 text-white'
                        : 'text-[#9aa7bd] hover:text-[#eef2f9]'
                    }`}
                  >
                    <WifiOff className="w-4 h-4" />
                    <span>Offline ({offlineChannelsList.length})</span>
                  </button>
                </div>
              )}

              {/* Bulk Delete Offline Bar */}
              {isAdmin && listTab === 'offline' && offlineChannelsList.length > 0 && (
                <div className="p-2 rounded-xl bg-red-500/10 border border-red-500/25 space-y-2">
                  {!confirmBulkDelete ? (
                    <button
                      type="button"
                      onClick={() => setConfirmBulkDelete(true)}
                      className="w-full min-h-[44px] rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Șterge toate posturile offline ({offlineChannelsList.length})</span>
                    </button>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-xs text-red-200 leading-snug">
                        {isAdmin
                          ? `Ștergi definitiv toate cele ${offlineChannelsList.length} posturi offline?`
                          : `Elimini toate cele ${offlineChannelsList.length} posturi offline din lista ta?`}
                      </p>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          disabled={bulkDeleting}
                          onClick={handleDeleteAllOffline}
                          className="min-h-[44px] rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold disabled:opacity-50"
                        >
                          {bulkDeleting ? 'Se șterg...' : 'Confirmă'}
                        </button>
                        <button
                          type="button"
                          disabled={bulkDeleting}
                          onClick={() => setConfirmBulkDelete(false)}
                          className="min-h-[44px] rounded-lg bg-[#162033] border border-[#1c2538] text-xs font-medium text-[#eef2f9]"
                        >
                          Anulează
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Search input */}
              <div className="relative">
                <Search className="w-4 h-4 text-[#9aa7bd] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Caută canal sau număr..."
                  aria-label="Caută canal sau număr"
                  className="w-full min-h-[44px] pl-9 pr-3 rounded-xl bg-[#0b0f19] border border-[#1c2538] text-xs text-[#eef2f9] placeholder:text-[#9aa7bd] focus:outline-none focus:border-[#3b82f6]"
                />
              </div>

              {/* Genre filter row (Știri, Filme, Sport, General, Copii & Desene, Documentare, Muzică, Altele) */}
              {availableGenres.length > 1 && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 pr-6 [mask-image:linear-gradient(to_right,black_88%,transparent_100%)]">
                  <button
                    type="button"
                    onClick={() => handleGenreChange('Toate')}
                    className={`h-8 px-2.5 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 border transition-colors ${
                      genreFilter === 'Toate'
                        ? 'bg-[#38BDF8] border-[#38BDF8] text-[#090C12] font-semibold'
                        : 'bg-[#0b0f19] border-[#1c2538] text-[#9aa7bd] hover:text-[#eef2f9] hover:border-[#38BDF8]/60'
                    }`}
                  >
                    Toate genurile
                  </button>
                  {availableGenres.map((g) => (
                    <button
                      key={g.name}
                      type="button"
                      onClick={() => handleGenreChange(g.name)}
                      className={`h-8 px-2.5 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 border transition-colors tabular-nums ${
                        genreFilter === g.name
                          ? 'bg-[#38BDF8] border-[#38BDF8] text-[#090C12] font-semibold'
                          : 'bg-[#0b0f19] border-[#1c2538] text-[#9aa7bd] hover:text-[#eef2f9] hover:border-[#38BDF8]/60'
                      }`}
                    >
                      {g.name} ({g.count})
                    </button>
                  ))}
                </div>
              )}

              {/* High-contrast Health monitor & Multi-select toggle bar */}
              {isAdmin && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-[#c4d0e3] truncate">
                  {checkingHealth
                    ? healthCheckProgress
                      ? `Se testează (${healthCheckProgress.checked}/${healthCheckProgress.total})...`
                      : 'Se verifică posturile...'
                    : selectionMode
                    ? 'Atinge posturile de șters'
                    : 'Status & selecție'}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (selectionMode) {
                        exitSelectionMode();
                      } else {
                        setConfirmBulkDelete(false);
                        setSelectionMode(true);
                      }
                    }}
                    className={`min-h-[34px] inline-flex items-center gap-1.5 px-2.5 rounded-xl border text-xs transition-colors ${
                      selectionMode
                        ? 'bg-[#3b82f6] border-[#3b82f6] text-white font-medium'
                        : 'bg-[#162033] border-[#1c2538] hover:border-[#3b82f6] text-[#eef2f9]'
                    }`}
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                    <span>{selectionMode ? 'Gata' : 'Selectează'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={checkingHealth}
                    onClick={() => runFullHealthCheck()}
                    className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 rounded-xl bg-[#162033] border border-[#1c2538] hover:border-[#3b82f6] disabled:opacity-50 text-xs text-[#eef2f9] transition-colors"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${checkingHealth ? 'animate-spin' : ''}`} />
                    <span>Testează</span>
                  </button>
                </div>
              </div>

                            )}

              {/* Multi-select Batch Delete Bar */}
              {selectionMode && (
                <div className="p-2.5 rounded-xl bg-[#3b82f6]/10 border border-[#3b82f6]/35 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#eef2f9] tabular-nums">
                      {selectedChannelsList.length}{' '}
                      {selectedChannelsList.length === 1 ? 'post selectat' : 'posturi selectate'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={filteredChannels.length === 0}
                        onClick={toggleSelectAllFiltered}
                        className="min-h-[44px] px-3 rounded-lg bg-[#162033] border border-[#1c2538] hover:border-[#3b82f6] text-xs font-medium text-[#eef2f9] disabled:opacity-50"
                      >
                        {allFilteredSelected ? 'Deselectează' : `Toate (${filteredChannels.length})`}
                      </button>
                      {selectedChannelsList.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedChannelIds(new Set());
                            setConfirmSelectedDelete(false);
                          }}
                          className="min-h-[44px] px-2.5 rounded-lg bg-[#162033] border border-[#1c2538] text-xs text-[#9aa7bd] hover:text-[#eef2f9]"
                        >
                          Golește
                        </button>
                      )}
                    </div>
                  </div>

                  {selectedChannelsList.length > 0 &&
                    (!confirmSelectedDelete ? (
                      <button
                        type="button"
                        onClick={() => setConfirmSelectedDelete(true)}
                        className="w-full min-h-[44px] rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                        <span>Șterge selectate ({selectedChannelsList.length})</span>
                      </button>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-xs text-red-200 leading-snug">
                          {isAdmin
                            ? `Ștergi definitiv cele ${selectedChannelsList.length} posturi selectate?`
                            : `Elimini cele ${selectedChannelsList.length} posturi selectate din lista ta?`}
                        </p>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            disabled={deletingSelected}
                            onClick={handleDeleteSelectedChannels}
                            className="min-h-[44px] rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold disabled:opacity-50"
                          >
                            {deletingSelected ? 'Se șterg...' : 'Confirmă'}
                          </button>
                          <button
                            type="button"
                            disabled={deletingSelected}
                            onClick={() => setConfirmSelectedDelete(false)}
                            className="min-h-[44px] rounded-lg bg-[#162033] border border-[#1c2538] text-xs font-medium text-[#eef2f9]"
                          >
                            Anulează
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>

            <div
              ref={listRef}
              onScroll={handleListScroll}
              className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden relative [overflow-anchor:none]"
            >
              {filteredChannels.length === 0 ? (
                <div className="p-6 text-center space-y-3">
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-[#eef2f9]">{emptyListCopy.title}</h3>
                    <p className="text-xs text-[#9aa7bd] leading-relaxed">
                      {emptyListCopy.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setGenreFilter('Toate');
                      setListTab('active');
                      setSearch('');
                      if (listRef.current) listRef.current.scrollTop = 0;
                    }}
                    className="min-h-[44px] inline-flex items-center justify-center px-4 rounded-xl bg-[#3b82f6] hover:bg-[#2563eb] text-white text-xs font-medium transition-colors"
                  >
                    Răsfoiește canalele
                  </button>
                </div>
              ) : (
                <div style={{ height: filteredChannels.length * ROW_HEIGHT, position: 'relative' }}>
                  {visibleChannels.map((ch, idx) => {
                    const realIdx = startIndex + idx;
                    const mappedChannel = filteredChannels[realIdx];
                    if (!mappedChannel || mappedChannel.id !== ch.id || mappedChannel.url !== ch.url) {
                      return null;
                    }
                    const isActive = validatedPlayerChannel?.id === ch.id;
                    const isSelected = selectedChannelIds.has(ch.id);
                    const health = channelHealth[ch.id];
                    const isOffline = health?.status === 'offline';
                    const isDeleting = Boolean(deletingIds[ch.id]);
                    const parsed = parseChannelDisplay(ch.name);
                    const { current } = getCurrentAndNextPrograms(ch);
                    const pct = current ? getProgramProgressPct(current.start, current.stop) : 0;

                    return (
                      <div
                        key={ch.id}
                        style={{
                          position: 'absolute',
                          top: realIdx * ROW_HEIGHT,
                          left: 0,
                          right: 0,
                          height: ROW_HEIGHT,
                        }}
                        className={`pl-2 pr-2.5 flex items-center gap-2 border-b border-[#1c2538]/70 border-l-[3px] transition-colors duration-150 ${
                          selectionMode && isSelected
                            ? 'bg-red-500/12 border-l-red-500'
                            : isActive
                            ? 'bg-[#15233f] border-l-[#3b82f6]'
                            : 'border-l-transparent hover:bg-white/[0.04]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (selectionMode) {
                              toggleChannelSelected(ch.id);
                            } else {
                              selectChannel(mappedChannel, realIdx);
                            }
                          }}
                          aria-pressed={selectionMode ? isSelected : isActive}
                          className="flex-1 min-w-0 h-full flex items-center gap-2.5 text-left"
                        >
                          {selectionMode && (
                            <span
                              className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                                isSelected
                                  ? 'bg-[#3b82f6] border-[#3b82f6] text-white'
                                  : 'bg-[#0b0f19] border-[#1c2538]'
                              }`}
                            >
                              {isSelected && <Check className="w-3.5 h-3.5" />}
                            </span>
                          )}

                          <span className="w-6 text-xs font-mono tabular-nums text-[#9aa7bd] shrink-0 text-right">
                            {ch.number}
                          </span>

                          {/* 36x36 light logo tile with object-contain and NO status dot overlaid */}
                          <div className="w-9 h-9 rounded-lg bg-slate-500/40 border border-white/10 flex items-center justify-center overflow-hidden shrink-0 p-1">
                            {ch.logo ? (
                              <img
                                src={ch.logo}
                                alt=""
                                loading="lazy"
                                referrerPolicy="strict-origin-when-cross-origin"
                                className={`max-w-full max-h-full object-contain drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)] ${
                                  isOffline ? 'opacity-50 grayscale' : ''
                                }`}
                              />
                            ) : (
                              <span className="text-xs font-bold text-[#eef2f9]">
                                {parsed.cleanName.slice(0, 2).toUpperCase()}
                              </span>
                            )}
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`text-xs sm:text-[13px] font-medium truncate ${
                                  isActive ? 'text-white' : 'text-[#eef2f9]'
                                }`}
                              >
                                {parsed.cleanName}
                              </span>
                              {health && (
                                <span
                                  aria-label={isOffline ? 'Post offline' : 'Post activ'}
                                  className={`w-2 h-2 rounded-full shrink-0 ${
                                    isOffline ? 'bg-red-500' : 'bg-emerald-400'
                                  }`}
                                />
                              )}
                              {parsed.qualityBadge && (
                                <span className="px-1.5 py-0.5 rounded bg-[#1c2538] text-[#eef2f9] text-xs font-semibold leading-none shrink-0">
                                  {parsed.qualityBadge}
                                </span>
                              )}
                              {parsed.not247 && (
                                <span className="px-1.5 py-0.5 rounded bg-[#3a2c12] text-[#f3c76b] text-xs font-semibold leading-none shrink-0">
                                  Nu 24/7
                                </span>
                              )}
                              {ch.hasArchive && (
                                <History
                                  aria-label="Cu arhivă"
                                  className="w-3.5 h-3.5 text-[#6ea1ff] shrink-0"
                                />
                              )}
                            </div>

                            {isOffline ? (
                              <div className="text-xs text-red-400 truncate leading-tight mt-0.5">
                                Offline{health?.error ? ` · ${health.error}` : ' · nu răspunde'}
                              </div>
                            ) : (
                              current ? (
                                <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                                  <span className="text-xs text-[#9aa7bd] truncate leading-tight flex-1">
                                    {current.title}
                                  </span>
                                  <span className="text-[10px] text-[#64748b] tabular-nums shrink-0">
                                    {Math.max(1, Math.ceil((current.stop - Date.now()) / 60000))}m
                                  </span>
                                  <div className="w-9 h-1 bg-white/10 rounded-full overflow-hidden shrink-0">
                                    <div
                                      className="h-full bg-[#3b82f6]"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                </div>
                              ) : (
                                <div className="text-[11px] text-[#64748b] truncate leading-tight mt-0.5">
                                  Fără program
                                </div>
                              )
                            )}
                          </div>
                        </button>

                        {!selectionMode && !isOffline && (
                          <button
                            data-row-fav="1"
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFavorite({
                                mediaType: 'live',
                                itemId: ch.id,
                                title: ch.name,
                                logo: ch.logo,
                                group: ch.group,
                                url: ch.url,
                              });
                            }}
                            title={isFavorite('live', ch.id) ? 'Elimină din favorite' : 'Adaugă la favorite'}
                            aria-label={isFavorite('live', ch.id) ? `Elimină ${ch.name} din favorite` : `Adaugă ${ch.name} la favorite`}
                            className={`shrink-0 p-1.5 mr-1 rounded-lg transition-all ${
                              isFavorite('live', ch.id)
                                ? 'text-amber-400 opacity-100'
                                : 'text-[#64748b] opacity-35 hover:opacity-100 hover:text-amber-300'
                            }`}
                          >
                            <Star className={`w-3.5 h-3.5 ${isFavorite('live', ch.id) ? 'fill-current' : ''}`} />
                          </button>
                        )}

                        {!selectionMode && isOffline && (
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => handleDeleteSingleChannel(ch)}
                            aria-label={`Șterge postul offline ${parsed.cleanName}`}
                            className="min-w-[44px] min-h-[44px] rounded-xl bg-red-500/10 hover:bg-red-500/25 border border-red-500/25 text-red-400 flex items-center justify-center shrink-0 transition-colors disabled:opacity-50"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </main>
      )}
    </div>
  );
};

