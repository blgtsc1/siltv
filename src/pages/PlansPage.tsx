import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Landmark,
  Loader2,
  Lock,
  Phone,
  Send,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Wallet,
} from 'lucide-react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { Header } from '@/components/Header';
import { useAuth } from '@/contexts/AuthContext';
import { useAppConfig } from '@/contexts/AppConfigContext';
import type {
  PaymentMethodItem,
  PaymentMethodType,
  PaymentRequestItem,
  SubscriptionPlanItem,
} from '@/types/siltv';

function methodIcon(type: PaymentMethodType) {
  switch (type) {
    case 'stripe':
      return CreditCard;
    case 'paypal':
      return Wallet;
    case 'bank':
      return Landmark;
    default:
      return Sparkles;
  }
}

export const PlansPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const {
    firebaseUser,
    account,
    accessMode,
    isAdmin,
    hasFullAccess,
    isSuspended,
    isSubscriptionExpired,
    getIdToken,
  } = useAuth();
  const { paymentsConfig } = useAppConfig();

  const enabledPlans = useMemo(
    () => (paymentsConfig.plans || []).filter((p) => p.enabled !== false),
    [paymentsConfig.plans]
  );
  const enabledMethods = useMemo(
    () =>
      [...(paymentsConfig.methods || [])]
        .filter((m) => m.enabled !== false)
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    [paymentsConfig.methods]
  );

  const [selectedPlanId, setSelectedPlanId] = useState<string>('');
  const [selectedMethodId, setSelectedMethodId] = useState<string>('');
  const [reference, setReference] = useState('');
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [myRequests, setMyRequests] = useState<PaymentRequestItem[]>([]);

  useEffect(() => {
    const defPlan = enabledPlans.find((p) => p.highlighted) || enabledPlans[0];
    if (defPlan && !enabledPlans.some((p) => p.id === selectedPlanId)) {
      setSelectedPlanId(defPlan.id);
    }
    if (enabledMethods[0] && !enabledMethods.some((m) => m.id === selectedMethodId)) {
      setSelectedMethodId(enabledMethods[0].id);
    }
  }, [enabledPlans, enabledMethods, selectedPlanId, selectedMethodId]);

  useEffect(() => {
    const payStatus = searchParams.get('payment');
    if (payStatus === 'success') {
      setFeedback({
        type: 'ok',
        text: 'Plata Stripe a fost înregistrată! Trimite confirmarea de mai jos (dacă dorești să atașezi o notă) iar administratorul îți va activa accesul complet.',
      });
    } else if (payStatus === 'cancel') {
      setFeedback({
        type: 'err',
        text: 'Plata a fost anulată. Poți încerca din nou sau alege o altă metodă de plată.',
      });
    }
  }, [searchParams]);

  useEffect(() => {
    if (!firebaseUser) {
      setMyRequests([]);
      return;
    }
    const q = query(
      collection(db, 'paymentRequests'),
      where('uid', '==', firebaseUser.uid)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: PaymentRequestItem[] = [];
        snap.forEach((d) => list.push(d.data() as PaymentRequestItem));
        list.sort((a, b) => {
          const aT = (a.createdAt as { toMillis?: () => number })?.toMillis?.() || 0;
          const bT = (b.createdAt as { toMillis?: () => number })?.toMillis?.() || 0;
          return bT - aT;
        });
        setMyRequests(list);
      },
      () => {}
    );
    return () => unsub();
  }, [firebaseUser]);

  const activePlan: SubscriptionPlanItem | null =
    enabledPlans.find((p) => p.id === selectedPlanId) || enabledPlans[0] || null;
  const activeMethod: PaymentMethodItem | null =
    enabledMethods.find((m) => m.id === selectedMethodId) || enabledMethods[0] || null;

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Ignore
    }
  };

  const handleCheckout = async () => {
    if (!firebaseUser || !activeMethod) return;
    setFeedback(null);
    setCheckoutUrl(null);
    setCheckoutBusy(true);
    try {
      const token = await getIdToken();
      const res = await fetch('/api/payments/create-checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          methodId: activeMethod.id,
          planId: activePlan?.id || '',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({ type: 'err', text: data.error || 'Nu s-a putut inițializa plata.' });
      } else if (data.checkoutUrl) {
        setCheckoutUrl(String(data.checkoutUrl));
        setFeedback({
          type: 'ok',
          text: 'Linkul securizat de plată este pregătit. Deschide-l pentru a finaliza plata.',
        });
      } else {
        setFeedback({
          type: 'ok',
          text: data.message || 'Folosește detaliile afișate și apasă „Am efectuat plata”.',
        });
      }
    } catch {
      setFeedback({ type: 'err', text: 'Eroare de rețea la serverul de plăți.' });
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !activeMethod) return;
    setFeedback(null);
    setSubmitBusy(true);
    try {
      const reqId = `pay_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const amountLabel =
        activePlan?.price || activeMethod.priceLabel || paymentsConfig.defaultPriceLabel || '';
      const planName = activePlan?.name || 'Abonament SilTV';

      await setDoc(doc(db, 'paymentRequests', reqId), {
        id: reqId,
        uid: firebaseUser.uid,
        email: firebaseUser.email || account?.email || '',
        displayName: account?.displayName || firebaseUser.displayName || '',
        methodId: activeMethod.id,
        methodName: activeMethod.name,
        methodType: activeMethod.type,
        planName,
        amountLabel,
        reference: reference.trim().slice(0, 240),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const token = await getIdToken();
      await fetch('/api/payments/notify-admin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          requestId: reqId,
          methodName: activeMethod.name,
          planName,
          amountLabel,
          reference: reference.trim().slice(0, 240),
        }),
      }).catch(() => {});

      setReference('');
      setFeedback({
        type: 'ok',
        text: 'Cererea de activare a fost trimisă administratorului! Vei primi un email de confirmare imediat ce contul tău este activat.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Nu s-a putut salva cererea de plată.',
      });
    } finally {
      setSubmitBusy(false);
    }
  };

  const previewSec = paymentsConfig.previewSeconds || 20;

  return (
    <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] pb-24 md:pb-12">
      <Header />

      <main className="max-w-5xl mx-auto px-4 lg:px-6 py-6 space-y-6">
        {/* Page Heading + Current Access Status Card */}
        <section className="p-5 sm:p-6 rounded-2xl bg-[#0D111A] border border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#38BDF8]">
              <CreditCard className="w-4 h-4" />
              <span>Abonament & Metode de Plată SilTV</span>
            </div>
            <h1 className="text-2xl font-bold text-white">Acces complet fără limită de timp</h1>
            <p className="text-sm text-slate-400 max-w-2xl">
              Fără cont sau cu cont neactivat poți testa fiecare canal timp de{' '}
              <span className="text-white font-semibold">{previewSec} secunde</span>. Activează contul
              pentru vizionare nelimitată pe desktop, mobil și Smart TV.
            </p>
          </div>

          <div className="shrink-0 p-4 rounded-xl bg-[#111622] border border-white/10 min-w-[230px]">
            <p className="text-[11px] uppercase tracking-wider text-slate-400 mb-1">Status cont</p>
            {isAdmin ? (
              <p className="text-sm font-semibold text-[#38BDF8] flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" /> Administrator (Nelimitat)
              </p>
            ) : isSuspended ? (
              <p className="text-sm font-semibold text-red-400 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" /> Cont suspendat
              </p>
            ) : hasFullAccess ? (
              <div>
                <p className="text-sm font-semibold text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" /> Cont activ (Acces complet)
                </p>
                {account?.expiresAt && (
                  <p className="text-xs text-slate-400 mt-1">
                    Valabil până la: {new Date(account.expiresAt).toLocaleDateString('ro-RO')}
                  </p>
                )}
              </div>
            ) : accessMode === 'registered_preview' ? (
              <div>
                <p className="text-sm font-semibold text-amber-400 flex items-center gap-1.5">
                  <Clock className="w-4 h-4" />
                  {isSubscriptionExpired ? 'Abonament expirat' : `Cont neactivat (Test ${previewSec}s)`}
                </p>
                <p className="text-xs text-slate-400 mt-1 truncate">{firebaseUser?.email}</p>
              </div>
            ) : (
              <div>
                <p className="text-sm font-semibold text-sky-300 flex items-center gap-1.5">
                  <Lock className="w-4 h-4" /> Vizitator (Test {previewSec}s / post)
                </p>
                <p className="text-xs text-slate-400 mt-1">Înregistrează-te mai întâi</p>
              </div>
            )}
          </div>
        </section>

        {isSuspended && (
          <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/30 text-sm text-red-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span>
              Contul tău este suspendat momentan de administrator. Pentru reactivare, te rugăm să ne contactezi.
            </span>
            <Link
              to="/contact"
              className="min-h-[42px] px-4 rounded-xl bg-red-500/20 border border-red-400/40 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
            >
              <Phone className="w-4 h-4" /> Contact suport
            </Link>
          </div>
        )}

        {/* Guest prompt to register first */}
        {!firebaseUser && (
          <section className="p-5 rounded-2xl bg-[#111622] border border-[#38BDF8]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-white">Pasul 1: Creează un cont SilTV</h2>
              <p className="text-xs text-slate-400">
                Te poți înregistra în câteva secunde cu contul tău Google (Gmail) sau cu Email și Parolă.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5 shrink-0">
              <Link
                to="/auth/register"
                className="min-h-[44px] px-5 rounded-xl bg-[#38BDF8] text-[#090C12] text-sm font-bold inline-flex items-center gap-2"
              >
                <UserPlus className="w-4 h-4" />
                Înregistrare (Gmail / Email)
              </Link>
              <Link
                to="/auth/login"
                className="min-h-[44px] px-4 rounded-xl bg-white/5 border border-white/10 text-white text-sm font-medium inline-flex items-center"
              >
                Am deja cont
              </Link>
            </div>
          </section>
        )}

        {/* Subscription Plans */}
        {enabledPlans.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
              Pachete disponibile
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {enabledPlans.map((plan) => {
                const selected = activePlan?.id === plan.id;
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => {
                      setSelectedPlanId(plan.id);
                      setCheckoutUrl(null);
                    }}
                    className={`text-left p-5 rounded-2xl border transition-all duration-200 hover:scale-[1.01] ${
                      selected
                        ? 'bg-[#38BDF8]/10 border-[#38BDF8] shadow-[0_0_25px_rgba(56,189,248,0.12)]'
                        : 'bg-[#0D111A] border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-white">{plan.name}</span>
                      {plan.highlighted && (
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#38BDF8]/20 text-[#38BDF8]">
                          Recomandat
                        </span>
                      )}
                    </div>
                    <p className="text-2xl font-bold text-[#38BDF8] mt-2">{plan.price}</p>
                    <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                      {plan.description || `${plan.durationDays} zile acces complet`}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Payment Methods */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
            Metode de plată acceptate
          </h2>
          {enabledMethods.length === 0 ? (
            <div className="p-5 rounded-2xl bg-[#0D111A] border border-white/10 text-sm text-slate-400">
              Nicio metodă de plată nu este activă momentan. Contactează suportul pentru activare.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {enabledMethods.map((method) => {
                const Icon = methodIcon(method.type);
                const selected = activeMethod?.id === method.id;
                return (
                  <button
                    key={method.id}
                    type="button"
                    onClick={() => {
                      setSelectedMethodId(method.id);
                      setCheckoutUrl(null);
                      setFeedback(null);
                    }}
                    className={`text-left p-4 rounded-2xl border transition-all flex items-start gap-3.5 ${
                      selected
                        ? 'bg-[#38BDF8]/12 border-[#38BDF8]'
                        : 'bg-[#0D111A] border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="w-10 h-10 rounded-xl bg-[#111622] border border-white/10 flex items-center justify-center text-[#38BDF8] shrink-0">
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-white">{method.name}</span>
                        {selected && <Check className="w-4 h-4 text-[#38BDF8] shrink-0" />}
                      </div>
                      <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                        {method.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Payment Action & Confirmation Box */}
        {activeMethod && firebaseUser && (
          <section className="p-5 sm:p-6 rounded-2xl bg-[#0D111A] border border-white/10 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-white">
                  Plată prin {activeMethod.name}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Pachet selectat:{' '}
                  <span className="text-white font-medium">{activePlan?.name || 'Standard'}</span> ·{' '}
                  <span className="text-[#38BDF8] font-semibold">
                    {activePlan?.price || activeMethod.priceLabel || paymentsConfig.defaultPriceLabel}
                  </span>
                </p>
              </div>
              <button
                type="button"
                disabled={checkoutBusy}
                onClick={handleCheckout}
                className="min-h-[44px] px-5 rounded-xl bg-[#38BDF8] text-[#090C12] text-sm font-bold inline-flex items-center justify-center gap-2 hover:brightness-110 transition disabled:opacity-50"
              >
                {checkoutBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ExternalLink className="w-4 h-4" />
                )}
                Inițiază plata ({activeMethod.name})
              </button>
            </div>

            {checkoutUrl && (
              <a
                href={checkoutUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[46px] px-4 rounded-xl bg-emerald-500 text-[#090C12] text-sm font-bold flex items-center justify-center gap-2 hover:brightness-110 transition"
              >
                <ExternalLink className="w-4 h-4" />
                Deschide pagina de plată securizată
              </a>
            )}

            {activeMethod.accountDetails && (
              <div className="p-3.5 rounded-xl bg-[#111622] border border-white/10 flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] uppercase tracking-wider text-slate-400 mb-1">
                    Detalii plată
                  </p>
                  <p className="text-xs text-slate-200 whitespace-pre-wrap break-words">
                    {activeMethod.accountDetails}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(activeMethod.accountDetails || '', activeMethod.id)}
                  aria-label="Copiază detaliile de plată"
                  className="min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center shrink-0"
                >
                  {copiedId === activeMethod.id ? (
                    <Check className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              </div>
            )}

            <form onSubmit={handleSubmitRequest} className="pt-3 border-t border-white/10 space-y-3">
              <p className="text-xs text-slate-300">{paymentsConfig.activationNote}</p>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  maxLength={200}
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="Referință plată / ID tranzacție / nume plătitor (opțional)"
                  className="flex-1 h-11 px-3.5 rounded-xl bg-[#111622] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#38BDF8]"
                />
                <button
                  type="submit"
                  disabled={submitBusy}
                  className="min-h-[44px] px-5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shrink-0 disabled:opacity-50"
                >
                  {submitBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4 text-[#38BDF8]" />
                  )}
                  Am efectuat plata — Solicită activarea
                </button>
              </div>
            </form>

            {feedback && (
              <div
                className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                  feedback.type === 'ok'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-red-500/10 border-red-500/30 text-red-300'
                }`}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{feedback.text}</span>
              </div>
            )}
          </section>
        )}

        {/* User's own payment confirmation history */}
        {firebaseUser && myRequests.length > 0 && (
          <section className="p-5 rounded-2xl bg-[#0D111A] border border-white/10 space-y-3">
            <h2 className="text-sm font-semibold text-white">Cererile tale de activare</h2>
            <div className="space-y-2">
              {myRequests.map((req) => (
                <div
                  key={req.id}
                  className="p-3.5 rounded-xl bg-[#111622] border border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-semibold text-white">
                      {req.planName || 'Abonament SilTV'} · {req.methodName}
                    </p>
                    <p className="text-slate-400">
                      {req.amountLabel ? `${req.amountLabel}` : ''}
                      {req.reference ? ` · Ref: ${req.reference}` : ''}
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg font-semibold ${
                      req.status === 'approved'
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : req.status === 'rejected'
                          ? 'bg-red-500/15 text-red-300 border border-red-500/30'
                          : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                    }`}
                  >
                    {req.status === 'approved'
                      ? 'Activat'
                      : req.status === 'rejected'
                        ? 'Respins'
                        : 'În verificare'}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
};
