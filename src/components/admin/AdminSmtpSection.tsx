import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCircle2, Eye, EyeOff, Mail, Send, Trash2, AlertCircle, Save } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import type { AuthPublicConfig } from '@/types/siltv';

interface SmtpStatusResponse {
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpFrom: string;
  hasSmtpPass: boolean;
  smtpConfigured: boolean;
}

interface Props {
  draft: AuthPublicConfig;
  onChange: (next: AuthPublicConfig) => void;
  onSaveTemplates: () => Promise<void>;
  savingTemplates: boolean;
}

export const AdminSmtpSection: React.FC<Props> = ({
  draft,
  onChange,
  onSaveTemplates,
  savingTemplates,
}) => {
  const { firebaseUser, getIdToken } = useAuth();

  const [loadingStatus, setLoadingStatus] = useState(true);
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [hasSmtpPass, setHasSmtpPass] = useState(false);

  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState<number>(587);
  const [smtpSecure, setSmtpSecure] = useState(false);
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [smtpFrom, setSmtpFrom] = useState('');
  const [showPass, setShowPass] = useState(false);

  const [savingSmtp, setSavingSmtp] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [smtpFeedback, setSmtpFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [testTo, setTestTo] = useState(firebaseUser?.email || '');
  const [testSubject, setTestSubject] = useState('Test SMTP SilTV');
  const [testBody, setTestBody] = useState(
    'Acesta este un mesaj de test trimis din Panoul de Administrare SilTV.'
  );
  const [sendingTest, setSendingTest] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [alertTarget, setAlertTarget] = useState<'all' | 'active' | 'pending' | 'suspended' | 'specific'>('all');
  const [alertSpecificEmails, setAlertSpecificEmails] = useState('');
  const [alertSeverity, setAlertSeverity] = useState<'info' | 'warning' | 'maintenance' | 'billing'>('info');
  const [alertSubject, setAlertSubject] = useState('');
  const [alertMessage, setAlertMessage] = useState('');
  const [sendingAlert, setSendingAlert] = useState(false);
  const [alertFeedback, setAlertFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!testTo && firebaseUser?.email) {
      setTestTo(firebaseUser.email);
    }
  }, [firebaseUser?.email, testTo]);

  const loadSmtpStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const token = await getIdToken();
      const res = await fetch('/api/admin/secrets/status', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        const data = (await res.json()) as SmtpStatusResponse;
        setSmtpHost(data.smtpHost || '');
        setSmtpPort(Number(data.smtpPort) || 587);
        setSmtpSecure(Boolean(data.smtpSecure));
        setSmtpUser(data.smtpUser || '');
        setSmtpFrom(data.smtpFrom || '');
        setHasSmtpPass(Boolean(data.hasSmtpPass));
        setSmtpConfigured(Boolean(data.smtpConfigured));
      }
    } catch {
      // ignore
    } finally {
      setLoadingStatus(false);
    }
  }, [getIdToken]);

  useEffect(() => {
    loadSmtpStatus();
  }, [loadSmtpStatus]);

  const handleSaveSmtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSmtp(true);
    setSmtpFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch('/api/admin/secrets/update', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          smtpHost: smtpHost.trim(),
          smtpPort: Number(smtpPort) || 587,
          smtpSecure,
          smtpUser: smtpUser.trim(),
          smtpPass,
          smtpFrom: smtpFrom.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setSmtpFeedback({ ok: false, text: json.error || 'Eroare la salvarea SMTP.' });
        return;
      }
      if (json.status) {
        setSmtpHost(json.status.smtpHost || '');
        setSmtpPort(Number(json.status.smtpPort) || 587);
        setSmtpSecure(Boolean(json.status.smtpSecure));
        setSmtpUser(json.status.smtpUser || '');
        setSmtpFrom(json.status.smtpFrom || '');
        setHasSmtpPass(Boolean(json.status.hasSmtpPass));
        setSmtpConfigured(Boolean(json.status.smtpConfigured));
      }
      setSmtpPass('');
      setSmtpFeedback({
        ok: true,
        text: json.message || 'Setările SMTP au fost salvate pe server.',
      });
    } catch (err) {
      setSmtpFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Eroare de rețea la salvarea SMTP.',
      });
    } finally {
      setSavingSmtp(false);
    }
  };

  const handleClearSmtp = async () => {
    setSavingSmtp(true);
    setSmtpFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch('/api/admin/secrets/update', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ clearSmtp: true }),
      });
      const json = await res.json();
      if (res.ok) {
        setSmtpHost('');
        setSmtpPort(587);
        setSmtpSecure(false);
        setSmtpUser('');
        setSmtpPass('');
        setSmtpFrom('');
        setHasSmtpPass(false);
        setSmtpConfigured(false);
        setConfirmClear(false);
        setSmtpFeedback({ ok: true, text: json.message || 'Configurația SMTP a fost ștearsă.' });
      } else {
        setSmtpFeedback({ ok: false, text: json.error || 'Nu s-a putut șterge configurația SMTP.' });
      }
    } finally {
      setSavingSmtp(false);
    }
  };

  const sendTestEmail = async (overrideSubject?: string, overrideBody?: string) => {
    setSendingTest(true);
    setTestFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch('/api/admin/test-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          to: testTo.trim() || firebaseUser?.email || '',
          subject: overrideSubject ?? testSubject,
          body: overrideBody ?? testBody,
        }),
      });
      const json = await res.json();
      setTestFeedback({
        ok: Boolean(res.ok && json.ok),
        text: json.message || json.error || 'Răspuns necunoscut de la server.',
      });
    } catch (err) {
      setTestFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Eroare la trimiterea emailului de test.',
      });
    } finally {
      setSendingTest(false);
    }
  };

  const handleSendSystemAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingAlert(true);
    setAlertFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch('/api/admin/alerts/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          target: alertTarget,
          emails: alertTarget === 'specific' ? alertSpecificEmails : [],
          severity: alertSeverity,
          subject: alertSubject.trim(),
          message: alertMessage.trim(),
        }),
      });
      const json = await res.json();
      setAlertFeedback({
        ok: Boolean(res.ok && json.ok),
        text: json.message || json.error || 'Răspuns necunoscut de la server.',
      });
      if (res.ok && json.ok) {
        setAlertSubject('');
        setAlertMessage('');
      }
    } catch (err) {
      setAlertFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Eroare la trimiterea alertei de sistem.',
      });
    } finally {
      setSendingAlert(false);
    }
  };

  return (
    <div className="space-y-6 text-xs">
      {/* Status Banner */}
      <div
        className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${
          smtpConfigured
            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
            : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
        }`}
      >
        <div className="flex items-center gap-2.5">
          {smtpConfigured ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <div>
            <div className="font-semibold text-sm">
              {loadingStatus
                ? 'Se verifică starea SMTP...'
                : smtpConfigured
                ? `Server SMTP configurat: ${smtpHost}:${smtpPort}`
                : 'Server SMTP neconfigurat'}
            </div>
            <div className="opacity-85">
              {smtpConfigured
                ? `Mod conexiune: ${smtpSecure ? 'SSL/TLS' : 'STARTTLS'} · Expeditor: ${
                    smtpFrom || smtpUser || 'implicit'
                  }`
                : 'Adaugă datele serverului SMTP mai jos pentru a trimite automat notificări la aprobare/respingere.'}
            </div>
          </div>
        </div>
      </div>

      {/* SMTP Configuration Form */}
      <form
        onSubmit={handleSaveSmtp}
        className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Mail className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="text-base font-semibold">Setări server SMTP</h2>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setSmtpHost('mail.siltv.eu');
                setSmtpPort(465);
                setSmtpSecure(true);
                setSmtpUser('admin@siltv.eu');
                setSmtpFrom('SilTV <admin@siltv.eu>');
              }}
              className="px-2.5 py-1 rounded-lg bg-[var(--accent)]/15 border border-[var(--accent)]/40 text-[var(--accent)] hover:bg-[var(--accent)]/25 font-medium"
            >
              SilTV Mail (465)
            </button>
            <button
              type="button"
              onClick={() => {
                setSmtpHost('smtp.gmail.com');
                setSmtpPort(587);
                setSmtpSecure(false);
              }}
              className="px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[var(--accent)]"
            >
              Gmail (587)
            </button>
            <button
              type="button"
              onClick={() => {
                setSmtpHost('smtp.office365.com');
                setSmtpPort(587);
                setSmtpSecure(false);
              }}
              className="px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[var(--accent)]"
            >
              Outlook (587)
            </button>
            <button
              type="button"
              onClick={() => {
                setSmtpPort(465);
                setSmtpSecure(true);
              }}
              className="px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[var(--accent)]"
            >
              SSL/TLS (465)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="sm:col-span-2 lg:col-span-2">
            <label className="block text-[var(--text-secondary)] mb-1">Server SMTP (Host)</label>
            <input
              type="text"
              value={smtpHost}
              onChange={(e) => setSmtpHost(e.target.value)}
              placeholder="ex: smtp.gmail.com sau mail.domeniu.ro"
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
            />
          </div>

          <div>
            <label className="block text-[var(--text-secondary)] mb-1">Port SMTP</label>
            <input
              type="number"
              min={1}
              max={65535}
              value={smtpPort}
              onChange={(e) => {
                const p = Number(e.target.value) || 587;
                setSmtpPort(p);
                if (p === 465) setSmtpSecure(true);
              }}
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] tabular-nums"
            />
          </div>

          <div>
            <label className="block text-[var(--text-secondary)] mb-1">Utilizator SMTP</label>
            <input
              type="text"
              value={smtpUser}
              onChange={(e) => setSmtpUser(e.target.value)}
              placeholder="ex: notificari@domeniu.ro"
              autoComplete="off"
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
            />
          </div>

          <div>
            <label className="block text-[var(--text-secondary)] mb-1">
              Parolă SMTP {hasSmtpPass ? '(salvată pe server)' : ''}
            </label>
            <div className="relative">
              <input
                type={showPass ? 'text' : 'password'}
                value={smtpPass}
                onChange={(e) => setSmtpPass(e.target.value)}
                placeholder={
                  hasSmtpPass ? 'Lasă gol pentru a păstra parola curentă' : 'Introdu parola SMTP...'
                }
                autoComplete="new-password"
                className="w-full h-9 pl-3 pr-9 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-2.5 top-2.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                aria-label={showPass ? 'Ascunde parola' : 'Arată parola'}
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[var(--text-secondary)] mb-1">Adresă expeditor (From)</label>
            <input
              type="text"
              value={smtpFrom}
              onChange={(e) => setSmtpFrom(e.target.value)}
              placeholder="SilTV <noreply@domeniu.ro>"
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
            />
          </div>
        </div>

        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={smtpSecure}
            onChange={(e) => setSmtpSecure(e.target.checked)}
          />
          <span>Conexiune securizată SSL/TLS directă (recomandat pentru portul 465; debifat = STARTTLS pe 587)</span>
        </label>

        {smtpFeedback && (
          <div
            className={`p-3 rounded-xl border ${
              smtpFeedback.ok
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            {smtpFeedback.text}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="submit"
            disabled={savingSmtp}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] text-white font-medium disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {savingSmtp ? 'Se salvează...' : 'Salvează setările SMTP'}
          </button>

          {smtpConfigured && (
            <div>
              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Șterge configurarea SMTP
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="text-[var(--text-secondary)]">Sigur ștergi SMTP?</span>
                  <button
                    type="button"
                    onClick={handleClearSmtp}
                    className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-medium"
                  >
                    Da, șterge
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="px-3 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                  >
                    Anulează
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </form>

      {/* Send Test Email */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Send className="w-4 h-4 text-[var(--accent)]" />
          <h2 className="text-base font-semibold">Testează trimiterea SMTP</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[var(--text-secondary)] mb-1">Email destinatar</label>
            <input
              type="email"
              value={testTo}
              onChange={(e) => setTestTo(e.target.value)}
              placeholder="adresa@exemplu.ro"
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
            />
          </div>
          <div>
            <label className="block text-[var(--text-secondary)] mb-1">Subiect</label>
            <input
              type="text"
              value={testSubject}
              onChange={(e) => setTestSubject(e.target.value)}
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[var(--text-secondary)] mb-1">Mesaj</label>
            <textarea
              rows={2}
              value={testBody}
              onChange={(e) => setTestBody(e.target.value)}
              className="w-full p-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
            />
          </div>
        </div>

        {testFeedback && (
          <div
            className={`p-3 rounded-xl border ${
              testFeedback.ok
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            {testFeedback.text}
          </div>
        )}

        <button
          type="button"
          disabled={sendingTest}
          onClick={() => sendTestEmail()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[var(--accent)] font-medium disabled:opacity-50"
        >
          <Send className="w-3.5 h-3.5" />
          {sendingTest ? 'Se trimite...' : 'Trimite email de test'}
        </button>
      </div>

      {/* System Alerts Broadcast via mail.siltv.eu:465 */}
      <form
        onSubmit={handleSendSystemAlert}
        className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4"
      >
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-[var(--accent)]" />
          <div>
            <h2 className="text-base font-semibold">Trimite alertă de sistem către utilizatori</h2>
            <p className="text-[var(--text-secondary)]">
              Trimite notificări importante (mentenanță, abonament, anunțuri) prin mail.siltv.eu:465 către toți utilizatorii sau pe categorii.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[var(--text-secondary)] mb-1">Destinatari</label>
            <select
              value={alertTarget}
              onChange={(e) =>
                setAlertTarget(e.target.value as 'all' | 'active' | 'pending' | 'suspended' | 'specific')
              }
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
            >
              <option value="all">Toți utilizatorii înregistrați</option>
              <option value="active">Doar conturi active</option>
              <option value="pending">Doar conturi în așteptare (Test 20s)</option>
              <option value="suspended">Doar conturi suspendate</option>
              <option value="specific">Adrese specifice (separate prin virgulă)</option>
            </select>
          </div>
          <div>
            <label className="block text-[var(--text-secondary)] mb-1">Tip alertă</label>
            <select
              value={alertSeverity}
              onChange={(e) =>
                setAlertSeverity(e.target.value as 'info' | 'warning' | 'maintenance' | 'billing')
              }
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
            >
              <option value="info">Informare generală</option>
              <option value="warning">Atenționare importantă</option>
              <option value="maintenance">Mentenanță programată</option>
              <option value="billing">Abonament & Plăți</option>
            </select>
          </div>

          {alertTarget === 'specific' && (
            <div className="sm:col-span-2">
              <label className="block text-[var(--text-secondary)] mb-1">
                Adrese email destinatari (separate prin virgulă)
              </label>
              <input
                type="text"
                value={alertSpecificEmails}
                onChange={(e) => setAlertSpecificEmails(e.target.value)}
                placeholder="user1@gmail.com, user2@yahoo.com"
                className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
            </div>
          )}

          <div className="sm:col-span-2">
            <label className="block text-[var(--text-secondary)] mb-1">Subiect alertă</label>
            <input
              type="text"
              required
              maxLength={180}
              value={alertSubject}
              onChange={(e) => setAlertSubject(e.target.value)}
              placeholder="ex: Actualizare grilă TV SilTV / Mentenanță programată"
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[var(--text-secondary)] mb-1">Mesaj alertă</label>
            <textarea
              rows={4}
              required
              maxLength={5000}
              value={alertMessage}
              onChange={(e) => setAlertMessage(e.target.value)}
              placeholder="Scrie mesajul complet care va fi trimis utilizatorilor..."
              className="w-full p-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
            />
          </div>
        </div>

        {alertFeedback && (
          <div
            className={`p-3 rounded-xl border ${
              alertFeedback.ok
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            {alertFeedback.text}
          </div>
        )}

        <button
          type="submit"
          disabled={sendingAlert}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] text-[#090C12] font-semibold disabled:opacity-50"
        >
          <Bell className="w-3.5 h-3.5" />
          {sendingAlert ? 'Se trimite alerta...' : 'Trimite alerta de sistem'}
        </button>
      </form>

      {/* Email Templates */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">
              Șabloane email (variabile: {'{{nume}}'}, {'{{email}}'})
            </h2>
            <p className="text-[var(--text-secondary)] mt-0.5">
              La aprobarea sau respingerea unui utilizator din panou, SilTV trimite automat șablonul corespunzător prin SMTP.
            </p>
          </div>
          <button
            type="button"
            disabled={savingTemplates}
            onClick={onSaveTemplates}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] text-white font-medium disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {savingTemplates ? 'Se salvează...' : 'Salvează șabloanele'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(['welcome', 'approved', 'rejected', 'reset'] as const).map((k) => (
            <div
              key={k}
              className="p-3.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] space-y-2"
            >
              <div className="flex items-center justify-between font-semibold uppercase">
                <span>{k}</span>
                <button
                  type="button"
                  disabled={sendingTest}
                  onClick={() =>
                    sendTestEmail(
                      draft.emailTemplates[k].subject,
                      draft.emailTemplates[k].body
                        .replaceAll('{{nume}}', 'Test')
                        .replaceAll('{{email}}', testTo || 'test@exemplu.ro')
                    )
                  }
                  className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white text-[11px] disabled:opacity-50"
                >
                  Trimite test șablon
                </button>
              </div>
              <input
                type="text"
                value={draft.emailTemplates[k].subject}
                onChange={(e) =>
                  onChange({
                    ...draft,
                    emailTemplates: {
                      ...draft.emailTemplates,
                      [k]: { ...draft.emailTemplates[k], subject: e.target.value },
                    },
                  })
                }
                className="w-full h-8 px-2.5 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
              />
              <textarea
                rows={3}
                value={draft.emailTemplates[k].body}
                onChange={(e) =>
                  onChange({
                    ...draft,
                    emailTemplates: {
                      ...draft.emailTemplates,
                      [k]: { ...draft.emailTemplates[k], body: e.target.value },
                    },
                  })
                }
                className="w-full p-2 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
