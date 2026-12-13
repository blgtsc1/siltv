import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Landmark,
  Loader2,
  Lock,
  Send,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/contexts/AuthContext';
import { useAppConfig } from '@/contexts/AppConfigContext';
import type { PaymentMethodItem, PaymentMethodType, SubscriptionPlanItem } from '@/types/siltv';

interface PaymentGateModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
}

function getMethodIcon(type: PaymentMethodType) {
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

export const PaymentGateModal: React.FC<PaymentGateModalProps> = ({
  open,
  onClose,
  title = 'Activează accesul complet SilTV',
}) => {
  const { firebaseUser, account, getIdToken } = useAuth();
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
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [checkoutLinkReady, setCheckoutLinkReady] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const defaultPlan =
      enabledPlans.find((p) => p.highlighted) || enabledPlans[0] || null;
    if (defaultPlan && !enabledPlans.some((p) => p.id === selectedPlanId)) {
      setSelectedPlanId(defaultPlan.id);
    }
    if (enabledMethods[0] && !enabledMethods.some((m) => m.id === selectedMethodId)) {
      setSelectedMethodId(enabledMethods[0].id);
    }
    setFeedback(null);
    setCheckoutLinkReady(null);
  }, [open, enabledPlans, enabledMethods, selectedPlanId, selectedMethodId]);

  if (!open) return null;

  const activePlan: SubscriptionPlanItem | null =
    enabledPlans.find((p) => p.id === selectedPlanId) || enabledPlans[0] || null;
  const activeMethod: PaymentMethodItem | null =
    enabledMethods.find((m) => m.id === selectedMethodId) || enabledMethods[0] || null;

  const handleCopyDetails = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleStartCheckout = async () => {
    if (!activeMethod || !firebaseUser) return;
    setFeedback(null);
    setCheckoutLinkReady(null);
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
        setCheckoutLinkReady(String(data.checkoutUrl));
        setFeedback({
          type: 'ok',
          text: 'Linkul securizat de plată este pregătit. Apasă butonul de mai jos pentru a finaliza plata, apoi trimite confirmarea pentru activare.',
        });
      } else {
        setFeedback({
          type: 'ok',
          text: data.message || 'Urmează detaliile afișate mai jos și trimite confirmarea plății.',
        });
      }
    } catch {
      setFeedback({ type: 'err', text: 'Eroare de conexiune la serverul de plăți.' });
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handleConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !activeMethod) return;
    setFeedback(null);
    setSubmitBusy(true);
    try {
      const reqId = `pay_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const amountLabel = activePlan?.price || activeMethod.priceLabel || paymentsConfig.defaultPriceLabel || '';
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
        text: 'Confirmarea plății a fost trimisă administratorului! Vei primi un email imediat ce contul tău este activat.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Nu s-a putut trimite confirmarea plății.',
      });
    } finally {
      setSubmitBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-2xl bg-[#0D111A] border border-white/10 rounded-2xl shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="px-5 py-4 bg-[#111622] border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#38BDF8]/15 border border-[#38BDF8]/30 flex items-center justify-center text-[#38BDF8] shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-white truncate">{title}</h2>
              <p className="text-xs text-slate-400 truncate">
                Alege planul și metoda de plată (Stripe, PayPal sau transfer)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Închide fereastra de plată"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 max-h-[82vh] overflow-y-auto">
          {!firebaseUser ? (
            <div className="p-5 rounded-xl bg-[#111622] border border-white/10 text-center space-y-3">
              <Lock className="w-8 h-8 text-[#38BDF8] mx-auto" />
              <h3 className="text-base font-semibold text-white">Creează mai întâi un cont</h3>
              <p className="text-xs text-slate-400">
                Pentru a activa abonamentul, autentifică-te sau înregistrează-te rapid cu Google (Gmail) sau cu Email și Parolă.
              </p>
              <div className="flex flex-wrap justify-center gap-2.5 pt-1">
                <Link
                  to="/auth/register"
                  onClick={onClose}
                  className="min-h-[44px] px-5 rounded-xl bg-[#38BDF8] text-[#090C12] text-sm font-semibold inline-flex items-center justify-center"
                >
                  Înregistrează-te acum
                </Link>
                <Link
                  to="/auth/login"
                  onClick={onClose}
                  className="min-h-[44px] px-5 rounded-xl bg-white/5 border border-white/10 text-white text-sm font-medium inline-flex items-center justify-center"
                >
                  Autentificare
                </Link>
              </div>
            </div>
          ) : (
            <>
              {/* Step 1: Plans */}
              {enabledPlans.length > 0 && (
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    1. Alege pachetul de acces
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {enabledPlans.map((plan) => {
                      const selected = activePlan?.id === plan.id;
                      return (
                        <button
                          key={plan.id}
                          type="button"
                          onClick={() => {
                            setSelectedPlanId(plan.id);
                            setCheckoutLinkReady(null);
                          }}
                          className={`text-left p-3.5 rounded-xl border transition-all ${
                            selected
                              ? 'bg-[#38BDF8]/12 border-[#38BDF8] ring-1 ring-[#38BDF8]/40'
                              : 'bg-[#111622] border-white/10 hover:border-white/25'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-white">{plan.name}</span>
                            {plan.highlighted && (
                              <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#38BDF8]/20 text-[#38BDF8]">
                                Popular
                              </span>
                            )}
                          </div>
                          <p className="text-lg font-bold text-[#38BDF8] mt-1">{plan.price}</p>
                          <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">
                            {plan.description || `${plan.durationDays} zile acces nelimitat`}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Step 2: Payment Methods */}
              <div className="space-y-2.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  2. Alege metoda de plată
                </p>
                {enabledMethods.length === 0 ? (
                  <div className="p-4 rounded-xl bg-[#111622] border border-white/10 text-xs text-slate-400">
                    Nu există metode de plată active momentan. Contactează administratorul din pagina{' '}
                    <Link to="/contact" onClick={onClose} className="text-[#38BDF8] underline">
                      Contact
                    </Link>
                    .
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {enabledMethods.map((method) => {
                      const Icon = getMethodIcon(method.type);
                      const selected = activeMethod?.id === method.id;
                      return (
                        <button
                          key={method.id}
                          type="button"
                          onClick={() => {
                            setSelectedMethodId(method.id);
                            setCheckoutLinkReady(null);
                            setFeedback(null);
                          }}
                          className={`text-left p-3.5 rounded-xl border transition-all flex items-start gap-3 ${
                            selected
                              ? 'bg-[#38BDF8]/12 border-[#38BDF8]'
                              : 'bg-[#111622] border-white/10 hover:border-white/25'
                          }`}
                        >
                          <div className="w-9 h-9 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-[#38BDF8] shrink-0">
                            <Icon className="w-4 h-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-white truncate">
                                {method.name}
                              </span>
                              {selected && <Check className="w-4 h-4 text-[#38BDF8] shrink-0" />}
                            </div>
                            <p className="text-xs text-slate-400 mt-0.5 line-clamp-2">
                              {method.description}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Active method details & checkout action */}
              {activeMethod && (
                <div className="p-4 rounded-xl bg-[#111622] border border-white/10 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-white">{activeMethod.name}</p>
                      <p className="text-xs text-slate-400">
                        Sumă estimată: <span className="text-[#38BDF8] font-semibold">{activePlan?.price || activeMethod.priceLabel || paymentsConfig.defaultPriceLabel}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={checkoutBusy}
                      onClick={handleStartCheckout}
                      className="min-h-[42px] px-4 rounded-xl bg-[#38BDF8] text-[#090C12] text-xs font-bold inline-flex items-center gap-2 hover:brightness-110 transition disabled:opacity-50"
                    >
                      {checkoutBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ExternalLink className="w-4 h-4" />
                      )}
                      Plătește cu {activeMethod.name}
                    </button>
                  </div>

                  {checkoutLinkReady && (
                    <a
                      href={checkoutLinkReady}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full min-h-[44px] px-4 rounded-xl bg-emerald-500 text-[#090C12] text-sm font-bold flex items-center justify-center gap-2 hover:brightness-110 transition"
                    >
                      <ExternalLink className="w-4 h-4" />
                      Deschide pagina securizată de plată
                    </a>
                  )}

                  {activeMethod.accountDetails && (
                    <div className="p-3 rounded-lg bg-[#090C12] border border-white/10 flex items-start justify-between gap-2">
                      <p className="text-xs text-slate-300 whitespace-pre-wrap break-words flex-1">
                        {activeMethod.accountDetails}
                      </p>
                      <button
                        type="button"
                        onClick={() => handleCopyDetails(activeMethod.accountDetails || '', activeMethod.id)}
                        aria-label="Copiază detaliile de plată"
                        className="min-w-[36px] min-h-[36px] rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center shrink-0"
                      >
                        {copiedId === activeMethod.id ? (
                          <Check className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  )}

                  {/* Step 3: Confirmation form */}
                  <form onSubmit={handleConfirmPayment} className="pt-2 border-t border-white/10 space-y-2.5">
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {paymentsConfig.activationNote}
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        maxLength={200}
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                        placeholder="Opțional: ID tranzacție / nume plătitor / detalii..."
                        className="flex-1 h-11 px-3.5 rounded-xl bg-[#090C12] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#38BDF8]"
                      />
                      <button
                        type="submit"
                        disabled={submitBusy}
                        className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0 disabled:opacity-50"
                      >
                        {submitBusy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-4 h-4 text-[#38BDF8]" />
                        )}
                        Am efectuat plata
                      </button>
                    </div>
                  </form>
                </div>
              )}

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
            </>
          )}
        </div>
      </div>
    </div>
  );
};
