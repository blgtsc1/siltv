import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bookmark,
  CheckCircle2,
  Clapperboard,
  Clock,
  Film,
  Play,
  Plus,
  Tv,
  X,
} from 'lucide-react';
import { Header } from '@/components/Header';
import { AddSourceModal } from '@/components/AddSourceModal';
import { useMedia } from '@/contexts/MediaContext';
import { useAppConfig } from '@/contexts/AppConfigContext';
import {
  formatClockRange,
  getProgramProgressPct,
  HOME_CATEGORY_CHIPS,
  matchHomeChannelCategory,
  parseChannelDisplay,
  type HomeCategoryChip,
} from '@/lib/channelDisplay';
import type { ChannelItem, WatchlistStatus } from '@/types/siltv';

const STATUS_LABEL: Record<WatchlistStatus, string> = {
  plan_to_watch: 'De văzut',
  watching: 'În curs',
  completed: 'Finalizat',
};

const STATUS_STYLE: Record<WatchlistStatus, string> = {
  plan_to_watch: 'bg-white/10 text-white border-white/15',
  watching: 'bg-[var(--accent)]/85 text-white border-[var(--accent)]',
  completed: 'bg-emerald-600/85 text-white border-emerald-500/60',
};

function formatRemaining(position: number, duration: number): string {
  if (!duration || duration <= 0) return '';
  if (duration < 300) return 'Revino la canal';
  const remainingSec = Math.max(0, Math.round(duration - position));
  if (remainingSec <= 60) return 'Aproape gata';
  const mins = Math.ceil(remainingSec / 60);
  if (mins < 60) return `${mins} min rămase`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}h ${m}m rămase` : `${h}h rămase`;
}

interface ContinueCardItem {
  key: string;
  progressId?: string;
  mediaType: 'movie' | 'series';
  itemId: string;
  title: string;
  subtitle?: string;
  poster: string;
  position: number;
  duration: number;
  seasonNumber?: number;
  episodeNumber?: number;
  updatedAt: number;
}

const HomeChannelCard: React.FC<{
  channel: ChannelItem;
  currentProgram: { title: string; start: number; stop: number } | null;
  onOpen: () => void;
}> = ({ channel, currentProgram, onOpen }) => {
  const [logoBroken, setLogoBroken] = useState(false);
  const { cleanName, qualityBadge, not247 } = parseChannelDisplay(channel.name);
  const initials = (cleanName || channel.name).slice(0, 2).toUpperCase();
  const hasEpg = Boolean(currentProgram && currentProgram.stop > currentProgram.start);
  const epgPct = hasEpg && currentProgram ? getProgramProgressPct(currentProgram.start, currentProgram.stop) : 0;

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Deschide canalul ${cleanName}`}
      className="group bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-xl overflow-hidden hover:border-[var(--accent)] transform-gpu will-change-transform transition-all duration-200 ease-out hover:scale-[1.02] motion-reduce:hover:scale-100 motion-reduce:transition-none text-left flex flex-col min-h-[44px]"
    >
      {/* Light #e8edf5 backdrop so dark logos stay fully legible; strict object-contain with padding */}
      <div className="relative aspect-video w-full bg-gradient-to-br from-[#1d273b] via-[#141c2c] to-[#0d1320] p-5 sm:p-6 flex items-center justify-center overflow-hidden">
        {channel.logo && !logoBroken ? (
          <img
            src={channel.logo}
            alt={cleanName}
            referrerPolicy="strict-origin-when-cross-origin"
            onError={() => setLogoBroken(true)}
            className="max-w-[78%] max-h-[70%] w-auto h-auto object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)]"
          />
        ) : (
          <span className="text-base font-bold text-[#cbd5e1] tracking-wide">
            {initials}
          </span>
        )}


