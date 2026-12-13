import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Clock, Lock, Mail, RefreshCw, Tv, Film, Clapperboard, Calendar } from 'lucide-react';
import { Header } from '@/components/Header';
import { useAuth } from '@/contexts/AuthContext';
import { useAppConfig } from '@/contexts/AppConfigContext';

export const PendingApprovalPage: React.FC = () => {
  const { firebaseUser, account, refreshStatus, resendVerification } = useAuth();
  const { features, t } = useAppConfig();
  const [refreshing, setRefreshing] = useState(false);
  const [resentMsg, setResentMsg] = useState<string | null>(null);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshStatus();
    } finally {
      setRefreshing(false);
    }
  };

  const handleResend = async () => {
    await resendVerification();
    setResentMsg('Emailul de verificare a fost retrimis.');
  };

  const status = account?.status || 'pending';
  const emailVerified = Boolean(firebaseUser?.emailVerified);

  const badgeLabel =
    status === 'rejected'
      ? 'CONT RESPINS'
      : status === 'blocked'
      ? 'CONT BLOCAT'
      : 'CONT ÎN AȘTEPTARE';

  const badgeColor =
    status === 'rejected' || status === 'blocked'
      ? 'bg-red-500/15 text-red-400 border-red-500/30'
      : 'bg-[#F5A524]/15 text-[#F5A524] border-[#F5A524]/30';

  const steps = [
    { label: 'Cont creat', done: true },
    { label: 'Email verificat', done: emailVerified },
    { label: 'Aprobare manuală', done: status === 'approved' },
    { label: 'Adaugă prima listă', done: false },
  ];

  const lockedSections = [
    { label: 'Live TV', icon: Tv },
    { label: 'Filme', icon: Film },
    { label: 'Seriale', icon: Clapperboard },
    { label: 'Ghid TV', icon: Calendar },
  ];

  return (
    <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col">
      <Header />

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-10 space-y-8">
        {/* Hero Status Panel */}
        <section className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="inline-flex items-center">
            <span className={`px-3 py-1 rounded-lg border text-xs font-semibold tracking-wide uppercase tabular-nums ${badgeColor}`}>
              {badgeLabel}
            </span>
          </div>

          <div className="space-y-2 max-w-2xl">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
              {status === 'rejected'
                ? 'Cererea contului tău a fost respinsă.'
                : status === 'blocked'
                ? 'Contul tău a fost blocat de administrator.'
                : t('pending.title')}
            </h1>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              {features.pendingCustomMessage || t('pending.subtitle')}
            </p>
          </div>

          {/* Email verification alert if not verified */}
          {!emailVerified && (
            <div className="p-4 rounded-xl bg-[#F5A524]/10 border border-[#F5A524]/30 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-sm text-[#F5A524]">
                <Mail className="w-4 h-4 shrink-0" />
                <span>Adresa ta de email nu este încă verificată. Verifică inbox-ul sau folderul Spam.</span>
              </div>
              <button
                type="button"
                onClick={handleResend}
                className="px-3 py-1.5 rounded-lg bg-[#F5A524] text-[#0B0F17] text-xs font-semibold"
              >
                Retrimite emailul
              </button>
            </div>
          )}
          {resentMsg && <p className="text-xs text-[#34D399]">{resentMsg}</p>}

          {/* Progress Steps */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2">
            {steps.map((st, idx) => (
              <div
                key={st.label}
                className="p-3.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] flex items-center gap-3"
              >
                {st.done ? (
                  <CheckCircle2 className="w-5 h-5 text-[#34D399] shrink-0" />
                ) : (
                  <Clock className="w-5 h-5 text-[var(--text-secondary)] shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="text-[11px] text-[var(--text-secondary)] tabular-nums">Pasul {idx + 1}</div>
                  <div className="text-xs font-medium truncate">{st.label}</div>
                </div>
              </div>
            ))}
          </div>

          {/* 4 Status Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
              <div className="text-xs text-[var(--text-secondary)]">Acces</div>
              <div className="text-sm font-semibold mt-1 text-[#F5A524]">
                {status === 'approved' ? 'Aprobat' : status === 'rejected' ? 'Respins' : status === 'blocked' ? 'Blocat' : 'În așteptare'}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
              <div className="text-xs text-[var(--text-secondary)]">Email</div>
              <div className={`text-sm font-semibold mt-1 ${emailVerified ? 'text-[#34D399]' : 'text-[#F5A524]'}`}>
                {emailVerified ? 'Verificat' : 'Neverificat'}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
              <div className="text-xs text-[var(--text-secondary)]">Liste</div>
              <div className="text-sm font-semibold mt-1">Blocate până la aprobare</div>
            </div>
            <div className="p-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
              <div className="text-xs text-[var(--text-secondary)]">Profil</div>
              <div className="text-sm font-semibold mt-1 truncate">{account?.displayName || 'Principal'}</div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={refreshing}
              onClick={handleRefresh}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-medium hover:opacity-95 disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              Reîmprospătează statusul
            </button>
            <Link
              to="/contact"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm font-medium hover:border-[var(--accent)]"
            >
              Contactează administratorul
            </Link>
          </div>
        </section>

        {/* Locked Sections Row */}
        <section className="space-y-3">
          <h2 className="text-sm font-medium text-[var(--text-secondary)]">
            Secțiuni disponibile după aprobare
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {lockedSections.map((sec) => {
              const Icon = sec.icon;
              return (
                <div
                  key={sec.label}
                  className="p-5 rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] opacity-60 flex items-center justify-between"
                >
                  <div className="flex items-center gap-3">
                    <Icon className="w-5 h-5 text-[var(--text-secondary)]" />
                    <span className="text-sm font-medium">{sec.label}</span>
                  </div>
                  <Lock className="w-4 h-4 text-[var(--text-secondary)]" />
                </div>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
};
