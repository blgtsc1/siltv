import React, { useCallback, useEffect, useState } from 'react';
import { Ban, RefreshCw, ShieldAlert, Trash2, Plus, Globe } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';

interface BlockedIpEntry {
  ip: string;
  reason?: string;
  blockedAt: number;
  blockedBy?: string;
}

interface AdminIpBlockSectionProps {
  onNotify?: (msg: string) => void;
}

export const AdminIpBlockSection: React.FC<AdminIpBlockSectionProps> = ({ onNotify }) => {
  const { getIdToken } = useAuth();
  const [items, setItems] = useState<BlockedIpEntry[]>([]);
  const [yourIp, setYourIp] = useState('');
  const [ipInput, setIpInput] = useState('');
  const [reasonInput, setReasonInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [removingIp, setRemovingIp] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Lipsă token de autentificare.');
      const res = await fetch('/api/admin/blocked-ips', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Nu am putut încărca lista de IP-uri.');
      setItems(Array.isArray(data.items) ? data.items : []);
      setYourIp(data.yourIp || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Eroare la încărcarea listei.');
    } finally {
      setLoading(false);
    }
  }, [getIdToken]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanIp = ipInput.trim();
    if (!cleanIp) return;
    setSubmitting(true);
    setError(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Lipsă token de autentificare.');
      const res = await fetch('/api/admin/blocked-ips', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ ip: cleanIp, reason: reasonInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Nu am putut bloca IP-ul.');
      setItems(Array.isArray(data.items) ? data.items : []);
      setIpInput('');
      setReasonInput('');
      onNotify?.(`IP-ul ${cleanIp} a fost blocat (403 Forbidden).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Eroare la blocarea IP-ului.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemove = async (ip: string) => {
    setRemovingIp(ip);
    setError(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Lipsă token de autentificare.');
      const res = await fetch('/api/admin/blocked-ips/remove', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ ip }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Nu am putut debloca IP-ul.');
      setItems(Array.isArray(data.items) ? data.items : []);
      onNotify?.(`IP-ul ${ip} a fost deblocat.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Eroare la deblocare.');
    } finally {
      setRemovingIp(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center">
              <Ban className="w-4 h-4 text-red-400" />
            </div>
            <div>
              <h2 className="text-lg font-semibold">Blocare IP-uri ({items.length})</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Blochează instant accesul pe tot site-ul, API și stream-uri (403 Forbidden + sincronizare Nginx).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {yourIp && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
                <Globe className="w-3.5 h-3.5 text-emerald-400" />
                IP-ul tău: <strong className="font-mono text-[var(--text-primary)]">{yourIp}</strong>
              </span>
            )}
            <button
              type="button"
              onClick={loadList}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-xs font-medium transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Reîncarcă
            </button>
          </div>
        </div>

        <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
          <div className="sm:col-span-4">
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Adresă IP (IPv4 / IPv6)</label>
            <input
              type="text"
              required
              value={ipInput}
              onChange={(e) => setIpInput(e.target.value)}
              placeholder="ex: 203.0.113.42"
              className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] focus:border-[var(--accent)] focus:outline-none text-sm font-mono"
            />
          </div>
          <div className="sm:col-span-5">
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Motiv (opțional)</label>
            <input
              type="text"
              value={reasonInput}
              onChange={(e) => setReasonInput(e.target.value)}
              placeholder="ex: Abuz, spam, scanare..."
              className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] focus:border-[var(--accent)] focus:outline-none text-sm"
            />
          </div>
          <div className="sm:col-span-3 flex items-end">
            <button
              type="submit"
              disabled={submitting || !ipInput.trim()}
              className="w-full h-10 px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              {submitting ? 'Se blochează...' : 'Blochează IP'}
            </button>
          </div>
        </form>

        {error && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>

      <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5">
        <h3 className="text-sm font-semibold mb-3">IP-uri blocate activ</h3>
        {items.length === 0 ? (
          <div className="text-center py-8 text-sm text-[var(--text-secondary)] border border-dashed border-[var(--border-subtle)] rounded-xl">
            Nu există niciun IP blocat momentan.
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {items.map((entry) => (
              <div
                key={entry.ip}
                className="py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-red-300">{entry.ip}</span>
                    {entry.reason && (
                      <span className="px-2 py-0.5 rounded-md bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
                        {entry.reason}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                    Blocat la {new Date(entry.blockedAt).toLocaleString('ro-RO')}
                    {entry.blockedBy ? ` · de ${entry.blockedBy}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemove(entry.ip)}
                  disabled={removingIp === entry.ip}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-emerald-500/60 hover:text-emerald-300 text-xs font-medium transition-colors disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {removingIp === entry.ip ? 'Se deblochează...' : 'Deblochează'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
