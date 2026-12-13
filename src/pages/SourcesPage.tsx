import React, { useState } from 'react';
import { Download, Edit3, Plus, RefreshCw, Server, Trash2, Upload } from 'lucide-react';
import { Header } from '@/components/Header';
import { AddSourceModal } from '@/components/AddSourceModal';
import { useMedia } from '@/contexts/MediaContext';
import { exportChannelsToM3u } from '@/lib/m3uParser';
import type { PlaylistSource } from '@/types/siltv';

export const SourcesPage: React.FC = () => {
  const {
    sources,
    activeSourceId,
    setActiveSourceId,
    channels,
    movies,
    refreshSource,
    renameSource,
    deleteSource,
    exportBackupJson,
    importBackupJson,
  } = useMedia();

  const [addOpen, setAddOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [promptSource, setPromptSource] = useState<PlaylistSource | null>(null);
  const [promptPassphrase, setPromptPassphrase] = useState('');

  const runRefresh = async (src: PlaylistSource, passphrase?: string) => {
    setBusyId(src.id);
    setMessage(null);
    try {
      const res = await refreshSource(src, passphrase);
      setMessage(
        `Actualizat "${src.name}": ${res.channels} ${res.channels === 1 ? 'canal' : 'canale'}, ${res.movies} ${res.movies === 1 ? 'film' : 'filme'}, ${res.series} ${res.series === 1 ? 'serial' : 'seriale'}.`
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Eroare la actualizare.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRefresh = async (src: PlaylistSource) => {
    if (src.isEncrypted) {
      setPromptPassphrase('');
      setPromptSource(src);
      return;
    }
    await runRefresh(src);
  };

  
  const refreshableSources = sources.filter(
    (s) => (s.type === 'm3u_url' || s.type === 'xtream') && !s.isEncrypted
  );

  const handleRefreshAll = async () => {
    if (refreshingAll || refreshableSources.length === 0) return;
    setRefreshingAll(true);
    setMessage(null);
    let ok = 0;
    let failed = 0;
    for (const src of refreshableSources) {
      setBusyId(src.id);
      try {
        await refreshSource(src);
        ok++;
      } catch {
        failed++;
      }
    }
    setBusyId(null);
    setRefreshingAll(false);
    setMessage(
      failed === 0
        ? `Actualizate cu succes ${ok} ${ok === 1 ? 'listă' : 'liste'}.`
        : `Actualizate ${ok} liste, ${failed} cu eroare.`
    );
  };

  const handleExportM3u = () => {
    const content = `${exportChannelsToM3u(channels, movies)}\n`;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = `siltv-export-${new Date().toISOString().slice(0, 10)}.m3u`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  };

  const handleExportJson = () => {
    const content = exportBackupJson();
    const blob = new Blob([content], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `siltv-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };

  return (
    <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col">
      <Header />

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 pt-5 pb-24 lg:py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold">Sursele mele (Liste IPTV)</h1>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Comută rapid între liste, redenumește, actualizează sau exportă backup complet.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportM3u}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs font-medium"
            >
              <Download className="w-3.5 h-3.5" />
              Export .m3u
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs font-medium"
            >
              <Download className="w-3.5 h-3.5" />
              Backup JSON
            </button>
            <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs font-medium cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Import JSON
              <input
                type="file"
                accept=".json"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  try {
                    await importBackupJson(await f.text());
                    setMessage('Backup JSON restaurat cu succes.');
                  } catch (err) {
                    setMessage(err instanceof Error ? err.message : 'Fișier JSON invalid.');
                  }
                }}
              />
            </label>
            {refreshableSources.length > 0 && (
              <button
                type="button"
                disabled={refreshingAll || busyId !== null}
                onClick={handleRefreshAll}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[var(--accent)] disabled:opacity-50 text-xs font-medium transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingAll ? 'animate-spin' : ''}`} />
                {refreshingAll ? 'Se actualizează...' : 'Actualizează toate'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-medium"
            >
              <Plus className="w-4 h-4" />
              Adaugă listă
            </button>
          </div>
        </div>

        {message && (
          <div className="p-3.5 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs">
            {message}
          </div>
        )}

        {/* Quick Source Switcher */}
        {sources.length >= 4 && (
          <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveSourceId('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium border ${
              activeSourceId === 'all'
                ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                : 'bg-[var(--bg-panel)] border-[var(--border-subtle)]'
            }`}
          >
            Toate sursele
          </button>
          {sources.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setActiveSourceId(s.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border ${
                activeSourceId === s.id
                  ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                  : 'bg-[var(--bg-panel)] border-[var(--border-subtle)]'
              }`}
            >
              {s.name}
            </button>
          ))}
        </div>
        )}

        <div className="space-y-3">
          {sources.length === 0 ? (
            <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-8 text-center text-sm text-[var(--text-secondary)]">
              Nu ai nicio listă salvată încă. Apasă „Adaugă listă” pentru a începe.
            </div>
          ) : (
            sources.map((src) => (
              <div
                key={src.id}
                className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  {editingId === src.id ? (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (editName.trim()) await renameSource(src.id, editName);
                        setEditingId(null);
                      }}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="h-8 px-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm"
                      />
                      <button type="submit" className="px-3 py-1 rounded-lg bg-[var(--accent)] text-white text-xs">
                        Salvează
                      </button>
                    </form>
                  ) : (
                    <div className="flex items-center gap-2">
                      <Server className="w-4 h-4 text-[var(--accent)] shrink-0" />
                      <span title="Sursă activă" className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                      <h2 className="text-base font-semibold truncate">{src.name}</h2>
                      <span className="text-xs text-[var(--text-secondary)]">· {src.type}</span>
                      {src.isEncrypted && (
                        <span className="text-xs text-[#34D399]">· Criptat</span>
                      )}
                    </div>
                  )}

                  <div className="text-xs text-[var(--text-secondary)] tabular-nums">
                    {src.liveCount} {(src.liveCount) === 1 ? 'canal' : 'canale'} · {src.movieCount} {(src.movieCount) === 1 ? 'film' : 'filme'} · {src.seriesCount} {(src.seriesCount) === 1 ? 'serial' : 'seriale'} · Actualizat{' '}
                    {src.lastRefreshedAt
                      ? new Date(src.lastRefreshedAt).toLocaleString('ro-RO')
                      : '-'}
                  </div>

                  {src.accountInfo && (
                    <div className="text-xs text-[var(--text-secondary)] tabular-nums">
                      Status Xtream: {src.accountInfo.status} · Conexiuni: {src.accountInfo.activeCons || '0'}/
                      {src.accountInfo.maxCons || '1'}
                      {src.accountInfo.expDate
                        ? ` · Expiră: ${new Date(Number(src.accountInfo.expDate) * 1000).toLocaleDateString('ro-RO')}`
                        : ''}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(src.id);
                      setEditName(src.name);
                    }}
                    className="p-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[var(--accent)]"
                    title="Redenumește"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  {(src.type === 'm3u_url' || src.type === 'xtream') && (
                    <button
                      type="button"
                      disabled={busyId === src.id}
                      onClick={() => handleRefresh(src)}
                      className="p-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[var(--accent)]"
                      title="Reîmprospătează"
                    >
                      <RefreshCw className={`w-4 h-4 ${busyId === src.id ? 'animate-spin' : ''}`} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => deleteSource(src.id)}
                    className="p-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-red-500 text-red-400"
                    title="Șterge lista"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </main>

      <AddSourceModal open={addOpen} onClose={() => setAddOpen(false)} />

      {promptSource && (
        <div className="fixed inset-0 z-[95] bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const target = promptSource;
              const pass = promptPassphrase.trim();
              setPromptSource(null);
              if (target && pass) {
                await runRefresh(target, pass);
              }
            }}
            className="w-full max-w-sm bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4"
          >
            <h3 className="text-base font-semibold">Decriptare sursă „{promptSource.name}”</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Introdu fraza secretă setată la import pentru a decripta URL-ul / datele Xtream.
            </p>
            <input
              type="password"
              autoFocus
              value={promptPassphrase}
              onChange={(e) => setPromptPassphrase(e.target.value)}
              placeholder="Frază secretă..."
              className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPromptSource(null)}
                className="px-4 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
              >
                Anulează
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-medium"
              >
                Actualizează
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