{/* Optional quality / Not 24/7 compact badge top-right */}
        {(qualityBadge || not247) && (
          <div className="absolute top-2 right-2 flex items-center gap-1">
            {qualityBadge && (
              <span className="px-1.5 py-0.5 rounded bg-black/55 backdrop-blur-sm border border-white/10 text-[#cbd5e1] text-[10px] font-semibold leading-tight">
                {qualityBadge}
              </span>
            )}
            {not247 && (
              <span className="px-1.5 py-0.5 rounded bg-[#3a2c12]/85 text-[#f3c76b] text-[10px] font-semibold leading-tight">
                Nu 24/7
              </span>
            )}
          </div>
        )}

        {/* Show EPG progress bar ONLY when EPG program exists */}
        {hasEpg && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-white/10">
            <div
              className="h-full bg-[var(--accent)]"
              style={{ width: `${epgPct}%` }}
            />
          </div>
        )}
      </div>

      {/* Info block under thumbnail */}
      <div className="p-3 space-y-1 flex-1 flex flex-col justify-center min-w-0">
        <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
          {hasEpg && currentProgram ? currentProgram.title : cleanName}
        </div>
        <div className="text-xs text-[var(--text-secondary)] truncate tabular-nums">
          {hasEpg && currentProgram
            ? `${cleanName} · ${formatClockRange(currentProgram.start, currentProgram.stop)}`
            : channel.group || 'Televiziune live'}
        </div>
      </div>
    </button>
  );
};

