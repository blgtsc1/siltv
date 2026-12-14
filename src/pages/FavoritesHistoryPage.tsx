import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Bookmark,
  CheckCircle2,
  Clapperboard,
  Film,
  GripVertical,
  History,
  Play,
  Star,
  Trash2,
} from 'lucide-react';
import { Header } from '@/components/Header';
import { useMedia } from '@/contexts/MediaContext';
import { preserveScrollPosition } from '@/lib/scrollPreserve';
import { parseChannelDisplay } from '@/lib/channelDisplay';
import { isCartoonCategory } from '@/lib/vodCatalog';
import type { MediaType, WatchlistStatus } from '@/types/siltv';

type PageTab = 'watchlist' | 'live' | 'movie' | 'cartoons' | 'history';

export const FavoritesHistoryPage: React.FC = () => {
  const {
    favorites,
    watchlist,
    watchProgress,
    series,
    toggleFavorite,
    reorderFavorites,
    removeFromWatchlist,
    updateWatchlistProgress,
    removeWatchProgress,
    clearWatchHistory,
  } = useMedia();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab = (searchParams.get('tab') as PageTab) || 'watchlist';
  const [tab, setTab] = useState<PageTab>(
    ['watchlist', 'live', 'movie', 'cartoons', 'history'].includes(initialTab) ? initialTab : 'watchlist'
  );
  const [statusFilter, setStatusFilter] = useState<'all' | WatchlistStatus>('all');
  const [draggedId, setDraggedId] = useState<string | null>(null);

  useEffect(() => {
    const param = searchParams.get('tab') as PageTab | null;
    if (param && ['watchlist', 'live', 'movie', 'cartoons', 'history'].includes(param)) {
      setTab(param);
    }
  }, [searchParams]);

  const handleSelectTab = (next: PageTab) => {
    setTab(next);
    setSearchParams({ tab: next }, { replace: true });
  };

  const favList = favorites.filter((f) => {
    if (tab === 'live') return f.mediaType === 'live';
    if (tab === 'movie') return f.mediaType === 'movie' && !isCartoonCategory(f.group);
    if (tab === 'cartoons') return f.mediaType === 'movie' && isCartoonCategory(f.group);
    return false;
  });

  const filteredWatchlist = useMemo(() => {
    const validWatchlist = watchlist.filter((w) => w.mediaType === 'movie');
    if (statusFilter === 'all') return validWatchlist;
    return validWatchlist.filter((w) => w.status === statusFilter);
  }, [watchlist, statusFilter]);

  const handleDrop = async (targetId: string) => {
    if (!draggedId || draggedId === targetId || tab === 'history' || tab === 'watchlist') return;
    const ids = favList.map((f) => f.id);
    const fromIdx = ids.indexOf(draggedId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const reordered = [...ids];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);
    setDraggedId(null);
    const mediaType: MediaType = tab === 'cartoons' ? 'movie' : tab;
    await reorderFavorites(mediaType, reordered);
  };

  const resolveSeriesHref = (rawItemId: string, seriesId?: string, season?: number, ep?: number) => {
    let targetId = seriesId;
    if (!targetId) {
      const direct = series.find((s) => s.id === rawItemId);
      const prefix = direct || series.find((s) => rawItemId.startsWith(`${s.id}_`));
      targetId = prefix?.id || rawItemId;
    }
    const qs = new URLSearchParams();
    if (season) qs.set('season', String(season));
    if (ep) qs.set('ep', String(ep));
    return `/series/${encodeURIComponent(targetId)}${qs.toString() ? `?${qs.toString()}` : ''}`;
  };

  const favEmptyMeta =
    tab === 'movie'
      ? {
          title: 'Nu ai filme online favorite încă',
          description: 'Adaugă filmele preferate din catalog pentru a le accesa imediat de aici.',
        }
      : tab === 'cartoons'
      ? {
          title: 'Nu ai desene favorite încă',
          description: 'Adaugă desenele preferate pentru a le accesa imediat de aici.',
        }
      : {
          title: 'Nu ai canale favorite încă',
          description: 'Apasă pe butonul de favorite în Live TV pentru a-ți păstra posturile preferate aici.',
        };

  return (
    <div className="min-h-screen bg-[#0b0f19] text-[#eef2f9] flex flex-col">
      <Header />

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 pt-5 pb-24 md:py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-2xl font-semibold">Favorite și Istoric</h1>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#121a2b] border border-[#1c2538] overflow-x-auto no-scrollbar max-w-full">
            {[
              { id: 'watchlist', label: `Watchlist (${watchlist.filter((w) => w.mediaType === 'movie').length})` },
              { id: 'live', label: 'Canale' },
              { id: 'movie', label: 'Filme Online' },
              { id: 'cartoons', label: 'Desene' },
              { id: 'history', label: 'Istoric' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => handleSelectTab(t.id as PageTab)}
                className={`min-h-[44px] px-3.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  tab === t.id
                    ? 'bg-[#3b82f6] text-white'
                    : 'text-[#9aa7bd] hover:text-[#eef2f9]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {tab === 'watchlist' ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
              {[
                { id: 'all', label: `Toate (${watchlist.length})` },
                {
                  id: 'watching',
                  label: `În curs (${watchlist.filter((w) => w.status === 'watching').length})`,
                },
                {
                  id: 'plan_to_watch',
                  label: `De văzut (${watchlist.filter((w) => w.status === 'plan_to_watch').length})`,
                },
                {
                  id: 'completed',
                  label: `Finalizate (${watchlist.filter((w) => w.status === 'completed').length})`,
                },
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStatusFilter(st.id as 'all' | WatchlistStatus)}
                  className={`min-h-[44px] px-3.5 rounded-xl text-xs font-medium border whitespace-nowrap transition-colors ${
                    statusFilter === st.id
                      ? 'bg-[#3b82f6] border-[#3b82f6] text-white'
                      : 'bg-[#121a2b] border-[#1c2538] text-[#9aa7bd] hover:text-[#eef2f9]'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            {filteredWatchlist.length === 0 ? (
              <div className="bg-[#121a2b] border border-[#1c2538] rounded-2xl p-8 sm:p-10 text-center space-y-3">
                <Bookmark className="w-8 h-8 text-[#9aa7bd] mx-auto" />
                <div className="space-y-1">
                  <h2 className="text-base font-semibold text-[#eef2f9]">
                    Lista de vizionare este goală
                  </h2>
                  <p className="text-sm text-[#9aa7bd] max-w-md mx-auto">
                    Salvează filme sau desene cu butonul Watchlist pentru a le urmări progresul.
                  </p>
                </div>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => navigate('/live')}
                    className="min-h-[44px] inline-flex items-center justify-center px-5 rounded-xl bg-[#3b82f6] hover:bg-[#2563eb] text-white text-sm font-medium transition-colors"
                  >
                    Răsfoiește canalele
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredWatchlist.map((w) => {
                  const pct =
                    w.duration > 0
                      ? Math.min(100, Math.round((w.position / w.duration) * 100))
                      : w.status === 'completed'
                      ? 100
                      : 0;
                  const openItem = () => {
                    if (w.mediaType === 'movie') {
                      navigate(`/movies/${encodeURIComponent(w.itemId)}?autoplay=1`);
                    } else {
                      navigate(resolveSeriesHref(w.itemId, w.itemId, w.seasonNumber, w.episodeNumber));
                    }
                  };
                  return (
                    <div
                      key={w.id}
                      className="bg-[#121a2b] border border-[#1c2538] rounded-xl p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={openItem}
                        className="flex items-center gap-3 text-left min-w-0 flex-1"
                      >
                        <div className="w-12 h-16 rounded-lg bg-[#162033] overflow-hidden flex items-center justify-center shrink-0">
                          {w.poster ? (
                            <img
                              src={w.poster}
                              alt={w.title}
                              referrerPolicy="strict-origin-when-cross-origin"
                              className="w-full h-full object-cover"
                            />
                          ) : w.mediaType === 'series' ? (
                            <Clapperboard className="w-5 h-5 text-[#9aa7bd]" />
                          ) : (
                            <Film className="w-5 h-5 text-[#9aa7bd]" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium truncate">{w.title}</span>
                            {w.status === 'completed' && (
                              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                            )}
                          </div>
                          <div className="text-xs text-[#9aa7bd] truncate tabular-nums">
                            {w.mediaType === 'series' ? 'Serial' : 'Film'}
                            {w.group ? ` · ${w.group}` : ''}
                            {w.seasonNumber && w.episodeNumber
                              ? ` · S${w.seasonNumber} Ep.${w.episodeNumber}`
                              : ''}
                            {pct > 0 ? ` · ${pct}%` : ''}
                          </div>
                          {pct > 0 && (
                            <div className="h-1.5 w-full max-w-[220px] rounded-full bg-white/10 overflow-hidden">
                              <div
                                className={`h-full ${
                                  w.status === 'completed' ? 'bg-emerald-400' : 'bg-[#3b82f6]'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          )}
                        </div>
                      </button>

                      <div className="flex items-center justify-end gap-2 shrink-0">
                        <select
                          aria-label={`Status pentru ${w.title}`}
                          value={w.status}
                          onChange={(e) =>
                            updateWatchlistProgress(w.mediaType, w.itemId, {
                              status: e.target.value as WatchlistStatus,
                            })
                          }
                          className="min-h-[44px] px-2.5 rounded-xl bg-[#0b0f19] border border-[#1c2538] text-xs text-[#eef2f9]"
                        >
                          <option value="plan_to_watch">De văzut</option>
                          <option value="watching">În curs</option>
                          <option value="completed">Finalizat</option>
                        </select>
                        <button
                          type="button"
                          onClick={openItem}
                          className="min-h-[44px] px-3.5 rounded-xl bg-[#3b82f6] hover:bg-[#2563eb] text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>{w.position > 0 && w.status !== 'completed' ? 'Continuă' : 'Deschide'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const restoreScroll = preserveScrollPosition();
                            try {
                              await removeFromWatchlist(w.mediaType, w.itemId);
                            } finally {
                              restoreScroll();
                            }
                          }}
                          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#9aa7bd] hover:text-red-400 hover:bg-white/5 transition-colors"
                          aria-label="Elimină din Watchlist"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : tab === 'history' ? (
          <div className="space-y-4">
            {watchProgress.length > 0 && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={clearWatchHistory}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-red-500/10 border border-red-500/30 hover:bg-red-500/20 text-xs font-medium text-red-400 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                  Șterge tot istoricul
                </button>
              </div>
            )}

            {watchProgress.length === 0 ? (
              <div className="bg-[#121a2b] border border-[#1c2538] rounded-2xl p-8 sm:p-10 text-center space-y-3">
                <History className="w-8 h-8 text-[#9aa7bd] mx-auto" />
                <div className="space-y-1">
                  <h2 className="text-base font-semibold text-[#eef2f9]">
                    Istoricul este gol
                  </h2>
                  <p className="text-sm text-[#9aa7bd] max-w-md mx-auto">
                    Canalele și filmele urmărite recent vor apărea automat aici pentru reluare rapidă.
                  </p>
                </div>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => navigate('/live')}
                    className="min-h-[44px] inline-flex items-center justify-center px-5 rounded-xl bg-[#3b82f6] hover:bg-[#2563eb] text-white text-sm font-medium transition-colors"
                  >
                    Răsfoiește canalele
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {watchProgress.map((w) => {
                  const displayTitle =
                    w.mediaType === 'live' ? parseChannelDisplay(w.title).cleanName : w.title;
                  return (
                    <div
                      key={w.id}
                      className="bg-[#121a2b] border border-[#1c2538] rounded-xl p-3 sm:p-3.5 flex items-center justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (w.mediaType === 'live') navigate(`/live?ch=${encodeURIComponent(w.itemId)}`);
                          else if (w.mediaType === 'movie') navigate(`/movies/${encodeURIComponent(w.itemId)}?autoplay=1`);
                          else navigate(resolveSeriesHref(w.itemId, w.seriesId, w.seasonNumber, w.episodeNumber));
                        }}
                        className="flex-1 min-h-[44px] flex flex-col justify-center text-left min-w-0"
                      >
                        <div className="text-sm font-medium truncate">
                          {displayTitle}
                          {w.subtitle ? ` — ${w.subtitle}` : ''}
                        </div>
                        <div className="text-xs text-[#9aa7bd] tabular-nums">
                          {w.mediaType === 'live' ? 'LIVE TV' : w.mediaType === 'movie' ? 'FILM' : 'SERIAL'} ·{' '}
                          {new Date(w.updatedAt).toLocaleString('ro-RO')}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const restoreScroll = preserveScrollPosition();
                          try {
                            await removeWatchProgress(w.id);
                          } finally {
                            restoreScroll();
                          }
                        }}
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#9aa7bd] hover:text-red-400 hover:bg-white/5 transition-colors shrink-0"
                        aria-label="Șterge din istoric"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : favList.length === 0 ? (
          <div className="bg-[#121a2b] border border-[#1c2538] rounded-2xl p-8 sm:p-10 text-center space-y-3">
            <Star className="w-8 h-8 text-[#9aa7bd] mx-auto" />
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-[#eef2f9]">{favEmptyMeta.title}</h2>
              <p className="text-sm text-[#9aa7bd] max-w-md mx-auto">
                {favEmptyMeta.description}
              </p>
            </div>
            <div className="pt-1">
              <button
                type="button"
                onClick={() => navigate('/live')}
                className="min-h-[44px] inline-flex items-center justify-center px-5 rounded-xl bg-[#3b82f6] hover:bg-[#2563eb] text-white text-sm font-medium transition-colors"
              >
                Răsfoiește canalele
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-[#9aa7bd]">
              Trage elementele de mâner pentru a le reordona.
            </p>
            {favList.map((f) => {
              const displayTitle =
                f.mediaType === 'live' ? parseChannelDisplay(f.title).cleanName : f.title;
              return (
                <div
                  key={f.id}
                  draggable
                  onDragStart={() => setDraggedId(f.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => handleDrop(f.id)}
                  className="bg-[#121a2b] border border-[#1c2538] rounded-xl p-3 sm:p-3.5 flex items-center justify-between gap-3 cursor-grab"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <GripVertical className="w-4 h-4 text-[#9aa7bd] shrink-0" />
                    {f.mediaType === 'live' && (
                      <div className="w-9 h-9 rounded-lg bg-[#e8edf5] p-1 flex items-center justify-center shrink-0 overflow-hidden">
                        {f.logo ? (
                          <img
                            src={f.logo}
                            alt=""
                            referrerPolicy="strict-origin-when-cross-origin"
                            className="max-w-full max-h-full object-contain"
                          />
                        ) : (
                          <span className="text-xs font-bold text-[#121a2b]">
                            {displayTitle.slice(0, 2).toUpperCase()}
                          </span>
                        )}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (f.mediaType === 'live') navigate(`/live?ch=${encodeURIComponent(f.itemId)}`);
                        else if (f.mediaType === 'movie') navigate(`/movies/${encodeURIComponent(f.itemId)}`);
                        else navigate(`/series/${encodeURIComponent(f.itemId)}`);
                      }}
                      className="min-h-[44px] flex flex-col justify-center text-left min-w-0 flex-1"
                    >
                      <div className="text-sm font-medium truncate">{displayTitle}</div>
                      {f.group && <div className="text-xs text-[#9aa7bd] truncate">{f.group}</div>}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={async () => {
                      const restoreScroll = preserveScrollPosition();
                      try {
                        await toggleFavorite({
                          mediaType: f.mediaType,
                          itemId: f.itemId,
                          title: f.title,
                          logo: f.logo,
                          group: f.group,
                          url: f.url,
                        });
                      } finally {
                        restoreScroll();
                      }
                    }}
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#9aa7bd] hover:text-red-400 hover:bg-white/5 transition-colors shrink-0"
                    aria-label="Elimină din favorite"
                  >
                    <Trash2 className="w-4 h-4" />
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
