import React, { useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import type { AuthPublicConfig, FeaturesConfig, LimitsConfig } from '@/types/siltv';

export const AdminAuthSection: React.FC<{
  draft: AuthPublicConfig;
  onChange: (next: AuthPublicConfig) => void;
  onOpenSmtpTab?: () => void;
}> = ({ draft, onChange, onOpenSmtpTab }) => {
  const { getIdToken } = useAuth();
  const [turnstileSecretInput, setTurnstileSecretInput] = useState('');
  const [secretMsg, setSecretMsg] = useState<string | null>(null);

  const saveTurnstileSecret = async () => {
    setSecretMsg(null);
    const token = await getIdToken();
    const res = await fetch('/api/admin/secrets/update', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        turnstileSecretKey: turnstileSecretInput,
      }),
    });
    const json = await res.json();
    setTurnstileSecretInput('');
    setSecretMsg(json.message || json.error);
  };

  return (
    <div className="space-y-6 text-xs">
      <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
        <h2 className="text-base font-semibold">Metode autentificare și anti-roboți</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {[
            { key: 'googleEnabled', label: 'Autentificare Google' },
            { key: 'emailPasswordEnabled', label: 'Email + Parolă' },
            { key: 'registrationEnabled', label: 'Permite înregistrări noi' },
            { key: 'requireEmailVerification', label: 'Verificare email obligatorie' },
            { key: 'turnstileEnabled', label: 'Cloudflare Turnstile activ' },
          ].map((item) => (
            <label
              key={item.key}
              className="flex items-center justify-between p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
            >
              <span>{item.label}</span>
              <input
                type="checkbox"
                checked={Boolean(draft[item.key as keyof AuthPublicConfig])}
                onChange={(e) => onChange({ ...draft, [item.key]: e.target.checked })}
              />
            </label>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[var(--text-secondary)] mb-1">Lungime minimă parolă</label>
            <input
              type="number"
              min={6}
              max={32}
              value={draft.minPasswordLength}
              onChange={(e) => onChange({ ...draft, minPasswordLength: Number(e.target.value) || 8 })}
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[var(--text-secondary)] mb-1">Încercări max/oră per IP</label>
            <input
              type="number"
              min={1}
              max={100}
              value={draft.maxLoginAttemptsPerHour}
              onChange={(e) =>
                onChange({ ...draft, maxLoginAttemptsPerHour: Number(e.target.value) || 5 })
              }
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[var(--text-secondary)] mb-1">Turnstile Site Key (public)</label>
            <input
              type="text"
              value={draft.turnstileSiteKey}
              onChange={(e) => onChange({ ...draft, turnstileSiteKey: e.target.value })}
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-[var(--text-secondary)] mb-1">
              Domenii email temporare blocate (câte unul pe linie)
            </label>
            <textarea
              rows={4}
              value={(draft.disposableDomains || []).join('\n')}
              onChange={(e) =>
                onChange({
                  ...draft,
                  disposableDomains: e.target.value
                    .split('\n')
                    .map((s) => s.trim().toLowerCase())
                    .filter(Boolean),
                })
              }
              className="w-full p-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] font-mono"
            />
          </div>
          <div>
            <label className="block text-[var(--text-secondary)] mb-1">
              IP-uri blocate (câte unul pe linie)
            </label>
            <textarea
              rows={4}
              value={(draft.blockedIps || []).join('\n')}
              onChange={(e) =>
                onChange({
                  ...draft,
                  blockedIps: e.target.value
                    .split('\n')
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
              className="w-full p-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] font-mono"
            />
          </div>
        </div>
      </div>

      {/* Server-only Turnstile Secret & SMTP shortcut */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold">Cheie secretă Cloudflare Turnstile (server-only)</h2>
          {onOpenSmtpTab && (
            <button
              type="button"
              onClick={onOpenSmtpTab}
              className="px-3 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[var(--accent)] font-medium"
            >
              Configurează serverul SMTP →
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-3">
          <input
            type="password"
            value={turnstileSecretInput}
            onChange={(e) => setTurnstileSecretInput(e.target.value)}
            placeholder="Turnstile Secret Key nou..."
            className="flex-1 min-w-[240px] h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
          />
          <button
            type="button"
            onClick={saveTurnstileSecret}
            className="px-4 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] font-medium hover:border-[var(--accent)]"
          >
            Actualizează cheia Turnstile
          </button>
        </div>
        {secretMsg && <p className="text-[#34D399]">{secretMsg}</p>}
      </div>
    </div>
  );
};

export const AdminFeaturesSection: React.FC<{
  featuresDraft: FeaturesConfig;
  onChangeFeatures: (next: FeaturesConfig) => void;
  limitsDraft: LimitsConfig;
  onChangeLimits: (next: LimitsConfig) => void;
}> = ({ featuresDraft, onChangeFeatures, limitsDraft, onChangeLimits }) => {
  const featureItems: Array<{ key: keyof FeaturesConfig; label: string }> = [
    { key: 'liveTv', label: 'Live TV' },
    { key: 'movies', label: 'Filme' },
    { key: 'series', label: 'Seriale' },
    { key: 'epg', label: 'Ghid TV (EPG)' },
    { key: 'catchup', label: 'Catch-up / Arhivă' },
    { key: 'proxy', label: 'Proxy server' },
    { key: 'parentalControl', label: 'Control parental' },
    { key: 'multiProfile', label: 'Profile multiple' },
    { key: 'listSync', label: 'Sincronizare liste în cont' },
  ];

  return (
    <div className="space-y-6 text-xs">
      <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
        <h2 className="text-base font-semibold">Comutatoare funcții</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {featureItems.map((item) => (
            <label
              key={item.key}
              className="flex items-center justify-between p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
            >
              <span>{item.label}</span>
              <input
                type="checkbox"
                checked={Boolean(featuresDraft[item.key])}
                onChange={(e) =>
                  onChangeFeatures({ ...featuresDraft, [item.key]: e.target.checked })
                }
              />
            </label>
          ))}
        </div>

        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 space-y-2">
          <label className="flex items-center justify-between font-semibold text-red-400">
            <span>Mod mentenanță (blochează utilizatorii; adminii pot intra)</span>
            <input
              type="checkbox"
              checked={featuresDraft.maintenanceMode}
              onChange={(e) =>
                onChangeFeatures({ ...featuresDraft, maintenanceMode: e.target.checked })
              }
            />
          </label>
          <input
            type="text"
            value={featuresDraft.maintenanceMessage}
            onChange={(e) =>
              onChangeFeatures({ ...featuresDraft, maintenanceMessage: e.target.value })
            }
            className="w-full h-9 px-3 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
          />
        </div>
      </div>

      <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
        <h2 className="text-base font-semibold">Limite și reguli Proxy</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[var(--text-secondary)] mb-1">Max liste per cont</label>
            <input
              type="number"
              value={limitsDraft.maxListsPerUser}
              onChange={(e) =>
                onChangeLimits({ ...limitsDraft, maxListsPerUser: Number(e.target.value) || 20 })
              }
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[var(--text-secondary)] mb-1">Max canale per cont</label>
            <input
              type="number"
              value={limitsDraft.maxChannelsPerUser}
              onChange={(e) =>
                onChangeLimits({
                  ...limitsDraft,
                  maxChannelsPerUser: Number(e.target.value) || 100000,
                })
              }
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[var(--text-secondary)] mb-1">Cereri proxy / min per user</label>
            <input
              type="number"
              value={limitsDraft.proxyRequestsPerMinute}
              onChange={(e) =>
                onChangeLimits({
                  ...limitsDraft,
                  proxyRequestsPerMinute: Number(e.target.value) || 180,
                })
              }
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[var(--text-secondary)] mb-1">Dimensiune max răspuns non-video (MB)</label>
            <input
              type="number"
              value={Math.round(limitsDraft.proxyMaxBytes / (1024 * 1024))}
              onChange={(e) =>
                onChangeLimits({
                  ...limitsDraft,
                  proxyMaxBytes: (Number(e.target.value) || 25) * 1024 * 1024,
                })
              }
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[var(--text-secondary)] mb-1">Timeout proxy (ms)</label>
            <input
              type="number"
              value={limitsDraft.proxyTimeoutMs}
              onChange={(e) =>
                onChangeLimits({ ...limitsDraft, proxyTimeoutMs: Number(e.target.value) || 15000 })
              }
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[var(--text-secondary)] mb-1">User-Agent proxy</label>
            <input
              type="text"
              value={limitsDraft.proxyUserAgent}
              onChange={(e) => onChangeLimits({ ...limitsDraft, proxyUserAgent: e.target.value })}
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-[var(--text-secondary)] mb-1">
              Domenii permise proxy (gol = toate publice)
            </label>
            <textarea
              rows={3}
              value={(limitsDraft.proxyAllowedDomains || []).join('\n')}
              onChange={(e) =>
                onChangeLimits({
                  ...limitsDraft,
                  proxyAllowedDomains: e.target.value
                    .split('\n')
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
              className="w-full p-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] font-mono"
            />
          </div>
          <div>
            <label className="block text-[var(--text-secondary)] mb-1">Domenii blocate proxy</label>
            <textarea
              rows={3}
              value={(limitsDraft.proxyBlockedDomains || []).join('\n')}
              onChange={(e) =>
                onChangeLimits({
                  ...limitsDraft,
                  proxyBlockedDomains: e.target.value
                    .split('\n')
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
              className="w-full p-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] font-mono"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