export const HomePage: React.FC = () => {
  const {
    sources,
    channels,
    movies,
    series,
    watchProgress,
    watchlist,
    loadingMedia,
    getCurrentAndNextPrograms,
    addDemoSource,
    removeWatchProgress,
    removeFromWatchlist,
    updateWatchlistProgress,
  } = useMedia();
  const { branding, t } = useAppConfig();
  const navigate = useNavigate();

  const [addOpen, setAddOpen] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<HomeCategoryChip>('Toate');

  const hasAnyContent = channels.length > 0 || movies.length > 0 || series.length > 0;

  // Build available Home category chips only when channel data actually contains categories
  const availableCategoryChips = useMemo<HomeCategoryChip[]>(() => {
    const matched = new Set<Exclude<HomeCategoryChip, 'Toate'>>();
    for (const ch of channels) {
      const cat = matchHomeChannelCategory(ch.group);
      if (cat) matched.add(cat);
    }
    if (matched.size === 0) return [];
    return HOME_CATEGORY_CHIPS.filter((chip) => chip === 'Toate' || matched.has(chip));
  }, [channels]);

  const effectiveCategory: HomeCategoryChip = availableCategoryChips.includes(selectedCategory)
    ? selectedCategory
    : 'Toate';

  const filteredLiveChannels = useMemo(() => {
    if (effectiveCategory === 'Toate') return channels;
    return channels.filter((ch) => matchHomeChannelCategory(ch.group) === effectiveCategory);
  }, [channels, effectiveCategory]);

  // Resolve parent seriesId cleanly for both new records (with seriesId) and legacy `${seriesId}_${epId}` records
  const resolveSeriesId = (rawItemId: string, explicitSeriesId?: string): string => {
    if (explicitSeriesId) return explicitSeriesId;
    const direct = series.find((s) => s.id === rawItemId);
    if (direct) return direct.id;
    const prefixMatch = series.find((s) => rawItemId.startsWith(`${s.id}_`));
    if (prefixMatch) return prefixMatch.id;
    return rawItemId;
  };

  // Dedicated Continue Watching list for movies & series (merges watchProgress + watching Watchlist entries)
  const continueItems = useMemo<ContinueCardItem[]>(() => {
    const map = new Map<string, ContinueCardItem>();

    for (const w of watchProgress) {
      if (w.mediaType !== 'movie' && w.mediaType !== 'series') continue;
      if (w.completed || w.position <= 0) continue;
      const canonicalId =
        w.mediaType === 'series' ? resolveSeriesId(w.itemId, w.seriesId) : w.itemId;
      const dedupeKey = `${w.mediaType}:${canonicalId}`;
      const existing = map.get(dedupeKey);
      if (!existing || w.updatedAt > existing.updatedAt) {
        map.set(dedupeKey, {
          key: dedupeKey,
          progressId: w.id,
          mediaType: w.mediaType,
          itemId: canonicalId,
          title: w.title,
          subtitle:
            w.mediaType === 'series' && w.seasonNumber && w.episodeNumber
              ? `Sezonul ${w.seasonNumber} · Ep. ${w.episodeNumber}`
              : w.subtitle,
          poster: w.poster,
          position: w.position,
          duration: w.duration,
          seasonNumber: w.seasonNumber,
          episodeNumber: w.episodeNumber,
          updatedAt: w.updatedAt,
        });
      }
    }

    for (const wl of watchlist) {
      if (wl.status !== 'watching') continue;
      const dedupeKey = `${wl.mediaType}:${wl.itemId}`;
      const existing = map.get(dedupeKey);
      if (!existing || wl.updatedAt > existing.updatedAt) {
        map.set(dedupeKey, {
          key: dedupeKey,
          progressId: existing?.progressId,
          mediaType: wl.mediaType,
          itemId: wl.itemId,
          title: wl.title,
          subtitle:
            wl.mediaType === 'series' && wl.seasonNumber && wl.episodeNumber
              ? `Sezonul ${wl.seasonNumber} · Ep. ${wl.episodeNumber}`
              : wl.episodeTitle || wl.group,
          poster: wl.poster,
          position: wl.position,
          duration: wl.duration,
          seasonNumber: wl.seasonNumber,
          episodeNumber: wl.episodeNumber,
          updatedAt: wl.updatedAt,
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  }, [watchProgress, watchlist, series]);

  const recentVod = useMemo(
    () =>
      [
        ...movies.map((m) => ({
          id: m.id,
          type: 'movie' as const,
          title: m.title,
          poster: m.poster,
          meta: m.genre || m.group,
          addedAt: m.addedAt || 0,
        })),
        ...series.map((s) => ({
          id: s.id,
          type: 'series' as const,
          title: s.title,
          poster: s.poster,
          meta: s.genre || s.group,
          addedAt: s.addedAt || 0,
        })),
      ].sort((a, b) => b.addedAt - a.addedAt),
    [movies, series]
  );

  // Ensure Watchlist row is included even for older persisted branding.homeRows configs
  const homeRows = useMemo(() => {
    const base = branding.homeRows?.length
      ? [...branding.homeRows]
      : [
          { id: 'continue', title: 'Continuă să urmărești', visible: true, itemsCount: 12 },
          { id: 'watchlist', title: 'Lista de vizionare', visible: true, itemsCount: 12 },
          { id: 'recentChannels', title: 'Populare acum', visible: true, itemsCount: 15 },
          { id: 'recentAdded', title: 'Adăugate recent', visible: true, itemsCount: 16 },
        ];
    if (!base.some((r) => r.id === 'watchlist')) {
      const continueIdx = base.findIndex((r) => r.id === 'continue');
      const wlRow = { id: 'watchlist', title: 'Lista de vizionare', visible: true, itemsCount: 12 };
      if (continueIdx >= 0) base.splice(continueIdx + 1, 0, wlRow);
      else base.unshift(wlRow);
    }
    return base;
  }, [branding.homeRows]);

  const openContinueItem = (item: ContinueCardItem) => {
    if (item.mediaType === 'movie') {
      navigate(`/movies/${encodeURIComponent(item.itemId)}?autoplay=1`);
      return;
    }
    const qs = new URLSearchParams();
    if (item.seasonNumber) qs.set('season', String(item.seasonNumber));
    if (item.episodeNumber) qs.set('ep', String(item.episodeNumber));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    navigate(`/series/${encodeURIComponent(item.itemId)}${suffix}`);
  };

  return (
    <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col">
      <Header />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-5 pb-24 md:py-8 space-y-7 sm:space-y-9">
        {!loadingMedia && !hasAnyContent && sources.length === 0 ? (
          <section className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-8 sm:p-12 text-center max-w-2xl mx-auto my-8 space-y-5">
            <div className="w-14 h-14 rounded-2xl bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center mx-auto">
              <Tv className="w-7 h-7" />
            </div>
            <h1 className="text-2xl font-semibold">{t('home.welcomeTitle')}</h1>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              {t('home.welcomeSubtitle')}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setAddOpen(true)}
                className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-medium hover:opacity-95"
              >
                <Plus className="w-4 h-4" />
                {t('home.addListBtn')}
              </button>
              <button
                type="button"
                disabled={loadingDemo}
                onClick={async () => {
                  setLoadingDemo(true);
                  try {
                    await addDemoSource();
                  } finally {
                    setLoadingDemo(false);
                  }
                }}
                className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm font-medium hover:border-[var(--accent)]"
              >
                {loadingDemo ? 'Se încarcă...' : 'Încarcă lista Demo'}
              </button>
            </div>
          </section>
        ) : (
          <>
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-semibold">Acasă</h1>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5 tabular-nums">
                    {channels.length} canale · {movies.length} filme · {series.length} seriale
                    {watchlist.length > 0 ? ` · ${watchlist.length} în Watchlist` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {watchlist.length > 0 && (
                    <Link
                      to="/favorites?tab=watchlist"
                      className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-xs sm:text-sm font-medium"
                    >
                      <Bookmark className="w-4 h-4 text-[var(--accent)]" />
                      <span>Watchlist ({watchlist.length})</span>
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => setAddOpen(true)}
                    className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs sm:text-sm font-medium"
                  >
                    <Plus className="w-4 h-4" />
                    Adaugă listă
                  </button>
                </div>
              </div>

              {/* Category Chips (only rendered when channels actually contain categories) */}
              {availableCategoryChips.length > 1 && (
                <div
                  role="tablist"
                  aria-label="Categorii canale"
                  className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0"
                >
                  {availableCategoryChips.map((chip) => {
                    const active = effectiveCategory === chip;
                    return (
                      <button
                        key={chip}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setSelectedCategory(chip)}
                        className={`min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 border transition-colors ${
                          active
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                            : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent)]/60'
                        }`}
                      >
                        {chip}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {homeRows
              .filter((r) => r.visible)
              .map((row) => {
                if (row.id === 'continue') {
                  const items = continueItems.slice(0, row.itemsCount || 12);
                  if (items.length === 0) return null;
                  return (
                    <section key={row.id} className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Clock className="w-4 h-4 text-[var(--accent)]" />
                          <h2 className="text-lg font-semibold">{row.title}</h2>
                        </div>
                        <Link
                          to="/favorites?tab=history"
                          className="min-h-[44px] inline-flex items-center text-xs font-medium text-[#6ea1ff] hover:underline"
                        >
                          Vezi tot
                        </Link>
                      </div>

                      {/* Mobile (<768px): horizontal scroll-snap carousel with 220px cards; Desktop: grid */}
                      <div className="flex overflow-x-auto snap-x snap-mandatory gap-3 -mx-4 px-4 py-1.5 no-scrollbar md:mx-0 md:px-0 md:py-0 md:grid md:grid-cols-2 lg:grid-cols-4 md:gap-4">
                        {items.map((w) => {
                          const pct =
                            w.duration > 0
                              ? Math.min(99, Math.max(3, Math.round((w.position / w.duration) * 100)))
                              : 12;
                          const remaining = formatRemaining(w.position, w.duration);
                          return (
                            <div
                              key={w.key}
                              className="w-[220px] shrink-0 snap-start md:w-auto relative group bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-xl overflow-hidden hover:border-[var(--accent)] transform-gpu will-change-transform transition-all duration-200 ease-out hover:scale-[1.02] motion-reduce:hover:scale-100 motion-reduce:transition-none"
                            >
                              <button
                                type="button"
                                onClick={() => openContinueItem(w)}
                                className="w-full text-left"
                              >
                                <div className="relative aspect-video bg-[var(--bg-app)] flex items-center justify-center overflow-hidden">
                                  {w.poster ? (
                                    <img
                                      src={w.poster}
                                      alt={w.title}
                                      referrerPolicy="strict-origin-when-cross-origin"
                                      className="w-full h-full object-cover"
                                    />
                                  ) : w.mediaType === 'series' ? (
                                    <Clapperboard className="w-8 h-8 text-[var(--text-secondary)]" />
                                  ) : (
                                    <Film className="w-8 h-8 text-[var(--text-secondary)]" />
                                  )}
                                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent" />
                                  <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/75 border border-white/10 text-xs font-semibold text-white">
                                    {w.mediaType === 'series' ? 'Serial' : 'Film'}
                                  </div>
                                  <div className="absolute inset-0 flex items-center justify-center">
                                    <span className="w-11 h-11 rounded-full bg-[var(--accent)]/90 text-white flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                                      <Play className="w-5 h-5 fill-current ml-0.5" />
                                    </span>
                                  </div>
                                  <div className="absolute bottom-2 right-2.5 text-xs font-medium text-white/95 tabular-nums">
                                    {pct}%
                                  </div>
                                  <div className="absolute inset-x-0 bottom-0 h-1.5 bg-white/20">
                                    <div
                                      className="h-full bg-[var(--accent)] transition-all"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                </div>
                                <div className="p-3">
                                  <div className="text-sm font-medium truncate">{w.title}</div>
                                  <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)] mt-0.5">
                                    <span className="truncate">{w.subtitle || 'Continuă redarea'}</span>
                                    {remaining && (
                                      <span className="shrink-0 text-xs tabular-nums">{remaining}</span>
                                    )}
                                  </div>
                                </div>
                              </button>

                              <button
                                type="button"
                                title="Elimină din Continuă"
                                aria-label={`Elimină ${w.title} din Continuă`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (w.progressId) removeWatchProgress(w.progressId);
                                  updateWatchlistProgress(w.mediaType, w.itemId, { status: 'plan_to_watch' });
                                }}
                                className="absolute top-1 right-1 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-white/90 hover:text-white opacity-95 md:opacity-0 md:group-hover:opacity-100 transition-opacity"
                              >
                                <span className="w-7 h-7 rounded-lg bg-black/75 hover:bg-red-600 flex items-center justify-center">
                                  <X className="w-4 h-4" />
                                </span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  );
                }

                if (row.id === 'watchlist') {
                  const items = watchlist.slice(0, row.itemsCount || 12);
                  if (items.length === 0) return null;
                  return (
                    <section key={row.id} className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Bookmark className="w-4 h-4 text-[var(--accent)]" />
                          <h2 className="text-lg font-semibold">{row.title}</h2>
                        </div>
                        <Link
                          to="/favorites?tab=watchlist"
                          className="min-h-[44px] inline-flex items-center text-xs font-medium text-[#6ea1ff] hover:underline"
                        >
                          Gestionează lista ({watchlist.length})
                        </Link>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3.5">
                        {items.map((item) => {
                          const pct =
                            item.duration > 0
                              ? Math.min(100, Math.round((item.position / item.duration) * 100))
                              : item.status === 'completed'
                              ? 100
                              : 0;
                          const targetHref =
                            item.mediaType === 'movie'
                              ? `/movies/${encodeURIComponent(item.itemId)}`
                              : `/series/${encodeURIComponent(item.itemId)}${
                                  item.seasonNumber && item.episodeNumber
                                    ? `?season=${item.seasonNumber}&ep=${item.episodeNumber}`
                                    : ''
                                }`;
                          return (
                            <div
                              key={item.id}
                              className="relative group bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-xl overflow-hidden hover:border-[var(--accent)] transform-gpu will-change-transform transition-all duration-200 ease-out hover:scale-[1.02] motion-reduce:hover:scale-100 motion-reduce:transition-none flex flex-col"
                            >
                              <button
                                type="button"
                                onClick={() => navigate(targetHref)}
                                className="text-left flex-1 flex flex-col"
                              >
                                <div className="relative aspect-[2/3] bg-[var(--bg-card)] flex items-center justify-center overflow-hidden">
                                  {item.poster ? (
                                    <img
                                      src={item.poster}
                                      alt={item.title}
                                      referrerPolicy="strict-origin-when-cross-origin"
                                      className="w-full h-full object-cover"
                                    />
                                  ) : item.mediaType === 'series' ? (
                                    <Clapperboard className="w-8 h-8 text-[var(--text-secondary)]" />
                                  ) : (
                                    <Film className="w-8 h-8 text-[var(--text-secondary)]" />
                                  )}
                                  <span
                                    className={`absolute top-2 left-2 px-2 py-0.5 rounded border text-xs font-medium inline-flex items-center gap-1 ${STATUS_STYLE[item.status]}`}
                                  >
                                    {item.status === 'completed' && <CheckCircle2 className="w-3 h-3" />}
                                    {STATUS_LABEL[item.status]}
                                  </span>
                                  {pct > 0 && (
                                    <div className="absolute inset-x-0 bottom-0 h-1.5 bg-black/60">
                                      <div
                                        className={`h-full ${
                                          item.status === 'completed' ? 'bg-emerald-400' : 'bg-[var(--accent)]'
                                        }`}
                                        style={{ width: `${pct}%` }}
                                      />
                                    </div>
                                  )}
                                </div>
                                <div className="p-2.5">
                                  <div className="text-xs font-semibold truncate">{item.title}</div>
                                  <div className="text-xs text-[var(--text-secondary)] truncate mt-0.5">
                                    {item.mediaType === 'series' && item.seasonNumber && item.episodeNumber
                                      ? `S${item.seasonNumber} · Ep. ${item.episodeNumber}`
                                      : item.mediaType === 'series'
                                      ? 'Serial'
                                      : 'Film'}
                                    {item.group ? ` · ${item.group}` : ''}
                                  </div>
                                </div>
                              </button>

                              <button
                                type="button"
                                title="Elimină din Watchlist"
                                aria-label={`Elimină ${item.title} din Watchlist`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  removeFromWatchlist(item.mediaType, item.itemId);
                                }}
                                className="absolute top-1 right-1 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-white/90 hover:text-white opacity-95 md:opacity-0 md:group-hover:opacity-100 transition-opacity"
                              >
                                <span className="w-7 h-7 rounded-lg bg-black/75 hover:bg-red-600 flex items-center justify-center">
                                  <X className="w-4 h-4" />
                                </span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  );
                }

                if (row.id === 'recentChannels') {
                  const items = filteredLiveChannels.slice(0, Math.max(row.itemsCount || 12, 12));
                  if (channels.length === 0) return null;
                  return (
                    <section key={row.id} className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-lg font-semibold">
                          {effectiveCategory === 'Toate'
                            ? row.title === 'Canale recente'
                              ? 'Populare acum'
                              : row.title
                            : `Live · ${effectiveCategory}`}
                        </h2>
                        <Link
                          to="/live"
                          className="min-h-[44px] inline-flex items-center text-xs font-medium text-[#6ea1ff] hover:underline"
                        >
                          Vezi tot
                        </Link>
                      </div>

                      {items.length === 0 ? (
                        <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-xl p-6 text-center space-y-2">
                          <p className="text-sm font-medium">
                            Nu există canale în categoria „{effectiveCategory}”.
                          </p>
                          <button
                            type="button"
                            onClick={() => setSelectedCategory('Toate')}
                            className="min-h-[44px] px-4 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold"
                          >
                            Arată toate canalele
                          </button>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
                          {items.map((ch) => {
                            const { current } = getCurrentAndNextPrograms(ch);
                            return (
                              <HomeChannelCard
                                key={ch.id}
                                channel={ch}
                                currentProgram={current}
                                onOpen={() => navigate(`/live?ch=${encodeURIComponent(ch.id)}`)}
                              />
                            );
                          })}
                        </div>
                      )}
                    </section>
                  );
                }

                if (row.id === 'recentAdded') {
                  const items = recentVod.slice(0, row.itemsCount || 16);
                  if (items.length === 0) return null;
                  return (
                    <section key={row.id} className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-lg font-semibold">{row.title}</h2>
                        <Link
                          to="/movies"
                          className="min-h-[44px] inline-flex items-center text-xs font-medium text-[#6ea1ff] hover:underline"
                        >
                          Vezi tot
                        </Link>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 gap-3">
                        {items.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() =>
                              navigate(
                                item.type === 'movie'
                                  ? `/movies/${encodeURIComponent(item.id)}`
                                  : `/series/${encodeURIComponent(item.id)}`
                              )
                            }
                            className="text-left group bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-xl overflow-hidden hover:border-[var(--accent)] transform-gpu will-change-transform transition-all duration-200 ease-out hover:scale-[1.02] motion-reduce:hover:scale-100 motion-reduce:transition-none"
                          >
                            <div className="aspect-[2/3] bg-[var(--bg-card)] flex items-center justify-center overflow-hidden">
                              {item.poster ? (
                                <img
                                  src={item.poster}
                                  alt={item.title}
                                  referrerPolicy="strict-origin-when-cross-origin"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <Film className="w-7 h-7 text-[var(--text-secondary)]" />
                              )}
                            </div>
                            <div className="p-2.5">
                              <div className="text-xs font-semibold truncate">{item.title}</div>
                              <div className="text-xs text-[var(--text-secondary)] truncate">{item.meta}</div>
                            </div>
                          </button>
                        ))}
                      </div>
                    </section>
                  );
                }

                return null;
              })}
          </>
        )}
      </main>

      <AddSourceModal open={addOpen} onClose={() => setAddOpen(false)} />
    </div>
  );
};
