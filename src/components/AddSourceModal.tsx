import React, { useState } from 'react';
import { CheckCircle2, FileText, Globe, KeyRound, Plus, Server, Tv, Upload, X } from 'lucide-react';
import { useMedia, type ImportSummary } from '@/contexts/MediaContext';

interface AddSourceModalProps {
  open: boolean;
  onClose: () => void;
}

type MethodTab = 'm3u_url' | 'm3u_file' | 'xtream' | 'manual';

export const AddSourceModal: React.FC<AddSourceModalProps> = ({ open, onClose }) => {
  const { addM3uSource, addXtreamSource, addManualChannel, addDemoSource, importProgress } = useMedia();
  const [tab, setTab] = useState<MethodTab>('m3u_url');
  const [name, setName] = useState('');
  const [m3uUrl, setM3uUrl] = useState('');
  const [m3uText, setM3uText] = useState('');
  const [xtreamServer, setXtreamServer] = useState('');
  const [xtreamUser, setXtreamUser] = useState('');
  const [xtreamPass, setXtreamPass] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualUrl, setManualUrl] = useState('');
  const [manualLogo, setManualLogo] = useState('');
  const [manualGroup, setManualGroup] = useState('Favorite');
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSummary(null);
    setBusy(true);
    try {
      if (tab === 'm3u_url') {
        if (!m3uUrl.trim()) throw new Error('Introdu URL-ul listei M3U/M3U8.');
        const res = await addM3uSource({ name: name || 'Listă M3U', url: m3uUrl.trim(), passphrase });
        setSummary(res);
      } else if (tab === 'm3u_file') {
        if (!m3uText.trim()) throw new Error('Încarcă un fișier sau lipește conținutul M3U.');
        const res = await addM3uSource({ name: name || 'Fișier M3U', rawText: m3uText, passphrase });
        setSummary(res);
      } else if (tab === 'xtream') {
        if (!xtreamServer.trim() || !xtreamUser.trim() || !xtreamPass.trim()) {
          throw new Error('Completează serverul, utilizatorul și parola Xtream.');
        }
        const res = await addXtreamSource({
          name: name || 'Cont Xtream',
          creds: { server: xtreamServer.trim(), username: xtreamUser.trim(), password: xtreamPass },
          passphrase,
        });
        setSummary(res);
      } else if (tab === 'manual') {
        if (!manualName.trim() || !manualUrl.trim()) {
          throw new Error('Completează numele și URL-ul canalului.');
        }
        await addManualChannel({
          name: manualName,
          url: manualUrl,
          logo: manualLogo,
          group: manualGroup,
        });
        setSummary({ channels: 1, movies: 0, series: 0, duplicates: 0 });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Eroare la import.');
    } finally {
      setBusy(false);
    }
  };

  const handleDemo = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await addDemoSource();
      setSummary(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Eroare la încărcarea listei Demo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[95] bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-5 my-8">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-semibold">Adaugă listă sau canal</h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              SilTV este doar un player. Folosește exclusiv surse la care ai drept de acces.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Închide" className="p-2 rounded-xl hover:bg-white/5">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 4 Method Tabs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[
            { id: 'm3u_url', label: 'M3U din URL', icon: Globe },
            { id: 'm3u_file', label: 'Fișier / Text', icon: FileText },
            { id: 'xtream', label: 'Xtream Codes', icon: Server },
            { id: 'manual', label: 'Canal manual', icon: Tv },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id as MethodTab);
                  setError(null);
                  setSummary(null);
                }}
                className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-medium border transition-colors ${
                  active
                    ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                    : 'bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {tab !== 'manual' && (
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Numele listei
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="ex. Lista mea principală"
                className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm"
              />
            </div>
          )}

          {tab === 'm3u_url' && (
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                URL playlist M3U / M3U8
              </label>
              <input
                type="url"
                value={m3uUrl}
                onChange={(e) => setM3uUrl(e.target.value)}
                placeholder="https://exemplu.ro/lista.m3u"
                className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm"
              />
            </div>
          )}

          {tab === 'm3u_file' && (
            <div className="space-y-3">
              <label className="flex items-center justify-center gap-2 h-20 rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-card)] cursor-pointer hover:border-[var(--accent)] text-sm text-[var(--text-secondary)]">
                <Upload className="w-4 h-4" />
                <span>Încarcă fișier .m3u / .m3u8</span>
                <input
                  type="file"
                  accept=".m3u,.m3u8,.txt"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      setM3uText(await f.text());
                      if (!name) setName(f.name.replace(/\.(m3u8?|txt)$/i, ''));
                    }
                  }}
                />
              </label>
              <textarea
                rows={5}
                value={m3uText}
                onChange={(e) => setM3uText(e.target.value)}
                placeholder="#EXTM3U&#10;#EXTINF:-1,Canal Test&#10;https://..."
                className="w-full p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs font-mono"
              />
            </div>
          )}

          {tab === 'xtream' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Server URL (cu http:// sau https://)
                </label>
                <input
                  type="url"
                  value={xtreamServer}
                  onChange={(e) => setXtreamServer(e.target.value)}
                  placeholder="http://server.exemplu.ro:8080"
                  className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Utilizator
                </label>
                <input
                  type="text"
                  value={xtreamUser}
                  onChange={(e) => setXtreamUser(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Parolă
                </label>
                <input
                  type="password"
                  value={xtreamPass}
                  onChange={(e) => setXtreamPass(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm"
                />
              </div>
            </div>
          )}

          {tab === 'manual' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Nume canal
                </label>
                <input
                  type="text"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Grup / Categorie
                </label>
                <input
                  type="text"
                  value={manualGroup}
                  onChange={(e) => setManualGroup(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  URL stream
                </label>
                <input
                  type="url"
                  value={manualUrl}
                  onChange={(e) => setManualUrl(e.target.value)}
                  placeholder="https://.../stream.m3u8"
                  className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  URL logo (opțional)
                </label>
                <input
                  type="url"
                  value={manualLogo}
                  onChange={(e) => setManualLogo(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm"
                />
              </div>
            </div>
          )}

          {(tab === 'm3u_url' || tab === 'xtream') && (
            <div className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
              <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                <KeyRound className="w-3.5 h-3.5" />
                Frază secretă pentru criptare în cont (opțional)
              </label>
              <input
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Lasă gol pentru sincronizare standard"
                className="w-full h-9 px-3 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs"
              />
            </div>
          )}

          {importProgress !== null && (
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-[var(--text-secondary)]">
                <span>Se procesează lista în fundal...</span>
                <span className="tabular-nums">{importProgress}%</span>
              </div>
              <div className="h-2 rounded-full bg-[var(--bg-card)] overflow-hidden">
                <div
                  className="h-full bg-[var(--accent)] transition-all"
                  style={{ width: `${importProgress}%` }}
                />
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-400">
              {error}
            </div>
          )}

          {summary && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-[#34D399] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                Am importat {summary.channels} canale, {summary.movies} filme, {summary.series} seriale; au fost ignorate {summary.duplicates} duplicate.
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleDemo}
              className="px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Încarcă lista Demo (publică)
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-[var(--border-subtle)] text-sm"
              >
                Închide
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-sm font-medium disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                {busy ? 'Se importă...' : 'Importă sursa'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
