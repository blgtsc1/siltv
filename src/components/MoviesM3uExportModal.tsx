import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  RefreshCw,
  Tv,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import { collection, doc, getDocs, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/contexts/AuthContext';
import { detectWebMoviePlayback } from '@/lib/webMovieHelper';
import type { MovieItem } from '@/types/siltv';

export interface M3uBuildOptions {
  excludeWebEmbeds?: boolean;
  groupMode?: 'live_movies' | 'original';
  onlyOnline?: boolean;
  statuses?: Record<string, { status: 'online' | 'offline'; error?: string }>;
}

const STREAM_PROTOCOL_RE = /^(https?|rtmp|rtmps|rtsp):\/\//i;

function cleanAttr(val: string | undefined): string {
  return String(val || '')
    .replace(/[\r\n"]+/g, ' ')
    .trim();
}

function cleanTitle(val: string | undefined): string {
  return String(val || '')
    .replace(/[\r\n,]+/g, ' ')
    .trim();
}

export function isDirectPlayableStream(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!STREAM_PROTOCOL_RE.test(trimmed)) return false;
  const playback = detectWebMoviePlayback(trimmed);
  return playback.mode === 'direct';
}

export function buildCleanMoviesM3u(
  items: MovieItem[],
  opts: M3uBuildOptions = {}
): {
  content: string;
  included: MovieItem[];
  skippedWebCount: number;
  skippedInvalidCount: number;
  skippedOfflineCount: number;
} {
  const {
    excludeWebEmbeds = true,
    groupMode = 'live_movies',
    onlyOnline = false,
    statuses = {},
  } = opts;

  const lines: string[] = ['#EXTM3U'];
  const included: MovieItem[] = [];
  const seenUrls = new Set<string>();
  let skippedWebCount = 0;
  let skippedInvalidCount = 0;
  let skippedOfflineCount = 0;

  for (const m of items) {
    const rawUrl = (m.url || '').trim();
    if (!rawUrl || !STREAM_PROTOCOL_RE.test(rawUrl)) {
      skippedInvalidCount++;
      continue;
    }

    if (excludeWebEmbeds && !isDirectPlayableStream(rawUrl)) {
      skippedWebCount++;
      continue;
    }

    if (onlyOnline && statuses[m.id]?.status !== 'online') {
      skippedOfflineCount++;
      continue;
    }

    if (seenUrls.has(rawUrl)) continue;
    seenUrls.add(rawUrl);

    const name = cleanTitle(m.title) || 'Fără titlu';
    const rawGroup = cleanAttr(m.group || 'Filme');
    const group =
      groupMode === 'live_movies'
        ? /^(movies|movie|filme|film|vod)$/i.test(rawGroup)
          ? 'Filme TV'
          : rawGroup
        : rawGroup;
    const logo = cleanAttr(m.poster);

    const attrs: string[] = [];
    if (logo && /^https?:\/\//i.test(logo)) {
      attrs.push(`tvg-logo="${logo}"`);
    }
    if (group) {
      attrs.push(`group-title="${group}"`);
    }

    const attrPrefix = attrs.length > 0 ? ` ${attrs.join(' ')}` : '';
    lines.push(`#EXTINF:-1${attrPrefix},${name}`);
    lines.push(rawUrl);
    included.push(m);
  }

  return {
    content: `${lines.join('\n')}\n`,
    included,
    skippedWebCount,
    skippedInvalidCount,
    skippedOfflineCount,
  };
}

export function triggerM3uDownload(content: string, filename: string): void {
  // text/plain avoids mobile browsers renaming audio/x-mpegurl to .bin/.txt
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
}

export async function copyTextReliable(
  text: string,
  fallbackTextarea?: HTMLTextAreaElement | null
): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below for sandboxed iframes / HTTP contexts
  }

  try {
    if (fallbackTextarea) {
      fallbackTextarea.focus();
      fallbackTextarea.select();
      const ok = document.execCommand('copy');
      if (ok) return true;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

interface MoviesM3uExportModalProps {
  open: boolean;
  onClose: () => void;
  items: MovieItem[];
  categoryLabel: string;
  onNotify: (msg: string) => void;
}

export const MoviesM3uExportModal: React.FC<MoviesM3uExportModalProps> = ({
  open,
  onClose,
  items,
  categoryLabel,
  onNotify,
}) => {
  const { isAdmin, getIdToken } = useAuth();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [excludeWebEmbeds, setExcludeWebEmbeds] = useState(true);
  const [groupMode, setGroupMode] = useState<'live_movies' | 'original'>('live_movies');
  const [onlyOnline, setOnlyOnline] = useState(false);

  const [checking, setChecking] = useState(false);
  const [checkProgress, setCheckProgress] = useState<{ checked: number; total: number } | null>(null);
  const [statuses, setStatuses] = useState<
    Record<string, { status: 'online' | 'offline'; error?: string }>
  >({});
  const [hasTested, setHasTested] = useState(false);
  const [copied, setCopied] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [modalNotice, setModalNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Reset modal-only transient feedback when reopened
  useEffect(() => {
    if (open) {
      setModalNotice(null);
      setCopied(false);
    }
  }, [open]);

  const directItems = useMemo(
    () => items.filter((m) => isDirectPlayableStream(m.url)),
    [items]
  );

  // If there are NO direct streams at all (only YouTube/web), allow web links automatically so file isn't empty
  const effectiveExcludeWeb = excludeWebEmbeds && directItems.length > 0;

  const built = useMemo(
    () =>
      buildCleanMoviesM3u(items, {
        excludeWebEmbeds: effectiveExcludeWeb,
        groupMode,
        onlyOnline: onlyOnline && hasTested,
        statuses,
      }),
    [items, effectiveExcludeWeb, groupMode, onlyOnline, hasTested, statuses]
  );

  const onlineCount = useMemo(
    () => Object.values(statuses).filter((s) => s.status === 'online').length,
    [statuses]
  );
  const offlineCount = useMemo(
    () => Object.values(statuses).filter((s) => s.status === 'offline').length,
    [statuses]
  );

  if (!open) return null;

  const slug =
    categoryLabel === 'Toate'
      ? 'filme-desene'
      : categoryLabel
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'filme';

  const handleTestStreams = async () => {
    const targets = items.filter((m) => /^https?:\/\//i.test((m.url || '').trim()));
    if (targets.length === 0 || checking) return;
    setChecking(true);
    setModalNotice(null);
    setCheckProgress({ checked: 0, total: targets.length });

    const collected: Record<string, { status: 'online' | 'offline'; error?: string }> = {};
    let checked = 0;

    try {
      const token = await getIdToken();
      for (let i = 0; i < targets.length; i += 25) {
        const chunk = targets.slice(i, i + 25);
        const res = await fetch('/api/channels/check', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            channels: chunk.map((m) => ({ id: m.id, url: m.url.trim() })),
          }),
        });
        if (res.ok) {
          const json = (await res.json()) as {
            results?: Record<string, { status: 'online' | 'offline'; error?: string }>;
          };
          Object.assign(collected, json.results || {});
          setStatuses((prev) => ({ ...prev, ...(json.results || {}) }));
        } else {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson.error || `Eroare server (${res.status})`);
        }
        checked += chunk.length;
        setCheckProgress({ checked, total: targets.length });
      }

      setHasTested(true);
      const okTotal = Object.values(collected).filter((v) => v.status === 'online').length;
      const failTotal = Object.values(collected).filter((v) => v.status === 'offline').length;
      if (okTotal > 0 && failTotal > 0) {
        setOnlyOnline(true);
        setModalNotice({
          type: 'ok',
          text: `Test finalizat: ${okTotal} funcționale (Online), ${failTotal} nefuncționale (Offline). Lista a fost filtrată automat doar cu cele funcționale.`,
        });
      } else if (okTotal === 0) {
        setOnlyOnline(false);
        setModalNotice({
          type: 'err',
          text: `Niciunul dintre cele ${targets.length} linkuri nu a răspuns la verificare (streamuri expirate, offline sau blocate geografic).`,
        });
      } else {
        setModalNotice({
          type: 'ok',
          text: `Toate cele ${okTotal} streamuri testate răspund normal (Online).`,
        });
      }
    } catch (err) {
      setModalNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Nu s-a putut efectua verificarea streamurilor.',
      });
    } finally {
      setChecking(false);
      setCheckProgress(null);
    }
  };

  const handleDownload = (ext: 'm3u' | 'm3u8') => {
    if (built.included.length === 0) {
      setModalNotice({
        type: 'err',
        text: 'Nu există niciun link valid de exportat cu filtrele curente.',
      });
      return;
    }
    const filename = `siltv-${slug}.${ext}`;
    triggerM3uDownload(built.content, filename);
    onNotify(`Fișierul ${filename} a fost descărcat (${built.included.length} streamuri).`);
  };

  const handleCopy = async () => {
    if (built.included.length === 0) {
      setModalNotice({
        type: 'err',
        text: 'Nu există niciun link valid de copiat cu filtrele curente.',
      });
      return;
    }
    const ok = await copyTextReliable(built.content, textareaRef.current);
    if (ok) {
      setCopied(true);
      onNotify(`Lista M3U copiată (${built.included.length} streamuri).`);
      window.setTimeout(() => setCopied(false), 2500);
    } else {
      setModalNotice({
        type: 'err',
        text: 'Selectează textul din caseta de mai jos și apasă Ctrl+C / Copiază.',
      });
    }
  };

  const handlePublishToLiveTv = async () => {
    if (!isAdmin || publishing || built.included.length === 0) return;
    setPublishing(true);
    setModalNotice(null);
    try {
      const existingSnap = await getDocs(collection(db, 'defaultChannels'));
      const existingUrls = new Set<string>();
      let maxOrder = 0;
      let maxNumber = 0;
      existingSnap.forEach((d) => {
        const data = d.data() as { url?: string; order?: number; number?: number };
        if (data.url) existingUrls.add(data.url.trim());
        if (typeof data.order === 'number' && data.order > maxOrder) maxOrder = data.order;
        if (typeof data.number === 'number' && data.number > maxNumber) maxNumber = data.number;
      });

      const toAdd = built.included.filter((m) => !existingUrls.has(m.url.trim()));
      if (toAdd.length === 0) {
        setModalNotice({
          type: 'ok',
          text: 'Toate aceste posturi există deja în Televiziune Live (Firestore).',
        });
        setPublishing(false);
        return;
      }

      const now = Date.now();
      for (let i = 0; i < toAdd.length; i += 400) {
        const chunk = toAdd.slice(i, i + 400);
        const batch = writeBatch(db);
        chunk.forEach((m, idx) => {
          const globalIdx = i + idx;
          const id = `ch_${now}_${globalIdx}`;
          const rawGroup = cleanAttr(m.group || 'Filme TV');
          const finalGroup =
            groupMode === 'live_movies' && /^(movies|movie|filme|film|vod)$/i.test(rawGroup)
              ? 'Filme TV'
              : rawGroup || 'Filme TV';

          batch.set(doc(db, 'defaultChannels', id), {
            id,
            name: (cleanTitle(m.title) || 'Canal TV').slice(0, 120),
            number: maxNumber + globalIdx + 1,
            logo: cleanAttr(m.poster).slice(0, 2000),
            group: finalGroup.slice(0, 120),
            url: m.url.trim().slice(0, 2000),
            hasCatchup: false,
            epgId: '',
            enabled: true,
            order: maxOrder + globalIdx + 1,
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      }

      const msg = `Au fost publicate ${toAdd.length} posturi direct în secțiunea Live TV pentru toți utilizatorii.`;
      setModalNotice({ type: 'ok', text: msg });
      onNotify(msg);
    } catch (err) {
      setModalNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Eroare la publicarea în Live TV.',
      });
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Export listă M3U Filme și Desene"
    >
      <div className="w-full max-w-2xl bg-[#0D111A] border border-white/10 rounded-2xl p-4 sm:p-6 space-y-4 my-6 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-[#F1F5F9] flex items-center gap-2">
              <FileCode2 className="w-5 h-5 text-[#38BDF8] shrink-0" />
              <span>Export listă M3U ({built.included.length} streamuri)</span>
            </h2>
            <p className="text-xs text-[#9AA7BD] mt-0.5">
              Format standard compatibil VLC, Smart TV (Tizen), Televizo, Kodi și SilTV.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Închide fereastra de export M3U"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl hover:bg-white/10 text-[#9AA7BD] hover:text-white shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Options + Stream Tester */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-[#111622] border border-white/10 text-xs">
          <div className="space-y-2.5">
            <div>
              <label className="block text-[#9AA7BD] mb-1 font-medium">
                Grup exportat (group-title)
              </label>
              <select
                value={groupMode}
                onChange={(e) => setGroupMode(e.target.value as 'live_movies' | 'original')}
                className="w-full h-10 px-3 rounded-xl bg-[#090C12] border border-white/10 text-[#F1F5F9] text-xs"
              >
                <option value="live_movies">Filme TV (recomandat pentru Live TV / VLC)</option>
                <option value="original">Păstrează categoria originală ({categoryLabel})</option>
              </select>
            </div>

            {directItems.length > 0 && items.length > directItems.length && (
              <label className="flex items-center gap-2 cursor-pointer text-[#F1F5F9]">
                <input
                  type="checkbox"
                  checked={excludeWebEmbeds}
                  onChange={(e) => setExcludeWebEmbeds(e.target.checked)}
                  className="w-4 h-4 accent-[#38BDF8]"
                />
                <span>
                  Exclude linkuri YouTube / Web ({items.length - directItems.length})
                </span>
              </label>
            )}

            {hasTested && onlineCount > 0 && (
              <label className="flex items-center gap-2 cursor-pointer text-[#34D399]">
                <input
                  type="checkbox"
                  checked={onlyOnline}
                  onChange={(e) => setOnlyOnline(e.target.checked)}
                  className="w-4 h-4 accent-[#38BDF8]"
                />
                <span>Include doar streamurile Online ({onlineCount})</span>
              </label>
            )}
          </div>

          <div className="flex flex-col justify-between gap-2.5">
            <div className="text-[#9AA7BD] leading-relaxed">
              Verifică linkurile înainte de descărcare pentru a vedea care posturi merg și care sunt offline.
            </div>
            <button
              type="button"
              disabled={checking || items.length === 0}
              onClick={handleTestStreams}
              className="min-h-[44px] w-full inline-flex items-center justify-center gap-2 px-3.5 rounded-xl bg-[#090C12] border border-[#38BDF8]/40 hover:border-[#38BDF8] text-[#F1F5F9] font-medium disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 text-[#38BDF8] ${checking ? 'animate-spin' : ''}`} />
              <span>
                {checking && checkProgress
                  ? `Verificare ${checkProgress.checked}/${checkProgress.total}...`
                  : hasTested
                  ? 'Re-testează streamurile'
                  : 'Testează streamurile acum'}
              </span>
            </button>
          </div>
        </div>

        {/* Status summary notice */}
        {modalNotice && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
              modalNotice.type === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
            }`}
          >
            {modalNotice.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{modalNotice.text}</span>
          </div>
        )}

        {/* Per-channel check breakdown when tested */}
        {hasTested && (onlineCount > 0 || offlineCount > 0) && (
          <div className="max-h-36 overflow-y-auto rounded-xl bg-[#090C12] border border-white/10 divide-y divide-white/5 text-xs">
            {items.map((m) => {
              const st = statuses[m.id];
              const isWeb = !isDirectPlayableStream(m.url);
              return (
                <div key={m.id} className="px-3 py-2 flex items-center justify-between gap-2">
                  <span className="truncate text-[#F1F5F9]">{m.title}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    {isWeb && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px]">
                        Web/YouTube
                      </span>
                    )}
                    {st?.status === 'online' ? (
                      <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Online
                      </span>
                    ) : st?.status === 'offline' ? (
                      <span
                        className="inline-flex items-center gap-1 text-red-400 font-medium"
                        title={st.error || 'Offline'}
                      >
                        <WifiOff className="w-3.5 h-3.5" />
                        Offline
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Live M3U Preview Textarea */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[#9AA7BD]">
            <span>Conținut M3U generat ({built.included.length} intrări)</span>
            {built.skippedWebCount > 0 && (
              <span>{built.skippedWebCount} linkuri Web/YouTube excluse</span>
            )}
          </div>
          <textarea
            ref={textareaRef}
            readOnly
            rows={7}
            value={built.content}
            onFocus={(e) => e.currentTarget.select()}
            className="w-full p-3 rounded-xl bg-[#090C12] border border-white/10 text-[11px] leading-relaxed font-mono text-[#CBD5E1] focus:outline-none focus:border-[#38BDF8]"
          />
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={built.included.length === 0}
              onClick={() => handleDownload('m3u')}
              className="min-h-[44px] inline-flex items-center gap-2 px-4 rounded-xl bg-[#38BDF8] hover:opacity-95 text-[#090C12] text-xs sm:text-sm font-semibold disabled:opacity-40"
            >
              <Download className="w-4 h-4" />
              <span>Descarcă .m3u</span>
            </button>

            <button
              type="button"
              disabled={built.included.length === 0}
              onClick={() => handleDownload('m3u8')}
              className="min-h-[44px] inline-flex items-center gap-2 px-3.5 rounded-xl bg-[#111622] border border-white/10 hover:border-[#38BDF8] text-[#F1F5F9] text-xs font-medium disabled:opacity-40"
            >
              <Download className="w-4 h-4 text-[#38BDF8]" />
              <span>Descarcă .m3u8</span>
            </button>

            <button
              type="button"
              disabled={built.included.length === 0}
              onClick={handleCopy}
              className="min-h-[44px] inline-flex items-center gap-2 px-3.5 rounded-xl bg-[#111622] border border-white/10 hover:border-[#38BDF8] text-[#F1F5F9] text-xs font-medium disabled:opacity-40"
            >
              {copied ? (
                <Check className="w-4 h-4 text-emerald-400" />
              ) : (
                <Copy className="w-4 h-4 text-[#38BDF8]" />
              )}
              <span>{copied ? 'Copiat' : 'Copiază tot'}</span>
            </button>
          </div>

          {isAdmin && built.included.length > 0 && (
            <button
              type="button"
              disabled={publishing}
              onClick={handlePublishToLiveTv}
              className="min-h-[44px] inline-flex items-center gap-2 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-50"
            >
              {publishing ? (
                <Upload className="w-4 h-4 animate-pulse" />
              ) : (
                <Tv className="w-4 h-4" />
              )}
              <span>{publishing ? 'Se publică...' : 'Publică în Live TV (Admin)'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
