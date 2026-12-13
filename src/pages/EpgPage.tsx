import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Calendar,
  Clock,
  History,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Tv,
  Upload,
  X,
} from 'lucide-react';
import { Header } from '@/components/Header';
import { VideoPlayer } from '@/components/VideoPlayer';
import { useMedia } from '@/contexts/MediaContext';
import { useAuth } from '@/contexts/AuthContext';
import { buildCatchupUrl } from '@/lib/hlsHelper';
import { DEFAULT_EPG_PRESETS } from '@/lib/xmltv';
import type { ChannelItem, EpgProgram } from '@/types/siltv';

const PX_PER_MINUTE = 4;
const TOTAL_HOURS = 12;

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' });
}

export const EpgPage: React.FC = () => {
  const {
    channels,
    epgPrograms,
    epgLoading,
    epgError,
    epgSourceUrl,
    epgLastUpdated,
    getProgramsForChannel,
    loadEpgFromUrl,
    loadEpgFromFile,
    refreshEpg,
  } = useMedia();
  const { preferences, updatePreferences } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const highlightedChannelId = searchParams.get('ch') || '';
  const urlQueryParam = searchParams.get('q') || '';
  const urlGroupParam = searchParams.get('group') || '';

  const [epgUrl, setEpgUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [search, setSearch] = useState(() => urlQueryParam);
  const [onlyWithEpg, setOnlyWithEpg] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState(() => urlGroupParam || 'Toate');
  const [visibleLimit, setVisibleLimit] = useState(80);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setSearch(urlQueryParam);
    setSelectedGroup(urlGroupParam || 'Toate');
  }, [urlQueryParam, urlGroupParam]);
  const [selectedProgram, setSelectedProgram] = useState<{
    channel: ChannelItem;
    program: EpgProgram;
  } | null>(null);
  const [catchupPlay, setCatchupPlay] = useState<{
    url: string;
    title: string;
    channel: ChannelItem;
  } | null>(null);

  const gridScrollRef = useRef<HTMLDivElement>(null);

  // Live updating current time marker every 60s
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const windowStart = useMemo(() => {
    const d = new Date(now);
    d.setMinutes(0, 0, 0);
    return d.getTime() - 2 * 3600_000;
  }, [Math.floor(now / 3600_000)]);

  const windowEnd = windowStart + TOTAL_HOURS * 3600_000;
  const timelineWidth = TOTAL_HOURS * 60 * PX_PER_MINUTE;
  const nowOffsetPx = Math.max(0, Math.min(timelineWidth, ((now - windowStart) / 60_000) * PX_PER_MINUTE));

  const scrollToNow = () => {
    const el = gridScrollRef.current;
    if (!el) return;
    el.scrollTo({ left: Math.max(0, nowOffsetPx - 140), behavior: 'smooth' });
  };

  useEffect(() => {
    const t = window.setTimeout(() => {
      const el = gridScrollRef.current;
      if (el) el.scrollLeft = Math.max(0, nowOffsetPx - 120);
    }, 100);
    return () => window.clearTimeout(t);
  }, []);

  const groups = useMemo(() => {
    const set = new Set<string>();
    for (const c of channels) {
      if (c.group) set.add(c.group);
    }
    return ['Toate', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'ro'))];
  }, [channels]);

  const channelEntries = useMemo(() => {
    return channels.map((ch) => {
      const allProgs = getProgramsForChannel(ch);
      const windowProgs = allProgs.filter((p) => p.stop > windowStart && p.start < windowEnd);
      return {
        channel: ch,
        hasEpg: allProgs.length > 0,
        progs: windowProgs,
      };
    });
  }, [channels, getProgramsForChannel, windowStart, windowEnd]);

  const matchedChannelsCount = useMemo(
    () => channelEntries.filter((e) => e.hasEpg).length,
    [channelEntries]
  );

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = channelEntries.filter((entry) => {
      if (selectedGroup !== 'Toate' && entry.channel.group !== selectedGroup) return false;
      if (onlyWithEpg && !entry.hasEpg) return false;
      if (
        q &&
        !entry.channel.name.toLowerCase().includes(q) &&
        !entry.channel.group.toLowerCase().includes(q) &&
        !entry.progs.some((p) => p.title.toLowerCase().includes(q))
      ) {
        return false;
      }
      return true;
    });

    // Pin highlighted channel (?ch=...) to the top so user sees it immediately
    if (highlightedChannelId) {
      const idx = list.findIndex((e) => e.channel.id === highlightedChannelId);
      if (idx > 0) {
        const [item] = list.splice(idx, 1);
        list.unshift(item);
      }
    }
    return list;
  }, [channelEntries, selectedGroup, onlyWithEpg, search, highlightedChannelId]);

  const handleLoadUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!epgUrl.trim()) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const count = await loadEpgFromUrl(epgUrl.trim());
      setStatusMsg(`Ghid TV actualizat: ${count.toLocaleString('ro-RO')} programe importate.`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Eroare la încărcarea EPG.');
    } finally {
      setBusy(false);
    }
  };

  const handleLoadPreset = async (url: string, label: string) => {
    setBusy(true);
    setStatusMsg(`Se încarcă ${label}...`);
    try {
      const count = await loadEpgFromUrl(url);
      setStatusMsg(`${label}: ${count.toLocaleString('ro-RO')} programe încărcate cu succes.`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Eroare la încărcarea EPG.');
    } finally {
      setBusy(false);
    }
  };

  const handleRefresh = async () => {
    setBusy(true);
    setStatusMsg('Se reîmprospătează ghidul TV...');
    try {
      const count = await refreshEpg();
      setStatusMsg(`Ghid TV reîmprospătat: ${count.toLocaleString('ro-RO')} programe.`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Eroare la reîmprospătarea EPG.');
    } finally {
      setBusy(false);
    }
  };

  const handleCatchup = (ch: ChannelItem, prog: EpgProgram) => {
    const url = buildCatchupUrl(ch, prog.start, prog.stop);
    if (!url) {
      setStatusMsg('Canalul nu are un șablon catch-up compatibil.');
      return;
    }
    setSelectedProgram(null);
    setCatchupPlay({ url, title: `${ch.name} — ${prog.title} (Arhivă)`, channel: ch });
  };

  const isLoadingAny = busy || epgLoading;

  return (
    <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col">
      <Header />

      <main className="flex-1 max-w-[1600px] w-full mx-auto px-3.5 sm:px-6 pt-4 pb-24 lg:py-6 space-y-4 sm:space-y-5">
        {/* Top Header & Quick Presets */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <Calendar className="w-5 h-5 text-[var(--accent)]" />
            <h1 className="text-xl font-semibold">Ghid TV (EPG)</h1>
            <span className="px-2.5 py-1 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] tabular-nums">
              {matchedChannelsCount} / {channels.length} canale cu ghid · {epgPrograms.length.toLocaleString('ro-RO')} programe
            </span>
            {epgLastUpdated && (
              <span className="text-[11px] text-[var(--text-secondary)] hidden sm:inline">
                Actualizat: {formatTime(epgLastUpdated)}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {DEFAULT_EPG_PRESETS.slice(0, 2).map((preset) => {
              const isActive = epgSourceUrl === preset.url;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={isLoadingAny}
                  onClick={() => handleLoadPreset(preset.url, preset.label)}
                  title={preset.description}
                  className={`h-9 px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 ${
                    isActive
                      ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)]'
                      : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] hover:border-[var(--accent)]'
                  }`}
                >
                  <Tv className="w-3.5 h-3.5" />
                  <span>{preset.label}</span>
                </button>
              );
            })}

            <button
              type="button"
              disabled={isLoadingAny}
              onClick={handleRefresh}
              className="h-9 px-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingAny ? 'animate-spin' : ''}`} />
              <span>Actualizează</span>
            </button>

            <button
              type="button"
              onClick={scrollToNow}
              className="h-9 px-3 rounded-xl bg-[var(--accent)] text-white text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Acum</span>
            </button>
          </div>
        </div>

        {/* Filters + Custom XMLTV Controls */}
        <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-3 sm:p-4 flex flex-col xl:flex-row gap-3 xl:items-center justify-between">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative flex-1 min-w-[180px] sm:max-w-xs">
              <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-2.5" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Caută canal sau emisiune..."
                className="w-full h-9 pl-9 pr-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
              />
            </div>

            <select
              value={selectedGroup}
              onChange={(e) => setSelectedGroup(e.target.value)}
              className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs max-w-[170px]"
            >
              {groups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>

            <label className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyWithEpg}
                onChange={(e) => setOnlyWithEpg(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>Doar canale cu EPG</span>
            </label>

            <div className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <span>Decalaj:</span>
              <select
                value={preferences.epgOffsetHours || 0}
                onChange={(e) => updatePreferences({ epgOffsetHours: Number(e.target.value) })}
                className="h-9 px-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
              >
                {[-4, -3, -2, -1, 0, 1, 2, 3, 4].map((h) => (
                  <option key={h} value={h}>
                    {h >= 0 ? `+${h}h` : `${h}h`}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <form onSubmit={handleLoadUrl} className="flex items-center gap-2 flex-1 sm:flex-initial">
              <input
                type="url"
                value={epgUrl}
                onChange={(e) => setEpgUrl(e.target.value)}
                placeholder="Alt URL XMLTV (.xml / .xml.gz)"
                className="h-9 flex-1 sm:w-52 min-w-0 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
              />
              <button
                type="submit"
                disabled={isLoadingAny || !epgUrl.trim()}
                className="h-9 px-3 rounded-xl bg-[var(--accent)] text-white text-xs font-medium disabled:opacity-50"
              >
                Încarcă
              </button>
            </form>

            <label className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs inline-flex items-center gap-1.5 cursor-pointer hover:border-[var(--accent)]">
              <Upload className="w-3.5 h-3.5" />
              <span>Fișier XMLTV</span>
              <input
                type="file"
                accept=".xml,.gz"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  setBusy(true);
                  setStatusMsg(null);
                  try {
                    const count = await loadEpgFromFile(f);
                    setStatusMsg(`Am importat ${count.toLocaleString('ro-RO')} programe din fișier.`);
                  } catch (err) {
                    setStatusMsg(err instanceof Error ? err.message : 'Eroare fișier EPG.');
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            </label>
          </div>
        </div>

        {(isLoadingAny || statusMsg || epgError) && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
              epgError && !isLoadingAny
                ? 'bg-red-500/10 border-red-500/35 text-red-300'
                : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] text-[var(--text-primary)]'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {isLoadingAny && <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)] shrink-0" />}
              <span className="truncate">
                {isLoadingAny
                  ? statusMsg || 'Se descarcă și procesează ghidul TV (EPG)...'
                  : statusMsg || epgError}
              </span>
            </div>
            {!isLoadingAny && statusMsg && (
              <button
                type="button"
                onClick={() => setStatusMsg(null)}
                className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                aria-label="Închide mesajul"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {catchupPlay && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">{catchupPlay.title}</span>
              <button
                type="button"
                onClick={() => setCatchupPlay(null)}
                className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Închide playerul
              </button>
            </div>
            <VideoPlayer src={catchupPlay.url} title={catchupPlay.title} isLive={false} />
          </div>
        )}

        {/* EPG Grid */}
        {filteredEntries.length === 0 ? (
          <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-10 text-center space-y-3">
            <Calendar className="w-9 h-9 text-[var(--text-secondary)] mx-auto" />
            <p className="text-sm text-[var(--text-secondary)]">
              {channels.length === 0
                ? 'Nu ai canale încărcate. Adaugă o listă M3U sau Xtream pentru a vedea ghidul TV.'
                : onlyWithEpg
                ? 'Niciun canal din filtrul curent nu are date EPG. Încearcă „EPG România (Extins)” sau dezactivează filtrul.'
                : 'Niciun canal nu corespunde căutării tale.'}
            </p>
          </div>
        ) : (
          <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl overflow-hidden">
            <div ref={gridScrollRef} className="overflow-x-auto">
              <div style={{ minWidth: 200 + timelineWidth }}>
                {/* Timeline Header */}
                <div className="flex border-b border-[var(--border-subtle)] bg-[var(--bg-card)] sticky top-0 z-20">
                  <div className="w-[175px] sm:w-[220px] shrink-0 p-3 text-xs font-semibold border-r border-[var(--border-subtle)] sticky left-0 z-30 bg-[var(--bg-card)]">
                    Canal ({filteredEntries.length})
                  </div>
                  <div className="relative flex-1 h-10">
                    {Array.from({ length: TOTAL_HOURS * 2 }).map((_, i) => {
                      const t = windowStart + i * 30 * 60_000;
                      const left = i * 30 * PX_PER_MINUTE;
                      return (
                        <div
                          key={i}
                          style={{ left }}
                          className="absolute top-0 bottom-0 border-l border-[var(--border-subtle)] px-2 flex items-center text-[11px] tabular-nums text-[var(--text-secondary)]"
                        >
                          {formatTime(t)}
                        </div>
                      );
                    })}
                    {/* Now Marker */}
                    <div
                      style={{ left: nowOffsetPx }}
                      className="absolute top-0 bottom-0 w-0.5 bg-[#D93B3B] z-20"
                    />
                  </div>
                </div>

                {/* Channel Rows */}
                <div className="divide-y divide-[var(--border-subtle)]/60">
                  {filteredEntries.slice(0, visibleLimit).map(({ channel: ch, progs }) => {
                    const isHighlighted = highlightedChannelId === ch.id;
                    return (
                      <div
                        key={ch.id}
                        className={`flex items-stretch h-16 ${
                          isHighlighted ? 'bg-[var(--accent)]/10' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => navigate(`/live?ch=${encodeURIComponent(ch.id)}`)}
                          title={`Urmărește ${ch.name} Live`}
                          className="w-[175px] sm:w-[220px] shrink-0 px-2.5 sm:px-3 flex items-center gap-2 border-r border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:bg-[var(--bg-card)] transition-colors text-left sticky left-0 z-10"
                        >
                          {ch.logo ? (
                            <img
                              src={ch.logo}
                              alt=""
                              referrerPolicy="strict-origin-when-cross-origin"
                              className="w-7 h-7 rounded bg-[var(--bg-card)] object-contain p-0.5 shrink-0"
                            />
                          ) : (
                            <span className="text-[11px] font-mono tabular-nums text-[var(--text-secondary)] w-6 shrink-0">
                              {ch.number}
                            </span>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium truncate">{ch.name}</div>
                            <div className="text-[10px] text-[var(--text-secondary)] truncate">{ch.group}</div>
                          </div>
                          {ch.hasArchive && (
                            <History className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                          )}
                        </button>

                        <div className="relative flex-1 bg-[var(--bg-app)]/40">
                          <div
                            style={{ left: nowOffsetPx }}
                            className="absolute top-0 bottom-0 w-0.5 bg-[#D93B3B]/70 z-10 pointer-events-none"
                          />
                          {progs.length === 0 ? (
                            <button
                              type="button"
                              onClick={() => navigate(`/live?ch=${encodeURIComponent(ch.id)}`)}
                              className="h-full w-full flex items-center px-4 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-left"
                            >
                              {isLoadingAny ? 'Se încarcă programul...' : 'Fără date EPG — apasă pentru Live'}
                            </button>
                          ) : (
                            progs.map((p) => {
                              const startClamped = Math.max(p.start, windowStart);
                              const stopClamped = Math.min(p.stop, windowEnd);
                              const left = ((startClamped - windowStart) / 60_000) * PX_PER_MINUTE;
                              const width = Math.max(44, ((stopClamped - startClamped) / 60_000) * PX_PER_MINUTE - 2);
                              const isCurrent = p.start <= now && p.stop > now;

                              return (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() => setSelectedProgram({ channel: ch, program: p })}
                                  style={{ left, width }}
                                  className={`absolute top-1.5 bottom-1.5 rounded-lg border px-2.5 py-1 flex flex-col justify-center text-left overflow-hidden transition-colors ${
                                    isCurrent
                                      ? 'bg-[var(--accent)]/20 border-[var(--accent)] hover:bg-[var(--accent)]/30'
                                      : 'bg-[var(--bg-card)] border-[var(--border-subtle)] hover:border-[var(--accent)]/70'
                                  }`}
                                >
                                  <div className="text-xs font-medium truncate w-full">{p.title}</div>
                                  <div className="text-[10px] text-[var(--text-secondary)] tabular-nums truncate w-full">
                                    {formatTime(p.start)} – {formatTime(p.stop)}
                                    {p.category ? ` · ${p.category}` : ''}
                                  </div>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {filteredEntries.length > visibleLimit && (
              <div className="p-3 border-t border-[var(--border-subtle)] flex justify-center bg-[var(--bg-card)]/40">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((v) => v + 80)}
                  className="px-4 py-2 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-xs font-medium"
                >
                  Afișează mai multe canale ({filteredEntries.length - visibleLimit} rămase)
                </button>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Program Details Modal */}
      {selectedProgram && (
        <div
          className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedProgram(null);
          }}
        >
          <div className="w-full sm:max-w-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-t-2xl sm:rounded-2xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--accent)] truncate">
                  {selectedProgram.channel.name}
                </div>
                <h2 className="text-lg font-semibold mt-0.5">{selectedProgram.program.title}</h2>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)] mt-1 tabular-nums">
                  <span>
                    {formatTime(selectedProgram.program.start)} – {formatTime(selectedProgram.program.stop)}
                  </span>
                  {selectedProgram.program.category && (
                    <>
                      <span>·</span>
                      <span>{selectedProgram.program.category}</span>
                    </>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedProgram(null)}
                aria-label="Închide"
                className="w-8 h-8 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selectedProgram.program.start <= now && selectedProgram.program.stop > now && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                  <span className="text-[var(--accent)] font-medium">În difuzare acum</span>
                  <span className="tabular-nums">
                    {Math.min(
                      100,
                      Math.round(
                        ((now - selectedProgram.program.start) /
                          Math.max(1, selectedProgram.program.stop - selectedProgram.program.start)) *
                          100
                      )
                    )}
                    %
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-[var(--accent)]"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          ((now - selectedProgram.program.start) /
                            Math.max(1, selectedProgram.program.stop - selectedProgram.program.start)) *
                            100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}

            <p className="text-sm text-[var(--text-secondary)] leading-relaxed max-h-48 overflow-y-auto">
              {selectedProgram.program.description || 'Nu există o descriere suplimentară pentru această emisiune.'}
            </p>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
              {selectedProgram.channel.hasArchive && selectedProgram.program.start <= now && (
                <button
                  type="button"
                  onClick={() => handleCatchup(selectedProgram.channel, selectedProgram.program)}
                  className="h-10 px-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <History className="w-4 h-4" />
                  Redă de la început
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const chId = selectedProgram.channel.id;
                  setSelectedProgram(null);
                  navigate(`/live?ch=${encodeURIComponent(chId)}`);
                }}
                className="h-10 px-4 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Play className="w-4 h-4" />
                Urmărește Live
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
