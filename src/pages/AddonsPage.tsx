import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  Package,
  Search,
  ShieldCheck,
  Smartphone,
  Star,
  Tv,
} from 'lucide-react';
import { Header } from '@/components/Header';
import { useAuth } from '@/contexts/AuthContext';
import {
  fetchPublicBootstrap,
  getCachedPublicBootstrap,
  subscribePublicBootstrap,
} from '@/lib/publicBootstrap';
import type { TvAddonItem, TvAddonType } from '@/types/siltv';

interface AddonStatEntry {
  downloads: number;
  lastDownloadedAt: number | null;
}

function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDownloadsLabel(count: number): string {
  if (count === 1) return '1 descărcare';
  return `${count.toLocaleString('ro-RO')} descărcări`;
}

function isSafeDownloadUrl(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/api/addons/file/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function getTypeLabel(type: TvAddonType): string {
  if (type === 'wgt') return 'Samsung Smart TV (.wgt)';
  if (type === 'apk') return 'Android / Android TV (.apk)';
  if (type === 'addon') return 'Addon TV';
  return 'Pachet TV';
}

export const AddonsPage: React.FC = () => {
  const { isAdmin } = useAuth();
  const [addons, setAddons] = useState<TvAddonItem[]>(() => {
    const cached = getCachedPublicBootstrap();
    return Array.isArray(cached?.data?.tvAddons) ? cached.data.tvAddons : [];
  });
  const [downloadStats, setDownloadStats] = useState<Record<string, AddonStatEntry>>({});
  const [loading, setLoading] = useState<boolean>(() => !getCachedPublicBootstrap()?.hydrated);
  const [filter, setFilter] = useState<'all' | TvAddonType>('all');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const applyAddons = (rawList: TvAddonItem[] | undefined) => {
      if (!active || !Array.isArray(rawList)) return;
      const list = [...rawList].sort((a, b) => {
        if (a.featured !== b.featured) return a.featured ? -1 : 1;
        return (a.order ?? 0) - (b.order ?? 0);
      });
      setAddons(list);
      setLoading(false);
    };

    const unsub = subscribePublicBootstrap((envelope) => {
      if (envelope.hydrated) {
        applyAddons(envelope.data.tvAddons);
      } else {
        setLoading(false);
      }
    });

    fetchPublicBootstrap()
      .then((envelope) => {
        if (envelope.hydrated) {
          applyAddons(envelope.data.tvAddons);
        } else {
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/addons/stats')
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!cancelled && json?.ok && json.totalsByAddon) {
          setDownloadStats(json.totalsByAddon);
        }
      })
      .catch(() => {
        // Non-blocking stats fetch
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const getDownloadCount = useCallback(
    (item: TvAddonItem): number => {
      const serverCount = Number(downloadStats[item.id]?.downloads || 0);
      const dbCount = Number(item.downloadCount || 0);
      return Math.max(serverCount, dbCount);
    },
    [downloadStats]
  );

  const handleTrackDownload = useCallback((item: TvAddonItem) => {
    const payload = {
      addonId: item.id,
      fileName: item.fileName || '',
      name: item.name,
      type: item.type,
      version: item.version,
    };

    fetch('/api/addons/track-download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json?.ok && typeof json.downloads === 'number') {
          setDownloadStats((prev) => ({
            ...prev,
            [item.id]: {
              downloads: json.downloads,
              lastDownloadedAt: json.lastDownloadedAt || Date.now(),
            },
          }));
        }
      })
      .catch(() => {
        // Non-blocking
      });
  }, []);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return addons.filter((item) => {
      if (filter !== 'all' && item.type !== filter) return false;
      if (!term) return true;
      return (
        item.name.toLowerCase().includes(term) ||
        item.platform.toLowerCase().includes(term) ||
        item.description.toLowerCase().includes(term) ||
        item.category.toLowerCase().includes(term) ||
        item.version.toLowerCase().includes(term)
      );
    });
  }, [addons, filter, search]);

  const counts = useMemo(() => {
    let wgt = 0;
    let apk = 0;
    let addon = 0;
    let totalDownloads = 0;
    for (const a of addons) {
      if (a.type === 'wgt') wgt++;
      else if (a.type === 'apk') apk++;
      else addon++;
      totalDownloads += getDownloadCount(a);
    }
    return { all: addons.length, wgt, apk, addon, totalDownloads };
  }, [addons, getDownloadCount]);

  const handleCopySha = async (id: string, sha256: string) => {
    try {
      await navigator.clipboard.writeText(sha256);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const renderIcon = (item: TvAddonItem) => {
    if (item.iconUrl) {
      return (
        <img
          src={item.iconUrl}
          alt={item.name}
          className="w-full h-full object-cover"
          referrerPolicy="strict-origin-when-cross-origin"
        />
      );
    }
    if (item.type === 'wgt') return <Tv className="w-5 h-5 text-[#38BDF8]" />;
    if (item.type === 'apk') return <Smartphone className="w-5 h-5 text-emerald-400" />;
    if (item.type === 'addon') return <Package className="w-5 h-5 text-violet-400" />;
    return <FileCode2 className="w-5 h-5 text-amber-400" />;
  };

  return (
    <div className="min-h-screen bg-[#090C12] text-[#F1F5F9] flex flex-col">
      <Header />

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 space-y-6">
        {/* Header block */}
        <section className="space-y-2 border-b border-white/10 pb-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#38BDF8] tabular-nums">
                Addon TV · Descărcări Oficiale
                {counts.totalDownloads > 0
                  ? ` · ${formatDownloadsLabel(counts.totalDownloads)}`
                  : ''}
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Aplicații Smart TV, Android TV &amp; Addonuri
              </h1>
              <p className="text-sm text-slate-400 max-w-2xl">
                Descarcă pachetele Samsung Tizen (.wgt), aplicațiile Android / Android TV (.apk) și addonurile configurate de echipa SilTV, cu instrucțiuni complete de instalare.
              </p>
            </div>
            {isAdmin && (
              <a
                href="/admin"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#111622] border border-white/10 text-xs font-medium text-slate-200 hover:border-[#38BDF8]"
              >
                <Package className="w-4 h-4 text-[#38BDF8]" />
                Administrează Addon TV
              </a>
            )}
          </div>
        </section>

        {/* Filter & Search Bar */}
        <section className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `Toate (${counts.all})` },
                { id: 'wgt', label: `Samsung TV .wgt (${counts.wgt})` },
                { id: 'apk', label: `Android / TV .apk (${counts.apk})` },
                { id: 'addon', label: `Addonuri (${counts.addon})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-medium transition-colors tabular-nums ${
                  filter === tab.id
                    ? 'bg-[#38BDF8] text-[#090C12] font-semibold'
                    : 'bg-[#0D111A] border border-white/10 text-slate-300 hover:text-white hover:border-white/25'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Caută .wgt, .apk, Samsung, Android..."
              className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#0D111A] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#38BDF8]"
            />
          </div>
        </section>

        {/* Addons Grid */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-52 rounded-2xl bg-[#0D111A] border border-white/10 animate-pulse"
              />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 rounded-2xl bg-[#0D111A] border border-white/10 text-center space-y-2">
            <Package className="w-8 h-8 text-slate-500 mx-auto" />
            <h2 className="text-base font-semibold text-white">
              Nu există pachete disponibile momentan
            </h2>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              {search.trim()
                ? 'Încearcă un alt termen de căutare sau schimbă filtrul de format.'
                : 'Administratorul poate încărca pachete Samsung Smart TV (.wgt), Android TV (.apk) și addonuri din Panoul de Administrare → Addon TV.'}
            </p>
          </div>
        ) : (
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filtered.map((item) => {
              const isExpanded = expandedId === item.id;
              const sizeStr = formatBytes(item.fileSize);
              const dlCount = getDownloadCount(item);
              const safeUrl = isSafeDownloadUrl(item.downloadUrl);
              const isLocalFile = item.downloadUrl.startsWith('/api/addons/file/');
              const localParams = new URLSearchParams();
              if (item.originalFileName) localParams.set('name', item.originalFileName);
              localParams.set('addonId', item.id);
              const resolvedHref = isLocalFile
                ? `${item.downloadUrl}?${localParams.toString()}`
                : item.downloadUrl;

              return (
                <article
                  key={item.id}
                  className="rounded-2xl bg-[#0D111A] border border-white/10 p-5 flex flex-col justify-between gap-4 hover:border-white/20 transition-colors"
                >
                  <div className="space-y-3">
                    {/* Top Header */}
                    <div className="flex items-start gap-3.5">
                      <div className="w-12 h-12 rounded-xl bg-[#111622] border border-white/10 flex items-center justify-center shrink-0 overflow-hidden">
                        {renderIcon(item)}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2">
                          <h2 className="text-base font-semibold text-white truncate">
                            {item.name}
                          </h2>
                          {item.featured && (
                            <Star
                              className="w-4 h-4 text-amber-400 fill-amber-400 shrink-0"
                              aria-label="Recomandat"
                            />
                          )}
                        </div>
                        <p className="text-xs text-slate-400 tabular-nums">
                          {getTypeLabel(item.type)} · {item.version}
                          {sizeStr ? ` · ${sizeStr}` : ''}
                          {` · ${formatDownloadsLabel(dlCount)}`}
                        </p>
                      </div>
                    </div>

                    {/* Platform & Category line */}
                    <div className="text-xs text-slate-300">
                      <span className="text-slate-500">Compatibilitate: </span>
                      <span>{item.platform}</span>
                      <span className="text-slate-600"> · </span>
                      <span className="text-slate-400">{item.category}</span>
                    </div>

                    {/* Description */}
                    <p className="text-xs leading-relaxed text-slate-300">{item.description}</p>

                    {/* Expandable Installation Steps / Changelog / Checksum */}
                    {(item.installSteps || item.changelog || item.sha256) && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => setExpandedId(isExpanded ? null : item.id)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#38BDF8] hover:text-sky-300"
                        >
                          {isExpanded ? (
                            <>
                              <ChevronUp className="w-3.5 h-3.5" />
                              Ascunde detaliile și ghidul de instalare
                            </>
                          ) : (
                            <>
                              <ChevronDown className="w-3.5 h-3.5" />
                              Vezi instrucțiunile de instalare și detaliile
                            </>
                          )}
                        </button>

                        {isExpanded && (
                          <div className="mt-3 p-3.5 rounded-xl bg-[#111622] border border-white/10 space-y-3 text-xs">
                            {item.installSteps && (
                              <div className="space-y-1">
                                <p className="font-semibold text-white">Pași de instalare</p>
                                <pre className="whitespace-pre-wrap font-sans text-slate-300 leading-relaxed">
                                  {item.installSteps}
                                </pre>
                              </div>
                            )}

                            {item.changelog && (
                              <div className="space-y-1 border-t border-white/10 pt-2.5">
                                <p className="font-semibold text-white">Noutăți versiune</p>
                                <pre className="whitespace-pre-wrap font-sans text-slate-300 leading-relaxed">
                                  {item.changelog}
                                </pre>
                              </div>
                            )}

                            {item.sha256 && (
                              <div className="border-t border-white/10 pt-2.5 flex items-center justify-between gap-2">
                                <div className="min-w-0 flex items-center gap-1.5 text-[11px] text-slate-400">
                                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                  <span className="truncate font-mono">
                                    SHA-256: {item.sha256}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleCopySha(item.id, item.sha256 || '')}
                                  className="inline-flex items-center gap-1 text-[11px] text-[#38BDF8] hover:text-sky-300 shrink-0"
                                >
                                  {copiedId === item.id ? (
                                    <>
                                      <Check className="w-3 h-3" />
                                      Copiat
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3 h-3" />
                                      Copiază
                                    </>
                                  )}
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Footer CTA */}
                  <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-[11px] text-slate-500 truncate max-w-[220px]">
                      {item.originalFileName || (isLocalFile ? item.fileName : 'Link direct')}
                    </span>

                    {safeUrl ? (
                      <a
                        href={resolvedHref}
                        download={item.originalFileName || undefined}
                        target={isLocalFile ? undefined : '_blank'}
                        rel={isLocalFile ? undefined : 'noopener noreferrer'}
                        onClick={() => handleTrackDownload(item)}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#38BDF8] text-[#090C12] text-xs font-semibold hover:bg-sky-300 transition-colors"
                      >
                        {isLocalFile ? (
                          <Download className="w-4 h-4" />
                        ) : (
                          <ExternalLink className="w-4 h-4" />
                        )}
                        Descarcă {item.type === 'wgt' ? '.WGT' : item.type === 'apk' ? '.APK' : 'Pachet'}
                      </a>
                    ) : (
                      <span className="text-xs text-slate-500">Link indisponibil</span>
                    )}
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </main>
    </div>
  );
};
