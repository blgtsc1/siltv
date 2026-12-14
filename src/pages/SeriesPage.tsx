import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  Clapperboard,
  Play,
  Search,
  Star,
} from 'lucide-react';
import { Header } from '@/components/Header';
import { VideoPlayer } from '@/components/VideoPlayer';
import { MediaReviewsSection } from '@/components/MediaReviewsSection';
import { useMedia } from '@/contexts/MediaContext';
import { useRatings } from '@/contexts/RatingsContext';
import { useAuth } from '@/contexts/AuthContext';
import { xtreamGetSeriesInfo } from '@/lib/xtream';
import { isCartoonCategory } from '@/lib/vodCatalog';
import type { EpisodeItem, SeriesItem, WatchlistStatus } from '@/types/siltv';

export const SeriesPage: React.FC = () => {
  const { seriesId } = useParams<{ seriesId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const {
    sources,
    series,
    watchProgress,
    isFavorite,
    toggleFavorite,
    isInWatchlist,
    getWatchlistItem,
    toggleWatchlist,
    updateWatchlistProgress,
    saveWatchProgress,
  } = useMedia();
  const { getRatingSummary } = useRatings();
  const { getIdToken } = useAuth();

  const [selectedCat, setSelectedCat] = useState('Toate');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'rating' | 'az' | 'year'>('recent');
  const [loadedDetails, setLoadedDetails] = useState<{
    info: Partial<SeriesItem>;
    seasons: Record<number, EpisodeItem[]>;
  } | null>(null);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [playingEpisode, setPlayingEpisode] = useState<EpisodeItem | null>(null);
  const autoResumedKeyRef = useRef<string>('');

  const selectedSeries = seriesId
    ? series.find((s) => s.id === decodeURIComponent(seriesId)) || null
    : null;
  const selectedSeriesId = selectedSeries?.id || '';
  const selectedSeriesRef = useRef(selectedSeries);
  selectedSeriesRef.current = selectedSeries;
  const sourcesRef = useRef(sources);
  sourcesRef.current = sources;

  const requestedSeasonParam = Number(searchParams.get('season') || 0);
  const requestedEpParam = Number(searchParams.get('ep') || 0);

  useEffect(() => {
    const curSeries = selectedSeriesRef.current;
    setPlayingEpisode(null);
    setLoadedDetails(null);
    autoResumedKeyRef.current = '';
    if (!curSeries) return;

    if (curSeries.seasons && Object.keys(curSeries.seasons).length > 0) {
      const seasonNums = Object.keys(curSeries.seasons)
        .map(Number)
        .sort((a, b) => a - b);
      const targetSeason =
        requestedSeasonParam > 0 && seasonNums.includes(requestedSeasonParam)
          ? requestedSeasonParam
          : seasonNums[0];
      setSelectedSeason(targetSeason);
      return;
    }

    if (curSeries.seriesId) {
      const src = sourcesRef.current.find((s) => s.id === curSeries.sourceId);
      if (src?.type === 'xtream' && src.xtreamServer && src.xtreamUser && src.xtreamPass) {
        (async () => {
          try {
            const token = await getIdToken();
            const res = await xtreamGetSeriesInfo(
              { server: src.xtreamServer!, username: src.xtreamUser!, password: src.xtreamPass! },
              curSeries.seriesId!,
              token
            );
            setLoadedDetails(res);
            const keys = Object.keys(res.seasons).map(Number).sort((a, b) => a - b);
            if (keys.length > 0) {
              setSelectedSeason(
                requestedSeasonParam > 0 && keys.includes(requestedSeasonParam)
                  ? requestedSeasonParam
                  : keys[0]
              );
            }
          } catch {
            // ignore
          }
        })();
      }
    }
  }, [selectedSeriesId, getIdToken, requestedSeasonParam]);

  // Auto-open requested episode when coming from Continue Watching / Watchlist (?season=X&ep=Y)
  useEffect(() => {
    if (!selectedSeries || requestedSeasonParam <= 0 || requestedEpParam <= 0) return;
    const resumeKey = `${selectedSeries.id}:${requestedSeasonParam}:${requestedEpParam}`;
    if (autoResumedKeyRef.current === resumeKey) return;

    const seasonsMap = loadedDetails?.seasons || selectedSeries.seasons || {};
    const seasonEps = seasonsMap[requestedSeasonParam];
    if (!seasonEps || seasonEps.length === 0) return;

    const ep = seasonEps.find((e) => e.episodeNumber === requestedEpParam);
    if (ep) {
      autoResumedKeyRef.current = resumeKey;
      setSelectedSeason(requestedSeasonParam);
      setPlayingEpisode(ep);
    }
  }, [selectedSeries, loadedDetails, requestedSeasonParam, requestedEpParam]);

  const onlineSeries = useMemo(
    () => series.filter((s) => !isCartoonCategory(s.group)),
    [series]
  );

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of onlineSeries) {
      counts.set(s.group, (counts.get(s.group) || 0) + 1);
    }
    const sorted = Array.from(counts.keys()).sort((a, b) => a.localeCompare(b, 'ro'));
    return {
      list: ['Toate', ...sorted],
      counts,
    };
  }, [onlineSeries]);

  const filteredSeries = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = onlineSeries.filter((s) => {
      if (selectedCat !== 'Toate' && s.group !== selectedCat) return false;
      if (q && !s.title.toLowerCase().includes(q)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'az') return a.title.localeCompare(b.title, 'ro');
      if (sortBy === 'rating') {
        const scoreA = getRatingSummary('series', a.id)?.average
          ? (getRatingSummary('series', a.id)!.average * 2)
          : Number(a.rating || 0);
        const scoreB = getRatingSummary('series', b.id)?.average
          ? (getRatingSummary('series', b.id)!.average * 2)
          : Number(b.rating || 0);
        return scoreB - scoreA;
      }
      if (sortBy === 'year') return Number(b.year || 0) - Number(a.year || 0);
      return (b.addedAt || 0) - (a.addedAt || 0);
    });
  }, [onlineSeries, selectedCat, search, sortBy, getRatingSummary]);

  if (selectedSeries) {
    const meta = { ...selectedSeries, ...(loadedDetails?.info || {}) };
    const seasons = loadedDetails?.seasons || selectedSeries.seasons || {};
    const seasonNumbers = Object.keys(seasons)
      .map(Number)
      .sort((a, b) => a - b);
    const episodes = seasons[selectedSeason] || [];
    const wlItem = getWatchlistItem('series', selectedSeries.id);
    const inWatchlist = Boolean(wlItem);

    const activeEpProgress = playingEpisode
      ? watchProgress.find(
          (w) =>
            w.itemId === `${selectedSeries.id}_${playingEpisode.id}` ||
            (w.seriesId === selectedSeries.id && w.episodeId === playingEpisode.id)
        )
      : null;

    const playNextEpisode = () => {
      if (!playingEpisode) return;
      const idx = episodes.findIndex((e) => e.id === playingEpisode.id);
      if (idx >= 0 && idx + 1 < episodes.length) {
        setPlayingEpisode(episodes[idx + 1]);
      } else {
        const nextSeasonIdx = seasonNumbers.indexOf(selectedSeason) + 1;
        if (nextSeasonIdx < seasonNumbers.length) {
          const nextS = seasonNumbers[nextSeasonIdx];
          setSelectedSeason(nextS);
          const nextEps = seasons[nextS] || [];
          if (nextEps.length > 0) setPlayingEpisode(nextEps[0]);
        }
      }
    };

    return (
      <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col">
        <Header />
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-5 pb-24 lg:py-8 space-y-6">
          <button
            type="button"
            onClick={() => navigate(isCartoonCategory(selectedSeries.group) ? '/desene' : '/series')}
            className="inline-flex items-center gap-1.5 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] py-1"
          >
            <ArrowLeft className="w-4 h-4" />
            {isCartoonCategory(selectedSeries.group) ? 'Înapoi la Desene' : 'Înapoi la Seriale'}
          </button>

          {playingEpisode && (
            <VideoPlayer
              key={`${selectedSeries.id}_${playingEpisode.id}`}
              src={playingEpisode.url}
              title={`${meta.title} — S${playingEpisode.seasonNumber}E${playingEpisode.episodeNumber}: ${playingEpisode.title}`}
              channelId={`${selectedSeries.id}_${playingEpisode.id}`}
              group={meta.group}
              mediaType="series"
              poster={playingEpisode.poster || meta.poster}
              subtitleLookupUrl={playingEpisode.url}
              initialPosition={activeEpProgress?.completed ? 0 : activeEpProgress?.position || 0}
              onEnded={playNextEpisode}
              onProgress={(pos, dur) => {
                saveWatchProgress({
                  mediaType: 'series',
                  itemId: `${selectedSeries.id}_${playingEpisode.id}`,
                  seriesId: selectedSeries.id,
                  episodeId: playingEpisode.id,
                  title: meta.title,
                  subtitle: `S${playingEpisode.seasonNumber} · Ep ${playingEpisode.episodeNumber}`,
                  poster: playingEpisode.poster || meta.poster,
                  url: playingEpisode.url,
                  position: pos,
                  duration: dur,
                  completed: dur > 0 && pos / dur > 0.92,
                  seasonNumber: playingEpisode.seasonNumber,
                  episodeNumber: playingEpisode.episodeNumber,
                });
              }}
            />
          )}

          <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-4 sm:p-6 flex flex-col md:flex-row gap-5 sm:gap-6">
            <div className="w-36 sm:w-40 mx-auto md:mx-0 shrink-0 aspect-[2/3] rounded-xl bg-[var(--bg-card)] overflow-hidden flex items-center justify-center">
              {meta.poster ? (
                <img src={meta.poster} alt={meta.title} referrerPolicy="strict-origin-when-cross-origin" className="w-full h-full object-cover" />
              ) : (
                <Clapperboard className="w-10 h-10 text-[var(--text-secondary)]" />
              )}
            </div>
            <div className="flex-1 space-y-3">
              <h1 className="text-2xl font-semibold">{meta.title}</h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                <span>{meta.group}</span>
                {(() => {
                  const communitySummary = getRatingSummary('series', selectedSeries.id);
                  return communitySummary ? (
                    <>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1 text-amber-300 font-semibold tabular-nums">
                        <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                        {communitySummary.average.toFixed(1)}/5 ({communitySummary.count}{' '}
                        {communitySummary.count === 1 ? 'recenzie' : 'recenzii'})
                      </span>
                    </>
                  ) : null;
                })()}
                {meta.year && (
                  <>
                    <span>·</span>
                    <span className="tabular-nums">{meta.year}</span>
                  </>
                )}
                {meta.rating && (
                  <>
                    <span>·</span>
                    <span className="tabular-nums">Rating {meta.rating}</span>
                  </>
                )}
              </div>
              {meta.plot && <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{meta.plot}</p>}
              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() =>
                    toggleWatchlist({
                      mediaType: 'series',
                      itemId: selectedSeries.id,
                      title: selectedSeries.title,
                      poster: selectedSeries.poster,
                      group: selectedSeries.group,
                      year: selectedSeries.year,
                    })
                  }
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-xs font-medium ${
                    inWatchlist
                      ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                      : 'bg-[var(--bg-card)] border-[var(--border-subtle)] hover:border-[var(--accent)]'
                  }`}
                >
                  {inWatchlist ? <BookmarkCheck className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
                  {inWatchlist ? 'În Watchlist' : '+ Adaugă în Watchlist'}
                </button>

                {wlItem && (
                  <select
                    aria-label="Status Watchlist"
                    value={wlItem.status}
                    onChange={(e) =>
                      updateWatchlistProgress('series', selectedSeries.id, {
                        status: e.target.value as WatchlistStatus,
                      })
                    }
                    className="h-8 px-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs font-medium"
                  >
                    <option value="plan_to_watch">De văzut</option>
                    <option value="watching">În curs</option>
                    <option value="completed">Finalizat</option>
                  </select>
                )}

                <button
                  type="button"
                  onClick={() =>
                    toggleFavorite({
                      mediaType: 'series',
                      itemId: selectedSeries.id,
                      title: selectedSeries.title,
                      logo: selectedSeries.poster,
                      group: selectedSeries.group,
                      url: '',
                    })
                  }
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-xs font-medium ${
                    isFavorite('series', selectedSeries.id)
                      ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                      : 'bg-[var(--bg-card)] border-[var(--border-subtle)]'
                  }`}
                >
                  <Star className="w-3.5 h-3.5" />
                  {isFavorite('series', selectedSeries.id) ? 'Favorit' : 'Adaugă la favorite'}
                </button>
              </div>
            </div>
          </div>

          {/* Season Selector & Episodes */}
          <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {seasonNumbers.map((sn) => (
                <button
                  key={sn}
                  type="button"
                  onClick={() => setSelectedSeason(sn)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-medium ${
                    selectedSeason === sn
                      ? 'bg-[var(--accent)] text-white'
                      : 'bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  Sezonul {sn}
                </button>
              ))}
            </div>

            {episodes.length === 0 ? (
              <p className="text-sm text-[var(--text-secondary)]">Nu există episoade disponibile.</p>
            ) : (
              <div className="space-y-2">
                {episodes.map((ep) => {
                  const wp = watchProgress.find(
                    (w) =>
                      w.itemId === `${selectedSeries.id}_${ep.id}` ||
                      (w.seriesId === selectedSeries.id && w.episodeId === ep.id)
                  );
                  const pct =
                    wp && wp.duration > 0
                      ? Math.min(100, Math.round((wp.position / wp.duration) * 100))
                      : 0;
                  const active = playingEpisode?.id === ep.id;
                  return (
                    <button
                      key={ep.id}
                      type="button"
                      onClick={() => setPlayingEpisode(ep)}
                      className={`w-full p-3.5 rounded-xl border flex items-center justify-between gap-4 text-left transition-colors ${
                        active
                          ? 'bg-[var(--accent)]/15 border-[var(--accent)]'
                          : 'bg-[var(--bg-card)] border-[var(--border-subtle)] hover:border-[var(--accent)]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <span className="w-8 h-8 rounded-lg bg-[var(--bg-panel)] flex items-center justify-center text-xs font-mono tabular-nums shrink-0">
                          {ep.episodeNumber}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium truncate">{ep.title}</div>
                          <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] tabular-nums">
                            {ep.duration && <span>{ep.duration}</span>}
                            {pct > 0 && !wp?.completed && (
                              <span className="text-[var(--accent)]">{pct}% vizionat</span>
                            )}
                          </div>
                          {pct > 0 && !wp?.completed && (
                            <div className="mt-1.5 h-1 w-full max-w-[180px] rounded-full bg-white/10 overflow-hidden">
                              <div className="h-full bg-[var(--accent)]" style={{ width: `${pct}%` }} />
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {wp?.completed && <CheckCircle2 className="w-4 h-4 text-[#34D399]" />}
                        <Play className="w-4 h-4 text-[var(--accent)]" />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <MediaReviewsSection
            mediaType="series"
            itemId={selectedSeries.id}
            itemTitle={meta.title}
          />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col">
      <Header />
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-5 pb-24 lg:py-8 space-y-5 sm:space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
          <h1 className="text-xl sm:text-2xl font-semibold">
            {selectedCat === 'Toate' ? 'Seriale' : selectedCat} ({filteredSeries.length})
          </h1>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto">
            <div className="relative flex-1 sm:flex-initial min-w-[180px]">
              <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-2.5" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Caută serial..."
                className="w-full sm:w-56 h-10 sm:h-9 pl-9 pr-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-sm"
              />
            </div>
            <select
              value={selectedCat}
              onChange={(e) => setSelectedCat(e.target.value)}
              className="h-10 sm:h-9 px-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-sm flex-1 sm:flex-initial"
            >
              {categories.list.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'recent' | 'rating' | 'az' | 'year')}
              className="h-10 sm:h-9 px-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-sm"
            >
              <option value="recent">Recente</option>
              <option value="rating">Rating</option>
              <option value="az">A-Z</option>
              <option value="year">An</option>
            </select>
          </div>
        </div>

        {categories.list.length > 2 && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar sm:flex-wrap pb-1">
            {categories.list.map((cat) => {
              const count = cat === 'Toate' ? onlineSeries.length : categories.counts.get(cat) || 0;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCat(cat)}
                  className={`px-3.5 py-2 sm:py-1.5 rounded-xl text-xs font-medium border whitespace-nowrap shrink-0 transition-colors ${
                    selectedCat === cat
                      ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                      : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {cat} <span className="opacity-75 tabular-nums">({count})</span>
                </button>
              );
            })}
          </div>
        )}

        {filteredSeries.length === 0 ? (
          <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-10 text-center space-y-3">
            <Clapperboard className="w-10 h-10 text-[var(--text-secondary)] mx-auto" />
            <p className="text-sm text-[var(--text-secondary)]">Nu există seriale în această secțiune.</p>
            <Link to="/sources" className="inline-flex px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-sm">
              Adaugă o sursă
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7 gap-4">
            {filteredSeries.slice(0, 200).map((s) => {
              const saved = isInWatchlist('series', s.id);
              const ratingSummary = getRatingSummary('series', s.id);
              return (
                <div
                  key={s.id}
                  className="group relative bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-xl overflow-hidden hover:border-[var(--accent)] transition-colors flex flex-col"
                >
                  <Link to={`/series/${encodeURIComponent(s.id)}`} className="flex-1 flex flex-col">
                    <div className="aspect-[2/3] bg-[var(--bg-card)] flex items-center justify-center overflow-hidden relative">
                      {s.poster ? (
                        <img
                          src={s.poster}
                          alt={s.title}
                          referrerPolicy="strict-origin-when-cross-origin"
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                        />
                      ) : (
                        <Clapperboard className="w-8 h-8 text-[var(--text-secondary)]" />
                      )}
                      {ratingSummary ? (
                        <span
                          title={`Medie comunitate: ${ratingSummary.average.toFixed(1)} din 5 (${ratingSummary.count} recenzii)`}
                          className="absolute top-2 left-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/75 backdrop-blur-sm border border-amber-400/30 text-[11px] font-semibold text-amber-300 tabular-nums"
                        >
                          <Star className="w-3 h-3 fill-amber-400 text-amber-400 shrink-0" />
                          {ratingSummary.average.toFixed(1)}
                          <span className="text-[10px] font-normal text-white/75">
                            ({ratingSummary.count})
                          </span>
                        </span>
                      ) : s.rating ? (
                        <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/70 backdrop-blur-sm text-[11px] font-medium text-white/90 tabular-nums">
                          <Star className="w-3 h-3 text-amber-400 shrink-0" />
                          {s.rating}
                        </span>
                      ) : null}
                      {s.year && (
                        <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-black/70 text-[10px] font-medium text-white tabular-nums">
                          {s.year}
                        </span>
                      )}
                    </div>
                    <div className="p-2.5">
                      <div className="text-xs font-medium truncate">{s.title}</div>
                      <div className="flex items-center justify-between gap-1.5 text-[11px] text-[var(--text-secondary)] mt-0.5">
                        <span className="truncate">{s.group}</span>
                        {ratingSummary && (
                          <span className="inline-flex items-center gap-0.5 text-amber-300 font-medium tabular-nums shrink-0">
                            <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                            {ratingSummary.average.toFixed(1)}
                          </span>
                        )}
                      </div>
                    </div>
                  </Link>

                  <button
                    type="button"
                    title={saved ? 'Elimină din Watchlist' : 'Adaugă în Watchlist'}
                    aria-label={saved ? `Elimină ${s.title} din Watchlist` : `Adaugă ${s.title} în Watchlist`}
                    onClick={() =>
                      toggleWatchlist({
                        mediaType: 'series',
                        itemId: s.id,
                        title: s.title,
                        poster: s.poster,
                        group: s.group,
                        year: s.year,
                      })
                    }
                    className={`absolute top-2 right-2 w-8 h-8 rounded-lg flex items-center justify-center border transition-colors ${
                      saved
                        ? 'bg-[var(--accent)] border-[var(--accent)] text-white shadow-md'
                        : 'bg-black/65 border-white/15 text-white/85 hover:bg-[var(--accent)] hover:border-[var(--accent)]'
                    }`}
                  >
                    {saved ? <BookmarkCheck className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
};
